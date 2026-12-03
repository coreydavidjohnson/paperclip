# Luma Paperclip patches

Base: upstream `paperclipai/paperclip` stable `v2026.1117.0`
(`c0f132898d2a2677312d8c72096187b27a3d9a38`), merged into the deployed
fork at `c105f93e07b129efa68a3a9e6cab397093a5ecd3` for PER-1581.
No upstream issue or PR links, by Corey's instruction.

The PER-980 audit (drop/carry per old commit) is in the PER-980 ticket.

Tests (Corey, 2026-12-02): the fork carries no tests of its own. Every test file
is byte-identical to the upstream release; fork-added tests, script tests,
helpers and smoke harnesses were removed. The only allowed exception is a
seconds-long replay of real recorded output, and none exists today. The
`luma-patch-tests` Dockerfile stage runs `pnpm -r typecheck`,
`pnpm check:token-gates` and upstream's own tests for the code this fork
changes. The production stage copies from that stage, so an image cannot exist
unless the gate passed. Upstream test files whose assertions contradict a
deliberate patch below are not run, and are never edited: `ui/src/api/issues.test.ts`
(list metadata opt-out), `LiveUpdatesProvider.hook.test.tsx` (scoped socket
refresh), `WorkspaceFileMarkdownBody.availability.test.tsx` (FileViewer route
guard), `useTaskBrowsers.test.ts` (browser polling interval) and
`packages/db/src/agent-config-read-grants-migration.test.ts` (the PER-1581 patch
keeps migration 0423 from granting new agent read access). In
`packages/adapter-utils/src/server-utils.test.ts` only the case "suppresses only
an exact continuation owner and keeps same-body distinct IDs" is filtered out by
name (vitest `-t`), because PER-772 deliberately renders those wake comments. Regression notes
below that name a fork test describe history; those tests no longer exist.

### Upstream server cases filtered out by name (triage 2026-12-02)

Every upstream server test in the gate passes on pristine v2026.1117.0 in the
same CI environment (1663/1663). These cases fail only because a deliberate
patch below changes the behaviour they assert; the gate filters them by name
(37 in all).

- Fenced dispatch deadline write before adapter entry (PER-1010, see PER-1524 note
  below): runtime-execution "ends admission timing without losing later provider spans
  (native: false)" races the extra database write (failed in image CI 20261202.1611).
- Fair deferred-receipt scan transaction (PER-316): heartbeat-process-recovery "retries
  durable queue interruption after a promotion failure on a fresh service" injects one
  failure into the first transaction, which in the fork is the scan, not the promotion.
- Permission preservation (PER-1581 scope forbids access changes): agent-commentary
  "lets an agent read only its own commentary unless granted commentary:view...";
  agent-default-configure-grants (3 cases); commentary-permission-migration (1);
  invite-accept-existing-member (1); invite-join-grants (5).
- Human-only card audience kept, Chief relay separate: confirmation-comment-resolution (2),
  confirmation-comment-api (1), issue-thread-interaction-resolution "allows a verified
  reply on a card whose creator requested human_only".
- Attention feed 7-day exhausted-run retention (7235bcb): attention-service (6 cases;
  their fixtures are dated 2026-07-09).
- Fenced external observers (PER-1010, e65cc03/ed9c369): runtime-execution spawn origin
  (local, remote) and "preserves Stop metadata..." (dispatch refused when the run is
  no longer running).
- Output authority holds log finalization (PER-282): run-completion "finishes accepted
  output before ordinary lease teardown..." (object admission, stalled append) and
  "reports trace completion before a later write throws...".
- Stale source mutation fence, explicit links only (85b601b): heartbeat-process-recovery
  "converts a continuation parked for review..." (existing blockers; open sub-tasks with
  dispatch receipt false and receipt).
- Bounded wake continuation (PER-1216, 462b88b): execution-continuation "keeps repeated
  saved-record receipts out of the continuation payload...".
- Refetch-storm ETag policy (e1e80e5): private-json-etag "returns 304...".
- Routine coalescing (PER-1310): routines-service "creates a fresh execution issue when
  the previous routine issue is open but idle".
- Recovery reconciliation and chat retry fences: issue-recovery-actions "keeps
  reconciliation pending behind unrelated issue work..."; issue-agent-mutation-ownership
  "does not dispatch staged retry if the recovery-resolution transaction aborts".

## PER-1581 permissions-preserving stable upgrade

- Preserve pre-upgrade access: do not backfill commentary or agent directory
  grants, do not add them to existing defaults, and require an explicit
  commentary read grant for agents. Keep the incumbent audience restriction
  for human-only cards and retain the separate Chief relay authority.
- Preserve existing migration ledger hashes and avoid applying the legacy
  liveness migration twice. Keep the exact committed dependency lock in the
  fork image and require the recovery, decision and commentary regression suites.

Not carried any more (upstream covers them, or the PER-966 lifecycle replaces
them): create-task dialog overrides (upstream dialog uses the task composer),
PER-258 self-assigned decomposition (upstream 4039d4f06), PER-912 indexed
execution identity (upstream bd64eb27b), PER-218 single context extraction
(upstream ebeac833a), the guarded desktop recovery endpoint (PER-591, never
activated; PER-580 must re-propose it on this base), and all OmniGenT
run-lifecycle layers: PER-282 attachment/observation, PER-708 admission
suspension, PER-902 observer retirement and the omnigent branches in
heartbeat.ts.

## PER-1498 explicit Chief of Staff relay

- Add the supported `POST /api/chief-relay/answers` endpoint. A fixed active
  Chief agent, company and source chat may attest Corey's exact instruction.
  This is delegated authority, not proof of a human UI turn. All native records
  and activity retain Chief as the submitting agent and never invent a user
  session, board identity or task run.
- Reuse native choices, CAS transitions, lifecycle effects and delivery paths
  for decisions, formal approvals and issue questions/confirmations/verdicts.
  Store source message, verbatim quote, effect scope and stable replay proof
  with the native outcome. Recheck current scope on replay. Unrelated agents
  cannot opt into this path through request bodies or headers.
- Preserve resource/company boundaries, private conversations, current targets,
  independent-review policy, cancellation, expiry, execution and credential
  guards. Each sensitive effect still needs Corey's specific instruction.
  A relay cannot perform an external identity-provider login or fabricate a
  provider consent grant. Existing technical permissions remain effective.
