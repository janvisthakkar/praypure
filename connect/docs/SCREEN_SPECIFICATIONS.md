# PrayPure Connect — Complete Screen & Dialog Specifications

**Governing Standards:** `AGENTS.md` (Sections A–D), `UI_UX_DESIGN_SYSTEM.md` (20 Reusable Components), `SCREEN_INVENTORY.md`, `USER_JOURNEYS.md`, `requirements-traceability.md`  
**Coverage:** Every screen and significant dialog across **Shared/Auth (3)**, **Admin (16)**, **Salesman (10)**, and **Distributor (9)** — **38 full specifications**, each containing all **17 required sections**.

> **Schema Approval Legend:** Any backend field/RPC marked **`[Pending Schema Approval]`** maps directly to the 7 tracked gaps in `docs/requirements-traceability.md` (Gap 1: `distributor_price_history` audit view; Gap 2: `orders.order_number` / `stock_orders.order_number`; Gap 3: `stock_orders` partial receipt confirmation; Gap 4: `products.carton_quantity` in `catalogue()`; Gap 5: Payments & Credit ledger RPCs; Gap 6: Duplicate shop merge RPC; Gap 7: `profiles.language` & `src/i18n/`).

---

## PART 1: SHARED & AUTHENTICATION SCREENS

### 1.1 Sign-In Screen (`SignInScreen`)
1. **Screen name and role:** Sign-In (`SignInScreen`) — Unauthenticated (Shared across Admin, Distributor, Salesman).
2. **Screen purpose:** Authenticate user securely with phone/email + password or PIN, pick preferred UI language before sign-in, and route to the authenticated role shell.
3. **Exact navigation entry point:** App cold launch when no valid Supabase session exists, or after Sign Out / session expiry.
4. **Header content:** Centered PrayPure Connect logo mark, title `"PrayPure Connect"`, subtitle `"Field Sales & Stock"`, top-right compact language pill `[EN | ગુ | हि]`.
5. **Exact buttons and their positions:** Top-right Language toggle; Center form: `[Sign in]` full-width primary CTA (`48dp`); below CTA: `[Show/Hide password]` inline toggle inside password field, `[Forgot password? Contact Admin]` quiet help link.
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** Single centered `ScrollView` inside `SafeAreaView` + `KeyboardAvoidingView` (`maxWidth: 420px` on desktop) containing Brand header, Login ID (`phone` or `email`), Password input, inline error banner (if any), and Primary CTA.
8. **Information shown in every list row/card:** Not a list screen.
9. **Tap and navigation behavior:** Successful sign-in fetches `my_profile` + `catalogue()` and replaces stack with role root (`AdminHome`, `DistributorHome`, or `SalesmanHome`).
10. **Primary action:** `[Sign in]` (`colour.brand`, disabled with spinner while submitting).
11. **Secondary and destructive actions:** Language switcher (`en`/`gu`/`hi`, persisted locally in `SecureStore`); password visibility toggle. No destructive actions.
12. **Validation and error behavior:** Empty login/password shows inline field hint (`"Enter your phone number or email"`); invalid credentials show plain error (`"Incorrect phone/email or password"`); deactivated account shows `"Your account is inactive. Contact PrayPure Admin."`.
13. **Empty, loading and offline states:** Loading disables inputs and shows `"Signing in…"`; offline shows `OfflineBanner` (`"No internet connection. Connect to sign in."`).
14. **Role permissions:** Public unauthenticated entry; role resolved strictly from server `profiles.role` after Supabase Auth JWT validation.
15. **Required backend data and RPC:** Supabase `auth.signInWithPassword`, RPC `my_profile()`.
16. **Mobile and desktop behavior where applicable:** Full-screen parchment canvas (`#faf5e9`) on mobile; centered elevated card (`#fffcf6`, `maxWidth: 420px`) on desktop (`>= 900px`).
17. **Acceptance criteria:** Renders cleanly at `360×640` with software keyboard open without hiding `[Sign in]`; zero raw Supabase error codes shown; language toggle updates all labels immediately.

### 1.2 Role Shell & Navigation Frame (`AppShell`)
1. **Screen name and role:** Authenticated Shell (`AppShell`) — Admin, Distributor, Salesman.
2. **Screen purpose:** Provide consistent safe-area container, persistent `BottomNav` (mobile) or `DesktopNav` (desktop `>= 900px`), global `OfflineBanner`, and active language context (`I18nProvider`).
3. **Exact navigation entry point:** Post-authentication root wrapper.
4. **Header content:** Delegated per active screen (`AppHeader`).
5. **Exact buttons and their positions:** Bottom tab bar (mobile `< 900px`) or left vertical sidebar rail (desktop `>= 900px`): Admin (`Home`, `Stock`, `Orders`, `Team`, `Manage`), Distributor (`Home`, `Orders`, `Stock`, `Profile`), Salesman (`Home`, `Shops`, `Orders`, `Products`, `More`).
6. **Search, filter and calendar behavior:** Preserves per-tab filter/date state while switching tabs unless explicitly drilled into from an entity or alert.
7. **Main content structure:** Top `OfflineBanner` (when disconnected) -> Active Screen Viewport -> `BottomNav` (mobile) or Sidebar + Content Grid (desktop).
8. **Information shown in every list row/card:** Navigation tab icon (`22dp`), localized label (`11sp`), optional pending badge count (`<= 99+`).
9. **Tap and navigation behavior:** Tapping inactive tab switches immediately; tapping active tab scrolls to top or resets drill-down filter. Android hardware back returns from sub-screen/sheet before prompting exit on root.
10. **Primary action:** Tab switching (`>= 64×56dp` touch target).
11. **Secondary and destructive actions:** Desktop sidebar includes Language switcher & `[Sign out]` (opens `ConfirmDialog`).
12. **Validation and error behavior:** Session expiry intercepts 401/JWT errors and returns cleanly to `SignInScreen` with `"Session expired. Please sign in again."` while preserving any unsynced `offlineDraft` orders.
13. **Empty, loading and offline states:** Initial bootstrap shows PrayPure splash spinner; offline shows persistent amber `OfflineBanner`.
14. **Role permissions:** Renders ONLY the authenticated user's role shell; cross-role tabs are never mounted.
15. **Required backend data and RPC:** `my_profile()`, `catalogue()`, pending count summaries.
16. **Mobile and desktop behavior where applicable:** `< 900px`: `BottomNav`; `900–1099px`: `72px` compact rail; `>= 1100px`: `228px` expanded sidebar.
17. **Acceptance criteria:** Zero overlap with Android status bar, gesture bar, or soft keyboard; exact tab counts (5 / 4 / 5) per role.

