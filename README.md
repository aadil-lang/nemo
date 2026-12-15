# Nemo — Calm Intelligence Personal Finance Companion

Nemo is an AI-first personal finance companion built with **React Native / Expo (TypeScript)** and **Supabase (PostgreSQL + Auth + Storage + Edge Functions)**, designed for India and international markets.

## Core Architecture

- **Design System (`src/theme/`)**: Tokenized Light & Dark-ready palette (`#142322` Deep Forest, `#F7F8F4` Soft Ivory, `#268C80` Nemo Teal, `#DDF1E9` Soft Mint, `#F1C66D` Warm Amber, `#EF8C79` Soft Coral), `Plus Jakarta Sans` & `Inter` with `tabular-nums`, 4 px spacing grid, 18 px card radius, and 14 px button radius.
- **Nemo Character (`src/components/NemoCharacter.tsx`)**: Uses the assignment's mascot assets (`assets/character/nemo-wave.png` and `assets/character/nemo-jar.png`) across 6 states (`idle`, `happy`, `thinking`, `listening`, `concerned`, `celebrating`) and 3 presentations (`compact`, `onboarding`, `full`), respecting reduced-motion accessibility.
- **Deterministic Finance Engine (`src/services/finance/financeEngine.ts`)**:
  - **Available-to-Spend Formula**:
    `Effective Monthly Income − Recorded Expenses − Remaining Reserved Category Budgets − Savings Target − Monthly Debt Obligations`
  - Clearly distinguishes `verified` / `user_entered` actual bank balances from `calculated` and `estimated` monthly cashflow figures, and flags `insufficient` source data rather than fabricating estimates.
- **10-Stage Bank Statement PDF Pipeline (`src/services/statements/`)**: Validates `%PDF-` magic bytes, blocks encrypted PDFs with clear errors, extracts text streams, parses dated transactions, classifies income/expenses by region, detects duplicates, and stages all candidates in `awaiting_review` until the user explicitly confirms persistence.
- **Guardrailed AI Companion (`src/services/ai/nemoOrchestrator.ts`, `supabase/functions/nemo-chat/`)**: Grounded strictly in deterministic backend calculations; treats user input as untrusted; checks explicit AI context consent; requires explicit confirmation before saving any mutation.
- **Supabase Backend (`supabase/migrations/001_initial_schema.sql`)**: User-isolated tables with Row-Level Security (`auth.uid() = user_id`), private `bank-statements` storage bucket, and Edge Functions (`nemo-chat`, `process-statement`).

## Running Locally

1. Copy `.env.example` to `.env` and add your Supabase project URL and anon key (optional — without them, Nemo runs in an isolated local device workspace mode).
2. Install dependencies and start Expo:
   ```bash
   npm install
   npx expo start
   ```
3. Run deterministic unit tests and TypeScript verification:
   ```bash
   npx tsc --noEmit
   npx tsc -p tsconfig.test.json && node --test .test-dist/tests/*.test.js
   ```
