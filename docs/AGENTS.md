# PrayPure Connect — Product and Engineering Standards (`AGENTS.md`)

**Status:** Permanent, non-negotiable standards governing all design, code, database, testing, and release work in this repository.  
**Authoritative Companion Specs:** `docs/DESIGN_DECISION_LOG.md`, `docs/FEATURE_PRESERVATION_MATRIX.md`, `docs/RPC_CONTRACT_MAPPING.md`, `docs/requirements-traceability.md`, `docs/UI_UX_DESIGN_SYSTEM.md`, `docs/SCREEN_INVENTORY.md`.  
**Repository Layout:**
- **Mobile / Web Client:** `C:\pp` (directory junction to `mobile/`, Expo SDK 56 / React Native 0.85 / React 19 / TypeScript 6, Android package `com.praypure.connect`)
- **Backend / Database:** `../supabase/` (`migrations/` — 33 live migrations through `20261205161000`, `tests/` — 17 PGlite SQL verification suites)

---

## A. Product Architecture & Feature Preservation

1. **Exactly three active login roles:** **Admin**, **Distributor**, and **Salesman**.
2. **One shared authentication system with role-specific experiences:** All three roles live inside the single PrayPure Connect mobile app (`App.tsx` routes strictly by `public.profiles.role`). Never build a separate admin website.
3. **Retailers (shops) are business entities, not active login users.** Shops are managed in `public.retailers` and served via Salesman, Distributor, and Admin workflows.
4. **Preserve existing Expo / React Native and Supabase architecture.** Do not migrate frameworks or introduce parallel stacks.
5. **Mandatory Feature Preservation Rule:** **No existing capability documented in `docs/FEATURE_PRESERVATION_MATRIX.md` (including all 19 review-flagged capabilities `FP-01`–`FP-19` and all active `0.1.23` workflows `FP-20`–`FP-33`) may be removed, hidden, or regressed without explicit owner approval.** Only explicitly approved removals (`FP-34` legacy `OrderDateBar` preset chips, `FP-35` 6 verified-unused orphan files) may be retired.
6. **Do not rebuild working functionality unnecessarily.** Evolve cleanly through shared components and targeted backward-compatible extensions of existing RPCs.
7. **Maintain one source of truth for business rules.** Canonical metrics (e.g., `private.retail_order_metrics`), pricing resolution, stock checks, approval gates, and authorization live in PostgreSQL RPCs and shared client primitives — never duplicated ad-hoc per screen.
8. **Preserve existing production records.** Never delete, truncate, or fabricate business records (orders, stock movements, payouts, shops, audit logs). Use soft-merge, soft-void, or compensating reversal entries with audit trails.
9. **Do not introduce paid infrastructure.** Stay within existing free/configured Supabase + Expo/local Android build tooling unless explicit spending approval is given.
10. **All operational business dates follow `Asia/Kolkata` (IST, UTC+5:30).** Never use raw UTC dates for day sheets, attendance, order filters, sales rollups, or tracking schedules.
11. **No automatic GST invoice generation.** Share clean order slips / dispatch challans only; do not add GST invoicing.
12. **Full Admin Financial, Procurement & Contract Manufacturing Scope Inside Existing 5 Tabs (`DEC-14`):** All 17 finance, procurement, and contract manufacturing domains MUST fit cleanly inside the existing **5 Admin tabs (`Home`, `Stock`, `Orders`, `Network`, `Manage`)** — zero tab explosion:
    - **`Stock` (`Company Stock` & `Contractor Stock`):** Contract manufacturing (`job_work` / `packing` arrangements in `stock_locations` & `suppliers`), raw material & packaging issuance to contractors (separate from finished goods), production receipts (`production_inward` with batch quantity & cost), and contractor-held company inventory (distinct from company-owned warehouse stock).
    - **`Manage -> Finance & Credit` (plus KPI links from `Home` & `Distributor/Shop Detail`):** Company receivables & distributor outstanding credit (Primary ledger), retailer receivables under the correct seller (Distributor vs Direct Company Sales), payment recording & invoice/order allocations, customer advances, credit notes, credit aging (using snapshotted `credit_days`), and physical sales returns (resaleable vs damaged disposition, separate from credit-only adjustments).
    - **`Manage -> Suppliers & Purchases`:** Supplier directory (`public.suppliers`), supplier purchases/invoices (`public.procurement` + `public.procurement_lines`), supplier payables, and supplier payment recording.

