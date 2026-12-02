import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { notifyActiveRunSilence } from "../live-run-recovery-notifications.js";
import { heartbeatRuns, type Db } from "@paperclipai/db";
import type { AdapterInvocationMeta, AdapterRuntimeEvent } from "../../adapters/index.js";
import { redactCurrentUserText, redactCurrentUserValue, type CurrentUserRedactionOptions } from "../../log-redaction.js";
import type { createAgentIdentityRedactor } from "../agent-identity-redaction.js";
import { setHeartbeatRunRuntimeStatus, touchHeartbeatRunRuntimeStatus } from "../heartbeat-run-runtime-status.js";
import { publishLiveEvent } from "../live-events.js";
import { isRunLogStoreType, type RunLogHandle, type RunLogStore } from "../run-log-store.js";
import { appendExcerpt, boundHeartbeatRunEventPayloadForStorage, canonicalNativeRunLogRedactionForms, compactRunLogChunk, redactCanonicalNativeRunLogChunk } from "./run-log.js";
import { createNativeRunLogExporter, nativeRunLogPrefixCursor } from "../native-runtime/native-run-log-export.js";
import { createRunSecretRedactionRegistry } from "../run-secret-redaction.js";
import { buildRunEventRuntimeProgress, isHeartbeatRunRuntimeStatusActive, publishHeartbeatRunRuntimeProgress, type createHeartbeatLifecycle } from "./run-lifecycle.js";
import { externalObserverCondition, recordExternalRunProgress } from "./external-run-state.js";
import { appendHeartbeatRunEvent } from "../heartbeat-run-events.js";
import { redactEventPayload, redactSensitiveText } from "../../redaction.js";

const MAX_LIVE_LOG_CHUNK_BYTES = 8 * 1024;
export const ACTIVE_RUN_OUTPUT_PROGRESS_FLUSH_INTERVAL_MS = 60 * 1000;
export const ACTIVE_RUN_LOG_RUNTIME_STATUS_REFRESH_INTERVAL_MS = 5 * 1000;

type Run = typeof heartbeatRuns.$inferSelect;
type CanonicalNativeLog = { kind: "canonical_native"; sourceCursor: number };

export interface HeartbeatRunOutputInput {
  run: Run;
  runId: string;
  issueId: string | null;
  runLogStore: Pick<RunLogStore, "begin" | "append" | "enqueue" | "flush"> & Partial<Pick<RunLogStore, "read" | "recordVerifiedSourcePrefix">>;
  identityRedactor: Pick<ReturnType<typeof createAgentIdentityRedactor>, "chunk" | "redact">;
  secretKeys: Set<string>;
  appendRunEvent: ReturnType<typeof createHeartbeatLifecycle>["appendRunEvent"];
  getCurrentUserRedactionOptions: () => Promise<CurrentUserRedactionOptions>;
  assertWriterAuthority?: () => Promise<void>;
  runtimeLogSecretValues?: readonly string[];
}

/**
 * True only when the persisted run row proves no earlier attempt began its log.
 * The first begin() records logStore/logRef before any output can be appended
 * or mirrored to object storage; output sequence and final size are recorded
 * after that. A row with none of them has no durable log prefix to restore.
 */
export function isNewRunLog(
  run: Pick<Run, "logStore" | "logRef" | "logBytes" | "lastOutputSeq">,
): boolean {
  return (
    run.logStore == null &&
    run.logRef == null &&
    run.logBytes == null &&
    Number(run.lastOutputSeq ?? 0) === 0
  );
}

