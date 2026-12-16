# PrayPure Connect — UI/UX Design System Specification (`UI_UX_DESIGN_SYSTEM.md`)

**Governing Standards:** `docs/AGENTS.md`, `docs/DESIGN_DECISION_LOG.md`, `docs/FEATURE_PRESERVATION_MATRIX.md`, `docs/RPC_CONTRACT_MAPPING.md`  
**Target Platform:** Expo / React Native (`com.praypure.connect`) — optimized first for inexpensive, small-screen Android phones (`360dp` width, one-handed thumb reach, variable 3G/4G networks) with responsive tablet/desktop web adaptation (`>= 900px`).  
**Brand Palette (Preserved from `src/format.ts`):**
- `brand`: `#563b32` (PrayPure warm brown — primary actions, active states)
- `ink`: `#38251e` (primary text, `>= 10:1` contrast on paper/background)
- `muted`: `#695248` (secondary text, `>= 5.8:1` contrast on paper)
- `background`: `#faf5e9` (warm parchment canvas)
- `paper`: `#fffcf6` (elevated card/sheet surface)
- `accent`: `#f5d392` (warm gold highlight, secondary button fill)
- `third`: `#efdfc5` (subtle neutral pill/number container)
- `outline`: `#c7ae95` (input/button borders) · `line`: `#e4d6c1` (dividers)
- Semantic tones (always paired with icon + text): `success` `#1b6e3c` / `#e7f5ec`, `warning` `#9a5b00` / `#fef3db`, `error` `#9a2a23` / `#fdeceb`, `info` `#1f4f82` / `#e8f1fb`.

---

## Global Non-Negotiable UI Constraints (Enforced Across All 21 Components)

1. **Strict `>= 44dp` Touch Target Floor (`DEC-03`):** Every interactive element (buttons, filter triggers, calendar triggers, calendar day cells, segmented tabs, stepper buttons, close `✕`, `(i)` info icons, checkboxes, `⋯` overflow menus, notification bell, list cards) MUST have a minimum effective touch area of **`44×44dp`** (primary CTAs **`>= 48dp`** tall). Compact visuals MUST supply `hitSlop` reaching `>= 44×44dp`. **Zero `40dp` or smaller touch targets exist anywhere in this design system.**
2. **Strict Zero-Negative-Stock Validation (`DEC-02`):** Every stock-deducting UI control (retail delivery, warehouse dispatch, transfer, stock correction, stock count) caps or rejects deductions exceeding available `on_hand` boxes and relies on atomic row-locked PostgreSQL validation. No negative-stock exception UI exists.
3. **Exactly 4 Admin Stock Segments (`DEC-01`):** `AdminStockScreen` renders strictly **`Company Stock`** | **`Contractor Stock`** | **`Distributor Stock`** | **`Stock Orders`** (each segment tab `>= 44dp` height).
4. **Canonical CTA & Plain Business Terminology (`DEC-08`):** Use exact labels everywhere: **`Take order`**, **`Place order`**, **`Submit stock order`**, **`Order for distributor`**, **`Low stock alert`**, **`Correct stock`** / **`Add, remove or correct stock`**, **`Stock count`**, **`Pending approval`**, **`Assorted box`**, **`DZ`**, **`Admin edit`**, **`Cancel payout`**, **`Undo delivery`**, **`Undo dispatch`**.
5. **Verified Attendance & Payroll Schema Lock (`DEC-07`):** Attendance UI renders ONLY the 4 verified DB statuses (`present` with `market_visit` + Sunday/weekly-off `ConfirmDialog` `FP-11`, `paid_leave`, `unpaid_leave`, `holiday`). Payroll UI renders ONLY verified `employees` compensation fields (`monthly_salary`, `daily_allowance`, `allowance_basis`, `monthly_target`, `work_start`, `work_end`, `weekly_holiday`, `unpaid_leave_deduct`) and the 5 verified `employee_payments` categories (`salary`, `allowance`, `advance`, `expense`, `bonus`). Zero unapproved `half_day`, `absent`, `commission`, or `travel / petrol` fields.

---

## Reusable Component System (All 21 Mandatory Components)

Every component below specifies **Anatomy**, **State & Behavior**, **Keyboard / Touch / Edge Cases**, **Error / Loading / Offline**, **Accessibility**, and **Mobile vs Desktop Adaptation**.

---

### 1. App Header (`AppHeader`)
- **Anatomy:** Left optional `BackButton` (`44×44dp`) -> Title (`20sp`, Bold, `numberOfLines={1}`) + optional single-line Subtitle (`13sp`, muted, e.g., IST date or active entity scope) -> Right slot (optional `NotificationsBell` `44×44dp` + max 1 Primary CTA button `>= 44dp` tall OR 1 Refresh icon `44×44dp`).
- **Behavior & States:**
  - Respects `insets.top` (never overlaps Android status bar or camera cutout).
  - Height: `56dp` compact single-row (`64dp` with subtitle).
  - **Drill-Down Context Preservation (`DEC-09`):** When a screen is opened via drill-down (e.g., `Home -> Distributor Detail -> Orders` or `Shops -> Shree Ganesh Store -> Orders`), displays a clearable scope pill (`Shree Ganesh Store · 1–3 Dec · ✕`, touch target `>= 44dp` via `hitSlop`) preserving both active **date range** and **entity scope**.
- **Keyboard / Touch / Edge Cases:** Truncates long shop/distributor names with tail ellipsis so right CTA never wraps or clips on `360dp` screens. Hardware back on Android invokes `onBack` identically to tapping `←`.
- **Accessibility:** Title carries `accessibilityRole="header"`; Back button carries `accessibilityLabel={t('common.back')}`.
- **Mobile vs Desktop:** Full-width sticky top bar on mobile; on desktop (`>= 900px`) aligns cleanly to the right of `DesktopNav` with `24px` horizontal padding.

---

