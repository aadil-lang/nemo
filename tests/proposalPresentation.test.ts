import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProposalPresentation } from '../src/services/ai/proposalPresentation';
import { PendingMutationProposal } from '../src/types/domain';

function proposal(type: PendingMutationProposal['type'], payload: Record<string, unknown>): PendingMutationProposal {
  return { id: `proposal-${type}`, type, summary: 'Review this action', payload, status: 'pending_confirmation', version: 1 };
}

test('presents structured expense details and records omitted fields without inventing them', () => {
  const result = buildProposalPresentation(
    proposal('create_expense', { amount: 450, currency: 'INR', description: 'Groceries', category: 'Food' }),
    'INR',
  );
  assert.equal(result.operationLabel, 'Create expense');
  assert.deepEqual(result.details.map((detail) => detail.label), ['Amount', 'Description', 'Category']);
  assert.ok(result.details[0].value.includes('450'));
  assert.deepEqual(result.omittedFields, ['Account', 'Date']);
});

test('supports all proposal operation types with applicable details', () => {
  const cases: Array<[PendingMutationProposal['type'], string]> = [
    ['create_income', 'Destination account'],
    ['create_budget', 'Budget amount'],
    ['create_savings_goal', 'Target amount'],
    ['contribute_savings_goal', 'Contribution amount'],
  ];
  for (const [type, expected] of cases) {
    const result = buildProposalPresentation(
      proposal(type, {
        amount: 1000,
        title: 'Emergency fund',
        goalTitle: 'Emergency fund',
        accountName: 'Main account',
      }),
      'INR',
    );
    assert.equal(result.details.some((detail) => detail.label === expected), true);
  }
});

test('does not fabricate an amount when the proposal omits one', () => {
  const result = buildProposalPresentation(proposal('create_budget', { category: 'Food' }), 'INR');
  assert.equal(result.details.some((detail) => detail.label === 'Budget amount'), false);
  assert.ok(result.omittedFields.includes('Budget amount'));
});