/** One recorder per execution attempt; the log store itself stays service-scoped. */
export function createHeartbeatRunOutput(db: Db, input: HeartbeatRunOutputInput) {
  const {
    run,
    runId,
    issueId,
    runLogStore,
    identityRedactor,
    secretKeys,
    appendRunEvent,
    getCurrentUserRedactionOptions,
  } = input;
  let handle: RunLogHandle | null = null;
  let stdoutExcerpt = "";
  let stderrExcerpt = "";
  let outputSeq = Number(run.lastOutputSeq ?? 0);
  let lastOutputFlushAt: Date | null = run.lastOutputAt ?? null;
  let lastLogRuntimeStatusTouchMs = 0;
  const outputProgressState: {
    pending: {
      at: Date;
      seq: number;
      stream: "stdout" | "stderr";
      bytes: number;
    } | null;
  } = { pending: null };
  let persistedLogBytes = Number(run.logBytes ?? 0);
  let recordingFailureReported = false;
  // Keep non-transactional log I/O and publication inside the row lock, so
  // takeover cannot commit midway through an old observer's output effect.
  const outputTransaction = new AsyncLocalStorage<Db>();
  const withObserver = async <T>(effect: (tx: Db) => Promise<T>) => {
    const transaction = outputTransaction.getStore();
    if (transaction) {
      const [current] = await transaction.select({ id: heartbeatRuns.id }).from(heartbeatRuns)
        .where(externalObserverCondition(run)).limit(1);
      if (current) return effect(transaction);
      return;
    }
    return db.transaction(async tx => {
    const [current] = await tx.select({ id: heartbeatRuns.id }).from(heartbeatRuns)
      .where(externalObserverCondition(run)).for("update").limit(1);
    if (!current) return;
    return effect(tx as unknown as Db);
    });
  };
  const persistOutputProgress = async (tx: Db, opts?: { force?: boolean }) => {
    const pendingOutputProgress = outputProgressState.pending;
    if (!pendingOutputProgress) return;
    const shouldFlush =
      opts?.force === true ||
      !lastOutputFlushAt ||
      pendingOutputProgress.at.getTime() - lastOutputFlushAt.getTime() >=
        ACTIVE_RUN_OUTPUT_PROGRESS_FLUSH_INTERVAL_MS;
    if (!shouldFlush) return;
    await notifyActiveRunSilence(tx, { companyId: run.companyId, runId: run.id });
    await tx
      .update(heartbeatRuns)
      .set({
        lastOutputAt: pendingOutputProgress.at,
        lastOutputSeq: pendingOutputProgress.seq,
        lastOutputStream: pendingOutputProgress.stream,
        lastOutputBytes: pendingOutputProgress.bytes,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(externalObserverCondition(run));
    lastOutputFlushAt = pendingOutputProgress.at;
    outputProgressState.pending = null;
  };
  const flushOutputProgress = (opts?: { force?: boolean }) =>
    withObserver(tx => persistOutputProgress(tx, opts));
  async function begin(currentRun: Run) {
    const opened = await withObserver(async tx => {
      if (currentRun.logStore != null && !isRunLogStoreType(currentRun.logStore))
        throw new Error("Run log backend is not supported");
      const opened = await runLogStore.begin({
        companyId: run.companyId,
        agentId: run.agentId,
        runId,
        newRun: isNewRunLog(currentRun),
        assertWriterAuthority: async () => {
          const [current] = await db.select({ id: heartbeatRuns.id }).from(heartbeatRuns)
            .where(externalObserverCondition(run)).limit(1);
          if (!current) throw new Error("run_log_writer_authority_lost");
          await input.assertWriterAuthority?.();
        },
        previousStore: currentRun.logStore ?? undefined,
      });
      await tx.update(heartbeatRuns).set({
        logStore: opened.store,
        logRef: opened.logRef,
        ...(opened.store === "s3_segments" ? { logBytes: null, logSha256: null } : {}),
        updatedAt: sql`clock_timestamp()`,
      }).where(externalObserverCondition(run));
      return opened;
    });
    if (!opened) throw new Error("run_log_writer_authority_lost");
    handle = opened;
    outputSeq = opened.initialSequence ?? outputSeq;
    persistedLogBytes = opened.initialBytes ?? persistedLogBytes;

    const currentUserRedactionOptions = await getCurrentUserRedactionOptions();
    const reportRecordingFailure = async () => {
      if (recordingFailureReported) return;
      recordingFailureReported = true;
      await appendRunEvent(currentRun, {
        eventType: "lifecycle",
        stream: "system",
        level: "warn",
        message: "Run log persistence is incomplete",
        payload: { reason: "object_log_persistence_failed" },
      }).catch(() => undefined);
    };
    const appendIdentityRedactedLog = async (
      stream: "stdout" | "stderr",
      chunk: string,
      waitForCommit = true,
      source?: CanonicalNativeLog,
    ) => withObserver(async tx => {
      const sourceCursor = source?.sourceCursor;
      const sanitizedChunk = source?.kind === "canonical_native"
        ? redactCanonicalNativeRunLogChunk(chunk, {
            redactIdentity: identityRedactor.redact,
            currentUser: currentUserRedactionOptions,
          })
        : compactRunLogChunk(redactCurrentUserText(chunk, currentUserRedactionOptions));
      if (stream === "stdout") stdoutExcerpt = appendExcerpt(stdoutExcerpt, sanitizedChunk);
      if (stream === "stderr") stderrExcerpt = appendExcerpt(stderrExcerpt, sanitizedChunk);
      const [clock] = await tx.execute<{ at: string }>(sql`select clock_timestamp() as at`);
      const ts = new Date(clock!.at).toISOString();

      outputSeq += 1;
      const chunkSeq = outputSeq;
      let committed: Promise<number> = Promise.resolve(0);
      if (handle) {
        let nativeLooking = chunk.includes('"paperclip.prp.event"');
        try { nativeLooking ||= JSON.parse(chunk)?.type === "paperclip.prp.event"; } catch { /* Diagnostics need not be JSON. */ }
        const event = {
          stream,
          chunk: sanitizedChunk,
          ts,
          seq: chunkSeq,
          sourceCursor,
          preservesSourceCoverage: source?.kind === "canonical_native" || !nativeLooking,
        };
        committed = runLogStore.enqueue
          ? (await runLogStore.enqueue(handle, event)).committed
          : runLogStore.append(handle, event);
      }
      const record = async (store: Db, appendedBytes: number) => {
        persistedLogBytes += appendedBytes;
        if (chunkSeq <= (outputProgressState.pending?.seq ?? 0)) return;
        outputProgressState.pending = {
          at: new Date(ts),
          seq: chunkSeq,
          stream,
          bytes: persistedLogBytes,
        };
        await recordExternalRunProgress(store, run);
        await persistOutputProgress(store);

        // Streamed CLI output is real run activity: keep the in-memory
        // runtime status ("Working... / X ago") fresh between structured
        // events so sandbox runs with mid-run log streaming never show a
        // minutes-stale timestamp. Throttled to avoid churning the live
        // event stream on every 250ms tail chunk.
        const logActivityAt = new Date(ts);
        if (
          isHeartbeatRunRuntimeStatusActive(run.status) &&
          logActivityAt.getTime() - lastLogRuntimeStatusTouchMs >=
            ACTIVE_RUN_LOG_RUNTIME_STATUS_REFRESH_INTERVAL_MS
        ) {
          lastLogRuntimeStatusTouchMs = logActivityAt.getTime();
          const touchedStatus = touchHeartbeatRunRuntimeStatus({
            companyId: run.companyId,
            issueId,
            agentId: run.agentId,
            runId: run.id,
            at: logActivityAt,
          });
          if (touchedStatus) publishHeartbeatRunRuntimeProgress(touchedStatus);
        }

        const payloadChunk =
          sanitizedChunk.length > MAX_LIVE_LOG_CHUNK_BYTES
            ? sanitizedChunk.slice(sanitizedChunk.length - MAX_LIVE_LOG_CHUNK_BYTES)
            : sanitizedChunk;

        publishLiveEvent({
          companyId: run.companyId,
          type: "heartbeat.run.log",
          payload: {
            runId: run.id,
            agentId: run.agentId,
            issueId,
            ts,
            seq: chunkSeq,
            stream,
            chunk: payloadChunk,
            logRef: handle?.logRef,
            logStore: handle?.store,
            truncated: payloadChunk.length !== sanitizedChunk.length,
          },
        });
      };
      if (waitForCommit) await record(tx, await committed);
      else outputTransaction.exit(() => {
        void committed.then(bytes => withObserver(store => record(store, bytes))).catch(reportRecordingFailure);
      });
    });
    const onLog = (stream: "stdout" | "stderr", chunk: string) => {
      const external = handle?.store === "s3_segments";
      const recorded = appendIdentityRedactedLog(
        stream,
        identityRedactor.chunk(stream, chunk),
        !external,
      );
      return external ? recorded.catch(reportRecordingFailure) : recorded;
    };
    let nativeExporter: Promise<ReturnType<typeof createNativeRunLogExporter>> | undefined;
    const getNativeExporter = () => nativeExporter ??= (async () => {
      if (input.runtimeLogSecretValues?.length) {
        const registry = createRunSecretRedactionRegistry(db);
        for (const value of new Set(input.runtimeLogSecretValues))
          await registry.register(run.companyId, runId, value);
      }
      const afterCursor = await nativeRunLogPrefixCursor({
        db, companyId: run.companyId, runId, store: runLogStore, handle: handle!,
        // Verify the two supported historical username-masking settings. Keep
        // the full private-data projection here; compaction is proved separately.
        redactChunks: (chunk) => canonicalNativeRunLogRedactionForms(chunk, {
          redactIdentity: identityRedactor.redact, currentUser: currentUserRedactionOptions,
        }),
      });
      return createNativeRunLogExporter({
        db,
        companyId: run.companyId,
        runId,
        afterCursor,
        enqueue: (cursor, chunk) =>
          appendIdentityRedactedLog(
            "stdout",
            chunk,
            false,
            { kind: "canonical_native", sourceCursor: cursor },
          ),
        flush: () => runLogStore.flush!(handle!),
      });
    })();
    if (opened.store === "s3_segments" && currentRun.runtimeMode === "native")
      await (await getNativeExporter()).recover();
    // Output begins before runtime selection persists native mode. Keep the
    // source-aware callback available without querying native sources for
    // ordinary legacy output.
    const onPersistedNativeLog = opened.store === "s3_segments"
      ? (cursor: number, chunk: string) =>
          getNativeExporter().then((exporter) => exporter.record(cursor, chunk)).catch(reportRecordingFailure)
      : undefined;
    const appendOutputEvent = (event: AdapterRuntimeEvent) => withObserver(async tx => {
      const eventType = event.eventType.trim().slice(0, 120);
      if (!eventType || event.eventType.trim().startsWith("legacy.case_handoff_")) return;
      const message = event.message
        ? redactSensitiveText(redactCurrentUserText(event.message, currentUserRedactionOptions)) : event.message;
      const payload = event.payload
        ? redactCurrentUserValue(redactEventPayload(boundHeartbeatRunEventPayloadForStorage(event.payload)), currentUserRedactionOptions)
        : event.payload;
      const persisted = await appendHeartbeatRunEvent(tx, { companyId: run.companyId,
        runId: run.id, agentId: run.agentId, ...event, eventType, message, payload });
      await recordExternalRunProgress(tx, run);
      publishLiveEvent({ companyId: run.companyId, type: "heartbeat.run.event", payload: {
        runId: run.id, agentId: run.agentId, issueId, seq: persisted.row.seq,
        eventType, stream: event.stream ?? null, level: event.level ?? null, color: event.color ?? null,
        message: message ?? null, payload: payload ?? null,
        lastEventAt: persisted.row.createdAt.toISOString(),
      } });
      const progress = buildRunEventRuntimeProgress({ eventType, message: message ?? null,
        payload: payload ?? null, at: persisted.row.createdAt });
      if (progress && isHeartbeatRunRuntimeStatusActive(run.status)) {
        const status = setHeartbeatRunRuntimeStatus({ companyId: run.companyId,
          issueId, agentId: run.agentId, runId: run.id, ...progress, updatedAt: persisted.row.createdAt });
        if (status) publishHeartbeatRunRuntimeProgress(status);
      }
    });
    const onAdapterMeta = async (meta: AdapterInvocationMeta) => {
      meta = identityRedactor.redact(meta);
      if (meta.env && secretKeys.size > 0) {
        for (const key of secretKeys) {
          if (key in meta.env) meta.env[key] = "***REDACTED***";
        }
      }
      await appendOutputEvent({ eventType: "adapter.invoke", stream: "system", level: "info",
        message: "adapter invocation", payload: meta as unknown as Record<string, unknown> });
    };
    const onAdapterEvent = (event: AdapterRuntimeEvent) => appendOutputEvent(identityRedactor.redact(event));

    return {
      currentUserRedactionOptions,
      appendIdentityRedactedLog,
      onLog,
      onPersistedNativeLog,
      onAdapterMeta,
      onAdapterEvent,
    };
  }

  return {
    begin,
    get handle() {
      return handle;
    },
    outputProgressState,
    withObserverFinalization: async (effect: () => Promise<void>) => db.transaction(async tx => {
      const [current] = await tx.select().from(heartbeatRuns)
        .where(sql`${heartbeatRuns.id} = ${run.id} and ${heartbeatRuns.companyId} = ${run.companyId}`).for("update");
      const receipt = current?.runnerProfileJson?.externalSettlement as Record<string, unknown> | undefined;
      const ownsSettlement = current?.status === "cancelled" && receipt?.runId === run.id &&
        receipt.status === "cancelled" && receipt.observerEpoch === run.observerEpoch &&
        receipt.terminalEpoch === current.observerEpoch && current.observerEpoch === run.observerEpoch + 1;
      if (!current || (current.observerEpoch !== run.observerEpoch && !ownsSettlement)) return false;
      await outputTransaction.run(tx as unknown as Db, effect);
      return true;
    }),
    flushOutputProgress,
    // Finalization awaits I/O and can receive more output before persisting excerpts.
    get stdoutExcerpt() {
      return stdoutExcerpt;
    },
    get stderrExcerpt() {
      return stderrExcerpt;
    },
  };
}
