import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTINUITY_SCHEMA_VERSION,
  ContinuityValidationError,
  assertNoDuplicateOperation,
  createContinuityOperation,
  deserializeContinuityEnvelope,
  serializeContinuityEnvelope,
  transitionContinuityOperation,
  transitionContinuityDraft,
  type ServerConfirmationEvidence,
  validateAccountScope,
  validateContinuityEnvelope,
  validateOperationDependencies,
  type ContinuityEnvelope,
  type ContinuityAccountScope,
  type ContinuityOperation,
} from '../src/services/continuity/continuityContracts';
import { createInitialWorkspace } from '../src/store/workspaceController';

const now = '2026-12-18T00:00:00.000Z';
const supabaseScope: ContinuityAccountScope = { mode: 'supabase', providerUserId: 'user-a' };
const localScope: ContinuityAccountScope = { mode: 'local', localAccountId: 'local-user-a' };

function expectThrow(fn: () => unknown): void {
  let thrown = false;
  try { fn(); } catch (error) {
    thrown = true;
    assert.ok(error instanceof ContinuityValidationError);
  }
  assert.equal(thrown, true);
}

function expectNoThrow(fn: () => unknown): void {
  fn();
}

function operation(scope = supabaseScope, operationId = 'op-1'): ContinuityOperation {
  return createContinuityOperation({
    operationId,
    accountScope: scope,
    operation: {
      type: 'approve_proposal',
      value: { messageId: 'message-1', proposalId: 'proposal-1', expectedVersion: 1 },
    },
    createdAt: now,
    dependencyIds: [],
  });
}

function serverEvidence(op: ContinuityOperation, overrides: Partial<ServerConfirmationEvidence> = {}): ServerConfirmationEvidence {
  return {
    source: 'server', verified: true, reference: 'rpc-audit-1', authenticatedProviderUserId: 'user-a',
    operationId: op.operationId, operationType: op.operation.type, entity: { type: 'proposal', id: 'proposal-1' }, serverConfirmedAt: now, ...overrides,
  };
}

function envelope(scope = supabaseScope): ContinuityEnvelope {
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    accountScope: scope,
    createdAt: now,
    updatedAt: now,
    lastServerSnapshot: {
      workspace: createInitialWorkspace(scope.mode === 'supabase' ? scope.providerUserId! : scope.localAccountId!, 'test@example.com'),
      capturedAt: now,
      lastSuccessfulSyncAt: now,
      source: scope.mode,
      freshness: 'current',
    },
    transactionDrafts: [],
    nemoMessageDrafts: [],
    operations: [],
    conflicts: [],
    storageMetadata: { lastWriteAt: now, lastSuccessfulSyncAt: now, corruptionState: 'healthy' },
  };
}

test('account scope requires provider identity for Supabase and local identity for local mode', () => {
  assert.deepEqual(validateAccountScope(supabaseScope), supabaseScope);
  assert.deepEqual(validateAccountScope(localScope), localScope);
  expectThrow(() => validateAccountScope({ mode: 'supabase', localAccountId: 'wrong' }));
  expectThrow(() => validateAccountScope({ mode: 'local', providerUserId: 'wrong' }));
  expectThrow(() => validateAccountScope({ mode: 'supabase' }));
});

test('lifecycle preserves operation identity and requires server evidence', () => {
  const drafted = operation();
  const validated = transitionContinuityOperation(drafted, { type: 'validate_locally' });
  const waiting = transitionContinuityOperation(validated, { type: 'wait_for_network' });
  const sending = transitionContinuityOperation(waiting, { type: 'begin_send', at: now });
  assert.equal(sending.operationId, drafted.operationId);
  assert.equal(sending.retryCount, 1);
  expectThrow(() => transitionContinuityOperation(sending, { type: 'confirm_server', evidence: { source: 'server', reference: '' } as never }));
  const confirmed = transitionContinuityOperation(sending, { type: 'confirm_server', evidence: serverEvidence(sending) });
  assert.equal(confirmed.outcome, 'server_confirmed');
  assert.equal(confirmed.operationId, drafted.operationId);
});

test('unknown execution outcome cannot be retried automatically and can only become confirmed with evidence', () => {
  const sending = transitionContinuityOperation(transitionContinuityOperation(operation(), { type: 'validate_locally' }), { type: 'begin_send', at: now });
  const unknown = transitionContinuityOperation(sending, { type: 'execution_outcome_unknown' });
  assert.equal(unknown.outcome, 'execution_outcome_unknown');
  expectThrow(() => transitionContinuityOperation(unknown, { type: 'wait_for_network' }));
  expectThrow(() => transitionContinuityOperation(unknown, { type: 'begin_send', at: now }));
  assert.equal(transitionContinuityOperation(unknown, { type: 'confirm_server', evidence: serverEvidence(unknown, { reference: 'status-read-1' }) }).outcome, 'server_confirmed');
});