- Project relayed authority separately from directly authenticated human
  answers. A user-only response projection never includes an agent relay.
- The production image gate runs real-Postgres routes and governed tool/secret
  regressions plus ordinary denial, attribution, replay and lifecycle suites.
  Retire when upstream supports an equivalent explicit delegated actor without
  board impersonation. No OmniGenT patch, new login or enrollment is required.

## PER-1507 guarded terminal duplicate cancellation

- Extend the existing exact exhausted-disposition status repair to cancelled.
  Preserve the source/action transaction, original owner and terminal evidence.
  Current owning agents use their native run; board-only todo repair is unchanged.
  Management authority alone cannot cancel through this path.
- Preserve ordinary source policy, company access, audit attribution, cross-issue
  limits and every unrelated approval, dependency, budget, execution and retained
  workspace hold. Cancellation never certifies provider termination or launches
  continuation. Its receipt records delivery not_requested.
- Real-Postgres API regressions reproduce the deployed validator's HTTP 400
  refusal, then check exact cancellation, same-actor read-only replay, stale
  snapshots, owner/run authority and atomic hold refusals with zero wakes.
  These protect an observed missing native contract, not a configuration mirror.
- Retire when upstream provides equivalent guarded terminal disposition without
  replay or hold release. No migration, broad bypass or new scheduler is added.

## PER-1199 isolated source lock keepalive

- Backport upstream 0b266bd08 (PR 16956), which uses the existing workspace
  keepalive on the actual advisory-lock transaction during source preparation.
  Honor the database idle timeout. Keep transaction-scoped mutual exclusion,
  reentrancy and try-only behavior. Do not raise the database timeout or replay
  work inside the lock callback. The generic dedicated-connection callback is outside the
  reserved transaction, so a keepalive there would not keep this lock alive.
- A real-Postgres regression configures a one-second idle timeout, holds the
  lock for 2.5 seconds, proves a second connection remains excluded, then
  verifies release and exactly one execution of the work callback. Before the
  backport it fails with CONNECTION_CLOSED at the database timeout.
- Retire when the fork base includes upstream 0b266bd08.
- Reuse the existing bounded retry budget for known database disconnects before
  provider dispatch. Preserve the actual dispatch flag in recovery evidence;
  never retry provider work, permanent failures or unknown setup errors.
- Log preparation phases over 30 seconds with run ID, phase, elapsed time and
  outcome even when tracing is disabled. Do not include errors, credentials or
  workspace contents. This distinguishes acquisition, realization and earlier
  setup phases on the next incident rather than guessing from total run delay.

## PER-316 released legacy failure freshness

- An old terminal legacy run cannot undo a later release to todo or in
  progress. Require a company-scoped blocked-to-released status audit, or a
  settled block by that exact run followed by the current released status.
  Description edits alone are not release evidence. Use the stable finished
  timestamp, not the run update timestamp rewritten by recovery.
- Check at stranded-work discovery, recovery-action creation under the issue
  lock, and automatic settlement under the issue/coordinator/run/action locks.
  Current failures still block. Existing no-replay, workspace repair, Stop,
  approval and dependency gates remain authoritative. A resolved action with
  replay blocked can still defer a wake. A status release is not permission
  to repeat actions with unknown outcomes.
- Real-Postgres regressions cover both release states, pending settlement,
  equal clock ticks, newer failures, metadata-only edits, missing timestamps,
  company scope and retained unsafe-workspace holds. The production image
  patch-test stage includes the regression.
- Retire when upstream enforces equivalent release freshness at these paths.

## Native stranded-work admission after setup failure

- A failed disposition-repair run is an infrastructure retry, not another
  successful-source disposition decision. Route it through the existing bounded
  failure retry without spending a second disposition slot.
- Preserve the compact query's bootstrap/provider-dispatch evidence. Retry a
  known database disconnect only when the run positively proves provider work
  never started. Generic setup, authentication and unknown-outcome failures
  remain fail closed.
- A released legacy run no longer owns an in-progress issue's next assignment.
  Admit the fresh assignment through normal status-version, concurrency and
  execution gates. Never dispatch untouched seeded in-progress work this way.
- Real-Postgres process-recovery tests cover the active repair action, repeated
  scans, timer-disabled agent and release to in-progress. No fill CronJob and no
  timer enablement are needed. Retire when upstream provides equivalent recovery.

## PER-464 terminal comment recovery receipts

- Under the company-scoped issue lock, retire the original deferred comment wake
  when its issue is done or cancelled. Keep the comments and all recovery holds.
  Do not enqueue a replacement wake that the terminal-state guard will reject.
- Real-Postgres regressions scan twice and retain exactly one settled receipt,
  with no provider turn. A resolved recovery action is not reopened or rewritten.
- Retire when upstream settles terminal queued-comment receipts before enqueue.

## Per-issue run budget (25 runs)

- Upstream master b7261aa4, checked October 29, has agent daily run/cost caps and
  billed-cents company, agent and project policies, but no issue run cap.
- Count durable run identities per company and issue. After 25 runs, refuse
  new wake admission and queued dispatch, move the issue to blocked and write
  one `needs judging: N runs` system note. Stop due monitor wakes. Preserve
  already-started work, saved user input, board status repairs and all holds.
- A board user's audited blocked-to-todo/in-progress release grants the next
  25-run allowance. This includes board-sweep operations recorded as a user.
  An agent release or a comment alone does not reset it. Existing queued work
  that starts after release counts in the new allowance.
- Real-Postgres queue tests cover the 25th/26th boundary, automatic sources,
  retry dispatch, reset authority, equal timestamps and guarded board repairs.
  No schema migration, per-agent configuration or separate scheduler is added.
- The limit was ten until 2026-11-15. PER-1524 raised it to 25 (`ISSUE_RUN_LIMIT`
  in `issue-run-budget.ts`) on the owner's decision: healthy tickets reached ten
  runs within a day, and status-repair runs and failed starts count too. What
  counts as a run is unchanged. The board sweep still releases a healthy window
  at most twice in 24 hours and reads the limit from the stop record.
- A stop note written under the old limit does not suppress the note for a
  stop at the new one: the lookup requires a recorded run count at or above
  the current limit. Without this a ticket held at ten, woken again and
  stopped at 25 would get no note and no stop record, and the sweep would
  read the weeks-old record and raise no alert.