### 2. Bottom Navigation (`BottomNav`)
- **Anatomy:** Fixed bottom tab bar anchored above `insets.bottom` (`height: 60dp + insets.bottom`), white/paper surface, top `1dp` border (`colour.line`). Each tab item has a `22dp` Lucide icon + `11sp` bold label + optional numeric badge dot (`<= 99+`).
- **Role Configurations (Strictly Scoped — Zero Tab Explosion per `DEC-14`):**
  - **Admin (5 tabs):** `Home` | `Stock` (`Company Stock`, `Contractor Stock`, `Distributor Stock`, `Stock Orders`) | `Orders` | `Network` (`Distributors`, `Shops`, `Cities & Areas`) | `Manage` (includes `Team`, `Catalog`, `Finance & Credit`, `Suppliers & Purchases`, `Settings`)
  - **Distributor (4 tabs):** `Home` | `Orders` | `Stock` | `Profile`
  - **Salesman (5 tabs):** `Home` | `Shops` | `Orders` | `Products` | `More`
- **Behavior & States:**
  - Active tab uses `colour.brand` icon + bold label + top indicator pill (`3dp × 28dp`).
  - Tapping the already-active tab scrolls its primary list smoothly to top (or resets sub-screen back to tab root after confirmation if dirty).
  - Automatically hidden when software keyboard is open on Android (`windowSoftInputMode="adjustResize"`) or when a full-screen workflow (`BookingScreen`, `EditOrderScreen`) is active.
- **Touch / Accessibility:** Minimum touch target `64dp × 56dp` per tab; `accessibilityRole="tab"`, `accessibilityState={{ selected }}`.
- **Mobile vs Desktop:** Shown at viewport width `< 900px`; hidden at `>= 900px` in favor of `DesktopNav`.

---

### 3. Desktop Navigation (`DesktopNav`)
- **Anatomy:** Left vertical sidebar rail (`228px` expanded on `>= 1100px`; `72px` icon+tooltip rail on `900–1099px`) showing PrayPure Connect brand header, active user name + role pill, exact same role tabs as `BottomNav`, active language toggle (`EN | ગુ | हि`), and Sign Out at bottom.
- **Behavior & States:**
  - Mirrors `BottomNav` routes 1-to-1 (same single app, zero divergent web routes — `AGENTS.md` A2).
  - Every nav item `>= 44px` tall, keyboard focusable (`Tab` / `Enter` / `Space`) with visible focus ring.
- **Responsive Content Shell:** Content area caps readable form widths at `720px` and expands dashboards/lists cleanly into 2-column grids (`>= 1024px`) while preserving mobile cards underneath.

---

### 4. Search Field (`SearchField`)
- **Anatomy:** Single-row input (`height: 44dp`, `borderRadius: 10dp`, `colour.white` fill, `1dp colour.outline` border) containing leading search icon (`18dp`), `TextInput`, and trailing `✕` clear button (**`44×44dp` hit area**) shown only when `value.length > 0`.
- **Behavior & States:**
  - **Debounce:** `300ms` debounced query callback for server RPCs; instant clear when tapping `✕` (cancels pending debounce).
  - **Keyboard submit:** `returnKeyType="search"`; tapping Search immediately fires query and dismisses keyboard.
  - **Focus state:** Border shifts to `2dp colour.brand`.
- **Edge Cases & Empty State:** Trims leading/trailing whitespace before querying; when `query` yields 0 results, list displays `"No matches for '<query>'"` + `[Clear search]` quiet button (`>= 44dp` tall).
- **Accessibility:** `accessibilityRole="search"`, descriptive `accessibilityLabel`.

---

### 5. Filter Dropdown (`FilterButton` + `MultiFilterSheet` — B1)
- **Rule:** Replaces **every** horizontal pill row, status chip bar, and duplicate `"All"` button across the entire app.
- **Trigger (`FilterButton`):**
  - Compact **`minHeight: 44dp`** button (`minWidth: 88dp`, `paddingHorizontal: 12dp`, `borderRadius: 10dp`) sitting on the utility row beside `SearchField` / `CalendarDateButton`.
  - Inactive (`activeCount === 0`): outline style `[Filter ▾]`.
  - Active (`activeCount > 0`): filled `colour.brand` style `[Filter · 2 ▾]`.
- **Sheet (`MultiFilterSheet`, built on `AppSheet`):**
  - Renders grouped filter categories (e.g., **Order Status**, **Price Approval**, **Distributor**, **Salesman**, **City**, **Audit Flags**).
  - **Multi-select checkboxes:** Every option row is `>= 48dp` tall with leading checkbox (`[ ]` / `[✓]`), plain-language label, and optional count.
  - **Zero `"All"` buttons:** Leaving all checkboxes in a group unchecked means "All" (visually hinted as `"All (default)"` in section header when 0 checked).
  - **Long lists (`> 8` items, e.g., Distributors/Cities/Shops):** Inline `SearchField` filters that section locally without closing the sheet.
  - **Deferred Apply (Mandatory B1):** Toggling checkboxes mutates **local draft state ONLY**. Closing via backdrop/`✕` discards uncommitted edits. Network fetch fires **ONLY when the user taps `[Apply]`** (`Apply (N)` when filters are active, `Apply` when cleared).
  - **Sticky Footer:** `[Reset]` (`>= 48dp` height) + `[Apply (N)]` (`>= 48dp` primary CTA).
- **Optional Active Summary Strip:** When `activeCount > 0`, displays ONE single-line muted strip beneath the toolbar (`Filtered: Pending approval, Kailas Enterprise · Clear`, where `Clear` has `hitSlop` to `>= 44×44dp`).

---

### 6. Calendar Date / Range Picker (`CalendarDateButton` + `CalendarRangeModal` — `DEC-06`)
- **Rule:** **Strictly calendar-only — ZERO preset chip rows** (`Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`, `Last month`, `This year`) anywhere in PrayPure Connect.
- **Trigger (`CalendarDateButton`):**
  - Compact **`minHeight: 44dp`** pill/button (`borderRadius: 10dp`, `paddingHorizontal: 12dp`) showing calendar icon + active date text + `▾`:
    - Single day: `3 Dec 2026 ▾`
    - Date range: `1–3 Dec 2026 ▾` (or `28 Nov – 3 Dec 2026 ▾`)
    - Unbounded (when allowed): `All dates ▾`
