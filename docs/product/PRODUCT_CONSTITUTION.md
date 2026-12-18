# Nemo — Product Constitution

**Status:** Canonical Product Reference  
**Version:** 1.0  

---

## 1. Product Identity & Promise

**Product Identity:**  
Nemo is an **Agentic Financial Companion** and an intelligent financial operating system—not a chatbot with finance tools.

**Core Promise:**  
> Your money. Understood.

**Guiding Statement:**  
> Nemo should make personal finance feel effortless to understand and confident to manage. It should bring together financial information, intelligence, planning and execution into one coherent companion—adapting to people's lives without making them learn how the system works.

**Central Product Principle:**  
> Make managing money feel simple, even when the intelligence behind it is complex.

Nemo serves people with different financial circumstances through adaptive experiences, not separate products or rigid user categories.

---

## 2. Experience Model

Nemo operates as four connected stages within one coherent system:

1. **Understand** — Financial position, available-to-spend, income, expenses, commitments, and grounded insights.
2. **Reason** — Natural typed and voice conversations, contextual explanations, and honest uncertainty.
3. **Plan** — Budgets, savings goals, projections, scenarios, and trade-offs.
4. **Act** — Prepared financial actions, explicit user approval, atomic execution, and auditable outcomes.

### Five-Tab Responsibility Model

- **Home** — *Understand*: Financial snapshot, verified cash vs. projected allowance, budget progress, recent activity, and contextual Nemo insights.
- **Activity** — *Review*: Date-grouped transaction history, nature-aware filtering (expenses, income, transfers, savings), and transaction detail inspection/editing.
- **Plan** — *Plan*: Budgets, savings goals, and accounts/income sources.
- **Nemo** — *Reason and Act*: Conversational AI companion, voice input, and approval-gated action proposals.
- **Profile** — *Control*: Settings, account management, privacy/consent controls, and notification preferences.

These five tabs are connected responsibilities within one financial system, not independent feature modules.

---

## 3. Non-Negotiable Principles & Engineering Boundaries

### Product Principles
- **Simplicity without sacrificing depth.**
- **Intelligence without sacrificing trust.**
- **Automation without sacrificing user control.**
- **Understand before acting.**
- **Context over generic advice.**
- **Comprehensive capability, one coherent experience.**
- **Reduce cognitive load, not financial capability.**
- **Conversation should feel natural, not like operating software.**
- **One connected financial system.**

### Engineering & Safety Requirements
- **Grounded Intelligence:** Financial insights must be grounded in available data (`financeEngine.ts` and verified workspace records).
- **Honest Uncertainty:** Missing information and uncertainty must be acknowledged; estimates must never be presented as verified facts.
- **Deterministic Calculations:** *What If?* and financial calculations must be deterministic; AI may interpret and explain results, never invent financial numbers.
- **Explicit Approval:** No financial action executes without required explicit user approval (`nemo_confirm_proposal_atomic` / `executeConfirmProposal`).
- **Safe Outcomes:** Unknown execution outcomes must not trigger unsafe automatic retries; only read-only outcome lookup is permitted.
- **Offline Safety:** Offline functionality must preserve continuity without bypassing authentication, validation, RLS, or execution safeguards.
- **Explicit Consent:** Consent must be explicit and must never be inferred from conversation text.
- **Account Isolation:** User data and financial workspaces must remain strictly account-isolated.
- **Honest Capability Surface:** Unimplemented capabilities must never be marketed or displayed as available.

---

## 4. Offline Continuity Philosophy

> A network failure should interrupt connectivity, not the user's relationship with their money.

- **Continuity:** Cached snapshots and unfinished drafts (transactions, Nemo messages, reviewed voice transcripts) remain accessible across network drops and process restarts.
- **Honesty:** Cached/offline state and sync freshness are surfaced explicitly; remote-only capabilities are never presented as available offline.
- **Safety:** Offline mode never executes unapproved mutations or replays unknown outcomes.
- **Account Isolation:** Envelopes and drafts are strictly scoped to the authenticated account.
- **Recoverability:** Corrupt or unsupported local envelopes fail closed rather than silently becoming an empty workspace.

### Verified vs. Outstanding Status
- **Verified:** Standalone Android release APK (`com.aadillang.Nemo`) builds, installs, and launches independently of Expo Go and Metro; automated unit/integration tests verify envelope validation, draft lifecycle, serialized writes, auth-epoch protection, and unknown outcome handling.
- **Outstanding / Unverified:** Interactive on-device offline scenarios (A–I) on `emulator-5554` remain unverified (blocked by lack of an interactive Android UI automation driver). Local `AsyncStorage` is **unencrypted at rest**, and device-loss recovery is not guaranteed.

---

## 5. Vision vs. Implementation

The following signature experiences are under consideration as future product directions, **not** completed capabilities or delivery commitments:

- **What If?** — Deterministic scenario modeling with AI explanation *(not implemented in `src/`)*.
- **Money Story** — Narrative financial summaries *(not implemented in `src/`)*.
- **Goal Coach** — Proactive goal-pacing guidance *(not implemented in `src/`)*.
- **Nemo Watch** — Background monitoring and notification intelligence *(not implemented in `src/`)*.

---

## 6. Decision-Making Checklist

Every future feature proposal and engineering milestone must answer:

1. Does this help users understand, reason about, plan, or act on their money?
2. Does it reduce cognitive load?
3. Does it fit into the connected financial experience?
4. Is the information grounded and its uncertainty clear?
5. Does it preserve user consent, control, and financial safety?
6. Is the capability genuinely implemented and verifiable?
7. Does the complexity introduced justify the user benefit?
