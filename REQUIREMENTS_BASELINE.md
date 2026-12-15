# Nemo — Requirements Baseline

**Version:** 1.0  
**Status:** Working baseline for hackathon implementation  
**Product:** Nemo — AI-powered personal finance companion  
**Primary platform:** Mobile application  
**Initial market configuration:** India (INR), with a country- and currency-aware data model for later global use

---

## 1. Purpose and source of truth

This document converts the hackathon assignment and the product decisions made during planning into requirements that can be implemented and tested.

Each requirement is labelled by origin:

- **A — Assignment:** explicitly requested or directly implied by the assignment.
- **P — Product decision:** a product or UX decision made to make the experience coherent.
- **E — Engineering:** a technical or quality requirement necessary for reliable behaviour.

Priority labels:

- **P0 — Core demo:** required for the central end-to-end Nemo experience.
- **P1 — Assignment coverage:** important supporting capability; implement after the core journey is reliable.
- **P2 — Optional / stretch:** explicitly optional or not necessary to prove the central experience.

The brief does not provide numerical judging weights or a fixed technology stack. Do not treat either as specified requirements.

## 2. Product definition

Nemo helps a person understand their money, manage monthly finances and make better everyday financial decisions with an AI companion.

The defining product loop is:

1. Nemo learns the user's financial situation.
2. The application organises the user's financial records.
3. The dashboard explains the user's current financial position.
4. Nemo answers questions using those records.
5. Nemo proposes useful actions, and the user approves them.
6. The resulting changes appear consistently in the financial records and dashboard.

**Product principle:** Nemo is an AI-first personal finance companion, not an expense tracker with a disconnected chatbot.

## 3. Requirements register

### 3.1 App foundation and account

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| APP-001 | Provide a polished mobile launch and welcome experience introducing Nemo and its purpose. | A/P | P0 | A new user can launch the app and reach the welcome/onboarding entry point without a dead end. | Design foundation |
| AUTH-001 | Support signup and login. | A | P0 | Valid registration creates an account; valid login restores the user's own session; invalid credentials produce a clear error. | Backend, database |
| AUTH-002 | Support logout. | A | P1 | Logging out ends the session and returns the user to an unauthenticated state. | AUTH-001 |
| PROF-001 | Create and edit a user profile. | A | P0 | Profile fields save, reload and remain associated with the correct user. | AUTH-001, database |
| DEMO-001 | Provide a clearly labelled demo mode/account for repeatable judging. | P/E | P0 | A judge can enter a populated sample experience without mistaking sample data for their own verified financial data. | Seed data, user/session model |

### 3.2 Financial onboarding

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| ONB-001 | Collect relevant financial profile information: employment, income, income frequency, expenses, savings, debt/commitments, goals and financial challenges. | A | P0 | User can complete the required core questions; values are validated and saved to their profile. Optional questions are identified as optional. | AUTH-001, profile model |
| ONB-002 | Offer manual and voice-based onboarding input. | A | P0 | User can enter answers manually; user can record/speak an answer where supported; recognised text is visible and editable before confirmation. | ONB-001, voice capability |
| ONB-003 | Support the conversational Nemo-led onboarding experience. | P | P0 | Nemo asks relevant questions progressively, captures structured answers and does not silently change confirmed numeric values. | ONB-001, AI orchestration |
| ONB-004 | Allow users to review and correct their financial profile before finishing onboarding. | P/E | P0 | Review screen displays the collected fields; edits persist; confirmed values become the source for dashboard/AI context. | ONB-001 to ONB-003 |
| ONB-005 | Indicate onboarding progress and allow the user to resume incomplete onboarding. | P/E | P1 | Progress is visible; saved answers are restored when the user returns. | Persistence, ONB-001 |

