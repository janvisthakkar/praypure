# PrayPure Connect — End-to-End User Journeys

**Authoritative Ground Truth:** `DESIGN_DECISION_LOG.md`, `FEATURE_PRESERVATION_MATRIX.md`, `RPC_CONTRACT_MAPPING.md`, `AGENTS.md` (Sections A–D), `UI_UX_DESIGN_SYSTEM.md`  
**Roles Covered:** Admin (10 journeys), Salesman (9 journeys), Distributor (9 journeys) — **28 complete end-to-end journeys** with verified tap counts, canonical CTA labels, exact canonical RPCs, validations, and error/offline branches.

> **RPC & Schema Markers:**
> - All existing/extended RPCs use exact canonical names from `RPC_CONTRACT_MAPPING.md`.
> - Net-new RPCs/columns awaiting Staff DB Architecture sign-off are marked **`[Pending Staff DB Review]`**.

---

## PART 1: ADMIN JOURNEYS

### Journey A1 — Daily Pulse, Date-Basis Reporting & Alert Drill-down
- **Goal:** Review Primary Sales, Secondary Sales, Direct Company Sales, Collections, Outstanding Credit, and Company Stock Value without double-counting, and drill down preserving date range & scope.
- **Verified Tap Count:** 1–2 taps from `Home`.
- **Flow:**
  1. Admin lands on **`Home`** (`AdminHomeScreen`). Header shows `"PrayPure Connect"` + `[📅 3 Dec 2026 ▾]` (`CalendarDateButton`, IST, future dates disabled) + Refresh `[↻]`.
  2. Screen strictly separates **Primary Sales** (`Company-to-Distributor Stock Sales`), **Secondary Sales** (`Distributor-to-Retailer Sales`: `Booked = Delivered + Pending` via `private.retail_order_metrics`), **Direct Company Sales**, **Salesman Booking**, **Collections**, and **Outstanding Credit** — **NEVER summing Primary + Secondary as total revenue** (`DEC-09`). Date-basis toggle switches `Booked date` vs `Delivery date`.
  3. **Tap 1 (optional info):** Tapping `(i)` on any monetary card opens a floating 10-second popover showing Date Range, Business Scope, Metric Definition, and Drill-Down Target (`DEC-09`). Zero card reflow.
  4. **Tap 1 (drill-down):** Admin taps **`Pending shop approvals (3)`** -> switches to `Network -> Shops` pre-filtered to `Pending approval` **preserving active date range**; or taps **`Pending special rates (2)`** -> switches to `Orders` filtered to `Approval pending`; or taps **`Retail pending ₹42,500`** -> switches to `Orders` pre-filtered to open statuses + active date range + clearable scope pill (`DEC-09`).
  5. **Tap 2:** Admin taps any card in the drilled-in list -> opens `OrderDetailSheet` or `ShopDetailSheet`.
- **Backend RPCs:** `admin_dashboard_summary(p_distributor, p_from, p_to, p_date_basis)`, `admin_company_stock_overview`, `private.company_stock_valuation()`, `admin_list_orders`, `admin_stock_orders`, `list_receivables_ledger` `[Pending Staff DB Review]`.
- **Error / Offline Branch:** Partial failure of one tile shows inline `"Could not load alerts · [Try again]"` without blanking working KPI tiles. Offline shows persistent `OfflineBanner`.

---

### Journey A2 — `Company Stock` & `Contractor Stock` Inward, Bulk Correction, Transfer, Dispatch & Stock Count
- **Goal:** Manage `Company Stock` and `Contractor Stock` separately, add/edit locations (`FP-05`), record bulk stock corrections (`FP-15`), transfer stock, perform physical `Stock count`, and execute partial/full warehouse dispatches for `Stock Orders` with strict zero-negative-stock enforcement (`DEC-02`).
- **Verified Tap Count:** 4–5 taps per operation from `Stock`.
- **Flow:**
  1. **Tap 1:** Admin opens **`Stock`** tab (`AdminStockScreen`) -> 4 top segments: **`Company Stock`** | **`Contractor Stock`** | **`Distributor Stock`** | **`Stock Orders`** (`DEC-01`).
  2. **Tap 2–4 (choose workflow):**
     - **A2a. Bulk Stock Correction / Inward (`FP-15`):** On `Company Stock`, tap `[Bulk correction]` (Tap 2) -> select Warehouse & Reason (`Inward` / `Wastage` / `Damage` / `Sample` / `Adjustment`) (Tap 3) -> use grouped `ProductBrowser` + canonical integer-box `QuantityStepper` (`Box` / `DZ` / `Carton`) or `[🎤 Voice]` (`FP-14`) -> tap `[Save batch]` (Tap 4) (`admin_record_company_stock_batch`).
     - **A2b. Physical Stock Count:** Tap `[Stock count]` (Tap 2) -> pick location & expand collection (Tap 3) -> enter counted integer boxes -> review live variance (`+4 bx` / `-2 bx`) -> enter reason if variance != 0 -> tap `[Save stock count]` (Tap 4) (`admin_reconcile_company_stock`).
     - **A2c. Warehouse / Contractor Location Setup (`FP-05`):** Tap `[Locations]` -> tap `[+ Add location]` or existing location -> fill `name`, `kind` (`company_warehouse` / `contractor`), `arrangement` (`job_work` / `finished` / `packing`), `gstin`, `contact_person`, `phone`, `city`, `address` -> `[Save location]` (`admin_upsert_stock_location`).
     - **A2d. Partial or Full Warehouse Dispatch (`Stock Orders`, `DEC-05`):** Tap **`Stock Orders`** (Tap 1) -> tap a `Submitted` `OrderCard` (`SO-202612-0012`) (Tap 2) -> tap `[Dispatch from warehouse]` (Tap 3) -> pick active warehouse (`company_warehouse` or `contractor`), adjust partial/full dispatch quantities via `QuantityStepper` (capped by `available_boxes`), enter challan ref -> tap `[Confirm dispatch]` (Tap 4) (`admin_stock_order_status(..., p_action='dispatch', p_lines, p_request_key)`). Warehouse stock decrements atomically; stock order enters **`In transit`** and notifies distributor (`DEC-13`). Distributor stock does **NOT** increment until distributor confirms receipt (`DEC-05`).
  3. **Validation:** **Zero negative-stock exception (`DEC-02`):** every removal, wastage, transfer, or dispatch locks warehouse rows (`FOR UPDATE`) and rejects any deduction where `available_boxes < requested_boxes`.
  4. **Undo Path:** On any dispatched request in `OrderDetailSheet`, tap **`[Undo dispatch]`** -> `ConfirmDialog` requires `Reason` (`>= 3` chars) -> calls `admin_stock_order_status(..., p_action='reverse_dispatch')`, atomically restoring warehouse stock.
- **Error / Offline Branch:** Insufficient warehouse stock returns `"Only 18 boxes available in Main Warehouse"` with affected fragrance highlighted; network error keeps sheet draft open for retry.

