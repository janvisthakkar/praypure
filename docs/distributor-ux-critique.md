---
cursor:
  subagentId: "bc-5d77fe56-3a27-599d-9886-b0075d8462e0"
---

# PrayPure Connect — Distributor Mobile UI/UX & Data-Visibility Critique

**Reviewed surface:** `mobile/App.tsx`, distributor-reachable screens (`HomeScreen.tsx`, `OrdersScreen.tsx`, `TodayScreen.tsx`, `OrderActions.tsx`, `EditOrderScreen.tsx`, `StockScreen.tsx`, `ShopsScreen.tsx`, `ProductsScreen.tsx`, `BookingScreen.tsx`, `NewShopScreen.tsx`, `OnboardingScreen.tsx`, `PeopleScreen.tsx`, `roster.ts`, `api.ts`, `lifecycleApi.ts`), and Supabase RLS/RPC migrations (`supabase/migrations/*`). Strictly read-only audit.  
**Target product bar (intended minimal distributor app):**
* **Navigation:** Minimal role-tailored shell (**Home**, **Orders** with date picker, **Stock** with order-stock in `BX` / `DZ` / `CRD` units, **Profile** with Today / Month / Year order & delivery totals, plus salesman visit-days view).
* **Removed surface:** **No** Shops tab, Products tab, Onboarding, or People & Zones.
* **Rare-use persona:** A busy distributor (e.g., Om, Shashank, Nikesh, Ravi) who opens the app intermittently between dispatch work—often forgetting passwords, needing clear context before acting, and strictly prohibited from seeing any other distributor's data.

---

## 1. Executive Verdict & Top Risks

### Executive Verdict
Right now, **PrayPure Connect has no real distributor product—it simply logs a distributor into the salesman app with two tiles unlocked and a third screen hidden.** As a result, a distributor today gets the worst of both worlds:
1. **Severe data-visibility & account-security exposure:** Any distributor can tap `More -> People and zones` and read **every other distributor's phone number, address, territory, areas, and credit days (`15` vs `30` days)** from a hardcoded client bundle (`roster.ts`), while default passwords follow a predictable `<Name>@1234` template with no change-password or reset flow.
2. **Blind, high-risk order handling:** On `Home`, `Latest orders` lets a distributor tap **Accept**, **Decline**, or **Mark delivered** (which permanently deducts stock) on cards that show **zero product lines, zero ₹ amounts, and zero shop phone/area**.
3. **Scattered & missing core distributor features:** `Stock` is buried in a Home tile instead of a tab; ordering stock from PrayPure (`replenishment`) is hidden inside a shop-booking flow with no Carton (`CRD`) unit; `Orders` lacks a date picker; `Profile` with Today/Month/Year totals doesn't exist; and salesman visit-days are blocked at the database layer.

---

## 2. Ranked List of Issues & Recommendations

Issues are ranked **P0 (Critical Security / Privacy / Data Integrity)** -> **P1 (Core Usability & Target-Architecture Mismatch)** -> **P2 (Rare-Use Friendliness & Polish)**.

---

### P0 — Data-Visibility Leaks, Security & Irreversible Mistakes

#### 1. [P0 — DATA LEAK] `More -> People and zones` Exposes Every Other Distributor's Details & Credit Terms (`App.tsx:114`, `PeopleScreen.tsx:17–44`, `roster.ts:31–126`)
* **What happens today:** `mobile/App.tsx:114` only hides `People and zones` from `salesman` (`{salesman ? null : <Button label="People and zones" ... />}`). Every signed-in distributor can open `PeopleScreen.tsx`, which renders the hardcoded `distributors` and `salesmen` arrays from `mobile/src/roster.ts`.
* **What leaks:**
  * Competitor distributors' **names, business names, personal mobile numbers, street addresses, territories, area lists, start dates, assigned salesmen, and credit days** (`15 days credit` vs `30 days credit` at `roster.ts:40, 51, 63, 74` and `PeopleScreen.tsx:20`).
  * Salesmen's **personal mobile numbers, joining dates, working hours, and weekly off** (`PeopleScreen.tsx:30–37`).
  * Even though `showPay` hides salaries in the UI for non-admins (`App.tsx:97`), **salesmen's exact monthly salaries (`₹16,000`, `₹13,000`), daily allowances (`₹150`, `₹100`), and `₹2,00,000` target** (`roster.ts:102–125`) are compiled directly into the APK's JS bundle.
