---
cursor:
  subagentId: "bc-28218184-6bc0-52a8-8e6a-c25487409a0d"
---

# PrayPure Connect — Mobile-Native Admin Shell Architectural & UX Plan (`C:\pp`)

**Prepared from read-only inspection of:**
- Active mobile app codebase at `C:\pp` (PrayPure Connect `0.1.19`, Expo 56 / React Native 0.85 / React 19 / `@supabase/supabase-js` 2.119.2)
- Canonical Supabase migrations at `C:\Users\Janvi Thakkar\OneDrive\Documents\ChatGPT\praypure application\supabase\migrations` (all 24 migrations through `20261204120000_distributor_app_and_stock_orders.sql`)
- Project UX preferences (`preferences.md`) and mobile UX critiques (`salesman-ux-critique.md`, `distributor-ux-critique.md`)

**Zero repository files or Supabase objects were modified during planning.**

---

## 0. Ground-Truth Baseline & Non-Negotiable UX Standards

### Core Architectural Decision (User Direction)
**One mobile app (`C:\pp`), strictly role-based UI on login — NO separate website.**
When a user signs into PrayPure Connect with their mobile number (or admin email) and password, `Connector()` in `C:\pp\App.tsx` routes them into one of three cleanly isolated shells based on `profiles.role`:
1. **`salesman`** -> Dedicated **`SalesmanDashboard`** (5-tab field shell with all admin-only tools removed).
2. **`distributor`** -> Existing **`DistributorDashboard`** (minimal 4-tab shell shipped in `0.1.19`: `Home`, `Orders`, `Stock`, `Profile` — stays completely untouched).
3. **`admin`** -> Brand-new dedicated **`AdminDashboard`** (5-tab mobile-native operations & management shell inside `C:\pp` covering Company & Contractor Stock, Distributors & Stock Orders, Orders & Audit, Salespeople/Attendance/Locations/Payouts, Dealers/Shops & Cities/Areas, Products & Pricing, and Settings/Password Resets/Audit).

### Non-Negotiable Mobile UX & Domain Rules (Enforced on Every Admin Screen)
1. **Searchable `<Dropdown>` for All Growing Lists:** Distributors, Cities, Areas, Salesmen, Contractors, Shops, Collections, and SKUs MUST ALWAYS use an upgraded searchable `<Dropdown>` (or `<MultiDropdown>`) modal sheet—**never** wrapping button/chip rows. Fixed short enums (e.g., 3–5 status filters, `Box` / `DZ` toggle, `Active` / `Archived` switch) may use compact segmented controls.
2. **Unit Standards (`DZ` and `Box`):** Always label dozens as **`DZ`** (never `"Dozen"`) in English UI. Every product row across stock, fulfillment, orders, and catalog MUST include a **`DZ` / `Box` switch** (`1 DZ = 12 Boxes`). Carton metadata (`products.carton_quantity`) remains **nullable** and optional until carton sizes are confirmed.
3. **Compact Floating `(i)` Popups:** Reuse `InfoIcon` from `C:\pp\src\ui.tsx`—compact floating overlay positioned near the `(i)` icon that auto-closes after **10 seconds** or on outside tap, never expanding inline inside a card.
4. **Mobile-First Layout & Input Ergonomics:**
   - **Cards, vertical lists, bottom/modal sheets, and drill-down screens** instead of wide multi-column desktop tables (zero horizontal table scrolling!).
   - **`useKeyboardHeight()`** (already in `C:\pp\src\ui.tsx`) + `KeyboardAvoidingView` + `keyboardShouldPersistTaps="handled"` on every form and modal so inputs and Submit buttons stay above the Android soft keyboard.
   - **Android Hardware `BackHandler` stack:** Every modal, drill-down screen, and sub-view cleanly intercepts hardware Back (`Detail -> List -> Tab -> Home -> exit`), matching `DistributorDashboard`, `More`, `BookingScreen`, and `EditOrderScreen`.
   - **48dp minimum tap targets**, brand palette from `C:\pp\src\format.ts` (`#563b32` brand brown, `#38251e` ink, `#faf5e9` canvas, `#fffcf6` paper, `#c7ae95` outline, `#f5d392` accent, `#1f6b33` ok, `#9a5b13` warn, `#9a2a23` error).
5. **Indian Phone, Currency & Timezone Discipline:**
   - Strict 10-digit Indian mobile validation (`validateIndianPhone` / `phoneValidationHint` already in `C:\pp\src\format.ts`), login identity `<10digits>@phone.praypure.local`.
   - All Today / Month / Year boundaries computed server-side in **`Asia/Kolkata` (IST)**.
   - Currency formatted via `money` (`en-IN`, `₹1,25,000`).

---

## 1. Unified Mobile Architecture, Role Isolation & Rollout

### A. Role Routing inside `C:\pp\App.tsx`

Currently (`0.1.19`, lines 667–668 of `C:\pp\App.tsx`), `DistributorDashboard` has its own shell, while `admin`, `salesman`, and `retailer` all share a single catch-all `Dashboard` component (with conditional `if (admin)` and leftover `if (distributor)` branches scattered across `App.tsx`, `HomeScreen.tsx`, `More`, `OnboardingScreen.tsx`, and `OrdersScreen.tsx`).

**Target routing in `Connector()` (`C:\pp\App.tsx`):**
- `profile.role === 'admin'` -> `<AdminDashboard />`
- `profile.role === 'distributor'` -> `<DistributorDashboard />` *(unchanged from `0.1.19`)*
- `profile.role === 'salesman'` -> `<SalesmanDashboard />` *(cleanly focused on field sales)*
- `profile.role === 'retailer'` -> `<RetailerDashboard />` *(lightweight 4-tab view preserved if any shop logins exist)*

### B. Exact Separation: What Stays on `salesman` vs. What Moves to `admin` Only

| Screen / Feature in `0.1.19` | `salesman` (`SalesmanDashboard`) | `admin` (`AdminDashboard`) | Notes |
|---|---|---|---|
| **Bottom Tabs** | `Home` · `Shops` · `Orders` · `Products` · `More` | `Home` · `Stock` · `Orders` · `Team` · `Manage` | Completely separate navigation trees. |
| **`HomeScreen` Quick Actions** | `Take order`, `New shop order`, `Add dealer`, `Today's orders` | Replaced by Admin Executive Dashboard (KPIs, Alerts, Pending Stock Orders, Team Snapshot) | **Removed from Salesman:** `Stock` tile, `Admin` card (`Team locations today`, `Onboard salesman/distributor/shop`), and dead `distributor` hero/inbox code. |
| **`HomeScreen` Field Cards** | `Today's sales`, `Today's beat` (+ `Log a visit`), `Distributor for today`, `Attendance` | Not shown (Admin does not take a daily beat or self-mark field attendance) | Salesman Home becomes cleaner and faster to load. |
| **`PeopleScreen` ("People & zones")** | **REMOVED** (hidden & unmounted) | Upgraded into `Team` tab + `Manage -> Distributors` | Never visible to salesmen. |
| **`PayoutsScreen` ("Record a payout")** | **REMOVED** (hidden & unmounted) | Upgraded into `Team -> Payouts` | Salesman only sees own read-only `My pay & payouts` (`PayScreen`). |
| **`TeamLocationsScreen`** | **REMOVED** (`extra === 'team'` deleted) | Upgraded into `Team -> Locations` (with date picker & trail timeline) | Admin-only visibility. |
| **`StockScreen`** | **REMOVED** (`extra === 'stock'` deleted) | Upgraded into `Stock -> Distributor Stock` alongside Company & Contractor Stock | Salesman has no stock management role. |
| **`OnboardingScreen`** | **Scoped to Shop-only (`dealer`)** — no salesman/distributor picker, or routed through `NewShopScreen` + optional shop login | Full create/edit/deactivate/reset inside `Team` (Salesmen), `Manage -> Distributors`, and `Manage -> Shops` | Salesman can still onboard a new shop on their beat, never a salesman or distributor. |
| **`OrdersScreen` Admin Overrides** | View/repeat own orders; edit only `pending` orders | Full cross-team multi-filter, inline audit log, status overrides including `Reverse Delivery` | Server RLS + UI role gating both enforce this. |
| **Background GPS Tracking (`useTracking`)** | Runs for `salesman` (during working hours, non-holiday, non-leave) | **Disabled** for `admin` (Admin shell never mounts `useTracking` or `TrackingConsent`) | Avoids unnecessary location prompts on owner's phone. |

