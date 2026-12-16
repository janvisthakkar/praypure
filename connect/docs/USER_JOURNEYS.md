# PrayPure Connect — End-to-End User Journeys

**Governing Standards:** `AGENTS.md` (Sections A–D), `UI_UX_DESIGN_SYSTEM.md`, `requirements-traceability.md`  
**Roles Covered:** Admin (7 journeys), Salesman (8 journeys), Distributor (8 journeys) — **23 complete end-to-end journeys** with exact tap counts, screen transitions, backend RPCs, validations, and error/offline branches.

> **Schema Approval Markers:** Steps marked **`[Pending Schema Approval]`** depend on owner approval of one of the 7 tracked data gaps in `docs/requirements-traceability.md` (e.g., `orders.order_number` Gap 2, `carton_quantity` in `catalogue()` Gap 4, Credit/Payments RPCs Gap 5).

---

## PART 1: ADMIN JOURNEYS

### Journey A1 — Daily Pulse & Alert Drill-down
- **Goal:** Review today's primary & secondary sales, company stock value, and act immediately on urgent alerts.
- **Target Tap Count:** 1–2 taps from `Home`.
- **Flow:**
  1. Admin lands on **`Home`** (`AdminHomeScreen`). Header shows `"PrayPure Connect"` + `[📅 3 Dec 2026 ▾]` (`CalendarDateButton`, defaults to today IST) + Refresh icon.
  2. Screen renders **Primary Sales** (`Company sales — Stock to Distributors`) and **Secondary Sales** (`Retail sales — Salesmen to Shops` with `Booked = Delivered + Pending` parity), **Company Stock Valuation** (tappable `[Breakdown ▾]` by warehouse/collection), **Alerts strip**, and **Salesman Leaderboard**.
  3. **Tap 1 (optional info):** Tapping `(i)` next to any KPI opens a floating 10-second popover explaining exact basis (e.g., `"Retail orders exclude declined & cancelled"`). Zero card reflow.
  4. **Tap 1 (drill-down):** Admin taps **`Pending shop approvals (3)`** alert -> switches to `Manage -> Shops` pre-filtered to `Pending approval`. Or taps **`Pending stock requests (2)`** -> switches to `Stock -> Requests` pre-filtered to `Submitted`. Or taps **`Retail pending ₹42,500`** -> switches to `Orders` pre-filtered to `Placed` + `Accepted` + `Part delivered` for the active calendar range.
  5. **Tap 2:** Admin taps any card in the drilled-in list -> opens `OrderDetailSheet` or `ShopDetailSheet` directly.
- **Backend RPCs:** `admin_dashboard_v2`, `admin_stock_summary`, `admin_low_stock_alerts`, `admin_orders_page` / `admin_stock_orders_page`.
- **Error / Offline Branch:** Partial failure of one tile shows an inline `"Could not load alerts · [Retry]"` card without blanking working KPI tiles. Offline shows persistent `OfflineBanner`.

---

### Journey A2 — Company Stock Inward, Contractor Transfer, Warehouse Dispatch & Stock Count Reconciliation
- **Goal:** Record factory production inward, transfer stock to/from contractor warehouse, dispatch replenishment orders, or perform physical stock count.
- **Target Tap Count:** 4–5 taps per operation.
- **Flow:**
  1. **Tap 1:** Admin opens **`Stock`** tab -> segmented bar defaults to **`Company`** (`AdminStockScreen`).
  2. **Tap 2 (choose action):**
     - **A2a. Production Inward / Stock Adjustment:** Tap `[+ Record stock]` -> opens `AppSheet` with action picker (`Production inward` / `Add or remove stock` / `Transfer between warehouses`) + Warehouse dropdown + **`ProductBrowser`** (grouped by `product_collections`, never flat) with `QuantityStepper` (`Box` / `DZ` / `Carton`) + optional Note.
     - **A2b. Stock Count Reconciliation:** Tap `[Stock count]` -> opens `AppSheet` listing grouped collections -> expand collection -> enter physical counted boxes/DZ -> live variance badge (`+4 bx` / `-2 bx`) -> optional reason -> `[Save stock count]` (`admin_reconcile_company_stock`).
     - **A2c. Warehouse Dispatch (Stock Request):** Switch top segment to **`Requests`** -> tap a `Submitted` `OrderCard` (`SO-202612-0012`) -> `OrderDetailSheet` shows numbered items + warehouse availability -> tap `[Fulfil & dispatch]` -> `FulfilStockOrderSheet` uses `QuantityStepper` pre-filled with remaining qty -> tap `[Confirm dispatch]` (`admin_fulfil_stock_order` / `admin_fulfil_stock_order_partial`).
  3. **Validation:** Negative warehouse balance blocked unless explicitly within allowed adjustment; transfer requires distinct source != destination warehouse; dispatch quantity cannot exceed available warehouse boxes.
  4. **Undo Path:** On any fulfilled request in `OrderDetailSheet`, tap `[Undo dispatch]` -> `ConfirmDialog` requires `Reason` (>= 3 chars) -> calls `admin_reverse_stock_order_fulfilment`, atomically restoring warehouse stock and reversing distributor stock.
