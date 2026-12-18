import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ContinuityEnvelope,
  type ContinuityAccountScope,
  type ContinuityDraftStatus,
  type NemoMessageDraft,
  serializeContinuityEnvelope,
  deserializeContinuityEnvelope,
  type TransactionDraft,
  type ContinuityServerSnapshot,
} from './continuityContracts';
import type { UserWorkspaceData } from '../../store/workspaceController';

export const continuityEnvelopeStorageKey = (scope: ContinuityAccountScope) =>
  scope.mode === 'supabase'
    ? `nemo:continuity_envelope:supabase:${scope.providerUserId}:v1`
    : `nemo:continuity_envelope:local:${scope.localAccountId}:v1`;

export const authenticatedSnapshotStorageKey = (providerUserId: string) =>
  continuityEnvelopeStorageKey({ mode: 'supabase', providerUserId });

export interface AuthenticatedSnapshot {
  workspace: UserWorkspaceData;
  capturedAt: string;
  lastSuccessfulSyncAt: string;
}

export interface ContinuityStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}

const updateQueues = new Map<string, Promise<void>>();

function emptyEnvelope(scope: ContinuityAccountScope, now: string): ContinuityEnvelope {
  return {
    schemaVersion: 1,
    accountScope: scope,
    createdAt: now,
    updatedAt: now,
    lastServerSnapshot: null,
    transactionDrafts: [],
    nemoMessageDrafts: [],
    operations: [],
    conflicts: [],
    storageMetadata: { lastWriteAt: now, lastSuccessfulSyncAt: null, corruptionState: 'healthy' },
  };
}

export async function loadContinuityEnvelope(
  scope: ContinuityAccountScope,
  storage: ContinuityStorage = AsyncStorage,
): Promise<ContinuityEnvelope | null> {
  try {
    const raw = await storage.getItem(continuityEnvelopeStorageKey(scope));
    if (!raw) return null;
    const envelope = deserializeContinuityEnvelope(raw);
    if (envelope.accountScope.mode !== scope.mode || envelope.accountScope.providerUserId !== scope.providerUserId || envelope.accountScope.localAccountId !== scope.localAccountId) return null;
    return envelope;
  } catch {
    return null;
  }
}

export async function updateContinuityEnvelope(
  scope: ContinuityAccountScope,
  update: (current: ContinuityEnvelope) => ContinuityEnvelope,
  storage: ContinuityStorage = AsyncStorage,
): Promise<ContinuityEnvelope> {
  const key = continuityEnvelopeStorageKey(scope);
  const previous = updateQueues.get(key) ?? Promise.resolve();
  let result!: ContinuityEnvelope;
  const run = previous.catch(() => undefined).then(async () => {
    const now = new Date().toISOString();
    const current = await loadContinuityEnvelope(scope, storage) ?? emptyEnvelope(scope, now);
    const next = update(current);
    next.updatedAt = now;
    next.storageMetadata = { ...next.storageMetadata, lastWriteAt: now, corruptionState: 'healthy' };
    await storage.setItem(key, serializeContinuityEnvelope(next));
    result = next;
  });
  const tail = run.then(() => undefined, () => undefined);
  updateQueues.set(key, tail);
  await run;
  if (updateQueues.get(key) === tail) updateQueues.delete(key);
  return result;
}

function buildSnapshot(providerUserId: string, workspace: UserWorkspaceData, capturedAt: string): ContinuityServerSnapshot {
  if (workspace.profile.id !== providerUserId) {
    throw new Error('Authenticated snapshot user does not match the provider user.');
  }
  return {
    workspace,
    capturedAt,
    lastSuccessfulSyncAt: capturedAt,
    source: 'supabase',
    freshness: 'current',
  };
}

export async function saveAuthenticatedSnapshot(
  providerUserId: string,
  workspace: UserWorkspaceData,
  capturedAt = new Date().toISOString(),
  storage: ContinuityStorage = AsyncStorage,
): Promise<void> {
  const snapshot = buildSnapshot(providerUserId, workspace, capturedAt);
  await updateContinuityEnvelope({ mode: 'supabase', providerUserId }, (current) => ({
    ...current,
    lastServerSnapshot: snapshot,
    storageMetadata: { ...current.storageMetadata, lastSuccessfulSyncAt: capturedAt },
  }), storage);
}

