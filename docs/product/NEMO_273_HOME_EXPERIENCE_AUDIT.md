# Nemo 2.7.3 — Home Experience Audit

Audit date: 2026-12-17  
Scope: read-only source inspection. No source, asset, dependency, configuration, database, backend, or financial-calculation files were changed.

## 1. Executive assessment

Home has a strong and unusually careful financial foundation. It distinguishes verified account cash from a calculated or estimated spending allowance, exposes provenance, explains the allowance formula, and uses deterministic finance-engine output rather than model-generated numbers. The current weakness is information hierarchy: the screen presents several valid summaries and action surfaces with similar visual weight before the user gets a single concise answer to “where do I stand?”

The implementation should be simplified around the existing data, not expanded with new product concepts. The recommended order is:

1. one primary financial-position answer;
2. one supported attention item;
3. a small next-action group;
4. progressively disclosed supporting detail.

This preserves the Understand responsibility of Home while leaving Reason, Plan and Act to Nemo, Plan and Activity respectively.

## 2. Current Home experience and data flow

### Screen structure observed

`src/screens/HomeScreen.tsx` currently renders, in order:

1. Period label, greeting and a `+ Quick Action` button.
2. An incomplete-onboarding banner when skipped steps exist.
3. A tappable compact Nemo character and contextual message.
4. A large position card containing either currently available cash, projected Available-to-Spend, or an unavailable state; provenance; explanatory copy; optional formula disclosure; and, when verified cash exists, a second projected allowance value.
5. A four-item `QuickActionGrid` for Expense, Income, Transfer and Ask Nemo.
6. Overall monthly budget ring.
7. Actual account balances.
8. Recorded/expected income, expenses and goal savings trio.
9. Category spending breakdown.
10. Category budget progress.
11. Up to four personalised insights.
12. Recent transactions.

The screen is a single `ScrollView` with a 16px content margin, 14px vertical gaps and 100px bottom padding. It is structurally readable, but the first viewport is likely to contain the greeting, setup/Nemo content, position card and part of the quick actions depending on device height. The user must scroll to reach the attention and supporting context that may matter most.

### Authoritative inputs and origins

| Home value | Source | Semantics / provenance |
|---|---|---|
| `availableToSpend` | `NemoStoreContext` derived selector → `computeAvailableToSpend` | Deterministic calculation from the current workspace snapshot. `calculated` when sufficient, `estimated` when inputs are partial or missing. |
| `currentlyAvailableCash` | `computeAvailableToSpend` | Cash based on recorded income and expenses, constrained by a verified account balance when present. It is not the same as projected allowance. |
| `actualVerifiedBalance` | `computeActualVerifiedBalance` through the finance engine | Account-derived balance; `null` when no usable non-credit-card balance is available. |
| `availableToSpend` projected allowance | `computeAvailableToSpend` | Effective expected/recorded income less net expenses, remaining reserved category budgets, savings commitment and debt obligation. Expected but unreceived income is tracked separately. |
| `unreceivedExpectedIncome` | `computeAvailableToSpend` | Difference between expected and recorded income; explicitly not received cash. |
| `budgetStatuses` | `computeBudgetStatuses` in `NemoStoreContext` | Deterministic period/category status including healthy, attention and over-budget. |
| Category spending | `computeCategorySpendingBreakdown` in `HomeScreen` | Period-scoped transaction aggregation; engine semantics exclude transfers, repayments and savings contributions and account for refunds. |
| Insights | `generatePersonalizedInsights` in `financeEngine.ts` | Deterministic insight generation with a `FinancialInsight` provenance and optional tab action. It can produce missing-data, negative allowance, headroom, budget, statement-review and goal observations. |
| Recent transactions | `workspace.transactions.slice(0, 5)` | Persisted workspace transactions in current array order; each row retains transaction provenance and nature badge. |
| Greeting/period | `workspace.profile`, `getCurrentFinancialPeriod` | User-provided/persisted profile and current financial-period label. |
| Nemo message/state | `selectDashboardNemoState` plus `globalNemoState` | Contextual companion presentation, not a financial calculation. It should support comprehension rather than compete with the position answer. |

