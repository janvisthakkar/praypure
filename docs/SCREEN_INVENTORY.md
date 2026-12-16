# PrayPure Connect — Complete Screen Inventory & Rule Violation Audit (`0.1.23`)

**Audit Scope:** All **75 TypeScript/TSX files** (`App.tsx` + 74 files under `C:\pp\src\`) — read-only code freeze audit against `docs/AGENTS.md`, `docs/DESIGN_DECISION_LOG.md`, `docs/FEATURE_PRESERVATION_MATRIX.md`, and `docs/RPC_CONTRACT_MAPPING.md`.  
**Production Baseline:** Release `0.1.23` (`versionCode: 24`, 33 SQL migrations through `20261205161000`, 46 `public` tables, 4 views).  
**Reconciliation Guarantees:**
- Every RPC cited below uses the **exact canonical SQL name** verified in `docs/RPC_CONTRACT_MAPPING.md` (zero deprecated/invented aliases).
- Every already-existing schema column/table (`products.carton_quantity`, `products.quick_quantity`, `distributor_product_prices`, `distributor_price_history`, `profiles.language`, `stock_orders.order_number`, `retailers.merged_into_id` + `admin_merge_shops`, `suppliers`, `procurement`, `procurement_lines`, `payments`, `credit_openings`, `approvals`) is explicitly recognized as existing — **zero false gaps**.
- Every proposed correction obeys `DEC-01` (4 Admin Stock segments), `DEC-02` (strict zero negative stock), `DEC-03` (`>= 44dp` touch targets everywhere), `DEC-04` (6 rates + Admin-only special rate approval + zero-price guard), `DEC-05` (mandatory distributor receipt confirmation), `DEC-06` (calendar-only dual mode), `DEC-07` (verified attendance & payroll lock), `DEC-08` (canonical CTA labels), `DEC-09` (commercial metric separation & drill-down parity), `DEC-10` (simplified Distributor Stock row + screen-level bulk actions), `DEC-11` (canonical integer-box quantity without rounding), `DEC-12` (`expo-sqlite` offline engine), `DEC-13` (durable notifications), and `DEC-14` (Finance, Procurement & Manufacturing inside 5 Admin tabs).

---

## Part 1: Complete Screen, Modal & Component Inventory

Every screen, overlay, major modal, and shared UI primitive in `C:\pp` is documented below with all **11 mandatory audit fields** plus `FEATURE_PRESERVATION_MATRIX.md` (`FP-*`) cross-references.

---

### A. Auth, Routing Shells & Shared Account Flows

#### A1. Sign-In & Role Router (`SignIn`, `Connector`, `AdminDashboard`, `DistributorDashboard`, `Dashboard`) — `FP-20`
- **Role:** Shared (Admin, Distributor, Salesman; legacy `retailer` unprovisioned)
- **Navigation path:** App Root -> `SignIn` -> role-routed Tab Shell
- **Screen / component file:** `App.tsx` (830 lines)
- **Current purpose:** Authenticates 10-digit phone (`<10_digits>@phone.praypure.local` via `private.phone_login_email`) or email via Supabase Auth, enforces active `profiles` row and `must_change_password` gate (`FP-01`), mounts `SafeAreaProvider`/`SafeAreaView`, and renders role-specific bottom-tab shells plus Salesman overlays.
- **Available actions:** Sign in, toggle password visibility, switch bottom tabs, trigger hardware back handling, sign out, launch Salesman `More` sub-screens (`Attendance`, `Pay`, `Onboarding`, `Change Password`).
- **Backend RPCs and tables used:** `supabase.auth.signInWithPassword`, `signOut`, `profiles` (`SELECT` — note `profiles.language` ALREADY EXISTS), `my_password_status`, `list_my_orders` (repeat order prefill via `buildRepeatPlan`).
- **UI inconsistencies:** Only file in the entire repo that uses `SafeAreaView`; bottom tab bars are duplicated three times inside `App.tsx` with zero responsive desktop rail/sidebar (`>= 900px`); `More` menu is inline in `App.tsx` (L195–258); some icon/tab controls fall below `44dp`.
- **Missing information:** No Language selector (`English` / `ગુજરાતી` / `हिन्दी`) wired to `set_my_language` + existing `profiles.language`; no persistent `OfflineBanner` (`DEC-12`) or `NotificationsBell` (`DEC-13`) at shell level.
- **Redundant controls:** `OnboardingScreen` link inside Salesman `More` menu duplicates `NewShopScreen` and exposes distributor onboarding out of role.
- **Navigation problems:** Overlays (`BookingScreen`, `NewShopScreen`, `VisitScreen`, `TodayScreen`) replace the shell statefully without unified `AppHeader` / auth-verified push deep-linking (`DEC-13`).
- **Proposed correction:** Extract shared `AppHeader` (with `NotificationsBell` `44×44dp`), `BottomNav` (`Admin 5 tabs`, `Distributor 4 tabs`, `Salesman 5 tabs`), and responsive `DesktopNav` (`>= 900px`); mount global `I18nProvider`, SQLite `OfflineBanner` (warning on logout if unsynced queue > 0, `DEC-12`), and push token registration/deregistration (`DEC-13`).

#### A2. Forced & Voluntary Password Change — `FP-01`
- **Role:** Shared (Admin, Distributor, Salesman)
- **Navigation path:** Post-login gate (`must_change_password = true`) OR `Manage -> Change Password` / `Profile -> Change Password` / `More -> Change Password`
- **Screen / component file:** `src/ChangePasswordScreen.tsx` (240 lines)
- **Current purpose:** Enforces forced password change on `must_change_password = true` (or weak `Name@1234` default), requires `>= 8` char non-default password, updates Supabase Auth password, clears `must_change_password`.
- **Available actions:** Enter current/new/confirm password, toggle visibility, submit, go back (disabled when forced).
- **Backend RPCs and tables used:** `supabase.auth.updateUser`, `my_password_status`, `mark_password_changed` (`profiles`).
- **UI inconsistencies:** Uses full-screen scroll view without `SafeAreaView` inset when presented standalone; hardcoded English strings.
- **Missing information:** No multi-language labels (`en`/`gu`/`hi`).
- **Redundant controls:** None.
- **Navigation problems:** Forced gate blocks back cleanly.
- **Proposed correction:** Preserve exact `FP-01` weak-password & non-bypass rules inside safe-area `AppSheet` / full-screen form (`>= 44dp` visibility toggles, `>= 48dp` submit CTA) with `src/i18n/`.

#### A3. Admin Idle PIN Lock — `FP-02`
- **Role:** Admin
- **Navigation path:** Automatic on 10-minute background idle/resume (`useAdminIdleLock`) OR `Manage -> Admin PIN Lock`
- **Screen / component file:** `src/admin/AdminLockScreen.tsx` (195 lines)
- **Current purpose:** Device-local 4-digit PIN lock (`pp.admin_pin.<uid>` hashed in `expo-secure-store`) protecting the Admin console, with recovery via `"Forgot PIN? Sign out & re-login"`.
- **Available actions:** Enter 4-digit PIN, set/change/clear PIN, recover via Sign Out.
- **Backend RPCs and tables used:** None (strictly device-local `expo-secure-store` + `expo-crypto` — stays in `expo-secure-store` per `DEC-12`, NEVER moved to SQLite).
- **UI inconsistencies:** Custom keypad lacks shared safe-area header wrapper; English-only copy.
- **Missing information:** None.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Preserve exact `FP-02` PIN & idle-lock behavior in `expo-secure-store`, enforce `>= 48×48dp` keypad buttons, adopt safe-area layout and `src/i18n/`.

#### A4. GPS Tracking Consent Banner — `FP-04`
- **Role:** Salesman
- **Navigation path:** Triggered on Salesman sign-in / `Home` before background GPS starts
- **Screen / component file:** `src/TrackingConsent.tsx` (42 lines)
- **Current purpose:** Explains IST work-hour GPS tracking and requests permission before enabling `expo-location` foreground service (`src/tracking.ts`, `src/useTracking.ts`).
- **Available actions:** Allow tracking, Dismiss / Later.
- **Backend RPCs and tables used:** `tracking_config`, `record_location_pings` (`location_pings`, `business_settings`, `employees.work_start`/`work_end`/`weekly_holiday`).
- **UI inconsistencies:** Plain inline box; English-only copy.
- **Missing information:** Does not display configured IST work-hour window clearly in user's selected language.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Render inside safe-area `AppDialog` (`>= 48dp` actions) with clear IST work-hour summary and `en`/`gu`/`hi` copy (`FP-04`).

#### A5. Field Onboarding Helper
- **Role:** Salesman / Admin (legacy shared)
- **Navigation path:** Salesman `More -> Onboarding` (`App.tsx` L200)
- **Screen / component file:** `src/OnboardingScreen.tsx` (209 lines)
- **Current purpose:** Legacy registration screen for adding distributors/retailers during early rollout.
- **Available actions:** Register distributor or retailer.
- **Backend RPCs and tables used:** `register_distributor`, `save_shop`, `distributors`, `retailers`.
- **UI inconsistencies:** Duplicates `NewShopScreen` and `AdminDistributorsScreen`; lacks safe-area wrapper and `en`/`gu`/`hi`.
- **Missing information:** Missing latest `cities`/`city_areas` picker alignment.
- **Redundant controls:** Entire screen duplicates `AdminDistributorsScreen` (Admin) and `NewShopScreen` (Salesman).
- **Navigation problems:** Exposes distributor onboarding from Salesman `More` menu where salesmen should only add provisional shops.
- **Proposed correction:** Remove from Salesman `More` menu (route shop creation exclusively to `QuickAddShopSheet` / `save_shop` and distributor creation exclusively to Admin `Network -> Distributors`).

---

### B. Admin Role (`AdminDashboard` — Exactly 5 Bottom Tabs: `Home` | `Stock` | `Orders` | `Network` | `Manage`)

#### B1. Admin Home (Business Overview) — `FP-29`
- **Role:** Admin
- **Navigation path:** Tab 1 `Home`
- **Screen / component file:** `src/admin/AdminHomeScreen.tsx` (444 lines)
- **Current purpose:** Displays Primary Sales (Company -> Distributor) and Secondary Sales (Distributor -> Retailer) separately, Company stock valuation at MRP/cost with warehouse/collection breakdown, floating `(i)` info popovers, and actionable operational alerts.
- **Available actions:** Pull-to-refresh, open `(i)` info popovers, expand Stock Valuation breakdown, tap alert pills to deep-link into `Stock -> Stock Orders`, `Orders` (aging), `Stock -> Company Stock` (low/out), `Network -> Shops` (pending approval).
- **Backend RPCs and tables used:** Canonical `admin_dashboard_summary` (extend with trailing `p_from`, `p_to`, `p_date_basis` — NEVER create `admin_dashboard_v2` per `RPC_CONTRACT_MAPPING.md`), `private.retail_order_metrics`, `private.company_stock_valuation()`, `orders`, `stock_orders`, `business_settings`, `retailers`.
- **UI inconsistencies:** Uses jargon (`Today's book`, `Provisional shops`, `SKUs`); lacks `CalendarDateButton` (`allowFutureDates: false`, `DEC-06`) & distributor-scope `FilterButton` (`>= 44dp`); `InfoIcon` touch area is `< 44dp`; no desktop multi-column grid.
- **Missing information:** No Booked-Date vs Delivery-Date toggle (`DEC-09`), no Direct Company Sales / Collections / Outstanding Credit cards (`DEC-09`, `DEC-14` — base `payments` & `credit_openings` tables already exist, RPCs pending Staff DB review), and KPI cards do not propagate date range & scope on tap-through.
- **Redundant controls:** Repeated MTD/YTD sub-labels inside cramped 2-column boxes on `360dp` phones.
- **Navigation problems:** Tapping KPI cards does not preserve active date range & distributor scope into target screens.
- **Proposed correction:** Render with `FinancialSummary` obeying `DEC-09` (strictly separating Primary, Secondary, Direct Company, Collections, Outstanding Credit — NEVER summing Primary + Secondary; mandatory 4-part card disclosure; `CalendarDateButton` + `FilterButton` `>= 44dp`; tap-through drill-down preserving date range & entity scope; floating 10s `(i)` with `44×44dp` `hitSlop`).

#### B2. Admin Stock Console (4 Canonical Segments + Simplified Distributor Pricing Row) — `FP-05`, `FP-13`, `FP-14`, `FP-15`, `FP-19`
- **Role:** Admin
- **Navigation path:** Tab 2 `Stock` (currently 3 segments `Owned | Requests | Distributors` -> **MUST become 4 canonical segments: `Company Stock` | `Contractor Stock` | `Distributor Stock` | `Stock Orders` per `DEC-01`**)
- **Screen / component file:** `src/admin/AdminStockScreen.tsx` (1,873 lines — largest file in codebase; contains 7 inline `<Modal>` components)
- **Current purpose:** Manages company warehouses (`MAIN-WH`) and contractor locations (`stock_locations.kind in ('company_warehouse','contractor')`), embeds `AdminStockOrdersScreen`, and manages per-distributor stock, bulk adjustments, on-behalf stock ordering, custom rates (`distributor_product_prices` & `distributor_price_history` ALREADY EXIST!), and stock history.
- **Available actions:** Manage locations (`FP-05`), record company inward/wastage/damage/sample batches & physical counts (`FP-15`), transfer stock, manage distributor stock/adjustments/voice (`FP-14`)/on-behalf orders (`FP-13`)/custom rates/reorder alerts/histories (`FP-19`).
- **Backend RPCs and tables used:** `admin_company_stock_overview`, `admin_list_stock_locations`, `admin_upsert_stock_location`, `admin_record_company_stock_batch`, `admin_transfer_company_stock`, `admin_reconcile_company_stock`, `admin_set_company_reorder_level`, `admin_company_stock_history`, `admin_distributor_catalogue`, `admin_record_distributor_stock_batch`, `admin_set_distributor_prices`, `admin_distributor_price_history`, `admin_distributor_stock_history`, `distributor_stock`, `set_reorder_level`, `place_stock_order` (canonical), `admin_stock_order_status` (canonical).
- **UI inconsistencies:**
  - **DEC-01 segment drift:** Currently merges `Company Stock` and `Contractor Stock` into one `Owned` tab with horizontal location chips (L246–257).
  - **DEC-10 / B7 violation:** Under `Distributors -> Stock`, expanding a fragrance (e.g., *Chandanwood*) shows ONLY `[Set reorder]` — NO direct `[Edit rate]` without leaving into a separate `Rates` sub-tab! Five nested horizontal sub-tabs (`Stock`, `Adjust stock`, `Order on behalf`, `Rates`, `History`, L815–826) clutter the screen.
  - **DEC-02 stock-gate risk:** On-behalf immediate fulfillment (`FP-13`) currently permits fulfilling without selecting a stock-verified `p_source_location`.
  - **B1/B2/B6/B8 violations:** Location chips, `OrderDateBar` preset chips (L1165), **7 raw `<Modal>` components** lacking `useSafeAreaInsets()` (L1257, L1327, L1422, L1538, L1652, L1725, L1760), jargon (`ATP`, `SKU`, `Reconcile`, `Set reorder`), and `< 44dp` mini buttons.
  - **DEC-11 partial:** `products.carton_quantity` & `products.quick_quantity` ALREADY EXIST in DB, but `admin_distributor_catalogue()` / `ProductBrowser` do not yet expose lossless integer-box `Box`/`DZ`/`Carton` conversion.
- **Missing information:** No raw-material/packaging issuance or production batch cost UI inside `Contractor Stock` (`DEC-14`, pending Staff DB review Areas #6 & #14).
- **Redundant controls:** 5 distributor sub-tabs duplicate product browsing 4 separate times.
- **Navigation problems:** 3×5 nested horizontal tabs overload small Android phones.
- **Proposed correction:**
  1. Implement **exact 4 canonical segments (`DEC-01`):** **`Company Stock`** | **`Contractor Stock`** (including contractor balances, raw/packaging issuance & production receipts per `DEC-14`) | **`Distributor Stock`** | **`Stock Orders`**.
  2. In **`Distributor Stock`**, collapse the 5 sub-tabs into ONE unified grouped `ProductBrowser` using the **simplified DEC-10 row**: Fragrance name (+ `Low` badge), Current stock, Effective rate (`Custom`/`Std`), direct inline **`[Edit rate]`** (`>= 44dp` -> `DistributorRateSheet` with MRP, Standard Rate, Custom Rate, `Reset to standard`, inline `distributor_price_history`, zero-rate rejected per `DEC-04`), and compact **`[⋯]`** (`44×44dp`) -> `Low stock alert`, `Correct stock`, `Stock history`.
  3. Preserve screen-level **`Order for distributor`** (`FP-13`, audited override subject to `OPEN-01`), **`Bulk stock correction`** (`FP-15`), **`Stock count`** (`FP-15`), and **`VoiceOrderButton`** (`FP-14`) in the action bar.
  4. Enforce strict zero-negative-stock validation (`DEC-02`) on every transfer, dispatch, removal, and count; replace chips/`OrderDateBar` with `FilterButton` + `CalendarDateButton` (`>= 44dp`); migrate all 7 modals to `AppSheet`/`AppDialog`.

#### B3. Admin Stock Orders Inbox (`Stock -> Stock Orders`) — `FP-13`, `FP-18`, `FP-19`
- **Role:** Admin
- **Navigation path:** Tab 2 `Stock -> Stock Orders` (embedded in `AdminStockScreen`)
- **Screen / component file:** `src/AdminStockOrdersScreen.tsx` (458 lines)
- **Current purpose:** Paged (25/page) inbox of distributor replenishment stock orders (`SO-YYYYMM-NNNN` — `stock_orders.order_number` ALREADY EXISTS) with warehouse dispatch, reversal, and WhatsApp dispatch challan.
- **Available actions:** Filter by status chips, pick distributor dropdown, toggle All dates vs `OrderDateBar`, open `StockOrderDetailModal`, mark received, pick source warehouse + challan ref, dispatch/fulfil, undo dispatch (with reason), cancel, share WhatsApp challan.
- **Backend RPCs and tables used:** Canonical `admin_stock_orders`, `admin_stock_order_status` (NEVER `admin_fulfil_stock_order`), `admin_list_stock_locations` (`stock_orders`, `stock_order_lines`, `stock_order_history`, `stock_order_dispatches`, `stock_order_dispatch_lines`, `company_stock_movements`, `stock_movements`).
- **UI inconsistencies:** Stacks 6 status chips (L221–236) + 2 date-mode chips (L251–258) + `OrderDateBar` preset chips (L261) + standalone Distributor dropdown; does not use unified `OrderCard`.
- **Missing information:** Missing multi-dispatch partial fulfillment & distributor receipt confirmation states (`In transit`, `Part received`, `Receipt confirmed`, `Shortage noted` per `DEC-05`).
- **Redundant controls:** 4 stacked filter controls before the first card.
- **Navigation problems:** Vertical crowding on `360dp` phones.
- **Proposed correction:** Replace all 4 filter rows with ONE toolbar (`CalendarDateButton` `>= 44dp` + `FilterButton` `>= 44dp`: Status, Dispatch/Receipt State, Distributor, Placed-by); render cards with shared `OrderCard` -> `OrderDetailSheet` (`AppSheet`); enforce mandatory stock-checked warehouse selection (`DEC-02`) and two-stage partial dispatch + distributor receipt confirmation (`DEC-05`).

#### B4. Admin Retail Orders & Order Detail Modal — `FP-12`, `FP-18`, `FP-19`, `FP-22`, `FP-23`
- **Role:** Admin
- **Navigation path:** Tab 3 `Orders`
- **Screen / component file:** `src/admin/AdminOrdersScreen.tsx` (717 lines)
- **Current purpose:** Paged (25/page) view of all retail orders across shops, distributors, and salesmen with Delivered & Audit views and full order lifecycle actions (accept, decline, deliver, undo delivery, adjust, cancel, reopen `FP-12`, call shop, Maps, WhatsApp slip `FP-18`).
- **Available actions:** Switch 3 segments (`Orders`, `Delivered`, `Audit`), search, `OrderDateBar`, filter by 7 status chips or 4 audit chips + `FilterSheet`, open Order Detail `<Modal>`, run order actions.
- **Backend RPCs and tables used:** Canonical `admin_list_orders` (NEVER `admin_orders_page`), `admin_get_order_detail` (NEVER `admin_order_detail`), `change_order_status`, `deliver_order_lines` (NEVER `deliver_order_items`), `undo_order_delivery` (NEVER `reverse_delivery_batch`), `adjust_order`, `admin_list_distributors`, `admin_list_employees`, `list_cities`.
- **UI inconsistencies:**
  - **Severe B1/B2 violation:** Stacks 3 segments + Search + `OrderDateBar` preset chips + 7 status pills (L359–373) OR 4 audit pills (L352–357) + instant-apply `FilterSheet`.
  - **B6 violation:** Order Detail `<Modal>` (L466) lacks `useSafeAreaInsets()`, clipping under Android status bar.
  - **B8/B10 violation:** Uses `Mix ·` instead of `Assorted box`; WhatsApp slip lacks Hindi (`hi`).
- **Missing information:** `AdminOrdersInitialSeed` (L24–31) lacks `shopId`/`retailerId` (`p_retailer`); retail `orders` lacks human-readable `order_number` (`OPEN-02`, whereas `stock_orders.order_number` already exists); no **Admin Special-Rate Approval** filter/actions (`DEC-04` -> `admin_decide_price_approval`); no `Booked-Date` vs `Delivery-Date` basis switch (`DEC-09`).
- **Redundant controls:** Redundant top segments + status chips duplicating `MultiFilterSheet`.
- **Navigation problems:** Cannot drill down from `Network -> Shops` to a shop's filtered orders preserving date range.
- **Proposed correction:** Collapse into ONE clean list with `SearchField` + `CalendarDateButton` (`>= 44dp`) + `FilterButton` (`>= 44dp`: Status, **Pending Price Approvals**, Distributor, Salesman, Shop, City, Audit flags); add `p_retailer`, `p_date_basis`, `p_approval_pending` to canonical `admin_list_orders`; render with unified `OrderCard` & `OrderDetailSheet` (`AppSheet`) including Admin-only special-rate Approve/Reject controls (`DEC-04`), `FP-12` Reopen, and `en`/`gu`/`hi` WhatsApp slips.

#### B5. Admin Team Console (Salesmen, Attendance, Locations, Payroll) — `FP-04`, `FP-10`, `FP-19`, `FP-31`, `FP-32`
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage -> Team` (`Roster` | `Attendance` | `Locations` | `Payouts`)
- **Screen / component file:** `src/admin/AdminTeamScreen.tsx` (1,090 lines; contains 5 `<Modal>` components)
- **Current purpose:** Manages all 14 employee/compensation fields (`FP-10`: `monthly_salary`, `daily_allowance`, `allowance_basis`, `monthly_target`, `work_start`, `work_end`, `weekly_holiday`, `unpaid_leave_deduct`, `distributor_ids`, `update_login_phone`, etc.), attendance (`present`, `paid_leave`, `unpaid_leave`, `holiday` — exact verified 4 statuses per `DEC-07`), GPS day timeline & team locations (`FP-31`), and payouts (`salary`, `allowance`, `advance`, `expense`, `bonus` — exact 5 verified categories with edit & soft-void `FP-32`).
- **Available actions:** Switch 4 sub-tabs, filter dates (`OrderDateBar`), toggle inactive, add/edit/deactivate salesman, edit attendance, inspect GPS trail, record/edit/cancel payout.
- **Backend RPCs and tables used:** `admin_list_employees`, `register_salesman`, `admin_update_employee`, `admin_set_employee_active`, `admin_attendance_month`, `admin_set_attendance`, `team_locations`, `admin_salesman_day_timeline`, `admin_payroll_and_payouts`, `record_payout`, `admin_update_payout`, `admin_void_payout` (`employees`, `sales_assignments`, `attendance`, `location_pings`, `shop_visits`, `employee_payments`, `admin_audit_logs`).
- **UI inconsistencies:** `OrderDateBar` preset chips (L156), standalone `Show inactive` chip (L187), **5 raw `<Modal>` components** without `useSafeAreaInsets()` (L325, L405, L586, L692, L975), jargon (`Override attendance`, `Void payout`), and no unified `SalesmanDetailSheet`.
- **Missing information:** No unified `SalesmanDetailSheet` consolidating booking metrics (labeled as booking activity, not company revenue per `DEC-09`), order history, attendance, visits/timeline, and pay/payouts; no effective-dated compensation history display yet (pending Staff DB review Area #13).
- **Redundant controls:** Standalone `Show inactive` chip instead of `FilterButton`.
- **Navigation problems:** Admin must switch across 4 sub-tabs and re-select the same salesman to inspect one employee.
- **Proposed correction:** Make every Salesman row open **`SalesmanDetailSheet`** (`AppSheet`, preserving all 14 `FP-10` employee fields, `FP-31` timeline, and `FP-32` payouts while keeping 1-tap `Team Locations`); lock UI strictly to exact verified 4 attendance statuses & 5 payout categories (`DEC-07`); rename `Override` -> `Admin edit` and `Void payout` -> `Cancel payout` (`DEC-08`); replace `OrderDateBar` + chip with `CalendarDateButton` + `FilterButton` (`>= 44dp`); migrate all 5 modals to `AppSheet`/`AppDialog`.

#### B6. Admin Manage Hub — `DEC-14`
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage`
- **Screen / component file:** `src/admin/AdminManageScreen.tsx` (173 lines)
- **Current purpose:** Menu hub launching `Distributors`, `Shops`, `Catalog`, `Settings` (Tracking/Accounts/Audit), `Change Password`, `Admin PIN Lock`, and `Sign Out`.
- **Available actions:** Open each sub-screen, configure/clear Admin PIN, sign out.
- **Backend RPCs and tables used:** None directly (delegates to sub-screens & `AdminLockScreen`).
- **UI inconsistencies:** Hardcoded English; lacks Language selector (`en`/`gu`/`hi`).
- **Missing information:** Missing **`Finance & Credit`** (company & retailer receivables, payments/allocations, advances, credit notes, aging, physical sales returns) and **`Suppliers & Purchases`** (supplier directory, procurement invoices, supplier payables & payments) entry points per `DEC-14` (base tables `suppliers`, `procurement`, `procurement_lines`, `payments`, `credit_openings` ALREADY EXIST in DB; RPCs pending Staff DB review).
- **Redundant controls:** None.
- **Navigation problems:** Clean hub with hardware back support.
- **Proposed correction:** Keep all 17 finance/procurement domains cleanly inside `Manage` (`Team`: Salesmen, Attendance & Payroll; `Finance & Procurement`: **Finance & Credit**, **Suppliers & Purchases**; `Products`: Product Catalogue; `System & Security`: Settings, Language `en`/`gu`/`hi`, Change Password, Admin PIN Lock, Sign Out) — zero extra bottom tabs (`DEC-14`).

#### B7. Admin Distributors Directory & Modals — `FP-06`, `FP-07`, `FP-08`, `FP-09`
- **Role:** Admin
- **Navigation path:** Tab 4 `Network -> Distributors`
- **Screen / component file:** `src/admin/AdminDistributorsScreen.tsx` (603 lines; contains 5 `<Modal>` components)
- **Current purpose:** Lists distributors with timeframe sales (`admin_list_distributors` ALREADY accepts `p_from`/`p_to`), manages profile & `credit_days` (`FP-08`), maps servicing areas (`FP-06`) & salesmen (`FP-07`), provisions app logins (`FP-09`), and links to Stock & Orders.
- **Available actions:** Search, `OrderDateBar`, 6 filter chips, `+ Add distributor`, `Edit`, `Areas`, `Salesmen`, `Create login`, `Stock & Rates`, `View orders`, `Deactivate`.
- **Backend RPCs and tables used:** `admin_list_distributors`, `register_distributor`, `admin_update_distributor`, `admin_set_distributor_active`, `admin_set_distributor_areas`, `admin_set_distributor_salesmen`, `admin_provision_distributor_login` (`distributors`, `areas`, `sales_assignments`, `profiles`, `private.retail_order_metrics`).
- **UI inconsistencies:**
  - **CRITICAL B8/B6 BUG:** All **5 `<Modal>` components** (`AddDistributorModal` L334, `EditDistributorModal` L399, Areas L458, Salesmen L510, Login L562) lack `useSafeAreaInsets()`, clipping forms directly under the Android status bar!
  - **B1/B2/B9 violations:** 6 horizontal filter chips (L152–167), `OrderDateBar` preset chips (L106), cramped inline buttons (`< 44dp` height) and abbreviations (`Open ord`, `Stock req`).
- **Missing information:** No unified `DistributorDetailSheet` separating **Primary Sales** vs **Secondary Sales** (`DEC-09`), order history, stock & inline custom rates (`DEC-10`), replenishment dispatch/receipt history (`DEC-05`), and credit/payments (`credit_openings` + `payments`, `FP-08`).
- **Redundant controls:** 6 filter pills + 6 date preset chips + 5–6 tiny action buttons per card.
- **Navigation problems:** Admin must hop across 4 screens to inspect one distributor completely.
- **Proposed correction:** Migrate ALL 5 modals to safe-area `AppSheet` (`>= 24dp` top clearance); replace filter chips & `OrderDateBar` with `CalendarDateButton` (`>= 44dp`, `DEC-09`) + `FilterButton` (`>= 44dp`, including `Has login / No login` per `FP-09`); make every card open **`DistributorDetailSheet`** preserving `FP-06`, `FP-07`, `FP-08`, `FP-09` and propagating date range + distributor scope on drill-down.

#### B8. Admin Shops, Duplicates & Cities/Areas — `FP-06`, `FP-28`
- **Role:** Admin
- **Navigation path:** Tab 4 `Network -> Shops` (`Shops` | `Duplicates` | `Cities & Areas`)
- **Screen / component file:** `src/admin/AdminShopsScreen.tsx` (643 lines; contains 2 `<Modal>` components)
- **Current purpose:** Lists shops, creates/edits/verifies/deactivates shops, detects & soft-merges duplicates (`admin_find_duplicate_shops` & `admin_merge_shops` ALREADY EXIST — `FP-28`), and manages Cities & Areas (`FP-06`).
- **Available actions:** Switch 3 segments; `Shops`: search, 6 filter chips, `+ Add shop`, `Edit`, `Deactivate`; `Duplicates`: review & merge pairs; `Cities & Areas`: pick city chip, add city, add/rename/delete area.
- **Backend RPCs and tables used:** `admin_list_shops`, `admin_upsert_shop`, `admin_set_shop_active`, `admin_find_duplicate_shops`, `admin_merge_shops`, `admin_list_cities_and_areas`, `add_city`, `admin_update_city`, `admin_upsert_area_mapping`, `admin_rename_area`, `admin_delete_area` (`retailers`, `cities`, `city_areas`, `areas`, `distributors`).
- **UI inconsistencies:**
  - **CRITICAL B1 BUG:** Lines 139–150 render **duplicate `"All"` / `"All"` buttons** plus 4 pills (`All | Provisional | Verified | Active | Inactive | All`); L499 renders horizontal city chips instead of a dropdown.
  - **CRITICAL B7/B9 BUG:** L171 renders `Distributor: X · Orders: 0` with no rupee total (`admin_list_shops` omits `orders_total` & `p_from`/`p_to`), AND Shop cards (L156–180) are **NOT tappable** (no `ShopDetailSheet`).
  - **CRITICAL B6 BUG:** `ShopEditorModal` (L257) and `AreaRenameModal` (L586) clip under the status bar.
  - **B8 violation:** Displays `Provisional` instead of `Pending approval`.
- **Missing information:** No `CalendarDateButton` on Shops directory (`DEC-09`), no `orders_total` / delivered / pending split, no `ShopDetailSheet` with order history (`OrderCard`), visits (`shop_visits`), and outstanding credit.
- **Redundant controls:** Duplicate `"All"` buttons, 6 pills, city chip row.
- **Navigation problems:** Dead-end list with no drill-down to filtered orders.
- **Proposed correction:** Add `CalendarDateButton` (`>= 44dp`, `DEC-09`) + ONE `FilterButton` (`>= 44dp`: Approval, Active, Distributor, City); extend `admin_list_shops` with `p_from`/`p_to` & `orders_total`; make every shop card open **`ShopDetailSheet`** (preserving date range & shop scope into `Orders`); preserve `FP-28` duplicate merge inside `AppSheet`; replace city chips with `Dropdown`; migrate both modals to `AppSheet`.

#### B9. Admin Catalog & Pricing — `FP-30`
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage -> Catalog` (`Collections` | `Products` | `History`)
- **Screen / component file:** `src/admin/AdminCatalogScreen.tsx` (456 lines; contains 2 `<Modal>` components)
- **Current purpose:** Manages collections (`sort_order`, `mrp`, `distributor_price`, `retailer_price`, `expected_skus`, `active`), products (`sku`, `fragrance`, `purchase_cost`, `quick_quantity`, `carton_quantity` — **both already exist in DB!**, `active`), and immutable `product_price_history`.
- **Available actions:** Switch 3 segments, add/edit collection, filter active/archived products via chip row, add/edit/archive product, view price history.
- **Backend RPCs and tables used:** `admin_list_catalog`, `admin_upsert_collection`, `admin_upsert_product`, `admin_set_product_active`, `admin_list_price_history` (`product_collections`, `products`, `product_price_history`).
- **UI inconsistencies:** Filter chip row (L144–148); jargon (`+ Add SKU`, `SKU code *`, `Archive SKU`); both modals (L317, L397) lack `useSafeAreaInsets()`.
- **Missing information:** No inline preview of how `carton_quantity` & `quick_quantity` configure `QuantityStepper` (`DEC-11`); optional product photo slot pending owner assets (`OPEN-05`).
- **Redundant controls:** Active/Archived/All chip row instead of `FilterButton`.
- **Navigation problems:** None.
- **Proposed correction:** Replace chips with `FilterButton` (`>= 44dp`), rename `SKU` -> `Product` / `Fragrance` (`DEC-08`), expose `allowed_units` / `carton_quantity` / `quick_quantity` preview clearly, migrate both modals to `AppSheet`.

#### B10. Admin Settings (Tracking, Accounts & Audit Log) — `FP-03`, `FP-04`, `FP-19`
- **Role:** Admin
- **Navigation path:** Tab 5 `Manage -> Settings` (`Tracking` | `Accounts` | `Audit`)
- **Screen / component file:** `src/admin/AdminSettingsScreen.tsx` (622 lines; contains 2 `<Modal>` components)
- **Current purpose:** Configures GPS tracking interval/retention & manual ping purge (`FP-04`); manages user accounts (`FP-03`: create admin, reset password with `p_require_change` & `p_revoke_sessions`, revoke `auth.sessions`, activate/deactivate); views `admin_audit_logs` (`FP-19`).
- **Available actions:** Update tracking settings, run ping purge, filter accounts by role chips, create admin, reset password, revoke sessions, toggle active, browse audit log.
- **Backend RPCs and tables used:** `admin_get_tracking_settings`, `admin_update_tracking_setting`, `admin_run_ping_purge`, `admin_list_accounts`, `admin_create_admin`, `admin_reset_user_password`, `admin_revoke_user_sessions`, `admin_set_account_active`, `admin_list_audit_logs` (`business_settings`, `profiles`, `auth.users`, `auth.sessions`, `location_pings`, `admin_audit_logs`).
- **UI inconsistencies:** Role filter chip row on Accounts (L299–309); both modals (`Create Admin` L415, `Reset Password` L473) lack `useSafeAreaInsets()`; Audit tab lacks `CalendarDateButton` & domain `FilterButton`.
- **Missing information:** Account disable / session revoke does not yet deactivate push tokens (`DEC-13`).
- **Redundant controls:** Role filter pills on Accounts.
- **Navigation problems:** None.
- **Proposed correction:** Preserve `FP-03` & `FP-04` completely; replace role pills with `FilterButton` (`>= 44dp`); add `CalendarDateButton` (`allowFutureDates: false`, `>= 44dp`) + domain `FilterButton` on Audit Log; migrate both modals to `AppSheet`; deactivate `device_push_tokens` on disable/session revoke (`DEC-13`).

---

### C. Distributor Role (`DistributorDashboard` — 4 Bottom Tabs: `Home` | `Orders` | `Stock` | `Profile`)

#### C1. Distributor Home — `FP-19`, `FP-22`
- **Role:** Distributor
- **Navigation path:** Tab 1 `Home`
- **Screen / component file:** `src/DistributorHomeScreen.tsx` (494 lines; contains 1 `<Modal>`)
- **Current purpose:** Daily KPI summary (`orders = pending + delivered` via `private.retail_order_metrics`), low-stock alert shortcut, and recent open orders list with inline detail modal.
- **Available actions:** Pull-to-refresh, tap KPIs to open `Orders`, tap low-stock alert to open `Stock`, tap order to view detail modal & trigger `Deliver` / `Accept` / `Decline`.
- **Backend RPCs and tables used:** `order_inbox`, `distributor_stock`, `change_order_status` (`private.retail_order_metrics`, `orders`, `stock_by_distributor_sku`).
- **UI inconsistencies:** Embedded Order Detail `<Modal>` (L411) duplicates order detail markup, lacks `useSafeAreaInsets()`, and uses `Mix ·` jargon (L338).
- **Missing information:** No durable `NotificationsBell` (`DEC-13`) for new retail orders / Admin on-behalf stock orders / `In transit` company dispatches; no `"Confirm stock receipt"` prompt (`DEC-05`); no Company Payable / Retailer Receivables summary (`DEC-14`).
- **Redundant controls:** Duplicate order detail modal separate from `DistributorOrdersScreen` and `AdminOrdersScreen`.
- **Navigation problems:** None.
- **Proposed correction:** Adopt shared `OrderCard`, `OrderDetailSheet` (`AppSheet`), `FinancialSummary` (`DEC-09`), `NotificationsBell` (`DEC-13`), and pending `Confirm receipt` alert banner (`DEC-05`).

#### C2. Distributor Orders Inbox — `FP-12`, `FP-18`, `FP-22`, `FP-23`
- **Role:** Distributor
- **Navigation path:** Tab 2 `Orders`
- **Screen / component file:** `src/DistributorOrdersScreen.tsx` (498 lines)
- **Current purpose:** Paged (25/page) retail orders list with Accept, Decline, Reopen (`FP-12`), Adjust (`FP-23`), Full/Partial Deliver (`FP-22`), Undo Delivery, and WhatsApp slip (`FP-18`).
- **Available actions:** Search, `OrderDateBar`, status filter chips, expand/view items, accept, decline, reopen, adjust, deliver, undo delivery, share WhatsApp slip.
- **Backend RPCs and tables used:** Canonical `list_my_orders`, `change_order_status`, `deliver_order_lines` (NEVER `deliver_order_items`), `undo_order_delivery` (NEVER `reverse_delivery_batch`), `adjust_order`.
- **UI inconsistencies:** `OrderDateBar` preset chips (L219), horizontal status `filterChip` row (L252, L473), bespoke expandable card layout, `Mix ·` jargon (L370), `< 44dp` action chips.
- **Missing information:** No Salesman filter checkbox; no Shop Detail tap-through; no explicit visual separation between Distributor operational `Accepted` and pending Admin commercial price approval (`DEC-04`).
- **Redundant controls:** Horizontal status pills + 6 date preset chips.
- **Navigation problems:** Tapping a shop name does not open that shop's distributor-scoped history.
- **Proposed correction:** Replace `OrderDateBar` + pills with `CalendarDateButton` (`>= 44dp`) + `FilterButton` (`>= 44dp`: Status, Salesman, Price approval status); adopt unified `OrderCard` + `OrderDetailSheet` enforcing `DEC-04` (operational `Accept` never approves special price; `Deliver` blocked until Admin approves) and `FP-12` Reopen; enable distributor-scoped `ShopDetailSheet` tap-through.

#### C3. Grouped Partial Delivery & Undo Delivery Modals — `FP-22`
- **Role:** Distributor & Admin
- **Navigation path:** Triggered via `[Deliver]` / `[Undo delivery]` on any retail order
- **Screen / component file:** `src/DeliverOrderModal.tsx` (585 lines; contains 2 `<Modal>` components)
- **Current purpose:** Stock-gated full/partial delivery checklist grouped by collection (`sort_order`), showing on-hand balance per fragrance, plus per-batch Undo modal with required reason.
- **Available actions:** Edit delivery quantities per line & mix line, quick-fill available in-stock, confirm delivery; inspect delivery batches & undo a batch with reason.
- **Backend RPCs and tables used:** `distributor_stock`, canonical `deliver_order_lines`, `order_deliveries_for_order`, canonical `undo_order_delivery`.
- **UI inconsistencies:** Both `<Modal>` components (L219, L457) lack `useSafeAreaInsets()`; uses `Mix ·` label (L111); custom line steppers do not use unified `QuantityStepper` (`DEC-11`, `>= 44×44dp`).
- **Missing information:** Missing `DEC-04` delivery-blocked banner when a Salesman special rate is pending Admin approval; missing interactive SKU-level fragrance allocation for `Assorted box` (`OPEN-06` / Area #1); missing explicit Delivered vs Remaining backorder `₹` summary line.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Migrate both modals to safe-area **`AppSheet`**, block confirmation when unapproved special rate exists (`DEC-04`), enforce strict zero-negative-stock cap (`DEC-02`), rename `Mix ·` -> `Assorted box`, adopt `QuantityStepper` (`DEC-11`), add `Undo delivery` canonical label (`DEC-08`), and wire SKU-level assorted allocation once `OPEN-06` is approved.

#### C4. Distributor Stock & Replenishment Ordering — `FP-14`, `FP-19`
- **Role:** Distributor
- **Navigation path:** Tab 3 `Stock` (`My Stock` | `Order Stock` | `My Requests`)
- **Screen / component file:** `src/DistributorStockScreen.tsx` (977 lines; contains 1 `<Modal>`)
- **Current purpose:** Views distributor's grouped on-hand stock (`ProductBrowser`), updates stock / sets low-stock alerts, places/edits replenishment stock orders (`place_stock_order` using custom rates when set + `VoiceOrderButton` `FP-14`), and tracks replenishment requests (`SO-YYYYMM-NNNN`).
- **Available actions:** Switch 3 segments; `My Stock`: chip filter, adjust stock / set reorder modal; `Order Stock`: Box/DZ + Voice entry, submit/update replenishment order; `My Requests`: chip filter, tap to open `StockOrderDetailModal`, edit/cancel while `Submitted`.
- **Backend RPCs and tables used:** `distributor_stock`, `catalogue`, `record_stock`, `set_reorder_level`, `my_stock_orders`, canonical `place_stock_order` (NEVER `distributor_create_stock_order`), `edit_stock_order`, `cancel_stock_order`.
- **UI inconsistencies:** Stock filter chips (L482–495), Orders filter chips (L735–750), Adjust modal chips (L841–866); raw `<Modal>` (L824) lacks `useSafeAreaInsets()`; jargon (`Reorder level`, `Stock adjustment`); missing `Carton` unit in stepper (`DEC-11`).
- **Missing information:** Missing **`Confirm receipt`** workflow (`distributor_confirm_stock_receipt`) for `In transit` company dispatches (`DEC-05`); no `CalendarDateButton` on `My Requests`; no distributor stock history sheet (`FP-19`).
- **Redundant controls:** Horizontal chip rows in `My Stock` and `My Requests`.
- **Navigation problems:** None.
- **Proposed correction:** Replace chip rows with `FilterButton` (`>= 44dp`) + `CalendarDateButton` (`>= 44dp` on `My Requests`); rename CTAs to `Low stock alert`, `Correct stock`, and `Submit stock order` (`DEC-08`); enforce strict zero-negative-stock validation (`DEC-02`); preserve `VoiceOrderButton` (`FP-14`); upgrade `QuantityStepper` to `DEC-11` (`Box`/`DZ`/`Carton`); add **`Confirm receipt`** sheet for `In transit` dispatches (`DEC-05`); migrate modal to `AppSheet`.

#### C5. Stock Order Detail Modal — `FP-13`, `FP-19`
- **Role:** Distributor & Admin
- **Navigation path:** Tapping any replenishment stock order in `DistributorStockScreen` or `AdminStockOrdersScreen`
- **Screen / component file:** `src/StockOrderDetailModal.tsx` (197 lines; contains 1 `<Modal>`)
- **Current purpose:** Displays `SO-YYYYMM-NNNN`, status badge, `"Placed by Admin"` badge, numbered line items with rates/total, audit history, and role-scoped action footer.
- **Available actions:** Admin (`Receive`, `Dispatch/Fulfil`, `Undo dispatch`, `Cancel`, `Share challan`); Distributor (`Edit`, `Cancel` while submitted).
- **Backend RPCs and tables used:** Data from `my_stock_orders` / `admin_stock_orders` + canonical `admin_stock_order_status` / `cancel_stock_order`.
- **UI inconsistencies:** Raw `<Modal>` (L44) lacks `useSafeAreaInsets()`; diverges slightly from retail `OrderDetailSheet`.
- **Missing information:** Does not display partial multi-dispatch challans or distributor receipt confirmation / shortage details (`DEC-05`).
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Unify into shared `OrderDetailSheet` (`AppSheet` replenishment variant) with explicit partial dispatch batches, **`[Confirm receipt]`** (Distributor, `DEC-05`), **`[Undo dispatch]`** (Admin, `DEC-08`), and zero-negative-stock enforcement (`DEC-02`).

#### C6. Distributor Profile & Salesman Visit Days — `FP-08`, `FP-25`, `FP-33`
- **Role:** Distributor
- **Navigation path:** Tab 4 `Profile`
- **Screen / component file:** `src/DistributorProfileScreen.tsx` (258 lines)
- **Current purpose:** Displays distributor profile, `credit_days` (`FP-08`), period order totals, assigned areas & salesmen, monthly Salesman Visit Days calendar (`FP-25`), and Change Password / Sign Out.
- **Available actions:** Refresh, browse visit-days month (`◀ / ▶`), tap day for visits/orders count, change password, sign out.
- **Backend RPCs and tables used:** `my_distributor_profile`, `distributor_salesman_visit_days` (`distributors`, `areas`, `sales_assignments`, `credit_openings`, `shop_visits`, `orders`, `private.retail_order_metrics`).
- **UI inconsistencies:** Hardcoded English; no Language selector (`en`/`gu`/`hi`).
- **Missing information:** Missing `My Retailers` directory & `Credit & Payments` statement (`DEC-14`, pending Staff DB review Area #10); no push notification preference/inbox status link (`DEC-13`).
- **Redundant controls:** None.
- **Navigation problems:** Distributor lacks a Retailer Directory entry point to inspect their shops' histories.
- **Proposed correction:** Preserve all `FP-08`/`FP-25`/`FP-33` features; add Language selector (`set_my_language` -> existing `profiles.language`), `My Retailers`, and `Credit & Payments` cards; wire `src/i18n/`.

---

### D. Salesman Role (`Dashboard` — 5 Bottom Tabs: `Home` | `Shops` | `Orders` | `Products` | `More`)

#### D1. Salesman Home — `FP-11`, `FP-21`, `FP-25`
- **Role:** Salesman
- **Navigation path:** Tab 1 `Home`
- **Screen / component file:** `src/HomeScreen.tsx` (497 lines)
- **Current purpose:** Morning setup (select today's distributor `FP-25`, mark attendance using exact 4 verified statuses with Sunday/weekly-off confirmation `FP-11` and Admin `override_note` lock), today's booking snapshot, beat shops shortcut, pending offline draft alert, recent orders, and booking kill-switch banner (`FP-21`).
- **Available actions:** Select Today's Distributor, mark Attendance (`present` / `paid_leave` / `unpaid_leave` / `holiday`), tap `Take order`, `Add shop`, `Log visit`, `Today's sheet`, retry/discard offline draft, tap beat shop for `Take order` / `Repeat last`.
- **Backend RPCs and tables used:** `my_display_name`, `getDistributors`, `my_today_distributor`, `set_today_distributor`, `my_attendance_month`, `mark_attendance`, `my_beat`, `day_sheet`, `list_my_orders`, `record_shop_visit` (`daily_distributor_log`, `attendance`, `retailers`, `orders`, `shop_visits`).
- **UI inconsistencies:** Attendance options rendered as small horizontal chips (`< 44dp`); contains dead legacy conditional branches for `distributor`/`admin` roles (L49); multiple competing CTAs instead of 1 obvious primary CTA (`Take order` per `DEC-08`); English-only.
- **Missing information:** Booking total is not explicitly labeled as booking activity (not company revenue per `DEC-09`); lacks SQLite 7-state offline sync summary (`DEC-12`) & `NotificationsBell` (`DEC-13`).
- **Redundant controls:** Dead distributor/admin code branches inside `HomeScreen.tsx`.
- **Navigation problems:** Overlays swap out the tab bar without shared `AppHeader`.
- **Proposed correction:** Strip dead admin/distributor branches; preserve `FP-11` Sunday confirmation (`ConfirmDialog`), `FP-21` booking kill-switch, `FP-25` daily distributor switch, and exact 4 DB attendance statuses (`DEC-07`); make **`[Take order]`** (`>= 48dp`, `DEC-08`) the single primary CTA; add SQLite offline sync queue card (`DEC-12`) and `src/i18n/`.

#### D2. Salesman Today's Sheet (End-of-Day Summary) — `FP-18`
- **Role:** Salesman
- **Navigation path:** `Home -> Today's Sheet`
- **Screen / component file:** `src/TodayScreen.tsx` (261 lines; helper `src/daySheet.ts`, 325 lines)
- **Current purpose:** End-of-day distributor-wise summary of booked orders, quantities, values, and shop visits for any IST day, with WhatsApp day-sheet share (`FP-18`).
- **Available actions:** Pick date (`OrderDateBar`), review per-distributor summary & itemized orders, share distributor-wise day sheet via WhatsApp.
- **Backend RPCs and tables used:** `day_sheet` (`orders`, `order_lines`, `order_mix_lines`, `shop_visits`, `private.retail_order_metrics`).
- **UI inconsistencies:** Uses `OrderDateBar` preset chips (L108 — **B2 violation**); uses `Mix ·` label (L171 — **B8 violation**); bespoke order list layout; lacks `SafeAreaView` header.
- **Missing information:** WhatsApp day sheet lacks Hindi (`hi`) option (`FP-18`).
- **Redundant controls:** Date preset chips on a single-day summary screen.
- **Navigation problems:** Full-screen overlay without shared `AppHeader`.
- **Proposed correction:** Replace `OrderDateBar` with `CalendarDateButton` (single-day mode, `allowFutureDates: false`, `>= 44dp`), adopt shared `OrderCard` / `OrderDetailSheet`, add `en`/`gu`/`hi` WhatsApp day sheet sharing (`FP-18`).

#### D3. Order Booking Screen (`Take order`) — `FP-14`, `FP-16`, `FP-18`, `FP-21`, `FP-24`
- **Role:** Salesman
- **Navigation path:** `Home -> Take order` OR `Shops -> Take order / Repeat last` OR `Products -> Review`
- **Screen / component file:** `src/BookingScreen.tsx` (1,169 lines; state hook `src/useCart.ts`, 399 lines; `src/offlineDraft.ts`, 77 lines)
- **Current purpose:** Core field order entry: choose/add shop & distributor, enter products via `ProductBrowser` (Box/DZ + Assorted Box + `VoiceOrderButton` `FP-14` + per-line negotiated rate / free scheme `FP-24`), repeat previous order (`FP-16`), review cart, apply optional discount/note, attach GPS pin, submit online (`book_field_order`) or save offline draft, share WhatsApp slip (`FP-18`).
- **Available actions:** Pick shop or `+ Add shop`, pick distributor, speak via `VoiceOrderButton`, toggle units, edit qty/mix/price/free scheme, review order, `Place order`, retry offline draft, share WhatsApp slip.
- **Backend RPCs and tables used:** `catalogue`, `list_shops_in_city`, `nearby_shops`, `getDistributors`, canonical `book_field_order` (NEVER `create_order`).
- **UI inconsistencies:**
  - **DEC-11 gap:** `products.carton_quantity` & `products.quick_quantity` ALREADY EXIST in DB, but `catalogue()` / `ProductBrowser` do not yet expose lossless integer-box `Box`/`DZ`/`Carton` conversion or mixed-unit display (`1 DZ + 6 bx`).
  - **DEC-04 gap:** Negotiated special rate is not yet visibly flagged as `"Requires Admin approval (delivery blocked until approved)"`, and `₹0` free items are not explicitly typed (`Approved scheme` / `Free quantity` / `Authorized exception`).
  - **DEC-12 gap:** Offline drafts currently live in `expo-secure-store` (`offlineDraft.ts`) without SQLite shop->order dependency sync, 7-state lifecycle, or `DRAFT · NOT YET SYNCED` WhatsApp watermark.
  - **B8/B10/B9:** Uses `Mix` label; lacks Hindi (`hi`) WhatsApp slip; no sticky bottom cart bar (`X items · Y bx · ₹Z | [Review order →]`).
- **Missing information:** Sticky running total while browsing; clear Admin price-approval indicator; offline sync watermark.
- **Redundant controls:** Redundant inline step toggle buttons.
- **Navigation problems:** Hardware back needs clean draft-preserved confirmation (`DiscardDraft.tsx`).
- **Proposed correction:** Add sticky bottom cart summary bar (`>= 48dp` **`Place order`** / `Review order` CTA per `DEC-08`); upgrade `ProductBrowser` to `DEC-11` canonical integer-box `QuantityStepper`; separate typed zero-price (`Approved scheme`/`Free quantity`/`Authorized exception`) from `Requested Special Rate` (`DEC-04`); migrate offline queue to transactional `expo-sqlite` + **`DRAFT · NOT YET SYNCED`** WhatsApp slip with zero fabricated server order numbers (`DEC-12`); preserve `FP-14` voice & `FP-16` repeat order (refreshing to current Retailer Selling Rate without silently copying old special overrides); add Hindi WhatsApp slip (`FP-18`).

#### D4. Edit / Adjust Order Screen — `FP-23`
- **Role:** Salesman (Edit own `pending` order), Distributor (Adjust order), Admin (Adjust order)
- **Navigation path:** `Orders -> OrderDetailSheet -> Edit` / `Adjust`
- **Screen / component file:** `src/EditOrderScreen.tsx` (441 lines)
- **Current purpose:** Loads existing order lines & mix into `ProductBrowser` via `order_catalogue` (preserving historical inactive products), edits quantities/prices/discount/distributor, and logs exact diffs to `order_line_changes`.
- **Available actions:** Edit quantities/units, edit line prices/free qty, change distributor (Salesman/Admin), change discount/final amount, enter adjustment note, save, cancel.
- **Backend RPCs and tables used:** `order_catalogue`, `catalogue`, `edit_order`, `amend_order`, `adjust_order` (`orders`, `order_lines`, `order_mix_lines`, `order_line_changes`, `order_status_history`).
- **UI inconsistencies:** Missing `DEC-11` integer-box `Carton`/mixed-unit stepper; uses `Mix` label; lacks sticky save footer with `Before ₹X -> After ₹Y` diff summary and safe-area `AppHeader`.
- **Missing information:** Does not warn that editing a line bumps `order_revision` and invalidates prior unconsumed special-rate approvals (`DEC-04`).
- **Redundant controls:** None.
- **Navigation problems:** Full-screen replacement without shared `AppHeader`.
- **Proposed correction:** Adopt shared `AppHeader`, sticky save bar (`>= 48dp`) showing previous vs updated Grand Total + revision notice (`DEC-04`), `DEC-11` `ProductBrowser`, and `src/i18n/`.

#### D5. Salesman Shops Directory — `FP-16`, `FP-17`
- **Role:** Salesman
- **Navigation path:** Tab 2 `Shops`
- **Screen / component file:** `src/ShopsScreen.tsx` (215 lines; helpers `src/useShopFilter.ts`, 89 lines; `src/useShopsWithOrders.ts`, 22 lines)
- **Current purpose:** Searches shops by name/phone, filters by City & Area dropdowns or GPS Nearby (`nearby_shops` sorted by `distance_m`, `FP-17`), and launches `Take order`, `Repeat last` (`FP-16`), or `+ Add shop`.
- **Available actions:** Search, City/Area dropdowns, `Nearby`, `+ Add shop`, `Take order` / `Repeat last` per shop.
- **Backend RPCs and tables used:** `list_shops_in_city`, `nearby_shops`, `pin_shop`, `list_cities`, `list_city_areas` (`retailers`, `cities`, `city_areas`, `orders`).
- **UI inconsistencies:** Stacks 3 separate filter controls (`City`, `Area`, `Nearby`) instead of ONE `FilterButton` (`B1`).
- **Missing information:** Tapping a shop does NOT open a `ShopDetailSheet` with order history, visit history, `[Call shop]`, `[Pin GPS]` / `[Maps]` (`FP-17`), and `[Log visit]`.
- **Redundant controls:** 3 separate filter controls above search.
- **Navigation problems:** Cannot view a shop's past orders without leaving `Shops` tab.
- **Proposed correction:** Consolidate City, Area, and Nearby into ONE `FilterButton` (`>= 44dp`); make shop rows open role-scoped `ShopDetailSheet` (`AppSheet`) preserving `FP-16` Repeat Last, `FP-17` GPS pin/Maps, and `FP-26` Log Visit.

#### D6. Quick Add Shop Screen — `FP-17`
- **Role:** Salesman / Distributor
- **Navigation path:** `Home -> Add shop` OR `Shops -> + Add shop` OR `Visit -> Add shop`
- **Screen / component file:** `src/NewShopScreen.tsx` (190 lines)
- **Current purpose:** Fast field provisional shop creation (shop name required, phone optional, city/area picker or new area, optional address, distributor picker, GPS pin capture `FP-17` with graceful fallback, `Save` or `Save & Take order`).
- **Available actions:** Enter shop details, capture/retry/skip GPS pin, save or save & take order.
- **Backend RPCs and tables used:** `save_shop`, `pin_shop`, `getDistributors`, `list_cities`, `list_city_areas` (`retailers`, `cities`, `city_areas`).
- **UI inconsistencies:** Custom scroll view without `AppSheet` / safe-area sticky footer; English-only.
- **Missing information:** No SQLite offline provisional shop queueing with topological `shop -> order` sync (`DEC-12`).
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Wrap in safe-area **`AppSheet`** (`>= 48dp` sticky footer: `Save` / `Save & Take order`), support offline creation in `expo-sqlite` with `p_request_key` idempotency (`DEC-12`, Area #16), and wire `src/i18n/`.

#### D7. Log Shop Visit (Without Sale) — `FP-26`
- **Role:** Salesman
- **Navigation path:** `Home -> Log visit` (and target `ShopDetailSheet -> Log visit`)
- **Screen / component file:** `src/VisitScreen.tsx` (207 lines)
- **Current purpose:** Records non-order shop visits using the exact 7 DB-checked reasons (`No need today`, `Come next time`, `Have enough stock`, `Owner not available`, `Order later`, `Payment pending`, `Other`), optional note, and GPS pin (`FP-26`).
- **Available actions:** Pick/search shop (or `+ Add shop`), pick one of the 7 verified reasons, write note, submit visit.
- **Backend RPCs and tables used:** `record_shop_visit`, `list_shops_in_city` (`shop_visits`, `retailers`).
- **UI inconsistencies:** Reason buttons rendered as ad-hoc small chips (`< 44dp`); no safe-area sticky footer; English-only.
- **Missing information:** Does not display shop's last visit date/note; no SQLite offline queueing (`DEC-12`).
- **Redundant controls:** None.
- **Navigation problems:** Cannot be launched directly from `ShopsScreen` pre-seeded with `retailerId`.
- **Proposed correction:** Wrap in `AppSheet` (`>= 44dp` radio list for the exact 7 verified DB reasons localized in `en`/`gu`/`hi`), launchable from `ShopDetailSheet`, with offline `expo-sqlite` queueing + `p_request_key` idempotency (`DEC-12`).

#### D8. Salesman Orders History — `FP-16`, `FP-18`
- **Role:** Salesman
- **Navigation path:** Tab 3 `Orders`
- **Screen / component file:** `src/OrdersScreen.tsx` (387 lines)
- **Current purpose:** Paged (25/page) list of salesman's own booked orders with Edit, Cancel, Repeat (`FP-16`), and WhatsApp share (`FP-18`).
- **Available actions:** Toggle `Active` / `Delivered` chips, `OrderDateBar`, search, expand lines, Edit (pending), Cancel (with reason), Repeat order, share WhatsApp slip.
- **Backend RPCs and tables used:** `list_my_orders`, `change_order_status`.
- **UI inconsistencies:** `Active` / `Delivered` scope chips (L195–212), `OrderDateBar` preset chips (L214), bespoke expandable card, `Mix ·` jargon (L302), no Hindi WhatsApp slip.
- **Missing information:** Missing multi-select status filter, delivered vs remaining split, special-rate approval status badge (`DEC-04`), and local SQLite unsynced orders section (`DEC-12`).
- **Redundant controls:** Scope chips + date preset chips.
- **Navigation problems:** None.
- **Proposed correction:** Replace chips & `OrderDateBar` with `CalendarDateButton` (`>= 44dp`) + `FilterButton` (`>= 44dp`); adopt unified `OrderCard` + `OrderDetailSheet` showing synced & local SQLite queued orders cleanly.

#### D9. Salesman Products Reference Catalogue
- **Role:** Salesman
- **Navigation path:** Tab 4 `Products`
- **Screen / component file:** `src/ProductsScreen.tsx` (53 lines)
- **Current purpose:** Grouped catalogue viewer (`ProductBrowser`) showing MRP & Retailer Selling Rate with quick add-to-cart (`Review order`).
- **Available actions:** Search, expand collections, check prices, add to cart, jump to Review.
- **Backend RPCs and tables used:** `catalogue` (`products`, `product_collections`).
- **UI inconsistencies:** Missing `DEC-11` integer-box `Carton` / `quick_quantity` support; English-only.
- **Missing information:** None.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Inherits all `ProductBrowser` `DEC-11` & `src/i18n/` upgrades automatically.

#### D10. Salesman Attendance Calendar — `FP-11`, `FP-27`
- **Role:** Salesman
- **Navigation path:** Tab 5 `More -> Attendance`
- **Screen / component file:** `src/AttendanceScreen.tsx` (211 lines)
- **Current purpose:** Monthly calendar showing exact 4 verified attendance statuses (`present`, `paid_leave`, `unpaid_leave`, `holiday` — `DEC-07`), Admin `override_note` lock, daily order totals, and self-marking today's attendance (with Sunday/weekly-off confirmation `FP-11`).
- **Available actions:** Switch months (`◀ / ▶`), tap any day to inspect that day's orders, mark today's attendance (read-only if Admin edited or holiday).
- **Backend RPCs and tables used:** `my_attendance_month`, `mark_attendance` (`attendance`, `orders`, `private.retail_order_metrics`).
- **UI inconsistencies:** Small inline status chips (`< 44dp`); lacks safe-area `AppHeader`; English-only.
- **Missing information:** Does not list shop visit count on tapped day alongside orders; no offline SQLite attendance queueing (`DEC-12`).
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Preserve exact 4 DB statuses (`DEC-07`) and `FP-11` Sunday confirmation; use `AppHeader`, `>= 44dp` calendar cells & controls, show visits + orders on day card, add SQLite offline queueing (`DEC-12`), and wire `src/i18n/`.

#### D11. Salesman My Pay & Allowance — `FP-27`
- **Role:** Salesman
- **Navigation path:** Tab 5 `More -> Pay`
- **Screen / component file:** `src/PayScreen.tsx` (97 lines)
- **Current purpose:** Shows verified compensation & allowance statement (`monthly_salary`, `daily_allowance`, `allowance_basis` `'attendance'|'market'`, earned, paid excluding cancelled payouts, remaining) and payout history (`salary`, `allowance`, `advance`, `expense`, `bonus`).
- **Available actions:** Refresh, inspect payout entries.
- **Backend RPCs and tables used:** `my_pay` (`employees`, `attendance`, `employee_payments`).
- **UI inconsistencies:** English-only labels; lacks month selector.
- **Missing information:** Cannot browse previous months' pay history (requires effective-dated payroll support in Area #13 for historical immutability); no floating `(i)` explanation of allowance basis.
- **Redundant controls:** None.
- **Navigation problems:** None.
- **Proposed correction:** Lock strictly to verified `0.1.23` compensation & 5 payout categories (`DEC-07` — zero invented commission/travel rows); add month selector (`44×44dp` arrows), floating 10s `(i)` popover (`44×44dp` hit area), and `src/i18n/`.

---

### E. Shared UI Primitives, Data Helpers & Legacy / Orphaned Files

#### E1. Active Shared UI Components (`C:\pp\src\`)

| File (Lines) | Role | Current Purpose & Verified RPCs | Audit Findings (Inconsistencies / Gaps) | Proposed Correction |
|---|---|---|---|---|
| `src/ProductBrowser.tsx` (260) | Shared | Grouped collection -> fragrance browser used across Booking, Edit, Products, Distributor Stock, Admin Stock, Admin Catalog. | Missing `DEC-11` canonical integer-box `Carton` / `quick_quantity` / mixed-unit display (`1 DZ + 6 bx`), uses `Mix` label, lacks simplified `DEC-10` Distributor Stock row (`[Edit rate]` + `[⋯]`), English-only. | Upgrade to `DEC-10`/`DEC-11`: lossless integer-box `QuantityStepper`, `Assorted box`, simplified Distributor row + screen-level bulk ops, optional real photo slot (`OPEN-05`), `src/i18n/`. |
| `src/ui.tsx` (379) | Shared | `Button`, `BackButton`, `Card`, `InfoIcon`, `IconButton`, `OrderItemRow`, `StatusBadge`, `Feedback`, `ListError`, `QuantityStepper`, `useKeyboardHeight`. | `QuantityStepper` (L234–305) hardcodes `['dozen','box']` and `40×44dp` step width (**DEC-03 violation**); `InfoIcon` is `22×22dp` without `44dp` `hitSlop` and raw `<Modal>` without `insets.top`; no `AppSheet`/`AppDialog`. | Split into `src/ui/` primitives (`AppSheet`, `AppDialog`, `QuantityStepper` `>= 44×44dp` with `DEC-11` math, `StatusBadge` with icon+text, inset-safe `InfoIcon` with `44×44dp` `hitSlop`). |
| `src/OrderDateBar.tsx` (193) | Shared | Renders 6–7 horizontal preset chips across **8 screens**. | **Direct B2 / `DEC-06` Violation (`FP-34`).** | **RETIRE (`FP-34`)** and replace everywhere with `CalendarDateButton` (`>= 44dp` height) + `CalendarRangeModal` (dual `allowFutureDates` mode, zero preset chips). |
| `src/DatePickerModal.tsx` (60) | Shared | Single-date calendar modal wrapping `CalendarGrid`. | Single-day only; raw `<Modal>` lacking `useSafeAreaInsets()`. | Upgrade into `CalendarRangeModal` (`Single day | Date range`, `allowFutureDates` flag, `>= 44×44dp` day cells) inside `AppDialog`/`AppSheet`. |
| `src/CalendarGrid.tsx` (153) | Shared | Reusable monthly calendar grid (IST). | No range-highlight styling (`inRange`, `rangeStart`, `rangeEnd`); cell height `< 44dp`. | Add range highlight props & `>= 44×44dp` cells; reuse across `CalendarRangeModal`, `AttendanceScreen`, `DistributorProfileScreen`, `AdminTeamScreen`. |
| `src/FilterSheet.tsx` (70) | Shared | Bottom sheet currently used only by `AdminOrdersScreen`. | Lacks drag handle, `useSafeAreaInsets()`, `44×44dp` close button (`36×36dp` at L65), multi-select checkboxes, and deferred `Apply` (`B1` violation). | Upgrade into `FilterButton` (`>= 44dp`) + `MultiFilterSheet` (`AppSheet`, local draft state, deferred `Apply`, zero `All` buttons). |
| `src/Dropdown.tsx` (238) | Shared | Single-select & multi-select searchable dropdown modals. | Both `<Modal>` instances (L55, L148) lack `useSafeAreaInsets()`; multi-select lacks `Reset` + deferred `Apply`. | Wrap inside `AppSheet` with safe-area padding & `>= 44dp` rows. |
| `src/ConfirmSheet.tsx` (107) | Shared | Confirmation dialog with optional required reason input. | Raw `<Modal>` (L45) lacks `useSafeAreaInsets()` & `KeyboardAvoidingView`. | Rebuild on `AppDialog` with safe-area padding, `>= 48dp` actions, and keyboard avoidance. |
| `src/OrderActions.tsx` (148) & `src/OrderHistory.tsx` (75) | Shared | Order status buttons (`Accept`, `Decline`, `Deliver`, `Cancel`, `Reopen` `FP-12`, `Reverse`) and status timeline (`FP-19`). | Hardcoded English; inconsistent placement; does not separate Admin commercial price approval from Distributor operational acceptance (`DEC-04`). | Integrate into unified `OrderDetailSheet` sticky footer & history section with explicit `DEC-04` separation and `DEC-08` labels. |
| `src/PriceField.tsx` (62) | Shared | Per-line negotiated price / `Free` toggle (`FP-24`). | Hardcoded English; does not distinguish `Requested Special Rate` from typed zero-price (`Approved scheme` / `Free quantity` / `Authorized exception`, `DEC-04`). | Upgrade to explicit `DEC-04` pricing modes with Admin-approval notice and `src/i18n/`. |
| `src/VoiceOrderButton.tsx` (262) & `src/voiceOrder.ts` (449) | Shared | `expo-speech-recognition` voice parser (`en-IN`, `gu-IN`, `hi-IN`) for Salesman booking, Admin stock adjustments/on-behalf, and Distributor stock (`FP-14`). | Already supports all 3 locales! Needs `Carton` keyword parsing (`DEC-11`) and structured `VoiceConfirmSheet` before commit. | Preserve across all 3 flows (`FP-14`); add `Carton` keywords, `>= 44×44dp` trigger, and `VoiceConfirmSheet`. |
| `src/offlineDraft.ts` (77) | Shared | Stores single offline booking draft in `expo-secure-store`. | **Violates `DEC-12`:** operational queue stored in `SecureStore` instead of transactional SQLite; single-draft only; no shop->order graph or 7-state lifecycle. | Migrate operational drafts, queues & caches to account-scoped **`expo-sqlite`** (`DEC-12`), keeping `expo-secure-store` strictly for credentials/tokens/Admin PIN. |
| `src/LocationLink.tsx` (47), `src/DiscardDraft.tsx` (40), `src/BookingPaused*.tsx` (8) | Shared | GPS map link (`FP-17`), draft discard prompt, booking kill-switch banner (`FP-21`). | English-only; `LocationLink` touch height `< 44dp`. | Enforce `>= 44dp` min touch height (`DEC-03`) and wire `src/i18n/`. |
| `src/api.ts` (2,259), `src/admin/adminApi.ts` (1,404), `src/lifecycleApi.ts` (228), `src/stockOrderApi.ts` | Shared Data | Typed Supabase RPC client wrappers aligned to live PostgreSQL RPCs. | Needs backward-compatible extensions per `RPC_CONTRACT_MAPPING.md` (zero duplicate RPCs; additive params/fields only; new RPCs gated on Staff DB review `OPEN-07`). | Extend strictly per `RPC_CONTRACT_MAPPING.md`. |
| `src/format.ts` (403), `src/orderSlip.ts` (94), `src/orderStats.ts` (186), `src/repeatOrder.ts` (81), `src/orderLocation.ts` (92), `src/locationPin.ts` (33), `src/tracking.ts` (465), `src/useTracking.ts` (100), `src/useRecords.ts` (30), `src/roster.ts` (3), `src/bookingFlag*.ts` (6) | Shared Logic | IST date/money/phone/status formatting, EN/GU WhatsApp slips (`FP-18`), repeat order (`FP-16`), background GPS (`FP-04`). | `orderSlip.ts` lacks Hindi (`hi`) & `DRAFT · NOT YET SYNCED` offline watermark (`DEC-12`); `format.ts` lacks `DEC-11` mixed-unit formatter (`1 DZ + 6 bx`). | Add `hi` & offline watermark to `orderSlip.ts`, add lossless `DEC-11` mixed-unit math to `format.ts`, centralize `DEC-08` status tokens. |

#### E2. Legacy / Orphaned Files Verified in `C:\pp\src\` (`FP-35` — Zero Active Imports)

| File (Lines) | Former Purpose | Verified Status | Proposed Action (`FP-35`) |
|---|---|---|---|
| `src/StockScreen.tsx` (396) | Pre-`0.1.20` distributor stock screen (`Set reorder level`, chip rows) | **0 imports** in `App.tsx` or `src/` | Remove dead code in cleanup phase after verifying zero imports (`tsc --noEmit`). |
| `src/PayoutsScreen.tsx` (111) | Pre-`0.1.21` admin payouts screen | **0 imports** | Remove dead code in cleanup phase. |
| `src/PeopleScreen.tsx` (97) | Pre-`0.1.21` admin people directory | **0 imports** | Remove dead code in cleanup phase. |
| `src/TeamLocationsScreen.tsx` (78) | Pre-`0.1.21` admin locations list | **0 imports** | Remove dead code in cleanup phase. |
| `src/ProfileScreen.tsx` (67) | Pre-`0.1.20` generic profile screen | **0 imports** | Remove dead code in cleanup phase. |
| `src/CheckIn.tsx` (89) | Legacy manual GPS check-in button | **0 active imports** | Remove dead code in cleanup phase. |

---

## Part 2: Exhaustive Codebase-Wide Rule Violation Audit (`C:\pp\src\`)

Every exact file and line range violating `AGENTS.md` & `DESIGN_DECISION_LOG.md` is catalogued below so zero occurrences are missed during shared-primitive rollout.

### 1. Filter Dropdown Rule Violations (B1 — Horizontal Pills, Duplicate `All`, Instant-Apply)
- `src/admin/AdminShopsScreen.tsx` **L139–150** *(duplicate `All` / `All` + 4 pills)* and **L499–510** *(horizontal city chips instead of dropdown)*
- `src/admin/AdminDistributorsScreen.tsx` **L152–167** *(6 horizontal chips)*
- `src/admin/AdminOrdersScreen.tsx` **L314–324** *(segment chips)*, **L352–357** *(4 audit toggle chips)*, **L359–373** *(7 horizontal status chips)*, **L457–463** *(instant-apply `FilterSheet`)*
- `src/AdminStockOrdersScreen.tsx` **L221–237** *(6 status chips)* and **L251–258** *(2 date-mode chips)*
- `src/admin/AdminStockScreen.tsx` **L246–258** *(horizontal location chips)*, **L815–828** *(5 nested distributor sub-tab chips)*, **L1156–1163** *(date-mode chips)*
- `src/admin/AdminCatalogScreen.tsx` **L144–149** *(3 active/archived/all chips)*
- `src/admin/AdminSettingsScreen.tsx` **L299–310** *(4 account role chips)*
- `src/admin/AdminTeamScreen.tsx` **L187–190** *(standalone `Show inactive` chip)*
- `src/DistributorOrdersScreen.tsx` **L250–260** *(horizontal status `filterChip` row)*
- `src/DistributorStockScreen.tsx` **L482–495** *(stock status chips)*, **L735–750** *(request status chips)*, **L841–866** *(modal chips)*
- `src/OrdersScreen.tsx` **L195–212** *(Active / Delivered scope chips)*
- `src/ShopsScreen.tsx` **L110–145** *(3 separate City + Area + Nearby controls instead of 1 `FilterButton`)*
- `src/FilterSheet.tsx` **L39–42** *(mutates live state immediately instead of local draft + deferred `Apply`)*
- `src/StockScreen.tsx` *(orphaned legacy `FP-35`)* **L199, L231–232, L247**

### 2. Calendar-Only Date Picker Rule Violations (B2 / `DEC-06` — `OrderDateBar` Preset Chips)
- `src/OrderDateBar.tsx` **L25–118** *(source component rendering 6–7 horizontal preset chips — `FP-34`)*
- **All 8 consumer screens:**
  1. `src/admin/AdminOrdersScreen.tsx` **L17, L326**
  2. `src/admin/AdminDistributorsScreen.tsx` **L12, L106**
  3. `src/admin/AdminTeamScreen.tsx` **L17, L156**
  4. `src/admin/AdminStockScreen.tsx` **L22, L1165**
  5. `src/AdminStockOrdersScreen.tsx` **L11, L261**
  6. `src/DistributorOrdersScreen.tsx` **L14, L219**
  7. `src/OrdersScreen.tsx` **L14, L214**
  8. `src/TodayScreen.tsx` **L11, L108**

### 3. Safe-Area Forms & Dialogs Violations (B8 — **35 `<Modal>` Instances Across 16 Files, ZERO Using `useSafeAreaInsets()`**)
- `src/admin/AdminDistributorsScreen.tsx` **L334** (`AddDistributorModal` — **top-clipped bug**), **L399** (`EditDistributorModal` — **top-clipped bug**), **L458** (Areas), **L510** (Salesmen), **L562** (Provision Login)
- `src/admin/AdminShopsScreen.tsx` **L257** (`ShopEditorModal` — **top-clipped bug**), **L586** (`AreaRenameModal`)
- `src/admin/AdminStockScreen.tsx` **L1257** (Distributor Reorder), **L1327** (Add/Edit Location), **L1422** (Company Stock Entry), **L1538** (Company Transfer), **L1652** (Company Stock Count), **L1725** (Company Reorder), **L1760** (Company History)
- `src/admin/AdminTeamScreen.tsx` **L325** (Add Salesman), **L405** (Edit Salesman), **L586** (Attendance Admin Edit), **L692** (Day Timeline), **L975** (Record/Edit Payout)
- `src/admin/AdminCatalogScreen.tsx` **L317** (Collection Editor), **L397** (Product Editor)
- `src/admin/AdminOrdersScreen.tsx` **L466** (Full-screen Order Detail Modal — zero top inset!)
- `src/admin/AdminSettingsScreen.tsx` **L415** (Create Admin), **L473** (Reset Password)
- `src/DistributorHomeScreen.tsx` **L411** (Order Detail Modal)
- `src/DistributorStockScreen.tsx` **L824** (Correct Stock / Reorder Modal)
- `src/DeliverOrderModal.tsx` **L219** (Deliver Lines), **L457** (Undo Delivery)
- `src/StockOrderDetailModal.tsx` **L44** (Stock Order Detail)
- `src/Dropdown.tsx` **L55** (Single Select), **L148** (Multi Select)
- `src/FilterSheet.tsx` **L23** (Filter Bottom Sheet)
- `src/DatePickerModal.tsx` **L32** (Calendar Dialog)
- `src/ConfirmSheet.tsx` **L45** (Confirm Dialog)
- `src/ui.tsx` **L126** (`InfoIcon` Popover — hardcoded top `24` instead of `insets.top + 8`)

### 4. Shared Product Catalogue, Canonical Quantity & Admin Stock Violations (`DEC-01`, `DEC-10`, `DEC-11`)
- `src/admin/AdminStockScreen.tsx` **L246–258, L815–888**: Merges `Company Stock` & `Contractor Stock` instead of 4 canonical segments (`DEC-01`); hides distributor rate editing in a separate sub-tab instead of inline `[Edit rate]` + `[⋯]` overflow (`DEC-10`).
- `src/ui.tsx` **L234–305** (`QuantityStepper`): Hardcodes `['dozen','box']`, lacks `Carton` / `quick_quantity` / mixed-unit lossless formatting (`DEC-11`), and uses `40dp` step width (`DEC-03`).
- `src/ProductBrowser.tsx` **L1–260**: Does not pass `carton_quantity` / `quick_quantity` / `allowed_units` (columns ALREADY EXIST on `public.products`, only omitted from `catalogue()` return columns); uses `Mix` (L117) instead of `Assorted box`.
- `src/DeliverOrderModal.tsx` **L285–330**: Uses custom line stepper instead of unified `QuantityStepper` (`DEC-11`).
- `C:\pp\assets`: No official PrayPure product imagery bundled yet (`OPEN-05` — never invent fake packaging).

### 5. Order Presentation, Pricing Approval & Stock Handover Gaps (`DEC-02`, `DEC-04`, `DEC-05`)
- **Retail Order Reference (`OPEN-02`):** `stock_orders.order_number` (`SO-YYYYMM-NNNN`) ALREADY EXISTS; only retail `orders` lacks a human-readable `order_number`.
- **5 separate bespoke Order Card / Detail implementations:** `AdminOrdersScreen.tsx` (L385–570), `DistributorOrdersScreen.tsx` (L270–410), `DistributorHomeScreen.tsx` (L290–440), `OrdersScreen.tsx` (L250–345), `TodayScreen.tsx` (L150–210).
- **Special-Rate Approval Gate (`DEC-04`):** `BookingScreen.tsx`, `EditOrderScreen.tsx`, `DeliverOrderModal.tsx`, and `AdminOrdersScreen.tsx` do not yet enforce Admin-only special-rate approval or block delivery on unapproved special rates.
- **Stock Handover & Zero-Negative-Stock (`DEC-02`, `DEC-05`):** `AdminStockScreen.tsx` / `AdminStockOrdersScreen.tsx` allow fulfilling without deducting from a verified warehouse location, and `DistributorStockScreen.tsx` lacks a `Confirm receipt` step for `In transit` dispatches.
- **Missing Shop -> Orders drill-down (`DEC-09`):** `AdminOrdersScreen.tsx` (L24–31) omits `shopId`/`retailerId`, and `AdminShopsScreen.tsx` (L156–180) omits `orders_total`, calendar range, and `ShopDetailSheet`.

### 6. Plain Business Terminology & Canonical CTA Violations (`DEC-08`)
- **`Set reorder` / `Reorder level`** (must be **`Low stock alert`**): `AdminStockScreen.tsx` (L615, L870, L1260, L1716, L1728), `StockScreen.tsx` (L304, L317), `DistributorStockScreen.tsx` (L629, L830+)
- **`Provisional`** (must be **`Pending approval`**): `AdminShopsScreen.tsx` (L141, L167, L278, L346), `AdminHomeScreen.tsx` (L316)
- **`SKU`** (must be **`Product`** / **`Fragrance`**): `AdminStockScreen.tsx` (L326, L1643, L1658), `AdminCatalogScreen.tsx` (L141, L196, L254, L372, L388, L401–402), `StockScreen.tsx` (L192)
- **`ATP`** (must be **`Available to sell`**): `AdminStockScreen.tsx` (L194, L336)
- **`Reconcile`** (must be **`Stock count`**): `AdminStockScreen.tsx` (L237, L1643)
- **`Override`** (must be **`Admin edit`**): `AdminTeamScreen.tsx` (L589)
- **`Void payout`** (must be **`Cancel payout`**): `AdminTeamScreen.tsx` (L1029, L1031)
- **`Mix ·` / `Mix`** (must be **`Assorted box`**): `ProductBrowser.tsx` (L117), `DeliverOrderModal.tsx` (L111), `TodayScreen.tsx` (L171), `OrdersScreen.tsx` (L302), `DistributorOrdersScreen.tsx` (L370), `DistributorHomeScreen.tsx` (L338), `AdminOrdersScreen.tsx` (L241, L542), `daySheet.ts` (L183)

### 7. Touch Target (`< 44dp`), Offline Storage & Multi-Language Gaps (`DEC-03`, `DEC-12`, `B10`)
- **Touch targets `< 44dp` (`DEC-03`):** `ui.tsx` `QuantityStepper` step buttons (`width: 40`, L328), `InfoIcon` (`22×22`, L340), `FilterSheet` close button (`36×36`, L65), `LocationLink` (`< 44dp` height), and inline mini buttons in `AdminShopsScreen`, `AdminStockScreen`, `AdminDistributorsScreen`, `HomeScreen`, `VisitScreen` (`28–36dp` height).
- **Offline operational storage (`DEC-12`):** `src/offlineDraft.ts` uses `expo-secure-store` instead of transactional `expo-sqlite` and lacks `DRAFT · NOT YET SYNCED` slip watermark.
- **Multi-language UI (`B10`):** `public.profiles.language` (`'en'|'gu'|'hi'`) ALREADY EXISTS and `VoiceOrderButton.tsx` supports `en-IN`/`gu-IN`/`hi-IN`, **but** zero `src/i18n/` UI dictionary exists and `src/orderSlip.ts` (L32) / `BookingScreen.tsx` / `AdminOrdersScreen.tsx` omit Hindi (`'hi'`).