- Retire when upstream provides the same issue-level admission limit and reset.

## Runtime-execution admission test waited for the wrong moment (PER-1524)

- `runtime-execution.test.ts`, "ends admission timing without losing later
  provider spans", asserted that the adapter had been entered as soon as the
  admission span finished. The legacy path records its dispatch deadline in
  the database before it enters the adapter, and the test's stand-in gate does
  not wait for that, so the span can finish first. The image gate failed on it
  once (non-native case, "called 0 times") with source and test unchanged.
- Reproduced on the serving image: a 300 ms wait before the adapter entry
  fails the old test with that exact message; the corrected test passes.
- The test now waits for the adapter entry with a five-second bound. No
  assertion is removed and no product code changes.
- Retire when upstream's test no longer assumes that ordering.

## PER-477 bounded API readiness during live-event reconnects

- Keep raw transport state fail closed for UI WebSockets. After the first
  successful LISTEN, allow ordinary API readiness for at most 30 seconds of
  continuous transport loss. Failed reconnect attempts never reset that window.
  Startup, explicit stop, controller drain, auth and the dedicated two-second
  database probe remain fail closed. No agent concurrency cap or wake replay.
- Log each raw transport readiness change once, with its fixed reason,
  generation, prior state and monotonic elapsed duration. Do not log event
  payloads, connection options or errors that can contain credentials.
- The existing image-gated transport regression covers the exact grace boundary,
  repeated failures, recovery, stop and transition logs. Infrastructure owns the
  matching transition-count alert and the incident record.
- Checked upstream master 65fa1cd61 and release v2026.1023.0 on October 28,
  2026. Neither contains this fork's transport. Retire this carry when upstream
  provides equivalent bounded transport degradation and transition telemetry.

## PER-1216 bounded wake history and dependency-safe transient dispatch

- Checked upstream master `21137db805f8e265178d0293709ec0e6e3f3fc15` and
  release `v2026.1023.0` on 2026-10-28. Native continuation still constructs
  `full_task_history`; query projections do not impose a prompt budget.
- Retain complete persisted snapshots and original board history. Render a
  separate 24 KiB escaped-UTF-8 projection with all human/board direction,
  pending questions, at most five recent agent comments and the latest existing
  run summary as low-trust evidence. Earlier agent history has a native link.
- Oversized human or interaction records require a full thread read before any
  action; never truncate approval text or treat omitted authority as consent.
  Delta baselines and delivered-comment receipts use the actual projection.
- Recheck blocker edges at queued/final dispatch for transient retries, as the
  existing scheduled gate already does. Explicit new user direction keeps its
  existing admission path. Closing blockers uses the existing dependency wake.
- Regression: `scripts/continuation-budget.test.mjs`, native continuation and
  renderer tests. The production image gate runs these on its supported Node.
- Retire this carry when upstream has equivalent bounded projections, intact
  authority/receipts and the transient retry final-dispatch blocker check.

## PER-209 lossless interaction deltas on confirmed session resume

- Compiler gate: keep native interaction fixtures typed to the persisted insert/result
  contracts, including literal version and confirmation prompt/result fields.
  Transpiled runtime tests alone do not validate fixture JSON types.

- Extend the existing native `resumeDelta` with new/changed human responses
  and interaction outcomes, plus explicit removed IDs. Compare complete persisted
  JSON records, including resolver attribution, status and result. Reopened or
  no-longer-human resolutions withdraw earlier human authority; rejections remain
  visible. Do not trim decision text or treat generated outcomes as permission.
- Persist the complete snapshot for every next baseline. A missing or malformed
  component baseline sends that component as a full snapshot. A fresh session
  sends all components in full. Existing company/agent/task scope, identity,
  credential and explicit-fresh guards are unchanged.
- The renderer states snapshot replacement and delta withdrawal semantics, keeps
  human responses in request context and outcome deltas in untrusted evidence.
  Native real-database and renderer regressions cover unchanged large records,
  edits, rejections, resolver-only changes, reopened and mixed-resolver records,
  missing/malformed baselines, foreign tasks and fresh-session fallback.
- Retire this carry when upstream supplies the same lossless per-record delta,
  withdrawal, trust and full-snapshot fallback contract. No OmniGenT/Codex patch,
  limit increase or genuine provider-recovery acceptance is implied.
## PER-316 queued-interrupt restart carry

- Why: a server exit after saving a queued interrupt but before cancellation
  left the original running. Recovery also missed the current indexed issue
  identity and historical `taskId` identity when guarding successor runs.
- Contract: record the original run in the existing durable queue transaction.
  Recovery revalidates company, issue, assignee, actor, current queue and task
  eligibility before retrying only that target through native cancellation.
  Indexed issue identity wins over conflicting legacy context. Targetless old
  receipts cannot gain stop authority. Existing process-stop and admission
  fences remain required; never wait for provider cancellation under issue locks.
- Files: `server/src/routes/issues.ts`, `services/operator-interrupt.ts`, and
  `services/heartbeat/run-control.ts`. Real-database/process regressions live in
  `issue-queued-comments-routes.test.ts`, already part of the image gate.
- Scope: this is not the normal comment-POST replay repair. Automatic resend
  remains disabled until whole-operation replay and staging qualify it.
- Remove when upstream saves original queue interrupt authority and recovers it
  with equivalent indexed/legacy identity and successor safety.

## PER-1009 production carry and recovery conflict corrections

- The rebased readiness route must retain the deployed `c069c7a942` behavior:
  use the existing `persistentDedicatedDb` connection for readiness, never the
  occupied shared query pool. Restore the deployed synthetic and real-database
  regressions, preserving single-flight and the two-second failure deadline.
  The synthetic suite reproduced two failures before the correction.
- Recovery-action upserts must recognize both authorized unique constraints
  inside Drizzle's `cause` chain. Reuse the existing `isUniqueViolation`
  helper rather than introducing another error unwrapper. Unrelated unique
  constraints still propagate. The full image gate exposed four concurrent
  replay failures; deterministic unit coverage reproduced both wrapped
  recovery conflicts before the correction.
- The production image gate includes the real readiness fixture and the
  shared database-error helper tests. No failed test is waived, and no
  production rollout is implied by a focused result.
- Restore the deployed interactions GET read-only regression in the image
  gate. The route already preserves that behavior; restoring its test does
  not reintroduce expired-interaction sweeps or activity writes on reads.
