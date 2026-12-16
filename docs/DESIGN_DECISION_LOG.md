# PrayPure Connect — Authoritative Design Decision Log (`DESIGN_DECISION_LOG.md`)

**Status:** Authoritative Single Source of Truth for Waves 2 & 3 (Supersedes any conflicting detail in v1 draft docs)  
**Verified Against:** `../supabase/migrations/` (33 live migrations through `20261205161000`) & `C:\pp\src\` (74 files + `App.tsx`)  
**Code Freeze:** STRICT READ-ONLY — zero modifications to `src/`, `android/`, `supabase/`, `package.json`, `app.json`.

---

## DEC-01: Admin Stock Navigation Segments (Exactly 4 Segments)
- **Decision:** Admin `Stock` tab (`AdminStockScreen`) exposes **exactly 4 top-level segments** across every specification, journey, checklist, and prototype:
  1. **`Company Stock`** (company-owned warehouses, e.g., `MAIN-WH`)
  2. **`Contractor Stock`** (contractor/job-work locations in `stock_locations` where `kind = 'contractor'`)
  3. **`Distributor Stock`** (per-distributor inventory, inline rate editor, low-stock alerts, bulk adjustments, order-on-behalf)
  4. **`Stock Orders`** (distributor replenishment requests, dispatch/fulfilment, receipt confirmation, reversals)
- **Eliminates:** Previous drift between 3-segment (`Company | Distributors | Requests`) and 4-segment (`Company-Owned | Contractor-Held | Distributor Stock | Stock Requests`) naming. All docs use the 4 canonical titles above.

## DEC-02: Strict Stock Validation — Zero Negative-Stock Exception
- **Decision:** **No negative-stock exception exists in any flow.** Every stock deduction (retail delivery, warehouse dispatch, inter-location transfer, stock removal/wastage/damage/sample, physical count reconciliation) MUST acquire row-level locks (`FOR UPDATE`) and validate `available_boxes >= requested_boxes` atomically inside PostgreSQL before committing.
- **Eliminates:** Any wording such as *"unless explicitly within allowed adjustment"* or *"fulfil without deducting company stock"* bypassing physical balance checks. Where physical goods are on hand but unrecorded in software, the operator records **Production / Purchase Inward** or a **Stock Count** first so the ledger remains truthful.

## DEC-03: Minimum Touch Target Floor (`>= 44dp` Everywhere)
- **Decision:** **Every interactive control** (buttons, filter triggers, calendar triggers, segmented tabs, stepper `−`/`+`/unit buttons, close `✕`, `(i)` info icons, checkboxes, overflow `⋯` menus, list cards) MUST have a minimum touch target of **`44×44dp`** (primary CTAs `>= 48dp`; compact visual elements MUST supply `hitSlop` so the effective touch box is `>= 44×44dp`).
- **Eliminates:** All `40dp` height contradictions previously listed on `FilterButton` and `CalendarDateButton`.

## DEC-04: Commercial Pricing Taxonomy & Admin-Only Special Rate Approval
- **Decision:** Clearly separate all **6 distinct commercial rates** across UI, RPCs, and schema:
  1. **MRP** (`product_collections.mrp`) — printed maximum retail price (reference & default valuation basis).
  2. **Standard Distributor Rate** (`product_collections.distributor_price`) — default company-to-distributor selling price.
  3. **Distributor-Specific Rate** (`distributor_product_prices.unit_price`) — Admin-configured per-distributor custom purchase rate (overrides Standard Distributor Rate for future stock orders only).
  4. **Retailer Selling Rate** (`product_collections.retailer_price`) — standard secondary selling price from distributor to retailer.
  5. **Requested Special Rate** — exceptional negotiated price proposed by a Salesman on a retail order line when deviating from Retailer Selling Rate.
  6. **Approved Effective Rate** — final authorized rate locked on the order line once approved.
- **Strict Separation of Commercial Price Approval vs Operational Order Acceptance:**
  - **Salesman exceptional negotiated prices require Admin-only approval** (typed approval workflow in `public.approvals` / dedicated approval record).
  - **Distributor order acceptance (`change_order_status('accept')`) is strictly operational and NEVER approves a Salesman's special price.**
  - **Delivery Gate:** `deliver_order_lines` MUST block delivery on any order containing an unapproved exceptional rate until Admin approves or rejects the rate request.
  - **Immutable Approval Binding:** Every special-rate approval binds strictly to `(order_id, order_revision, product_id, proposed_price)`. Any subsequent edit to the order increments `order_revision` and invalidates prior unconsumed rate approvals for changed lines.
  - **Zero-Price Prohibition on Normal Purchases:** Never treat `0` (`₹0/bx`) as a normal distributor purchase rate. Zero-price goods MUST be explicitly typed as `approved_scheme`, `free_quantity`, or `authorized_exception` (requiring explicit Admin approval & reason).
  - **Historical Immutability:** Updating master catalog prices or distributor-specific rates NEVER retroactively rewrites historical `order_lines`, `order_mix_lines`, `stock_order_lines`, or delivered totals.

## DEC-05: Distributor Receipt Confirmation on Company Stock Dispatches
- **Decision:** Company-to-distributor replenishment (`stock_orders`) follows an explicit two-stage physical handover model (requiring Staff DB review for schema extension of `stock_order_dispatches` & `stock_orders.status`):
  1. **Partial or Full Warehouse Dispatch (Admin):** Admin dispatches quantities from a `stock_locations` warehouse (`company_warehouse` or `contractor`). Warehouse stock decrements atomically on dispatch (entering **In Transit** state; supports multiple partial dispatches against one stock order).
  2. **Mandatory Distributor Receipt Confirmation (Distributor):** Distributor confirms received quantities (full or partial receipt with shortage/damage discrepancy note). **Distributor sellable on-hand stock increments upon confirmed receipt** (never blindly on order placement).
  3. **Admin Emergency Fulfillment / On-Behalf Override:** Preserves existing `0.1.23` capability where Admin places an order on behalf of a distributor and immediately marks delivery/receipt ONLY as an **audited Admin emergency override** requiring explicit confirmation + mandatory reason logged to `admin_audit_logs` + notification to the distributor (exact policy default tracked in DEC-15 Open Decision #1).

## DEC-06: Calendar-Only Picker & Context-Aware Future-Date Policy
- **Decision:** Keep the **Calendar-Only rule (zero preset chip rows anywhere)**, while distinguishing two calendar modes:
  - **Historical / Operational Calendars** (Home KPIs, Orders, Stock Orders, Stock History, Attendance, Day Sheet, GPS Trails, Credit Ledgers, Audit Logs): **Block future dates (`> IST today`)**.
  - **Forward-Looking Configuration Calendars** (Scheme validity start/end, planned salesman assignments, future-effective price/payroll dates, distributor credit due dates): **Explicitly allow future dates** while still using the shared `CalendarDateButton` + `CalendarRangeModal` with zero preset chip rows.

## DEC-07: Strict Ground-Truth Lock on Attendance Statuses & Payroll Components
- **Decision:** Lock UI and specs strictly to the **EXACT verified PostgreSQL schema** (no unapproved invented statuses or payroll columns):
  - **Verified `public.attendance.status` values (EXACT):**
    1. `present` (with `market_visit boolean`, plus Sunday weekly-off confirmation prompt in UI)
    2. `paid_leave`
    3. `unpaid_leave`
    4. `holiday` (Admin-assigned; read-only in Salesman self-mark)
    - *Removed from v1 docs:* Unapproved `'half_day'`, `'absent'`, generic `'leave'`.
  - **Verified `public.employees` compensation columns (EXACT):** `monthly_salary`, `daily_allowance`, `allowance_basis` (`'attendance' | 'market'`), `monthly_target`, `work_start`, `work_end`, `weekly_holiday` (`0..6`), `unpaid_leave_deduct` (`boolean`).
  - **Verified `public.employee_payments.category` values (EXACT):** `'salary'`, `'allowance'`, `'advance'`, `'expense'`, `'bonus'` (with `voided_at`, `void_reason`, `edited_at`, `edit_count`).
    - *Removed from v1 docs:* Unapproved standalone `'commission'` and `'travel / petrol'` payroll calculation columns. Any future expansion (e.g., half-day attendance or commission tiers) is tracked strictly in DEC-15 Open Decisions.

## DEC-08: Canonical CTA Label Glossary & Verified Tap Counts
- **Decision:** Enforce one single label dictionary across every doc, screen, and prototype (zero synonym drift):

| Action Concept | Canonical UI Label (EN) | Forbidden Drift Labels |
|---|---|---|
| Primary Salesman order CTA | **`Take order`** | `Book order`, `+ New order` |
| Order submit CTA | **`Place order`** | `Submit order` (on retail orders) |
| Distributor stock request submit | **`Submit stock order`** | `Place stock order` (for distributor self-order) |
| Admin stock order on behalf | **`Order for distributor`** | `Order on behalf`, `+ Order stock` |
| Low-stock threshold button | **`Low stock alert`** | `Set reorder`, `Reorder level` |
| Stock correction sheet | **`Correct stock`** / **`Add, remove or correct stock`** | `Stock adjustment`, `Adjust` |
| Physical count sheet | **`Stock count`** | `Reconcile` |
| Provisional shop badge | **`Pending approval`** | `Provisional` |
| Mix collection line | **`Assorted box`** | `Mix`, `Mix line` |
| Dozen unit | **`DZ`** | `Dozen` |
| Admin attendance override | **`Admin edit`** | `Override` |
| Void employee payout | **`Cancel payout`** | `Void payout` |
| Reverse delivery / dispatch | **`Undo delivery`** / **`Undo dispatch`** | `Reverse batch` |

- **Verified Tap-Count Standard:** Every journey in `USER_JOURNEYS.md` counts **actual user taps from the declared starting screen** (excluding typing characters, explicitly listing every sheet open, selection, and submit tap). Example: Admin direct *Chandanwood* rate edit from `Admin Stock -> Distributor Stock` (distributor already selected) = **4 taps** (`Expand Aura` -> `Edit Rate` on Chandanwood -> `Save rate` -> `Done` / auto-close; or **5 taps** including picking distributor from selector).

## DEC-09: Commercial & Financial Reporting Definitions & Drill-Down Parity
- **Decision:** Every monetary metric across Home, Entity Detail, Orders, and Reports MUST strictly obey these definitions:
  1. **Primary Sales:** Company-to-Distributor stock sales (`stock_orders` fulfilled/dispatched & confirmed).
  2. **Secondary Sales:** Distributor-to-Retailer retail sales (`orders` where `kind = 'retail'`, `distributor_id IS NOT NULL`).
  3. **Direct Company Sales:** Company-to-Retailer direct orders where company is seller (tracked separately from Distributor Secondary Sales; never misattributed to a distributor).
  4. **Salesman Booking:** Retail orders collected by a salesman (activity/booking metric — **NOT company revenue**).
  5. **Collections:** Actual monetary payments received (`payments` + allocations — **NOT delivered sales**).
  6. **Outstanding Credit:** Posted receivables minus valid settled allocations & approved credit notes.
- **STRICT PROHIBITION:** **NEVER sum Primary Sales + Secondary Sales as "Total Company Revenue"** (that double-counts the same physical goods moving through the distribution chain).
- **Date-Basis Separation:** Explicitly separate **Booked-Date Cohort** reporting (e.g., orders booked in `1–3 Dec`, showing how much of *those* orders is delivered vs pending via `private.retail_order_metrics`) from **Delivery-Event-Date** reporting (e.g., physical boxes/rupees delivered during `1–3 Dec`, regardless of when booked).
- **Mandatory Card Disclosure:** Every monetary KPI card MUST clearly indicate (inline or via `(i)` popover): **(a) Date Range**, **(b) Business Scope** (All / Distributor / Shop / Salesman), **(c) Metric Definition** (Primary vs Secondary, Booked-Date vs Delivery-Date, Excl. cancelled/declined), and **(d) Drill-Down Target**.
- **Directory Calendar & Context Preservation:** Both **Distributors** and **Shops** directories include `CalendarDateButton` (defaulting to current month or selected range). Drilling down `Home -> Distributor/Shop/Salesman Detail -> Order History` MUST preserve the active **date range** and **entity scope** with a clearable header scope pill.

## DEC-10: Simplified Distributor Stock & Pricing Row
- **Decision:** Keep the shared expandable grouped **`ProductBrowser`** (`product_collections` by `sort_order`). Inside `Admin -> Stock -> Distributor Stock` (and `Distributor Detail -> Stock & Rates`), each expanded fragrance row shows **ONLY**:
  1. **Fragrance name** (plus compact `Low` badge if `on_hand <= reorder_level`)
  2. **Current stock** (`14 bx`)
  3. **Effective applicable rate** (`₹115/bx · Custom` or `₹120/bx · Std`)
  4. **Direct inline `[Edit rate]` button** (`>= 44dp` touch height — opens `DistributorRateSheet` preserving Distributor + Product context, showing MRP, Standard Rate, Current Rate, editable input, `Reset to standard`, and inline `distributor_price_history`)
  5. **Compact `[⋯]` overflow button** (`44×44dp`) opening a clean 3-item action sheet: **`Low stock alert`**, **`Correct stock`**, **`Stock history`**.
- **Screen-Level Bulk Actions:** Keep **`Bulk stock correction`** (`admin_record_distributor_stock_batch`) and **`Stock count`** at screen header/action-bar level so individual fragrance rows stay scannable on `360dp` Android phones.

## DEC-11: Canonical Integer Quantity (`boxes`) & Exact Packaging Conversion
- **Decision:**
  - **Canonical Storage & State:** Finished-goods quantity is ALWAYS an **exact non-negative integer in `boxes`**.
  - **Lossless Unit Switching:** Switching display units (`Box` / `DZ` / `Carton`) **NEVER mutates underlying `boxes`** and **NEVER rounds** fractional dozens or cartons back into `boxes`.
  - **Mixed-Unit Display:** Whenever underlying `boxes` is not an exact multiple of the chosen unit, display the exact remainder cleanly (e.g., `18 boxes` viewed in `DZ` renders **`1 DZ + 6 bx`**; `30 boxes` viewed in `Carton` where `carton_quantity = 24` renders **`1 Carton + 6 bx`**).
  - **Direct Numeric Input Validation:** Direct typing in `DZ` or `Carton` mode accepts integer multiples (or exact representable values where `input * unitFactor` is an exact integer number of boxes, e.g., `1.5 DZ = 18 bx`) and **rejects non-integer-box decimals** (e.g., `1.3 DZ = 15.6 bx`) with inline validation `"Enter a whole number of boxes (or exact half/quarter DZ)"` — never silently rounding!
  - **Configured `allowed_units`:** Display only units configured/applicable for that product (`Box` always; `DZ` when enabled; `Carton` ONLY when `products.carton_quantity > 0`; quick-pick shortcut uses `products.quick_quantity` where configured). Never blindly show `Carton` when `carton_quantity` is null.

## DEC-12: Transactional SQLite Offline Architecture (`expo-sqlite`)
- **Decision:**
  - **Storage Separation:** Move ALL operational offline queues, drafts, and cached read snapshots (catalogue, shops, distributors) from `expo-secure-store` into local transactional **SQLite (`expo-sqlite`)**. Keep **`expo-secure-store` strictly for credentials, Supabase auth tokens, and Admin PIN**.
  - **Account-Scoped Isolation:** Every SQLite row carries `account_user_id`; switching accounts or logging out cleanly partitions/protects unsynced operations per user (with explicit warning before logout if unsynced queue > 0).
  - **Supported Offline Operations:** New provisional shop creation, retail order booking, shop visit logging, daily attendance marking, and draft order amendments.
  - **Dependency-Aware Sync Graph:** Sync engine resolves parent dependencies in topological order (e.g., `offline_shop (local_uuid)` -> sync `save_shop` -> receive canonical `server_retailer_id` -> rewrite dependent `offline_order.retailer_id` -> sync `book_field_order`).
  - **Explicit Queue State Machine:** Every queued record moves strictly through: `draft` -> `queued` -> `syncing` -> `synced` | `failed` | `conflict` | `cancelled`.
  - **Idempotency & Zero Silent Mutation:** Client-generated UUID `request_key` prevents duplicate orders on timeout-after-commit. Sync engine **NEVER silently alters quantity or unit price**; if server rate/availability diverged, record transitions to `conflict` for explicit user review.
  - **Offline UX Honesty:** Offline WhatsApp slips MUST carry an unmistakable header **`DRAFT · NOT YET SYNCED`** and **ZERO fabricated server order numbers**. Offline orders are never marked accepted or eligible for distributor fulfillment until server-synced.

## DEC-13: Durable Distributor Notification & Push Architecture
- **Decision:** Implement durable, auditable notifications (schema pending Staff DB review):
  - **Core Tables:** `notification_outbox` (immutable event queue with idempotency key, retry count, delivery status) + `device_push_tokens` (per `user_id`, platform, active flag, updated_at) + durable `user_notifications` in-app inbox.
  - **Trigger Events:** (1) New retail order placed for distributor, (2) Order amended/adjusted, (3) Order cancelled/reopened, (4) Admin-created stock order on distributor's behalf, (5) Company stock dispatched to distributor, (6) Admin approval/rejection of exceptional price request.
  - **Deep-Link & Authorization:** Tapping a push notification or inbox item routes directly to the target `OrderDetailSheet` ONLY after verifying active session + distributor ownership.
  - **Lock-Screen Privacy:** Push payload title/body contain ONLY non-sensitive operational text (e.g., `"New retail order received — tap to review"` or `"Stock dispatch update — SO-202612-0014"`). **NEVER expose retailer phone numbers, street addresses, or rupee financial totals on lock-screen push notifications.**
  - **Lifecycle Edge Cases:** Graceful handling for OS notification permission denied (in-app inbox badge still works 100%), invalid/expired Expo/FCM tokens (auto-deactivated on provider bounce), failed push delivery (exponential retry in outbox), account logout (token deregistered immediately), and account deactivation (server skips inactive profiles).

## DEC-14: Admin Finance, Procurement & Manufacturing Scope (Inside Existing 5 Tabs)
- **Decision:** Accommodate ALL **17 finance, procurement, and manufacturing domains** cleanly inside the existing **5 Admin tabs** (zero tab explosion — `Home`, `Stock`, `Orders`, `Network`, `Manage`):
  - **`Stock` tab (`Company Stock` & `Contractor Stock`):**
    - Contract manufacturing (`job_work` / `packing` arrangements in `stock_locations` & `suppliers`)
    - Raw material issuance & packaging issuance to contractors (tracked separately from finished goods)
    - Production receipts (`production_inward` with batch quantity & batch cost)
    - Contractor-held company inventory (separate from company-owned warehouse stock)
  - **`Manage` -> `Finance & Credit` submodule (plus KPI links from `Home` & `Distributor/Shop Detail`):**
    - Company receivables & Distributor outstanding credit (Primary ledger)
    - Retailer receivables under the correct seller (Distributor vs Direct Company Sales)
    - Payment recording & invoice/order payment allocation
    - Customer advances & Credit notes
    - Credit aging (using snapshotted `credit_days`)
    - Physical sales returns (separate from credit-only adjustments, distinguishing resaleable vs damaged stock)
  - **`Manage` -> `Suppliers & Purchases` submodule:**
    - Supplier directory (`public.suppliers` already exists!)
    - Supplier purchases & invoices (`public.procurement` + `public.procurement_lines` already exist!)
    - Supplier payables & Supplier payment recording
  - *Note:* Existing tables (`suppliers`, `procurement`, `procurement_lines`, `payments`, `credit_openings`, `stock_locations`) cover the foundational core; full transactional RPCs & missing child tables (`payment_allocations`, `credit_notes`, `sales_returns`, `raw_materials`, `manufacturing_batches`, `supplier_payments`) are tracked in `requirements-traceability.md` pending Staff DB Architecture review.

## DEC-15: Open Business Decisions & Pending Staff DB Architecture Review Register
The following items are **explicitly open** and NOT silently assumed:

| ID | Topic | Open Question / Policy Decision Needed | Owner / Reviewer |
|---|---|---|---|
| **OPEN-01** | Admin Immediate Fulfilment vs Mandatory Distributor Receipt (DEC-05) | When Admin places a stock order on behalf of a distributor, should `"Deliver immediately (audited override)"` remain available for emergency field handoffs, or must EVERY dispatch wait for distributor receipt confirmation? | Product Owner + Staff DB |
| **OPEN-02** | Retail `orders.order_number` Format | Confirm format `PP-YYYYMM-NNNN` (matching existing `stock_orders.order_number` `SO-YYYYMM-NNNN`) and deterministic historical backfill rule. | Product Owner + Staff DB |
| **OPEN-03** | Physical Sales Returns Disposition Rules | When a retailer or distributor returns physical boxes, confirm allowed dispositions (`resaleable_to_stock` vs `damaged_write_off`) and whether Admin approval is required before credit note issuance. | Product Owner + Staff DB |
| **OPEN-04** | Future Attendance / Payroll Enhancements | Confirmed `0.1.23` schema only supports `present`, `paid_leave`, `unpaid_leave`, `holiday` and `monthly_salary` + `daily_allowance` (`attendance`/`market`). Confirm whether `half_day` or sales commission tiers are out of scope for now. | Product Owner |
| **OPEN-05** | Official PrayPure Product Photos | Confirm whether owner will supply official `assets/products/` photos for collections/fragrances or keep clean text-first catalogue until provided. | Product Owner |
| **OPEN-06** | Assorted Box (`order_mix_lines`) SKU Allocation Model | Existing `deliver_order_lines` deducts mix stock at `collection_name` level in `stock_movements`. Upgrading to SKU-level fragrance allocation on `order_delivery_items` requires schema review (`order_delivery_mix_allocations` or SKU rows). | Staff DB Architect |
| **OPEN-07** | Staff DB Architecture Review Gate | All 18 backend/schema architecture areas in `requirements-traceability.md` Section 3 require Staff DB Architect sign-off before any SQL migration is written. | Staff DB Architect |