- **Two Explicit Modes via `allowFutureDates` Prop (`DEC-06`):**
  - **Historical / Operational Mode (`allowFutureDates: false`, default):** Used on Home KPIs, Orders, Stock Orders, Stock History, Distributors Directory, Shops Directory, Attendance, Day Sheet, GPS Trails, Credit Ledgers, and Audit Logs. Disables future dates (`> kolkataDay()` in `Asia/Kolkata`, `opacity: 0.35`, non-tappable) and disables next-month `▶` past the current IST month.
  - **Forward-Looking Configuration Mode (`allowFutureDates: true`):** Used on Scheme validity start/end dates, planned salesman assignments, future-effective distributor rates / payroll effective dates, and distributor credit due dates. Enables future days & future month navigation while remaining **strictly calendar-only (zero preset chips)**.
- **Modal (`CalendarRangeModal`, built on `AppDialog` / `AppSheet`):**
  - **Header:** Mode switch `[Single day | Date range]` (`>= 44dp` height; hidden on strictly single-day screens like `Today's Sheet` or `Locations`).
  - **Month Navigator:** `[◀]` (`44×44dp`) `December 2026` `[▶]` (`44×44dp`).
  - **Calendar Grid (`CalendarGrid` upgraded):**
    - Anchored strictly to **`Asia/Kolkata` (IST)**.
    - *Single day mode:* Tap any valid day -> highlights solid `colour.brand` circle.
    - *Date range mode:* 1st tap sets `start`; 2nd tap sets `end` (auto-swaps if before `start`, highlights solid start/end caps + `colour.accent` connecting span); 3rd tap resets to a new `start`. Explicit preview line above footer: `From: 1 Dec 2026 → To: 3 Dec 2026`.
  - **Sticky Footer:** `[Today]` (`>= 44dp`, jumps selection to `kolkataDay()`), optional `[All dates]` (`>= 44dp`, only where unbounded queries are permitted), and `[Apply]` (`>= 48dp` primary CTA committing selection and triggering a single query).
- **Context Propagation (`DEC-09`):** Both Distributors & Shops directories expose `CalendarDateButton`; drilling down (`Home -> Entity Detail -> Order History`) propagates the exact selected `{ from, to, dateBasis }` into the destination screen's `CalendarDateButton`.
- **Accessibility:** Every day cell **`>= 44×44dp`** effective touch target with spoken date (`"3 December 2026, selected"`).

---

### 7. Expandable Grouped Product Catalogue (`ProductBrowser` — `DEC-10`, `FP-14`, `FP-15`)
- **Scope:** Mandatory across **ALL 11 product flows** (Salesman booking, Repeat & edit order, Distributor stock, Distributor replenishment, Retail delivery, Admin warehouse `Company Stock` & `Contractor Stock`, Admin stock adjustment, Admin ordering on behalf of distributors, Distributor-specific pricing, Catalogue management, Stock transfers & production receipts).
- **Anatomy:**
  - Optional top `SearchField` + optional **`VoiceOrderButton`** (`>= 44×44dp`, preserved across Salesman Booking, Admin Stock Adjustment/On-Behalf, and Distributor Stock/Replenishment per `FP-14`, always opening `VoiceConfirmSheet` before committing).
  - **Collection Group Card (`product_collections` ordered strictly by `sort_order`):**
    - Header (`minHeight: 56dp`): Optional authentic owner-supplied PrayPure collection thumbnail (`44×44dp`, ONLY when real asset exists — never AI-faked packaging) + Collection Name (`16sp` bold) + plain subtitle (`6 fragrances · 2 selected` or `240 bx · 1 low`) + chevron `▸` / `▾`.
    - Expanded Body: Indented fragrance rows (`products`), plus optional **`Assorted box`** row (never `Mix`) where mix ordering is enabled.
- **Simplified Distributor Stock & Pricing Row (`DEC-10` — MANDATORY):**
  - Inside `Admin -> Stock -> Distributor Stock` and `Distributor Detail -> Stock & Rates`, **DO NOT render 3+ inline action buttons on a fragrance row**. Each expanded fragrance row renders **ONLY**:
    1. **Fragrance name** (plus compact `Low` badge when `on_hand <= reorder_level`)
    2. **Current stock** (`14 bx`)
    3. **Effective applicable rate** (`₹115/bx · Custom` or `₹120/bx · Std`)
    4. **Direct inline `[Edit rate]` button** (`minHeight: 44dp`, opens `DistributorRateSheet` preserving Distributor + Product context)
    5. **Compact `[⋯]` overflow menu button** (`44×44dp`, opens a clean 3-item `AppSheet` action list):
       - **`Low stock alert`** (opens reorder-level sheet)
       - **`Correct stock`** (opens single-product `Add, remove or correct stock` sheet)
       - **`Stock history`** (opens filtered `admin_distributor_stock_history` sheet for this distributor + product)
  - **Screen-Level Bulk Actions Preserved (`FP-15`):** **`Bulk stock correction`** (`admin_record_distributor_stock_batch`) and **`Stock count`** live cleanly in the Distributor Stock screen header/action bar (`>= 44dp` touch height) so individual fragrance rows remain scannable on `360dp` phones.
- **Behavior & States:**
  - All collection groups start collapsed by default (auto-expanding only when `search` or `VoiceOrderButton` matches) — **41 products are NEVER rendered as a flat ungrouped list**.
  - Sanitization: Any product with empty/null/`"undefined"` name is filtered out via `safeText()`.
- **Offline / Error:** Reads cached catalogue from local `expo-sqlite` when offline (`DEC-12`); displays `ListError` with `[Try again]` (`48dp`) on initial fetch failure.

---

### 8. Canonical Integer-Box Quantity Stepper (`QuantityStepper` — `DEC-11`)
- **Anatomy:** Single compact horizontal control (`minHeight: 44dp`, `borderRadius: 10dp`, `1dp colour.outline`):
  `[ − ]  |  [ Editable Qty ]  |  [ + ]  |  [ Box ▾ ]`
  Optional quick-pick chip (`+6 bx` / `+12 bx`) when `products.quick_quantity > 0` is configured (`>= 44dp` touch target via `hitSlop`).