### 3.3 Financial dashboard

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| DASH-001 | Present income and expenses for a clearly defined period. | A | P0 | Totals are calculated from the same records shown in Activity; period is visible. | Transaction services |
| DASH-002 | Present available balance / available-to-spend information without misrepresenting estimates as a bank balance. | A/E | P0 | Metric is labelled by its source/type; when inputs are insufficient, app explains this or withholds the estimate. | Financial profile, commitments, calculation service |
| DASH-003 | Show savings information, budget progress and a spending/category breakdown. | A | P0 | Displayed totals and percentages agree with saved transactions, budgets and savings goals. | Transactions, budget and goal services |
| DASH-004 | Show recent transactions and a clear entry point to Nemo. | A | P0 | Recent entries match Activity; selecting an entry opens its details; Nemo can be opened from the dashboard. | Transaction service, navigation |
| DASH-005 | Show useful, explainable financial insights. | A/P | P1 | Every displayed insight is based on available records, identifies the relevant period or comparison, and avoids unsupported claims. | Transaction history, insight rules |
| DASH-006 | Support first-use, empty, loading, error and incomplete-profile dashboard states. | P/E | P0 | Each state has an understandable message and an appropriate next action; no fabricated values are shown as real data. | Dashboard implementation |

### 3.4 Financial records, budgets and goals

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| FIN-001 | Let users create, view, edit and delete income and expense records. | A | P0 | CRUD operations persist; forms validate required fields; history reflects changes. | Database, API, user identity |
| FIN-002 | Support transaction dates, amounts, currency, descriptions, categories and income/expense direction. | P/E | P0 | Fields are stored consistently; amounts are interpreted using the specified currency and transaction direction. | FIN-001, category model |
| FIN-003 | Let users create and manage an overall monthly budget. | A | P0 | User can set, edit and remove a budget; used and remaining amounts update from eligible expenses. | FIN-001, calculation service |
| FIN-004 | Support category-level budgets and progress. | A | P0 | Category spending is compared against its configured limit; updates are reflected after transaction changes. | FIN-001, categories |
| FIN-005 | Let users create, update and track savings goals. | A | P0 | Goal has a target and progress; contributions and edits persist; progress is recalculated correctly. | Database, financial profile |
| FIN-006 | Keep dashboard, Activity, budgets and Nemo context consistent after a financial record changes. | P/E | P0 | A single saved change is reflected consistently across all affected views and AI tool results. | FIN-001 to FIN-005, shared services |

### 3.5 Nemo AI companion

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| AI-001 | Provide a text-based conversational AI companion. | A | P0 | User can send a message and receive a readable response; loading and failure states are handled. | Backend, LLM provider |
| AI-002 | Ground financial answers in the current user's saved financial information. | A/E | P0 | Questions about spending, income, budgets or goals use backend data; answer figures can be reconciled with the records. | FIN services, user isolation, AI orchestration |
| AI-003 | Support contextual follow-up questions. | A | P0 | Nemo can resolve follow-ups referring to the current conversation without confusing users or financial periods. | Conversation persistence/context |
| AI-004 | Provide personalised financial insights and explanations. | A | P1 | Insights reference identifiable records, categories or periods; unknown information is stated as unknown. | AI-002, insight service |
| AI-005 | Maintain conversation history. | A | P1 | A user can reopen a prior conversation; history is isolated by user. | Database, authentication |
| AI-006 | Let Nemo propose supported financial actions and require explicit user approval before execution. | A/P/E | P0 | Proposed action and parameters are shown; confirm executes once; edit changes parameters; cancel causes no mutation; result is reported only after backend success. | FIN services, action proposal model |
| AI-007 | Handle insufficient, ambiguous or conflicting information safely. | E | P0 | Nemo asks for missing details or explains the limitation instead of inventing a financial figure or taking an ambiguous action. | AI-002, validation |
| AI-008 | Support voice interaction with Nemo. | A | P0 | User can initiate voice input; the listening state is visible; recognised content is reviewable; spoken response is available where supported, with text fallback. | Voice services, AI-001 |