* **Fix:** Remove `People and zones` for all non-admin roles (`profile.role === 'admin'` only), and delete static `roster.ts` data from the client bundle (fetch admin roster from an admin-only RPC instead).

#### 2. [P0 — SECURITY] Predictable `<Name>@1234` Passwords, No First-Login Password Change, & Zero Recovery Flow (`20261203130000_distributor_logins.sql:22–88`, `App.tsx:31–72`)
* **What happens today:**
  * `private.default_login_password(d.name)` generates `<FirstCapNoSpaces>@1234` (e.g., `Om@1234`, `Shashank@1234`, `Ravithakkar@1234`, `Nikeshshah@1234`). Anyone who knows a distributor's mobile number and name (both visible in `roster.ts` or WhatsApp order slips!) can log straight into their account.
  * There is **no forced password change on first login**, **no "Change password" option** anywhere in the app, and **no "Forgot password?" path** on `SignIn` (`App.tsx:56–70`).
* **Fix:**
  * Replace static `<Name>@1234` provisioning with per-account random temporary passwords (or OTP/magic login).
  * Add a `"Change password"` flow in `Profile`/`More` (prompting once after first login with a default password), and add a clear `"Forgot password? WhatsApp/Call PrayPure Support"` action on `SignIn` (`App.tsx:56–70`).

#### 3. [P0 — DATA LEAK] `list_city_areas` & `cities` / `city_areas` Expose Areas of Other Distributors (`20261202230000_cities_and_city_areas.sql:64–115`)
* **What happens today:** `city_read` and `city_area_read` allow `SELECT` for any authenticated user, and `public.list_city_areas(p_city)` unions `retailers.area` across **all** rows in `public.retailers` without filtering by `distributor_id`. Any distributor opening `ShopsScreen` (`ShopsScreen.tsx:130–139`) or `BookingScreen` (`BookingScreen.tsx:1009–1017`) sees the complete list of areas served by all other distributors.
* **Fix:** Remove `Shops` and shop booking for distributors in the client UI, AND scope `list_city_areas` (and `areas` reads) for `role = 'distributor'` strictly to areas linked to that distributor's own retailers/territories (or restrict `list_city_areas` to `admin` / `salesman`).

