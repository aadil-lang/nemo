import {
  CountryCode,
  CurrencyCode,
  StatementCandidate,
  StatementJob,
  StatementPipelineStage,
  Transaction,
  TransactionKind,
} from '../../types/domain';
import { generateUuid } from '../../utils/uuid';
import { extractPdfTextLines } from './pdfParser';

export interface PipelineProgressUpdate {
  stage: StatementPipelineStage;
  progressPct: number;
  message: string;
}

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

export function normalizeDateToken(rawDate: string): string | null {
  const trimmed = rawDate.trim();

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyMatch) {
    const [, d, m, rawY] = dmyMatch;
    const year = rawY.length === 2 ? `20${rawY}` : rawY;
    const monthNum = Number(m);
    const dayNum = Number(d);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    // Fallback if MM/DD/YYYY (US format where middle > 12)
    if (dayNum >= 1 && dayNum <= 12 && monthNum >= 1 && monthNum <= 31) {
      return `${year}-${d.padStart(2, '0')}-${m.padStart(2, '0')}`;
    }
  }

  // DD Mon YYYY or DD-Mon-YYYY
  const monMatch = trimmed.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[\s-](\d{2,4})$/);
  if (monMatch) {
    const [, d, mon, rawY] = monMatch;
    const m = MONTHS[mon.toLowerCase()];
    if (m) {
      const year = rawY.length === 2 ? `20${rawY}` : rawY;
      return `${year}-${m}-${d.padStart(2, '0')}`;
    }
  }

  return null;
}

