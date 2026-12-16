# PrayPure Connect — UI/UX Design System Specification

**Governing Standards:** `AGENTS.md` (Sections A–D)  
**Target Platform:** Expo / React Native (`com.praypure.connect`) — optimized first for inexpensive, small-screen Android phones (360dp width, one-handed thumb reach, variable 3G/4G networks) with responsive tablet/desktop web adaptation (`>= 900px`).  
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

## Reusable Component System (All 20 Mandatory Components)

Every component below specifies **Anatomy**, **State & Behavior**, **Keyboard / Touch / Edge Cases**, **Error / Loading / Offline**, **Accessibility**, and **Mobile vs Desktop Adaptation**.

---

### 1. App Header (`AppHeader`)
- **Anatomy:** Left optional `BackButton` (`44×44dp`) -> Title (`20sp`, Bold, `numberOfLines={1}`) + optional single-line Subtitle (`13sp`, muted, e.g., IST date or active shop scope) -> Right slot (max 1 Primary CTA button OR 1 Refresh icon + 1 compact action).
- **Behavior & States:**
  - Respects `insets.top` (never overlaps Android status bar or camera cutout).
  - Height: `56dp` compact single-row (`64dp` with subtitle).
  - When a screen is filtered by a drilled-in entity (e.g., `Orders · Shree Ganesh Store`), displays a compact scope pill with `✕` clear icon to return to unfiltered view.
- **Keyboard / Touch / Edge Cases:** Truncates long shop/distributor names with middle/tail ellipsis so right CTA never wraps or clips on `360dp` screens. Hardware back on Android invokes `onBack` identically to tapping `←`.
- **Accessibility:** Title carries `accessibilityRole="header"`; Back button carries `accessibilityLabel={t('common.back')}`.
- **Mobile vs Desktop:** Full-width sticky top bar on mobile; on desktop (`>= 900px`) aligns cleanly to the right of `DesktopNav` with generous horizontal padding (`24px`).

---

### 2. Bottom Navigation (`BottomNav`)
- **Anatomy:** Fixed bottom tab bar anchored above `insets.bottom` (`height: 60dp + insets.bottom`), white/paper surface, top `1dp` border (`colour.line`). Each tab item has a `22dp` Lucide icon + `11sp` bold label + optional numeric badge dot (`<= 99+`).
- **Role Configurations (Strictly Scoped):**
  - **Admin (5 tabs):** `Home` | `Stock` | `Orders` | `Team` | `Manage`
  - **Distributor (4 tabs):** `Home` | `Orders` | `Stock` | `Profile`
  - **Salesman (5 tabs):** `Home` | `Shops` | `Orders` | `Products` | `More`
- **Behavior & States:**
  - Active tab uses `colour.brand` icon + bold label + subtle top indicator pill (`3dp × 28dp`).
  - Tapping the already-active tab scrolls its primary list smoothly to top (or resets sub-screen back to tab root after confirmation if dirty).
  - Automatically hidden when software keyboard is open on Android (`windowSoftInputMode="adjustResize"`) or when a full-screen workflow (`BookingScreen`, `EditOrderScreen`) is active.
- **Touch / Accessibility:** Minimum touch target `64dp × 56dp` per tab; `accessibilityRole="tab"`, `accessibilityState={{ selected }}`.
- **Mobile vs Desktop:** Shown at viewport width `< 900px`; hidden at `>= 900px` in favor of `DesktopNav`.

---

### 3. Desktop Navigation (`DesktopNav`)
- **Anatomy:** Left vertical sidebar rail (`228px` expanded on `>= 1100px`; `72px` icon+tooltip rail on `900–1099px`) showing PrayPure Connect brand header, active user name + role pill, exact same role tabs as `BottomNav`, active language toggle (`EN | ગુ | हि`), and Sign Out at bottom.
- **Behavior & States:**
  - Mirrors `BottomNav` routes 1-to-1 (same single app, zero divergent web routes — complies with `AGENTS.md` A2).
  - Keyboard focusable (`Tab` / `Enter` / `Space`) with visible focus ring.
- **Responsive Content Shell:** Content area to the right caps readable form widths at `720px` and expands dashboards/lists cleanly into 2-column grids (`>= 1024px`) while preserving mobile cards underneath.