---

## B. Mandatory Global UI/UX & Domain Rules

### B1. Filters (One Shared Control Everywhere)
- Every screen requiring filters MUST use **ONE shared compact Filter control** (`FilterButton` + `MultiFilterSheet`) that opens relevant filter categories with **multi-select checkboxes**, **`Reset`**, and **`Apply`**.
- **Deferred apply:** Checkbox selections mutate local draft state ONLY and MUST NOT trigger fetches or mutate active filters until the user taps **`Apply`**.
- **Active indicator:** Display the active filter count badge on the Filter control (e.g., `Filter · 2`).
- **Strictly forbidden:**
  - Zero rows of individual filter buttons or horizontal filter-chip clutter.
  - Zero duplicate `All` buttons (leaving all checkboxes in a category unchecked means "All").
  - Zero screen-specific bespoke filter implementations.

### B2. Calendar-Only Date Selection & Future-Date Policy (`DEC-06`)
- Use a **single calendar date / date-range control** (`CalendarDateButton` + `CalendarRangeModal`) allowing either a **single date** or **start + end dates** through a calendar view, clearly displaying the selected date or range on the button (e.g., `3 Dec 2026` or `1–3 Dec 2026`).
- **Strictly forbidden:** Zero preset chip rows anywhere in the app (no `Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`, `Last month`, `This year` chip rows).
- **Two Explicit Calendar Modes:**
  - **Historical / Operational Calendars (`allowFutureDates: false`, default):** Home KPIs, Orders, Stock Orders, Stock History, Attendance, Day Sheet, GPS Trails, Credit Ledgers, Audit Logs MUST block future dates (`> IST today`).
  - **Forward-Looking Configuration Calendars (`allowFutureDates: true`):** Scheme validity start/end, planned salesman assignments, future-effective price/payroll dates, and distributor credit due dates MUST allow future dates while still using the shared calendar-only control (zero preset chips).
- **Directory Calendar & Drill-Down Context Preservation (`DEC-09`):** Both **Distributors** and **Shops** directories include `CalendarDateButton`. Drilling down (`Home -> Distributor / Shop / Salesman Detail -> Order History`) MUST preserve the active **date range** and **entity scope** with a clearable header scope pill.

### B3. Shared Product Catalogue & Canonical Integer Quantity (`DEC-10`, `DEC-11`)
- Every product-related screen across every role MUST use the same shared grouped product catalogue pattern (`ProductBrowser`):
  - **Product Collections first**, ordered strictly by configured business display order (`product_collections.sort_order` — never ASCII alphabetical).
  - Expand a collection to show its **individual fragrances**.
  - **Never display all 41 products as a long ungrouped flat list.**
- **Canonical Integer Base-Unit Quantity (`boxes`, `DEC-11`):**
  - Finished-goods quantity is ALWAYS stored and held in state as an **exact non-negative integer in `boxes`**.
  - **Lossless unit switching:** Switching display units (`Box` / `DZ` / `Carton`) **NEVER rounds and NEVER mutates** the underlying integer `boxes`.
  - **Mixed-unit display:** Whenever `boxes` is not an exact multiple of the selected display unit, render the exact remainder cleanly (e.g., `18 boxes` in `DZ` renders **`1 DZ + 6 bx`**; `30 boxes` in `Carton` where `carton_quantity = 24` renders **`1 Carton + 6 bx`**).
  - **Exact integer-box validation on direct input:** Typing in `DZ` or `Carton` mode accepts only values whose product with the unit factor is an exact integer number of boxes (e.g., `1.5 DZ = 18 bx` accepted; `1.3 DZ = 15.6 bx` rejected with clear inline validation — never silently rounded).
  - **Configured units & shortcuts:** Respect per-product/collection `allowed_units`, `products.carton_quantity`, and `products.quick_quantity`. `Box` is always available; `DZ` (`12 boxes`, always labeled `"DZ"`, never `"Dozen"`) when enabled; `Carton` ONLY when `products.carton_quantity > 0` (never show `Carton` if `carton_quantity` is null/0).