### Calculation and correctness evidence

The finance engine documents and implements:

- effective monthly income as the maximum of expected and recorded standard income;
- net recorded expenses after refunds;
- remaining category budgets;
- savings commitment and monthly debt obligations;
- exclusion of internal transfers and credit-card repayments from income/expense totals;
- exclusion and deduplication rules for savings contributions;
- period assignment by `occurredAt`;
- isolation of actual account balances from calculated cashflow estimates.

`HomeScreen` preserves these distinctions in its copy and labels. In particular, it chooses `currentlyAvailableCash` when a verified balance exists and otherwise presents projected allowance or an unavailable state. The card also states that unreceived expected income is excluded from verified cash. This is a correctness strength to preserve.

One wording risk remains: “PROJECTED SPENDING ALLOWANCE” and “AVAILABLE TO SPEND” are both financially meaningful but can appear as two competing headline numbers in the same card. The redesign should keep both values when relevant, but establish the primary value as current position and visually subordinate the projection with an explicit “planning estimate” relationship.

## 3. Current problems ranked by user impact

### P1 — No single first-viewport financial answer

The greeting, onboarding banner, Nemo character, position card, and quick-action grid all appear before supporting data. The position card is the intended primary answer, but it is surrounded by other prominent surfaces. A user can understand that Nemo is active without immediately knowing whether the displayed number is cash, projection or incomplete.

Problem solved by recommendation: users should understand their present financial position in seconds, without parsing several cards or labels.

### P1 — Attention is generated but is below the main action cluster

`generatePersonalizedInsights` already creates the most relevant deterministic observations, including missing data, negative allowance and over-budget conditions. Home renders insights after budgets, spending, and the income/expense/savings trio. A genuine warning can therefore be visually and temporally distant from the number it explains.

Problem solved: important action-worthy information becomes discoverable without inventing a new alert system.

### P1 — Duplicate and competing action surfaces

Home contains the header `+ Quick Action` button and the four-item `QuickActionGrid`, including Ask Nemo. Activity also has its own contextual Add control, and Plan owns section-specific creation actions. On Home, the duplicate menu and grid consume early space and make the “next action” unclear.

Problem solved: users get a small contextual set of useful actions rather than a generic command palette on the most important viewport.

### P1 — Setup and missing-data states are not the same thing, but are presented similarly

The onboarding banner says setup was partially completed, while the position card may say that financial inputs are insufficient. These can coexist, but they answer different questions: one is a product setup task and the other is a calculation limitation. They should not compete as two equally urgent warnings.

Problem solved: users can distinguish “you may refine your setup” from “Nemo cannot calculate this safely yet.”

### P2 — Supporting detail is all expanded into a long reporting surface

Budget, balances, income/expenses/savings, categories, budgets, insights and recent transactions are all rendered as cards. None is inherently wrong, but the accumulation creates dashboard density and weakens the distinction between current position, attention, and reference detail.

Problem solved: the first viewport becomes calmer while detailed evidence remains available below the fold.

### P2 — Companion copy can imply more confidence than the data supports

The contextual Nemo message says “Looking calm” when the calculation is not insufficient and no over-budget condition exists. It is currently tied to the deterministic state selector, but the message is a qualitative interpretation. It should explicitly reflect partial/estimated status where applicable and avoid sounding like a complete assessment when the financial picture is incomplete.

Problem solved: users do not mistake companion tone for an authoritative financial conclusion.

### P2 — Source freshness and isolated failures are not represented at Home’s data boundary

The screen has a loading fallback when `workspace` or `availableToSpend` is absent, and the app shell exposes global sync errors. There is no Home-specific distinction between stale workspace data, an isolated statement/budget failure, and a valid partial calculation. The report does not establish that those states are currently observable from the source code.

Problem solved: users can tell whether they are seeing a safe partial answer, old data, or a temporary refresh issue.

