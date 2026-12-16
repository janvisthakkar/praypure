> **SUPERSEDED — v1 DRAFT, DO NOT USE AS A SOURCE.** This file is replaced by [`UI_UX_DESIGN_SYSTEM.md`](UI_UX_DESIGN_SYSTEM.md) and [`DESIGN_DECISION_LOG.md`](DESIGN_DECISION_LOG.md). Where they disagree, those two win.
> Known v1 drift kept here only for history: the primary Salesman CTA is `Take order` per DEC-08 (this file's old label has been replaced throughout); the Admin bottom tabs are `Home`, `Stock`, `Orders`, `Network`, `Manage` with `Team` under `Manage` (this file's Admin Tab 4 `Team` and `Manage -> Distributors/Shops` paths are stale); other v1 labels and touch-target sizes may also be out of date.

# PrayPure Connect — UI/UX System Design & Mobile Wireframe Specification

**Baseline Audited:** Release `0.1.23` (`C:\pp\src\`, read-only audit — no code modified)  
**Target:** Clean, consistent, mobile-first redesign across **Admin (5 tabs)**, **Distributor (4 tabs)**, and **Salesman (5 tabs)** before any implementation begins.  
**Design Principles:** Zero visual clutter, plain business language, one Filter dropdown everywhere, calendar-only date picking, safe-area compliant sheets, and uniform Product & Order cards across every role.

---

## Section 1: Core UX/UI Design System (Global Rules)

Every screen in PrayPure Connect MUST follow these six global primitives. No screen may invent ad-hoc filter chip rows, custom date bars, or raw React Native `<Modal>` wrappers.

### 1.1 Universal Filter Dropdown Pattern (`FilterButton` + `MultiFilterSheet`)
- **Rule:** Replace every horizontal row of filter pills/chips and every multi-row toggle bar across the entire app with **ONE compact `[Filter]` button** placed in the top utility bar alongside Search / Calendar.
- **Trigger Button:**
  - Inactive: `[Filter ▾]` (neutral outline, 38px height, rounded 10px)
  - Active: `[Filter · 2 ▾]` (brand fill, white text, badge count = number of checked criteria)
- **Sheet Layout (`MultiFilterSheet`):**
  - Opens as a standardized bottom sheet (`AppSheet`, Section 1.5).
  - Grouped sections with clear labels (e.g., **Status**, **Approval**, **Distributor**, **City**).
  - Every option uses a **multi-select checkbox** (`[ ]` / `[✓]`).
  - **Deferred apply (B1):** Checking or unchecking options updates local sheet state ONLY — active filters and queries MUST NOT update until the user taps **`Apply`**.
  - **Zero `"All"` buttons anywhere** — leaving all checkboxes in a section unchecked automatically means "All" (eliminates the duplicate `"All"` / `"All"` bug forever).
  - Long entity lists (Distributors, Salesmen, Cities) show a compact inline search box inside that section.
  - **Sticky Footer:** `[Reset]` (quiet, clears all selections) + `[Apply (N)]` (primary brand button).
- **Active Filter Summary Strip (Optional, compact):** Only shown if `N > 0` — a single slim one-line text summary (`Filtered: Pending approval, Active · Clear`) with a single `Clear` link (never re-rendering big pill rows).

### 1.2 Calendar-Only Date Picker Pattern (`CalendarDateButton` + `CalendarRangeModal`)
- **Rule:** **ZERO preset chip rows** (`Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`, `Last month`, `This year`) anywhere in the app. `OrderDateBar.tsx` preset chips are retired completely.
- **Trigger Button:** One compact pill/button showing the active date or range:
  - Single day: `[📅 3 Dec 2026 ▾]`
  - Date range: `[📅 1 Dec – 3 Dec 2026 ▾]`
  - Unbounded (when allowed): `[📅 All dates ▾]`
- **Modal Behavior (`CalendarRangeModal`):**
  - Centered `AppDialog` / `AppSheet` showing a clean monthly calendar grid (IST `Asia/Kolkata`, future dates disabled).
  - **Mode toggle inside calendar header:** `[Single day]` | `[Date range]`
    - *Single day:* tap any date -> immediately highlights day -> tap `[Apply]`.
    - *Date range:* tap start date, then tap end date -> highlights continuous span (`From 1 Dec → To 3 Dec`) -> tap `[Apply]`.
  - **Footer:** `[Today]` (quick jump to today IST) · `[All dates]` (only on screens that allow all-time views) · `[Apply]`.
- **Vertical Footprint:** Drops from ~120px (`OrderDateBar`) to **38px** (sits cleanly on the same utility row as Search / Filter!).

### 1.3 Shared Product Catalogue Pattern (`ProductBrowser` — Golden Rule, B3)
All **11 product flows** across Admin, Distributor, and Salesman *(Salesman booking, Repeat & edit order, Distributor stock, Distributor replenishment, Retail delivery, Admin warehouse, Admin stock adjustment, Admin ordering on behalf of distributors, Distributor-specific pricing, Catalogue management, Stock transfers & production receipts)* obey one invariant:
1. **Group by Product Collection first** (`product_collections.name`), ordered strictly by `product_collections.sort_order` (never ASCII alphabetical). Never render all 41 products as a flat ungrouped list.
2. **Sanitized labels:** Blank, null, or `"undefined"` names are filtered at SQL and UI (`safeText()`).
3. **Product imagery:** Use exact PrayPure catalogue images where images are necessary; never invent or AI-generate fake product packaging.
4. **Accordion Group Header:** Shows Collection Name + total group stock or selected qty badge + expand chevron (`▸` / `▾`).
5. **Fragrance Row Anatomy:**
   - **Left:** Fragrance name (`Chandanwood`), secondary line with pricing & stock metadata (`MRP ₹150 · Rate ₹120/bx` or `Custom rate ₹115/bx`).
   - **Right (Order / Adjust / Count mode):** Compact `Minus | Editable quantity | Plus | Unit` stepper supporting **`Box`**, **`DZ`** (`1 DZ = 12 Boxes`), and **`Carton`** wherever `products.carton_quantity` is configured — **preserving the underlying quantity** cleanly when switching units — plus unit price and line total when relevant.
   - **Right (Stock View mode):** On-hand quantity (`24 bx` color-coded: green healthy, amber low, red out) + `Alert below: 10 bx`.
   - **Direct Contextual Actions (Distributor Stock View, B7):** Expanding any fragrance row (e.g., *Chandanwood*) displays **direct inline action links** right on the row:
     - **`Edit rate`** -> opens compact **Distributor Rate Sheet** for that exact product (shows MRP, standard distributor rate, current custom rate, input for new rate, `[Reset to standard]`, note, and inline **Price history**!).
     - **`Low stock alert`** -> opens compact sheet to set alert threshold (`Notify when stock drops to or below [ 10 ] boxes`).
     - **`Add, remove or correct stock`** -> quick single-product stock adjustment without leaving the product.

### 1.4 Unified Order Card & Order Detail Pattern (`OrderCard` + `OrderDetailSheet`, B4)
Used identically across **Admin Orders**, **Shop Detail -> Order History**, **Distributor Detail -> Order History**, **Salesman Detail -> Order History**, **Distributor Orders**, and **Salesman Orders**:

**Collapsed `OrderCard` (List Row):**
```text
┌──────────────────────────────────────────────┐
│ Shree Ganesh General Store       [Delivered] │
│ PP-202612-0042 · 3 Dec 2026, 2:15 PM         │
│ Kailas Enterprise · Navrangpura · Ketanbhai  │
│ 4 items · 36 bx                    ₹4,320    │
│ (If partial: Deliv ₹2,400 · Rem ₹1,920)      │
└──────────────────────────────────────────────┘
```
- **Guaranteed Elements (B4):** Shop / customer name (or Distributor name on Stock Orders), **Order reference** (`PP-202612-0042` / `SO-202612-0012`), IST Date/Time, Relevant distributor, clear Status Badge, Prominent Right-Aligned **Total order value (`₹4,320`)**, plus Delivered & Remaining amounts when partially fulfilled.

**Expanded / Tap-Through `OrderDetailSheet`:**
- Opens in a safe-area compliant `AppSheet` (never a clipped full-screen modal).
- **Header:** Shop Name, **Order reference**, Status Badge, Date/Time, Call Shop button, Area/GPS pin link, Distributor & Salesman names.
- **Numbered Item Table (Always clear, always priced):**
```text
┌──────────────────────────────────────────────┐
│ ITEMS · Ref PP-202612-0042                   │
│ 1. Aura · Chandanwood                        │
│    2 DZ (24 bx) × ₹120/bx           ₹2,880   │
│ 2. Aura · Mogra                              │
│    12 bx × ₹120/bx                  ₹1,440   │
│ 3. Sagar · Assorted box (Mix)                │
│    6 bx × ₹100/bx                     ₹600   │
│ 4. Aura · Rose  [Free qty: 2 bx]             │
│    2 bx × Free                          ₹0   │
│ ──────────────────────────────────────────── │
│ Subtotal                             ₹4,920  │
│ Discount                              −₹200  │
│ GRAND TOTAL                          ₹4,720  │
│ Delivered: ₹2,880 · Remaining: ₹1,840        │
└──────────────────────────────────────────────┘
```
- Followed by **Delivery Batches** (if partially/fully delivered, with per-batch `Undo` button), **Order Timeline / Audit**, and **Sticky Action Bar** (role-appropriate: `Deliver`, `Accept`, `Decline`, `Edit`, `Repeat`, `WhatsApp`).
- **Shop-to-Orders Linkage:** Every Shop Detail view shows that shop's Order Count, Total Order Value (`₹`), recent orders inline, and a `"View all orders →"` button that opens the Orders tab pre-filtered to that exact `shopId`.

### 1.5 Sheet & Modal Layout Rules (`AppSheet` & `AppDialog`)
Every modal, editor, confirmation, and detail view MUST use one of two shared layout wrappers — direct `<Modal><View style={backdrop}><ScrollView>` is **forbidden**:
1. **`AppSheet` (Primary — forms, filters, detail views, pickers):**
   - Uses `useSafeAreaInsets()` from `react-native-safe-area-context`.
   - Semi-transparent dimmed backdrop (`rgba(28, 22, 18, 0.50)`), tap outside to dismiss.
   - Anchored to bottom (`justifyContent: 'flex-end'`), `maxHeight: screenHeight - insets.top - 24` (guaranteed **minimum 24px clearance below status bar/notch**).
   - Top **drag handle pill** (`36 × 4px`, centered).
   - **Sticky Header:** Bold title + optional subtitle + `44×44dp` close `✕` button.
   - **Scrollable Body:** Wrapped in `KeyboardAvoidingView` (`padding` on iOS, keyboard-height bottom padding on Android) with `keyboardShouldPersistTaps="handled"`.
   - **Sticky Footer:** Always visible above keyboard/bottom home indicator (`paddingBottom: Math.max(insets.bottom, 14)`), containing `[Cancel / Secondary]` + `[Primary CTA]`.
2. **`AppDialog` (Compact confirmations, single-field edits like Edit Rate / Low Stock Alert, Calendar):**
   - Centered cleanly with `paddingTop: insets.top + 20`, `paddingBottom: Math.max(insets.bottom, 20)`.
   - If scrollable, `ScrollView` MUST set `contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}` so the card NEVER pins itself to `y = 0` under the status bar.

### 1.6 Plain Business Vocabulary Table
Replace every confusing or overly technical UI label across all screens:

| Current Confusing Term | New Plain Business Term | Where Used |
|---|---|---|
| `Set reorder` / `Reorder level` | **`Low stock alert`** (`Alert below: X bx`) | Admin Stock, Distributor Stock, Product Rows |
| `Provisional` | **`Pending approval`** (status: `Pending approval` vs `Verified`) | Admin Shops, Home Alerts, Filters |
| `SKU` | **`Product`** or **`Fragrance`** | Stock cards, Valuation, Alerts |
| `Stock adjustment` | **`Add, remove or correct stock`** | Admin Stock, Distributor Stock |
| `ATP` | **`Available to sell`** (with subtitle `Owned − Reserved`) | Admin Owned Stock KPI |
| `Mix line` | **`Assorted box`** (`Assorted · Aura`) | Booking, Order Detail, Delivery Modal |
| `Reconcile` | **`Stock count`** | Admin Owned Stock, Distributor Stock |
| `Override` (attendance) | **`Admin edit`** | Admin Team -> Attendance |
| `Void payout` | **`Cancel payout`** (kept soft-voided in DB & audit) | Admin Team -> Payroll |
| `Primary sales` | **`Company sales`** *(subtitle: Stock sold to Distributors)* | Admin Home |
| `Secondary sales` | **`Retail sales`** *(subtitle: Salesmen → Shops)* | Admin Home |
| `Today's book` | **`Today's retail sales`** | Admin Home |
| `Orders: 0` / stray `· Orders` | **`12 orders · ₹48,600`** (or **`No orders yet`** when 0) | Admin Shops list & detail |
| `Open ord` / `Stock req` | **`Open orders`** / **`Stock requests`** | Admin Distributors cards |

### 1.7 Accessibility, Field Usability & Multi-Language (`en` / `gu` / `hi`, B10)
- **Target devices:** Inexpensive Android phones, small screens, one-handed thumb use, intermittent/offline mobile networks, and non-technical field/shop users.
- **Usability defaults:** Readable typography, touch targets `>= 44×44dp`, numeric/phone keyboards on quantity/rate/phone inputs, accessible contrast, and plain-language error messages.
- **Info `(i)` popups (B9):** Compact floating overlay popup that auto-closes after 10 seconds or on outside tap (never an expanding inline card block).
- **Shared translations (`src/i18n/`):** Support **English (`en`)**, **Gujarati (`gu`)**, and **Hindi (`hi`)** through centralized translation dictionaries (`en.ts`, `gu.ts`, `hi.ts`), syncing UI labels, Voice input locales (`en-IN`/`gu-IN`/`hi-IN`), and WhatsApp order slips (`en`/`gu`/`hi`).

---

## Section 2: Audit of Reported Pain Points (Exact Root Cause → Exact Fix)

| # | Reported Issue | Exact File & Root Cause (`0.1.23`) | Exact Fix in New Design |
|---|---|---|---|
| 1 | **Manage -> Shops: duplicate `"All"` / `"All"` buttons & sprawling pills** | `C:\pp\src\admin\AdminShopsScreen.tsx` lines 139–150: dumps two separate arrays `['all','provisional','verified']` and `['active','inactive','all']` into ONE flat `styles.chips` View, producing `All \| Provisional \| Verified \| Active \| Inactive \| All`. | Remove all 6 pills. Add ONE `[Filter ▾]` button opening `MultiFilterSheet` with two checkbox sections: **Verification** (`Pending approval`, `Verified`) and **Status** (`Active`, `Inactive`), plus **Distributor** and **City** checkboxes. Zero `"All"` buttons. |
| 2 | **Manage -> Shops: `"Assigned: Kailas Enterprise · Orders"` stray dot & no total amount; no Shop Detail view** | `C:\pp\src\admin\AdminShopsScreen.tsx` lines 156–180 & `C:\pp\src\adminApi.ts` line 626 (`AdminShopRow`): `admin_list_shops` returns `orders_count` only (no `orders_total` rupee sum) and if `orders_count` is blank/0 renders awkward separator metadata; `<Card>` has no `onPress` and zero Shop Detail sheet. | Extend `admin_list_shops` to return `orders_total` (active retail net sum) and `orders_count`. Format row cleanly as `Kailas Enterprise` on line 2 and **`14 orders · ₹52,400`** (or `No orders yet`) on line 3. Make the entire Shop card tappable -> opens **`ShopDetailSheet`** showing Order Count, Total Order Value, Recent Orders list (tappable to `OrderDetailSheet`), and `[View all orders →]` filtering Orders tab by `shopId`. |
| 3 | **Orders: no simple unified order list/detail with numbered items & prices; cannot filter by shop from Shops** | `C:\pp\src\admin\AdminOrdersScreen.tsx` lines 352–373, 466–550; `DistributorOrdersScreen.tsx`; `OrdersScreen.tsx`: each role uses different card layouts, `AdminOrdersScreen` mixes 7 horizontal status pills + 4 audit pills + `OrderDateBar` + `FilterSheet`, detail modal lacks SafeArea top padding, and `AdminOrdersInitialSeed` omits `shopId`/`retailerId`. | Standardize ONE `OrderCard` + `OrderDetailSheet` across all 3 roles with prominent total and numbered items (`1. Item · qty × rate = line total`, Subtotal, Discount, Grand Total). Replace all status/audit pills with `[Filter ▾]` + `[📅 Date ▾]`. Add `shopId` filter to `admin_list_orders` & `AdminOrdersSeed` so Shops -> `"View all orders →"` works seamlessly. |
| 4 | **Date selection: `OrderDateBar` preset chips cluttering screens** | `C:\pp\src\OrderDateBar.tsx` lines 87–118 renders a horizontal row of 5–6 preset pills (`Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`, `This year`) + summary bar + expandable From/To box (~120px height) across 7 screens. | Replace `OrderDateBar` everywhere with ONE compact **`CalendarDateButton`** (`[📅 1–3 Dec 2026 ▾]`, 38px tall) that opens `CalendarRangeModal` (Single Day or Range picker + `Today` / `All dates` footer). Zero preset chip rows. |
| 5 | **Filters everywhere: rows of pills/buttons across 8+ screens** | Chip rows exist in `AdminShopsScreen`, `AdminDistributorsScreen` (lines 152–167), `AdminOrdersScreen` (lines 352–373), `AdminStockOrdersScreen`, `AdminCatalogScreen`, `DistributorOrdersScreen`, `DistributorStockScreen`, `AdminSettingsScreen`. | Replace EVERY filter chip row with the single **`FilterButton` (`[Filter ▾]` / `[Filter · N ▾]`)** opening `MultiFilterSheet` with checkboxes + `Reset` + `Apply`. |
| 6 | **Manage -> Distributors -> Add Distributor clipped/stuck at top of phone screen** | `C:\pp\src\admin\AdminDistributorsScreen.tsx` lines 334–352 & 599 (`AddDistributorModal`, `EditDistributorModal`) and `AdminShopsScreen.tsx` lines 257–260 (`ShopEditorModal`): `<Modal transparent><View style={backdrop}><ScrollView>` has NO `SafeAreaView` / top inset, and RN `ScrollView` expands to 100% height ignoring `backdrop`'s `justifyContent: 'center'`, pinning the form right into the Android status bar/notch! | Migrate ALL modals (`AddDistributorModal`, `EditDistributorModal`, `ShopEditorModal`, `Catalog`, `Team`, `OrderDetail`) to shared **`AppSheet`** using `useSafeAreaInsets()` (`maxHeight: H - insets.top - 24`, drag handle, sticky header, `KeyboardAvoidingView` body, sticky footer). |
| 7 | **Distributors -> Stock & Rates: cluttered 5 sub-tabs, no direct rate edit on product (e.g. Chandanwood), confusing `"Set reorder"` button** | `C:\pp\src\admin\AdminStockScreen.tsx` lines 815–888: 3 top tabs × 5 distributor sub-tabs (`Stock`, `Adjust stock`, `Order on behalf`, `Rates`, `History`). On the `Stock` sub-tab, expanding *Chandanwood* shows `Reorder 0 bx · Rate ₹120/bx` with ONLY a `"Set reorder"` button — no way to edit the rate right there! | Consolidate Distributor Stock to a clean **Product Catalogue view + top action buttons** (`Adjust stock`, `Order stock`, `History`). Inside EVERY expanded product row (e.g. *Chandanwood*), show **`[Edit rate]`** (opens inline/sheet custom rate editor + rate history right there!) and **`[Low stock alert]`** (replaces `"Set reorder"` with plain explanation: *"Alert when stock drops to or below X boxes"*). |

---

## Section 3: Complete Tab-by-Tab Mobile Wireframe Specification

### PART A — ADMIN ROLE (`AdminDashboard` — 5 Bottom Tabs: `Home` | `Stock` | `Orders` | `Team` | `Manage`)

---

#### Admin Tab 1: `Home` (`AdminHomeScreen`)
- **Screen Goal:** Instant daily pulse of Retail sales (Secondary), Company sales (Primary), Company stock valuation, and prioritized Action Alerts.
- **Top Bar Controls:** Title `PrayPure Admin` + IST date subtitle | Right: `[Filter ▾]` (optional Distributor scope checkbox list) + Refresh icon `↻`.
- **Filter Dropdown Options:** **Distributor Scope** (checkboxes for distributors; unchecked = All distributors).
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ PrayPure Admin            [Filter ▾]    [↻]  │
│ Thu, 3 Dec 2026                              │
├──────────────────────────────────────────────┤
│ RETAIL SALES (Salesmen → Shops)          (i) │
│ ┌────────────────────┐ ┌───────────────────┐ │
│ │ Today's retail     │ │ This month (MTD)  │ │
│ │ ₹18,450            │ │ ₹1,42,800         │ │
│ │ 12 orders · 148 bx │ │ 89 orders · 1120b │ │
│ │ Deliv ₹12k · Pnd 6k│ │ Deliv ₹1.1L · Pnd │ │
│ └────────────────────┘ └───────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ This year (YTD)              ₹14,80,200  │ │
│ │ 940 orders · Deliv ₹13.9L · Pending ₹90k │ │
│ └──────────────────────────────────────────┘ │
│                                              │
│ COMPANY SALES (Stock → Distributors)     (i) │
│ ┌────────────────────┐ ┌───────────────────┐ │
│ │ Today (Fulfilled)  │ │ This month (MTD)  │ │
│ │ ₹42,000            │ │ ₹3,15,000         │ │
│ │ 2 fulfilled · 350b │ │ 18 fulfilled      │ │
│ │ Booked 3 · Pend 1  │ │ Booked 21 · Pnd 3 │ │
│ └────────────────────┘ └───────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ This year (YTD)              ₹28,40,000  │ │
│ │ Fulfilled 162 · Booked YTD 168 · Pend 6  │ │
│ └──────────────────────────────────────────┘ │
│                                              │
│ COMPANY STOCK VALUE (At MRP)             (i) │
│ ₹6,45,000   ·   4,210 boxes   [Breakdown ▾]  │
│                                              │
│ NEEDS ATTENTION                              │
│ • 3 pending stock requests            [View] │
│ • 4 retail orders open > 24h          [View] │
│ • 6 items low / out at warehouse      [View] │
│ • 5 shops pending approval            [View] │
└──────────────────────────────────────────────┘
│ [Home*]  [Stock]  [Orders]  [Team]  [Manage] │
└──────────────────────────────────────────────┘
```
- **Tap Actions / Detail Sheets:**
  - Tapping any Retail Sales card opens `Orders` tab pre-filtered to that date range + distributor.
  - Tapping any Company Sales card opens `Stock -> Requests`.
  - Tapping `[Breakdown ▾]` expands Valuation by Location & Product Collection + `[Open Company Stock →]`.
  - Each `Needs Attention` row deep-links directly to its filtered destination.
