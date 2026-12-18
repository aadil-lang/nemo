# Nemo 2.7.1 — Full-App UI/UX Audit

Audit date: 2026-12-17  
Scope: read-only source inspection of the Expo/React Native application.  
No application, asset, dependency, configuration, or database files were changed.

## 1. Executive assessment

Nemo already has a credible visual foundation: the Calm Intelligence palette, Plus Jakarta Sans/Inter pairing, reusable cards and buttons, Nemo character states, provenance badges, reduced-motion support, explicit consent, and an approval gate for financial mutations. The product is materially safer and more understandable than a generic finance dashboard.

The main weakness is not visual identity; it is prioritisation. The application currently presents many correct capabilities at once. Home contains cash, projected allowance, budget, account balances, income/expense/savings summaries, categories, budgets, insights, recent activity and quick actions. Plan contains three sections and several modal forms. Nemo combines conversation, voice, playback preferences, grounded facts and proposal approval. This makes the product feel capable, but not yet effortless.

Recommended direction: preserve the existing identity and data boundaries, then refine hierarchy and progressive disclosure. The first implementation phase should establish shared interaction primitives and a consistent “primary insight → next action → supporting detail” pattern before polishing individual screens.

## 2. Application architecture and screen inventory

### Entry and navigation

- `App.tsx:25-48` defines the five primary tabs: Home, Activity, Plan, Nemo and Profile.
- `App.tsx:51-239` owns hydration, authentication, workspace failure, onboarding selection, global sync errors, tab rendering and the Activity contextual Add control.
- `App.tsx:241-285` renders the bottom tab bar and `QuickActionsModal`.
- Navigation is state-driven through `NemoStoreContext`, not a route stack. This is simple and predictable, but it limits deep links, back-stack semantics and restoration of a secondary screen/modal.
- `NemoStoreContext.tsx:200-309` owns initial hydration and auth lifecycle; `src/store/workspaceController.ts` and `workspaceActions.ts` contain the workspace state transitions and persistence paths.

### Primary screens

| Surface | Entry point | Main dependencies | Current role |
|---|---|---|---|
| Home | `src/screens/HomeScreen.tsx:36` | finance engine, insights, quick actions, character motion | Unified financial overview |
| Activity | `src/screens/ActivityScreen.tsx:39` | activity helpers, statement pipeline, transaction modal | Transaction history, import review and edits |
| Plan | `src/screens/PlanScreen.tsx:56` | budgets, goals, accounts/income, segmented control | Planning and source-data management |
| Nemo | `src/screens/NemoScreen.tsx:44` | orchestrator, voice hook, proposal UI | Conversational companion and approvals |
| Profile | `src/screens/ProfileScreen.tsx:18` | profile, consent, theme, notifications | Account, privacy and preferences |

### Secondary surfaces

- `src/components/QuickActionsModal.tsx:30-555`: Add expense, income, transfer and Ask Nemo menu plus forms.
- `src/components/TransactionDetailModal.tsx:37-314`: transaction detail, edit/delete actions and delete confirmation.
- `src/screens/ActivityScreen.tsx:654-772`: add/edit transaction modal.
- `src/screens/PlanScreen.tsx:588-772`: income, budget, goal, contribution and account modals.
- `src/components/ConversationalOnboardingView.tsx:41-162`: backend conversational onboarding, review, correction, consent and voice transcript flow.
- `src/screens/OnboardingScreen.tsx:80-1101`: fixed/local onboarding fallback, consent, statement upload and review.

### Reusable design primitives

- `src/components/DesignPrimitives.tsx:33-184`: `Card`, `PrimaryButton`, `ProvenanceBadge`.
- `src/components/DesignPrimitives.tsx:191-237`: progress and number animation.
- `src/components/DesignPrimitives.tsx:294-345`: `StateBanner` for loading, empty, success, attention and error states.
- `src/components/QuickActionGrid.tsx:23-85`, `src/components/SegmentedControl.tsx:20-91`, `src/components/BudgetRingChart.tsx:12-163` provide reusable patterns, but several screens still use direct `Pressable` text actions and inline styles instead of shared controls.

## 3. Design-system audit

### What works

