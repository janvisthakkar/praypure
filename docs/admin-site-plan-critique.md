---
cursor:
  subagentId: "bc-d826a90f-354e-5f30-9065-25d3ba7272bd"
---

# PrayPure Connect — Critique of Mobile-Native Admin Shell Plan (`docs/admin-site-plan.md`)

**Reviewed Plan:** `docs/admin-site-plan.md` (updated mobile-native Admin shell inside `C:\pp`, subagent `bc-28218184-6bc0-52a8-8e6a-c25487409a0d`)
**Verified Against (Read-Only):** Active mobile app `C:\pp` (PrayPure Connect `0.1.19`, Expo 56 / React Native 0.85) and all 24 canonical Supabase migrations through `20261204120000_distributor_app_and_stock_orders.sql`.

---

## Executive Verdict

The pivot to a **single mobile app (`C:\pp`) with strictly isolated role shells (`AdminDashboard`, `SalesmanDashboard`, `DistributorDashboard`)** is the right architectural response to the user's requirement, and the plan gets several big things right: zero `service_role` in the APK, a separate `company_stock_movements` ledger that insulates `0.1.19` distributor stock, upgrading `Dropdown.tsx` with search, reusing `CalendarGrid.tsx` and `InfoIcon`, and planning a 5-role PGlite isolation test suite.

However, the updated plan still carries **7 P0 blockers** and **9 P1 gaps** — including a broken phase dependency (Phase 1 UI depending on Phase 2 RPCs), an existing `App.tsx` keyboard bug that physically blocks Admin email login on Android, an unprotected persistent super-admin mobile session, a `must_change_password` trap for `0.1.19` users, five stock-accounting/RLS holes, and several leftover desktop patterns that will break on a 360dp portrait phone.

---

## P0 — Critical Blockers (Fix Before Coding or Writing Migrations)

### P0.1 — `SignIn` in `App.tsx` Blocks Admin Email Login & Leaves Super-Admin Sessions Unlocked Forever
- **Blocked login bug (`admin-site-plan.md:21` vs `C:\pp\App.tsx:106`):** The plan states users sign in *"with their mobile number (or admin email) and password,"* yet `C:\pp\App.tsx:106` hardcodes `keyboardType="phone-pad"` on the account `TextInput`! On Android, `phone-pad` **physically prevents typing letters or `@`**, so any email-based admin login cannot even be typed. Also `App.tsx:97` helper text omits admins.
  - **Fix:** Update `SignIn` in Phase 0 to `keyboardType="email-address"` (or `default` / a `Mobile | Email` toggle) and update the helper copy.
- **Unprotected persistent super-admin phone session (`C:\pp\src\api.ts`):** `C:\pp` uses `expo-secure-store` with `persistSession: true` and `autoRefreshToken: true`. Once Admin signs in, anyone who picks up or unlocks that phone has **indefinite, zero-friction super-admin access** (password resets via `admin-auth`, reversing delivered orders, adjusting company/distributor stock, pausing order booking globally, reading all salesman salaries). The plan has **no mobile session lock** at all.
  - **Fix:** Add an Admin app-resume lock (device biometric/PIN via `expo-local-authentication` or an in-app 4-digit Admin PIN after 10–15 min background idle), and require explicit re-confirmation (or password re-entry) before `reset_password`, `order_booking_enabled = false`, `Reverse Delivery`, and `merge_shops`.
- **`admin-auth` Edge Function guardrails:** Explicitly enforce in `admin-auth`: verify JWT via `auth.getUser(jwt)`, verify `profiles.role = 'admin' AND active = true`, block self-deactivation and last-admin deactivation, prevent an admin from resetting *another* admin's password without explicit elevated confirmation, and rate-limit resets. Never revert to raw SQL writes on `auth.users` (`private.create_login` in `20261129140000`) for resets/session revokes.