---

### 4. Search Field (`SearchField`)
- **Anatomy:** Single-row input (`height: 44dp`, `borderRadius: 10dp`, `colour.white` fill, `1dp colour.outline` border) containing leading search icon (`18dp`), `TextInput`, and trailing `✕` clear button (`40×40dp` hit area) shown only when `value.length > 0`.
- **Behavior & States:**
  - **Debounce:** `300ms` debounced query callback for server RPCs; instant clear when tapping `✕` (cancels pending debounce).
  - **Keyboard submit:** `returnKeyType="search"`; tapping Search on keyboard immediately fires query without waiting for debounce and dismisses keyboard.
  - **Focus state:** Border shifts to `2dp colour.brand`.
- **Edge Cases & Empty State:** Trims leading/trailing whitespace before querying; when `query` yields 0 results, list displays `"No matches for '<query>'"` + `[Clear search]` quiet button.
- **Accessibility:** `accessibilityRole="search"`, `accessibilityLabel` describing scope (e.g., `"Search shops by name, area, or phone"`).

---

### 5. Filter Dropdown (`FilterButton` + `MultiFilterSheet` — B1)
- **Rule:** Replaces **every** horizontal pill row, status chip bar, and duplicate `"All"` button across the entire app.
- **Trigger (`FilterButton`):**
  - Compact `40dp` tall button (`minWidth: 88dp`, `paddingHorizontal: 12dp`, `borderRadius: 10dp`) sitting on the utility row beside `SearchField` / `CalendarDateButton`.
  - Inactive (`activeCount === 0`): outline style `[Filter ▾]`.
  - Active (`activeCount > 0`): filled `colour.brand` style `[Filter · 2 ▾]`.
- **Sheet (`MultiFilterSheet`, built on `AppSheet`):**
  - Renders grouped filter categories (e.g., **Order Status**, **Approval**, **Distributor**, **Salesman**, **City**, **Audit Flags**).
  - **Multi-select checkboxes:** Every option row is `>= 48dp` tall with leading checkbox (`[ ]` / `[✓]`), plain-language label, and optional count.
  - **Zero `"All"` buttons:** Leaving all checkboxes in a group unchecked means "All" (visually hinted as `"All (default)"` in section header when 0 checked).
  - **Long lists (`> 8` items, e.g., Distributors/Cities/Shops):** Inline `SearchField` filters that section locally without closing the sheet.
  - **Deferred Apply (Mandatory B1):** Toggling checkboxes mutates **local draft state ONLY**. Closing via backdrop/`✕` discards uncommitted edits. Network fetch fires **ONLY when the user taps `[Apply]`** (labeled `Apply (N)` when filters are active, or `Apply` when cleared).
  - **Sticky Footer:** `[Reset]` (unchecks all local draft checkboxes; user still taps `Apply` or `Reset & Apply` clearly) + `[Apply (N)]` (primary CTA).
- **Optional Active Summary Strip:** When `activeCount > 0`, displays ONE single-line muted strip beneath the toolbar (`Filtered: Pending approval, Kailas Enterprise · Clear`) — never multi-line chip sprawl.

---

### 6. Calendar Date / Range Picker (`CalendarDateButton` + `CalendarRangeModal` — B2)
- **Rule:** **ZERO preset chip rows** (`Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`, `Last month`, `This year`) anywhere in PrayPure Connect.
- **Trigger (`CalendarDateButton`):**
  - Compact `40dp` tall pill/button (`borderRadius: 10dp`) showing calendar icon + active date text + `▾`:
    - Single day: `📅 3 Dec 2026 ▾`
    - Date range: `📅 1–3 Dec 2026 ▾` (or `📅 28 Nov – 3 Dec 2026 ▾`)
    - Unbounded (when allowed): `📅 All dates ▾`