- `src/theme/tokens.ts:5-31` centralises the requested palette, including Deep Forest, Soft Ivory, Nemo Teal, Soft Mint, Warm Amber and Soft Coral.
- `src/theme/tokens.ts:79-126` gives typography a clear role split: Plus Jakarta Sans for headings/body and Inter for numeric data.
- `src/theme/tokens.ts:130-226` provides light/dark semantic colors, card/button/input radii and motion tokens.
- `src/theme/ThemeContext.tsx:20-58` combines user preference with OS reduced-motion state.
- `DesignPrimitives.tsx:69-153` gives primary buttons consistent loading, disabled, press and accessibility behavior.
- Provenance is unusually strong for a finance product: `ProvenanceBadge` is used on balances, transactions, insights and planning data.

### Inconsistencies and risks

1. **Inline styling bypasses the system.** Screens frequently define colors, spacing, font sizes and button geometry inline. This makes future consistency difficult and produces local variations in Plan, Activity and Nemo.
2. **Touch targets are inconsistent.** `PrimaryButton` has a 46px minimum height, but many direct text actions in Plan, Profile, Activity and onboarding use small padding without a 44–48px target. Examples include delete/remove actions and filter/category chips.
3. **Typography becomes dense at the lower hierarchy.** Labels are often uppercase and 12px; multiple adjacent captions create a data-heavy feel, especially in Home and statement review.
4. **Cards are the default answer to every hierarchy problem.** Cards provide safety and grouping, but long vertical runs of similarly weighted cards make the app feel like a report rather than a calm operating system.
5. **Iconography is mostly consistent through Ionicons, but text emoji are mixed into important controls.** Nemo voice controls use `🎤`, `⏹`, `🔊` and `⏳` in `NemoScreen.tsx:174-270`; these vary by platform and reduce visual consistency.
6. **Semantic accessibility is incomplete.** Shared buttons and main tabs are labelled well, but many direct `Pressable` controls lack labels or roles. Switches also rely on adjacent visual text without a programmatic group label.
7. **Motion is thoughtfully guarded but not uniformly purposeful.** Shell transitions, section fades, progress bars and character motion are all available; the audit should distinguish orientation feedback from repeated decorative movement before adding more.

## 4. Screen-by-screen findings

### Home

Source: `src/screens/HomeScreen.tsx:36-602`.

Purpose: provide a unified picture of current cash, projected allowance, budgets, activity and insights.

Works well:

- The distinction between verified cash and projected allowance is explicit (`HomeScreen.tsx:180-246`).
- Formula disclosure is available instead of hiding calculation logic (`HomeScreen.tsx:247-302`).
- Provenance and insufficiency states are visible.
- Quick actions are discoverable through both the header and `QuickActionGrid` (`HomeScreen.tsx:154-155`, `319-322`).
- Cross-navigation to Activity and Plan is present.

Friction and recommendations:

- The first viewport contains a greeting, character message, large financial card, and then several competing summaries. The user must interpret “currently available cash,” “projected spending allowance,” “actual account balances,” and “recorded/expected income” before reaching an action.
- The primary metric should have one sentence answering “What can I safely do next?” with supporting values collapsed or secondary.
- `Personalised Insights` (`HomeScreen.tsx:497-535`) is useful but appears late and competes with budget/category sections. Surface one highest-value insight near the primary metric; keep the remainder below.
- The “+ Quick Action” header button and grid are duplicate entry points. Keep both only if their roles are differentiated; otherwise use one consistent primary Add affordance.
- The home feed is long and card-heavy. Grouping related information into expandable sections would reduce scroll fatigue without removing data.
- Empty states are accurate but often tell users to go elsewhere. Where possible, provide one direct action and explain its benefit in plain language.

Missing states to verify in implementation:

- stale workspace versus fresh calculation;
- partial account/income data with an explicit next action;
- no insights versus insight loading;
- error in one card without blocking the whole Home surface.

Priority: P1 information hierarchy, P2 card density and duplicate actions.

### Activity

Source: `src/screens/ActivityScreen.tsx:39-772`, `src/components/TransactionDetailModal.tsx:37-314`.

Purpose: review transactions, search/filter, import statements, edit details and delete records.

Works well:

- Date grouping, search, activity filters and category filters are implemented (`ActivityScreen.tsx:440-524`).
- Transaction rows expose amount, category, date, nature and provenance (`ActivityScreen.tsx:548-637`).
- Statement import is safety-oriented: candidates are reviewed, duplicates are called out, and approval is explicit (`ActivityScreen.tsx:284-438`).
- Transaction detail has a separate delete confirmation path (`TransactionDetailModal.tsx:266-313`).

Friction and recommendations:

- The screen presents three prominent actions (`+ Expense`, `+ Income`, `Import PDF`) and the shell adds another Activity “Add” FAB. This is functionally clear but visually redundant.
- Search and two horizontal filter rows consume vertical space before the transaction list. On a small screen, the list’s context can disappear quickly. Keep the active filter summary visible and use a single filter sheet if density becomes a problem.
- Statement review is a high-risk workbench embedded in the general activity feed. It deserves a clearer step indicator: imported → needs review → approved → saved.
- “Type,” “Approve,” and “Skip” controls in each statement candidate are small direct pressables and need larger targets and explicit accessibility labels.
- Transaction nature labels are good, but refunds, transfers and repayments could use more distinct visual grouping than a small badge.
- Add/edit transaction modal fields are visually generic and do not appear to have explicit field labels in the inspected section beyond uppercase labels; keyboard and error focus behavior should be verified on device.

Priority: P1 statement-review clarity and action hierarchy, P2 touch targets and filter density.

### Plan

Source: `src/screens/PlanScreen.tsx:56-777`, `src/components/SegmentedControl.tsx:20-91`, `src/components/BudgetRingChart.tsx:12-163`.

Purpose: manage budgets, goals, accounts and income sources.

Works well:

- The Budgets/Goals/Accounts segmentation is simple and discoverable.
- Budget progress uses a visual ring and remaining/over-budget language.
- Goals show progress, current/target amounts and target date.
- Accounts and income sources preserve provenance and distinguish actual balances from cashflow estimates.
- Forms validate positive amounts and show shared error banners.

Friction and recommendations:

- Plan is a management console with three different mental models. The user must choose a section before understanding what needs attention.
- The default Budgets section is not an attention summary; it is a CRUD surface. Add a compact top-level status such as “2 budgets need attention” without replacing the existing sections.
- Five separate center modals use the same visual shell but are defined inline. On small screens, keyboard coverage and content overflow are risks because the modal body is not consistently scrollable.
- Delete/remove actions are low-emphasis text links adjacent to important data. This is visually calm but may be hard to discover and weakens destructive-action comprehension.
- Goal contribution and goal creation are separate modal paths; the relationship should be clearer after a goal is created.
- Section state is local to the component, so leaving Plan resets the selected section. This is not incorrect, but it can feel disorienting when a user returns from a cross-link.

Priority: P1 planning attention model and modal usability, P2 destructive-action discoverability.

### Nemo

Source: `src/screens/NemoScreen.tsx:44-646`, `src/hooks/useVoiceConversation.ts:33+`.

Purpose: personal financial conversation, voice interaction and explicit proposal approval.

Works well:

- The screen clearly communicates groundedness and the approval boundary (`NemoScreen.tsx:164-166`).
- Voice has recording, cancellation, transcription, review/edit, retry and send states (`NemoScreen.tsx:139-225`, `397-447`).
- Conversation bubbles distinguish You/Nemo, grounded facts show provenance, and proposals have an explicit confirmation gate (`NemoScreen.tsx:449-568`).
- Speech preferences and reduced-motion support exist.

Friction and recommendations:

- The hero contains character, promise copy, voice, playback, new-chat, language and rate controls before the conversation. This is a lot of control surface for a companion whose primary job is to answer one question.
- “New chat” is adjacent to voice controls and can feel destructive or ambiguous. Give it a clear reset confirmation or place it in a conversation menu.
- Emoji controls are platform-variable and compete with the character as the visual anchor.
- The input placeholder combines read-only questions and mutation examples (“Add ₹450 expense…”). That is useful but increases cognitive load and makes the approval boundary depend on reading surrounding copy.
- Proposal cards should show a concise “what changes / where / when” summary before the confirmation buttons, with a visually stronger distinction between pending, confirmed and cancelled.
- Loading/speaking/listening states are functionally present, but the screen has many simultaneous banners and controls. A single compact status rail would be calmer.
- Conversation history has no visible pagination or history management beyond “New chat”; long histories will increase scroll burden.

Priority: P1 conversation/proposal hierarchy, P2 control density and reset clarity.

### Profile

Source: `src/screens/ProfileScreen.tsx:18-330`.

Purpose: account management, market/currency settings, privacy consent, accessibility and notifications.

Works well:

- Privacy & Consent is a clearly named section (`ProfileScreen.tsx:196-239`).
- Consent persistence failures are visible rather than silently ignored.
- Appearance, reduced motion and notification preferences are grouped logically.
- Account and sign-out actions are easy to find.