### P0.2 — Broken Phase Dependency in Section 3.C (Phase 1 UI Requires Phase 2 `stock_orders` RPCs)
- **Plan contradiction (`admin-site-plan.md:502–504`):**
  - **Phase 1** mobile deliverables ship **Admin Orders & Audit** (whose top bar includes `Stock Orders`, line 256) and **Manage -> Distributors** (explicitly listing `stock orders`, line 502).
  - Yet `admin_list_stock_orders`, `admin_process_stock_order`, and the extended `stock_orders` columns are not migrated until **Phase 2** (`202612xx03_company_contractor_stock.sql`, line 503)!
- **Fix:** Either move `stock_orders` approval / rejection / direct dispatch (without contractor source locations yet) into **Phase 1**, or defer all `stock_orders` UI cleanly to **Phase 2** so Phase 1 never ships half-wired buttons.

### P0.3 — `profiles.must_change_password` Will Break or Trap Live `0.1.19` Field Phones
- **Ground truth:**
  - `C:\pp\src\api.ts:1774–1781`: `changeMyPassword()` only calls `auth.signInWithPassword` + `auth.updateUser({ password })`. It **never** touches `public.profiles`.
  - `20261204120000:388–395`: `my_distributor_profile` currently detects starter passwords dynamically via `extensions.crypt(default_pw, enc_pw) = enc_pw` (and does not cover salesmen).
- **Failure mode (`admin-site-plan.md:235, 456, 501`):** Setting `profiles.must_change_password = true` on new/reset accounts means: (a) a user on `0.1.19` who changes their password **never clears `must_change_password`** (trapping them in an endless prompt once upgraded to `0.1.20`), and (b) `0.1.19` completely ignores `must_change_password` for random temp passwords!
- **Fix:** Add a `mark_password_changed()` RPC called inside `changeMyPassword()` in `0.1.20+`, AND store `password_reset_at timestamptz` on `profiles` so server-side checks can detect password updates even from `0.1.19` (without relying on custom triggers on `auth.users`, which hosted Supabase restricts). Update `my_distributor_profile` to check both starter-password `crypt(...)` and the reset flag.

### P0.4 — Five Data-Integrity Holes in `stock_orders` & Company/Contractor Stock Ledger
Inspecting `20261202180000`, `20261204120000`, and `admin-site-plan.md:177–210` reveals five accounting bugs:
1. **Single `stock_orders.source_location_id` contradicts split/partial dispatch (`admin-site-plan.md:177, 202`):** Module 2 supports partial dispatch (`dispatched_units`) and picking a source Warehouse or Contractor per dispatch, yet puts only a single `source_location_id` and `challan_ref` on `stock_orders`! If 30 DZ ship from Contractor A today and 20 DZ ship from Warehouse tomorrow, a single header column overwrites the first shipment's source & challan. **Fix:** Add a child `stock_order_dispatches` table (or link each dispatch batch's `company_stock_movements` rows by `dispatch_id` + `stock_order_id` + `challan_ref`).
2. **`stock_movements.reason` invariant:** `stock_by_distributor_sku` sums *all* rows for `current_stock`, but only buckets `opening`, `received`, `adjustment`, `count`, `delivered`, `delivery_reversed` into summary columns. Crediting distributor stock on stock-order dispatch **MUST** insert `reason = 'received'` (never a new reason string), or `opening + received + adjusted - delivered_out ≠ current_stock`!
3. **`stock_order_lines` has NO `UNIQUE (stock_order_id, product_id)` (`20261204120000:132–139`):** Duplicate SKU lines in one `stock_order` are currently possible and break `dispatched_units` validation and ATP reservation math. Add `UNIQUE (stock_order_id, product_id)` and coalesce duplicates in `place_stock_order`.
4. **In-transit ghost stock, missing `dispatch_reversed` spec & concurrency lock (`admin-site-plan.md:178, 200, 209`):**
   - If Admin dispatches (`company_stock_movements` decrements immediately) and waits for Distributor to tap "Mark Received" before crediting `stock_movements`, those units vanish from **both** company stock and distributor stock while in transit unless you surface an explicit `In-Transit` bucket!
   - `company_stock_movements` includes `'dispatch_reversed'`, but the plan defines no workflow or guardrail for reversing a dispatch (especially if the distributor already received/sold part of it).
   - `admin_process_stock_order` locks only the `stock_orders` row `FOR UPDATE` (line 209) — it must **also** lock `(location_id, product_id)` rows (or take a deterministic transaction advisory lock) so two simultaneous dispatches from the same contractor cannot drive company stock negative.