- **Compact quantity controls:** `Minus | Editable quantity | Plus | Unit` (every touch control `>= 44×44dp`).
- **Sanitized labels:** Strip null, empty, or literal `"undefined"` labels in both SQL and UI (`safeText()`).
- **Mandatory across ALL 11 product flows:**
  1. Salesman booking
  2. Repeat and edit order
  3. Distributor stock
  4. Distributor replenishment (stock ordering)
  5. Retail delivery (full and partial)
  6. Admin warehouse (`Company Stock` & `Contractor Stock`)
  7. Admin stock adjustment
  8. Admin ordering on behalf of distributors
  9. Distributor-specific pricing
  10. Catalogue management
  11. Stock transfers and production receipts
- **Product imagery:** Use exact owner-supplied PrayPure catalogue images where images are necessary; **never invent or AI-generate fake product packaging**.
- **Voice input preservation (`FP-14`):** Keep `VoiceOrderButton` (`en-IN`/`gu-IN`/`hi-IN`) with structured confirmation preview across Salesman order booking, Admin stock adjustments/on-behalf ordering, and Distributor stock/replenishment.

### B4. Simplified Distributor Stock & Pricing Row & Admin Stock Navigation (`DEC-01`, `DEC-10`)
- **Exactly 4 Admin Stock Segments (`DEC-01`):** `AdminStockScreen` MUST expose exactly these 4 canonical top-level segments everywhere:
  1. **`Company Stock`** (company-owned warehouses, e.g., `MAIN-WH`)
  2. **`Contractor Stock`** (contractor/job-work locations where `stock_locations.kind = 'contractor'`)
  3. **`Distributor Stock`** (per-distributor inventory, inline rate editor, low-stock alerts, bulk adjustments, order-on-behalf)
  4. **`Stock Orders`** (distributor replenishment requests, warehouse dispatches, receipt confirmation, reversals)
- **Simplified Distributor Stock & Pricing Row (`DEC-10`):** Inside `Admin -> Stock -> Distributor Stock` (and `Distributor Detail -> Stock & Rates`), each expanded fragrance row inside grouped `ProductBrowser` MUST display **ONLY**:
  1. **Fragrance name** (plus compact `Low` badge if `on_hand <= reorder_level`)
  2. **Current stock** (`14 bx`)
  3. **Effective applicable rate** (`₹115/bx · Custom` or `₹120/bx · Std`)
  4. **Direct inline `[Edit rate]` button** (`>= 44dp` touch height) opening `DistributorRateSheet` while preserving exact Distributor + Product context (displaying MRP, Standard Distributor Rate, Current rate, editable rate input, `Reset to standard`, and inline `distributor_price_history`)
  5. **Compact `[⋯]` overflow menu button** (`44×44dp`) opening a clean 3-item action sheet: **`Low stock alert`**, **`Correct stock`**, **`Stock history`**.
- **Screen-Level Bulk Operations Preserved (`FP-15`):** Keep **`Bulk stock correction`** (`admin_record_distributor_stock_batch`) and **`Stock count`** at screen header/action-bar level so individual fragrance rows stay uncluttered on `360dp` Android phones.

### B5. Commercial Pricing Taxonomy & Admin-Only Special Rate Approval (`DEC-04`)
- Distinguish all **6 distinct commercial rates** across UI, RPCs, and schema:
  1. **MRP** (`product_collections.mrp`)
  2. **Standard Distributor Rate** (`product_collections.distributor_price`)
  3. **Distributor-Specific Rate** (`distributor_product_prices.unit_price` — applies to future stock orders only)
  4. **Retailer Selling Rate** (`product_collections.retailer_price`)
  5. **Requested Special Rate** (Salesman-proposed exception on a retail order line)
  6. **Approved Effective Rate** (final authorized rate locked once approved)
- **Strict Separation of Commercial Price Approval vs Operational Order Acceptance:**
  - **Salesman exceptional negotiated prices require Admin-only approval** (typed approval workflow).
  - **Distributor order acceptance (`change_order_status('accept')`) is strictly operational and NEVER approves a commercial special price.**
  - **Delivery Gate:** `deliver_order_lines` MUST block delivery on any order containing an unapproved exceptional rate until Admin approves or rejects the request.
  - **Immutable Approval Binding:** Every special-rate approval binds strictly to `(order_id, order_revision, product_id, proposed_price)`. Any subsequent edit increments `order_revision` and invalidates prior unconsumed rate approvals on modified lines.
  - **Zero-Price Prohibition:** NEVER treat `0` (`₹0/bx`) as a normal distributor purchase rate. Zero-price goods MUST be explicitly classified as **`approved_scheme`**, **`free_quantity`**, or **`authorized_exception`** (requiring explicit Admin approval & reason).
  - **Historical Price Immutability:** Master catalog or distributor-rate updates NEVER retroactively rewrite historical `order_lines`, `order_mix_lines`, `stock_order_lines`, or delivered totals.

