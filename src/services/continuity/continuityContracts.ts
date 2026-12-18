import type { TransactionKind } from '../../types/domain';
import type { UserWorkspaceData } from '../../store/workspaceController';

export const CONTINUITY_SCHEMA_VERSION = 1 as const;

export type ContinuityMode = 'supabase' | 'local';
export type SnapshotSource = 'supabase' | 'local';
export type SnapshotFreshness = 'current' | 'stale' | 'unavailable';
export type ContinuityDraftStatus = 'created' | 'edited' | 'restored' | 'submitted' | 'discarded';

export interface ContinuityAccountScope {
  mode: ContinuityMode;
  /** Authoritative provider identity. Required for Supabase mode. */
  providerUserId?: string;
  /** Stable device-local account identity. Required for local mode. */
  localAccountId?: string;
}

export interface ContinuityServerSnapshot {
  workspace: UserWorkspaceData;
  capturedAt: string;
  lastSuccessfulSyncAt: string | null;
  source: SnapshotSource;
  freshness: SnapshotFreshness;
}

export interface TransactionDraft {
  draftId: string;
  accountScope: ContinuityAccountScope;
  kind: TransactionKind;
  amountText: string;
  category: string;
  description: string;
  occurredAt: string;
  accountId?: string;
  destinationAccountId?: string;
  savingsGoalId?: string;
  createdAt: string;
  updatedAt: string;
  status: ContinuityDraftStatus;
}

export interface NemoMessageDraft {
  draftId: string;
  accountScope: ContinuityAccountScope;
  clientMessageId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  status: ContinuityDraftStatus;
}

export type DraftTransition =
  | { type: 'edit'; at: string }
  | { type: 'restore'; at: string }
  | { type: 'submit'; at: string }
  | { type: 'discard'; at: string };

export type ContinuityOperationType =
  | 'create_transaction'
  | 'update_transaction'
  | 'delete_transaction'
  | 'send_nemo_message'
  | 'approve_proposal'
  | 'reject_proposal';

export interface CreateTransactionOperationPayload {
  kind: TransactionKind;
  amount: number;
  currency: string;
  category: string;
  description: string;
  occurredAt: string;
  accountId?: string;
  destinationAccountId?: string;
  savingsGoalId?: string;
}

export interface UpdateTransactionOperationPayload {
  transactionId: string;
  patch: Partial<Pick<
    CreateTransactionOperationPayload,
    'kind' | 'amount' | 'currency' | 'category' | 'description' | 'occurredAt' |
      'accountId' | 'destinationAccountId' | 'savingsGoalId'
  >>;
}

export interface DeleteTransactionOperationPayload {
  transactionId: string;
}

export interface SendNemoMessageOperationPayload {
  clientMessageId: string;
  content: string;
}

export interface ProposalOperationPayload {
  messageId: string;
  proposalId: string;
  expectedVersion: number;
}

export type ContinuityOperationPayload =
  | { type: 'create_transaction'; value: CreateTransactionOperationPayload }
  | { type: 'update_transaction'; value: UpdateTransactionOperationPayload }
  | { type: 'delete_transaction'; value: DeleteTransactionOperationPayload }
  | { type: 'send_nemo_message'; value: SendNemoMessageOperationPayload }
  | { type: 'approve_proposal'; value: ProposalOperationPayload }
  | { type: 'reject_proposal'; value: ProposalOperationPayload };

export type ContinuityOutcome =
  | 'drafted'
  | 'locally_validated'
  | 'waiting_for_network'
  | 'sending'
  | 'server_confirmed'
  | 'retryable_pre_execution_failure'
  | 'conflict_requires_review'
  | 'blocked_requires_review'
  | 'execution_outcome_unknown'
  | 'explicitly_discarded';

export interface ContinuityOperation {
  operationId: string;
  accountScope: ContinuityAccountScope;
  operation: ContinuityOperationPayload;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt: string | null;
  retryCount: number;
  dependencyIds: string[];
  outcome: ContinuityOutcome;
  payloadFingerprint?: string;
  serverConfirmation?: ServerConfirmationEvidence;
}