Friction and recommendations:

- Profile is a long settings page with account, globalisation, financial targets, consent, appearance and notifications all at the same card level. A settings index or grouped navigation would improve scanning.
- Consent descriptions are accurate but the difference between “financial data processing,” “AI context retrieval,” and “statement parsing” requires domain interpretation. Add a short “what this changes” explanation and a status label without changing semantics.
- Country and currency are large chip lists; they will scale poorly as supported markets grow. A searchable picker is a future refinement, not required for this audit.
- `Switch` controls have no explicit accessibility labels in the inspected source. The adjacent copy may not be announced as one setting on all screen readers.
- “Dark theme preview” is phrased as a preview although it changes the actual theme. Rename for expectation clarity in a future implementation.

Priority: P1 consent comprehension and settings scanning, P2 picker and accessibility refinement.

### Onboarding

Sources: `src/screens/OnboardingScreen.tsx:80-1101`, `src/components/ConversationalOnboardingView.tsx:41-162`.

Purpose: authenticated backend conversational onboarding, with fixed/local fallback and explicit consent.

Works well:

- Authenticated backend onboarding is selected in `OnboardingScreen.tsx:132-140`; local/offline compatibility remains available.
- Conversational onboarding explicitly allows skipping and lightweight completion (`ConversationalOnboardingView.tsx:146`, `158-159`).
- Extracted information, provenance labels, correction, review, ambiguity and consent are surfaced.
- Stable retries, profile conflict handling and session refresh are already wired into the mobile path (`ConversationalOnboardingView.tsx:83-109`).
- Consent is visibly separate from approval and can be declined.

Friction and recommendations:

- There are two materially different onboarding experiences: the conversational backend path and the fixed/local wizard. This is necessary for compatibility, but the visual difference should be made explicit so users do not interpret the fallback as a broken conversation.
- The conversational view places messages, “What I heard,” review, clarification, consent, retry, voice review, correction and completion controls in one long scroll. Progressive disclosure would make the conversation feel less like a form.
- The current “What I heard” panel only reflects the latest decision’s extracted candidates; the final review is the broader summary. Users may not understand the difference between temporary extraction and persisted understanding.
- Consent status is accurate but appears in-flow; a compact explanation of “not needed to finish” should be consistently visible when the user declines.
- The fixed wizard still contains many fields and statement import steps. It remains a compatibility path, but its density reinforces the perception of onboarding as a questionnaire.

Priority: P1 dual-path clarity and progressive disclosure, P2 review/consent comprehension.

## 5. Interaction journeys

### New user → first dashboard

The shell correctly gates workspace hydration and onboarding. The conversational path can finish with an empty profile, and the fixed path supports dashboard entry with incomplete setup. The main friction is that the user’s first useful outcome is not framed as a single next step: they encounter consent, profile facts, financial context and completion controls together.

Recommendation: define a visible first-session outcome such as “Ask Nemo your first question,” “Add one account balance,” or “Record your first expense,” without making any financial disclosure mandatory.

### Record an expense

Home quick actions, the Activity buttons and the Activity FAB all reach the same `QuickActionsModal`. This is safe and functional but redundant. The modal is form-heavy and relies on category/account selection controls; success feedback is present through store state and haptics, but the post-save destination/context is not strongly signposted.

### Review a transaction

Activity rows open `TransactionDetailModal`, where edit and delete are available. The confirmation boundary for deletion is good. The journey would benefit from a clearer distinction between “correct details,” “delete,” and informational metadata, especially for transfers/refunds/repayments.

### Create budget, goal or account

Plan’s segmented control is understandable, but the user must know where the needed source data belongs. The budget/goal/account modals are consistent enough to learn, yet repeated center-modal forms make the experience feel administrative. Inline contextual creation from Home is a high-value refinement.

### Ask Nemo

Nemo communicates safety and groundedness well. The main journey risk is control overload before the first message. Voice is discoverable but competes with language, rate, playback and reset controls. Proposal approval is present and safe, but the visual hierarchy should make “review this change” more prominent than the surrounding conversation.

### Voice interaction

The voice state machine supports recording, cancellation, transcription, review/edit, retry and send. Raw audio is not presented in the UI. The primary gap is density and control discoverability on small screens, which requires runtime verification.

### Consent

Profile and onboarding both expose explicit consent controls. Persistence errors are visible. The opportunity is explanatory: present the three consent categories with short impact statements and actual persisted status, while keeping the current authorization semantics unchanged.

