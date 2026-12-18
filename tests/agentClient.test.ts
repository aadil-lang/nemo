import test from 'node:test';
import assert from 'node:assert/strict';
process.env.EXPO_PUBLIC_NEMO_BACKEND_URL = 'http://onboarding-test';

const base = { message: 'hello', mode: 'onboarding' as const };

test('onboarding client rejects non-onboarding entry points before network access', async () => {
  const { postOnboardingTurn } = await import('../src/services/ai/agentClient');
  await assert.rejects(
    () => postOnboardingTurn({ ...base, entryPoint: 'conversation', clientMessageId: 'message-1' }, ''),
    /onboarding entry point/,
  );
});

test('onboarding client requires a stable client message ID', async () => {
  const { postOnboardingTurn } = await import('../src/services/ai/agentClient');
  await assert.rejects(
    () => postOnboardingTurn({ ...base, entryPoint: 'onboarding' }, ''),
    /stable client message ID/,
  );
});

test('401 refreshes once and retries the exact stable request', async () => {
  const { postOnboardingTurn } = await import('../src/services/ai/agentClient');
  const originalFetch = globalThis.fetch;
  const requests: Array<{ token: string; body: string }> = [];
  let refreshes = 0;
  globalThis.fetch = async (_input, init) => {
    requests.push({ token: String((init?.headers as Record<string, string>)?.Authorization), body: String(init?.body) });
    if (requests.length === 1) return new Response('{}', { status: 401 });
    return new Response(JSON.stringify({ threadId: 'user:onboarding', replyText: 'Welcome', onboardingStatus: 'in_progress', nemoState: 'idle', followUpSuggestions: [], groundedFacts: [], interruptedForApproval: false }), { status: 200 });
  };
  try {
    const result = await postOnboardingTurn({ ...base, entryPoint: 'onboarding', clientMessageId: 'stable-1' }, 'old-token', { expectedUserId: 'user', refreshSession: async () => { refreshes += 1; return { accessToken: 'new-token', userId: 'user' }; } });
    assert.equal(result.replyText, 'Welcome');
    assert.equal(refreshes, 1);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].body, requests[1].body);
    assert.equal(requests[1].token, 'Bearer new-token');
  } finally { globalThis.fetch = originalFetch; }
});

test('companion client retries one 401 with the same stable request identity', async () => {
  const { postAgentTurn } = await import('../src/services/ai/agentClient');
  const originalFetch = globalThis.fetch;
  const requests: Array<{ token: string; body: string }> = [];
  let refreshes = 0;
  globalThis.fetch = async (_input, init) => {
    requests.push({ token: String((init?.headers as Record<string, string>)?.Authorization), body: String(init?.body) });
    if (requests.length === 1) return new Response('{}', { status: 401 });
    return new Response(JSON.stringify({ threadId: 'user:default', replyText: 'Grounded answer', nemoState: 'idle', followUpSuggestions: [], groundedFacts: [], interruptedForApproval: false }), { status: 200 });
  };
  try {
    const result = await postAgentTurn(
      { threadId: 'default', action: 'turn', clientMessageId: 'stable-companion-1', message: 'How am I doing?', mode: 'companion' },
      'old-token',
      { expectedUserId: 'user', refreshSession: async () => { refreshes += 1; return { accessToken: 'new-token', userId: 'user' }; } },
    );
    assert.equal(result.replyText, 'Grounded answer');
    assert.equal(refreshes, 1);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].body, requests[1].body);
    assert.equal(requests[1].token, 'Bearer new-token');
  } finally { globalThis.fetch = originalFetch; }
});