- **Error / Offline Branch:** Insufficient warehouse stock returns plain error `"Only 18 boxes available in Main Warehouse"` with affected fragrance highlighted; network error keeps sheet draft open for retry.

---

### Journey A3 — Distributor Stock Inspection → Direct Product Rate Edit (*Chandanwood*) → Low Stock Alert → Order on Behalf
- **Goal:** Inspect a distributor's grouped stock, edit their custom rate for *Chandanwood* directly inline, set a low stock alert, and place a replenishment order on their behalf — **all in one place** (B7).
- **Target Tap Count:** 4 taps to edit *Chandanwood* rate.
- **Flow:**
  1. **Tap 1:** Admin opens **`Stock`** tab -> switches segment to **`Distributors`**.
  2. **Tap 2:** Selects **`Kailas Enterprise`** (via searchable dropdown or tapping distributor row). Screen displays summary header (`Total boxes`, `Low stock items`, `[+ Order stock]` CTA) + **`ProductBrowser`** grouped by `product_collections` (`sort_order`).
  3. **Tap 3 (Direct Rate Edit):** Admin expands **`Aura`** collection -> sees **`Chandanwood`** row showing `Stock: 14 bx` · `MRP ₹150` · `Rate ₹120/bx (Standard)` + inline action pills `[Edit rate]` · `[Low stock alert]` · `[Add/remove stock]`. Admin taps **`[Edit rate]`**.
  4. **Tap 4:** **`DistributorRateSheet`** (`AppSheet`) opens for `Chandanwood · Aura — Kailas Enterprise`:
     - Shows `MRP: ₹150/bx`, `Standard distributor rate: ₹120/bx`, `Current rate: ₹120/bx`, editable `₹/bx` input (with live `/DZ` preview), optional note, `[Reset to standard]` (when custom exists), and collapsible **`Price history`** (`distributor_price_history`).
     - Admin enters `115`, optional note `"Monthly volume rate"`, taps **`[Save rate]`** (`admin_set_distributor_prices`).
     - Sheet closes; *Chandanwood* row immediately updates to `Custom ₹115/bx` (strictly isolated to *Kailas Enterprise*; standard rate & all other distributors untouched).
  5. **Low Stock Alert (2 taps):** Tapping `[Low stock alert]` on *Chandanwood* opens compact `AppDialog` -> enter `24` (or `2 DZ`) -> `[Save alert]` (`admin_set_distributor_reorder_level`).
  6. **Order on Behalf (3 taps):** Tapping `[+ Order stock]` in Kailas Enterprise's header opens `OrderOnBehalfSheet` with `ProductBrowser` (showing Kailas Enterprise's custom `₹115/bx` rate for *Chandanwood*!) -> add qty with `QuantityStepper` -> review total -> `[Place order]` (`admin_create_stock_order_on_behalf`). Creates request tagged `"Placed by Admin"` and notifies Kailas Enterprise.
- **Validation & Error Branch:** Negative/non-numeric rate rejected inline; rate > MRP shows non-blocking confirmation hint; network failure retains typed rate inside sheet.

---

### Journey A4 — Shop Inspection → Complete Order History → Numbered Order Detail
- **Goal:** Inspect any retailer shop, verify its profile, browse its complete order history, and open a numbered itemized order.
- **Target Tap Count:** 3 taps.
- **Flow:**
  1. **Tap 1:** Admin opens **`Manage`** tab -> taps **`Shops`** (`AdminShopsScreen`). Uses `SearchField` or `[Filter ▾]` (City / Distributor / Pending approval -> `[Apply]`).
  2. **Tap 2:** Admin taps **`Shree Ganesh General Store`** (`EntityRow` showing `Navrangpura · 14 orders · ₹52,400 ▸`). Opens **`ShopDetailSheet`** (`AppSheet`, min 24dp top clearance).
     - Shows Name, Area/City, Tappable Phone (`tel:`), GPS `[Open in Maps]`, Assigned Distributor, Verification badge (`Verified` / `Pending approval` with `[Approve shop]` CTA if pending), Summary (`14 orders · ₹52,400`), and **Recent Orders** rendered with unified `OrderCard`.
  3. **Tap 3:** Admin taps any `OrderCard` (`PP-202612-0042 · ₹4,320`) -> opens **`OrderDetailSheet`** showing numbered items (`1. Aura · Chandanwood · 2 DZ (24 bx) · ₹120/bx · ₹2,880`), Subtotal, Discount, Grand Total, Delivered vs Remaining amounts, Delivery Batches, and `[Share WhatsApp]`.
  4. **Alternative Tap 3:** Tapping **`[View all orders →]`** inside `ShopDetailSheet` closes the sheet and navigates to `Orders` tab pre-filtered to `shop = Shree Ganesh General Store` with a clearable header scope pill.