### P3 — Several links are visually text-only

Formula disclosure, Manage/Activity/View all links and insight actions are direct `Pressable` controls. Their semantics are understandable in source, but shared 2.7.2 target conventions are not consistently applied to every Home link. This is an interaction-polish item, not a reason to change Home’s hierarchy before the primary information model is agreed.

Problem solved: secondary navigation is consistently reachable and announced.

## 4. Proposed information hierarchy

### Above the fold

The first viewport should contain only the following conceptual units:

1. **Context header:** period and greeting, kept compact.
2. **Position summary:** one headline answer with a plain-language status.
   - Verified current cash when an actual non-credit-card balance is available.
   - Otherwise projected Available-to-Spend only when the calculation is safe enough to show.
   - Otherwise “Not enough information yet” with the exact missing inputs.
   - Always show a concise provenance/status label.
3. **One attention item:** the highest-priority deterministic insight, only when supported.
4. **Next action:** at most two contextual actions derived from the current state, such as Add account balance, Add income, Review Plan, Review Activity, or Ask Nemo. The action must route to existing destinations and must not imply an unimplemented feature.

The Nemo character can remain as a compact companion element, but it should be visually subordinate to the position summary or folded into the attention/next-action area. It should not appear as a second headline.

### Below the fold

Progressively disclose evidence in this order:

1. **Position details:** verified cash versus projected allowance, expected income not received, and the existing formula disclosure.
2. **Planning snapshot:** overall budget and the most relevant budget warning.
3. **Account and cashflow context:** actual balances, recorded income, recorded expenses and savings.
4. **Spending detail:** category breakdown, category budgets and recent transactions.
5. **Additional deterministic insights:** remaining insights, each with provenance and an existing destination.

The redesign should not delete supporting detail. It should make the summary and the evidence relationship explicit.

### Text wireframe

```text
┌──────────────────────────────────────┐
│ December period       Hello, Maya    │
├──────────────────────────────────────┤
│ WHERE YOU STAND                      │
│ ₹42,500                              │
│ Current cash · Verified              │
│ Available in linked accounts         │
│                                      │
│ PROJECTED PLANNING ALLOWANCE         │
│ ₹31,200  · includes expected income  │
│                                      │
│ ATTENTION                            │
│ Dining budget is over its limit      │
│ Review Plan →                        │
│                                      │
│ NEXT                                  │
│ [Review Plan] [Add expense]          │
│                                      │
│ See how Nemo calculates this ↓       │
├──────────────────────────────────────┤
│ Planning snapshot                    │
│ Budget ring + one relevant status    │
├──────────────────────────────────────┤
│ Accounts and cashflow                │
│ Balances · income · expenses · goals │
├──────────────────────────────────────┤
│ Spending detail                      │
│ Categories · budgets · transactions  │
└──────────────────────────────────────┘
```

For an insufficient-data user, the position region becomes:

```text
WHERE YOU STAND
Not enough information yet
Add an account balance or income source
Missing: recorded income / verified balance
[Add account] [Add income]
```

This is more honest and more actionable than rendering a zero-like number.

## 5. State-by-state behavior

