# PrayPure Connect — Architecture, Database Schema & App Flows Review Pack

**Prepared for:** Owner & External Technical Review  
**Codebase:** `C:\pp` (Expo / React Native mobile & web client) and `supabase/` (33 SQL migrations & 5 PGlite test suites)  
**Production Baseline:** Release **`0.1.23`** (`versionCode: 24`, live in Supabase — **46 `public` tables**, **4 views**, **1 trigger**, **33 migrations** through `20261205161000`)  
**Security & Timezone Note:** No passwords, credentials, or secret values are included in this document. All timestamps and business days in the system use **IST (`Asia/Kolkata`, UTC+5:30)**.

---

## Table of Contents

1. [Overview & System Architecture](#1-overview--system-architecture)
   - 1.1 Purpose, Roles, Admin Tabs & Single-App Routing
   - 1.2 Tech Stack & Runtime Configuration
   - 1.3 Authentication, Phone-Email Mapping & Password Lifecycle
   - 1.4 What Changed in `0.1.15` to `0.1.23`
   - 1.5 Core Operational Rules (Order Metrics, Sales Overview, Valuation, Catalogue)
2. [Database Schema & Security Surface](#2-database-schema--security-surface)
   - 2.1 Entity-Relationship Diagrams (3 Domain Panels)
   - 2.2 Enums, Allowed Statuses & State Transitions
   - 2.3 Database Views (`stock_by_distributor_sku`, `stock_restock_summary`, `company_stock_by_location_sku`, `private.retail_order_metrics`)
   - 2.4 Base Table Reference (`<= 0.1.20`, 35 Tables)
   - 2.5 Schema Extensions & New Tables Live in `0.1.21`–`0.1.23` (11 New Tables)
   - 2.6 Functions & RPC Reference (Base + `20261205100000`–`20261205161000`)
   - 2.7 Row-Level Security (RLS) Summary by Role & Table
   - 2.8 Triggers
   - 2.9 Seed & Dummy Data Identification
   - 2.10 Known Risks, Resolved Findings & Open Questions
3. [App Flows (Step-by-Step Diagrams & Code Trace)](#3-app-flows-step-by-step-diagrams--code-trace)
   - Flow 1 & 2: Role-Based Routing, Sign In, Forced Password Change & Admin PIN Lock
   - Flow 3: Salesman Daily Start (Attendance, Daily Distributor & GPS Tracking)
   - Flow 4 & 5: Add Shop, Territory Picker & Record Visit / Note
   - Flow 6: Take Order for a Shop (Grouped Picker, DZ/Box, Voice, Scheme, Offline, GPS)
   - Flow 7, 8 & 9: Edit / Amend / Adjust Order, Repeat Order & WhatsApp Share
   - Flow 10: Salesman Sales Summary, Paged Orders, Calendar & Pay Allowance
   - Flow 11: Distributor Receives & Manages Orders (Stock Gate, Partial Delivery, Undo)
   - Flow 12 & 13: Distributor Current Stock, Custom Rates & Replenishment Stock Orders
   - Flow 14 & 15: Admin 5-Tab Operations (Sales Overview, Stock Valuation, Warehouse, Pricing, Team, Manage)
   - Flow 16: Distributor Profile, Metric Parity & Salesman Visit Days
4. [Glossary & One-Page Role-Permission Matrix](#4-glossary--one-page-role-permission-matrix)

---

## 1. Overview & System Architecture

### 1.1 Purpose, Roles, Admin Tabs & Single-App Routing

**PrayPure Connect** is a single Expo/React Native application (`com.praypure.connect`) backed by Supabase PostgreSQL that digitizes daily B2B field sales, distributor order fulfillment, company & distributor inventory ledgers, per-distributor pricing, payroll/payout governance, and company-to-distributor stock replenishment for PrayPure's incense/agarbatti distribution network.

There are **three active operational roles** (plus a legacy `retailer` role in the schema and `Dashboard.tsx`):

| Role | Live Accounts (`profiles`) | Entry Shell in `App.tsx` | Primary Responsibilities |
|---|---|---|---|
| **`salesman`** | 2 active (`IND`, `KET`) | `Dashboard` (5 tabs: `Home`, `Shops`, `Orders`, `Products`, `More`) | Daily distributor selection, attendance marking (protected from overwriting admin overrides), Android background GPS tracking, adding/pinning shops, logging shop visits, booking field orders (grouped catalogue, SKU + assorted mix, DZ/Box, voice, ₹0 free schemes, offline SecureStore queue), editing/cancelling own orders, repeating orders, paged order history (`OrderDateBar`), WhatsApp slips, viewing monthly calendar & allowance/pay breakdown. |
| **`distributor`** | 4 active (6 distributor entities) | `DistributorDashboard` (4 tabs: `Home`, `Orders`, `Stock`, `Profile`) | Reviewing/accepting/declining/reopening/adjusting retail orders, **server stock-gated full and partial deliveries** (`DeliverOrderModal` grouped by collection + per-batch undo), maintaining opening/received/adjustment/count stock ledger & reorder levels, placing/editing/cancelling replenishment stock orders (at per-distributor custom rates when set), viewing `"Placed by Admin"` badges, and checking salesman visit days & parity order totals. |
| **`admin`** | 1 active | **`AdminDashboard` (5 tabs: `Home`, `Stock`, `Orders`, `Team`, `Manage`) + optional `AdminLockScreen` 4-digit idle PIN** | Full operations console: (1) **`Home`** (`AdminHomeScreen`): Secondary sales (Today's book, MTD, YTD), Primary sales (Fulfilled/Booked/Pending Today, MTD, YTD), Company stock valuation at MRP (switchable basis), alerts & quick actions; (2) **`Stock`** (`AdminStockScreen`): `Owned` (MAIN-WH & contractors grouped stock, entry/transfer/reconcile), `Requests` (paged replenishment inbox with WH dispatch & undo), `Distributors` (5 sub-tabs: Stock, Adjust+Voice, Order on behalf+Voice+Immediate Fulfil, Custom Rates+History, grouped nested History); (3) **`Orders`** (`AdminOrdersScreen`): paged retail orders (`OrderDateBar`), delivered history & audit; (4) **`Team`** (`AdminTeamScreen`): salesman timeframe sales, `"View orders →"` drill-down, attendance override, GPS trail map, payroll allowance breakdown & Payout Edit/Void with audit; (5) **`Manage`** (`AdminManageScreen`): Distributors (timeframe sales, areas, salesmen, login provisioning), Shops & Duplicate Soft-Merge, Catalog & Price History, Cities & Areas, Accounts & Security/Settings, Audit Logs, Password & PIN Lock. |
| `retailer` *(legacy/unused)* | 0 active | `Dashboard` (4 tabs; `Shops` hidden) | Direct retailer self-ordering without prices shown (`hidePrices = true`). Not provisioned in current production data. |

![Diagram 01 — Role Routing & Screen Map](diagrams/01-architecture-routing.svg)

### 1.2 Tech Stack & Runtime Configuration

- **Mobile / Web Client (`C:\pp`):**
  - Expo SDK `~56.0.24`, React Native `0.85.3`, React `19.2.3`, TypeScript `6.0.3`
  - Supabase JS client `@supabase/supabase-js` `^2.119.2` (Session persisted in `expo-secure-store` on native via `SecureStore` chunking adapter)
  - Location & Background Service: `expo-location`, `expo-task-manager` (`pp-location-tracking` Android foreground service)
  - Voice Order Parsing: `expo-speech-recognition` (`src/voiceOrder.ts`, `src/VoiceOrderButton.tsx`, used in retail booking and Admin distributor stock adjust/on-behalf ordering)
  - Offline Queue & Local Flags: `expo-secure-store` (`src/offlineDraft.ts`, `src/tracking.ts`, `AdminLockScreen` PIN hash, `pp.pw_prompt_seen.<userId>`)
  - Shared UI Modules: `src/ProductBrowser.tsx` (grouped catalogue), `src/OrderDateBar.tsx` (IST date presets + paging bar), `src/DeliverOrderModal.tsx` (grouped partial delivery modal), `src/InfoIcon.tsx` (metric explanations)
  - Icons: `lucide-react-native`
- **Backend (`supabase/`):**
  - Supabase PostgreSQL + PostgREST RPC API + Supabase Auth (`auth.users`)
  - **33 SQL migrations** (`20261128115019` through `20261205161000`, all applied live for `0.1.23`)
  - **5 PGlite local SQL test suites** (`supabase/tests/`: `admin_0121_and_partial_deliveries.sql`, `order_totals_parity_0122.sql`, `release_0123_stock_paging_catalogue_payouts.sql`, `release_0123_pricing_team_home_valuation.sql`, plus existing schema tests)
- **Timezone & Units Convention:**
  - All daily cutoffs (`day_sheet`, `list_my_orders`, `attendance`, `tracking_config`, `admin_dashboard_summary`, `distributor_salesman_visit_days`) convert timestamps via `timezone('Asia/Kolkata', now())` (**IST, UTC+5:30**).
  - Quantities in `orders`, `order_lines`, `order_mix_lines`, `stock_movements`, and `company_stock_movements` are stored in **boxes** (integer units). Collections with `sellsByDozen(collectionName)` expose a UI toggle where **1 Dozen = 12 Boxes**.
  - Order booking kill-switch: controlled client-side by `EXPO_PUBLIC_ORDER_BOOKING_ENABLED` (`src/bookingFlag.ts` defaults `true` on native; `src/bookingFlag.web.ts` hardcodes `false` on web) and server-side by `business_settings.order_booking_enabled = 'true'::jsonb`.

### 1.3 Authentication, Phone-Email Mapping & Password Lifecycle

1. **Phone-to-Email Normalization (`src/format.ts` `loginFromPhoneOrEmail` & `private.phone_login_email`):**
   - If the login input contains `@`, it is passed directly to `supabase.auth.signInWithPassword({ email, password })` (used by `admin`).
   - Otherwise, non-digits are stripped (stripping optional leading `+91`/`91` when 12 digits) and validated as exactly **10 digits**, mapping deterministically to **`<10_digits>@phone.praypure.local`**.
2. **Profile & Active Gate (`App.tsx` `Connector`):**
   - After Auth sign-in, `App.tsx` queries `public.profiles` for `auth.uid()`. If no row exists, `active = false`, or `role` is unrecognized, the client immediately calls `supabase.auth.signOut()` and displays an access-denied message.
3. **Account Provisioning & Password Policy:**
   - Initial field/distributor accounts are provisioned by Admin onboarding RPCs (`register_salesman`, `register_distributor`, `admin_provision_distributor_login`, `admin_create_admin`) or initial migration helpers (`private.provision_distributor_logins()`), with bcrypt hashes stored exclusively inside Supabase `auth.users`. *(No starter or live passwords are documented in this pack.)*
4. **Password Change, DB-Enforced Reset Gate & Admin PIN Lock:**
   - `ChangePasswordScreen.tsx` enforces `newPassword.length >= 6`, `newPassword !== oldPassword`, and matching confirmation, then calls `supabase.auth.updateUser({ password })` followed by `mark_password_changed()`.
   - **Live since `0.1.21` (`20261205100000`):** `profiles.must_change_password` + `my_password_status()` + `mark_password_changed()` allow Admin password resets (`admin_reset_user_password` with optional session revocation) to force a mandatory password change immediately on next sign-in across all roles.
   - **Admin Idle PIN Lock (`AdminLockScreen.tsx`):** Optional device-local 4-digit PIN (stored hashed in `SecureStore`) configurable from `Manage -> Admin PIN Lock` to lock the Admin console on resume/idle.

### 1.4 What Changed in `0.1.15` to `0.1.23`

| Version | Status | Key Changes Shipped |
|---|---|---|
| **`0.1.15`–`0.1.19`** | Live (superseded base) | Core field order booking, assorted mix lines (`order_mix_lines`), attendance & payouts, Android background GPS (`location_pings` + `TrackingConsent`), order editing (`edit_order` / `adjust_order`), per-line price overrides & ₹0 free schemes (`PriceField`), shop visits (`shop_visits`), city/area pickers, and distributor login provisioning. |
| **`0.1.20`** (`versionCode: 21`) | Live (superseded base) | Added distributor inventory ledger (`stock_movements`, `stock_levels`, `stock_by_distributor_sku`, `stock_restock_summary`), distributor replenishment stock orders (`stock_orders`, `stock_order_lines`, `stock_order_history`), `DistributorDashboard` (4 tabs), `AdminStockOrdersScreen`, delivery reversal, and monthly salesman visit calendar (`distributor_salesman_visit_days`). |
| **`0.1.21`** (`20261205100000`–`140000`) | **Live in Production** | Launched the **5-tab `AdminDashboard`** (`Home`, `Stock`, `Orders`, `Team`, `Manage`) + `AdminLockScreen` PIN; added `admin_audit_logs`, `profiles.must_change_password`, shop **soft-merge** (`retailers.merged_into_id` + `resolve_active_retailer`), **company & contractor warehouse stock** (`stock_locations` with `MAIN-WH`, `company_stock_movements`, `stock_order_dispatches`), attendance admin-override protection, `product_price_history`, and **server-side stock-gated delivery with atomic partial deliveries & per-batch undo** (`order_deliveries`, `order_delivery_items`, `deliver_order_lines`, `undo_order_delivery`). |
| **`0.1.22`** (`20261205150000`) | **Live in Production** | Introduced canonical `private.retail_order_metrics` view enforcing **`orders = pending + delivered`** parity across Distributor Home, Distributor Profile, Salesman Day Sheet, Order Inbox, Admin Dashboard, and Admin Orders (splitting partially delivered orders into delivered vs remaining amounts/units + explicit `partially_delivered_count`), and revoked stray `anon` grant on `my_attendance_month`. |
| **`0.1.23`** (`versionCode: 24`, `20261205160000`–`161000`) | **Current Production Release** | Hardened catalogue & stock RPCs against blank/`"undefined"` labels; enforced the **Shared Grouped Catalogue Rule** across all roles; added **Admin Distributor Stock 5 sub-tabs** (Stock, Adjust+Voice, Order on behalf+Voice+Immediate Fulfil with `"Placed by Admin"` badge, Custom Rates+History, nested grouped History); added **per-distributor pricing** (`distributor_product_prices`, `distributor_price_history`) isolated per distributor; added **25/page server-side paging & `OrderDateBar`** (`list_my_orders`, `admin_stock_orders`, `admin_list_orders`); upgraded **Admin Home** with **Secondary sales (Today's book, MTD, YTD)**, **Primary sales (Fulfilled/Booked/Pending Today, MTD, YTD)**, and **Company Stock Valuation at MRP** with switchable `business_settings.stock_valuation_basis` (`mrp`/`cost`) + nullable `product_collections.cost_price`; added **Team & Distributor timeframe sales** (`range_sales` + `"View orders →"` drill-down, fixing the `0.1.21` `admin_list_distributors` view bug); and added explicit **Payout Allowance breakdown** plus **Edit/Void payouts with audit trail**. |

### 1.5 Core Operational Rules (Live in `0.1.23`)

1. **Canonical Order Metric Rule (`orders = pending + delivered`):**
   - Computed centrally by `private.retail_order_metrics` (`20261205150000`) over active retail orders (`kind = 'retail'`, excluding `cancelled` and `declined`).
   - **Counts:** `total_orders = pending_orders + delivered_orders`, where `pending_orders` includes `pending`, `approved`, and `partially_delivered` (with `partially_delivered_count` surfaced explicitly as a sub-count).
   - **Amounts & Units:** Delivered revenue/units reflect actual delivered quantities (`delivered_amount`, `delivered_units`), while pending revenue/units reflect remaining undelivered quantities (`pending_amount = total_amount - delivered_amount`), guaranteeing exact arithmetic parity across every screen.
2. **Admin Sales Overview — Secondary vs Primary Sales (`admin_dashboard_summary`):**
   - **Secondary sales (Retail):** Retail orders placed for shops (`kind = 'retail'`, non-cancelled/non-declined), reported for **Today's book** (clearly labeled as secondary retail sales with an `InfoIcon`), **This month (MTD)**, and **This year (YTD)** — showing booked, delivered, pending, units, and partial delivery counts.
   - **Primary sales (Distributor Stock Orders):** Replenishment `stock_orders` (both distributor-placed and Admin on-behalf), reported for **Today**, **This month (MTD)**, and **This year (YTD)** with three explicit metrics:
     - **Fulfilled** *(headline)*: `status = 'fulfilled'` dated by IST `coalesce(fulfilled_at, created_at)`.
     - **Booked** *(including Stock Orders YTD)*: `status in ('submitted', 'received', 'fulfilled')` dated by IST `created_at`.
     - **Pending**: `status in ('submitted', 'received')`.
3. **Company Stock Valuation at MRP with Switchable Basis:**
   - `private.stock_valuation_basis()` reads `business_settings.stock_valuation_basis` (default **`'mrp'`**, switchable to **`'cost'`** without any mobile app changes).
   - `product_collections.cost_price` (`numeric(12,2)`, nullable) stores real cost prices when configured and is never invented or defaulted to MRP.
   - `private.company_stock_valuation()` computes total boxes, total value, basis label, `cost_missing_skus` (when basis is `'cost'`), and breakdowns by `location` and `collection`, powering both `AdminHomeScreen` and `AdminStockScreen`.
4. **Shared Grouped Catalogue Golden Rule (`docs/UI_CATALOGUE_RULE.md`):**
   - Every product picker, stock list, catalog editor, and delivery checklist across Salesman, Distributor, and Admin (`ProductBrowser`, `ProductsScreen`, `BookingScreen`, `EditOrderScreen`, `DistributorStockScreen`, `StockScreen`, `DeliverOrderModal`, `AdminStockScreen`, `AdminCatalogScreen`) groups products by **`product_collections.name`** ordered by **`product_collections.sort_order`** (never ASCII alphabetical), expands to fragrances with compact `QuantityStepper` (`Box` / `DZ`), and strips blank, null, or literal `"undefined"` labels in both SQL and UI (`safeText()`).

---

## 2. Database Schema & Security Surface

### 2.1 Entity-Relationship Diagrams (3 Domain Panels)

To keep every table, primary key, foreign key, and cardinal relationship readable without microscopic text, the **46 live `public` tables** are split across three domain ER diagrams.

![Diagram 02 — ER-1: Identity, Territory, Field Force & Admin Audit](diagrams/02-er-identity-territory.svg)

![Diagram 03 — ER-2: Catalog, Custom Pricing, Retail Orders & Partial Deliveries](diagrams/03-er-orders-deliveries.svg)

![Diagram 04 — ER-3: Distributor Stock, Stock Orders & Company Warehouse](diagrams/04-er-stock-warehouse.svg)

### 2.2 Enums, Allowed Statuses & State Transitions

PostgreSQL enforces allowed values via `CHECK` constraints rather than custom `CREATE TYPE` enums.

![Diagram 05 — Order & Stock Order State Machines](diagrams/05-state-machines.svg)

#### A. Order Statuses (`orders.status`) & History Events (`order_status_history.event`)

| Status / Event | Allowed Values | Live `0.1.23` Transitions & Role Guards |
|---|---|---|
| `orders.status` | `pending`, `approved`, `partially_delivered`, `delivered`, `declined`, `cancelled` | • `book_field_order` / `edit_order` -> **`pending`**<br>• `accept`: `pending` -> **`approved`** (Distributor / Admin)<br>• `decline` (+ required reason): `pending` \| `approved` -> **`declined`** (Distributor / Admin)<br>• `reopen`: **`declined` -> `approved`** only (Distributor / Admin)<br>• `cancel` (+ required reason): `pending` \| `approved` -> **`cancelled`** (**Creator or Admin only**; distributors must `decline` instead)<br>• `deliver`: `pending` \| `approved` \| `partially_delivered` -> **`delivered`** (Distributor / Admin; **server-side stock-gated** via `deliver_order_lines`, blocks if any line is short)<br>• `deliver_order_lines`: `pending` \| `approved` \| `partially_delivered` -> **`partially_delivered`** (if remaining > 0) or **`delivered`** (if remaining = 0)<br>• `reverse` / `undo_order_delivery`: `delivered` \| `partially_delivered` -> **`partially_delivered`** (if earlier batches remain) or **`approved`** (if all batches reversed) |
| `order_status_history.event` | `placed`, `accepted`, `declined`, `cancelled`, `partially_delivered`, `delivered`, `edited`, `delivery_reversed`, `adjusted`, `reopened` | Appended atomically by `private.stamp_order(...)` and `deliver_order_lines(...)` alongside `orders.status_changed_at`, `status_changed_by`, `status_changed_by_name`, and `status_note`. |
| `order_line_changes.change` | `added`, `removed`, `quantity_changed`, `price_changed`, `discount_changed`, `delivered`, `delivery_reversed` | Written on `edit_order` / `adjust_order` and per delivery/reversal batch. |

#### B. Stock Order Statuses (`stock_orders.status`) & Events (`stock_order_history.event`)

- **`stock_orders.status`**: `submitted` -> `received` -> `fulfilled` | `cancelled`
- **`stock_order_history.event`**: `submitted`, `edited`, `received`, `fulfilled`, `fulfilment_reversed`, `cancelled`
- **Transitions**:
  - `place_stock_order` -> `submitted` (Distributor or **Admin on behalf** — tags `created_by_role = 'admin'` & `created_by_name`, applies per-distributor custom rates from `distributor_product_prices` when set; Admin UI also offers optional immediate fulfilment)
  - `edit_stock_order` / `cancel_stock_order` -> allowed only while `status = 'submitted'` (Distributor or Admin)
  - `admin_stock_order_status('receive')`: `submitted` -> `received` (Admin)
  - `admin_stock_order_status('fulfill', p_source_location, p_challan_ref)`: `submitted` \| `received` -> `fulfilled`; inserts positive distributor `stock_movements` (`reason = 'received'`, `stock_order_id`, `actor_role`, `actor_name`), and optionally deducts `company_stock_movements` from `p_source_location` (`MAIN-WH` or contractor) with a `stock_order_dispatches` + `stock_order_dispatch_lines` record (blocking if warehouse stock is short)
  - `admin_stock_order_status('undo_fulfill')`: `fulfilled` -> `received` (+ reason); inserts negative distributor `stock_movements` (`reason = 'fulfilment_reversed'`) and atomically restores `company_stock_movements` if dispatched
  - `admin_stock_order_status('cancel')`: `submitted` \| `received` -> `cancelled` (+ reason) (Admin)

#### C. Stock Movement Reasons & Other Enums

- **`stock_movements.reason`** *(enforced in RPCs)*: `opening` (+), `received` (+ from manual entry, fulfilled stock order, or warehouse transfer), `adjustment` (+/-), `count` (+/- delta to target), `delivered` (- on order delivery), `delivery_reversed` (+ on delivery undo), `fulfilment_reversed` (- on stock order undo_fulfill).
- **`company_stock_movements.reason`**: `opening`, `production_inward`, `purchase_inward`, `transfer_out`, `transfer_in`, `dispatch_to_distributor`, `dispatch_reversed`, `adjustment`, `count`, `write_off`.
- **`profiles.role`**: `admin`, `salesman`, `distributor`, `retailer` (XOR link check ensures `admin` has 0 entity FKs; each other role has exactly 1 matching entity FK).
- **`attendance.status`**: `present`, `unpaid_leave`, `paid_leave`, `holiday`.
- **`orders.kind`**: `retail`, `replenishment`.
- **`location_pings.source`**: `background`, `app_open`, `heartbeat`.
- **`sales_assignments.status`**: `active`, `planned`.
- **`shop_visits.reason`**: `No need today`, `Come next time`, `Have enough stock`, `Owner not available`, `Order later`, `Payment pending`, `Other`.
- **`approvals.status`**: `pending`, `approved`, `rejected`.

---

### 2.3 Database Views (4 Live Views)

1. **`public.stock_by_distributor_sku`** *(`authenticated SELECT`, filtered by `WHERE private.stock_owner(k.distributor_id)`)*
   - Keys = union of `(distributor_id, product_id)` in `stock_movements` (where `product_id IS NOT NULL`) and `stock_levels`.
   - Columns: `distributor_id`, `distributor`, `product_id`, `sku`, `collection`, `fragrance`, `opening` (`reason='opening'`), `received` (`reason='received'`), `adjusted` (`reason in ('adjustment','count')`), `delivered_out` (`-sum(delta) where reason in ('delivered','delivery_reversed')`), `current_stock` (`sum(delta)` across all reasons), `reorder_level`, `needs_restock` (`current_stock <= reorder_level`), `shortfall` (`greatest(reorder_level - current_stock, 0)`).
   - *Reviewer note:* Because `received` filters strictly on `reason = 'received'`, reversing a stock order (`reason = 'fulfilment_reversed'`) reduces `current_stock` accurately via `sum(delta)` but does **not** decrement the `received` summary column.
2. **`public.stock_restock_summary`** *(`authenticated SELECT`)*
   - Aggregates `stock_by_distributor_sku` by `(product_id, sku, collection, fragrance)` into `total_stock`, `total_reorder_level`, `distributors_low`, `total_shortfall`.
   - *Fixed in `0.1.23` (`20261205161000`):* The earlier `0.1.21` SQL bug where `admin_list_distributors` queried `distributor_id`/`needs_restock` from this view was resolved by switching it to `public.stock_by_distributor_sku`.
3. **`public.company_stock_by_location_sku`** *(Live since `0.1.21` — `20261205120000`, admin-only read via RPCs)*
   - Aggregates `company_stock_movements` + `company_stock_levels` per `(location_id, location_code, location_name, location_kind, product_id, sku, collection, fragrance)` returning `inward`, `transferred_out`, `dispatched_out`, `adjusted`, `current_stock`, `reorder_level`, `needs_restock`, `shortfall`.
4. **`private.retail_order_metrics`** *(Live since `0.1.22` — `20261205150000`, internal canonical view)*
   - Single source of truth for retail order arithmetic (`kind = 'retail'`, excluding `cancelled`/`declined`), providing per-order `booked_units`, `delivered_units`, `pending_units`, `booked_amount`, `delivered_amount`, `pending_amount`, and status flags (`is_delivered`, `is_pending`, `is_partially_delivered`) so **`orders = pending + delivered`** holds identically across every Distributor, Salesman, and Admin screen.

---

### 2.4 Base Table Reference (`<= 0.1.20`, 35 Tables)

All columns, PostgreSQL types, nullability, defaults, PKs, FKs, unique/check constraints, indexes, and RLS policies below are extracted directly from the live database catalog.

### `approvals` (Live `0.1.20` — approx 0 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `requested_by` | `uuid` | YES | — |
| `kind` | `text` | NO | — |
| `payload` | `jsonb` | NO | — |
| `status` | `text` | NO | `'pending'::text` |
| `created_at` | `timestamp with time zone` | NO | `now()` |
| `resolved_at` | `timestamp with time zone` | YES | — |

**Constraints:**
- **CHK** `approvals_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))`
- **FK** `approvals_requested_by_fkey`: `FOREIGN KEY (requested_by) REFERENCES auth.users(id)`
- **PK** `approvals_pkey`: `PRIMARY KEY (id)`

**RLS Policies:** None (all direct client reads/writes denied; accessed via `SECURITY DEFINER` RPCs only).

### `areas` (Live `0.1.20` — approx 15 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `name` | `text` | NO | — |
| `distributor_id` | `uuid` | NO | — |
| `city_id` | `uuid` | YES | — |

**Constraints:**
- **FK** `areas_city_id_fkey`: `FOREIGN KEY (city_id) REFERENCES cities(id)`
- **FK** `areas_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **PK** `areas_pkey`: `PRIMARY KEY (id)`
- **UQ** `areas_distributor_id_name_key`: `UNIQUE (distributor_id, name)`

**Indexes:**
- `areas_city_idx`: `CREATE INDEX areas_city_idx ON public.areas USING btree (city_id)`

**RLS Policies:**
- `area_read` (`SELECT` to `{authenticated}`): `private.can_distributor(distributor_id)`

### `attendance` (Live `0.1.20` — approx 1 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `employee_id` | `uuid` | NO | — |
| `day` | `date` | NO | — |
| `status` | `text` | NO | — |
| `market_visit` | `boolean` | NO | `false` |

**Constraints:**
- **CHK** `attendance_status_check`: `CHECK ((status = ANY (ARRAY['present'::text, 'unpaid_leave'::text, 'paid_leave'::text, 'holiday'::text])))`
- **FK** `attendance_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **PK** `attendance_pkey`: `PRIMARY KEY (employee_id, day)`

**RLS Policies:**
- `attendance_read` (`SELECT` to `{authenticated}`): `private.is_employee(employee_id)`

### `backup_runs` (Live `0.1.20` — approx 0 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `started_at` | `timestamp with time zone` | NO | `now()` |
| `completed_at` | `timestamp with time zone` | YES | — |
| `status` | `text` | NO | — |
| `details` | `text` | YES | — |

**Constraints:**
- **CHK** `backup_runs_status_check`: `CHECK ((status = ANY (ARRAY['running'::text, 'success'::text, 'failed'::text])))`
- **PK** `backup_runs_pkey`: `PRIMARY KEY (id)`

**RLS Policies:** None (all direct client reads/writes denied; accessed via `SECURITY DEFINER` RPCs only).

### `business_settings` (Live `0.1.20` — approx 25 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `key` | `text` | NO | — |
| `value` | `jsonb` | NO | — |

**Constraints:**
- **PK** `business_settings_pkey`: `PRIMARY KEY (key)`

**RLS Policies:**
- `settings_read` (`SELECT` to `{authenticated}`): `private.is_admin()`

### `cities` (Live `0.1.20` — approx 1 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `name` | `text` | NO | — |
| `active` | `boolean` | NO | `true` |
| `sort_order` | `integer` | NO | `0` |
| `created_at` | `timestamp with time zone` | NO | `now()` |

**Constraints:**
- **CHK** `cities_name_check`: `CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80)))`
- **PK** `cities_pkey`: `PRIMARY KEY (id)`

**Indexes:**
- `cities_name_key`: `CREATE UNIQUE INDEX cities_name_key ON public.cities USING btree (lower(btrim(name)))`

**RLS Policies:**
- `city_read` (`SELECT` to `{authenticated}`): `(auth.uid() IS NOT NULL)`

### `city_areas` (Live `0.1.20` — approx 0 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `city_id` | `uuid` | NO | — |
| `name` | `text` | NO | — |
| `created_at` | `timestamp with time zone` | NO | `now()` |

**Constraints:**
- **CHK** `city_areas_name_check`: `CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80)))`
- **FK** `city_areas_city_id_fkey`: `FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE CASCADE`
- **PK** `city_areas_pkey`: `PRIMARY KEY (id)`

**Indexes:**
- `city_areas_name_key`: `CREATE UNIQUE INDEX city_areas_name_key ON public.city_areas USING btree (city_id, lower(btrim(name)))`

**RLS Policies:**
- `city_area_read` (`SELECT` to `{public}`): `(EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = auth.uid()) AND p.active AND (p.role = ANY (ARRAY['admin'::text, 'salesman'::text])))))`

### `credit_openings` (Live `0.1.20` — approx 4 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `source_key` | `text` | NO | — |
| `distributor_id` | `uuid` | YES | — |
| `party_name` | `text` | NO | — |
| `as_of` | `date` | YES | — |
| `due_date` | `date` | YES | — |
| `amount` | `numeric` | NO | — |
| `source` | `text` | NO | — |
| `notes` | `text` | YES | — |

**Constraints:**
- **CHK** `credit_openings_amount_check`: `CHECK ((amount >= (0)::numeric))`
- **FK** `credit_openings_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **PK** `credit_openings_pkey`: `PRIMARY KEY (id)`
- **UQ** `credit_openings_source_key_key`: `UNIQUE (source_key)`

**RLS Policies:**
- `credit_read` (`SELECT` to `{authenticated}`): `(private.is_admin() OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = auth.uid()) AND p.active AND (p.role = 'distributor'::text) AND (p.distributor_id = credit_openings.distributor_id)))))`

### `daily_distributor` (Live `0.1.20` — approx 1 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `employee_id` | `uuid` | NO | — |
| `day` | `date` | NO | — |
| `distributor_id` | `uuid` | NO | — |

**Constraints:**
- **FK** `daily_distributor_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **FK** `daily_distributor_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **PK** `daily_distributor_pkey`: `PRIMARY KEY (employee_id, day)`

**RLS Policies:**
- `today_distributor_read` (`SELECT` to `{authenticated}`): `private.is_employee(employee_id)`

### `daily_distributor_log` (Live `0.1.20` — approx 1 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `employee_id` | `uuid` | NO | — |
| `day` | `date` | NO | — |
| `distributor_id` | `uuid` | NO | — |
| `selected_at` | `timestamp with time zone` | NO | `now()` |

**Constraints:**
- **FK** `daily_distributor_log_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE CASCADE`
- **FK** `daily_distributor_log_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE`
- **PK** `daily_distributor_log_pkey`: `PRIMARY KEY (employee_id, day, distributor_id)`

**Indexes:**
- `daily_distributor_log_dist_day_idx`: `CREATE INDEX daily_distributor_log_dist_day_idx ON public.daily_distributor_log USING btree (distributor_id, day DESC)`

**RLS Policies:**
- `daily_distributor_log_select` (`SELECT` to `{authenticated}`): `(EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = auth.uid()) AND p.active AND ((p.role = 'admin'::text) OR ((p.role = 'salesman'::text) AND (p.employee_id = daily_distributor_log.employee_id)) OR ((p.role = 'distributor'::text) AND (p.distributor_id = daily_distributor_log.distributor_id))))))`

### `distributors` (Live `0.1.20` — approx 6 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `code` | `text` | NO | — |
| `name` | `text` | NO | — |
| `business_name` | `text` | YES | — |
| `phone` | `text` | YES | — |
| `address` | `text` | YES | — |
| `territory` | `text` | YES | — |
| `start_date` | `date` | YES | — |
| `credit_days` | `integer` | YES | — |
| `active` | `boolean` | NO | `true` |
| `request_key` | `uuid` | YES | — |

**Constraints:**
- **CHK** `distributors_credit_days_check`: `CHECK ((credit_days >= 0))`
- **PK** `distributors_pkey`: `PRIMARY KEY (id)`
- **UQ** `distributors_code_key`: `UNIQUE (code)`
- **UQ** `distributors_request_key_key`: `UNIQUE (request_key)`

**RLS Policies:**
- `distributor_read` (`SELECT` to `{authenticated}`): `private.can_distributor(id)`

### `employee_payments` (Live `0.1.20` — approx 1 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `employee_id` | `uuid` | NO | — |
| `amount` | `numeric` | NO | — |
| `category` | `text` | NO | — |
| `paid_on` | `date` | YES | — |
| `notes` | `text` | YES | — |
| `request_key` | `uuid` | YES | — |

**Constraints:**
- **CHK** `employee_payments_amount_check`: `CHECK ((amount > (0)::numeric))`
- **CHK** `employee_payments_category_check`: `CHECK ((category = ANY (ARRAY['salary'::text, 'allowance'::text, 'advance'::text, 'expense'::text, 'bonus'::text])))`
- **FK** `employee_payments_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **PK** `employee_payments_pkey`: `PRIMARY KEY (id)`
- **UQ** `employee_payments_request_key_key`: `UNIQUE (request_key)`

