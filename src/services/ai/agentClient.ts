import { AgentTurnRequest, AgentTurnResponse, ProposalOutcomeResponse } from './agentContracts';

const BACKEND_URL = (process.env.EXPO_PUBLIC_NEMO_BACKEND_URL ?? '').replace(/\/$/, '');
export const COMPANION_REQUEST_TIMEOUT_MS = 20_000;

export type AgentTurnFailureKind = 'timeout' | 'authentication' | 'network' | 'server' | 'invalid_response';

export class AgentTurnError extends Error {
  readonly kind: AgentTurnFailureKind;
  readonly processingStatus: 'unknown' | 'not_started' = 'unknown';
  readonly retryable: boolean;

  constructor(kind: AgentTurnFailureKind, message: string, retryable = true) {
    super(message);
    this.name = 'AgentTurnError';
    this.kind = kind;
    this.retryable = retryable;
  }
}

export function isAgentBackendConfigured(): boolean {
  return BACKEND_URL.startsWith('http');
}

export async function postAgentTurn(
  request: AgentTurnRequest,
  accessToken: string,
  options: {
    timeoutMs?: number;
    expectedUserId?: string;
    refreshSession?: (accessToken: string) => Promise<{ accessToken: string; userId: string } | null>;
  } = {},
): Promise<AgentTurnResponse> {
  if (!isAgentBackendConfigured()) throw new Error('Nemo backend is not configured for this build.');
  if (!accessToken) throw new AgentTurnError('authentication', 'Your session has expired. Please sign in again.', false);

  const sendRequest = async (token: string): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? COMPANION_REQUEST_TIMEOUT_MS);
    try {
      return await fetch(`${BACKEND_URL}/v1/agent/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AgentTurnError('timeout', 'Nemo is taking too long to respond. The request may still be processing; retry only if you are ready to send it again.');
      }
      throw new AgentTurnError('network', 'Nemo could not reach the service. Check your connection and try again.');
    } finally {
      clearTimeout(timer);
    }
  };

  let response = await sendRequest(accessToken);
  if (response.status === 401) {
    const refreshed = options.refreshSession ? await options.refreshSession(accessToken) : null;
    if (!refreshed || !refreshed.accessToken || (options.expectedUserId && refreshed.userId !== options.expectedUserId)) {
      throw new AgentTurnError('authentication', 'Your session expired. Please sign in again before retrying.', false);
    }
    response = await sendRequest(refreshed.accessToken);
    if (response.status === 401) {
      throw new AgentTurnError('authentication', 'Your session expired. Please sign in again before retrying.', false);
    }
  }
  const body = (await response.json().catch(() => ({}))) as Partial<AgentTurnResponse> & { error?: string };
  if (!response.ok) {
    throw new AgentTurnError('server', body.error || `Nemo backend request failed (${response.status}).`);
  }
  if (typeof body.replyText !== 'string' || typeof body.threadId !== 'string') {
    throw new AgentTurnError('invalid_response', 'Nemo returned an invalid response. Please try again.');
  }
  return body as AgentTurnResponse;
}

export async function getProposalOutcome(
  input: { messageId: string; proposalId: string; expectedVersion: number },
  accessToken: string,
  options: {
    timeoutMs?: number;
    expectedUserId?: string;
    refreshSession?: (accessToken: string) => Promise<{ accessToken: string; userId: string } | null>;
  } = {},
): Promise<ProposalOutcomeResponse> {
  if (!isAgentBackendConfigured()) throw new Error('Nemo backend is not configured for this build.');
  if (!accessToken) throw new AgentTurnError('authentication', 'Your session has expired. Please sign in again.', false);
  const sendRequest = async (token: string): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? COMPANION_REQUEST_TIMEOUT_MS);
    try {
      const query = `proposalId=${encodeURIComponent(input.proposalId)}&version=${encodeURIComponent(String(input.expectedVersion))}`;
      return await fetch(`${BACKEND_URL}/v1/proposals/${encodeURIComponent(input.messageId)}/outcome?${query}`, { method: 'GET', headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw new AgentTurnError('timeout', 'Nemo could not verify the action outcome yet.');
      throw new AgentTurnError('network', 'Nemo could not verify the action outcome yet.');
    } finally { clearTimeout(timer); }
  };
  let response = await sendRequest(accessToken);
  if (response.status === 401) {
    const refreshed = options.refreshSession ? await options.refreshSession(accessToken) : null;
    if (!refreshed || !refreshed.accessToken || (options.expectedUserId && refreshed.userId !== options.expectedUserId)) throw new AgentTurnError('authentication', 'Your session expired. Please sign in again.', false);
    response = await sendRequest(refreshed.accessToken);
    if (response.status === 401) throw new AgentTurnError('authentication', 'Your session expired. Please sign in again.', false);
  }
  const body = (await response.json().catch(() => ({}))) as Partial<ProposalOutcomeResponse> & { error?: string };
  if (!response.ok) throw new AgentTurnError('server', body.error || `Proposal outcome lookup failed (${response.status}).`);
  const validStatuses = ['confirmed', 'rejected', 'pending', 'invalidated', 'not_found', 'unknown'];
  if (!validStatuses.includes(String(body.status)) || body.proposalId !== input.proposalId || body.proposalVersion !== input.expectedVersion) throw new AgentTurnError('invalid_response', 'Nemo returned an invalid proposal outcome.');
  return body as ProposalOutcomeResponse;
}

export async function postOnboardingTurn(
  request: AgentTurnRequest,
  accessToken: string,
  options: { timeoutMs?: number; expectedUserId?: string; refreshSession?: (accessToken: string) => Promise<{ accessToken: string; userId: string } | null> } = {},
): Promise<AgentTurnResponse> {
  if (request.entryPoint !== 'onboarding') throw new Error('Onboarding requests must use the onboarding entry point.');
  if (!request.clientMessageId) throw new Error('Onboarding requests require a stable client message ID.');
  if (!isAgentBackendConfigured()) throw new Error('Nemo backend is not configured for this build.');
  if (!accessToken) throw new Error('Your session has expired. Please sign in again.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20000);
  const sendRequest = async (token: string) => fetch(`${BACKEND_URL}/v1/agent/turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
  try {
    let response = await sendRequest(accessToken);
    if (response.status === 401) {
      const refreshed = options.refreshSession ? await options.refreshSession(accessToken) : null;
      if (!refreshed || !refreshed.accessToken || (options.expectedUserId && refreshed.userId !== options.expectedUserId)) {
        throw new Error('Your session has expired. Please sign in again.');
      }
      response = await sendRequest(refreshed.accessToken);
      if (response.status === 401) throw new Error('Your session has expired. Please sign in again.');
    }
    const body = (await response.json().catch(() => ({}))) as Partial<AgentTurnResponse> & { error?: string };
    if (!response.ok) throw new Error(body.error || `Nemo onboarding request failed (${response.status}).`);
    if (typeof body.replyText !== 'string' || typeof body.threadId !== 'string' || typeof body.onboardingStatus !== 'string') throw new Error('Nemo onboarding returned an invalid response.');
    return body as AgentTurnResponse;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Nemo is taking too long to respond. Please try again.');
    throw error;
  } finally { clearTimeout(timer); }
}