- **Modal (`CalendarRangeModal`, built on `AppDialog` / `AppSheet`):**
  - **Header:** Mode switch `[Single day | Date range]` (hidden on strictly single-day screens like `Today's Sheet` or `Locations`).
  - **Month Navigator:** `[◀]` `December 2026` `[▶]` (`▶` disabled for future months beyond current IST month).
  - **Calendar Grid (`CalendarGrid` upgraded):**
    - All dates anchored strictly to **`Asia/Kolkata` (IST)**.
    - Future dates (`> kolkataDay()`) disabled (`opacity: 0.35`, non-tappable).
    - *Single day mode:* Tap any valid day -> highlights solid `colour.brand` circle.
    - *Date range mode:* 1st tap sets `start` (highlights start circle); 2nd tap sets `end` (auto-swaps if tapped before `start`, highlights solid start/end caps + `colour.accent` connecting span); 3rd tap resets to a new `start`. Displays explicit preview line above footer: `From: 1 Dec 2026 → To: 3 Dec 2026`.
  - **Sticky Footer:** `[Today]` (jumps selection to `kolkataDay()`), optional `[All dates]` (only where unbounded queries are permitted), and `[Apply]` (commits selection and triggers single query).
- **Accessibility:** Every day cell `>= 44×40dp` with full spoken date (`"3 December 2026, selected"`).

---

### 7. Expandable Grouped Product Catalogue (`ProductBrowser` — B3 Golden Rule)
- **Scope:** Mandatory across **ALL 11 product flows** (Salesman booking, Repeat & edit order, Distributor stock, Distributor replenishment, Retail delivery, Admin warehouse, Admin stock adjustment, Admin ordering on behalf of distributors, Distributor-specific pricing, Catalogue management, Stock transfers & production receipts).
- **Anatomy:**
  - Optional top `SearchField` + optional `VoiceOrderButton`.
  - **Collection Group Card (`product_collections` ordered strictly by `sort_order`):**
    - Header (`minHeight: 56dp`): Optional authentic PrayPure collection thumbnail (`44×44dp`, ONLY when real owner-supplied asset exists — never AI-faked packaging) + Collection Name (`16sp` bold) + plain subtitle (`6 fragrances · 2 selected` or `240 bx · 1 low`) + chevron `▸` / `▾`.
    - Expanded Body: Indented fragrance rows (`products`), plus optional **`Assorted box`** row (formerly `Mix`) where mix ordering is enabled.
- **Behavior & States:**
  - All groups start collapsed by default (except when `search` is active or `VoiceOrderButton` pins a matched collection) — **41 products are NEVER dumped as a flat ungrouped list**.
  - Sanitization: Any product with empty/null/`"undefined"` fragrance or collection name is filtered out before rendering (`safeText()`).
  - **Contextual Action Slot (B7):** When rendered in Distributor Stock context, each fragrance row displays direct inline action buttons (`[Edit rate]`, `[Low stock alert]`, `[Add/remove stock]`).
- **Offline / Error:** Uses cached catalogue when offline during field booking; shows `ListError` with `[Try again]` on initial fetch failure.

---

### 8. Quantity Stepper with Configurable Units (`QuantityStepper` — B3)
- **Anatomy:** Single compact horizontal control (`height: 44dp`, `borderRadius: 10dp`, `1dp colour.outline`):
  `[ − ]  |  [ Editable Qty ]  |  [ + ]  |  [ Box ▾ ]`
- **Unit Choices:**
  - Always available: **`Box`** (`1 box`) and **`DZ`** (`12 boxes`, always labeled `"DZ"` in English UI — never `"Dozen"`).
  - Conditionally available: **`Carton`** (`products.carton_quantity` boxes) whenever `carton_quantity > 0` is configured for that product.
- **Behavior & Unit-Preservation Math (CRITICAL):**
  - Underlying canonical state is ALWAYS integer **boxes** (`units: number`).
  - Stepping `+` / `−` increments/decrements by `1 × unitFactor` (`1` for Box, `12` for DZ, `carton_quantity` for Carton), clamping cleanly at `>= 0` (and `<= maxAvailable` in stock-gated delivery/transfer modes with inline `"Only X bx available"` feedback).
  - **Switching units preserves exact underlying boxes:** e.g., `24 boxes` switched to `DZ` displays `2 DZ`; switched to `Carton` (when `carton_quantity = 24`) displays `1 Carton`; if `18 boxes` is switched to `DZ`, displays `1.5 DZ` (decimal-pad editable, rounded cleanly to integer boxes on edit).
  - Typing directly uses `keyboardType="decimal-pad"` (or `"number-pad"` in Box mode); clearing field sets `0`; tapping field auto-selects existing value for fast 1-hand overwrite.
