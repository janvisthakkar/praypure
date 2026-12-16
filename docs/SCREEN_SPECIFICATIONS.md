# PrayPure Connect — Complete Screen & Dialog Specifications

**Authoritative Ground Truth:** `DESIGN_DECISION_LOG.md`, `FEATURE_PRESERVATION_MATRIX.md`, `RPC_CONTRACT_MAPPING.md`, `AGENTS.md` (Sections A–D), `UI_UX_DESIGN_SYSTEM.md`  
**Coverage:** **47 complete specifications** (every screen, dialog, preserved `0.1.23` capability, offline SQLite workflow, push notification lifecycle, and all 17 Admin finance/procurement/manufacturing capabilities inside the existing 5 tabs) across **Shared/Auth (5)**, **Admin (22)**, **Salesman (11)**, and **Distributor (9)** — each with all **17 required fields**.

> **RPC & Schema Status Legend:**
> - **Canonical Existing / Extended RPCs:** Exact verified names from `RPC_CONTRACT_MAPPING.md` (e.g., `admin_dashboard_summary`, `admin_list_orders`, `admin_get_order_detail`, `deliver_order_lines`, `undo_order_delivery`, `book_field_order`, `place_stock_order`, `admin_stock_order_status`).
> - **`[Pending Staff DB Review]`:** Net-new RPCs/tables listed in `RPC_CONTRACT_MAPPING.md` Section 4 and `DESIGN_DECISION_LOG.md` DEC-15 (`OPEN-01`..`OPEN-07`).

---

## PART 1: SHARED & AUTHENTICATION SCREENS

### 1.1 Sign-In Screen (`SignInScreen`)
1. **Screen name and role:** Sign-In (`SignInScreen`) — Unauthenticated (Shared across Admin, Distributor, Salesman).
2. **Screen purpose:** Authenticate user securely with 10-digit mobile number (mapped to synthetic email via `private.phone_login_email`) or Admin email + password, allow pre-login language selection (`en`/`gu`/`hi`), and route to the authenticated role shell.
3. **Exact navigation entry point:** App cold launch when no valid Supabase session exists, or after Sign Out / session expiry / PIN recovery sign-out.
4. **Header content:** Centered PrayPure Connect logo mark, title `"PrayPure Connect"`, subtitle `"Field Sales & Stock"`, top-right compact language pill `[EN | ગુ | हि]` (`>= 44dp` height).
5. **Exact buttons and their positions:** Top-right Language toggle; Center form: `[Sign in]` full-width primary CTA (`48dp`); inline `[Show/Hide password]` toggle (`44×44dp` hit target) inside password field; quiet `[Forgot password? Contact Admin]` help link below CTA.
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** Single centered `ScrollView` inside `SafeAreaView` + `KeyboardAvoidingView` (`maxWidth: 420px` on desktop) containing Brand header, Login ID (`phone` or `email`), Password input, inline error banner (if any), and Primary CTA.
8. **Information shown in every list row/card:** Not a list screen.
9. **Tap and navigation behavior:** Successful sign-in queries `profiles` + `my_password_status()` + `my_display_name()` + `catalogue()`, registers `register_push_token` `[Pending Staff DB Review]` (for permitted devices), and routes to `ChangePasswordScreen` if `must_change_password = true`, else role root (`AdminHome`, `DistributorHome`, or `SalesmanHome`).
10. **Primary action:** `[Sign in]` (`colour.brand`, `48dp`, disabled with spinner while submitting).
11. **Secondary and destructive actions:** Language switcher (`en`/`gu`/`hi`, persisted locally in `expo-secure-store` lightweight prefs & synced post-login via `set_my_language` `[Pending Staff DB Review]`); password visibility toggle. No destructive actions.
12. **Validation and error behavior:** Empty login/password shows inline field hint (`"Enter your 10-digit mobile number or email"`); invalid credentials show plain error (`"Incorrect phone/email or password"`); inactive account shows `"Your account is inactive. Contact PrayPure Admin."`.
13. **Empty, loading and offline states:** Loading disables inputs and shows `"Signing in…"`; offline shows `OfflineBanner` (`"No internet connection. Connect to sign in."`).
14. **Role permissions:** Public unauthenticated entry; role resolved strictly from server `profiles.role` after Supabase Auth JWT validation (only `admin`, `distributor`, `salesman` active).
15. **Required backend data and RPC:** Supabase `auth.signInWithPassword`, `profiles` (`SELECT` via RLS), `my_password_status()`, `my_display_name()`.
16. **Mobile and desktop behavior where applicable:** Full-screen parchment canvas (`#faf5e9`) on mobile; centered elevated card (`#fffcf6`, `maxWidth: 420px`) on desktop (`>= 900px`).
17. **Acceptance criteria:** Renders cleanly at `360×640` with software keyboard open without hiding `[Sign in]`; zero raw Supabase error codes or internal `@phone.praypure.local` emails shown; all controls `>= 44×44dp`.

### 1.2 Role Shell, Navigation Frame & Session/Push Bootstrap (`AppShell`)
1. **Screen name and role:** Authenticated Shell (`AppShell`) — Admin, Distributor, Salesman.
2. **Screen purpose:** Provide consistent safe-area container, persistent `BottomNav` (mobile) or `DesktopNav` (desktop `>= 900px`), global `OfflineBanner`, SQLite offline queue auto-sync worker (`expo-sqlite`), Admin idle lock watcher, push notification deep-link router, and active `I18nProvider` context.
3. **Exact navigation entry point:** Post-authentication root wrapper (after `ChangePasswordScreen` & `AdminLockScreen` gates pass).
4. **Header content:** Delegated per active screen (`AppHeader`, respecting `insets.top`).
5. **Exact buttons and their positions:** Bottom tab bar (mobile `< 900px`, every tab `>= 64×56dp`) or left vertical sidebar rail (desktop `>= 900px`): Admin (`Home`, `Stock`, `Orders`, `Network`, `Manage`), Distributor (`Home`, `Orders`, `Stock`, `Profile`), Salesman (`Home`, `Shops`, `Orders`, `Products`, `More`).
6. **Search, filter and calendar behavior:** Preserves per-tab filter/date state while switching tabs; when drilling down (`Home -> Entity Detail -> Order History`), preserves active date range and entity scope via clearable header scope pill (DEC-09).
7. **Main content structure:** Top `OfflineBanner` (when disconnected) -> Active Screen Viewport -> `BottomNav` (mobile) or Sidebar + Content Grid (desktop).
8. **Information shown in every list row/card:** Navigation tab icon (`22dp`), localized label (`11sp`), optional pending badge count (`<= 99+`).
9. **Tap and navigation behavior:** Tapping inactive tab switches immediately; tapping active tab scrolls to top or resets drill-down. Tapping an incoming push notification routes to the authorized `OrderDetailSheet` only after verifying active session + account/distributor ownership (DEC-13). Android hardware back returns from sub-screen/sheet before prompting exit on root.
10. **Primary action:** Tab switching (`>= 64×56dp` touch target).
11. **Secondary and destructive actions:** Desktop sidebar includes Language switcher & `[Sign out]` (`ConfirmDialog`: warns if account-scoped SQLite offline queue > 0, calls `unregister_push_token` `[Pending Staff DB Review]`, clears active session without leaking SQLite data across accounts).
12. **Validation and error behavior:** Session expiry (401/revoked JWT via `admin_revoke_user_sessions`) returns cleanly to `SignInScreen` with `"Session expired. Please sign in again."` while preserving any account-scoped SQLite `offline_queue` keyed by `account_user_id` (DEC-12).
13. **Empty, loading and offline states:** Initial bootstrap shows PrayPure splash spinner; offline shows persistent amber `OfflineBanner` and keeps Salesman cached catalogue/shops active from `expo-sqlite`.
14. **Role permissions:** Renders ONLY the authenticated user's role shell; cross-role tabs are never mounted.
15. **Required backend data and RPC:** `profiles` (`SELECT`), `catalogue()`, `register_push_token` / `unregister_push_token` `[Pending Staff DB Review]`, local `expo-sqlite` operational store & `expo-secure-store` auth/PIN store.
16. **Mobile and desktop behavior where applicable:** `< 900px`: `BottomNav`; `900–1099px`: `72px` compact rail; `>= 1100px`: `228px` expanded sidebar.
17. **Acceptance criteria:** Zero overlap with Android status bar, gesture bar, or soft keyboard; exact tab counts (5 / 4 / 5); account switch isolates SQLite rows by `account_user_id` and revokes prior push token (DEC-12, DEC-13).

### 1.3 Unified Itemized Order Detail Sheet (`OrderDetailSheet`)
1. **Screen name and role:** Itemized Order Detail (`OrderDetailSheet`) — Shared across Admin, Distributor, Salesman (Retail Orders & Stock Orders).
2. **Screen purpose:** Present numbered order lines, pricing taxonomy (standard vs special rate vs free/scheme), delivery progress, delivery batches, special-rate approval status, audit timeline, GPS/phone actions, WhatsApp slip sharing, and role-permitted lifecycle actions.
3. **Exact navigation entry point:** Tapping any `OrderCard` across `AdminOrdersScreen`, `AdminStockOrdersScreen`, `DistributorOrdersScreen`, `OrdersScreen`, `ShopDetailSheet`, `DistributorDetailSheet`, `SalesmanDetailSheet`, or tapping a deep-linked push notification (DEC-13).
4. **Header content:** Shop Name (or Distributor Name for stock orders), Order Reference (`PP-202612-0042` `[Pending Staff DB Review — OPEN-02]` / `SO-202612-0012`), `StatusBadge`, `order_revision` badge (when `> 1`), and `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Header: `[✕]`; Meta card: inline `[Call]` (`tel:`), `[Maps]`, `[Pin delivery GPS]` (`pin_order_shop`, `>= 44dp`); Batch cards: `[Undo delivery]` / `[Undo dispatch]` (`>= 44dp`); Special-rate banner (Admin only): `[Approve / Reject rate]`; Sticky footer: Primary CTA right (`[Deliver]` / `[Dispatch]` / `[Confirm receipt]` / `[Repeat order]`), secondary actions left/overflow (`[Accept]`, `[Edit / Adjust]`, `[Reopen to Placed]`, `[Decline / Cancel]`, `[Record return]`, `[Share WhatsApp]`).
6. **Search, filter and calendar behavior:** None (single record view).
7. **Main content structure:** Built on safe-area `AppSheet` (`min 24dp` top clearance) -> (a) Order Meta Card (IST date/time, Distributor, Salesman, Area, Seller type `Distributor` vs `Direct Company`, Notes, Status Reason, `"Placed by Admin"` pill if applicable), (b) Special-Rate Approval Banner (when any line has `special_rate` — shows `Pending Admin approval` / `Approved` / `Rejected` for `order_revision`, explicitly blocking delivery if unapproved per DEC-04), (c) Numbered `ITEMS` Card with Totals footer (`Subtotal`, `Discount`, bold `GRAND TOTAL`, `Delivered ₹X · Remaining ₹Y`), (d) `Delivery Batches` / `Dispatches & Receipts` section, (e) Collapsible `Order History` (`order_status_history` + `order_line_changes`).
8. **Information shown in every list row/card:** Per numbered item (`1.`, `2.`, …): Collection + Fragrance (or `Assorted box · Collection`), Quantity + Mixed-Unit Display (`18 bx (1 DZ + 6 bx)` per DEC-11), Rate & Classification (`Retailer rate ₹120/bx`, `Requested special rate ₹110/bx`, `Approved effective ₹110/bx`, or explicit `Free — Approved scheme` / `Free quantity` / `Authorized exception` per DEC-04), Line Total (`₹2,880`), and per-line `Delivered X / Y bx` bar when partially delivered.
9. **Tap and navigation behavior:** `[Call]` launches dialer; `[Maps]` opens delivery/shop GPS; `[Pin delivery GPS]` updates order pin via `pin_order_shop`; `[Deliver]` opens `DeliverOrderSheet` (blocked if unapproved special rate exists); `[Edit / Adjust]` opens `EditOrderScreen`; `[Reopen to Placed]` opens `ConfirmDialog` calling `change_order_status(p_order, 'reopen', p_reason)` (`FP-12`); `[Undo delivery]` calls `undo_order_delivery` (`ConfirmDialog` + reason); `[Share WhatsApp]` opens `WhatsAppSlipSheet` (`EN | ગુ | हि`, `FP-18`).
10. **Primary action:** Role- & status-dependent single primary CTA (`[Deliver]` for accepted/open retail order when rates approved; `[Dispatch]` for open stock order; `[Confirm receipt]` for in-transit stock dispatch; `[Repeat order]` for Salesman).
11. **Secondary and destructive actions:** `[Accept]` (`change_order_status('accept')` — strictly operational, NEVER approves special rate per DEC-04), `[Edit / Adjust]` (`edit_order` / `amend_order` / `adjust_order`), `[Reopen to Placed]` (`FP-12`), `[Share WhatsApp]`; Destructive: `[Decline]`, `[Cancel order]` (`change_order_status`), `[Undo delivery]` (`undo_order_delivery`), `[Undo dispatch]` (`admin_stock_order_status`) — all require mandatory reason `>= 3` chars.
12. **Validation and error behavior:** Server concurrency or approval-gate errors (`"Special rate requires Admin approval before delivery"`, `"Order was already updated"`) display plain banner and auto-refresh detail payload.
13. **Empty, loading and offline states:** Spinner while fetching full lines/batches; offline displays cached SQLite detail/draft (marked `DRAFT · NOT YET SYNCED` if local) and disables mutation CTAs.
14. **Role permissions:** Admin (view all, approve special rates, accept/deliver/dispatch/edit/reopen/cancel/undo); Distributor (own assigned retail orders & own stock orders: operational accept/adjust/decline/reopen/deliver/confirm receipt — NEVER approves Salesman special rates); Salesman (own booked orders, repeat, edit only while `pending`).
15. **Required backend data and RPC:** `admin_get_order_detail` (Admin), `order_inbox` / `list_my_orders` + `order_deliveries_for_order` (Distributor/Salesman), `admin_stock_orders` / `my_stock_orders`, `change_order_status`, `edit_order`, `amend_order`, `adjust_order`, `deliver_order_lines`, `undo_order_delivery`, `pin_order_shop`, `admin_decide_price_approval` `[Pending Staff DB Review]`, `distributor_confirm_stock_receipt` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Bottom `AppSheet` (`maxHeight: H - insets.top - 24`) on mobile; `560px` centered modal or right slide-over drawer on desktop.
17. **Acceptance criteria:** Every item numbered; subtotal/discount/grand total match line sum; delivered + remaining equals grand total; Distributor `[Accept]` leaves pending special rates locked until Admin approves (`DEC-04`); `[Reopen to Placed]` works on declined/cancelled orders (`FP-12`); WhatsApp slip works in EN, GU, HI.

### 1.4 Forced & Voluntary Password Change Screen (`ChangePasswordScreen` — `FP-01`)
1. **Screen name and role:** Password Change (`ChangePasswordScreen`) — Shared (Admin, Distributor, Salesman).
2. **Screen purpose:** Enforce mandatory password replacement when `profiles.must_change_password = true` (or weak `Name@1234` default detected) before granting app access, and allow voluntary password updates from Profile/Manage/More.
3. **Exact navigation entry point:** Post-login mandatory gate when `my_password_status().must_change_password = true`, OR `AdminManage -> Account / Settings -> Change password`, `DistributorProfile -> Change password`, `SalesmanMore -> Change password`.
4. **Header content:** Title `"Set new password"` (forced) or `"Change password"` (voluntary), optional `←` Back (hidden when forced), `✕` omitted when forced.
5. **Exact buttons and their positions:** Per-field `[Show/Hide]` toggles (`44×44dp`); Sticky/form footer: `[Cancel]` (hidden when forced) + **`[Update password]`** (`48dp`); `[Sign out]` quiet link on forced screen.
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** `SafeAreaView` + `KeyboardAvoidingView` + `ScrollView` (or `AppSheet` when voluntary): Warning banner when forced (`"For account security, choose a new password before continuing."`), Current Password input, New Password input (`>= 8` chars), Confirm New Password input, inline password rules checklist.
8. **Information shown in every list row/card:** Not a list screen; displays inline rule validation (`Minimum 8 characters`, `Not the default Name@1234 password`, `Matches confirmation`).
9. **Tap and navigation behavior:** Submitting calls `supabase.auth.updateUser({ password })` then `mark_password_changed()`; on success, forced flow unlocks role root immediately and voluntary flow returns with toast.
10. **Primary action:** `[Update password]` (`48dp`).
11. **Secondary and destructive actions:** `[Sign out]` (forced mode only, via `ConfirmDialog`).
12. **Validation and error behavior:** Blocks weak default (`Name@1234`), `< 8` chars, mismatch, or identical current password with inline `colour.error` hints; wrong current password shows `"Current password is incorrect"`.
13. **Empty, loading and offline states:** Spinner on `[Update password]`; offline disables submit with `OfflineBanner`.
14. **Role permissions:** Authenticated user updating own password only (`auth.uid()`).
15. **Required backend data and RPC:** `my_password_status()`, `supabase.auth.updateUser`, `mark_password_changed()`.
16. **Mobile and desktop behavior where applicable:** Fits `360×640` with software keyboard open without clipping button; centered `440px` card on desktop.
17. **Acceptance criteria:** User with `must_change_password = true` cannot bypass gate via hardware Back; weak `Name@1234` rejected; `mark_password_changed()` clears flag cleanly; localized in `en`/`gu`/`hi`.

### 1.5 Admin Idle PIN Lock & Recovery Screen (`AdminLockScreen` — `FP-02`)
1. **Screen name and role:** Admin PIN Lock & Recovery (`AdminLockScreen`) — Admin only.
2. **Screen purpose:** Protect unattended Admin consoles after 10 minutes of background idle (`useAdminIdleLock`), allow PIN creation/change, and provide safe recovery via full re-authentication.
3. **Exact navigation entry point:** Automatically displayed on Admin launch/resume after 10-minute background idle when PIN configured, OR opened from `AdminManage -> Settings -> Admin PIN Lock`.
4. **Header content:** Lock icon, Title `"Admin PIN Lock"` / `"Enter 4-digit PIN"` / `"Set 4-digit PIN"`, Admin display name subtitle.
5. **Exact buttons and their positions:** 3×4 tactile numeric PIN pad (`>= 56×56dp` keys, `0–9` + `Backspace`), `[Forgot PIN? Sign out & re-login]` (`>= 44dp` height) below keypad; in PIN settings mode: `[Change PIN]` / `[Disable PIN]`.
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** `SafeAreaView` centered layout: 4 PIN dot indicators, helper/error message line, numeric keypad, and recovery action.
8. **Information shown in every list row/card:** Not a list screen.
9. **Tap and navigation behavior:** Entering 4th digit verifies SHA/hash against `expo-secure-store` key `pp.admin_pin.<uid>` (strictly kept in SecureStore, NEVER SQLite per DEC-12); valid PIN unlocks Admin shell; `[Forgot PIN? Sign out & re-login]` clears local PIN lock state and signs out to `SignInScreen`.
10. **Primary action:** PIN entry / `[Save PIN]` (`48dp`).
11. **Secondary and destructive actions:** `[Forgot PIN? Sign out & re-login]` (`ConfirmDialog`), `[Disable PIN]` (requires current PIN verification).
12. **Validation and error behavior:** Wrong PIN clears dots, triggers gentle shake/error `"Incorrect PIN. Try again or sign out to re-login."` without permanently bricking the device.
13. **Empty, loading and offline states:** Works 100% offline using device-local `expo-secure-store`.
14. **Role permissions:** Admin role only.
15. **Required backend data and RPC:** Device-local `expo-secure-store` + `expo-crypto` (`pp.admin_pin.<uid>`); `supabase.auth.signOut` on recovery.
16. **Mobile and desktop behavior where applicable:** Centered `340px` keypad layout on mobile & desktop (`360×640` safe without scroll).
17. **Acceptance criteria:** Locks Admin after 10-minute background idle; PIN stored exclusively in `expo-secure-store`; recovery signs out cleanly; every key `>= 56dp`.

---

## PART 2: ADMIN SCREENS, SUBMODULES & DIALOGS

### 2.1 Admin Home (`AdminHomeScreen`)
1. **Screen name and role:** Admin Home (`AdminHomeScreen`) — Admin (Tab 1 of 5).
2. **Screen purpose:** Daily executive pulse strictly separating **Primary Sales**, **Secondary Sales**, **Direct Company Sales**, **Salesman Booking**, **Collections**, and **Outstanding Credit**, plus Company Stock Valuation, Alerts, and Salesman Leaderboard (DEC-09).
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Home` (default landing screen for Admin).
4. **Header content:** Title `"PrayPure Connect"`, Subtitle `"Admin overview"`, right-aligned `CalendarDateButton` (`📅 3 Dec 2026 ▾`, `>= 44dp` height) + Refresh `[↻]` (`44×44dp`).
5. **Exact buttons and their positions:** Header: `[Calendar ▾]`, `[↻]`; Date basis toggle (`Booked date` | `Delivery date`, `>= 44dp` height); `[Filter ▾]` (`Distributor` scope, `>= 44dp`); Floating `(i)` info icon (`44×44dp` hitSlop) per KPI section; Stock Value `[Breakdown ▾]`; Quick actions strip: `[Order for distributor]`, `[+ Add shop]`, `[+ Add distributor]`.
6. **Search, filter and calendar behavior:** Single `CalendarDateButton` (Single day or Date range, IST `Asia/Kolkata`, future dates disabled per DEC-06, zero preset chips) + `FilterButton` (Distributor multi-select) + Date-Basis toggle (`Booked date` vs `Delivery date` per DEC-09). No search bar.
7. **Main content structure:** Pull-to-refresh `ScrollView`:
   - (1) **Action Alerts Card:** Pending special-rate approvals, Pending stock orders, Pending shop approvals, Low stock alerts.
   - (2) **Primary Sales Card** (`Company-to-Distributor Stock Sales`): Ordered / Dispatched & Confirmed / Pending.
   - (3) **Secondary Sales Card** (`Distributor-to-Retailer Sales`): Booked / Delivered / Pending (`Booked = Delivered + Pending` via `private.retail_order_metrics`), clearly separate from **Direct Company Sales** (when any direct company-to-retailer orders exist) and **Salesman Booking** activity total.
   - (4) **Collections & Outstanding Credit Card** (`Manage -> Finance & Credit` `[Pending Staff DB Review]`): Actual Collections Received vs Total Outstanding Receivables (Distributor Primary + Direct Retail), never blended with sales revenue.
   - (5) **Company Stock Valuation Card:** Total valuation (`MRP` / `Cost` basis toggle) + `[Breakdown ▾]` separating `Company Stock` warehouses vs `Contractor Stock`.
   - (6) **Salesman Leaderboard:** Top performers in active range (`Booked`, `Delivered`, `Orders`).
   - *Mandatory KPI Disclosure (DEC-09):* Every monetary card displays inline or via `(i)` popover: **(a) Date Range**, **(b) Business Scope**, **(c) Metric Definition**, and **(d) Drill-Down Target**.