export type ConflictClassification =
  | 'stale_entity'
  | 'proposal_version'
  | 'ownership'
  | 'dependency'
  | 'server_rejected';

export interface ContinuityConflict {
  conflictId: string;
  operationId: string;
  entity: { type: ContinuityOperationType; id: string };
  localIntent: { operationId: string; type: ContinuityOperationType; summary: string };
  serverReference: { kind: 'entity' | 'proposal' | 'message' | 'unknown'; id: string };
  classification: ConflictClassification;
  resolution: 'unresolved' | 'kept_server' | 'kept_local' | 'discarded';
}

export interface ContinuityStorageMetadata {
  lastWriteAt: string;
  lastSuccessfulSyncAt: string | null;
  corruptionState: 'healthy' | 'unavailable' | 'corrupt';
}

export interface ContinuityEnvelope {
  schemaVersion: typeof CONTINUITY_SCHEMA_VERSION;
  accountScope: ContinuityAccountScope;
  createdAt: string;
  updatedAt: string;
  lastServerSnapshot: ContinuityServerSnapshot | null;
  transactionDrafts: TransactionDraft[];
  nemoMessageDrafts: NemoMessageDraft[];
  operations: ContinuityOperation[];
  conflicts: ContinuityConflict[];
  storageMetadata: ContinuityStorageMetadata;
}

export interface ServerConfirmationEvidence {
  source: 'server';
  reference: string;
  authenticatedProviderUserId: string;
  operationId: string;
  operationType: ContinuityOperationType;
  entity: { type: 'transaction' | 'budget' | 'savings_goal' | 'message' | 'proposal'; id: string };
  serverConfirmedAt: string;
  verified: true;
}

export type ContinuityTransition =
  | { type: 'validate_locally' }
  | { type: 'wait_for_network' }
  | { type: 'begin_send'; at: string }
  | { type: 'confirm_server'; evidence: ServerConfirmationEvidence }
  | { type: 'retryable_pre_execution_failure' }
  | { type: 'conflict'; classification: ConflictClassification }
  | { type: 'block_for_review' }
  | { type: 'execution_outcome_unknown' }
  | { type: 'discard' };

export class ContinuityValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContinuityValidationError';
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validTimestamp(value: unknown): value is string {
  return nonEmpty(value) && Number.isFinite(Date.parse(value));
}

function validScope(scope: unknown): scope is ContinuityAccountScope {
  if (!scope || typeof scope !== 'object') return false;
  const value = scope as ContinuityAccountScope;
  if (value.mode === 'supabase') return nonEmpty(value.providerUserId) && !value.localAccountId;
  if (value.mode === 'local') return nonEmpty(value.localAccountId) && !value.providerUserId;
  return false;
}

function sameScope(left: ContinuityAccountScope, right: ContinuityAccountScope): boolean {
  return left.mode === right.mode &&
    left.providerUserId === right.providerUserId &&
    left.localAccountId === right.localAccountId;
}

function expectedEntityIdentity(operation: ContinuityOperation): { type: ServerConfirmationEvidence['entity']['type']; id?: string } {
  if (operation.operation.type === 'send_nemo_message') return { type: 'message', id: operation.operation.value.clientMessageId };
  if (operation.operation.type === 'approve_proposal' || operation.operation.type === 'reject_proposal') return { type: 'proposal', id: operation.operation.value.proposalId };
  if (operation.operation.type === 'update_transaction' || operation.operation.type === 'delete_transaction') return { type: 'transaction', id: operation.operation.value.transactionId };
  return { type: 'transaction' };
}