- **Touch Targets:** `−` button `44×44dp`, input `48×44dp`, `+` button `44×44dp`, unit picker `>= 54×44dp` (opens compact inline/popover choice list `Box` / `DZ` / `Carton`).

---

### 9. Product Price Display (`ProductPriceLine`)
- **Anatomy:** Single compact metadata line directly under Fragrance Name (plus right-aligned live line total when `qty > 0`):
  - Standard context: `MRP ₹150 · Rate ₹120/bx` | Right: `₹2,880`
  - Distributor custom rate context: `MRP ₹150 · Custom ₹115/bx` *(small warm badge `Custom`, muted `Std ₹120`)*
  - Salesman negotiated / free line: `₹110/bx (Edited from ₹120)` or `[Free · ₹0]` badge.
- **Behavior:** Live-recalculates line total (`boxes × effective_rate`) on every stepper change; never displays `NaN`, `undefined`, or blank `₹`.

---

### 10. Inline Distributor Rate Editor (`DistributorRateSheet` — B7)
- **Trigger:** Tapping `[Edit rate]` directly on any fragrance row (e.g., *Chandanwood*) under `Admin -> Stock -> Distributors` or `Distributor Detail -> Stock & Rates`.
- **Anatomy (built on `AppSheet`):**
  1. **Context Header:** `Chandanwood · Aura` | Subtitle: `Kailas Enterprise (Custom rate)`
  2. **Reference Strip (read-only):** `MRP: ₹150/bx` · `Standard distributor rate: ₹120/bx` · `Current rate: ₹115/bx`
  3. **Editable Rate Field:** `Rate for Kailas Enterprise (₹ per box)` with `decimal-pad` keyboard, live preview per `DZ` (`₹1,380/DZ`) and per `Carton` (if configured), plus optional `Reason / Note` input.
  4. **Reset Action:** `[Reset to standard rate (₹120/bx)]` quiet button (shown only when a custom override exists; requires 1-tap confirmation).
  5. **Inline Price History (`distributor_price_history`):** Compact collapsible list of the last 5 changes for *this distributor + this product* (`Date · Old → New · Changed by · Note`).
  6. **Sticky Footer:** `[Cancel]` + `[Save rate]` (writes atomically via `admin_set_distributor_prices`, strictly isolated to this distributor).
- **Validation & Edge Cases:** Rejects `< 0` or non-numeric values; warns (without blocking) if rate > MRP; preserves historical orders untouched (`AGENTS.md` C4).

---

### 11. Order Card (`OrderCard` — B4)
- **Rule:** Single unified list card across Admin Orders, Shop Detail, Distributor Detail, Salesman Detail, Distributor Orders, Salesman Orders, and Stock Requests.
- **Anatomy:**
```text
┌──────────────────────────────────────────────┐
│ Shree Ganesh General Store    [● Part deliv] │  <- Line 1: Shop/Customer + StatusBadge
│ PP-202612-0042 · 3 Dec, 2:15 PM              │  <- Line 2: Order Ref + IST Date
│ Kailas Enterprise · Navrangpura · Ketanbhai  │  <- Line 3: Distributor · Area · Salesman
│ 4 items · 36 bx                    ₹4,320    │  <- Line 4: Summary + Prominent Grand Total
│ Delivered ₹2,400 · Remaining ₹1,920          │  <- Line 5 (only if partially delivered)
└──────────────────────────────────────────────┘
```
- **Behavior & States:**
  - Entire card is tappable (`minHeight: 88dp`, subtle pressed opacity `0.85`) -> opens `OrderDetailSheet`.
  - Replenishment Stock Order variant shows Distributor name on Line 1, `SO-202612-0012` on Line 2, optional `"Placed by Admin"` pill on Line 3, and Grand Total on Line 4.
  - Zero stray separators (`·` only joins non-empty strings via `.filter(Boolean).join(' · ')`).

---