- **Primary CTA Placement:** No floating CTA needed (executive dashboard); all cards are direct tap-throughs.

---

#### Admin Tab 2: `Stock` (`AdminStockScreen`)
Clean 3-segment top switcher: **`Company`** | **`Requests`** | **`Distributors`** (replaces `Owned` / `Requests` / `Distributors`).

##### Sub-view 2A: `Stock -> Company` (Warehouses & Contractors)
- **Screen Goal:** View and manage company/contractor owned inventory, valuation, inward/outward entries, transfers, and stock counts.
- **Top Bar Controls:** Segmented control `[Company* | Requests | Distributors]` | Utility row: `[Search product…]` + `[Filter ▾]` + `[Box | DZ]`.
- **Filter Dropdown Options:**
  - **Location:** `Main Warehouse (MAIN-WH)`, plus active contractor locations.
  - **Stock Status:** `[ ] Out of stock`, `[ ] Low stock`, `[ ] In stock`.
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ [ Company* ]  [ Requests ]  [ Distributors ] │
├──────────────────────────────────────────────┤
│ [🔍 Search fragrance…]  [Filter ▾]  [Box|DZ] │
│                                              │
│ Owned: 4,210 bx · Available: 3,960 bx        │
│ Stock value (MRP): ₹6,45,000   [Breakdown ▾] │
│                                              │
│ [+ Stock entry]  [Transfer]  [Stock count]   │
│ [Locations]      [History]                   │
│                                              │
│ ▾ Aura (6 items)                   1,420 bx  │
│   ┌────────────────────────────────────────┐ │
│   │ Chandanwood                     320 bx │ │
│   │ MRP ₹150 · Value ₹48,000               │ │
│   │ Alert below: 50 bx     [Low stock alert]│ │
│   └────────────────────────────────────────┘ │
│ ▸ Sagar (5 items)                    890 bx  │
└──────────────────────────────────────────────┘
```
- **Tap Actions / Detail Sheets:** All actions (`+ Stock entry`, `Transfer`, `Stock count`, `Locations`, `History`, `Low stock alert`) open in safe-area **`AppSheet`** using the Shared Grouped Catalogue (`ProductBrowser`).
- **Primary CTA Placement:** `[+ Stock entry]` primary button right below the summary card.

##### Sub-view 2B: `Stock -> Requests` (Distributor Replenishment Stock Orders)
- **Screen Goal:** Review, receive, dispatch/fulfil from warehouse, or cancel distributor stock requests.
- **Top Bar Controls:** Utility row: `[📅 All dates ▾]` + `[Filter ▾]` (NO preset chips, NO status pill row).
- **Filter Dropdown Options:**
  - **Status:** `[ ] Submitted`, `[ ] Received`, `[ ] Fulfilled`, `[ ] Cancelled`.
  - **Distributor:** Multi-select distributor checkboxes (searchable).
  - **Placed by:** `[ ] Distributor`, `[ ] Placed by Admin`.
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ [ Company ]  [ Requests* ]  [ Distributors ] │
├──────────────────────────────────────────────┤
│ [📅 All dates ▾]              [Filter · 1 ▾] │
│ Showing 12 of 12 requests                    │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ Kailas Enterprise            [Submitted] │ │
│ │ 3 Dec 2026 · Placed by Admin             │ │
│ │ 5 items · 120 bx                ₹14,400  │ │
│ └──────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ Om Agencies                   [Received] │ │
│ │ 2 Dec 2026                               │ │
│ │ 3 items · 60 bx                  ₹7,200  │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```
- **Tap Actions / Detail Sheets:** Tapping any request opens **`StockOrderDetailSheet`** (`AppSheet`) with numbered items + rates + grand total, source location picker (`MAIN-WH` / contractor) + challan ref, and sticky actions: `[Mark received]`, `[Fulfil & dispatch]` (or `[Undo fulfilment]` with reason), `[Cancel]`, `[Share challan]`.
- **Primary CTA Placement:** Primary action inside `StockOrderDetailSheet` footer (`[Fulfil & dispatch]`).