- Reconciliation delivery must acknowledge the exact already committed wake
  before considering task closure or reassignment. Bind the company, owner,
  mutual wake/run IDs, system actor, source issue, recovery action and recorded
  decision; never call wake again for that receipt. Real database regressions
  reproduced four lost-ack failures and then passed all eight selected cases,
  including rejection of mismatched owner, source, decision and actor receipts.
- Wake admission must use its reserved transaction connection for issue,
  routine and responsible-user reads. Run filesystem workspace preflight before
  taking the admission transaction, only for issue wakes with isolated
  workspaces enabled, and revalidate dependencies under the lock. Restore the
  deployed one-connection real-database regression in the production image gate;
  do not compensate for nested acquisition by increasing the pool.
- Remove these carries when upstream retains readiness isolation and uses
  constraint-aware wrapped-error detection in recovery-action upserts, and
  delivery recognizes exact committed acknowledgments without a second wake.
  Retire the admission carry when all transactional wake reads stay on their
  reserved connection and slow filesystem preflight cannot consume it.

## 1. External adapter composer capabilities

- Why: the task composer's model/effort controls use a built-in adapter
  allowlist and hide them for external adapters that publish a catalog.
- Contract: a nonempty adapter model catalog enables model selection; per-model
  `reasoningEfforts` declares effort choices; external adapters use native
  `adapterConfig.model` and `effort`. Built-in keys unchanged. Upstream's
  create-task dialog now uses this same composer, so this also covers it.
- Files: `packages/adapter-utils/src/types.ts`, `ui/src/api/agents.ts`,
  `ui/src/components/task-chat/composer-run-settings.ts`,
  `ComposerRunSettingsPicker.tsx` and both tests.
- Remove when: upstream enables model selection from a nonempty catalog.

## 2. Ignore stale task file-browser navigation

- Why: a file-viewer callback from a task the user has left could navigate the
  user back to it (seen from Inbox).
- Contract: drop search navigation when the current pathname differs from the
  route that created the callback.
- Files: `ui/src/context/FileViewerContext.tsx` and test, `TaskSidePanel.tsx`.
- Remove when: upstream rejects departed-route callbacks.

## 3. Task run membership through indexed lookups (PER-218)

- Why: task run history used `issue_id = X OR EXISTS(activity ...)`, which
  scans every company run. Upstream ebeac833a already ships the
  single-pass context projection, so only the membership half remains.
- Contract: `issueRunIdsCondition` = `id IN (runs with issue_id = X UNION
  activity_log runs for X)`, company-scoped; same membership, no duplicates.
  Used by `activityService.runsForIssue`. The liveness backfill keeps its
  upstream predicate.
- Files: `server/src/services/run-history-query.ts`, `activity.ts`, tests
  `run-history-query*.test.ts` (old/new membership parity on PostgreSQL).
- Remove when: upstream replaces the correlated OR-EXISTS.

## 4. Native Home Lab child delegation (PER-309 / PER-327)

- Why: platform work is delegated to Home Lab from outside its report tree.
- Contract: an authenticated agent with a bound running run may create a todo
  child for the unique active same-company Home Lab from its own running parent
  run, with a native parent blocker. Admission is re-checked under locks inside
  the child-plus-blocker transaction. No new endpoint or grant.
- Files: `server/src/services/home-lab-delegation.ts`, `services/issues.ts`
  (`createChild` transaction), `routes/issues.ts`, two delegation tests.
- Remove when: Home Lab is no longer the shared delegation target, or upstream
  ships equivalent cross-tree delegation.

## 5. Bounded controller drain and admission fence (PER-282, D10)

- D10 re-check: upstream hot restart (`prepareHotRestartShutdown`,
  `reconcileHotRestartAdoption`) covers local child processes that survive a
  same-host restart, using an intent file on local disk. It does not cover a
  Kubernetes rolling update: the new pod is a different process with no shared
  intent file, and upstream's graceful drain interrupts every legacy run with
  `server_shutdown_interrupted`. Upstream has no readiness drain either. So the
  drain is carried; its OmniGenT-specific parts are not.
- Contract: loopback `POST /api/health/drain` (preStop) starts a one-way
  120-second deadline. `/api/health/ready` returns 503 while draining. All
  schedulers and sweeps stop; every queued-to-running claim takes a per-agent
  advisory lock and re-counts running runs in the same transaction. Shutdown
  waits for current finalizers until the deadline, never interrupts or replays
  a run, and force-exits 10 seconds after the deadline.
- Dropped from the old patch: the reaper's `awaiting_external_evidence`
  retention and the OmniGenT lease-loss ownership branches. The PER-966
  liveness worker owns ending external runs.
- Files: `server/src/controller-drain.ts`, `services/run-admission.ts`,
  `shutdown.ts`, `index.ts`, `routes/health.ts`, `services/heartbeat.ts`
  (scheduling suppression), `services/heartbeat/queue.ts` (claim fence),
  `native-runtime/native-review-dispatch.ts`, `controller-drain.test.ts`,
  `scripts/smoke/per282-controller/` (two-controller exercise).
- Deployment coupling: homelab `k8s/paperclip/20-paperclip.yaml` preStop calls
  the drain route; `terminationGracePeriodSeconds: 150` covers 120 + 10 + slack.
- Remove when: upstream drains overlapping controllers without interrupting
  admitted runs.

## 6. Cross-pod ephemeral UI events (PER-282 / PER-619)

- Why: upstream `live-events.ts` is still a process-local EventEmitter; with two
  overlapping pods, browsers on one pod miss the other's updates.
- Contract: one dedicated PostgreSQL LISTEN session per process carries UI
  hints only (business observers stay origin-local). Bounded payloads and
  queue; overflow sends a reset hint that makes clients refetch. Readiness
  requires LISTEN. WebSockets close 1013 on transport loss or reset.
  Upstream's per-event delivery-time authorization (`visibleEvent`) is kept and
  applied to both company and global hints; the 1 MiB slow-reader cap counts
  the pending frame.
- Files: `packages/db/src/index.ts`, `services/live-events.ts`,
  `live-events-transport.ts`, `realtime/live-events-ws.ts`, `index.ts`,
  `routes/health.ts`, `ui/src/context/LiveUpdatesProvider.tsx`, transport
  unit/integration/fault tests, `scripts/smoke/per282-events/`.
- Remove when: upstream ships a cross-instance live-event transport.