### 12. Itemized Order Detail (`OrderDetailSheet` — B4)
- **Anatomy (built on `AppSheet` — never a clipped raw modal):**
  1. **Header:** Shop / Distributor Name + Order Reference (`PP-202612-0042`) + `StatusBadge` + close `✕`.
  2. **Meta Card:** IST Date/Time, Distributor, Salesman, Area, tappable `[Call shop]` (`tel:`), tappable `[View GPS pin]`, order notes / status reason.
  3. **Numbered Itemized Table (`ITEMS`):**
     - Each row numbered (`1.`, `2.`, …): **Collection · Fragrance** (or `Assorted box · Collection`), **Quantity & Unit** (`2 DZ (24 bx)`), **Rate** (`₹120/bx` or `Free`), **Free Qty tag** (when applicable), **Line Total** (`₹2,880`), and per-line **Delivery progress** (`Delivered 12/24 bx`) when partially fulfilled.
     - **Totals Footer inside card:** `Subtotal`, `Discount` (if > 0), bold **`GRAND TOTAL`**, plus explicit **`Delivered: ₹X · Remaining: ₹Y`** bar whenever `delivered_amount > 0 && remaining_amount > 0`.
  4. **Delivery Batches (Collapsible/Inline when `deliveries.length > 0`):** Batch date, actor, delivered items/amount, and authorized `[Undo batch]` button (opens `ConfirmDialog` requiring reason).
  5. **Order History (Collapsible):** Chronological status & edit audit trail (`order_status_history` + `order_line_changes`).
  6. **Sticky Action Footer (Role-Scoped):**
     - *Primary CTA* (1 obvious action): e.g., `[Deliver]` (Distributor/Admin on open order), `[Fulfil & dispatch]` (Admin on stock request), `[Repeat order]` (Salesman on delivered order).
     - *Secondary Menu / Quiet Buttons:* `[Accept]`, `[Edit / Adjust]`, `[Decline / Cancel]`, `[Share WhatsApp (EN / ગુ / हि)]`.

---

### 13. Customer / Entity List Row (`EntityRow` — B5 & B9)
- **Rule:** Standardized tappable list card for **Shops**, **Distributors**, and **Salesmen** — guarantees clean 3-line hierarchy and **zero stray dots or empty labels**.
- **Anatomy:**
  - **Line 1:** Entity Name (`16sp` bold) + Right-aligned Primary Metric (`₹52,400` or Status Badge like `[Pending approval]`).
  - **Line 2:** Clean dot-joined metadata (`Navrangpura, Ahmedabad · 98XXXXXX01` or `Distributor: Kailas Enterprise`).
  - **Line 3:** Order Count & Value (`14 orders · ₹52,400` — or plain `"No orders yet"` when count is `0`) + trailing chevron `▸`.
- **Behavior:** Tapping anywhere on the row opens that entity's full **`ShopDetailSheet`**, **`DistributorDetailSheet`**, or **`SalesmanDetailSheet`** (B5). Secondary destructive actions (`Deactivate`) live inside the Detail Sheet, NOT cluttered as tiny buttons on every list row.

---

### 14. Financial Summary (`FinancialSummary`)
- **Anatomy:** Structured KPI cards built on canonical server metrics (`private.retail_order_metrics`, `stock_orders`, `private.company_stock_valuation()`, `credit_openings`, `payments`):
  - **Section Label + Floating `(i)` `InfoIcon`** (tapping `(i)` opens a compact floating popover that auto-closes in `10s` or on outside tap — never shifts card layout).
  - **Primary vs Secondary Separation:** Always clearly separated (`Company sales — Stock to Distributors` vs `Retail sales — Salesmen to Shops`).
  - **Parity Sub-line:** `Booked ₹X · Delivered ₹Y · Pending ₹Z` (strictly `orders = pending + delivered`).
  - **Credit & Valuation Variants:** Outstanding credit + Overdue highlight (`colour.error` with warning icon); Stock valuation at MRP/Cost with collapsible `[Breakdown ▾]` by warehouse & collection.