### B6. Shared Order Presentation & Mandatory Distributor Receipt Confirmation (`DEC-05`)
- Maintain **one reusable `OrderCard` and `OrderDetailSheet` component system** across Admin, Distributor, and Salesman.
- **Every `OrderCard` MUST show:** (1) Shop / customer name (or Distributor name on stock orders), (2) Human-readable order reference, (3) IST Date, (4) Relevant distributor, (5) Plain status badge (plus Admin price-approval badge when pending), (6) Total order value (`₹`) and delivered/remaining split when partial.
- **Every `OrderDetailSheet` MUST show:** Numbered itemized list (collection/fragrance or `Assorted box`, quantity & unit, rate, zero-price classification tag if applicable, line total, grand total including discount), delivered vs remaining quantities/amounts, per-batch delivery/dispatch history with authorized undo, and chronological audit history.
- **Mandatory Distributor Receipt Confirmation (`DEC-05`):** Company-to-distributor replenishment follows a two-stage handover:
  1. Admin dispatches full or partial quantities from a stock-verified warehouse (`company_warehouse` or `contractor`) -> warehouse stock decrements atomically into **In transit** (`stock_order_dispatches`).
  2. Distributor confirms received quantities (full or partial with shortage/damage note via `distributor_confirm_stock_receipt`) -> **distributor sellable stock increments upon confirmed receipt** (never blindly on order placement).
  3. Admin on-behalf immediate fulfillment (`FP-13`) is preserved ONLY as an audited Admin emergency override (requiring verified warehouse stock, explicit confirmation, mandatory reason logged to `admin_audit_logs`, and distributor notification; default policy subject to `OPEN-01`).

### B7. Entity-Centric Navigation
Opening a **Shop**, **Distributor**, or **Salesman** MUST surface all relevant information inside that entity's detail view without forcing the user to navigate away and manually re-filter:
- **Shop detail:** Shop name & contact details, Area, Assigned distributor, Order count, Booked / Delivered / Pending totals, Complete order history (reusing `OrderCard`/`OrderDetailSheet` preserving date range & entity scope), Visit history (`shop_visits`), GPS pin/Maps, and Outstanding credit when authorized.
- **Distributor detail:** Business details & servicing areas, Primary Sales and Secondary Sales shown **strictly separately**, Order count & values, Order history, Current stock & inline custom rates (DEC-10), Replenishment dispatch/receipt history, and Payments & outstanding credit (`credit_days`).
- **Salesman detail:** Salesman booking summary (clearly marked as collection/activity, not company revenue), Order history, Attendance (exact 4 statuses), Visits & GPS day timeline, and verified Compensation / Allowance / Payouts details.

### B8. Forms, Dialogs & Strict Touch-Target Floor (`DEC-03`)
- Every form and dialog MUST open in shared **`AppSheet`** (bottom sheet with drag handle, sticky header, `KeyboardAvoidingView`, sticky footer, guaranteed top clearance `>= 24dp` below `insets.top`) or **`AppDialog`** (centered dialog), or a dedicated safe-area full screen — ALWAYS respecting `useSafeAreaInsets()`.
- **Strictly forbidden:** Raw `<Modal><View style={backdrop}><ScrollView>` without safe-area top margin (banned after top-clipping bugs on `Add Distributor` / `Add Shop`).
- **Strict `>= 44dp` Minimum Touch Target Floor (`DEC-03`):** **EVERY interactive control** (buttons, `FilterButton`, `CalendarDateButton`, calendar day cells, segmented tabs, stepper `−`/`+`/unit buttons, close `✕`, `(i)` info icons, checkboxes, `⋯` overflow triggers, list cards) MUST have an effective touch target of **`>= 44×44dp`** (primary CTAs `>= 48dp`; compact visuals MUST supply `hitSlop` reaching `>= 44×44dp`). Zero `40dp` control touch targets anywhere.
- Maintain consistent button placement for **Cancel** (left) and **Save / Primary / Destructive** (right) across every form and dialog.