- **Configured Units (`allowed_units`, `carton_quantity`, `quick_quantity`):**
  - **`Box` (`factor = 1`):** Always available.
  - **`DZ` (`factor = 12`):** Always labeled **`DZ`** in English UI (never `Dozen`), available when enabled in product/collection `allowed_units`.
  - **`Carton` (`factor = products.carton_quantity`):** Shown **ONLY** when `products.carton_quantity > 0` is configured on that product. **NEVER show `Carton` when `carton_quantity` is null or `0`.**
- **Canonical Integer-Box Rules (ZERO Silent Rounding — `DEC-11`):**
  1. **Canonical State:** Stored and transmitted state is ALWAYS an **exact non-negative integer in `boxes` (`boxes: integer >= 0`)**.
  2. **Lossless Unit Switching:** Switching display units (`Box` ↔ `DZ` ↔ `Carton`) **NEVER mutates `boxes` and NEVER rounds** fractional dozens or cartons back into `boxes`.
  3. **Mixed-Unit Display:** Whenever `boxes % unitFactor !== 0`, render the exact mixed remainder clearly without losing boxes:
     - `18 boxes` in `DZ` displays **`1 DZ + 6 bx`**
     - `30 boxes` in `Carton` (`carton_quantity = 24`) displays **`1 Carton + 6 bx`**
  4. **Exact Integer-Box Input Validation:** Direct typing in `DZ` or `Carton` mode checks whether `input * unitFactor` is an **exact integer** (within floating-point epsilon `1e-9`). Exact representable fractions (e.g., `1.5 DZ = 18 bx`) are accepted; non-integer-box decimals (e.g., `1.3 DZ = 15.6 bx`) are **rejected** with inline validation `"Enter a whole number of boxes (or exact representable DZ/Carton)"` — **NEVER silently rounded**.
  5. **Strict Stock Cap (`DEC-02`):** In stock-deducting flows (delivery, dispatch, transfer, removal), `+` and direct input enforce `0 <= boxes <= available_boxes` with inline `"Only X bx available"` feedback (zero negative-stock exception).
- **Mandatory 10-Case Unit Conversion Edge Matrix:**

| # | Scenario | Initial `boxes` | Configured `carton_quantity` | User Action | Resulting Canonical `boxes` | Displayed Label / Feedback |
|---|---|---|---|---|---|---|
| 1 | Exact `Box` -> `DZ` | `24` | `null` | Switch unit to `DZ` | `24` (unchanged) | `2 DZ` |
| 2 | Non-multiple `Box` -> `DZ` | `18` | `null` | Switch unit to `DZ` | `18` (unchanged — NO rounding) | `1 DZ + 6 bx` |
| 3 | Mixed `DZ` -> `Box` round-trip | `18` | `null` | Switch `DZ` -> `Box` | `18` (lossless) | `18 bx` |
| 4 | Non-multiple `Box` -> `Carton` | `30` | `24` | Switch unit to `Carton` | `30` (unchanged — NO rounding) | `1 Carton + 6 bx` |
| 5 | Exact representable decimal input in `DZ` | `0` | `24` | Type `1.5` in `DZ` mode | `18` (`1.5 × 12 = 18` exact) | `1 DZ + 6 bx` (accepted) |
| 6 | Non-integer-box decimal input in `DZ` | `12` | `24` | Type `1.3` in `DZ` mode | `12` (rejected — unchanged) | Inline error: `"1.3 DZ = 15.6 bx. Enter a whole number of boxes."` |
| 7 | `Carton` unavailable when unconfigured | `12` | `null` | Open unit selector | `12` | Unit selector offers ONLY `Box`, `DZ` (no `Carton`) |
| 8 | Stepper `+` from mixed `DZ` state | `18` (`1 DZ + 6 bx`) | `24` | Tap `+` in `DZ` mode | `30` (`18 + 12`) | `2 DZ + 6 bx` |
| 9 | Stepper `−` clamping at zero | `6` (`0 DZ + 6 bx`) | `24` | Tap `−` in `DZ` mode | `0` (clamped at `0`, never `< 0`) | `0` |
| 10 | Stock-gated cap (`DEC-02`) | `10` (stock `14 bx`) | `24` | Tap `+` in `DZ` mode (`+12` -> `22 > 14`) | `10` (blocked — or cap only on explicit `Deliver max (14 bx)`) | Inline error: `"Only 14 bx available"` |

- **Touch Targets (`DEC-03`):** `−` button `44×44dp`, input `>= 52×44dp`, `+` button `44×44dp`, unit picker `>= 56×44dp`.

---

### 9. Commercial Pricing Display Standard (`ProductPriceLine` — `DEC-04`)
- **All 6 Distinct Commercial Rates (Never Conflated):**

| # | Rate Name | Canonical Source | Where Displayed | Editable By |
|---|---|---|---|---|
| 1 | **MRP** | `product_collections.mrp` | Reference tag on Catalogue, Rate Sheet, Valuation | Admin (Catalogue) |
| 2 | **Standard Distributor Rate** | `product_collections.distributor_price` | Admin Catalogue, `DistributorRateSheet` reference, Distributor Replenishment default | Admin (Catalogue) |
| 3 | **Distributor-Specific Rate** | `distributor_product_prices.unit_price` | Admin `Distributor Stock`, `DistributorRateSheet`, Distributor Replenishment (`Custom` badge) | Admin (`DistributorRateSheet`) |
| 4 | **Retailer Selling Rate** | `product_collections.retailer_price` | Salesman Booking, Repeat/Edit Order, Distributor/Admin Retail Orders | Admin (Catalogue) |
| 5 | **Requested Special Rate** | Order line exception + typed approval record | Salesman Booking, `OrderCard` / `OrderDetailSheet` (`Pending Admin approval` amber badge) | Salesman (proposes) |
| 6 | **Approved Effective Rate** | Locked `order_lines.unit_price` after Admin approval | `OrderDetailSheet`, `DeliverOrderSheet` (`Approved rate` green badge) | Admin (approves/rejects) |

- **Explicit Zero-Price Classification Tags (`DEC-04`):**
  - **NEVER display or accept `₹0/bx` as a normal distributor purchase rate.**
  - Any `₹0` line MUST display an explicit semantic tag: **`[Approved scheme · ₹0]`**, **`[Free quantity · ₹0]`**, or **`[Authorized exception · ₹0]`** (requiring Admin approval + reason).