## 7. Minimal blocked projection for Attention (PER-716)

- Contract: `listBlockedForAttention` selects only the fields Attention uses
  and keeps the list's order and blocker analysis. It now takes upstream's
  actor `readCondition`, so private-task visibility is unchanged.
- Files: `services/issues.ts`, `services/attention.ts`, attention test.
- Remove when: upstream stops hydrating the full issue list for Attention.

## 8. Decision queue listing reads (PER-715)

- Contract: one company-scoped join per queue instead of two reads per item;
  each item is still authorized normally. At most four queries per listing.
- Files: `services/decision-queues.ts`, `decision-queues-routes.test.ts`.
- Remove when: upstream batches these reads with the same authorization.

## 9. Pending wake comments stay in current events (PER-806)

- Contract: pending wake comments always render once in the wake section;
  only exact history copies are omitted from the displayed continuation.
- Files: `packages/adapter-utils/src/server-utils.ts` and test. The homelab
  OmniGenT adapter must build against this adapter-utils revision.
- Remove when: upstream keeps pending wake bodies exactly once.

## 10. Bounded company refreshes and issue polling (PER-827)

- Contract: company issue/attention invalidations flush at most every 10 s;
  issue details keep 300 ms. Live-run, run-history and browser polling at
  15 s. Attention and issue lists use a private weak ETag.
- Files: `ui/src/lib/query-invalidation-batcher.ts`, `LiveUpdatesProvider.tsx`,
  `pages/IssueDetail.tsx`, `hooks/useTaskBrowsers.ts`,
  `server/src/middleware/private-json-etag.ts`, `routes/attention.ts`,
  `routes/issues.ts`, and three tests.
- Remove when: upstream bounds the same refresh paths.

## 11. Lean recovery and Slack run lookups (PER-826)

- Contract: recovery selects allowlisted context/result keys plus a SHA-256
  fingerprint of the whole context (for the repair race check) instead of the
  full JSON. Failed provider results stay whole. Added
  `reviewPathRecoveryAttempt` to the allowlist for upstream's review-path
  recovery.
- Files: `services/recovery-run-query.ts`, `recovery/service.ts`,
  `slack-conversation-lifecycle.ts`, `recovery-run-query-db.test.ts`.
- Remove when: upstream projects recovery reads.
- Upgrade rule: diff every new `contextSnapshot`/`resultJson` key that
  `recovery/service.ts` reads against the allowlist before carrying.

## 12. Opt-in omission of unused issue-list metadata (PER-826)

- Contract: the UI list client sends `includeReviewAttention=false` and
  `includeUnblockDescriptor=false`; API defaults are unchanged.
- Files: `routes/issues.ts`, `services/issues.ts`,
  `packages/shared/src/types/issue.ts`, `ui/src/api/issues.ts`, two tests.
- Remove when: upstream offers an explicit slim list projection.

## 13. Bounded skills and external model caches (PER-826)

- Contract: process-local, 256 entries. Company skill lists 5 s, partitioned
  by company, actor and query; external adapter models 30 s. Authorization
  runs on every GET. Skill-route writes, skill-service writes and every agent
  lifecycle transaction (create, update, terminate, remove, rollback, hire
  decisions) invalidate before and after the write.
- Files: `server/src/lib/async-ttl-cache.ts`, `services/company-skills-cache.ts`,
  `routes/company-skills.ts`, `services/company-skills.ts`, `services/folders.ts`,
  `services/agent-lifecycle.ts` (transaction wrapper), `adapters/registry.ts`,
  `routes/agents.ts`, four tests.
- Remove when: upstream caches these with tenant boundaries and invalidation.

## 14. Reconcile obsolete holds without resuming blocked work (PER-894)

- Contract: the board can reconcile a failed recoverable legacy turn's hold
  while the issue stays `blocked` on a real dependency. Delivery is recorded
  as `not_requested`; nothing is woken or replayed. Live work, competing
  actions and dependency races are rejected under locks.
- Files: `routes/issues.ts`, `services/execution-projection.ts`,
  `services/execution-recovery-resolution.ts` (`deliverContinuation` option),
  `issue-recovery-actions.test.ts`.
- Remove when: upstream reconciles settled holds without forcing `todo`.
  (Upstream 976cdc77e lists settled holds; it does not change this.)

## 15. Test timeouts under cluster load

- Raises embedded-PostgreSQL setup timeouts in five test files so the image
  gate is stable on shared BuildKit nodes. Test-only.
- PER-1498 image qualification exposed a three-second process-start poll in the
  real Stop fixture. Wait up to ten seconds for preparation, release fixture
  gates even when startup fails, and clear unused one-shot Stop mocks between
  cases. Explicit slow-preparation cases preserve the cancellation assertions.
  Server image gates report each case and stop at the first failure, so one
  failed fixture cannot hide behind hours of later cleanup timeouts.

## 16. Image gate

- `Dockerfile` stage `luma-patch-tests` (after `build`): full typecheck, token
  gates and every suite named above. `production` copies `/app` from it.
- Remove when: the fork carries no patches.

## 17. Core external-run liveness (PER-966)

- Why: a lost controller or quiet remote session must not occupy a run slot forever,
  and a retry must not repeat work with unknown outcomes.
- Contract: explicit turn-scoped dispatch handles, database progress/alive/deadline
  clocks, bounded read-only probes, confirmed-gone recovery, probe-gated observe-only
  takeover and observer-epoch/version fencing. Terminal transitions persist the
  epoch and provider-stop intent together; a claimed outbox retries cleanup.
  Unknown and deadline endings require reconciliation, never automatic replay.
  Confirmed-gone wakes preserve pending question/approval and dependency gates;
  one durable deferred receipt keeps recovery context until the gate is resolved.
  Release redelivery rechecks those gates; stranded admission retains receipt identity.
  Observer setup always releases lease renewal on failure. Configuration lookup,
  probe and stop each have a ten-second bound, including never-settling lookups.
  Prepared/submission-unknown handles become eligible for a probe after ten minutes.
  Completion transfers cleanup-event authority only from its accepted terminal row.
  Direct-Stop no-work accounting requires the exact settlement receipt and epoch.
  Newer recovery coalesces older input-free receipts; saved human input is retained.