### B9. Commercial & Financial Reporting Definitions (`DEC-09`)
Every monetary metric across Home, Entity Detail, Orders, and Reports MUST strictly obey:
1. **Primary Sales:** Company-to-Distributor stock sales (`stock_orders` dispatched & confirmed).
2. **Secondary Sales:** Distributor-to-Retailer retail sales (`orders` where `kind = 'retail'`, `distributor_id IS NOT NULL`).
3. **Direct Company Sales:** Company-to-Retailer direct orders where company is seller (tracked separately from Distributor Secondary Sales; never misattributed to a distributor).
4. **Salesman Booking:** Retail orders collected by a salesman (activity/collection metric — **NOT company revenue**).
5. **Collections:** Actual monetary payments received (`payments` + allocations — **NOT delivered sales**).
6. **Outstanding Credit:** Posted receivables minus valid settled allocations & approved credit notes.
- **STRICT PROHIBITION:** **NEVER combine or sum Primary Sales + Secondary Sales as "Total Company Revenue"** (double-counts the same physical goods moving through the distribution chain).
- **Date-Basis Separation:** Explicitly separate **Booked-Date Cohort** reporting (orders booked in a date range, showing delivered vs pending for *those* orders via `private.retail_order_metrics`) from **Delivery-Event-Date** reporting (boxes/rupees physically delivered in that date range regardless of booking date).
- **Mandatory Card Disclosure:** Every monetary KPI card MUST clearly indicate (inline or via floating `(i)` popover): **(a) Date Range**, **(b) Business Scope**, **(c) Metric Definition**, and **(d) Drill-Down Target**.

### B10. Verified Attendance Statuses, Payroll Schema Lock & Canonical Terminology (`DEC-07`, `DEC-08`)
- **Strict Schema Lock on Attendance & Payroll (`DEC-07`):**
  - Exact verified `public.attendance.status` values ONLY: **`present`** (with `market_visit boolean` + Sunday/weekly-off confirmation dialog `FP-11`), **`paid_leave`**, **`unpaid_leave`**, **`holiday`** (Admin-assigned, read-only in Salesman self-mark). Zero unapproved `'half_day'`, `'absent'`, or generic `'leave'` statuses.
  - Exact verified `public.employees` compensation columns ONLY: `monthly_salary`, `daily_allowance`, `allowance_basis` (`'attendance' | 'market'`), `monthly_target`, `work_start`, `work_end`, `weekly_holiday`, `unpaid_leave_deduct`.
  - Exact verified `public.employee_payments.category` values ONLY: **`salary`**, **`allowance`**, **`advance`**, **`expense`**, **`bonus`** (with soft-void & edit audit). Zero unapproved standalone `'commission'` or `'travel / petrol'` payroll calculation columns.
- **Canonical CTA & Plain Business Terminology (`DEC-08`):** Use ONE consistent label dictionary across all screens, docs, and `src/i18n/` (`en`/`gu`/`hi`):

| Concept / Forbidden Drift | Required Canonical Plain Label (EN) |
|---|---|
| `Book order`, `+ New order` | **`Take order`** |
| `Submit order` (retail) | **`Place order`** |
| `Place stock order` (distributor self-order) | **`Submit stock order`** |
| `Order on behalf`, `+ Order stock` | **`Order for distributor`** |
| `Set reorder`, `Reorder level` | **`Low stock alert`** (`Alert below: X bx`) |
| `Stock adjustment`, `Adjust` | **`Correct stock`** / **`Add, remove or correct stock`** |
| `Reconcile` | **`Stock count`** |
| `Provisional` | **`Pending approval`** |
| `SKU` | **`Product`** or **`Fragrance`** |
| `ATP` | **`Available to sell`** (`Owned − Reserved`) |
| `Mix`, `Mix line` | **`Assorted box`** |
| `Dozen` (in English UI) | **`DZ`** |
| `Override` (attendance) | **`Admin edit`** |
| `Void payout` | **`Cancel payout`** (still soft-voided in DB + audit) |
| `Reverse batch`, `Undo fulfil` | **`Undo delivery`** / **`Undo dispatch`** |

