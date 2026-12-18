import {
  assertNoDuplicateOperation,
  ContinuityValidationError,
  createContinuityOperation,
  transitionContinuityOperation,
  validateServerConfirmationEvidence,
  validateOperationDependencies,
  type ContinuityAccountScope,
  type ContinuityOperation,
  type ServerConfirmationEvidence,
} from './continuityContracts';
import {
  loadContinuityEnvelope,
  updateContinuityEnvelope,
  type ContinuityStorage,
} from './continuitySnapshotStorage';

export type OperationEligibility =
  | { kind: 'blocked'; reason: string; requiresReview: true }
  | { kind: 'eligible'; maxRetries: number };

/**
 * Conservative production policy. No current operation has a contract that
 * proves both idempotency and pre-execution failure, so nothing is auto-sent.
 * The injectable policy seam exists for a future operation with those proofs.
 */
export function evaluateContinuityOperationEligibility(operation: ContinuityOperation): OperationEligibility {
  switch (operation.operation.type) {
    case 'approve_proposal':
    case 'reject_proposal':
      return { kind: 'blocked', reason: 'Financial proposal actions require explicit online user approval or rejection.', requiresReview: true };
    case 'create_transaction':
    case 'update_transaction':
    case 'delete_transaction':
      return { kind: 'blocked', reason: 'Financial record writes do not yet have a verified offline idempotency contract.', requiresReview: true };
    case 'send_nemo_message':
      return { kind: 'blocked', reason: 'A lost response could follow server persistence; no safe pre-execution retry proof exists.', requiresReview: true };
  }
}

export type SyncExecutionResult =
  | { kind: 'authoritative_success'; evidence: ServerConfirmationEvidence }
  | { kind: 'proven_pre_execution_failure'; reason: string }
  | { kind: 'validation_failure'; reason: string }
  | { kind: 'authentication_failure'; reason: string }
  | { kind: 'unknown'; reason: string };

export type ClassifiedSyncResult =
  | { outcome: 'server_confirmed'; evidence: ServerConfirmationEvidence }
  | { outcome: 'retryable_pre_execution_failure'; reason: string }
  | { outcome: 'conflict_requires_review'; reason: string }
  | { outcome: 'execution_outcome_unknown'; reason: string }
  | { outcome: 'authentication_required'; reason: string };

export function classifySyncExecution(result: SyncExecutionResult, retryCount: number, maxRetries: number, operation?: ContinuityOperation, auth?: ContinuitySyncAuth): ClassifiedSyncResult {
  if (result.kind === 'authoritative_success') {
    if (!operation || !auth || auth.mode !== 'supabase' || !validateServerConfirmationEvidence(operation, result.evidence) || result.evidence.authenticatedProviderUserId !== auth.userId) throw new ContinuityValidationError('Authoritative synchronization evidence is missing, untrusted, or does not match the authenticated operation.');
    return { outcome: 'server_confirmed', evidence: result.evidence };
  }
  if (result.kind === 'proven_pre_execution_failure' && retryCount < maxRetries) return { outcome: 'retryable_pre_execution_failure', reason: result.reason };
  if (result.kind === 'proven_pre_execution_failure') return { outcome: 'conflict_requires_review', reason: `Retry limit reached: ${result.reason}` };
  if (result.kind === 'validation_failure') return { outcome: 'conflict_requires_review', reason: result.reason };
  if (result.kind === 'authentication_failure') return { outcome: 'authentication_required', reason: result.reason };
  return { outcome: 'execution_outcome_unknown', reason: result.reason };
}

export interface ContinuitySyncAuth {
  userId: string;
  authEpoch: number;
  mode: 'supabase' | 'local';
}

