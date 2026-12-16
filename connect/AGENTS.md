# PrayPure Connect — Product and Engineering Standards (`AGENTS.md`)

**Status:** Permanent, non-negotiable standards governing all design, code, database, testing, and release work in this repository.  
**Repository Layout:**
- **Mobile / Web Client:** `C:\pp` (directory junction to `mobile/`, Expo SDK 56 / React Native 0.85 / React 19 / TypeScript 6, Android package `com.praypure.connect`)
- **Backend / Database:** `../supabase/` (`migrations/` — 33 live migrations through `20261205161000`, `tests/` — 17 PGlite SQL verification suites)
- **Reference Docs:** `docs/PrayPure-Connect-Schema-and-Flows-0.1.23.pdf`, `docs/requirements-traceability.md`

---

## A. Product Architecture

1. **Exactly three active login roles:** **Admin**, **Distributor**, and **Salesman**.
2. **One shared authentication system with role-specific experiences:** All three roles live inside the single PrayPure Connect mobile app (`App.tsx` routes strictly by `public.profiles.role`). Never build a separate admin website.
3. **Retailers (shops) are business entities, not active login users.** Shops are managed in `public.retailers` and served via Salesman, Distributor, and Admin workflows.
4. **Preserve existing Expo / React Native and Supabase architecture.** Do not migrate frameworks or introduce parallel stacks.
5. **Do not rebuild working functionality unnecessarily.** Evolve cleanly through shared components and targeted migrations.
6. **Maintain one source of truth for business rules.** Canonical metrics (e.g., `private.retail_order_metrics`), pricing resolution, stock checks, and authorization live in PostgreSQL RPCs and shared client primitives — never duplicated ad-hoc per screen.
7. **Preserve existing production records.** Never delete, truncate, or fabricate business records (orders, stock movements, payouts, shops, audit logs). Use soft-merge, soft-void, or compensating reversal entries with audit trails.
8. **Do not introduce paid infrastructure.** Stay within existing free/configured Supabase + Expo/local Android build tooling unless explicit spending approval is given.
9. **All operational business dates follow `Asia/Kolkata` (IST, UTC+5:30).** Never use raw UTC dates for day sheets, attendance, order filters, sales rollups, or tracking schedules.
10. **No automatic GST invoice generation.** Share clean order slips / dispatch challans only; do not add GST invoicing.

---

## B. Mandatory Global UI/UX Rules

### B1. Filters (One Shared Control Everywhere)
- Every screen requiring filters MUST use **ONE shared compact Filter control** (`FilterButton` + `MultiFilterSheet`) that opens relevant filter categories with **multi-select checkboxes**, **`Reset`**, and **`Apply`**.
- **Deferred apply:** Checkbox selections MUST NOT trigger fetches or mutate active filters until the user taps **`Apply`**.
- **Active indicator:** Display the active filter count badge on the Filter control (e.g., `Filter · 2`).
- **Strictly forbidden:**
  - Zero rows of individual filter buttons.
  - Zero duplicate `All` buttons (leaving all checkboxes in a category unchecked means "All").
  - Zero horizontal filter-chip clutter.
  - Zero screen-specific bespoke filter implementations.

### B2. Date Selection (Calendar-Only)
- Use a **single calendar date / date-range control** (`CalendarDateButton` + `CalendarRangeModal`) allowing either a **single date** or **start + end dates** through a calendar view, clearly displaying the selected date or range on the button (e.g., `📅 3 Dec 2026` or `📅 1–3 Dec 2026`).
- **Strictly forbidden:** Zero preset chip rows anywhere in the app (no `Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`, `Last month`, `This year` chip rows).

### B3. Shared Product Catalogue (Golden Rule)
- Every product-related screen across every role MUST use the same shared grouped product catalogue pattern (`ProductBrowser`):
  - **Product Collections first**, ordered in configured business display order (`product_collections.sort_order` — never ASCII alphabetical).
  - Expand a collection to show its **individual fragrances**.
  - **Never display all 41 SKUs as a long ungrouped flat list.**
- **Compact quantity controls:** `Minus | Editable quantity | Plus | Unit`.
- **Unit switching:** Support **Box**, **Dozen (`DZ` — always labeled `"DZ"`, never `"Dozen"`, `1 DZ = 12 boxes`)**, and **Carton** wherever configured (`products.carton_quantity`), **preserving the underlying quantity** cleanly when switching units.
- **Pricing display:** Show unit price and line total whenever relevant.
- **Sanitized labels:** Strip null, empty, or literal `"undefined"` labels in both SQL and UI (`safeText()`).
- **Mandatory across ALL 11 product flows:**
  1. Salesman booking
  2. Repeat and edit order
  3. Distributor stock
  4. Distributor replenishment (stock ordering)
  5. Retail delivery (full and partial)
  6. Admin warehouse (company & contractor stock)
  7. Admin stock adjustment
  8. Admin ordering on behalf of distributors
  9. Distributor-specific pricing
  10. Catalogue management
  11. Stock transfers and production receipts