| State | Primary position | Attention | Next action | Supporting detail |
|---|---|---|---|---|
| New user, no records | “Not enough information yet”; do not show a fabricated zero | Explain that Nemo needs an income source or account balance | Add income, Add account; optionally Ask Nemo | Hide or collapse empty category/budget/transaction sections. Keep a calm explanation of what can be added later. |
| Accounts, no transactions | Verified account cash if available; otherwise safe partial estimate | Explain that transaction history is missing, so spending allowance is limited | Add expense, Import statement in Activity, or add income | Show account context; do not imply spending patterns or complete cashflow. |
| Transactions, incomplete income | Calculated/estimated position with missing-income wording | “Add income to improve the estimate” or the highest supported budget insight | Add income or Review Activity | Show recorded expenses and provenance; keep expected income distinct. |
| Expected but not yet received income | Current cash excludes unreceived income; projection may include it and must say so | Acknowledge the gap between received and expected money | Review income or Add account balance | Show expected and recorded income separately; never label expected money as current cash. |
| Partial or stale data | Show the last safe value only with a visible partial/stale status | Explain what is incomplete and whether refresh is available | Retry/refresh if supported, or correct the missing source | Preserve last-known supporting detail; do not silently convert stale data into verified status. Runtime freshness behavior is not established by current source inspection. |
| Meaningful insight | Position first, then exactly one highest-priority insight | Use existing deterministic insight tone/provenance and action target | Use the insight’s existing Plan/Activity destination | Keep remaining insights below the fold. |
| No meaningful insight | Position first, no forced generic insight | Omit the attention section rather than inventing reassurance | Use a small general action set only if useful | Supporting detail remains available; no decorative “calm” card is required. |
| Loading / refresh | Skeleton or calm loading state without old/new value confusion | Do not display a stale-looking new result as current | Retry only when an actual retry exists | Current source has a generic loading banner; a later implementation should preserve recoverability. |
| Isolated data-source error | Keep unaffected deterministic values visible | Identify the failed source and its consequence | Route to the relevant existing screen or retry | Do not replace the entire Home with a generic error if only one source failed. The current source does not expose per-source error state. |
| Insufficient for reliable position | Explicit unavailable state, not zero | Explain exact missing inputs | Add account balance or income | Keep formula and detail hidden or clearly marked unavailable until safe inputs exist. |

## 6. Retain, simplify, relocate and defer

### Retain

- `computeAvailableToSpend`, `computeBudgetStatuses`, `computeCategorySpendingBreakdown` and `generatePersonalizedInsights` unchanged.
- The distinction between `currentlyAvailableCash`, `actualVerifiedBalance` and projected `availableToSpend`.
- Provenance badges and the formula disclosure.
- Deterministic budget/status/insight action targets.
- Recent transactions with transaction nature and provenance.
- Existing Quick Action destinations, provided the Home presentation is reduced and contextual.
- Official Nemo character assets and reduced-motion behavior.

### Simplify

- Collapse the duplicate header Quick Action and four-item grid into a contextual next-action group.
- Convert the primary position card into a clearer “Where you stand” summary with a subordinate projection row.
- Limit the first-view attention area to one insight; leave the rest below the fold.
- Reduce repeated “Manage”, “Activity” and “View all” links competing with the summary.

### Relocate or progressively disclose

- Formula rows, detailed balances, trio metrics, category spending, category budgets and recent transactions move below the primary summary and attention/action block.
- Setup refinement can remain available, but should not displace a supported financial warning.
- Nemo’s conversational invitation belongs with the next action or as a compact secondary cue.

### Do not introduce

- What If?, Money Story, Goal Coach, Nemo Watch or any other unimplemented concept.
- New AI-generated financial numbers.
- A new data store or calculation layer.
- A new Home-specific interpretation of consent, approvals or financial safety.

## 7. Existing components and calculations to preserve

Likely implementation touchpoints, without changing them in this audit:

- `src/screens/HomeScreen.tsx`: reorder and simplify the existing composition; add state-specific presentation only from existing selector data.
- `src/components/DesignPrimitives.tsx`: reuse `Card`, `PrimaryButton`, `StateBanner`, `ProvenanceBadge`, `AnimatedNumber` and the 2.7.2 interaction conventions.
- `src/components/QuickActionGrid.tsx`: either make the existing grid contextual or replace its Home placement with existing action destinations; do not alter action semantics.
- `src/components/BudgetRingChart.tsx`: preserve as below-fold planning evidence.
- `src/components/NemoCharacter.tsx` and `src/services/character/nemoCharacterMotion.ts`: preserve asset/state behavior, reduce only its hierarchy if necessary.
- `src/store/NemoStoreContext.tsx`: preserve derived selectors and workspace hydration. A later implementation must not duplicate these calculations in Home.
- `src/services/finance/financeEngine.ts`: preserve all current formulas, transaction-nature exclusions, refund behavior, period boundaries, minor-unit arithmetic and sufficiency status.
- `src/types/domain.ts`: preserve `AvailableToSpendBreakdown`, `BudgetStatusItem`, `FinancialInsight` and `DataProvenance` semantics.