- **Backend RPCs:** `admin_shops_page`, `admin_shop_detail`, `admin_orders_page`, `admin_order_detail`, `admin_approve_shop`.
- **Error Branch:** Shop with 0 orders displays `"No orders yet"` cleanly (never empty gap or `0` dangling dot).

---

### Journey A5 — Add Distributor & Add Shop (Safe-Area Form)
- **Goal:** Onboard a new distributor or verified shop cleanly on small Android phones without top-clipping or keyboard overlap.
- **Target Tap Count:** 3–4 taps.
- **Flow:**
  1. **Add Distributor:** `Manage -> Distributors` (or `Stock -> Distributors`) -> tap **`[+ Add distributor]`** -> opens **`AppSheet`** (`maxHeight: windowHeight - insets.top - 24`, drag handle, sticky header, `KeyboardAvoidingView`, sticky `[Cancel] [Save]` footer).
     - Fields: Distributor Name*, Owner/Contact Name, 10-digit Mobile*, City* (searchable picker), Areas served, Warehouse/Notes.
     - Tap `[Save]` -> `admin_create_distributor` -> success banner + new distributor appears immediately in list.
  2. **Add Shop:** `Manage -> Shops` -> tap **`[+ Add shop]`** -> opens **`AppSheet`**.
     - Fields: Shop Name*, Area/City*, Distributor*, Owner Phone (optional for salesman, validated 10 digits if entered), Address/Landmark.
     - **Duplicate Check:** If an active shop with similar name in the same area exists, displays non-blocking inline warning `"Similar shop exists: Shree Ganesh Store (Navrangpura)"` before creating.
     - Tap `[Save]` -> `admin_create_shop` -> verified shop created immediately.
- **Validation & Error Branch:** Missing required fields scroll to first error and highlight in `colour.error` with plain hint (`"Enter a 10-digit mobile number"`). Hardware Back prompts `"Discard unsaved changes?"` if form is dirty.

---

### Journey A6 — Team Salesman Detail → Attendance Admin Edit, Payroll Allowance & Payout Edit/Cancel
- **Goal:** Audit a salesman's daily field activity, fix a missed attendance check-in, inspect salary/allowance breakdown, and edit or cancel an erroneous payout.
- **Target Tap Count:** 3–4 taps.
- **Flow:**
  1. **Tap 1:** Admin opens **`Team`** tab (`AdminTeamScreen`). Top utility bar has `[📅 1–3 Dec 2026 ▾]` (`CalendarDateButton`), `SearchField`, and `[Filter ▾]` (Salesman / Attendance status).
  2. **Tap 2:** Admin taps **`Ketanbhai Patel`** (`EntityRow`: `Present · 6 orders · ₹18,400 · Payable ₹14,250 ▸`) -> opens **`SalesmanDetailSheet`** (`AppSheet`) with clean internal tabs: **`Overview`** | **`Attendance`** | **`Orders & Visits`** | **`Pay & Payouts`**.
  3. **Attendance Admin Edit (`Attendance` tab):** Tap a day row -> tap **`[Admin edit]`** -> `AppDialog` lets Admin select status (`Present` / `Half day` / `Absent` / `Leave`) + mandatory `Reason` (`"Phone battery died before check-in"`) -> `[Save]` (`admin_set_attendance`). Record displays **`Admin edit`** badge + reason; salesman cannot overwrite it.
  4. **Pay & Payouts (`Pay & Payouts` tab):** Displays itemized monthly calculation (`Base salary` + `Daily allowance` + `Travel / Petrol` + `Commission` − `Paid` = `Balance payable`), plus chronological payout history.
     - **Record Payout:** Tap `[+ Record payout]` -> enter Amount (`number-pad`), Method (`Cash` / `UPI` / `Bank`), Note -> `[Save]` (`admin_record_payout`).
     - **Edit Payout:** Tap `[Edit]` on a payout row -> `AppDialog` updates amount/note + required reason (`admin_edit_payout`).
     - **Cancel Payout:** Tap `[Cancel payout]` -> `ConfirmDialog` requires reason -> marks payout `Cancelled` with strikethrough and restores `Balance payable` (`admin_cancel_payout`).