---

### Journey A3 — `Distributor Stock` → Direct Inline *Chandanwood* Rate Edit → `⋯` Overflow (`Low stock alert`, `Correct stock`, `Stock history`) → `Order for distributor`
- **Goal:** Inspect a distributor's simplified grouped stock rows (`DEC-10`), edit *Chandanwood*'s custom rate in **4 verified taps** (with distributor already selected) or **5 taps** (including picking distributor), use `⋯` overflow actions, and place a stock order on their behalf (`Order for distributor`).
- **Verified Tap Count (`DEC-08` basis):** counted from the declared starting screen `Stock -> Distributor Stock` (segment already open). **4 taps** with the distributor already selected (`Expand Aura` -> `Edit rate` -> `Save rate` -> `Done`), or **5 taps** including picking the distributor. Reaching the starting screen from `Home` (`Stock` tab, then `Distributor Stock` segment) is 2 further taps and is not counted.
- **Flow:**
  0. **Starting screen (not counted):** Admin is on **`Stock` tab -> `Distributor Stock`** segment (`AdminStockScreen`).
  1. **Optional extra tap (only when no distributor is selected yet; the 5th tap):** Selects **`Kailas Enterprise`** from searchable dropdown (`admin_distributor_catalogue`). Summary header shows `Total boxes`, `Low stock items`, `[Order for distributor]`, `[Bulk stock correction]` (`FP-15`), and `[Stock count]`.
  2. **Tap 1 (Expand Collection):** Admin taps **`Aura`** collection header inside grouped `ProductBrowser`. Each fragrance row displays **ONLY** the 5 DEC-10 elements: Name (`Chandanwood`), Current stock (`14 bx`), Effective rate (`₹120/bx · Std`), **`[Edit rate]`**, and **`[⋯]`**.
  3. **Tap 2 (Open Inline Rate Sheet):** Admin taps **`[Edit rate]`** on *Chandanwood* -> **`DistributorRateSheet`** (`AppSheet`) opens preserving `Kailas Enterprise` + `Chandanwood` context (shows MRP `₹150`, Standard `₹120/bx`, Current `₹120/bx`, editable input with `/DZ` preview, `[Reset to standard]`, and inline `admin_distributor_price_history`).
  4. **Tap 3 (Save Rate):** Admin enters `115` (typing is not counted), optional note `"Monthly volume rate"`, and taps **`[Save rate]`** (`admin_set_distributor_prices`). *Chandanwood* row updates immediately to `₹115/bx · Custom` (strictly isolated to *Kailas Enterprise*; standard rate & historical orders unchanged per `DEC-04`).
  5. **Tap 4 (Done):** Admin taps **`Done`** / closes the confirmation (counted per `DEC-08`; if the sheet closes on its own after `[Save rate]`, this is the conservative upper bound).
  6. **Row Overflow `[⋯]` (2–3 taps):** Tapping **`[⋯]`** on *Chandanwood* opens 3 options: **`Low stock alert`** (`set_reorder_level`), **`Correct stock`** (`record_stock` / `admin_record_distributor_stock_batch` with zero negative stock), and **`Stock history`** (`admin_distributor_stock_history`).
  7. **`Order for distributor` (4 taps):** Tapping **`[Order for distributor]`** in header opens `OrderForDistributorSheet` with grouped `ProductBrowser` (at *Kailas Enterprise*'s custom `₹115/bx` rate) + `[🎤 Voice]` (`FP-14`) -> enter qty -> optionally toggle `"Deliver immediately (audited emergency override)"` (`FP-13` / `OPEN-01`, requires warehouse stock check + mandatory reason) -> tap **`[Place stock order]`** (`place_stock_order` + audited override if selected). Notifies *Kailas Enterprise* (`DEC-13`).
- **Validation & Error Branch:** `unit_price = 0` (`₹0/bx`) rejected on normal rate sheet (`DEC-04`); negative stock deduction blocked (`DEC-02`); rate > MRP shows non-blocking hint.

---

### Journey A4 — Shop Inspection → Complete Order History (Preserving Date & Scope) → Numbered Order Detail
- **Goal:** Inspect any retailer shop with period metrics, verify its profile, browse complete order history preserving date range & shop scope (`DEC-09`), and open a numbered itemized order.
- **Verified Tap Count:** 3 taps from `Manage`.
- **Flow:**
  1. **Tap 1:** Admin opens **`Network`** tab -> taps **`Shops`** (`AdminShopsScreen`). Header utility bar has `SearchField`, `[📅 1–3 Dec 2026 ▾]` (`CalendarDateButton`, `DEC-09`), and `[Filter ▾]` (City / Area / Distributor / `Pending approval`).
  2. **Tap 2:** Admin taps **`Shree Ganesh General Store`** (`EntityRow`: `Navrangpura · 14 orders · ₹52,400 ▸`). Opens **`ShopDetailSheet`** (`AppSheet`) showing Profile, `[Call]`, `[Maps]`, Assigned Distributor, Verification badge (`Verified` / `Pending approval` + `[Approve shop]` if pending), Summary for active range, Recent `OrderCard`s, `[View all orders →]`, `[Edit shop]`, and `[Merge duplicate]` (`admin_find_duplicate_shops` / `admin_merge_shops`).
  3. **Tap 3:** Admin taps any `OrderCard` (`PP-202612-0042 · ₹4,320`) -> opens **`OrderDetailSheet`** showing numbered items (`1. Aura · Chandanwood · 2 DZ (24 bx) · ₹120/bx · ₹2,880`), Subtotal, Discount, Grand Total, Delivered vs Remaining, Delivery Batches, and `[Share WhatsApp]`.
  4. **Alternative Tap 3:** Tapping **`[View all orders →]`** inside `ShopDetailSheet` switches to `AdminOrdersScreen` pre-filtered to `p_retailer = Shree Ganesh General Store` AND the active `p_from..p_to` date range with a clearable header scope pill (`DEC-09`).
- **Backend RPCs:** `admin_list_shops(p_from, p_to)`, `admin_shop_detail` `[Pending Staff DB Review]`, `admin_list_orders(..., p_retailer)`, `admin_get_order_detail`, `admin_upsert_shop`.
- **Error Branch:** Shop with 0 orders displays `"No orders yet"` cleanly (never stray dots or `0` dangling placeholder).

---

### Journey A5 — Add Distributor (with Credit Days, Areas, Salesmen, Login) & Add Shop (Safe-Area Form)
- **Goal:** Onboard a new distributor (configuring `credit_days`, servicing areas, assigned salesmen, and phone login) or verified shop on `360×640` Android phones without top-clipping or keyboard overlap.
- **Verified Tap Count:** 4–6 taps from `Manage`.
- **Flow:**
  1. **Add Distributor (`Network -> Distributors`):**
     - **Tap 1:** Tap **`[+ Add distributor]`** -> opens `AddEditDistributorSheet` (`AppSheet`, `min 24dp` top clearance, sticky `[Cancel] [Save]` footer above keyboard).
     - Fill `Name*`, `Owner/Contact*`, `10-digit Mobile*`, `City*`, `Credit Days*` (`>= 0`, `FP-08`), `Notes`.
     - **Tap 2:** Tap **`[Save]`** (`register_distributor`).
     - **Tap 3–5 (`DistributorDetailSheet -> Overview`):** Tap `[Manage areas]` -> select servicing areas -> `[Save]` (`admin_set_distributor_areas`, `FP-06`); tap `[Manage salesmen]` -> assign salesmen -> `[Save]` (`admin_set_distributor_salesmen`, `FP-07`); tap `[Create login]` -> enter starter password -> `[Provision login]` (`admin_provision_distributor_login`, sets `must_change_password = true`, `FP-09`).
  2. **Add Shop (`Network -> Shops`):**
     - **Tap 1:** Tap **`[+ Add shop]`** -> opens safe-area `AddEditShopSheet`.
     - Fill `Shop Name*`, `Area/City*`, `Distributor*`, `Phone` (optional; 10 digits if entered), `Address`.
     - **Tap 2:** Tap **`[Save]`** (`admin_upsert_shop`). Non-blocking duplicate warning checks similar names in same area first.
- **Validation & Error Branch:** Missing required fields scroll to first error; Hardware Back prompts `"Discard unsaved changes?"` if dirty.

---

### Journey A6 — Team Salesman Onboarding (`FP-10`), `Admin edit` Attendance (`DEC-07`), Verified Payroll & `Cancel payout` (`FP-32`)
- **Goal:** Add/edit a salesman with all 14 verified compensation/work-hour fields, apply an `Admin edit` to attendance using exact DB statuses, inspect verified salary/allowance math, and record/edit/`Cancel payout`.
- **Verified Tap Count:** 3–5 taps from the `Team` screen (`Manage -> Team`; reaching it from any tab costs 2 taps: `Manage`, then `Team`).
- **Flow:**
  1. **Tap 1:** Admin opens **`Manage -> Team`** (`AdminTeamScreen`). Utility bar has `[📅 1–3 Dec 2026 ▾]` (`CalendarDateButton`), `SearchField`, `[Filter ▾]` (`Present`, `Paid leave`, `Unpaid leave`, `Holiday`, `Admin edited`), and `[+ Add salesman]`.
  2. **Tap 2 (Inspect Salesman):** Admin taps **`Ketanbhai Patel`** (`EntityRow`: `Present · 6 orders · ₹18,400 · Payable ₹14,250 ▸`) -> opens **`SalesmanDetailSheet`** (`Overview` | `Attendance` | `Orders & Visits` | `Pay & Payouts`).
  3. **Add/Edit Salesman Compensation (`FP-10`):** Tap `[+ Add salesman]` or `[Edit profile & pay]` -> `AddEditSalesmanSheet` captures all 14 verified fields (`display_name`, `phone`, `update_login_phone`, `joining_date`, `monthly_salary`, `daily_allowance`, `allowance_basis` `attendance|market`, `monthly_target`, `work_start`, `work_end`, `weekly_holiday`, `unpaid_leave_deduct`, `distributor_ids`) -> `[Save]` (`register_salesman` / `admin_update_employee`).
  4. **Attendance `Admin edit` (`Attendance` tab):** Tap day row -> tap **`[Admin edit]`** -> `AppDialog` selects one of the **exact 4 verified DB statuses** (`Present` [with `Market visit` toggle], `Paid leave`, `Unpaid leave`, `Holiday`) + mandatory `Reason` -> `[Save]` (`admin_set_attendance`). Salesman cannot overwrite `Admin edit` days (`DEC-07`).
  5. **Pay & Payouts (`Pay & Payouts` tab):** Displays itemized verified math (`Monthly salary earned` + `Daily allowance` − `Unpaid leave deduction` − `Active payouts` = `Balance payable`, **zero unapproved `Commission` or `Travel / Petrol` columns** per `DEC-07`) + Payout list across exact 5 categories (`salary`, `allowance`, `advance`, `expense`, `bonus`):
     - **Record:** Tap `[+ Record payout]` -> Amount (`number-pad`), Category, Method, Note -> `[Save]` (`record_payout`).
     - **Edit:** Tap `[Edit]` -> update amount/note + reason -> `[Save]` (`admin_update_payout`).
     - **Cancel:** Tap **`[Cancel payout]`** -> `ConfirmDialog` requires reason -> calls `admin_void_payout`, displaying row struck-through as `Cancelled` and restoring `Balance payable` (`FP-19`, `FP-32`).
- **Validation:** Rejects payout `<= 0`; prevents editing already-cancelled payouts.

---

### Journey A7 — Manage Catalogue, Schemes (Forward-Looking Calendar), Cities/Areas & Settings/GPS (`FP-04`, `FP-06`)
- **Goal:** Administer catalogue packaging (`carton_quantity`, `quick_quantity`), future-dated schemes (`DEC-06`), cities/areas (`FP-06`), and GPS tracking settings (`FP-04`).
- **Verified Tap Count:** 2–4 taps from `Manage`.
- **Flow:**
  1. **Tap 1:** Admin opens **`Manage`** tab -> chooses sub-screen.
  2. **`Product Catalogue` (`admin_list_catalog`):** Uses grouped `ProductBrowser`. Edit fragrance to set `MRP`, `Distributor rate`, `Retailer rate`, `Purchase cost`, `Quick quantity`, `Carton quantity`, and `Allowed units` (`DEC-11`). Price changes log to `admin_list_price_history` without mutating historical orders (`DEC-04`).
  3. **`Pricing & Schemes`:** Tap `[+ New scheme]` -> set trigger & reward (`approved_scheme`) and pick future start/end dates in `CalendarRangeModal` (**future dates enabled per DEC-06**, zero preset chips).
  4. **`Cities & Areas` (`FP-06`):** Add city (`add_city`), add area (`add_city_area`), map distributor (`admin_upsert_area_mapping`), rename area cascading to shops (`admin_rename_area`), or delete unused area (`admin_delete_area`).
  5. **`GPS Tracking & Business Settings` (`FP-04`):** Inspect `admin_get_tracking_settings`, adjust ping interval or retention days (`admin_update_tracking_setting`), or run manual purge (`admin_run_ping_purge` via `ConfirmDialog`); switch language (`set_my_language` `[Pending Staff DB Review]`).

---

### Journey A8 — Admin Financial Lifecycle: Credit Aging → Payment Allocation & Advance → Credit Note → Physical Sales Return → Seller-Scoped Retailer Receivable
- **Goal:** Execute the full accounts-receivable lifecycle cleanly inside `Manage -> Finance & Credit`, keeping Company vs Distributor-held Retailer receivables strictly separated (`DEC-14`).
- **Verified Tap Count:** 4–6 taps from `Manage`.
- **Flow:**
  1. **Tap 1:** Admin opens **`Manage`** -> taps **`Receivables & Credit Aging`** (`AdminFinanceCreditScreen`).
  2. **Tap 2 (Inspect Credit Aging):** Switch to **`Credit Aging`** segment -> review Distributor & Direct-Retailer balances bucketed (`Current` / `1–30d` / `31–60d` / `61–90d` / `90+d`) using snapshotted `credit_days`.
  3. **Tap 3–4 (Payment Allocation & Advance):** Tap **`Kailas Enterprise`** -> tap **`[+ Record payment]`** -> enter `₹50,000` (`UPI`, UTR ref, IST date) -> allocate `₹42,000` against `SO-202612-0010` (`₹30,000`) and `SO-202612-0012` (`₹12,000`); surplus `₹8,000` previews clearly as **`Unallocated Advance: ₹8,000`** -> tap **`[Save payment]`** (`record_payment_and_allocate` `[Pending Staff DB Review]`). Later, open `[Apply advance]` to allocate `₹8,000` to a new stock order.
  4. **Tap 5 (Physical Sales Return & Credit Note):** Open `Manage -> Finance & Credit -> Physical Sales Returns` (or `[Record return]` on a delivered `OrderDetailSheet`) -> select `Resaleable (return to stock)` for `4 bx` and `Damaged (write-off)` for `2 bx` (`OPEN-03`) -> tap **`[Save sales return]`** (`record_sales_return` `[Pending Staff DB Review]`). Resaleable `4 bx` restore inventory; Damaged `2 bx` log write-off without incrementing sellable stock. Issue linked Credit Note (`issue_credit_note` `[Pending Staff DB Review]`) with reason `Sales return credit`.
  5. **Verify Seller Scope:** Switch to **`Retailer (by Seller)`** segment -> confirm retailer receivables are strictly grouped/tagged under `Distributor: Kailas Enterprise` vs `Seller: PrayPure Direct` and never double-counted in Company Receivables.
- **Validation & Error Branch:** Blocks `sum(allocations) > payment_amount`; blocks `return_qty > delivered_qty - prior_returned_qty`; blocks `undo_order_delivery` on invoices with active allocations until reversed.

---

### Journey A9 — Admin Procurement & Contract Manufacturing Lifecycle: Supplier Purchase → Raw & Packaging Issuance → Contractor Inventory → Production Receipt & Batch Cost → Supplier Payment
- **Goal:** Track raw material & packaging purchases, issue inputs to contract manufacturers, monitor contractor-held company inventory, receive finished goods with batch cost, and settle supplier payables (`DEC-14`).
- **Verified Tap Count:** 4–5 taps per stage across `Manage` & `Stock -> Contractor Stock`.
- **Flow:**
  1. **Supplier Purchase & Payable (`Manage -> Suppliers & Purchases`):** Tap **`Suppliers & Purchases`** -> `[+ Record purchase]` -> pick Supplier (`public.suppliers`, e.g., *Shree Fragrance Chemicals* or *BoxCraft Packaging*), Receiving Location (`MAIN-WH`), Invoice Ref, IST date, Raw Material / Packaging lines (qty & unit cost `₹`) -> tap **`[Save purchase]`** (`admin_record_procurement` `[Pending Staff DB Review]`). Adds stock to `MAIN-WH` and accrues Supplier Payable.
  2. **Contract Manufacturing Order & Material Issuance (`Stock -> Contractor Stock`):** Switch to **`Contractor Stock`** -> tap **`[+ New manufacturing order]`** (or **`[Issue materials]`**) -> select Contractor (`stock_locations.kind = 'contractor'`, `arrangement = 'job_work'`), target product (`Aura · Chandanwood · 240 bx`), and issue Raw Material (`12 kg`) + Packaging (`240 inner boxes + 10 master cartons`) -> tap **`[Confirm issuance]`** (`admin_record_manufacturing_issue` `[Pending Staff DB Review]`). Deducts `MAIN-WH` atomically (`DEC-02`) and tracks inputs inside **Contractor-Held Company Inventory**.
  3. **Production Receipt & Batch Cost (`Stock -> Contractor Stock`):** When contractor finishes production, open Manufacturing Order -> tap **`[Record production receipt]`** -> enter `Batch Ref`, produced boxes (`240 bx`), consumed raw/packaging reconciliation, and cost components (`Raw + Packaging + Job-work conversion = Total Batch Cost ₹21,600 -> Unit Cost ₹90/bx`) -> tap **`[Save production batch]`** (`admin_record_production_batch` `[Pending Staff DB Review]`). Credits finished goods into target location (`Contractor Stock` or `Company Stock` via transfer).
  4. **Supplier Payment (`Manage -> Suppliers & Purchases -> Supplier Payments`):** Tap **`[Pay now]`** on unpaid Purchase Invoice -> enter Amount, Mode (`Bank`/`UPI`/`Cash`), UTR, invoice allocation -> **`[Save payment]`** (`admin_record_supplier_payment` `[Pending Staff DB Review]`).
- **Validation & Error Branch:** Issuance exceeding `MAIN-WH` raw/packaging stock rejected (`DEC-02`); batch cost & quantity must be `> 0`; cancelled purchases blocked if materials already consumed.

---

### Journey A10 — Admin Security & Lifecycle Governance: Forced Password Change, PIN Lock/Recovery, Password Reset, Session Revocation & Reopen Declined Order
- **Goal:** Exercise every preserved security and exception-recovery flow (`FP-01`, `FP-02`, `FP-03`, `FP-12`).
- **Verified Tap Count:** 2–4 taps per flow.
- **Flow:**
  1. **Forced Password Change (`FP-01`):** Provisioned user logs in with starter password -> `my_password_status()` returns `must_change_password = true` -> `ChangePasswordScreen` blocks app root until user enters an `>= 8` char non-default password -> `supabase.auth.updateUser` + `mark_password_changed()` unlocks role shell.
  2. **Admin PIN Lock & Recovery (`FP-02`):** Admin resumes app after `>= 10 min` background idle -> `AdminLockScreen` prompts 4-digit PIN (verified from `expo-secure-store`). Wrong PIN shows error without lockout; tapping **`[Forgot PIN? Sign out & re-login]`** signs out cleanly to `SignInScreen`.
  3. **Password Reset & Session Revocation (`FP-03`):** Admin opens `Manage -> Accounts, Password Reset & Sessions` -> taps user -> taps **`[Reset password]`** -> sets temp password with `Require change on next login` + `Sign out all active sessions` -> `[Confirm]` (`admin_reset_user_password` + `admin_revoke_user_sessions`). Active sessions terminate immediately and user's `device_push_tokens` are deactivated (`DEC-13`).
  4. **Reopen Declined Order (`FP-12`):** Admin or Distributor opens a `Declined` or `Cancelled` retail order in `OrderDetailSheet` -> taps **`[Reopen to Placed]`** -> enters mandatory reason in `ConfirmDialog` -> calls `change_order_status(p_order, 'reopen', p_reason)`, returning order to `Placed` (`pending`) with `'reopened'` audit log entry.

---

## PART 2: SALESMAN JOURNEYS

### Journey S1 — Morning Start (Attendance with Sunday Confirmation + Today's Distributor + GPS Consent)
- **Goal:** Mark morning attendance (`FP-11`, `DEC-07`), grant IST work-hour GPS consent (`FP-04`), and select today's working distributor in under 15 seconds.
- **Verified Tap Count:** 3 taps (4 taps on Sunday / `weekly_holiday`).
- **Flow:**
  1. Salesman opens app -> lands on **`Home`** (`SalesmanHomeScreen`). If first login after provisioning, `ChangePasswordScreen` (`FP-01`) completes first.
  2. **GPS Consent (`FP-04`, first time):** `TrackingConsentDialog` explains IST work-hour window (`work_start`–`work_end`, blocked on `weekly_holiday`) -> tap `[Allow tracking]` (or `[Not now]` without blocking booking).
  3. **Tap 1 (Attendance):** Banner prompts `"Start your day"` -> tap **`[Present]`** (or `[Paid leave]` / `[Unpaid leave]`; `Holiday` is Admin-assigned read-only per `DEC-07`).
     - **Sunday / `weekly_holiday` Confirmation (`FP-11`):** If today is Sunday (or configured `weekly_holiday`), `ConfirmDialog` asks `"Sunday is the weekly off. Mark present anyway?"` -> Tap **`[Mark present]`** (`mark_attendance('present')`).
     - *Admin-edit lock check:* If Admin applied `Admin edit`, displays locked `Admin edit` badge and disables overwrite.
  4. **Tap 2–3 (Today's Distributor):** Tap distributor selector (`"Working with: Choose distributor ▾"`) -> pick **`Kailas Enterprise`** (`set_today_distributor`) -> `Home` displays today's metrics and **`[Take order]`** hero CTA.
- **Offline Branch:** If offline, queues attendance & distributor choice into `expo-sqlite` (`account_user_id`-scoped, `status = 'queued'`, `DEC-12`).

---

### Journey S2 — Fast `Take order` (Grouped Catalogue, Canonical `QuantityStepper`, Free Scheme, Special Rate & WhatsApp Slip)
- **Goal:** Book a multi-item retail order accurately on `360×640` Android using canonical integer-box steppers and share the WhatsApp slip.
- **Verified Tap Count:** 7–8 taps end-to-end from `Home`.
- **Flow:**
  1. **Tap 1:** From `Home` (or `Shops -> ShopDetailSheet`), tap **`[Take order]`** (`DEC-08`) -> opens **`BookingScreen`**.
  2. **Tap 2 (Select Shop):** Tap Shop selector -> searchable `AppSheet` (shows cached + offline shops + `[+ Add shop]`) -> pick **`Shree Ganesh General Store`**.
  3. **Tap 3–5 (Add Products via Grouped `ProductBrowser`):**
     - Expand **`Aura`** -> on **`Chandanwood`**, tap `+` or type `1.5` in **`DZ`** mode (`1.5 DZ = 18 bx`, displayed cleanly as **`1 DZ + 6 bx`** per `DEC-11`; `Carton` shown ONLY when `carton_quantity > 0`). Switching between `Box` / `DZ` / `Carton` never mutates `18 boxes`; typing invalid `1.3 DZ` is rejected inline without silent rounding (`DEC-11`).
     - Expand **`Dhoop`** -> add `12 Box` of **`Gugal`**.
     - *Typed Free Goods (`DEC-04`):* Eligible scheme adds `+ 2 bx Free (Approved scheme)` (explicitly classified as `approved_scheme` or `free_quantity` — never unlabelled `₹0`).
     - *Exceptional Negotiated Rate (`DEC-04`):* Tapping Rate chip -> propose `₹110/bx` with reason -> row tags **`Special rate ₹110/bx · Requires Admin approval`**.
  4. **Tap 6 (Review):** Sticky bottom cart bar -> tap **`[Review order →]`** -> `OrderReviewSheet` shows numbered items, Subtotal, Discount, Grand Total, optional Note.
  5. **Tap 7 (Submit):** Tap **`[Place order]`** (`DEC-08`) -> sends deterministic UUID `p_request` to `book_field_order` -> shows confirmation with Order Ref (`PP-202612-0042` `[Pending Staff DB Review — OPEN-02]`).
  6. **Tap 8 (WhatsApp Slip):** Tap **`[Share on WhatsApp]`** (`EN | ગુ | हि`, `FP-18`) -> opens WhatsApp with formatted numbered slip (`orderSlip.ts`).
- **Offline / Timeout Branch:** Covered in Journey S6 (`expo-sqlite` queue + `DRAFT · NOT YET SYNCED` slip).

---

### Journey S3 — Repeat Previous Order (`FP-16`)
- **Goal:** Re-book a shop's regular basket in 3 taps with refreshed current prices.
- **Verified Tap Count:** 3 taps from `Orders` or `ShopDetailSheet`.
- **Flow:**
  1. **Tap 1:** Open **`Orders`** tab (or `Shops -> Shree Ganesh General Store -> Recent Orders`) and tap a previous `OrderCard` -> opens **`OrderDetailSheet`**.
  2. **Tap 2:** Tap **`[Repeat order]`** (`repeatOrder.ts`).
  3. **Tap 3:** **`BookingScreen`** opens pre-populated with that shop, distributor, a fresh `request_key`, and active items refreshed to **current Retailer Selling Rates** (never silently copying stale special-rate overrides; deactivated items skipped with non-blocking banner). Adjust quantities if needed -> `[Review order →]` -> `[Place order]`.

---

### Journey S4 — Voice Input with Structured Confirmation (`FP-14` — Salesman & Stock)
- **Goal:** Dictate an order (or stock batch) in English, Gujarati, or Hindi and verify parsed lines before applying.
- **Verified Tap Count:** 3 taps from `BookingScreen` (or Stock sheet).
- **Flow:**
  1. **Tap 1:** Inside `BookingScreen` (or `CompanyStockActionSheets` / `OrderForDistributorSheet` / `DistributorReplenishScreen`), tap **`[🎤 Voice]`** (`VoiceOrderButton`, `en-IN`/`gu-IN`/`hi-IN`).
  2. **Speak:** *"Chandanwood do dozen, Rose ek box"* -> live transcript appears in `VoiceOrderConfirmSheet`.
  3. **Tap 2 (Verify/Fix):** Sheet lists structured matches (`1. Aura · Chandanwood · 2 DZ (24 bx)` · `2. Aura · Rose · 1 Box`) with canonical `QuantityStepper` and `[Remove]`. Unrecognized words display under `"Could not match: …"`.
  4. **Tap 3:** Tap **`[Add to cart]`** / **`[Apply items]`** -> merges confirmed quantities and auto-expands matched collections. Never auto-submits without confirmation.

---

### Journey S5 — Quick Add Shop (Optional Phone, GPS Pin) & No-Sale Visit Logging (`FP-17`, `FP-26`)
- **Goal:** Register a new retailer on the spot without mandatory phone (`Pending approval`), pin/update shop GPS, or log a no-sale visit using the exact 7 DB reasons.
- **Verified Tap Count:** 3 taps.
- **Flow:**
  1. **Quick Add Shop:** From `Shops` (or `BookingScreen` shop picker), tap **`[+ Add shop]`** -> `QuickAddShopSheet` (`Shop Name*`, `Area*`, `Distributor*`, `Phone (optional)`, `[Capture GPS]` / `[Skip GPS]`) -> tap **`[Save shop]`** (`save_shop` with `p_request_key`). Creates shop tagged **`Pending approval`**.
  2. **Shop GPS Pin & Nearby (`FP-17`):** In `SalesmanShopsScreen`, filter by **`Nearby`** (`nearby_shops` sorted by `distance_m`), or in `SalesmanShopDetailSheet`, tap **`[Pin GPS]`** (`pin_shop`) or **`[Maps]`**.
  3. **Log No-Sale Visit (`FP-26`):** Inside `SalesmanShopDetailSheet`, tap **`[Log visit (No sale)]`** -> select 1 of the **exact 7 verified DB reasons** (`No need today`, `Come next time`, `Have enough stock`, `Owner not available`, `Order later`, `Payment pending`, `Other`) + optional note -> tap **`[Save visit]`** (`record_shop_visit` with `p_request_key`).

---

### Journey S6 — Offline New Shop → Dependent Offline Order → `DRAFT · NOT YET SYNCED` WhatsApp Slip → Dependency-Ordered Sync & Conflict Recovery (`DEC-12`)
- **Goal:** Guarantee zero lost field work in dead-zone markets by chaining offline shop creation into a dependent offline order in **`expo-sqlite`**, preventing fake order numbers on WhatsApp slips, and recovering safely from timeouts and price/availability conflicts.
- **Verified Tap Count:** 7 taps offline + 0–2 taps on reconnect.
- **Flow:**
  1. **Offline Shop Creation (`Tap 1–2`):** In airplane mode / zero signal (`OfflineBanner` active), salesman opens `QuickAddShopSheet`, enters `"Patel Provision Store"`, Area `"Bopal"`, leaves Phone blank -> taps **`[Save shop]`**. App writes `offline_shop` row to **`expo-sqlite`** (`account_user_id`, `local_shop_uuid`, `request_key`, `status = 'queued'`).
  2. **Dependent Offline Order (`Tap 3–6`):** Salesman taps **`[Take order]`** -> selects `Patel Provision Store (Local draft)` -> adds `2 DZ Chandanwood` -> taps **`[Review order →]`** -> taps **`[Place order]`**. App writes `offline_order` row to `expo-sqlite` (`status = 'queued'`, `parent_local_shop_uuid = local_shop_uuid`, deterministic `request_key`). Order is **NOT** marked accepted or fulfillment-ready.
  3. **Honest Offline WhatsApp Slip (`Tap 7`):** Salesman taps **`[Share on WhatsApp]`** -> `orderSlip.ts` formats slip with unmistakable header **`DRAFT · NOT YET SYNCED`** and **ZERO fabricated server order number** (`DEC-12`).
  4. **Reconnect Dependency-Ordered Sync (`DEC-12`):**
     - Connectivity returns -> SQLite sync worker transitions `offline_shop` (`queued` -> `syncing`), calls `save_shop(..., p_request_key)` -> receives canonical `server_retailer_id` -> marks shop `synced`.
     - Worker rewrites `offline_order.retailer_id = server_retailer_id`, transitions `offline_order` (`queued` -> `syncing`), and calls `book_field_order(p_request, …)`.
     - **Timeout-After-Commit Branch:** If HTTP response times out after PostgreSQL already committed, retry sends the exact same `p_request` UUID (`book_field_order` / `save_shop` returns existing server record cleanly — zero duplicate shops or orders!).
     - **Conflict Branch:** If a product was deactivated or its standard price changed on server while offline, sync **NEVER silently mutates quantity or rate** (`DEC-12`). Order moves to `conflict` state; Home queue card highlights `"Review needed"` -> salesman taps `[Resolve]` -> edits draft (`draft` -> `queued`) -> syncs cleanly.
     - **Cancel Branch:** If salesman discards an unsynced draft before sync, row transitions to `cancelled` in SQLite.

---

### Journey S7 — End-of-Day Distributor-wise Summary (`day_sheet`) & WhatsApp Share (`FP-18`)
- **Goal:** Review all orders booked today grouped by distributor and share clean daily report on WhatsApp.
- **Verified Tap Count:** 2 taps from `Home` / `More`.
- **Flow:**
  1. **Tap 1:** Salesman opens **`More -> Today's Sheet`** (or taps today's summary card on `Home`). Header shows single-day `[📅 3 Dec 2026 ▾]` (`CalendarDateButton`, single-day mode, zero preset chips).
  2. Screen calls `day_sheet(p_day)` and groups today's orders by **Distributor** (`Kailas Enterprise: 5 orders · 112 bx · ₹13,440`) + no-sale visits.
  3. **Tap 2:** Tap **`[Share distributor sheet on WhatsApp]`** (`daySheet.ts` + `orderSlip.ts` in `en`/`gu`/`hi`) -> opens WhatsApp with distributor-specific day summary.

---

### Journey S8 — Attendance Calendar, Pay Statement & Language Switching (`DEC-07`, `B10`)
- **Goal:** Verify monthly attendance (exact 4 statuses), inspect verified salary/allowance/payouts, and switch language (`en`/`gu`/`hi`).
- **Verified Tap Count:** 2–3 taps from `More`.
- **Flow:**
  1. **Tap 1:** Open **`More`** tab (`SalesmanMoreScreen`) -> `My Attendance`, `My Pay & Allowances`, `Today's Sheet`, `Change Password`, `Language`, `Sign out`.
  2. **Attendance (`my_attendance_month`):** Highlights exact 4 statuses (`Present`, `Paid leave`, `Unpaid leave`, `Holiday`) + `Admin edit` badge & `override_note` on overridden days.
  3. **Pay (`my_pay()`):** Displays exact verified fields (`Monthly salary`, `Daily allowance`, `Unpaid leave deduction`, `Payouts received` [excluding cancelled payouts], `Balance payable`).
  4. **Language (`set_my_language` `[Pending Staff DB Review]`):** Choosing `ગુજરાતી` or `हिन्दी` updates UI, voice locale (`gu-IN`/`hi-IN`), and WhatsApp slips immediately. Attempting `[Sign out]` while SQLite offline queue > 0 warns salesman before logout (`DEC-12`).

---

### Journey S9 — Salesman Exceptional Negotiated Price → Distributor Operational Acceptance vs Admin-Only Approval → Blocked Delivery → Unlocked Delivery (`DEC-04`)
- **Goal:** Enforce strict separation between Distributor operational acceptance and Admin commercial price approval, bound immutably to `order_revision`.
- **Verified Tap Count:** 3 taps (Salesman) -> 1 tap (Distributor) -> 3 taps (Admin) -> 3 taps (Distributor delivery).
- **Flow:**
  1. **Salesman Requests Special Rate:** In `BookingScreen` (`Take order`), Salesman proposes `₹110/bx` (vs Retailer Selling Rate `₹120/bx`) for `24 bx Chandanwood` with note `"Competitor match"` -> `[Place order]` (`book_field_order`). Server creates `orders` (`order_revision = 1`) + pending approval row bound to `(order_id, 1, product_id, 110)` and notifies Distributor (`DEC-13`).
  2. **Distributor Operational Acceptance (`change_order_status('accept')`):** Distributor opens `OrderDetailSheet`, sees `Special rate ₹110/bx — Pending Admin approval`, and taps **`[Accept]`**. Order moves operationally to `Accepted`, **while the special rate remains `Pending Admin approval`** (`DEC-04`).
  3. **Delivery Blocked Before Admin Approval:** Distributor taps `[Deliver]` -> `DeliverOrderSheet` (and `deliver_order_lines` in PostgreSQL) **hard-blocks delivery** with `"Delivery blocked: Salesman special rate requires Admin approval"`. Distributor has zero UI or RPC ability to approve the rate.
  4. **Admin Approves Special Rate (`AdminPriceApprovalSheet`):** Admin opens `AdminOrdersScreen` filtered to `Approval pending` (or alert on `AdminHome`) -> taps order -> taps **`[Approve / Reject rate]`** -> verifies `MRP`, `Standard Distributor`, `Distributor-Specific`, `Retailer Selling Rate`, and `Requested ₹110/bx` -> taps **`[Approve ₹110/bx]`** -> **`[Confirm decisions]`** (`admin_decide_price_approval` `[Pending Staff DB Review]`). Distributor receives push/inbox notification (`DEC-13`).
  5. **Revision Invalidation Branch:** If Salesman (`edit_order`) or Distributor (`adjust_order`) modifies order lines before delivery, `order_revision` increments (`1 -> 2`) and invalidates stale unconsumed approvals on changed lines, requiring fresh Admin review.
  6. **Delivery Unlocked:** Distributor opens `OrderDetailSheet` -> taps `[Deliver]` -> `[Confirm delivery]` (`deliver_order_lines`) succeeds atomically at Approved Effective Rate `₹110/bx`.

---

## PART 3: DISTRIBUTOR JOURNEYS

### Journey D1 — Daily Home, Push Notification Deep-Link & Lifecycle Edge Cases (`DEC-13`)
- **Goal:** Receive privacy-safe push alerts for incoming orders, admin-placed stock orders, warehouse dispatches, and special-rate decisions; deep-link safely to authorized detail; and handle permission/token/logout edge cases cleanly.
- **Verified Tap Count:** 1 tap from lock screen / `Home`.
- **Flow:**
  1. **Push Received (Lock-Screen Safe):** Server `notification_outbox` delivers push via `device_push_tokens` with privacy-safe text: `"Stock dispatched — SO-202612-0014. Tap to review"` or `"New retail order received — tap to review"` (**zero phone numbers, addresses, or rupee totals on lock screen**, `DEC-13`).
  2. **Tap 1 (Deep-Link with Ownership Guard):** Distributor taps notification (or `[🔔 Inbox]` on `DistributorHomeScreen`) -> app verifies active session + `distributor_id` ownership, calls `mark_notification_read` `[Pending Staff DB Review]`, and opens target `OrderDetailSheet`.
  3. **Notification Lifecycle Branches (`DEC-13`):**
     - *OS Permission Denied:* App remains 100% functional via durable `user_notifications` in-app `[🔔 Inbox]` badge + subtle banner `"Push notifications off — check In-app Inbox"`.
     - *Invalid / Expired Token:* Provider bounce auto-deactivates stale `device_push_tokens` row on server.
     - *Failed Push Delivery:* `notification_outbox` retries with exponential backoff (never dropping events).
     - *Logout / Account Deactivation:* Signing out calls `unregister_push_token`; Admin `admin_set_account_active(false)` or `admin_revoke_user_sessions` clears tokens and outbox skips inactive profiles.

---

### Journey D2 — New Order Review → Operational Accept / Adjust / Decline / Reopen (`FP-12`, `DEC-04`)
- **Goal:** Review incoming retail orders with live stock visibility, accept operationally, adjust items, decline with reason, or reopen a declined order.
- **Verified Tap Count:** 2–4 taps from `Orders`.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Orders`** tab -> taps a `Placed` `OrderCard` (`PP-202612-0042`).
  2. `OrderDetailSheet` shows numbered items, live own-stock badge (`In stock: 40 bx` / `Short by 6 bx`), and read-only special-rate status (if any).
  3. **Branch A — Accept (1 tap):** Tap **`[Accept]`** (`change_order_status('accept')`) -> operational acceptance only (`DEC-04`).
  4. **Branch B — Adjust (3 taps):** Tap **`[Adjust]`** -> grouped `ProductBrowser` + `QuantityStepper` -> enter reason -> `[Save changes]` (`adjust_order`, increments `order_revision` and logs `order_line_changes`).
  5. **Branch C — Decline (2 taps):** Tap **`[Decline]`** -> `ConfirmDialog` requires reason -> `[Decline order]` (`change_order_status('decline', reason)`).
  6. **Branch D — Reopen (`FP-12`, 2 taps):** On a `Declined` or `Cancelled` order, tap **`[Reopen to Placed]`** -> `ConfirmDialog` requires reason -> `change_order_status('reopen', reason)`.

---

### Journey D3 — Full & Partial Delivery, Backorder, `Assorted box` Allocation & `Undo delivery`
- **Goal:** Deliver available stock against accepted orders (after any special rates are Admin-approved), allocate `Assorted box` fragrances (`OPEN-06`), retain backorders, and reverse erroneous batches atomically.
- **Verified Tap Count:** 3–5 taps from `OrderDetailSheet`.
- **Flow:**
  1. **Tap 1:** Inside `OrderDetailSheet` (`Accepted` or `Part delivered`), tap **`[Deliver]`** -> opens `DeliverOrderSheet`. (If special rate unapproved, delivery is blocked per `DEC-04`.)
  2. **Backorder & `Assorted box` Allocation:** Steppers cap at `min(remaining, my_stock)` with strict zero negative stock (`DEC-02`). For `Assorted box · Aura (12 bx)` (`OPEN-06`), tap `[Pick fragrances]` and allocate exact boxes (`4 Chandanwood + 4 Mogra + 4 Rose = 12 bx`).
  3. **Tap 3:** Sticky footer `Delivering 24 bx · ₹2,880` -> tap **`[Confirm delivery]`** (`deliver_order_lines` with `p_request` UUID). Locks distributor stock rows (`FOR UPDATE`), deducts stock, and creates delivery batch.
  4. **Undo Path:** On Delivery Batch card in `OrderDetailSheet`, tap **`[Undo delivery]`** -> `ConfirmDialog` requires reason -> `undo_order_delivery` restores exact SKU stock (unless blocked by linked payment allocations or physical returns).

---

### Journey D4 — Own Grouped Stock, `Low stock alert`, `Correct stock` & Stock History
- **Goal:** Review grouped stock, set `Low stock alert`, correct physical/damaged stock (`Add, remove or correct stock`) with zero negative stock, and view movement history.
- **Verified Tap Count:** 3–4 taps from `Stock`.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Stock`** tab -> `My Stock` segment renders grouped `ProductBrowser` (read-only effective purchase rate + on-hand boxes/mixed-unit display).
  2. **Tap 2–3 (`Low stock alert`):** Expand collection -> tap **`[Low stock alert]`** -> enter threshold -> `[Save]` (`set_reorder_level`).
  3. **Tap 2–3 (`Correct stock`):** Tap **`[Correct stock]`** -> `Add, remove or correct stock` sheet -> pick `Add` / `Remove` / `Set exact count` -> `QuantityStepper` + mandatory reason -> `[Save correction]` (`record_stock`, blocks negative balance per `DEC-02`).
  4. **History:** Tap **`[History]`** -> `CalendarDateButton` (IST, future dates disabled) + `FilterButton` (`stock_movements` / `distributor_stock_history` `[Pending Staff DB Review]`).

---

### Journey D5 — Replenishment `Submit stock order` → Partial Warehouse Dispatch → Mandatory Receipt Confirmation (`DEC-05`)
- **Goal:** Submit a replenishment order (`place_stock_order`), track partial `In transit` dispatches, and confirm physical receipt (including shortages/damage) before sellable stock increments.
- **Verified Tap Count:** 4–5 taps to order; 3 taps to confirm receipt.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Stock -> Order Stock`** (or taps `[Order stock]`).
  2. **Tap 2–3:** Uses grouped `ProductBrowser` + canonical `QuantityStepper` (`Box` / `DZ` / `Carton`) or `[🎤 Voice]` (`FP-14`) showing distributor's effective custom/standard rates.
  3. **Tap 4–5:** Tap `[Review stock order →]` -> verify numbered items & Grand Total -> tap **`[Submit stock order]`** (`place_stock_order` with `p_request`, `DEC-08`). Order appears in `Stock Orders` (`SO-202612-0015 · Submitted`).
  4. **Mandatory Receipt Confirmation (`DEC-05`):** Once Admin dispatches partially or fully from warehouse (`In transit`), Distributor receives push/inbox alert -> opens `OrderDetailSheet` -> taps **`[Confirm receipt]`** (`ConfirmReceiptSheet`) -> confirms exact received boxes per SKU (recording any transit shortage/damage discrepancy note if `received < dispatched`) -> taps **`[Confirm receipt]`** (`distributor_confirm_stock_receipt` `[Pending Staff DB Review]`). Distributor sellable stock increments atomically for confirmed received boxes only!

---

### Journey D6 — Retailer Directory (`CalendarDateButton`), Shop Detail & Registration Request
- **Goal:** Browse assigned retailers with calendar-filtered business totals (`DEC-09`), inspect full order history, and submit a `Pending approval` retailer request.
- **Verified Tap Count:** 3 taps from `Profile`.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Profile`** -> taps **`My Retailers`** (`DistributorRetailersScreen`). Utility bar includes `SearchField`, `[📅 Date ▾]` (`CalendarDateButton`, `DEC-09`), and `[Filter ▾]`.
  2. **Tap 2:** Tap any retailer (`EntityRow`) -> opens `ShopDetailSheet` (`[Call]`, `[Maps]`, Order count & Total `₹` in active range, Distributor-scoped Receivable balance, `OrderCard` history, `[View all orders →]` preserving date range & shop scope).
  3. **Register Retailer:** Tap **`[+ Add retailer]`** -> `Shop Name*`, `Area*`, `Phone (optional)` -> `[Submit request]` (`save_shop`, tagged `Pending approval`).

---

### Journey D7 — Company Payable vs Own Retailer Receivables & Payment Allocation (`DEC-09`, `DEC-14`)
- **Goal:** Track own read-only Primary payable to PrayPure separately from own Retailer receivables, and record/allocate payments from retailers.
- **Verified Tap Count:** 3–4 taps from `Profile`.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Profile`** -> **`Accounts & Credit`**.
  2. **Segmented View:**
     - **`PrayPure Account` (Read-Only Primary):** Shows Opening + Fulfilled Stock Orders − Payments/Credit Notes = Payable (`credit_days` shown per `FP-08`).
     - **`My Retailer Receivables` (Distributor Seller):** Lists assigned retailers with balances (`list_receivables_ledger` `[Pending Staff DB Review]`).
  3. **Tap 2–4 (Record & Allocate Retailer Payment):** Tap a retailer -> tap **`[+ Record retailer payment]`** -> enter Amount, Mode, IST Date, UTR/Ref, allocate against open retail orders (surplus saved as Advance) -> `[Save payment]` (`record_payment_and_allocate` `[Pending Staff DB Review]`).

---

### Journey D8 — Sales Reports (Primary vs Secondary) & Salesman Visit Calendar (`FP-25`)
- **Goal:** Review period performance without blending Primary Purchases with Secondary Sales, and inspect salesman visit days (`distributor_salesman_visit_days`).
- **Verified Tap Count:** 2–3 taps from `Profile`.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Profile`** -> **`Sales & Visit Reports`** (or **`Salesman Visit Calendar`**).
  2. **Tap 2:** Pick single day or range in `CalendarDateButton` (IST, future dates disabled, zero preset chips) -> `[Apply]`.
  3. **View:** Strictly separates `Primary Stock Purchases` vs `Secondary Retail Sales`, top collections/fragrances, and Salesman Visit Calendar/Outcomes (`distributor_salesman_visit_days` + `shop_visits`). Tap **`[Share summary on WhatsApp]`** (`en`/`gu`/`hi`).

---

### Journey D9 — Distributor Password Change (`FP-01`) & Language Switching
- **Goal:** Update password and switch app + WhatsApp slip language across English, Gujarati, and Hindi.
- **Verified Tap Count:** 2 taps from `Profile`.
- **Flow:**
  1. **Tap 1:** Open **`Profile`** -> tap **`Change Password`** (`ChangePasswordScreen`) to update password (`supabase.auth.updateUser` + `mark_password_changed()`), OR tap **`Language (EN | ગુ | हि)`**.
  2. **Tap 2:** Choose `ગુજરાતી` or `हिन्दी` (`set_my_language` `[Pending Staff DB Review]`) -> all screens, status badges, and WhatsApp slips update immediately without logout.