##### Sub-view 2C: `Stock -> Distributors` (Unified Distributor Stock & Direct Rate Editing)
- **Screen Goal:** Inspect any distributor's live stock, edit any product's custom distributor rate *right on the product*, set low stock alerts, adjust stock, place an on-behalf stock order, or inspect grouped stock history — **without 5 cluttered sub-tabs**.
- **Top Bar Controls:** Distributor selector `[Kailas Enterprise · Ahmedabad ▾]` + `[Box | DZ]` | Utility row: `[🔍 Search fragrance…]` + `[Filter ▾]`.
- **Filter Dropdown Options:**
  - **Stock Status:** `[ ] Out of stock`, `[ ] Low stock`, `[ ] In stock`.
  - **Pricing:** `[ ] Custom rate set`, `[ ] Standard rate`.
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ [ Company ]  [ Requests ]  [ Distributors* ] │
├──────────────────────────────────────────────┤
│ Distributor: [Kailas Enterprise ▾]  [Box|DZ] │
│ [🔍 Search fragrance…]            [Filter ▾] │
│                                              │
│ [+ Order stock]  [Adjust stock]  [History]   │
│                                              │
│ ▾ Aura (6 items)            240 bx · 1 low   │
│   ┌────────────────────────────────────────┐ │
│   │ Chandanwood                     18 bx  │ │
│   │ MRP ₹150 · Rate ₹115/bx [Custom]       │ │
│   │ Alert below: 20 bx (Low)               │ │
│   │ [Edit rate] [Low stock alert] [Adjust] │ │
│   └────────────────────────────────────────┘ │
│   ┌────────────────────────────────────────┐ │
│   │ Mogra                           48 bx  │ │
│   │ MRP ₹150 · Rate ₹120/bx (Standard)     │ │
│   │ Alert below: 15 bx                     │ │
│   │ [Edit rate] [Low stock alert] [Adjust] │ │
│   └────────────────────────────────────────┘ │
│ ▸ Sagar (5 items)                   110 bx   │
└──────────────────────────────────────────────┘
```
- **Tap Actions / Detail Sheets:**
  - **`[Edit rate]` (right on Chandanwood!):** Opens **`DistributorRateSheet`** (`AppSheet`) showing:
    - Product: `Chandanwood (Aura)` for `Kailas Enterprise`
    - Reference prices: `MRP ₹150/bx · Standard rate ₹120/bx`
    - Input: `Custom rate for Kailas Enterprise (₹/bx): [ 115 ]` + optional note
    - Toggle/button: `[Reset to standard rate]`
    - Inline **Recent rate changes** for this product & distributor (`distributor_price_history`)
    - Sticky Footer: `[Cancel]` + `[Save rate]` (immediately isolated to this distributor only!).
  - **`[Low stock alert]`:** Opens compact `AppDialog` — *"Alert when Chandanwood drops to or below `[ 20 ]` boxes"* + `[Save]`.
  - **`[Adjust]` (inline) or `[Adjust stock]` (batch):** Opens `AppSheet` with entry type (`Stock received`, `Opening stock`, `Adjustment`, `Stock count`), Voice input, Grouped Catalogue (`ProductBrowser`), and optional inline rate update.
  - **`[+ Order stock]`:** Opens `AppSheet` to place an on-behalf stock order (tagged `"Placed by Admin"`, pre-filled with this distributor's custom rates, Voice input, checkbox `Fulfil immediately`).
  - **`[History]`:** Opens `AppSheet` with `[📅 Date ▾]` + nested grouped history (Date -> Entry + source badge -> Product Group -> Fragrances).
- **Primary CTA Placement:** `[+ Order stock]` (primary) beside `[Adjust stock]` and `[History]`.

---

#### Admin Tab 3: `Orders` (`AdminOrdersScreen`)
- **Screen Goal:** Single unified view for all retail orders across all shops, distributors, and salesmen — zero status chip rows, zero preset date chips, instant tap-through to numbered items & prices.
- **Top Bar Controls:** Title `Orders` (or `Orders · Shree Ganesh Store [✕]` when drilled in from a Shop/Distributor/Salesman) | Utility row: `[🔍 Search shop, item…]` + `[📅 3 Dec 2026 ▾]` + `[Filter ▾]`.
- **Filter Dropdown Options (`MultiFilterSheet`):**
  - **Order Status:** `[ ] Placed`, `[ ] Accepted`, `[ ] Partially delivered`, `[ ] Delivered`, `[ ] Declined`, `[ ] Cancelled`.
  - **Distributor:** Multi-select searchable checkboxes.
  - **Salesman:** Multi-select searchable checkboxes.
  - **Shop:** Searchable shop picker (automatically populated when opened from `Manage -> Shops -> View all orders →`).
  - **City:** Multi-select city checkboxes.
  - **Audit Flags:** `[ ] Open > 48h`, `[ ] Price edited`, `[ ] Has free items`, `[ ] Has discount`, `[ ] Adjusted`.
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ Orders                                       │
│ [🔍 Search shop…] [📅 3 Dec ▾] [Filter · 1▾] │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ 18 active orders · ₹24,600               │ │
│ │ Pending: 7 (2 partial) · Deliv: 11       │ │
│ │ Delivered: ₹16,200 · Pending: ₹8,400     │ │
│ └──────────────────────────────────────────┘ │
│ Showing 18 of 18 orders                      │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ Shree Ganesh Store          [Part deliv] │ │
│ │ 3 Dec, 11:20 AM · Navrangpura            │ │
│ │ Kailas Enterprise · By Ketanbhai         │ │
│ │ 4 items · 36 bx                  ₹4,320  │ │
│ │ Delivered 20/36 bx (₹2,400)              │ │
│ └──────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ Patel Kirana                 [Delivered] │ │
│ │ 3 Dec, 10:05 AM · Satellite              │ │
│ │ Om Agencies · By Indravadan              │ │
│ │ 2 items · 24 bx                  ₹2,880  │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```
- **Tap Actions / Detail Sheets:** Tapping any card opens unified **`OrderDetailSheet`** (Section 1.4: numbered items with qty, unit, rate, line total, subtotal, discount, Grand Total, delivery batches, timeline, and role actions: `Deliver`, `Accept`, `Decline`, `Adjust`, `Cancel`, `Undo batch`, `WhatsApp`).
- **Primary CTA Placement:** Contextual inside `OrderDetailSheet` footer.