5. **`0.1.19` Distributor UI breaks on new `stock_orders.status` values:** `C:\pp\src\DistributorStockScreen.tsx` displays `so.status` raw uppercase (`SUBMITTED`, `APPROVED`, `DISPATCHED`, `RECEIVED`, `CANCELLED`). Adding `'rejected'` or `'partially_dispatched'` requires both updating the `CHECK` constraint and shipping friendly status formatting in `DistributorStockScreen.tsx`. Also update `place_stock_order` to honor `product_collections.active` (currently it only checks `p.active`) and clarify whether `order_booking_enabled` should pause distributor `stock_orders` too.

### P0.5 — Shop Soft-Merge & Deactivation Break `retailer_read` RLS, Phone Reuse & Offline Field Orders
1. **`retailer_read` direct `SELECT` dilemma (`20261129210000:103`):** Mobile `getRetailers()` and `getShopsByIds()` query `public.retailers` directly under `retailer_read`. Adding `and r.active` *only* to `list_shops` / `list_shops_in_city` / `nearby_shops` / `my_beat` (`admin-site-plan.md:383`) still leaks merged/inactive shops into `getRetailers()`, whereas adding `and active` inside `retailer_read` breaks `getShopsByIds()` on historical orders for deactivated (non-merged) shops! Fix: keep `retailer_read` allowing inactive rows referenced by visible orders (or pass shop names from order RPCs), while adding `and active = true` to all picker RPCs + `getRetailers()`.
2. **Duplicate-phone lockout after soft-merge:** `save_shop` (`20261202230000`) and `register_retailer` check duplicate phones across `retailers` **without** `and active = true`. Soft-merging a duplicate shop (`active = false`) while keeping its phone will cause future saves of that phone to falsely fail! Update duplicate-phone checks to filter `and active = true`.
3. **Stale/offline Salesman booking onto a merged shop:** `book_order` and `book_field_order` accept `p_retailer` without checking `r.active` or following `r.merged_into_id`. If a salesman opened a shop right before Admin merged it, submitting the order attaches it to a dead `retailer_id`! Fix: in `book_order` / `book_field_order`, resolve `coalesce(r.merged_into_id, r.id)` when merged, and raise a clear error if deactivated without merge.

### P0.6 — Existing Schema Constraints Directly Collide With Planned Admin Features
Three live database rules conflict head-on with features in `admin-site-plan.md`:
1. **`amend_order` locks out Admins when `order_booking_enabled = false` (`20261203140000:185–189`):** Module 8 gives Admin the `order_booking_enabled` kill switch (line 443). Today, flipping it OFF **also blocks Admin from amending orders**! Exempt `private.is_admin()` inside `amend_order`.
2. **`mark_attendance` lets Salesman overwrite Admin's override (`20261129223000:462`):** Module 5 adds `admin_set_attendance` (line 334), but `mark_attendance` runs `on conflict (employee_id, day) do update` with no check on `updated_by` / `override_note`. If Admin marks Ketan `unpaid_leave` or `holiday` today, Ketan tapping `Present` on his phone **silently wipes out Admin's override**! Fix: reject salesman self-update when the row was set/overridden by an admin.
3. **`UNIQUE (order_id, product_id)` (`20261128115019:12`) blocks Module 7's `schemes` feature (line 408, 425):** An order currently **cannot** contain `12 Boxes Rose @ ₹50` AND `1 Box Rose @ ₹0 (Free)` because `(order_id, product_id)` is unique! Do not build `public.schemes` until you decide whether free scheme qty lives in a `free_quantity` column on `order_lines` or whether the unique constraint changes (which also affects `amend_order`, `adjust_order`, and `order_line_changes`).