- **Visual Hierarchy & Multi-Language Support:** One obvious primary CTA per screen; progressive disclosure; floating 10-second `(i)` info popovers; zero stray dots/empty labels/duplicate totals; full shared `en`, `gu`, `hi` translation resources (`src/i18n/`) across UI labels, voice recognition (`en-IN`/`gu-IN`/`hi-IN`), and WhatsApp slips (`orderSlip.ts`).

---

## C. Backend, Offline, Notifications & Security Engineering Standards

1. **Reuse & Extend Existing Transactional RPCs (`RPC_CONTRACT_MAPPING.md`):** NEVER create duplicate RPC implementations or aliases for existing business operations (banned aliases: `admin_dashboard_v2`, `admin_orders_page`, `admin_order_detail`, `deliver_order_items`, `reverse_delivery_batch`, `create_order`, `distributor_create_stock_order`, `admin_fulfil_stock_order`). Extend live canonical RPCs backward-compatibly using `DEFAULT` trailing parameters and additive JSONB keys so existing `0.1.23` APKs continue working cleanly.
2. **Staff Engineer DB Review Gate:** All schema changes, new tables, RLS edits, and net-new RPCs (including all 18 backend architecture areas in `docs/requirements-traceability.md`) REQUIRE **Staff Engineer database architecture review and explicit approval** before writing any SQL migration. UI requirements NEVER auto-approve schema changes.
3. **Strict Zero-Negative-Stock Validation (`DEC-02`):** **No negative-stock exception exists in any flow.** Every stock deduction (retail delivery, warehouse dispatch, inter-location transfer, stock removal/wastage/damage/sample, physical stock count reconciliation) MUST acquire deterministic row-level locks (`FOR UPDATE`) and validate `available_boxes >= requested_boxes` atomically inside PostgreSQL before committing. Unrecorded physical stock must be entered via Production/Purchase Inward or Stock Count first.
4. **Backend-enforced authorization & tenant isolation:** Never rely on hidden UI controls for security. Every mutation and scoped read MUST verify `auth.uid()`, active `profiles`, role, distributor ownership (`private.can_distributor()`), and employee assignment (`sales_assignments`) inside PostgreSQL RLS policies and `SECURITY DEFINER` RPCs (`SET search_path = ''`).
5. **Atomic, idempotent, and auditable mutations:** All inventory, pricing, approval, and financial mutations MUST execute atomically inside DB transactions, enforce idempotency (`request_key` / `source_key`), and write immutable audit rows (`admin_audit_logs`, `order_status_history`, `order_line_changes`, `stock_order_history`, `distributor_price_history`, `product_price_history`).
6. **Preserve historical truth & domain separation:** Never retroactively rewrite historical prices, seller identity, retailer-distributor assignments, or snapshotted `credit_days`. Keep orders, deliveries, payments/allocations, credit notes, and physical sales returns as cleanly separated domain records.
7. **Transactional Local SQLite Offline Architecture (`DEC-12`):**
   - Store ALL operational offline queues, drafts, and cached read snapshots in local transactional **SQLite (`expo-sqlite`)** — NEVER in `expo-secure-store`.
   - Reserve **`expo-secure-store` strictly for credentials, Supabase auth tokens, and Admin PIN**.
   - Partition every SQLite record by `account_user_id` (warn before logout if unsynced records > 0).
   - Sync via a **dependency-aware topological graph** (e.g., `offline_shop` -> `save_shop` -> rewrite `server_retailer_id` -> `offline_order` -> `book_field_order`).
   - Enforce the explicit **7-state queue lifecycle:** `draft` -> `queued` -> `syncing` -> `synced` | `failed` | `conflict` | `cancelled`.
   - Enforce client-generated UUID `request_key` idempotency and **ZERO silent quantity or price mutation** (diverged server state transitions to `conflict` for explicit user review).
   - Stamp every offline WhatsApp slip with unmistakable **`DRAFT · NOT YET SYNCED`** header and **ZERO fabricated server order numbers**; offline orders are never marked accepted or deliverable until server-synced.
8. **Durable Distributor Push Notifications & In-App Inbox (`DEC-13`):**
   - Back notifications with durable `notification_outbox` + `device_push_tokens` + `user_notifications` in-app inbox (schema pending Staff DB review).
   - Deep-link taps to target `OrderDetailSheet` ONLY after verifying active session + distributor/role ownership.
   - **Lock-screen privacy:** NEVER include retailer phone numbers, street addresses, or rupee financial totals in push notification payloads — use non-sensitive operational summaries only.
   - Handle OS permission denied (in-app inbox badge still works 100%), bounced/expired tokens (auto-deactivate), failed deliveries (exponential retry), logout (immediate token deregistration), and deactivated accounts (server skips inactive profiles).
