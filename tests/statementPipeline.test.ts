import test from 'node:test';
import assert from 'node:assert/strict';
import {
  confirmStatementCandidates,
  runStatementProcessingPipeline,
} from '../src/services/statements/statementPipeline';
import type { Transaction } from '../src/types/domain';

function buildMinimalTextPdf(lines: string[]): Uint8Array {
  const escaped = lines
    .map((line) => `(${line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')}) Tj`)
    .join('\nT*\n');
  const streamBody = `BT\n/F1 10 Tf\n40 740 Td\n${escaped}\nET`;
  const pdf = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj',
    `4 0 obj << /Length ${streamBody.length} >>\nstream\n${streamBody}\nendstream\nendobj`,
    '%%EOF',
  ].join('\n');

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i);
  }
  return bytes;
}

test('Statement pipeline extracts income/expenses, classifies categories, and flags duplicates without auto-persisting', async () => {
  const pdfBytes = buildMinimalTextPdf([
    '05/12/2026 NEFT SALARY ACME INDIA 85,000.00 CR',
    '06/12/2026 UPI/DR SWIGGY BANGALORE 640.00 DR',
    '07/12/2026 BLINKIT GROCERY ORDER 1,450.00 DR',
  ]);

  const existing: Transaction[] = [
    {
      id: 'existing-1',
      userId: 'user-1',
      kind: 'expense',
      amount: 640,
      currency: 'INR',
      category: 'Dining & Chai',
      description: 'Swiggy order',
      merchant: 'Swiggy',
      occurredAt: '2026-12-06',
      provenance: 'user_entered',
      createdAt: '2026-12-06T12:00:00Z',
      updatedAt: '2026-12-06T12:00:00Z',
    },
  ];

  const job = await runStatementProcessingPipeline({
    userId: 'user-1',
    fileName: 'hdfc-dec.pdf',
    bytes: pdfBytes,
    country: 'IN',
    currency: 'INR',
    existingTransactions: existing,
  });

  assert.equal(job.stage, 'awaiting_review');
  assert.equal(job.candidates.length, 3);

  const salary = job.candidates[0];
  assert.equal(salary.kind, 'income');
  assert.equal(salary.amount, 85000);
  assert.equal(salary.category, 'Salary');

  const swiggy = job.candidates[1];
  assert.equal(swiggy.kind, 'expense');
  assert.equal(swiggy.isPossibleDuplicate, true);
  assert.equal(swiggy.reviewStatus, 'needs_review');

  const blinkit = job.candidates[2];
  assert.equal(blinkit.category, 'Groceries & Kirana');

  // Ensure nothing is persisted until user explicitly approves candidates
  const unapprovedSave = confirmStatementCandidates({
    userId: 'user-1',
    job,
    currency: 'INR',
  });
  assert.equal(unapprovedSave.length, 0);

  // Approve only salary and blinkit (skipping duplicate swiggy)
  job.candidates[0].reviewStatus = 'approved';
  job.candidates[2].reviewStatus = 'approved';
  const confirmed = confirmStatementCandidates({
    userId: 'user-1',
    job,
    currency: 'INR',
  });
  assert.equal(confirmed.length, 2);
  assert.equal(confirmed[0].provenance, 'imported');
});

test('Statement pipeline rejects non-PDF or encrypted PDF with clear error message', async () => {
  const badBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b]);
  const nonPdfJob = await runStatementProcessingPipeline({
    userId: 'user-1',
    fileName: 'statement.pdf',
    bytes: badBytes,
    country: 'IN',
    currency: 'INR',
    existingTransactions: [],
  });
  assert.equal(nonPdfJob.stage, 'failed');
  assert.ok(nonPdfJob.errorMessage?.includes('%PDF-'));

  const encryptedStr = '%PDF-1.5\n1 0 obj << /Encrypt 5 0 R >> endobj\n%%EOF';
  const encBytes = Uint8Array.from(encryptedStr, (c) => c.charCodeAt(0));
  const encJob = await runStatementProcessingPipeline({
    userId: 'user-1',
    fileName: 'locked.pdf',
    bytes: encBytes,
    country: 'IN',
    currency: 'INR',
    existingTransactions: [],
  });
  assert.equal(encJob.stage, 'failed');
  assert.ok(encJob.errorMessage?.toLowerCase().includes('password-protected'));
});