- **Validation:** Rejects payout <= 0 or non-numeric; prevents editing an already-cancelled payout.

---

### Journey A7 — Manage Catalogue, Pricing, Schemes, Cities/Areas, Accounts & Audit Log
- **Goal:** Administer PrayPure master data from the clean `Manage` hub.
- **Target Tap Count:** 2 taps to any sub-screen.
- **Flow:**
  1. **Tap 1:** Admin opens **`Manage`** tab -> grouped directory cards:
     - **Network:** `Distributors` · `Shops` · `Cities & Areas`
     - **Products & Rates:** `Product Catalogue` · `Standard Pricing` · `Schemes & Offers`
     - **System:** `User Accounts & Roles` · `Activity & Audit Log` · `Settings & Language (EN / ગુ / हि)`
  2. **Tap 2 (examples):**
     - **`Product Catalogue`:** Uses grouped **`ProductBrowser`** (`product_collections` by `sort_order`). Admin adds/reorders collections, edits fragrance MRP, base trade rate, `carton_quantity`, or active toggle.
     - **`Schemes & Offers`:** Create/toggle free-goods schemes (e.g., `"Buy 12 boxes Aura, get 1 box Free"`) via `AppSheet`.
     - **`User Accounts & Roles`:** Create/deactivate Salesman, Distributor, or Admin accounts; reset password via safe-area `AppSheet`.
     - **`Activity & Audit Log`:** Uses `CalendarDateButton` + `FilterButton` (Actor / Action type) + 25/page pagination to inspect rate changes, attendance edits, payout cancellations, and stock reconciliations.

---

## PART 2: SALESMAN JOURNEYS