- **Tap-Through Rule:** Every summary KPI tile acts as a direct button opening the corresponding pre-filtered Orders / Stock Requests / Credit view.
- **Mobile vs Desktop:** 2-column compact pair on mobile (`360dp`); 3–4 column dashboard row on desktop (`>= 1024px`).

---

### 15. Status Presentation (`StatusBadge` — B8 & B10)
- **Rule:** Never rely on color alone — every status badge combines **semantic tinted background + high-contrast text + leading micro-icon/dot** AND uses **plain business wording**:

| DB Status | Plain Business Label | Icon | Visual Tone |
|---|---|---|---|
| `pending` (order) | `Placed` | Clock / Dot | Neutral Info (`#1f4f82` / `#e8f1fb`) |
| `approved` | `Accepted` | Check | Brand / Info (`#563b32` / `#efdfc5`) |
| `partially_delivered` | `Part delivered` | Half-circle | Amber Warning (`#9a5b00` / `#fef3db`) |
| `delivered` / `fulfilled` | `Delivered` / `Fulfilled` | Check-circle | Green Success (`#1b6e3c` / `#e7f5ec`) |
| `declined` / `cancelled` | `Declined` / `Cancelled` | X-circle | Red Error (`#9a2a23` / `#fdeceb`) |
| `submitted` / `received` (stock req) | `Submitted` / `Received` | Package | Info / Amber |
| `provisional = true` (shop) | `Pending approval` | Alert-dot | Amber Warning |
| `provisional = false` (shop) | `Verified` | Shield-check | Green Success |

---

### 16. Confirmation Dialog (`AppDialog` & `ConfirmDialog` — B6)
- **Anatomy:** Centered dialog over `rgba(28, 22, 18, 0.50)` backdrop, respecting `paddingTop: insets.top + 20` and `paddingBottom: Math.max(insets.bottom, 20)`. If body scrolls, `ScrollView` MUST use `contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}` so the card NEVER pins under the status bar.
- **Button Placement (Consistent Everywhere):**
  - Left: `[Cancel]` (quiet neutral).
  - Right: Primary `[Confirm / Save]` (`colour.brand`) OR Destructive `[Cancel order / Undo delivery / Deactivate]` (`colour.error` fill, white text).
- **Mandatory Reason Rule:** Reversals (`Undo delivery`, `Undo fulfilment`), cancellations (`Cancel order`, `Decline order`, `Cancel payout`), and attendance admin edits require a non-empty `Reason` text field (`Confirm` button disabled until trimmed length >= 3; `KeyboardAvoidingView` keeps input and buttons visible above keyboard).

---

### 17. Bottom Sheet & Full-Screen Form (`AppSheet` & Dedicated Form Threshold — B6)
- **When to use `AppSheet`:** All filters, entity detail sheets, Add/Edit Distributor, Add/Edit Shop, Edit Rate, Low Stock Alert, Record Payout, Order Detail, Delivery Checklist.
  - Anchored to bottom (`justifyContent: 'flex-end'`), `maxHeight: windowHeight - insets.top - 24` (**guaranteed minimum 24dp top clearance below status bar/notch**).
  - Top **drag handle** (`36×4dp`, centered, `colour.outline`).
  - **Sticky Header:** Bold title + optional subtitle + `44×44dp` close `✕`.
  - **Scrollable Body:** `KeyboardAvoidingView` (`behavior="padding"` on iOS; dynamic `useKeyboardHeight()` bottom padding on Android) + `keyboardShouldPersistTaps="handled"`.
  - **Sticky Footer:** Anchored above `Math.max(insets.bottom, 14)` with consistent `[Cancel]` (left) + `[Save / Primary CTA]` (right).
- **When to use Dedicated Full-Screen Form:** Multi-step catalogue workflows (`BookingScreen`, `EditOrderScreen`) where the full viewport is needed for product browsing + sticky bottom cart bar. Must still render inside root `SafeAreaView` with `AppHeader` + sticky bottom bar.
- **Desktop Adaptation (`>= 900px`):** `AppSheet` renders as a centered modal card (`maxWidth: 560px`, `maxHeight: 85vh`) or right-hand slide-over drawer (`480px` wide) for detail views so forms never stretch awkwardly across widescreen monitors.

---