### 1.3 Unified Itemized Order Detail Sheet (`OrderDetailSheet`)
1. **Screen name and role:** Itemized Order Detail (`OrderDetailSheet`) — Shared across Admin, Distributor, Salesman (Retail Orders & Stock Orders).
2. **Screen purpose:** Present complete, unambiguous, numbered order lines, pricing, free goods, delivery progress, delivery batches, audit timeline, WhatsApp slip sharing, and role-permitted actions.
3. **Exact navigation entry point:** Tapping any `OrderCard` in `AdminOrdersScreen`, `AdminStockOrdersScreen`, `DistributorOrdersScreen`, `OrdersScreen`, `ShopDetailSheet`, `DistributorDetailSheet`, or `SalesmanDetailSheet`.
4. **Header content:** Shop Name (or Distributor Name for stock orders), Order Reference (`PP-202612-0042` / `SO-202612-0012` **`[Pending Schema Approval Gap 2]`**), `StatusBadge`, and `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Header: `[✕]`; Meta card: inline `[Call]` (`tel:`) & `[Maps]` pills; Batch cards: `[Undo batch]` (authorized roles); Sticky footer: Primary CTA right (`[Deliver]` / `[Fulfil & dispatch]` / `[Repeat order]`), secondary actions left/overflow (`[Accept]`, `[Edit / Adjust]`, `[Decline / Cancel]`, `[Share WhatsApp]`).
6. **Search, filter and calendar behavior:** None (single record view).
7. **Main content structure:** Built on safe-area `AppSheet` (`min 24dp` top clearance) -> (a) Order Meta Card (IST date/time, Distributor, Salesman, Area, Notes, Status Reason, `"Placed by Admin"` pill if applicable), (b) Numbered `ITEMS` Card with Totals footer (`Subtotal`, `Discount`, bold `GRAND TOTAL`, `Delivered ₹X · Remaining ₹Y` bar), (c) `Delivery Batches` section (when > 0), (d) Collapsible `Order History` timeline.
8. **Information shown in every list row/card:** Per numbered item (`1.`, `2.`, …): Collection + Fragrance (or `Assorted box · Collection`), Quantity + Unit (`2 DZ (24 bx)`), Effective Rate (`₹120/bx` or `Free`), Free qty tag, Line Total (`₹2,880`), and per-line `Delivered X / Y bx` bar when partially delivered.
9. **Tap and navigation behavior:** `[Call]` launches dialer; `[Maps]` opens GPS pin; `[Deliver]` opens `DeliverOrderSheet`; `[Edit / Adjust]` opens `EditOrderScreen`; `[Undo batch]` / `[Cancel]` opens `ConfirmDialog` requiring reason; `[Share WhatsApp]` opens `WhatsAppSlipSheet` (`EN | ગુ | हि`).
10. **Primary action:** Role- & status-dependent single primary CTA (`[Deliver]` for open retail order; `[Fulfil & dispatch]` for open stock request; `[Repeat order]` for Salesman).
11. **Secondary and destructive actions:** `[Accept]`, `[Edit / Adjust]`, `[Share WhatsApp]`; Destructive: `[Decline]`, `[Cancel order]`, `[Undo batch]` (all require mandatory reason >= 3 chars).
12. **Validation and error behavior:** Server concurrency errors (`"Order was already updated"`) display plain banner and auto-refresh detail payload.
13. **Empty, loading and offline states:** Spinner while fetching full lines/batches; offline displays cached summary if available + disables mutation CTAs with `"Connect to update order"`.
14. **Role permissions:** Admin (view all, accept/deliver/fulfil/edit/cancel/undo); Distributor (assigned retail orders & own stock requests); Salesman (own booked orders, repeat, edit only while `pending`).
15. **Required backend data and RPC:** `admin_order_detail` / `distributor_order_detail` / `salesman_order_detail`, `admin_stock_order_detail`, `deliver_order_items`, `reverse_delivery_batch`, `distributor_accept_order`, `distributor_decline_order`, `cancel_order`, `admin_reverse_stock_order_fulfilment`.
16. **Mobile and desktop behavior where applicable:** Bottom sheet (`maxHeight: H - insets.top - 24`) on mobile; `560px` centered modal or right slide-over drawer on desktop.
17. **Acceptance criteria:** Every item is numbered; subtotal/discount/grand total match line sum; delivered + remaining equals grand total; zero raw UUIDs shown as order reference once Gap 2 lands; WhatsApp slip works in EN, GU, and HI.

---

## PART 2: ADMIN SCREENS & DIALOGS

### 2.1 Admin Home (`AdminHomeScreen`)
1. **Screen name and role:** Admin Home (`AdminHomeScreen`) — Admin (Tab 1 of 5).
2. **Screen purpose:** Daily executive pulse separating Primary vs Secondary sales, stock valuation, credit health, actionable alerts, and salesman performance.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Home` (default landing screen for Admin).
4. **Header content:** Title `"PrayPure Connect"`, Subtitle `"Admin overview"`, right-aligned `CalendarDateButton` (`📅 3 Dec 2026 ▾`) + Refresh button (`44×44dp`).
5. **Exact buttons and their positions:** Header: `[Calendar ▾]`, `[↻]`; Inside KPIs: floating `(i)` info icon per section; Inside Stock Value card: `[Breakdown ▾]` toggle; Alerts list: tappable rows; Quick actions strip: `[+ Order stock]`, `[+ Add shop]`, `[+ Add distributor]`.
6. **Search, filter and calendar behavior:** Single `CalendarDateButton` (Single day or Date range, IST, zero preset chips) controls all date-scoped KPIs & leaderboard. No search bar.
7. **Main content structure:** Pull-to-refresh `ScrollView`: (1) Action Alerts Card (Pending stock requests, Pending shop approvals, Low stock alerts), (2) **Primary Sales** (`Company sales — Stock to Distributors`: Ordered / Dispatched / Pending), (3) **Secondary Sales** (`Retail sales — Salesmen to Shops`: Booked / Delivered / Pending with `orders = pending + delivered` parity), (4) **Credit Overview** (`Company Receivable` + `Overdue` **`[Pending Schema Approval Gap 5]`**), (5) **Company Stock Valuation** (MRP / switchable basis + warehouse/collection breakdown), (6) **Salesman Leaderboard** (top performers in selected range).
8. **Information shown in every list row/card:** Alert row: Icon + plain label + count badge + `▸`; Leaderboard row: Rank, Salesman name, Order count, Delivered ₹, Booked ₹.
9. **Tap and navigation behavior:** Tapping any KPI or Alert switches directly to the corresponding tab with pre-applied filter (e.g., `Pending shop approvals` -> `Manage -> Shops` filtered to `Pending approval`; `Retail pending` -> `Orders` filtered to open statuses + same date range). Tapping a salesman row opens `SalesmanDetailSheet`.
10. **Primary action:** Tap-through from any Alert or KPI card.
11. **Secondary and destructive actions:** `(i)` info popover (auto-dismisses after 10s or outside tap); Refresh; Quick-add buttons. No destructive actions.
12. **Validation and error behavior:** Partial RPC error isolates to affected card with `[Try again]` without hiding other working cards.
13. **Empty, loading and offline states:** Skeleton KPI cards on first load; zero-sales day shows `₹0` cleanly (never blank/NaN); offline shows `OfflineBanner` + last cached view.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_dashboard_v2(p_from, p_to)`, `admin_stock_summary()`, `admin_low_stock_alerts()`, `private.company_stock_valuation()`, credit summary RPC **`[Pending Schema Approval Gap 5]`**.
16. **Mobile and desktop behavior where applicable:** 2-column KPI pairs on `360–412dp` mobile; 3-column executive grid + side-by-side Alerts & Leaderboard on desktop (`>= 1024px`).
17. **Acceptance criteria:** Primary and Secondary sales visually separated; `Booked = Delivered + Pending` holds identically across Home and Orders; `(i)` popover never shifts layout; zero preset date chips.

### 2.2 Admin Stock Hub — Company-Owned & Contractor-Held (`AdminStockScreen`)
1. **Screen name and role:** Admin Stock Hub (`AdminStockScreen`) — Admin (Tab 2 of 5).
2. **Screen purpose:** Unified stock management across 4 clean segments: **`Company-Owned`**, **`Contractor-Held`**, **`Distributor Stock`**, and **`Stock Requests`**.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Stock`.
4. **Header content:** Title `"Stock"`, right-aligned Primary CTA (`[+ Record stock]` on Company/Contractor, `[+ Order stock]` on Distributor/Requests).
5. **Exact buttons and their positions:** Top 4-way segmented bar (`Company-Owned` | `Contractor-Held` | `Distributor Stock` | `Stock Requests`); Utility row: `SearchField` + `[Filter ▾]` + `[History]` icon; Context action bar on Company/Contractor: `[Inward]`, `[Transfer]`, `[Stock count]`.
6. **Search, filter and calendar behavior:** `SearchField` filters collections/fragrances instantaneously; `[Filter ▾]` (`MultiFilterSheet`) filters by Warehouse, Collection, and `Low stock only` with deferred `[Apply]`. History drawer uses `CalendarDateButton`.
7. **Main content structure:** Summary strip (`Total boxes · Stock value at MRP · Low stock count`) -> Expandable grouped **`ProductBrowser`** (`product_collections` ordered by `sort_order`). Never a flat 41-product list.
8. **Information shown in every list row/card:** Collection header: Name, total boxes, low-stock count badge, `▸/▾`. Fragrance row: Name, MRP & trade rate, on-hand quantity (`240 bx · 20 DZ`), low-stock indicator, quick `[Add/remove]` button.
9. **Tap and navigation behavior:** Tapping collection expands/collapses fragrances; tapping `[Inward]` / `[Transfer]` / `[Stock count]` opens dedicated safe-area `AppSheet` (Spec 2.3); tapping `[History]` opens paginated stock ledger sheet.
10. **Primary action:** `[+ Record stock]` (opens Inward / Adjustment / Transfer selector).
11. **Secondary and destructive actions:** `[Stock count]` (reconciliation), `[History]`, `[Low stock alert]` per fragrance.
12. **Validation and error behavior:** Warehouse transfer blocks identical source/destination; removal exceeding balance blocked with `"Only X boxes available"`.
13. **Empty, loading and offline states:** Loading spinner; zero-match search shows `[Clear search]`; offline disables write actions with `OfflineBanner`.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_company_stock()`, `admin_warehouses()`, `admin_stock_summary()`, `admin_company_stock_history()`.
16. **Mobile and desktop behavior where applicable:** Single-column expandable groups on mobile; 2-column collection accordion with sticky side summary on desktop (`>= 1024px`).
17. **Acceptance criteria:** Uses shared `ProductBrowser` (B3); Company-Owned and Contractor-Held stock cleanly separated; zero flat lists; zero technical jargon (`ATP`, `Reconcile` replaced with plain terms).

### 2.3 Company Stock Action Dialogs — Inward, Transfer, Partial Dispatch & Stock Count (`CompanyStockActionSheets`)
1. **Screen name and role:** Company Stock Operation Sheets — Admin.
2. **Screen purpose:** Execute production inward receipts, company-to-contractor/warehouse transfers, partial or full warehouse dispatches for distributor requests, and physical stock counts cleanly inside safe-area sheets.
3. **Exact navigation entry point:** `[Inward]`, `[Transfer]`, `[Stock count]` on `AdminStockScreen`, or `[Fulfil & dispatch]` inside `OrderDetailSheet` for a Stock Request.
4. **Header content:** Operation title (`"Record production inward"` / `"Transfer stock"` / `"Physical stock count"` / `"Dispatch stock — SO-202612-0012"`), warehouse subtitle, `✕`.
5. **Exact buttons and their positions:** Sticky footer: `[Cancel]` (left) + Primary CTA right (`[Save inward]` / `[Confirm transfer]` / `[Save stock count]` / `[Confirm dispatch]`).
6. **Search, filter and calendar behavior:** Inline `SearchField` inside `ProductBrowser`; optional IST date selector where backdating is allowed (bounded `<= today`).
7. **Main content structure:** `AppSheet` (`min 24dp` top clearance) -> Warehouse selector(s) -> Grouped **`ProductBrowser`** with **`QuantityStepper`** (`Box` / `DZ` / `Carton`, preserving boxes across unit toggles) -> Live summary strip (Total boxes, or live variance `+4 / -2 bx` for Stock Count) -> Optional Note / Reason field.
8. **Information shown in every list row/card:** Fragrance name, current warehouse balance (`120 bx`), `QuantityStepper`, and (for Stock Count) computed variance badge or (for Dispatch) `Requested / Already dispatched / Remaining`.
9. **Tap and navigation behavior:** Expand collection -> enter quantities via `+`/`−`/typing/unit toggle -> tap Primary CTA -> atomic RPC commit -> toast + refreshed stock balances.
10. **Primary action:** `[Save inward]` / `[Confirm transfer]` / `[Save stock count]` / `[Confirm dispatch]`.
11. **Secondary and destructive actions:** `[Cancel]` (prompts discard confirmation if dirty); `[Undo dispatch]` lives on dispatched order detail (`ConfirmDialog` + required reason).
12. **Validation and error behavior:** Blocks submit if total boxes == 0 (for inward/transfer/dispatch), if `from_warehouse == to_warehouse`, or if dispatch/transfer exceeds warehouse balance; requires reason when stock count creates non-zero variance.
13. **Empty, loading and offline states:** Submit button shows spinner & prevents double-tap; offline blocks submit with clear message.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_company_stock_inward`, `admin_transfer_company_stock`, `admin_reconcile_company_stock`, `admin_fulfil_stock_order`, `admin_fulfil_stock_order_partial`, `admin_reverse_stock_order_fulfilment`.
16. **Mobile and desktop behavior where applicable:** Bottom `AppSheet` on mobile with `KeyboardAvoidingView`; centered `600px` modal on desktop.
17. **Acceptance criteria:** All 4 workflows use grouped `ProductBrowser` + `QuantityStepper` (`Box`/`DZ`/`Carton`); switching units never loses box precision; zero top-clipping on `360×640`.

### 2.4 Admin Distributor Stock, Direct Rate Edit & Low Stock Alert (`DistributorStockPanel` + `DistributorRateSheet`)
1. **Screen name and role:** Distributor Stock & Inline Rate Editor — Admin (`Stock -> Distributor Stock` & `DistributorDetailSheet -> Stock & Rates`).
2. **Screen purpose:** Inspect any distributor's grouped inventory, edit distributor-specific product rates (e.g., *Chandanwood*) directly on the product row with inline price history, configure low-stock alerts, and adjust stock.
3. **Exact navigation entry point:** `Stock -> Distributor Stock` segment, or `Manage -> Distributors -> [Distributor] -> Stock & Rates`.
4. **Header content:** Searchable Distributor selector (`Kailas Enterprise ▾`) + `[+ Order stock]` CTA. Inside `DistributorRateSheet`: `"Chandanwood · Aura"`, subtitle `"Kailas Enterprise"`, `✕`.
5. **Exact buttons and their positions:** Top: `[Select distributor ▾]`, `[+ Order stock]`; Utility row: `SearchField` + `[Filter ▾]` (`Low stock only`, `Custom rate only`, `Collection`); On each fragrance row: `[Edit rate]`, `[Low stock alert]`, `[Add/remove]`; Inside `DistributorRateSheet`: `[Reset to standard]` (quiet, when custom exists), sticky footer `[Cancel]` + `[Save rate]`.
6. **Search, filter and calendar behavior:** `SearchField` + `MultiFilterSheet` with deferred `[Apply]`.
7. **Main content structure:** Distributor summary strip (`Total boxes · Low stock items · Custom rates count`) -> Grouped **`ProductBrowser`** (`product_collections` by `sort_order`). Opening **`DistributorRateSheet`** displays: (a) Read-only price reference (`MRP ₹150 · Standard ₹120/bx · Current ₹115/bx`), (b) Editable rate input (`decimal-pad`) with live `/DZ` & `/Carton` preview, (c) Optional Note, (d) `[Reset to standard]` button, (e) Collapsible **`Price history`** (`distributor_price_history`).
8. **Information shown in every list row/card:** Fragrance name, On-hand stock (`14 bx`), Low stock badge (when `<= alert`), `ProductPriceLine` (`MRP ₹150 · Custom ₹115/bx` or `Std ₹120/bx`), inline action buttons (`[Edit rate]`, `[Low stock alert]`, `[Add/remove]`).
9. **Tap and navigation behavior:** Tapping `[Edit rate]` opens `DistributorRateSheet` immediately; tapping `[Low stock alert]` opens compact `AppDialog` to edit alert boxes/DZ; tapping `[+ Order stock]` opens `OrderOnBehalfSheet` pre-bound to this distributor's custom rates.
10. **Primary action:** `[Save rate]` inside `DistributorRateSheet` (`[Save alert]` inside Low Stock Alert dialog).
11. **Secondary and destructive actions:** `[Reset to standard rate]` (reverts override to standard rate after 1-tap confirmation); `[Add/remove]` (stock correction with required reason).
12. **Validation and error behavior:** Rate must be `>= 0` numeric; warns softly if rate > MRP; strictly isolated to this distributor (`distributor_prices` unique on `(distributor_id, product_id)`). Historical orders remain unchanged.
13. **Empty, loading and offline states:** If no distributor selected, prompts `"Choose a distributor to view stock & rates"`; loading spinner; offline disables rate/stock edits.
14. **Role permissions:** Admin only (Distributors see their effective rates read-only).
15. **Required backend data and RPC:** `admin_distributor_stock(p_distributor_id)`, `admin_distributor_prices(p_distributor_id)`, `admin_set_distributor_prices(...)`, `admin_set_distributor_reorder_level(...)`, `admin_adjust_distributor_stock(...)`, `distributor_price_history` query **`[Pending Schema Approval Gap 1]`**.
16. **Mobile and desktop behavior where applicable:** Stacked action row below fragrance title on `360dp`; inline right-aligned action buttons on desktop (`>= 900px`).
17. **Acceptance criteria:** Admin changes *Chandanwood* rate for one distributor in `<= 4 taps` without leaving distributor stock context; other distributors unaffected; `[Low stock alert]` replaces `"Set reorder"` everywhere; price history updates immediately upon save.

### 2.5 Admin Stock Requests & Order-on-Behalf (`AdminStockOrdersScreen` + `OrderOnBehalfSheet`)
1. **Screen name and role:** Distributor Stock Requests & Order-on-Behalf — Admin (`Stock -> Stock Requests`).
2. **Screen purpose:** Review, approve, dispatch (full or partial), or reverse distributor replenishment requests, and place stock orders on behalf of a distributor.
3. **Exact navigation entry point:** `Stock -> Stock Requests` segment, or `AdminHome -> Pending stock requests` alert.
4. **Header content:** `"Stock requests"` + `[+ Order for distributor]` primary CTA.
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]`; Primary CTA top-right `[+ Order for distributor]`.
6. **Search, filter and calendar behavior:** `CalendarDateButton` (zero preset chips), `MultiFilterSheet` (Status: `Submitted`, `Part dispatched`, `Fulfilled`, `Cancelled`; Distributor; `Placed by Admin`), deferred `[Apply]`.
7. **Main content structure:** Top `"Showing X of Y requests"` -> Paginated (25/page) list of unified **`OrderCard`**s. `[+ Order for distributor]` opens `OrderOnBehalfSheet` (`AppSheet`) with Distributor selector + grouped `ProductBrowser` (showing that distributor's custom rates!) + `QuantityStepper` (`Box`/`DZ`/`Carton`) + Note + `[Place order]`.
8. **Information shown in every list row/card:** Unified `OrderCard`: Distributor name + `StatusBadge`, Order ref (`SO-202612-0012`), IST Date, `"Placed by Admin"` pill (when applicable), Total boxes + Grand Total `₹`, Dispatched vs Remaining bar (when partial).
9. **Tap and navigation behavior:** Tapping any `OrderCard` opens `OrderDetailSheet` with `[Fulfil & dispatch]` / `[Undo dispatch]` / `[Cancel request]`.
10. **Primary action:** `[+ Order for distributor]` on list; `[Fulfil & dispatch]` inside detail.
11. **Secondary and destructive actions:** `[Cancel request]` / `[Undo dispatch]` (`ConfirmDialog` requiring reason).
12. **Validation and error behavior:** Order-on-behalf requires distributor + `>= 1` item with qty > 0.
13. **Empty, loading and offline states:** `"No stock requests match these filters · [Clear filters]"`; 25/page auto-load + `[Load more]`.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_stock_orders_page`, `admin_stock_order_detail`, `admin_create_stock_order_on_behalf`, `admin_fulfil_stock_order`, `admin_fulfil_stock_order_partial`, `admin_reverse_stock_order_fulfilment`.
16. **Mobile and desktop behavior where applicable:** Single-column cards on mobile; 2-column grid or list + side detail pane on desktop.
17. **Acceptance criteria:** Zero preset date chips; zero horizontal status pill bars; Admin-placed orders clearly show `"Placed by Admin"` and notify the distributor.