test('proposal approval retry preserves proposal identity and version across auth recovery', async () => {
  const { postAgentTurn } = await import('../src/services/ai/agentClient');
  const originalFetch = globalThis.fetch;
  const requests: Array<{ token: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = async (_input, init) => {
    requests.push({
      token: String((init?.headers as Record<string, string>)?.Authorization),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    if (requests.length === 1) return new Response('{}', { status: 401 });
    return new Response(JSON.stringify({
      threadId: 'user:default',
      replyText: 'Confirmed and saved.',
      nemoState: 'happy',
      followUpSuggestions: [],
      groundedFacts: [],
      interruptedForApproval: false,
      executionOutcome: 'confirmed',
    }), { status: 200 });
  };
  try {
    const result = await postAgentTurn({
      threadId: 'default',
      action: 'approve_proposal',
      clientMessageId: 'proposal-approval:message-7:3',
      message: 'Confirm proposal',
      mode: 'companion',
      approval: { messageId: 'message-7', proposalId: 'proposal-7', expectedVersion: 3 },
    }, 'old-token', {
      expectedUserId: 'user',
      refreshSession: async () => ({ accessToken: 'new-token', userId: 'user' }),
    });
    assert.equal(result.executionOutcome, 'confirmed');
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0].body, requests[1].body);
    assert.equal(requests[1].token, 'Bearer new-token');
    assert.deepEqual(requests[1].body.approval, {
      messageId: 'message-7',
      proposalId: 'proposal-7',
      expectedVersion: 3,
    });
    assert.equal(requests[1].body.clientMessageId, 'proposal-approval:message-7:3');
  } finally { globalThis.fetch = originalFetch; }
});

test('proposal cancellation retry remains distinct from execution and preserves version', async () => {
  const { postAgentTurn } = await import('../src/services/ai/agentClient');
  const originalFetch = globalThis.fetch;
  const requests: Array<Record<string, unknown>> = [];
  globalThis.fetch = async (_input, init) => {
    requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    if (requests.length === 1) return new Response('{}', { status: 401 });
    return new Response(JSON.stringify({
      threadId: 'user:default', replyText: 'Cancelled. Nothing was saved.', nemoState: 'idle',
      followUpSuggestions: [], groundedFacts: [], interruptedForApproval: false,
      executionOutcome: 'cancelled',
    }), { status: 200 });
  };
  try {
    const result = await postAgentTurn({
      threadId: 'default', action: 'reject_proposal',
      clientMessageId: 'proposal-cancellation:message-8:2', message: 'Cancel proposal', mode: 'companion',
      approval: { messageId: 'message-8', proposalId: 'proposal-8', expectedVersion: 2 },
    }, 'old-token', { expectedUserId: 'user', refreshSession: async () => ({ accessToken: 'new-token', userId: 'user' }) });
    assert.equal(result.executionOutcome, 'cancelled');
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0], requests[1]);
    assert.equal(requests[1].action, 'reject_proposal');
    assert.deepEqual(requests[1].approval, { messageId: 'message-8', proposalId: 'proposal-8', expectedVersion: 2 });
  } finally { globalThis.fetch = originalFetch; }
});

test('companion client reports a bounded timeout without resubmitting', async () => {
  const { AgentTurnError, postAgentTurn } = await import('../src/services/ai/agentClient');
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (_input, init) => new Promise<Response>((_resolve, reject) => {
    calls += 1;
    init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  try {
    await assert.rejects(
      () => postAgentTurn({ threadId: 'default', action: 'turn', clientMessageId: 'stable-timeout-1', message: 'Explain my spending', mode: 'companion' }, 'token', { timeoutMs: 5 }),
      (error: unknown) => error instanceof AgentTurnError && error.kind === 'timeout' && error.processingStatus === 'unknown',
    );
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('failed companion session refresh returns authentication failure without a second request', async () => {
  const { AgentTurnError, postAgentTurn } = await import('../src/services/ai/agentClient');
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 401 });
  };
  try {
    await assert.rejects(
      () => postAgentTurn({ threadId: 'default', action: 'turn', clientMessageId: 'stable-auth-1', message: 'Show my budgets', mode: 'companion' }, 'token', { refreshSession: async () => null }),
      (error: unknown) => error instanceof AgentTurnError && error.kind === 'authentication' && !error.retryable,
    );
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('proposal outcome lookup is read-only and validates the exact proposal identity and version', async () => {
  const { getProposalOutcome } = await import('../src/services/ai/agentClient');
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; method: string; token: string }> = [];
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), method: String(init?.method), token: String((init?.headers as Record<string, string>)?.Authorization) });
    return new Response(JSON.stringify({ status: 'confirmed', proposalId: 'proposal-9', proposalVersion: 4, authoritativeStatus: 'confirmed', messageId: 'message-9', resultEntityId: 'entity-9', resultEntityType: 'transaction', auditId: 'audit-9', confirmedAt: '2026-12-18T00:00:00.000Z' }), { status: 200 });
  };
  try {
    const result = await getProposalOutcome({ messageId: 'message-9', proposalId: 'proposal-9', expectedVersion: 4 }, 'token');
    assert.equal(result.status, 'confirmed');
    assert.equal(result.resultEntityId, 'entity-9');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'GET');
    assert.ok(requests[0].url.includes('proposalId=proposal-9'));
    assert.ok(requests[0].url.includes('version=4'));
  } finally { globalThis.fetch = originalFetch; }
});