**RLS Policies:**
- `employee_payment_read` (`SELECT` to `{authenticated}`): `private.is_employee(employee_id)`

### `employees` (Live `0.1.20` — approx 2 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `code` | `text` | NO | — |
| `name` | `text` | NO | — |
| `phone` | `text` | YES | — |
| `joining_date` | `date` | NO | — |
| `monthly_salary` | `numeric` | NO | — |
| `daily_allowance` | `numeric` | NO | — |
| `allowance_basis` | `text` | NO | — |
| `monthly_target` | `numeric` | YES | — |
| `work_start` | `time without time zone` | YES | — |
| `work_end` | `time without time zone` | YES | — |
| `weekly_holiday` | `integer` | YES | — |
| `unpaid_leave_deduct` | `boolean` | NO | `true` |
| `request_key` | `uuid` | YES | — |
| `display_name` | `text` | YES | — |

**Constraints:**
- **CHK** `employees_allowance_basis_check`: `CHECK ((allowance_basis = ANY (ARRAY['attendance'::text, 'market'::text])))`
- **CHK** `employees_daily_allowance_check`: `CHECK ((daily_allowance >= (0)::numeric))`
- **CHK** `employees_display_name_len`: `CHECK (((display_name IS NULL) OR ((char_length(btrim(display_name)) >= 1) AND (char_length(btrim(display_name)) <= 60))))`
- **CHK** `employees_monthly_salary_check`: `CHECK ((monthly_salary >= (0)::numeric))`
- **CHK** `employees_weekly_holiday_check`: `CHECK (((weekly_holiday >= 0) AND (weekly_holiday <= 6)))`
- **PK** `employees_pkey`: `PRIMARY KEY (id)`
- **UQ** `employees_code_key`: `UNIQUE (code)`
- **UQ** `employees_request_key_key`: `UNIQUE (request_key)`

