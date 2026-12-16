# PrayPure Connect — Complete Screen Inventory & Rule Violation Audit (`0.1.23`)

**Audit Scope:** All **75 TypeScript/TSX files** (`App.tsx` + 74 files under `C:\pp\src\`) — read-only code freeze audit against `AGENTS.md` (Sections A–D).  
**Production Baseline:** Release `0.1.23` (`versionCode: 24`, 33 SQL migrations through `20261205161000`, 46 `public` tables, 4 views).  
**Companion Documents:** `AGENTS.md`, `docs/requirements-traceability.md`, `docs/UI_UX_DESIGN_SYSTEM.md`, `docs/USER_JOURNEYS.md`.

---

## Part 1: Complete Screen, Modal & Component Inventory

Every screen, overlay, major modal, and shared UI primitive in `C:\pp` is documented below with all **11 mandatory audit fields**.

---

### A. Auth, Routing Shells & Shared Account Flows

#### A1. Sign-In & Role Router (`SignIn`, `Connector`, `AdminDashboard`, `DistributorDashboard`, `Dashboard`)
- **Role:** Shared (Admin, Distributor, Salesman; legacy `retailer` unprovisioned)
- **Navigation path:** App Root -> `SignIn` -> role-routed Tab Shell
- **Screen / component file:** `App.tsx` (830 lines)
- **Current purpose:** Authenticates phone (`<10_digits>@phone.praypure.local`) or email via Supabase Auth, enforces active `profiles` row and `must_change_password` gate, mounts `SafeAreaProvider`/`SafeAreaView`, and renders role-specific bottom-tab shells plus Salesman overlays.
- **Available actions:** Sign in, toggle password visibility, switch bottom tabs, trigger hardware back handling, sign out, launch Salesman `More` sub-screens (`Attendance`, `Pay`, `Onboarding`, `Change Password`).
- **Backend RPCs and tables used:** `supabase.auth.signInWithPassword`, `signOut`, `profiles` (`SELECT`), `my_password_status`, `list_my_orders` (repeat order prefill via `buildRepeatPlan`).
- **UI inconsistencies:** Only file in the entire repo that uses `SafeAreaView`; bottom tab bars are duplicated three times inside `App.tsx` with slightly different styling and zero responsive desktop rail/sidebar for web viewports; `More` menu is inline in `App.tsx` (lines 195–258) rather than a dedicated screen.
- **Missing information:** No Language selector (`English` / `ગુજરાતી` / `हिन्दी`) on Sign-In or role shells; no offline connectivity banner at shell level.
- **Redundant controls:** `OnboardingScreen` link inside Salesman `More` menu duplicates Admin onboarding flows.
- **Navigation problems:** Overlays (`BookingScreen`, `NewShopScreen`, `VisitScreen`, `TodayScreen`) replace the entire shell statefully without breadcrumb/sheet consistency; no unified deep-link helper for entity detail sheets.
- **Proposed correction:** Extract shared `AppHeader`, `BottomNav`, and responsive `DesktopNav` (rail/sidebar at `>= 900px`); add global `I18nProvider` + offline banner; keep 3 role shells cleanly scoped (`Admin 5 tabs`, `Distributor 4 tabs`, `Salesman 5 tabs`).

#### A2. Forced & Voluntary Password Change
- **Role:** Shared (Admin, Distributor, Salesman)
- **Navigation path:** Post-login gate (`must_change_password = true`) OR `Manage -> Change Password` / `Profile -> Change Password` / `More -> Change Password`
- **Screen / component file:** `src/ChangePasswordScreen.tsx` (240 lines)
- **Current purpose:** Validates current password, enforces `>= 6` chars and non-identical new password, updates Supabase Auth password, clears `must_change_password`.
- **Available actions:** Enter old/new/confirm password, toggle visibility, submit, go back (disabled when forced).
- **Backend RPCs and tables used:** `supabase.auth.updateUser`, `mark_password_changed` (`profiles`).
- **UI inconsistencies:** Uses full-screen scroll view without `SafeAreaView` inset when presented standalone; hardcoded English strings.
- **Missing information:** No password strength hint; no multi-language labels (`en`/`gu`/`hi`).
- **Redundant controls:** None.
- **Navigation problems:** Consistent when opened from menus; forced gate blocks back cleanly.
- **Proposed correction:** Wrap in standardized `AppSheet` / full-screen safe-area form pattern (B6) and migrate strings to `src/i18n/`.

#### A3. Admin Idle PIN Lock
- **Role:** Admin
- **Navigation path:** Automatic on idle/resume OR `Manage -> Admin PIN Lock`
- **Screen / component file:** `src/admin/AdminLockScreen.tsx` (195 lines)
- **Current purpose:** Device-local 4-digit PIN lock (hashed in `SecureStore`) protecting the Admin console on shared/unattended phones.
- **Available actions:** Enter 4-digit PIN, set/change/clear PIN, fall back to full Sign Out.
- **Backend RPCs and tables used:** None (device-local `expo-secure-store` + `expo-crypto`).
- **UI inconsistencies:** Custom keypad layout lacks shared typography/safe-area wrapper; English-only copy.
- **Missing information:** None.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Adopt shared header/safe-area container and `src/i18n/` strings.

#### A4. GPS Tracking Consent Banner
- **Role:** Salesman
- **Navigation path:** Triggered on Salesman sign-in / `Home` before background GPS starts
- **Screen / component file:** `src/TrackingConsent.tsx` (42 lines)
- **Current purpose:** Explains IST work-hour GPS tracking and asks permission before enabling `expo-location` foreground service (`src/tracking.ts`, `src/useTracking.ts`).
- **Available actions:** Allow tracking, Dismiss / Later.
- **Backend RPCs and tables used:** `tracking_config`, `record_location_pings` (`location_pings`, `business_settings`).
- **UI inconsistencies:** Plain inline box; English-only copy.
- **Missing information:** Does not display configured IST work-hour window clearly in user's selected language.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Render inside `AppDialog` with clear IST hours summary and `en`/`gu`/`hi` copy.

#### A5. Field Onboarding Helper
- **Role:** Salesman / Admin (legacy shared)
- **Navigation path:** Salesman `More -> Onboarding` (`App.tsx` L200)
- **Screen / component file:** `src/OnboardingScreen.tsx` (209 lines)
- **Current purpose:** Legacy registration screen for adding distributors/retailers during initial rollout.
- **Available actions:** Register distributor or retailer.
- **Backend RPCs and tables used:** `register_distributor`, `register_retailer`, `distributors`, `retailers`.
- **UI inconsistencies:** Duplicates `NewShopScreen` and `AdminDistributorsScreen`; lacks safe-area wrapper and `en`/`gu`/`hi`.
- **Missing information:** Missing city/area dropdown alignment with latest `cities`/`city_areas`.
- **Redundant controls:** Entire screen duplicates `AdminDistributorsScreen` (for Admin) and `NewShopScreen` (for Salesman).
- **Navigation problems:** Exposes distributor onboarding path from Salesman `More` menu where salesmen should only request/register shops.
- **Proposed correction:** Retire from Salesman `More` menu (route shop creation exclusively to `NewShopSheet` / `Register Retailer Request`) and keep distributor creation strictly in Admin `Manage -> Distributors`.

---

### B. Admin Role (`AdminDashboard` — 5 Bottom Tabs: `Home` | `Stock` | `Orders` | `Team` | `Manage`)

#### B1. Admin Home (Business Overview)
- **Role:** Admin
- **Navigation path:** Tab 1 `Home`
- **Screen / component file:** `src/admin/AdminHomeScreen.tsx` (444 lines)
- **Current purpose:** Displays Secondary sales (Today's book, MTD, YTD), Primary sales (Fulfilled/Booked/Pending Today, MTD, YTD), Company stock valuation at MRP (switchable basis + breakdown), and actionable operational alerts.
- **Available actions:** Pull-to-refresh, open `(i)` info popovers, expand Stock Valuation breakdown, tap alert pills to deep-link into `Stock -> Requests`, `Orders` (aging), `Stock -> Owned` (low/out), `Manage -> Shops` (provisional).
- **Backend RPCs and tables used:** `admin_dashboard_summary` (`private.retail_order_metrics`, `orders`, `stock_orders`, `private.company_stock_valuation()`, `business_settings`, `retailers`, `stock_by_distributor_sku`, `company_stock_by_location_sku`).
- **UI inconsistencies:** Uses jargon (`Today's book`, `Provisional shops`, `SKUs`); lacks distributor-scope `FilterButton`; no desktop multi-column grid layout.
- **Missing information:** No outstanding credit / overdue receivables summary card (flagged in Gap 5); sales cards are not consistently tap-through to pre-filtered `Orders` / `Stock -> Requests`.
- **Redundant controls:** Repeated MTD/YTD sub-labels inside cramped 2-column boxes on small Android phones.
- **Navigation problems:** Tapping Secondary/Primary KPI cards does not uniformly jump to filtered lists.
- **Proposed correction:** Use unified `FinancialSummary` component with plain labels (`Retail sales`, `Company sales`, `Pending approval`, `Products`), add compact `[Filter ▾]` for distributor scope, wire every KPI & alert card to deep-link cleanly.

#### B2. Admin Stock Console (Owned Warehouse, Requests & Distributor Stock/Rates)
- **Role:** Admin
- **Navigation path:** Tab 2 `Stock` (`Owned` | `Requests` | `Distributors`)
- **Screen / component file:** `src/admin/AdminStockScreen.tsx` (1,873 lines — largest file in codebase; contains 7 inline `<Modal>` components)
- **Current purpose:** Manages company/contractor warehouses (`MAIN-WH`), embeds `AdminStockOrdersScreen`, and manages per-distributor stock, adjustments, on-behalf stock ordering, custom rates, and stock history.
- **Available actions:** Switch 3 top segments; in `Owned`: filter by location chips, toggle Box/DZ, open `Stock Entry`, `Transfer`, `Reconcile`, `Locations`, `History`, `Set reorder` modals; in `Distributors`: pick distributor, switch 5 nested sub-tabs (`Stock`, `Adjust stock`, `Order on behalf`, `Rates`, `History`), voice entry, save batch custom rates, set reorder level, view nested history.
- **Backend RPCs and tables used:** `admin_company_stock_overview`, `admin_list_stock_locations`, `admin_upsert_stock_location`, `admin_record_company_stock_batch`, `admin_transfer_company_stock`, `admin_reconcile_company_stock`, `admin_set_company_reorder_level`, `admin_company_stock_history`, `admin_distributor_catalogue`, `admin_record_distributor_stock_batch`, `admin_set_distributor_prices`, `admin_distributor_price_history`, `admin_distributor_stock_history`, `distributor_stock`, `set_reorder_level`, `place_stock_order`, `admin_stock_order_status` (`stock_locations`, `company_stock_movements`, `company_stock_levels`, `stock_movements`, `stock_levels`, `distributor_product_prices`, `distributor_price_history`, `stock_orders`).
- **UI inconsistencies:**
  - **Severe B7 violation:** Under `Distributors -> Stock`, expanding a product (e.g., *Chandanwood*) shows ONLY `[Set reorder]` — NO way to edit that distributor's rate without leaving and hunting in the separate `Rates` sub-tab!
  - **Severe B1/B2 violations:** Horizontal location chip bar in `Owned` (L246–257), 5 nested horizontal sub-tabs in `Distributors` (L815–826), date mode toggle chips + `OrderDateBar` preset chips in `History` (L1156–1165).
  - **Severe B6 violation:** All **7 `<Modal>` components** (L1257, L1327, L1422, L1538, L1652, L1725, L1760) lack `useSafeAreaInsets()` and clip on notched/small Android phones.
  - **Severe B8 violation:** Displays `ATP`, `SKU`, `Reconcile`, `Set reorder`, `Reorder level`.
  - **B3 partial:** Missing `Carton` unit switching in `ProductBrowser` steppers.
- **Missing information:** No inline standard-vs-custom rate + price history when viewing a product under a distributor; no stock value per distributor.
- **Redundant controls:** 5 sub-tabs under `Distributors` duplicate product browsing 4 separate times (`Stock`, `Adjust`, `Order on behalf`, `Rates`) instead of progressive disclosure from one clean Product Catalogue view.
- **Navigation problems:** 3 top segments × 5 sub-tabs = 2 levels of horizontal tab overload; deep-linking from `Manage -> Distributors` lands in a cluttered screen.
- **Proposed correction:** Rename segments to `Company` | `Requests` | `Distributors`. Collapse `Distributors` 5 sub-tabs into ONE unified grouped `ProductBrowser` + compact action bar (`+ Order stock`, `Add, remove or correct stock`, `History`). Put **`[Edit rate]`** (opens `DistributorRateSheet` with standard rate, custom rate, Reset to Standard, inline Price History) and **`[Low stock alert]`** directly inside every expanded product row. Replace location chips & `OrderDateBar` with `FilterButton` + `CalendarDateButton`. Migrate all 7 modals to `AppSheet`/`AppDialog`.

#### B3. Admin Stock Requests Inbox
- **Role:** Admin
- **Navigation path:** Tab 2 `Stock -> Requests` (embedded in `AdminStockScreen`)
- **Screen / component file:** `src/AdminStockOrdersScreen.tsx` (458 lines)
- **Current purpose:** Paged (25/page) inbox of distributor replenishment stock orders (both distributor-placed and admin on-behalf) with warehouse dispatch & undo.
- **Available actions:** Filter by status chips, pick distributor dropdown, toggle All dates vs date range (`OrderDateBar`), tap order to open `StockOrderDetailModal`, mark received, pick source warehouse (`MAIN-WH`/contractor) + challan ref, fulfil, undo fulfilment (with reason), cancel, share dispatch challan via WhatsApp.
- **Backend RPCs and tables used:** `admin_stock_orders`, `admin_stock_order_status`, `admin_list_stock_locations` (`stock_orders`, `stock_order_lines`, `stock_order_history`, `stock_order_dispatches`, `stock_order_dispatch_lines`, `company_stock_movements`, `stock_movements`).
- **UI inconsistencies:** Horizontal status chip row (L221–236), `All dates` / `Date range` chip row (L251–258), `OrderDateBar` preset chips (L261), separate Distributor `Dropdown` — 4 stacked filter controls before the first order card!
- **Missing information:** Card does not match unified `OrderCard` visual anatomy; no "Placed by" filter checkbox.
- **Redundant controls:** 6 status pills + 2 date-mode pills + 6 date preset chips + standalone distributor dropdown.
- **Navigation problems:** None beyond vertical crowding.
- **Proposed correction:** Replace all 4 filter rows with ONE toolbar: `[📅 All dates ▾]` + `[Filter ▾]` (Status, Distributor, Placed by checkboxes) and render cards with shared `OrderCard` -> `StockOrderDetailSheet` (`AppSheet`).

#### B4. Admin Retail Orders & Order Detail Modal
- **Role:** Admin
- **Navigation path:** Tab 3 `Orders`
- **Screen / component file:** `src/admin/AdminOrdersScreen.tsx` (717 lines)
- **Current purpose:** Paged (25/page) view of all retail orders across shops, distributors, and salesmen with Delivered & Audit tabs and full order lifecycle actions.
- **Available actions:** Switch 3 segments (`Orders`, `Delivered`, `Audit`), search, pick dates (`OrderDateBar`), filter by 7 status chips or 4 audit chips + `FilterSheet` (Distributor, Salesman, City, Aging), tap order to open Detail `<Modal>`, accept, decline, deliver (opens `DeliverOrderModal`), undo delivery batch, adjust order, cancel, reopen, call shop, open GPS link, share WhatsApp slip (EN/GU).
- **Backend RPCs and tables used:** `admin_list_orders`, `admin_get_order_detail`, `change_order_status`, `deliver_order_lines`, `undo_order_delivery`, `admin_list_distributors`, `admin_list_employees`, `list_cities` (`orders`, `order_lines`, `order_mix_lines`, `order_deliveries`, `order_delivery_items`, `order_status_history`, `order_line_changes`, `private.retail_order_metrics`).
- **UI inconsistencies:**
  - **Severe B1/B2 violation:** Stacks 3 segments + Search + `OrderDateBar` (preset chips) + 7 horizontal status pills (L359–373) OR 4 audit pills (L352–357) + `FilterSheet` button — redundant two-tier filtering!
  - **B4 violation:** No human-readable `order_number` on retail orders; card layout differs from Distributor & Salesman order cards; WhatsApp slip lacks Hindi (`hi`).
  - **B6 violation:** Order Detail `<Modal>` (L466) is a raw full-screen modal with ZERO `SafeAreaView`/`useSafeAreaInsets()`, clipping header under Android status bar.
  - **B8 violation:** Uses `Mix ·` label instead of `Assorted box`.
- **Missing information:** **`AdminOrdersInitialSeed` (L24–31) has NO `shopId` / `retailerId`**, making it impossible to drill into a shop's orders from `Manage -> Shops`; collapsed card lacks delivered vs remaining monetary breakdown clarity.
- **Redundant controls:** Status chips duplicate status filter that belongs inside `MultiFilterSheet`; `Delivered` and `Audit` top segments duplicate Status & Audit-flag checkboxes.
- **Navigation problems:** Cannot navigate from `Manage -> Shops` to `Orders` filtered by that shop.
- **Proposed correction:** Collapse redundant segments & chips into ONE clean list with `[🔍 Search…]` + `[📅 Date ▾]` + `[Filter ▾]` (Status, Distributor, Salesman, Shop, City, Audit flags checkboxes), add `p_retailer` / `shopId` seed support, render with unified `OrderCard` & `OrderDetailSheet` (`AppSheet`) including human-readable order ref and `en`/`gu`/`hi` WhatsApp slip.

#### B5. Admin Team Console (Salesmen, Attendance, Locations, Payroll)
- **Role:** Admin
- **Navigation path:** Tab 4 `Team` (`Roster` | `Attendance` | `Locations` | `Payouts`)
- **Screen / component file:** `src/admin/AdminTeamScreen.tsx` (1,090 lines; contains 5 `<Modal>` components)
- **Current purpose:** Monitors salesman timeframe sales, manages salesman profiles/login, overrides attendance calendar, inspects daily GPS location trails, and manages monthly salary/allowance payouts with Edit/Void audit.
- **Available actions:** Switch 4 sub-tabs; `Roster`: pick date range (`OrderDateBar`), toggle inactive chip, add/edit/deactivate salesman, `"View orders →"`; `Attendance`: pick salesman & month, tap day to override attendance; `Locations`: pick day, inspect GPS ping timeline modal; `Payouts`: pick month, view allowance breakdown, record/edit/void payouts.
- **Backend RPCs and tables used:** `admin_list_employees`, `register_salesman`, `admin_update_employee`, `admin_set_employee_active`, `admin_attendance_month`, `admin_set_attendance`, `team_locations`, `admin_salesman_day_timeline`, `admin_payroll_and_payouts`, `record_payout`, `admin_update_payout`, `admin_void_payout` (`employees`, `sales_assignments`, `attendance`, `location_pings`, `shop_visits`, `employee_payments`, `admin_audit_logs`).
- **UI inconsistencies:**
  - **B1/B2 violation:** `OrderDateBar` preset chips (L156) + standalone `Show inactive` chip (L187).
  - **B5 violation:** Salesman sales, orders, attendance, visits, and payroll are split across 4 separate sub-tabs — tapping a salesman does NOT open a unified `SalesmanDetailSheet`.
  - **B6 violation:** All **5 `<Modal>` components** (L325, L405, L586, L692, L975) lack `useSafeAreaInsets()` — `Add Salesman`, `Edit Salesman`, `Override attendance`, `Day Timeline`, and `Record/Edit Payout` clip under status bar/keyboard.
  - **B8 violation:** Uses `Override attendance` and `Void payout` jargon.
- **Missing information:** No unified `SalesmanDetailSheet` showing sales, order history (reusing `OrderCard`), attendance, visits, and compensation together.
- **Redundant controls:** Separate `Show inactive` toggle chip instead of `FilterButton`.
- **Navigation problems:** Admin must manually switch across 4 sub-tabs and re-pick the same salesman in each dropdown to inspect one employee completely.
- **Proposed correction:** Make every Salesman row tappable -> opens unified **`SalesmanDetailSheet`** (`AppSheet`, B5); replace `OrderDateBar` + `Show inactive` chip with `CalendarDateButton` + `FilterButton`; rename `Override attendance` -> `Admin edit` and `Void payout` -> `Cancel payout`; migrate all 5 modals to `AppSheet`/`AppDialog`.

#### B6. Admin Manage Hub
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage`
- **Screen / component file:** `src/admin/AdminManageScreen.tsx` (173 lines)
- **Current purpose:** Menu hub launching `Distributors`, `Shops`, `Catalog`, `Settings` (Tracking/Accounts/Audit), `Change Password`, `Admin PIN Lock`, and `Sign Out`.
- **Available actions:** Open each management sub-screen, configure/clear Admin PIN, sign out.
- **Backend RPCs and tables used:** None directly (delegates to sub-screens & `AdminLockScreen`).
- **UI inconsistencies:** Cleanest Admin screen, though hardcoded English and lacks Language selector (`en`/`gu`/`hi`).
- **Missing information:** Missing App Language selector (`English` / `ગુજરાતી` / `हिन्दी`) and Schemes / Credit & Payments management entry points (pending design approval).
- **Redundant controls:** None.
- **Navigation problems:** Sub-screens replace the whole Manage tab cleanly with hardware back support.
- **Proposed correction:** Add `Language` preference row (`en`/`gu`/`hi`), keep crisp grouped sections (`Network`, `Products`, `System & Security`), and translate all labels via `src/i18n/`.

#### B7. Admin Distributors Directory & Modals
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage -> Distributors`
- **Screen / component file:** `src/admin/AdminDistributorsScreen.tsx` (603 lines; contains 5 `<Modal>` components)
- **Current purpose:** Lists distributors with timeframe sales, manages business profile/credit days, maps servicing areas & salesmen, provisions app logins, and links to Stock & Orders.
- **Available actions:** Search, pick date range (`OrderDateBar`), tap 6 filter chips (`Active`, `Inactive`, `All`, `All logins`, `Has login`, `No login`), `+ Add distributor`, `Edit`, `Areas`, `Salesmen`, `Create login`, `Stock & Rates`, `View orders`, `Deactivate`.
- **Backend RPCs and tables used:** `admin_list_distributors`, `register_distributor`, `admin_update_distributor`, `admin_set_distributor_active`, `admin_set_distributor_areas`, `admin_set_distributor_salesmen`, `admin_provision_distributor_login` (`distributors`, `areas`, `sales_assignments`, `profiles`, `private.retail_order_metrics`).
- **UI inconsistencies:**
  - **CRITICAL B6 BUG (User-reported):** `AddDistributorModal` (L334–352, L599) and `EditDistributorModal` (L399–405) use `<Modal><View style={backdrop}><ScrollView>` with **NO `useSafeAreaInsets()`** — RN `ScrollView` expands to 100% height ignoring `justifyContent: 'center'`, **pinning the form clipped at the very top of the phone screen under the status bar/notch!** Same applies to Areas (L458), Salesmen (L510), and Login (L562) modals.
  - **B1/B2 violation:** 6 filter chips (L152–167) + `OrderDateBar` preset chips (L106).
  - **B5 violation:** No tappable `DistributorDetailSheet` showing Primary vs Secondary sales separately, order history, current stock, replenishment history, custom rates, and payments/outstanding credit together.
  - **B8/B9 violation:** Cramped abbreviations (`Open ord`, `Stock req`) and too many inline mini-buttons per card.
- **Missing information:** Primary sales (company -> distributor) missing completely from distributor view; replenishment history missing; payments & outstanding credit (`credit_openings` + `payments`) missing.
- **Redundant controls:** 6 filter pills + 6 date preset chips + 5–6 action buttons cluttered on every single card.
- **Navigation problems:** Admin has to jump between `Manage -> Distributors`, `Stock -> Distributors`, `Stock -> Requests`, and `Orders` just to see one distributor's full picture.
- **Proposed correction:** Migrate ALL 5 modals (especially `AddDistributorSheet`) to safe-area **`AppSheet`** (min 24px top clearance, drag handle, sticky header & footer); replace 6 filter pills & `OrderDateBar` with `CalendarDateButton` + `FilterButton`; make every card tap-through to unified **`DistributorDetailSheet`** (B5) showing business details, Primary & Secondary sales separately, order history, stock, replenishment, custom rates, and payments/credit.

#### B8. Admin Shops, Duplicates & Cities/Areas
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage -> Shops` (`Shops` | `Duplicates` | `Cities & Areas`)
- **Screen / component file:** `src/admin/AdminShopsScreen.tsx` (643 lines; contains 2 `<Modal>` components)
- **Current purpose:** Lists retailers/shops, edits/creates/verifies/deactivates shops, soft-merges duplicate shops, and manages Cities & Areas master data.
- **Available actions:** Switch 3 segments; `Shops`: search, tap 6 filter chips, `+ Add shop`, `Edit`, `Deactivate`; `Duplicates`: inspect pairs & merge; `Cities & Areas`: pick city chip, add city, add/rename/delete area.
- **Backend RPCs and tables used:** `admin_list_shops`, `admin_upsert_shop`, `admin_set_shop_active`, `admin_find_duplicate_shops`, `admin_merge_shops`, `admin_list_cities_and_areas`, `add_city`, `admin_update_city`, `admin_upsert_area_mapping`, `admin_rename_area`, `admin_delete_area` (`retailers`, `cities`, `city_areas`, `areas`, `distributors`).
- **UI inconsistencies:**
  - **CRITICAL B1 BUG (User-reported):** Lines 139–150 dump two independent filter arrays (`['all','provisional','verified']` + `['active','inactive','all']`) into ONE flat `styles.chips` View — literally rendering **duplicate `"All"` / `"All"` buttons** plus 4 sprawling pills (`All | Provisional | Verified | Active | Inactive | All`)!
  - **CRITICAL B5 & B9 BUG (User-reported):** Line 171 renders `Distributor: {s.distributor_name || 'Unassigned'} · Orders: {s.orders_count}` with awkward separator/missing total amount (`admin_list_shops` does NOT return `orders_total`, `delivered_total`, or `pending_total`), AND the Shop `<Card>` (L156–180) is **NOT tappable** — zero `ShopDetailSheet`, zero past order history!
  - **CRITICAL B6 BUG:** `ShopEditorModal` (L257) and `AreaRenameModal` (L586) have the exact same top-clipped `<Modal><backdrop><ScrollView>` bug as `AddDistributorModal`!
  - **B8 violation:** Displays `Provisional` instead of `Pending approval`.
  - **B1 violation in Cities & Areas:** Line 499 renders a horizontal row of city chips instead of a dropdown (`preferences.md` explicitly requires a dropdown for any growing list like cities).
- **Missing information:** Shop order total (`₹`), delivered vs pending value, complete past order history, visit history (`shop_visits`), outstanding amount, and `"View all orders →"` drill-down.
- **Redundant controls:** Duplicate `"All"` buttons, 6 sprawling pills, city chip row in Cities & Areas.
- **Navigation problems:** Dead-end list — impossible to tap a shop to see its orders or jump to `Orders` filtered by that shop.
- **Proposed correction:** Replace all 6 pills with ONE `[Filter ▾]` (`MultiFilterSheet`: Approval, Status, Assignment/Distributor, City checkboxes); upgrade `admin_list_shops` & add `admin_shop_detail` RPC; format row cleanly (`14 orders · ₹52,400` or `No orders yet`, zero stray dots); make every card open **`ShopDetailSheet`** (B5) with full order history (`OrderCard`/`OrderDetailSheet`), visits, credit, and `[View all orders →]`; replace city chips with `Dropdown`; migrate both modals to `AppSheet`.

#### B9. Admin Catalog & Pricing
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage -> Catalog` (`Collections` | `Products` | `History`)
- **Screen / component file:** `src/admin/AdminCatalogScreen.tsx` (456 lines; contains 2 `<Modal>` components)
- **Current purpose:** Manages product collections (`sort_order`, MRP, distributor price, retailer price, `cost_price`), individual products (`carton_quantity`, `quick_quantity`, active/archive), and catalog price history.
- **Available actions:** Switch 3 segments, add/edit collection, filter active/archived products via chip row, add/edit/archive product, view price history.
- **Backend RPCs and tables used:** `admin_list_catalog`, `admin_upsert_collection`, `admin_upsert_product`, `admin_set_product_active`, `admin_list_price_history` (`product_collections`, `products`, `product_price_history`).
- **UI inconsistencies:** Filter chip row (L144–148); jargon (`+ Add SKU`, `SKU code *`, `Archive SKU`, `SKU ...`); both modals (L317, L397) lack `useSafeAreaInsets()`.
- **Missing information:** No product photo attachment preview slot (optional for official PrayPure imagery when provided); no inline preview of how `carton_quantity` maps to `Box` / `DZ` / `Carton`.
- **Redundant controls:** Active/Archived/All chip row instead of `FilterButton`.
- **Navigation problems:** None.
- **Proposed correction:** Replace chips with `FilterButton`, rename `SKU` -> `Product` / `Fragrance`, migrate both modals to `AppSheet`.

#### B10. Admin Settings (Tracking, Accounts & Audit Log)
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage -> Settings` (`Tracking` | `Accounts` | `Audit`)
- **Screen / component file:** `src/admin/AdminSettingsScreen.tsx` (622 lines; contains 2 `<Modal>` components)
- **Current purpose:** Configures GPS tracking windows/intervals/retention & manual ping purge; manages user accounts (create admin, reset password with forced change, revoke sessions, disable/enable); views `admin_audit_logs`.
- **Available actions:** Update tracking settings, run ping purge, filter accounts by role chips, create admin, reset password, revoke sessions, toggle active, browse audit log.
- **Backend RPCs and tables used:** `admin_get_tracking_settings`, `admin_update_tracking_setting`, `admin_run_ping_purge`, `admin_list_accounts`, `admin_create_admin`, `admin_reset_user_password`, `admin_revoke_user_sessions`, `admin_set_account_active`, `admin_list_audit_logs` (`business_settings`, `profiles`, `auth.users`, `location_pings`, `admin_audit_logs`).
- **UI inconsistencies:** Role filter chip row on Accounts (L299–309); both modals (`Create Admin` L415, `Reset Password` L473) lack `useSafeAreaInsets()`; Audit tab lacks `CalendarDateButton` & domain `FilterButton`.
- **Missing information:** No audit log date/domain filter controls; no App Language setting.
- **Redundant controls:** Role filter pills on Accounts.
- **Navigation problems:** None.
- **Proposed correction:** Replace role pills with `FilterButton`, add `CalendarDateButton` + domain `FilterButton` on Audit Log, migrate both modals to `AppSheet`.

---

### C. Distributor Role (`DistributorDashboard` — 4 Bottom Tabs: `Home` | `Orders` | `Stock` | `Profile`)

#### C1. Distributor Home
- **Role:** Distributor
- **Navigation path:** Tab 1 `Home`
- **Screen / component file:** `src/DistributorHomeScreen.tsx` (494 lines; contains 1 `<Modal>`)
- **Current purpose:** Daily KPI summary (`orders = pending + delivered` parity), low-stock alert shortcut, and recent open orders list with inline tap-through detail modal.
- **Available actions:** Pull-to-refresh, tap KPIs to open `Orders`, tap low-stock alert to open `Stock -> Order Stock`, tap order to view detail modal & trigger `Deliver` / `Accept` / `Decline`.
- **Backend RPCs and tables used:** `order_inbox`, `distributor_stock`, `get_order_lines`, `get_order_mix`, `change_order_status` (`private.retail_order_metrics`, `orders`, `stock_by_distributor_sku`).
- **UI inconsistencies:** Embedded Order Detail `<Modal>` (L411) duplicates order detail markup instead of sharing `OrderDetailSheet`, lacks `useSafeAreaInsets()`, and uses `Mix ·` jargon (L338).
- **Missing information:** No outstanding credit / company payable balance card (flagged in Gap 5); no notification badge for `"Placed by Admin"` stock orders or new pending retail orders.
- **Redundant controls:** Duplicate order detail modal implementation separate from `DistributorOrdersScreen` and `AdminOrdersScreen`.
- **Navigation problems:** None.
- **Proposed correction:** Replace custom modal with shared `OrderDetailSheet` (`AppSheet`), adopt shared `OrderCard` & `FinancialSummary`, and add credit/replenishment alert surface once Gap 5 is approved.

#### C2. Distributor Orders Inbox
- **Role:** Distributor
- **Navigation path:** Tab 2 `Orders`
- **Screen / component file:** `src/DistributorOrdersScreen.tsx` (498 lines)
- **Current purpose:** Paged (25/page) retail orders list for this distributor with full lifecycle management (Accept, Decline, Reopen, Adjust, Full/Partial Deliver, Undo Batch, WhatsApp).
- **Available actions:** Search, pick date/range (`OrderDateBar`), tap status filter chips, expand/view order items, accept, decline, reopen, open `EditOrderScreen` (adjust), open `DeliverOrderModal`, open `UndoDeliveryModal`, share WhatsApp slip.
- **Backend RPCs and tables used:** `list_my_orders`, `change_order_status`, `deliver_order_lines`, `undo_order_delivery`, `adjust_order` (`orders`, `order_lines`, `order_mix_lines`, `order_deliveries`, `order_delivery_items`, `stock_movements`).
- **UI inconsistencies:**
  - **B1/B2 violation:** `OrderDateBar` preset chips (L219) + horizontal `filterChip` status row (L252, L473).
  - **B4/B8 violation:** Bespoke expandable card layout (missing human-readable order ref, uses `Mix ·` L370) instead of unified `OrderCard` + `OrderDetailSheet`.
- **Missing information:** No Salesman filter checkbox; no Shop Detail tap-through when tapping the shop name on an order.
- **Redundant controls:** Horizontal status pills + 6 date preset chips.
- **Navigation problems:** Tapping a shop name on an order does not open that shop's history/balance.
- **Proposed correction:** Replace `OrderDateBar` + status pills with `[📅 Date ▾]` + `[Filter ▾]` (Status, Salesman, Open orders only); adopt unified `OrderCard` + `OrderDetailSheet`; allow tapping Shop Name -> `ShopDetailSheet` (scoped to this distributor).

#### C3. Grouped Partial Delivery & Undo Delivery Modals
- **Role:** Distributor & Admin
- **Navigation path:** Triggered via `[Deliver]` / `[Undo batch]` on any order
- **Screen / component file:** `src/DeliverOrderModal.tsx` (585 lines; contains 2 `<Modal>` components)
- **Current purpose:** Stock-gated full or partial delivery checklist grouped by product collection (`sort_order`), showing on-hand balance per SKU, plus per-batch Undo modal with required reason.
- **Available actions:** Select/edit delivery quantities per line & mix line, quick-fill "Deliver available in-stock", confirm delivery; in Undo modal: inspect delivery batches & reverse a specific batch with reason.
- **Backend RPCs and tables used:** `distributor_stock`, `deliver_order_lines`, `order_deliveries_for_order`, `undo_order_delivery` (`order_deliveries`, `order_delivery_items`, `stock_movements`, `orders`).
- **UI inconsistencies:** Both `<Modal>` components (L219, L457) lack `useSafeAreaInsets()`; uses `Mix ·` label (L111); quantity inputs do not yet support `DZ`/`Carton` toggle matching `ProductBrowser`.
- **Missing information:** Mixed-fragrance SKU allocation (picking which exact fragrances are packed from stock to fulfil an assorted mix line) is not yet interactive in the modal; no explicit backorder summary line showing remaining boxes & remaining `₹` value after partial delivery.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Wrap both modals in safe-area **`AppSheet`**, show explicit **Delivered value vs Remaining backorder value**, rename `Mix ·` -> `Assorted box`, and unify stepper with `QuantityStepper` (`Box` / `DZ` / `Carton`).

#### C4. Distributor Stock & Replenishment Ordering
- **Role:** Distributor
- **Navigation path:** Tab 3 `Stock` (`My Stock` | `Order Stock` | `My Requests`)
- **Screen / component file:** `src/DistributorStockScreen.tsx` (977 lines; contains 1 `<Modal>`)
- **Current purpose:** Views distributor's grouped on-hand stock (`ProductBrowser`), updates stock / sets reorder levels, places/edits replenishment stock orders (at per-distributor custom rates when set) with voice support, and tracks replenishment requests (including `"Placed by Admin"` badges).
- **Available actions:** Switch 3 segments; `My Stock`: filter via chip row, adjust stock / set reorder via modal; `Order Stock`: enter quantities (Box/DZ + Voice), review & submit/update replenishment order; `My Requests`: filter via chip row, tap to open `StockOrderDetailModal`, edit/cancel while `Submitted`.
- **Backend RPCs and tables used:** `distributor_stock`, `catalogue`, `record_stock`, `set_reorder_level`, `my_stock_orders`, `place_stock_order`, `edit_stock_order`, `cancel_stock_order` (`stock_by_distributor_sku`, `stock_movements`, `stock_levels`, `stock_orders`, `stock_order_lines`, `distributor_product_prices`).
- **UI inconsistencies:**
  - **B1 violation:** Stock filter chips (L482–495), Orders filter chips (L735–750), and Adjust modal chips (L841–866).
  - **B6 violation:** Adjust/Reorder `<Modal>` (L824) lacks `useSafeAreaInsets()`.
  - **B8 violation:** Uses `Reorder level` / `Stock adjustment` jargon.
  - **B3 partial:** Missing `Carton` unit in `ProductBrowser` stepper.
- **Missing information:** No `CalendarDateButton` on `My Requests`; no stock movement history view for distributor; no receipt confirmation step when company dispatches stock.
- **Redundant controls:** Horizontal chip rows in `My Stock` and `My Requests`.
- **Navigation problems:** None.
- **Proposed correction:** Replace chip rows with `FilterButton` (+ `CalendarDateButton` on `My Requests`), rename `Set reorder` -> `Low stock alert` and `Adjust stock` -> `Add, remove or correct stock`, migrate modal to `AppSheet`, and add `Carton` unit support.

#### C5. Stock Order Detail Modal
- **Role:** Distributor & Admin
- **Navigation path:** Opened by tapping any replenishment stock order in `DistributorStockScreen` or `AdminStockOrdersScreen`
- **Screen / component file:** `src/StockOrderDetailModal.tsx` (197 lines; contains 1 `<Modal>`)
- **Current purpose:** Displays stock order number (`SO-YYYYMM-NNNN`), status badge, `"Placed by Admin"` badge, numbered line items with rates and total, audit history, and role-scoped action footer.
- **Available actions:** View lines & history; Admin actions (`Receive`, `Fulfil` from chosen warehouse, `Undo fulfil`, `Cancel`, `Share challan`); Distributor actions (`Edit`, `Cancel` while submitted).
- **Backend RPCs and tables used:** Passed data from `my_stock_orders` / `admin_stock_orders` + callbacks to `admin_stock_order_status` / `cancel_stock_order`.
- **UI inconsistencies:** Raw `<Modal>` (L44) lacks `useSafeAreaInsets()`; slightly different visual structure from retail `OrderDetailSheet`.
- **Missing information:** Does not show dispatch challan ref / source warehouse prominently when fulfilled.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Migrate to unified `OrderDetailSheet` (`AppSheet` variant for replenishment orders) so retail and stock order details share one clean anatomy.

#### C6. Distributor Profile & Salesman Visit Days
- **Role:** Distributor
- **Navigation path:** Tab 4 `Profile`
- **Screen / component file:** `src/DistributorProfileScreen.tsx` (258 lines)
- **Current purpose:** Displays distributor business details, `credit_days`, lifetime/monthly order totals (parity-aligned), assigned areas & salesmen, monthly Salesman Visit Days calendar (`CalendarGrid`), and Change Password / Sign Out.
- **Available actions:** Refresh, browse visit-days month (`◀ / ▶`), tap a day to see visits/orders count, change password, sign out.
- **Backend RPCs and tables used:** `my_distributor_profile`, `distributor_salesman_visit_days` (`distributors`, `areas`, `sales_assignments`, `credit_openings`, `shop_visits`, `orders`, `private.retail_order_metrics`).
- **UI inconsistencies:** Hardcoded English; no Language selector (`en`/`gu`/`hi`).
- **Missing information:** Does not yet display Company Credit Statement / Outstanding Balance (`credit_openings` + `payments`) or Retailer Directory / Retailer Credit summary (flagged in Gap 5).
- **Redundant controls:** None.
- **Navigation problems:** Distributor has no Retailer Directory entry point to inspect their shops' order histories or request new shop registration cleanly.
- **Proposed correction:** Add `Language` selector (`en`/`gu`/`hi`), add `My Retailers` & `Credit & Payments` cards (once Gap 5 approved), and adopt `src/i18n/`.

---

### D. Salesman Role (`Dashboard` — 5 Bottom Tabs: `Home` | `Shops` | `Orders` | `Products` | `More`)

#### D1. Salesman Home
- **Role:** Salesman
- **Navigation path:** Tab 1 `Home`
- **Screen / component file:** `src/HomeScreen.tsx` (497 lines)
- **Current purpose:** Morning setup (select today's distributor, mark attendance with admin-override lock awareness), today's quick sales snapshot, beat shops shortcut, pending offline draft alert, recent 3 orders, and quick CTAs.
- **Available actions:** Select Today's Distributor dropdown, mark Attendance (`Present` / `Paid leave` / `Unpaid leave` / `Holiday`), tap `Book Order`, `Add Shop`, `Log Visit`, `Today's Sheet`, discard/retry offline draft, tap beat shop for `Order` / `Same as last`, view recent orders.
- **Backend RPCs and tables used:** `my_display_name`, `getDistributors`, `my_today_distributor`, `set_today_distributor`, `my_attendance_month`, `markAttendance`, `my_beat`, `day_sheet`, `list_my_orders`, `record_shop_visit` (`daily_distributor`, `attendance`, `retailers`, `orders`, `shop_visits`).
- **UI inconsistencies:** Attendance options rendered as horizontal chips instead of clean radio/segmented selector; contains legacy conditional branches for `distributor`/`admin` roles (L49) that are dead code now that those roles have dedicated dashboards; English-only strings.
- **Missing information:** No prominent offline connectivity indicator; no quick language switch hint.
- **Redundant controls:** Dead distributor/admin UI branches inside `HomeScreen.tsx`; multiple overlapping quick action buttons compete visually instead of 1 obvious Primary CTA (`+ Book order`).
- **Navigation problems:** Overlays (`BookingScreen`, `VisitScreen`, `NewShopScreen`, `TodayScreen`) swap out the tab bar abruptly.
- **Proposed correction:** Strip dead admin/distributor code from `HomeScreen`, elevate `[+ Book order]` as the single primary CTA with secondary compact actions (`+ Add shop`, `Log visit`, `Today's sheet`), show clear offline-draft sync banner, and translate to `en`/`gu`/`hi`.

#### D2. Salesman Today's Sheet (End-of-Day Summary)
- **Role:** Salesman
- **Navigation path:** `Home -> Today's Sheet` (overlay)
- **Screen / component file:** `src/TodayScreen.tsx` (261 lines; helper `src/daySheet.ts`, 325 lines)
- **Current purpose:** End-of-day distributor-wise summary of booked orders, quantities, values, and shop visits for any day in the last 370 days, with WhatsApp day-sheet share.
- **Available actions:** Pick date (`OrderDateBar`), review per-distributor summary & itemized orders, share distributor-wise day sheet via WhatsApp.
- **Backend RPCs and tables used:** `day_sheet` (`orders`, `order_lines`, `order_mix_lines`, `shop_visits`, `private.retail_order_metrics`).
- **UI inconsistencies:** Uses `OrderDateBar` preset chips (L108) — **B2 violation**; uses `Mix ·` label (L171) — **B8 violation**; custom order list layout instead of shared `OrderCard`.
- **Missing information:** WhatsApp day sheet lacks Hindi (`hi`) option.
- **Redundant controls:** Date preset chips on a single-day summary screen.
- **Navigation problems:** Full-screen overlay without `SafeAreaView`.
- **Proposed correction:** Replace `OrderDateBar` with `CalendarDateButton` (single-day mode), use shared `OrderCard` / `OrderDetailSheet`, add `en`/`gu`/`hi` WhatsApp day sheet sharing.

#### D3. Order Booking Screen
- **Role:** Salesman (and legacy Retailer)
- **Navigation path:** `Home -> Book Order` OR `Shops -> Order / Same as last` OR `Products -> Review`
- **Screen / component file:** `src/BookingScreen.tsx` (1,169 lines; state hook `src/useCart.ts`, 399 lines; `src/offlineDraft.ts`, 77 lines)
- **Current purpose:** Core field order entry: choose/add shop & distributor, enter products via `ProductBrowser` (Box/DZ + Assorted Mix + Voice input + per-line negotiated price or ₹0 free scheme), review cart, apply optional discount/note, attach GPS pin, submit online or save offline draft, share WhatsApp slip (EN/GU).
- **Available actions:** Pick shop (search/city/area/nearby) or `+ New shop`, pick distributor, speak via `VoiceOrderButton`, toggle `Box`/`DZ`, edit qty/mix/price/free scheme, review order, submit order, save/retry offline draft, share WhatsApp slip.
- **Backend RPCs and tables used:** `catalogue`, `list_shops_in_city`, `nearby_shops`, `getDistributors`, `book_field_order`, `book_order` (`orders`, `order_lines`, `order_mix_lines`, `products`, `product_collections`, `retailers`).
- **UI inconsistencies:**
  - **B3 partial:** Missing `Carton` unit toggle in `ProductBrowser` (only `Box` / `DZ`); `Mix` label instead of `Assorted box`.
  - **B4/B10 partial:** Post-booking WhatsApp slip offers only English & Gujarati (`orderSlip.ts` has no Hindi) and lacks human-readable retail `order_number`.
  - **B9/B10:** Very long single-column scroll (1,169 lines) combining shop selection, distributor selection, catalogue, and review; no sticky bottom cart bar (`X items · ₹Y · [Review order →]`).
- **Missing information:** No sticky running grand total visible while browsing fragrances; no negotiated-price approval note indicator if price differs from standard rate.
- **Redundant controls:** Inline "Add shop" duplicates `NewShopScreen` logic slightly; redundant step toggle buttons.
- **Navigation problems:** Hardware back during multi-step booking needs clear draft-preserved exit confirmation (`DiscardDraft.tsx`).
- **Proposed correction:** Add sticky bottom cart summary bar (`X items · Y bx · ₹Z | [Review order →]`), upgrade `ProductBrowser` stepper to `Box | DZ | Carton` preserving boxes, open Order Review inside `AppSheet` with unified numbered `OrderDetail` layout, add Hindi WhatsApp slip + retail `order_number`.

#### D4. Edit / Adjust Order Screen
- **Role:** Salesman (Edit own pending order), Distributor (Adjust order), Admin (Adjust order)
- **Navigation path:** `Orders -> Order Detail -> Edit` / `Adjust`
- **Screen / component file:** `src/EditOrderScreen.tsx` (441 lines)
- **Current purpose:** Loads existing order lines & mix into `ProductBrowser`, preserves historical inactive SKUs via `order_catalogue`, allows adding/removing items, changing quantities/prices/discount/distributor, and logs exact diffs to `order_line_changes`.
- **Available actions:** Edit quantities/units, edit line prices/free qty, change distributor (Salesman/Admin), change discount/final amount, enter adjustment note (Distributor), save changes, cancel.
- **Backend RPCs and tables used:** `order_catalogue`, `catalogue`, `getOrderForEdit`, `getOrderLines`, `getOrderMix`, `edit_order` / `amend_order`, `adjust_order` (`orders`, `order_lines`, `order_mix_lines`, `order_line_changes`, `order_status_history`).
- **UI inconsistencies:** Missing `Carton` unit support; uses `Mix` label; lacks sticky save footer with diff summary (`Before ₹X -> After ₹Y`).
- **Missing information:** Does not show human-readable `order_number` in header.
- **Redundant controls:** None.
- **Navigation problems:** Uses full-screen replacement without safe-area header component.
- **Proposed correction:** Adopt shared `AppHeader`, sticky save bar showing previous vs updated Grand Total, `Box | DZ | Carton` in `ProductBrowser`, and `src/i18n/` copy.

#### D5. Salesman Shops Directory
- **Role:** Salesman
- **Navigation path:** Tab 2 `Shops`
- **Screen / component file:** `src/ShopsScreen.tsx` (215 lines; helpers `src/useShopFilter.ts`, 89 lines; `src/useShopsWithOrders.ts`, 22 lines)
- **Current purpose:** Searches shops by name/phone, filters by City & Area dropdowns or GPS Nearby (2 km), and launches `Book Order`, `Same as last`, or `+ Add Shop`.
- **Available actions:** Search, pick City/Area dropdowns, tap `Nearby`, `+ Add shop`, tap `Order` or `Same as last` on any shop card.
- **Backend RPCs and tables used:** `list_shops_in_city`, `nearby_shops`, `list_cities`, `list_city_areas` (`retailers`, `cities`, `city_areas`, `orders`).
- **UI inconsistencies:** Separate City dropdown + Area dropdown + `Nearby` button stacked above search — **B1 violation** (should consolidate into `[Filter ▾]` with City, Area, Nearby 2 km checkboxes + deferred Apply).
- **Missing information:** **B5 violation:** Tapping a shop does NOT open a `ShopDetailSheet` showing that shop's order count, booked/delivered/pending values, past orders, visit history, or phone call action.
- **Redundant controls:** 3 separate filter controls (`City`, `Area`, `Nearby`) taking vertical space on small phones.
- **Navigation problems:** Cannot view a shop's past orders without switching to the `Orders` tab and manually searching.
- **Proposed correction:** Consolidate City, Area, and Nearby 2 km into ONE `[Filter ▾]` (`MultiFilterSheet`); make shop rows tappable -> opens role-scoped `ShopDetailSheet` (B5) with past orders, call shop, log visit, and `[Book order]` / `[Repeat last]`.

#### D6. Quick Add Shop Screen
- **Role:** Salesman / Distributor
- **Navigation path:** `Home -> Add Shop` OR `Shops -> + Add shop` OR `Visit -> Add shop`
- **Screen / component file:** `src/NewShopScreen.tsx` (190 lines)
- **Current purpose:** Fast field shop creation (shop name required, phone **optional**, city/area picker or new area, optional address, distributor picker, automatic GPS pin capture with Skip option, and `Save` or `Save & Book Order`).
- **Available actions:** Enter shop name, optional phone, pick city & area, capture/retry/skip GPS pin, `Save` or `Save & Book order`.
- **Backend RPCs and tables used:** `register_retailer`, `saveShop`, `set_shop_city`, `pinShop`, `getDistributors`, `list_cities`, `list_city_areas` (`retailers`, `cities`, `city_areas`).
- **UI inconsistencies:** Custom full-screen scroll view without `AppSheet` / safe-area sticky footer; English-only strings.
- **Missing information:** None (correctly keeps phone optional per field workflow).
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Wrap in standardized **`AppSheet`** (or safe-area dedicated form screen per B6) with sticky `[Save]` / `[Save & Order]` footer and `src/i18n/`.

#### D7. Log Shop Visit (Without Sale)
- **Role:** Salesman
- **Navigation path:** `Home -> Log Visit` (overlay)
- **Screen / component file:** `src/VisitScreen.tsx` (207 lines)
- **Current purpose:** Records a shop visit with outcome/reason (`Closed`, `Stock available`, `Owner not in`, `Follow-up`, etc.), note, and GPS pin even when no order is booked.
- **Available actions:** Pick/search shop (or `+ Add shop`), pick outcome, write note, submit visit.
- **Backend RPCs and tables used:** `record_shop_visit`, `list_shops_in_city` (`shop_visits`, `retailers`).
- **UI inconsistencies:** Outcome buttons rendered as ad-hoc chips; no safe-area sticky footer; English-only copy.
- **Missing information:** Does not show the shop's last visit date/note for context.
- **Redundant controls:** None.
- **Navigation problems:** Cannot be launched directly from a Shop row in `ShopsScreen` (only from `Home`).
- **Proposed correction:** Wrap in `AppSheet`, allow launching from `ShopDetailSheet` pre-seeded with `retailerId`, display last visit date, translate to `en`/`gu`/`hi`.

#### D8. Salesman Orders History
- **Role:** Salesman
- **Navigation path:** Tab 3 `Orders`
- **Screen / component file:** `src/OrdersScreen.tsx` (387 lines)
- **Current purpose:** Paged (25/page) list of salesman's own booked orders with Edit, Cancel, Repeat, and WhatsApp share.
- **Available actions:** Toggle `Active` / `Delivered` chips, pick date/range (`OrderDateBar`), search, expand order lines, Edit (pending), Cancel (pending/approved with reason), Repeat order, share WhatsApp slip (EN/GU).
- **Backend RPCs and tables used:** `list_my_orders`, `change_order_status` (`orders`, `order_lines`, `order_mix_lines`, `order_status_history`).
- **UI inconsistencies:**
  - **B1/B2 violation:** `Active` / `Delivered` scope chips (L195–212) + `OrderDateBar` preset chips (L214).
  - **B4/B8 violation:** Bespoke inline expandable card without human-readable `order_number`, uses `Mix ·` (L302), no Hindi WhatsApp slip.
- **Missing information:** Missing status multi-select filter (e.g., Declined, Partially delivered, Cancelled) and delivered vs remaining amount summary on partially delivered orders.
- **Redundant controls:** Scope chips + date preset chips.
- **Navigation problems:** None.
- **Proposed correction:** Replace scope chips & `OrderDateBar` with `[📅 Date ▾]` + `[Filter ▾]` (Status checkboxes); adopt unified `OrderCard` + `OrderDetailSheet`.

#### D9. Salesman Products Reference Catalogue
- **Role:** Salesman
- **Navigation path:** Tab 4 `Products`
- **Screen / component file:** `src/ProductsScreen.tsx` (53 lines)
- **Current purpose:** Quick grouped catalogue viewer (`ProductBrowser`) where salesmen can inspect MRP & retailer rates and even tap quantities straight into the active order cart (`Review order`).
- **Available actions:** Search, expand collections, check prices, add to cart, jump to `Review`.
- **Backend RPCs and tables used:** `catalogue` (`products`, `product_collections`).
- **UI inconsistencies:** Missing `Carton` unit toggle & authentic PrayPure image slot (when supplied); English-only.
- **Missing information:** None.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Inherits all `ProductBrowser` B3 upgrades automatically (`Box` / `DZ` / `Carton`, `src/i18n/`).

#### D10. Salesman Attendance Calendar
- **Role:** Salesman
- **Navigation path:** Tab 5 `More -> Attendance`
- **Screen / component file:** `src/AttendanceScreen.tsx` (211 lines)
- **Current purpose:** Monthly calendar showing attendance statuses (`Present`, `Paid leave`, `Unpaid leave`, `Holiday`), admin-edit lock indicator, daily order counts/totals (`orders = pending + delivered`), and marking today's attendance.
- **Available actions:** Switch months (`◀ / ▶`), tap any day to see day's sales breakdown, mark today's attendance (disabled if Admin already edited).
- **Backend RPCs and tables used:** `my_attendance_month`, `markAttendance` (`attendance`, `orders`, `private.retail_order_metrics`).
- **UI inconsistencies:** Inline chip buttons for attendance status; lacks `SafeAreaView` header component; English-only copy.
- **Missing information:** Does not list shop visit count on tapped day alongside orders.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Use shared `AppHeader`, show visits + orders on day detail card, translate to `en`/`gu`/`hi`.

#### D11. Salesman My Pay & Allowance
- **Role:** Salesman
- **Navigation path:** Tab 5 `More -> Pay`
- **Screen / component file:** `src/PayScreen.tsx` (97 lines)
- **Current purpose:** Shows monthly salary, explicit daily allowance calculation (`payable_days × daily_allowance = earned`, `paid`, `remaining`, excluding cancelled payouts), and recent payout history.
- **Available actions:** Refresh, inspect payout entries.
- **Backend RPCs and tables used:** `my_pay` (`employees`, `attendance`, `employee_payments`).
- **UI inconsistencies:** English-only labels; lacks month selector to view prior months' allowance statements.
- **Missing information:** Cannot browse previous months' pay history; no plain explanation of `attendance` vs `market` allowance basis in `en`/`gu`/`hi`.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Add month selector (`◀ Dec 2026 ▶`), floating `(i)` info popover explaining allowance rule, and `src/i18n/` strings.

---

### E. Shared UI Primitives, Data Helpers & Legacy / Orphaned Files

#### E1. Active Shared UI Components (`C:\pp\src\`)

| File (Lines) | Role | Current Purpose & RPCs | Audit Findings (Inconsistencies / Gaps) | Proposed Correction |
|---|---|---|---|---|
| `src/ProductBrowser.tsx` (260) | Shared | Grouped collection -> fragrance browser used in 5 screens (`Booking`, `EditOrder`, `Products`, `DistributorStock`, `AdminStock`, `AdminCatalog`). | Missing `Carton` unit toggle (B3), uses `Mix` label (B8), no inline `Edit rate` / `Low stock alert` action slot standard, English-only (B10). | Upgrade to Golden Rule v2: `Box \| DZ \| Carton` preserving underlying boxes, `Assorted box`, optional inline Distributor Pricing/Alert slot, optional real product photo slot, `src/i18n/`. |
| `src/ui.tsx` (379) | Shared | `Button`, `BackButton`, `Card`, `InfoIcon` (floating 10s popover `<Modal>`), `IconButton`, `OrderItemRow`, `StatusBadge`, `Feedback`, `ListError`, `QuantityStepper`, `useKeyboardHeight`. | `QuantityStepper` (L234–305) hardcodes `['dozen', 'box']` (no `carton`), `step` width is `40×44` (needs `>=44×44`), `InfoIcon` uses raw `<Modal>` without `insets.top` clamping; no `AppSheet`/`AppDialog`. | Split cleanly into `src/ui/` design system primitives (`AppSheet`, `AppDialog`, `QuantityStepper` with Carton, `StatusBadge` with icon+text, `InfoIcon` inset-safe). |
| `src/OrderDateBar.tsx` (193) | Shared | Renders summary + 6 horizontal preset chips (`Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`, `Last month`, `This year`) + From/To box across 7 screens. | **Direct B2 Violation.** Consumes ~120px height and clutters every list screen. | **DELETE / RETIRE** and replace everywhere with `CalendarDateButton` + `CalendarRangeModal` (38px single trigger, zero preset chips). |
| `src/DatePickerModal.tsx` (60) | Shared | Single-date calendar modal wrapping `CalendarGrid`. | Single-day only (no start->end range mode); raw `<Modal>` without `useSafeAreaInsets()`. | Upgrade into `CalendarRangeModal` supporting `[Single day | Date range]` inside safe-area `AppDialog` / `AppSheet`. |
| `src/CalendarGrid.tsx` (153) | Shared | Reusable monthly calendar grid (IST). | No range-highlight styling (`inRange`, `rangeStart`, `rangeEnd`). | Add range selection highlight props; reuse in `CalendarRangeModal`, `AttendanceScreen`, `DistributorProfileScreen`, `AdminTeamScreen`. |
| `src/FilterSheet.tsx` (70) | Shared | Bottom sheet currently used ONLY by `AdminOrdersScreen`. | Lacks drag handle, lacks `useSafeAreaInsets()` top/bottom padding, lacks standardized multi-select checkbox list and active badge trigger (`FilterButton`), and `AdminOrdersScreen` mutates parent state immediately on tap instead of deferred `Apply` (B1 violation!). | Upgrade into `FilterButton` + `MultiFilterSheet` (wrapping `AppSheet`, local draft state, multi-select checkboxes, inline search for long entity lists, `Reset` + deferred `Apply (N)`). |
| `src/Dropdown.tsx` (238) | Shared | Single-select & multi-select searchable dropdown modals. | Both `<Modal>` instances (L55, L148) lack `useSafeAreaInsets()`; multi-select lacks explicit `Reset` + deferred `Apply` footer. | Wrap inside `AppSheet` with safe-area padding and consistent footer. |
| `src/ConfirmSheet.tsx` (107) | Shared | Confirmation dialog with optional required reason input. | Raw `<Modal>` (L45) lacks `useSafeAreaInsets()` and `KeyboardAvoidingView` when reason input opens soft keyboard. | Rebuild on `AppDialog` with safe-area padding and keyboard avoidance. |
| `src/OrderActions.tsx` (148) & `src/OrderHistory.tsx` (75) | Shared | Reusable order status buttons (`Accept`, `Decline`, `Deliver`, `Cancel`, `Reopen`, `Reverse`) and status timeline viewer. | Hardcoded English; inconsistent placement across Distributor vs Admin vs Salesman screens. | Integrate cleanly into unified `OrderDetailSheet` sticky action bar & collapsible timeline section. |
| `src/PriceField.tsx` (62) | Shared | Per-line negotiated price / `Free` toggle used inside `ProductBrowser`. | Hardcoded English (`Free`, `Edit price`); lacks negotiated-price delta badge (`Std ₹120 → ₹110`). | Add plain standard-vs-edited delta indicator and `src/i18n/` copy. |
| `src/VoiceOrderButton.tsx` (262) & `src/voiceOrder.ts` (449) | Shared | `expo-speech-recognition` voice parser (`en-IN`, `gu-IN`, `hi-IN`) for booking & admin distributor stock. | Already supports `en`/`gu`/`hi` locales! Needs explicit confirmation preview sheet showing parsed items before committing to cart and `Carton` keyword parsing. | Keep proven parser; add `Carton` keywords + confirmation banner (`Added 2 items — review below`). |
| `src/LocationLink.tsx` (47), `src/DiscardDraft.tsx` (40), `src/BookingPaused*.tsx` (8) | Shared | GPS map link, draft discard prompt, booking kill-switch banner. | English-only copy; `LocationLink` touch target < 44dp height. | Increase touch target to 44dp min height and wire `src/i18n/`. |
| `src/api.ts` (2,259), `src/adminApi.ts` (1,404), `src/lifecycleApi.ts` (228) | Shared Data | Typed Supabase RPC client wrappers (all 98 RPC calls). | Clean typed layer. Needs additive wrappers once Phase 2 migration is approved (`admin_shop_detail`, `admin_distributor_detail`, `admin_salesman_detail`, `p_retailer` on `admin_list_orders`, `orders_total` on `admin_list_shops`, `carton_quantity` on `CatalogueItem`, `order_number` on retail orders, `set_my_language`, optional payment RPCs). | Extend cleanly with strict TypeScript types; zero breaking changes. |
| `src/format.ts` (403), `src/orderSlip.ts` (94), `src/orderStats.ts` (186), `src/repeatOrder.ts` (81), `src/orderLocation.ts` (92), `src/locationPin.ts` (33), `src/tracking.ts` (465), `src/useTracking.ts` (100), `src/useRecords.ts` (30), `src/roster.ts` (3), `src/bookingFlag*.ts` (6) | Shared Logic | IST date/money/phone/status formatting, WhatsApp EN/GU slips, repeat order builder, background GPS, offline drafts. | `orderSlip.ts` lacks Hindi (`hi`) slip & retail `order_number`; `format.ts` `statusLook` uses `Provisional` / `Pending` without icons. | Add `hi` to `orderSlip.ts`, add `Carton` unit math to `format.ts`, and centralize plain status tokens. |

#### E2. Legacy / Orphaned Files Found in `C:\pp\src\` (Zero Active Imports — Recommend Cleanup After Approval)

| File (Lines) | Former Purpose | Verified Status | Proposed Action |
|---|---|---|---|
| `src/StockScreen.tsx` (396) | Pre-`0.1.20` distributor stock screen (`Set reorder level`, chip rows) | **0 imports** anywhere in `App.tsx` or `src/` (replaced by `DistributorStockScreen` & `AdminStockScreen`) | Remove dead code in Phase 4 cleanup to eliminate duplicate legacy UI & jargon. |
| `src/PayoutsScreen.tsx` (111) | Pre-`0.1.21` admin payouts screen | **0 imports** (replaced by `AdminTeamScreen` Payroll tab) | Remove dead code in Phase 4 cleanup. |
| `src/PeopleScreen.tsx` (97) | Pre-`0.1.21` admin people directory | **0 imports** (replaced by `AdminTeamScreen` & `AdminDistributorsScreen`) | Remove dead code in Phase 4 cleanup. |
| `src/TeamLocationsScreen.tsx` (78) | Pre-`0.1.21` admin locations list | **0 imports** (replaced by `AdminTeamScreen` Locations tab) | Remove dead code in Phase 4 cleanup. |
| `src/ProfileScreen.tsx` (67) | Pre-`0.1.20` generic profile screen | **0 imports** (replaced by `DistributorProfileScreen` & `More`) | Remove dead code in Phase 4 cleanup. |
| `src/CheckIn.tsx` (89) | Legacy manual GPS check-in button | **0 active imports** in `App.tsx` (superseded by `tracking.ts` + `VisitScreen`) | Confirm unused & remove dead code in Phase 4 cleanup. |

---

## Part 2: Exhaustive Codebase-Wide Rule Violation Audit (`C:\pp\src\`)

Every exact file and line range violating `AGENTS.md` Sections **B1–B10** is catalogued below so no screen is ever missed during shared-primitive rollout.

### 1. Filter Dropdown Rule Violations (B1 — Horizontal Pills, Duplicate `All`, Instant-Apply)
- `src/admin/AdminShopsScreen.tsx` **L139–150** *(duplicate `All` / `All` + 4 pills: `Provisional`, `Verified`, `Active`, `Inactive`)* and **L499–510** *(horizontal city chips instead of dropdown)*
- `src/admin/AdminDistributorsScreen.tsx` **L152–167** *(6 horizontal chips: `Active`, `Inactive`, `All`, `All logins`, `Has login`, `No login`)*
- `src/admin/AdminOrdersScreen.tsx` **L314–324** *(segment chips)*, **L352–357** *(4 audit toggle chips)*, **L359–373** *(7 horizontal status chips)*, **L457–463** *(instant-apply filters inside `FilterSheet` instead of deferred Apply)*
- `src/AdminStockOrdersScreen.tsx` **L221–237** *(6 status chips)* and **L251–258** *(2 date-mode chips)*
- `src/admin/AdminStockScreen.tsx` **L246–258** *(horizontal location chips)*, **L815–828** *(5 nested horizontal distributor sub-tab chips)*, **L1156–1163** *(date-mode chips)*
- `src/admin/AdminCatalogScreen.tsx` **L144–149** *(3 active/archived/all chips)*
- `src/admin/AdminSettingsScreen.tsx` **L299–310** *(4 account role chips)*
- `src/admin/AdminTeamScreen.tsx` **L187–190** *(standalone `Show inactive` chip)*
- `src/DistributorOrdersScreen.tsx` **L250–260** *(horizontal status `filterChip` row)*
- `src/DistributorStockScreen.tsx` **L482–495** *(stock status chips)*, **L735–750** *(request status chips)*, **L841–866** *(modal chips)*
- `src/OrdersScreen.tsx` **L195–212** *(Active / Delivered scope chips)*
- `src/ShopsScreen.tsx` **L110–145** *(3 separate City dropdown + Area dropdown + Nearby button controls instead of 1 `FilterButton`)*
- `src/FilterSheet.tsx` **L39–42** *(triggers `onApply` only on already-mutated live state instead of holding local draft selections until `Apply`)*
- `src/StockScreen.tsx` *(orphaned legacy)* **L199, L231–232, L247**

### 2. Calendar-Only Date Picker Rule Violations (B2 — `OrderDateBar` Preset Chips)
- `src/OrderDateBar.tsx` **L25–118** *(source component rendering 6–7 horizontal preset chips: `Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`, `Last month`, `This year`)*
- **All 7 consumer screens:**
  1. `src/admin/AdminOrdersScreen.tsx` **L17, L326**
  2. `src/admin/AdminDistributorsScreen.tsx` **L12, L106**
  3. `src/admin/AdminTeamScreen.tsx` **L17, L156**
  4. `src/admin/AdminStockScreen.tsx` **L22, L1165**
  5. `src/AdminStockOrdersScreen.tsx` **L11, L261**
  6. `src/DistributorOrdersScreen.tsx` **L14, L219**
  7. `src/OrdersScreen.tsx` **L14, L214**
  8. `src/TodayScreen.tsx` **L11, L108** *(8th consumer!)*

### 3. Safe-Area Forms & Dialogs Violations (B6 — **35 `<Modal>` Instances Across 16 Files, ZERO Using `useSafeAreaInsets()`**)
- `src/admin/AdminDistributorsScreen.tsx` **L334** (`AddDistributorModal` — **top-clipped bug**), **L399** (`EditDistributorModal` — **top-clipped bug**), **L458** (Areas), **L510** (Salesmen), **L562** (Provision Login)
- `src/admin/AdminShopsScreen.tsx` **L257** (`ShopEditorModal` — **top-clipped bug**), **L586** (`AreaRenameModal`)
- `src/admin/AdminStockScreen.tsx` **L1257** (Distributor Reorder), **L1327** (Add/Edit Location), **L1422** (Company Stock Entry), **L1538** (Company Transfer), **L1652** (Company Reconcile), **L1725** (Company Reorder), **L1760** (Company History)
- `src/admin/AdminTeamScreen.tsx` **L325** (Add Salesman), **L405** (Edit Salesman), **L586** (Attendance Override), **L692** (Day Timeline), **L975** (Record/Edit Payout)
- `src/admin/AdminCatalogScreen.tsx` **L317** (Collection Editor), **L397** (Product Editor)
- `src/admin/AdminOrdersScreen.tsx` **L466** (Full-screen Order Detail Modal — zero top inset!)
- `src/admin/AdminSettingsScreen.tsx` **L415** (Create Admin), **L473** (Reset Password)
- `src/DistributorHomeScreen.tsx` **L411** (Order Detail Modal)
- `src/DistributorStockScreen.tsx` **L824** (Adjust Stock / Reorder Modal)
- `src/DeliverOrderModal.tsx` **L219** (Deliver Lines), **L457** (Undo Delivery Batch)
- `src/StockOrderDetailModal.tsx` **L44** (Stock Order Detail)
- `src/Dropdown.tsx` **L55** (Single Select), **L148** (Multi Select)
- `src/FilterSheet.tsx` **L23** (Filter Bottom Sheet)
- `src/DatePickerModal.tsx` **L32** (Calendar Dialog)
- `src/ConfirmSheet.tsx` **L45** (Confirm Dialog)
- `src/ui.tsx` **L126** (`InfoIcon` Popover — clamps top to hardcoded `24` instead of `insets.top + 8`)

### 4. Shared Product Catalogue Rule Gaps (B3 — Golden Rule)
- `src/ui.tsx` **L234–305** (`QuantityStepper`): Hardcodes `['dozen', 'box']` — **no `Carton` unit option** and no conversion using `products.carton_quantity`.
- `src/ProductBrowser.tsx` **L1–260**: Does not accept `carton_quantity` or render `Carton` unit toggle; uses `Mix` (L117) instead of `Assorted box`; no standardized inline distributor pricing/alert action row.
- `src/api.ts` (`CatalogueItem`): Does not include `carton_quantity` from `catalogue()` / `order_catalogue()`.
- `src/DeliverOrderModal.tsx` **L285–330**: Uses custom line stepper instead of unified `QuantityStepper` (`Box` / `DZ` / `Carton`).
- `C:\pp\assets`: Does not exist yet (no official PrayPure product imagery bundled; must never invent fake packaging).

### 5. Pricing Context Rule Violations (B7 — Direct Per-Distributor Rate Editing)
- `src/admin/AdminStockScreen.tsx` **L854–888**: Expanding a product (e.g., *Chandanwood*) under `Stock -> Distributors -> Stock` renders ONLY `[Set reorder]` (L870). Editing the distributor's rate requires switching out to the separate `Rates` sub-tab (**L1100–1145**), losing product context.

### 6. Order Presentation Rule Violations (B4 — Unified Card, Order Reference & Detail)
- **Database / API (`src/api.ts`, `src/adminApi.ts`):** Retail `orders` has **no human-readable `order_number` / reference** (only `stock_orders` has `order_number`).
- **4 separate bespoke Order Card & Order Detail implementations:**
  - `src/admin/AdminOrdersScreen.tsx` **L385–570**
  - `src/DistributorOrdersScreen.tsx` **L270–410**
  - `src/DistributorHomeScreen.tsx` **L290–440**
  - `src/OrdersScreen.tsx` **L250–345**
  - `src/TodayScreen.tsx` **L150–210**
- **Missing Shop -> Orders drill-down:** `src/admin/AdminOrdersScreen.tsx` **L24–31** (`AdminOrdersInitialSeed`) omits `shopId`/`retailerId`, and `src/admin/AdminShopsScreen.tsx` **L156–180** omits `orders_total`, delivered/pending split, and `ShopDetailSheet`.

### 7. Plain Business Terminology Violations (B8)
- **`Set reorder` / `Reorder level`:** `AdminStockScreen.tsx` (L615, L870, L1260, L1716, L1728), `StockScreen.tsx` (L304, L317), `DistributorStockScreen.tsx` (L629, L830+)
- **`Provisional`:** `AdminShopsScreen.tsx` (L141, L167, L278, L346), `AdminHomeScreen.tsx` (L316)
- **`SKU`:** `AdminStockScreen.tsx` (L326, L1643, L1658), `AdminCatalogScreen.tsx` (L141, L196, L254, L372, L388, L401–402), `StockScreen.tsx` (L192)
- **`ATP`:** `AdminStockScreen.tsx` (L194, L336)
- **`Reconcile`:** `AdminStockScreen.tsx` (L237, L1643)
- **`Override`:** `AdminTeamScreen.tsx` (L589)
- **`Void payout`:** `AdminTeamScreen.tsx` (L1029, L1031)
- **`Mix ·` / `Mix`:** `ProductBrowser.tsx` (L117), `DeliverOrderModal.tsx` (L111), `TodayScreen.tsx` (L171), `OrdersScreen.tsx` (L302), `DistributorOrdersScreen.tsx` (L370), `DistributorHomeScreen.tsx` (L338), `AdminOrdersScreen.tsx` (L241, L542), `daySheet.ts` (L183)

### 8. Accessibility & Multi-Language Gaps (B10)
- **Zero shared UI translation directory (`src/i18n/`):** All 75 files hardcode English UI copy despite `profiles.language` supporting `'en' | 'gu' | 'hi'` and `VoiceOrderButton.tsx` supporting `en-IN` / `gu-IN` / `hi-IN`.
- **WhatsApp slip Hindi gap:** `src/orderSlip.ts` (L32), `src/BookingScreen.tsx` (L575, L660), `src/admin/AdminOrdersScreen.tsx` (L230, L565) support only `'en' | 'gu'` — missing `'hi'`.
- **Touch targets `< 44dp`:** `ui.tsx` `QuantityStepper` step buttons (`width: 40`, L328), `InfoIcon` (`22×22`, L340), `FilterSheet` close button (`36×36`, L65), mini buttons (`AdminShopsScreen`, `AdminStockScreen`, `AdminDistributorsScreen` at `28–34px` height).