---

#### Admin Tab 4: `Team` (`AdminTeamScreen`)
Clean 4-segment switcher: **`Salesmen`** | **`Attendance`** | **`Locations`** | **`Payroll`**.

##### Sub-view 4A: `Team -> Salesmen`
- **Screen Goal:** Monitor each salesman's timeframe sales, manage profiles/assignments, and drill straight into their orders.
- **Top Bar Controls:** `[📅 1–3 Dec 2026 ▾]` + `[Filter ▾]` + `[+ Add salesman]`.
- **Filter Dropdown Options:** **Status** (`[ ] Active`, `[ ] Inactive`), **Assigned Distributor** (checkboxes).
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ [Salesmen*][Attendance][Locations][Payroll]  │
├──────────────────────────────────────────────┤
│ [📅 1–3 Dec ▾]  [Filter ▾]  [+ Add salesman] │
│ Team sales: ₹58,200 · 34 orders · 460 bx     │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ Ketanbhai                      ₹34,800   │ │
│ │ 98XXXXXX12 · 20 orders · 280 bx          │ │
│ │ Delivered ₹26,400 · Pending ₹8,400       │ │
│ │ Distributors: Kailas, Om Agencies        │ │
│ │ [View orders →]      [Edit]   [Details]  │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```
- **Tap Actions / Detail Sheets (B5 Entity-Centric):**
  - **Tap any Salesman Card -> opens `SalesmanDetailSheet` (`AppSheet`):**
    - Sales summary (Booked, Delivered, Pending for selected date range) + assigned distributors.
    - Complete **Order History** (reusing shared `OrderCard` -> `OrderDetailSheet`) + `[View all orders →]`.
    - **Attendance** month summary (`Present`, `Leaves`, `Market visits`) + **Visits** (`shop_visits` count & recent visits).
    - **Compensation & Allowance** summary (`Payable days × Daily rate = Earned`, `Paid`, `Remaining`) + quick `[Record payout]`.
  - `[+ Add salesman]` and `[Edit]` open in **`AppSheet`**.

##### Sub-view 4B: `Team -> Attendance`
- **Screen Goal:** View monthly attendance calendar per salesman and apply admin edits (protected from salesman overwrite).
- **Top Bar Controls:** Salesman selector `[Ketanbhai ▾]` + Month selector `[◀ Dec 2026 ▶]`.
- **Main Content Layout:** Monthly color-coded calendar grid (`Present`, `Paid leave`, `Unpaid leave`, `Holiday`, dot for order days). Tapping any date opens **`AttendanceEditSheet`** (`AppSheet`) to set status + market visit toggle + note.

##### Sub-view 4C: `Team -> Locations`
- **Screen Goal:** View latest field check-in per salesman and inspect day timeline (GPS pings + orders + visits).
- **Top Bar Controls:** `[📅 3 Dec 2026 ▾]` (single day calendar).
- **Main Content Layout:** Salesman cards with last ping time, battery/accuracy status, orders/visits count; tapping opens **`DayTimelineSheet`** (`AppSheet`) with map links and chronological trail.

##### Sub-view 4D: `Team -> Payroll`
- **Screen Goal:** Review monthly salary & allowance breakdown (`payable_days`, `earned`, `paid`, `remaining`), record payouts, and Edit or Cancel payouts with full audit logging.
- **Top Bar Controls:** Month selector `[◀ Dec 2026 ▶]` + `[Filter ▾]` + `[+ Record payout]`.
- **Filter Dropdown Options:** **Salesman** (checkboxes), **Category** (`[ ] Salary`, `[ ] Allowance`, `[ ] Incentive`, `[ ] Advance`), **Include cancelled entries** (`[ ] Show cancelled`).
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ [◀ Dec 2026 ▶]  [Filter ▾] [+ Record payout] │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ Ketanbhai · Allowance summary            │ │
│ │ Payable days: 18 × ₹250 = ₹4,500 earned  │ │
│ │ Paid: ₹2,000  ·  Remaining: ₹2,500       │ │
│ └──────────────────────────────────────────┘ │
│                                              │
│ PAYOUT HISTORY                               │
│ ┌──────────────────────────────────────────┐ │
│ │ 2 Dec · Allowance                ₹2,000  │ │
│ │ Ketanbhai · Cash                         │ │
│ │ [Edit]  [Cancel payout]                  │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```
- **Tap Actions:** `[+ Record payout]`, `[Edit]`, and `[Cancel payout]` open in **`AppSheet`** with required reason on edit/cancel (logged to `admin_audit_logs`).