### 2.6 Admin Orders — Retail vs Company-to-Distributor (`AdminOrdersScreen`)
1. **Screen name and role:** Admin Orders (`AdminOrdersScreen`) — Admin (Tab 3 of 5).
2. **Screen purpose:** Central order ledger with clean toggle between **Retail Orders** (Salesmen -> Shops) and **Company-to-Distributor Orders** (Replenishment), preserving entity drill-down context from Shops, Distributors, or Salesmen.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Orders`, or drill-down from `AdminHome`, `ShopDetailSheet`, `DistributorDetailSheet`, or `SalesmanDetailSheet`.
4. **Header content:** Title `"Orders"`, optional scope pill when drilled in (`Shop: Shree Ganesh Store ✕` — tapping `✕` clears scope), right-aligned `[↻]`.
5. **Exact buttons and their positions:** Top 2-way toggle (`Retail orders` | `Company-to-Distributor`); Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]`.
6. **Search, filter and calendar behavior:** `SearchField` (shop, distributor, order ref, salesman); `CalendarDateButton` (Single day / Range, IST, zero preset chips); `MultiFilterSheet` (Status checkboxes, Distributor, Salesman, City, `Edited rates only`, `Free scheme only`) with `[Reset]` & deferred `[Apply (N)]`.
7. **Main content structure:** Summary KPI strip (`Total · Delivered · Pending` matching `AdminHome` identically) -> `"Showing X of Y orders"` -> 25/page list of unified **`OrderCard`**s.
8. **Information shown in every list row/card:** Unified `OrderCard` (Shop/Distributor name, StatusBadge, Order Ref + IST date, Distributor · Area · Salesman, Item/box summary + Grand Total `₹`, Partial delivery bar if applicable).
9. **Tap and navigation behavior:** Tapping any `OrderCard` opens `OrderDetailSheet`. Clearing scope pill returns cleanly to unfiltered list.
10. **Primary action:** Tap any order to inspect/act in `OrderDetailSheet`.
11. **Secondary and destructive actions:** Handled inside `OrderDetailSheet` (`Accept`, `Deliver`, `Edit`, `Cancel`, `Undo batch`, `Share WhatsApp`).
12. **Validation and error behavior:** Plain error state with `[Try again]`.
13. **Empty, loading and offline states:** Skeleton list on initial fetch; `"No orders match these filters · [Clear filters]"`; `PagedListFooter` auto-loads at 80% scroll + `[Load more]`.
14. **Role permissions:** Admin sees all retail & stock orders.
15. **Required backend data and RPC:** `admin_orders_page`, `admin_stock_orders_page`, `admin_order_detail`, `private.retail_order_metrics`.
16. **Mobile and desktop behavior where applicable:** Mobile card stack; Desktop wide table/card layout with right-side `OrderDetailSheet` drawer.
17. **Acceptance criteria:** Zero horizontal status chip bars; zero duplicate `All`; Retail totals match `AdminHome` to the rupee; drill-down context stays clearly visible and clearable.