**RLS Policies:**
- `employee_read` (`SELECT` to `{authenticated}`): `private.is_employee(id)`

### `gps_points` (Live `0.1.20` — approx 1 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `employee_id` | `uuid` | NO | — |
| `recorded_at` | `timestamp with time zone` | NO | — |
| `latitude` | `numeric` | NO | — |
| `longitude` | `numeric` | NO | — |

**Constraints:**
- **CHK** `gps_points_latitude_check`: `CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)))`
- **CHK** `gps_points_longitude_check`: `CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))`
- **FK** `gps_points_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **PK** `gps_points_pkey`: `PRIMARY KEY (id)`
- **UQ** `gps_points_employee_id_recorded_at_key`: `UNIQUE (employee_id, recorded_at)`

**RLS Policies:** None (all direct client reads/writes denied; accessed via `SECURITY DEFINER` RPCs only).

### `location_pings` (Live `0.1.20` — approx 3 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | — |
| `employee_id` | `uuid` | NO | — |
| `user_id` | `uuid` | NO | — |
| `latitude` | `numeric` | NO | — |
| `longitude` | `numeric` | NO | — |
| `accuracy_m` | `numeric` | YES | — |
| `recorded_at` | `timestamp with time zone` | NO | — |
| `received_at` | `timestamp with time zone` | NO | `now()` |
| `source` | `text` | NO | `'background'::text` |

**Constraints:**
- **CHK** `location_pings_accuracy_m_check`: `CHECK (((accuracy_m IS NULL) OR (accuracy_m >= (0)::numeric)))`
- **CHK** `location_pings_latitude_check`: `CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)))`
- **CHK** `location_pings_longitude_check`: `CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))`
- **CHK** `location_pings_source_check`: `CHECK ((source = ANY (ARRAY['background'::text, 'app_open'::text, 'heartbeat'::text])))`
- **FK** `location_pings_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **PK** `location_pings_pkey`: `PRIMARY KEY (id)`

**Indexes:**
- `location_pings_employee_time_idx`: `CREATE INDEX location_pings_employee_time_idx ON public.location_pings USING btree (employee_id, recorded_at DESC)`
- `location_pings_time_idx`: `CREATE INDEX location_pings_time_idx ON public.location_pings USING btree (recorded_at)`

**RLS Policies:**
- `ping_read` (`SELECT` to `{authenticated}`): `private.is_employee(employee_id)`

### `order_line_changes` (Live `0.1.20` — approx 1 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `order_id` | `uuid` | NO | — |
| `change` | `text` | NO | — |
| `product_id` | `uuid` | YES | — |
| `collection_name` | `text` | YES | — |
| `label` | `text` | YES | — |
| `old_quantity` | `integer` | YES | — |
| `new_quantity` | `integer` | YES | — |
| `old_price` | `numeric` | YES | — |
| `new_price` | `numeric` | YES | — |
| `free` | `boolean` | NO | `false` |
| `changed_by` | `uuid` | YES | — |
| `changed_by_name` | `text` | YES | — |
| `changed_by_role` | `text` | YES | — |
| `created_at` | `timestamp with time zone` | NO | `now()` |

**Constraints:**
- **CHK** `order_line_changes_change_check`: `CHECK ((change = ANY (ARRAY['added'::text, 'removed'::text, 'quantity_changed'::text, 'price_changed'::text, 'discount_changed'::text])))`
- **FK** `order_line_changes_order_id_fkey`: `FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE`
- **FK** `order_line_changes_product_id_fkey`: `FOREIGN KEY (product_id) REFERENCES products(id)`
- **PK** `order_line_changes_pkey`: `PRIMARY KEY (id)`

**Indexes:**
- `order_line_changes_order_idx`: `CREATE INDEX order_line_changes_order_idx ON public.order_line_changes USING btree (order_id, created_at)`

**RLS Policies:**
- `line_changes_read` (`SELECT` to `{authenticated}`): `(EXISTS ( SELECT 1
   FROM orders o
  WHERE (o.id = order_line_changes.order_id)))`

### `order_lines` (Live `0.1.20` — approx 14 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `order_id` | `uuid` | NO | — |
| `product_id` | `uuid` | NO | — |
| `quantity` | `integer` | NO | — |
| `unit_price` | `numeric` | NO | — |
| `delivered_quantity` | `integer` | NO | `0` |
| `added_by_role` | `text` | YES | — |
| `added_by_name` | `text` | YES | — |
| `added_at` | `timestamp with time zone` | YES | — |
| `original_unit_price` | `numeric` | YES | — |
| `price_edited` | `boolean` | NO | `false` |

**Constraints:**
- **CHK** `order_lines_check`: `CHECK (((delivered_quantity >= 0) AND (delivered_quantity <= quantity)))`
- **CHK** `order_lines_quantity_check`: `CHECK ((quantity > 0))`
- **CHK** `order_lines_unit_price_check`: `CHECK ((unit_price >= (0)::numeric))`
- **FK** `order_lines_order_id_fkey`: `FOREIGN KEY (order_id) REFERENCES orders(id)`
- **FK** `order_lines_product_id_fkey`: `FOREIGN KEY (product_id) REFERENCES products(id)`
- **PK** `order_lines_pkey`: `PRIMARY KEY (id)`
- **UQ** `order_lines_order_id_product_id_key`: `UNIQUE (order_id, product_id)`

**RLS Policies:**
- `line_read` (`SELECT` to `{authenticated}`): `(EXISTS ( SELECT 1
   FROM orders o
  WHERE (o.id = order_lines.order_id)))`

### `order_mix_lines` (Live `0.1.20` — approx 4 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `order_id` | `uuid` | NO | — |
| `collection_name` | `text` | NO | — |
| `quantity` | `integer` | NO | — |
| `unit_price` | `numeric` | NO | — |
| `added_by_role` | `text` | YES | — |
| `added_by_name` | `text` | YES | — |
| `added_at` | `timestamp with time zone` | YES | — |
| `original_unit_price` | `numeric` | YES | — |
| `price_edited` | `boolean` | NO | `false` |

**Constraints:**
- **CHK** `order_mix_lines_collection_name_check`: `CHECK (((char_length(collection_name) >= 1) AND (char_length(collection_name) <= 80)))`
- **CHK** `order_mix_lines_quantity_check`: `CHECK (((quantity > 0) AND (quantity <= 100000)))`
- **CHK** `order_mix_lines_unit_price_check`: `CHECK ((unit_price >= (0)::numeric))`
- **FK** `order_mix_lines_order_id_fkey`: `FOREIGN KEY (order_id) REFERENCES orders(id)`
- **PK** `order_mix_lines_pkey`: `PRIMARY KEY (id)`
- **UQ** `order_mix_lines_order_id_collection_name_key`: `UNIQUE (order_id, collection_name)`

**RLS Policies:**
- `mix_read` (`SELECT` to `{authenticated}`): `(EXISTS ( SELECT 1
   FROM orders o
  WHERE (o.id = order_mix_lines.order_id)))`

### `order_status_history` (Live `0.1.20` — approx 17 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `order_id` | `uuid` | NO | — |
| `event` | `text` | NO | — |
| `from_status` | `text` | YES | — |
| `to_status` | `text` | NO | — |
| `changed_by` | `uuid` | YES | — |
| `changed_by_name` | `text` | YES | — |
| `changed_by_role` | `text` | YES | — |
| `note` | `text` | YES | — |
| `created_at` | `timestamp with time zone` | NO | `now()` |

**Constraints:**
- **CHK** `order_status_history_event_check`: `CHECK ((event = ANY (ARRAY['placed'::text, 'accepted'::text, 'declined'::text, 'cancelled'::text, 'delivered'::text, 'edited'::text, 'delivery_reversed'::text, 'adjusted'::text, 'reopened'::text])))`
- **FK** `order_status_history_order_id_fkey`: `FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE`
- **PK** `order_status_history_pkey`: `PRIMARY KEY (id)`

**Indexes:**
- `order_status_history_order_idx`: `CREATE INDEX order_status_history_order_idx ON public.order_status_history USING btree (order_id, created_at)`

**RLS Policies:**
- `history_read` (`SELECT` to `{authenticated}`): `(EXISTS ( SELECT 1
   FROM orders o
  WHERE (o.id = order_status_history.order_id)))`

### `orders` (Live `0.1.20` — approx 6 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `request_key` | `uuid` | NO | `gen_random_uuid()` |
| `distributor_id` | `uuid` | YES | — |
| `retailer_id` | `uuid` | YES | — |
| `employee_id` | `uuid` | YES | — |
| `created_by` | `uuid` | YES | — |
| `status` | `text` | NO | `'pending'::text` |
| `kind` | `text` | NO | — |
| `delivery_address` | `text` | YES | — |
| `created_at` | `timestamp with time zone` | NO | `now()` |
| `field_note` | `text` | YES | — |
| `delivery_lat` | `numeric` | YES | — |
| `delivery_lng` | `numeric` | YES | — |
| `delivery_accuracy_m` | `numeric` | YES | — |
| `delivery_located_at` | `timestamp with time zone` | YES | — |
| `status_changed_at` | `timestamp with time zone` | YES | — |
| `status_changed_by` | `uuid` | YES | — |
| `status_changed_by_name` | `text` | YES | — |
| `status_note` | `text` | YES | — |
| `edited_at` | `timestamp with time zone` | YES | — |
| `edit_count` | `integer` | NO | `0` |
| `delivered_at` | `timestamp with time zone` | YES | — |
| `delivery_count` | `integer` | NO | `0` |
| `discount` | `numeric` | NO | `0` |

**Constraints:**
- **CHK** `orders_delivery_location_chk`: `CHECK ((((delivery_lat IS NULL) AND (delivery_lng IS NULL)) OR (((delivery_lat >= ('-90'::integer)::numeric) AND (delivery_lat <= (90)::numeric)) AND ((delivery_lng >= ('-180'::integer)::numeric) AND (delivery_lng <= (180)::numeric)))))`
- **CHK** `orders_discount_chk`: `CHECK ((discount >= (0)::numeric))`
- **CHK** `orders_field_note_len`: `CHECK (((field_note IS NULL) OR ((char_length(field_note) >= 1) AND (char_length(field_note) <= 280))))`
- **CHK** `orders_kind_check`: `CHECK ((kind = ANY (ARRAY['retail'::text, 'replenishment'::text])))`
- **CHK** `orders_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'partially_delivered'::text, 'delivered'::text, 'cancelled'::text, 'declined'::text])))`
- **CHK** `orders_status_note_len`: `CHECK (((status_note IS NULL) OR (char_length(status_note) <= 280)))`
- **FK** `orders_created_by_fkey`: `FOREIGN KEY (created_by) REFERENCES auth.users(id)`
- **FK** `orders_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **FK** `orders_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **FK** `orders_retailer_id_fkey`: `FOREIGN KEY (retailer_id) REFERENCES retailers(id)`
- **FK** `orders_status_changed_by_fkey`: `FOREIGN KEY (status_changed_by) REFERENCES auth.users(id)`
- **PK** `orders_pkey`: `PRIMARY KEY (id)`
- **UQ** `orders_request_key_key`: `UNIQUE (request_key)`

**RLS Policies:**
- `order_read` (`SELECT` to `{authenticated}`): `(private.can_distributor(distributor_id) OR private.is_employee(employee_id) OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = auth.uid()) AND p.active AND (p.retailer_id = orders.retailer_id)))))`

### `payments` (Live `0.1.20` — approx 0 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `distributor_id` | `uuid` | YES | — |
| `retailer_id` | `uuid` | YES | — |
| `amount` | `numeric` | NO | — |
| `paid_on` | `date` | NO | — |
| `method` | `text` | YES | — |
| `reference` | `text` | YES | — |
| `created_at` | `timestamp with time zone` | YES | `now()` |