---

#### Admin Tab 5: `Manage` (`AdminManageScreen`)
Clean categorized hub list (zero clutter):
- **Network:** `Distributors` · `Shops & Territory`
- **Products:** `Catalog & Pricing`
- **System & Security:** `Accounts & Tracking` · `Audit Log` · `Change Password` · `Admin PIN Lock` · `Sign Out`

##### Sub-screen 5A: `Manage -> Distributors` (`AdminDistributorsScreen`)
- **Screen Goal:** Manage distributors, view timeframe sales, inspect everything about a distributor in one **Distributor Detail Sheet**, and add new distributors in a properly inset bottom sheet.
- **Top Bar Controls:** `[← Back]` `Distributors` + `[+ Add distributor]` | Utility row: `[🔍 Search…]` + `[📅 1–3 Dec ▾]` + `[Filter ▾]`.
- **Filter Dropdown Options:**
  - **Status:** `[ ] Active`, `[ ] Inactive`.
  - **App Login:** `[ ] Has login`, `[ ] No login yet`.
  - **City / Territory:** Multi-select checkboxes.
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ ← Distributors             [+ Add distributor]│
├──────────────────────────────────────────────┤
│ [🔍 Search…]  [📅 1–3 Dec ▾]     [Filter ▾]  │
│                                              │
│ Total: ₹1,42,800 · 89 orders · 1,120 bx      │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ Kailas Enterprise               ₹64,200  │ │
│ │ Ahmedabad · 98XXXXXX45 · 42 ord · 510 bx │ │
│ │ 28 shops · 3 low stock · 6 custom rates  │ │
│ │ Login: Active · 2 salesmen          [▸]  │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```
- **Tap Actions / Detail Sheets (B5 Entity-Centric):**
  - **Tap any Distributor Card -> opens `DistributorDetailSheet` (`AppSheet`):**
    - **Business details & servicing areas** (contact, phone, territory, mapped areas, assigned salesmen, login status).
    - **Primary vs Secondary Sales (shown separately):**
      - *Company sales (Primary):* Fulfilled / Booked / Pending stock orders (`₹`) + order count.
      - *Retail sales (Secondary):* Booked / Delivered / Pending shop orders (`₹`) + order count.
    - **Payments & Outstanding Credit:** Credit period (`credit_days`), opening credit (`credit_openings`), payments recorded (`payments`), and outstanding credit balance *(subject to Gap 5 approval)*.
    - **Inline Sections / Quick Jump Strip:** **`[Stock & Rates]`** (current stock summary + jumps directly to `Stock -> Distributors` pre-selected to this distributor for inline `Edit rate` & `Low stock alert`), **`[Order History]`** (shared `OrderCard` -> `OrderDetailSheet` + `[View all orders →]`), **`[Replenishment History]`** (recent stock orders + status), **`[Custom Rates (N)]`**, **`[Edit info]`**, **`[Areas & Salesmen]`**.
    - Account section: Login status + `[Create login]` (if missing) / `[Deactivate]`.
  - **`[+ Add distributor]` -> opens `AddDistributorSheet` (`AppSheet` — FIXES TOP CLIPPING!):**
    - Guaranteed `insets.top + 24px` top margin, drag handle, sticky header `Add distributor` + `✕`.
    - Scrollable body (`KeyboardAvoidingView`): Business / Firm Name, Owner / Contact Name `*`, 10-digit Mobile Number `*`, Territory / City, Address, Initial Password (min 6 chars) `*`.
    - Sticky footer: `[Cancel]` + `[Create distributor]`.

##### Sub-screen 5B: `Manage -> Shops & Territory` (`AdminShopsScreen`)
Clean 3-segment header: **`Shops`** | **`Duplicates`** | **`Cities & Areas`**.
- **Screen Goal:** Browse/filter shops cleanly without duplicate `"All"` buttons, see each shop's distributor + order count + total order value (`₹`), and open a rich **Shop Detail Sheet** with past order history.
- **Top Bar Controls (`Shops` segment):** `[← Back]` `Shops (86)` + `[+ Add shop]` | Utility row: `[🔍 Search shop, phone, area…]` + `[Filter ▾]`.
- **Filter Dropdown Options (`MultiFilterSheet` — replaces ALL 6 old pills!):**
  - **Approval:** `[ ] Pending approval`, `[ ] Verified`.
  - **Status:** `[ ] Active`, `[ ] Inactive`.
  - **Assignment:** `[ ] Unassigned only`, plus Distributor checkboxes.
  - **City:** Multi-select city checkboxes.
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ ←  [ Shops* ] [ Duplicates ] [ Cities/Areas ]│
├──────────────────────────────────────────────┤
│ Shops (86)                     [+ Add shop]  │
│ [🔍 Search shop, phone…]          [Filter ▾] │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ Shree Ganesh Store     [Pending approval]│ │
│ │ Navrangpura, Ahmedabad · 98XXXXXX01      │ │
│ │ Distributor: Kailas Enterprise           │ │
│ │ 14 orders · ₹52,400                 [▸]  │ │
│ └──────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ Patel Kirana                   [Verified]│ │
│ │ Satellite, Ahmedabad · 98XXXXXX88        │ │
│ │ Distributor: Om Agencies                 │ │
│ │ No orders yet                       [▸]  │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```
- **Tap Actions / Detail Sheets:**
  - **Tap any Shop Card -> opens `ShopDetailSheet` (`AppSheet`):**