- **Admin-Only Commercial Approval vs Distributor Acceptance Separation (`DEC-04`):**
  - On any retail order containing a `Requested Special Rate`, display TWO distinct badges when applicable: operational order status (`Placed` / `Accepted` by Distributor) AND commercial price status (**`Price approval pending (Admin)`** / **`Special rate approved`** / **`Special rate rejected`**).
  - `DeliverOrderSheet` disables confirmation with a clear banner whenever an order has an unapproved special rate: `"Delivery blocked until Admin approves the requested special rate."`
  - Editing any line on an order displays a revision notice (`"Editing this line requires fresh Admin price approval"` — bound to `(order_id, order_revision, product_id, proposed_price)`).

---

### 10. Inline Distributor Rate Editor (`DistributorRateSheet` — `DEC-04`, `DEC-10`)
- **Trigger:** Tapping direct inline `[Edit rate]` (`>= 44dp` tall) on any fragrance row (e.g., *Chandanwood*) under `Admin -> Stock -> Distributor Stock` or `Distributor Detail -> Stock & Rates`.
- **Anatomy (built on `AppSheet` — preserves Distributor + Product context inline):**
  1. **Context Header:** `Chandanwood · Aura` | Subtitle: `Kailas Enterprise (Custom rate)`
  2. **Reference Strip (read-only):** `MRP: ₹150/bx` · `Standard distributor rate: ₹120/bx` · `Current effective rate: ₹115/bx`
  3. **Editable Rate Field:** `Rate for Kailas Enterprise (₹ per box)` with `decimal-pad` keyboard, live preview per `DZ` (`₹1,380/DZ`) and per `Carton` (when `carton_quantity > 0`), plus optional `Reason / Note` input.
  4. **Reset Action:** `[Reset to standard rate (₹120/bx)]` quiet button (`>= 44dp` tall, shown only when custom override exists; confirms via `ConfirmDialog`).
  5. **Historical Immutability Notice:** Compact helper text: `"Applies to future stock orders only. Past orders stay unchanged."`
  6. **Inline Price History (`admin_distributor_price_history`):** Compact collapsible list of recent changes for *this distributor + this product* (`Date · Old → New · Changed by · Note`).
  7. **Sticky Footer:** `[Cancel]` (`>= 48dp`) + `[Save rate]` (`>= 48dp`, calls `admin_set_distributor_prices`).
- **Validation & Edge Cases (`DEC-04`):** **Strictly rejects `<= 0` (including `₹0`)** and non-numeric input (`"Distributor purchase rate must be greater than ₹0. Use Approved scheme or Free quantity for zero-price goods."`); warns (non-blocking) if rate > MRP.

---

### 11. Order Card (`OrderCard` — B6 / `DEC-04` / `DEC-05` / `DEC-12`)
- **Rule:** Single unified list card across Admin Orders, Shop Detail, Distributor Detail, Salesman Detail, Distributor Orders, Salesman Orders, and Stock Orders.
- **Anatomy:**
```text
┌────────────────────────────────────────────────────────┐
│ Shree Ganesh General Store           [● Part delivered]│  <- Line 1: Shop/Dist + StatusBadge
│ PP-202612-0042 · 3 Dec, 2:15 PM   [Price approval req] │  <- Line 2: Ref + IST Date + Optional Approval/Sync Badge
│ Kailas Enterprise · Navrangpura · Ketanbhai            │  <- Line 3: Distributor · Area · Salesman
│ 4 items · 36 bx                                ₹4,320  │  <- Line 4: Summary + Prominent Grand Total
│ Delivered ₹2,400 · Remaining ₹1,920                    │  <- Line 5 (only when partial)
└────────────────────────────────────────────────────────┘
```
- **Variants & Behavior:**
  - Entire card is tappable (`minHeight: 88dp`, pressed opacity `0.85`) -> opens `OrderDetailSheet`.
  - **Replenishment Stock Order Variant:** Distributor name on Line 1, `SO-202612-0012` on Line 2, optional `"Placed by Admin"` pill and dispatch/receipt state (`In transit` / `Part received` / `Received`) on Line 1/3, Grand Total on Line 4.
  - **Offline Draft Variant (`DEC-12`):** Displays local queue badge (`Queued` / `Syncing` / `Failed` / `Conflict`) and **`Draft · Not yet synced`** instead of a server order number (zero fabricated server IDs).
  - Zero stray separators (`.filter(Boolean).join(' · ')`).

---

### 12. Itemized Order Detail (`OrderDetailSheet` — B6 / `DEC-04` / `DEC-05` / `DEC-08`)
- **Anatomy (built on `AppSheet` — never a clipped raw modal):**
  1. **Header:** Shop / Distributor Name + Order Reference (`PP-202612-0042` / `SO-202612-0012`, or `Draft · Not yet synced`) + `StatusBadge` + close `✕` (`44×44dp`).
  2. **Commercial Approval Banner (when special rate pending/rejected, `DEC-04`):** Displays standard vs proposed special rate, revision number (`Rev 1`), and — for **Admin ONLY** — inline `[Approve special rate]` / `[Reject special rate]` buttons (`>= 44dp`). For Distributors, clearly states `"Awaiting Admin price approval — delivery blocked until approved"`.
  3. **Meta Card:** IST Date/Time, Distributor, Salesman, Area, tappable `[Call shop]` (`>= 44dp`), tappable `[Maps]` (`>= 44dp`), order notes / status reason.
  4. **Numbered Itemized Table (`ITEMS`):**
     - Each row numbered (`1.`, `2.`, …): **Collection · Fragrance** (or `Assorted box · Collection`), **Quantity & Unit** (using DEC-11 mixed-unit formatting, e.g., `1 DZ + 6 bx (18 bx)`), **Rate** (distinguishing Retailer Rate / Approved Special Rate / explicit zero-price tag `Approved scheme` / `Free quantity` / `Authorized exception`), **Line Total** (`₹`), and per-line **Delivery / Dispatch progress** (`Delivered 12/24 bx`).
     - **Totals Footer:** `Subtotal`, `Discount` (if > 0), bold **`GRAND TOTAL`**, plus explicit **`Delivered: ₹X · Remaining: ₹Y`** bar whenever partially fulfilled.
  5. **Delivery / Dispatch & Receipt Batches (when `batches.length > 0`):** Batch date, source warehouse / actor, delivered/dispatched items (with SKU-level assorted allocations when enabled), receipt confirmation status (`In transit`, `Received`, `Shortage noted`), and authorized **`[Undo delivery]`** / **`[Undo dispatch]`** button (`>= 44dp`, opens `ConfirmDialog` requiring reason).
  6. **Order History (Collapsible, `FP-19`):** Chronological `order_status_history` + `order_line_changes` + price approval decisions.
  7. **Sticky Action Footer (Role-Scoped, Canonical Labels `DEC-08`):**
     - *Primary CTA (`>= 48dp`, 1 obvious action):* `[Deliver]` (Distributor/Admin on open approved retail order), `[Dispatch stock]` (Admin on stock order), `[Confirm receipt]` (Distributor on `In transit` stock dispatch — `DEC-05`), `[Repeat order]` (Salesman on delivered order — `FP-16`).
     - *Secondary Actions (`>= 44dp`):* `[Accept]` (operational only), `[Edit]` / `[Adjust]`, `[Reopen]` (`FP-12`), `[Decline]` / `[Cancel]`, `[Share WhatsApp (EN / ગુ / हि)]` (`FP-18`).