export function cleanMerchantName(description: string): string {
  return description
    .replace(/\b(UPI|NEFT|IMPS|RTGS|POS|ATM|ACH|CARD|DEBIT|CREDIT|CR|DR|REF)\b/gi, ' ')
    .replace(/[0-9]{6,}/g, ' ')
    .replace(/[@/_*#-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

export function categorizeTransactionLine(
  description: string,
  kind: TransactionKind,
  country: CountryCode,
): { category: string; confidenceBoost: number } {
  const lower = description.toLowerCase();

  if (kind === 'income') {
    if (/salary|payroll|neft.*sal|stipend|wages/.test(lower)) {
      return {
        category: country === 'US' ? 'Salary / Payroll' : country === 'GB' ? 'Salary (PAYE)' : 'Salary',
        confidenceBoost: 0.14,
      };
    }
    if (/interest|dividend|yield|cashback|refund/.test(lower)) {
      return {
        category: country === 'US' || country === 'IN' ? 'Dividends & Interest' : 'Investments',
        confidenceBoost: 0.1,
      };
    }
    if (/freelance|consulting|invoice|stripe|razorpay/.test(lower)) {
      return {
        category: country === 'IN' ? 'Freelance & Consulting' : 'Freelance',
        confidenceBoost: 0.1,
      };
    }
    return { category: country === 'US' ? 'Refund / Other' : 'Other Income', confidenceBoost: 0 };
  }

  if (/swiggy|zomato|chai|starbucks|cafe|coffee|restaurant|dining|ubereats|doordash|mcdonald/.test(lower)) {
    return {
      category: country === 'IN' ? 'Dining & Chai' : country === 'SG' ? 'Hawker & Dining' : 'Dining & Coffee',
      confidenceBoost: 0.12,
    };
  }
  if (/bigbasket|blinkit|zepto|dmart|kirana|whole foods|trader joe|grocery|supermarket|tesco|fairprice/.test(lower)) {
    return {
      category: country === 'IN' ? 'Groceries & Kirana' : 'Groceries',
      confidenceBoost: 0.12,
    };
  }
  if (/rent|landlord|society|mortgage|housing|nobroker/.test(lower)) {
    return {
      category: country === 'US' ? 'Housing & Rent' : 'Rent & Housing',
      confidenceBoost: 0.12,
    };
  }
  if (/uber|ola|metro|rail|irctc|petrol|fuel|shell|transit|mrt|lyft/.test(lower)) {
    return {
      category: country === 'IN' ? 'Transport & Metro' : 'Transport & Transit',
      confidenceBoost: 0.1,
    };
  }
  if (/airtel|jio|bescom|electricity|water|gas|internet|broadband|verizon|comcast|recharge/.test(lower)) {
    return {
      category: country === 'IN' ? 'Utilities & Recharge' : 'Utilities & Internet',
      confidenceBoost: 0.1,
    };
  }
  if (/emi|loan|hdfc loan|bajaj|credit card|repayment/.test(lower)) {
    return {
      category: country === 'IN' ? 'EMI & Loans' : 'Debt & Loans',
      confidenceBoost: 0.1,
    };
  }
  if (/pharmacy|apollo|1mg|hospital|clinic|medical|health|cvs|walgreens/.test(lower)) {
    return {
      category: country === 'IN' ? 'Health & Pharmacy' : 'Healthcare',
      confidenceBoost: 0.1,
    };
  }
  if (/netflix|spotify|apple|prime|youtube|subscription|icloud/.test(lower)) {
    return { category: 'Subscriptions', confidenceBoost: 0.1 };
  }
  if (/amazon|flipkart|myntra|target|mall|store/.test(lower)) {
    return { category: 'Shopping', confidenceBoost: 0.08 };
  }
  if (/upi|imps|paynow|zelle|venmo/.test(lower)) {
    return {
      category: country === 'IN' ? 'UPI & Transfers' : 'Other',
      confidenceBoost: 0.04,
    };
  }

  return { category: 'Other', confidenceBoost: -0.08 };
}

export function buildTransactionFingerprint(
  occurredAt: string,
  amount: number,
  kind: TransactionKind,
  descriptionOrMerchant: string,
): string {
  const normText = cleanMerchantName(descriptionOrMerchant)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 14);
  return `${occurredAt}|${kind}|${amount.toFixed(2)}|${normText}`;
}

export function parseTransactionLine(
  line: string,
  country: CountryCode,
  index: number,
): StatementCandidate | null {
  // Match leading date token: DD/MM/YYYY, YYYY-MM-DD, DD Mon YYYY
  const dateRegex =
    /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3}[\s-]\d{2,4})\s+(.+)$/;
  const m = line.match(dateRegex);
  if (!m) return null;

  const occurredAt = normalizeDateToken(m[1]);
  if (!occurredAt) return null;

  const rest = m[2].trim();

  // Extract amount tokens (look for currency numbers at the end or signed amounts)
  // Ignore trailing running balance if there are two monetary numbers at the end: e.g. "500.00 DR  14,500.00"
  const amountMatches = [
    ...rest.matchAll(
      /([+-]?)\s*(?:₹|\$|€|£|INR|USD|EUR|GBP|SGD|AED)?\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(CR|DR|Cr|Dr)?\b/g,
    ),
  ].filter((am) => {
    const numeric = Number(am[2].replace(/,/g, ''));
    // Filter out tiny integers or reference numbers without decimals if > 100000000
    return Number.isFinite(numeric) && numeric > 0 && numeric < 100_000_000;
  });

  if (amountMatches.length === 0) return null;

  // Prefer the first monetary match that has decimals or CR/DR marker (transaction amount before running balance)
  const chosen =
    amountMatches.find((am) => am[2].includes('.') || Boolean(am[3]) || Boolean(am[1])) ??
    amountMatches[0];

  const amount = Number(chosen[2].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const sign = chosen[1];
  const crDr = (chosen[3] ?? '').toUpperCase();

  let kind: TransactionKind = 'expense';
  let kindConfidence = 0.72;

  if (crDr === 'CR' || sign === '+') {
    kind = 'income';
    kindConfidence = 0.92;
  } else if (crDr === 'DR' || sign === '-') {
    kind = 'expense';
    kindConfidence = 0.92;
  } else if (/\b(salary|payroll|credit|deposit|refund|interest|dividend|credited)\b/i.test(rest)) {
    kind = 'income';
    kindConfidence = 0.8;
  } else if (/\b(debit|debited|paid|purchase|pos|atm|upi\/dr|withdrawal)\b/i.test(rest)) {
    kind = 'expense';
    kindConfidence = 0.82;
  }

  // Strip matched amount portion from description
  const chosenIndex = chosen.index ?? rest.length;
  const descriptionRaw = rest.slice(0, chosenIndex).trim() || rest;
  const description = descriptionRaw.replace(/\s+/g, ' ').slice(0, 120);
  const merchant = cleanMerchantName(description) || description.slice(0, 32);

  const { category, confidenceBoost } = categorizeTransactionLine(description, kind, country);
  const confidence = Math.max(0.35, Math.min(0.98, Math.round((kindConfidence + confidenceBoost) * 100) / 100));

  return {
    id: `cand-${Date.now()}-${index}`,
    tempKey: `${occurredAt}-${index}`,
    occurredAt,
    description,
    merchant,
    amount,
    kind,
    category,
    confidence,
    reviewStatus: confidence >= 0.82 ? 'ready' : 'needs_review',
    isPossibleDuplicate: false,
    rawLine: line,
  };
}

export function detectDuplicates(
  candidates: StatementCandidate[],
  existingTransactions: Transaction[],
): StatementCandidate[] {
  const existingFingerprints = new Set(
    existingTransactions.map(
      (tx) =>
        tx.fingerprint ??
        buildTransactionFingerprint(tx.occurredAt, tx.amount, tx.kind, tx.merchant || tx.description),
    ),
  );

  const seenInBatch = new Set<string>();

  return candidates.map((cand) => {
    const fp = buildTransactionFingerprint(
      cand.occurredAt,
      cand.amount,
      cand.kind,
      cand.merchant || cand.description,
    );

    const exactExisting = existingFingerprints.has(fp);
    const nearExisting = existingTransactions.some(
      (tx) =>
        tx.kind === cand.kind &&
        Math.abs(tx.amount - cand.amount) < 0.01 &&
        tx.occurredAt === cand.occurredAt,
    );
    const batchDuplicate = seenInBatch.has(fp);
    seenInBatch.add(fp);

    if (exactExisting || nearExisting || batchDuplicate) {
      return {
        ...cand,
        isPossibleDuplicate: true,
        duplicateReason: exactExisting || nearExisting
          ? 'Matches an existing transaction on the same date and amount'
          : 'Duplicate row within this statement',
        reviewStatus: 'needs_review',
        confidence: Math.min(cand.confidence, 0.6),
      };
    }

    return cand;
  });
}

export async function runStatementProcessingPipeline(params: {
  userId: string;
  fileName: string;
  bytes: Uint8Array;
  country: CountryCode;
  currency: CurrencyCode;
  existingTransactions: Transaction[];
  storagePath?: string;
  onProgress?: (update: PipelineProgressUpdate) => void;
}): Promise<StatementJob> {
  const now = new Date().toISOString();
  const jobId = `stmt-${Date.now()}`;

  const report = (stage: StatementPipelineStage, progressPct: number, message: string) => {
    params.onProgress?.({ stage, progressPct, message });
  };

  report('uploading', 12, 'Securing document in private storage...');
  report('validating', 25, 'Validating PDF structure and permissions...');
  report('extracting_text', 42, 'Extracting statement text and tables...');

  const extraction = await extractPdfTextLines(params.bytes, params.fileName);
  if (!extraction.valid) {
    report('failed', 100, extraction.error ?? 'PDF validation failed.');
    return {
      id: jobId,
      userId: params.userId,
      fileName: params.fileName,
      fileSizeBytes: params.bytes.length,
      storagePath: params.storagePath,
      stage: 'failed',
      progressPct: 100,
      errorMessage: extraction.error ?? 'Unable to read this PDF statement.',
      candidates: [],
      createdAt: now,
      updatedAt: new Date().toISOString(),
    };
  }

  report('extracting_transactions', 60, 'Identifying dated transaction rows...');
  const rawCandidates: StatementCandidate[] = [];
  extraction.textLines.forEach((line, idx) => {
    const parsed = parseTransactionLine(line, params.country, idx);
    if (parsed) {
      rawCandidates.push(parsed);
    }
  });

  if (rawCandidates.length === 0) {
    const msg =
      'Nemo read the PDF text, but could not identify structured date + amount transaction rows. Try a standard bank statement export.';
    report('failed', 100, msg);
    return {
      id: jobId,
      userId: params.userId,
      fileName: params.fileName,
      fileSizeBytes: params.bytes.length,
      storagePath: params.storagePath,
      stage: 'failed',
      progressPct: 100,
      errorMessage: msg,
      candidates: [],
      createdAt: now,
      updatedAt: new Date().toISOString(),
    };
  }

  report('classifying', 76, 'Classifying income, expenses, and categories...');
  report('detecting_duplicates', 88, 'Checking against your existing transactions...');
  const checkedCandidates = detectDuplicates(rawCandidates, params.existingTransactions);

  report(
    'awaiting_review',
    95,
    `Ready for your review: ${checkedCandidates.length} transactions extracted.`,
  );

  return {
    id: jobId,
    userId: params.userId,
    fileName: params.fileName,
    fileSizeBytes: params.bytes.length,
    storagePath: params.storagePath,
    stage: 'awaiting_review',
    progressPct: 95,
    candidates: checkedCandidates,
    createdAt: now,
    updatedAt: new Date().toISOString(),
  };
}

export function confirmStatementCandidates(params: {
  userId: string;
  job: StatementJob;
  currency: CurrencyCode;
}): Transaction[] {
  const now = new Date().toISOString();
  return params.job.candidates
    .filter((c) => c.reviewStatus === 'approved')
    .map((c) => ({
      id: generateUuid(),
      userId: params.userId,
      kind: c.kind,
      transactionNature: 'standard' as const,
      amount: c.amount,
      currency: params.currency,
      category: c.category,
      description: c.description,
      merchant: c.merchant,
      occurredAt: c.occurredAt,
      provenance: 'imported' as const,
      statementJobId: params.job.id,
      fingerprint: buildTransactionFingerprint(
        c.occurredAt,
        c.amount,
        c.kind,
        c.merchant || c.description,
      ),
      createdAt: now,
      updatedAt: now,
    }));
}