- Confirmed-stop integration (PER-1011): operator cancellation retains its hold
  until a fresh original-turn probe returns gone/settled. Reconciliation and
  the existing keyed release outbox commit together; a retained proof prevents
  a lost ACK from stopping a reused session. The bounded cutover CLI defaults
  to read-only and reports unprovable sources. Ordinary task gates still apply.
- Files: adapter-utils contract, database migration `0452_run_liveness` (renumbered from `0355_run_liveness` without changing the SQL),
  `services/heartbeat/external-run-state.ts`, `external-run-liveness.ts`,
  runtime/output/completion/lifecycle/recovery/queue integration, controller lease,
  `server/src/index.ts`, and their PostgreSQL and unit regression suites.
- PER-1009 / PER-1016 deferred-wake repair: an unlocked todo/in_progress issue
  retries its oldest saved wake after two minutes via normal queue admission.
  The issue lock fences competing sweeps; pending approval/question cards,
  dependencies, Stop, active no-replay holds and outstanding cleanup still gate it.
  Regression: `server/src/__tests__/heartbeat-stranded-wakes-db.test.ts`, included
  in `luma-patch-tests` (real PostgreSQL, refreshed updated_at, concurrent sweeps).
  Upstream recheck: `391dd15ff` recovers released comment queues but still filters
  for comment IDs or interaction responses; plain assignment wakes remain absent.
- PER-1009 reconciled user wakes adopt the exact pending native outbox decision
  under the issue lock. Admission retains the original conversation, authenticated
  comment provenance and fresh-session intent atomically with the successor.
  Lost acknowledgements reuse that successor. A newer accepted source invalidates
  obsolete delivery without changing its recorded outcomes or current ownership.
  A no-continuation decision remains no-dispatch. Board, session-preparation,
  explicit-continuation and history regressions are mandatory image-gate inputs.
- PER-1009 recovery repair: parent-child membership never creates dependency links.
  Recovery retires obsolete actions without mutating a newer accepted source.
  The remaining review-wait status repair locks the issue, compares source version,
  timestamp and ownership, and rechecks active paths and explicit links in the
  same transaction. Terminal dependency history is retained.
  Board reconciliation settles only older same-company/issue/cause/run/owner
  duplicate holds without workspace or existing delivery evidence. One selected
  action retains continuation ownership and its existing idempotency key.
  Regression suites: heartbeat-process-recovery and issue-recovery-actions,
  including a real lock-wait race, board resolution and lost-ACK admission.
- Production carry audit (PER-1009): preserve the net changes through production
  `12e3abaf98baa25ae58bf53dcc3f4d10594b6293` without restoring obsolete observer,
  admission-suspension or observer-retirement controllers. The split heartbeat
  modules retain claimed-lease adoption, isolated renewal pools, queued-comment
  delivery acknowledgements and staleness checks. Queue priority is governed by
  PER-1117 below, not a client-path exception.
  Retain scoped comment attribution, default projects, whole-note audit identity,
  typed routing-child cleanup, managed-compression provenance, owner handback,
  bounded readiness, attention/dashboard queries and UI refresh/read receipts.
  Upstream work-signal ownership, indexed issue identity, authorization and the
  split-module boundaries remain authoritative. The private migration 0294 was
  absent from the final production tree and is not reintroduced; lifecycle uses
  migration 0355. Completion timing follows explicit runtime/completion contracts,
  not an obsolete post-return controller assertion. Reattached completion uses a
  new local monotonic origin, never the old process clock.
  Regression fixtures model current query chains, indexed issue_id and encoded
  JWTs rather than public dotted domains. Access-hidden agents still receive 404.
  All carried changed server suites, UI read/refresh suites and Node checks are
  registered in the existing image gate; no existing gate is removed.
- Deployment coupling: PER-1009 owns the schema-gated old-controller drain,
  OmniGenT adapter, parked-wake cutover, real staging matrix and combined release.
  Do not deploy the rebased fork before those gates pass.
- Remove when: upstream owns the same durable remote-run lifecycle.

- Owned terminal completion transfers cleanup-event authority before fallible post-terminal effects; the real-database cleanup regression preserves the warning after a completion exception without granting stale observers a new epoch.

## Delivered comment revisions before questions (PER-316)

- Why: the current question guard reads only the initial run snapshot. An
  authenticated external comment delivery records a durable acknowledgement,
  but a later question still receives `newer_comment_not_delivered`.
- Scope: reread the source run under the issue/run fence and accept only its
  server-owned acknowledged receipt for the exact current comment revision.
  Delivery and ordered native steering record that revision. A fresh delivery
  can refresh an old versionless receipt; a question write cannot.
- Preserve unread/later/edited direction, foreign-run, pending/failed and invalid
  receipt rejection; do not mutate the launch snapshot or approve anything.
- Regression: real delivery-to-question route plus receipt negative controls in
  the complete interaction service suite, both retained in the image gate.
  Current-base red proof and limits are in
  `docs/incidents/2026-10-25-paperclip-comment-delivery.md`.
- Remove when upstream delivers the same revision-bound acknowledgement guard.

## Bounded delivery and control-failure telemetry (PER-316)

- Why: verify the comment latency target and distinguish an observed lease loss
  from an adapter-reported disposition failure without exposing task data.
- Contract: middleware starts before idle admission, parsing and authorization.
  Histograms use fixed methods, registered route templates and status only,
  with a 300 ms bucket and bounded overflow. Scrapes do not observe themselves.
  Process-local counters record one controller abort or one committed
  `paperclip_disposition_failed` terminal transition, not refused CAS writes.
- Regression: metrics and real comment-router response/error tests, controller
  lease expiry and lifecycle stale/replayed failure tests in the image gate.
- This adds the private scrape surface only. Production ingress exclusion,
  monitoring configuration and live verification must land together.
- Remove when equivalent upstream telemetry supplies these exact acceptance
  measurements and bounded, non-sensitive labels.

## Homelab-owned settings (not fork patches)

- Database indexes in `luma-homelab` `k8s/paperclip/70-db-indexes.yaml`
  (secret-redaction lookup, effective issue, creation source). Compare with
  upstream migrations on every upgrade before removing.
- PostgreSQL `jit: off` in `k8s/paperclip/10-cnpg.yaml` (PER-288/289).
- The OmniGenT adapter and `register-adapter.sh` live in
  `luma-homelab/services/paperclip`, not in this fork.

## Dependency-install worker budget (PER-1033)