**Constraints:**
- **CHK** `payments_amount_check`: `CHECK ((amount > (0)::numeric))`
- **CHK** `payments_check`: `CHECK ((num_nonnulls(distributor_id, retailer_id) = 1))`
- **FK** `payments_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **FK** `payments_retailer_id_fkey`: `FOREIGN KEY (retailer_id) REFERENCES retailers(id)`
- **PK** `payments_pkey`: `PRIMARY KEY (id)`

**RLS Policies:** None (all direct client reads/writes denied; accessed via `SECURITY DEFINER` RPCs only).

### `procurement` (Live `0.1.20` — approx 0 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `supplier_id` | `uuid` | NO | — |
| `received_on` | `date` | NO | — |
| `invoice_ref` | `text` | YES | — |
| `amount` | `numeric` | YES | — |
| `arrangement` | `text` | YES | — |

**Constraints:**
- **CHK** `procurement_amount_check`: `CHECK ((amount >= (0)::numeric))`
- **CHK** `procurement_arrangement_check`: `CHECK ((arrangement = ANY (ARRAY['finished'::text, 'job_work'::text])))`
- **FK** `procurement_supplier_id_fkey`: `FOREIGN KEY (supplier_id) REFERENCES suppliers(id)`
- **PK** `procurement_pkey`: `PRIMARY KEY (id)`

**RLS Policies:** None (all direct client reads/writes denied; accessed via `SECURITY DEFINER` RPCs only).

### `procurement_lines` (Live `0.1.20` — approx 0 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `procurement_id` | `uuid` | NO | — |
| `product_id` | `uuid` | NO | — |
| `quantity` | `integer` | NO | — |
| `unit_cost` | `numeric` | YES | — |

**Constraints:**
- **CHK** `procurement_lines_quantity_check`: `CHECK ((quantity > 0))`
- **CHK** `procurement_lines_unit_cost_check`: `CHECK ((unit_cost >= (0)::numeric))`
- **FK** `procurement_lines_procurement_id_fkey`: `FOREIGN KEY (procurement_id) REFERENCES procurement(id)`
- **FK** `procurement_lines_product_id_fkey`: `FOREIGN KEY (product_id) REFERENCES products(id)`
- **PK** `procurement_lines_pkey`: `PRIMARY KEY (id)`

**RLS Policies:** None (all direct client reads/writes denied; accessed via `SECURITY DEFINER` RPCs only).

### `product_collections` (Live `0.1.20` — approx 8 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `text` | NO | — |
| `name` | `text` | NO | — |
| `mrp` | `numeric` | NO | — |
| `distributor_price` | `numeric` | NO | — |
| `retailer_price` | `numeric` | NO | — |
| `expected_skus` | `integer` | NO | — |

**Constraints:**
- **PK** `product_collections_pkey`: `PRIMARY KEY (id)`

**RLS Policies:**
- `collection_read` (`SELECT` to `{authenticated}`): `(private.is_admin() OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = auth.uid()) AND p.active AND (p.role = 'distributor'::text)))))`

### `products` (Live `0.1.20` — approx 41 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `sku` | `text` | NO | — |
| `collection_id` | `text` | NO | — |
| `fragrance` | `text` | NO | — |
| `purchase_cost` | `numeric` | YES | — |
| `quick_quantity` | `integer` | YES | — |
| `carton_quantity` | `integer` | YES | — |
| `active` | `boolean` | NO | `true` |

**Constraints:**
- **CHK** `products_carton_quantity_check`: `CHECK ((carton_quantity > 0))`
- **CHK** `products_purchase_cost_check`: `CHECK ((purchase_cost >= (0)::numeric))`
- **CHK** `products_quick_quantity_check`: `CHECK ((quick_quantity > 0))`
- **FK** `products_collection_id_fkey`: `FOREIGN KEY (collection_id) REFERENCES product_collections(id)`
- **PK** `products_pkey`: `PRIMARY KEY (id)`
- **UQ** `products_sku_key`: `UNIQUE (sku)`

**RLS Policies:** None (all direct client reads/writes denied; accessed via `SECURITY DEFINER` RPCs only).

### `profiles` (Live `0.1.20` — approx 7 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `user_id` | `uuid` | NO | — |
| `role` | `text` | NO | — |
| `employee_id` | `uuid` | YES | — |
| `distributor_id` | `uuid` | YES | — |
| `retailer_id` | `uuid` | YES | — |
| `language` | `text` | YES | — |
| `active` | `boolean` | NO | `true` |

**Constraints:**
- **CHK** `profiles_check`: `CHECK ((((role = 'admin'::text) AND (num_nonnulls(employee_id, distributor_id, retailer_id) = 0)) OR ((role = 'salesman'::text) AND (employee_id IS NOT NULL) AND (num_nonnulls(employee_id, distributor_id, retailer_id) = 1)) OR ((role = 'distributor'::text) AND (distributor_id IS NOT NULL) AND (num_nonnulls(employee_id, distributor_id, retailer_id) = 1)) OR ((role = 'retailer'::text) AND (retailer_id IS NOT NULL) AND (num_nonnulls(employee_id, distributor_id, retailer_id) = 1))))`
- **CHK** `profiles_language_check`: `CHECK ((language = ANY (ARRAY['en'::text, 'gu'::text, 'hi'::text])))`
- **CHK** `profiles_role_check`: `CHECK ((role = ANY (ARRAY['admin'::text, 'salesman'::text, 'distributor'::text, 'retailer'::text])))`
- **FK** `profiles_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **FK** `profiles_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **FK** `profiles_retailer_id_fkey`: `FOREIGN KEY (retailer_id) REFERENCES retailers(id)`
- **FK** `profiles_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES auth.users(id)`
- **PK** `profiles_pkey`: `PRIMARY KEY (user_id)`
- **UQ** `profiles_distributor_id_key`: `UNIQUE (distributor_id)`
- **UQ** `profiles_employee_id_key`: `UNIQUE (employee_id)`
- **UQ** `profiles_retailer_id_key`: `UNIQUE (retailer_id)`

**RLS Policies:**
- `own_profile` (`SELECT` to `{authenticated}`): `((user_id = auth.uid()) OR private.is_admin())`

### `retailers` (Live `0.1.20` — approx 86 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `name` | `text` | YES | — |
| `phone` | `text` | YES | — |
| `address` | `text` | YES | — |
| `area` | `text` | YES | — |
| `distributor_id` | `uuid` | YES | — |
| `provisional` | `boolean` | NO | `true` |
| `created_at` | `timestamp with time zone` | NO | `now()` |
| `request_key` | `uuid` | YES | — |
| `latitude` | `numeric` | YES | — |
| `longitude` | `numeric` | YES | — |
| `city_id` | `uuid` | YES | — |
| `created_by` | `uuid` | YES | — |

**Constraints:**
- **CHK** `retailers_pin_pair`: `CHECK ((((latitude IS NULL) AND (longitude IS NULL)) OR (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))))`
- **FK** `retailers_city_id_fkey`: `FOREIGN KEY (city_id) REFERENCES cities(id)`
- **FK** `retailers_created_by_fkey`: `FOREIGN KEY (created_by) REFERENCES auth.users(id)`
- **FK** `retailers_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **PK** `retailers_pkey`: `PRIMARY KEY (id)`
- **UQ** `retailers_request_key_key`: `UNIQUE (request_key)`

**Indexes:**
- `retailers_city_idx`: `CREATE INDEX retailers_city_idx ON public.retailers USING btree (city_id)`
- `retailers_dist_created_idx`: `CREATE INDEX retailers_dist_created_idx ON public.retailers USING btree (distributor_id, created_at DESC)`

**RLS Policies:**
- `retailer_read` (`SELECT` to `{authenticated}`): `(private.is_admin() OR private.can_distributor(distributor_id) OR ((distributor_id IS NULL) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = auth.uid()) AND p.active AND (p.role = ANY (ARRAY['admin'::text, 'salesman'::text])))))) OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = auth.uid()) AND p.active AND (p.retailer_id = retailers.id)))))`

### `sales_assignments` (Live `0.1.20` — approx 5 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `employee_id` | `uuid` | NO | — |
| `distributor_id` | `uuid` | NO | — |
| `status` | `text` | NO | — |

**Constraints:**
- **CHK** `sales_assignments_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'planned'::text])))`
- **FK** `sales_assignments_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **FK** `sales_assignments_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **PK** `sales_assignments_pkey`: `PRIMARY KEY (employee_id, distributor_id)`

**RLS Policies:**
- `assignment_read` (`SELECT` to `{authenticated}`): `private.is_employee(employee_id)`

### `shop_visits` (Live `0.1.20` — approx 0 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `request_key` | `uuid` | NO | — |
| `employee_id` | `uuid` | YES | — |
| `created_by` | `uuid` | YES | — |
| `retailer_id` | `uuid` | YES | — |
| `shop_name` | `text` | YES | — |
| `phone` | `text` | YES | — |
| `note` | `text` | YES | — |
| `created_at` | `timestamp with time zone` | NO | `now()` |
| `reason` | `text` | YES | — |
| `latitude` | `numeric` | YES | — |
| `longitude` | `numeric` | YES | — |
| `accuracy_m` | `numeric` | YES | — |
| `located_at` | `timestamp with time zone` | YES | — |

**Constraints:**
- **CHK** `shop_visits_check`: `CHECK (((retailer_id IS NOT NULL) OR (NULLIF(TRIM(BOTH FROM shop_name), ''::text) IS NOT NULL)))`
- **CHK** `shop_visits_location_check`: `CHECK ((((latitude IS NULL) AND (longitude IS NULL)) OR (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))))`
- **CHK** `shop_visits_note_check`: `CHECK (((char_length(note) >= 1) AND (char_length(note) <= 280)))`
- **CHK** `shop_visits_note_or_reason_check`: `CHECK (((note IS NOT NULL) OR (reason IS NOT NULL)))`
- **CHK** `shop_visits_phone_check`: `CHECK (((phone IS NULL) OR (char_length(phone) <= 40)))`
- **CHK** `shop_visits_reason_check`: `CHECK (((reason IS NULL) OR (reason = ANY (ARRAY['No need today'::text, 'Come next time'::text, 'Have enough stock'::text, 'Owner not available'::text, 'Order later'::text, 'Payment pending'::text, 'Other'::text]))))`
- **CHK** `shop_visits_shop_name_check`: `CHECK (((shop_name IS NULL) OR (char_length(shop_name) <= 160)))`
- **FK** `shop_visits_employee_id_fkey`: `FOREIGN KEY (employee_id) REFERENCES employees(id)`
- **FK** `shop_visits_retailer_id_fkey`: `FOREIGN KEY (retailer_id) REFERENCES retailers(id)`
- **PK** `shop_visits_pkey`: `PRIMARY KEY (id)`
- **UQ** `shop_visits_request_key_key`: `UNIQUE (request_key)`

**RLS Policies:**
- `visit_read` (`SELECT` to `{authenticated}`): `(private.is_admin() OR (created_by = auth.uid()) OR private.is_employee(employee_id))`

### `stock_levels` (Live `0.1.20` — approx 44 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `distributor_id` | `uuid` | NO | — |
| `product_id` | `uuid` | NO | — |
| `reorder_level` | `integer` | NO | — |
| `updated_at` | `timestamp with time zone` | NO | `now()` |

**Constraints:**
- **CHK** `stock_levels_reorder_level_check`: `CHECK ((reorder_level >= 0))`
- **FK** `stock_levels_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **FK** `stock_levels_product_id_fkey`: `FOREIGN KEY (product_id) REFERENCES products(id)`
- **PK** `stock_levels_pkey`: `PRIMARY KEY (distributor_id, product_id)`

**RLS Policies:**
- `stock_levels_read` (`SELECT` to `{authenticated}`): `private.stock_owner(distributor_id)`

### `stock_movements` (Live `0.1.20` — approx 52 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `distributor_id` | `uuid` | YES | — |
| `product_id` | `uuid` | YES | — |
| `delta` | `integer` | NO | — |
| `reason` | `text` | NO | — |
| `source_key` | `text` | NO | — |
| `created_at` | `timestamp with time zone` | NO | `now()` |
| `collection_name` | `text` | YES | — |
| `order_id` | `uuid` | YES | — |
| `created_by` | `uuid` | YES | — |
| `note` | `text` | YES | — |

**Constraints:**
- **CHK** `stock_movements_delta_check`: `CHECK ((delta <> 0))`
- **CHK** `stock_movements_target_chk`: `CHECK ((num_nonnulls(product_id, collection_name) = 1))`
- **FK** `stock_movements_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **FK** `stock_movements_order_id_fkey`: `FOREIGN KEY (order_id) REFERENCES orders(id)`
- **FK** `stock_movements_product_id_fkey`: `FOREIGN KEY (product_id) REFERENCES products(id)`
- **PK** `stock_movements_pkey`: `PRIMARY KEY (id)`
- **UQ** `stock_movements_source_key_key`: `UNIQUE (source_key)`

**Indexes:**
- `stock_movements_distributor_idx`: `CREATE INDEX stock_movements_distributor_idx ON public.stock_movements USING btree (distributor_id, product_id)`

**RLS Policies:**
- `stock_movements_read` (`SELECT` to `{authenticated}`): `private.stock_owner(distributor_id)`

### `stock_order_history` (Live `0.1.20` — approx 4 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `stock_order_id` | `uuid` | NO | — |
| `event` | `text` | NO | — |
| `from_status` | `text` | YES | — |
| `to_status` | `text` | NO | — |
| `changed_by` | `uuid` | YES | — |
| `changed_by_name` | `text` | YES | — |
| `changed_by_role` | `text` | YES | — |
| `note` | `text` | YES | — |
| `created_at` | `timestamp with time zone` | NO | `now()` |

**Constraints:**
- **CHK** `stock_order_history_event_check`: `CHECK ((event = ANY (ARRAY['submitted'::text, 'edited'::text, 'received'::text, 'fulfilled'::text, 'fulfilment_reversed'::text, 'cancelled'::text])))`
- **FK** `stock_order_history_changed_by_fkey`: `FOREIGN KEY (changed_by) REFERENCES auth.users(id)`
- **FK** `stock_order_history_stock_order_id_fkey`: `FOREIGN KEY (stock_order_id) REFERENCES stock_orders(id) ON DELETE CASCADE`
- **PK** `stock_order_history_pkey`: `PRIMARY KEY (id)`

**Indexes:**
- `stock_order_history_order_idx`: `CREATE INDEX stock_order_history_order_idx ON public.stock_order_history USING btree (stock_order_id, created_at)`

**RLS Policies:**
- `stock_order_history_owner` (`SELECT` to `{authenticated}`): `(EXISTS ( SELECT 1
   FROM stock_orders so
  WHERE ((so.id = stock_order_history.stock_order_id) AND private.stock_owner(so.distributor_id))))`

### `stock_order_lines` (Live `0.1.20` — approx 3 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `stock_order_id` | `uuid` | NO | — |
| `product_id` | `uuid` | NO | — |
| `requested_unit` | `text` | NO | — |
| `requested_qty` | `numeric` | NO | — |
| `units` | `integer` | NO | — |
| `unit_price` | `numeric` | NO | — |

**Constraints:**
- **CHK** `stock_order_lines_requested_qty_check`: `CHECK ((requested_qty > (0)::numeric))`
- **CHK** `stock_order_lines_requested_unit_check`: `CHECK ((requested_unit = ANY (ARRAY['box'::text, 'dozen'::text])))`
- **CHK** `stock_order_lines_unit_price_check`: `CHECK ((unit_price >= (0)::numeric))`
- **CHK** `stock_order_lines_units_check`: `CHECK ((units > 0))`
- **FK** `stock_order_lines_product_id_fkey`: `FOREIGN KEY (product_id) REFERENCES products(id)`
- **FK** `stock_order_lines_stock_order_id_fkey`: `FOREIGN KEY (stock_order_id) REFERENCES stock_orders(id) ON DELETE CASCADE`
- **PK** `stock_order_lines_pkey`: `PRIMARY KEY (id)`

**Indexes:**
- `stock_order_lines_order_idx`: `CREATE INDEX stock_order_lines_order_idx ON public.stock_order_lines USING btree (stock_order_id)`

**RLS Policies:**
- `stock_order_lines_owner` (`SELECT` to `{public}`): `(EXISTS ( SELECT 1
   FROM stock_orders so
  WHERE ((so.id = stock_order_lines.stock_order_id) AND private.stock_owner(so.distributor_id))))`

### `stock_orders` (Live `0.1.20` — approx 3 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `request_key` | `text` | NO | — |
| `distributor_id` | `uuid` | NO | — |
| `created_by` | `uuid` | NO | — |
| `status` | `text` | NO | `'submitted'::text` |
| `note` | `text` | YES | — |
| `created_at` | `timestamp with time zone` | NO | `now()` |
| `order_number` | `text` | YES | — |
| `edited_at` | `timestamp with time zone` | YES | — |
| `edit_count` | `integer` | NO | `0` |
| `received_at` | `timestamp with time zone` | YES | — |
| `fulfilled_at` | `timestamp with time zone` | YES | — |
| `fulfil_count` | `integer` | NO | `0` |
| `status_changed_at` | `timestamp with time zone` | NO | `now()` |
| `status_changed_by` | `uuid` | YES | — |
| `status_changed_by_name` | `text` | YES | — |
| `status_note` | `text` | YES | — |

**Constraints:**
- **CHK** `stock_orders_status_check`: `CHECK ((status = ANY (ARRAY['submitted'::text, 'received'::text, 'fulfilled'::text, 'cancelled'::text])))`
- **FK** `stock_orders_created_by_fkey`: `FOREIGN KEY (created_by) REFERENCES auth.users(id)`
- **FK** `stock_orders_distributor_id_fkey`: `FOREIGN KEY (distributor_id) REFERENCES distributors(id)`
- **FK** `stock_orders_status_changed_by_fkey`: `FOREIGN KEY (status_changed_by) REFERENCES auth.users(id)`
- **PK** `stock_orders_pkey`: `PRIMARY KEY (id)`
- **UQ** `stock_orders_request_key_key`: `UNIQUE (request_key)`

**Indexes:**
- `stock_orders_distributor_created_idx`: `CREATE INDEX stock_orders_distributor_created_idx ON public.stock_orders USING btree (distributor_id, created_at DESC)`
- `stock_orders_order_number_uidx`: `CREATE UNIQUE INDEX stock_orders_order_number_uidx ON public.stock_orders USING btree (order_number)`

**RLS Policies:**
- `stock_orders_owner` (`SELECT` to `{public}`): `private.stock_owner(distributor_id)`

### `suppliers` (Live `0.1.20` — approx 0 rows | RLS: enabled)

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `name` | `text` | NO | — |
| `phone` | `text` | YES | — |
| `address` | `text` | YES | — |

**Constraints:**
- **PK** `suppliers_pkey`: `PRIMARY KEY (id)`

**RLS Policies:** None (all direct client reads/writes denied; accessed via `SECURITY DEFINER` RPCs only).


---

### 2.5 Schema Extensions & New Tables Live in `0.1.21`–`0.1.23` (11 New Tables)

All migrations from `20261205100000` through `20261205161000` are **applied live in Supabase** as part of Release **`0.1.23`**.