### C. Security, Auth & Edge Function Boundary (Zero `service_role` in APK)
1. **All Business Data:** Authenticated user JWT + publishable key (`sb_publishable_...`) calling `private.is_admin()`-guarded RLS policies and `SECURITY DEFINER` RPCs (`set search_path = ''`, idempotent `request_key`).
2. **Privileged Supabase Auth Operations** (creating new admin/user accounts with secure temp passwords, resetting any user's password, revoking active sessions, updating login phone number, fetching `last_sign_in_at`): Executed **exclusively** inside one locked-down **Supabase Edge Function (`admin-auth`)** called via `supabase.functions.invoke('admin-auth', { body })`. The function verifies the caller's JWT belongs to an active `profiles.role = 'admin'` user, performs the `auth.admin.*` call, and appends a row to `public.admin_audit_logs`.
3. **Zero Breakage to Live `0.1.19` Field APKs:**
   - All SQL migrations are **strictly additive**—never rename/drop columns or break signatures of existing RPCs used by salesmen and distributors on `0.1.19`.
   - Keep `public.stock_movements` and `public.stock_levels` dedicated strictly to **distributor stock** so `distributor_stock()`, `stock_by_distributor_sku`, and `0.1.19` distributor screens are 100% insulated. Introduce dedicated `stock_locations`, `company_stock_movements`, and `company_stock_levels` for PrayPure's company warehouse & contractor-held inventory.
   - Because Admin lives inside `C:\pp`, **upgrading the APK rolls out Admin while keeping Salesman and Distributor 100% backward-compatible with older `0.1.19` phones still in the field** during transition.

### D. Shared Mobile Admin Primitives (Built on `C:\pp\src\`)
1. **Upgraded Searchable `<Dropdown>` (`C:\pp\src\Dropdown.tsx`):** Add `searchable?: boolean` (enabled automatically for all growing lists: Distributors, Cities, Areas, Salesmen, Contractors, Shops, Collections, SKUs) rendering a top `TextInput` inside the existing centered modal sheet + `FlatList` with `keyboardShouldPersistTaps="handled"` + empty-match state. Add a companion `<MultiDropdown>` for multi-area / multi-distributor selection.
2. **Reusable `<UnitToggle>` (`Box` | `DZ`):** Compact pill switch reused on every product row across Stock, Fulfillment, Orders, and Catalog. Always displays `"DZ"` (never `"Dozen"`).
3. **Reusable `<InfoIcon>` (`C:\pp\src\ui.tsx`):** Already implements the 10-second auto-closing floating overlay near the icon—reuse everywhere contextual explanations or per-contractor breakdowns help.
4. **Reusable `<ConfirmSheet>`:** Modal confirmation dialog with optional/mandatory reason `TextInput` (`useKeyboardHeight`-aware) for high-impact actions (Reverse Delivery, Reject/Cancel Stock Order, Wastage/Adjustment, Deactivate Account, Merge Shops).
5. **Reusable `<FilterSheet>`:** Slide-up/centered modal sheet holding cascading searchable `<Dropdown>` filters + `CalendarGrid` date range picker + `Clear All` / `Apply` footer, triggered by a compact `Filters (N)` bar pill so screens never clutter with stacked filter rows.
6. **Native Share & Export Helper:** Reuses `C:\pp\src\orderSlip.ts` (English & Gujarati WhatsApp slips) via React Native `Share.share` / `Linking.openURL('https://wa.me/...')`, plus CSV export (and optional HTML->PDF slip via `expo-print` + `expo-sharing`) saved to cache and shared directly to WhatsApp, Email, or Files on Android.

### E. Admin Shell Navigation Structure (`AdminDashboard`)

```
AdminDashboard (5 Bottom Tabs — 48dp height, identical bar style to DistributorDashboard)
├── 1. Home      -> Executive Dashboard (Sales Today/Month/Year, Pending Stock Orders, Stock Alerts, Team Today, Audit Feed)
├── 2. Stock     -> Segmented Top Bar: [ Company & Contractors ] | [ Stock Orders ] | [ Distributor Stock ]
├── 3. Orders    -> Segmented Top Bar: [ Retail Orders ] | [ Stock Orders ] | [ Price/Free Audit ]
├── 4. Team      -> Segmented Top Bar: [ Roster ] | [ Attendance ] | [ Locations ] | [ Payouts ]
└── 5. Manage    -> Management Hub (MoreCard stack with live badge counts):
                    ├── Distributors (Directory, Detail, Territory, Stock, Stock Orders, Credit & Payments)
                    ├── Shops & Geography (Shops CRUD, Reassign, Duplicate Merge + Cities & Areas CRUD)
                    ├── Products & Pricing (SKUs, Collections, Price History, Schemes & Free-Item Rules)
                    └── Settings, Roles & Audit (Accounts, Password Resets, App/Tracking Flags, Audit Logs, Backups/RLS, Sign Out)
```

---

## 2. Screen-by-Screen Detailed Specification (All 8 Operational Modules)

---

### Module 1: Dashboard / Home (`AdminHomeScreen` — Tab 1 `Home`)

#### Purpose & Primary User Flows
Give the owner an instant 10-second mobile pulse on revenue & deliveries (Today / Month / Year), pending distributor stock requests, stockouts at company/contractors and distributors, and today's field team attendance & GPS activity—with 1-tap deep-links into every action screen.

#### Layout, Filters & Controls
- **Header:** Greeting (`Good morning, <Admin>`), IST Today date (`Tue, 2 Dec`), compact **Distributor Scope `<Dropdown>`** (searchable: `All distributors` or one specific distributor), and a pull-to-refresh (`RefreshControl`) on the `ScrollView`.
- **Card 1 — Sales & Deliveries (Segmented Period Switch: `Today` | `Month` | `Year`):**
  - Compact `(i)` popup explaining IST boundaries and exclusion of cancelled/declined orders.
  - Large primary KPI: **Net Retail Booked ₹** (`orders` count) + **Delivered ₹** (`delivered` count & fulfillment %).
  - Secondary row: **Distributor Stock Orders Dispatched ₹** (`count`).
  - Tap `"View orders →"` jumps directly to Tab 3 (`Orders`) pre-filtered to that period.
- **Card 2 — Actionable Alerts (2×2 Tap-Tile Grid, matching `HomeScreen` tile ergonomics):**
  1. **Pending Stock Orders** (count + trade ₹ + oldest age) -> jumps to `Stock -> Stock Orders`.
  2. **Company / Contractor Stock** (`Low` + `Out` SKU counts) -> jumps to `Stock -> Company & Contractors` (`Alerts` filter).
  3. **Distributor Stock Alerts** (`Low` + `Out` across network) -> jumps to `Stock -> Distributor Stock` (`Alerts` filter).
  4. **Aging Retail Orders** (`pending > 24h` count) -> jumps to `Orders` (`Pending + Aging`).
- **Card 3 — Pending Distributor Stock Orders Preview (top 3 oldest):**
  - Compact cards (Distributor, Date, SKU count, Trade ₹, `Review →`) so urgent dispatches are 1 tap from Home.
- **Card 4 — Today's Salesman Attendance & Active Location Status:**
  - Summary pills: `Present`, `Leave / Off`, `Unmarked`, `GPS Active (<30m)`.
  - Compact rows per active salesman: Name, Attendance badge, Today's Orders & ₹, Last Ping freshness dot (`<30m` green / `30–90m` amber / `>90m` gray). Tapping a row opens that salesman's **Day Trail** in Tab 4 (`Team -> Locations`). Includes `(i)` popup explaining working-hours GPS rules.
- **Card 5 — Recent Audit Highlights (latest 6 events):**
  - Price edits, `₹0` free items, delivery reversals, stock adjustments, new stock orders—with `"Full Audit Log →"` deep-link.

#### Forms, Validations & States
- Read-only command screen; pull-to-refresh + section-level `Feedback` / `ListError` with inline `Retry` so one failing widget never blocks the rest.
- Clean empty states (e.g., *"No pending distributor stock orders — all caught up."*).

#### Database Mapping
- **Reuse:** `public.team_locations(p_day)`, `public.stock_restock_summary`, `public.orders`, `public.stock_orders`, `public.order_line_changes`, `public.order_status_history`.
- **New RPCs (`private.is_admin()`):**
  - `admin_dashboard_summary(p_distributor uuid default null)`: returns Today/Month/Year booked & delivered totals, stock-order totals, pending counts, aging pending retail count, company/contractor alert counts, and distributor alert counts in one round-trip.
  - `admin_recent_audit_feed(p_limit int default 10)`.
- **RLS:** Strictly `private.is_admin()`.

#### Edge Cases & Audit Requirements
- IST date rollover computed in SQL via `timezone('Asia/Kolkata', now())::date`.
- Net sales formula matches `my_distributor_profile` (`greatest(0, lines + mix - discount)`).
- Salesmen on their configured `weekly_holiday` show `"Weekly Off"` instead of alarming `"Unmarked"`.

---

### Module 2: Company & Contractor Stock (`AdminInventoryScreen` — Tab 2 `Stock`)

#### Purpose & Primary User Flows
Track **PrayPure's own stock held at Company Warehouse(s) and with third-party Contractors** (job-work / manufacturing / packing partners), record production/inward batches, transfer stock (`Contractor -> Warehouse`, `Contractor -> Distributor`, `Warehouse -> Distributor`, `Contractor -> Contractor`), fulfill distributor `stock_orders`, record wastage/damage/samples, and run physical count reconciliations—all cleanly usable on a phone screen.

#### Layout, Filters & Controls
- **Top Segmented Mode Bar (3 views):**
  1. `Company & Contractors`
  2. `Stock Orders` *(badge with `submitted` count)*
  3. `Distributor Stock` *(reuses & upgrades existing `StockScreen`)*
- **Sub-View A — `Company & Contractors`:**
  - **Quick Action Row (2×2 compact buttons):** `+ Inward / Batch`, `⇄ Transfer`, `⚠ Wastage / Adjust`, `📋 Count` + secondary link `🏭 Contractors & Warehouses`.
  - **Filter Card (compact):**
    - **Location (`<Dropdown>` searchable):** All Company-Owned / PrayPure Warehouse(s) / any specific Contractor.
    - **Collection (`<Dropdown>` searchable):** All Collections or specific collection.
    - **Health Segmented Pills:** `All` | `Low` | `Out`.
    - **Search Input:** SKU or Fragrance search.
  - **Summary Strip Card:** Owned Units, At Warehouse, At Contractors, Reserved (for approved `stock_orders`), Available (ATP).
  - **SKU Stock Cards (`FlatList` — zero horizontal tables!):**
    - Top row: **Fragrance / SKU** + **Collection subtitle** + **Row `DZ` / `Box` toggle** + compact **`(i)` popup** showing exact breakdown by every Contractor & Warehouse!
    - Metric chips row: `Owned`, `Reserved`, `ATP`, `Reorder` (red/amber badge if below reorder).
    - Action row: `Inward`, `Transfer`, `Count`, `History` (opens SKU movement history screen).
- **Sub-View B — `Stock Orders` (Fulfillment Workbench):**
  - Filter: Distributor (`<Dropdown>` searchable) + Status segmented pills (`Pending` / `Approved` / `Dispatched` / `All`).
  - **Stock Order Cards:** Distributor name, Date (IST), Status badge, SKU count + Total Trade ₹, Requested lines preview (`BX`/`DZ` + base boxes).
  - Tap card -> **Stock Order Fulfillment Screen** (`BackHandler`-aware):
    - Displays all requested SKU lines (`DZ`/`Box` toggle), distributor note, and current status timeline.
    - **Approve** button (reserves ATP), **Reject / Cancel** button (opens `<ConfirmSheet>` with mandatory reason), and **Fulfill & Dispatch** flow:
      - Pick **Source Location (`<Dropdown>` searchable — Company Warehouse or specific Contractor)**.
      - Per-line **Dispatch Qty** stepper/input (`DZ`/`Box` switch, defaults to remaining qty, supports partial dispatch) showing live source ATP right underneath each line!
      - Challan / LR / Vehicle ref input + notes + toggle *"Credit distributor stock on dispatch"* vs *"Wait for distributor receipt"* (finalized via Open Question #2).
- **Sub-View C — `Contractors & Warehouses` Drill-Down Screen:**
  - Vertical list of `stock_locations` (`Warehouse` and `Contractor` cards showing Code, Name, Type `Job-Work`/`Packing`/`Finished`, Contact + 10-digit Phone with 1-tap Call/WhatsApp, Active SKUs Held, Total Units, Active status, `Edit`).
  - `+ Add Contractor / Warehouse` button.

#### Create / Edit Forms, Validations & Confirmations (All `useKeyboardHeight`-Aware)
- **Add / Edit Contractor or Warehouse:** Name (required), Type (`Company Warehouse` | `Contractor`), Arrangement (`Job-Work` | `Finished Goods` | `Packing`), Contact Person, 10-digit Phone (`validateIndianPhone`), City, Address, GSTIN (optional 15-char validation), Notes, Active toggle.
- **Record Inward / Production Batch:** Destination Location (`<Dropdown>` searchable), Date (`CalendarGrid`, `<= today IST`), Batch/Challan/Invoice Ref, Multi-line SKU picker (`<Dropdown>` searchable + `DZ`/`Box` toggle + integer qty `> 0` + optional unit cost ₹), Notes. Idempotent `request_key`.
- **Transfer Stock:** From Location (`<Dropdown>` searchable), To Type (`Company Warehouse` | `Contractor` | `Distributor`), To Destination (`<Dropdown>` searchable), Optional linked `stock_order_id`, Challan Ref, Multi-line SKUs (`DZ`/`Box` switch; shows source on-hand per line; warns & requires explicit reason if going negative).
- **Wastage / Damage / Adjustment:** Location (`<Dropdown>` searchable), Category (`Wastage` | `Damage` | `Sample` | `Audit Adjustment`), SKU (`<Dropdown>` searchable), Qty (`DZ`/`Box`), **Mandatory Reason (`>= 5 chars`)**, Confirmation sheet showing `Before -> After`.
- **Physical Count Reconciliation:** Select Location (`<Dropdown>` searchable) -> list SKUs held there (or search any SKU) -> enter counted qty (`DZ`/`Box`) -> review Variance Preview (`Book vs Physical = +/- Delta`) -> Confirm to post atomic `count_reconciliation` entries.

#### Empty, Loading & Error States
- Guided onboarding card on first use: *"Add your warehouse & contractors and record opening stock to start tracking company inventory."*
- Inline per-line validation errors; insufficient ATP highlighted in amber/red before confirm.

#### Database Mapping
- **Reuse:** `products`, `product_collections`, `suppliers` (extended), `procurement` & `procurement_lines`, `stock_orders`, `stock_order_lines`, `stock_movements` (credited only when stock reaches a distributor!).
- **New Tables & Columns:**
  - Extend `public.suppliers`: `code text unique`, `contact_person text`, `city text`, `gstin text`, `arrangement text check (arrangement in ('job_work','finished','packing'))`, `active boolean not null default true`, `notes text`, `created_at timestamptz`.
  - Create `public.stock_locations`: `id uuid pk`, `code text unique`, `name text not null`, `kind text not null check (kind in ('company_warehouse','contractor'))`, `supplier_id uuid unique references public.suppliers(id)`, `address text`, `city text`, `active boolean not null default true`, `created_at timestamptz`.
  - Create `public.company_stock_movements`: `id uuid pk`, `request_key text unique not null`, `location_id uuid not null references public.stock_locations(id)`, `product_id uuid not null references public.products(id)`, `delta integer not null check (delta <> 0)`, `reason text not null check (reason in ('opening','production_inward','purchase_inward','transfer_in','transfer_out','dispatch_to_distributor','wastage','damage','sample','adjustment','count_reconciliation','dispatch_reversed'))`, `batch_ref text`, `challan_ref text`, `counterparty_location_id uuid references public.stock_locations(id)`, `distributor_id uuid references public.distributors(id)`, `stock_order_id uuid references public.stock_orders(id)`, `unit_cost numeric(12,2)`, `note text`, `created_by uuid not null references auth.users(id)`, `created_at timestamptz not null default now()`.
  - Create `public.company_stock_levels`: `(location_id uuid, product_id uuid)` PK, `reorder_level integer not null check (reorder_level >= 0)`, `updated_at timestamptz`.
  - Extend `public.stock_orders`: `approved_by`, `approved_at`, `dispatched_by`, `dispatched_at`, `received_at`, `source_location_id`, `challan_ref`, `admin_note`, `rejection_reason`.
  - Extend `public.stock_order_lines`: `dispatched_units integer not null default 0 check (dispatched_units >= 0)`.
- **New View & RPCs (`private.is_admin()`):** `company_stock_by_location_sku`, `admin_upsert_stock_location`, `admin_record_company_stock_batch`, `admin_transfer_company_stock`, `admin_reconcile_company_stock`, `admin_set_company_reorder_level`, `admin_list_stock_orders`, `admin_process_stock_order`.
- **RLS:** `private.is_admin()` exclusively on all company/contractor stock tables.

#### Edge Cases & Audit Requirements
- Atomic two-sided transfers (`transfer_out` + `transfer_in`) share deterministic `request_key` suffixes (`:out` / `:in`) inside one transaction.
- Fulfilling a `stock_order` locks the order row `FOR UPDATE` and credits distributor `stock_movements` using deterministic `source_key = 'stock_order:' || so.id || ':line:' || l.id || ':in'` (`on conflict do nothing`), preventing duplicate credits on retry/offline tap.
- Every transfer, wastage, count reconciliation, and stock-order decision writes to `admin_audit_logs`.

---

### Module 3: Distributors & Distributor Stock (`AdminDistributorsScreen` — `Manage -> Distributors` + Tab 2 `Stock -> Distributor Stock`)

#### Purpose & Primary User Flows
Full lifecycle management of PrayPure distributors from the mobile app: create/edit distributor profiles, map territories/cities/areas and assigned salesmen, provision phone logins & reset passwords, monitor and adjust per-distributor stock, process `stock_orders`, and track distributor sales, credit openings, and payments.

#### Layout, Filters & Controls
- **Directory Screen:**
  - Top Search bar (Name, Business Name, Code, Phone) + `Filters (N)` button opening `<FilterSheet>` (City `<Dropdown>` searchable, Salesman `<Dropdown>` searchable, Status `Active`/`Inactive`, Login `All`/`Has Login`/`No Login`/`Starter PW`) + `+ Add Distributor` button.
  - **Distributor Cards (`FlatList`):**
    - Header: Business Name / Name (`code`), Status badge (`Active` / `Inactive`), Login badge (`Active` / `No Login` / `Starter PW` warning).
    - Meta row: 10-digit Phone (1-tap Call/WhatsApp), Territory, Areas count (with compact `(i)` popup listing mapped areas), Credit Days.
    - KPI row: `MTD Sales ₹` | `Low/Out SKUs` | `Open Stock Orders`.
    - Tap card -> **Distributor Detail Screen** (`BackHandler`-aware) with 4 segmented tabs:
      1. **`Overview`:** Profile details, `Edit` button, **Login & Password Card** (`Provision Login` for phone-less distributors like Mukeshbhai/Nileshbhai once phone is added, or `Reset Password`), **Mapped Cities & Areas** (`<MultiDropdown>`), **Assigned Salesmen** (`active` / `planned` via searchable `<Dropdown>`).
      2. **`Stock`:** Calls `distributor_stock(p_distributor)`. Search + Collection `<Dropdown>` + `All / Low / Out` pills. SKU cards with **`DZ` / `Box` toggle**, Opening / Received / Delivered Out / Current / Reorder Level (inline tap-to-edit via `set_reorder_level`), `+ Record Stock Entry` (`record_stock`), Mixes Delivered summary, and Movement History.
      3. **`Stock Orders`:** This distributor's `stock_orders` cards with `Approve` / `Fulfill & Dispatch` / `Reject` actions.
      4. **`Sales & Credit`:** Today / Month / Year summary (`my_distributor_profile`), Credit Terms (`credit_days`), Opening Balance (`credit_openings`), Payments Ledger (`public.payments`), Net Outstanding, and `+ Record Payment` form.

#### Create / Edit Forms, Validations & Confirmations
- **Add / Edit Distributor (`useKeyboardHeight`-aware):** Name (required), Business Name, 10-digit Phone (`validateIndianPhone` + duplicate check), Territory, Address, Credit Days (`>= 0`), Start Date, Areas (`<MultiDropdown>` grouped by City), Create Login toggle (generates strong random 10-char temp password or admin-typed `>= 8 chars`, shown once in a WhatsApp-shareable modal with `must_change_password = true`—retiring predictable `<Name>@1234`).
- **Phone Change Guard:** If a distributor with an active phone login changes phone, prompts checkbox *"Also update login phone number"* (executed via `admin-auth` Edge Function).
- **Deactivate Distributor (`<ConfirmSheet>`):** Lists active open orders, mapped shops, and assigned salesmen before setting `distributors.active = false` + `profiles.active = false` (soft-deactivate only).
- **Record Payment Form:** Date (`<= today IST`), Amount ₹ (`> 0`), Method (`NEFT/RTGS` | `UPI` | `Cheque` | `Cash`), Reference/UTR, Notes, idempotent `request_key`.

#### Empty, Loading & Error States
- Highlight banner on distributors missing phone/login: *"No mobile number or app login yet — edit to add a 10-digit phone and provision access."*

#### Database Mapping
- **Reuse:** `distributors`, `areas`, `sales_assignments`, `profiles`, `stock_orders`, `stock_order_lines`, `stock_movements`, `stock_levels`, `stock_by_distributor_sku`, `stock_restock_summary`, `credit_openings`, `payments`, `register_distributor`, `distributor_stock`, `record_stock`, `set_reorder_level`, `my_distributor_profile`, `my_stock_orders`.
- **New RPCs & Policies (`private.is_admin()`):** `admin_list_distributors`, `admin_update_distributor`, `admin_set_distributor_active`, `admin_set_distributor_areas`, `admin_set_sales_assignment`, `admin_record_distributor_payment`, `admin_list_distributor_payments`, admin RLS `select` on `public.payments`, plus `admin-auth` Edge Function for login provisioning & password resets.

#### Edge Cases & Audit Requirements
- Strict isolation preserved: distributors in `DistributorDashboard` never gain access to `admin_*` RPCs or sibling distributors' records.
- Every profile edit, area/salesman reassignment, login reset, and payment entry logs to `admin_audit_logs`.

---

### Module 4: Orders & Audit (`AdminOrdersScreen` — Tab 3 `Orders`)

#### Purpose & Primary User Flows
Inspect and act on every retail order (`orders`) and distributor stock order (`stock_orders`) across the entire company, filter by date/calendar/status/distributor/salesman/city/area/audit-flags, review full line-item & mix-item breakdowns with inline price-edit and free-item (`₹0`) audit trails, perform admin status overrides (including `Reverse Delivery`), and share/export WhatsApp slips, PDFs, or CSVs right from the phone.

#### Layout, Filters & Controls
- **Top Segmented Tabs:** `Retail Orders` | `Stock Orders` | `Audit Alerts` (pre-filtered to price-edited, free-item `₹0`, or distributor-adjusted orders).
- **Compact Filter Bar (1 row — never cluttered!):**
  - Quick Date Selector (`Today` | `Date` via `CalendarGrid` | `Month` | `Range`)
  - **`Filters (N)` button** -> opens `<FilterSheet>` with:
    - Status (`Placed`, `Accepted`, `Part Delivered`, `Delivered`, `Declined`, `Cancelled`)
    - **Distributor (`<Dropdown>` searchable)**
    - **Salesman (`<Dropdown>` searchable)**
    - **City (`<Dropdown>` searchable)** -> cascades **Area (`<Dropdown>` searchable)**
    - Audit switches: `Price Edited`, `Free Items (₹0)`, `Has Discount`, `Adjusted by Distributor`
  - **Search Input:** Shop name, phone, or short Order ID.
  - **Share / Export Menu Button:** `Share Filtered CSV` (orders or line-item level via `expo-sharing`).
- **Summary Strip Card (updates with filters):** Orders count, Total Units, Net Value ₹, Delivered ₹, Free Goods Catalogue Value ₹ *(with `(i)` popup explaining `sum(qty * original_unit_price) where unit_price = 0`)*.
- **Order Cards (`FlatList`, server-paginated 25/page with `Load more`):**
  - Header: Shop Name + Status Badge (`statusLook` colors).
  - Sub-row: Date/Time (IST) · Distributor · Salesman · Area.
  - Value row: `Items summary (SKU + Mix)` · **Net ₹** (with Discount pill if `> 0`).
  - Audit badges row (when present): `Price Edited`, `Free ₹0`, `Adjusted`, `Edited ×N`.
  - Tap card -> **Order Detail Screen** (`BackHandler`-aware):
    - Header: Short Ref, Status Badge, Placed & Delivered timestamps (IST), Delivery GPS `LocationLink` (opens Maps).
    - **Line Items & Mix Items Card:** Every line has a **`DZ` / `Box` switch**, showing Catalogue/Original Price vs Charged Price, `Price Edited` highlight, `Free / Scheme ₹0` badge, `Added by (role/name)` tag, Delivered qty, Subtotal, Discount, **Final Net ₹**.
    - **Inline Audit Trail Card:** Chronological merged timeline of **`order_line_changes`** (who, role, timestamp IST, item, `old -> new` qty/price/discount, `free` tag) AND **`order_status_history`** (placed/accepted/declined/cancelled/edited/adjusted/delivered/delivery_reversed + reason).
    - **Admin Actions Bar:** Context-aware buttons: `Accept`, `Decline` (reason), `Mark Delivered` (warns stock deduction), `Cancel` (reason), `Edit Order` (reuses `EditOrderScreen` + `amend_order`), **`Reverse Delivery`** (admin-only on `delivered` orders; opens danger `<ConfirmSheet>` listing exact SKU quantities restored to distributor stock + mandatory reason), `Share WhatsApp Slip` (English/Gujarati via `orderSlip.ts`), `Share PDF Slip` (`expo-print` + `expo-sharing`).

#### Forms, Validations & Confirmations
- `EditOrderScreen` reused & enhanced for admin (can also edit distributor via searchable `<Dropdown>`, line prices `>= 0` with `0 = Free`, discount `<= subtotal`).
- `Reverse Delivery`, `Decline`, and `Cancel` all require mandatory reason (`>= 5 chars`) via `<ConfirmSheet>`.

#### Empty, Loading & Error States
- Skeleton/loading indicator + `"No orders match your filters — Reset filters"` button + retry banner on RPC failure.

#### Database Mapping
- **Reuse:** `orders`, `order_lines`, `order_mix_lines`, `order_status_history`, `order_line_changes`, `stock_orders`, `stock_order_lines`, `change_order_status`, `amend_order`, `adjust_order`, `save_order_note`, `order_catalogue`.
- **New RPCs (`private.is_admin()`):**
  - `admin_list_orders(...)` (multi-filter, server-paginated + aggregate summary strip—eliminating the 50-row cap of `order_inbox` and 1-day cap of `day_sheet`).
  - `admin_get_order_detail(p_order uuid)` (header + lines + mix + status history + line changes in one call).
  - `admin_price_audit_report(...)` (feeds the `Audit Alerts` tab).

#### Edge Cases & Audit Requirements
- Delivered orders remain immutable until explicitly reversed via `change_order_status('reverse')`, which atomically restores both SKU and mix `stock_movements` and appends a `delivery_reversed` event.

---

### Module 5: Salespeople — Team, Attendance, Location & Payouts (`AdminTeamScreen` — Tab 4 `Team`)

#### Purpose & Primary User Flows
Complete mobile HR & field-ops workspace for salesmen: manage employee profiles/pay terms/assigned distributors, view & override monthly attendance, inspect privacy-compliant working-hours location trails & shop visits, track sales against monthly targets, and record salary/allowance/advance payouts with balance estimation.

#### Layout, Filters & Controls
- **Top Segmented Tabs:** `Roster` | `Attendance` | `Locations` | `Payouts`.
- **Sub-View 1 — `Roster`:**
  - Search input + **Distributor filter (`<Dropdown>` searchable)** + `Active / Inactive` toggle + `+ Add Salesman`.
  - **Salesman Cards:** Name (`display_name` + `code`), 10-digit Phone (1-tap Call/WhatsApp), Assigned Distributors (`active`/`planned`), Target Progress Bar (`MTD ₹ / Monthly Target ₹`), Salary & Daily Allowance summary, Login status.
  - Tap card -> **Salesman Detail Screen** (`BackHandler`-aware): Full Profile & Pay Terms (`Edit`), Assigned Distributors (`<MultiDropdown>`), Performance card (MTD/YTD Booked vs Delivered, Orders, Unique Shops, Visits, Conversion %), Quick buttons (`Attendance`, `Day Trail`, `Record Payout`, `Reset Password`, `Deactivate`).
- **Sub-View 2 — `Attendance`:**
  - Month selector (`< Prev` / `Month YYYY` / `Next >`) + **Salesman (`<Dropdown>` searchable: `All Team` or one Salesman)**.
  - **`All Team` mode:** Vertical cards per salesman showing Monthly counts (`Present`, `Market`, `Paid Leave`, `Unpaid Leave`, `Unmarked`) + Today's status + `"Open Calendar →"`.
  - **Single Salesman mode:** Reuses `C:\pp\src\CalendarGrid.tsx`! Days color-coded by status (`P`, `PL`, `UL`, `H`, `Weekly Off`, `—`) with dots for orders/visits. Tapping any day opens an **Attendance Override Sheet** showing that day's orders, ₹, visits, GPS pings, and Admin Override picker (`Present` / `Paid Leave` / `Unpaid Leave` / `Holiday` + `market_visit` toggle + **Mandatory Reason**).
- **Sub-View 3 — `Locations` (Visits & GPS Trail):**
  - Controls: Date picker (`CalendarGrid`, default Today IST, up to `tracking_retention_days`) + **Salesman (`<Dropdown>` searchable: `All Team` or single Salesman)**.
  - Compact **Privacy Notice + `(i)` popup**: *"Recorded only during configured working hours (`work_start`–`work_end` IST), automatically paused on weekly holidays and leave days, purged after `<N>` days."*
  - **`All Team` mode (upgraded `TeamLocationsScreen`):** Cards per salesman with Attendance badge, Last Ping time + freshness dot, Visits count, Orders count, `Open in Maps` (`LocationLink`), and `View Day Trail →`.
  - **Single Salesman Trail mode:** Summary card (First Ping -> Last Ping active span, total pings, visits, orders, conversion %) + **Chronological Vertical Timeline** merging GPS checkpoints (`LocationLink` per point + `"Open full route in Maps"`), `shop_visits` (Shop, Reason, Note, GPS badge, Time IST), and `orders` booked (Shop, Net ₹, Status, Time IST).
- **Sub-View 4 — `Payouts`:**
  - Month selector + **Salesman (`<Dropdown>` searchable)** + Category filter (`All` / `Salary` / `Allowance` / `Advance` / `Expense` / `Bonus`) + `+ Record Payout`.
  - **Monthly Payroll Estimator Cards** *(with compact `(i)` popup explaining the formula)*: Per salesman shows Base Salary, Unpaid Leave Deduction (when `unpaid_leave_deduct`), Earned Daily Allowance (`attendance` vs `market` basis), Advances & Salary Paid, and **Estimated Remaining Balance ₹**.
  - **Payout History List (`employee_payments`):** Date, Salesman, Category badge, Amount ₹, Notes + `Share CSV`.

#### Create / Edit Forms, Validations & Confirmations (`useKeyboardHeight`-Aware)
- **Add / Edit Salesman:** Name (required), Display Name (e.g., `Ketan Bhai`), 10-digit Phone (`validateIndianPhone`), Joining Date, Monthly Salary (`>= 0`), Daily Allowance (`>= 0`), Allowance Basis (`attendance` | `market`), Monthly Target (`>= 0`), Work Start & Work End (`HH:MM`, `start < end`), Weekly Holiday (`Sunday`–`Saturday` or None), Deduct Unpaid Leave switch, Assigned Distributors (`<MultiDropdown>`), Temp Password on create (`>= 8 chars`, one-time WhatsApp-shareable display).
- **Record Payout:** Salesman (`<Dropdown>` searchable), Category, Amount ₹ (`> 0`), Paid On (`<= today IST`), Notes, idempotent `request_key` calling existing `record_payout`.

#### Empty, Loading & Error States
- Trail empty state explicitly explains why: *"Weekly Off (Sunday) — tracking paused"*, *"On Paid Leave — tracking paused"*, or *"No pings recorded — phone offline or location permission off."*

#### Database Mapping
- **Reuse:** `employees`, `sales_assignments`, `profiles`, `attendance`, `daily_distributor`, `location_pings`, `shop_visits`, `orders`, `employee_payments`, `register_salesman`, `record_payout`, `team_locations`, `salesman_trail`.
- **New Columns & RPCs (`private.is_admin()`):**
  - Add `employees.active boolean not null default true`.
  - Add `attendance.updated_by`, `attendance.updated_at`, `attendance.override_note`.
  - RPCs: `admin_list_employees`, `admin_update_employee`, `admin_set_employee_active`, `admin_attendance_month`, `admin_set_attendance`, `admin_salesman_day_timeline`, `admin_salesman_performance`, `admin_payroll_summary`, `admin_list_payouts`.

#### Edge Cases & Audit Requirements
- `private.ping_block_reason` remains enforced server-side; admin cannot retroactively bypass working-hours or leave-day privacy rules.
- Changing `work_start`/`work_end` or `weekly_holiday` syncs automatically to the salesman's phone on next `tracking_config()` fetch.
- Every attendance override, employee edit, and deactivation is written to `admin_audit_logs`.

---

### Module 6: Dealers / Retailers / Shops & Geography (`AdminShopsScreen` — `Manage -> Shops & Geography`)

#### Purpose & Primary User Flows
Maintain clean, deduplicated shop master records (adding **`owner_name`** and strict 10-digit Indian phone validation), reassign shops to distributors, detect & safely merge duplicate shops without losing order history, and manage **Cities & Areas** including area-to-distributor territory mapping.

#### Layout, Filters & Controls
- **Top Segmented Tabs:** `Shops` | `Duplicates` | `Cities & Areas`.
- **Sub-View 1 — `Shops`:**
  - Search bar (Shop Name, Owner Name, Phone, Address) + **`Filters (N)` `<FilterSheet>`** with cascading searchable `<Dropdown>`s: **City -> Area**, **Distributor** (including `Unassigned`), Verification (`All` / `Verified` / `Provisional`), Status (`Active` / `Inactive & Merged`).
  - Action bar: `+ Add Shop` and `Select Mode` (enables multi-select checkboxes on cards for `Bulk Reassign Distributor`).
  - **Shop Cards (`FlatList`, paginated):**
    - Shop Name + `Provisional` pill (if field-added) + Status badge.
    - **Owner Name** *(new field)* & 10-digit Phone (1-tap Call/WhatsApp; warning icon if legacy invalid phone).
    - City · Area · Assigned Distributor · GPS Pin (`LocationLink` if pinned) · Orders count & Last Order date.
    - Quick Actions: `Edit`, `Reassign`, `Merge`, `Deactivate`.
- **Sub-View 2 — `Duplicates` (Smart Duplicate Queue):**
  - City filter (`<Dropdown>` searchable).
  - Groups shops sharing normalized 10-digit phone or near-identical name in the same area, with a 1-tap `Review & Merge` button.
- **Sub-View 3 — `Cities & Areas`:**
  - **Cities Section:** Vertical list of `public.cities` (`Name`, `Sort Order`, `Area Count`, `Shop Count`, `Active` switch, `Edit`) + `+ Add City` (`add_city`).
  - **Areas Section (filtered by City `<Dropdown>` searchable):**
    - **Unmapped Free-Text Areas Banner** (flags any `retailers.area` typos not in `city_areas`/`areas`, with 1-tap `Normalize / Map`).
    - Vertical list of Area cards showing Area Name, **Assigned Distributor (`<Dropdown>` searchable to assign/reassign)**, Shop Count, `Rename` (with cascade option), and `Delete` (blocked if shops > 0).
    - `+ Add Area` button (creates `city_areas` + optional `areas` distributor link in one step).

#### Create / Edit Forms, Validations & Confirmations (`useKeyboardHeight`-Aware)
- **Add / Edit Shop:** Shop Name (required), **Owner Name** (optional, <= 120 chars), 10-digit Phone (`validateIndianPhone` + live duplicate warning banner), City (`<Dropdown>` searchable), Area (`<Dropdown>` searchable scoped to City + `+ Add new area`), Address, Assigned Distributor (`<Dropdown>` searchable, auto-suggested from Area mapping), Provisional -> Verified toggle, Optional GPS lat/lng (or `"Capture current phone GPS"` button), Optional Shop Login toggle.
- **3-Step Safe Merge Modal:**
  1. Choose **Keep (Primary)** & **Merge Away (Duplicate)** via searchable `<Dropdown>`.
  2. **Impact Preview Card:** Side-by-side comparison of fields + exact counts of `orders`, `shop_visits`, `payments`, and `profiles` moving to Primary; tap which field wins if both differ.
  3. **Confirm Merge** (mandatory reason): Atomically re-points foreign keys, marks duplicate `active = false, merged_into_id = primary_id` (soft-merge, never hard-deleted), logs before/after JSON to `admin_audit_logs`.
- **Reassign Distributor Modal (Single or Bulk):** Target Distributor (`<Dropdown>` searchable) + reason + `(i)` note that historical orders remain on the original distributor while future orders switch immediately.

#### Database Mapping
- **Reuse:** `retailers`, `cities`, `city_areas`, `areas`, `distributors`, `save_shop`, `register_retailer`, `set_shop_city`, `pin_shop`, `add_city`, `add_city_area`, `list_cities`, `list_city_areas`, `list_shops_in_city`.
- **New Columns & Indexes:**
  - Extend `public.retailers`: `owner_name text`, `active boolean not null default true`, `merged_into_id uuid references public.retailers(id)`, `updated_at timestamptz not null default now()`.
  - Index `(active, city_id, distributor_id)` and expression index on normalized 10-digit phone for fast duplicate detection.
  - **Mobile `0.1.19` compatibility:** Add `and r.active` inside `list_shops`, `list_shops_in_city`, `nearby_shops`, and `my_beat` (unchanged signatures!) so merged/deactivated shops disappear cleanly on every field phone immediately.
- **New RPCs (`private.is_admin()`):** `admin_list_shops`, `admin_update_shop`, `admin_bulk_reassign_shops`, `admin_find_duplicate_shops`, `admin_merge_shops`, `admin_set_shop_active`, `admin_update_city`, `admin_upsert_area_mapping`, `admin_rename_area`, `admin_delete_area`.

#### Edge Cases & Audit Requirements
- `admin_upsert_area_mapping` and `admin_rename_area` keep `city_areas`, `areas`, and `retailers.area` synchronized so strict distributor area isolation (`20261203180000`) never drifts.
- Merging a duplicate that holds a `retailer` login either transfers it cleanly or deactivates it without violating `profiles.retailer_id` uniqueness.

---

### Module 7: Products, Catalog & Pricing (`AdminCatalogScreen` — `Manage -> Products & Pricing`)

#### Purpose & Primary User Flows
Manage PrayPure's collections, fragrance SKUs, tiered rates (MRP, Retailer Rate, Distributor Trade Rate, Purchase Cost), active/archive toggles, nullable carton/pack metadata, price-change history, and promotional schemes/free-item rules directly on mobile.

#### Layout, Filters & Controls
- **Top Segmented Tabs:** `SKUs` | `Collections` | `Schemes` | `Price History`.
- **Sub-View 1 — `SKUs`:**
  - Filter bar: **Collection (`<Dropdown>` searchable)**, Status (`Active` / `Archived` / `All`), Search (SKU/Fragrance), `+ Add SKU`, `Share Price List`.
  - **SKU Cards (`FlatList`):**
    - Header: Fragrance Name (`sku` code) + Collection badge + **Row `DZ` / `Box` toggle** + Active/Archived pill.
    - Rates row (updates dynamically for `Box` vs `DZ` = `×12`): `MRP ₹` | `Retailer ₹` | `Distributor ₹` | `Cost ₹` (admin-only).
    - Pack meta row: `Quick Qty` & `Carton Qty (CRD)` (displays `"Not set"` cleanly when `null`, never forces a default).
    - Actions: `Edit`, `Archive / Restore`.
- **Sub-View 2 — `Collections`:**
  - Collection cards (`name`, Active SKUs / `expected_skus`, MRP / Retailer / Distributor prices, `Edit Pricing`) + `+ Add Collection`.
- **Sub-View 3 — `Schemes` (Free-Item Rules):**
  - Scheme cards (Name, Channel `Retail`/`Distributor`, Scope Collection/SKU, Rule summary e.g. *"Buy 1 DZ -> 1 Box Free"*, Valid Dates, Active toggle, `Edit`) + `+ Add Scheme`.
- **Sub-View 4 — `Price History`:**
  - Chronological list of `product_price_history` showing Collection, Old -> New MRP/Retailer/Distributor rates, Actor, Date (IST), and Reason.

#### Create / Edit Forms, Validations & Confirmations (`useKeyboardHeight`-Aware)
- **Add / Edit Collection:** Name (required), MRP (`> 0`), Retailer Rate (`>= 0`), Distributor Trade Rate (`>= 0`), Expected SKUs (`>= 1`), Mandatory Reason when editing prices. Warns if `distributor_price > retailer_price` or `retailer_price > mrp`. Note: *"Changes apply to new orders only; past orders keep their booked rates."*
- **Add / Edit SKU:** SKU Code (unique), Collection (`<Dropdown>` searchable), Fragrance Name, Purchase Cost (optional `>= 0`), `quick_quantity` (optional integer `> 0`, **nullable**), `carton_quantity` (optional integer `> 0`, **nullable**, helper: *"Leave blank until carton sizes are finalized"*), Active toggle.
- **Archive SKU Confirmation:** Displays current company/contractor and distributor stock on hand before archiving; archiving hides the SKU from `catalogue()` immediately while preserving all history.
- **Add / Edit Scheme:** Name, Channel (`Retail` | `Distributor`), Scope (`Collection` | `SKU` via searchable `<Dropdown>`), Buy Qty & Unit (`Box` / `DZ`), Free Item (`Same SKU` or specific SKU `<Dropdown>`), Free Qty & Unit (`Box` / `DZ`), Valid From / Valid To (`CalendarGrid`), Active switch, Notes.

#### Database Mapping
- **Reuse:** `product_collections`, `products`, `catalogue()`, `order_catalogue()`.
- **New Columns & Tables:**
  - Extend `public.product_collections`: `active boolean not null default true`, `sort_order integer not null default 0`, `updated_at timestamptz not null default now()`.
  - Extend `public.products`: `updated_at timestamptz not null default now()` (keep `carton_quantity` and `quick_quantity` nullable).
  - Create `public.product_price_history` (admin-only RLS).
  - Create `public.schemes` (authenticated read for active schemes when surfaced later; admin-only writes via RPC).
- **New RPCs (`private.is_admin()`):** `admin_list_catalog`, `admin_upsert_collection`, `admin_upsert_product`, `admin_set_product_active`, `admin_upsert_scheme`, `admin_list_price_history`.

#### Edge Cases & Audit Requirements
- `order_mix_lines.collection_name` and `stock_movements.collection_name` reference `product_collections.name` by text: renaming a collection uses an explicit audited cascade updating those references atomically (or locks `name` once used).

---

### Module 8: Settings, Roles & Audit Logs (`AdminSettingsScreen` — `Manage -> Settings, Roles & Audit`)

#### Purpose & Primary User Flows
Manage admin & field user accounts, run secure password resets from the admin's phone, control operational/GPS feature flags (`business_settings`), inspect the global audit log across all modules, check backup runs & RLS posture, change own password, and sign out.

#### Layout, Filters & Controls
- **Top Segmented / List Menu (5 Sub-Screens, `BackHandler`-aware):**
  1. **`Accounts & Roles`:** Search bar + Role pills (`All` | `Admin` | `Salesman` | `Distributor` | `Retailer`). Vertical cards showing Name, Role badge, Login phone/email, Last Sign-In (IST via `admin-auth`), Password health badge (`Custom` / `Must Change` / `Starter PW`), Active toggle, and quick buttons (`Reset PW`, `Revoke Sessions`, `Deactivate`). `+ Add Admin` CTA.
  2. **`Password Reset`:** Pick any user via searchable `<Dropdown>` (shows Name · Role · Phone/Email) -> auto-generate strong 10-char temp password OR type custom (`>= 8 chars`) -> toggles: `Require password change on next sign-in` (default ON), `Sign out all active devices` (default ON) -> Confirm -> displays one-time copyable password with `"Share via WhatsApp"` button (never stored in audit log).
  3. **`App & Tracking Settings` (`business_settings`):**
     - **Order Booking Switch** (`order_booking_enabled`) with double-confirm `<ConfirmSheet>` when turning OFF.
     - **GPS Check-In** (`gps_checkin_enabled`) & **Background Tracking** (`tracking_enabled`).
     - Validated numeric/time inputs: `tracking_interval_minutes` (`5–240`), `tracking_min_distance_m` (`0–5000`), `tracking_heartbeat_minutes` (`15–720`), `tracking_default_work_start`, `tracking_default_work_end`, `tracking_retention_days` (`7–3650`) + `"Run Retention Purge Now"` button. Compact `(i)` popups explain each bound.
  4. **`Global Audit Logs`:** `Filters (N)` `<FilterSheet>` (Date range, Actor `<Dropdown>` searchable, Domain `<Dropdown>` searchable, Search Entity/Summary). Chronological cards showing IST Timestamp, Actor (Name + Role), Domain/Action badge, Summary, Reason, and tap-to-expand Before/After JSON diff + `Share CSV`.
  5. **`Backups & Security Health`:** Displays latest `public.backup_runs` cards, security hygiene counters (accounts still on starter passwords, distributors missing logins, provisional shops awaiting review), plus `Change my password` (`ChangePasswordScreen`) and `Sign out`.

#### Validations & Safety Guards
- **Self-lockout protection:** Admin cannot deactivate themselves and cannot deactivate the last remaining active `admin` account.
- Every settings toggle, password reset, and account status change writes to `admin_audit_logs`.

#### Database Mapping
- **Reuse:** `profiles`, `business_settings`, `backup_runs`, `order_status_history`, `order_line_changes`, `private.purge_location_pings`, `ChangePasswordScreen`.
- **New Column, Table, RPCs & Edge Function:**
  - Add `public.profiles.must_change_password boolean not null default false`.
  - Create append-only `public.admin_audit_logs` (`actor_user_id`, `actor_name`, `domain`, `action`, `entity_type`, `entity_id`, `summary`, `reason`, `before_data jsonb`, `after_data jsonb`, `created_at`) + internal helper `private.write_audit_log(...)`.
  - RPCs (`private.is_admin()`): `admin_list_audit_logs`, `admin_update_business_setting`, `admin_run_ping_purge`, `admin_list_backup_runs`.
  - Edge Function `admin-auth`: `create_admin`, `provision_user_login`, `reset_password`, `revoke_sessions`, `set_user_active`, `update_user_phone`, `list_auth_metadata`.

#### DB / RLS Verification Plan (Mandatory Before Any Migration Push)
Extend the existing PGlite test harness (`C:\pp-sqltest\run.mjs` / `supabase/tests/`) with `admin_rls_and_compat.sql`:
1. **5-Role Isolation Matrix (`anon`, `retailer`, `salesman`, `distributor A`, `distributor B`, `admin`):**
   - Assert non-admins receive **zero rows / permission denied** on `suppliers`, `procurement`, `stock_locations`, `company_stock_movements`, `company_stock_levels`, `product_price_history`, `admin_audit_logs`, `backup_runs`, `business_settings`, other distributors' `payments`, and every `admin_*` RPC.
   - Assert Distributor A (`DIST-OM`) can NEVER read or mutate Distributor B's (`DIST-SHASHANK`) stock orders, stock movements, retailers, areas, or payments.
2. **Mobile `0.1.19` Compatibility Smoke Suite:** Re-run `live_app_check.sql` + distributor/salesman RPC smoke tests (`place_stock_order`, `my_stock_orders`, `my_distributor_profile`, `distributor_salesman_visit_days`, `order_inbox`, `day_sheet`, `my_attendance_month`, `list_shops_in_city`) against the migrated DB to guarantee zero regression for existing APKs.

---

## 3. Database Gap Analysis & Safe Phased Migration Plan

### A. Existing Schema & RPC Reuse Matrix

| Existing Object | Current State in `0.1.19` | Plan for Admin Shell |
|---|---|---|
| `distributors`, `areas`, `cities`, `city_areas` | Read by mobile; `add_city`, `add_city_area`, `register_distributor` exist | **Reuse + Extend:** Add admin update/deactivate, area-to-distributor mapping & rename-cascade RPCs. |
| `retailers` | Field shops (`provisional`, `city_id`, `lat`/`lng`) | **Extend:** Add `owner_name`, `active`, `merged_into_id`, `updated_at` + edit/reassign/merge RPCs; add `and r.active` to mobile shop RPCs. |
| `employees`, `sales_assignments`, `attendance`, `daily_distributor`, `employee_payments` | Salesman roster, self-attendance, `record_payout` | **Extend:** Add `employees.active`, `attendance` override columns + admin CRUD, team attendance matrix/override, payroll estimator RPCs. |
| `location_pings`, `shop_visits` | Working-hours pings & visits (`team_locations`, `salesman_trail`) | **Reuse directly** + add `admin_salesman_day_timeline` RPC. |
| `orders`, `order_lines`, `order_mix_lines`, `order_status_history`, `order_line_changes` | Full retail order lifecycle + audit (`change_order_status`, `amend_order`, `adjust_order`) | **Reuse directly** + add paginated `admin_list_orders`, `admin_get_order_detail`, `admin_price_audit_report`. |
| `stock_movements`, `stock_levels`, `stock_by_distributor_sku`, `stock_restock_summary` | Distributor inventory (`distributor_stock`, `record_stock`, `set_reorder_level`) | **Keep strictly distributor-scoped** (insulates `0.1.19`); credited on stock-order fulfillment via idempotent `source_key`. |
| `stock_orders`, `stock_order_lines` | Distributor replenishment requests (`place_stock_order`, `my_stock_orders`) | **Extend:** Add approval/dispatch/receipt/rejection metadata + `dispatched_units` + `admin_list_stock_orders` & `admin_process_stock_order`. |
| `suppliers`, `procurement`, `procurement_lines` | Exist in initial migration (`20261128115019`), currently **no RLS policies or grants** | **Extend & Activate:** Add contractor metadata + admin-only RLS + link to `stock_locations` & `company_stock_movements`. |
| `credit_openings`, `payments` | Exist in initial migration; `payments` has **no RLS policies or RPCs** | **Activate:** Add admin/own-distributor read RLS + `admin_record_distributor_payment` RPC. |
| `product_collections`, `products` | Read via `catalogue()` / `order_catalogue()`; `carton_quantity` already nullable | **Extend:** Add `active`/`sort_order`/`updated_at`, admin CRUD RPCs, `product_price_history`, `schemes`. |
| `profiles`, `business_settings`, `backup_runs` | Auth roles, feature flags, backup log | **Extend:** Add `profiles.must_change_password`, `admin_audit_logs`, admin settings/backup RPCs, `admin-auth` Edge Function. |

### B. Summary of Key Database Gaps Found
1. **No Company/Contractor Stock Ledger:** `suppliers`/`procurement` exist with zero RLS policies and no movement ledger; needs `stock_locations`, `company_stock_movements`, `company_stock_levels`, and `company_stock_by_location_sku`.
2. **No Admin Fulfillment Workflow for `stock_orders`:** Distributors can place `stock_orders` in `0.1.19`, but no RPC or status metadata exists to approve, dispatch from company/contractor stock, track partial dispatch, credit distributor stock, or reject with a reason.
3. **No Update / Deactivate / Merge RPCs for Masters:** Onboarding (`register_*`) exists, but editing distributors, salesmen, shops, cities/areas, collections, or SKUs—and merging duplicate shops—have no RPCs yet.
4. **Missing Master Columns:** `retailers.owner_name`, `retailers.active`, `retailers.merged_into_id`, `employees.active`, `product_collections.active`, `profiles.must_change_password`.
5. **Unwired Existing Tables:** `payments`, `suppliers`, `procurement`, `procurement_lines`, and `backup_runs` have RLS enabled with zero policies (`revoke all`).
6. **Hard Row Caps on Existing Order RPCs:** `order_inbox` (50 rows) and `day_sheet` (1 day / 200 rows) need server-paginated multi-filter `admin_list_orders` and `admin_dashboard_summary` RPCs.
7. **No Global Audit Log or Secure Auth-Admin Reset Flow:** Needs `admin_audit_logs` + `admin-auth` Edge Function (retiring `<Name>@1234` defaults).

### C. Safe 4-Phase Rollout (SQL Migrations + `C:\pp` Releases)

| Phase | Additive SQL Migration | Mobile (`C:\pp`) Deliverables | Verification Gate |
|---|---|---|---|
| **Phase 0: Role Split & Admin Foundation** | `202612xx01_admin_foundation_and_dashboard.sql` (`admin_audit_logs`, `must_change_password`, `admin_dashboard_summary`, `admin_recent_audit_feed`, `admin_list_audit_logs`, `admin_update_business_setting`, `admin_run_ping_purge`) + deploy `admin-auth` Edge Function. | Clean 3-way role split in `App.tsx` (`AdminDashboard` vs `SalesmanDashboard` vs `DistributorDashboard`); strip admin-only menus from `SalesmanDashboard`; searchable `<Dropdown>` + `<MultiDropdown>` + `<ConfirmSheet>` + `<FilterSheet>`; live **Admin Home** & **Settings/Password Resets/Audit**. | PGlite 5-role RLS tests + verify `salesman` sees zero admin items + `distributor` 4-tab shell untouched. |
| **Phase 1: Orders, Distributors, Shops & Geography** | `202612xx02_admin_masters_orders_geography.sql` (`retailers.owner_name/active/merged_into_id`, update mobile shop RPCs with `and r.active`, `admin_list_orders`, `admin_get_order_detail`, `admin_price_audit_report`, distributor CRUD/territory RPCs, shop CRUD/bulk-reassign/merge RPCs, city/area edit & rename-cascade RPCs). | **Admin Orders & Audit** tab (full multi-filter, inline audit log, Reverse Delivery, WhatsApp/CSV/PDF share), **Manage -> Distributors** (CRUD, login provisioning, stock, stock orders), **Manage -> Shops & Geography** (CRUD, `owner_name`, duplicate merge, Cities & Areas). | Verify merged/inactive shops disappear from `0.1.19` field phones; verify strict distributor isolation. |
| **Phase 2: Company & Contractor Stock** | `202612xx03_company_contractor_stock.sql` (extend `suppliers`, create `stock_locations`, `company_stock_movements`, `company_stock_levels`, `company_stock_by_location_sku`, extend `stock_orders`/`stock_order_lines`, add inward/transfer/reconcile/fulfillment RPCs). | **Admin Stock** tab (`Company & Contractors` ledger with per-contractor `(i)` breakdown, Inward/Batches, Transfers, Physical Count/Wastage, Contractors master, and end-to-end **Stock Orders Fulfillment** workbench). | Verify atomic double-entry transfers, idempotent distributor stock crediting on dispatch, zero regression on `distributor_stock()`. |
| **Phase 3: Team HR, Payments & Catalog/Schemes** | `202612xx04_team_finance_catalog_schemes.sql` (`employees.active`, `attendance` overrides, `product_collections.active`, `product_price_history`, `schemes`, admin RLS on `payments`, team/attendance/timeline/payroll/payments/catalog RPCs). | **Admin Team** tab (Salesmen CRUD, Attendance `CalendarGrid` overrides, Day GPS Trail timeline, Performance, Payroll Estimator & Payouts), **Distributor Payments & Credit**, **Manage -> Products & Pricing** (SKUs, Collections, Price History, Schemes). | Full 5-role RLS suite + end-to-end Android APK smoke test across Admin, Salesman, and Distributor logins. |

---

## 4. Open Questions for User Feedback (Confirm Before Coding Begins)

1. **Contractor Stock Scope (Finished Goods vs. Raw/Packing Material):**
   What exactly do contractors hold that you want tracked in the `Stock` tab?
   - **Option A (Recommended for Phase 2):** Finished packed SKUs only (1:1 with the sales catalogue and distributor `stock_orders`).
   - **Option B:** Finished packed SKUs **plus** raw/packing materials (raw sticks, perfume oil, empty boxes/pouches) with material-issue vs finished-output conversion.

2. **Contractor -> Distributor Dispatch & Distributor Stock Credit Timing:**
   - Can a contractor ship directly to a distributor (`Contractor -> Distributor`), does stock always pass through a PrayPure company warehouse first (`Contractor -> Warehouse -> Distributor`), or **both**?
   - When Admin dispatches a distributor's `stock_orders`, should the distributor's stock (`stock_movements`) credit **immediately on Admin Dispatch**, or stay `"Dispatched / In Transit"` until the distributor taps **"Mark Received"** on their mobile app (with an admin override)?

3. **Carton Sizes (`CRD`) Now vs. Later:**
   `products.carton_quantity` is already nullable in Supabase. Should we keep it nullable and ship the Admin shell strictly with **`Box` & `DZ`** (matching `0.1.19`), or do you have confirmed boxes-per-carton counts per collection ready to enter now?

4. **Salesman Shop Onboarding Behavior:**
   Once admin-only screens (`People & zones`, `Record a payout`, `Team locations`, `Stock`, salesman/distributor onboarding) are removed from `SalesmanDashboard`, should salesmen keep **"Onboard a shop"** (creating a new dealer with optional shop login) inside their `More` tab, or only use **"Add dealer"** (`NewShopScreen`, no login creation) and leave all login creation to Admin?

5. **Distributor Payments & Credit Tracking (`public.payments` / `credit_openings`):**
   Do you want distributor payment collection & credit-days aging tracked inside the Admin mobile shell (Phase 3), or is financial accounting kept strictly in Vyapar/Tally (keeping Distributors focused on Orders + Stock + Territory)?

6. **Schemes & Custom Distributor Pricing:**
   - Do you want structured **Scheme rules** (e.g., *"Buy 1 DZ -> 1 Box Free"* with validity dates) managed in `Products & Pricing`, or is tracking ad-hoc `₹0` free items from orders enough for now?
   - Is `distributor_price` uniform across all distributors, or do specific distributors have custom negotiated trade rates?

7. **Attendance Overrides & Payroll Estimator:**
   Should `Team -> Payouts` include the **Monthly Payroll Estimator** (calculating net balance from `monthly_salary`, `unpaid_leave_deduct`, and `daily_allowance` vs `employee_payments`), or just Attendance Calendar overrides + `Record Payout`?

8. **Admin Role Granularity:**
   Will every `admin` login have full super-admin access (including salesman salaries, pricing, and password resets), or do you also need a restricted **"Operations / Dispatch Manager"** role (can manage stock, orders, and shops, cannot view salaries or reset admin passwords)?