export function validateServerConfirmationEvidence(operation: ContinuityOperation, evidence: unknown): evidence is ServerConfirmationEvidence {
  if (!evidence || typeof evidence !== 'object') return false;
  const value = evidence as Partial<ServerConfirmationEvidence>;
  if (value.source !== 'server' || value.verified !== true || !nonEmpty(value.reference) || !nonEmpty(value.authenticatedProviderUserId) || !nonEmpty(value.operationId) || value.operationId !== operation.operationId || value.operationType !== operation.operation.type || !validTimestamp(value.serverConfirmedAt)) return false;
  if (!value.entity || typeof value.entity !== 'object' || !nonEmpty(value.entity.id)) return false;
  const expected = expectedEntityIdentity(operation);
  if (value.entity.type !== expected.type || (expected.id !== undefined && value.entity.id !== expected.id)) return false;
  if (operation.accountScope.mode === 'supabase' && value.authenticatedProviderUserId !== operation.accountScope.providerUserId) return false;
  if (operation.accountScope.mode === 'local') return false;
  return true;
}

function validOperationPayload(payload: unknown): payload is ContinuityOperationPayload {
  if (!payload || typeof payload !== 'object') return false;
  const value = payload as ContinuityOperationPayload;
  if (!['create_transaction', 'update_transaction', 'delete_transaction', 'send_nemo_message', 'approve_proposal', 'reject_proposal'].includes(value.type)) return false;
  if (!value.value || typeof value.value !== 'object') return false;
  if (value.type === 'create_transaction') {
    const p = value.value as CreateTransactionOperationPayload;
    return (p.kind === 'income' || p.kind === 'expense') && typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount > 0 && nonEmpty(p.currency) && nonEmpty(p.category) && nonEmpty(p.description) && nonEmpty(p.occurredAt);
  }
  if (value.type === 'update_transaction') {
    const p = value.value as UpdateTransactionOperationPayload;
    if (!nonEmpty(p.transactionId) || !p.patch || typeof p.patch !== 'object') return false;
    const patch = p.patch as Record<string, unknown>;
    if (patch.kind !== undefined && patch.kind !== 'income' && patch.kind !== 'expense') return false;
    if (patch.amount !== undefined && (typeof patch.amount !== 'number' || !Number.isFinite(patch.amount) || patch.amount <= 0)) return false;
    return Object.entries(patch).every(([key, item]) => ['kind', 'amount', 'currency', 'category', 'description', 'occurredAt', 'accountId', 'destinationAccountId', 'savingsGoalId'].includes(key) && (item === undefined || typeof item === 'string' || typeof item === 'number'));
  }
  if (value.type === 'delete_transaction') return nonEmpty((value.value as DeleteTransactionOperationPayload).transactionId);
  if (value.type === 'send_nemo_message') return nonEmpty((value.value as SendNemoMessageOperationPayload).clientMessageId) && nonEmpty((value.value as SendNemoMessageOperationPayload).content);
  const p = value.value as ProposalOperationPayload;
  return nonEmpty(p.messageId) && nonEmpty(p.proposalId) && Number.isInteger(p.expectedVersion) && p.expectedVersion >= 1;
}

export function validateAccountScope(scope: unknown): ContinuityAccountScope {
  if (!validScope(scope)) throw new ContinuityValidationError('Continuity account scope is invalid or incomplete.');
  return scope;
}

export function createContinuityOperation(input: Omit<ContinuityOperation, 'outcome' | 'lastAttemptAt' | 'retryCount' | 'updatedAt'> & { outcome?: ContinuityOutcome; updatedAt?: string }): ContinuityOperation {
  validateAccountScope(input.accountScope);
  if (!nonEmpty(input.operationId) || !validTimestamp(input.createdAt) || (input.updatedAt !== undefined && !validTimestamp(input.updatedAt))) throw new ContinuityValidationError('Operation identity and timestamps are required.');
  if (!validOperationPayload(input.operation)) throw new ContinuityValidationError('Operation payload is invalid.');
  if (input.dependencyIds.some((id) => !nonEmpty(id) || id === input.operationId)) throw new ContinuityValidationError('Operation dependencies must be non-empty and cannot include the operation itself.');
  if (input.outcome && input.outcome !== 'drafted') throw new ContinuityValidationError('New continuity operations must begin in drafted state.');
  return { ...input, outcome: 'drafted', updatedAt: input.updatedAt ?? input.createdAt, lastAttemptAt: null, retryCount: 0 };
}