## 6. Product differentiation and discoverability

| Signature experience | Current evidence | Natural entry point | Audit recommendation |
|---|---|---|---|
| Nemo Home | Implemented as Home overview, finance engine and insights | Home | Make one primary insight/action dominant; keep supporting cards secondary |
| Ask Nemo | Implemented in `NemoScreen.tsx` and quick actions | Home Quick Action Grid and Nemo tab | Reduce pre-chat controls and clarify read-only vs proposed actions |
| What If? | No dedicated scenario/simulation implementation found | Nemo, once engineered | Do not present as existing; reserve a suggested prompt only after feature work exists |
| Money Story | No narrative feature found; insights are deterministic cards | Home or Nemo | Future feature; current insights can be framed as “This period” evidence, not a story |
| Goal Coach | Goal CRUD/progress exists in Plan; no adaptive coach found | Plan Goals and Nemo | Improve goal progress/action language first; adaptive coaching is new engineering |
| Nemo Watch | Notification preferences exist; backend notification route remains a placeholder | Profile preferences and Home attention state | Do not imply active alerts; implement notification workflow separately |

## 7. Accessibility and responsive review

Positive evidence:

- Main tabs, quick actions, transaction rows, Nemo voice controls and onboarding correction controls have many explicit labels.
- `PrimaryButton` provides a shared accessible button role and minimum height.
- Reduced-motion support is implemented at both OS and user-preference levels.
- Numeric values use Inter/tabular-style numeric typography.

Gaps to address:

- Many direct `Pressable` text actions in Plan, Profile and Activity do not define `accessibilityRole` or labels.
- Several chips and filters are visually selectable but are not consistently announced as selected controls.
- Switches should receive labels that combine the setting name and consequence.
- Center modals need keyboard-aware behavior and scroll protection, especially Plan forms and Activity add/edit.
- The shell’s absolute Activity FAB (`App.tsx:201-226`) should be checked against bottom safe-area insets and the tab bar on small devices.
- Long captions, uppercase labels and three-column Home summaries need text-scaling verification.
- No runtime evidence was available for screen readers, keyboard overlap, landscape, small-screen wrapping or dark-theme contrast.

## 8. Runtime evidence

No Android emulator or physical device was available. `adb devices` could not run because `adb` is not installed or not on PATH. No screenshots or device-level claims are made.

This report is therefore based on source inspection and existing automated coverage only. Runtime verification remains required for:

- five-tab layout and bottom safe-area behavior;
- small-screen Home density;
- Activity filters and statement review;
- Plan modal keyboard behavior;
- Nemo voice and proposal states;
- onboarding scroll/correction/consent states;
- screen-reader announcements and text scaling.

## 9. Prioritized issue register

### P0 — Broken, misleading or unsafe UX

No P0 issue was established by source inspection. Financial mutation approval, consent persistence boundaries, provenance and error paths are stronger than average.

### P1 — Major usability or product clarity

| ID | Finding | Evidence | Recommended direction |
|---|---|---|---|
| P1-01 | Home has too many equally weighted summaries | `HomeScreen.tsx:197-551` | Establish one primary insight/action and progressively disclose supporting data |
| P1-02 | Nemo’s pre-chat control surface is overloaded | `NemoScreen.tsx:151-322` | Move secondary voice/preferences into a compact control surface |
| P1-03 | Statement review is embedded in Activity without a clear workflow model | `ActivityScreen.tsx:284-438` | Add explicit review stages and a persistent save-status summary |
| P1-04 | Plan is a CRUD console rather than an attention-oriented planning surface | `PlanScreen.tsx:259-585` | Add attention summary and contextual next actions above sections |
| P1-05 | Consent categories require too much interpretation | `ProfileScreen.tsx:196-239`, `OnboardingScreen.tsx:419-507` | Add plain-language impact/status explanations without changing semantics |
| P1-06 | Conversational and fixed onboarding paths feel like different products | `OnboardingScreen.tsx:132-140`, `80-1101` | Make fallback mode explicit and keep common completion/review language consistent |

### P2 — Visual consistency and interaction polish