### 18. Loading, Empty, Error & Offline States (`StateView` & `OfflineBanner`)
- **Initial Loading:** Subtle skeleton placeholders or centered spinner + plain label (`"Loading orders…"`). Never flash `"No orders found"` while `loading === true`.
- **Empty State:** Plain friendly explanation + contextual recovery CTA:
  - Unfiltered empty: `"No orders yet."` (+ `[+ Book order]` for Salesman).
  - Filtered empty: `"No orders match these filters."` + `[Clear filters]`.
- **Error State:** Plain-language error message (`errorMessage(err, fallback)` — never raw PostgreSQL stack traces) + `[Try again]` (`48dp` tall button).
- **Offline State (`OfflineBanner`):**
  - Persistent amber top strip whenever network is unreachable: `"No internet connection · Saved orders will sync when online"`.
  - Salesman booking automatically queues into `SecureStore` (`offlineDraft.ts`) and displays a high-visibility `"1 order waiting to sync · [Retry now]"` card on `Home` with automatic retry on reconnect.

---

### 19. Pagination (`PagedListFooter`)
- **Rule:** Standard **25 rows per page** across `AdminOrdersScreen`, `AdminStockOrdersScreen`, `DistributorOrdersScreen`, `OrdersScreen`, `AdminShopsScreen`, and Stock History.
- **Top Count Indicator:** Always displays `"Showing 25 of 86 shops"` (or `"Showing 18 of 18 orders"`).
- **Auto-Load + Manual Fallback:** Triggers next page load automatically at `80%` scroll depth (guarded by `loadingMoreRef` + `Set` deduplication by `id`), AND displays an explicit `[Load more (25 remaining)]` button at the bottom in case scroll events fail on older Android WebViews/phones.
- **End-of-List State:** Subtle muted divider `"All 86 shops loaded"`.

---

### 20. Shared Language (`en`, `gu`, `hi`), Typography, Spacing & Touch-Target System (B10)
- **Shared Translation Resource (`src/i18n/`):**
  - `src/i18n/en.ts` (English), `src/i18n/gu.ts` (Gujarati — ગુજરાતી), `src/i18n/hi.ts` (Hindi — हिन्दी) + `I18nProvider` & `useT()` hook.
  - Language preference persisted to `profiles.language` (and cached locally in `SecureStore` so even Sign-In and offline screens open in the user's chosen language).
  - Switching language immediately updates: (1) all UI labels & plain status names, (2) default `VoiceOrderButton` locale (`en-IN` / `gu-IN` / `hi-IN`), and (3) default WhatsApp slip / day-sheet language (`orderSlip.ts` supports all 3: `en`, `gu`, `hi`).
  - *Invariant:* Product/fragrance names, shop names, and numbers (`₹`, `DZ`, `Box`) stay legible and consistent across scripts without clipping (`lineHeight` scaled `+2sp` for Devanagari & Gujarati ascenders/descenders!).
- **Typography Scale (Android-safe, respects system font scaling up to 1.3×):**
  - Screen Title: `20sp / 26lh`, Bold (`800`)
  - Section / Card Title: `16sp / 22lh`, Bold (`700–800`)
  - Body / Primary Value: `15sp / 21lh`, Regular/Semibold
  - Secondary Meta: `13sp / 18lh`, Regular (`colour.muted`)
  - Micro Badge / Tab Label: `11–12sp / 16lh`, Bold (`700`)
  - KPI Hero Number: `22–24sp / 28lh`, ExtraBold (`800`, `fontVariant: ['tabular-nums']`)
- **Spacing Grid:** `4 / 8 / 12 / 16 / 20 / 24dp` (`12dp` screen horizontal padding on `<= 380dp` phones, `16dp` on wider phones; `10–12dp` gap between cards).
- **Touch Target Floor:** **Every interactive element MUST be `>= 44×44dp`** (primary buttons `48dp` tall; compact icon buttons use `hitSlop` to guarantee `>= 44×44dp`).
- **Keyboard Discipline:** `phone-pad` for mobile numbers, `number-pad` / `decimal-pad` for boxes/rates/rupees, `email-address` for admin login, `returnKeyType="next"` / `"done"` chaining across form inputs.