No calculation or data-origin defect was established by this audit. The main risk is presentation: the correct values can still be misunderstood when current cash, projected allowance and expected income appear together without a strong hierarchy.

## 8. Financial correctness risks and unresolved questions

### Identified presentation risks

1. A verified current-cash value and a projected allowance can be read as interchangeable because both are prominent numeric values.
2. A positive “Looking calm” companion message may sound more complete than the underlying partial/estimated status.
3. A missing-data insight appears after several supporting cards, so the user may not discover the reason a safe position cannot be calculated.
4. A generic loading banner does not establish whether a prior value is stale or whether the calculation is unavailable.

### Questions for implementation review

1. Should Home’s primary wording be “Current cash” whenever `actualVerifiedBalance !== null`, even if the calculated currently available cash is constrained below that balance by commitments? The existing implementation uses `currentlyAvailableCash`, not the raw account balance, and that semantic choice should be retained unless product approves a clearer label.
2. What freshness metadata, if any, is available for workspace/account/statement data? Current inspected Home inputs do not expose a per-source freshness contract.
3. Should the onboarding-resume banner be hidden when a more consequential deterministic insight exists, or become a secondary action below it?
4. Which two actions should be selected for each state? This can be deterministic from current missing inputs and insight action targets; it should not require an LLM.
5. On a narrow device, should the two contextual actions stack vertically or use a horizontally scrollable row? The answer requires runtime/device verification.

## 9. Ordered implementation plan for the next milestone

1. Add a small pure Home presentation selector that maps existing derived values to position status, one attention item and up to two existing next actions. Do not recalculate finance values.
2. Recompose `HomeScreen` so the first viewport contains the compact context header, primary position summary, supported attention item and contextual actions.
3. Make current cash, projected allowance and expected income visually and verbally distinct while retaining the existing formula disclosure.
4. Move supporting cards below the fold and collapse low-value empty sections without removing access to detail.
5. Apply the shared 2.7.2 touch-target and accessibility conventions to Home’s direct link controls.
6. Add deterministic tests for each state in the table, including insufficient data, expected-but-unreceived income, over-budget insight, no insight and empty workspace detail.
7. Validate small-screen layout, text scaling, reduced motion, safe areas and dark mode on a working emulator/device. Source inspection cannot establish these runtime properties.

## 10. Acceptance criteria for 2.7.3 implementation

- The first viewport answers “where do I stand?” with one dominant, correctly labeled position summary.
- Current cash, projected allowance and expected income cannot be mistaken for the same quantity.
- A supported high-priority insight appears before secondary reporting detail.
- Home presents no more than two contextual next actions above the fold, using existing destinations only.
- New and incomplete users receive an honest, actionable state without fabricated financial values.
- Users with no meaningful insight do not see a forced or decorative insight card.
- Partial, estimated, verified and unavailable states retain correct provenance and plain-language explanation.
- Existing deterministic finance calculations and transaction semantics remain unchanged.
- Supporting account, budget, spending and transaction detail remains accessible below the fold.
- Home does not introduce unimplemented product concepts or duplicate financial logic.
- Direct Home interactions meet shared accessibility and touch-target conventions.
- Automated state tests pass, and runtime verification is completed separately on an emulator/device.

## 11. Runtime verification status

No emulator, device, screenshot or runtime inspection was performed for this read-only audit. `adb` is not available on the current PATH, so small-screen, safe-area, keyboard, text-scaling, dark-mode and screen-reader behavior remain unverified.

## 12. Conclusion

Home already has the right financial ingredients and safe calculation boundaries. The next implementation should make those ingredients easier to understand by assigning them a clear order: position, supported attention, next action, then evidence. The change should be a hierarchy and state-presentation pass, not a new dashboard, calculation engine or feature expansion.