| ID | Finding | Evidence | Recommended direction |
|---|---|---|---|
| P2-01 | Inline styles create local spacing and typography variants | Screens and modals throughout `src/screens` | Expand shared primitives/tokens before screen-specific polish |
| P2-02 | Direct text actions have inconsistent touch targets and labels | Plan, Profile, Activity and onboarding pressables | Use a shared tertiary/action-link primitive with 44px targets |
| P2-03 | Emoji icons appear in primary Nemo voice controls | `NemoScreen.tsx:174-270` | Use consistent icon assets with text labels |
| P2-04 | Repeated cards create long, high-density feeds | Home and Plan | Use section hierarchy, summaries and expandable detail |
| P2-05 | Center modals are not consistently keyboard/scroll resilient | `PlanScreen.tsx:588-772`, Activity modal | Standardise a keyboard-aware form-sheet primitive |
| P2-06 | Activity has duplicate Add entry points | `App.tsx:201-226`, `ActivityScreen.tsx:249-268` | Unify or clearly differentiate contextual actions |

### P3 — Optional enhancement

- Deep links or route restoration for Plan subsections and modal contexts.
- Searchable country/currency pickers.
- A unified notification center once Nemo Watch is implemented.
- A narrative layer for Money Story after product semantics and data retention are defined.

## 10. Recommended implementation sequence

### Phase 1 — Shared interaction foundation

Likely files/components:

- `src/components/DesignPrimitives.tsx`
- new shared action-link, form-sheet and section-summary primitives
- `src/theme/tokens.ts`
- `App.tsx`

Acceptance: 44–48px touch targets, consistent tertiary actions, keyboard-safe modal behavior, safe-area-correct contextual actions, and labels for all interactive controls.

### Phase 2 — Home hierarchy

Likely files:

- `src/screens/HomeScreen.tsx`
- `src/components/QuickActionGrid.tsx`
- `src/components/BudgetRingChart.tsx`

Acceptance: one clear primary financial answer, one next action, supporting details still available, and empty/partial data states understandable in the first viewport.

### Phase 3 — Nemo and Activity workflows

Likely files:

- `src/screens/NemoScreen.tsx`
- `src/screens/ActivityScreen.tsx`
- `src/components/QuickActionsModal.tsx`
- `src/components/TransactionDetailModal.tsx`
- `src/hooks/useVoiceConversation.ts`

Acceptance: reduced control clutter, clear voice state rail, explicit proposal review hierarchy, statement-review stages, and no duplicate Add affordances.

### Phase 4 — Plan and Profile comprehension

Likely files:

- `src/screens/PlanScreen.tsx`
- `src/screens/ProfileScreen.tsx`
- `src/components/SegmentedControl.tsx`

Acceptance: planning attention summary, clearer goal/account relationships, consent consequence/status language, and accessible settings controls.

### Phase 5 — Onboarding convergence and runtime validation

Likely files:

- `src/screens/OnboardingScreen.tsx`
- `src/components/ConversationalOnboardingView.tsx`
- `src/services/onboarding/onboardingHelpers.ts`

Acceptance: backend and local fallback paths share visual vocabulary, optionality remains clear, review/consent are progressively disclosed, and the complete journey passes emulator verification at small-screen dimensions.

## 11. Acceptance criteria for the UI/UX polish milestone

- All five tabs have a clear primary purpose and one obvious next action.
- Home communicates the user’s current financial situation without requiring interpretation of multiple competing hero metrics.
- Activity supports scan, filter, review, edit and safe delete with consistent touch targets and status feedback.
- Plan communicates what needs attention before presenting CRUD forms.
- Nemo prioritises conversation, makes voice state clear and makes proposal approval unmistakably explicit.
- Profile makes consent, account, appearance and notifications easy to scan and accessible.
- Onboarding feels conversational in backend mode and understandable in fallback mode; optional fields remain optional.
- Shared primitives cover buttons, tertiary actions, banners, form sheets, section summaries and touch-target conventions.
- Color, typography, spacing, radii, provenance and reduced-motion behavior remain within the existing Calm Intelligence system.
- Small-screen, keyboard, text-scaling, screen-reader and dark-theme behavior are verified on a working Android emulator or device.
- No new capability is presented as available until its underlying engineering exists.

## 12. Audit conclusion

Nemo does not need a visual rewrite. It needs a hierarchy pass: fewer competing primary actions, clearer progressive disclosure, standardised secondary controls, and a more explicit relationship between insight and action. The strongest first investment is shared interaction primitives plus Home/Nemo/Activity hierarchy, followed by Plan/Profile comprehension and finally onboarding convergence.

Runtime screenshot and device accessibility findings remain open because Android tooling was unavailable during this audit.
