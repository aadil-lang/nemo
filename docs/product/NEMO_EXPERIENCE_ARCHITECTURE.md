# Nemo — Experience Architecture

**Baseline:** [PRODUCT_CONSTITUTION.md](file:///c:/Projects/Nemo/docs/product/PRODUCT_CONSTITUTION.md)  
**Status:** Design & Architecture Specification (No runtime code modified)

---

## 1. Core Experience Loop

`Discover → Understand → Explore → Plan → Act → Learn and Adapt`

Nemo's five tabs (`Home`, `Activity`, `Plan`, `Nemo`, `Profile`) are connected views into one financial operating system, not isolated modules.

| Tab | Constitutional Role | Primary Questions Answered | Cross-Screen Handoffs |
| :--- | :--- | :--- | :--- |
| **Home** | Understand | What is my verified cash vs. projected allowance? Am I on track? | Tap insight → **Nemo** (pre-seeded context); tap category/recent → **Activity**; tap budget → **Plan**. |
| **Activity** | Review | What actually happened to my money? | Filter by nature (`expenses`, `income`, `transfers`, `savings`); tap row → `TransactionDetailModal`; pattern → **Plan** or **Nemo**. |
| **Plan** | Plan | Are my budgets, goals, and accounts aligned? | Adjust budgets/goals/accounts; future *What If?* simulator → **Nemo** for trade-off explanation. |
| **Nemo** | Reason & Act | Why is this happening, and what should I do next? | Typed/voice input → grounded answer or versioned proposal → explicit approval → `nemo_confirm_proposal_atomic` → updates **Home**/**Activity**/**Plan**. |
| **Profile** | Control | Who am I signed in as, and what have I consented to? | Consent toggles, account switching, sign-out (clears auth epoch & scopes local continuity). |

---

## 2. Connected User Journeys

1. **Onboarding → Initial Picture:** Conversational onboarding collects personal, income, expense, and goal context (with explicit consent and skip-to-dashboard) and immediately hydrates **Home**.
2. **Home → Activity → Plan:** A spending-spike insight on **Home** drills into filtered **Activity** rows, which link to **Plan** to adjust the category budget.
3. **Plan → Nemo → Act:** A goal shortfall in **Plan** opens **Nemo** with goal context; Nemo proposes a contribution or budget adjustment; the user explicitly approves; atomic RPC updates all three screens.

---

## 3. Adaptive User Scenarios

- **Student (Irregular Income):** Emphasizes *Verified Available Cash* over *Projected Allowance*, flags `insufficient` expected-income confidence honestly, and avoids fixed-salary assumptions.
- **Salaried Employee:** Separates `expected` salary from `recorded` income until received, tracks category budgets via `BudgetRingChart`, and highlights surplus for goals.
- **Debt & Savings Balancer:** Distinguishes credit-card repayments (no double-counting of purchases) and savings contributions (separate from ordinary expenses).
- **Incomplete Profile:** Allows dashboard access with explicit missing-input provenance rather than fabricated estimates.

---

## 4. Prioritized Implementation Sequence

1. **P0 (Foundation):** Cross-screen contextual deep-links (Home insight → Nemo/Activity; Activity pattern → Plan).
2. **P1 (Intelligence):** Interactive *Money Flow* & *Spending Patterns* drill-downs.
3. **P2 (Simulation):** Deterministic *Future Simulator (What If?)* in `PlanScreen` with Nemo explanation.