test('discarded and confirmed operations cannot be changed by stale local transitions', () => {
  const discarded = transitionContinuityOperation(operation(), { type: 'discard' });
  assert.equal(discarded.outcome, 'explicitly_discarded');
  expectThrow(() => transitionContinuityOperation(discarded, { type: 'confirm_server', evidence: serverEvidence(discarded, { reference: 'late' }) }));
  const confirmed = transitionContinuityOperation(
    transitionContinuityOperation(transitionContinuityOperation(operation(), { type: 'validate_locally' }), { type: 'begin_send', at: now }),
    { type: 'confirm_server', evidence: serverEvidence(operation(), { reference: 'rpc-audit-2' }) },
  );
  expectThrow(() => transitionContinuityOperation(confirmed, { type: 'discard' }));
});

test('server confirmation evidence is bound to trusted identity and exact operation fields', () => {
  const sending = transitionContinuityOperation(transitionContinuityOperation(operation(), { type: 'validate_locally' }), { type: 'begin_send', at: now });
  expectThrow(() => transitionContinuityOperation(sending, { type: 'confirm_server', evidence: { source: 'server', reference: 'arbitrary' } as never }));
  expectThrow(() => transitionContinuityOperation(sending, { type: 'confirm_server', evidence: serverEvidence(sending, { authenticatedProviderUserId: 'user-b' }) }));
  expectThrow(() => transitionContinuityOperation(sending, { type: 'confirm_server', evidence: serverEvidence(sending, { operationId: 'other-op' }) }));
  expectThrow(() => transitionContinuityOperation(sending, { type: 'confirm_server', evidence: serverEvidence(sending, { entity: { type: 'transaction', id: 'entity-1' } }) }));
  const confirmed = transitionContinuityOperation(sending, { type: 'confirm_server', evidence: serverEvidence(sending) });
  assert.equal(confirmed.outcome, 'server_confirmed');
  assert.equal(confirmed.serverConfirmation?.operationId, sending.operationId);
});

test('local deserialization cannot assert server confirmation without matching evidence', () => {
  const source = envelope();
  const sending = transitionContinuityOperation(transitionContinuityOperation(operation(), { type: 'validate_locally' }), { type: 'begin_send', at: now });
  source.operations = [{ ...sending, outcome: 'server_confirmed' }];
  expectThrow(() => validateContinuityEnvelope(source));
  source.operations = [{ ...sending, outcome: 'server_confirmed', serverConfirmation: serverEvidence(sending) }];
  assert.equal(validateContinuityEnvelope(source).operations[0].outcome, 'server_confirmed');
});

test('duplicate operations and unknown dependencies are rejected', () => {
  const first = operation();
  expectThrow(() => assertNoDuplicateOperation([first], first));
  const dependent = { ...operation(supabaseScope, 'op-2'), dependencyIds: ['missing'] };
  expectThrow(() => validateOperationDependencies([dependent], dependent));
  expectNoThrow(() => validateOperationDependencies([first, { ...dependent, dependencyIds: ['op-1'] }], { ...dependent, dependencyIds: ['op-1'] }));
});

test('envelopes round-trip and reject malformed, cross-account, duplicate, and unsupported data', () => {
  const source = envelope();
  source.operations = [operation()];
  const encoded = serializeContinuityEnvelope(source);
  assert.deepEqual(deserializeContinuityEnvelope(encoded), source);
  expectThrow(() => deserializeContinuityEnvelope('{not-json'));
  expectThrow(() => validateContinuityEnvelope({ ...source, schemaVersion: 99 }));
  expectThrow(() => validateContinuityEnvelope({ ...source, accountScope: localScope }));
  expectThrow(() => validateContinuityEnvelope({ ...source, operations: [operation(), operation()] }));
  expectThrow(() => validateContinuityEnvelope({ ...source, lastServerSnapshot: { ...source.lastServerSnapshot!, workspace: createInitialWorkspace('other-user', 'other@example.com') } }));
});

test('snapshot freshness is explicit and no partial envelope is accepted', () => {
  const stale = envelope();
  stale.lastServerSnapshot!.freshness = 'stale';
  assert.equal(validateContinuityEnvelope(stale).lastServerSnapshot?.freshness, 'stale');
  const missing = { ...stale, operations: undefined };
  expectThrow(() => validateContinuityEnvelope(missing));
});

test('draft lifecycle preserves identity, supports restore/edit/submit, and rejects stale discard', () => {
  const draft = {
    draftId: 'draft-1', accountScope: supabaseScope, kind: 'expense' as const, amountText: '100', category: 'Food',
    description: 'Coffee', occurredAt: '2026-12-18', createdAt: now, updatedAt: now, status: 'created' as const,
  };
  const restored = transitionContinuityDraft(draft, { type: 'restore', at: now });
  const edited = transitionContinuityDraft(restored, { type: 'edit', at: now });
  const submitted = transitionContinuityDraft(edited, { type: 'submit', at: now });
  assert.equal(submitted.draftId, draft.draftId);
  assert.equal(submitted.status, 'submitted');
  expectThrow(() => transitionContinuityDraft(submitted, { type: 'discard', at: now }));
  const discarded = transitionContinuityDraft(draft, { type: 'discard', at: now });
  assert.equal(discarded.status, 'discarded');
});