### Journey S1 — Morning Start (Attendance + Today's Distributor + GPS Consent)
- **Goal:** Mark morning attendance and choose today's active distributor in under 15 seconds.
- **Target Tap Count:** 3 taps.
- **Flow:**
  1. Salesman opens app -> lands on **`Home`** (`SalesmanHomeScreen`).
  2. **Tap 1 (Attendance):** Banner at top prompts `"Mark today's attendance"` -> tap **`[Mark Present]`** (or `[Half day]` / `[On leave]`).
     - *GPS Check:* Requests foreground location once (with clear explanation `"Used only to record field start location"`). If denied or GPS weak, allows proceeding with `"Location unavailable"` flag without blocking work.
     - *Admin-edit lock check:* If Admin already edited today's attendance, banner shows locked badge **`Present (Admin edit)`** and disables self-overwrite.
  3. **Tap 2–3 (Today's Distributor):** Tap distributor selector card (`"Working with: Choose distributor ▾"`) -> `AppSheet` lists assigned distributors -> tap **`Kailas Enterprise`** -> `Home` immediately updates with today's booked total, visit count, pending sync badge (if any), and primary **`[+ Book order]`** CTA.
- **Backend RPCs:** `mark_attendance`, `my_today_summary`, `my_distributors`.
- **Offline Branch:** If offline during check-in, queues attendance locally with IST timestamp and syncs on reconnect.

---

### Journey S2 — Fast Order Booking (Grouped Catalogue + Qty/Unit + Free Scheme + Negotiated Price + WhatsApp Slip)
- **Goal:** Book a multi-item shop order rapidly with one hand on a small Android phone and share the order slip on WhatsApp.
- **Target Tap Count:** 6–8 taps end-to-end.
- **Flow:**
  1. **Tap 1:** From `Home` (or `Shops -> ShopDetailSheet`), tap **`[+ Book order]`** -> opens **`BookingScreen`** (full-screen workflow, `BottomNav` hidden).
  2. **Tap 2 (Select Shop):** If not launched from a shop, tap Shop selector -> searchable `AppSheet` (shows recent shops first + `[+ Quick add shop]`) -> pick **`Shree Ganesh General Store`**.
  3. **Tap 3–5 (Add Products via Grouped `ProductBrowser`):**
     - Expand **`Aura`** collection -> on **`Chandanwood`**, tap `+` twice or type `2` and toggle unit to **`DZ`** (`2 DZ = 24 bx`; `Carton` also selectable where `carton_quantity > 0` **`[Pending Schema Approval Gap 4]`**).
     - Expand **`Dhoop`** collection -> add `12 Box` of **`Gugal`**.
     - *Automatic Free Scheme:* When Aura reaches `24 bx`, scheme engine automatically displays inline **`+ 2 bx Free (Aura scheme)`** badge (or salesman taps `[+ Add free qty]` where permitted).
     - *Negotiated Price Request (optional):* Tap price chip `₹120/bx` -> `AppDialog` lets salesman propose `₹115/bx` with short note -> row tags **`Rate requested: ₹115`** (highlighted for Distributor/Admin approval).
  4. **Tap 6 (Review Cart):** Sticky bottom cart bar (`2 items · 36 bx + 2 free · ₹4,200`) -> tap **`[Review order →]`** -> `OrderReviewSheet` shows numbered items, Subtotal, Discount, Grand Total, optional Order Note, and **`[Place order]`** CTA.
  5. **Tap 7 (Submit):** Taps **`[Place order]`** -> sends idempotent `request_key` to `create_order` RPC -> displays instant confirmation sheet with Order Reference (`PP-202612-0042` **`[Pending Schema Approval Gap 2]`**).
  6. **Tap 8 (WhatsApp Slip):** Taps **`[Share on WhatsApp]`** (quick language toggle `EN | ગુ | हि`, defaults to salesman's active language) -> opens WhatsApp pre-filled with formatted numbered slip (`orderSlip.ts`).
- **Validations & Error / Offline Branch:**
  - Blocks submit if cart empty or shop missing.
  - **Offline / Timeout:** Never loses cart! Automatically saves order with its `request_key` to `SecureStore` (`offlineDraft.ts`), displays `"Saved offline · Will sync automatically when internet returns"`, and still allows WhatsApp slip preview.

---

### Journey S3 — Repeat Previous Order
- **Goal:** Re-book a shop's regular basket in 3 taps instead of re-selecting 8 fragrances.
- **Target Tap Count:** 3 taps.
- **Flow:**
  1. **Tap 1:** Salesman opens **`Orders`** tab (or `Shops -> Shree Ganesh General Store -> Recent Orders`) and taps a previous `OrderCard` -> opens **`OrderDetailSheet`**.
  2. **Tap 2:** Taps **`[Repeat order]`** in sticky footer.
  3. **Tap 3:** **`BookingScreen`** opens pre-populated with that shop, distributor, and exact previous items refreshed to **current active prices & schemes** (if any product was deactivated, shows non-blocking banner `"1 discontinued item skipped"`). Salesman adjusts any quantity with `QuantityStepper` -> `[Review order →]` -> `[Place order]`.

---

### Journey S4 — Voice Input with Confirmation
- **Goal:** Dictate an order rapidly in English, Gujarati, or Hindi and verify parsed lines before adding to cart.
- **Target Tap Count:** 3 taps.
- **Flow:**
  1. **Tap 1:** Inside **`BookingScreen`**, salesman taps **`[🎤 Voice]`** (`VoiceOrderButton`, defaults to active language: `en-IN` / `gu-IN` / `hi-IN`, switchable inline).
  2. **Speak:** Says *"Chandanwood do dozen, Rose ek box"* -> live transcript appears in `VoiceConfirmSheet`.
  3. **Tap 2 (Confirm / Fix):** Sheet displays matched structured rows (`1. Aura · Chandanwood · 2 DZ (24 bx)` · `2. Aura · Rose · 1 Box`) with inline `QuantityStepper` and `[Remove]` for any misheard item. Unmatched words appear highlighted as `"Could not match: …"` so nothing is silently dropped.
  4. **Tap 3:** Salesman taps **`[Add to cart]`** -> items merge into active cart and matched collections auto-expand.
- **Error / Offline Branch:** If microphone permission denied, shows plain guidance `"Allow microphone access in Phone Settings to use voice"` with `[Type instead]`. Never auto-submits an order directly from voice without explicit confirmation.

---

### Journey S5 — Quick Add Shop (No Mandatory Phone) & Visit Logging Without Sale
- **Goal:** Register a newly visited shop on the spot in < 15 seconds (even if the shopkeeper doesn't share a phone number) or log a "no order" visit.
- **Target Tap Count:** 3–4 taps.
- **Flow:**
  1. **Quick Add Shop:** From **`Shops`** tab (or inside `BookingScreen` shop picker), tap **`[+ Add shop]`** -> opens **`AppSheet`**.
     - Fields: `Shop Name*`, `Area / Market*`, `Distributor` (auto-filled from today's distributor), `Phone` (**optional** — validated only if entered), `GPS Pin` (auto-captured with `[Skip GPS]` option).
     - Tap **`[Save shop]`** (`create_provisional_shop`) -> creates shop tagged **`Pending approval`**; salesman can immediately book an order for it.
  2. **Log Visit Without Sale:** Tap a shop on **`Shops`** -> in `ShopDetailSheet`, tap **`[Log visit (No order)]`** -> `AppSheet` with quick single-tap reason options (`Shop closed`, `Stock sufficient`, `Owner unavailable`, `Will order later`, `Other`) + optional short note -> tap **`[Save visit]`** (`log_visit`).
- **Offline Branch:** Visit log / provisional shop shows clear offline prompt; never crashes when GPS times out.

---

### Journey S6 — Offline Order Queue & Auto/Manual Sync
- **Goal:** Guarantee zero lost orders in poor rural/market network coverage and zero duplicate orders on retry.
- **Flow:**
  1. While offline (or on 15s network timeout), salesman taps `[Place order]` in `BookingScreen`.
  2. App writes complete payload + deterministic UUID **`request_key`** to `SecureStore` (`offlineDraft.ts`) and returns to `Home` with amber card: **`1 offline order waiting to sync · Shree Ganesh General Store · ₹4,200 · [Sync now]`**.
  3. **Auto Sync:** When network reconnects (detected via connectivity listener / app foreground), app automatically replays queued orders sequentially using `request_key` idempotency (`create_order` returns existing order if already committed).
  4. **Manual Sync:** Tapping `[Sync now]` retries immediately with spinner. On success, card transitions to `"Synced ✓ · PP-202612-0042"` and order appears in `Orders`.
  5. **Conflict Branch:** If a product became inactive or price changed materially, card pauses with plain message `"Review needed before sync"` + `[Open draft]` so salesman can edit and resubmit.

---

### Journey S7 — End-of-Day Distributor-wise Summary & WhatsApp Share
- **Goal:** Review all orders booked today grouped by distributor and share clean daily report on WhatsApp.
- **Target Tap Count:** 2 taps.
- **Flow:**
  1. **Tap 1:** Salesman opens **`More`** -> **`Today's Sheet`** (or taps today's summary card on `Home`). Header shows single-day `[📅 3 Dec 2026 ▾]` (`CalendarDateButton`, single-day mode only — zero preset chips).
  2. Screen groups today's orders by **Distributor** (`Kailas Enterprise: 5 orders · 112 bx · ₹13,440`, `Shreeji Traders: 2 orders · 36 bx · ₹4,320`) + Visits logged without sale.
  3. **Tap 2:** Tap **`[Share distributor sheet on WhatsApp]`** next to *Kailas Enterprise* (or `[Share full day summary]`) -> opens WhatsApp with formatted text in active language (`en` / `gu` / `hi`).

---

### Journey S8 — Attendance Calendar, Allowance/Pay Statement & Language Switching
- **Goal:** Verify attendance history, check monthly salary/allowance earnings, and switch app + WhatsApp language.
- **Target Tap Count:** 2–3 taps.
- **Flow:**
  1. **Tap 1:** Open **`More`** tab -> shows quick cards: **`My Attendance`**, **`My Pay & Allowances`**, **`Today's Sheet`**, **`Language (English / ગુજરાતી / हिन्दी)`**, and **`Sign Out`**.
  2. **Attendance Calendar:** Tap `My Attendance` -> monthly calendar highlights `Present` (green), `Half day` (amber), `Absent` (red), and **`Admin edit`** badge with Admin's note on any overridden day.
  3. **Pay & Allowances:** Tap `My Pay & Allowances` -> month switcher displays `Days worked`, `Base earned`, `Daily allowance`, `Travel allowance`, `Payouts received` (excluding cancelled payouts), and `Balance payable`.
  4. **Language Switch (1 tap):** Tap `Language` -> choose **`ગુજરાતી`** or **`हिन्दी`** -> updates `profiles.language` + local cache -> entire UI, status badges, voice locale (`gu-IN` / `hi-IN`), and WhatsApp slips update immediately without logout.

---

## PART 3: DISTRIBUTOR JOURNEYS

### Journey D1 — Daily Home & Notification Inbox
- **Goal:** See incoming retail orders, stock health, Admin-placed replenishment notices, and pending actions immediately on login.
- **Target Tap Count:** 1 tap to any priority queue.
- **Flow:**
  1. Distributor lands on **`Home`** (`DistributorHomeScreen`).
  2. Top **Action Alerts** list:
     - `4 new retail orders waiting review` -> taps through to `Orders` filtered to `Placed`.
     - `1 replenishment order placed by Admin (SO-202612-0014)` -> taps through to `Stock -> My Requests`.
     - `3 products below low stock alert` -> taps through to `Stock -> Low stock only`.
  3. **Financial KPIs (`FinancialSummary`):** Today's / Selected Calendar Range `Retail Booked · Delivered · Pending`, `My Stock Value`, and `Company Payable / Retailer Receivable` *(with credit tiles gated on Gap 5 approval)*.
  4. **Quick Actions:** `[Review orders]` · `[Order stock from PrayPure]` · `[My retailers]`.

---

### Journey D2 — New Order Review → Accept / Adjust / Decline
- **Goal:** Review a salesman-booked retail order, accept as-is, adjust quantities/rates with audit trail, or decline with a mandatory reason.
- **Target Tap Count:** 3–4 taps.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Orders`** tab -> taps a `Placed` `OrderCard` (`PP-202612-0042 · Shree Ganesh General Store · ₹4,320`).
  2. **`OrderDetailSheet`** displays numbered items, highlights any salesman-requested negotiated price (`Requested ₹115/bx vs Std ₹120/bx`), and shows live own-stock badge per line (`In stock: 40 bx` or `Short by 6 bx`).
  3. **Branch A — Accept (1 tap):** Tap **`[Accept order]`** (`distributor_accept_order`) -> status becomes `Accepted`; sticky primary CTA switches to **`[Deliver]`**.
  4. **Branch B — Adjust (3 taps):** Tap **`[Adjust items]`** -> opens `EditOrderScreen` / `AdjustOrderSheet` using grouped `ProductBrowser` + `QuantityStepper` + optional rate approval -> enter adjustment reason -> `[Save changes]` (`distributor_adjust_order`, logs `order_line_changes` + notifies salesman).
  5. **Branch C — Decline (2 taps):** Tap **`[Decline]`** -> `ConfirmDialog` requires `Reason` (`"Shop credit limit overdue"`) -> `[Decline order]` (`distributor_decline_order`).

---

### Journey D3 — Full & Partial Delivery with Stock Shortage / Backorder & Mixed-Fragrance (`Assorted box`) Allocation
- **Goal:** Dispatch full or partial boxes against an accepted order, handle stock shortages cleanly as backorders, allocate exact fragrances for `Assorted box` lines, and reverse mistaken batches if needed.
- **Target Tap Count:** 4–5 taps.
- **Flow:**
  1. **Tap 1:** Inside `OrderDetailSheet` for an `Accepted` or `Part delivered` order, tap **`[Deliver]`** -> opens **`DeliverOrderSheet`** (`AppSheet`, safe-area protected).
  2. **Stock & Line Checklist:** Each remaining line shows `Ordered`, `Already delivered`, `Remaining`, `My stock`, and a **`QuantityStepper`** (`Box` / `DZ` / `Carton`) capped at `min(remaining, my_stock)`.
     - **Stock Shortage / Backorder:** If *Chandanwood* needs `24 bx` and distributor only has `12 bx`, stepper pre-fills `12 bx` and displays clear amber hint **`"12 bx will stay pending (backorder)"`**.
     - **Mixed-Fragrance (`Assorted box`) Allocation:** If a line is `Assorted box · Aura (12 bx)`, tapping **`[Pick fragrances]`** expands Aura's fragrances with `QuantityStepper`s and live counter `Allocated: 12 / 12 bx` (cannot confirm until allocated sum matches delivered assorted boxes, deducting exact fragrance SKUs from distributor stock!).
  3. **Tap 3:** Optional delivery note -> sticky footer shows `Delivering 24 bx · ₹2,880` -> tap **`[Confirm delivery]`** (`deliver_order_items`).
  4. **Result:** Stock deducts atomically; order transitions to `Part delivered` (if remaining > 0) or `Delivered` (if remaining == 0); `OrderDetailSheet` immediately displays the new Delivery Batch card with `Delivered ₹2,880 · Remaining ₹1,440`.
  5. **Undo Batch (if mistake):** Tap **`[Undo batch]`** inside Delivery Batch card -> `ConfirmDialog` requires `Reason` -> calls `reverse_delivery_batch`, restoring exact distributor SKU stock and recalculating order status.
- **Error Branch:** Concurrent delivery race returns `"Remaining quantity changed — refreshed latest balances"` and reloads sheet safely.

---

### Journey D4 — Own Grouped Stock Review, Correction & History
- **Goal:** Check stock by collection, set personal low-stock alerts, correct damaged/physical counts, and review stock movement history.
- **Target Tap Count:** 3 taps.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Stock`** tab -> segment defaults to **`My Stock`**. Renders **`ProductBrowser`** grouped by `product_collections` (never flat), showing each fragrance's available boxes/DZ, distributor's purchase rate, and low-stock badge where `qty <= alert_level`.
  2. **Tap 2 (Stock Correction):** Tap `[Add/remove stock]` on any fragrance -> opens `AppSheet` labeled **`Add, remove or correct stock`** (plain language B8) -> select `Add stock` / `Remove stock` / `Set exact count` -> enter qty with `QuantityStepper` + mandatory reason (`"2 boxes water damaged"`) -> `[Save]` (`distributor_adjust_stock`).
  3. **Tap 2 (Low Stock Alert):** Tap `[Low stock alert]` -> `AppDialog` sets threshold (`distributor_set_reorder_level`).
  4. **Stock History:** Switch segment to **`History`** -> uses `CalendarDateButton` + `FilterButton` (Movement type: Delivery / Replenishment / Correction / Undo) + 25/page pagination (`distributor_stock_history`).

---

### Journey D5 — Replenishment Order → Dispatch & Receipt Confirmation
- **Goal:** Order fresh stock from PrayPure head office using the grouped catalogue and confirm receipt once dispatched.
- **Target Tap Count:** 4–5 taps.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Stock`** tab -> switches to **`Order Stock`** (or taps `[+ Order stock]` CTA).
  2. **Tap 2–3:** Uses grouped **`ProductBrowser`** with `QuantityStepper` (`Box` / `DZ` / `Carton`) showing distributor's **effective rates** (including any custom rate like `₹115/bx` for *Chandanwood*!). Low-stock items show subtle `"Low · 8 bx left"` helper badge.
  3. **Tap 4:** Sticky cart bar -> `[Review request →]` -> verify numbered items & Grand Total -> optional dispatch note -> **`[Submit order]`** (`distributor_create_stock_order`).
  4. **Tracking & Receipt (`My Requests` segment):** Displays unified `OrderCard` (`SO-202612-0015 · Submitted`). Once Admin dispatches, card shows `Dispatched / Fulfilled` with batch details; if two-step receipt confirmation is active, distributor taps **`[Confirm receipt]`** to finalize stock credit into `My Stock`.

---

### Journey D6 — Retailer Directory, Shop Detail & Retailer Registration Request
- **Goal:** Browse all shops assigned to this distributor, inspect any shop's order history, and request registration of a new retailer.
- **Target Tap Count:** 3 taps.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Profile`** tab -> taps **`My Retailers`** (`DistributorRetailersScreen`). Uses `SearchField` + `[Filter ▾]` (Area / Approval status).
  2. **Tap 2:** Taps any shop (`EntityRow`) -> opens **`ShopDetailSheet`** showing contact info (`[Call]`, `[Maps]`), order count & total value, and unified `OrderCard` history (tapping any order opens `OrderDetailSheet`).
  3. **Register New Retailer:** Taps **`[+ Add retailer]`** -> opens safe-area `AppSheet` -> Shop Name*, Area*, Phone (optional), Address -> `[Submit]` -> creates shop (`Pending approval` for Admin review).

---

### Journey D7 — Company & Retailer Credit Statements + Payment Recording `[Pending Schema Approval Gap 5]`
- **Goal:** Track money owed to PrayPure (Company Credit) and money receivable from retailers (Retailer Credit), and log payments received.
- **Target Tap Count:** 3–4 taps.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Profile`** tab -> taps **`Accounts & Credit`** (or taps credit KPI on `Home`).
  2. **Segmented View:**
     - **`PrayPure Account` (Primary Credit):** Shows Opening Balance + Fulfilled Stock Orders − Payments Made = **`Total Payable`** (with overdue highlight), filtered by `CalendarDateButton`, plus chronological ledger entries.
     - **`Retailer Credit` (Secondary Credit):** Lists shops with non-zero receivable balances (`EntityRow`: Shop name · Overdue badge · Receivable `₹`).
  3. **Tap 2–3 (Record Retailer Payment):** Tap a shop -> view statement -> tap **`[+ Record payment]`** -> `AppSheet` with Amount (`decimal-pad`), Mode (`Cash` / `UPI` / `Cheque` / `Bank`), Date (IST), Reference/Note -> `[Save payment]`. Statement balance updates immediately and supports WhatsApp payment receipt sharing.
- **Dependency Note:** Read-only opening balances exist in `credit_openings`, while interactive payment ledger RPCs & statement RPCs await owner approval of **Gap 5** in `docs/requirements-traceability.md`.

---

### Journey D8 — Sales Reports & Salesman Visit Summaries
- **Goal:** Review sales performance across any calendar date or custom range and inspect daily visits logged by assigned salesmen.
- **Target Tap Count:** 3 taps.
- **Flow:**
  1. **Tap 1:** Distributor opens **`Profile`** tab -> taps **`Sales & Visit Reports`** (or opens **`Orders`** tab for order-level breakdown).
  2. **Tap 2 (Pick Date Range):** Taps `[📅 1–3 Dec 2026 ▾]` (`CalendarDateButton`) -> picks single day or custom range in `CalendarRangeModal` -> taps `[Apply]` (zero preset chip rows).
  3. **View:** Displays `Primary Purchases vs Secondary Sales`, top fragrances sold (grouped by collection), salesman-wise orders & visit conversion (`14 shops visited · 9 orders · 5 no-order visits`), and **`[Share summary on WhatsApp]`**.
  4. **Tap 3 (Drill-down):** Tapping any salesman row expands their visit log (`Shop · Time · Outcome/Reason`) or jumps to `Orders` filtered to that salesman & date range.
