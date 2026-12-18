import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createContinuityOperation,
  type ServerConfirmationEvidence,
  type ContinuityOperation,
} from '../src/services/continuity/continuityContracts';
import {
  classifySyncExecution,
  evaluateContinuityOperationEligibility,
  queueContinuityOperation,
  synchronizeContinuityOperations,
} from '../src/services/continuity/continuitySync';
import { loadContinuityEnvelope } from '../src/services/continuity/continuitySnapshotStorage';

const now = '2026-12-18T00:00:00.000Z';
const scope = { mode: 'supabase' as const, providerUserId: 'user-a' };

function memoryStorage() {
  const values = new Map<string, string>();
  return { values, getItem: async (key: string) => values.get(key) ?? null, setItem: async (key: string, value: string) => { values.set(key, value); } };
}

function operation(id = 'op-1'): ContinuityOperation {
  return createContinuityOperation({
    operationId: id,
    accountScope: scope,
    operation: { type: 'send_nemo_message', value: { clientMessageId: `client-${id}`, content: 'Review my spending' } },
    createdAt: now,
    dependencyIds: [],
  });
}

const auth = { userId: 'user-a', authEpoch: 1, mode: 'supabase' as const };

function serverEvidence(op: ContinuityOperation, overrides: Partial<ServerConfirmationEvidence> = {}): ServerConfirmationEvidence {
  return { source: 'server', verified: true, reference: `server-${op.operationId}`, authenticatedProviderUserId: 'user-a', operationId: op.operationId, operationType: op.operation.type, entity: { type: 'message', id: op.operation.type === 'send_nemo_message' ? op.operation.value.clientMessageId : op.operationId }, serverConfirmedAt: now, ...overrides };
}

test('production eligibility blocks all current operation types conservatively', () => {
  const decision = evaluateContinuityOperationEligibility(operation());
  assert.ok(decision.kind === 'blocked');
  assert.equal(decision.requiresReview, true);
});

test('default synchronization blocks queued work without executing or changing financial records', async () => {
  const storage = memoryStorage();
  await queueContinuityOperation(scope, operation(), storage);
  let executions = 0;
  const report = await synchronizeContinuityOperations({ scope, getAuth: () => auth, storage, execute: async (op) => { executions += 1; return { kind: 'authoritative_success', evidence: serverEvidence(op, { reference: 'must-not-run' }) }; } });
  assert.equal(executions, 0);
  assert.equal(report.status, 'blocked');
  assert.equal(report.blocked.length, 1);
  assert.equal((await loadContinuityEnvelope(scope, storage))?.operations[0].outcome, 'blocked_requires_review');
});

test('classification requires authoritative evidence and protects unknown outcomes', () => {
  const op = operation();
  let rejected = false;
  try { classifySyncExecution({ kind: 'authoritative_success', evidence: serverEvidence(op, { entity: { type: 'proposal', id: 'wrong' } }) }, 0, 2, op, auth); } catch { rejected = true; }
  assert.equal(rejected, true);
  assert.equal(classifySyncExecution({ kind: 'authoritative_success', evidence: serverEvidence(op) }, 0, 2, op, auth).outcome, 'server_confirmed');
  assert.equal(classifySyncExecution({ kind: 'proven_pre_execution_failure', reason: 'rejected before send' }, 0, 2).outcome, 'retryable_pre_execution_failure');
  assert.equal(classifySyncExecution({ kind: 'proven_pre_execution_failure', reason: 'rejected before send' }, 2, 2).outcome, 'conflict_requires_review');
  assert.equal(classifySyncExecution({ kind: 'unknown', reason: 'connection dropped' }, 0, 2).outcome, 'execution_outcome_unknown');
  assert.equal(classifySyncExecution({ kind: 'authentication_failure', reason: 'expired' }, 0, 2).outcome, 'authentication_required');
});

test('a proven pre-execution retry is bounded and then requires review', async () => {
  const storage = memoryStorage();
  await queueContinuityOperation(scope, operation('retry-op'), storage);
  let executions = 0;
  const deps = {
    scope,
    getAuth: () => auth,
    storage,
    maxRetries: 2,
    eligibility: () => ({ kind: 'eligible' as const, maxRetries: 2 }),
    execute: async () => { executions += 1; return { kind: 'proven_pre_execution_failure' as const, reason: 'connection rejected before execution' }; },
  };
  const first = await synchronizeContinuityOperations(deps);
  assert.equal(first.needsReview.length, 1);
  assert.equal((await loadContinuityEnvelope(scope, storage))?.operations[0].outcome, 'retryable_pre_execution_failure');
  const second = await synchronizeContinuityOperations(deps);
  assert.equal(second.needsReview.length, 1);
  assert.equal(executions, 2);
  assert.equal((await loadContinuityEnvelope(scope, storage))?.operations[0].outcome, 'conflict_requires_review');
});

test('unknown execution outcome is terminal for automatic synchronization', async () => {
  const storage = memoryStorage();
  await queueContinuityOperation(scope, operation('unknown-op'), storage);
  let executions = 0;
  const deps = {
    scope,
    getAuth: () => auth,
    storage,
    eligibility: () => ({ kind: 'eligible' as const, maxRetries: 2 }),
    execute: async () => { executions += 1; return { kind: 'unknown' as const, reason: 'response lost after submission' }; },
  };
  await synchronizeContinuityOperations(deps);
  await synchronizeContinuityOperations(deps);
  assert.equal(executions, 1);
  assert.equal((await loadContinuityEnvelope(scope, storage))?.operations[0].outcome, 'execution_outcome_unknown');
});

test('account changes and concurrent sync attempts cannot send stale work twice', async () => {
  const storage = memoryStorage();
  await queueContinuityOperation(scope, operation('account-op'), storage);
  let currentAuth = auth;
  let executions = 0;
  const deps = {
    scope,
    getAuth: () => currentAuth,
    storage,
    eligibility: () => ({ kind: 'eligible' as const, maxRetries: 2 }),
    execute: async (op: ContinuityOperation) => { executions += 1; currentAuth = { ...auth, userId: 'user-b', authEpoch: 2 }; return { kind: 'authoritative_success' as const, evidence: serverEvidence(op, { reference: 'late' }) }; },
  };
  const [first, second] = await Promise.all([synchronizeContinuityOperations(deps), synchronizeContinuityOperations(deps)]);
  assert.equal(executions, 1);
  assert.equal(first.status, 'authentication_required');
  assert.equal(second.status, 'authentication_required');
  assert.equal((await loadContinuityEnvelope(scope, storage))?.operations[0].outcome, 'sending');
});