### P0.7 — 6-Inch Portrait UX & Navigation Ergonomics Failures Still in the Plan
1. **Triple duplication of `Stock Orders` across tabs (`admin-site-plan.md:88–98`):** `Stock Orders` sits in **Tab 2 (`Stock -> Stock Orders`)**, **Tab 3 (`Orders -> Stock Orders`)**, AND **`Manage -> Distributors -> Detail -> Stock Orders`**. `Distributor Stock` also lives in two places. On a mobile app, putting the same screen in two top-level tabs confuses navigation and doubles state/refresh bugs.
   - **Fix:** Keep **Stock Orders exclusively in Tab 2 (`Stock`)** (right next to Company/Contractor ATP needed to fulfill them); keep **Tab 3 (`Orders`) strictly for Retail Orders & Price/Free Audit**; link Distributor Detail's `Stock` / `Stock Orders` rows directly into Tab 2 pre-filtered to that distributor.
2. **Cramped segmented bars on 360dp phones (plus Android 1.15×–1.3× font scaling):**
   - `Company & Contractors | Stock Orders | Distributor Stock` (line 157) — `"Company & Contractors"` is 21 characters and will wrap/overflow a 3-segment top bar on 360dp width. Use short 1-word labels: `Owned` | `Requests` | `Distributors`.
   - 4-segment bars (`Roster | Attendance | Locations | Payouts` on line 305; `SKUs | Collections | Schemes | Price History` on line 398; `Overview | Stock | Stock Orders | Sales & Credit` on line 227) will clip on small Android phones when system font scaling is enabled. Use horizontally scrollable tab chips (`ScrollView horizontal showsHorizontalScrollIndicator={false}`) with `minHeight: 44` instead of forced `flex: 1` 4-up rows.