export interface ContinuitySyncDependencies {
  scope: ContinuityAccountScope;
  getAuth: () => ContinuitySyncAuth | null;
  refreshAuth?: () => Promise<ContinuitySyncAuth | null>;
  storage?: ContinuityStorage;
  now?: () => string;
  maxRetries?: number;
  eligibility?: (operation: ContinuityOperation) => OperationEligibility;
  execute?: (operation: ContinuityOperation, auth: ContinuitySyncAuth) => Promise<SyncExecutionResult>;
}

export interface ContinuitySyncReport {
  status: 'nothing_to_do' | 'blocked' | 'synchronized' | 'partial' | 'authentication_required';
  attempted: string[];
  confirmed: string[];
  blocked: Array<{ operationId: string; reason: string }>;
  needsReview: Array<{ operationId: string; reason: string }>;
}

const syncQueues = new Map<string, Promise<ContinuitySyncReport>>();

function isCurrent(auth: ContinuitySyncAuth | null, deps: ContinuitySyncDependencies, expected: ContinuitySyncAuth): boolean {
  return Boolean(auth && auth.userId === expected.userId && auth.authEpoch === expected.authEpoch && auth.mode === expected.mode && deps.scope.mode === auth.mode && (auth.mode === 'supabase' ? deps.scope.providerUserId === auth.userId : deps.scope.localAccountId === auth.userId));
}

async function synchronizeInternal(deps: ContinuitySyncDependencies): Promise<ContinuitySyncReport> {
  const report: ContinuitySyncReport = { status: 'nothing_to_do', attempted: [], confirmed: [], blocked: [], needsReview: [] };
  let initialAuth = deps.getAuth();
  if (!initialAuth && deps.refreshAuth) initialAuth = await deps.refreshAuth();
  if (!initialAuth || !isCurrent(initialAuth, deps, initialAuth)) return { ...report, status: 'authentication_required' };
  const envelope = await loadContinuityEnvelope(deps.scope, deps.storage);
  if (!envelope) return report;
  const pending = [...envelope.operations]
    .filter((operation) => operation.outcome === 'waiting_for_network' || operation.outcome === 'retryable_pre_execution_failure')
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.operationId.localeCompare(right.operationId));
  if (pending.length === 0) return report;

  for (const operation of pending) {
    const auth = deps.getAuth();
    if (!auth || !isCurrent(auth, deps, initialAuth)) return { ...report, status: 'authentication_required' };
    try {
      validateOperationDependencies(envelope.operations, operation);
    } catch (error) {
      report.needsReview.push({ operationId: operation.operationId, reason: error instanceof Error ? error.message : 'Dependency validation failed.' });
      continue;
    }
    const dependencies = operation.dependencyIds
      .map((id) => envelope.operations.find((item) => item.operationId === id));
    if (dependencies.some((dependency) => !dependency || dependency.outcome !== 'server_confirmed')) {
      report.needsReview.push({ operationId: operation.operationId, reason: 'A required dependency is not server-confirmed.' });
      continue;
    }
    const eligibility = (deps.eligibility ?? evaluateContinuityOperationEligibility)(operation);
    if (eligibility.kind === 'blocked' || !deps.execute) {
      const reason = eligibility.kind === 'blocked' ? eligibility.reason : 'No safe operation executor is configured.';
      await updateContinuityEnvelope(deps.scope, (current) => ({
        ...current,
        operations: current.operations.map((item) => item.operationId === operation.operationId ? transitionContinuityOperation(item, { type: 'block_for_review' }) : item),
      }), deps.storage);
      report.blocked.push({ operationId: operation.operationId, reason });
      continue;
    }
    if (operation.retryCount >= eligibility.maxRetries) {
      report.needsReview.push({ operationId: operation.operationId, reason: 'Retry limit reached.' });
      continue;
    }
    const sendingAt = (deps.now ?? (() => new Date().toISOString()))();
    const sending = transitionContinuityOperation(operation, { type: 'begin_send', at: sendingAt });
    await updateContinuityEnvelope(deps.scope, (current) => ({ ...current, operations: current.operations.map((item) => item.operationId === operation.operationId ? sending : item) }), deps.storage);
    report.attempted.push(operation.operationId);
    let result: SyncExecutionResult;
    try {
      result = await deps.execute(operation, auth);
    } catch (error) {
      result = { kind: 'unknown', reason: error instanceof Error ? error.message : 'Synchronization outcome is unknown.' };
    }
    if (!isCurrent(deps.getAuth(), deps, initialAuth)) return { ...report, status: 'authentication_required' };
    const classified = classifySyncExecution(result, sending.retryCount, eligibility.maxRetries, sending, initialAuth);
    if (classified.outcome === 'authentication_required') return { ...report, status: 'authentication_required' };
    const next = classified.outcome === 'server_confirmed'
      ? transitionContinuityOperation(sending, { type: 'confirm_server', evidence: classified.evidence })
      : classified.outcome === 'retryable_pre_execution_failure'
        ? transitionContinuityOperation(sending, { type: 'retryable_pre_execution_failure' })
        : classified.outcome === 'execution_outcome_unknown'
          ? transitionContinuityOperation(sending, { type: 'execution_outcome_unknown' })
          : transitionContinuityOperation(sending, { type: 'conflict', classification: 'server_rejected' });
    await updateContinuityEnvelope(deps.scope, (current) => ({ ...current, operations: current.operations.map((item) => item.operationId === operation.operationId ? next : item) }), deps.storage);
    if (classified.outcome === 'server_confirmed') report.confirmed.push(operation.operationId);
    else report.needsReview.push({ operationId: operation.operationId, reason: 'reason' in classified ? classified.reason : 'Synchronization requires review.' });
  }
  report.status = report.confirmed.length > 0 && report.blocked.length + report.needsReview.length === 0 ? 'synchronized' : report.confirmed.length > 0 ? 'partial' : report.blocked.length > 0 ? 'blocked' : 'partial';
  return report;
}