- **Product imagery:** Use exact PrayPure catalogue images where images are necessary; **never invent or AI-generate fake product packaging**.

### B4. Shared Order Presentation
- Maintain **one reusable `OrderCard` and `OrderDetail` component system** across Admin, Distributor, and Salesman.
- **Every `OrderCard` MUST show:**
  1. Shop / customer name (or Distributor name on replenishment stock orders)
  2. Order reference (human-readable reference)
  3. Date (IST)
  4. Relevant distributor
  5. Order status (plain status badge)
  6. Total order value (`₹`)
- **Every `OrderDetail` MUST show:**
  - Numbered itemized list with: **product/collection**, **fragrance or assorted mix**, **quantity**, **unit**, **rate**, **free quantities** where applicable, **line total**, and **grand total** (including discount if any).
  - **Delivered and remaining amounts/quantities** whenever partially fulfilled (plus per-batch delivery history and authorized undo).

### B5. Entity-Centric Navigation
Opening a **Shop**, **Distributor**, or **Salesman** MUST surface all relevant information inside that entity's detail view without forcing the user to navigate away and manually re-filter:
- **Shop detail:** Shop name & contact details, Area, Assigned distributor, Order count, Total booked order value, Delivered & pending values, Complete order history (reusing shared `OrderCard`/`OrderDetail`), plus relevant visit history & outstanding amounts when authorized.
- **Distributor detail:** Business details & servicing areas, Primary and secondary sales shown **separately**, Order count & total values, Order history (reusing shared order components), Current stock, Replenishment history, Custom rates, and Payments & outstanding credit.
- **Salesman detail:** Sales, Order history (reusing shared order components), Attendance, Visits, and applicable Compensation / Allowance details.

### B6. Forms and Dialogs (Safe-Area Compliant)
- Every form and dialog MUST open in a shared **`AppSheet`** (bottom sheet with drag handle, sticky header, `KeyboardAvoidingView`, sticky footer) or **`AppDialog`** (centered dialog), or a dedicated full screen — always respecting `useSafeAreaInsets()` (status bar/notch, keyboard visibility, small/tall screen sizes, and Android gesture/button navigation bars).
- **Strictly forbidden:** Never allow `Add Distributor`, `Add Shop`, or any form/modal to open clipped against the top of the phone screen (`Modal > backdrop > ScrollView` without safe-area top margin and proper layout is banned).
- Maintain consistent button placement for **Save**, **Cancel**, and **destructive actions** across every form.

### B7. Pricing Context
- When Admin opens an individual product under a distributor (e.g., *Chandanwood* under *Kailas Enterprise*), the applicable **distributor-specific rate MUST be visible and directly editable right there** — never forcing Admin to leave the distributor/product context to hunt through another tab.
- Display **Standard rate**, **Current custom rate**, **`Edit rate`**, **`Reset to standard`**, and **Price history** (`distributor_price_history`) directly in context.

### B8. Business Terminology (Plain Language)
Use plain business English understandable by a shopkeeper or field salesman. Never expose technical database jargon or unexplained internal statuses:

| Forbidden Technical / Confusing Term | Required Plain Business Term |
|---|---|
| `Set reorder` / `Reorder level` | **`Low stock alert`** (`Alert below: X bx`) |
| `SKU` | **`Product`** or **`Fragrance`** |
| `Provisional` | **`Pending approval`** |
| `Stock adjustment` | **`Add, remove or correct stock`** |
| `ATP` | **`Available to sell`** (`Owned − Reserved`) |
| `Mix line` | **`Assorted box`** |
| `Reconcile` | **`Stock count`** |
| `Override` (attendance) | **`Admin edit`** |
| `Void payout` | **`Cancel payout`** (still soft-voided in DB + audit) |
| `Dozen` (in English UI) | **`DZ`** |

### B9. Visual Hierarchy
- **One obvious primary action per screen.**
- Use **progressive disclosure** instead of exposing every secondary operation at once.
- Info `(i)` icons open a compact floating overlay popup that auto-closes after 10 seconds or on outside tap (never an expanding inline block).
- **Zero visual noise:** No stray dots/separators (`· Orders`), no empty labels, no duplicate totals, no unnecessary icons, no excessive badges, no redundant descriptions, no artificial visual complexity.
- Keep navigation structure consistent across tabs and sub-screens.