- Why: BuildKit OCI RUN hides cgroup resources on the private builder. Node
  sees 24 physical CPUs while the pod has six CPUs and 6 GiB; pnpm 9.15.4
  starts 23 workers and the dependency stage exits 137.
- Contract: the existing resolution and frozen installs run through
  `scripts/pnpm-resource-budget.mjs`. Visible cgroup limits or explicit build
  allocations size the worker pool; hidden allocations fail with a clear
  request for build arguments, never a physical-host fallback. No dependency,
  lifecycle-script, lockfile, release-test or independent-build concurrency
  semantics change.
- Regression: `scripts/pnpm-resource-budget.test.mjs`, registered in
  `luma-patch-tests`; real deps-stage evidence and integration instructions
  are in `docs/incidents/2026-10-18-dependency-build-memory.md` and
  `doc/DOCKER.md`.
- Remove when: the pinned package manager detects the actual build allocation
  and its resource use fits the allotted builder capacity without this wrapper.


## PER-968 exhausted disposition status repair

- Ordinary `issueService.update` status writes refuse the exact active
  board-owned exhausted disposition escalation while holding both source and
  action locks. Checkout/release, conversation transitions and wake admission
  share the same guard. Board PATCH/comment and native service callers cannot commit
  a status mutation and leave that escalation stranded.
- The existing recovery resolve endpoint accepts an optional board-only
  `statusRepair` snapshot. It repairs blocked, in_progress or todo source
  drift to todo only for that exact action and unchanged original owner.
  Policy, dependencies, pending cards/approvals and execution gates stay intact.
- Recovery creates its blocked source hold before publishing the exhausted board
  action, under the same source-locked transaction. The status guard has no
  system bypass; subsequent writes still refuse that exact escalation.
  Source then action locks and action snapshot validation preserve a concurrent
  resolution. Coverage resolution compares observed ownership and fingerprint
  so stale agent-owned evidence cannot settle a newer board escalation.
- Resolution and source status commit together. Exact replay is read-only and
  rejects a newer source/action decision. A durable action-evidence intent uses
  ordinary `issue_commented` admission, exact-key deduplication, and the saved
  task session. No fresh-session flag or recovery-mode projection is introduced.
- Regression: `server/src/__tests__/issue-recovery-actions.test.ts` (PER-968
  cases, including assembled admission and lost acknowledgement). API contract:
  `doc/guarded-status-repair.md`. Remove when upstream provides atomic status
  refusal/repair, guarded replay and durable normal same-session continuation.
- Upstream checked at `67aa87a93bb1bbc4559105497863f541f9fb4e9b` (2026-10-25).
  Its resolve path still requires a blocked source; no equivalent guard exists.


## PER-1117 queued issue priority across readiness classes

- Ready issue runs use critical, high, medium, low priority, then queued time.
  Neither in-progress status nor a client-blocking dependency path overrides
  explicit issue priority. Non-issue runs retain FIFO in their existing group.
- Readiness grouping, claim-time dependency/authority/approval checks, start
  locks and active run concurrency remain unchanged. Running work is not preempted.
- Regression: the existing real-PostgreSQL dependency-scheduling table now
  includes older low in-progress versus later critical work, high client blockers
  versus critical internal work, equal-priority FIFO and no-preemption assertions.
- Upstream checked at 1fbbef45a on 2026-10-26: its queue still ranks in-progress
  status ahead of priority. Remove when upstream provides strict priority-first
  ordering among ready issue runs and these regression cases pass unchanged.
## PER-316 normal comment POST operation replay

- Why: the normal issue-comment route performed interrupt and transition side effects before `addComment` applied its client-request-key dedupe. A replay could therefore stop a successor even when the response was 201 or 409.
- Contract: keyed human comments use the issue-row lock to bind company, issue, user, request key, body, attachments, presentation/metadata, and reopen/resume/interrupt flags. The supported plain/attachment path commits the comment, immutable receipt, audit row, fast-response request, and exact original-target interrupt wake together. Exact replay returns the saved comment. Conflicting input returns 409 before any new side effect. Interrupt delivery reuses the existing run-control and process-identity gates.
- Compatibility: legacy comments without a durable receipt can return only the exact existing content and attachment set; their control flags are never replayed. Unsupported transition, review/auto-approval, closed-workspace, Paperclip Runner interrupt, and unassigned variants keep their first-request route behavior but receive a fingerprinted retry-disabled receipt where the issue has an assignee. A receipt left in `started` state after an uncertain result rejects replay rather than granting fresh stop authority. Unassigned requests cannot use the existing wake receipt table and remain unqualified.
- Files: `server/src/routes/issues.ts` and `server/src/__tests__/issue-queued-comments-routes.test.ts`.
- Verification: real-database/process replay, conflicting-control/attachment, concurrency, original-target, and rollback checks are being run on this branch. No image, deployment, or production acceptance is implied.
- Remove when upstream provides equivalent whole-operation request receipts and successor-safe interrupt recovery.

## PER-316 bounded saved-direction fairness

- Why: the stranded deferred-wake sweep repeatedly chose the oldest fifty
  requests. A safely Stop-held batch could permanently hide a runnable later
  receipt. Stamping only after comment/interaction checks also missed generic,
  duplicate-task and missing-interaction early returns.
- Contract: retain the existing eligibility predicate and fifty-row bound. In a
  short transaction, select by persisted `updatedAt`, requested time and ID,
  skip locked wake rows, and stamp every selected row using database time.
  Commit before ordinary admission. This is an attempt cursor, not a delivery
  claim, a new retry permission or a substitute for admission deduplication.
- Keep Stop, owner, company, input, budget, approval, dependency, active-work and
  process-stop guards unchanged. No receipt deletion, cap increase, live saved
  work replay, or stopped-task reassignment repair is included.
- Upstream checked at `1fbbef45a8d399771add7a27a04b12f3a20e264c` on
  2026-10-26. Its updated-time ordering is useful precedent, but its stamp is
  still after an early missing-interaction return; the fork's generic path
  requires all-selected rotation too. Unrelated upstream admission changes are
  not imported by this carry.
- Regression: `server/src/services/heartbeat/queue.test.ts` uses real PostgreSQL
  and real release admission for fifty acknowledged Stops followed by one valid
  task message, including concurrent sweep instances and session preservation.
  Stable ties, generic and missing-interaction returns, queue recreation, and
  locked-receipt/joined-task isolation are separate controls.