### 3.6 Mascot and experience

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| UX-001 | Use the Nemo character supplied with the assignment. | A | P0 | The supplied character asset is used; no unrelated replacement mascot is introduced. | Asset inventory |
| UX-002 | Give Nemo meaningful idle, happy, thinking, listening, concerned and celebration states where the supplied assets support them. | A/P | P1 | Relevant state changes are visible and do not block controls or navigation. | UX-001, animation approach |
| UX-003 | Keep Nemo present throughout the experience without obscuring forms or financial information. | P | P0 | Character placement is contextual and unobtrusive; small presence on primary screens and larger presence in onboarding/chat as appropriate. | Design system, UX-001 |
| UX-004 | Use consistent visual design, readable typography, clear hierarchy and mobile-appropriate touch targets. | A/P/E | P0 | Core screens share design tokens and components; primary controls are comfortably usable; content remains legible. | Design foundation |
| UX-005 | Respect reduced-motion preferences and provide non-animated fallbacks. | E | P1 | Core functionality remains available when motion is reduced or animation assets fail. | Animation implementation |

### 3.7 Statement import (optional feature)

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| STMT-001 | Allow optional PDF bank statement selection, validation and preview. | A (optional) | P2 | Supported PDFs can be selected and previewed; unsupported, oversized or unreadable files produce a clear error. | Private file storage |
| STMT-002 | Extract and normalise transaction information from a supported statement format. | A (optional) | P2 | For the supported format, dates, descriptions, amounts and debit/credit direction are parsed into a reviewable structure. | STMT-001, parser |
| STMT-003 | Categorise, detect likely duplicates and expose uncertain fields for review. | A (optional) | P2 | Confidence/uncertainty is visible; duplicate candidates are flagged; user can edit or exclude records. | STMT-002, categories |
| STMT-004 | Persist imported transactions only after user confirmation. | A/E | P2 | No imported record affects totals before confirmation; confirmed imports appear in Activity and dashboard. | STMT-003, FIN services |
| STMT-005 | Show import progress, completion summary and recoverable errors. | A | P2 | User can see processing state, imported/rejected counts and actionable errors. | STMT-001 to STMT-004 |

### 3.8 Notifications, settings and privacy

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| NOT-001 | Provide basic reminders/alerts for relevant financial events. | A | P1 | At least a basic supported reminder or budget alert can be demonstrated using actual user data. | Notification capability, financial events |
| NOT-002 | Let users manage notification preferences. | A | P1 | Preference changes persist and affect the relevant notification types. | NOT-001, profile settings |
| SET-001 | Provide profile and basic application preferences, including currency configuration. | A/P | P1 | User can view/edit supported settings; selected currency/locale is reflected consistently where implemented. | Profile, formatting utilities |
| SEC-001 | Isolate financial records and conversations by authenticated user. | E | P0 | Automated/API tests prove one user cannot read or modify another user's data. | Authentication, database access rules |
| SEC-002 | Protect uploaded statements and avoid public exposure of financial documents. | E | P2 | Statement objects are private and accessible only through authorised application flows. | STMT-001, storage permissions |
| SEC-003 | Explain relevant data handling and provide logout/account controls. | A/E | P1 | Privacy information is accessible; logout works; data handling is not misrepresented. | AUTH-002, settings |

### 3.9 Submission and demo

| ID | Requirement | Origin | Priority | Acceptance criteria | Dependencies |
|---|---|---|---|---|---|
| SUB-001 | Produce an installable mobile build using the submission format supported by the event. | A | P0 | Build installs and launches on the target platform/device used for judging. | Stable app, build configuration |
| SUB-002 | Produce a demo video showing the product's core value. | A | P0 | Video demonstrates a coherent real flow, not only static screens or disconnected mock interactions. | Stable demo dataset, tested flows |
| SUB-003 | Verify the demonstration journey and prepare recovery/demo data. | P/E | P0 | The main demo can be repeated from a known state; sample data is labelled; network or session recovery is documented. | DEMO-001, testing |

## 4. Financial data and calculation rules

### 4.1 Value provenance

Every material financial value should be identifiable as one of:

- **User-entered** — supplied directly by the user.
- **Imported** — extracted from a statement and not yet necessarily verified.
- **User-confirmed** — reviewed and confirmed by the user.
- **Calculated** — derived by deterministic application logic from recorded inputs.
- **Estimated** — a projection or approximation with its assumptions disclosed.
- **Verified external value** — only when a supported external source actually verifies it.

Do not label an onboarding value or calculated estimate as a live bank balance.

### 4.2 Core calculations

- Net cash flow for a period = eligible income − eligible expenses.
- Budget remaining = budget limit − eligible spending against that budget.
- Savings goal progress = confirmed saved amount ÷ target amount.
- Available-to-spend is a derived estimate and must declare its inputs/assumptions. Do not calculate an account balance from monthly income and expenses without a known opening balance and complete account coverage.

Money calculations must use decimal-safe arithmetic or integer minor units, not binary floating-point arithmetic. Every amount must be associated with a currency. Currency conversion is out of initial scope unless explicitly added later.

### 4.3 Rules still requiring a product decision before implementation

1. Which transaction date determines the reporting month: transaction date or posting date?
2. How are refunds and reversals represented?
3. How are transfers between the user's own accounts excluded from income/expense totals?
4. How are recurring expenses represented: generated transactions or scheduled commitments?
5. What exact inputs are required before showing an available-to-spend estimate?
6. Are savings contributions tracked as a separate movement, an expense, or both with safeguards against double counting?

Resolve these in the financial-domain milestone before implementing calculations.

## 5. Screen map

### Primary navigation

1. **Home:** financial overview, available-to-spend estimate (when supportable), budget progress, savings snapshot, insights, recent transactions and Nemo entry point.
2. **Activity:** transaction history, filters, transaction detail and add/edit flows.
3. **Plan:** overall budget, category budgets, savings goals and upcoming commitments.
4. **Nemo:** conversation, voice interaction, conversation history and approval cards.
5. **Profile:** personal details, preferences, notifications, privacy and account actions.

### Supporting screens/states

- Welcome, signup, login and demo entry.
- Guided onboarding, manual entry, voice capture and financial profile review.
- Add/edit income and expense.
- Transaction detail and delete confirmation.
- Create/edit budget and savings goal.
- Conversation empty, listening, thinking, response, failure and action-confirmation states.
- Dashboard empty/loading/error/incomplete-profile states.
- Optional statement upload, preview, processing, review and summary.
- Settings and notification preferences.

This screen map is a product proposal, not a screen list explicitly prescribed by the assignment.

## 6. Dependencies and implementation milestones

| Milestone | Scope | Requirements unlocked | Exit gate |
|---|---|---|---|
| M0 — Workspace and asset audit | Inspect existing project, assets, platform setup and available references; no feature implementation yet. | Establishes reliable starting point for all requirements. | Workspace state, asset inventory, blockers and next-step recommendation documented. |
| M1 — Mobile foundation | App scaffold if needed, design tokens, typography, shared components, navigation and core screen shell. | APP-001, UX-003, UX-004, initial screen structure. | App starts on target device; navigation and shared components work; type/lint/build checks pass. |
| M2 — Identity and financial domain | Auth/profile, database schema, transaction model, categories, financial calculation rules and user isolation. | AUTH-001, PROF-001, FIN-001, FIN-002, SEC-001. | CRUD/API tests pass; cross-user access tests pass; calculation rules documented. |
| M3 — Onboarding and dashboard | Conversational/manual/voice onboarding, review, persistence and dashboard data binding. | ONB-001 to ONB-005, DASH-001 to DASH-006. | New user completes onboarding and sees correct values derived from saved data. |
| M4 — Financial management | Transactions, budgets, savings goals and shared recalculation. | FIN-001 to FIN-006. | Add/edit/delete scenarios update all relevant views consistently. |
| M5 — Nemo AI | Grounded Q&A, follow-ups, tools, action proposals, approval and conversations. | AI-001 to AI-007. | AI can answer about a seeded transaction and perform one approved mutation with verified persistence. |
| M6 — Companion and supporting features | Voice response, mascot states, notifications, settings and optional PDF import. | AI-008, UX-001/002/005, NOT-001/002, SET-001, STMT-* as selected. | Each included supporting feature has a demonstrable happy path and error handling. |
| M7 — Submission readiness | Regression tests, demo seed/reset, installable build, device validation and demo video. | SUB-001 to SUB-003. | Repeatable demo and installable build verified on target device. |