### B10. Accessibility, Field Usability & Multi-Language Support
- Design primarily for **inexpensive Android phones**, small viewports, one-handed thumb usage, variable/offline mobile networks, and users unfamiliar with complex enterprise software.
- Enforce readable typography, generous touch targets (`>= 44×44dp`), appropriate numeric/phone keyboards, accessible text contrast, and actionable plain-language error messages.
- Support **English (`en`)**, **Gujarati (`gu`)**, and **Hindi (`hi`)** through **shared translation resources** (`src/i18n/`), keeping terminology consistent across UI labels, voice recognition, and WhatsApp order slips.

---

## C. Engineering Standards

1. **Backend-enforced authorization:** Never rely on hidden UI controls for security. Every mutation and scoped read MUST verify caller identity, active profile, and role inside PostgreSQL RLS policies and `SECURITY DEFINER` RPCs.
2. **Enforce distributor ownership and employee assignment:** Distributors may only view/act on their own orders, stock, and assigned data; salesmen may only act on their assigned distributors/shops/own records.
3. **Atomic, idempotent, and auditable mutations:** All inventory and financial mutations (orders, deliveries, reversals, stock entries/transfers/dispatches, payments, payouts, custom price changes) MUST execute atomically inside DB transactions, enforce idempotency (`request_key` / `source_key`), and write immutable audit rows (`admin_audit_logs`, `order_status_history`, `order_line_changes`, `stock_order_history`, `distributor_price_history`, `product_price_history`).
4. **Preserve historical truth:** Never retroactively rewrite historical order unit prices, seller/creator identity, distributor assignments, or credit terms when master catalog/distributor data changes.
5. **Migration-controlled schema changes:** Every DB change MUST live in a timestamped SQL migration under `../supabase/migrations/` with accompanying PGlite verification tests under `../supabase/tests/`. Never apply ad-hoc undocumented schema edits.
6. **Never delete or fabricate business records.**
7. **Prevent negative physical stock:** Both distributor delivery (`deliver_order_lines`) and company warehouse dispatch/transfer MUST lock rows and reject quantities exceeding on-hand stock.
8. **Distinguish orders, deliveries, payments, and returns:** Keep order booking, physical delivery batches, monetary payments/credit ledgers, and sales returns as cleanly separated domain records — never conflate delivered revenue with collected cash or returned stock.
9. **Consistent metrics across every screen:** All screens MUST derive order counts, delivered totals, and pending totals from canonical server views (`private.retail_order_metrics`) so `orders = pending + delivered` holds everywhere.

---

## D. Development Process & Honest Verification

1. **Fix root causes via shared components — never one-off screen patches:** Whenever a UX or logic bug is found on one screen, grep the entire repository for every occurrence of that pattern and fix it once through the shared primitive.
2. **Persistent implementation & test-evidence tracker:** Maintain `docs/requirements-traceability.md` with honest, up-to-date verification evidence for every implemented phase.
3. **Autonomous execution on approved scope:** Once a plan/scope is approved, execute end-to-end without repeatedly asking what to do next. Stop ONLY for genuine blockers, destructive actions, unresolved business decisions, production deployment authorization, or spending approval.
4. **One consolidated release APK:** Do not repeatedly build intermediate APKs during active development. Deliver **one consolidated APK** after the full approved scope is implemented and verified.
5. **Honest test reporting (Mandatory 5-Environment Matrix):** Never claim a feature is "tested" or "verified" merely because `tsc --noEmit` compiles or a local PGlite SQL test passes. Every verification summary MUST explicitly report what was tested on:
   1. **Real Android hardware**
   2. **Android emulator**
   3. **Browser / web**
   4. **PostgreSQL / PGlite**
   5. **What remains untested**

---

## E. Quick Repository Commands & Shared File Map

- **Type-check client (read-only):** `npm run typecheck` (runs `tsc --noEmit` in `C:\pp`)
- **Voice parser check:** `npx tsx scripts/voice-check.ts`
- **SQL Migrations:** `../supabase/migrations/*.sql` (33 applied through `0.1.23`)
- **PGlite Test Suites:** `../supabase/tests/*.sql` (17 suites)
- **Key Existing Shared Modules (`C:\pp\src\`):**
  - `ProductBrowser.tsx` — Shared grouped catalogue (to be extended with `Carton` unit + inline distributor rate/alert slot)
  - `format.ts` — `Asia/Kolkata` IST dates, `money`, `quantityLabel`, `safeText`, phone-to-email normalization
  - `api.ts` & `adminApi.ts` & `lifecycleApi.ts` — Typed Supabase RPC wrappers
  - `ui.tsx`, `FilterSheet.tsx`, `ConfirmSheet.tsx`, `DatePickerModal.tsx` — Base UI layer (to be consolidated into `AppSheet`, `AppDialog`, `FilterButton`/`MultiFilterSheet`, `CalendarDateButton`/`CalendarRangeModal`, `OrderCard`/`OrderDetailSheet`)
  - `OrderDateBar.tsx` — **DEPRECATED** (preset chips banned under B2; replace everywhere with `CalendarDateButton`)