3. **Leftover desktop components on 360dp screens:**
   - **Shop Merge Modal (line 374):** *"Side-by-side comparison of fields"* clips shop names, addresses, and 10-digit phones in 360dp portrait. Replace with **stacked vertical radio cards** showing *only* fields where Primary and Duplicate differ, plus transfer counts.
   - **Global Audit Log (line 446):** *"tap-to-expand Before/After JSON diff"* is unreadable raw JSON on a phone. Format clean human-readable diffs (matching `OrderHistory.tsx`'s `changeText()`) instead of dumping JSON blobs.
   - **Physical Count form (line 189):** Entering physical counts for 20–30 SKUs on a phone takes 10+ minutes. If Admin accidentally taps Android hardware Back (`BackHandler`), all unsaved counts vanish unless guarded by an unsaved-changes confirm dialog. Also needs an `expected_book_units` concurrency check so a dispatch posted mid-count isn't silently erased when Count saves!

---

## P1 — High-Priority Architecture, Offline, APK & Domain Gaps

### P1.1 — APK Sizing & Native Module Creep (`expo-print`, `expo-sharing`, `expo-file-system`)
- **Ground truth (`C:\pp\package.json`):** The current field APK is exceptionally lean (only 10 runtime deps; **no** `expo-print`, **no** `expo-sharing`, **no** `expo-file-system`, **no** map/chart SDKs).
- **Plan risk (`admin-site-plan.md:84, 267, 278`):** Adding `expo-print` (WebView PDF generation) + `expo-sharing` + `expo-file-system` introduces new native Expo/Gradle modules, grows the APK installed on every salesman's budget Android phone, and requires testing Android `FileProvider` share intents across Android 11–15.
- **Hidden bug in reused `orderSlip.ts` (line 84):** `C:\pp\src\orderSlip.ts` currently **omits `orders.discount`** (unlike `daySheet.ts`)! Reusing it as-is for Admin WhatsApp slips will share wrong totals on discounted orders.
- **Recommendation:**
  - Keep **zero new native map/chart/PDF libraries in Phases 0–2**. Fix `orderSlip.ts` to include `discount`, use built-in React Native `Share.share()` / WhatsApp deep-links for slips & challans, and add `expo-print`/`expo-sharing` **only** if the user explicitly confirms they need PDF/CSV files generated from a phone.
  - Keep GPS trails zero-SDK (chronological timeline + existing `LocationLink` + 1-tap multi-waypoint Google Maps route URL `https://www.google.com/maps/dir/...`).

### P1.2 — Offline / Flaky 4G Safety & `SecureStore` Draft Limits
- **Client-side idempotency (`request_key`):** Ensure every Admin mutation form (`Inward`, `Transfer`, `Wastage`, `Count`, `Dispatch Stock Order`, `Record Payment`, `Record Payout`, `Merge Shops`) generates one client UUID on mount and rotates it **only on server success** (matching `PayoutsScreen.tsx:27` and `StockScreen.tsx:56`), so double-taps or flaky-4G timeouts never double-post stock or payments.
- **Stale-data indicator:** Backgrounded Android apps frequently resume hours later. Show a compact `"Updated <N>m ago"` indicator on `AdminHomeScreen` and `AdminInventoryScreen` (and auto-refresh if stale `> 5m` on `AppState` resume) so Admin never approves/dispatches stock off stale ATP numbers.
- **`SecureStore` size ceiling:** Never persist large Admin multi-SKU batch/count drafts in `C:\pp\src\offlineDraft.ts` (`SecureStore` caps near ~2 KB on Android).
- **Inconsistent `request_key` column types:** `orders`, `shop_visits`, and `employee_payments` use `uuid`, while `stock_orders` (`20261204120000:122`) and proposed `company_stock_movements` (`admin-site-plan.md:200`) use `text`. Standardize new tables explicitly (`uuid` or `text`) and document deterministic suffix handling (`<uuid>:out` / `<uuid>:in` requires `text`, whereas single-row RPCs use `uuid`).

### P1.3 — Missing Daily Operational Feature: 1-Tap WhatsApp Dispatch Challan
- The plan includes WhatsApp sharing for retail order slips (Module 4) and temp passwords (Module 8), but omits **1-tap WhatsApp Dispatch Challan sharing** after fulfilling a distributor `stock_order` or posting a `Contractor -> Distributor` / `Warehouse -> Distributor` transfer! In Indian FMCG operations, immediately forwarding the dispatch note (Source, Distributor, SKU quantities in `DZ`/`Box`, LR/vehicle/challan ref, IST date) to the distributor and transporter on WhatsApp is the primary daily loop.

### P1.4 — Remaining Schema & Verification Traps Found in Migrations
1. **`product_collections.name` has NO `UNIQUE` constraint (`id` is `text`):** Yet `order_mix_lines.collection_name` and `stock_movements.collection_name` couple by text name, and `book_field_order`/`amend_order` assert `count(*) = 1`. Add `UNIQUE (name)` on `product_collections` in Phase 3 (or earlier) and lock collection rename unless run via a dedicated atomic cascade RPC.
2. **`procurement.arrangement` mismatch (`20261128115019:18` vs `admin-site-plan.md:198`):** `procurement.arrangement` allows `('finished', 'job_work')`, whereas the plan adds `'packing'` to `suppliers.arrangement`. Align both constraints if `'packing'` is needed.
3. **`distributor_salesman_visit_days` cross-distributor attendance leak (`20261204120000:563`):** Unions `attendance where status = 'present'` across *all* assigned distributors regardless of `daily_distributor`, so Ravi and Nikesh see Ketan as "worked" on days he worked for Shashank. Worth fixing in the same migration pass while touching attendance.
4. **Extra 4th shell (`<RetailerDashboard />`, `admin-site-plan.md:52`):** Spinning up a separate `RetailerDashboard` adds code and testing surface unless retailers actually hold active logins today. Verify usage first; otherwise keep minimal fallback or freeze `retailer`.
5. **PGlite verification blind spot (`C:\pp-sqltest\run.mjs`):** PGlite validates SQL & RLS cleanly, but **cannot** test the `admin-auth` Edge Function, GoTrue JWT claims, or PostgREST schema-cache exposure (`NOTIFY pgrst, 'reload schema'`). Add a mandatory post-deploy smoke test script for `admin-auth` and PostgREST RPC exposure before cutting an APK release.
6. **Touchscreen fat-finger protection & push-alert clarity:** Make `order_booking_enabled = false`, `Reverse Delivery`, `Merge Shops`, and `Deactivate` require explicit impact-count confirmation + mandatory reason (never a 1-tap toggle). Explicitly confirm whether Phase 1–2 stays pull-to-refresh + tab badges on open (`HomeScreen.tsx:236` notes phone push alerts are not configured) rather than introducing `expo-notifications` prematurely.

---

## P2 — Scope Cuts & Simplifications (Keep `C:\pp` Fast & Shippable)

1. **Remove duplicate `Stock Orders` tab from `Orders`:** Keeps 5-tab mental model crisp (`Home`, `Stock`, `Orders`, `Team`, `Manage`).
2. **Defer `public.schemes` engine:** Blocked by `UNIQUE (order_id, product_id)` anyway; ad-hoc `₹0` free items + `Orders -> Price/Free Audit` already give full visibility.
3. **Defer Distributor Credit/Payments ledger (`public.payments`) & automated Payroll Deduction Estimator:** Unless PrayPure plans to replace Vyapar/Tally inside a phone app, keep Distributors focused on Orders + Stock + Territory, and keep Team focused on Attendance Overrides + manual `Record Payout`.
4. **Defer Bulk Multi-Select Shop Reassignment & Fuzzy Duplicate Scoring:** On a 6" phone, single-shop Edit/Reassign + an **exact 10-digit normalized phone duplicate list** delivers 90% of cleanup with a fraction of the UI complexity.
5. **Defer `expo-print` PDF generation & `backup_runs` mobile screen:** Ship fixed WhatsApp text slips + dispatch challans first (zero new native deps), and replace `backup_runs` (infra concern better checked in Supabase Dashboard) with actionable **Security & Data Hygiene Alerts** (starter passwords, distributors missing phone/login like Mukeshbhai & Nileshbhai, provisional shops awaiting verification).
6. **Defer raw JSON audit diff viewer:** Show concise human-readable before/after sentences instead.

---

## Missing Questions for the User (Not Yet Asked in Plan Section 4)

The plan's 8 questions in Section 4 are strong on domain rules, but miss **5 mobile-specific & release-critical decisions**:

1. **Admin Sign-In Method & Phone Security Lock:**
   Will you sign into Admin mode with a **10-digit mobile number** or an **email address**? (If email, `<SignIn>`'s `phone-pad` keyboard must change in Phase 0.) Because PrayPure Connect keeps you signed in via `SecureStore`, do you want a **fingerprint / device-PIN lock** when opening Admin mode or before sensitive actions (password resets, delivery reversal, pausing order booking)?
2. **Staged APK Rollout Across Roles:**
   Since one APK serves Admin, Salesman, and Distributor, are you comfortable installing new Admin builds (`0.1.20+`) on your phone first while Salesmen & Distributors remain safely on `0.1.19` (guaranteed by additive-only migrations) until verified?
3. **Split Fulfillment of a Single `stock_order`:**
   Can one distributor's `stock_order` be dispatched in **multiple partial shipments from different locations** (e.g., half from Contractor A today, half from Company Warehouse tomorrow), or is each stock order always fulfilled from one source? *(Determines whether `source_location_id` needs a child `stock_order_dispatches` table.)*
4. **WhatsApp Text Challans vs. On-Phone PDF/CSV Exports:**
   Are **1-tap WhatsApp order slips and dispatch challans** (English/Gujarati) enough from mobile, or do you genuinely need **PDF slips and CSV/Excel files exported from your phone** (which adds `expo-print`/`expo-sharing` native modules to the APK)?
5. **Retailer Logins (`role === 'retailer'`):**
   Are any retail shops actively using app logins today, or can we leave `retailer` frozen rather than building a 4th `RetailerDashboard` shell?