```text
┌──────────────────────────────────────────────┐
│                 ─── (handle) ───             │
│ Shree Ganesh Store                       [✕] │
│ Owner: Rameshbhai · 98XXXXXX01     [Call]    │
│ Navrangpura, Ahmedabad · Kailas Enterprise   │
│ [Pending approval]        [Verify shop]      │
├──────────────────────────────────────────────┤
│ ┌────────────────────┐ ┌───────────────────┐ │
│ │ Total orders       │ │ Total booked      │ │
│ │ 14                 │ │ ₹52,400           │ │
│ └────────────────────┘ └───────────────────┘ │
│ Delivered: ₹48,080  ·  Pending: ₹4,320       │
│ Outstanding credit: ₹12,500 *(when enabled)* │
│                                              │
│ COMPLETE ORDER HISTORY     [View all orders→]│
│ ┌──────────────────────────────────────────┐ │
│ │ PP-202612-0042 · 3 Dec      [Part deliv] │ │
│ │ 4 items · 36 bx · Ketanbhai      ₹4,320  │ │
│ └──────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ PP-202611-0038 · 28 Nov      [Delivered] │ │
│ │ 3 items · 30 bx · Ketanbhai      ₹3,600  │ │
│ └──────────────────────────────────────────┘ │
│                                              │
│ RECENT VISITS (2)                            │
│ • 2 Dec · Ketanbhai · "Stock check, reorder" │
├──────────────────────────────────────────────┤
│ [Deactivate]                   [Edit shop]   │
└──────────────────────────────────────────────┘
```
  - Tapping any past order inside `ShopDetailSheet` opens **`OrderDetailSheet`** (numbered items + prices + total).
  - Tapping **`[View all orders →]`** closes sheet and opens the **`Orders`** tab pre-filtered to `shopId` (all dates) so the admin can filter/search that shop's full history.
  - **`Duplicates` segment:** Lists detected duplicate shop pairs with `[Merge shops]` opening **`AppSheet`** to pick primary shop and merge fields.
  - **`Cities & Areas` segment:** Lists cities and mapped areas with `[+ Add city]` / `[+ Add area]` / rename / reassign in **`AppSheet`**.

##### Sub-screen 5C: `Manage -> Catalog & Pricing` (`AdminCatalogScreen`)
- **Screen Goal:** Manage product collections (including `sort_order`, MRP, standard distributor/retailer rates, nullable `cost_price`), fragrances, and catalog price history.
- **Top Bar Controls:** `[← Back]` `[Collections | Products | History]` + `[Filter ▾]` + `[+ Add]`.
- **Filter Dropdown Options:** **Status** (`[ ] Active`, `[ ] Archived`), **Collection** (multi-select checkboxes).
- **Main Content Layout:** Uses Shared Grouped Catalogue (`ProductBrowser`) for `Products`; tapping any collection or fragrance opens an **`AppSheet`** editor.

##### Sub-screen 5D: `Manage -> Accounts, Tracking & Audit` (`AdminSettingsScreen`)
- **Screen Goal:** Manage user accounts (create admin, reset password with `must_change_password`, revoke sessions, deactivate), GPS tracking intervals/retention/purge, and immutable `admin_audit_logs`.
- **Top Bar Controls:** `[← Back]` `[Tracking | Accounts | Audit]` + `[Filter ▾]` (+ `[📅 Date ▾]` on Audit tab).
- **Filter Dropdown Options:**
  - *Accounts:* **Role** (`[ ] Admin`, `[ ] Distributor`, `[ ] Salesman`), **Status** (`[ ] Active`, `[ ] Disabled`).
  - *Audit:* **Domain** (`[ ] Orders`, `[ ] Stock`, `[ ] Pricing`, `[ ] Payouts`, `[ ] Shops`, `[ ] Accounts`, `[ ] Settings`).
- **Primary CTA Placement:** `[+ Add admin]` (Accounts), `[Save settings]` / `[Purge old pings]` (Tracking).

---

### PART B — DISTRIBUTOR ROLE (`DistributorDashboard` — 4 Bottom Tabs: `Home` | `Orders` | `Stock` | `Profile`)