---

### 13. Customer / Entity List Row (`EntityRow` — B7 & B9)
- **Rule:** Standardized tappable list card for **Shops**, **Distributors**, and **Salesmen** — guarantees clean 3-line hierarchy and **zero stray dots or empty labels**.
- **Anatomy:**
  - **Line 1:** Entity Name (`16sp` bold) + Right-aligned Primary Metric (`₹52,400` or Status Badge `[Pending approval]`).
  - **Line 2:** Clean dot-joined metadata (`Navrangpura, Ahmedabad · 98XXXXXX01` or `Distributor: Kailas Enterprise`).
  - **Line 3:** Order Count & Value (`14 orders · ₹52,400` — or plain `"No orders yet"` when count is `0`) + trailing chevron `▸`.
- **Behavior:** Tapping anywhere on the row (`minHeight: 76dp`) opens `ShopDetailSheet`, `DistributorDetailSheet`, or `SalesmanDetailSheet` preserving the active calendar date range (`DEC-09`). Secondary destructive actions (`Deactivate`) live inside the Detail Sheet, NOT cluttered as tiny buttons on every list row.

---

### 14. Commercial Metric Card Standard (`FinancialSummary` — `DEC-09`)
- **Mandatory 4-Part Disclosure Rule:** Every monetary KPI card MUST clearly disclose (inline or via floating 10s `(i)` `InfoIcon` with `44×44dp` touch area):
  1. **Date Range:** Active IST period (e.g., `1–3 Dec 2026`)
  2. **Business Scope:** `All`, specific Distributor, specific Shop, or specific Salesman
  3. **Metric Definition:** Exact commercial classification + date basis (`Booked-Date Cohort` vs `Delivery-Event-Date`) + exclusions (`Excl. cancelled & declined`)
  4. **Drill-Down Target:** Explicit destination when tapped (e.g., `Tap to view 18 orders →`)
- **Strict Separation of Commercial Metrics (`DEC-09` — NEVER Sum Primary + Secondary):**
  - **Primary Sales** (`Company -> Distributor` confirmed stock dispatches)
  - **Secondary Sales** (`Distributor -> Retailer` retail orders where `distributor_id IS NOT NULL`)
  - **Direct Company Sales** (`Company -> Retailer` direct orders — shown separately, never attributed to a distributor)
  - **Salesman Booking** (retail orders collected by a salesman — explicitly labeled `"Booking activity — not company revenue"`)
  - **Collections** (actual monetary payments received — never conflated with delivered sales)
  - **Outstanding Credit** (posted receivables minus valid settled allocations & approved credit notes, with overdue highlight)
- **Booked-Date vs Delivery-Date Parity:** Toggle or label clearly distinguishes **Booked-Date Cohort** (`orders = pending + delivered` via `private.retail_order_metrics`) from **Delivery-Event-Date** (physical boxes/rupees delivered during the selected range).
- **Tap-Through Rule:** Every KPI card (`minHeight: 88dp`) opens the matching pre-filtered Orders / Stock Orders / Credit screen **preserving the active date range and entity scope**.
- **Mobile vs Desktop:** 2-column compact pair on mobile (`360dp`); 3–4 column dashboard row on desktop (`>= 1024px`).

---

### 15. Status Presentation (`StatusBadge` — `DEC-04`, `DEC-05`, `DEC-07`, `DEC-08`)
- **Rule:** Never rely on color alone — every status badge combines **semantic tinted background + high-contrast text + leading micro-icon/dot** AND uses **plain business wording**:

| Domain & DB Status | Canonical Plain Label | Icon | Visual Tone |
|---|---|---|---|
| Retail order `pending` | `Placed` | Clock / Dot | Info (`#1f4f82` / `#e8f1fb`) |
| Retail order `approved` | `Accepted` | Check | Brand (`#563b32` / `#efdfc5`) |
| Retail order `partially_delivered` | `Part delivered` | Half-circle | Amber Warning (`#9a5b00` / `#fef3db`) |
| Retail order `delivered` | `Delivered` | Check-circle | Green Success (`#1b6e3c` / `#e7f5ec`) |
| Retail order `declined` / `cancelled` | `Declined` / `Cancelled` | X-circle | Red Error (`#9a2a23` / `#fdeceb`) |
| Price approval `pending` / `approved` / `rejected` | `Price approval req` / `Rate approved` / `Rate rejected` | Shield / Check / X | Amber / Green / Red |
| Stock order `submitted` / `received` | `Submitted` / `Received` | Package | Info / Brand |
| Stock dispatch `in_transit` / `partially_received` / `received` / `disputed` | `In transit` / `Part received` / `Receipt confirmed` / `Shortage noted` | Truck / Half-box / Check / Alert | Info / Amber / Green / Red |
| Shop `provisional = true` / `false` | `Pending approval` / `Verified` | Alert-dot / Shield-check | Amber / Green |
| Attendance (exact 4 DB values, `DEC-07`) | `Present` / `Paid leave` / `Unpaid leave` / `Holiday` | Check / Calendar / Minus / Sun | Green / Info / Amber / Brand |