9. **Consistent server-derived metrics:** All screens MUST derive booked, delivered, and pending metrics from canonical server views (`private.retail_order_metrics`) so `orders = pending + delivered` holds identically across every role and drill-down.

---

## D. Development Process & Honest Verification

1. **Fix root causes via shared components — never one-off screen patches:** Whenever a UX or logic bug is found on one screen, grep the entire repository for every occurrence of that pattern and fix it once through the shared primitive.
2. **Persistent implementation & test-evidence tracker:** Maintain `docs/requirements-traceability.md` with honest, up-to-date verification evidence for every implemented phase.
3. **Autonomous execution on approved scope:** Once a plan/scope is approved, execute end-to-end without repeatedly asking what to do next. Stop ONLY for genuine blockers, destructive actions, unresolved business decisions (`DEC-15`), Staff DB review gates, production deployment authorization, or spending approval.
4. **One consolidated release APK:** Do not repeatedly build intermediate APKs during active development. Deliver **one consolidated APK** after the full approved scope is implemented and verified.
5. **Honest Verification Rule (Mandatory 6-Column Environment Matrix):**
   - **NEVER mark a test passed without actually executing it.**
   - **Explicitly distinguish Real PostgreSQL / Supabase from PGlite:** PostgreSQL-only behaviors (RLS policies, `auth.uid()`, `auth.sessions`, `SECURITY DEFINER` search_path isolation, concurrent two-session `FOR UPDATE` row locking, notification outbox/triggers, backup restore) MUST be verified on **Real PostgreSQL / Supabase**, NOT PGlite alone. PGlite is valid only for isolated pure-SQL math/constraint unit tests.
   - **Explicitly distinguish Static Inspection from Runtime Execution:** Every verification summary MUST separately report:
     1. **Static Inspection** (`tsc --noEmit`, grep checks, voice parser script)
     2. **PGlite Unit Suites** (pure SQL math/constraints)
     3. **Real PostgreSQL / Supabase** (RLS, concurrency, `auth.sessions`, migrations, restore)
     4. **Browser / Web**
     5. **Android Emulator**
     6. **Real Android Device** (plus explicit **What Remains Untested**)

---

## E. Quick Repository Commands & Shared File Map

- **Type-check client (read-only):** `npm run typecheck` (runs `tsc --noEmit` in `C:\pp`)
- **Voice parser check:** `npx tsx scripts/voice-check.ts`
- **SQL Migrations:** `../supabase/migrations/*.sql` (33 applied through `0.1.23`)
- **PGlite Test Suites:** `../supabase/tests/*.sql` (17 suites)
- **Key Existing Shared Modules (`C:\pp\src\`):**
  - `ProductBrowser.tsx` — Shared grouped catalogue (to be extended with canonical integer-box `QuantityStepper`, `Carton` when `carton_quantity > 0`, and simplified DEC-10 distributor stock/pricing row)
  - `format.ts` — `Asia/Kolkata` IST dates, `money`, `quantityLabel`, `safeText`, phone-to-email normalization
  - `api.ts`, `admin/adminApi.ts`, `lifecycleApi.ts`, `stockOrderApi.ts` — Typed Supabase RPC wrappers (strictly aligned with `docs/RPC_CONTRACT_MAPPING.md`)
  - `ui.tsx`, `FilterSheet.tsx`, `ConfirmSheet.tsx`, `DatePickerModal.tsx` — Base UI layer (to be consolidated into `AppSheet`, `AppDialog`, `FilterButton`/`MultiFilterSheet`, `CalendarDateButton`/`CalendarRangeModal`, `OrderCard`/`OrderDetailSheet`, `NotificationsSheet`)
  - `offlineDraft.ts` — **TO BE MIGRATED** from `expo-secure-store` to transactional `expo-sqlite` (`DEC-12`)
  - `OrderDateBar.tsx` — **DEPRECATED** (preset chips banned under B2 / `FP-34`; replace everywhere with `CalendarDateButton`)