#### Existing Table Extensions (`20261205100000`–`20261205161000`)
- **`profiles`** (`20261205100000`): adds `must_change_password boolean not null default false`, `password_reset_at timestamptz`.
- **`retailers`** (`20261205110000`): adds `owner_name text`, `active boolean not null default true`, `merged_into_id uuid references public.retailers(id)`, `updated_at timestamptz not null default now()` (powers shop soft-merge + `private.resolve_active_retailer()`).
- **`suppliers`** (`20261205120000`): adds `code`, `contact_person`, `city`, `gstin`, `arrangement`, `active`, `notes`, `created_at`.
- **`employees`** (`20261205130000`): adds `active boolean not null default true`.
- **`attendance`** (`20261205130000`): adds `updated_by uuid references auth.users(id)`, `updated_at timestamptz`, `override_note text` (protects admin overrides from salesman overwrites).
- **`product_collections`** (`20261205130000`, `20261205161000`): adds `active boolean not null default true`, `sort_order integer not null default 0`, `updated_at timestamptz not null default now()`, and **`cost_price numeric(12,2) check (cost_price is null or cost_price >= 0)`** (nullable — never invented; powers switchable stock valuation).
- **`products`** (`20261205130000`): adds `updated_at timestamptz not null default now()`.
- **`order_mix_lines`** (`20261205140000`): adds `delivered_quantity integer not null default 0` (`>= 0` and `<= quantity`).
- **`order_status_history` & `order_line_changes`** (`20261205140000`): expands `CHECK` constraints for `partially_delivered`, `delivered`, `delivery_reversed`.
- **`stock_movements`** (`20261205160000`, `20261205161000`): adds `batch_key text`, `actor_role text`, `actor_name text`, `stock_order_id uuid references public.stock_orders(id) on delete set null`, and `unit_price numeric(12,2)` (supporting nested grouped history, admin attribution, and per-distributor rate capture).
- **`stock_orders`** (`20261205160000`): adds `created_by_role text`, `created_by_name text` (tags `"Placed by Admin"` on-behalf stock orders).
- **`employee_payments`** (`20261205160000`): adds `created_at`, `created_by`, `edited_at`, `edited_by`, `edited_by_name`, `edit_count`, `voided_at`, `voided_by`, `voided_by_name`, `void_reason` (full payout edit/void audit trail).
- **`business_settings`** (`20261205161000`): seeds `stock_valuation_basis = '"mrp"'::jsonb` (switchable to `'"cost"'::jsonb`).

#### New Tables Live in `0.1.21`–`0.1.23` (11 Tables)

| Table | Purpose | Key Columns & Constraints | RLS Policy |
|---|---|---|---|
| **`public.admin_audit_logs`** (`20261205100000`) | Immutable admin audit trail across domains (`accounts`, `settings`, `orders`, `distributors`, `shops`, `geo`, `stock`, `team`, `catalog`, `payouts`, `pricing`) | `id` PK, `actor_id` FK `auth.users`, `actor_name`, `domain`, `action`, `entity_type`, `entity_id`, `summary`, `reason`, `before_data` jsonb, `after_data` jsonb, `created_at` | `admin_audit_logs_admin_read` (`SELECT` for `private.is_admin()`) |
| **`public.stock_locations`** (`20261205120000`) | Company warehouses & third-party/job-work contractors | `id` PK, `code` UQ, `name`, `kind` (`warehouse`\|`contractor`), `contact_person`, `phone`, `city`, `arrangement` (`finished`\|`job_work`), `active`, `notes`. Seeds `MAIN-WH` (`Main Warehouse`). | `stock_locations_admin_read` (`SELECT` for `private.is_admin()`) |
| **`public.company_stock_movements`** (`20261205120000`) | Append-only company/contractor stock ledger | `id` PK, `location_id` FK `stock_locations`, `product_id` FK `products`, `delta` (`<> 0`), `reason`, `batch_ref`, `source_key` UQ, `to_location_id`, `to_distributor_id`, `stock_order_id`, `note`, `created_by` | `company_stock_mov_admin_read` (`SELECT` for `private.is_admin()`) |
| **`public.company_stock_levels`** (`20261205120000`) | Per-location reorder thresholds | `id` PK, `location_id` FK, `product_id` FK, UQ `(location_id, product_id)`, `reorder_level >= 0` | `company_stock_lvl_admin_read` (`SELECT` for `private.is_admin()`) |
| **`public.stock_order_dispatches`** & **`public.stock_order_dispatch_lines`** (`20261205120000`) | Links fulfilled distributor `stock_orders` to source `stock_locations` & challan | `stock_order_id` UQ FK `stock_orders`, `source_location_id` FK `stock_locations`, `challan_ref`, `dispatched_by`, `reversed_at`; lines: `dispatch_id` FK, `product_id` FK, `quantity > 0` | `so_dispatches_read`, `so_dispatch_lines_read` (Admin or owning distributor `SELECT`) |
| **`public.product_price_history`** (`20261205130000`) | Audit log for collection/product catalog price edits | `id` PK, `collection_id` FK, `product_id` FK, `field_changed`, `old_value`, `new_value`, `changed_by`, `changed_by_name`, `reason`, `created_at` | `price_history_admin_read` (`SELECT` for `private.is_admin()`) |
| **`public.order_deliveries`** (`20261205140000`) | Batch delivery header for partial/full deliveries | `id` PK, `request_key` UQ, `order_id` FK `orders` (cascade), `distributor_id` FK, `batch_no >= 1`, `note`, `delivered_by`, `delivered_by_name`, `delivered_by_role`, `reversed_at`, `reversed_by`, `reverse_reason` | `order_deliveries_read` (`SELECT` via `exists (select 1 from orders o where o.id = order_id)`) |
| **`public.order_delivery_items`** (`20261205140000`) | Per-line quantities inside each delivery batch | `id` PK, `delivery_id` FK `order_deliveries` (cascade), `order_line_id` FK, `order_mix_line_id` FK, `product_id` OR `collection_name` (`num_nonnulls = 1`), `label`, `quantity > 0`, `unit_price >= 0` | `order_delivery_items_read` (`SELECT` via `order_deliveries` -> `orders` RLS) |
| **`public.distributor_product_prices`** (`20261205161000`) | Per-distributor custom trade rates (isolated per distributor; never alters retail prices or other distributors) | `id` PK, `distributor_id` FK `distributors` (cascade), `product_id` FK `products` (cascade), UQ `(distributor_id, product_id)`, `unit_price numeric(12,2) >= 0`, `note`, `updated_by`, `updated_by_name`, `updated_at` | `distributor_product_prices_read` (Admin or owning distributor `SELECT`) |
| **`public.distributor_price_history`** (`20261205161000`) | Immutable history of per-distributor custom rate changes | `id` PK, `distributor_id` FK `distributors` (cascade), `product_id` FK `products` (cascade), `old_price`, `new_price`, `source` (`rate_sheet`\|`stock_order`\|`stock_adjust`), `note`, `changed_by`, `changed_by_name`, `changed_at` | `distributor_price_history_read` (Admin or owning distributor `SELECT`) |

---

### 2.6 Functions & RPC Reference

#### A. Base `public` RPCs (`<= 0.1.20`, 52 Functions — Several Upgraded in `0.1.21`–`0.1.23`)

| Signature | Returns | Security | Execute Grants | Who May Call | Purpose & Mutations |
|---|---|---|---|---|---|
| `public.add_city(p_name text)` | `uuid` | DEFINER | auth=True, anon=False | Authenticated (salesman/admin) | Inserts city into `cities` (idempotent on name). |
| `public.add_city_area(p_city uuid, p_name text)` | `uuid` | DEFINER | auth=True, anon=False | Authenticated (salesman/admin) | Inserts area into `city_areas` for a city. |
| `public.adjust_order(p_order uuid, p_lines jsonb, p_mix jsonb, p_discount numeric, p_note text)` | `jsonb` | INVOKER | auth=True, anon=False | Assigned distributor / admin | Calls `private.adjust_order`; updates order lines/mix/discount without resetting status; logs `order_line_changes` + `adjusted` history. |
| `public.admin_roster()` | `jsonb` | DEFINER | auth=True, anon=True | Admin (NOTE: anon GRANT exists!) | Returns active/inactive salesmen, distributors, retailers roster JSON. |
| `public.admin_stock_order_status(p_order uuid, p_action text, p_reason text)` | `jsonb` | DEFINER | auth=True, anon=False | Admin only | Transitions `stock_orders` (`receive`, `fulfill`, `undo_fulfill`, `cancel`), writes `stock_order_history` and credits/reverses `stock_movements`. |
| `public.admin_stock_orders(p_status text, p_distributor uuid, p_from date, p_to date, p_limit integer)` | `jsonb` | DEFINER | auth=True, anon=False | Admin only | Lists replenishment `stock_orders` with line items & history filtered by status/distributor/date. |
| `public.amend_order(p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb, p_address text, p_note text, p_location jsonb, p_discount numeric)` | `jsonb` | INVOKER | auth=True, anon=False | Creator / salesman / admin / dist | Unified wrapper calling `private.amend_order` for edit/adjust operations. |
| `public.book_field_order(p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text, p_address text, p_lines jsonb, p_kind text, p_mix jsonb, p_location jsonb)` | `uuid` | INVOKER | auth=True, anon=False | Salesman / dist / retailer / admin | Calls `private.book_field_order`; creates `orders`, `order_lines`, `order_mix_lines`, optional provisional `retailers`, and `placed` history. |
| `public.book_order(p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text, p_address text, p_lines jsonb, p_kind text, p_location jsonb)` | `uuid` | INVOKER | auth=True, anon=False | Salesman / dist / retailer / admin | Legacy SKU-only booking wrapper calling `private.book_order`. |
| `public.cancel_stock_order(p_order uuid, p_reason text)` | `jsonb` | DEFINER | auth=True, anon=False | Owning distributor / admin | Cancels `submitted` stock order with reason; writes `stock_order_history`. |
| `public.catalogue()` | `TABLE(id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)` | INVOKER | auth=True, anon=False | Authenticated active user | Calls `private.catalogue`; returns active `products` + `product_collections` with role-aware pricing. |
| `public.change_order_status(p_order uuid, p_action text, p_reason text)` | `jsonb` | INVOKER | auth=True, anon=False | Dist / creator / admin (by action) | Calls `private.change_order_status`; handles `accept`, `decline`, `cancel`, `deliver`, `reverse`, `reopen` + stock ledger deductions/reversals. |
| `public.day_sheet(p_day date, p_status text)` | `jsonb` | DEFINER | auth=True, anon=False | Authenticated active user | Returns IST day orders & shop visits (or `p_status="open"` open orders), scoped by role. |
| `public.distributor_salesman_visit_days(p_month text, p_distributor uuid)` | `jsonb` | DEFINER | auth=True, anon=False | Owning distributor / admin | Returns monthly IST calendar of salesman visit/order coverage for a distributor. |
| `public.distributor_stock(p_distributor uuid)` | `jsonb` | INVOKER | auth=True, anon=False | Owning distributor / admin | Calls `private.distributor_stock`; returns SKU balances, `mix_out`, reorder status, and last 30 `stock_movements`. |
| `public.edit_order(p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb, p_address text, p_note text, p_location jsonb)` | `jsonb` | INVOKER | auth=True, anon=False | Creator / salesman / admin | Calls `private.edit_order`; updates items/distributor/note/location and resets status to `pending`. |
| `public.edit_stock_order(p_order uuid, p_lines jsonb, p_note text, p_reason text)` | `jsonb` | DEFINER | auth=True, anon=False | Owning distributor / admin | Replaces lines/note on a `submitted` stock order and logs `stock_order_history`. |
| `public.list_cities()` | `jsonb` | DEFINER | auth=True, anon=False | Authenticated user | Returns active `cities` sorted by `sort_order`, `name`. |
| `public.list_city_areas(p_city uuid)` | `jsonb` | DEFINER | auth=True, anon=False | Authenticated user | Returns `city_areas` for `p_city`. |
| `public.list_shops(p_query text, p_area text)` | `TABLE(id uuid, name text, phone text, address text, area text, distributor_id uuid, provisional boolean, distributor_name text)` | DEFINER | auth=True, anon=False | Authenticated active user | Searches `retailers` visible to actor by query/area. |
| `public.list_shops_in_city(p_query text, p_city uuid, p_area text)` | `TABLE(id uuid, name text, phone text, address text, area text, distributor_id uuid, provisional boolean, distributor_name text, city_id uuid)` | DEFINER | auth=True, anon=False | Authenticated active user | Searches `retailers` filtered by city/area/query. |
| `public.mark_attendance(p_status text)` | `text` | DEFINER | auth=True, anon=False | Salesman (with employee_id) | Upserts today's IST row in `attendance` (`present`, `paid_leave`, `unpaid_leave`, `holiday`). |
| `public.my_attendance_month(p_month text)` | `jsonb` | DEFINER | auth=True, anon=False | Salesman (`anon` grant revoked in `20261205150000`) | Returns monthly `attendance` rows for current salesman. |
| `public.my_beat()` | `jsonb` | DEFINER | auth=True, anon=False | Salesman | Returns shops/areas for salesman's active assigned distributors. |
| `public.my_display_name()` | `text` | DEFINER | auth=True, anon=False | Authenticated active user | Returns friendly display name for header greeting. |
| `public.my_distributor_profile(p_distributor uuid)` | `jsonb` | DEFINER | auth=True, anon=False | Owning distributor / admin | Returns distributor profile, areas, assigned salesmen, and order/shop totals. |
| `public.my_pay()` | `jsonb` | DEFINER | auth=True, anon=False | Salesman | Computes salary + earned daily allowance (`attendance` vs `market` basis) + `employee_payments` list. |
| `public.my_stock_orders(p_limit integer, p_distributor uuid)` | `jsonb` | DEFINER | auth=True, anon=False | Owning distributor / admin | Lists distributor's own `stock_orders` with lines and timeline. |
| `public.my_today_distributor()` | `uuid` | DEFINER | auth=True, anon=False | Salesman | Reads `daily_distributor` for current IST day. |
| `public.nearby_shops(p_latitude numeric, p_longitude numeric)` | `TABLE(id uuid, name text, phone text, address text, area text, distributor_id uuid, provisional boolean, distributor_name text, distance_m integer)` | DEFINER | auth=True, anon=False | Authenticated active user | Returns active visible `retailers` within 500m of `(p_latitude, p_longitude)`. |
| `public.order_catalogue(p_order uuid)` | `TABLE(id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)` | INVOKER | auth=True, anon=False | Order participant / admin | Calls `private.order_catalogue`; returns active catalogue plus any inactive SKUs already on `p_order`. |
| `public.order_inbox(p_limit integer)` | `jsonb` | DEFINER | auth=True, anon=False | Authenticated active user | Returns recent `p_limit` (1..50) orders scoped by role. |
| `public.pin_order_shop(p_order uuid, p_latitude numeric, p_longitude numeric)` | `uuid` | DEFINER | auth=True, anon=False | Salesman / dist / admin | Saves GPS lat/lng onto order's `retailers` row if unpinned/updatable. |
| `public.pin_shop(p_retailer uuid, p_latitude numeric, p_longitude numeric)` | `uuid` | DEFINER | auth=True, anon=False | Salesman / dist / admin | Saves GPS lat/lng onto `retailers` row. |
| `public.place_stock_order(p_request text, p_lines jsonb, p_note text, p_distributor uuid)` | `jsonb` | DEFINER | auth=True, anon=False | Owning distributor / admin | Idempotently creates `stock_orders` + `stock_order_lines` + `submitted` history. |
| `public.record_gps_checkin(p_latitude numeric, p_longitude numeric, p_request uuid)` | `uuid` | INVOKER | auth=True, anon=False | Salesman | Calls `private.record_gps_checkin`; inserts legacy `gps_points` row. |
| `public.record_location_pings(p_pings jsonb)` | `jsonb` | DEFINER | auth=True, anon=False | Salesman | Batch-inserts `location_pings` after validating work hours, leave, holiday, accuracy. |
| `public.record_payout(p_request uuid, p_employee uuid, p_amount numeric, p_category text, p_paid_on date, p_notes text)` | `uuid` | INVOKER | auth=True, anon=False | Admin only | Calls `private.record_payout`; inserts `employee_payments` row idempotently. |
| `public.record_shop_visit(p_request uuid, p_retailer uuid, p_shop text, p_phone text, p_note text)` | `uuid` | DEFINER | auth=True, anon=False | Salesman / admin | Inserts `shop_visits` row with reason/note/GPS (5-arg legacy + 7-arg current overload). |
| `public.record_shop_visit(p_request uuid, p_retailer uuid, p_shop text, p_phone text, p_note text, p_reason text, p_location jsonb)` | `uuid` | DEFINER | auth=True, anon=False | Salesman / admin | Inserts `shop_visits` row with reason/note/GPS (5-arg legacy + 7-arg current overload). |
| `public.record_stock(p_request uuid, p_distributor uuid, p_product uuid, p_quantity integer, p_unit text, p_kind text, p_note text)` | `uuid` | INVOKER | auth=True, anon=False | Owning distributor / admin | Calls `private.record_stock`; inserts `stock_movements` (`opening`, `received`, `adjustment`, `count`). |
| `public.register_distributor(p_request uuid, p_name text, p_business text, p_phone text, p_address text, p_territory text, p_email text, p_password text)` | `uuid` | INVOKER | auth=True, anon=False | Admin only | Calls `private.register_distributor`; creates `auth.users`, `distributors`, `profiles`. |
| `public.register_retailer(p_request uuid, p_distributor uuid, p_name text, p_phone text, p_area text, p_address text, p_email text, p_password text)` | `uuid` | INVOKER | auth=True, anon=False | Admin / salesman | Calls `private.register_retailer`; creates `auth.users`, `retailers`, `profiles`. |
| `public.register_salesman(p_request uuid, p_name text, p_phone text, p_distributor uuid, p_email text, p_password text)` | `uuid` | INVOKER | auth=True, anon=False | Admin only | Calls `private.register_salesman`; creates `auth.users`, `employees`, `sales_assignments`, `profiles`. |
| `public.salesman_trail(p_employee uuid, p_day date)` | `jsonb` | DEFINER | auth=True, anon=False | Admin / own salesman | Returns `location_pings` + order/visit breadcrumbs for `(p_employee, p_day)`. |
| `public.save_order_note(p_order uuid, p_note text)` | `uuid` | DEFINER | auth=True, anon=False | Order creator / dist / admin | Updates `orders.field_note` (<=280 chars). |
| `public.save_shop(p_request uuid, p_name text, p_phone text, p_area text, p_address text, p_distributor uuid)` | `uuid` | DEFINER | auth=True, anon=False | Salesman / dist / admin | Idempotently creates a non-provisional `retailers` record. |
| `public.set_reorder_level(p_distributor uuid, p_product uuid, p_level integer)` | `integer` | INVOKER | auth=True, anon=False | Owning distributor / admin | Calls `private.set_reorder_level`; upserts `stock_levels.reorder_level`. |
| `public.set_shop_city(p_retailer uuid, p_city uuid)` | `uuid` | DEFINER | auth=True, anon=False | Salesman / dist / admin | Updates `retailers.city_id`. |
| `public.set_today_distributor(p_distributor uuid)` | `uuid` | DEFINER | auth=True, anon=False | Salesman | Upserts `daily_distributor` and appends to `daily_distributor_log`. |
| `public.team_locations(p_day date)` | `jsonb` | DEFINER | auth=True, anon=False | Admin only | Returns latest daily ping/status per active salesman from `location_pings` + `attendance`. |
| `public.tracking_config()` | `jsonb` | DEFINER | auth=True, anon=False | Salesman (or returns reason) | Returns IST tracking schedule, intervals, `weekly_holiday`, `on_leave_today`. |

