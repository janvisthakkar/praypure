---
cursor:
  subagentId: "bc-cd1c5af1-db41-5588-87eb-3e2308d663f6"
---

# PrayPure Connect — Response to the Independent Design Review (13 Findings)

**Scope of this document:** documentation only. No application source, `supabase/`, `package.json`, `app.json`, production data or APK was touched while writing it. It summarises corrections that already exist in the design documents; it does not introduce new requirements.

**Design status: NOT approved for implementation.** See the closing statement.

## Evidence labels used throughout

| Label | Meaning in this document |
|---|---|
| **Static Inspection** | Reading and `grep`-checking the design documents and prototype source. Nothing was run. |
| **Browser Prototype Simulation** | `prototype/index.html` opened and exercised in headless Chrome only. It uses in-memory sample data and simulated voice, push, GPS and sync. It is not evidence for PostgreSQL, RLS, Android or real devices. A recorded walkthrough exists at `/cursor/stores/bc-bed84e6f-d16c-4274-88a2-961cfa8b2190/artifacts/praypure_prototype_walkthrough.webm`. The author of this file did not re-run or re-watch it. |
| **PGlite Suite** | **Not Executed.** |
| **Real PostgreSQL Suite** | **Not Executed.** |
| **Android Emulator** | **Not Executed.** |
| **Real Android Hardware** | **Not Executed.** |

**No PGlite, PostgreSQL, emulator or device test is marked passed anywhere.** After the N-5 fix, `UI_REGRESSION_CHECKLIST.md` marks `Browser Prototype Simulation: Passed (headless Chrome, sample data)` only on the 21 rows for the flows listed under N-5 below, each with a scope note. Every other row, and every PGlite, Real PostgreSQL, Emulator and Hardware cell, stays `Not Executed` or `N/A`.