export function transitionContinuityDraft<T extends { status: ContinuityDraftStatus; updatedAt: string }>(draft: T, transition: DraftTransition): T {
  if (!validTimestamp(transition.at)) throw new ContinuityValidationError('Draft transition timestamp is invalid.');
  if (draft.status === 'submitted' || draft.status === 'discarded') throw new ContinuityValidationError(`Draft cannot transition from ${draft.status}.`);
  if (transition.type === 'edit' && (draft.status === 'created' || draft.status === 'edited' || draft.status === 'restored')) return { ...draft, status: 'edited', updatedAt: transition.at };
  if (transition.type === 'restore' && (draft.status === 'created' || draft.status === 'edited' || draft.status === 'restored')) return { ...draft, status: 'restored', updatedAt: transition.at };
  if (transition.type === 'submit' && (draft.status === 'created' || draft.status === 'edited' || draft.status === 'restored')) return { ...draft, status: 'submitted', updatedAt: transition.at };
  if (transition.type === 'discard' && (draft.status === 'created' || draft.status === 'edited' || draft.status === 'restored')) return { ...draft, status: 'discarded', updatedAt: transition.at };
  throw new ContinuityValidationError(`Invalid draft transition from ${draft.status} using ${transition.type}.`);
}

export function assertNoDuplicateOperation(operations: readonly ContinuityOperation[], operation: ContinuityOperation): void {
  if (operations.some((item) => item.operationId === operation.operationId)) throw new ContinuityValidationError(`Duplicate continuity operation: ${operation.operationId}.`);
}

export function validateOperationDependencies(operations: readonly ContinuityOperation[], operation: ContinuityOperation): void {
  const known = new Set(operations.map((item) => item.operationId));
  for (const dependencyId of operation.dependencyIds) {
    if (!known.has(dependencyId)) throw new ContinuityValidationError(`Unknown operation dependency: ${dependencyId}.`);
  }
}

export function transitionContinuityOperation(operation: ContinuityOperation, transition: ContinuityTransition): ContinuityOperation {
  const current = operation.outcome;
  if (transition.type === 'discard') {
    if (current === 'server_confirmed') throw new ContinuityValidationError('A server-confirmed operation cannot be discarded as unfinished work.');
    return { ...operation, outcome: 'explicitly_discarded' };
  }
  if (current === 'explicitly_discarded' || current === 'server_confirmed') throw new ContinuityValidationError(`Operation cannot transition from ${current}.`);
  if (transition.type === 'validate_locally' && current === 'drafted') return { ...operation, outcome: 'locally_validated' };
  if (transition.type === 'wait_for_network' && (current === 'drafted' || current === 'locally_validated' || current === 'retryable_pre_execution_failure')) return { ...operation, outcome: 'waiting_for_network' };
  if (transition.type === 'begin_send' && (current === 'locally_validated' || current === 'waiting_for_network' || current === 'retryable_pre_execution_failure')) {
    if (!validTimestamp(transition.at)) throw new ContinuityValidationError('Send timestamp is invalid.');
    return { ...operation, outcome: 'sending', lastAttemptAt: transition.at, updatedAt: transition.at, retryCount: operation.retryCount + 1 };
  }
  if (transition.type === 'confirm_server' && (current === 'sending' || current === 'execution_outcome_unknown')) {
    if (!validateServerConfirmationEvidence(operation, transition.evidence)) throw new ContinuityValidationError('Server confirmation evidence is missing, untrusted, or does not match the operation.');
    return { ...operation, outcome: 'server_confirmed', serverConfirmation: transition.evidence, updatedAt: transition.evidence.serverConfirmedAt };
  }
  if (transition.type === 'retryable_pre_execution_failure' && current === 'sending') return { ...operation, outcome: 'retryable_pre_execution_failure' };
  if (transition.type === 'conflict' && current === 'sending') return { ...operation, outcome: 'conflict_requires_review' };
  if (transition.type === 'block_for_review' && (current === 'drafted' || current === 'locally_validated' || current === 'waiting_for_network' || current === 'retryable_pre_execution_failure')) return { ...operation, outcome: 'blocked_requires_review' };
  if (transition.type === 'execution_outcome_unknown' && current === 'sending') return { ...operation, outcome: 'execution_outcome_unknown' };
  throw new ContinuityValidationError(`Invalid transition from ${current} using ${transition.type}.`);
}