Dependencies should be respected: AI financial answers depend on the financial model and services; statement import depends on transactions and categories; mascot animation depends on inspected assets.

## 7. Minimum end-to-end acceptance journeys

### E2E-01 — New user onboarding

A new user enters the app, registers or uses clearly labelled demo mode, provides employment, income, expenses, savings/commitments and a goal using manual or voice input, reviews the values, confirms them and reaches a dashboard populated from those saved values.

**Pass:** saved profile values match the review and dashboard; no fabricated financial values appear.

### E2E-02 — Transaction to dashboard

The user adds an expense, sees it in Activity, sees the relevant spending and budget update, edits the amount/category and sees all affected values recalculate.

**Pass:** all views use the same persisted record and deterministic calculation logic.

### E2E-03 — Grounded Nemo answer

The user asks how much was spent in a category for a specified period. Nemo retrieves the relevant records, calculates the result using backend services and explains the answer. The user asks a follow-up about the same result.

**Pass:** figures reconcile to saved records and follow-up context is retained.

### E2E-04 — Approved AI action

The user asks Nemo to set or change a category budget. Nemo presents the exact proposed category, amount and period. The user can confirm, modify or cancel.

**Pass:** cancellation creates no mutation; confirmation makes one validated change; dashboard reflects it; Nemo reports success only after the backend confirms it.

### E2E-05 — Voice interaction

The user initiates voice input, sees the listening state, speaks a question, reviews recognised text where applicable, receives a grounded answer and can hear a spoken response if voice output is available.

**Pass:** permissions and failures are handled; text fallback remains available.

### E2E-06 — Optional statement import

The user uploads a supported PDF, sees processing feedback, reviews extracted entries, corrects or excludes entries and confirms the import.

**Pass:** unconfirmed records do not affect totals; confirmed records appear consistently in Activity and dashboard.

## 8. Explicitly out of scope for the initial prototype

Unless the hackathon team later confirms otherwise, do not spend initial implementation time on:

- Direct banking or Account Aggregator integrations.
- Initiating bank transfers or paying bills.
- Investment or portfolio management.
- Credit scoring, lending or eligibility decisions.
- Autonomous financial actions without user approval.
- Support for every bank's PDF statement layout.
- A complex multi-agent architecture for its own sake.
- Live currency conversion or a complete international banking integration layer.

## 9. Open decisions to resolve before financial implementation

1. Confirm target platform and build deliverable (Android APK, iOS TestFlight, or both) from the event's exact submission instructions.
2. Confirm which authentication approach is appropriate for the available time and deployment environment.
3. Finalise transaction rules for refunds, transfers, recurring commitments and reporting periods.
4. Define the exact available-to-spend formula and minimum required inputs—or omit the metric until supportable.
5. Decide the first voice path and test it on the actual target device.
6. Inspect the supplied Nemo artwork and `Video Project 4.mp4` to select an animation strategy based on real assets.
7. Select one representative PDF statement format only if statement import is included.

## 10. Definition of done

Nemo is ready for submission when:

- The core onboarding, financial-management, dashboard and AI journeys pass end-to-end.
- The same persisted financial data drives the dashboard and AI tools.
- At least one AI-proposed financial change requires approval and is correctly persisted.
- The supplied character is integrated into the application experience.
- Voice and manual interaction are demonstrable as required by the brief.
- Included supporting features have loading, empty, error and success states appropriate to their use.
- User data is isolated and sample/demo data is labelled.
- The app installs and runs on the target platform.
- The demo can be repeated from a known starting state.
- The demo video clearly communicates the product's core value.

---

**Implementation rule:** Build and verify vertical user journeys. Do not mark a requirement complete because its screen exists; mark it complete only when its acceptance criteria pass.