**Limits of the static inspection:**
- The store holds only the design documents and the prototype. The `C:\pp\src\` source and `../supabase/migrations/` were not available here.
- Statements such as "verified against 33 migrations" and "74 files" are claims made by the documents. They were not independently re-verified for this response.

All files below are under `/cursor/stores/bc-bed84e6f-d16c-4274-88a2-961cfa8b2190/docs/`.

---

## Finding 1 — Feature preservation matrix covering every existing capability

- **Correction made:** `FEATURE_PRESERVATION_MATRIX.md` now maps `FP-01`..`FP-35`. Each row has the existing file/RPC, current behaviour, target screen, disposition, acceptance criteria and a `REG-*` test ID.
  - `FP-01`..`FP-19` are the 19 review-flagged capabilities: forced password change, Admin PIN lock/recovery, password reset and session revocation, GPS settings and work hours, warehouse/location management, distributor areas, salesman assignments, credit days, distributor login provisioning, salesman compensation, Sunday attendance confirmation, reopening declined orders, admin fulfilment on behalf of distributors, voice entry and voice stock adjustment, bulk stock corrections, repeat order, shop GPS pins and nearby shops, WhatsApp slips and day summaries, and existing histories.
  - `FP-20`..`FP-33` cover the other active `0.1.23` features.
  - `FP-34` (preset date chips) and `FP-35` (6 unused orphan files) are the only **Proposed Removals**.
  - `AGENTS.md` A5 makes the matrix a standing rule: nothing may be removed or hidden without owner approval.
- **Affected documents:** `FEATURE_PRESERVATION_MATRIX.md`, `AGENTS.md` (A5), `RPC_CONTRACT_MAPPING.md` (Section 3 inventory of existing RPCs), `requirements-traceability.md` (Section 2 `FP` mapping), `UI_REGRESSION_CHECKLIST.md` (Section 5 per-FP rows), `SCREEN_INVENTORY.md` (every screen tagged with its `FP` IDs).
- **Outstanding decisions:**
  - Owner approval of the two removals `FP-34` and `FP-35`.
  - `FP-13` behaviour depends on [OPEN-01](#open-01).
  - `FP-22` SKU-level assorted allocation depends on [OPEN-06](#open-06).
- **Verification evidence:**
  - Static Inspection: matrix rows exist for all 19 named capabilities and carry `REG-*` IDs that match `UI_REGRESSION_CHECKLIST.md` Section 5.
  - Static Inspection: the prototype has a guided scenario for most of them (Admin PIN lock, forced password change, GPS settings, Sunday confirmation, repeat order, reopen request, voice simulator, day summary).
  - Browser Prototype Simulation: exercised in headless Chrome only, with simulated data.
  - Not Executed: PGlite, Real PostgreSQL, Emulator, Real Android Hardware.
  - The "no regression" claim is a design claim until the `REG-*` suite runs.

## Finding 2 — Runnable, self-contained interactive prototype

- **Correction made:** `prototype/index.html` is a single HTML file (2,787 lines) with role switching (Admin, Distributor, Salesman), a language toggle, and three viewport frames: 360×640, 412×915 and desktop 1280×800. It includes a guided-scenario menu with about 55 entries, all dialogs/sheets as simulated overlays, an offline queue inspector, and a reset-sample-data action.
- **Affected documents:** `prototype/index.html` (new); `SCREEN_SPECIFICATIONS.md`, `SCREEN_INVENTORY.md` and `USER_JOURNEYS.md` are the contract it was built against.
- **Outstanding decisions:**
  - Drift notes N-1 and N-2 are fixed (see "Open discrepancies").
  - The "Sample Data Only" badge must stay.
  - [OPEN-05](#open-05): product photos. The prototype uses sample-placeholder badges only.
- **Verification evidence:**
  - Static Inspection: the file has exactly one `<script>` tag and no `src="http…"`, `href="http…"` or `@import`. `localStorage`, `fetch(` and `XMLHttpRequest` have 0 matches. The header states "Zero network calls, zero external assets. All state is in-memory." Frame sizes are defined in CSS (`.frame.sm` 360×640, `.frame.md` 412×915) and a `SIZES` table.
  - Browser Prototype Simulation: opened and exercised in headless Chrome. This proves the file runs in a browser. It does not prove the React Native app behaves the same way.
  - Not Executed: Emulator and Real Android Hardware. Safe-area insets, keyboard avoidance, `hitSlop` and the `44dp` floor are simulated in CSS and unproven on Android.

## Finding 3 — Simplified distributor stock row; bulk actions at screen level

- **Correction made:** [DEC-10](DESIGN_DECISION_LOG.md) fixes each expanded fragrance row to five elements:
  1. name (plus a `Low` badge),
  2. stock,
  3. effective rate (`Custom` or `Std`),
  4. direct `[Edit rate]`,
  5. `[⋯]` with `Low stock alert`, `Correct stock` and `Stock history`.
  - `Bulk stock correction` (`admin_record_distributor_stock_batch`) and `Stock count` stay in the screen header or action bar (`FP-15`).
  - `[Edit rate]` opens `DistributorRateSheet` with MRP, Standard, Current, an input, `Reset to standard` and inline price history. It reuses the existing `admin_set_distributor_prices` and `admin_distributor_price_history`. No new rate RPC is proposed.
- **Affected documents:** `DESIGN_DECISION_LOG.md` (DEC-10), `AGENTS.md` (B4), `UI_UX_DESIGN_SYSTEM.md` (`ProductBrowser`), `SCREEN_SPECIFICATIONS.md`, `SCREEN_INVENTORY.md` (B2), `USER_JOURNEYS.md` (A3), `UI_REGRESSION_CHECKLIST.md` (`DEF-05`, `CORE-06`), `RPC_CONTRACT_MAPPING.md` (`admin_distributor_catalogue` extension), `prototype/index.html`.
- **Outstanding decisions:**
  - [DEC-10](DESIGN_DECISION_LOG.md) is a design decision awaiting user approval of the whole design.
  - Optional `effective_from` on distributor rates is **not approved**. `RPC_CONTRACT_MAPPING.md` says "if approved". The prototype's "Effective Date" field was removed (N-2, fixed).
  - The Journey A3 tap count is reconciled to the DEC-08 basis (N-4, fixed).
- **Verification evidence:**
  - Static Inspection: the DEC-10 row definition is identical in `AGENTS.md` B4, `DEC-10` and `DEF-05`/`CORE-06`.
  - Browser Prototype Simulation: scenarios "Distributor Stock rows + inline Edit Rate", "Edit Rate — Chandanwood", "Bulk Stock Adjustment" and "Bulk Physical Count" were exercised in headless Chrome.
  - Not Executed: Real PostgreSQL (rate isolation per distributor, immutability of historical orders), Emulator, Real Android Hardware (360dp legibility).

## Finding 4 — Integer canonical boxes, lossless units, mixed display, allowed units, 10 edge cases

- **Correction made:** [DEC-11](DESIGN_DECISION_LOG.md) sets the rules.
  - Quantity is an exact non-negative integer in `boxes`.
  - Switching Box/DZ/Carton never mutates or rounds it.
  - A non-multiple renders as a mixed unit, for example `18 bx` → `1 DZ + 6 bx`.
  - Direct input is accepted only when `input × factor` is an exact integer number of boxes. `1.5 DZ` is accepted. `1.3 DZ` is rejected inline.
  - `Carton` appears only when `products.carton_quantity > 0`. `quick_quantity` is used where configured.
  - `UI_REGRESSION_CHECKLIST.md` Section 3 defines `QTY-01`..`QTY-10`: 1 box, 7, 13, 18, carton 10, carton 12/null, zero, insufficient stock, repeated unit switching, invalid fraction.
  - Both columns already exist in the DB. The remaining deltas are that `catalogue()`, `order_catalogue()` and `admin_distributor_catalogue()` omit them, and that `stock_order_lines.requested_unit` needs `'carton'`.
- **Affected documents:** `DESIGN_DECISION_LOG.md` (DEC-11), `AGENTS.md` (B3), `UI_UX_DESIGN_SYSTEM.md` (`QuantityStepper`), `SCREEN_SPECIFICATIONS.md`, `USER_JOURNEYS.md`, `RPC_CONTRACT_MAPPING.md` (`catalogue`, `place_stock_order` carton), `requirements-traceability.md` (B3), `UI_REGRESSION_CHECKLIST.md` (`QTY-01`..`QTY-10`, `EXEC-01`), `prototype/index.html` (`QuantityStepper`, `parseQty`, `qTry`, and a lab with edge-case buttons).
- **Outstanding decisions:**
  - Staff DB review of the `'carton'` check change ([OPEN-07](#open-07)).
  - [OPEN-06](#open-06) for assorted-box fragrance allocation.
- **Verification evidence:**
  - Static Inspection: the 10 cases are specified with expected canonical `boxes` and UI text.
  - Browser Prototype Simulation: the prototype's quantity lab, stepper and `parseQty` logic were exercised in headless Chrome. After the N-5 fix, `QTY-01`..`QTY-10` carry a scoped Browser Prototype Simulation pass. Three rows were run with different inputs than the spec (`QTY-06` used 30 bx, `QTY-09` switched 6 times, `QTY-10` used `0.1 DZ`/`2.5 bx`), and each says so.
  - Not Executed: PGlite (integer-box conversion math), Real PostgreSQL (`place_stock_order` carton validation), Emulator and Hardware (React Native `QuantityStepper`).

## Finding 5 — Admin-only price approval, delivery gate, revision binding, zero-price classes, six rates

- **Correction made:** [DEC-04](DESIGN_DECISION_LOG.md) defines six rates: MRP, Standard Distributor, Distributor-Specific, Retailer Selling, Requested Special, and Approved Effective.
  - Salesman exceptional prices need **Admin-only** approval.
  - Distributor `change_order_status('accept')` is operational only and never approves a price.
  - `deliver_order_lines` blocks delivery while any special rate is `pending` or `rejected`.
  - Approval binds to `(order_id, order_revision, product_id, proposed_price)`.
  - Any edit bumps `order_revision` and invalidates unconsumed approvals on changed lines.
  - `₹0` is never a normal rate. It must be typed `approved_scheme`, `free_quantity` or `authorized_exception`.
  - Catalogue and rate changes never rewrite history.
  - The proposed mechanism (`admin_decide_price_approval`, `orders.order_revision`, typed approvals) is `New [Pending Staff DB Review]`.
- **Affected documents:** `DESIGN_DECISION_LOG.md` (DEC-04), `AGENTS.md` (B5), `RPC_CONTRACT_MAPPING.md` (Pairs 2, 3, 4 and 6, `change_order_status`, `edit_order`/`amend_order`/`adjust_order`, new `admin_decide_price_approval`), `requirements-traceability.md` (B5, Area 9, Area 8), `USER_JOURNEYS.md` (S2, S9, D2), `SCREEN_SPECIFICATIONS.md`, `SCREEN_INVENTORY.md`, `FEATURE_PRESERVATION_MATRIX.md` (`FP-22`, `FP-23`, `FP-24`), `UI_REGRESSION_CHECKLIST.md` (`EXEC-04`), `prototype/index.html`.
- **Outstanding decisions:**
  - Staff DB sign-off on the approval table, `order_revision` and the delivery gate ([OPEN-07](#open-07)).
  - Whether `0` stays blocked on distributor rate sheets (design says yes).
  - [DEC-04](DESIGN_DECISION_LOG.md) is awaiting user approval.
- **Verification evidence:**
  - Static Inspection: the rules read the same in DEC-04, `AGENTS.md` B5, the RPC mapping and Journey S9.
  - Browser Prototype Simulation: "Request special rate", "Zero-price classification", "Admin approvals queue" and "Delivery BLOCKED until Admin approves" were exercised in headless Chrome. This is client-side simulation only.
  - Not Executed: Real PostgreSQL. This is mandatory for the role rejection, stale-revision invalidation and delivery-gate checks (`EXEC-04`). PGlite, Emulator and Hardware are also Not Executed.

## Finding 6 — Reconciliation of contradictions

- **Correction made:** one decision for each contradiction, recorded in `DESIGN_DECISION_LOG.md` and propagated:
  | Topic | Resolution |
  |---|---|
  | Admin stock segments | Exactly 4: `Company Stock`, `Contractor Stock`, `Distributor Stock`, `Stock Orders` (DEC-01) |
  | Negative stock | No exception anywhere; row locks plus `available >= requested` (DEC-02) |
  | Touch targets | `>= 44dp` everywhere, primary CTAs `>= 48dp`, no `40dp` (DEC-03) |
  | Special-price approval | Admin-only (DEC-04) |
  | Receipt confirmation | Mandatory, with an audited Admin emergency override pending OPEN-01 (DEC-05) |
  | Calendar | Calendar-only; future dates blocked on historical calendars and allowed on forward-looking configuration calendars (DEC-06) |
  | Attendance and payroll | Locked to the verified schema (DEC-07): 4 statuses; 8 compensation columns; 5 payout categories; no `half_day`/`absent`/`commission`/`travel` |
  | CTA labels | One glossary (DEC-08) |
  | Financial definitions | DEC-09 |
- **Affected documents:** `DESIGN_DECISION_LOG.md`, `AGENTS.md`, `UI_UX_DESIGN_SYSTEM.md`, `SCREEN_SPECIFICATIONS.md`, `SCREEN_INVENTORY.md`, `USER_JOURNEYS.md`, `requirements-traceability.md`, `UI_REGRESSION_CHECKLIST.md` (`CORE-01`..`CORE-04`, `EXEC-15`), `RPC_CONTRACT_MAPPING.md`, `prototype/index.html`.
- **Outstanding decisions:**
  - [OPEN-04](#open-04): `half_day` and commission tiers are out of scope for now (needs confirmation).
  - [OPEN-01](#open-01).
  - Unresolved residuals (honest list):
    - Drift note N-1: **fixed.** The Admin 5th tab was `Team` in the docs and `Network` in the prototype. The docs now say `Home`, `Stock`, `Orders`, `Network`, `Manage`, with `Team` under `Manage`.
    - Drift note N-3: **fixed.** `ui-ux-design-spec.md` now carries a superseded banner and uses `Take order`.
    - Drift note N-4: **fixed.** Journey A3 is recounted on the DEC-08 basis: 4 taps from `Distributor Stock` with the distributor selected, 5 with selection.
- **Verification evidence:**
  - Static Inspection: `grep` confirms the banned RPC aliases (`admin_dashboard_v2`, `admin_orders_page`, `deliver_order_items`, `create_order`, `distributor_create_stock_order`, `admin_fulfil_stock_order`, `reverse_delivery_batch`) appear only in `RPC_CONTRACT_MAPPING.md`, `SCREEN_INVENTORY.md` and `AGENTS.md`, as banned names.
  - Static Inspection: `half_day` appears only in "removed/not approved" statements. `Set reorder` and `Book order` appear in the current docs only as forbidden-drift labels or as descriptions of `0.1.23` violations to fix.
  - The grep did not cover `ui-ux-design-spec.md` (N-3) or the three `*-critique.md` files and `admin-site-plan*.md` (not reviewed).
  - Browser Prototype Simulation: segment, label and 44px-control behaviour were exercised only in headless Chrome.
  - Not Executed: everything runtime. This includes the `>= 44dp` floor on Android and zero-negative-stock under concurrency.

## Finding 7 — Commercial definitions, date basis, metric context, scope through drill-downs

- **Correction made:** [DEC-09](DESIGN_DECISION_LOG.md) defines:
  1. Primary,
  2. Secondary,
  3. Direct Company,
  4. Salesman Booking (activity, not revenue),
  5. Collections (payments, not sales),
  6. Outstanding Credit.
  - Primary + Secondary is never summed as "Total Company Revenue".
  - Booked-date cohort and delivery-event-date reporting are separate, selected through `p_date_basis` on the existing `admin_dashboard_summary` and `admin_list_orders`.
  - Every monetary card discloses date range, business scope, metric definition and drill-down target, in line or in an `(i)` popover.
  - Distributors and Shops directories get a calendar. Drill-downs preserve range and entity scope with a clearable pill. This needs the additive `p_retailer`, `p_from` and `p_to` parameters.
- **Affected documents:** `DESIGN_DECISION_LOG.md` (DEC-09), `AGENTS.md` (B2, B9), `RPC_CONTRACT_MAPPING.md` (Pairs 1 and 2, `admin_list_shops`, `admin_list_distributors`), `requirements-traceability.md` (B7, B9, Area 10), `UI_UX_DESIGN_SYSTEM.md` (`AppHeader` scope pill, `FinancialSummary`), `SCREEN_SPECIFICATIONS.md`, `SCREEN_INVENTORY.md`, `USER_JOURNEYS.md` (A1, A4, D8), `UI_REGRESSION_CHECKLIST.md` (`CORE-04`, `CORE-05`), `prototype/index.html`.
- **Outstanding decisions:**
  - Collections, Outstanding Credit and Direct Company Sales need receivable and payment schema under Staff DB review ([OPEN-07](#open-07), Area 10).
  - [OPEN-02](#open-02) affects the order references shown in drill-downs.
- **Verification evidence:**
  - Static Inspection: the definitions are identical in DEC-09, `AGENTS.md` B9 and the checklist.
  - Browser Prototype Simulation: "Admin: KPI drill-down + Booked/Delivery basis" was exercised in headless Chrome against sample figures. The sample numbers are not evidence of server-side parity.
  - Not Executed: Real PostgreSQL parity checks (`Home == EntityDetail == admin_list_orders`, Primary ≠ Secondary, booked versus delivered), PGlite, Emulator and Hardware.

## Finding 8 — Transactional SQLite offline architecture

- **Correction made:** [DEC-12](DESIGN_DECISION_LOG.md) moves all operational queues, drafts and read caches into account-scoped `expo-sqlite` (`account_user_id`).
  - `expo-secure-store` is kept only for credentials, auth tokens and the Admin PIN.
  - The dependency-aware sync graph runs offline shop (`save_shop`), then rewrites `retailer_id`, then `book_field_order`.
  - There are 7 states: `draft`, `queued`, `syncing`, `synced`, `failed`, `conflict`, `cancelled`.
  - A client UUID `request_key` guarantees timeout-after-commit idempotency. The server needs a trailing `p_request_key` on `save_shop` and `record_shop_visit`.
  - Sync never silently changes quantity or price. Divergence becomes `conflict` for user review.
  - Offline WhatsApp slips are draft-only: header `DRAFT · NOT YET SYNCED` and no fabricated order number.
  - The logout warning for unsynced items is specified.
- **Affected documents:** `DESIGN_DECISION_LOG.md` (DEC-12), `AGENTS.md` (C7), `UI_UX_DESIGN_SYSTEM.md` (queue state table), `SCREEN_SPECIFICATIONS.md`, `SCREEN_INVENTORY.md`, `USER_JOURNEYS.md` (S6), `RPC_CONTRACT_MAPPING.md` (`save_shop`, `record_shop_visit`), `requirements-traceability.md` (C3, Area 16), `UI_REGRESSION_CHECKLIST.md` (`EXEC-06`, `EXEC-12`, `EXEC-14`), `prototype/index.html` (queue inspector, offline add-shop, draft slip, sync animation, failed/conflict/timeout demos).
- **Outstanding decisions:**
  - Staff DB review of `save_shop`/`record_shop_visit` idempotency columns ([OPEN-07](#open-07), Area 16).
  - Conflict-resolution UX is specified but not approved.
- **Verification evidence:**
  - Static Inspection: the 7-state list is identical in DEC-12, `AGENTS.md` and `EXEC-14`.
  - Browser Prototype Simulation: the offline scenarios (steps 1 to 4 and failure demos) were exercised in headless Chrome. The "SQLite" in the prototype is a JavaScript array in memory. It proves nothing about `expo-sqlite`, transactions or crash recovery.
  - Not Executed: PGlite (replay idempotency), Real PostgreSQL (cross-user `request_key`), Emulator and Real Android airplane-mode sync.

## Finding 9 — Durable notification outbox, push, inbox, deep links, privacy, failures

- **Correction made:** [DEC-13](DESIGN_DECISION_LOG.md) specifies:
  - `notification_outbox` (idempotency key, retry, status), `device_push_tokens` and a durable `user_notifications` inbox.
  - 6 trigger events: new retail order, amended order, cancelled or reopened order, Admin-created stock order on the distributor's behalf, company dispatch, and special-rate decision.
  - Outbox rows are enqueued in the same transaction as the mutation.
  - Deep links open only after session and ownership checks.
  - Lock-screen payloads carry no phone numbers, addresses or rupee totals.
  - Failure paths: OS permission denied (the inbox still works), bounced token deactivation, exponential retry, logout deregistration, deactivated-account skip.
  - New RPCs: `register_push_token`, `unregister_push_token`, `list_my_notifications`, `mark_notification_read`.
  - Token deactivation is added to `admin_set_account_active(false)` and `admin_revoke_user_sessions`.
- **Affected documents:** `DESIGN_DECISION_LOG.md` (DEC-13), `AGENTS.md` (C8), `RPC_CONTRACT_MAPPING.md` (Section 4, Pairs 6 and 7), `requirements-traceability.md` (C4, Area 15), `UI_UX_DESIGN_SYSTEM.md` (`NotificationsBell`/`NotificationsSheet`), `SCREEN_SPECIFICATIONS.md`, `SCREEN_INVENTORY.md`, `USER_JOURNEYS.md` (D1), `UI_REGRESSION_CHECKLIST.md` (`CORE-07`, `EXEC-12`), `prototype/index.html`.
- **Outstanding decisions:**
  - Staff DB review of the three tables and the delivery worker ([OPEN-07](#open-07), Area 15).
  - The push provider (Expo or FCM) and the worker host are not chosen. `AGENTS.md` A9 forbids paid infrastructure without approval.
- **Verification evidence:**
  - Static Inspection: the six events, the privacy rule and the failure list are consistent across the documents.
  - Browser Prototype Simulation: the "Push on lock screen", "Notification inbox + toggles" and "Unauthorised deep link blocked" scenarios were exercised in headless Chrome. They are simulated, with no real FCM, token or device.
  - Not Executed: Real PostgreSQL (outbox atomicity, RLS, token cleanup), Emulator and a Real Android push and deep-link test.

## Finding 10 — Finance, procurement and contract manufacturing inside existing Admin tabs

- **Correction made:** [DEC-14](DESIGN_DECISION_LOG.md) places all 17 domains inside the 5 existing Admin tabs with no new tabs.
  - `Stock` (`Company Stock` and `Contractor Stock`) holds contract manufacturing, raw and packaging issuance, production receipts with batch quantity and cost, and contractor-held inventory.
  - `Manage → Finance & Credit` holds receivables, distributor credit, seller-scoped retailer receivables, payment allocation, advances, credit notes, credit aging, and physical sales returns.
  - `Manage → Suppliers & Purchases` holds the supplier directory, purchases, payables and supplier payments.
  - Existing tables are reused: `suppliers`, `procurement`, `procurement_lines`, `payments`, `credit_openings`, `stock_locations`. They have zero client RPCs today. New child tables and RPCs are proposed only.
- **Affected documents:** `DESIGN_DECISION_LOG.md` (DEC-14), `AGENTS.md` (A12), `RPC_CONTRACT_MAPPING.md` (Section 4), `requirements-traceability.md` (A11, Areas 6, 10, 11, 12 and 14), `SCREEN_SPECIFICATIONS.md`, `SCREEN_INVENTORY.md` (B6), `USER_JOURNEYS.md` (A8, A9), `UI_UX_DESIGN_SYSTEM.md` (`BottomNav`), `UI_REGRESSION_CHECKLIST.md` (`CORE-08`, `EXEC-10`), `prototype/index.html`.
- **Outstanding decisions:**
  - [OPEN-03](#open-03): return dispositions and approval.
  - [OPEN-07](#open-07): the schema for `payment_allocations`, `credit_notes`, `sales_returns`, `material_items`, `manufacturing_batches` and `supplier_payments`.
  - Drift note N-1 (fixed): the Admin bottom tab is `Network`, with `Team` reached through `Manage`, in the docs and the prototype.
- **Verification evidence:**
  - Static Inspection: the capability list is identical in DEC-14, `AGENTS.md` A12 and `CORE-08`.
  - Browser Prototype Simulation: Finance hub, payment allocation, credit aging, sales return and procurement/CMO scenarios were exercised in headless Chrome with sample ledgers.
  - Not Executed: PGlite (balance invariants), Real PostgreSQL (seller scoping, allocation, return disposition), Emulator and Hardware.

## Finding 11 — RPC contract mapping for the 8 conflicting name pairs

- **Correction made:** `RPC_CONTRACT_MAPPING.md` Section 2 resolves each pair by reusing the live RPC. Nothing is duplicated:
  | Dropped name | Canonical RPC | Class |
  |---|---|---|
  | `admin_dashboard_v2` | `admin_dashboard_summary` | Extend |
  | `admin_orders_page` | `admin_list_orders` | Extend |
  | `admin_order_detail` | `admin_get_order_detail` | Extend |
  | `deliver_order_items` | `deliver_order_lines` | Extend |
  | `reverse_delivery_batch` | `undo_order_delivery` | Extend |
  | `create_order` | `book_field_order` | Extend |
  | `distributor_create_stock_order` | `place_stock_order` | Extend |
  | `admin_fulfil_stock_order` | `admin_stock_order_status` | Extend |
  - Each pair records the verified signature, existing logic, proposed trailing `DEFAULT` parameters or additive JSONB keys, authorization, `0.1.23` compatibility and required Real-PG tests.
  - Section 3 inventories all other existing RPCs. Section 4 lists the net-new RPCs, each marked `Pending Staff DB Review`.
  - `AGENTS.md` C1 bans the aliases.
- **Affected documents:** `RPC_CONTRACT_MAPPING.md`, `AGENTS.md` (C1), `requirements-traceability.md` (C1), `SCREEN_INVENTORY.md` (alias notes).
- **Outstanding decisions:**
  - [OPEN-07](#open-07): Staff DB sign-off on every extension and new RPC.
  - [OPEN-01](#open-01) governs the `admin_stock_order_status` override.
  - [OPEN-02](#open-02) governs `order_number`.
  - [OPEN-06](#open-06) governs `deliver_order_lines` allocations.
  - If a `RETURNS TABLE` change to `catalogue()` is not PostgREST-safe, a companion RPC may be needed. The mapping flags this as "check".
- **Verification evidence:**
  - Static Inspection: the 8 pairs are present, with the canonical names matching the banned-alias list in `AGENTS.md`. Signatures are quoted from the document. They were not re-checked against the SQL migrations.
  - Not Executed: Real PostgreSQL tests for `0.1.23` call-shape compatibility (`EXEC-11`), PGlite, Emulator and Hardware.

## Finding 12 — Backend traceability across 18 areas, gated on Staff Engineer DB review

- **Correction made:** `requirements-traceability.md` Section 3 now has 18 areas. Each has the current verified state, the gap and risk, the target requirement, dependent screens and the verification tests:
  1. SKU-level assorted allocation
  2. atomic company-to-distributor transfers
  3. stock concurrency and idempotency
  4. reversal reconciliation
  5. partial dispatch and receipt
  6. ownership versus location
  7. historical retailer-distributor assignments
  8. customer-specific prices
  9. typed approvals
  10. receivables and allocations
  11. supplier payables
  12. physical sales returns
  13. effective-dated payroll
  14. manufacturing batches
  15. notification outbox
  16. offline idempotency
  17. authorization and RLS
  18. backup restoration
  - Section 0 removes false gaps by listing assets that already exist: `carton_quantity`, `quick_quantity`, distributor prices and history, `profiles.language`, `stock_orders.order_number`, duplicate-shop merge, and the attendance and payroll schema.
  - `OPEN-07` and `AGENTS.md` C2 block any SQL migration until the Staff Engineer approves.
- **Affected documents:** `requirements-traceability.md`, `AGENTS.md` (C2), `DESIGN_DECISION_LOG.md` (OPEN-07), `RPC_CONTRACT_MAPPING.md`, `UI_REGRESSION_CHECKLIST.md` (Section 6 blocking dependencies).
- **Outstanding decisions:**
  - [OPEN-07](#open-07), the gate for all 18 areas. Area 18 (backup restore) has no OPEN entry beyond it.
  - Individual areas also depend on [OPEN-01](#open-01), [OPEN-02](#open-02), [OPEN-03](#open-03), [OPEN-04](#open-04) and [OPEN-06](#open-06).
- **Verification evidence:**
  - Static Inspection: 18 numbered areas exist with the same structure.
  - Not Executed: all of them. `requirements-traceability.md` Section 5 shows all redesign phases as "Not started", and the checklist shows 0 runtime suites executed on the redesign.
  - Several areas explicitly require Real PostgreSQL, not PGlite (3, 5, 9, 15, 17, 18).

## Finding 13 — Verification plan with executable tests and honest evidence labels

- **Correction made:** `UI_REGRESSION_CHECKLIST.md` is restructured into:
  - 7 defect gates (`DEF-01`..`DEF-07`),
  - 8 core decision checks (`CORE-01`..`CORE-08`),
  - 10 quantity cases (`QTY-01`..`QTY-10`),
  - 16 executable suites (`EXEC-01`..`EXEC-16`): shared components, role/action/status matrix, cross-tenant authorization, special-price approvals, concurrent delivery, timeout idempotency, exact stock restoration, negative-stock prevention, partial dispatch and receipt, payment allocation, `0.1.23` backward compatibility, account switching, GPS work hours, offline shop plus order, future-date policy, and safe-area/keyboard.
  - FP regression rows and a phase-by-phase evidence summary.
  - Every row has six environment columns: Static Inspection, Browser Prototype Simulation, PGlite, Real PostgreSQL, Android Emulator, Real Android Hardware.
  - Cells are `Not Executed` or `N/A`, except Browser Prototype Simulation cells marked `Passed (headless Chrome, sample data)` with a scope note (N-5). No PGlite, PostgreSQL, Emulator or Hardware cell is marked passed. RLS, `auth.uid()`, `auth.sessions`, two-session `FOR UPDATE` races, outbox and restore are assigned to Real PostgreSQL.
  - `AGENTS.md` D5 makes the rule permanent: never mark a test passed without running it, and keep Static, PGlite, Real PG, Browser, Emulator and Device separate.
- **Affected documents:** `UI_REGRESSION_CHECKLIST.md`, `AGENTS.md` (D5), `requirements-traceability.md` (Section 5), `RPC_CONTRACT_MAPPING.md` (test-honesty rule).
- **Outstanding decisions:**
  - Who provisions Real PostgreSQL or Supabase, an emulator and a physical notched device. [OPEN-07](#open-07) and the phase gates depend on that.
  - Drift note N-5 (fixed): the checklist's Browser Prototype Simulation column now reads `Passed (headless Chrome, sample data)` for the exercised flows only, with a scope note on each row. All other rows stay `Not Executed`.
- **Verification evidence:**
  - Static Inspection: the six-column structure and the honesty banner are present.
  - Not Executed: all runtime columns. This is the plan, not the result.

---

## Open discrepancies found while preparing this response

These were real inconsistencies between the documents and the prototype. All five are now fixed in a follow-up edit pass (no application source, `supabase/`, `package.json`, `app.json`, data or APK touched). The table keeps the original finding and adds the fix.

| Note | Discrepancy | Status and where fixed |
|---|---|---|
| **N-1** | Admin 5th tab: the docs said `Team`, the prototype `TABS.admin` said `Network` and reached Team through `Manage`. | **Fixed.** Admin tabs are `Home`, `Stock`, `Orders`, `Network`, `Manage`; `Team` is under `Manage`; `Network` holds `Distributors`, `Shops`, `Cities & Areas`. Docs aligned to the prototype in `AGENTS.md` A12, `DESIGN_DECISION_LOG.md` DEC-14, `UI_UX_DESIGN_SYSTEM.md`, `SCREEN_INVENTORY.md` (B header, B5/B6, Distributors and Shops paths), `SCREEN_SPECIFICATIONS.md` (1.2, 2.7, 2.9 and the Distributors, Shops, Cities paths), `USER_JOURNEYS.md` (A4, A5, A6), `requirements-traceability.md` Phase 3, `FEATURE_PRESERVATION_MATRIX.md` and `UI_REGRESSION_CHECKLIST.md` paths. `prototype/index.html` already matched and was not changed for this note. `admin-site-plan*.md` and the `*-critique.md` files (2 Dec, not reviewed) still say `Team` as Tab 4. They are not sources. |
| **N-2** | The prototype's Edit Rate sheet showed an "Effective Date" field. No doc approves effective-dated distributor rates (`RPC_CONTRACT_MAPPING.md` says "if approved"). | **Fixed by removal** in `prototype/index.html`: the field, the calendar hook, the scheduled-rate hint and the `eff.` text in price history are gone. A rate now takes effect on save and applies to future stock orders only. The "if approved" wording in `RPC_CONTRACT_MAPPING.md`, `requirements-traceability.md` and `SCREEN_SPECIFICATIONS.md` is unchanged. |
| **N-3** | `ui-ux-design-spec.md` is the v1 draft and used `Book order`. | **Fixed** in `ui-ux-design-spec.md`: superseded banner at the top pointing to `UI_UX_DESIGN_SYSTEM.md` and `DESIGN_DECISION_LOG.md`. All `Book order` / `Book Order` labels are now `Take order` (DEC-08). The v1 `40×40px` close button is now `44×44dp`. |
| **N-4** | Journey A3 and `DEC-08` counted the *Chandanwood* rate-edit taps on different bases. | **Fixed** in `USER_JOURNEYS.md` A3: declared starting screen `Stock -> Distributor Stock`; Expand, Edit rate, Save rate, Done = 4 taps, 5 with distributor selection (`DEC-08` basis). The `Stock` tab and segment navigation is no longer counted as Tap 1. |
| **N-5** | The Browser column was `Not Executed` although the prototype was exercised. | **Fixed** in `UI_REGRESSION_CHECKLIST.md`: `Browser Prototype Simulation: Passed (headless Chrome, sample data)` on `DEF-03`, `CORE-07`, `QTY-01`..`QTY-10`, `EXEC-01`, `EXEC-04`, `EXEC-07`, `EXEC-09`, `EXEC-14`, `EXEC-15`, `EXEC-16`, `FP-02`, `FP-20..FP-35`, each with a scope note. Flows: quick-jumps at 3 sizes, approval-blocks-delivery, partial and assorted delivery with undo, receipt confirmation, push deep-link, PIN lock, filter draft discard, calendar future-date block, safe-area clearance, Qty Lab, offline sync with retry and conflict discard, language switch. The `FP-02` cell was `N/A` and is now the pass. All other rows, and all PGlite, PostgreSQL, Emulator and Hardware cells, are unchanged. The pass is taken on the instruction of the user. This file's author did not re-run the prototype. |


---

## Decisions still awaiting the user or the Staff Engineer

**Registered open decisions (`DESIGN_DECISION_LOG.md` DEC-15):**

- <a id="open-01"></a>**OPEN-01** (Product Owner + Staff DB): keep an audited "Deliver immediately" override for Admin on-behalf stock orders, or require distributor receipt on every dispatch.
- <a id="open-02"></a>**OPEN-02** (Product Owner + Staff DB): retail `orders.order_number` format `PP-YYYYMM-NNNN` and the backfill rule.
- <a id="open-03"></a>**OPEN-03** (Product Owner + Staff DB): sales-return dispositions (`resaleable_to_stock` or `damaged_write_off`) and whether Admin approval is required before a credit note.
- <a id="open-04"></a>**OPEN-04** (Product Owner): confirm `half_day` and commission tiers stay out of scope.
- <a id="open-05"></a>**OPEN-05** (Product Owner): supply official product photos, or stay text-first.
- <a id="open-06"></a>**OPEN-06** (Staff DB Architect): schema for SKU-level assorted-box allocation.
- <a id="open-07"></a>**OPEN-07** (Staff DB Architect): sign-off on all 18 backend areas before any SQL migration.

**Design decisions (DEC-01..DEC-14).** All are proposed design decisions awaiting the user's approval of the design as a whole. The ones with explicit external dependencies are:

- **DEC-04** (approval table, `order_revision`, delivery gate): needs Staff DB review.
- **DEC-05** (dispatch/receipt tables): needs Staff DB review. It also depends on OPEN-01.
- **DEC-07**: depends on OPEN-04.
- **DEC-09** (collections, credit): needs the receivables schema review.
- **DEC-11** (`'carton'` check): needs Staff DB review.
- **DEC-12** (`save_shop` / `record_shop_visit` request keys): needs Staff DB review.
- **DEC-13** (notification tables, worker): needs Staff DB review.
- **DEC-14** (finance, procurement, manufacturing tables and RPCs): needs Staff DB review.
- **DEC-15** is the register itself.

**Unregistered discrepancies:** none open. N-1 to N-5 are fixed (see the table above).

---

## Documents that changed in this review round

Basis: the files' modification times fall in the same 3 Dec 2026 revision batch, plus the content read above. The store has no version history, so exact diffs were not computed.

| Document | Changed | Findings |
|---|---|---|
| `DESIGN_DECISION_LOG.md` | Yes (new, authoritative) | 3, 4, 5, 6, 7, 8, 9, 10, 12 |
| `FEATURE_PRESERVATION_MATRIX.md` | Yes (new) | 1 |
| `RPC_CONTRACT_MAPPING.md` | Yes (new) | 5, 11, 12 |
| `AGENTS.md` | Yes | 1, 3 to 13 |
| `requirements-traceability.md` | Yes | 1, 4, 5, 7, 8, 9, 10, 12, 13 |
| `UI_UX_DESIGN_SYSTEM.md` | Yes | 3, 4, 6, 7, 8, 9, 10 |
| `SCREEN_INVENTORY.md` | Yes | 1, 3, 6, 7, 8, 9, 10 |
| `SCREEN_SPECIFICATIONS.md` | Yes | 3 to 10 |
| `USER_JOURNEYS.md` | Yes | 3, 5, 7, 8, 9, 10 |
| `UI_REGRESSION_CHECKLIST.md` | Yes | 1, 4, 5, 6, 7, 8, 9, 10, 12, 13 |
| `prototype/index.html` | Yes (new) | 2 and all UI findings |
| `DESIGN_REVIEW_RESPONSE.md` | New (this file) | all |
| `ui-ux-design-spec.md` | Yes, superseded banner and `Take order` (N-3) | none |
| `admin-site-plan.md`, `admin-site-plan-critique.md`, `distributor-ux-critique.md`, `salesman-ux-critique.md` | No, 2 Dec files, not reviewed | none |

---

## Approval status

**The design is NOT approved for implementation.** The code freeze stays in force. Implementation may start only after:

1. The user explicitly approves the design.
2. The Staff Engineer completes the database architecture review (OPEN-07), and the registered OPEN items above are answered.

Until then, every runtime verification result in this project is **Not Executed**.