#### Distributor Tab 1: `Home` (`DistributorHomeScreen`)
- **Screen Goal:** Daily command center showing parity-accurate order metrics (`orders = pending + delivered`), low stock alert banner, and quick shortcuts.
- **Top Bar Controls:** Greeting `Kailas Enterprise` + IST date + Refresh `↻`.
- **Filter Dropdown Options:** None (summary home).
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ Kailas Enterprise                       [↻]  │
│ Thu, 3 Dec 2026                              │
├──────────────────────────────────────────────┤
│ TODAY'S ORDERS (Orders = Pending + Delivered)│
│ ┌────────────┐ ┌────────────┐ ┌────────────┐ │
│ │ Total: 10  │ │ Pending: 4 │ │ Deliv: 6   │ │
│ │ ₹14,200    │ │ (1 partial)│ │ ₹8,900     │ │
│ └────────────┘ └────────────┘ └────────────┘ │
│                                              │
│ ⚠ 3 items below low stock alert  [Order now] │
│                                              │
│ RECENT OPEN ORDERS              [See all →]  │
│ ┌──────────────────────────────────────────┐ │
│ │ Shree Ganesh Store          [Part deliv] │ │
│ │ 3 Dec · 4 items · 36 bx          ₹4,320  │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
│   [Home*]    [Orders]    [Stock]   [Profile] │
└──────────────────────────────────────────────┘
```
- **Tap Actions:** KPI cards open `Orders` pre-filtered to Pending/Delivered; `Order now` opens `Stock -> Place stock order`; order rows open unified `OrderDetailSheet`.

#### Distributor Tab 2: `Orders` (`DistributorOrdersScreen`)
- **Screen Goal:** Accept, decline, adjust, deliver (full or partial, stock-gated), or undo delivery batches on retail orders.
- **Top Bar Controls:** Utility row: `[🔍 Search shop…]` + `[📅 3 Dec 2026 ▾]` + `[Filter ▾]` (NO preset chips, NO scope/status pill rows!).
- **Filter Dropdown Options (`MultiFilterSheet`):**
  - **Status:** `[ ] Placed`, `[ ] Accepted`, `[ ] Partially delivered`, `[ ] Delivered`, `[ ] Declined`.
  - **Salesman:** Multi-select checkboxes.
  - **Quick View:** `[ ] Open orders only (all dates)`.
- **Main Content Layout:** Summary strip (`10 active orders · Pending 4 · Delivered 6`) + Unified **`OrderCard`** list (25/page auto-paging).
- **Tap Actions / Detail Sheets:**
  - Tap card -> unified **`OrderDetailSheet`** (numbered items + qty/rate/line total + grand total).
  - **`[Deliver]`** -> opens **`DeliverOrderModal`** (`AppSheet`, grouped by collection `sort_order`, shows on-hand stock per item, lets distributor deliver full or in-stock partial quantities cleanly).
  - **`[Undo batch]`** -> opens `AppDialog` with required reason.
  - **`[Accept]`** / **`[Decline]`** / **`[Reopen]`** / **`[Adjust]`** / **`[WhatsApp]`** in sticky footer/menu.
- **Primary CTA Placement:** `[Deliver]` (or `[Accept]` for newly placed orders) in `OrderDetailSheet` footer.

#### Distributor Tab 3: `Stock` (`DistributorStockScreen`)
Clean 3-segment switcher: **`My Stock`** | **`Order Stock`** | **`My Requests`**.
- **Top Bar Controls:**
  - *My Stock:* `[🔍 Search…]` + `[Filter ▾]` + `[Box | DZ]`.
  - *Order Stock:* Shared Grouped Catalogue (`ProductBrowser`) + Voice button + `[Box | DZ]` + sticky bottom cart bar (`5 items · ₹14,400 · [Review order]`).
  - *My Requests:* `[📅 All dates ▾]` + `[Filter ▾]`.
- **Filter Dropdown Options:**
  - *My Stock:* **Stock Status** (`[ ] Out of stock`, `[ ] Low stock`, `[ ] In stock`).
  - *My Requests:* **Status** (`[ ] Submitted`, `[ ] Received`, `[ ] Fulfilled`, `[ ] Cancelled`).
- **Main Content Layout (`My Stock`):**
```text
┌──────────────────────────────────────────────┐
│ [ My Stock* ] [ Order Stock ] [ My Requests ]│
├──────────────────────────────────────────────┤
│ [🔍 Search fragrance…] [Filter ▾]  [Box|DZ]  │
│ In stock: 34 · Low: 3 · Out: 4               │
│                                              │
│ ▾ Aura (6 items)            240 bx · 1 low   │
│   ┌────────────────────────────────────────┐ │
│   │ Chandanwood                     18 bx  │ │
│   │ Your rate: ₹115/bx  · Alert below: 20  │ │
│   │ [Update stock]      [Low stock alert]  │ │
│   └────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```
- **Tap Actions:** `[Update stock]` and `[Low stock alert]` open **`AppSheet`**; tapping any request in `My Requests` opens **`StockOrderDetailSheet`** (shows `"Placed by Admin"` badge if admin-created, numbered items with distributor's custom rates, and `[Edit]` / `[Cancel]` while `Submitted`).
- **Primary CTA Placement:** `[Review & place order]` sticky footer in `Order Stock`.

#### Distributor Tab 4: `Profile` (`DistributorProfileScreen`)
- **Screen Goal:** View business details, parity-accurate lifetime/monthly stats, assigned areas & salesmen, and monthly Salesman Visit Days calendar.
- **Top Bar Controls:** Title `Profile` + `[Refresh]`.
- **Main Content Layout:** Business Card -> Order Stats Card (`Total = Pending + Delivered`) -> Assigned Areas & Salesmen -> **Salesman Visit Days Calendar** (`[◀ Dec 2026 ▶]`, tap day to see visits/orders count) -> Account (`Change Password`, `Sign Out`).

---

### PART C — SALESMAN ROLE (`Dashboard` — 5 Bottom Tabs: `Home` | `Shops` | `Orders` | `Products` | `More`)

#### Salesman Tab 1: `Home / Today` (`HomeScreen`)
- **Screen Goal:** Start the workday (select today's distributor, mark attendance), see today's orders/visits & offline drafts, and launch field actions in 1 tap.
- **Top Bar Controls:** Greeting `Good morning, Ketanbhai` + IST date + Tracking indicator badge (`GPS active` / `Off hours`).
- **Main Content Layout:**
```text
┌──────────────────────────────────────────────┐
│ Good morning, Ketanbhai            [GPS ●]   │
│ Thu, 3 Dec 2026                              │
├──────────────────────────────────────────────┤
│ Today's distributor: [Kailas Enterprise ▾]   │
│ Attendance: [Present ✓]   (Admin locked: —)  │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ Today: 6 orders · ₹8,450 · 2 visits      │ │
│ │ [View today's sheet →]                   │ │
│ └──────────────────────────────────────────┘ │
│                                              │
│ [+ Take order]   [+ Add shop]   [Log visit]  │
│                                              │
│ PENDING OFFLINE DRAFTS (if any)              │
│ • Patel Kirana · ₹1,440        [Retry now]   │
│                                              │
│ RECENT ORDERS (3)                            │
│ • Shree Ganesh Store · ₹4,320   [Placed]     │
└──────────────────────────────────────────────┘
│ [Home*] [Shops] [Orders] [Products]  [More]  │
└──────────────────────────────────────────────┘
```
- **Primary CTA Placement:** `[+ Take order]` prominent primary button right above the fold.

#### Salesman Overlay: `Take order` (`BookingScreen`)
- **Screen Goal:** Fastest possible field order booking using the Shared Grouped Catalogue, Voice entry, DZ/Box toggle, optional free scheme/price edit, GPS tag, and offline draft safety.
- **Top Bar Controls:** `[← Back]` `Take order` + `[🎤 Voice]` + `[Box | DZ]`.
- **Main Content Layout:**
  1. Shop picker (`Shree Ganesh Store`) + Distributor (`Kailas Enterprise`).
  2. **`ProductBrowser`** (grouped by `sort_order`, sanitized fragrance names, `[- qty +]` stepper, `Assorted box` option per group, optional `Price / Free` link).
  3. **Sticky Bottom Cart Bar:** `4 items · 36 bx · ₹4,320   [Review order →]`.
- **Tap Actions:** `[Review order →]` opens **`OrderReviewSheet`** (`AppSheet`) with numbered item list, optional note, `[Place order]` CTA -> on success shows WhatsApp Slip share sheet.

#### Salesman Tab 2: `Shops` (`ShopsScreen`)
- **Screen Goal:** Find beat shops quickly by search, city/area, or GPS proximity (within 2 km), book/repeat orders, or add a new shop.
- **Top Bar Controls:** `Shops` + `[+ Add shop]` | Utility row: `[🔍 Search shop, phone…]` + `[Filter ▾]`.
- **Filter Dropdown Options (`MultiFilterSheet`):**
  - **City:** Multi-select city checkboxes.
  - **Area:** Multi-select area checkboxes.
  - **Proximity:** `[ ] Nearby within 2 km (GPS)`.
- **Main Content Layout:** Shop cards showing Shop Name, Area/City, Phone, Distance (if nearby), and clean 2-button row: **`[Take order]`** + **`[Repeat last]`** (plus tap card -> **`ShopQuickSheet`** with Call, Log Visit, Pin GPS, Recent Orders).
- **Primary CTA Placement:** `[+ Add shop]` (top right, opens `NewShopSheet` via `AppSheet`).

#### Salesman Tab 3: `Orders` (`OrdersScreen`)
- **Screen Goal:** Review own booked orders for any date/range with unified numbered details, edit/cancel pending orders, repeat orders, or share WhatsApp slips.
- **Top Bar Controls:** Utility row: `[🔍 Search shop…]` + `[📅 3 Dec 2026 ▾]` + `[Filter ▾]` (replaces `OrderDateBar` preset chips and scope pills!).
- **Filter Dropdown Options (`MultiFilterSheet`):**
  - **Status:** `[ ] Placed`, `[ ] Accepted`, `[ ] Partially delivered`, `[ ] Delivered`, `[ ] Declined`, `[ ] Cancelled`.
- **Main Content Layout:** Summary strip (`6 orders · ₹8,450`) + Unified **`OrderCard`** list (25/page auto-paging).
- **Tap Actions:** Tap card -> unified **`OrderDetailSheet`** (numbered items, rates, line totals, Grand Total, `[Edit]`, `[Cancel]`, `[Repeat order]`, `[WhatsApp]`).

#### Salesman Tab 4: `Products` (`ProductsScreen`)
- **Screen Goal:** Quick reference catalog grouped by collection (`sort_order`) showing MRP and retailer rates.
- **Top Bar Controls:** `[🔍 Search fragrance…]` + `[Box | DZ]`.
- **Main Content Layout:** Read-only `ProductBrowser` grouped by collection (zero clutter, zero blank/`"undefined"` items).

#### Salesman Tab 5: `More` (Attendance, Pay & Profile)
Clean menu rows:
- **`Attendance Calendar`** (`AttendanceScreen`): Monthly grid `[◀ Dec 2026 ▶]`, tap day for order breakdown (`orders = pending + delivered`), mark today's attendance (shows lock notice if Admin edited).
- **`My Pay & Allowance`** (`PayScreen`): Explicit monthly breakdown card (`Payable days × Daily rate = Earned allowance`, `Paid`, `Remaining`, excluding cancelled payouts) + Payout History list.
- **`Tracking Status`**: Shows Android GPS consent & IST work hours window.
- **`Change Password`** (`ChangePasswordScreen` in `AppSheet`) & **`Sign Out`**.

---

## Section 4: Strict Implementation Checklist (Execute ONLY After User Approval)

### Phase 1 — Shared Design System Primitives (`C:\pp\src\ui\`)
- [ ] Create **`AppSheet.tsx`** and **`AppDialog.tsx`** using `useSafeAreaInsets()` (`maxHeight: H - insets.top - 24`, drag handle, sticky header, `KeyboardAvoidingView`, sticky footer).
- [ ] Create **`MultiFilterSheet.tsx`** + **`FilterButton.tsx`** (checkbox sections, inline search for long lists, `Reset` + `Apply (N)`, zero `"All"` buttons).
- [ ] Create **`CalendarDateButton.tsx`** + **`CalendarRangeModal.tsx`** (single day + start-to-end range picker in IST, `Today` / `All dates` footer; retire `OrderDateBar.tsx` preset chips).
- [ ] Create unified **`OrderCard.tsx`** and **`OrderDetailSheet.tsx`** (numbered items with qty/unit/rate/line total, subtotal, discount, Grand Total, delivery batches, role-scoped footer actions).
- [ ] Update plain-language labels across `format.ts` and shared UI (`Low stock alert`, `Pending approval`, `Assorted box`, `Stock count`, `Cancel payout`, `Company sales`, `Retail sales`).

### Phase 2 — Minimal Backend Additions (1 Small Migration + PGlite Test)
- [ ] Extend `admin_list_shops` to include **`orders_total`** (active retail net sum from `private.retail_order_metrics`) alongside `orders_count`, and add optional `p_retailer uuid` filter to `admin_list_orders` so `ShopDetailSheet -> View all orders →` filters cleanly by shop.
- [ ] Add `admin_shop_order_summary(p_retailer)` (or return recent 5 orders + lifetime totals via `admin_list_orders(p_retailer)`).
- [ ] Add PGlite test assertions for `orders_total` and `p_retailer` filtering; verify zero regressions on existing 5 suites.

### Phase 3 — Admin Screen Rollout (Fixing Every Reported Bug)
- [ ] **`AdminShopsScreen.tsx`:** Replace 6 filter pills (including duplicate `"All"`/`"All"`) with `FilterButton` + `MultiFilterSheet`; display `orders_count` + `orders_total` cleanly (no stray dots); add tappable **`ShopDetailSheet`** with recent orders & `[View all orders →]`; migrate `ShopEditorModal` to `AppSheet`.
- [ ] **`AdminDistributorsScreen.tsx`:** Migrate `AddDistributorModal`, `EditDistributorModal`, `Areas`, `Salesmen`, `Login` modals to **`AppSheet`** (fixes top-of-screen clipping!); replace chip rows & `OrderDateBar` with `CalendarDateButton` + `FilterButton`; add **`DistributorDetailSheet`**.
- [ ] **`AdminStockScreen.tsx`:** Collapse 5 distributor sub-tabs into clean Product view + top action buttons (`+ Order stock`, `Adjust stock`, `History`); add direct **`[Edit rate]`** (`DistributorRateSheet` with inline history) and **`[Low stock alert]`** right inside every expanded product row (e.g., *Chandanwood*); replace `Set reorder` everywhere.
- [ ] **`AdminOrdersScreen.tsx` & `AdminStockOrdersScreen.tsx`:** Replace all status/audit pills & `OrderDateBar` with `CalendarDateButton` + `FilterButton`; adopt unified `OrderCard` + `OrderDetailSheet`; wire `shopId` filter seed from Shops.
- [ ] **`AdminHomeScreen.tsx`, `AdminTeamScreen.tsx`, `AdminCatalogScreen.tsx`, `AdminSettingsScreen.tsx`:** Apply `CalendarDateButton`, `FilterButton`, `AppSheet`, and plain business vocabulary.

### Phase 4 — Distributor & Salesman Rollout
- [ ] **`DistributorOrdersScreen.tsx` & `OrdersScreen.tsx`:** Replace `OrderDateBar` & status pills with `CalendarDateButton` + `FilterButton`; adopt unified `OrderCard` + `OrderDetailSheet`.
- [ ] **`DistributorStockScreen.tsx`:** Rename `Set reorder` -> `Low stock alert`, replace filter pills with `FilterButton`, migrate stock modals to `AppSheet`.
- [ ] **`ShopsScreen.tsx`, `BookingScreen.tsx`, `HomeScreen.tsx`:** Apply `FilterButton` (City/Area/Nearby), `AppSheet` for `NewShop` & `OrderReview`, and consistent plain labels.

### Phase 5 — Honest 5-Environment Verification Gate & Consolidated APK (`AGENTS.md` Section D)
- [ ] Update the persistent **5-Environment Test Evidence Matrix** in `docs/requirements-traceability.md` reporting observed status across all 5 environments: **(1) Real Android hardware, (2) Android emulator, (3) Browser/web, (4) PostgreSQL / PGlite, (5) What remains untested**.
- [ ] `npm run typecheck` (0 errors) + all PGlite SQL suites PASS.
- [ ] Physical Android visual check (small & tall/notched screens) verifying: zero clipped modals, zero duplicate `"All"` buttons, zero date preset chip rows, direct rate editing on *Chandanwood*, `ShopDetailSheet` / `DistributorDetailSheet` / `SalesmanDetailSheet` completeness, `en`/`gu`/`hi` language switching, and unified numbered `OrderDetailSheet` across all 3 roles.
- [ ] Build **ONE consolidated release APK** only after the full approved scope passes verification (never build intermediate APKs).