export async function loadAuthenticatedSnapshot(
  providerUserId: string,
  storage: ContinuityStorage = AsyncStorage,
): Promise<AuthenticatedSnapshot | null> {
  try {
    const envelope = await loadContinuityEnvelope({ mode: 'supabase', providerUserId }, storage);
    if (!envelope) return null;
    const snapshot = envelope.lastServerSnapshot;
    if (
      envelope.accountScope.mode !== 'supabase' ||
      envelope.accountScope.providerUserId !== providerUserId ||
      !snapshot ||
      snapshot.source !== 'supabase' ||
      snapshot.workspace.profile.id !== providerUserId ||
      !snapshot.lastSuccessfulSyncAt
    ) return null;
    return {
      workspace: snapshot.workspace,
      capturedAt: snapshot.capturedAt,
      lastSuccessfulSyncAt: snapshot.lastSuccessfulSyncAt,
    };
  } catch {
    // Corrupt, unsupported, or inaccessible snapshots fail closed.
    return null;
  }
}

export function continuityScopeForSession(session: { mode: 'supabase' | 'local'; userId: string }): ContinuityAccountScope {
  return session.mode === 'supabase'
    ? { mode: 'supabase', providerUserId: session.userId }
    : { mode: 'local', localAccountId: session.userId };
}

export async function loadTransactionDrafts(scope: ContinuityAccountScope, storage: ContinuityStorage = AsyncStorage): Promise<TransactionDraft[]> {
  return (await loadContinuityEnvelope(scope, storage))?.transactionDrafts ?? [];
}

export async function loadNemoMessageDrafts(scope: ContinuityAccountScope, storage: ContinuityStorage = AsyncStorage): Promise<NemoMessageDraft[]> {
  return (await loadContinuityEnvelope(scope, storage))?.nemoMessageDrafts ?? [];
}

export async function saveTransactionDraft(scope: ContinuityAccountScope, draft: TransactionDraft, storage: ContinuityStorage = AsyncStorage): Promise<TransactionDraft> {
  const next = await updateContinuityEnvelope(scope, (current) => ({
    ...current,
    transactionDrafts: [...current.transactionDrafts.filter((item) => item.draftId !== draft.draftId), draft],
  }), storage);
  return next.transactionDrafts.find((item) => item.draftId === draft.draftId)!;
}

export async function saveNemoMessageDraft(scope: ContinuityAccountScope, draft: NemoMessageDraft, storage: ContinuityStorage = AsyncStorage): Promise<NemoMessageDraft> {
  const next = await updateContinuityEnvelope(scope, (current) => ({
    ...current,
    nemoMessageDrafts: [...current.nemoMessageDrafts.filter((item) => item.draftId !== draft.draftId), draft],
  }), storage);
  return next.nemoMessageDrafts.find((item) => item.draftId === draft.draftId)!;
}

export async function updateTransactionDraftStatus(scope: ContinuityAccountScope, draftId: string, status: ContinuityDraftStatus, updatedAt: string, storage: ContinuityStorage = AsyncStorage): Promise<TransactionDraft | null> {
  const next = await updateContinuityEnvelope(scope, (current) => ({
    ...current,
    transactionDrafts: current.transactionDrafts.map((draft) => draft.draftId === draftId ? { ...draft, status, updatedAt } : draft),
  }), storage);
  return next.transactionDrafts.find((item) => item.draftId === draftId) ?? null;
}

export async function updateNemoMessageDraftStatus(scope: ContinuityAccountScope, draftId: string, status: ContinuityDraftStatus, updatedAt: string, storage: ContinuityStorage = AsyncStorage): Promise<NemoMessageDraft | null> {
  const next = await updateContinuityEnvelope(scope, (current) => ({
    ...current,
    nemoMessageDrafts: current.nemoMessageDrafts.map((draft) => draft.draftId === draftId ? { ...draft, status, updatedAt } : draft),
  }), storage);
  return next.nemoMessageDrafts.find((item) => item.draftId === draftId) ?? null;
}