- Remove when upstream supplies bounded persisted rotation for every selected
  path with equivalent concurrency and unchanged admission protections.

## PER-316 / PER-1199 release composition

- Compose replay-safe comment source through `5e558ed96` with the recovery,
  keepalive and priority fixes at `4b80d2e2`. Port the separate string route
  registrations from `2d3b63cee` so private metrics retain both route templates.
- Preserve the existing stale-release, exact Stop, concurrency and run-budget
  regressions. Do not import the later PER-626 status-projection policy into
  this release. Its failed broad composition is retained in the task evidence.
- Honor `retry_exhausted` when setup releases execution. Generic immediate
  recovery must not grant temporary database or workspace setup a second
  automatic retry budget. Unknown provider outcomes remain held.
- Regression: `heartbeat/run-completion.test.ts` reproduces the exhausted
  pre-dispatch database case. The nine-file focused gate passes 238 tests,
  including the complete comment-route, metrics, readiness and recovery suites.
- Remove these carries when upstream provides equivalent replay-safe route
  receipts, attributed metrics and setup retry-exhaustion enforcement.

## Routine coalescing against open idle issues (PER-1310)

- Upstream paperclipai/paperclip#7926 (open); fix PR #4770 was closed
  unmerged. `coalesce_if_active` treated a routine issue as active only while
  a heartbeat run was live, so a blocked issue whose run had finished was
  invisible and every fire created a duplicate (22 open "Alert digest"
  issues on 2026-11-03). `findLiveExecutionIssue` and
  `listLiveIssueByRoutineIds` now treat any open, visible execution issue as
  active.
- Regression: routines-service "coalesces into an open but idle routine issue
  instead of duplicating it"; routines-service plus routine-status-reconciliation
  pass 94/94.
- Remove when upstream ships equivalent open-issue coalescing.

## Bound the server build compiler (PER-1507)

- The exact-source production build reached the server compilation step, then
  the 6 GiB BuildKit daemon was OOMKilled. Node's heap setting does not constrain
  the Go-based TypeScript compiler. Keep the failed build and live termination
  receipt in the ticket evidence.
- Apply the existing typecheck budget, `GOMEMLIMIT=3GiB GOMAXPROCS=2`, to the
  server build command too. Keep every production build and regression gate;
  do not raise daemon limits or turn off checks.
- Verification is the full exact-source production target, not an overlay test.
  Its replacement build must pass before release. No runtime setting changes.
- Remove when the standard server build enforces an equivalent compiler budget.

## Isolate queued claim database failures (PER-1310)

- A non-HTTP exception from one queued claim previously escaped the recovery
  loop and prevented later agents from being processed. Preserve the existing
  permanent 403 cancellation and recoverable HTTP rejection paths. Log other
  failures with bounded SQLSTATE, safe IDs and a constant error category, never
  raw query text, parameters or driver messages. Failed queued rows remain
  retryable.
- Claims include post-commit bookkeeping. Re-read the run after an exception;
  only a verified queued row permits scanning later rows for that agent. A
  committed or unreadable claim stops that agent scan without resetting or
  dispatching uncertain work. Other agents continue. Existing transactional
  run admission and orphan recovery retain concurrency and recovery authority.
- Real-Postgres trigger regressions cover SQLSTATE 23505 and XX000 before
  commit, continued same-agent and other-agent execution, queued wake retention,
  exactly-once dispatch after the trigger is removed, safe logs, and a
  post-commit wake-bookkeeping failure that is not replayed. The two original
  cases fail on the deployed base; the reviewed candidate passes 102/102 with
  the existing routine coalescing and status-reconciliation suites.
- Cross-provider Fable 5.2 review identified uncertain post-commit claims and
  insufficient diagnostics. The state check, post-commit regression, error-level
  log and bounded SQLSTATE address those findings. Retry exhaustion was not
  added: the task requires recoverable rows to remain available, and this
  change must not cancel admitted work on an unknown failure.
- Add these three suites to the production image gate. Reuse the existing
  open-idle-issue coalescing carry above rather than duplicating it.
- Remove when upstream isolates queued claim failures with equivalent
  uncertain-outcome safety. Upstream master and v2026.1106.0 still rethrow
  non-HTTP claim errors at inspection. The required 24-hour live routine
  observation is a separate acceptance gate, not established by these tests.

## Measured server compiler budget (PER-1498)

The previous 3 GiB Go soft limit did not make the server graph fit a 6 GiB
builder. A baseline-only disposable typecheck also reached OOM, and disabling
declaration emission did not repair it. The candidate full server compilation
passed with a 6 GiB Go budget in a 12 GiB disposable container. Its cgroup peak
was 7,790,120,960 bytes. Keep Node and Go limits separate.

Server build and serial workspace typecheck now use the same 6 GiB Go budget.
Publish through the existing isolated image-CI job with its 10 GiB container
limit. Do not use the shared 6 GiB daemon for this image. The complete image
gate remains mandatory. No runtime authorization changes or test removals are
part of this build correction. This supersedes the earlier PER-1507 budget.

## Dedicated approval-page browser controls (PER-1498)

The test-only human login page now exposes the existing native sign-out API.
The approval page links to that control. Sign-out failure is not reported as
success, and ending a login does not answer or stop the original card.
Approval results and expected browser refusals have readable phone-width
HTML pages. Tool callers retain the JSON error contract and HTTP status.

The native credential tests prove that signing out invalidates that session's
old form without changing the card or its audit, while a different session
and ordinary local-board routes remain usable. The existing revocation test
also checks browser HTML and tool JSON refusal representations. The first
disposable browser fixture exposed the missing control and unreadable errors;
the follow-up GUI campaign remains a separate release prerequisite. Its
390 CSS-pixel check found small native buttons, so the login and decision
controls now have 44-pixel minimum heights and wrap within the viewport.
This presentation-only follow-up needs its own browser check.

This extends our own disabled-by-default synthetic approval candidate. It
does not alter global authentication, standing approvals, enrollment scope,
agent answer authority, or the requirement for Corey's own live test answer.

Verification: the predecessor passed full server compilation with declaration
emission. The sign-out candidate passed 73 native tests and 14 proof checks.
The touch-target follow-up does not change request or authorization logic.
Full exact-source image qualification and final browser acceptance remain
separate prerequisites. Disposable native-test cleanup was verified.
