/** Server-authored context. Each message retains its author and trust boundary. */
export interface ExecutionContinuationEnvelope {
  version: 1;
  promptProjection?: ExecutionContinuationEnvelope;
  companyId: string;
  issueId: string;
  trigger: {
    reason: string;
    interactionId: string | null;
    sourceRunId: string | null;
  };
  originCommentIds: string[];
  objective: string;
  objectiveSource?: {
    kind: "comment" | "description" | "title";
    id: string;
    revision: string | null;
  };
  messages: Array<{
    id: string;
    authorType: string;
    authorId: string | null;
    /** Run-authored Local CLI comments retain user attribution but are not human direction. */
    createdByRunId?: string | null;
    body: string;
    createdAt: string;
    updatedAt: string;
    deleted: boolean;
    sourceTrust: unknown;
  }>;
  /** Only direct human resolutions, projected from server-owned resolver columns. */
  humanResponses?: Array<{
    id: string;
    kind: string;
    status: string;
    resolvedByUserId: string;
    resolvedAt: string;
    result: unknown;
  }>;
  /** Server-authorized Chief attestations, never authenticated human responses.
   * The envelope supplies company/task scope. Card records use the native card id;
   * per-item winners use a stable composite id plus interactionId/itemId.
   * Only exactQuote within scope represents user direction, not generated result text.
   */
  relayedResponses?: Array<{
    id: string;
    /** Native card and item IDs for independently scoped verdict winners. */
    interactionId?: string;
    itemId?: string;
    kind: string;
    status: string;
    resolvedByAgentId: string;
    resolvedByRunId: string | null;
    resolvedAt: string;
    representedUserId: string;
    sourceSessionId: string;
    sourceMessageId: string;
    exactQuote: string;
    scope: string;
    result: unknown;
  }>;
  interactionOutcomes: Array<{
    id: string;
    kind: string;
    status: string;
    result: unknown;
  }>;
  /** Only valid when resuming the provider session associated with this run. */
  resumeDelta?: {
    baseRunId: string;
    messages: ExecutionContinuationEnvelope["messages"];
    /** Omitted component means its prior baseline is unknown: send a snapshot. */
    humanResponses?: {
      updated: NonNullable<ExecutionContinuationEnvelope["humanResponses"]>;
      removedIds: string[];
    };
    relayedResponses?: {
      updated: NonNullable<ExecutionContinuationEnvelope["relayedResponses"]>;
      removedIds: string[];
    };
    interactionOutcomes?: {
      updated: ExecutionContinuationEnvelope["interactionOutcomes"];
      removedIds: string[];
    };
  };
  recoveryOutcomes?: Array<{ recoveryActionId: string; decision: unknown }>;
  completedWork: string | null;
  /** Start a new turn from history; never replay prior tool calls automatically. */
  interruptedRunId?: string;
  /** Completed mutations are context, never instructions to replay them. */
  completedActions?: Array<{
    runId: string;
    receiptId: string;
    operationId: string;
    result: unknown;
  }>;
  pendingInteractions?: Array<{ id: string; kind: string; title: string | null; payload: unknown }>;
  /** Verified snapshots attached separately to the new workspace. Paths are
   * relative to the new working directory and include a provenance record. */
  recoveredFiles?: Array<{ operationId: string; sourceRunId: string; path: string }>;
  /** A fresh attempt starts from committed files. The previous attempt's local
   * directory is retained unmodified at this absolute path; changedFiles lists
   * its uncommitted paths (bounded) so the agent can recover that work. */
  priorWorkspace?: {
    sourceRunId: string;
    path: string;
    branchName: string | null;
    changedFilesKnown: boolean;
    changedFileCount: number;
    changedFiles: string[];
  };
  unresolvedInteractionIds: string[];
  coverage: {
    kind: "full_task_history" | "task_history_delta" | "bounded_task_history";
    omittedAgentCommentCount?: number;
    historyPath?: string;
    requiresThreadFetch?: boolean;
    pendingInteractionCount?: number;
    baseRunId?: string;
    throughCommentId: string | null;
    summaryThroughCommentId: null;
  };
}