function validWorkspaceSnapshot(snapshot: unknown): snapshot is UserWorkspaceData {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const value = snapshot as UserWorkspaceData;
  return Boolean(value.profile && nonEmpty(value.profile.id) && Array.isArray(value.accounts) && Array.isArray(value.incomeSources) && Array.isArray(value.transactions) && Array.isArray(value.budgets) && Array.isArray(value.savingsGoals) && Array.isArray(value.statementJobs) && Array.isArray(value.chatMessages) && value.onboarding);
}

export function validateContinuityEnvelope(value: unknown): ContinuityEnvelope {
  if (!value || typeof value !== 'object') throw new ContinuityValidationError('Continuity envelope must be an object.');
  const envelope = value as Partial<ContinuityEnvelope>;
  if (envelope.schemaVersion !== CONTINUITY_SCHEMA_VERSION) throw new ContinuityValidationError('Unsupported continuity envelope schema version.');
  const accountScope = validateAccountScope(envelope.accountScope);
  if (!validTimestamp(envelope.createdAt) || !validTimestamp(envelope.updatedAt)) throw new ContinuityValidationError('Continuity envelope timestamps are invalid.');
  if (!Array.isArray(envelope.transactionDrafts) || !Array.isArray(envelope.nemoMessageDrafts) || !Array.isArray(envelope.operations) || !Array.isArray(envelope.conflicts)) throw new ContinuityValidationError('Continuity envelope collections are invalid.');
  for (const draft of envelope.transactionDrafts) {
    if (!draft || !nonEmpty(draft.draftId) || !validScope(draft.accountScope) || !sameScope(draft.accountScope, accountScope) || (draft.kind !== 'income' && draft.kind !== 'expense') || typeof draft.amountText !== 'string' || typeof draft.category !== 'string' || typeof draft.description !== 'string' || !nonEmpty(draft.occurredAt) || !validTimestamp(draft.createdAt) || !validTimestamp(draft.updatedAt) || !['created', 'edited', 'restored', 'submitted', 'discarded'].includes(draft.status)) throw new ContinuityValidationError('Transaction draft is invalid.');
  }
  for (const draft of envelope.nemoMessageDrafts) {
    if (!draft || !nonEmpty(draft.draftId) || !validScope(draft.accountScope) || !sameScope(draft.accountScope, accountScope) || !nonEmpty(draft.clientMessageId) || !nonEmpty(draft.content) || !validTimestamp(draft.createdAt) || !validTimestamp(draft.updatedAt) || !['created', 'edited', 'restored', 'submitted', 'discarded'].includes(draft.status)) throw new ContinuityValidationError('Nemo message draft is invalid.');
  }
  if (envelope.lastServerSnapshot !== null) {
    const snapshot = envelope.lastServerSnapshot;
    if (!snapshot || !validWorkspaceSnapshot(snapshot.workspace) || !validTimestamp(snapshot.capturedAt) || (snapshot.lastSuccessfulSyncAt !== null && !validTimestamp(snapshot.lastSuccessfulSyncAt)) || !['supabase', 'local'].includes(snapshot.source) || !['current', 'stale', 'unavailable'].includes(snapshot.freshness)) throw new ContinuityValidationError('Continuity server snapshot is invalid.');
    if (!sameScope(accountScope, snapshot.source === 'supabase' ? { mode: 'supabase', providerUserId: snapshot.workspace.profile.id } : { mode: 'local', localAccountId: snapshot.workspace.profile.id })) throw new ContinuityValidationError('Snapshot scope does not match the continuity envelope.');
  }
  for (const operation of envelope.operations) {
    if (!operation || !nonEmpty(operation.operationId) || !validScope(operation.accountScope) || !sameScope(operation.accountScope, accountScope) || !validOperationPayload(operation.operation) || !validTimestamp(operation.createdAt) || !validTimestamp(operation.updatedAt) || (operation.lastAttemptAt !== null && !validTimestamp(operation.lastAttemptAt)) || !Number.isInteger(operation.retryCount) || operation.retryCount < 0 || !Array.isArray(operation.dependencyIds) || !['drafted', 'locally_validated', 'waiting_for_network', 'sending', 'server_confirmed', 'retryable_pre_execution_failure', 'conflict_requires_review', 'blocked_requires_review', 'execution_outcome_unknown', 'explicitly_discarded'].includes(operation.outcome)) throw new ContinuityValidationError('Continuity operation is invalid.');
    if (operation.outcome === 'server_confirmed' && !validateServerConfirmationEvidence(operation, operation.serverConfirmation)) throw new ContinuityValidationError('Server-confirmed operations require matching trusted server evidence.');
    if (operation.outcome !== 'server_confirmed' && operation.serverConfirmation !== undefined) throw new ContinuityValidationError('Server evidence cannot be attached to an unconfirmed operation.');
  }
  const operationIds = new Set(envelope.operations.map((operation) => operation.operationId));
  for (const conflict of envelope.conflicts) {
    if (!conflict || !nonEmpty(conflict.conflictId) || !nonEmpty(conflict.operationId) || !operationIds.has(conflict.operationId) || !conflict.entity || !nonEmpty(conflict.entity.id) || !validOperationPayload({ type: conflict.entity.type, value: conflict.entity.type === 'approve_proposal' || conflict.entity.type === 'reject_proposal' ? { messageId: conflict.entity.id, proposalId: conflict.entity.id, expectedVersion: 1 } : conflict.entity.type === 'send_nemo_message' ? { clientMessageId: conflict.entity.id, content: 'conflict' } : conflict.entity.type === 'create_transaction' ? { kind: 'expense', amount: 1, currency: 'INR', category: 'conflict', description: 'conflict', occurredAt: '2026-01-01' } : conflict.entity.type === 'update_transaction' ? { transactionId: conflict.entity.id, patch: {} } : { transactionId: conflict.entity.id } }) || !conflict.localIntent || conflict.localIntent.operationId !== conflict.operationId || !nonEmpty(conflict.localIntent.summary) || !conflict.serverReference || !nonEmpty(conflict.serverReference.id) || !['entity', 'proposal', 'message', 'unknown'].includes(conflict.serverReference.kind) || !['stale_entity', 'proposal_version', 'ownership', 'dependency', 'server_rejected'].includes(conflict.classification) || !['unresolved', 'kept_server', 'kept_local', 'discarded'].includes(conflict.resolution)) throw new ContinuityValidationError('Continuity conflict is invalid.');
  }
  const ids = new Set<string>();
  for (const operation of envelope.operations) {
    if (ids.has(operation.operationId)) throw new ContinuityValidationError(`Duplicate continuity operation: ${operation.operationId}.`);
    ids.add(operation.operationId);
    validateOperationDependencies(envelope.operations, operation);
  }
  if (!envelope.storageMetadata || !validTimestamp(envelope.storageMetadata.lastWriteAt) || (envelope.storageMetadata.lastSuccessfulSyncAt !== null && !validTimestamp(envelope.storageMetadata.lastSuccessfulSyncAt)) || !['healthy', 'unavailable', 'corrupt'].includes(envelope.storageMetadata.corruptionState)) throw new ContinuityValidationError('Continuity storage metadata is invalid.');
  return envelope as ContinuityEnvelope;
}

export function serializeContinuityEnvelope(envelope: ContinuityEnvelope): string {
  return JSON.stringify(validateContinuityEnvelope(envelope));
}

export function deserializeContinuityEnvelope(serialized: string): ContinuityEnvelope {
  if (typeof serialized !== 'string' || serialized.trim() === '') throw new ContinuityValidationError('Continuity envelope data is empty.');
  let parsed: unknown;
  try { parsed = JSON.parse(serialized); } catch { throw new ContinuityValidationError('Continuity envelope data is malformed JSON.'); }
  return validateContinuityEnvelope(parsed);
}