### 2.7 Admin Team — Salesman List (`AdminTeamScreen`)
1. **Screen name and role:** Admin Team (`AdminTeamScreen`) — Admin (Tab 4 of 5).
2. **Screen purpose:** Monitor field salesmen's attendance, orders, visits, GPS activity, and payable balances across any calendar date or range.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Team`.
4. **Header content:** Title `"Team"`, right-aligned `[📅 Date ▾]` (`CalendarDateButton`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (Attendance: `Present`, `Half day`, `Absent`, `Leave`, `Admin edited`; Status: `Active`, `Inactive`); Optional `[GPS Map]` summary toggle.
6. **Search, filter and calendar behavior:** `CalendarDateButton` (Single day / Range, zero preset chips); `MultiFilterSheet` with deferred `[Apply]`.
7. **Main content structure:** Team summary bar (`Present X/Y · Total booked ₹ · Total payable ₹`) -> List of `EntityRow` cards (one per salesman).
8. **Information shown in every list row/card:** Line 1: Salesman Name + Today/Range Attendance `StatusBadge`; Line 2: Assigned City/Distributors · `6 orders · 11 visits`; Line 3: `Booked ₹18,400 · Payable ₹14,250 ▸`.
9. **Tap and navigation behavior:** Tapping any salesman opens `SalesmanDetailSheet` (Spec 2.8) carrying the active calendar date range.
10. **Primary action:** Tap salesman row to open `SalesmanDetailSheet`.
11. **Secondary and destructive actions:** Managed inside `SalesmanDetailSheet` and `Manage -> Accounts`.
12. **Validation and error behavior:** Plain error banner + `[Try again]`.
13. **Empty, loading and offline states:** Loading spinner; `"No salesmen match these filters · [Clear filters]"`.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_team_overview(p_from, p_to)`, `admin_payroll_summary(p_month)`.
16. **Mobile and desktop behavior where applicable:** Card list on mobile; 2-column salesman cards or split master-detail on desktop.
17. **Acceptance criteria:** Zero preset date chips; zero stray dots; tapping any salesman gives full performance, attendance, GPS, and payroll access in 1 tap.

### 2.8 Admin Salesman Detail Sheet & Attendance / Payout Dialogs (`SalesmanDetailSheet`)
1. **Screen name and role:** Salesman Detail + Attendance Edit & Payout Dialogs — Admin.
2. **Screen purpose:** Deep-dive a single salesman's performance, visits, orders, GPS pins, attendance (with Admin edit), salary/allowance breakdown, and payout history (Record / Edit / Cancel).
3. **Exact navigation entry point:** Tapping a salesman row in `AdminTeamScreen` or `AdminHome` leaderboard.
4. **Header content:** Salesman Name, Phone (`tel:` tappable), active Date Range badge, `✕`.
5. **Exact buttons and their positions:** Internal 4-tab bar (`Overview` | `Attendance` | `Orders & Visits` | `Pay & Payouts`); Inside `Attendance`: `[Admin edit]` per day; Inside `Orders & Visits`: `[View all orders →]`; Inside `Pay & Payouts`: `[+ Record payout]` primary CTA, per-payout `[Edit]` & `[Cancel payout]`.
6. **Search, filter and calendar behavior:** Inherits `CalendarDateButton` from Team (editable in header); Pay tab has month switcher (`◀ Dec 2026 ▶`).
7. **Main content structure:** Safe-area `AppSheet` -> Tabbed views:
   - *Overview:* Booked/Delivered/Pending KPIs, Visit conversion rate, Last GPS check-in timestamp + `[Open GPS log]`.
   - *Attendance:* Daily list/calendar with check-in time, GPS pin, status badge, **`Admin edit`** indicator + reason, and `[Admin edit]` trigger (`AppDialog` requiring reason).
   - *Orders & Visits:* Unified `OrderCard`s (tappable -> `OrderDetailSheet`) + No-sale visits (`Shop · Time · Reason`).
   - *Pay & Payouts:* Itemized breakdown (`Base salary + Daily allowance + Travel + Commission − Paid = Balance payable`) + Payout list (cancelled payouts shown struck-through with reason, never silently deleted).
8. **Information shown in every list row/card:** Payout row: Date, Amount `₹`, Method (`Cash`/`UPI`/`Bank`), Note, Status (`Paid` / `Cancelled` with reason).
9. **Tap and navigation behavior:** Tapping an order opens `OrderDetailSheet`; `[View all orders →]` navigates to `AdminOrdersScreen` scoped to this salesman; `[+ Record payout]` / `[Edit]` opens safe-area `AppDialog`; `[Cancel payout]` opens `ConfirmDialog` requiring reason.
10. **Primary action:** `[+ Record payout]` (Pay tab) / `[Admin edit]` (Attendance tab).
11. **Secondary and destructive actions:** `[Edit payout]` (requires reason); Destructive: `[Cancel payout]` (requires reason, restores balance payable).
12. **Validation and error behavior:** Payout amount must be `> 0`; Admin attendance edit and payout edit/cancel disable confirm until reason length >= 3; already-cancelled payouts cannot be edited.
13. **Empty, loading and offline states:** Tab-level spinner; `"No payouts recorded this month"`; offline disables mutations.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_salesman_detail`, `admin_set_attendance`, `admin_salesman_gps`, `admin_payroll_detail`, `admin_record_payout`, `admin_edit_payout`, `admin_cancel_payout`.
16. **Mobile and desktop behavior where applicable:** Bottom `AppSheet` on mobile; `620px` right slide-over drawer on desktop.
17. **Acceptance criteria:** Uses `"Admin edit"` (never `"Override"`) and `"Cancel payout"` (never `"Void"`); cancelled payouts remain auditable and excluded from paid sum; zero top-clipping.

### 2.9 Admin Manage Hub (`AdminManageScreen`)
1. **Screen name and role:** Admin Manage Hub (`AdminManageScreen`) — Admin (Tab 5 of 5).
2. **Screen purpose:** Clean, categorized directory to all master-data, network, pricing, accounts, and system administration sub-screens.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Manage`.
4. **Header content:** Title `"Manage"`, Subtitle `"Network, catalogue & settings"`.
5. **Exact buttons and their positions:** Grouped tappable list rows (each `>= 56dp` tall with icon, title, live count/badge, `▸`).
6. **Search, filter and calendar behavior:** None on hub (each sub-screen provides its own search/filter).
7. **Main content structure:** 3 grouped cards:
   - **Network:** `Distributors` (count), `Shops` (count + pending approvals badge), `Cities & Areas`
   - **Catalogue & Pricing:** `Product Catalogue` (41 products / N collections), `Pricing & Schemes`
   - **System:** `Accounts & Permissions`, `Business Settings & Language`, `Audit Log & Backups`, `[Sign out]`
8. **Information shown in every list row/card:** Leading Lucide icon, clear title, 1-line subtitle or pending count pill, trailing `▸`.
9. **Tap and navigation behavior:** Tapping any row pushes the corresponding Manage sub-screen (`AppHeader` with `← Back`).
10. **Primary action:** Navigate to any Manage sub-screen.
11. **Secondary and destructive actions:** `[Sign out]` at bottom (`ConfirmDialog`).
12. **Validation and error behavior:** Live counts degrade gracefully if offline.
13. **Empty, loading and offline states:** Static menu always available; live badges load asynchronously.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** Lightweight summary counts from `admin_dashboard_v2`.
16. **Mobile and desktop behavior where applicable:** Stacked section cards on mobile; 2-column category cards on desktop (`>= 900px`).
17. **Acceptance criteria:** Every secondary admin function reachable in `<= 2 taps`; zero clutter on the 5-tab bottom bar.

### 2.10 Admin Distributors List, Detail & Safe-Area Add/Edit Distributor (`AdminDistributorsScreen`)
1. **Screen name and role:** Distributors Management — Admin (`Manage -> Distributors`).
2. **Screen purpose:** Browse distributors with sales & outstanding summaries, inspect full distributor profile/stock/rates/orders/credit, and add/edit distributors in a safe-area sheet.
3. **Exact navigation entry point:** `Manage -> Distributors`.
4. **Header content:** `←` Back, Title `"Distributors"`, right-aligned `[+ Add distributor]` CTA.
5. **Exact buttons and their positions:** Header: `[←]`, `[+ Add distributor]`; Utility row: `SearchField` + `[Filter ▾]` (`City`, `Active/Inactive`, `Has custom rates`, `Has overdue`).
6. **Search, filter and calendar behavior:** `SearchField` (name, city, phone) + `MultiFilterSheet` (deferred `[Apply]`, zero `All` button).
7. **Main content structure:** `"Showing X distributors"` -> `EntityRow` cards. Tapping opens **`DistributorDetailSheet`** (`AppSheet`) with internal tabs: **`Overview`** | **`Stock & Rates`** (hosts Spec 2.4 inline `DistributorRateSheet`!) | **`Orders`** (unified `OrderCard`s + `[View all orders →]`) | **`Credit`** **`[Pending Schema Approval Gap 5]`**. Tapping `[+ Add distributor]` or `[Edit]` opens **`AddEditDistributorSheet`** (`AppSheet`, `maxHeight: H - insets.top - 24`, drag handle, sticky header, `KeyboardAvoidingView`, sticky `[Cancel] [Save]` footer).
8. **Information shown in every list row/card:** Line 1: Distributor Name + Active/Inactive badge; Line 2: City · Contact Name · Phone; Line 3: `Stock: 420 bx · Sales ₹1,84,000 · Due ₹32,000 ▸`.
9. **Tap and navigation behavior:** Row tap -> `DistributorDetailSheet`; `[Edit rate]` inside Stock & Rates -> `DistributorRateSheet`; `[+ Add distributor]` -> safe-area `AddEditDistributorSheet`.
10. **Primary action:** `[+ Add distributor]` on list; `[Save distributor]` inside sheet.
11. **Secondary and destructive actions:** `[Edit distributor]`, `[+ Order stock on behalf]`; Destructive: `[Deactivate distributor]` inside Detail Sheet (`ConfirmDialog` requiring confirmation).
12. **Validation and error behavior:** Required: Name, City, 10-digit Mobile; duplicate phone/name flagged inline; form dirty-state guards accidental dismissal.
13. **Empty, loading and offline states:** Loading spinner; `"No distributors match these filters · [Clear filters]"`; offline disables add/edit.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_distributors_list`, `admin_distributor_detail`, `admin_create_distributor`, `admin_update_distributor`, `admin_toggle_distributor`.
16. **Mobile and desktop behavior where applicable:** Safe-area bottom sheet (`24dp` top clearance below status bar) on `360×640` & `412×915`; centered `560px` modal on desktop.
17. **Acceptance criteria:** **Zero top-clipping** on small/notched Android phones; sticky `[Cancel]`/`[Save]` footer always visible above keyboard; direct access to Distributor Stock & Rate Editor from Detail Sheet.

### 2.11 Admin Shops List, Detail, Add/Edit Shop & Duplicate Merge (`AdminShopsScreen`)
1. **Screen name and role:** Shops Management — Admin (`Manage -> Shops`).
2. **Screen purpose:** Manage all retailer shops without duplicate `All` controls, approve provisional shops, inspect complete shop order history & totals, add/edit shops safely, and merge duplicate records.
3. **Exact navigation entry point:** `Manage -> Shops`, or `AdminHome -> Pending shop approvals` alert.
4. **Header content:** `←` Back, Title `"Shops"`, right-aligned `[+ Add shop]` CTA.
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (`Approval: Pending approval / Verified`, `City`, `Distributor`, `Status: Active / Inactive`); Zero horizontal pill rows, zero duplicate `All` buttons.
6. **Search, filter and calendar behavior:** 300ms debounced `SearchField` + `MultiFilterSheet` with deferred `[Apply (N)]` and `[Reset]`.
7. **Main content structure:** `"Showing 25 of 86 shops"` -> 25/page list of **`EntityRow`** cards. Tapping any shop opens **`ShopDetailSheet`** (`AppSheet`) displaying: Profile (Name, Area/City, Phone `[Call]`, GPS `[Maps]`, Assigned Distributor, Verification badge + `[Approve shop]` CTA if pending), Financial Summary (`14 orders · Total ₹52,400 · Delivered ₹48,000 · Pending ₹4,400 · Visits 19`), Recent Orders (unified `OrderCard`s), `[View all orders →]`, `[Edit shop]`, `[Merge duplicate]`.
8. **Information shown in every list row/card:** Line 1: Shop Name + `Pending approval` badge (only when pending); Line 2: `Area, City · Distributor` (cleanly dot-joined, zero stray dots); Line 3: `14 orders · ₹52,400 ▸` (or `"No orders yet ▸"` when 0).
9. **Tap and navigation behavior:** Row tap -> `ShopDetailSheet`; Order card tap inside detail -> `OrderDetailSheet`; `[View all orders →]` -> switches to `AdminOrdersScreen` scoped to this shop; `[+ Add shop]` -> safe-area `AddEditShopSheet`; `[Merge duplicate]` -> `MergeShopsDialog` **`[Pending Schema Approval Gap 6]`**.
10. **Primary action:** `[+ Add shop]` on list; `[Approve shop]` (when pending) or `[View all orders →]` inside `ShopDetailSheet`.
11. **Secondary and destructive actions:** `[Edit shop]`, `[Merge duplicate]`; Destructive: `[Deactivate shop]` inside Detail Sheet (`ConfirmDialog`).
12. **Validation and error behavior:** Name, Area/City, Distributor required; phone optional or valid 10 digits; warns on near-duplicate shop name in same area before saving.
13. **Empty, loading and offline states:** 25/page pagination with `[Load more]`; `"No shops match these filters · [Clear filters]"`.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_shops_page`, `admin_shop_detail`, `admin_create_shop`, `admin_update_shop`, `admin_approve_shop`, `admin_merge_shops` **`[Pending Schema Approval Gap 6]`**.
16. **Mobile and desktop behavior where applicable:** Single-column `EntityRow` + bottom sheet on mobile; table/card list + side detail pane on desktop.
17. **Acceptance criteria:** Zero duplicate `All` controls; zero stray dots or empty fields; uses `"Pending approval"` (never `"Provisional"`); tapping any shop shows order count, total value, and clickable full order history.

### 2.12 Admin Product Catalogue (`AdminCatalogScreen`)
1. **Screen name and role:** Product Catalogue (`AdminCatalogScreen`) — Admin (`Manage -> Product Catalogue`).
2. **Screen purpose:** Maintain collections (`sort_order`), fragrances, MRP, standard distributor/retail rates, `carton_quantity`, and active visibility using the shared grouped catalogue.
3. **Exact navigation entry point:** `Manage -> Product Catalogue`.
4. **Header content:** `←` Back, Title `"Product catalogue"`, right-aligned `[+ Add]` menu (`Add collection` / `Add fragrance`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (`Active`, `Inactive`, `Has Carton`); Collection header: `[Edit]`, `[↑/↓ Order]`; Fragrance row: `[Edit]`, active switch.
6. **Search, filter and calendar behavior:** `SearchField` + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:** Grouped **`ProductBrowser`** (`product_collections` ordered by `sort_order`). Editing opens safe-area `AppSheet` with Collection, Fragrance Name, MRP (`₹/bx`), Standard Trade Rate, Retail Rate, `Carton quantity (boxes per carton)` **`[Pending Schema Approval Gap 4]`**, Authentic photo upload (owner-supplied only), Active toggle.
8. **Information shown in every list row/card:** Collection header: Name, fragrance count, sort order; Fragrance row: Name, `MRP ₹150 · Std ₹120/bx · Carton 24 bx`, Active/Inactive badge.
9. **Tap and navigation behavior:** Expand collection -> tap fragrance -> edit in safe-area `AppSheet`.
10. **Primary action:** `[+ Add]` / `[Save product]`.
11. **Secondary and destructive actions:** Reorder collections; `[Hide / Deactivate product]` (`ConfirmDialog`, never deletes products referenced by historical orders).
12. **Validation and error behavior:** Prevents blank fragrance/collection names (`safeText()`), rejects negative MRP/rate or negative carton quantity.
13. **Empty, loading and offline states:** Loading spinner; offline read-only.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `catalogue()`, `admin_upsert_collection`, `admin_upsert_product`, `admin_reorder_collections`.
16. **Mobile and desktop behavior where applicable:** Expandable accordion on mobile; wide editable catalogue table grouped by collection on desktop.
17. **Acceptance criteria:** Strictly grouped by `product_collections` (`sort_order`); never renders `"undefined"` or blank names; authentic PrayPure imagery only.

### 2.13 Admin Pricing & Schemes (`AdminPricingSchemesScreen`)
1. **Screen name and role:** Standard Pricing & Schemes — Admin (`Manage -> Pricing & Schemes`).
2. **Screen purpose:** Manage standard catalogue price revisions and active free-goods schemes (e.g., Buy 12 boxes, get 1 free), while linking clearly to per-distributor rate editing in `Stock -> Distributor Stock`.
3. **Exact navigation entry point:** `Manage -> Pricing & Schemes`.
4. **Header content:** `←` Back, Title `"Pricing & schemes"`, right-aligned `[+ New scheme]`.
5. **Exact buttons and their positions:** 2-way segment (`Schemes & offers` | `Standard rates`); Helper banner on Standard rates linking to `"Need distributor-specific rates? Open Distributor Stock →"`.
6. **Search, filter and calendar behavior:** `SearchField` + `[Filter ▾]` (`Active`, `Expired`, `Collection`).
7. **Main content structure:** Schemes tab lists scheme cards (tap to edit in `AppSheet` with Collection/Product, Min Qty + Unit `Box`/`DZ`, Free Qty, Validity date range via `CalendarRangeModal`, Active toggle). Standard rates tab renders grouped `ProductBrowser` with inline `[Edit standard rate]`.
8. **Information shown in every list row/card:** Scheme title, trigger (`Buy 2 DZ Aura`), reward (`+ 2 bx Free`), date validity, Active badge.
9. **Tap and navigation behavior:** Tap scheme -> edit `AppSheet`; tap banner link -> jumps to `Stock -> Distributor Stock`.
10. **Primary action:** `[+ New scheme]` / `[Save scheme]`.
11. **Secondary and destructive actions:** `[Pause / End scheme]` (`ConfirmDialog`).
12. **Validation and error behavior:** Trigger qty > 0, free qty > 0, valid date range (`end >= start`).
13. **Empty, loading and offline states:** `"No active schemes · [+ New scheme]"`.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_schemes_list`, `admin_upsert_scheme`, `admin_update_standard_price`.
16. **Mobile and desktop behavior where applicable:** Single column on mobile; 2-column scheme cards on desktop.
17. **Acceptance criteria:** Standard vs custom distributor rates clearly distinguished; editing standard rates never silently overwrites custom distributor overrides or historical orders.

### 2.14 Admin Cities & Areas (`AdminCitiesScreen`)
1. **Screen name and role:** Cities & Areas (`AdminCitiesScreen`) — Admin (`Manage -> Cities & Areas`).
2. **Screen purpose:** Maintain clean master list of cities and market areas used across distributors, shops, and salesman beats.
3. **Exact navigation entry point:** `Manage -> Cities & Areas`.
4. **Header content:** `←` Back, Title `"Cities & areas"`, right-aligned `[+ Add city]`.
5. **Exact buttons and their positions:** `SearchField`; expandable City rows with `[+ Add area]` and `[Edit]`.
6. **Search, filter and calendar behavior:** Instant `SearchField` across cities and areas.
7. **Main content structure:** Expandable City cards listing Areas + shop counts per area. Add/Edit forms open in safe-area `AppSheet`.
8. **Information shown in every list row/card:** City name, area count, active shop count; expanded area rows show Area name + shop count.
9. **Tap and navigation behavior:** Tap city to expand areas; tap `[+ Add area]` or `[Edit]` to open `AppSheet`.
10. **Primary action:** `[+ Add city]` / `[Save]`.
11. **Secondary and destructive actions:** `[Rename]`; `[Archive unused area]` (blocked if active shops assigned).
12. **Validation and error behavior:** Trims whitespace and rejects case-insensitive duplicate city/area names.
13. **Empty, loading and offline states:** Spinner; `"No matching cities or areas"`.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_cities_areas()`, `admin_upsert_city`, `admin_upsert_area`.
16. **Mobile and desktop behavior where applicable:** Accordion list on mobile; 2-column city grid on desktop.
17. **Acceptance criteria:** Zero duplicate area names; safe-area add/edit sheets.

### 2.15 Admin Accounts & Permissions (`AdminAccountsScreen`)
1. **Screen name and role:** Accounts & Permissions (`AdminAccountsScreen`) — Admin (`Manage -> Accounts & Permissions`).
2. **Screen purpose:** Create, inspect, assign distributor links, reset passwords, or deactivate Admin, Distributor, and Salesman login accounts.
3. **Exact navigation entry point:** `Manage -> Accounts & Permissions`.
4. **Header content:** `←` Back, Title `"Accounts & roles"`, right-aligned `[+ New account]`.
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (`Role: Admin / Distributor / Salesman`, `Status: Active / Inactive`).
6. **Search, filter and calendar behavior:** `SearchField` (name, phone, email) + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:** `EntityRow` list of user accounts -> tapping opens `AccountDetailSheet` (`AppSheet`) with Role, Linked Distributor(s) / Beat Cities, Payroll settings (for Salesman), `[Reset password]`, `[Deactivate account]`.
8. **Information shown in every list row/card:** Line 1: Full Name + Role pill (`Admin` / `Distributor` / `Salesman`); Line 2: Phone / Email · Linked Distributor; Line 3: Status (`Active` / `Inactive`) + `▸`.
9. **Tap and navigation behavior:** Row tap -> `AccountDetailSheet`; `[+ New account]` -> safe-area `CreateAccountSheet`.
10. **Primary action:** `[+ New account]` / `[Save account]`.
11. **Secondary and destructive actions:** `[Reset password]` (`AppDialog`); `[Deactivate account]` (`ConfirmDialog`, cannot deactivate self).
12. **Validation and error behavior:** Enforces valid 10-digit mobile / email, minimum password strength, required distributor link for Distributor role.
13. **Empty, loading and offline states:** Loading spinner; `"No accounts match these filters"`.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_profiles_list`, `admin_create_user` (Edge Function / RPC), `admin_update_profile`, `admin_toggle_profile_active`.
16. **Mobile and desktop behavior where applicable:** Card list + bottom sheet on mobile; table + modal on desktop.
17. **Acceptance criteria:** Admin cannot lock themselves out; safe-area sheets with keyboard visibility on small Android phones.

### 2.16 Admin Business Settings, Audit Log & Backups (`AdminSettingsAuditScreen`)
1. **Screen name and role:** Business Settings, Audit Log & Backups — Admin (`Manage -> Business Settings` & `Audit Log & Backups`).
2. **Screen purpose:** Configure company details (WhatsApp slip header, default allowances, language `en`/`gu`/`hi`), inspect chronological audit trail of sensitive edits, and review backup/export status.
3. **Exact navigation entry point:** `Manage -> Business Settings & Language` or `Manage -> Audit Log & Backups`.
4. **Header content:** `←` Back, Title (`"Settings"` / `"Audit log & backups"`).
5. **Exact buttons and their positions:** Settings: Language picker (`English | ગુજરાતી | हिन्दी`), `[Save settings]`; Audit Log: `[📅 Date ▾]` + `[Filter ▾]` (`Action type`, `Actor`) + `[Export CSV]`.
6. **Search, filter and calendar behavior:** Audit Log uses `CalendarDateButton` (zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`) + 25/page pagination.
7. **Main content structure:** Settings form in `ScrollView`; Audit Log lists timestamped cards (`IST date/time`, `Actor`, `Action`, `Target`, `Old → New`, `Reason`). Backup section displays last automated database backup status and read-only export options.
8. **Information shown in every list row/card:** Audit entry: Plain action title (e.g., `"Rate edited · Chandanwood"`), Actor name, IST timestamp, old/new delta, reason.
9. **Tap and navigation behavior:** Language selection updates entire Admin app immediately; tapping an audit entry expands full JSON diff in readable key-value pairs.
10. **Primary action:** `[Save settings]` / `[Export CSV]`.
11. **Secondary and destructive actions:** `[Sign out]` (`ConfirmDialog`).
12. **Validation and error behavior:** Validates positive numeric allowance defaults; export error shows plain retry prompt.
13. **Empty, loading and offline states:** `"No audit events in selected date range"`.
14. **Role permissions:** Admin only.
15. **Required backend data and RPC:** `admin_settings_get`, `admin_settings_update`, `admin_audit_log_page`, `update_my_language` **`[Pending Schema Approval Gap 7]`**.
16. **Mobile and desktop behavior where applicable:** Single column on mobile; constrained `720px` form / wide audit table on desktop.
17. **Acceptance criteria:** Language switching updates labels across all Admin tabs without logout; audit log covers rate edits, attendance edits, payout edits/cancellations, and stock reconciliations.

---

## PART 3: SALESMAN SCREENS & DIALOGS

### 3.1 Salesman Daily Start, Attendance & Today's Distributor Sheet (`SalesmanStartSheet`)
1. **Screen name and role:** Daily Start & Distributor Picker — Salesman.
2. **Screen purpose:** Let the salesman mark morning attendance (respecting Admin-edit locks) and choose today's working distributor in under 15 seconds.
3. **Exact navigation entry point:** Banner on `SalesmanHomeScreen` (auto-prompted on first open each IST day until marked).
4. **Header content:** `"Start your day"`, Subtitle `"3 Dec 2026"`, `✕`.
5. **Exact buttons and their positions:** Attendance status buttons (`[Mark Present]`, `[Half day]`, `[On leave]`); Distributor picker list; Sticky footer `[Continue]`.
6. **Search, filter and calendar behavior:** Searchable distributor list if `> 6` distributors assigned.
7. **Main content structure:** Safe-area `AppSheet` -> (1) Attendance block with optional foreground GPS note (`"Location recorded once for check-in"`), (2) Working Distributor radio list.
8. **Information shown in every list row/card:** Distributor name, City, active shop count.
9. **Tap and navigation behavior:** Selecting attendance calls `mark_attendance` (gracefully handles denied GPS); selecting distributor saves today's working distributor and closes sheet.
10. **Primary action:** `[Mark Present]` / `[Continue]`.
11. **Secondary and destructive actions:** `[Skip GPS]`, `[Change distributor later]`.
12. **Validation and error behavior:** If Admin already edited today's attendance, displays locked `Admin edit` badge + Admin note and disables overwrite.
13. **Empty, loading and offline states:** Offline queues check-in with local IST timestamp and allows continuing to offline booking.
14. **Role permissions:** Salesman only (own attendance & assigned distributors).
15. **Required backend data and RPC:** `mark_attendance`, `my_today_attendance`, `my_distributors`.
16. **Mobile and desktop behavior where applicable:** One-handed `AppSheet` with `48dp` buttons on small Android phones.
17. **Acceptance criteria:** Completes in `<= 3 taps`; never blocks work if GPS fails; respects Admin attendance lock.

### 3.2 Salesman Home, Offline Queue & Daily Distributor Summary (`SalesmanHomeScreen` + `TodaySheetScreen`)
1. **Screen name and role:** Salesman Home (`SalesmanHomeScreen`) + Today's Sheet — Salesman (Tab 1 of 5).
2. **Screen purpose:** One-tap order taking (`[+ Take order]`), live attendance & active distributor status, offline sync queue visibility, and end-of-day distributor-wise summary with WhatsApp share.
3. **Exact navigation entry point:** Bottom nav tab `Home` (default Salesman landing screen).
4. **Header content:** Greeting (`"Namaste, Ketanbhai"`), Subtitle (`IST Date · Working with Kailas Enterprise ▾`), right-aligned Attendance pill.
5. **Exact buttons and their positions:** Prominent full-width Primary CTA **`[+ Take order]`** (`52dp` tall, top hero); Offline queue card (when `queue.length > 0`) with `[Sync now]`; Secondary quick row: `[+ Quick add shop]`, `[Today's sheet]`; Inside Today's Sheet: `[📅 Single day ▾]` + `[Share WhatsApp]` per distributor.
6. **Search, filter and calendar behavior:** `TodaySheetScreen` uses single-day `CalendarDateButton` (zero preset chips).
7. **Main content structure:** `ScrollView`: (1) Attendance & Active Distributor card, (2) Hero `[+ Take order]` CTA, (3) Offline Sync Queue Card (only when pending drafts exist), (4) Today's Pulse KPIs (`Orders booked`, `Total ₹`, `Shops visited`), (5) Distributor-wise Summary card with `[Share WhatsApp]` (`EN | ગુ | हि`), (6) Recent Orders today (`OrderCard`s).
8. **Information shown in every list row/card:** Offline draft card: Shop name, box count, Total `₹`, status (`Waiting for internet` / `Syncing…` / `Review needed`), `[Sync now]`. Distributor summary row: Distributor name, orders count, boxes, total `₹`, `[Share]`.
9. **Tap and navigation behavior:** `[+ Take order]` -> `BookingScreen`; `[+ Quick add shop]` -> `QuickAddShopSheet`; `[Sync now]` replays `offlineDraft` queue via idempotent `request_key`; tapping a recent order opens `OrderDetailSheet`.
10. **Primary action:** `[+ Take order]`.
11. **Secondary and destructive actions:** `[Switch distributor]`, `[Share WhatsApp summary]`, `[Discard offline draft]` (only after explicit `ConfirmDialog`).
12. **Validation and error behavior:** Auto-sync retries on reconnect without duplicating orders (`request_key`); conflict drafts prompt `[Open draft]` to review.
13. **Empty, loading and offline states:** Zero orders today shows friendly `"Ready for today's beat · Tap Take order to start"`; offline shows `OfflineBanner` + keeps `[+ Take order]` fully functional!
14. **Role permissions:** Salesman sees only own orders, visits, and assigned distributors.
15. **Required backend data and RPC:** `my_today_summary`, `my_orders_page`, `my_distributors`, local `SecureStore` (`offlineDraft.ts`).
16. **Mobile and desktop behavior where applicable:** Thumb-optimized single column for `360×640` & `412×915`.
17. **Acceptance criteria:** Primary `[+ Take order]` reachable without scrolling on `360×640`; offline orders visibly queued and safely synced; WhatsApp day summary works in EN, GU, and HI.

### 3.3 Salesman Shops — Beat List & Nearby (`SalesmanShopsScreen`)
1. **Screen name and role:** Salesman Shops (`SalesmanShopsScreen`) — Salesman (Tab 2 of 5).
2. **Screen purpose:** Fast lookup of shops on the salesman's beat, nearby shops within 2 km, quick add shop, and 1-tap jump into shop detail or order booking.
3. **Exact navigation entry point:** Bottom nav tab `Shops`.
4. **Header content:** Title `"Shops"`, Subtitle active distributor, right-aligned `[+ Add shop]`.
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (`City`, `Area`, `Nearby 2 km`, `Visited today`, `Pending approval`) with deferred `[Apply]`.
6. **Search, filter and calendar behavior:** 300ms `SearchField` (name, area, phone) + `MultiFilterSheet` (zero chip rows, zero duplicate `All`).
7. **Main content structure:** `"Showing X shops"` -> `EntityRow` cards (sorted by nearby distance when `Nearby 2 km` active, else recent/alphabetical).
8. **Information shown in every list row/card:** Line 1: Shop Name + `Pending approval` badge (if provisional) / distance (`350 m`); Line 2: `Area · Phone` (or just `Area` when phone omitted — zero stray dots); Line 3: `Last order: 28 Nov · ₹3,600 ▸` (or `"No orders yet ▸"`).
9. **Tap and navigation behavior:** Row tap -> `SalesmanShopDetailSheet` (Spec 3.5); `[+ Add shop]` -> `QuickAddShopSheet` (Spec 3.4).
10. **Primary action:** Tap shop -> Book order / Log visit; `[+ Add shop]` in header.
11. **Secondary and destructive actions:** None on list row (keeps beat list clean and scannable).
12. **Validation and error behavior:** If `Nearby 2 km` toggled without GPS permission, prompts permission with graceful fallback to full beat list.
13. **Empty, loading and offline states:** Uses cached shop directory when offline so booking never stalls; empty search offers `[+ Add "<query>" as new shop]`.
14. **Role permissions:** Salesman sees shops for assigned distributors/cities.
15. **Required backend data and RPC:** `my_shops_list`, `nearby_shops`.
16. **Mobile and desktop behavior where applicable:** High-contrast touch rows (`minHeight: 72dp`) tuned for bright outdoor sunlight.
17. **Acceptance criteria:** Zero stray dots when phone is empty; zero duplicate `All`; search-empty offers direct 1-tap quick-add.

### 3.4 Salesman Quick Add Shop (`QuickAddShopSheet`)
1. **Screen name and role:** Quick Add Shop (`QuickAddShopSheet`) — Salesman.
2. **Screen purpose:** Register a new retailer on the spot in `< 15s` **without requiring a phone number**, optionally capturing GPS, so an order can be booked immediately.
3. **Exact navigation entry point:** `[+ Add shop]` from `SalesmanShopsScreen`, `SalesmanHomeScreen`, or Shop picker inside `BookingScreen`.
4. **Header content:** `"Add new shop"`, Subtitle `"Marked Pending approval for Admin"`, `✕`.
5. **Exact buttons and their positions:** GPS row: `[Capture GPS]` / `[Skip GPS]`; Sticky footer: `[Cancel]` (left) + `[Save shop]` (right).
6. **Search, filter and calendar behavior:** Area picker supports inline search.
7. **Main content structure:** Safe-area `AppSheet` (`min 24dp` top clearance) + `KeyboardAvoidingView`: `Shop Name*`, `Area / Market*`, `Distributor*` (pre-filled with today's distributor), `Owner Phone (optional)` (`phone-pad`), `Landmark / Notes (optional)`, GPS pin status row.
8. **Information shown in every list row/card:** Not a list screen.
9. **Tap and navigation behavior:** `[Save shop]` creates provisional shop (`Pending approval`) and either selects it immediately in `BookingScreen` or opens `SalesmanShopDetailSheet`.
10. **Primary action:** `[Save shop]`.
11. **Secondary and destructive actions:** `[Skip GPS]`, `[Cancel]`.
12. **Validation and error behavior:** Requires `Shop Name` & `Area`; phone is **explicitly optional** (validated as 10 digits ONLY if user enters digits); warns non-blockingly if similar shop name exists in same area.
13. **Empty, loading and offline states:** Button spinner on submit; offline shows `"Connect to register new shop"` (or queues provisional draft if enabled).
14. **Role permissions:** Salesman creates provisional (`Pending approval`) shops only.
15. **Required backend data and RPC:** `create_provisional_shop`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` with keyboard-aware scrolling on `360×640`.
17. **Acceptance criteria:** Saving with blank phone succeeds cleanly; zero `"Provisional"` technical label shown (uses `"Pending approval"`); zero top-clipping.

### 3.5 Salesman Shop Detail, Visit Logging (No Sale) & Repeat Order (`SalesmanShopDetailSheet`)
1. **Screen name and role:** Shop Detail & Visit Logging — Salesman.
2. **Screen purpose:** View shop contact/history, start a new order, repeat the shop's last order in 1 tap, or log a no-sale visit quickly.
3. **Exact navigation entry point:** Tapping any shop in `SalesmanShopsScreen`.
4. **Header content:** Shop Name, `StatusBadge` (`Verified` / `Pending approval`), `✕`.
5. **Exact buttons and their positions:** Action bar directly below meta: **`[+ Take order]`** (Primary), `[Repeat last order]` (when `orders.length > 0`), `[Log visit (No sale)]`; Meta links: `[Call]` (if phone present), `[Maps]` (if GPS present).
6. **Search, filter and calendar behavior:** None inside sheet.
7. **Main content structure:** Safe-area `AppSheet` -> Shop Info card -> Action bar -> Summary (`X orders · ₹Total`) -> Recent Orders (`OrderCard` list). Tapping `[Log visit (No sale)]` opens `LogVisitSheet` (`AppSheet`) with single-tap reason options (`Shop closed`, `Stock sufficient`, `Owner away`, `Will order later`, `Other`) + optional note + `[Save visit]`.
8. **Information shown in every list row/card:** Unified `OrderCard`s showing Order Ref, IST date, Status, box count, Grand Total `₹`.
9. **Tap and navigation behavior:** `[+ Take order]` opens `BookingScreen` pre-bound to this shop; `[Repeat last order]` opens `BookingScreen` pre-filled with last order's items at current prices; tapping an order opens `OrderDetailSheet`.
10. **Primary action:** `[+ Take order]`.
11. **Secondary and destructive actions:** `[Repeat last order]`, `[Log visit (No sale)]`. No destructive actions.
12. **Validation and error behavior:** Visit log requires selecting 1 reason (`Other` requires short note).
13. **Empty, loading and offline states:** Zero orders shows `"No orders yet — tap Take order to start"`; repeat button hidden when 0 past orders.
14. **Role permissions:** Salesman (assigned shops only).
15. **Required backend data and RPC:** `salesman_shop_detail`, `log_visit`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` (`>= 44dp` buttons).
17. **Acceptance criteria:** Repeat order refreshes prices to current active rates; Visit logging completes in `<= 2 taps`; zero stray dots when phone/GPS missing.

### 3.6 Salesman Book Order (`BookingScreen`)
1. **Screen name and role:** Book Order (`BookingScreen`) — Salesman (Dedicated Full-Screen Form).
2. **Screen purpose:** Fast, accurate field order entry using the shared grouped catalogue, flexible `Box`/`DZ`/`Carton` stepper, automatic free schemes, negotiated rate requests, and voice entry.
3. **Exact navigation entry point:** `[+ Take order]` from `SalesmanHome`, `SalesmanShopDetailSheet`, or `[Repeat order]`.
4. **Header content:** `←` Back (confirms discard if cart non-empty), Title `"Book order"`, right-aligned `[🎤 Voice]` button (`44×44dp`).
5. **Exact buttons and their positions:** Top sticky selectors: `[Shop: Select ▾]` + `[Distributor: Kailas Enterprise ▾]`; Below: `SearchField`; Per fragrance row: `QuantityStepper` (`− | Qty | + | Box/DZ/Carton`), tappable Rate pill (`₹120/bx · Request rate`), Free qty indicator; Bottom sticky cart bar: `N items · X bx (+Y free) · ₹Total` + **`[Review order →]`**.
6. **Search, filter and calendar behavior:** Instant `SearchField` auto-expands matching collections; no date picker (orders stamp server IST time).
7. **Main content structure:** Dedicated full-screen workflow (`BottomNav` hidden) -> Context bar (Shop + Distributor) -> Grouped **`ProductBrowser`** (`product_collections` ordered by `sort_order`, including `Assorted box` option where enabled) -> Sticky bottom cart bar above `insets.bottom`.
8. **Information shown in every list row/card:** Collection header: Name, fragrance count, selected item badge (`2 selected`), `▸/▾`. Fragrance row: Name, MRP + active rate (`ProductPriceLine`), `QuantityStepper`, active free-scheme chip (`+2 bx Free`), requested-rate tag (if edited), right-aligned live line total `₹`.
9. **Tap and navigation behavior:** Tap Shop selector -> searchable `AppSheet` with `[+ Add shop]`; Tap `[🎤 Voice]` -> `VoiceOrderConfirmSheet` (Spec 3.7); Tap Rate pill -> `AppDialog` to propose negotiated rate + note; Tap `[Review order →]` -> `OrderReviewSheet` (Spec 3.8).
10. **Primary action:** `[Review order →]` on sticky cart bar.
11. **Secondary and destructive actions:** `[🎤 Voice]`, `[Request rate]`, `[Add free qty]` (when permitted), `[Clear cart]` (`ConfirmDialog`).
12. **Validation and error behavior:** `[Review order →]` disabled until Shop selected and `totalPaidBoxes > 0`; negotiated rate requires non-negative value + short reason; switching unit (`Box` <-> `DZ` <-> `Carton`) preserves exact underlying boxes.
13. **Empty, loading and offline states:** Uses cached `catalogue()` seamlessly offline; shows subtle `"Offline mode — order will save to queue"` banner when disconnected.
14. **Role permissions:** Salesman only.
15. **Required backend data and RPC:** `catalogue()` (with `carton_quantity` **`[Pending Schema Approval Gap 4]`**), `active_schemes()`, `create_order(request_key, …)`.
16. **Mobile and desktop behavior where applicable:** Tuned for one-handed `360×640` thumb reach; sticky cart bar stays cleanly above keyboard & gesture bar.
17. **Acceptance criteria:** Uses shared grouped `ProductBrowser` & `QuantityStepper` (`Box`/`DZ`/`Carton`, never `"Dozen"`); switching units preserves boxes; voice input never bypasses confirmation; offline booking never loses cart.

### 3.7 Salesman Voice Order Input & Confirmation (`VoiceOrderConfirmSheet`)
1. **Screen name and role:** Voice Order Confirmation (`VoiceOrderConfirmSheet`) — Salesman.
2. **Screen purpose:** Capture spoken product orders in English, Gujarati, or Hindi (`en-IN`/`gu-IN`/`hi-IN`), parse into structured lines, and require explicit verification before adding to cart.
3. **Exact navigation entry point:** `[🎤 Voice]` button in `BookingScreen` header.
4. **Header content:** `"Voice order"`, inline language toggle `[EN | ગુ | हि]`, `✕`.
5. **Exact buttons and their positions:** Center animated `[Tap to speak / Stop]` button; Per parsed row: inline `QuantityStepper` + `[✕]` remove; Sticky footer: `[Speak again]` + **`[Add to cart]`**.
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** Safe-area `AppSheet` -> Live transcript box -> Parsed matched items list (`Collection · Fragrance · Qty + Unit`) -> Unmatched words warning box (`"Could not match: …"`).
8. **Information shown in every list row/card:** Parsed row: Matched Collection & Fragrance, editable `QuantityStepper` (`Box`/`DZ`/`Carton`), `[Remove]` icon.
9. **Tap and navigation behavior:** `[Add to cart]` merges confirmed rows into `BookingScreen` cart and auto-expands matched collections.
10. **Primary action:** `[Add to cart]` (disabled when 0 matched rows).
11. **Secondary and destructive actions:** `[Speak again]`, `[Remove item]`, `[Switch voice language]`.
12. **Validation and error behavior:** Mic permission denied displays plain guidance + `[Type instead]`; unrecognized speech never adds guessed items silently.
13. **Empty, loading and offline states:** Listening pulse animation; offline speech recognition falls back cleanly with `"Voice requires internet — use catalogue search instead"`.
14. **Role permissions:** Salesman only.
15. **Required backend data and RPC:** Client-side `voiceOrder.ts` matcher against cached `catalogue()`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` on mobile.
17. **Acceptance criteria:** Default locale follows active app language (`en`/`gu`/`hi`); unmatched text is explicitly flagged; NEVER auto-submits an order without user confirmation.

### 3.8 Salesman Cart Review & Order Confirmation (`OrderReviewSheet`)
1. **Screen name and role:** Cart Review & Confirmation (`OrderReviewSheet`) — Salesman.
2. **Screen purpose:** Final numbered verification of shop, distributor, items, free goods, negotiated rates, and grand total before placing order, followed by instant WhatsApp slip sharing.
3. **Exact navigation entry point:** `[Review order →]` sticky footer button in `BookingScreen`.
4. **Header content:** `"Review order"` (pre-submit) -> `"Order placed ✓"` (post-submit), Subtitle `Shop · Distributor`, `✕`.
5. **Exact buttons and their positions:** Pre-submit sticky footer: `[Edit items]` (left) + **`[Place order]`** (right). Post-submit: Language toggle `[EN | ગુ | हि]`, Primary **`[Share on WhatsApp]`**, Secondary `[Done]`.
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** Safe-area `AppSheet` -> Shop & Distributor summary -> Numbered `ITEMS` table (matching `OrderDetailSheet` anatomy!) -> Subtotal / Discount / Grand Total -> Optional Order Note input (`returnKeyType="done"`). Post-submit displays Order Ref (`PP-202612-0042`) or `"Saved offline · Will sync when online"`.
8. **Information shown in every list row/card:** Numbered row (`1.`, `2.`): Collection · Fragrance, Qty & Unit, Rate (or `Rate requested: ₹115` / `Free`), Line Total `₹`.
9. **Tap and navigation behavior:** `[Place order]` commits via idempotent `request_key` (or queues to `offlineDraft.ts` on network failure); `[Share on WhatsApp]` launches WhatsApp with formatted text from `orderSlip.ts`.
10. **Primary action:** `[Place order]` -> `[Share on WhatsApp]`.
11. **Secondary and destructive actions:** `[Edit items]` returns to `BookingScreen` with full cart intact.
12. **Validation and error behavior:** Double-tap guarded by `submitting` lock + deterministic `request_key`.
13. **Empty, loading and offline states:** Submit shows `"Placing order…"`; offline seamlessly saves to `SecureStore` and confirms `"Saved offline — zero data lost"` while still enabling WhatsApp slip preview!
14. **Role permissions:** Salesman only.
15. **Required backend data and RPC:** `create_order(p_request_key, …)`, local `offlineDraft.ts`, `orderSlip.ts`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` with sticky footer above `insets.bottom`.
17. **Acceptance criteria:** Numbered line breakdown matches `OrderDetailSheet`; WhatsApp slip works identically in English, Gujarati, and Hindi; zero duplicate orders on retry.

### 3.9 Salesman Orders History & Allowed Order Amendments (`OrdersScreen` + `EditOrderScreen`)
1. **Screen name and role:** Salesman Orders & Edit Order — Salesman (Tab 3 of 5).
2. **Screen purpose:** Track all booked orders, inspect itemized status/delivery progress, repeat past orders, and amend open `Placed` (`pending`) orders when allowed.
3. **Exact navigation entry point:** Bottom nav tab `Orders`.
4. **Header content:** Title `"My orders"`, right-aligned `[+ Take order]`.
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (`Status`, `Distributor`).
6. **Search, filter and calendar behavior:** `CalendarDateButton` (zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`) + 25/page pagination.
7. **Main content structure:** Summary strip (`Orders · Delivered · Pending`) -> `"Showing X of Y orders"` -> unified **`OrderCard`** list. Tapping opens `OrderDetailSheet`; tapping `[Edit order]` (enabled ONLY while status == `pending`) opens **`EditOrderScreen`** using shared grouped `ProductBrowser` + `QuantityStepper` + reason/note -> `[Save changes]`.
8. **Information shown in every list row/card:** Unified `OrderCard` (Shop, StatusBadge, Order Ref + IST Date, Distributor, Qty + Grand Total `₹`, Partial delivery bar).
9. **Tap and navigation behavior:** Card tap -> `OrderDetailSheet`; `[Edit order]` -> `EditOrderScreen`; `[Repeat order]` -> `BookingScreen`.
10. **Primary action:** Tap order to view detail / share WhatsApp / repeat.
11. **Secondary and destructive actions:** `[Edit order]` (only while `pending`); `[Cancel order]` (only if allowed by business rule while `pending`, requires reason).
12. **Validation and error behavior:** If distributor accepted/delivered while salesman was editing, server rejects cleanly with `"Order was already accepted by distributor and can no longer be edited."`.
13. **Empty, loading and offline states:** `"No orders match these filters · [Clear filters]"`; 25/page auto-load + `[Load more]`.
14. **Role permissions:** Salesman sees & amends own `pending` orders only.
15. **Required backend data and RPC:** `my_orders_page`, `salesman_order_detail`, `edit_order`.
16. **Mobile and desktop behavior where applicable:** Single-column mobile card stack.
17. **Acceptance criteria:** Zero preset date chips; zero status pill rows; `EditOrderScreen` uses grouped `ProductBrowser` + `QuantityStepper` (`Box`/`DZ`/`Carton`).

### 3.10 Salesman Products Reference & More Hub (`SalesmanProductsScreen` + `SalesmanMoreScreen`)
1. **Screen name and role:** Products Reference (Tab 4 of 5) & More Hub (Tab 5 of 5) — Salesman.
2. **Screen purpose:** Quick read-only grouped product/rate/scheme lookup during shop conversations (`Products`), plus Attendance calendar, Allowance/Pay statement, Today's Sheet, Profile, and Language switching (`More`).
3. **Exact navigation entry point:** Bottom nav tabs `Products` and `More`.
4. **Header content:** `"Products"` (with `SearchField`) / `"More"` (with Salesman name & active distributor).
5. **Exact buttons and their positions:** `Products`: `SearchField` + `[Filter ▾]` (`Collection`, `Has active scheme`); `More`: Menu cards (`My Attendance`, `My Pay & Allowances`, `Today's Sheet`, `Language: EN | ગુ | हि`, `Sign out`).
6. **Search, filter and calendar behavior:** `Products` search auto-expands matched collections; `My Attendance` & `My Pay` use month switcher (`◀ Dec 2026 ▶`).
7. **Main content structure:** `Products`: Grouped **`ProductBrowser`** (read-only mode with MRP, Retail Rate, `Carton` pack size, active scheme pill, authentic PrayPure imagery). `More`: Clean grouped cards opening safe-area sub-screens/sheets for Attendance (showing `Admin edit` badge & note), Allowance/Pay statement (excluding cancelled payouts), and instant Language toggle (`en` / `gu` / `hi`).
8. **Information shown in every list row/card:** Fragrance name, `MRP ₹150 · Rate ₹120/bx`, active scheme tag; Attendance day row: Date, Check-in time, StatusBadge, `Admin edit` note if overridden; Pay card: Days worked, Base, Daily allowance, Travel, Paid, Balance payable.
9. **Tap and navigation behavior:** Tapping any `More` card opens its sub-screen; tapping a language updates UI, voice locale, and WhatsApp slips immediately.
10. **Primary action:** Quick lookup / language toggle.
11. **Secondary and destructive actions:** `[Sign out]` (`ConfirmDialog`, warns if unsynced offline orders exist!).
12. **Validation and error behavior:** Sign-out warns strongly if `offlineDraft` queue is non-empty (`"You have 1 unsynced offline order. Sync before signing out."`).
13. **Empty, loading and offline states:** `Products` works 100% offline from cached catalogue; Attendance/Pay show loading spinner or cached month.
14. **Role permissions:** Salesman (own records only).
15. **Required backend data and RPC:** `catalogue()`, `my_attendance_month`, `my_payroll_month`, `update_my_language` **`[Pending Schema Approval Gap 7]`**.
16. **Mobile and desktop behavior where applicable:** Single-column mobile layout (`>= 44dp` targets).
17. **Acceptance criteria:** Sign-out protects unsynced offline drafts; language toggle translates UI & WhatsApp slips across EN/GU/HI; `Products` strictly grouped by collection.

---

## PART 4: DISTRIBUTOR SCREENS & DIALOGS

### 4.1 Distributor Home & Notification Inbox (`DistributorHomeScreen` + `NotificationInboxSheet`)
1. **Screen name and role:** Distributor Home & Notification Inbox — Distributor (Tab 1 of 4).
2. **Screen purpose:** Surface incoming retail orders, Admin-placed replenishment notices, low-stock alerts, sales/credit KPIs, and an interactive Notification Inbox.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Home` (default Distributor landing screen).
4. **Header content:** Distributor Name (`"Kailas Enterprise"`), Subtitle IST Date, right-aligned **`[🔔 Inbox (3)]`** button (`44×44dp`) + `[📅 Date ▾]`.
5. **Exact buttons and their positions:** Header: `[🔔]` + `[📅 Date ▾]`; Action Alerts strip (tappable); Quick Actions: `[Review orders]`, `[+ Order stock]`, `[My retailers]`.
6. **Search, filter and calendar behavior:** `CalendarDateButton` (Single day / Range, zero preset chips) drives sales KPIs.
7. **Main content structure:** (1) Priority Alerts (`4 new retail orders`, `1 order placed by Admin`, `3 low stock products`), (2) `FinancialSummary` (`Retail Booked · Delivered · Pending`, `My Stock Value`, `PrayPure Payable / Retailer Receivable` **`[Pending Schema Approval Gap 5]`**), (3) Quick Actions, (4) Latest Incoming Orders (`OrderCard`s). Tapping `[🔔]` opens `NotificationInboxSheet` (`AppSheet`) listing unread/read notifications with `[Mark all read]`.
8. **Information shown in every list row/card:** Notification row: Icon, title (`"Admin placed replenishment order SO-202612-0014"`), IST relative time, unread dot, `▸`.
9. **Tap and navigation behavior:** Tapping an alert or notification navigates directly to the target `OrderDetailSheet` or filtered `Orders` / `Stock` tab and marks notification read.
10. **Primary action:** `[Review orders]` / Tap top alert.
11. **Secondary and destructive actions:** `[Mark all read]` inside Notification Inbox.
12. **Validation and error behavior:** Partial KPI error shows card-level `[Retry]`.
13. **Empty, loading and offline states:** `"All caught up — no pending alerts"`; offline displays `OfflineBanner`.
14. **Role permissions:** Distributor sees only own business, own stock, assigned retailers, and assigned retail orders.
15. **Required backend data and RPC:** `distributor_dashboard(p_from, p_to)`, `distributor_notifications_list`, `mark_notifications_read`, `distributor_orders_page`.
16. **Mobile and desktop behavior where applicable:** 2-column KPIs on mobile; 3-column dashboard + inbox side panel on desktop.
17. **Acceptance criteria:** Admin-placed replenishment orders trigger visible alert & inbox notification; zero preset date chips; tap-through preserves filter context.

### 4.2 Distributor Orders (`DistributorOrdersScreen`)
1. **Screen name and role:** Distributor Orders (`DistributorOrdersScreen`) — Distributor (Tab 2 of 4).
2. **Screen purpose:** Manage all incoming retail orders across `Placed` (New), `Accepted` (Pending delivery), `Part delivered`, `Delivered` (Completed), and `Declined`/`Cancelled`.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Orders`, or tap-through from `DistributorHome`.
4. **Header content:** Title `"Retail orders"`, right-aligned `[↻]`.
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (`Status` checkboxes, `Salesman`, `Area`, `Has requested rate`). Zero horizontal status pill rows!
6. **Search, filter and calendar behavior:** 300ms `SearchField` + `CalendarDateButton` (zero preset chips) + `MultiFilterSheet` with deferred `[Apply (N)]` and `[Reset]`.
7. **Main content structure:** Summary KPI strip (`Booked · Delivered · Pending`) -> `"Showing X of Y orders"` -> 25/page list of unified **`OrderCard`**s.
8. **Information shown in every list row/card:** Unified `OrderCard`: Shop Name + `StatusBadge`, Order Ref + IST Date, Area · Salesman (+ `"Rate requested"` pill if applicable), Item/Box count + Grand Total `₹`, Partial delivery progress bar.
9. **Tap and navigation behavior:** Tapping any `OrderCard` opens `OrderDetailSheet` with Distributor actions (Spec 4.3 & 4.4).
10. **Primary action:** Tap order card to review/accept/deliver.
11. **Secondary and destructive actions:** Inside `OrderDetailSheet`.
12. **Validation and error behavior:** Plain error state + `[Try again]`.
13. **Empty, loading and offline states:** 25/page auto-load + `[Load more]`; `"No orders match these filters · [Clear filters]"`.
14. **Role permissions:** Distributor (strictly scoped to `orders.distributor_id = my_distributor_id`).
15. **Required backend data and RPC:** `distributor_orders_page`, `distributor_order_detail`.
16. **Mobile and desktop behavior where applicable:** Single-column mobile cards; desktop list + right detail drawer.
17. **Acceptance criteria:** Zero horizontal filter pill rows; zero date preset chips; zero duplicate `All`; consistent `OrderCard` anatomy.

### 4.3 Distributor Order Review — Accept / Adjust / Decline (`DistributorOrderReviewActions`)
1. **Screen name and role:** Order Review Actions (inside `OrderDetailSheet`) — Distributor.
2. **Screen purpose:** Review new (`Placed`) retail orders with live stock visibility and negotiated-rate highlights, then Accept, Adjust items/rates with audit trail, or Decline with a mandatory reason.
3. **Exact navigation entry point:** Opening any `Placed` or `Accepted` order in `OrderDetailSheet`.
4. **Header content:** Inherits `OrderDetailSheet` header.
5. **Exact buttons and their positions:** Sticky footer for `Placed` order: `[Decline]` (destructive quiet, left), `[Adjust]` (secondary), **`[Accept]`** (primary right). Once `Accepted`, primary CTA becomes **`[Deliver]`**.
6. **Search, filter and calendar behavior:** Inside `Adjust` (`EditOrderScreen`), uses grouped `ProductBrowser` with `SearchField`.
7. **Main content structure:** Each item line in `OrderDetailSheet` shows Distributor's own stock pill (`In stock: 36 bx` / `Short by 6 bx`) and highlights salesman-requested rate (`Requested ₹115/bx · Std ₹120/bx`). Tapping `[Adjust]` opens grouped `ProductBrowser` + `QuantityStepper` (`Box`/`DZ`/`Carton`) + rate approval toggle + mandatory `Reason` -> `[Save changes]`. Tapping `[Decline]` opens `ConfirmDialog` requiring `Reason`.
8. **Information shown in every list row/card:** Numbered order item + own-stock availability + negotiated rate delta.
9. **Tap and navigation behavior:** `[Accept]` updates status immediately and swaps primary CTA to `[Deliver]`; `[Adjust]` commits `order_line_changes` and notifies salesman; `[Decline]` marks order declined and notifies salesman.
10. **Primary action:** `[Accept]` (on `Placed`) -> `[Deliver]` (on `Accepted` / `Part delivered`).
11. **Secondary and destructive actions:** `[Adjust]`, `[Share WhatsApp]`; Destructive: `[Decline]` (mandatory reason >= 3 chars).
12. **Validation and error behavior:** Adjust requires `>= 1` remaining item and non-empty reason; Decline disabled until reason >= 3 chars.
13. **Empty, loading and offline states:** Action buttons show spinner & lock while in-flight; offline disables mutations.
14. **Role permissions:** Assigned Distributor (or Admin).
15. **Required backend data and RPC:** `distributor_accept_order`, `distributor_adjust_order`, `distributor_decline_order`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` & `ConfirmDialog`.
17. **Acceptance criteria:** Stock availability visible before accepting; all adjustments & declines capture plain reason in `order_status_history`/`order_line_changes`.

### 4.4 Distributor Full & Partial Delivery — Mixed-Fragrance SKU Allocation & Backorder (`DeliverOrderSheet`)
1. **Screen name and role:** Full & Partial Delivery Checklist (`DeliverOrderSheet`) — Distributor (and Admin).
2. **Screen purpose:** Dispatch full or partial quantities against an order, clearly flag stock shortages as remaining backorders, and allocate exact fragrance SKUs for **`Assorted box`** (mixed-fragrance) lines so inventory stays 100% accurate.
3. **Exact navigation entry point:** `[Deliver]` CTA in `OrderDetailSheet` on `Accepted` or `Part delivered` orders.
4. **Header content:** `"Deliver order"`, Subtitle `"PP-202612-0042 · Shree Ganesh Store"`, `✕`.
5. **Exact buttons and their positions:** Top quick toggle: `[Fill available max]` / `[Clear all]`; Per line: `QuantityStepper` (`Box`/`DZ`/`Carton`); Per `Assorted box` line: **`[Pick fragrances (X / Y bx)]`**; Sticky footer: Live total (`Delivering 24 bx · ₹2,880`) + `[Cancel]` + **`[Confirm delivery]`**.
6. **Search, filter and calendar behavior:** None (scoped strictly to remaining lines of this order).
7. **Main content structure:** Safe-area `AppSheet` (`min 24dp` top clearance, `KeyboardAvoidingView`) listing every remaining order line:
   - **Standard Fragrance Line:** Name, `Ordered 24 · Delivered 0 · Remaining 24`, Own Stock (`My stock: 12 bx`), `QuantityStepper` capped at `min(remaining, my_stock)`. When `my_stock < remaining`, displays amber **Backorder / Stock Shortage banner**: `"Short by 12 bx — 12 bx will stay pending (backorder)"`.
   - **Mixed-Fragrance (`Assorted box`) Line:** Displays `Assorted box · Aura (Remaining: 12 bx)` + expandable fragrance allocation sub-list showing every active Aura fragrance with own-stock count and `QuantityStepper`, plus live allocation bar **`Allocated: 12 / 12 bx ✓`** (or amber `Allocated: 6 / 12 bx — pick 6 more`).
   - Optional Delivery Note at bottom.
8. **Information shown in every list row/card:** Ordered, Already Delivered, Remaining, My On-Hand Stock, Delivering Now (`QuantityStepper`), Resulting Backorder (`Remaining after this batch`), Line Value `₹`.
9. **Tap and navigation behavior:** Adjusting any stepper live-recalculates batch total & remaining backorder; expanding `Assorted box` lets distributor pick exact boxes per fragrance (e.g., 4 Chandanwood + 4 Mogra + 4 Rose = 12 bx); `[Confirm delivery]` deducts exact SKU stock and records delivery batch.
10. **Primary action:** `[Confirm delivery]` (disabled until total delivering boxes > 0 AND all delivering `Assorted box` lines have `allocated === delivering`).
11. **Secondary and destructive actions:** `[Clear all]`, `[Cancel]`. Reversal (`[Undo batch]`) is available on the resulting Delivery Batch card in `OrderDetailSheet` (`ConfirmDialog` requiring reason).
12. **Validation and error behavior:** Hard-blocks delivering > `remaining` or > `my_stock`; hard-blocks unallocated `Assorted box` lines with clear inline callout; concurrent stock changes trigger plain error + live reload.
13. **Empty, loading and offline states:** Loading stock balances before enabling inputs; offline disables delivery confirmation.
14. **Role permissions:** Assigned Distributor or Admin.
15. **Required backend data and RPC:** `distributor_own_stock`, `deliver_order_items` (with `mix_allocations` array per assorted line), `reverse_delivery_batch`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` with sticky summary footer on mobile; `600px` centered modal on desktop.
17. **Acceptance criteria:** Partial delivery cleanly retains exact backorder quantities; `Assorted box` lines enforce exact fragrance SKU allocation (`sum === delivering`); stock deducts atomically and restores cleanly on `[Undo batch]`; zero `"Mix"` / `"SKU"` jargon in user-facing labels.

### 4.5 Distributor Stock — Own Grouped Catalogue & Low Stock Alert (`DistributorStockScreen`)
1. **Screen name and role:** Distributor Stock (`DistributorStockScreen`) — Distributor (Tab 3 of 4).
2. **Screen purpose:** View own inventory grouped by `product_collections`, configure personal low-stock alerts, access stock history/corrections, and switch to Replenishment Ordering / My Requests.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Stock`.
4. **Header content:** Title `"Stock"`, right-aligned `[+ Order stock]` CTA.
5. **Exact buttons and their positions:** Top 3-way segment (`My Stock` | `Order Stock` | `My Requests`); Utility row: `SearchField` + `[Filter ▾]` (`Low stock only`, `Out of stock`, `Collection`) + `[History]` button; Per fragrance row: `[Low stock alert]`, `[Add/remove]`.
6. **Search, filter and calendar behavior:** `SearchField` + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:** Summary strip (`Total boxes · Low stock items · Stock value`) -> Expandable grouped **`ProductBrowser`** (`product_collections` by `sort_order`).
8. **Information shown in every list row/card:** Fragrance name, On-hand stock (`42 bx · 3.5 DZ`), Low stock badge (when `<= alert`), Distributor's effective purchase rate (`MRP ₹150 · My rate ₹115/bx`), `[Low stock alert]` & `[Add/remove]` buttons.
9. **Tap and navigation behavior:** Expand collection -> tap `[Low stock alert]` (`AppDialog`) or `[Add/remove]` (Spec 4.6); tap `[History]` (Spec 4.6); tap `Order Stock` or `[+ Order stock]` (Spec 4.7).
10. **Primary action:** `[+ Order stock]` (switches to Replenishment Order).
11. **Secondary and destructive actions:** `[Low stock alert]`, `[Add/remove]`, `[History]`.
12. **Validation and error behavior:** Alert threshold must be integer `>= 0`.
13. **Empty, loading and offline states:** Loading spinner; `"No products match these filters · [Clear filters]"`.
14. **Role permissions:** Distributor (own stock & own effective rates only; cannot edit own rates).
15. **Required backend data and RPC:** `distributor_own_stock()`, `distributor_set_reorder_level(...)`.
16. **Mobile and desktop behavior where applicable:** Single-column grouped accordion on mobile; 2-column collection cards on desktop.
17. **Acceptance criteria:** Uses shared grouped `ProductBrowser` (B3); displays custom distributor rate accurately (read-only); uses `"Low stock alert"` (never `"Set reorder"`).

### 4.6 Distributor Stock History & Stock Correction (`DistributorStockHistoryAndCorrectionSheet`)
1. **Screen name and role:** Stock History & Stock Correction — Distributor.
2. **Screen purpose:** Inspect chronological stock movements (deliveries, replenishments, corrections, undos) and record physical stock corrections (`Add, remove or correct stock`) with mandatory reason.
3. **Exact navigation entry point:** `[History]` button or `[Add/remove]` fragrance button on `DistributorStockScreen`.
4. **Header content:** `"Stock history"` or `"Add, remove or correct stock"` + Fragrance subtitle, `✕`.
5. **Exact buttons and their positions:** History: `[📅 Date ▾]` + `[Filter ▾]` (`Delivery`, `Replenishment`, `Correction`, `Undo`); Correction sheet: Mode picker (`Add stock` | `Remove stock` | `Set exact count`), `QuantityStepper`, sticky footer `[Cancel]` + `[Save correction]`.
6. **Search, filter and calendar behavior:** History uses `CalendarDateButton` (zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`) + 25/page pagination.
7. **Main content structure:** Safe-area `AppSheet` -> Current balance card (`42 bx`) -> Mode selector -> `QuantityStepper` (`Box`/`DZ`/`Carton`) -> Live preview (`New balance: 40 bx`) -> Mandatory `Reason` field (`"2 boxes damaged"`).
8. **Information shown in every list row/card:** History row: IST date/time, Fragrance, Movement type badge, Delta (`+24 bx` green / `-12 bx` red), Running balance, Reference / Reason.
9. **Tap and navigation behavior:** `[Save correction]` calls `distributor_adjust_stock` and refreshes both stock list & history.
10. **Primary action:** `[Save correction]`.
11. **Secondary and destructive actions:** `[Cancel]`.
12. **Validation and error behavior:** Prevents negative resulting balance; requires reason >= 3 chars; zero delta disabled.
13. **Empty, loading and offline states:** `"No stock movements in selected date range"`; offline disables corrections.
14. **Role permissions:** Distributor (own stock only).
15. **Required backend data and RPC:** `distributor_stock_history(p_from, p_to, …)`, `distributor_adjust_stock(...)`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` with `KeyboardAvoidingView`.
17. **Acceptance criteria:** Plain label `"Add, remove or correct stock"` (B8); unit-preserving stepper; every adjustment audited with reason.

### 4.7 Distributor Replenishment Ordering & Dispatch/Receipt Confirmation (`DistributorReplenishScreen`)
1. **Screen name and role:** Replenishment Order & My Requests — Distributor (`Stock -> Order Stock` & `My Requests`).
2. **Screen purpose:** Place stock replenishment orders to PrayPure head office using the grouped catalogue at distributor's effective rates, track Admin-placed or self-placed requests, and confirm receipt of dispatched stock.
3. **Exact navigation entry point:** `Stock -> Order Stock` / `My Requests`, or `DistributorHome -> [+ Order stock]`.
4. **Header content:** Inherits `DistributorStockScreen` header with active segment highlighted.
5. **Exact buttons and their positions:** `Order Stock`: `SearchField` + `[Filter ▾]` (`Low stock only`) + sticky bottom bar (`N items · X bx · ₹Total` + **`[Review & submit →]`**). `My Requests`: `[📅 Date ▾]` + `[Filter ▾]` (`Submitted`, `Dispatched`, `Received`, `Placed by Admin`) + **`[Confirm receipt]`** on dispatched requests **`[Pending Schema Approval Gap 3]`**.
6. **Search, filter and calendar behavior:** `Order Stock` search auto-expands collections; `My Requests` uses `CalendarDateButton` (zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:** `Order Stock` renders shared grouped **`ProductBrowser`** with **`QuantityStepper`** (`Box`/`DZ`/`Carton`), showing distributor's effective/custom rates (e.g., *Chandanwood* `₹115/bx`) and low-stock helper pills (`"Low · 8 bx left"`). `My Requests` renders 25/page unified **`OrderCard`**s; tapping opens `OrderDetailSheet` with dispatch batch breakdown and `[Confirm receipt]` dialog.
8. **Information shown in every list row/card:** `Order Stock`: Fragrance, Current stock, Effective rate, `QuantityStepper`, live line total; `My Requests`: Unified `OrderCard` (`SO-202612-0015`, StatusBadge, `"Placed by Admin"` pill if applicable, boxes & Grand Total `₹`).
9. **Tap and navigation behavior:** `[Review & submit →]` opens numbered Review `AppSheet` -> `[Submit order]`; tapping `[Confirm receipt]` opens `ReceiptConfirmDialog` confirming exact dispatched boxes received into `My Stock`.
10. **Primary action:** `[Review & submit →]` / `[Submit order]` / `[Confirm receipt]`.
11. **Secondary and destructive actions:** `[Cancel request]` (while `submitted`, requires reason).
12. **Validation and error behavior:** Requires `>= 1` item with qty > 0; blocks duplicate double-tap submission.
13. **Empty, loading and offline states:** `"No replenishment requests yet · [+ Order stock]"`; offline disables submit with `OfflineBanner`.
14. **Role permissions:** Distributor (own requests only).
15. **Required backend data and RPC:** `distributor_own_stock`, `distributor_effective_prices`, `distributor_create_stock_order`, `distributor_stock_orders_page`, `distributor_confirm_stock_receipt` **`[Pending Schema Approval Gap 3]`**.
16. **Mobile and desktop behavior where applicable:** Grouped accordion + sticky bottom cart bar on mobile; split catalogue + cart sidebar on desktop.
17. **Acceptance criteria:** Displays exact distributor-specific custom rates; uses grouped `ProductBrowser` + `QuantityStepper` (`Box`/`DZ`/`Carton`); clearly labels Admin-placed orders (`"Placed by Admin"`).

### 4.8 Distributor Retailers Directory, Shop Detail & Registration Request (`DistributorRetailersScreen`)
1. **Screen name and role:** Retailers Directory & Registration Request — Distributor (`Profile -> My Retailers`).
2. **Screen purpose:** Browse assigned retailer shops, inspect shop business & full order history, and request registration of new retailers for Admin approval.
3. **Exact navigation entry point:** `Profile -> My Retailers`, or `DistributorHome -> [My retailers]`.
4. **Header content:** `←` Back, Title `"My retailers"`, right-aligned `[+ Add retailer]` CTA.
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (`Area`, `Verified / Pending approval`, `Has pending orders`).
6. **Search, filter and calendar behavior:** 300ms `SearchField` + `MultiFilterSheet` (deferred `[Apply]`, zero duplicate `All`).
7. **Main content structure:** `"Showing X of Y retailers"` -> 25/page **`EntityRow`** cards -> Tapping opens `ShopDetailSheet` (Profile, `[Call]`, `[Maps]`, Order count & Total `₹`, Receivable balance, Recent `OrderCard`s + `[View all orders →]`). `[+ Add retailer]` opens `RegisterRetailerSheet` (`AppSheet`, phone optional, submitted as `Pending approval`).
8. **Information shown in every list row/card:** Line 1: Shop Name + `Pending approval` badge (if pending); Line 2: `Area · Phone` (zero stray dots); Line 3: `14 orders · ₹52,400 · Due ₹4,400 ▸`.
9. **Tap and navigation behavior:** Row tap -> `ShopDetailSheet`; Order tap -> `OrderDetailSheet`; `[+ Add retailer]` -> safe-area `RegisterRetailerSheet`.
10. **Primary action:** `[+ Add retailer]` / `[Submit request]`.
11. **Secondary and destructive actions:** `[Call shop]`, `[View all orders →]`. Distributors cannot delete shops.
12. **Validation and error behavior:** Requires Shop Name & Area; phone optional (10 digits if entered); warns on duplicate shop name in same area.
13. **Empty, loading and offline states:** `"No retailers match these filters · [Clear filters]"`.
14. **Role permissions:** Distributor (scoped strictly to own assigned retailers).
15. **Required backend data and RPC:** `distributor_shops_page`, `distributor_shop_detail`, `distributor_request_shop`.
16. **Mobile and desktop behavior where applicable:** Single-column `EntityRow` + bottom sheet on mobile; table + side detail pane on desktop.
17. **Acceptance criteria:** Zero stray dots; uses `"Pending approval"` (never `"Provisional"`); tapping any retailer opens full order history & totals.

### 4.9 Distributor Profile, Credit Statements, Payment Recording, Sales Reports & Visits (`DistributorProfileFinanceScreen`)
1. **Screen name and role:** Profile, Credit, Payments, Sales Reports & Salesman Visits — Distributor (Tab 4 of 4).
2. **Screen purpose:** Unified business hub for Company & Retailer credit statements, payment recording, calendar-driven sales reports, salesman visit summaries, and language/profile settings.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Profile`.
4. **Header content:** Title `"Profile & finance"`, Subtitle Distributor Name & City.
5. **Exact buttons and their positions:** Grouped Hub Cards: `My Retailers`, `Accounts & Credit` (`PrayPure Account` | `Retailer Credit` + `[+ Record payment]`), `Sales & Visit Reports` (`[📅 Date ▾]` + `[Share WhatsApp]`), `Language (EN | ગુ | हि)`, `[Sign out]`.
6. **Search, filter and calendar behavior:** Credit statements and Sales/Visit reports use `CalendarDateButton` (Single day / Range, zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:**
   - **Accounts & Credit (`[Pending Schema Approval Gap 5]`):** 2-way toggle (`PrayPure Account` vs `Retailer Credit`). Displays `Opening Balance + Billed − Paid = Outstanding (Overdue ₹)`, chronological ledger rows, and **`RecordPaymentSheet`** (`AppSheet`: Shop/Party, Amount `decimal-pad`, Mode `Cash`/`UPI`/`Cheque`/`Bank`, IST Date, Reference/Note -> `[Save payment]`).
   - **Sales & Visit Reports:** Primary Purchases vs Secondary Sales summary, Top Fragrances (grouped by collection), Salesman Visit Summary (`Salesman · Shops visited · Orders · No-sale visits` — tap to expand visit reasons), and `[Share summary on WhatsApp]`.
   - **Profile & Language:** Read-only business info + instant `English / ગુજરાતી / हिन्दी` toggle + `[Sign out]`.
8. **Information shown in every list row/card:** Ledger row: IST Date, Type (`Invoice` / `Payment` / `Opening`), Ref, Debit/Credit `₹`, Running balance; Visit row: Salesman, Shop, IST Time, Outcome (`Ordered ₹4,200` / `No sale: Shop closed`).
9. **Tap and navigation behavior:** Tapping a retailer in `Retailer Credit` opens their full statement + `[+ Record payment]`; tapping a salesman in `Visit Reports` expands individual visits or drills into `Orders` filtered to that salesman.
10. **Primary action:** `[+ Record payment]` (Credit) / `[Share summary on WhatsApp]` (Reports).
11. **Secondary and destructive actions:** `[Share payment receipt on WhatsApp]`; `[Sign out]` (`ConfirmDialog`).
12. **Validation and error behavior:** Payment amount must be `> 0`; date cannot be in future IST; confirmation required before logging payment exceeding current receivable (allows advance payment intentionally).
13. **Empty, loading and offline states:** `"No ledger entries in selected range"`; `"No visits logged in selected range"`; offline disables payment writes.
14. **Role permissions:** Distributor (strictly own company account, own retailers' credit, and assigned salesmen's visits).
15. **Required backend data and RPC:** `credit_openings`, `distributor_credit_statement` & `record_retailer_payment` **`[Pending Schema Approval Gap 5]`**, `distributor_sales_report`, `distributor_visits_summary`, `update_my_language` **`[Pending Schema Approval Gap 7]`**.
16. **Mobile and desktop behavior where applicable:** Single-column mobile hub; 2-column finance dashboard on desktop (`>= 900px`).
17. **Acceptance criteria:** Primary vs Secondary credit clearly separated; zero preset date chips; language switch updates entire Distributor app & WhatsApp slips cleanly across `en`, `gu`, and `hi`.