#### 4. [P0 — BLIND ACTIONS] `Home` "Latest orders" Lets Distributors Accept or Mark Delivered Without Seeing Items or ₹ Totals (`HomeScreen.tsx:315–334`, `OrderActions.tsx:86–94`)
* **What happens today:** On `Home`, each `Latest orders` card displays only `shop`, `status`, `date · units · salesman`, `note`, `location`, and **full `OrderActions` (`Accept`, `Decline`, `Mark delivered`, `Edit ✎`, `Cancel 🗑`)**. It does **not** render the line items (`order_lines` / `order_mix_lines`), line prices, discount, shop phone, shop area, or ₹ total (`order_inbox` SQL at `20261203140000` / `20261202180000:1076–1095` doesn't even return `amount` or `lines`!).
* **Why it hurts:** A distributor tapping `Mark delivered` from Home permanently deducts SKU stock (`change_order_status('deliver')` at `20261202180000:281–296`) without seeing *which* items or *what* price/total are on the bill, and without checking if stock is actually available.
* **Fix:** On Home, `Today's orders` / `Latest orders` cards should show **item summary + ₹ total + shop area/phone** and open the order detail (or expand inline to show numbered items) before `Mark delivered`, or show a concise SKU breakdown inside the confirmation dialog.

---

### P1 — Core Usability & Intended Minimal Architecture Gaps

#### 5. [P1 — WRONG NAV / FEATURE BLOAT] Distributors Still See the Full 5-Tab Salesman App (`App.tsx:74–137`, `HomeScreen.tsx:237–260`)
* **What happens today:**
  * Bottom tabs for a distributor are `['Home', 'Shops', 'Orders', 'Products', 'More']` (`App.tsx:134–136`).
  * `Home` Quick Actions (`HomeScreen.tsx:237–247`) show `Take order`, `New shop order`, `Add dealer`, `Today's orders`, and `Stock`.
  * `More` (`App.tsx:85, 108–118`) exposes `＋ Onboard a shop` (`OnboardingScreen.tsx` allowing `registerRetailer` + login creation) and `People and zones`.
  * `ProductsScreen.tsx` (`ProductsScreen.tsx:24–42`) even mounts an active `orderCart` bar (`bookingEnabled`) allowing a distributor to start retail orders from the `Products` tab.
* **Confusing price-context trap:** On the `Products` tab, `catalogue()` (`20261128120224:1`) returns **distributor trade prices**, whereas inside `Adjust order` (`EditOrderScreen.tsx:26`), `order_catalogue(orderId)` (`20261203140000:106`) returns **retailer shop prices** for retail orders—with zero badge indicating `"Trade rate"` vs `"Shop rate"`.
* **Fix:** Lock the distributor role to the intended 4-tab minimal shell:
  * **`Home`**: Today's orders summary (pending count + ₹), Stock alerts (low/out-of-stock SKUs), Latest orders.
  * **`Orders`**: Unified order inbox + history with date picker & status filters.
  * **`Stock`**: Current stock + movements + **"Order stock"** (`replenishment`) in `BX` / `DZ` / `CRD`.
  * **`Profile`**: Business info, own totals (Today / Month / Year orders & delivered), Salesman visit days view, Change password, Sign out.
  * Remove `Shops`, `Products`, `BookingScreen` (retail), `NewShopScreen`, `OnboardingScreen`, and `PeopleScreen` from the distributor navigation tree.

#### 6. [P1 — MISSING FLOW & UNIT] Stock Tab Is Buried & Lacks "Order Stock" (`BX` / `DZ` / `CRD` Units) (`HomeScreen.tsx:245`, `StockScreen.tsx`, `format.ts:169–193`)
* **What happens today:**
  * `Stock` is hidden behind a Home Quick Action tile (`HomeScreen.tsx:245`) rather than a bottom tab.
  * `StockScreen.tsx` only logs *manual warehouse entries* (`Received`, `Opening`, `Count`, `Adjust`) and reorder levels. To actually **place a replenishment stock order** to PrayPure, a distributor has to tap `Take order` -> notice the `Shop order | Stock order` segmented toggle (`BookingScreen.tsx:981`) -> build a cart.
  * **No `CRD` (Carton) unit anywhere:** The DB schema defines `products.carton_quantity` (`20261128115019:7`), **but `getCatalogue()` (`20261128120224:1`) doesn't select `carton_quantity`, and `format.ts:169` hardcodes `LineUnit = 'box' | 'dozen'` (`1` or `12`).** Distributors ordering factory stock think in **Cartons (`CRD`)**, **Boxes (`BX`)**, and **Dozens (`DZ`)**.
  * **Stock UX friction in `StockScreen.tsx`:**
    * `"Stock by SKU"` (`lines 257–293`) has no search bar or collection filter—with 30+ SKUs, finding one fragrance requires scrolling past every card.
    * `Set reorder level` (`line 140`) silently multiplies by `12` if the collection's natural unit is `dozen`, with no live preview (`"2 DZ = 24 units"`).
    * No stock check or low-stock warning appears when a distributor accepts/delivers a shop order or adds items in `Adjust order` (`OrderActions.tsx`, `EditOrderScreen.tsx`)—delivering when stock is `0` silently drives stock negative (`-5 Boxes`).
* **Fix:** Promote `Stock` to a primary tab with two clean modes: **Current Stock** (with search/collection filter + quick `Receive / Count / Adjust`) and **Order Stock** (direct replenishment order to PrayPure supporting `BX`, `DZ`, and `CRD` mapped via `products.carton_quantity`). Surface low/insufficient stock warnings when viewing or delivering pending orders.

#### 7. [P1 — SPLIT ORDERS & MISSING DATE PICKER] `Orders` Tab Has No Date Picker, Status Filter, or Search (`OrdersScreen.tsx` vs `TodayScreen.tsx`)
* **What happens today:**
  * `OrdersScreen.tsx:130–137` (the permanent `Orders` tab) only offers `All` and `Today` chips—**no date picker, no status filter (`Placed`, `Accepted`, `Delivered`, `Declined`), no shop/salesman search, and no WhatsApp share.**
  * Meanwhile `TodayScreen.tsx:96–101` (hidden behind Home -> `Today's orders`) has `◀ Day / Today / Day ▶` + `Show open orders (all days)`, **still lacks a real calendar/date picker** (checking orders from 20 days ago requires tapping `◀ Day` 20 times, waiting for a network fetch on each tap!), and defaults to showing a full `Copyable text` dump (`line 202`) plus `Visits` (which is always empty for distributors).
  * `OrdersScreen.tsx` and `HomeScreen.tsx` (`Latest orders`) do not share state: accepting/delivering an order in `OrdersScreen` leaves `Home` showing stale pending counts until `Home` is remounted or manually refreshed.
* **Fix:** Replace the split with one unified **`Orders` tab** featuring a **date picker (calendar jump + `Today` / `Open` / `All` quick pills)**, status chips (`Waiting`, `Accepted`, `Delivered`), shop/salesman search, pull-to-refresh (`RefreshControl`), and per-order WhatsApp slip sharing.

#### 8. [P1 — `Adjust order` GAPS] Distributor Order Adjustment UX Traps (`EditOrderScreen.tsx:228–355`)
* **What happens today (when `profile.role === 'distributor'`):**
  * **No quantity stepper in `This order` review (`lines 261–291`):** To change a quantity or remove an item after tapping `Review ↓`, the distributor must scroll back up into `ProductBrowser` and hunt through collapsed collections.
  * **No `"Make free ₹0"` button on Mix lines in review (`lines 292–313`):** Individual SKU lines have `"Make free ₹0"`, but Mix lines only get a compact `PriceField` without the 1-tap free toggle.
  * **No note/reason field for adjustments (`line 347`):** `adjusting ? null : <TextInput ...>` hides the note field for distributors, and `adjustOrder` (`lifecycleApi.ts:72–86`) doesn't pass `p_note` even though the SQL RPC `public.adjust_order(..., p_note default null)` (`20261203140000:472`) supports it! So a distributor who swaps/drops an out-of-stock fragrance cannot record *why* for the salesman.
  * **No change summary before saving:** Tapping `Save changes` doesn't confirm `"Old total ₹1,450 -> New total ₹1,320 (2 items changed)"`.
* **Fix:** Add `QuantityStepper` and Mix `"Make free ₹0"` to Review, wire an optional `"Adjustment note"` (`p_note`) for the salesman, and show a before/after diff summary before committing `adjustOrder`.

#### 9. [P1 — MISSING PROFILE & TOTALS] No Distributor Profile or Own Order/Delivery Totals (`App.tsx`, `ProfileScreen.tsx`)
* **What happens today:** `ProfileScreen.tsx` is an orphaned, salesman-only screen (`employees` data) never wired into `App.tsx`. A distributor has **nowhere** to see:
  * Their registered profile (Name, Business name, Mobile number, Territory, Credit days, Assigned salesmen).
  * Their own **Order & Delivery totals** for **Today**, **This Month**, and **This Year** (total orders, delivered count, ₹ value, pending value).
* **Fix:** Build a dedicated **`Profile` tab** for distributors showing account details + a 3-column summary card (**Today / Month / Year**: Orders placed vs. Delivered in count & ₹) backed by a distributor-scoped SQL RPC (`my_distributor_summary`).

#### 10. [P1 — MISSING SALESMAN VISIT DAYS] Distributors Cannot See Assigned Salesmen's Market Visit Days (`20261203140000:602–606`, `20261128115152:17`)
* **What happens today:**
  * In `day_sheet` (`20261203140000:602–606`), `shop_visits` is filtered to `actor.role = 'admin' or (actor.role = 'salesman' ...)`—distributors receive an empty `visits: []` array.
  * `attendance` (`20261128115152:17`) uses `private.is_employee(employee_id)`—distributors cannot see which days their assigned salesman worked in their territory vs. took leave.
* **Fix:** Add a privacy-safe RPC (`distributor_salesman_days`) returning **only** for salesmen actively assigned (`sales_assignments.status = 'active'`) to that distributor: date, salesman name, working/visit-day status (and optionally shop-visit count/areas for that distributor's territory—**without** leaking raw GPS trails, salary, or visits done for other distributors). Surface this cleanly as a calendar/list inside `Profile` or `Home`.

---

### P2 — Rare-Use Friendliness, Mobile Ergonomics & Reliability

#### 11. [P2 — RARE-USE FRIENDLINESS] Login & Cold-Open Friction (`App.tsx:31–72`, `HomeScreen.tsx:229–235`)
* **Keyboard & visibility traps on `SignIn` (`App.tsx:57–67`):**
  * `onSubmitEditing={() => void submit()}` on the Mobile number input (`line 63`) tries to submit with an empty password instead of focusing the Password input.
  * No **Show/Hide password** toggle on `secureTextEntry` (`line 65`), painful for someone typing `Nikeshshah@1234` in sunlight once a week.
  * `KeyboardAvoidingView` sets `behavior={Platform.OS === 'ios' ? 'padding' : undefined}` (`line 57`), doing nothing on Android.
* **No push alerts or unread badges:** `HomeScreen.tsx:232` warns *"Phone alerts are not set up"*. For an intermittent user, adding push notifications (or a clear pending-order badge on the `Orders` tab + `"Call salesman"` tel: link inside order cards) prevents missed dispatches.
* **Empty-state reassurance:** When `Latest orders` is empty (`HomeScreen.tsx:317`), `"No orders are visible yet"` sounds like an error; change to *"No orders yet today. New orders from your salesman will appear here."*

#### 12. [P2 — ERGONOMICS & POLISH] Android Back, Pull-to-Refresh, Destructive Buttons & Copy
* **Zero `BackHandler` support:** Pressing Android's hardware Back button or edge-swiping from `EditOrderScreen`, `StockScreen`, `TodayScreen`, or `More` sub-pages exits the app instead of navigating back.
* **No `RefreshControl` on any list:** Distributors checking whether a salesman just submitted an order have to tap `"Refresh"` at the bottom of `Latest orders` (`HomeScreen.tsx:333`) or switch screens; `OrdersScreen` and `StockScreen` lack pull-to-refresh altogether.
* **Flat button hierarchy (`OrderActions.tsx:88–93`):** On `Home` and `Orders`, `Decline` uses `quiet` (bright yellow `#f5d392`), the exact same styling used for `Cancel`, `Refresh`, and `Back`—there is no subtle outline/secondary style. Also, `OrderActions` `mode` (`Decline`/`Cancel`) swaps into an unfocused multiline input with no keyboard scroll-into-view.
* **Developer error leaks (`lifecycleApi.ts:12–15`):** Errors like *"This needs the order lifecycle database update, which has not been applied yet"* or `"This login is not linked to a distributor"` (`StockScreen.tsx:170`) expose internal implementation terms to business partners.

---

## 3. Summary Checklist Against Intended Distributor App

| Area | Current State in `mobile/` | Target State Required |
|---|---|---|
| **Bottom Tabs** | `Home`, `Shops`, `Orders`, `Products`, `More` | `Home`, `Orders`, `Stock`, `Profile` |
| **Home** | Hero banner, 5 Quick Actions (incl. Shop/Dealer booking), blind `Latest orders` | Today's orders summary, Stock status/alerts, actionable `Latest orders` (with items + ₹) |
| **Orders** | Split across `Orders` tab (`All`/`Today` only) & `TodayScreen` (`◀ Day / Day ▶`) | Unified `Orders` tab with real **date picker**, status filter, search, item preview, `Accept`/`Decline`/`Adjust`/`Deliver` |
| **Stock** | Hidden Home tile; manual ledger only; no `CRD` unit; booking stock hidden in `BookingScreen` | Dedicated `Stock` tab with **Order stock (`BX` / `DZ` / `CRD`)** + current stock search & low-stock alerts |
| **Profile** | Missing (`ProfileScreen.tsx` orphaned & salesman-only) | Own totals (**Today / Month / Year** orders & delivered), business info, **Salesman visit days**, Change password |
| **Data Isolation** | `PeopleScreen` + `roster.ts` leaks **all** competitors' phones/addresses/credit days; `list_city_areas` leaks all areas | Strictly zero visibility into other distributors, territories, retail onboarding, or salesman salaries |
| **Auth / Rare-Use** | Predictable `<Name>@1234`, no password change, no forgot-password help, broken Mobile Enter key | Per-user temp password + first-login change prompt, Show/Hide password, Forgot-password support link |