#### B. Live `private` Helper & Trigger Functions (41 Functions)

| Signature | Returns | Security | Execute Grants | Purpose |
|---|---|---|---|---|
| `private.actor_label(p_user uuid)` | `text` | DEFINER | auth=False, anon=False | Resolves human display name for `auth.uid()` (used in history/audit). |
| `private.adjust_order(p_order uuid, p_lines jsonb, p_mix jsonb, p_discount numeric, p_note text)` | `jsonb` | DEFINER | auth=True, anon=False | Core order line/discount adjustment engine + diff logging. |
| `private.amend_order(p_mode text, p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb, p_address text, p_note text, p_location jsonb, p_discount numeric, p_discount_given boolean)` | `jsonb` | DEFINER | auth=True, anon=False | Shared edit/adjust implementation. |
| `private.archive_historical_sales(p_manifest jsonb)` | `text` | INVOKER | auth=False, anon=False | One-off helper used to import October historical retailers. |
| `private.attach_retailer(p_retailer uuid, p_distributor uuid)` | `void` | DEFINER | auth=False, anon=False | Assigns an unassigned `retailers.distributor_id`. |
| `private.book_field_order(p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text, p_address text, p_lines jsonb, p_kind text, p_mix jsonb, p_location jsonb)` | `uuid` | DEFINER | auth=True, anon=False | Core order creation engine (SKU + mix + GPS + provisional shop). |
| `private.book_order(p_request uuid, p_distributor uuid, p_retailer uuid, p_shop text, p_phone text, p_address text, p_lines jsonb, p_kind text, p_location jsonb)` | `uuid` | DEFINER | auth=True, anon=False | Legacy SKU-only order creation engine. |
| `private.can_distributor(d uuid)` | `boolean` | DEFINER | auth=True, anon=False | RLS predicate: true if admin, owning distributor, or active assigned salesman. |
| `private.catalogue()` | `TABLE(id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)` | DEFINER | auth=True, anon=False | Returns role-filtered active catalog JSON. |
| `private.change_order_status(p_order uuid, p_action text, p_reason text)` | `jsonb` | DEFINER | auth=True, anon=False | Core order state machine + stock deduction/reversal engine. |
| `private.clean_order_location(p_location jsonb)` | `jsonb` | INVOKER | auth=False, anon=False | Validates & normalizes `{lat, lng, accuracy_m, at}` JSONB. |
| `private.create_login(p_email text, p_password text, p_name text)` | `uuid` | DEFINER | auth=False, anon=False | Creates `auth.users` row with bcrypt password hash. |
| `private.default_login_password(p_name text)` | `text` | INVOKER | auth=False, anon=False | Internal migration helper that derives initial starter password for provisioned logins (pattern omitted for security). |
| `private.default_retailer_city()` | `trigger` | DEFINER | auth=False, anon=False | Trigger function setting default `city_id` (Ahmedabad) on `retailers` insert. |
| `private.distributor_stock(p_distributor uuid)` | `jsonb` | DEFINER | auth=True, anon=False | Aggregates `stock_by_distributor_sku`, `mix_out`, and recent movements. |
| `private.edit_order(p_order uuid, p_distributor uuid, p_lines jsonb, p_mix jsonb, p_address text, p_note text, p_location jsonb)` | `jsonb` | DEFINER | auth=True, anon=False | Replaces order lines/mix, resets status to `pending`, logs `edited`. |
| `private.is_admin()` | `boolean` | DEFINER | auth=True, anon=False | RLS predicate: true if active profile has `role = 'admin'`. |
| `private.is_employee(e uuid)` | `boolean` | DEFINER | auth=True, anon=False | RLS predicate: true if admin or active salesman with matching `employee_id`. |
| `private.order_catalogue(p_order uuid)` | `TABLE(id uuid, sku text, collection_name text, fragrance text, mrp numeric, unit_price numeric)` | DEFINER | auth=True, anon=False | Catalog JSON including inactive SKUs already present on an order. |
| `private.order_line_price(p_line jsonb, p_catalog numeric)` | `numeric` | INVOKER | auth=False, anon=False | Validates optional line price override / free scheme. |
| `private.party_code(p_name text)` | `text` | DEFINER | auth=False, anon=False | Generates short uppercase party code from name. |
| `private.phone_login_email(p_phone text)` | `text` | INVOKER | auth=False, anon=False | Formats 10-digit phone to `<digits>@phone.praypure.local`. |
| `private.ping_block_reason(p_employee uuid, p_at timestamp with time zone)` | `text` | DEFINER | auth=False, anon=False | Checks work hours, weekly holiday, and leave before accepting GPS ping. |
| `private.provision_distributor_logins()` | `jsonb` | DEFINER | auth=False, anon=False | Migration helper creating starter distributor auth accounts. |
| `private.purge_location_pings(p_force boolean)` | `integer` | DEFINER | auth=False, anon=False | Deletes `location_pings` older than `tracking_retention_days`. |
| `private.record_gps_checkin(p_latitude numeric, p_longitude numeric, p_request uuid)` | `uuid` | DEFINER | auth=True, anon=False | Inserts legacy `gps_points` check-in. |
| `private.record_payout(p_request uuid, p_employee uuid, p_amount numeric, p_category text, p_paid_on date, p_notes text)` | `uuid` | DEFINER | auth=True, anon=False | Inserts `employee_payments` idempotently. |
| `private.record_stock(p_request uuid, p_distributor uuid, p_product uuid, p_quantity integer, p_unit text, p_kind text, p_note text)` | `uuid` | DEFINER | auth=True, anon=False | Core distributor `stock_movements` insert (`opening`/`received`/`adjustment`/`count`). |
| `private.register_distributor(p_request uuid, p_name text, p_business text, p_phone text, p_address text, p_territory text, p_email text, p_password text)` | `uuid` | DEFINER | auth=True, anon=False | Admin onboarding helper for distributors. |
| `private.register_retailer(p_request uuid, p_distributor uuid, p_name text, p_phone text, p_area text, p_address text, p_email text, p_password text)` | `uuid` | DEFINER | auth=True, anon=False | Onboarding helper for retailer logins. |
| `private.register_salesman(p_request uuid, p_name text, p_phone text, p_distributor uuid, p_email text, p_password text)` | `uuid` | DEFINER | auth=True, anon=False | Admin onboarding helper for salesmen. |
| `private.set_reorder_level(p_distributor uuid, p_product uuid, p_level integer)` | `integer` | DEFINER | auth=True, anon=False | Upserts `stock_levels`. |
| `private.shop_visible(p_retailer uuid, actor profiles)` | `boolean` | DEFINER | auth=False, anon=False | Visibility check for `retailers` by actor role. |
| `private.stamp_order(p_order uuid, p_event text, p_from text, p_to text, p_note text)` | `void` | DEFINER | auth=False, anon=False | Appends row to `order_status_history` and updates `orders.status_*` columns. |
| `private.stamp_stock_order(p_order uuid, p_event text, p_from text, p_to text, p_note text)` | `void` | DEFINER | auth=True, anon=True | Appends row to `stock_order_history` (NOTE: `anon` execute grant present!). |
| `private.stock_order_actor_name(p_actor profiles)` | `text` | DEFINER | auth=True, anon=True | Resolves actor name for `stock_order_history` (NOTE: `anon` execute grant present!). |
| `private.stock_owner(d uuid)` | `boolean` | DEFINER | auth=True, anon=False | RLS predicate: true if admin or owning distributor. |
| `private.ten_digit_phone(p_phone text)` | `text` | INVOKER | auth=False, anon=False | Normalizes Indian phone string to 10 digits or NULL. |
| `private.tracking_hours(p_employee uuid)` | `time without time zone[]` | DEFINER | auth=False, anon=False | Reads employee/default IST work hours. |
| `private.tracking_int(p_key text, p_default integer, p_low integer, p_high integer)` | `integer` | DEFINER | auth=False, anon=False | Reads bounded integer from `business_settings`. |
| `private.tracking_setting(p_key text, p_default jsonb)` | `jsonb` | DEFINER | auth=False, anon=False | Reads JSONB key from `business_settings` with fallback. |

#### C. Live RPC Additions & Upgrades in `0.1.21`–`0.1.23` (`20261205100000`–`20261205161000`)

All RPCs below are **`SECURITY DEFINER`** (or call `SECURITY DEFINER` helpers) and granted to `authenticated` only (never `anon`):

- **Auth, Accounts & Audit (`20261205100000`):**
  - `public.my_password_status()`, `public.mark_password_changed()`
  - `private.actor_display_name(p_user)`, `private.write_audit_log(...)`, `private.revoke_sessions_for_user(p_user_id)`, `private.update_login_phone_email(p_user_id, p_phone)`
  - `public.admin_list_audit_logs(...)`, `public.admin_get_tracking_settings()`, `public.admin_update_tracking_setting(p_key, p_value, p_reason)` *(blocks changing `order_booking_enabled`)*, `public.admin_run_ping_purge()`
  - `public.admin_list_accounts(p_role, p_query)`, `public.admin_create_admin(...)`, `public.admin_reset_user_password(...)`, `public.admin_revoke_user_sessions(...)`, `public.admin_set_account_active(...)`
- **Orders, Distributors, Shops & Geo (`20261205110000`):**
  - `private.resolve_active_retailer(p_retailer)` *(follows `merged_into_id` up to 5 hops)* + soft-merge-aware updates to `list_shops`, `list_shops_in_city`, `nearby_shops`, `my_beat`, `save_shop`, `book_order`, `book_field_order`
  - `public.admin_list_orders(...)`, `public.admin_get_order_detail(p_order)`
  - `public.admin_list_distributors(...)`, `public.admin_update_distributor(...)`, `public.admin_set_distributor_active(...)`, `public.admin_set_distributor_areas(...)`, `public.admin_set_distributor_salesmen(...)`, `public.admin_provision_distributor_login(...)`
  - `public.admin_list_shops(...)`, `public.admin_upsert_shop(...)`, `public.admin_set_shop_active(...)`, `public.admin_find_duplicate_shops(...)`, `public.admin_merge_shops(p_primary, p_duplicate, p_fields, p_reason)`
  - `public.admin_list_cities_and_areas(...)`, `public.admin_update_city(...)`, `public.admin_upsert_area_mapping(...)`, `public.admin_rename_area(...)`, `public.admin_delete_area(...)`
- **Company & Contractor Stock (`20261205120000`):**
  - `public.admin_list_stock_locations(p_include_inactive)`, `public.admin_upsert_stock_location(...)`, `public.admin_company_stock_overview(...)`, `public.admin_record_company_stock_batch(...)`, `public.admin_transfer_company_stock(...)`, `public.admin_reconcile_company_stock(...)`, `public.admin_set_company_reorder_level(...)`, `public.admin_company_stock_history(...)`
  - Upgraded `public.admin_stock_order_status(p_order, p_action, p_reason, p_source_location, p_challan_ref)` & `public.admin_stock_orders(...)`
- **Team, Payroll, Catalog & Dashboard (`20261205130000`):**
  - Upgraded `public.mark_attendance(p_status)` *(rejects salesman overwrite if admin overrode that day)*
  - `public.admin_list_employees(...)`, `public.admin_update_employee(...)`, `public.admin_set_employee_active(...)`, `public.admin_attendance_month(...)`, `public.admin_set_attendance(...)`, `public.admin_salesman_day_timeline(...)`, `public.admin_payroll_and_payouts(...)`
  - `public.admin_list_catalog(...)`, `public.admin_upsert_collection(...)`, `public.admin_upsert_product(...)`, `public.admin_set_product_active(...)`, `public.admin_list_price_history(...)`, `public.admin_dashboard_summary(...)`
- **Stock-Gated Delivery & Partial Deliveries (`20261205140000`):**
  - `private.distributor_sku_on_hand(p_distributor, p_product)`, `private.distributor_collection_on_hand(p_distributor, p_collection)`
  - `public.deliver_order_lines(p_request, p_order, p_lines, p_mix, p_note)` *(advisory locks + atomic stock check + batch `order_deliveries`)*
  - `public.undo_order_delivery(p_order, p_delivery, p_reason)` *(per-batch or legacy undo)*
  - Upgraded `private.change_order_status(...)` *(routes `'deliver'` -> `deliver_order_lines` and `'reverse'` -> `undo_order_delivery`; tightens `cancel` to Creator/Admin and `reopen` to `declined -> approved`)*
  - `public.order_deliveries_for_order(p_order)` + additive `delivered_units`/`deliveries` in `order_inbox`, `day_sheet`, `admin_get_order_detail`
- **Order Totals Parity (`20261205150000` — Release `0.1.22`):**
  - Canonical `private.retail_order_metrics` view enforcing **`orders = pending + delivered`** across upgraded `my_distributor_profile`, `order_inbox`, `day_sheet`, `admin_dashboard_summary`, and `admin_list_orders` (exposing `partially_delivered_count`, `delivered_units`, `delivered_amount`, `pending_amount`), plus revoking `anon` execute on `my_attendance_month`.
- **Stock Batching, Paging, Catalogue Hardening & Payout Edit/Void (`20261205160000` — Release `0.1.23`):**
  - Catalogue/stock sanitization on `catalogue`, `order_catalogue`, `admin_distributor_catalogue`, `admin_company_stock_overview`, `distributor_stock` (filters blank/null/literal-`"undefined"` rows, guarantees `location_name` + `name`).
  - `public.admin_record_distributor_stock_batch(p_batch_key, p_distributor, p_kind, p_items, p_note)` and `public.admin_distributor_stock_history(p_distributor, p_from, p_to, p_limit, p_offset)` (nested Date -> Entry + source badge -> Product group -> Fragrances).
  - Upgraded `place_stock_order`, `edit_stock_order`, `admin_stock_order_status`, `my_stock_orders` (on-behalf `"Placed by Admin"` attribution via `created_by_role`/`created_by_name`).
  - Server-side paging (25/page, `total_count`, `has_more`, IST `p_from`/`p_to`): new `public.list_my_orders(...)` and upgraded `public.admin_stock_orders(...)`.
  - Payout governance: `public.admin_update_payout(...)`, `public.admin_void_payout(...)` (writes `admin_audit_logs` under domain `'payouts'`, soft-voids rows and excludes voided rows from active totals), plus explicit allowance breakdown (`payable_days`, `earned_allowance`, `allowance_paid`, `allowance_remaining`) on `admin_payroll_and_payouts` and `my_pay`.