---

### 16. Confirmation Dialog (`AppDialog` & `ConfirmDialog` — B8 / `DEC-03`)
- **Anatomy:** Centered dialog over `rgba(28, 22, 18, 0.50)` backdrop, respecting `paddingTop: insets.top + 20` and `paddingBottom: Math.max(insets.bottom, 20)`. If body scrolls, `ScrollView` MUST use `contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}` so the card NEVER pins under the status bar.
- **Button Placement (Consistent Everywhere — `>= 48dp` tall):**
  - Left: `[Cancel]` (quiet neutral).
  - Right: Primary `[Confirm / Save]` (`colour.brand`) OR Destructive `[Cancel order / Undo delivery / Undo dispatch / Cancel payout / Deactivate]` (`colour.error` fill, white text).
- **Mandatory Reason Rule:** Reversals (`Undo delivery`, `Undo dispatch`), cancellations (`Cancel order`, `Decline order`, `Cancel payout`), attendance `Admin edit`, and audited emergency overrides require a non-empty `Reason` text field (`Confirm` disabled until trimmed length >= 3; `KeyboardAvoidingView` keeps input and buttons visible above keyboard).

---

### 17. Bottom Sheet & Full-Screen Form (`AppSheet` & Dedicated Form Threshold — B8 / `DEC-03`)
- **When to use `AppSheet`:** All filters, entity detail sheets, Add/Edit Distributor, Add/Edit Shop, `DistributorRateSheet`, Low Stock Alert, Correct Stock, Record Payout, `OrderDetailSheet`, `DeliverOrderSheet`, `ConfirmReceiptSheet`, `NotificationsSheet`, `VoiceConfirmSheet`.
  - Anchored to bottom (`justifyContent: 'flex-end'`), `maxHeight: windowHeight - insets.top - 24` (**guaranteed minimum `24dp` top clearance below status bar/notch**).
  - Top **drag handle** (`36×4dp`, centered, `colour.outline`).
  - **Sticky Header:** Bold title + optional subtitle + **`44×44dp`** close `✕`.
  - **Scrollable Body:** `KeyboardAvoidingView` (`behavior="padding"` on iOS; dynamic `useKeyboardHeight()` bottom padding on Android) + `keyboardShouldPersistTaps="handled"`.
  - **Sticky Footer:** Anchored above `Math.max(insets.bottom, 14)` with consistent `[Cancel]` (left, `>= 48dp`) + `[Save / Primary CTA]` (right, `>= 48dp`).
- **When to use Dedicated Full-Screen Form:** Multi-step catalogue workflows (`BookingScreen`, `EditOrderScreen`) where the full viewport is needed for product browsing + sticky bottom cart bar. Must still render inside root `SafeAreaView` with `AppHeader` + sticky bottom bar (`>= 48dp` CTA).
- **Desktop Adaptation (`>= 900px`):** `AppSheet` renders as a centered modal card (`maxWidth: 560px`, `maxHeight: 85vh`) or right-hand slide-over drawer (`480px` wide) for detail views.

---

### 18. Loading, Empty, Error & SQLite Offline States (`StateView`, `OfflineBanner`, `OfflineSyncBadge` — `DEC-12`)
- **Initial Loading:** Subtle skeleton placeholders or centered spinner + plain label (`"Loading orders…"`). Never flash `"No orders found"` while `loading === true`.
- **Empty State:** Plain friendly explanation + contextual recovery CTA (`>= 48dp` tall):
  - Unfiltered empty: `"No orders yet."` (+ **`[Take order]`** for Salesman per `DEC-08`).
  - Filtered empty: `"No orders match these filters."` + `[Clear filters]`.
- **Error State:** Plain-language error message (`errorMessage(err, fallback)` — never raw PostgreSQL stack traces) + `[Try again]` (`>= 48dp` tall).
- **Transactional SQLite Offline Architecture (`expo-sqlite`, `DEC-12`):**
  - Operational offline queues (new provisional shops, retail orders, shop visits, daily attendance, draft amendments) and cached read snapshots live in **account-scoped local SQLite (`expo-sqlite`)** — **NEVER in `expo-secure-store`** (`expo-secure-store` holds ONLY credentials, Supabase auth tokens, and Admin PIN).
  - Logout warns explicitly if any `account_user_id` rows remain unsynced.
  - Persistent amber top `OfflineBanner` when offline: `"Offline mode · Saved items stay on this phone and sync automatically when online"`.
- **Mandatory 7-State Offline Queue Badges (`OfflineSyncBadge`):**

| Queue State | Badge Label | Icon | Visual Tone | User Action / Behavior |
|---|---|---|---|---|
| `draft` | `Draft` | Edit-pencil | Neutral (`#695248` / `#efdfc5`) | Editable locally; not queued for upload yet |
| `queued` | `Queued to sync` | Clock-upload | Info (`#1f4f82` / `#e8f1fb`) | Waiting for connectivity / parent shop dependency |
| `syncing` | `Syncing…` | Spinner | Info (`#1f4f82` / `#e8f1fb`) | Actively uploading in topological order (`shop -> order`) |
| `synced` | `Synced` | Check-circle | Green (`#1b6e3c` / `#e7f5ec`) | Confirmed by server with canonical server ID/order ref |
| `failed` | `Sync failed` | Alert-triangle | Amber (`#9a5b00` / `#fef3db`) | Transient/network error; `[Retry sync]` (`>= 44dp`) uses same `request_key` |
| `conflict` | `Needs review` | Alert-octagon | Red (`#9a2a23` / `#fdeceb`) | Server price/stock/shop diverged — **ZERO silent mutation**; opens conflict review sheet |
| `cancelled` | `Cancelled locally` | X-circle | Muted (`#695248` / `#efdfc5`) | User discarded local unsynced entry before upload |