export async function synchronizeContinuityOperations(deps: ContinuitySyncDependencies): Promise<ContinuitySyncReport> {
  const key = `${deps.scope.mode}:${deps.scope.providerUserId ?? deps.scope.localAccountId}`;
  const previous = syncQueues.get(key) ?? Promise.resolve({ status: 'nothing_to_do', attempted: [], confirmed: [], blocked: [], needsReview: [] } as ContinuitySyncReport);
  const run = previous.catch(() => undefined).then(() => synchronizeInternal(deps));
  syncQueues.set(key, run);
  try { return await run; } finally { if (syncQueues.get(key) === run) syncQueues.delete(key); }
}

export async function queueContinuityOperation(scope: ContinuityAccountScope, operation: ContinuityOperation, storage?: ContinuityStorage): Promise<ContinuityOperation> {
  if (operation.accountScope.mode !== scope.mode || operation.accountScope.providerUserId !== scope.providerUserId || operation.accountScope.localAccountId !== scope.localAccountId) throw new ContinuityValidationError('Operation scope does not match queue scope.');
  const queued = transitionContinuityOperation(transitionContinuityOperation(operation, { type: 'validate_locally' }), { type: 'wait_for_network' });
  const saved = await updateContinuityEnvelope(scope, (current) => {
    assertNoDuplicateOperation(current.operations, queued);
    return { ...current, operations: [...current.operations, queued] };
  }, storage);
  return saved.operations.find((item) => item.operationId === queued.operationId)!;
}

export async function discardContinuityOperation(scope: ContinuityAccountScope, operationId: string, storage?: ContinuityStorage): Promise<ContinuityOperation | null> {
  let discarded: ContinuityOperation | null = null;
  await updateContinuityEnvelope(scope, (current) => ({
    ...current,
    operations: current.operations.map((operation) => {
      if (operation.operationId !== operationId) return operation;
      discarded = transitionContinuityOperation(operation, { type: 'discard' });
      return discarded;
    }),
  }), storage);
  return discarded;
}