- **Per-Distributor Pricing, Timeframe Sales, Sales Overview & Stock Valuation (`20261205161000` — Release `0.1.23`):**
  - `public.admin_set_distributor_prices(p_distributor, p_items, p_note, p_source)`, `public.admin_distributor_price_history(p_distributor, p_product, p_limit)`, per-distributor `public.admin_distributor_catalogue(p_distributor)`, and rate-aware `catalogue`, `order_catalogue`, `place_stock_order`, `edit_stock_order`, `admin_record_distributor_stock_batch`.
  - Upgraded `admin_list_employees(p_from, p_to, ...)` and `admin_list_distributors(p_from, p_to, ...)` returning `range_sales` (also fixing the `0.1.21` `stock_restock_summary` query bug by switching to `stock_by_distributor_sku`).
  - `private.stock_valuation_basis()` (`mrp` default / `cost` switchable), `private.company_stock_valuation(p_location, p_collection)`, upgraded `admin_company_stock_overview` (per-SKU valuation + aggregate `valuation`), and upgraded `admin_dashboard_summary` (`secondary` Today's book/MTD/YTD, `primary` Today/MTD/YTD Fulfilled/Booked/Pending, and `stock_valuation`).

---

### 2.7 Row-Level Security (RLS) Summary by Role

**Core Security Pattern:** RLS is enabled on **all 46 live `public` tables**. Direct client `INSERT`/`UPDATE`/`DELETE` is denied on almost every table (no write policies exist, and table grants restrict `authenticated` to `SELECT` only—with one legacy anomaly on `daily_distributor_log` noted below). All mutations pass through `SECURITY DEFINER` RPCs.

| Table Group | `anon` | `salesman` | `distributor` | `admin` |
|---|---|---|---|---|
| `profiles` | None | Own row | Own row | All rows |
| `employees`, `attendance`, `employee_payments`, `sales_assignments`, `location_pings`, `daily_distributor` | None | Own `employee_id` rows | None (`daily_distributor_log` only if own `distributor_id`) | All rows |
| `distributors`, `areas` | None | Assigned active distributors/areas | Own `distributor_id` | All rows |
| `cities`, `city_areas` | None | All (`cities` & `city_areas`) | `cities` only (not `city_areas`) | All |
| `retailers` | None | Assigned distributor shops + unassigned (`distributor_id IS NULL`) | Own `distributor_id` shops | All rows |
| `shop_visits` | None | Own `employee_id` or `created_by` | None | All rows |
| `orders`, `order_lines`, `order_mix_lines`, `order_status_history`, `order_line_changes`, `order_deliveries`, `order_delivery_items` | None | Own `employee_id` orders | Own `distributor_id` orders | All rows |
| `stock_movements`, `stock_levels`, `stock_orders`, `stock_order_lines`, `stock_order_history`, `stock_order_dispatches`, `stock_order_dispatch_lines` | None | None | Own `distributor_id` only (`stock_owner`) | All rows |
| `distributor_product_prices`, `distributor_price_history` | None | None | Own `distributor_id` (`SELECT`) | All rows |
| `credit_openings`, `product_collections` | None | None | Own `credit_openings`; read `product_collections` | All rows |
| `business_settings`, `admin_audit_logs`, `stock_locations`, `company_stock_movements`, `company_stock_levels`, `product_price_history`, `suppliers`, `procurement`, `procurement_lines` | None | None | None | All rows |
| `products`, `approvals`, `backup_runs`, `gps_points`, `payments` | None | None (direct `SELECT` denied; accessed via RPCs like `catalogue()`) | None (direct `SELECT` denied) | Via RPCs |
| **`daily_distributor_log`** *(legacy anomaly)* | **All SQL privs granted** *(blocked by RLS `SELECT`-only policy)* | Own `employee_id` (`SELECT`) | Own `distributor_id` (`SELECT`) | All (`SELECT`) |

---

### 2.8 Triggers

There is **1 non-internal trigger** in the live `public` schema:
- **`retailers_default_city`** on `public.retailers`: `BEFORE INSERT ON public.retailers FOR EACH ROW EXECUTE FUNCTION private.default_retailer_city()` — automatically sets `NEW.city_id` to Ahmedabad (`cities.name = 'Ahmedabad'`) when `city_id` is omitted on insert.
- All audit trails (`order_status_history`, `order_line_changes`, `stock_order_history`, `admin_audit_logs`, `product_price_history`, `distributor_price_history`) and stock/payout mutations are maintained **explicitly inside `SECURITY DEFINER` RPCs**, not by triggers.

---

### 2.9 Seed & Dummy Data Identification

Baseline entity inventory (originally captured from live `pg_stat_user_tables` metadata at `0.1.20`; live operational row counts for `orders`, `stock_orders`, `stock_movements`, `admin_audit_logs`, `company_stock_movements`, and `distributor_product_prices` grow continuously in production and were not re-queried for this document update):

| Entity | Baseline Count (`0.1.20` Snapshot) | How to Identify Seed / Provisional / Test Data |
|---|---|---|
| `profiles` | 7 (`1 admin`, `4 distributor`, `2 salesman`) | Auth emails follow `<10-digit>@phone.praypure.local` for field users (`IND`, `KET`) and distributors; admin uses real email. |
| `distributors` | 6 (`MUK`, `NIK`, `NIL`, `OM`, `RAVI`, `SHA`) | Live codes use 2–4 letter prefixes (`MUK`, `NIK`, etc.), whereas migration `20261129150000_known_network.sql` seeded `DIST-*` only if absent. |
| `employees` | 2 (`IND`, `KET`) | Live codes are `IND` and `KET` (`20261129210000` updated these by `code`). |
| `retailers` | 86 provisional baseline | Seeded historical shops have `provisional = true` and `created_by IS NULL`. Field-created shops via `save_shop` have `provisional = false` and `created_by` set; soft-merged duplicates have `active = false` and `merged_into_id IS NOT NULL`. |
| `product_collections` / `products` | 8 collections / 41 SKUs | Active catalog seeded by `20261128115019` + `20261129043000`; `sort_order` controls canonical display order and `cost_price` is nullable. |
| `stock_locations` | `MAIN-WH` seeded (`20261205120000`) | Default company warehouse (`code = 'MAIN-WH'`, `kind = 'warehouse'`); additional warehouses/contractors added by Admin. |
| `business_settings` | 26 config keys (`+stock_valuation_basis`) | Operational defaults (tracking hours, retention, `order_booking_enabled`, `stock_valuation_basis = "mrp"`, etc.). |
| **Test Fixture IDs** *(PGlite test suites only)* | Not in live DB | `supabase/tests/*.sql` (5 suites) use deterministic UUIDs (`10000000-...`, `20000000-...`, `30000000-...`), codes `DT-1`/`DT-2`/`EMP-1`, and `@login.praypure.internal`. |

---

### 2.10 Known Risks, Resolved Findings & Open Questions

#### Resolved Between `0.1.20` and `0.1.23`
- **Negative Stock on Delivery (Resolved in `0.1.21`):** Replaced unconditional deduction with server-side stock-gated `deliver_order_lines` + advisory locks + atomic `partially_delivered` batches.
- **Unreachable Admin Screens (Resolved in `0.1.21`–`0.1.23`):** `AdminDashboard` now provides a complete 5-tab console (`Home`, `Stock`, `Orders`, `Team`, `Manage`) + `AdminLockScreen` PIN.
- **`admin_list_distributors` View Bug (Resolved in `0.1.23`):** `20261205161000` fixed the `20261205110000` query to read `stock_by_distributor_sku` instead of `stock_restock_summary`.
- **Order Totals Parity Drift (Resolved in `0.1.22`):** `private.retail_order_metrics` (`20261205150000`) guarantees `orders = pending + delivered` across every screen.
- **`my_attendance_month` Stray `anon` Grant (Resolved in `0.1.22`):** Revoked in `20261205150000`.
- **Blank / `"undefined"` Product Labels & Allowance Mismatch (Resolved in `0.1.23`):** Hardened catalogue/stock SQL & `safeText()`, and added explicit `payable_days`, `earned_allowance`, `allowance_paid`, `allowance_remaining` + payout edit/void audit.

#### Remaining Open Risks & Reviewer Watchpoints
1. **Remaining Stray `anon` Grants on Legacy Functions & `daily_distributor_log`:** Three older functions (`public.admin_roster()`, `private.stamp_stock_order(...)`, `private.stock_order_actor_name(profiles)`) still retain legacy `anon` execute grants, and `daily_distributor_log` retains table-level `ALL` privileges (mitigated at row level by RLS `SELECT`-only policies, but worth tightening with `REVOKE ALL`).
2. **Behavioral Tightening on `cancel` / `reopen`:** Distributors can no longer `cancel` retail orders directly (must use `decline` + reason; `cancel` is restricted to Creator or Admin) and `reopen` only transitions `declined -> approved`.
3. **`stock_by_distributor_sku.received` vs `fulfilment_reversed`:** The view's `received` column sums only `reason = 'received'`, ignoring `reason = 'fulfilment_reversed'`. While `current_stock` (`sum(delta)`) stays accurate, `opening + received + adjusted - delivered_out` diverges from `current_stock` after an `undo_fulfill`.
4. **Mix-Line Stock Accounting:** `order_mix_lines` deducts `stock_movements` by `collection_name` (`product_id IS NULL`), creating an unallocated `mix_out` pool per collection (`deliver_order_lines` checks collection-wide on-hand stock across SKUs + `mix_out`).
5. **Cost Valuation Coverage When Switching Basis:** `business_settings.stock_valuation_basis` defaults to `'mrp'`. Before switching to `'cost'`, Admin must populate `product_collections.cost_price` (nullable) to avoid `cost_missing_skus > 0`.
6. **Web Order Booking Default & Server Kill-Switch:** `src/bookingFlag.web.ts` hardcodes `bookingEnabled = false` on web regardless of `EXPO_PUBLIC_ORDER_BOOKING_ENABLED`, while `admin_update_tracking_setting` blocks changing `business_settings.order_booking_enabled`.
7. **Soft-Merge Hop Limit:** `private.resolve_active_retailer` caps redirect chains at 5 hops; historical `orders.retailer_id` values remain on the merged duplicate shop for audit fidelity.

---

## 3. App Flows (Step-by-Step Diagrams & Code Trace)

Every flow below is traced directly from `C:\pp\src\*.tsx`, `C:\pp\src\admin\*.tsx`, and the live `0.1.23` Supabase RPCs.

### Flow 1 & 2: Role-Based Routing, Sign In, Forced Password Change & Admin PIN Lock
- **Files / Screens:** `C:\pp\App.tsx` (`Connector`, `SignInForm`, `AdminDashboard`, `DistributorDashboard`, `Dashboard`), `C:\pp\src\format.ts` (`loginFromPhoneOrEmail`), `C:\pp\src\ChangePasswordScreen.tsx`, `C:\pp\src\admin\AdminLockScreen.tsx`
- **RPCs / Auth APIs:** `supabase.auth.signInWithPassword`, `SELECT public.profiles`, `my_password_status()`, `supabase.auth.updateUser({ password })`, `mark_password_changed()`, `supabase.auth.signOut()`
- **Decision Points & Errors:** Invalid 10-digit phone -> inline validation error; inactive/missing `profiles` row -> immediate `signOut()` + error; if `my_password_status().must_change_password = true`, app gates directly onto `ChangePasswordScreen` until `mark_password_changed()` succeeds; Admin accounts with a configured 4-digit PIN pass through `AdminLockScreen` on launch/resume.

![Diagram 06 — Sign In, Forced Password Change & Admin PIN Lock](diagrams/06-flow-auth-password.svg)

---

### Flow 3: Salesman Daily Start (Attendance, Daily Distributor & GPS Tracking)
- **Files / Screens:** `C:\pp\src\TodayScreen.tsx`, `C:\pp\src\AttendanceScreen.tsx`, `C:\pp\src\TrackingConsent.tsx`, `C:\pp\src\useTracking.ts`, `C:\pp\src\tracking.ts`, `C:\pp\src\TeamLocationsScreen.tsx`
- **RPCs:** `my_today_distributor()`, `set_today_distributor(p_distributor)`, `mark_attendance(p_status)`, `my_attendance_month(p_month)`, `tracking_config()`, `record_location_pings(p_pings)`, `team_locations(p_day)`, `salesman_trail(p_employee, p_day)`
- **Decision Points & Errors:** Android-only background service (`pp-location-tracking`); consent stored as `accepted:<iso>` or `later:<IST_day>`; skips/stops outside IST `work_start..work_end`, on `weekly_holiday`, or on `leave`; drops fixes with `accuracy > 500m`; queues up to 80 fixes (6-day max age) in `SecureStore`; `mark_attendance` rejects overwrites when an Admin has already overridden that day (`attendance.updated_by`).

![Diagram 07 — Salesman Daily Start & Background Tracking Flow](diagrams/07-flow-salesman-daily-tracking.svg)

---

### Flow 4 & 5: Add Shop, Territory Picker & Record Visit / Note
- **Files / Screens:** `C:\pp\src\ShopsScreen.tsx`, `C:\pp\src\NewShopScreen.tsx`, `C:\pp\src\VisitScreen.tsx`, `C:\pp\src\useShopFilter.ts`, `C:\pp\src\locationPin.ts`, `C:\pp\src\orderLocation.ts`
- **RPCs:** `list_cities()`, `list_city_areas(p_city)`, `list_shops(p_query, p_area)`, `list_shops_in_city(p_query, p_city, p_area)`, `nearby_shops(p_latitude, p_longitude)`, `my_beat()`, `add_city(p_name)`, `add_city_area(p_city, p_name)`, `save_shop(...)`, `pin_shop(...)`, `record_shop_visit(...)`
- **Decision Points & Errors:** If city/area missing in `NewShopScreen`, inline creation calls `add_city` / `add_city_area` before `save_shop`; `retailers_default_city` trigger fills Ahmedabad if `city_id` omitted. In `VisitScreen`, requires either selected shop or non-empty shop name, plus a quick reason chip or note (1–280 chars; note required when reason is `Other`). All shop pickers automatically exclude soft-merged duplicates (`merged_into_id IS NOT NULL`), and bookings redirect merged IDs via `private.resolve_active_retailer()`.

![Diagram 08 — Add Shop, Territory Picker & Record Shop Visit Flow](diagrams/08-flow-shop-and-visit.svg)

---

### Flow 6: Take Order for a Shop (Grouped Picker, DZ/Box, Voice, Scheme, Offline, GPS)
- **Files / Screens:** `C:\pp\src\BookingScreen.tsx`, `C:\pp\src\ProductBrowser.tsx`, `C:\pp\src\VoiceOrderButton.tsx`, `C:\pp\src\voiceOrder.ts`, `C:\pp\src\PriceField.tsx`, `C:\pp\src\useCart.ts`, `C:\pp\src\offlineDraft.ts`, `C:\pp\src\orderLocation.ts`, `C:\pp\src\bookingFlag.ts`, `C:\pp\src\bookingFlag.web.ts`
- **RPCs:** `catalogue()`, `book_field_order(p_request, p_distributor, p_retailer, p_shop, p_phone, p_address, p_lines, p_kind, p_mix, p_location)`
- **Decision Points & Errors:** Blocked if client `bookingEnabled = false` (web) or `business_settings.order_booking_enabled != true`. Uses the **Shared Grouped Catalogue Rule** (`ProductBrowser`: groups ordered by `sort_order`, sanitized fragrance labels, compact `QuantityStepper` with `Box`/`DZ` toggle). Supports assorted mix lines (`order_mix_lines`), voice-to-cart parsing (`expo-speech-recognition`), per-line price override / ₹0 free scheme (`PriceField.tsx`), best-effort GPS tag (10s timeout), and persistent `request_key` UUID idempotency. Network failure saves up to 25 encrypted drafts in `SecureStore` (`pp.offline_drafts.<userId>`) for one-tap retry.

![Diagram 09 — Take Order for a Shop Flow](diagrams/09-flow-take-order.svg)

---

### Flow 7, 8 & 9: Edit / Amend / Adjust Order, Repeat Order & WhatsApp Share
- **Files / Screens:** `C:\pp\src\EditOrderScreen.tsx`, `C:\pp\src\OrderActions.tsx`, `C:\pp\src\OrdersScreen.tsx`, `C:\pp\src\repeatOrder.ts`, `C:\pp\src\orderSlip.ts`, `C:\pp\src\daySheet.ts`
- **RPCs:** `order_catalogue(p_order)`, `edit_order(...)`, `adjust_order(...)`, `change_order_status(p_order, 'cancel', p_reason)`
- **Decision Points & Errors:** Delivered, partially delivered, and cancelled orders cannot be edited. Creator `edit_order` resets status to `pending` (`edited`), while Distributor/Admin `adjust_order` preserves status and allows order-level `discount`. `buildRepeatDraft()` drops inactive SKUs with a warning and applies current catalog pricing (never copies old ₹0 overrides). WhatsApp share opens `https://wa.me/...` and falls back to native `Share.share()`.

![Diagram 10 — Edit/Adjust, Repeat Order & WhatsApp Share Flow](diagrams/10-flow-edit-repeat-whatsapp.svg)

---

### Flow 10: Salesman Sales Summary, Paged Orders, Calendar & Pay Allowance
- **Files / Screens:** `C:\pp\src\HomeScreen.tsx`, `C:\pp\src\TodayScreen.tsx`, `C:\pp\src\AttendanceScreen.tsx`, `C:\pp\src\PayScreen.tsx`, `C:\pp\src\OrdersScreen.tsx`, `C:\pp\src\OrderDateBar.tsx`, `C:\pp\src\OrderHistory.tsx`
- **RPCs:** `my_display_name()`, `day_sheet(p_day, p_status)`, `list_my_orders(p_from, p_to, p_status, p_query, p_limit, p_offset)`, `my_attendance_month(p_month)`, `mark_attendance(p_status)`, `my_pay()`
- **Decision Points & Errors:** `OrdersScreen` uses `OrderDateBar` presets + server-side 25/page auto-paging (`list_my_orders` returning `total_count`, `has_more`, `"Showing X of Y"`). IST date navigation on `TodayScreen` is bounded to `[today - 370d .. today]`. `my_pay()` returns explicit allowance math (`payable_days`, `earned_allowance`, `allowance_paid`, `allowance_remaining`) based on `employees.allowance_basis` (`attendance` vs `market`), excluding soft-voided payouts from paid totals while showing exact status.

![Diagram 11 — Salesman Summary, Paged Orders, Calendar & Pay Allowance Flow](diagrams/11-flow-salesman-summary-calendar.svg)

---

### Flow 11: Distributor Receives & Manages Orders (Stock Gate, Partial Delivery, Undo)
- **Files / Screens:** `C:\pp\src\DistributorOrdersScreen.tsx`, `C:\pp\src\DeliverOrderModal.tsx`, `C:\pp\src\OrderDateBar.tsx`, `C:\pp\src\EditOrderScreen.tsx`, `C:\pp\src\OrderHistory.tsx`
- **RPCs:** `list_my_orders(...)`, `day_sheet(...)`, `distributor_stock(null)`, `change_order_status(p_order, p_action, p_reason)`, `adjust_order(...)`, `deliver_order_lines(p_request, p_order, p_lines, p_mix, p_note)`, `undo_order_delivery(p_order, p_delivery, p_reason)`, `order_deliveries_for_order(p_order)`
- **Decision Points & Errors:**
  - *Paged Order Modes:* `OrderDateBar` supports `Today & Date`, `Open (all)` (pending + approved + partially delivered), and `Delivered history` with 25/page server-side paging.
  - *Stock-Gated Full & Partial Delivery:* `DeliverOrderModal` groups order lines by product collection (`sort_order`) alongside live on-hand stock. Server-side `deliver_order_lines` acquires `pg_advisory_xact_lock`, blocks any line exceeding available stock (`'insufficient stock'`), and commits an atomic `order_deliveries` batch moving the order to `partially_delivered` (remaining > 0) or `delivered` (remaining = 0).
  - *Per-Batch Reversal:* `undo_order_delivery` reverses a specific batch (+ required reason), restoring `stock_movements` and moving the order back to `partially_delivered` (if earlier active batches remain) or `approved` (if all batches reversed).
  - *Decline vs Cancel:* Distributors `decline` orders with a reason (and can `reopen` `declined -> approved`); `cancel` is restricted to Creator or Admin.

![Diagram 12 — Distributor Order Management & Partial Delivery Flow](diagrams/12-flow-distributor-orders.svg)

---

### Flow 12 & 13: Distributor Current Stock, Custom Rates & Replenishment Stock Orders
- **Files / Screens:** `C:\pp\src\DistributorStockScreen.tsx`, `C:\pp\src\StockOrderDetailModal.tsx`, `C:\pp\src\ProductBrowser.tsx`
- **RPCs:** `distributor_stock(null)`, `record_stock(...)`, `set_reorder_level(...)`, `catalogue()`, `place_stock_order(...)`, `my_stock_orders(p_limit)`, `edit_stock_order(...)`, `cancel_stock_order(...)`
- **Decision Points & Errors:** Stock listing & replenishment pickers follow the **Shared Grouped Catalogue Rule** (`sort_order`, sanitized labels, `Box`/`DZ`). `record_stock` supports `opening`, `received`, `adjustment`, and physical `count` (computes delta vs current balance, no-op if 0). Replenishment `stock_orders` automatically pick up any per-distributor custom rates stored in `distributor_product_prices`, display a **`"Placed by Admin"`** badge when `created_by_role = 'admin'`, and can be edited or cancelled only while `status = 'submitted'`.

![Diagram 13 — Distributor Stock, Custom Rates & Replenishment Flow](diagrams/13-flow-distributor-stock.svg)

---

### Flow 14 & 15: Admin 5-Tab Operations (Sales Overview, Valuation, Warehouse, Pricing, Team, Manage)
- **Files / Screens:** `C:\pp\App.tsx` (`AdminDashboard`), `C:\pp\src\admin\AdminHomeScreen.tsx`, `AdminStockScreen.tsx`, `AdminStockOrdersScreen.tsx`, `AdminOrdersScreen.tsx`, `AdminTeamScreen.tsx`, `AdminManageScreen.tsx`, `AdminDistributorsScreen.tsx`, `AdminShopsScreen.tsx`, `AdminCatalogScreen.tsx`, `AdminSettingsScreen.tsx`, `AdminAuditScreen.tsx`, `AdminLockScreen.tsx`
- **RPCs:** `admin_dashboard_summary`, `admin_company_stock_overview`, `admin_record_company_stock_batch`, `admin_transfer_company_stock`, `admin_reconcile_company_stock`, `admin_stock_orders`, `admin_stock_order_status`, `admin_record_distributor_stock_batch`, `admin_distributor_stock_history`, `admin_distributor_catalogue`, `admin_set_distributor_prices`, `admin_distributor_price_history`, `admin_list_orders`, `admin_get_order_detail`, `admin_list_employees`, `admin_payroll_and_payouts`, `admin_update_payout`, `admin_void_payout`, `admin_list_distributors`, `admin_merge_shops`, `admin_list_catalog`, `admin_list_audit_logs`
- **Key Operational Workflows:**
  1. **`Home` Tab (`AdminHomeScreen`):** Displays **Secondary sales** (Today's book clearly labeled with `(i)` `InfoIcon`, MTD, YTD), **Primary sales** (Today, MTD, YTD showing Fulfilled headline, Booked including Stock Orders YTD, and Pending), and **Company Stock Valuation** at MRP (with basis label read from `business_settings.stock_valuation_basis`, switchable to `'cost'` without app changes).
  2. **`Stock` Tab (`AdminStockScreen`):**
     - *Owned:* Warehouse (`MAIN-WH`) & contractor stock grouped by collection with valuation breakdown, stock entry, warehouse/distributor transfer, and physical reconciliation.
     - *Requests:* Paged (`OrderDateBar`, 25/page) replenishment inbox (`admin_stock_orders`) supporting `receive`, `fulfill` (crediting distributor + optionally deducting chosen `stock_location` + challan ref), `undo_fulfill` (atomic reversal + reason), and `cancel`.
     - *Distributors (5 sub-tabs):* (a) **Stock** (grouped on-hand/reorder), (b) **Adjust** (grouped picker + voice + optional `save_rate`), (c) **Order** (place stock order on behalf of distributor + voice + custom rates + optional immediate fulfil -> tagged `"Placed by Admin"`), (d) **Rates** (per-distributor custom trade pricing via `distributor_product_prices` + `distributor_price_history`, strictly isolated to one distributor), and (e) **History** (nested Date -> Entry + source badge -> Product group -> Fragrances).
  3. **`Orders` Tab (`AdminOrdersScreen`):** Paged (`OrderDateBar`, 25/page) retail orders, delivered history, status/delivery actions, and order audit timeline; accepts `AdminOrdersSeed` deep-links from `Team` and `Manage -> Distributors` (`"View orders →"`).
  4. **`Team` Tab (`AdminTeamScreen`):** Salesmen with `OrderDateBar` timeframe `range_sales` + `"View orders →"` drill-down, attendance override (locks salesman from overwriting), GPS trail map, and **Payroll** showing explicit `payable_days` / `earned_allowance` / `allowance_paid` / `allowance_remaining` plus **Edit** (`admin_update_payout`) and **Void** (`admin_void_payout`) actions written to `admin_audit_logs`.
  5. **`Manage` Tab (`AdminManageScreen`):** Distributors (with `OrderDateBar` timeframe `range_sales`, `"View orders →"`, area/salesman assignment, login provisioning), Shops & Duplicate Soft-Merge (`admin_find_duplicate_shops` + `admin_merge_shops`), Catalog & `product_price_history` (+ nullable `cost_price`), Cities & Areas, Accounts/Settings/Security (`must_change_password` resets, session revocation, ping purge), Audit Logs, Change Password, and Admin PIN Lock.

![Diagram 14 — Admin 5-Tab Operations Flow](diagrams/14-flow-admin-stock-and-ops.svg)

---

### Flow 16: Distributor Profile, Metric Parity & Salesman Visit Days
- **Files / Screens:** `C:\pp\src\DistributorProfileScreen.tsx`, `C:\pp\src\DistributorHomeScreen.tsx`
- **RPCs:** `my_distributor_profile(null)`, `distributor_salesman_visit_days(p_month, null)`, `day_sheet(...)`, `distributor_stock(null)`, `my_stock_orders()`
- **Decision Points & Errors:** Strictly scoped to owning `distributor_id`; displays business profile, assigned areas & salesmen, low-stock alerts, parity-enforced **`orders = pending + delivered`** totals (including `partially_delivered_count` from `private.retail_order_metrics`), and monthly IST salesman coverage calendar without exposing raw GPS coordinates (`location_pings`).

![Diagram 15 — Distributor Profile, Parity Totals & Salesman Visit Days Flow](diagrams/15-flow-distributor-profile.svg)

---

## 4. Glossary & One-Page Role-Permission Matrix

### 4.1 Domain & Technical Glossary

- **Box vs Dozen (`DZ`):** Base inventory unit in PostgreSQL is **1 Box**. Collections marked `sellsByDozen` allow `1 DZ = 12 boxes` entry in UI (`ProductBrowser`, `DistributorStockScreen`, `StockOrderDetailModal`), converted before ledger storage.
- **Shared Grouped Catalogue Rule:** Mandatory UI & SQL contract (`docs/UI_CATALOGUE_RULE.md`) requiring every product list/picker across all roles to group by `product_collections.name` ordered by `sort_order`, expand to fragrances with compact `QuantityStepper` (`Box`/`DZ`), and strip blank/null/`"undefined"` labels.
- **Order Metric Rule (`orders = pending + delivered`):** Canonical parity invariant enforced by `private.retail_order_metrics` over active retail orders (non-cancelled, non-declined), splitting partial deliveries into delivered vs remaining quantities/amounts with explicit `partially_delivered_count`.
- **Secondary vs Primary Sales:** **Secondary sales** = retail orders booked for shops (`orders` where `kind = 'retail'`, Today's book / MTD / YTD). **Primary sales** = company-to-distributor replenishment `stock_orders` (Fulfilled by IST `fulfilled_at`, Booked by IST `created_at`, Pending = `submitted|received`).
- **Stock Valuation Basis (`mrp` / `cost`):** Configurable key `business_settings.stock_valuation_basis` used by `private.company_stock_valuation()` to value company/contractor stock at MRP (default) or nullable `product_collections.cost_price` without changing client screens.
- **Per-Distributor Pricing (`distributor_product_prices`):** Optional custom trade rate per `(distributor_id, product_id)` with immutable `distributor_price_history`, isolated strictly to that distributor and never altering retail prices or other distributors.
- **Mix Line (`order_mix_lines`):** Collection-level assorted order item (e.g., 10 boxes of *Aura* mixed fragrances) without SKU-level split. On delivery, deducts `stock_movements` by `collection_name` (`product_id IS NULL`), shown as `mix_out`, with `delivered_quantity` tracking partial delivery progress.
- **Free / Scheme Line:** An `order_lines` or `order_mix_lines` row with `unit_price = 0` (`free: true` in `PriceField.tsx`), excluded from revenue totals while still deducting physical stock on delivery.
- **Provisional Shop (`retailers.provisional`):** Shop created on-the-fly during order booking or seeded from historical reports awaiting full address/city verification.
- **Soft-Merge (`retailers.merged_into_id`):** Deactivates duplicate shop (`active = false`) while pointing `merged_into_id` to the primary shop. `resolve_active_retailer` redirects new bookings (<=5 hops) while keeping historical orders untouched.
- **Idempotency Keys (`request_key` / `source_key` / `batch_key`):** Client-generated UUIDs/keys paired with `pg_advisory_xact_lock` so offline retries never duplicate orders, deliveries, payouts, or stock movements.
- **Beat (`my_beat`):** Set of active shops belonging to distributors assigned to a salesman via `sales_assignments`.
- **IST Day (`Asia/Kolkata`):** All operational cutoffs (`day_sheet`, `list_my_orders`, `attendance`, `tracking_config`, `admin_dashboard_summary`) use UTC+5:30 calendar dates.
- **Partial Delivery Batch (`order_deliveries`):** Atomic stock-checked subset delivery (`deliver_order_lines`) moving an order to `partially_delivered` and allowing per-batch stock reversal (`undo_order_delivery`).
- **Company Stock Location (`stock_locations`):** Head-office warehouse (`MAIN-WH`) or third-party contractor (`finished` or `job_work`) tracked in `company_stock_movements`.

---

### 4.2 One-Page Role-Permission Matrix (Live `0.1.23`)

| Capability / Resource | Anon | Salesman | Distributor | Admin (`0.1.23` Live) | Retailer *(Legacy)* |
|---|---|---|---|---|---|
| Sign in via phone (`@phone.praypure.local`) or email | Yes | Yes | Yes | Yes (email) | Yes |
| Change own password + `must_change_password` gate | No | Yes | Yes | Yes (+ optional 4-digit PIN lock) | Yes |
| View grouped catalog (`catalogue()`, `ProductBrowser`) | No | Yes | Yes (sees own custom rates) | Yes + CRUD + price history + `cost_price` | Yes (no prices in UI) |
| Mark own attendance (`mark_attendance`) | No | Yes (IST today; blocked if admin overrode) | No | Override any day (locks salesman) | No |
| Background GPS tracking (`location_pings`) | No | Write own | No | View team locations, timeline, purge pings, settings | No |
| Daily distributor (`set_today_distributor`) | No | Yes | Read own log | Read all + reassign salesmen | No |
| Create / pin / visit shops (`save_shop`, `pin_shop`, `record_shop_visit`) | No | Yes (assigned/unassigned) | Pin own shops | Full shop CRUD + duplicate soft-merge | No |
| Book retail order (`book_field_order`) | No | Yes (assigned dist) | Own dist only | Yes (follows `merged_into_id`) | Own shop only |
| Paged orders & `OrderDateBar` (`list_my_orders` / `admin_list_orders`) | No | Own orders (25/page) | Own orders (25/page) | All orders (25/page) + drill-down | Own orders |
| Edit order (`edit_order` -> resets `pending`) | No | Own orders | Own created | Yes | Own orders |
| Adjust order lines/discount (`adjust_order`) | No | No | Own orders | Yes | No |
| Accept / Decline / Reopen (`declined -> approved`) | No | No | Own orders | Yes | No |
| Cancel pending/approved order (+ reason) | No | Own orders | **No (must decline)** | Yes | Own orders |
| Stock-gated full & partial delivery (`deliver_order_lines`) | No | No | **Yes (own; server blocks if short)** | **Yes (server blocks if short)** | No |
| Per-batch undo delivery (`undo_order_delivery` + reason) | No | No | Yes (own orders) | Yes | No |
| View / update distributor stock & nested history | No | No | Own stock only | Any distributor (batch + voice + nested history) | No |
| Per-distributor custom pricing & history | No | No | Read own rates | Set rates + view history (isolated per dist) | No |
| Place / edit / cancel replenishment `stock_orders` | No | No | Own (`submitted` only) | On behalf of dist (`"Placed by Admin"`) + immediate fulfil | No |
| Fulfil / receive / undo_fulfill `stock_orders` | No | No | No (read own) | Yes + deduct/restore `MAIN-WH` / contractor | No |
| Company/contractor stock (`stock_locations`) & Valuation (MRP/Cost) | No | No | No | Yes (8 RPCs + switchable basis) | No |
| Payroll allowance breakdown & Payout Edit/Void with audit | No | Read own (`my_pay`) | No | Yes (`admin_payroll_and_payouts`, `update`/`void` + audit) | No |
| Admin Sales Overview (Secondary/Primary) & Timeframe Sales | No | No | Own parity totals | Yes (`admin_dashboard_summary`, Team & Dist `range_sales`) | No |
| Onboard users / reset passwords / revoke sessions / audit logs | No | `register_retailer` only | No | Yes (Accounts, Settings & `admin_audit_logs`) | No |