- **Offline WhatsApp Slip Banner Spec (`DEC-12`):**
  - When sharing a WhatsApp slip for any non-`synced` order, the formatted slip text AND preview banner MUST open with an unmistakable top watermark:
    `⚠️ DRAFT · NOT YET SYNCED TO SERVER`
  - **ZERO fabricated server order numbers** (display `Ref: Draft (not yet synced)` — never invent `PP-YYYYMM-NNNN` locally).
  - Offline orders NEVER show `Accepted` or `Deliver` actions until `status === 'synced'`.

---

### 19. Pagination (`PagedListFooter`)
- **Rule:** Standard **25 rows per page** across `AdminOrdersScreen`, `AdminStockOrdersScreen`, `DistributorOrdersScreen`, `OrdersScreen`, `AdminShopsScreen`, `NotificationsSheet`, and Stock History.
- **Top Count Indicator:** Always displays `"Showing 25 of 86 shops"` (or `"Showing 18 of 18 orders"`).
- **Auto-Load + Manual Fallback:** Triggers next page load automatically at `80%` scroll depth (guarded by `loadingMoreRef` + `Set` deduplication by `id`), AND displays an explicit `[Load more (25 remaining)]` button (`>= 48dp` tall) in case scroll events fail on older Android WebViews/phones.
- **End-of-List State:** Subtle muted divider `"All 86 shops loaded"`.

---

### 20. Shared Language (`en`, `gu`, `hi`), Typography, Spacing & Touch-Target System (B10 / `DEC-03`)
- **Shared Translation Resource (`src/i18n/`):**
  - `src/i18n/en.ts` (English), `src/i18n/gu.ts` (Gujarati — ગુજરાતી), `src/i18n/hi.ts` (Hindi — हिन्दी) + `I18nProvider` & `useT()` hook.
  - Language preference persisted to existing `public.profiles.language` via `set_my_language(p_language)` (and cached locally in SQLite app preferences so Sign-In and offline screens open in the user's chosen language).
  - Switching language immediately updates: (1) all UI labels & canonical DEC-08 business terms, (2) default `VoiceOrderButton` locale (`en-IN` / `gu-IN` / `hi-IN`), and (3) default WhatsApp slip / day-sheet language (`orderSlip.ts` supports all 3: `en`, `gu`, `hi`).
  - *Script Legibility Invariant:* `lineHeight` scaled `+2sp` for Devanagari & Gujarati ascenders/descenders so zero clipping occurs.
- **Typography Scale (Android-safe, respects system font scaling up to `1.3×`):**
  - Screen Title: `20sp / 26lh`, Bold (`800`)
  - Section / Card Title: `16sp / 22lh`, Bold (`700–800`)
  - Body / Primary Value: `15sp / 21lh`, Regular/Semibold
  - Secondary Meta: `13sp / 18lh`, Regular (`colour.muted`)
  - Micro Badge / Tab Label: `11–12sp / 16lh`, Bold (`700`)
  - KPI Hero Number: `22–24sp / 28lh`, ExtraBold (`800`, `fontVariant: ['tabular-nums']`)
- **Spacing Grid:** `4 / 8 / 12 / 16 / 20 / 24dp` (`12dp` screen horizontal padding on `<= 380dp` phones, `16dp` on wider phones; `10–12dp` gap between cards).
- **Strict Touch Target Floor (`DEC-03`):** **Every interactive element MUST be `>= 44×44dp`** (primary buttons `>= 48dp` tall; compact icons use `hitSlop` reaching `>= 44×44dp`).
- **Keyboard Discipline:** `phone-pad` for mobile numbers, `number-pad` / `decimal-pad` for boxes/rates/rupees, `email-address` for admin login, `returnKeyType="next"` / `"done"` chaining across form inputs.

---

### 21. Durable Notification Inbox & Push Deep-Link System (`NotificationsBell` + `NotificationsSheet` — `DEC-13`)
- **Header Trigger (`NotificationsBell`):**
  - `44×44dp` bell icon button in `AppHeader` (Admin, Distributor, Salesman) with unread count badge (`1–99+`, high-contrast `colour.error` fill with white bold count).
- **In-App Inbox (`NotificationsSheet`, built on `AppSheet`):**
  - Backed by durable `user_notifications` (`list_my_notifications`, 25/page) with `[Mark all read]` (`>= 44dp` tall) in sticky header.
  - Each row (`minHeight: 68dp`) displays event icon, bold unread dot (or muted read styling), plain title + short summary, and relative/IST timestamp (`3 Dec, 2:15 PM`).
  - Covers all 6 trigger events: (1) New retail order placed for distributor, (2) Order amended/adjusted, (3) Order cancelled/reopened, (4) Admin-created stock order on distributor's behalf, (5) Company stock dispatched (`In transit` — prompts receipt confirmation), (6) Admin approval/rejection of exceptional special-rate request.
- **Auth-Verified Push Deep-Linking:**
  - Tapping a system push notification OR an inbox item routes directly to the target `OrderDetailSheet` / `StockOrderDetailSheet` **ONLY AFTER verifying active authenticated session AND user/distributor ownership** (never opens another tenant's record; falls back gracefully to role Home with plain message if record is unavailable or account switched).
- **Lock-Screen Privacy Standard (STRICT — `DEC-13`):**
  - System push payload `title` and `body` MUST contain **ONLY non-sensitive operational text**:
    - *Good:* `"New retail order received — tap to review"` · `"Stock dispatch in transit — SO-202612-0014"` · `"Special rate decision updated"`
    - *STRICTLY FORBIDDEN on lock screen:* Retailer phone numbers, shop street addresses, customer personal data, or rupee (`₹`) financial totals.
- **Permission, Error & Lifecycle Banners:**
  - **OS Push Permission Denied:** Show one quiet dismissible banner inside `NotificationsSheet` (and Profile/Settings): `"Phone notifications are turned off. You can still see every update here in your inbox · [Open settings]"` (`>= 44dp` button). Never nag on every launch.
  - **Logout & Deactivation Cleanup:** Sign-out calls `unregister_push_token` immediately; server deactivates tokens on `admin_set_account_active(false)`, `admin_revoke_user_sessions`, and Expo/FCM bounce errors.