8. **Information shown in every list row/card:** Alert row: Icon + plain label + count badge + `▸`; Leaderboard row: Rank, Salesman name, Order count, Delivered `₹`, Booked `₹`.
9. **Tap and navigation behavior:** Tapping any KPI or Alert switches directly to the target tab/submodule **preserving active Date Range and Distributor Scope** with a clearable header scope pill (e.g., `Pending special rates` -> `Orders` filtered to `Approval pending`; `Pending shop approvals` -> `Network -> Shops` filtered to `Pending approval`; `Collections / Outstanding` -> `Manage -> Finance & Credit`). Tapping a salesman row opens `SalesmanDetailSheet`.
10. **Primary action:** Tap-through from any Alert or KPI card.
11. **Secondary and destructive actions:** `(i)` floating 10s popover (never shifts layout); Refresh; Quick-add buttons. No destructive actions.
12. **Validation and error behavior:** Partial RPC failure isolates to affected card with `[Try again]` without blanking working cards.
13. **Empty, loading and offline states:** Skeleton KPI cards on first load; zero-sales day shows `₹0` cleanly; offline shows `OfflineBanner` + last cached view.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_dashboard_summary(p_distributor, p_from, p_to, p_date_basis)` (extended), `admin_company_stock_overview`, `private.company_stock_valuation()`, `list_receivables_ledger` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** 2-column KPI pairs on `360–412dp` mobile; 3-column executive grid + side-by-side Alerts & Leaderboard on desktop (`>= 1024px`).
17. **Acceptance criteria:** **NEVER sums Primary Sales + Secondary Sales as total revenue**; separates Booked-Date vs Delivery-Date; every monetary card discloses Date Range, Business Scope, Metric Definition, and Drill-Down Target; zero `40dp` touch targets; zero preset date chips.

### 2.2 Admin Stock Hub — `Company Stock` & `Contractor Stock` (`AdminStockScreen`)
1. **Screen name and role:** Admin Stock Hub (`AdminStockScreen`) — Admin (Tab 2 of 5).
2. **Screen purpose:** Unified stock workspace with **EXACTLY 4 top-level segments** per DEC-01: **`Company Stock`** | **`Contractor Stock`** | **`Distributor Stock`** | **`Stock Orders`**. Manages company warehouse inventory, contractor-held company inventory (`stock_locations.kind = 'contractor'`), warehouse/contractor location setup (`FP-05`), and routes to Distributor Stock (Spec 2.4) & Stock Orders (Spec 2.5).
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Stock`.
4. **Header content:** Title `"Stock"`, right-aligned Primary CTA (`[+ Record stock]` on `Company Stock`, `[+ Issue / Receive]` on `Contractor Stock`, `[Order for distributor]` on `Distributor Stock` / `Stock Orders`).
5. **Exact buttons and their positions:** Top 4-way segmented bar (`Company Stock` | `Contractor Stock` | `Distributor Stock` | `Stock Orders`, every segment `>= 44dp` tall); Utility row: `SearchField` + `[Filter ▾]` (`>= 44dp`) + `[History]` (`44×44dp`); Header action bar on `Company Stock`: `[Bulk correction]`, `[Transfer]`, `[Stock count]`, `[Locations]` (`FP-05`); On `Contractor Stock`: `[Issue materials]`, `[Production receipt]`, `[Transfer]`, `[Locations]`.
6. **Search, filter and calendar behavior:** `SearchField` filters collections/fragrances instantaneously; `[Filter ▾]` (`MultiFilterSheet`) filters by Stock Location, Collection, and `Low stock only` with deferred `[Apply]`; History drawer uses `CalendarDateButton` (future dates disabled).
7. **Main content structure:** Summary strip (`Total boxes · Stock value · Low stock count`) -> Expandable grouped **`ProductBrowser`** (`product_collections` ordered by `sort_order`). In `Contractor Stock`, displays Contractor Location summary cards (`stock_locations` where `kind = 'contractor'`, `arrangement`), Raw Material & Packaging balances held by contractor, and Finished Goods held by contractor (Spec 2.2b).
8. **Information shown in every list row/card:** Collection header: Name, total boxes, low-stock count badge, `▸/▾`. Fragrance row: Name, MRP & trade rate, on-hand quantity (`240 bx = 20 DZ`), low-stock badge, `[Correct stock]` / `[Low stock alert]` (`>= 44dp`).
9. **Tap and navigation behavior:** Tapping collection expands/collapses fragrances; tapping `[Bulk correction]` / `[Transfer]` / `[Stock count]` / `[Locations]` opens dedicated safe-area `AppSheet` (Spec 2.3); tapping `[History]` opens `admin_company_stock_history` (`FP-19`).
10. **Primary action:** `[+ Record stock]` (Company Stock) / `[+ Issue / Receive]` (Contractor Stock).
11. **Secondary and destructive actions:** `[Stock count]`, `[Transfer]`, `[Locations]`, `[History]`, `[Low stock alert]` (`admin_set_company_reorder_level`).
12. **Validation and error behavior:** Strict zero-negative-stock validation (`DEC-02`): outbound transfer, removal, or wastage cannot exceed `available_boxes` (`FOR UPDATE` check in SQL); transfer requires `source != destination`.
13. **Empty, loading and offline states:** Loading spinner; zero-match search shows `[Clear search]`; offline disables write actions with `OfflineBanner`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_company_stock_overview`, `admin_list_stock_locations`, `admin_upsert_stock_location`, `admin_company_stock_history`, `admin_set_company_reorder_level`.
16. **Mobile and desktop behavior where applicable:** Scrollable/wrap-safe 4-segment bar (`>= 44dp` height per segment) on `360dp`; 2-column collection accordion with sticky side summary on desktop (`>= 1024px`).
17. **Acceptance criteria:** **Exactly 4 segment titles** (`Company Stock`, `Contractor Stock`, `Distributor Stock`, `Stock Orders`); shared grouped `ProductBrowser`; **zero negative-stock exceptions**; warehouse & contractor location creation/editing preserved (`FP-05`); all targets `>= 44dp`.

### 2.2b Admin Contractor-Held Inventory & Contract Manufacturing Orders (`AdminContractorManufacturingModule`)
1. **Screen name and role:** Contractor Inventory & Contract Manufacturing Orders — Admin (`Stock -> Contractor Stock` submodule, Finding #10 #11 & #17).
2. **Screen purpose:** Track company-owned raw materials, packaging materials, and finished goods physically held at contractor locations (`stock_locations.kind = 'contractor'`, separated from `Company Stock`), and manage contract manufacturing orders (`job_work` / `packing` arrangements linked to `suppliers`).
3. **Exact navigation entry point:** `Stock -> Contractor Stock` segment.
4. **Header content:** Inherits `AdminStockScreen` header (`"Stock"` + `[+ Issue / Receive]`).
5. **Exact buttons and their positions:** Sub-view toggle inside `Contractor Stock` (`Held Inventory` | `Manufacturing Orders`, `>= 44dp`); Contractor selector dropdown (`>= 44dp`); Action buttons (`[Issue raw/packaging]`, `[Record production receipt]`, `[Transfer to Company Stock]`, `[+ New manufacturing order]`).
6. **Search, filter and calendar behavior:** `SearchField` + `[Filter ▾]` (Contractor, Arrangement `job_work` / `packing` / `finished`, Order Status `Planned / In progress / Completed / Cancelled`) + `CalendarDateButton` on Manufacturing Orders & movement history (future dates blocked on past receipts; enabled on planned target dates per DEC-06).
7. **Main content structure:**
   - **Held Inventory:** Summary cards per Contractor (`Raw materials`, `Packaging units`, `Finished boxes held`) -> Grouped `ProductBrowser` for contractor-held finished goods + dedicated `Raw Materials & Packaging` section showing balances held at that contractor.
   - **Manufacturing Orders:** List of contract manufacturing orders showing linked Contractor/Supplier, Target Fragrance(s) & Quantity, Issued Raw & Packaging Materials, Produced Quantity vs Remaining, and Batch Unit Cost.
8. **Information shown in every list row/card:** Manufacturing Order row: Order Ref (`CMO-YYYYMM-NNNN`), Contractor name (`arrangement`), Target Collection/Fragrance, Ordered vs Received boxes, Total Batch Cost & Unit Cost (`₹/bx`), StatusBadge. Held Inventory row: Item/Fragrance name, On-hand qty (`bx` or raw/packaging unit), Valuation `₹`.
9. **Tap and navigation behavior:** Tapping a Manufacturing Order opens `ManufacturingOrderDetailSheet` (`AppSheet`) showing issued raw/packaging lines, production receipt batches, yield/wastage variance, and `[Record production receipt]` / `[Issue materials]`; tapping `[Transfer to Company Stock]` opens `CompanyStockActionSheets` pre-filled with contractor source location.
10. **Primary action:** `[Record production receipt]` / `[+ New manufacturing order]`.
11. **Secondary and destructive actions:** `[Issue materials]`, `[Transfer to Company Stock]`, `[Cancel manufacturing order]` (`ConfirmDialog` requiring reason, blocked if unreversed issuances/receipts exist).
12. **Validation and error behavior:** Strict zero-negative-stock enforcement (`DEC-02`) on raw material issuance, packaging issuance, and finished-goods transfer from contractor back to `Company Stock`.
13. **Empty, loading and offline states:** `"No contractor locations configured · [+ Add contractor location]"`; offline read-only.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_company_stock_overview`, `admin_list_stock_locations`, `admin_upsert_stock_location`, `admin_transfer_company_stock`, `admin_record_manufacturing_issue` & `admin_record_production_batch` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Stacked contractor cards + accordion on mobile; split master-detail on desktop (`>= 1024px`).
17. **Acceptance criteria:** Contractor-held company inventory (#17) is strictly separated from `Company Stock`; contract manufacturing orders (#11) link cleanly to `suppliers` & `stock_locations`; zero negative stock allowed.

### 2.3 Company & Contractor Stock Action Dialogs (`CompanyStockActionSheets` — `FP-05`, `FP-14`, `FP-15`)
1. **Screen name and role:** Company & Contractor Stock Operation Sheets — Admin (`Stock -> Company Stock` / `Contractor Stock`).
2. **Screen purpose:** Execute (a) Warehouse / Contractor Location add/edit (`FP-05`), (b) Bulk Company Stock Corrections (`FP-15` — production inward, wastage, damage, sample, manual correction), (c) Inter-Location Transfers, (d) Physical Stock Count (`FP-15`), and (e) Spec 2.3b Raw/Packaging Issuance & Production Batch Receipts (Finding #10 #12–#15).
3. **Exact navigation entry point:** `[Locations]`, `[Bulk correction]`, `[Transfer]`, `[Stock count]`, `[Issue materials]`, `[Production receipt]` buttons on `AdminStockScreen`.
4. **Header content:** Operation title (`"Bulk stock correction"` / `"Transfer stock"` / `"Stock count"` / `"Add / edit location"` / `"Issue raw & packaging"` / `"Record production receipt"`), location subtitle, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Sticky footer: `[Cancel]` (left) + Primary CTA right (`[Save batch]` / `[Confirm transfer]` / `[Save stock count]` / `[Save location]` / `[Confirm issuance]` / `[Save production batch]`); Top helper: `[🎤 Voice]` (`VoiceOrderConfirmSheet` `FP-14`) on finished-goods batch sheets.
6. **Search, filter and calendar behavior:** Inline `SearchField` inside `ProductBrowser`; IST date selector (future dates blocked per DEC-06).
7. **Main content structure:** Safe-area `AppSheet` (`min 24dp` top clearance, `KeyboardAvoidingView`):
   - **Location Editor (`FP-05`):** `Name*`, `Kind*` (`Company warehouse` | `Contractor`), `Arrangement` (`job_work` | `finished` | `packing`), `Contact person`, `Phone`, `City`, `Address`, `GSTIN` (optional), `Notes`, `Active` toggle.
   - **Bulk Stock Correction / Transfer / Stock Count:** Location dropdown(s) -> Grouped **`ProductBrowser`** with **`QuantityStepper`** (`Box` / `DZ` / `Carton`, canonical integer boxes per DEC-11) -> Live total / variance preview (`+4 bx` / `-2 bx`) -> Mandatory `Reason` / `Note`.
   - **Raw Material & Packaging Issuance (#12, #13):** Source Company Warehouse -> Target Contractor -> Material/Packaging rows (Material/Box/Label/Pouch name, current stock, issue qty, unit) -> Note -> `[Confirm issuance]`.
   - **Production Receipt & Batch Quantity/Cost (#14, #15):** Linked Manufacturing Order (optional) -> Destination Warehouse/Contractor -> Batch Reference (`BATCH-YYYYMMDD-NN`) -> Produced Fragrance(s) (`QuantityStepper`) -> Batch Cost Breakdown (Material cost + Job-work/Conversion charge + Packaging cost = Total Batch Cost & computed `Unit Cost ₹/bx`) -> Consumed Raw/Packaging reconciliation -> `[Save production batch]`.
8. **Information shown in every list row/card:** Fragrance/material name, current on-hand balance, `QuantityStepper` (`DEC-11`), and (for Stock Count) live variance or (for Production Receipt) batch quantity & computed `₹/bx` cost.
9. **Tap and navigation behavior:** Expand collection -> enter quantities via `−`/`+`/typing/voice -> tap Primary CTA -> atomic `FOR UPDATE` SQL commit -> toast + refreshed balances.
10. **Primary action:** `[Save batch]` / `[Confirm transfer]` / `[Save stock count]` / `[Save location]` / `[Confirm issuance]` / `[Save production batch]`.
11. **Secondary and destructive actions:** `[🎤 Voice]` (`FP-14`), `[Cancel]` (prompts discard confirmation if dirty). No delete actions.
12. **Validation and error behavior:** **Zero negative-stock exception (`DEC-02`):** any removal, wastage, damage, transfer, or issuance exceeding `available_boxes` is blocked atomically with `"Only X boxes available in <Location>"`. Stock Count creating negative or below-zero physical count is rejected (`count >= 0`). `source_location != destination_location` enforced. Production batch cost & quantity must be `> 0`.
13. **Empty, loading and offline states:** Submit button shows spinner & prevents double-tap; offline blocks submit with `OfflineBanner`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_upsert_stock_location`, `admin_record_company_stock_batch`, `admin_transfer_company_stock`, `admin_reconcile_company_stock`, `admin_record_manufacturing_issue` & `admin_record_production_batch` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Bottom `AppSheet` on mobile with `KeyboardAvoidingView`; centered `600px` modal on desktop.
17. **Acceptance criteria:** Zero negative stock permitted anywhere (`DEC-02`); all finished-goods workflows use grouped `ProductBrowser` + canonical integer-box `QuantityStepper` (`DEC-11`); Raw/Packaging issuance (#12–#13) and Production Receipt with Batch Qty & Cost (#14–#15) fully specified; location editor (`FP-05`) & bulk corrections (`FP-15`) preserved.

### 2.4 Admin Distributor Stock, Simplified Row & Direct Inline Rate Editor (`DistributorStockPanel` + `DistributorRateSheet`)
1. **Screen name and role:** Distributor Stock & Inline Rate Editor — Admin (`Stock -> Distributor Stock` & `DistributorDetailSheet -> Stock & Rates`, DEC-10).
2. **Screen purpose:** Inspect any distributor's grouped inventory via a clean, uncluttered 5-element fragrance row, edit distributor-specific rates (e.g., *Chandanwood*) directly inline preserving Distributor + Product context, access row-level `⋯` overflow actions, and launch header-level Bulk Stock Correction (`FP-15`) or Stock Count.
3. **Exact navigation entry point:** `Stock -> Distributor Stock` segment, or `Network -> Distributors -> [Distributor] -> Stock & Rates`.
4. **Header content:** Searchable Distributor selector dropdown (`Kailas Enterprise ▾`, `>= 44dp`) + `[Order for distributor]` CTA (`48dp`). Inside `DistributorRateSheet`: `"Chandanwood · Aura"`, subtitle `"Kailas Enterprise"`, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Top utility bar: `[Select distributor ▾]`, `[Order for distributor]`, `[Bulk stock correction]` (`FP-15`), `[Stock count]`; Utility row: `SearchField` + `[Filter ▾]` (`Low stock only`, `Custom rate only`, `Collection`); **On each expanded fragrance row (DEC-10 strictly):** ONLY `[Edit rate]` (`>= 44dp` height) and `[⋯]` (`44×44dp` overflow menu opening 3 items: `Low stock alert`, `Correct stock`, `Stock history`); Inside `DistributorRateSheet`: `[Reset to standard]` (when custom exists), sticky footer `[Cancel]` + `[Save rate]`.
6. **Search, filter and calendar behavior:** `SearchField` + `MultiFilterSheet` with deferred `[Apply]`; `Stock history` inside `⋯` uses `CalendarDateButton` (future dates blocked).
7. **Main content structure:** Distributor summary strip (`Total boxes · Low stock items · Custom rates count`) -> Grouped **`ProductBrowser`** (`product_collections` by `sort_order`). Each expanded fragrance row shows **ONLY**: (1) Fragrance name (+ `Low` badge if `on_hand <= reorder_level`), (2) Current stock (`14 bx`), (3) Effective applicable rate (`₹115/bx · Custom` or `₹120/bx · Std`), (4) Direct inline **`[Edit rate]`**, (5) Compact **`[⋯]`** overflow button. Opening **`DistributorRateSheet`** preserves Distributor + Product context and displays: (a) All relevant rates (`MRP ₹150 · Standard Distributor ₹120/bx · Current Effective ₹115/bx`), (b) Editable rate input (`decimal-pad`) with live `/DZ` & `/Carton` preview, (c) Optional Note, (d) `[Reset to standard]`, (e) Collapsible **`Price history`** (`admin_distributor_price_history`, `FP-19`).
8. **Information shown in every list row/card:** Strictly ONLY the 5 DEC-10 elements per fragrance row (zero inline clutter or multi-row button wrap on `360dp` screens).
9. **Tap and navigation behavior:** Tapping `[Edit rate]` opens `DistributorRateSheet` directly (4 taps total to edit *Chandanwood* rate per DEC-08); tapping `[⋯]` opens 3-option sheet (`Low stock alert` -> `set_reorder_level` dialog; `Correct stock` -> `record_stock` / `admin_record_distributor_stock_batch` single-SKU sheet with zero negative stock; `Stock history` -> `admin_distributor_stock_history`); tapping `[Bulk stock correction]` in header opens multi-product `ProductBrowser` batch sheet (`admin_record_distributor_stock_batch`, `FP-15`, with `[🎤 Voice]` `FP-14`).
10. **Primary action:** `[Save rate]` inside `DistributorRateSheet`; `[Order for distributor]` / `[Bulk stock correction]` at screen header.
11. **Secondary and destructive actions:** `[Reset to standard]` inside `DistributorRateSheet` (`ConfirmDialog`); `[Low stock alert]`, `[Correct stock]`, `[Stock history]` inside `[⋯]`.
12. **Validation and error behavior:** **Zero-price guard (`DEC-04`):** `unit_price = 0` (`₹0/bx`) is rejected on normal distributor rate sheets (zero-price goods must use explicit `approved_scheme` / `free_quantity` / `authorized_exception`). Rate must be `> 0` numeric; warns non-blockingly if rate `> MRP`. **Zero negative stock (`DEC-02`):** `Correct stock` and `Bulk stock correction` enforce `available_boxes >= deduction`. Historical orders/stock orders remain untouched (`DEC-04`).
13. **Empty, loading and offline states:** Prompts `"Choose a distributor to view stock & rates"` until selected; offline disables rate/stock edits.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_distributor_catalogue(p_distributor)`, `admin_set_distributor_prices`, `admin_distributor_price_history`, `admin_record_distributor_stock_batch`, `admin_distributor_stock_history`, `set_reorder_level`, `record_stock`.
16. **Mobile and desktop behavior where applicable:** Clean 2-part single row (`Name / Stock / Rate` left, `[Edit rate]` + `[⋯]` right) fits `360dp` without wrapping; `DistributorRateSheet` uses safe-area `AppSheet` on mobile and `520px` modal on desktop.
17. **Acceptance criteria:** Fragrance row shows ONLY the 5 DEC-10 elements; editing *Chandanwood* for one distributor takes `<= 4 taps` with Distributor + Product context preserved; Bulk Stock Correction & Stock Count remain at header (`FP-15`); `₹0/bx` rejected on normal rate sheet (`DEC-04`); `>= 44dp` touch targets everywhere.

### 2.5 Admin Stock Orders & Order for Distributor (`AdminStockOrdersScreen` + `OrderForDistributorSheet`)
1. **Screen name and role:** Stock Orders & Order for Distributor — Admin (`Stock -> Stock Orders`).
2. **Screen purpose:** Review distributor replenishment orders (`SO-YYYYMM-NNNN`), execute partial or full warehouse dispatches (`In Transit` until distributor confirms receipt per DEC-05), handle reversals, and place stock orders on behalf of distributors (with explicit audited emergency override option per `FP-13` / `OPEN-01`).
3. **Exact navigation entry point:** `Stock -> Stock Orders` segment, or `AdminHome -> Pending stock orders` alert.
4. **Header content:** `"Stock orders"` + `[Order for distributor]` primary CTA (`48dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (`>= 44dp` height); Primary CTA top-right `[Order for distributor]`.
6. **Search, filter and calendar behavior:** `CalendarDateButton` (future dates disabled, zero preset chips), `MultiFilterSheet` (Status: `Submitted`, `In transit / Part dispatched`, `Partially received`, `Fulfilled / Received`, `Cancelled`; Distributor; `Placed by Admin`), deferred `[Apply]`.
7. **Main content structure:** Top `"Showing X of Y stock orders"` -> Paginated (25/page) list of unified **`OrderCard`**s. `[Order for distributor]` opens `OrderForDistributorSheet` (`AppSheet`) with Distributor selector + grouped `ProductBrowser` (showing that distributor's effective custom/standard rates, `[🎤 Voice]` `FP-14`, `QuantityStepper` with `Box`/`DZ`/`Carton` per DEC-11) + optional Note + audited toggle `"Deliver immediately (audited emergency override)"` (when toggled ON, requires Source Warehouse with sufficient stock + mandatory override Reason per `FP-13` / `OPEN-01` / `DEC-02`) + **`[Place stock order]`**.
8. **Information shown in every list row/card:** Unified `OrderCard`: Distributor name + `StatusBadge`, Order ref (`SO-202612-0012`), IST Date, `"Placed by Admin"` pill (when applicable), Total boxes + Grand Total `₹`, Dispatched vs Confirmed-Received progress bar.
9. **Tap and navigation behavior:** Tapping any `OrderCard` opens `OrderDetailSheet` with `[Dispatch from warehouse]` (`DispatchStockSheet`: pick active `company_warehouse` or `contractor` location, enter partial/full `QuantityStepper` per line capped by `available_boxes`, challan ref -> `admin_stock_order_status('dispatch')`), `[Undo dispatch]` (`admin_stock_order_status('reverse_dispatch')`), or `[Cancel order]`.
10. **Primary action:** `[Order for distributor]` on list; `[Dispatch from warehouse]` inside detail.
11. **Secondary and destructive actions:** `[Cancel order]` / `[Undo dispatch]` (`ConfirmDialog` requiring reason `>= 3` chars).
12. **Validation and error behavior:** **Zero negative stock (`DEC-02`):** every dispatch and every immediate emergency override MUST lock and verify `available_boxes >= dispatch_boxes` on a valid `stock_locations` warehouse (legacy "fulfil without deducting company stock" bypass removed). `unit_price = 0` blocked on stock orders unless explicitly typed by Admin as `approved_scheme` / `free_quantity` / `authorized_exception` (`DEC-04`).
13. **Empty, loading and offline states:** `"No stock orders match these filters · [Clear filters]"`; 25/page auto-load + `[Load more]`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_stock_orders`, `place_stock_order`, `admin_stock_order_status` (extended with `'dispatch'`, `'reverse_dispatch'`, `p_lines`, `p_request_key`, `p_override_confirm`), `admin_list_stock_locations`.
16. **Mobile and desktop behavior where applicable:** Single-column cards on mobile; 2-column grid or list + side detail pane on desktop.
17. **Acceptance criteria:** Segment named **`Stock Orders`** (`DEC-01`); CTA named **`Order for distributor`** (`DEC-08`); zero negative-stock dispatches (`DEC-02`); partial dispatch enters `In transit` and notifies distributor via `notification_outbox` (`DEC-05`, `DEC-13`); emergency immediate override strictly audited (`FP-13`, `OPEN-01`).

### 2.6 Admin Orders — Retail, Direct Company & Approvals (`AdminOrdersScreen`)
1. **Screen name and role:** Admin Orders (`AdminOrdersScreen`) — Admin (Tab 3 of 5).
2. **Screen purpose:** Central order ledger separating **Retail Orders** (Distributor-fulfilled secondary orders), **Direct Company Orders** (company-as-seller orders, never misattributed to distributors per DEC-09), and **Stock Orders** link, plus a clean **Pending Rate Approvals** filter queue (`DEC-04`).
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Orders`, or drill-down from `AdminHome`, `ShopDetailSheet`, `DistributorDetailSheet`, or `SalesmanDetailSheet`.
4. **Header content:** Title `"Orders"`, active scope pill when drilled in (e.g., `Shop: Shree Ganesh Store · 1–3 Dec ✕` preserving both entity & date range per DEC-09), right-aligned `[↻]` (`44×44dp`).
5. **Exact buttons and their positions:** Top 2-way toggle (`Retail orders` | `Direct company`, `>= 44dp`); Date-basis pill (`Booked date` | `Delivery date`); Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (all `>= 44dp` height).
6. **Search, filter and calendar behavior:** `SearchField` (shop, distributor, order ref `PP-…`, salesman); `CalendarDateButton` (Single day / Range, IST, future dates disabled, zero preset chips); `MultiFilterSheet` (Status checkboxes, `Pending price approval`, Distributor, Salesman, City, Area, `Edited rates only`, `Free/scheme only`, `Discounted only`, `Adjusted only`, `Aging only`) with `[Reset]` & deferred `[Apply (N)]`.
7. **Main content structure:** Summary KPI strip (`Booked · Delivered · Pending` matching `AdminHome` identically for same date basis & scope) -> `"Showing X of Y orders"` -> 25/page list of unified **`OrderCard`**s.
8. **Information shown in every list row/card:** Unified `OrderCard` (Shop name, StatusBadge, Order Ref `PP-…` + IST date, Distributor/Direct badge · Area · Salesman, `"Price approval pending"` warning tag when applicable, Item/box summary + Grand Total `₹`, Partial delivery bar).
9. **Tap and navigation behavior:** Tapping any `OrderCard` opens `OrderDetailSheet` (Spec 1.3). Clearing scope pill returns cleanly to unfiltered list.
10. **Primary action:** Tap any order to inspect/act in `OrderDetailSheet` (or decide pending special-rate approvals).
11. **Secondary and destructive actions:** Handled inside `OrderDetailSheet` (`Accept`, `Approve/Reject rate`, `Deliver`, `Edit/Adjust`, `Reopen`, `Cancel`, `Undo delivery`, `Share WhatsApp`).
12. **Validation and error behavior:** Plain error state with `[Try again]`.
13. **Empty, loading and offline states:** Skeleton list on initial fetch; `"No orders match these filters · [Clear filters]"`; `PagedListFooter` auto-loads at 80% scroll + `[Load more]`.
14. **Role permissions:** Admin sees all retail & direct company orders (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_list_orders(p_from, p_to, p_status, p_distributor, p_salesman, p_city, p_area, p_query, p_price_edited, p_free_only, p_discount_only, p_adjusted_only, p_aging_only, p_limit, p_offset, p_retailer, p_date_basis, p_approval_pending)`, `admin_get_order_detail`, `private.retail_order_metrics`.
16. **Mobile and desktop behavior where applicable:** Mobile card stack; Desktop wide table/card layout with right-side `OrderDetailSheet` drawer.
17. **Acceptance criteria:** Preserves drilled-in date range & entity scope (`DEC-09`); Retail totals match `AdminHome` identically for same date basis; supports `p_retailer` & `p_approval_pending`; zero horizontal filter chip bars; every control `>= 44dp`.

### 2.6b Admin Special-Rate Approval & Zero-Price Authorization Sheet (`AdminPriceApprovalSheet` — `DEC-04`)
1. **Screen name and role:** Special-Rate Approval Sheet (`AdminPriceApprovalSheet`) — Admin only.
2. **Screen purpose:** Provide an explicit Admin-only commercial approval workflow for Salesman exceptional negotiated prices and zero-price exceptions (`approved_scheme` / `free_quantity` / `authorized_exception`), strictly separated from Distributor operational order acceptance (`DEC-04`).
3. **Exact navigation entry point:** `[Approve / Reject rate]` banner inside `OrderDetailSheet` or tapping a `"Price approval pending"` alert on `AdminHome` / `AdminOrdersScreen`.
4. **Header content:** `"Special rate approval"`, Subtitle `"PP-202612-0042 · Rev 1 · Shree Ganesh Store"`, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Per pending line: `[Approve ₹110/bx]` (`>= 44dp`), `[Reject — use ₹120/bx]` (`>= 44dp`); Sticky footer: `[Cancel]` (left) + `[Confirm decisions]` (right, `48dp`).
6. **Search, filter and calendar behavior:** None (scoped to current order revision).
7. **Main content structure:** Safe-area `AppSheet` (`min 24dp` top clearance) displaying: (a) Immutable binding badge (`Bound to Order PP-202612-0042 · Revision 1`), (b) Context card (Salesman name, Distributor, Shop order history note, explicit warning `"Distributor order acceptance does NOT approve special prices"`), (c) Line comparison list showing MRP, Standard Distributor Rate, Distributor-Specific Rate, Retailer Selling Rate (`₹120/bx`), Requested Special Rate (`₹110/bx`), Salesman reason, and zero-price classification (`approved_scheme` / `free_quantity` / `authorized_exception` when `0`), (d) Admin decision note input.
8. **Information shown in every list row/card:** Fragrance, Quantity (`bx`), Retailer Selling Rate vs Proposed Special Rate (`-₹10/bx · -8.3%`), Salesman Note, Classification tag, Decision status.
9. **Tap and navigation behavior:** Selecting Approve or Reject per line -> entering optional/required note (required on rejection or `authorized_exception`) -> `[Confirm decisions]` calls `admin_decide_price_approval` `[Pending Staff DB Review]`; upon approval, `deliver_order_lines` unlocks for that exact `order_revision` and distributor receives push/inbox notification (`DEC-13`).
10. **Primary action:** `[Confirm decisions]`.
11. **Secondary and destructive actions:** `[Reject — use standard rate]` (requires short reason `>= 3` chars).
12. **Validation and error behavior:** Rejects decision if `order_revision` changed since sheet opened (`"Order was edited (now Rev 2) — reload latest lines before approving"`); blocks `0` rupee approval unless classified as `approved_scheme`, `free_quantity`, or `authorized_exception`.
13. **Empty, loading and offline states:** Spinner while submitting; offline disables decisions.
14. **Role permissions:** Admin only (`private.is_admin()`; Distributors & Salesmen are strictly rejected at SQL level).
15. **Required backend data and RPC:** `admin_get_order_detail`, `admin_decide_price_approval(p_approval_id, p_decision, p_note)` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Bottom `AppSheet` on mobile; `560px` centered modal on desktop.
17. **Acceptance criteria:** Strictly Admin-only (`DEC-04`); bound to `(order_id, order_revision, product_id, proposed_price)`; editing order increments `order_revision` and invalidates prior unconsumed approvals; delivery remains blocked until decided.

### 2.7 Admin Team — Salesman List & GPS Locations (`AdminTeamScreen`)
1. **Screen name and role:** Admin Team (`AdminTeamScreen`) — Admin (`Manage -> Team`, a sub-screen of Tab 5 of 5; Tab 4 is `Network`).
2. **Screen purpose:** Monitor field salesmen's attendance (`present`, `paid_leave`, `unpaid_leave`, `holiday`), orders, visits, live GPS locations/trails (`FP-31`), and payable balances across any calendar date or range, plus onboard new salesmen (`FP-10`).
3. **Exact navigation entry point:** `Manage -> Team` (there is no `Team` bottom tab).
4. **Header content:** Title `"Team"`, right-aligned `[+ Add salesman]` (`FP-10`) + `[📅 Date ▾]` (`CalendarDateButton`, `>= 44dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (Attendance: `Present`, `Paid leave`, `Unpaid leave`, `Holiday`, `Admin edited`; Status: `Active`, `Inactive`) + `[GPS Locations]` (`team_locations`, `>= 44dp`).
6. **Search, filter and calendar behavior:** `CalendarDateButton` (Single day / Range, IST, future dates disabled, zero preset chips); `MultiFilterSheet` with deferred `[Apply]`.
7. **Main content structure:** Team summary bar (`Present X/Y · Total booked ₹ · Total payable ₹`) -> List of `EntityRow` cards (one per salesman). Tapping `[GPS Locations]` opens `TeamLocationsSheet` (`AppSheet`) displaying `team_locations(p_day)` pins & check-ins.
8. **Information shown in every list row/card:** Line 1: Salesman Name + Today/Range Attendance `StatusBadge` (`Present` / `Paid leave` / `Unpaid leave` / `Holiday`); Line 2: Assigned Distributors · `6 orders · 11 visits`; Line 3: `Booked ₹18,400 · Payable ₹14,250 ▸`.
9. **Tap and navigation behavior:** Tapping any salesman opens `SalesmanDetailSheet` (Spec 2.8) preserving active calendar range; tapping `[+ Add salesman]` opens `AddEditSalesmanSheet` (Spec 2.8).
10. **Primary action:** Tap salesman row -> `SalesmanDetailSheet`; `[+ Add salesman]`.
11. **Secondary and destructive actions:** `[GPS Locations]`; deactivation handled inside `SalesmanDetailSheet` (`admin_set_employee_active`).
12. **Validation and error behavior:** Plain error banner + `[Try again]`.
13. **Empty, loading and offline states:** Loading spinner; `"No salesmen match these filters · [Clear filters]"`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_list_employees`, `admin_roster`, `admin_attendance_month`, `admin_payroll_and_payouts`, `team_locations`.
16. **Mobile and desktop behavior where applicable:** Card list on mobile; 2-column salesman cards or split master-detail on desktop.
17. **Acceptance criteria:** Exact 4 attendance statuses (`present`, `paid_leave`, `unpaid_leave`, `holiday` — zero `Half day`/`Absent`/`Leave`); zero preset date chips; all touch targets `>= 44dp`.

### 2.8 Admin Salesman Detail Sheet, Add/Edit Salesman, Attendance Edit & Payout Dialogs (`SalesmanDetailSheet` + `AddEditSalesmanSheet` — `FP-10`, `DEC-07`)
1. **Screen name and role:** Salesman Detail, Add/Edit Salesman, Attendance Admin Edit & Payout Dialogs — Admin.
2. **Screen purpose:** Onboard/edit salesmen with all 14 verified employee & compensation fields (`FP-10`), inspect timeline/GPS trail (`FP-31`), edit daily attendance with Admin lock (`DEC-07`), and manage verified salary/allowance/payout records (`FP-32`).
3. **Exact navigation entry point:** Tapping a salesman row or `[+ Add salesman]` in `AdminTeamScreen`, or tapping a salesman on `AdminHome` leaderboard.
4. **Header content:** Salesman Name, Phone (`tel:` tappable), active Date Range pill, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Internal 4-tab bar (`Overview` | `Attendance` | `Orders & Visits` | `Pay & Payouts`, `>= 44dp` height); Overview: `[Edit profile & pay]`, `[Deactivate / Activate]`; Attendance: `[Admin edit]` per day; Orders & Visits: `[View all orders →]`; Pay & Payouts: `[+ Record payout]`, per-payout `[Edit]` & `[Cancel payout]`.
6. **Search, filter and calendar behavior:** Inherits `CalendarDateButton` from `Team` (future dates disabled for historical attendance/timeline; planned future assignment start dates enabled in assignment config per DEC-06); Pay tab has month switcher (`◀ Dec 2026 ▶`).
7. **Main content structure:** Safe-area `AppSheet`:
   - *`AddEditSalesmanSheet` (`FP-10`, `register_salesman` / `admin_update_employee`):* Safe-area `AppSheet` containing **ALL 14 verified fields**: `display_name*`, `phone*` (plus `update_login_phone` sync toggle on edit), `joining_date`, `monthly_salary`, `daily_allowance`, `allowance_basis` (`attendance` | `market`), `monthly_target`, `work_start`, `work_end`, `weekly_holiday` (`0..6`, default Sunday), `unpaid_leave_deduct` (boolean toggle), `distributor_ids` (multi-select), plus initial password on create (`must_change_password = true`).
   - *Overview:* Booked/Delivered/Pending KPIs, Visit conversion rate, chronological Day Timeline (`admin_salesman_day_timeline`) + GPS Trail (`salesman_trail`).
   - *Attendance:* Daily calendar/list showing check-in time, GPS pin, **`Admin edit`** badge + `override_note`, and `[Admin edit]` (`AppDialog` with exact 4 statuses `present` [with `market_visit` toggle], `paid_leave`, `unpaid_leave`, `holiday` + mandatory `Reason` -> `admin_set_attendance`).
   - *Orders & Visits:* Unified `OrderCard`s + No-sale visits (`shop_visits`).
   - *Pay & Payouts (`DEC-07` verified schema ONLY):* Itemized breakdown from `admin_payroll_and_payouts` (`Monthly salary earned` + `Daily allowance` [based on `allowance_basis`: `'attendance'` or `'market'`] − `Unpaid leave deduction` [when `unpaid_leave_deduct = true`] − `Active payouts` = `Balance payable`) + Payout list across the **exact 5 verified categories** (`salary`, `allowance`, `advance`, `expense`, `bonus`). Voided payouts remain visible struck-through as `Cancelled` with `void_reason` (`FP-19`, `FP-32`).
8. **Information shown in every list row/card:** Payout row: Date, Category (`Salary` / `Allowance` / `Advance` / `Expense` / `Bonus`), Amount `₹`, Note, Edit count badge (if edited), Status (`Paid` / `Cancelled` with reason).
9. **Tap and navigation behavior:** Tapping an order opens `OrderDetailSheet`; `[View all orders →]` navigates to `AdminOrdersScreen` scoped to this salesman & active date range; `[+ Record payout]` (`record_payout`) / `[Edit]` (`admin_update_payout`) opens safe-area `AppDialog`; `[Cancel payout]` (`admin_void_payout`) opens `ConfirmDialog` requiring reason.
10. **Primary action:** `[Save salesman]` / `[+ Record payout]` / `[Admin edit]`.
11. **Secondary and destructive actions:** `[Edit profile & pay]`, `[Edit payout]` (requires reason); Destructive: `[Cancel payout]` (`admin_void_payout`, never `"Void"`), `[Deactivate salesman]` (`admin_set_employee_active`, `ConfirmDialog`).
12. **Validation and error behavior:** Payout amount `> 0`; Admin attendance edit and payout edit/cancel disable confirm until reason `>= 3` chars; already-voided payouts cannot be edited; `work_end > work_start`; **zero unapproved `Commission` or `Travel / Petrol` columns** (`DEC-07`).
13. **Empty, loading and offline states:** Tab-level spinner; `"No payouts recorded this month"`; offline disables mutations.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `register_salesman`, `admin_update_employee`, `admin_set_employee_active`, `admin_salesman_day_timeline`, `salesman_trail`, `admin_attendance_month`, `admin_set_attendance`, `admin_payroll_and_payouts`, `record_payout`, `admin_update_payout`, `admin_void_payout`.
16. **Mobile and desktop behavior where applicable:** Bottom `AppSheet` on mobile (`maxHeight: H - insets.top - 24`); `620px` right slide-over drawer on desktop.
17. **Acceptance criteria:** Preserves ALL 14 salesman fields (`FP-10`); uses exact 4 attendance statuses & exact 5 payout categories (`DEC-07`); uses `"Admin edit"` & `"Cancel payout"` (`DEC-08`); voided payouts remain visible as `Cancelled` (`FP-19`, `FP-32`).

### 2.9 Admin Manage Hub (`AdminManageScreen`)
1. **Screen name and role:** Admin Manage Hub (`AdminManageScreen`) — Admin (Tab 5 of 5).
2. **Screen purpose:** Clean, categorized directory inside the existing 5-tab architecture hosting Team, Catalogue & Pricing, **Finance & Credit** (`DEC-14`), **Suppliers & Purchases** (`DEC-14`), and System/Security administration — with zero extra bottom tabs.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Manage`.
4. **Header content:** Title `"Manage"`, Subtitle `"Team, finance, procurement & security"`.
5. **Exact buttons and their positions:** Grouped tappable list rows (each `>= 56dp` tall with leading icon, title, live count/badge, trailing `▸`).
6. **Search, filter and calendar behavior:** None on hub (each sub-screen provides its own search/filter/calendar).
7. **Main content structure:** 5 grouped cards:
   - **Team:** `Salesmen` (`AdminTeamScreen`, Spec 2.7), `Attendance & Payroll` (`FP-10`, `FP-31`, `FP-32`)
   - **Finance & Credit (`DEC-14`):** `Receivables & Credit Aging` (Specs 2.17, 2.18), `Physical Sales Returns` (Spec 2.19)
   - **Suppliers & Purchases (`DEC-14`):** `Suppliers, Purchases & Payables` (Spec 2.20)
   - **Catalogue & Pricing:** `Product Catalogue`, `Standard Pricing & Schemes`
   - **System & Security:** `Accounts, Password Reset & Sessions` (`FP-03`), `GPS Tracking & Business Settings` (`FP-04`), `Admin PIN Lock` (`FP-02`), `Change My Password` (`FP-01`), `Audit Log & Backups` (`FP-19`), `[Sign out]`
8. **Information shown in every list row/card:** Leading Lucide icon, clear title, 1-line subtitle or pending count pill, trailing `▸`.
9. **Tap and navigation behavior:** Tapping any row pushes the corresponding Manage sub-screen (`AppHeader` with `44×44dp` `← Back`).
10. **Primary action:** Navigate to any Manage sub-screen.
11. **Secondary and destructive actions:** `[Sign out]` at bottom (`ConfirmDialog`, unregisters push token).
12. **Validation and error behavior:** Live counts degrade gracefully if offline.
13. **Empty, loading and offline states:** Static menu always available; live badges load asynchronously.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** Lightweight summary counts from `admin_dashboard_summary`.
16. **Mobile and desktop behavior where applicable:** Stacked section cards on mobile; 2-column category cards on desktop (`>= 900px`).
17. **Acceptance criteria:** Hosts all 17 finance/procurement submodules cleanly inside existing 5 Admin tabs (`DEC-14`); every secondary admin function reachable in `<= 2 taps`; all rows `>= 56dp`.

### 2.10 Admin Distributors List, Detail, Areas, Salesmen, Credit Days & Login Provisioning (`AdminDistributorsScreen` — `FP-06`, `FP-07`, `FP-08`, `FP-09`)
1. **Screen name and role:** Distributors Management — Admin (`Network -> Distributors`).
2. **Screen purpose:** Browse distributors for any calendar range (`DEC-09`), manage distributor profile & **`credit_days`** (`FP-08`), assign **servicing areas** (`FP-06`), assign **salesmen** (`FP-07`), **provision distributor login** (`FP-09`), and inspect unified stock, custom rates, primary/secondary orders, and credit.
3. **Exact navigation entry point:** `Network -> Distributors`.
4. **Header content:** `←` Back (`44×44dp`), Title `"Distributors"`, right-aligned `[+ Add distributor]` CTA (`48dp`).
5. **Exact buttons and their positions:** Header: `[←]`, `[+ Add distributor]`; Utility row: `SearchField` + `[📅 Date ▾]` (`CalendarDateButton`, `DEC-09`) + `[Filter ▾]` (`City`, `Active / Inactive`, `Has login / No login` `FP-09`, `Has custom rates`, `Has overdue credit`).
6. **Search, filter and calendar behavior:** `SearchField` (name, city, phone) + `CalendarDateButton` (drives Primary/Secondary period stats, zero preset chips, future dates blocked) + `MultiFilterSheet` (deferred `[Apply]`, zero `All` buttons).
7. **Main content structure:** `"Showing X distributors"` -> `EntityRow` cards. Tapping opens **`DistributorDetailSheet`** (`AppSheet`, `min 24dp` top clearance) with 4 internal tabs (`>= 44dp`):
   - **`Overview`:** Business profile, `credit_days` (`FP-08`), Login status (`Has login: 98XXXXXX01` or `[Create login]` button `FP-09` calling `admin_provision_distributor_login`), **Servicing Areas** (`[Manage areas]` -> `admin_set_distributor_areas`, `FP-06`), **Assigned Salesmen** (`[Manage salesmen]` -> `admin_set_distributor_salesmen` with optional planned future start date per DEC-06, `FP-07`), `[Edit distributor]`, `[Deactivate / Activate]`.
   - **`Stock & Rates`:** Hosts Spec 2.4 (`DistributorStockPanel` + inline `DistributorRateSheet`).
   - **`Orders`:** Segmented toggle (`Secondary Retail Orders` | `Primary Stock Orders`) using unified `OrderCard`s + `[View all orders →]` preserving active date range & distributor scope (`DEC-09`).
   - **`Credit`:** Primary Outstanding Credit, Aging summary (`credit_days`), Payments, Advances, Credit Notes (Specs 2.17–2.18).
   Tapping `[+ Add distributor]` or `[Edit distributor]` opens **`AddEditDistributorSheet`** (`AppSheet`, `maxHeight: H - insets.top - 24`, drag handle, sticky header, `KeyboardAvoidingView`, sticky `[Cancel] [Save]` footer) including `credit_days` (`>= 0`).
8. **Information shown in every list row/card:** Line 1: Distributor Name + Active/Inactive & Login status badge; Line 2: City · Contact Name · Phone (clean dot-join); Line 3: `Stock: 420 bx · Primary ₹96,000 · Retail ₹1,84,000 · Due ₹32,000 ▸`.
9. **Tap and navigation behavior:** Row tap -> `DistributorDetailSheet`; `[Create login]` -> `ProvisionLoginDialog` (`FP-09`, starter password + `must_change_password = true`); `[Manage areas]` -> `MultiSelectAreasSheet` (`FP-06`); `[Manage salesmen]` -> `MultiSelectSalesmenSheet` (`FP-07`); `[Edit rate]` -> `DistributorRateSheet`.
10. **Primary action:** `[+ Add distributor]` on list; `[Save distributor]` inside sheet.
11. **Secondary and destructive actions:** `[Create / Reset login]` (`FP-09`), `[Manage areas]` (`FP-06`), `[Manage salesmen]` (`FP-07`), `[Order for distributor]`; Destructive: `[Deactivate distributor]` (`admin_set_distributor_active`, `ConfirmDialog`).
12. **Validation and error behavior:** Required: Name, City, 10-digit Mobile, `credit_days >= 0`; duplicate phone/name flagged inline; area & salesman assignment writes require audit reason.
13. **Empty, loading and offline states:** Loading spinner; `"No distributors match these filters · [Clear filters]"`; offline disables add/edit.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_list_distributors(p_from, p_to)`, `register_distributor`, `admin_update_distributor`, `admin_set_distributor_active`, `admin_set_distributor_areas`, `admin_set_distributor_salesmen`, `admin_provision_distributor_login`, `admin_distributor_detail` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Safe-area bottom sheet (`24dp` top clearance) on `360×640` & `412×915`; centered `560px` modal on desktop.
17. **Acceptance criteria:** Calendar filter present on Distributor directory (`DEC-09`); Primary vs Secondary sales clearly separated; all 4 preserved distributor capabilities (`FP-06`..`FP-09`) explicit; zero top-clipping; all targets `>= 44dp`.

### 2.11 Admin Shops List, Detail, Add/Edit Shop & Duplicate Merge (`AdminShopsScreen`)
1. **Screen name and role:** Shops Management — Admin (`Network -> Shops`).
2. **Screen purpose:** Manage all retailer shops with calendar-scoped metrics (`DEC-09`), approve `Pending approval` shops, inspect complete shop order history & seller-scoped receivables, add/edit shops safely, and merge duplicate records (`FP-28`).
3. **Exact navigation entry point:** `Network -> Shops`, or `AdminHome -> Pending shop approvals` alert.
4. **Header content:** `←` Back (`44×44dp`), Title `"Shops"`, right-aligned `[+ Add shop]` CTA (`48dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` (`CalendarDateButton`, `DEC-09`) + `[Filter ▾]` (`Approval: Pending approval / Verified`, `City`, `Area`, `Distributor`, `Status: Active / Inactive`) + `[Duplicates]` (`admin_find_duplicate_shops`, `>= 44dp`). Zero horizontal pill rows, zero duplicate `All` buttons.
6. **Search, filter and calendar behavior:** 300ms debounced `SearchField` + `CalendarDateButton` (filters period `order_count` & `net_sales`, zero preset chips, future dates blocked) + `MultiFilterSheet` with deferred `[Apply (N)]` and `[Reset]`.
7. **Main content structure:** `"Showing 25 of 86 shops"` -> 25/page list of **`EntityRow`** cards. Tapping any shop opens **`ShopDetailSheet`** (`AppSheet`) displaying: Profile (Name, Area/City, Phone `[Call]`, GPS `[Pin GPS]` / `[Maps]`, Assigned Distributor, Verification badge + `[Approve shop]` CTA if pending), Financial Summary for active calendar range (`14 orders · Total ₹52,400 · Delivered ₹48,000 · Pending ₹4,400 · Receivable ₹12,000 · Visits 19`), Recent Orders (unified `OrderCard`s), `[View all orders →]` (drills to `AdminOrdersScreen` preserving date range & `p_retailer`!), `[Edit shop]`, `[Merge duplicate]`.
8. **Information shown in every list row/card:** Line 1: Shop Name + `Pending approval` badge (only when pending); Line 2: `Area, City · Distributor` (cleanly dot-joined, zero stray dots); Line 3: `14 orders · ₹52,400 ▸` (or `"No orders yet ▸"` when 0).
9. **Tap and navigation behavior:** Row tap -> `ShopDetailSheet`; Order card tap -> `OrderDetailSheet`; `[View all orders →]` -> navigates to `AdminOrdersScreen` scoped to `p_retailer` + active date range (`DEC-09`); `[+ Add shop]` -> safe-area `AddEditShopSheet`; `[Duplicates]` / `[Merge duplicate]` -> `MergeShopsDialog` (`admin_find_duplicate_shops`, `admin_merge_shops`).
10. **Primary action:** `[+ Add shop]` on list; `[Approve shop]` (when pending) or `[View all orders →]` inside `ShopDetailSheet`.
11. **Secondary and destructive actions:** `[Edit shop]`, `[Merge duplicate]`; Destructive: `[Deactivate shop]` (`admin_set_shop_active`, `ConfirmDialog`).
12. **Validation and error behavior:** Name, Area/City, Distributor required; phone optional or valid 10 digits; warns on near-duplicate shop name in same area before saving.
13. **Empty, loading and offline states:** 25/page pagination with `[Load more]`; `"No shops match these filters · [Clear filters]"`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_list_shops(p_from, p_to)` (extended per `RPC_CONTRACT_MAPPING.md`), `admin_upsert_shop`, `admin_set_shop_active`, `admin_find_duplicate_shops`, `admin_merge_shops`, `admin_shop_detail` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Single-column `EntityRow` + bottom sheet on mobile; table/card list + side detail pane on desktop.
17. **Acceptance criteria:** Directory calendar filter (`CalendarDateButton`) present (`DEC-09`); drill-down to Orders preserves date range & shop scope; uses `"Pending approval"` (never `"Provisional"`); duplicate merge works cleanly; zero stray dots; all targets `>= 44dp`.

### 2.12 Admin Product Catalogue (`AdminCatalogScreen`)
1. **Screen name and role:** Product Catalogue (`AdminCatalogScreen`) — Admin (`Manage -> Product Catalogue`).
2. **Screen purpose:** Maintain collections (`sort_order`), fragrances, MRP, standard distributor/retailer rates, `quick_quantity`, `carton_quantity`, `allowed_units`, `purchase_cost`, and active visibility using the shared grouped catalogue.
3. **Exact navigation entry point:** `Manage -> Product Catalogue`.
4. **Header content:** `←` Back (`44×44dp`), Title `"Product catalogue"`, right-aligned `[+ Add]` menu (`Add collection` / `Add fragrance`, `48dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (`Active`, `Inactive`, `Has Carton`) + `[Price history]` (`admin_list_price_history`, `FP-19`); Collection header: `[Edit]`, `[↑/↓ Order]`; Fragrance row: `[Edit]`, active switch (`>= 44dp` touch wrapper).
6. **Search, filter and calendar behavior:** `SearchField` + `MultiFilterSheet` (deferred `[Apply]`); Price history drawer uses `CalendarDateButton` (future dates blocked).
7. **Main content structure:** Grouped **`ProductBrowser`** (`product_collections` ordered by `sort_order`). Editing opens safe-area `AppSheet` with Collection, Fragrance Name, Code (`sku` stored internally, labeled `"Product code"` in UI), MRP (`₹/bx`), Standard Distributor Rate, Retailer Selling Rate, Purchase Cost (`₹/bx`), `Quick quantity`, `Carton quantity (boxes per carton)`, `Allowed units` (`Box`, `DZ`, `Carton` — disabled if `carton_quantity` blank/0 per DEC-11), Authentic photo slot (owner-supplied only per OPEN-05), Active toggle.
8. **Information shown in every list row/card:** Collection header: Name, fragrance count, sort order; Fragrance row: Name, `MRP ₹150 · Dist ₹120/bx · Retail ₹140/bx · Carton 24 bx`, Active/Inactive badge.
9. **Tap and navigation behavior:** Expand collection -> tap fragrance -> edit in safe-area `AppSheet`; tapping `[Price history]` views `admin_list_price_history` (`FP-19`).
10. **Primary action:** `[+ Add]` / `[Save product]`.
11. **Secondary and destructive actions:** Reorder collections; `[Hide / Deactivate product]` (`admin_set_product_active`, `ConfirmDialog`, never deletes products referenced by historical orders).
12. **Validation and error behavior:** Prevents blank fragrance/collection names (`safeText()`), rejects negative MRP/rate/cost or `carton_quantity <= 0` when set; updating catalog prices NEVER mutates historical orders (`DEC-04`).
13. **Empty, loading and offline states:** Loading spinner; offline read-only.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_list_catalog`, `admin_upsert_collection`, `admin_upsert_product`, `admin_set_product_active`, `admin_list_price_history`.
16. **Mobile and desktop behavior where applicable:** Expandable accordion on mobile; wide editable catalogue table grouped by collection on desktop.
17. **Acceptance criteria:** Exposes `quick_quantity`, `carton_quantity`, and `allowed_units` (`DEC-11`); preserves `admin_list_price_history` (`FP-19`); historical orders immutable (`DEC-04`); zero `"SKU"` jargon in UI.

### 2.13 Admin Pricing & Schemes (`AdminPricingSchemesScreen`)
1. **Screen name and role:** Standard Pricing & Schemes — Admin (`Manage -> Pricing & Schemes`).
2. **Screen purpose:** Manage standard catalogue price updates (including optional future-effective dates if approved) and forward-looking free-goods schemes (`approved_scheme` classification per DEC-04), while linking clearly to per-distributor rate editing in `Stock -> Distributor Stock`.
3. **Exact navigation entry point:** `Manage -> Pricing & Schemes`.
4. **Header content:** `←` Back (`44×44dp`), Title `"Pricing & schemes"`, right-aligned `[+ New scheme]` (`48dp`).
5. **Exact buttons and their positions:** 2-way segment (`Schemes & offers` | `Standard rates`, `>= 44dp`); Helper banner linking to `"Need distributor-specific rates? Open Distributor Stock →"`.
6. **Search, filter and calendar behavior:** `SearchField` + `[Filter ▾]` (`Active`, `Scheduled / Future`, `Expired`, `Collection`). **Forward-Looking Calendar (`DEC-06`):** `CalendarDateButton` + `CalendarRangeModal` inside Scheme Editor & future-effective rate scheduling **explicitly ALLOWS future dates** (with zero preset chip rows).
7. **Main content structure:** Schemes tab lists scheme cards (tap to edit in `AppSheet` with Collection/Product, Min Qty + Unit `Box`/`DZ`/`Carton`, Free Qty, Validity date range via forward-looking `CalendarRangeModal`, Active toggle). Standard rates tab renders grouped `ProductBrowser` with inline `[Edit standard rate]` + `admin_list_price_history` (`FP-19`).
8. **Information shown in every list row/card:** Scheme title, trigger (`Buy 2 DZ Aura`), reward (`+ 2 bx Free · Approved scheme`), date validity (`1 Dec 2026 – 31 Jan 2027`), Active/Scheduled badge.
9. **Tap and navigation behavior:** Tap scheme -> edit `AppSheet`; tap banner link -> jumps to `Stock -> Distributor Stock`.
10. **Primary action:** `[+ New scheme]` / `[Save scheme]`.
11. **Secondary and destructive actions:** `[Pause / End scheme]` (`ConfirmDialog`).
12. **Validation and error behavior:** Trigger qty `> 0`, free qty `> 0`, valid date range (`end >= start`), standard/distributor price `> 0` (zero-price goods only permitted via typed `approved_scheme` / `free_quantity` / `authorized_exception` per DEC-04).
13. **Empty, loading and offline states:** `"No active schemes · [+ New scheme]"`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_list_catalog`, `admin_upsert_collection`, `admin_upsert_product`, `admin_list_price_history`, plus schemes CRUD RPCs `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Single column on mobile; 2-column scheme cards on desktop.
17. **Acceptance criteria:** Forward-looking scheme dates allow future dates (`DEC-06`) without preset chips; standard vs custom distributor rates clearly separated; editing standard rates never mutates custom overrides or historical orders (`DEC-04`).

### 2.14 Admin Cities & Areas (`AdminCitiesScreen` — `FP-06`)
1. **Screen name and role:** Cities & Areas (`AdminCitiesScreen`) — Admin (`Network -> Cities & Areas`).
2. **Screen purpose:** Maintain clean master list of cities, areas, and distributor area mappings (`FP-06`) used across distributors, shops, and salesman beats.
3. **Exact navigation entry point:** `Network -> Cities & Areas`.
4. **Header content:** `←` Back (`44×44dp`), Title `"Cities & areas"`, right-aligned `[+ Add city]` (`48dp`).
5. **Exact buttons and their positions:** `SearchField`; expandable City rows with `[+ Add area]`, `[Edit city]`; Area rows with `[Rename]`, `[Map distributor]`, `[Delete area]` (`>= 44dp`).
6. **Search, filter and calendar behavior:** Instant `SearchField` across cities and areas.
7. **Main content structure:** Expandable City cards listing Areas + mapped Distributor(s) + shop counts per area. Add/Edit/Rename/Mapping forms open in safe-area `AppSheet`.
8. **Information shown in every list row/card:** City name, area count, active shop count; expanded area rows show Area name, mapped Distributor badge, shop count.
9. **Tap and navigation behavior:** Tap city to expand areas; tap `[+ Add area]` (`add_city_area`), `[Rename]` (`admin_rename_area` cascading safely to shops), `[Map distributor]` (`admin_upsert_area_mapping`), or `[Delete area]` (`admin_delete_area`).
10. **Primary action:** `[+ Add city]` (`add_city`) / `[Save]`.
11. **Secondary and destructive actions:** `[Edit city]` (`admin_update_city`), `[Rename area]` (`admin_rename_area`); Destructive: `[Delete area]` (`admin_delete_area`, blocked if active shops exist).
12. **Validation and error behavior:** Trims whitespace, rejects case-insensitive duplicate city/area names, blocks deleting areas with active shops.
13. **Empty, loading and offline states:** Spinner; `"No matching cities or areas"`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_list_cities_and_areas`, `add_city`, `admin_update_city`, `add_city_area`, `admin_upsert_area_mapping`, `admin_rename_area`, `admin_delete_area`.
16. **Mobile and desktop behavior where applicable:** Accordion list on mobile; 2-column city grid on desktop.
17. **Acceptance criteria:** Full area cascade rename, mapping, and guarded delete preserved (`FP-06`); all buttons `>= 44dp`.

### 2.15 Admin Accounts, Password Reset & Session Revocation (`AdminAccountsScreen` — `FP-03`)
1. **Screen name and role:** Accounts, Password Reset & Sessions (`AdminAccountsScreen`) — Admin (`Manage -> Accounts, Password Reset & Sessions`).
2. **Screen purpose:** List all Admin, Distributor, and Salesman accounts, create Admin accounts, reset any user's password with forced change & session revocation toggles, revoke active sessions, and activate/deactivate accounts (`FP-03`).
3. **Exact navigation entry point:** `Manage -> Accounts, Password Reset & Sessions`.
4. **Header content:** `←` Back (`44×44dp`), Title `"Accounts & sessions"`, right-aligned `[+ New admin]` (`48dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (`Role: Admin / Distributor / Salesman`, `Status: Active / Inactive`, `Password: Change pending`) (`>= 44dp`).
6. **Search, filter and calendar behavior:** `SearchField` (name, phone, email) + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:** `EntityRow` list of user accounts -> tapping opens `AccountDetailSheet` (`AppSheet`) displaying Role, Linked Distributor / Employee, Last active / Password status (`must_change_password`), `[Reset password]` (opens `AppDialog` with new temp password, `Require change on next login` toggle `p_require_change`, `Sign out all active sessions` toggle `p_revoke_sessions`, Reason), `[Revoke all active sessions]` (`admin_revoke_user_sessions`), `[Activate / Deactivate account]` (`admin_set_account_active`).
8. **Information shown in every list row/card:** Line 1: Full Name + Role pill (`Admin` / `Distributor` / `Salesman`); Line 2: Phone / Email · Linked Distributor; Line 3: `Active` / `Inactive` + `Password reset pending` badge (if any) + `▸`.
9. **Tap and navigation behavior:** Row tap -> `AccountDetailSheet`; `[+ New admin]` -> `CreateAdminSheet` (`admin_create_admin`); Salesman & Distributor creation link cleanly to `Team` / `Distributors` flows (`FP-09`, `FP-10`).
10. **Primary action:** `[+ New admin]` / `[Reset password]`.
11. **Secondary and destructive actions:** `[Revoke all active sessions]` (`ConfirmDialog`, also deactivates `device_push_tokens` per DEC-13); Destructive: `[Deactivate account]` (`ConfirmDialog`, cannot deactivate self, deactivates `device_push_tokens` & skips push delivery per DEC-13).
12. **Validation and error behavior:** Enforces valid email (Admin) / 10-digit mobile, `>= 8` char password (rejecting weak defaults), self-deactivation hard-blocked; every reset/revocation/toggle writes `admin_audit_logs`.
13. **Empty, loading and offline states:** Loading spinner; `"No accounts match these filters"`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `admin_list_accounts`, `admin_create_admin`, `admin_reset_user_password`, `admin_revoke_user_sessions`, `admin_set_account_active` (plus `device_push_tokens` cleanup `[Pending Staff DB Review]`).
16. **Mobile and desktop behavior where applicable:** Card list + bottom sheet on mobile; table + modal on desktop.
17. **Acceptance criteria:** Password reset triggers `FP-01` when `p_require_change` enabled and revokes `auth.sessions` + push tokens (`FP-03`, `DEC-13`); Admin cannot deactivate self; all actions audited.

### 2.16 Admin Business Settings, GPS Tracking Config & Audit Log (`AdminSettingsAuditScreen` — `FP-04`, `FP-19`)
1. **Screen name and role:** Business Settings, GPS Tracking Config, Audit Log & Language — Admin (`Manage -> GPS Tracking & Business Settings` & `Audit Log & Backups`).
2. **Screen purpose:** Configure GPS tracking settings & manual ping purge (`FP-04`), toggle order booking kill-switch (`FP-21`) and stock valuation basis, switch UI language (`en`/`gu`/`hi`), and inspect immutable audit logs (`FP-19`).
3. **Exact navigation entry point:** `Manage -> GPS Tracking & Business Settings` or `Manage -> Audit Log & Backups`.
4. **Header content:** `←` Back (`44×44dp`), Title (`"Settings & GPS"` / `"Audit log & backups"`).
5. **Exact buttons and their positions:** Settings: Language picker (`English | ગુજરાતી | हिन्दी`), Booking enabled switch (`FP-21`), Stock valuation basis (`MRP` | `Cost`), GPS Tracking fields (`Ping interval`, `Retention days`, `[Purge old GPS pings]`), `[Save settings]`; Audit Log: `[📅 Date ▾]` + `[Filter ▾]` (`Action type`, `Actor`) + `[Export CSV]` (all `>= 44dp`).
6. **Search, filter and calendar behavior:** Audit Log uses `CalendarDateButton` (future dates disabled, zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`) + 25/page pagination.
7. **Main content structure:**
   - **Settings & GPS (`FP-04`):** Safe-area `ScrollView` with Language card, Business Rules card (`Booking paused` kill-switch `FP-21`, Valuation basis), and **GPS Tracking Settings** (`admin_get_tracking_settings` -> `ping_interval_seconds`, `retention_days`, work-hour enforcement note -> `[Save tracking setting]` via `admin_update_tracking_setting` + `[Run ping purge now]` via `admin_run_ping_purge` inside `ConfirmDialog`).
   - **Audit Log & Backups (`FP-19`):** Chronological cards (`admin_list_audit_logs`) showing IST date/time, Actor, Action, Target, Old → New, Reason; plus `backup_runs` last backup status.
8. **Information shown in every list row/card:** Audit entry: Plain action title (e.g., `"Rate edited · Chandanwood"`), Actor name, IST timestamp, old/new delta, reason.
9. **Tap and navigation behavior:** Language selection calls `set_my_language` `[Pending Staff DB Review]` and updates entire Admin app immediately; tapping an audit entry expands full diff in readable key-value pairs.
10. **Primary action:** `[Save settings]` / `[Save tracking setting]` / `[Export CSV]`.
11. **Secondary and destructive actions:** `[Purge old GPS pings]` (`ConfirmDialog`), `[Sign out]` (`ConfirmDialog`).
12. **Validation and error behavior:** Validates positive ping interval & retention days; export error shows plain retry prompt.
13. **Empty, loading and offline states:** `"No audit events in selected date range"`.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `business_settings`, `admin_get_tracking_settings`, `admin_update_tracking_setting`, `admin_run_ping_purge`, `admin_list_audit_logs`, `backup_runs`, `set_my_language` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Single column on mobile; constrained `720px` form / wide audit table on desktop.
17. **Acceptance criteria:** GPS tracking settings & manual ping purge preserved (`FP-04`); booking kill-switch preserved (`FP-21`); audit log covers all sensitive mutations (`FP-19`); language updates EN/GU/HI live.

### 2.17 Admin Finance & Credit — Receivables, Distributor Credit, Seller-Scoped Retailer Receivables & Credit Aging (`AdminFinanceCreditScreen` — Finding #10 #1, #2, #3, #7)
1. **Screen name and role:** Finance & Credit Hub (`AdminFinanceCreditScreen`) — Admin (`Manage -> Finance & Credit`, or drill-down from `AdminHome` Credit KPI).
2. **Screen purpose:** Central financial ledger tracking **(1) Company Receivables**, **(2) Distributor Outstanding Credit** (Primary ledger), **(3) Retailer Receivables strictly scoped under the correct seller** (`Distributor` vs `Direct Company Sales` — NEVER blending distributor-owned shop receivables into company receivables!), and **(7) Credit Aging** using snapshotted `credit_days`.
3. **Exact navigation entry point:** `Manage -> Finance & Credit`, `AdminHome -> Collections / Outstanding Credit`, or `DistributorDetailSheet -> Credit`.
4. **Header content:** `←` Back (`44×44dp`), Title `"Finance & credit"`, right-aligned `[+ Record payment]` (`48dp`).
5. **Exact buttons and their positions:** Top 3-way segment (`Company & Distributor` | `Retailer (by Seller)` | `Credit Aging`, `>= 44dp`); Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (`Seller scope: Direct Company / Specific Distributor`, `Aging bucket: Current / 1–30 / 31–60 / 61–90 / 90+ days`, `Has unallocated advance`, `Overdue only`).
6. **Search, filter and calendar behavior:** `SearchField` (distributor/shop name, invoice/order ref); `CalendarDateButton` (as-of / ledger period, future dates disabled on ledger; credit due dates allow forward-looking dates inside payment-terms config per DEC-06); `MultiFilterSheet` with deferred `[Apply]`.
7. **Main content structure:**
   - **Summary Strip:** Strictly separates **`Company Receivables`** (Distributor Primary Dues + Direct Company Retail Dues) from **`Distributor-Held Retailer Receivables`** (informational breakdown scoped per distributor, never summed into Company Receivables!).
   - **`Company & Distributor`:** Entity cards per Distributor (`Opening + Fulfilled Primary Invoices − Allocated Payments − Credit Notes = Outstanding · Unallocated Advance · Overdue ₹`) + Direct Company Retailers.
   - **`Retailer (by Seller)`:** Explicitly groups or tags every Shop receivable with its **Seller (`Distributor: Kailas Enterprise` vs `Seller: PrayPure Direct`)**.
   - **`Credit Aging`:** Aging matrix across `Current`, `1–30d`, `31–60d`, `61–90d`, `90+d` computed from delivery/invoice date + snapshotted `credit_days`.
8. **Information shown in every list row/card:** Party Name, **Seller badge** (`PrayPure Primary` | `PrayPure Direct` | `Dist: <Name>`), `Credit days: 15d`, Total Billed, Paid/Allocated, Credit Notes, Net Outstanding `₹`, Overdue `₹` + Aging bucket pill, Unallocated Advance `₹` (if > 0).
9. **Tap and navigation behavior:** Tapping any Distributor/Retailer opens their **Ledger Detail Sheet** (`AppSheet`) with chronological invoices/orders, payments, advances, credit notes, `[+ Record & allocate payment]` (Spec 2.18), `[Issue credit note]` (Spec 2.18), and `[Share statement on WhatsApp]`.
10. **Primary action:** `[+ Record payment]` (Spec 2.18).
11. **Secondary and destructive actions:** `[Issue credit note]`, `[Apply advance]`, `[Share statement on WhatsApp]`.
12. **Validation and error behavior:** Server enforces exact seller ownership (`num_nonnulls(distributor_id, retailer_id) = 1` / seller link); never merges Distributor-seller receivables into Company-seller totals.
13. **Empty, loading and offline states:** `"No outstanding receivables in selected scope"`; offline read-only cache with write actions disabled.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `credit_openings`, `payments`, `list_receivables_ledger` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** 2-column summary KPIs + stacked party ledger cards on mobile; wide aging table + side ledger drawer on desktop (`>= 1024px`).
17. **Acceptance criteria:** Covers Company Receivables (#1), Distributor Outstanding Credit (#2), Retailer Receivables strictly under correct seller (#3), and Credit Aging (#7); zero double-counting of Primary + Secondary receivables; all controls `>= 44dp`.

### 2.18 Admin Payment Allocation, Advances & Credit Notes (`AdminPaymentAndCreditNoteSheets` — Finding #10 #4, #5, #6)
1. **Screen name and role:** Payment Allocation, Advances & Credit Notes — Admin (inside `Manage -> Finance & Credit` & `DistributorDetailSheet -> Credit`).
2. **Screen purpose:** Record incoming payments from Distributors or Direct-Company Retailers, allocate payments cleanly across specific stock orders/retail invoices (supporting partial allocation and unallocated **Advances**), apply existing advances to new invoices, and issue audited **Credit Notes** (distinct from physical returns).
3. **Exact navigation entry point:** `[+ Record payment]`, `[Apply advance]`, or `[Issue credit note]` inside `AdminFinanceCreditScreen` or Entity Ledger Sheet.
4. **Header content:** `"Record & allocate payment"` / `"Apply advance"` / `"Issue credit note"`, Party & Seller subtitle, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Mode tabs inside payment sheet (`New Payment` | `Apply Existing Advance`, `>= 44dp`); Auto-allocate shortcut `[Auto-fill oldest first]`; Sticky footer: `[Cancel]` (left) + **`[Save payment]`** / **`[Issue credit note]`** (right, `48dp`).
6. **Search, filter and calendar behavior:** Invoice list searchable by order ref (`SO-…` / `PP-…`); Payment/Credit Note date uses IST `CalendarDateButton` (future dates disabled).
7. **Main content structure:** Safe-area `AppSheet` (`min 24dp` top clearance, `KeyboardAvoidingView`):
   - **Payment & Allocation (#4, #5):** Party selector (`Distributor` or `Direct Retailer`), Amount (`decimal-pad`), Payment Mode (`Cash` | `UPI` | `Bank Transfer` | `Cheque`), IST Date, Reference/UTR, Optional Note, followed by **Open Invoices Allocation Table** (each open invoice shows Ref, Date, Due Date, Balance Due, editable `Allocate ₹` input). Any surplus `Amount − Sum(Allocated)` is explicitly previewed as **`Unallocated Advance: ₹X`**. Existing advances appear in `Apply Existing Advance` tab for allocation without new cash.
   - **Credit Note (#6):** Party selector, Credit Note Reason (`Rate difference` | `Scheme settlement` | `Shortage adjustment` | `Sales return credit` | `Other`), Optional Linked Order/Return Ref, Amount (`decimal-pad`), Optional Invoice Allocation, Mandatory Note (`>= 3` chars).
8. **Information shown in every list row/card:** Open invoice row: Ref (`SO-202612-0012` / `PP-202612-0042`), IST Date, Due status, Outstanding `₹`, Editable `Allocate ₹` input; Ledger reversal card shows `[Cancel / Reverse payment]` option.
9. **Tap and navigation behavior:** Adjusting allocated amounts updates live `Remaining unallocated (Advance)` or `Over-allocated` warning; `[Save payment]` commits atomically with `request_key` idempotency.
10. **Primary action:** `[Save payment]` / `[Apply advance]` / `[Issue credit note]`.
11. **Secondary and destructive actions:** `[Auto-fill oldest first]`; Destructive: `[Reverse payment]` / `[Cancel credit note]` (`ConfirmDialog` requiring reason `>= 3` chars — never hard-deletes rows).
12. **Validation and error behavior:** `Amount > 0`; `sum(allocations) <= payment_amount` (or available advance); `allocation <= invoice_remaining_due`; blocks negative balances; prevents `undo_order_delivery` on invoices with active allocations until reversed (`RPC_CONTRACT_MAPPING.md`).
13. **Empty, loading and offline states:** `"No open unpaid invoices — full amount will be saved as Advance"`; offline blocks submit.
14. **Role permissions:** Admin only (`private.is_admin()`) for company/distributor/direct-retail ledgers.
15. **Required backend data and RPC:** `record_payment_and_allocate`, `issue_credit_note`, `list_receivables_ledger` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Bottom `AppSheet` on mobile (`keyboardShouldPersistTaps="handled"`); `600px` centered modal on desktop.
17. **Acceptance criteria:** Covers Payment Allocation (#4), Advances (#5), and Credit Notes (#6); idempotent via `request_key`; zero hard-deletes (soft reversal only); `>= 44dp` touch targets.

### 2.19 Admin Physical Sales Returns (`AdminSalesReturnsScreen` + `RecordSalesReturnSheet` — Finding #10 #8)
1. **Screen name and role:** Physical Sales Returns (`AdminSalesReturnsScreen`) — Admin (`Manage -> Finance & Credit -> Physical Sales Returns`, & `OrderDetailSheet -> [Record return]`).
2. **Screen purpose:** Record physical box returns from Distributors (Primary return) or Retailers (Secondary / Direct return) **strictly separate from credit-only adjustments**, explicitly classifying returned units as **`Resaleable (return to stock)`** vs **`Damaged / Write-off`** (`OPEN-03`).
3. **Exact navigation entry point:** `Manage -> Finance & Credit -> Physical Sales Returns`, or `[Record return]` on a delivered `OrderDetailSheet`.
4. **Header content:** `←` Back (`44×44dp`), Title `"Physical sales returns"`, right-aligned `[+ Record return]` (`48dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (`Return type: Primary / Retail`, `Disposition: Resaleable / Damaged`, `Status: Pending approval / Approved / Credited`); Inside sheet: Sticky `[Cancel]` + **`[Save sales return]`**.
6. **Search, filter and calendar behavior:** `CalendarDateButton` (IST, future dates disabled, zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:** Return list cards + safe-area `RecordSalesReturnSheet` (`AppSheet`): (1) Return Scope (`Distributor return to Company` vs `Retailer return to Seller`), (2) Linked Delivered Order / Stock Order (optional or required per `OPEN-03`, validates `return_qty <= delivered_qty - prior_returned_qty`), (3) Grouped **`ProductBrowser`** with **`QuantityStepper`** (`Box`/`DZ`/`Carton`), (4) Per-line **Disposition Picker** (`Resaleable -> Restores stock` vs `Damaged -> Write-off ledger, zero sellable stock increment`), (5) Optional auto-draft Credit Note link, (6) Mandatory Reason.
8. **Information shown in every list row/card:** Return Ref (`SR-YYYYMM-NNNN`), Party & Seller, Linked Order Ref, Returned boxes (`Resaleable X bx · Damaged Y bx`), Credit Value `₹`, StatusBadge.
9. **Tap and navigation behavior:** Tapping return card opens `SalesReturnDetailSheet` showing line dispositions, stock movement link (for resaleable items), and linked Credit Note (if issued); Admin can approve/credit or reverse per `OPEN-03`.
10. **Primary action:** `[+ Record return]` / `[Save sales return]`.
11. **Secondary and destructive actions:** `[Issue linked credit note]`; `[Reverse return]` (`ConfirmDialog` + reason, reverses stock restoration atomically).
12. **Validation and error behavior:** Cannot return more boxes than delivered on linked order; **Damaged write-offs NEVER increment sellable inventory**; Resaleable items restore stock only to the receiving seller's warehouse/distributor location; zero negative stock if reversed (`DEC-02`).
13. **Empty, loading and offline states:** `"No sales returns in selected range"`; offline disables recording.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `record_sales_return` (`[Pending Staff DB Review]`, subject to `OPEN-03`), `issue_credit_note` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Single-column cards + bottom `AppSheet` on mobile; table + side drawer on desktop.
17. **Acceptance criteria:** Explicitly separates physical returns (#8) from credit-only notes; distinguishes `resaleable_to_stock` vs `damaged_write_off` (`OPEN-03`); preserves historical order amounts while tracking return adjustments separately.

### 2.20 Admin Supplier Directory, Purchases & Payables & Supplier Payments (`AdminSuppliersProcurementScreen` — Finding #10 #9, #10, #16)
1. **Screen name and role:** Suppliers, Purchases & Payables (`AdminSuppliersProcurementScreen`) — Admin (`Manage -> Suppliers, Purchases & Payables`).
2. **Screen purpose:** Manage **(9) Supplier Directory** (`public.suppliers` — raw material, packaging, and contract manufacturers), **(10) Supplier Purchases & Payables** (`public.procurement` + `public.procurement_lines`), and **(16) Supplier Payments** (`admin_record_supplier_payment`).
3. **Exact navigation entry point:** `Manage -> Suppliers, Purchases & Payables`.
4. **Header content:** `←` Back (`44×44dp`), Title `"Suppliers & purchases"`, right-aligned context CTA (`[+ Add supplier]` / `[+ Record purchase]` / `[+ Record payment]`, `48dp`).
5. **Exact buttons and their positions:** Top 3-way segment (`Suppliers` | `Purchases & Payables` | `Supplier Payments`, `>= 44dp`); Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (`Category: Raw material / Packaging / Contract manufacturer / Finished goods`, `Payable status: Unpaid / Part paid / Paid`, `Active / Inactive`).
6. **Search, filter and calendar behavior:** `CalendarDateButton` (IST, future dates disabled on recorded purchases/payments; enabled on optional payment due date per DEC-06) + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:**
   - **`Suppliers`:** `EntityRow` list of suppliers (`Name`, `Category`, `GSTIN` optional, `Phone`, `Linked Contractor Location`, `Payable balance ₹`). Tapping opens `SupplierDetailSheet` with Overview, Purchase Invoices, Payments, and `[Edit supplier]`.
   - **`Purchases & Payables`:** Invoice cards (`Bill/Ref #`, Supplier, IST Date, Receiving Warehouse/Location, Itemized Raw/Packaging/Finished lines, Total Payable `₹`, Paid `₹`, Balance Due `₹`). `[+ Record purchase]` opens `RecordProcurementSheet` (`AppSheet`) adding items into target `stock_locations` & accruing supplier payable.
   - **`Supplier Payments`:** Payment ledger + `RecordSupplierPaymentSheet` (`AppSheet`: Supplier, Amount `decimal-pad`, Mode `Cash`/`UPI`/`Bank`/`Cheque`, IST Date, Ref/UTR, Allocation across open Purchase Invoices, Note).
8. **Information shown in every list row/card:** Supplier row: Name + Category badge, Contact · Phone, `Purchases ₹X · Payable ₹Y ▸`; Purchase row: Supplier, Invoice Ref, IST Date, Receiving Location, Grand Total `₹` · Due `₹`; Payment row: Supplier, IST Date, Mode, Amount `₹`, Allocated bills.
9. **Tap and navigation behavior:** Row taps open `SupplierDetailSheet` / `ProcurementDetailSheet`; `[Pay now]` on an unpaid Purchase Invoice opens `RecordSupplierPaymentSheet` pre-allocated to that bill.
10. **Primary action:** `[+ Add supplier]` / `[+ Record purchase]` / `[+ Record payment]`.
11. **Secondary and destructive actions:** `[Edit supplier]`, `[Deactivate supplier]` (`ConfirmDialog`); `[Reverse supplier payment]` / `[Cancel purchase]` (`ConfirmDialog` requiring reason, blocked if issued/consumed stock would go negative per DEC-02).
12. **Validation and error behavior:** Supplier name required; Purchase qty & unit cost `> 0`; Payment amount `> 0` and `sum(allocations) <= payment_amount`; zero hard-deletes on posted purchases or payments.
13. **Empty, loading and offline states:** `"No suppliers yet · [+ Add supplier]"`; `"No purchase bills in selected range"`; offline read-only.
14. **Role permissions:** Admin only (`private.is_admin()`).
15. **Required backend data and RPC:** `public.suppliers`, `public.procurement`, `public.procurement_lines`, `admin_list_suppliers`, `admin_upsert_supplier`, `admin_record_procurement`, `admin_record_supplier_payment` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Single-column cards + safe-area `AppSheet` on mobile; table + detail drawer on desktop (`>= 1024px`).
17. **Acceptance criteria:** Covers Supplier Directory (#9), Supplier Purchases & Payables (#10), and Supplier Payments (#16) cleanly inside `Manage`; updates company/contractor inventory atomically on purchase receipt; all touch targets `>= 44dp`.

---

## PART 3: SALESMAN SCREENS & DIALOGS

### 3.1 Salesman Daily Start, Attendance (with Sunday Confirmation) & Today's Distributor (`SalesmanStartSheet` — `FP-11`, `DEC-07`)
1. **Screen name and role:** Daily Start & Distributor Picker (`SalesmanStartSheet`) — Salesman.
2. **Screen purpose:** Mark morning attendance using **ONLY the exact verified DB statuses** (`present`, `paid_leave`, `unpaid_leave`, `holiday` read-only) with **Sunday / `weekly_holiday` confirmation prompt (`FP-11`)**, and choose today's active distributor (`set_today_distributor`).
3. **Exact navigation entry point:** Banner on `SalesmanHomeScreen` (auto-prompted on first open each IST day until marked).
4. **Header content:** `"Start your day"`, Subtitle `"3 Dec 2026 (IST)"`, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Attendance buttons (`>= 48dp` height): **`[Present]`** (with optional `Market visit` toggle), `[Paid leave]`, `[Unpaid leave]` (`Holiday` shown as read-only Admin badge when set); Distributor selector dropdown/list; Sticky footer `[Continue]` (`48dp`).
6. **Search, filter and calendar behavior:** Searchable distributor dropdown/list when `> 6` distributors assigned.
7. **Main content structure:** Safe-area `AppSheet` -> (1) Attendance status block + optional foreground GPS check-in (`record_gps_checkin`), (2) Working Distributor radio/dropdown list (`my_today_distributor` / `set_today_distributor`).
8. **Information shown in every list row/card:** Distributor name, City, active shop count.
9. **Tap and navigation behavior:** Tapping `[Present]` on Sunday (or employee's configured `weekly_holiday`) **MUST open `ConfirmDialog`**: `"Sunday is the weekly off. Mark present anyway?"` (`[Cancel]` / `[Mark present]`) before calling `mark_attendance('present')` (`FP-11`). Selecting distributor calls `set_today_distributor` (`daily_distributor_log`).
10. **Primary action:** `[Present]` / `[Continue]`.
11. **Secondary and destructive actions:** `[Paid leave]`, `[Unpaid leave]`, `[Skip GPS]`, `[Change distributor later]`.
12. **Validation and error behavior:** **Exact DB status lock (`DEC-07`):** zero `Half day`, `Absent`, or generic `Leave` options. If Admin already edited today's attendance (`override_note` present), displays locked `Admin edit` badge + note and disables self-overwrite.
13. **Empty, loading and offline states:** If offline, writes attendance + distributor selection to account-scoped **`expo-sqlite`** queue (`status = 'queued'`, `DEC-12`) with IST timestamp so field work continues uninterrupted.
14. **Role permissions:** Salesman only (own attendance & assigned distributors via `sales_assignments`).
15. **Required backend data and RPC:** `mark_attendance`, `my_today_distributor`, `set_today_distributor`, `record_gps_checkin`, `daily_distributor_log`.
16. **Mobile and desktop behavior where applicable:** One-handed `AppSheet` with `>= 48dp` buttons on `360×640`.
17. **Acceptance criteria:** Sunday/`weekly_holiday` confirmation prompt (`FP-11`) fires before RPC; exact 4 DB statuses enforced (`DEC-07`); Admin override lock respected; offline attendance queued in SQLite (`DEC-12`).

### 3.1b Salesman GPS Tracking Consent & Work-Hour Guard (`TrackingConsentDialog` — `FP-04`)
1. **Screen name and role:** GPS Tracking Consent (`TrackingConsentDialog`) — Salesman only.
2. **Screen purpose:** Explain IST work-hour GPS tracking clearly in `en`/`gu`/`hi`, capture foreground/background location consent, and respect configured employee `work_start`, `work_end`, and `weekly_holiday` boundaries (`FP-04`).
3. **Exact navigation entry point:** Prompted on Salesman sign-in / `SalesmanHome` when consent not yet granted or tracking enabled in `tracking_config`.
4. **Header content:** Location icon, `"Field location tracking"`, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Sticky footer: `[Not now]` (left, `48dp`) + **`[Allow tracking]`** (right, `48dp`).
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** Safe-area `AppDialog`: Clear plain explanation (`"Your location is recorded only during your configured work hours (<work_start> – <work_end> IST) and never on your weekly holiday."`), data retention summary (`tracking_config`), and permission status badge.
8. **Information shown in every list row/card:** Not a list screen.
9. **Tap and navigation behavior:** `[Allow tracking]` requests OS location permission and starts `useTracking.ts` (`record_location_pings`); outside work hours or on `weekly_holiday`, `private.ping_block_reason` blocks recording automatically and UI shows `"Tracking paused outside work hours"`.
10. **Primary action:** `[Allow tracking]`.
11. **Secondary and destructive actions:** `[Not now]` (allows continuing field work with `"Location paused"` status).
12. **Validation and error behavior:** OS permission denied displays clear non-blocking explanation `"Location permission denied — orders & visits still work normally"`.
13. **Empty, loading and offline states:** Offline buffers valid work-hour pings safely without crashing.
14. **Role permissions:** Salesman only.
15. **Required backend data and RPC:** `tracking_config()`, `record_location_pings(...)`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppDialog` centered on `360×640`.
17. **Acceptance criteria:** Work hours & weekly holiday enforced; localized in `en`/`gu`/`hi`; OS denial never crashes or blocks order booking (`FP-04`).

### 3.2 Salesman Home, SQLite Offline Sync Queue & Today's Distributor-wise Sheet (`SalesmanHomeScreen` + `TodaySheetScreen` — `DEC-12`, `FP-18`)
1. **Screen name and role:** Salesman Home (`SalesmanHomeScreen`) + Today's Sheet (`TodaySheetScreen`) — Salesman (Tab 1 of 5).
2. **Screen purpose:** One-tap order taking (**`Take order`** CTA per DEC-08), live attendance & active distributor status, **account-scoped SQLite offline queue (`expo-sqlite`)** showing all 7 sync states & dependency-ordered sync (`DEC-12`), and end-of-day distributor-wise summary with WhatsApp share (`FP-18`).
3. **Exact navigation entry point:** Bottom nav tab `Home` (default Salesman landing screen).
4. **Header content:** Greeting (`"Namaste, Ketanbhai"`), Subtitle (`IST Date · Working with Kailas Enterprise ▾`), right-aligned Attendance status pill (`>= 44dp`).
5. **Exact buttons and their positions:** Prominent full-width Primary CTA **`[Take order]`** (`52dp` tall, top hero — DEC-08); Offline sync queue card (when queue > 0) with `[Sync now]` & `[Review conflicts]`; Quick row: `[+ Quick add shop]`, `[Today's sheet]` (`>= 44dp`); Inside `TodaySheetScreen`: `[📅 Single day ▾]` + `[Share WhatsApp]` per distributor (`>= 44dp`).
6. **Search, filter and calendar behavior:** `TodaySheetScreen` uses single-day `CalendarDateButton` (IST, future dates disabled, zero preset chips).
7. **Main content structure:** `ScrollView`: (1) Attendance & Active Distributor card, (2) Hero **`[Take order]`** CTA, (3) **SQLite Offline Queue Card** (`expo-sqlite`, `account_user_id`-scoped) displaying explicit status chips across all **7 states** (`draft`, `queued`, `syncing`, `synced`, `failed`, `conflict`, `cancelled`) and parent-child dependency indicator (`"New shop -> Waiting order"`), (4) Today's Pulse KPIs (`Salesman Booking` count & `₹` — labeled `"Orders booked"`, `Shops visited`), (5) Distributor-wise Summary card (`day_sheet` + `daySheet.ts`, `FP-18`), (6) Recent Orders today (`OrderCard`s).
8. **Information shown in every list row/card:** Offline queue row: Operation type (`New shop` / `Order` / `Visit` / `Attendance`), Shop name, box count, Total `₹`, one of 7 state badges (`Draft` / `Queued` / `Syncing` / `Synced` / `Failed` / `Conflict` / `Cancelled`), error/conflict hint if any, `[Sync now]` / `[Resolve]`. Distributor summary row (`day_sheet`): Distributor name, order count, boxes, total `₹`, `[Share WhatsApp]`.
9. **Tap and navigation behavior:** `[Take order]` -> `BookingScreen`; `[+ Quick add shop]` -> `QuickAddShopSheet`; `[Sync now]` runs **dependency-aware topological sync** (`offline_shop` -> `save_shop` -> canonical `server_retailer_id` -> rewrites dependent `offline_order.retailer_id` -> `book_field_order` with idempotent `request_key`, `DEC-12`); tapping a `conflict` item opens `OrderReviewSheet` / `BookingScreen` for explicit user resolution (never silently mutates qty or rate!); tapping a synced order opens `OrderDetailSheet`.
10. **Primary action:** `[Take order]`.
11. **Secondary and destructive actions:** `[Switch distributor]`, `[Share WhatsApp summary]` (`daySheet.ts` + `orderSlip.ts` EN/GU/HI), `[Cancel queued draft]` (transitions SQLite record to `cancelled` after `ConfirmDialog`, never silently lost).
12. **Validation and error behavior:** Timeout-after-commit retries use the exact same UUID `request_key` (`book_field_order`, `save_shop`, `record_shop_visit`), preventing duplicates; if server rate or product status diverged, record transitions to `conflict` with plain explanation `"Price or product availability changed — review before syncing"`.
13. **Empty, loading and offline states:** Zero orders today shows `"Ready for today's beat · Tap Take order to start"`; offline shows `OfflineBanner` + keeps `[Take order]`, `[+ Quick add shop]`, `[Log visit]`, and `[Today's sheet]` fully functional via `expo-sqlite`!
14. **Role permissions:** Salesman sees only own orders, visits, attendance, and assigned distributors.
15. **Required backend data and RPC:** `list_my_orders`, `day_sheet`, `my_today_distributor`, `my_beat`, `book_field_order`, `save_shop`, `record_shop_visit`, `mark_attendance`, local **`expo-sqlite`** (`account_user_id`-scoped).
16. **Mobile and desktop behavior where applicable:** Thumb-optimized single column for `360×640` & `412×915`.
17. **Acceptance criteria:** Primary CTA labeled **`Take order`** (`DEC-08`); offline queue stored in transactional **`expo-sqlite`** (NOT SecureStore); all 7 queue states supported; dependency-ordered sync (`shop -> order`) works on reconnect; zero silent qty/rate mutation; distributor-wise WhatsApp day summary works in EN/GU/HI (`FP-18`).

### 3.3 Salesman Shops — Beat List & Nearby Shops (`SalesmanShopsScreen` — `FP-17`)
1. **Screen name and role:** Salesman Shops (`SalesmanShopsScreen`) — Salesman (Tab 2 of 5).
2. **Screen purpose:** Fast lookup of beat shops, GPS-sorted nearby shops (`nearby_shops`), quick add shop, and 1-tap jump into shop detail or order taking.
3. **Exact navigation entry point:** Bottom nav tab `Shops`.
4. **Header content:** Title `"Shops"`, Subtitle active distributor, right-aligned `[+ Add shop]` (`48dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[Filter ▾]` (`City`, `Area`, `Nearby`, `Visited today`, `Pending approval`, `>= 44dp`) with deferred `[Apply]`.
6. **Search, filter and calendar behavior:** 300ms `SearchField` (name, area, phone) + `MultiFilterSheet` (zero chip rows, zero duplicate `All`).
7. **Main content structure:** `"Showing X shops"` -> `EntityRow` cards (including locally created SQLite offline shops tagged `Local draft · Waiting sync`, sorted by `distance_m` via `nearby_shops` when `Nearby` active).
8. **Information shown in every list row/card:** Line 1: Shop Name + `Pending approval` (or `Local draft`) badge / `distance_m` (`350 m`); Line 2: `Area · Phone` (or `Area` alone — zero stray dots); Line 3: `Last order: 28 Nov · ₹3,600 ▸` (or `"No orders yet ▸"`).
9. **Tap and navigation behavior:** Row tap -> `SalesmanShopDetailSheet` (Spec 3.5); `[+ Add shop]` -> `QuickAddShopSheet` (Spec 3.4).
10. **Primary action:** Tap shop -> Take order / Log visit / Pin GPS; `[+ Add shop]` in header.
11. **Secondary and destructive actions:** None on list row.
12. **Validation and error behavior:** If `Nearby` toggled without GPS permission, prompts permission with graceful fallback to cached beat list.
13. **Empty, loading and offline states:** Uses `expo-sqlite` cached shop directory when offline; empty search offers `[+ Add "<query>" as new shop]`.
14. **Role permissions:** Salesman sees shops for assigned distributors/cities (`list_shops`, `list_shops_in_city`, `nearby_shops`).
15. **Required backend data and RPC:** `list_shops`, `list_shops_in_city`, `nearby_shops`, local `expo-sqlite` shop cache + offline shops.
16. **Mobile and desktop behavior where applicable:** High-contrast touch rows (`minHeight: 72dp`) tuned for bright outdoor sunlight.
17. **Acceptance criteria:** Nearby sorting (`distance_m`) works (`FP-17`); offline shops usable immediately in `BookingScreen`; zero stray dots; zero duplicate `All`; all targets `>= 44dp`.

### 3.4 Salesman Quick Add Shop (`QuickAddShopSheet` — `DEC-12`, `FP-17`)
1. **Screen name and role:** Quick Add Shop (`QuickAddShopSheet`) — Salesman.
2. **Screen purpose:** Register a new retailer on the spot in `< 15s` **without requiring a phone number**, optionally capturing GPS (`pin_shop`), **including full offline SQLite creation** so an offline dependent order can be booked immediately (`DEC-12`).
3. **Exact navigation entry point:** `[+ Add shop]` from `SalesmanShopsScreen`, `SalesmanHomeScreen`, or Shop picker inside `BookingScreen`.
4. **Header content:** `"Add new shop"`, Subtitle `"Marked Pending approval for Admin"`, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** GPS row: `[Capture GPS]` / `[Skip GPS]` (`>= 44dp`); Sticky footer: `[Cancel]` (left) + `[Save shop]` (right, `48dp`).
6. **Search, filter and calendar behavior:** Area picker supports inline search.
7. **Main content structure:** Safe-area `AppSheet` (`min 24dp` top clearance) + `KeyboardAvoidingView`: `Shop Name*`, `Area / Market*`, `Distributor*` (pre-filled with today's distributor), `Owner Phone (optional)` (`phone-pad`), `Address / Notes (optional)`, GPS coordinates row.
8. **Information shown in every list row/card:** Not a list screen.
9. **Tap and navigation behavior:** When online, `[Save shop]` calls `save_shop(..., p_request_key)` and returns canonical `server_retailer_id`. **When offline (DEC-12):** writes shop to `expo-sqlite` with `local_shop_uuid` (`status = 'queued'`, `account_user_id`), and immediately makes it selectable in `BookingScreen` as parent dependency!
10. **Primary action:** `[Save shop]`.
11. **Secondary and destructive actions:** `[Skip GPS]`, `[Cancel]`.
12. **Validation and error behavior:** Requires `Shop Name` & `Area`; phone **explicitly optional** (validated as 10 digits ONLY if digits entered); warns non-blockingly if similar shop name exists in local cache/area.
13. **Empty, loading and offline states:** Button spinner on submit; offline saves seamlessly to `expo-sqlite` with badge `"Saved offline · Will sync before any order for this shop"`.
14. **Role permissions:** Salesman creates `Pending approval` shops only.
15. **Required backend data and RPC:** `save_shop` (extended with `p_request_key` for offline idempotency per `RPC_CONTRACT_MAPPING.md`), local `expo-sqlite`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` with keyboard-aware scrolling on `360×640`.
17. **Acceptance criteria:** Blank phone succeeds; offline shop creation links cleanly to dependent offline orders (`DEC-12`); uses `"Pending approval"` (never `"Provisional"`); zero top-clipping.

### 3.5 Salesman Shop Detail, GPS Pinning, Visit Logging & Repeat Order (`SalesmanShopDetailSheet` — `FP-16`, `FP-17`, `FP-26`)
1. **Screen name and role:** Shop Detail, GPS Pin & Visit Logging — Salesman.
2. **Screen purpose:** View shop contact/history, start a new order (**`Take order`**), repeat the shop's last order (`FP-16`), pin/update shop GPS (`FP-17`), or log a no-sale visit (`FP-26`).
3. **Exact navigation entry point:** Tapping any shop in `SalesmanShopsScreen`.
4. **Header content:** Shop Name, `StatusBadge` (`Verified` / `Pending approval`), `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Action bar (`>= 44dp` buttons): **`[Take order]`** (Primary, `48dp`), `[Repeat last order]` (when `orders.length > 0`), `[Log visit (No sale)]`; Meta links: `[Call]` (if phone present), `[Maps]` (if GPS present), `[Pin GPS]` (`pin_shop`).
6. **Search, filter and calendar behavior:** None inside sheet.
7. **Main content structure:** Safe-area `AppSheet` -> Shop Info card -> Action bar -> Summary (`X orders · ₹Total`) -> Recent Orders (`OrderCard` list). Tapping `[Log visit (No sale)]` opens `LogVisitSheet` (`AppSheet`) with the **exact 7 verified DB reasons** (`No need today`, `Come next time`, `Have enough stock`, `Owner not available`, `Order later`, `Payment pending`, `Other`) + optional note + GPS -> `[Save visit]` (`record_shop_visit`).
8. **Information shown in every list row/card:** Unified `OrderCard`s showing Order Ref, IST date, Status, box count, Grand Total `₹`.
9. **Tap and navigation behavior:** `[Take order]` opens `BookingScreen` pre-bound to this shop; `[Repeat last order]` invokes `repeatOrder.ts` -> opens `BookingScreen` pre-filled with active products at **current Retailer Selling Rates** (never blindly copying old special-rate overrides; skips discontinued items with banner `FP-16`); `[Pin GPS]` calls `pin_shop`; tapping an order opens `OrderDetailSheet`.
10. **Primary action:** `[Take order]`.
11. **Secondary and destructive actions:** `[Repeat last order]`, `[Log visit (No sale)]`, `[Pin GPS]`, `[Maps]`. No destructive actions.
12. **Validation and error behavior:** Visit log requires selecting 1 of 7 DB reasons; GPS timeout allows saving visit with `"Location unavailable"`.
13. **Empty, loading and offline states:** Zero orders shows `"No orders yet — tap Take order to start"`; repeat button hidden when 0 past orders; offline queues `record_shop_visit` into `expo-sqlite` (`DEC-12`).
14. **Role permissions:** Salesman (assigned shops only).
15. **Required backend data and RPC:** `list_shops`, `list_my_orders`, `pin_shop`, `record_shop_visit` (extended with `p_request_key`), local `expo-sqlite`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` (`>= 44dp` buttons).
17. **Acceptance criteria:** Repeat order refreshes prices & resets `request_key` (`FP-16`); `[Pin GPS]` & `[Maps]` work (`FP-17`); exact 7 DB visit reasons preserved & localized (`FP-26`); offline visits queue in `expo-sqlite`.

### 3.6 Salesman Take Order (`BookingScreen`)
1. **Screen name and role:** Take Order (`BookingScreen`) — Salesman (Dedicated Full-Screen Form).
2. **Screen purpose:** Fast, accurate field order entry using grouped `ProductBrowser`, canonical integer-box `QuantityStepper` (`DEC-11`), explicit price/free-goods classification (`DEC-04`), voice input (`FP-14`), and SQLite offline booking (`DEC-12`).
3. **Exact navigation entry point:** `[Take order]` from `SalesmanHome`, `SalesmanShopDetailSheet`, `OrdersScreen`, or `[Repeat order]`.
4. **Header content:** `←` Back (`44×44dp`, confirms discard if cart non-empty), Title `"Take order"`, right-aligned `[🎤 Voice]` button (`44×44dp`).
5. **Exact buttons and their positions:** Top sticky selectors: `[Shop: Select ▾]` + `[Distributor: Kailas Enterprise ▾]` (`>= 44dp`); Below: `SearchField`; Per fragrance row: `QuantityStepper` (`− | Qty | + | Box/DZ/Carton`, `44dp` height), tappable Rate pill (`₹120/bx · Request special rate`), Free / Scheme indicator (`Approved scheme` / `Free quantity`); Bottom sticky cart bar: `N items · X bx (+Y free) · ₹Total` + **`[Review order →]`** (`48dp`).
6. **Search, filter and calendar behavior:** Instant `SearchField` auto-expands matching collections; no date picker (orders stamp server IST time or local IST offline timestamp).
7. **Main content structure:** Dedicated full-screen workflow (`BottomNav` hidden) -> Context bar (Shop — including offline SQLite shops — + Distributor) -> Grouped **`ProductBrowser`** (`product_collections` by `sort_order`, including `Assorted box` where enabled) -> Sticky bottom cart bar above `insets.bottom`.
8. **Information shown in every list row/card:** Collection header: Name, fragrance count, selected item badge, `▸/▾`. Fragrance row: Name, `MRP ₹150 · Retailer rate ₹120/bx` (`ProductPriceLine`), `QuantityStepper` (canonical integer boxes with **mixed-unit display** e.g. `18 bx = 1 DZ + 6 bx` per DEC-11, and configured `allowed_units` showing `Carton` ONLY when `carton_quantity > 0`), active free-scheme chip, requested special-rate tag (`Special rate ₹110/bx · Pending Admin approval`), live line total `₹`.
9. **Tap and navigation behavior:** Tap Shop selector -> searchable `AppSheet` with `[+ Add shop]` (`QuickAddShopSheet`); Tap `[🎤 Voice]` -> `VoiceOrderConfirmSheet` (Spec 3.7); Tap Rate pill -> `AppDialog` to propose `Requested Special Rate` (`special_rate`) + mandatory note OR explicit `Free` (`approved_scheme` / `free_quantity` / `authorized_exception` per DEC-04); Tap `[Review order →]` -> `OrderReviewSheet` (Spec 3.8).
10. **Primary action:** `[Review order →]` on sticky cart bar.
11. **Secondary and destructive actions:** `[🎤 Voice]`, `[Request special rate]`, `[Add free qty]` (explicitly typed), `[Clear cart]` (`ConfirmDialog`).
12. **Validation and error behavior:**
    - **DEC-11 Quantity Validation:** Direct typing in `DZ` or `Carton` mode accepts integer boxes (exact multiples or exact fractions like `1.5 DZ = 18 bx`) and **rejects non-integer-box decimals** (e.g., `1.3 DZ = 15.6 bx`) with inline error `"Enter a whole number of boxes (or exact half/quarter DZ)"` — NEVER silently rounding! Switching units NEVER mutates underlying `boxes`.
    - **DEC-04 Pricing Validation:** Normal zero-price lines forbidden; free lines MUST carry `approved_scheme` or `free_quantity` (or `authorized_exception` requiring Admin approval). Any `special_rate` deviation alerts salesman `"Special rate requires Admin approval before distributor can deliver"`.
    - `[Review order →]` disabled until Shop selected and `totalPaidBoxes > 0` (or valid authorized free/scheme order).
13. **Empty, loading and offline states:** Uses `expo-sqlite` cached `catalogue()` seamlessly offline; shows subtle `"Offline mode — order will save to local queue"` banner when disconnected.
14. **Role permissions:** Salesman only (active `sales_assignments` to selected distributor).
15. **Required backend data and RPC:** `catalogue()` (extended with `quick_quantity`, `carton_quantity`, `allowed_units`, `sort_order`), `book_field_order(p_request, …)`, local `expo-sqlite`.
16. **Mobile and desktop behavior where applicable:** Tuned for one-handed `360×640` thumb reach; sticky cart bar stays cleanly above keyboard & gesture bar.
17. **Acceptance criteria:** Canonical integer `boxes` with zero rounding mutation & mixed-unit display (`DEC-11`); `Carton` shown ONLY when `carton_quantity > 0`; special rates flagged for Admin-only approval (`DEC-04`); offline shops selectable for dependent offline booking (`DEC-12`); CTA labeled `Take order` (`DEC-08`).

### 3.7 Voice Input & Structured Confirmation Sheet (`VoiceOrderConfirmSheet` — `FP-14`, Shared)
1. **Screen name and role:** Voice Input Confirmation (`VoiceOrderConfirmSheet`) — Shared across Salesman (`BookingScreen`) and Admin / Distributor (Stock Adjustment, Stock Count, Order for Distributor, Stock Replenishment per `FP-14`).
2. **Screen purpose:** Capture spoken product lists in English, Gujarati, or Hindi (`en-IN`/`gu-IN`/`hi-IN`), parse into structured lines (`Box`/`DZ`/`Carton`), and require explicit verification before applying to the cart or stock batch.
3. **Exact navigation entry point:** `[🎤 Voice]` button in `BookingScreen`, `CompanyStockActionSheets`, `BulkStockCorrectionSheet`, `OrderForDistributorSheet`, `DistributorStockHistoryAndCorrectionSheet`, or `DistributorReplenishScreen`.
4. **Header content:** `"Voice entry"`, inline language toggle `[EN | ગુ | हि]`, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Center animated `[Tap to speak / Stop]` (`>= 56dp`); Per parsed row: inline `QuantityStepper` + `[✕]` remove (`44×44dp`); Sticky footer: `[Speak again]` + **`[Apply items]`** / **`[Add to cart]`** (`48dp`).
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** Safe-area `AppSheet` -> Live transcript box -> Parsed matched items list (`Collection · Fragrance · Qty + Unit`) -> Unmatched words warning box (`"Could not match: …"`).
8. **Information shown in every list row/card:** Parsed row: Matched Collection & Fragrance, editable canonical integer-box `QuantityStepper` (`Box`/`DZ`/`Carton`), `[Remove]` icon.
9. **Tap and navigation behavior:** `[Apply items]` / `[Add to cart]` merges confirmed rows into active cart/stock sheet and auto-expands matched collections.
10. **Primary action:** `[Apply items]` / `[Add to cart]` (disabled when 0 matched rows).
11. **Secondary and destructive actions:** `[Speak again]`, `[Remove item]`, `[Switch voice language]`.
12. **Validation and error behavior:** Mic permission denied displays plain guidance + `[Type instead]`; unrecognized speech never adds guessed items silently.
13. **Empty, loading and offline states:** Listening pulse animation; offline speech recognition falls back cleanly with `"Voice requires internet — use catalogue search instead"`.
14. **Role permissions:** Salesman, Distributor, Admin (in their respective product-entry flows).
15. **Required backend data and RPC:** Client-side `voiceOrder.ts` matcher against active/cached `catalogue()`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` on mobile.
17. **Acceptance criteria:** Available in BOTH order booking AND stock adjustment/on-behalf flows (`FP-14`); default locale follows active app language (`en`/`gu`/`hi`); unmatched text explicitly flagged; NEVER auto-submits without confirmation.

### 3.8 Salesman Cart Review, Order Placement & Draft/Synced WhatsApp Slip (`OrderReviewSheet` — `DEC-12`, `FP-18`)
1. **Screen name and role:** Cart Review & Confirmation (`OrderReviewSheet`) — Salesman.
2. **Screen purpose:** Final numbered verification of shop, distributor, items, free/scheme lines, special-rate approval requests, and grand total before calling `book_field_order`, followed by honest synced or `DRAFT · NOT YET SYNCED` WhatsApp slip sharing (`DEC-12`, `FP-18`).
3. **Exact navigation entry point:** `[Review order →]` sticky footer button in `BookingScreen`.
4. **Header content:** `"Review order"` (pre-submit) -> `"Order placed ✓"` (synced) or `"Saved offline (Draft)"` (queued), Subtitle `Shop · Distributor`, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Pre-submit sticky footer: `[Edit items]` (left) + **`[Place order]`** (right, `48dp` — DEC-08). Post-submit: Language toggle `[EN | ગુ | हि]`, Primary **`[Share on WhatsApp]`**, Secondary `[Done]`.
6. **Search, filter and calendar behavior:** None.
7. **Main content structure:** Safe-area `AppSheet` -> Shop & Distributor summary -> Numbered `ITEMS` table -> Subtotal / Discount / Grand Total -> Optional Order Note input (`returnKeyType="done"`). Post-submit displays canonical Order Ref (`PP-202612-0042`) when online OR unmistakable **`DRAFT · NOT YET SYNCED`** banner (with ZERO fabricated server order number per DEC-12!) when queued offline.
8. **Information shown in every list row/card:** Numbered row (`1.`, `2.`): Collection · Fragrance, Qty & Mixed-Unit Display (`18 bx (1 DZ + 6 bx)`), Rate (`Retailer ₹120/bx` or `Special rate requested: ₹110/bx` or `Free — Approved scheme`), Line Total `₹`.
9. **Tap and navigation behavior:** `[Place order]` commits via `book_field_order(p_request, …)` with deterministic UUID `request_key` (or saves to `expo-sqlite` queue linked to `local_shop_uuid` if offline/timeout); `[Share on WhatsApp]` launches WhatsApp with formatted text from `orderSlip.ts` (including unmistakable **`DRAFT · NOT YET SYNCED`** header when unsynced).
10. **Primary action:** `[Place order]` -> `[Share on WhatsApp]`.
11. **Secondary and destructive actions:** `[Edit items]` returns to `BookingScreen` with full cart intact.
12. **Validation and error behavior:** Double-tap guarded by `submitting` lock + deterministic `request_key`; timeout-after-commit safely retries same `request_key` without duplicate orders; offline orders are NEVER marked accepted or eligible for fulfillment (`DEC-12`).
13. **Empty, loading and offline states:** Submit shows `"Placing order…"`; offline saves to `expo-sqlite` (`status = 'queued'`) and enables honest `DRAFT · NOT YET SYNCED` WhatsApp slip preview.
14. **Role permissions:** Salesman only.
15. **Required backend data and RPC:** `book_field_order(p_request, …)`, local `expo-sqlite` queue, `orderSlip.ts` (`en`/`gu`/`hi`).
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` with sticky footer above `insets.bottom`.
17. **Acceptance criteria:** CTA labeled `Place order` (`DEC-08`); offline WhatsApp slip stamped **`DRAFT · NOT YET SYNCED`** with **ZERO fabricated order number** (`DEC-12`); EN/GU/HI slips (`FP-18`).

### 3.9 Salesman Orders History & Allowed Amendments (`OrdersScreen` + `EditOrderScreen`)
1. **Screen name and role:** Salesman Orders & Edit Order — Salesman (Tab 3 of 5).
2. **Screen purpose:** Track all booked orders (plus queued SQLite offline drafts), inspect itemized status/delivery progress, repeat past orders (`FP-16`), and amend open `Placed` (`pending`) orders (`edit_order`) or offline `draft`/`queued` orders (`DEC-12`).
3. **Exact navigation entry point:** Bottom nav tab `Orders`.
4. **Header content:** Title `"My orders"`, right-aligned `[Take order]` (`48dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (`Status`, `Distributor`, `Offline queue`, `>= 44dp`).
6. **Search, filter and calendar behavior:** `CalendarDateButton` (IST, future dates disabled, zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`) + 25/page pagination.
7. **Main content structure:** Summary strip (`Orders booked · Delivered · Pending`) -> `"Showing X of Y orders"` -> Offline queued orders banner (if any) -> unified **`OrderCard`** list. Tapping opens `OrderDetailSheet`; tapping `[Edit order]` (enabled ONLY while status == `pending` or local `draft`/`queued`/`conflict`) opens **`EditOrderScreen`** using shared grouped `ProductBrowser` + canonical `QuantityStepper` -> `[Save changes]`.
8. **Information shown in every list row/card:** Unified `OrderCard` (Shop, StatusBadge or Offline state badge, Order Ref or `Offline draft` + IST Date, Distributor, Qty + Grand Total `₹`, Partial delivery bar).
9. **Tap and navigation behavior:** Card tap -> `OrderDetailSheet`; `[Edit order]` -> `EditOrderScreen` (`edit_order`); `[Repeat order]` -> `BookingScreen` (`FP-16`).
10. **Primary action:** Tap order to view detail / share WhatsApp / repeat.
11. **Secondary and destructive actions:** `[Edit order]` (only while `pending` or local draft); `[Cancel order]` (`change_order_status('cancel')` while `pending`, requires reason).
12. **Validation and error behavior:** Editing a server order increments `orders.order_revision` and invalidates any prior unconsumed special-rate approvals for modified lines (`DEC-04`); if distributor already accepted/delivered while editing, server rejects cleanly with `"Order was already accepted by distributor and can no longer be edited."`.
13. **Empty, loading and offline states:** `"No orders match these filters · [Clear filters]"`; 25/page auto-load + `[Load more]`; offline allows editing local SQLite `draft`/`queued`/`conflict` orders.
14. **Role permissions:** Salesman sees & amends own `pending` orders only.
15. **Required backend data and RPC:** `list_my_orders`, `order_deliveries_for_order`, `edit_order`, `change_order_status`, `order_catalogue`, local `expo-sqlite`.
16. **Mobile and desktop behavior where applicable:** Single-column mobile card stack.
17. **Acceptance criteria:** `edit_order` bumps `order_revision` (`DEC-04`); draft offline amendments supported in `expo-sqlite` (`DEC-12`); zero preset date chips; zero status pill rows.

### 3.10 Salesman Products Reference & More Hub (`SalesmanProductsScreen` + `SalesmanMoreScreen` — `DEC-07`, `DEC-12`)
1. **Screen name and role:** Products Reference (Tab 4 of 5) & More Hub (Tab 5 of 5) — Salesman.
2. **Screen purpose:** Read-only grouped product/rate/scheme lookup (`Products`), plus Attendance calendar (`my_attendance_month` with exact 4 statuses), Pay statement (`my_pay` with exact verified columns), Today's Sheet (`day_sheet`), Password Change (`FP-01`), Language switching (`en`/`gu`/`hi`), and offline-safe Sign Out (`More`).
3. **Exact navigation entry point:** Bottom nav tabs `Products` and `More`.
4. **Header content:** `"Products"` (with `SearchField`) / `"More"` (with Salesman name & active distributor).
5. **Exact buttons and their positions:** `Products`: `SearchField` + `[Filter ▾]` (`Collection`, `Has active scheme`, `>= 44dp`); `More`: Menu cards (`>= 56dp` each: `My Attendance`, `My Pay & Allowances`, `Today's Sheet`, `Change Password`, `Language: EN | ગુ | हि`, `Sign out`).
6. **Search, filter and calendar behavior:** `Products` search auto-expands matched collections; `My Attendance` & `My Pay` use month switcher (`◀ Dec 2026 ▶`, future months disabled).
7. **Main content structure:**
   - `Products`: Grouped **`ProductBrowser`** (read-only mode showing MRP, Retailer Selling Rate, `Carton` pack size where configured, active scheme pill).
   - `More -> My Attendance`: Monthly calendar highlighting **exact 4 DB statuses (`present`, `paid_leave`, `unpaid_leave`, `holiday`)** + `Admin edit` badge & `override_note` where overridden. Tapping a day drills into that day's orders.
   - `More -> My Pay`: Month statement from `my_pay()` showing **exact verified fields (`DEC-07`)**: `Monthly salary`, `Daily allowance` (`attendance` or `market` basis), `Unpaid leave deduction` (if `unpaid_leave_deduct`), `Payouts received` (excluding voided/cancelled payouts), and `Balance payable` (zero unapproved `Travel` or `Commission` rows).
8. **Information shown in every list row/card:** Fragrance row: `MRP ₹150 · Retailer rate ₹120/bx`, scheme tag; Attendance day row: Date, Check-in time, StatusBadge, `Admin edit` note; Payout row: Date, Category (`salary`/`allowance`/`advance`/`expense`/`bonus`), Amount `₹`.
9. **Tap and navigation behavior:** Tapping any `More` card opens its sub-screen; tapping language calls `set_my_language` `[Pending Staff DB Review]` and updates UI, voice locale (`en-IN`/`gu-IN`/`hi-IN`), and WhatsApp slips (`orderSlip.ts`, `daySheet.ts`) immediately.
10. **Primary action:** Quick lookup / language toggle.
11. **Secondary and destructive actions:** `[Sign out]` (`ConfirmDialog`, unregisters `device_push_tokens` `[Pending Staff DB Review]`).
12. **Validation and error behavior:** **Offline Queue Logout Guard (`DEC-12`):** If `expo-sqlite` contains `> 0` unsynced (`draft`/`queued`/`failed`/`conflict`) rows for `account_user_id`, `[Sign out]` warns strongly `"You have X unsynced offline items. Sync before switching accounts — unsynced items stay tied to your account only."`.
13. **Empty, loading and offline states:** `Products` works 100% offline from `expo-sqlite` cache; Attendance/Pay show loading spinner or cached month.
14. **Role permissions:** Salesman (own records only).
15. **Required backend data and RPC:** `catalogue()`, `my_attendance_month`, `my_pay`, `set_my_language` `[Pending Staff DB Review]`, `unregister_push_token` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Single-column mobile layout (`>= 44dp` targets).
17. **Acceptance criteria:** Exact 4 attendance statuses & exact verified `my_pay` columns (`DEC-07`); offline queue isolated per `account_user_id` (`DEC-12`); language translates UI & WhatsApp slips across EN/GU/HI.

---

## PART 4: DISTRIBUTOR SCREENS & DIALOGS

### 4.1 Distributor Home, Push Notifications, Device Token Lifecycle & Inbox (`DistributorHomeScreen` + `NotificationInboxSheet` — `DEC-13`)
1. **Screen name and role:** Distributor Home, Push Notification Lifecycle & Inbox — Distributor (Tab 1 of 4).
2. **Screen purpose:** Surface incoming retail orders, Admin-created stock orders, warehouse stock dispatches awaiting receipt confirmation, relevant special-rate approval decisions, durable in-app `user_notifications` inbox, and privacy-safe push notification deep-linking (`DEC-13`).
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Home` (default Distributor landing screen), OR tapping an OS push notification.
4. **Header content:** Distributor Name (`"Kailas Enterprise"`), Subtitle IST Date, right-aligned **`[🔔 Inbox (3)]`** (`44×44dp`) + `[📅 Date ▾]` (`CalendarDateButton`, `>= 44dp`).
5. **Exact buttons and their positions:** Header: `[🔔]` + `[📅 Date ▾]`; Action Alerts strip (tappable); Quick Actions: `[Review orders]`, `[Order stock]`, `[My retailers]` (`>= 48dp`).
6. **Search, filter and calendar behavior:** `CalendarDateButton` (Single day / Range, IST, future dates disabled, zero preset chips) drives retail sales KPIs.
7. **Main content structure:**
   - (1) **Priority Alerts:** `New retail orders waiting review`, `In-transit stock dispatches awaiting receipt confirmation` (`DEC-05`), `Admin-placed stock orders`, `Low stock products`.
   - (2) **`FinancialSummary`:** `Retail Booked · Delivered · Pending` (Secondary), `My Stock Value`, `PrayPure Payable` vs `My Retailer Receivables` (`DEC-09`, strictly separated).
   - (3) **Quick Actions & Latest Orders (`OrderCard`s).**
   - (4) **`NotificationInboxSheet` (`AppSheet`):** Durable `user_notifications` list fed by `notification_outbox` covering **all 6 trigger events (`DEC-13`)**: (1) New retail order placed, (2) Order amended, (3) Order cancelled/reopened, (4) Admin-created stock order on behalf, (5) Stock dispatched to distributor, (6) Admin approval/rejection of special rate on distributor's order.
8. **Information shown in every list row/card:** Inbox row: Event icon, clear title (`"Stock dispatched — SO-202612-0014"` / `"New retail order — PP-202612-0042"`), IST time, unread dot, `▸`.
9. **Tap and navigation behavior:** Tapping an OS push notification OR an in-app inbox item calls `mark_notification_read` `[Pending Staff DB Review]`, **verifies active session + distributor ownership (`orders.distributor_id` / `stock_orders.distributor_id`)**, and deep-links directly into target `OrderDetailSheet`.
10. **Primary action:** `[Review orders]` / Tap top alert or notification.
11. **Secondary and destructive actions:** `[Mark all read]` inside Notification Inbox; `[Enable push notifications]` banner if OS permission denied.
12. **Validation and error behavior (`DEC-13` Edge Cases):**
    - **Lock-screen Privacy:** OS push payload titles/bodies NEVER expose retailer phone numbers, street addresses, or rupee totals (e.g., `"New retail order received — tap to review"`).
    - **OS Permission Denied:** App continues 100% functional using the durable in-app `[🔔 Inbox]` badge + `user_notifications` polling/refresh, showing non-intrusive `"Notifications off in phone settings · In-app inbox active"` note.
    - **Invalid / Expired Token:** Expo/FCM provider bounce triggers server deactivation of that `device_push_tokens` row automatically.
    - **Failed Push Delivery:** `notification_outbox` retries with exponential backoff while preserving idempotency key.
    - **Logout & Account Deactivation:** Sign-out calls `unregister_push_token` immediately; `admin_set_account_active(..., false)` / `admin_revoke_user_sessions` deactivates tokens and outbox worker skips inactive profiles.
13. **Empty, loading and offline states:** `"All caught up — no unread notifications"`; offline displays `OfflineBanner`.
14. **Role permissions:** Distributor sees only own business, own notifications (`auth.uid()`), own stock, assigned retailers, and assigned retail orders.
15. **Required backend data and RPC:** `order_inbox`, `distributor_stock`, `my_stock_orders`, `my_distributor_profile`, `register_push_token`, `unregister_push_token`, `list_my_notifications`, `mark_notification_read`, `list_receivables_ledger` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** 2-column KPIs on mobile; 3-column dashboard + inbox side panel on desktop.
17. **Acceptance criteria:** All 6 notification triggers (`DEC-13`) durable in outbox + inbox; lock-screen payload hides phones/addresses/rupees; deep-link verifies ownership; permission-denied, invalid-token, failed-retry, logout, and deactivation paths handled.

### 4.2 Distributor Orders (`DistributorOrdersScreen`)
1. **Screen name and role:** Distributor Orders (`DistributorOrdersScreen`) — Distributor (Tab 2 of 4).
2. **Screen purpose:** Manage all incoming retail orders across `Placed`, `Accepted`, `Part delivered`, `Delivered`, and `Declined`/`Cancelled`, preserving drill-down context from Retailers/Reports.
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Orders`, or tap-through from `DistributorHome`.
4. **Header content:** Title `"Retail orders"`, optional clearable scope pill, right-aligned `[↻]` (`44×44dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` + `[Filter ▾]` (`Status` checkboxes, `Salesman`, `Area`, `Has pending special rate`, `>= 44dp`). Zero horizontal status pill rows!
6. **Search, filter and calendar behavior:** 300ms `SearchField` + `CalendarDateButton` (IST, future dates disabled, zero preset chips) + `MultiFilterSheet` with deferred `[Apply (N)]` and `[Reset]`.
7. **Main content structure:** Summary KPI strip (`Booked · Delivered · Pending`) -> `"Showing X of Y orders"` -> 25/page list of unified **`OrderCard`**s.
8. **Information shown in every list row/card:** Unified `OrderCard`: Shop Name + `StatusBadge`, Order Ref + IST Date, Area · Salesman (+ `"Rate awaiting Admin"` pill if special rate pending), Item/Box count + Grand Total `₹`, Partial delivery progress bar.
9. **Tap and navigation behavior:** Tapping any `OrderCard` opens `OrderDetailSheet` with Distributor actions (Specs 4.3 & 4.4).
10. **Primary action:** Tap order card to review/accept/deliver.
11. **Secondary and destructive actions:** Inside `OrderDetailSheet`.
12. **Validation and error behavior:** Plain error state + `[Try again]`.
13. **Empty, loading and offline states:** 25/page auto-load + `[Load more]`; `"No orders match these filters · [Clear filters]"`.
14. **Role permissions:** Distributor (`orders.distributor_id = my_distributor_id`).
15. **Required backend data and RPC:** `order_inbox`, `list_my_orders`, `order_deliveries_for_order`.
16. **Mobile and desktop behavior where applicable:** Single-column mobile cards; desktop list + right detail drawer.
17. **Acceptance criteria:** Zero horizontal filter pill rows; zero date preset chips; zero duplicate `All`; consistent `OrderCard` anatomy; all controls `>= 44dp`.

### 4.3 Distributor Order Review — Accept / Adjust / Decline / Reopen (`DistributorOrderReviewActions`)
1. **Screen name and role:** Order Review Actions (inside `OrderDetailSheet`) — Distributor.
2. **Screen purpose:** Review new (`Placed`) retail orders with live stock visibility, accept operationally (`change_order_status('accept')` — **NEVER approving Salesman special rates per DEC-04**), adjust items (`adjust_order`), decline with mandatory reason, or reopen declined/cancelled orders (`FP-12`).
3. **Exact navigation entry point:** Opening any `Placed`, `Accepted`, `Declined`, or `Cancelled` order in `OrderDetailSheet`.
4. **Header content:** Inherits `OrderDetailSheet` header.
5. **Exact buttons and their positions:** Sticky footer for `Placed` order: `[Decline]` (left), `[Adjust]` (secondary), **`[Accept]`** (primary right, `48dp`). Once `Accepted`: **`[Deliver]`** (disabled with hint if special rate pending Admin approval!). For `Declined`/`Cancelled`: **`[Reopen to Placed]`** (`FP-12`).
6. **Search, filter and calendar behavior:** Inside `Adjust` (`EditOrderScreen`), uses grouped `ProductBrowser` with `SearchField`.
7. **Main content structure:** Each item line in `OrderDetailSheet` shows Distributor's own stock pill (`In stock: 36 bx` / `Short by 6 bx`) and special-rate status (`Requested ₹110/bx — Pending Admin approval` — read-only for Distributor!). Tapping `[Adjust]` opens grouped `ProductBrowser` + canonical `QuantityStepper` (`Box`/`DZ`/`Carton`) + mandatory `Reason` -> `[Save changes]` (`adjust_order`). Tapping `[Decline]` or `[Reopen to Placed]` opens `ConfirmDialog` requiring `Reason`.
8. **Information shown in every list row/card:** Numbered order item + own-stock availability + special-rate status badge.
9. **Tap and navigation behavior:** `[Accept]` calls `change_order_status(p_order, 'accept')` — transitions order operationally to `Accepted` while leaving any pending special rate `Pending Admin approval`; `[Adjust]` calls `adjust_order` (increments `order_revision` and logs `order_line_changes`); `[Decline]` calls `change_order_status('decline', reason)`; `[Reopen to Placed]` calls `change_order_status('reopen', reason)` (`FP-12`).
10. **Primary action:** `[Accept]` (on `Placed`) -> `[Deliver]` (on `Accepted` / `Part delivered`).
11. **Secondary and destructive actions:** `[Adjust]`, `[Reopen to Placed]` (`FP-12`), `[Share WhatsApp]`; Destructive: `[Decline]` (mandatory reason `>= 3` chars).
12. **Validation and error behavior:** **DEC-04 Strict Separation:** Distributor has ZERO UI or RPC ability to approve a Salesman's special price; `[Deliver]` stays blocked until Admin decides via `admin_decide_price_approval`. Adjust requires `>= 1` remaining item and reason.
13. **Empty, loading and offline states:** Action buttons show spinner & lock while in-flight; offline disables mutations.
14. **Role permissions:** Assigned Distributor (or Admin).
15. **Required backend data and RPC:** `change_order_status`, `adjust_order`, `amend_order`, `order_catalogue`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` & `ConfirmDialog`.
17. **Acceptance criteria:** Accepting an order NEVER approves a special price (`DEC-04`); reopening declined/cancelled orders preserved (`FP-12`); adjustments log `order_line_changes` & bump `order_revision`.

### 4.4 Distributor Full & Partial Delivery — Rate Gate, Backorder & Assorted Box Allocation (`DeliverOrderSheet`)
1. **Screen name and role:** Full & Partial Delivery Checklist (`DeliverOrderSheet`) — Distributor (and Admin).
2. **Screen purpose:** Dispatch full or partial quantities against an accepted order via `deliver_order_lines`, enforcing **Admin-only special-rate approval gate (`DEC-04`)**, **strict zero negative stock (`DEC-02`)**, clear shortage backorders, and `Assorted box` fragrance allocation (`OPEN-06`), with per-batch `undo_order_delivery`.
3. **Exact navigation entry point:** `[Deliver]` CTA in `OrderDetailSheet` on `Accepted` or `Part delivered` orders.
4. **Header content:** `"Deliver order"`, Subtitle `"PP-202612-0042 · Shree Ganesh Store"`, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** Top quick toggle: `[Fill available max]` / `[Clear all]` (`>= 44dp`); Per line: `QuantityStepper` (`Box`/`DZ`/`Carton`, `44dp`); Per `Assorted box` line: **`[Pick fragrances (X / Y bx)]`**; Sticky footer: Live total (`Delivering 24 bx · ₹2,880`) + `[Cancel]` + **`[Confirm delivery]`** (`48dp`).
6. **Search, filter and calendar behavior:** None (scoped to remaining lines of this order).
7. **Main content structure:** Safe-area `AppSheet` (`min 24dp` top clearance, `KeyboardAvoidingView`) listing every remaining order line:
   - **Pre-Delivery Rate Gate Banner (`DEC-04`):** If any line has an unapproved `special_rate` for current `order_revision`, sheet displays red blocking banner `"Delivery blocked: Salesman special rate awaits Admin approval"` and disables `[Confirm delivery]`.
   - **Standard Fragrance Line:** Name, `Ordered 24 · Delivered 0 · Remaining 24`, Own Stock (`My stock: 12 bx`), canonical `QuantityStepper` capped at `min(remaining, my_stock)`. When `my_stock < remaining`, displays amber Backorder hint `"Short by 12 bx — 12 bx stays pending"`.
   - **Mixed-Fragrance (`Assorted box`) Line (`OPEN-06`):** Displays `Assorted box · Aura (Remaining: 12 bx)` + expandable Aura fragrances with own-stock count and `QuantityStepper`, plus **`Allocated: 12 / 12 bx ✓`**.
   - Optional Delivery Note.
8. **Information shown in every list row/card:** Ordered, Already Delivered, Remaining, My On-Hand Stock, Delivering Now (mixed-unit display `DEC-11`), Resulting Backorder, Line Value `₹`.
9. **Tap and navigation behavior:** Adjusting stepper recalculates batch total; `[Confirm delivery]` sends idempotent `p_request` UUID to `deliver_order_lines`, locking stock rows (`FOR UPDATE`), deducting exact stock, and recording `order_deliveries`.
10. **Primary action:** `[Confirm delivery]` (disabled if unapproved special rate exists, total delivering boxes == 0, or any `Assorted box` allocation mismatches).
11. **Secondary and destructive actions:** `[Clear all]`, `[Cancel]`. Reversal (`[Undo delivery]`) lives on each Delivery Batch card in `OrderDetailSheet` -> `ConfirmDialog` (mandatory reason) -> `undo_order_delivery`.
12. **Validation and error behavior:** Hard-blocks negative stock (`DEC-02`), blocks `delivering > remaining`, blocks unapproved special rates (`DEC-04`), handles concurrent delivery races cleanly via `FOR UPDATE` row locks + auto-refresh; blocks `undo_order_delivery` if payment allocations or physical returns already reference that delivery.
13. **Empty, loading and offline states:** Loading latest `distributor_stock` balances before enabling inputs; offline disables delivery confirmation.
14. **Role permissions:** Assigned Distributor or Admin.
15. **Required backend data and RPC:** `distributor_stock`, `deliver_order_lines`, `undo_order_delivery`, `order_deliveries_for_order`.
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` with sticky summary footer on mobile; `600px` centered modal on desktop.
17. **Acceptance criteria:** Delivery blocked when special rate unapproved (`DEC-04`); zero negative stock under concurrent sessions (`DEC-02`); exact SKU restoration on `undo_order_delivery`; `Assorted box` SKU allocation enforced (`OPEN-06`).

### 4.5 Distributor Stock — Own Grouped Catalogue & Low Stock Alert (`DistributorStockScreen`)
1. **Screen name and role:** Distributor Stock (`DistributorStockScreen`) — Distributor (Tab 3 of 4).
2. **Screen purpose:** View own inventory grouped by `product_collections`, configure personal low-stock alerts (`set_reorder_level`), access stock history/corrections, and switch to Replenishment Ordering / Stock Orders (`Order Stock` | `Stock Orders`).
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Stock`.
4. **Header content:** Title `"Stock"`, right-aligned `[Order stock]` CTA (`48dp`).
5. **Exact buttons and their positions:** Top 3-way segment (`My Stock` | `Order Stock` | `Stock Orders`, `>= 44dp`); Utility row: `SearchField` + `[Filter ▾]` (`Low stock only`, `Out of stock`, `Collection`) + `[History]` (`>= 44dp`); Per fragrance row: `[Low stock alert]` (`>= 44dp`) and `[Correct stock]` (`>= 44dp`).
6. **Search, filter and calendar behavior:** `SearchField` + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:** Summary strip (`Total boxes · Low stock items · Stock value`) -> Expandable grouped **`ProductBrowser`** (`product_collections` by `sort_order`).
8. **Information shown in every list row/card:** Fragrance name, On-hand stock (`42 bx = 3 DZ + 6 bx` per DEC-11), Low stock badge (when `<= reorder_level`), Distributor's effective purchase rate (`MRP ₹150 · My rate ₹115/bx` — read-only), `[Low stock alert]`, `[Correct stock]`.
9. **Tap and navigation behavior:** Expand collection -> tap `[Low stock alert]` (`AppDialog` -> `set_reorder_level`) or `[Correct stock]` (Spec 4.6); tap `[History]` (Spec 4.6); tap `Order Stock` or `Stock Orders` (Spec 4.7).
10. **Primary action:** `[Order stock]`.
11. **Secondary and destructive actions:** `[Low stock alert]`, `[Correct stock]`, `[History]`.
12. **Validation and error behavior:** Alert threshold must be integer `>= 0`.
13. **Empty, loading and offline states:** Loading spinner; `"No products match these filters · [Clear filters]"`.
14. **Role permissions:** Distributor (own stock & own effective rates only; cannot edit own rates).
15. **Required backend data and RPC:** `distributor_stock`, `set_reorder_level`.
16. **Mobile and desktop behavior where applicable:** Single-column grouped accordion on mobile; 2-column collection cards on desktop.
17. **Acceptance criteria:** Uses shared grouped `ProductBrowser`; displays custom distributor rate read-only; uses `"Low stock alert"` (never `"Set reorder"`); all targets `>= 44dp`.

### 4.6 Distributor Stock History & Stock Correction (`DistributorStockHistoryAndCorrectionSheet`)
1. **Screen name and role:** Stock History & Stock Correction — Distributor.
2. **Screen purpose:** Inspect chronological stock movements (`stock_movements`) and record physical stock corrections (`Add, remove or correct stock` via `record_stock`) with strict zero-negative-stock enforcement (`DEC-02`) and mandatory reason.
3. **Exact navigation entry point:** `[History]` button or `[Correct stock]` fragrance button on `DistributorStockScreen`.
4. **Header content:** `"Stock history"` or `"Add, remove or correct stock"` + Fragrance subtitle, `44×44dp` close `✕`.
5. **Exact buttons and their positions:** History: `[📅 Date ▾]` + `[Filter ▾]` (`Delivery`, `Receipt`, `Correction`, `Undo`, `>= 44dp`); Correction sheet: Mode picker (`Add stock` | `Remove stock` | `Set exact count`, `>= 44dp`), `QuantityStepper`, sticky footer `[Cancel]` + `[Save correction]` (`48dp`).
6. **Search, filter and calendar behavior:** History uses `CalendarDateButton` (IST, future dates disabled, zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`) + 25/page pagination.
7. **Main content structure:** Safe-area `AppSheet` -> Current balance card (`42 bx`) -> Mode selector -> canonical integer-box `QuantityStepper` (`Box`/`DZ`/`Carton`) -> Live preview (`New balance: 40 bx`) -> Mandatory `Reason` field (`"2 boxes damaged"`).
8. **Information shown in every list row/card:** History row: IST date/time, Fragrance, Movement type badge, Delta (`+24 bx` / `-12 bx`), Running balance, Reference / Reason.
9. **Tap and navigation behavior:** `[Save correction]` calls `record_stock` and refreshes both stock list & history.
10. **Primary action:** `[Save correction]`.
11. **Secondary and destructive actions:** `[Cancel]`.
12. **Validation and error behavior:** **Zero negative stock (`DEC-02`):** hard-blocks any removal or count `< 0` (`FOR UPDATE` check in `record_stock`); requires reason `>= 3` chars; zero delta disabled.
13. **Empty, loading and offline states:** `"No stock movements in selected date range"`; offline disables corrections.
14. **Role permissions:** Distributor (own stock only).
15. **Required backend data and RPC:** `record_stock`, `stock_movements` (via RLS / `distributor_stock_history` `[Pending Staff DB Review]`).
16. **Mobile and desktop behavior where applicable:** Safe-area `AppSheet` with `KeyboardAvoidingView`.
17. **Acceptance criteria:** Plain label `"Add, remove or correct stock"` (`DEC-08`); zero negative stock (`DEC-02`); unit-preserving stepper (`DEC-11`).

### 4.7 Distributor Stock Orders — Place Order, Partial Dispatch Tracking & Mandatory Receipt Confirmation (`DistributorReplenishScreen` + `ConfirmReceiptSheet` — `DEC-05`)
1. **Screen name and role:** Replenishment Order, Stock Orders & Receipt Confirmation — Distributor (`Stock -> Order Stock` & `Stock Orders`).
2. **Screen purpose:** Submit stock replenishment orders (`place_stock_order`, `[Submit stock order]` CTA per DEC-08) using grouped `ProductBrowser` at distributor's effective rates, track Admin-placed or self-placed orders (`my_stock_orders`), and **explicitly confirm partial or full receipt of `In transit` warehouse dispatches (`DEC-05`)** before sellable distributor stock increments.
3. **Exact navigation entry point:** `Stock -> Order Stock` / `Stock Orders`, or `DistributorHome -> [Order stock]` / In-transit dispatch alert / Push deep-link.
4. **Header content:** Inherits `DistributorStockScreen` header with active segment highlighted.
5. **Exact buttons and their positions:** `Order Stock`: `SearchField` + `[Filter ▾]` (`Low stock only`) + `[🎤 Voice]` (`FP-14`) + sticky bottom bar (`N items · X bx · ₹Total` + **`[Review stock order →]`** -> **`[Submit stock order]`** `48dp`). `Stock Orders`: `[📅 Date ▾]` + `[Filter ▾]` (`Submitted`, `In transit / Part dispatched`, `Partially received`, `Fulfilled / Received`, `Cancelled`, `Placed by Admin`) + **`[Confirm receipt]`** on in-transit dispatches.
6. **Search, filter and calendar behavior:** `Order Stock` search auto-expands collections; `Stock Orders` uses `CalendarDateButton` (IST, future dates disabled, zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:**
   - `Order Stock`: Shared grouped **`ProductBrowser`** with canonical `QuantityStepper` (`Box`/`DZ`/`Carton`, `allowed_units`), showing distributor's effective rates (e.g., *Chandanwood* `₹115/bx`) and low-stock helper pills.
   - `Stock Orders`: 25/page unified **`OrderCard`**s (`SO-YYYYMM-NNNN`). Tapping opens `OrderDetailSheet` showing each warehouse dispatch batch (`stock_order_dispatches`, `In transit` vs `Confirmed`) and `[Confirm receipt]`.
   - **`ConfirmReceiptSheet` (`AppSheet`, `DEC-05`):** Displays Dispatch Batch Ref (`Challan #`), Expected Dispatched Quantities per product, editable **`Received Quantity`** (`QuantityStepper`, `0..dispatched_qty`), automatic **`Shortage / Damaged Discrepancy`** calculation (`dispatched - received`), and mandatory discrepancy note whenever `received < dispatched` -> **`[Confirm receipt]`**.
8. **Information shown in every list row/card:** `Order Stock`: Fragrance, Current stock, Effective rate, `QuantityStepper`, live line total; `Stock Orders`: Unified `OrderCard` (`SO-202612-0015`, StatusBadge, `"Placed by Admin"` pill if applicable, Dispatched vs Confirmed-Received progress bar, Grand Total `₹`).
9. **Tap and navigation behavior:** `[Review stock order →]` -> Review `AppSheet` -> `[Submit stock order]` (`place_stock_order`); `[Confirm receipt]` -> `ConfirmReceiptSheet` -> `distributor_confirm_stock_receipt(p_request_key, p_dispatch_id, p_lines, p_note)` `[Pending Staff DB Review]` (atomically increments distributor sellable stock ONLY for confirmed received boxes!).
10. **Primary action:** `[Submit stock order]` / `[Confirm receipt]`.
11. **Secondary and destructive actions:** `[Edit stock order]` (`edit_stock_order`), `[Cancel stock order]` (`cancel_stock_order` while `submitted` & undispatched, requires reason).
12. **Validation and error behavior:** Requires `>= 1` item with qty `> 0`; `unit_price = 0` blocked on normal purchases (`DEC-04`); `received_qty` cannot exceed `dispatched_qty` or go `< 0`; discrepancy note required when `received < dispatched`.
13. **Empty, loading and offline states:** `"No stock orders yet · [Order stock]"`; offline disables submit/receipt with `OfflineBanner`.
14. **Role permissions:** Distributor (own stock orders & dispatches only; cross-distributor dispatch IDs rejected at SQL level).
15. **Required backend data and RPC:** `distributor_stock`, `place_stock_order`, `my_stock_orders`, `edit_stock_order`, `cancel_stock_order`, `distributor_confirm_stock_receipt` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Grouped accordion + sticky bottom cart bar on mobile; split catalogue + cart sidebar on desktop.
17. **Acceptance criteria:** CTA labeled **`Submit stock order`** (`DEC-08`); mandatory two-stage receipt confirmation (`DEC-05`) supporting partial dispatch & partial receipt with shortage tracking; zero negative stock; custom rates & `Carton` supported (`DEC-11`).

### 4.8 Distributor Retailers Directory, Shop Detail & Registration Request (`DistributorRetailersScreen`)
1. **Screen name and role:** Retailers Directory & Registration Request — Distributor (`Profile -> My Retailers`).
2. **Screen purpose:** Browse assigned retailer shops with calendar-filtered order totals (`DEC-09`), inspect shop business, full order history, and distributor-scoped receivables, and request registration of new retailers (`Pending approval`).
3. **Exact navigation entry point:** `Profile -> My Retailers`, or `DistributorHome -> [My retailers]`.
4. **Header content:** `←` Back (`44×44dp`), Title `"My retailers"`, right-aligned `[+ Add retailer]` CTA (`48dp`).
5. **Exact buttons and their positions:** Utility row: `SearchField` + `[📅 Date ▾]` (`CalendarDateButton`, `DEC-09`) + `[Filter ▾]` (`Area`, `Verified / Pending approval`, `Has pending orders`, `Has receivable due`, `>= 44dp`).
6. **Search, filter and calendar behavior:** 300ms `SearchField` + `CalendarDateButton` (IST, future dates disabled, zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`, zero duplicate `All`).
7. **Main content structure:** `"Showing X of Y retailers"` -> 25/page **`EntityRow`** cards -> Tapping opens `ShopDetailSheet` (Profile, `[Call]`, `[Maps]`, Order count & Total `₹` in active range, Distributor-scoped Receivable balance, Recent `OrderCard`s + `[View all orders →]` preserving date range & shop scope). `[+ Add retailer]` opens `RegisterRetailerSheet` (`AppSheet`, phone optional, `save_shop` as `Pending approval`).
8. **Information shown in every list row/card:** Line 1: Shop Name + `Pending approval` badge (if pending); Line 2: `Area · Phone` (zero stray dots); Line 3: `14 orders · ₹52,400 · Due ₹4,400 ▸`.
9. **Tap and navigation behavior:** Row tap -> `ShopDetailSheet`; Order tap -> `OrderDetailSheet`; `[+ Add retailer]` -> safe-area `RegisterRetailerSheet`.
10. **Primary action:** `[+ Add retailer]` / `[Submit request]`.
11. **Secondary and destructive actions:** `[Call shop]`, `[View all orders →]`. Distributors cannot delete shops.
12. **Validation and error behavior:** Requires Shop Name & Area; phone optional (10 digits if entered); warns on duplicate shop name in same area.
13. **Empty, loading and offline states:** `"No retailers match these filters · [Clear filters]"`.
14. **Role permissions:** Distributor (scoped strictly to own assigned retailers).
15. **Required backend data and RPC:** `list_shops`, `list_my_orders` / `order_inbox`, `save_shop`, `list_receivables_ledger` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Single-column `EntityRow` + bottom sheet on mobile; table + side detail pane on desktop.
17. **Acceptance criteria:** Calendar filter present on Retailers directory (`DEC-09`); drill-down preserves date range & shop scope; uses `"Pending approval"`; zero stray dots; all targets `>= 44dp`.

### 4.9 Distributor Profile, Credit Terms, Retailer Receivables, Sales Reports & Visit Calendar (`DistributorProfileFinanceScreen`)
1. **Screen name and role:** Profile, Credit Terms, Sales Reports & Salesman Visits — Distributor (Tab 4 of 4).
2. **Screen purpose:** Unified hub for Distributor Business Profile & **`credit_days`** (`FP-08`), **PrayPure Account vs Own Retailer Credit & Payment Allocation** (strictly scoped to this distributor as seller), calendar-driven **Sales Reports** (separating Primary Purchases vs Secondary Sales), **Salesman Visit Calendar** (`distributor_salesman_visit_days`), Password Change (`FP-01`), and Language (`en`/`gu`/`hi`).
3. **Exact navigation entry point:** Bottom/Desktop nav tab `Profile`.
4. **Header content:** Title `"Profile & finance"`, Subtitle `Distributor Name · City · Credit: 15 days`.
5. **Exact buttons and their positions:** Grouped Hub Cards (`>= 56dp` rows): `My Retailers`, `Accounts & Credit` (`PrayPure Payable` | `My Retailer Receivables` + `[+ Record retailer payment]`), `Sales & Visit Reports` (`[📅 Date ▾]` + `[Share WhatsApp]`), `Salesman Visit Calendar`, `Change Password`, `Language (EN | ગુ | हि)`, `[Sign out]`.
6. **Search, filter and calendar behavior:** Credit statements and Sales/Visit reports use `CalendarDateButton` (Single day / Range, IST, future dates disabled on reports/ledgers, zero preset chips) + `MultiFilterSheet` (deferred `[Apply]`).
7. **Main content structure:**
   - **Business Profile (`my_distributor_profile`):** Name, City, Servicing Areas, Assigned Salesmen, **`credit_days`** (`FP-08`).
   - **Accounts & Credit (`list_receivables_ledger` / `record_payment_and_allocate` `[Pending Staff DB Review]`):** 2-way toggle (`PrayPure Account [Read-Only Primary]` vs `My Retailer Receivables [Distributor Seller]`). Displays `Opening + Billed − Allocated Payments − Credit Notes = Outstanding (Overdue ₹)` and lets Distributor record & allocate payments from their own retailers (`RecordPaymentSheet`).
   - **Sales & Visit Reports:** Primary Purchases vs Secondary Sales (NEVER summed!), Top Fragrances, Salesman Visit Calendar (`distributor_salesman_visit_days`) & Visit Summary (`shop_visits`), `[Share summary on WhatsApp]` (`en`/`gu`/`hi`).
   - **Language & Security:** `set_my_language` `[Pending Staff DB Review]`, `ChangePasswordScreen` (`FP-01`), `[Sign out]` (calls `unregister_push_token` `[Pending Staff DB Review]`).
8. **Information shown in every list row/card:** Ledger row: IST Date, Type (`Invoice` / `Payment` / `Advance` / `Credit Note` / `Opening`), Ref, Debit/Credit `₹`, Running balance; Visit row: Salesman, Shop, IST Time, Outcome.
9. **Tap and navigation behavior:** Tapping a retailer in `My Retailer Receivables` opens their full statement + `[+ Record payment]`; tapping a salesman in `Visit Reports` expands individual visits or drills into `DistributorOrdersScreen` filtered to that salesman & active date range (`DEC-09`).
10. **Primary action:** `[+ Record retailer payment]` (Credit) / `[Share summary on WhatsApp]` (Reports).
11. **Secondary and destructive actions:** `[Share payment receipt on WhatsApp]`; `[Sign out]` (`ConfirmDialog`).
12. **Validation and error behavior:** Payment amount `> 0`; date `<= today IST`; excess payment cleanly recorded as customer Advance (`Spec 2.18`).
13. **Empty, loading and offline states:** `"No ledger entries in selected range"`; `"No visits logged in selected range"`; offline disables payment writes.
14. **Role permissions:** Distributor (strictly own company payable read-only, own retailers' credit/payments, and assigned salesmen's visits).
15. **Required backend data and RPC:** `my_distributor_profile`, `distributor_salesman_visit_days`, `credit_openings`, `order_inbox`, `set_my_language`, `unregister_push_token`, `list_receivables_ledger`, `record_payment_and_allocate` `[Pending Staff DB Review]`.
16. **Mobile and desktop behavior where applicable:** Single-column mobile hub; 2-column finance dashboard on desktop (`>= 900px`).
17. **Acceptance criteria:** Preserves `credit_days` (`FP-08`), `distributor_salesman_visit_days` (`FP-25`), and `FP-01` password change; Primary vs Secondary credit & sales strictly separated; logout unregisters push token (`DEC-13`); language switch updates EN/GU/HI live.
