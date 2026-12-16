# PrayPure Connect — UI/UX Regression & Release Verification Checklist

**Governing Standards:** `AGENTS.md` (Sections B1–B10, C1–C9, D1–D5)  
**Status:** Design & Pre-Implementation Gate (**STRICT READ-ONLY CODE FREEZE ACTIVE — ZERO CODE CHANGES YET**)

Every implementation PR / phase MUST pass every applicable check below across all 5 verification environments before release sign-off.

---

## 1. Reported User Defects — Zero-Regression Gate

| ID | Reported Defect | Mandatory Verification Check | Pass Criteria |
|---|---|---|---|
| **DEF-01** | Duplicate `All` controls & horizontal filter pill bars on Shops / Orders / Stock | Open `Admin -> Shops`, `Admin -> Orders`, `Admin -> Stock`, `Distributor -> Orders`, `Salesman -> Orders`, `Salesman -> Shops`. | `[ ]` Zero horizontal status/filter pill rows; zero `"All"` buttons anywhere; single `[Filter ▾]` button opens `MultiFilterSheet` with checkboxes, `[Reset]`, and deferred `[Apply (N)]`. |
| **DEF-02** | Date preset chip rows (`Today`, `Yesterday`, `This week`, `This month`, `Last 30 days`) | Open all 8 former `OrderDateBar` screens + `AdminHome`, `DistributorHome`, `SalesmanTodaySheet`, `AuditLog`. | `[ ]` Zero preset chip rows anywhere in app. Single `[📅 Date ▾]` button opens `CalendarRangeModal` (`Single day` / `Date range`, IST `Asia/Kolkata`, future dates locked). |
| **DEF-03** | Top-clipped modals under status bar / notch (`Add Distributor`, `Add Shop`, `Order Detail`, `Deliver`) | Open every `AppSheet` and `AppDialog` on `360×640` small Android AND notched edge-to-edge phone with keyboard open. | `[ ]` Every sheet/dialog uses `useSafeAreaInsets()`, maintains `>= 24dp` top clearance below status bar/cutout, shows drag handle + sticky header + sticky `[Cancel]/[Save]` footer above keyboard. |
| **DEF-04** | Shop list missing order totals / stray dots; Shop Detail missing history | Open `Admin -> Manage -> Shops`, `Distributor -> Profile -> My Retailers`, `Salesman -> Shops`. Tap shops with `0` orders and `> 0` orders. | `[ ]` Clean 3-line hierarchy; zero stray `·` dots when phone/area empty; `"No orders yet"` when 0; tapping opens `ShopDetailSheet` with order count, total business `₹`, delivered/pending split, clickable order list, and `[View all orders →]`. |
| **DEF-05** | Hidden / separate Distributor Rate Editing (*Chandanwood* workflow) | Open `Admin -> Stock -> Distributor Stock -> Kailas Enterprise -> Aura -> Chandanwood`. Tap `[Edit rate]`. | `[ ]` Direct `[Edit rate]` on product row opens `DistributorRateSheet` showing MRP, standard rate, custom rate, editable input, `[Reset to standard]`, and inline `Price history`. Saving updates ONLY *Kailas Enterprise* (`<= 4 taps`); other distributors & historical orders untouched. |
| **DEF-06** | Technical jargon in UI (`Set reorder`, `Provisional`, `SKU`, `ATP`, `Reconcile`, `Override`, `Void`, `Mix`, `Dozen`) | Run case-insensitive grep across `src/` for all banned user-facing labels AND visually inspect every screen. | `[ ]` Zero occurrences in visible UI strings. Replaced with `Low stock alert`, `Pending approval`, `Product` / `Fragrance`, `Available stock`, `Stock count`, `Admin edit`, `Cancel payout`, `Assorted box`, `DZ`. |
| **DEF-07** | Inconsistent order cards & missing itemized order detail / totals | Open `OrderDetailSheet` from Admin Orders, Shop Detail, Distributor Orders, Salesman Orders, and Stock Requests. | `[ ]` Identical unified `OrderCard` & `OrderDetailSheet` everywhere: Order Ref (`PP-YYYYMM-NNNN` / `SO-YYYYMM-NNNN`), numbered items (`1.`, `2.`, …), qty, unit, rate, free qty, line total, Subtotal, Discount, Grand Total, Delivered vs Remaining amounts, Delivery Batches, EN/GU/HI WhatsApp slip. |

---

## 2. `AGENTS.md` Golden Standards Audit (B1–B10 & C1–C9)

### Section B — Mandatory UI/UX Standards
- `[ ]` **B1 (Unified Filter Dropdown):** Toggling checkboxes inside `MultiFilterSheet` NEVER triggers a network request until `[Apply]` is tapped; closing via backdrop/`✕` discards uncommitted edits; active badge count (`Filter · 2`) matches applied filters.
- `[ ]` **B2 (Calendar-Only Date Picker):** Every date-filtered screen uses `CalendarDateButton` + `CalendarRangeModal`; IST timezone (`Asia/Kolkata`) used consistently even if device timezone differs; future dates disabled; range mode auto-swaps if end < start.
- `[ ]` **B3 (Shared Grouped Product Catalogue & Stepper — All 11 Flows):** Verified in (1) Salesman Booking, (2) Edit/Repeat Order, (3) Distributor Own Stock, (4) Distributor Replenishment, (5) Retail Delivery, (6) Admin Company Stock, (7) Admin Stock Adjustment/Count, (8) Admin Order-on-Behalf, (9) Distributor Pricing, (10) Catalogue Management, (11) Transfers & Inward.
  - `[ ]` Always grouped by `product_collections` ordered by `sort_order` (41 products NEVER flat).
  - `[ ]` `QuantityStepper` (`− | Editable Qty | + | Unit`) supports `Box`, `DZ` (12 bx), and `Carton` (`carton_quantity` when configured), **preserving exact underlying boxes when switching units** (e.g., `24 bx` <-> `2 DZ` <-> `1 Carton`).
  - `[ ]` Authentic PrayPure product imagery ONLY — zero AI-generated or placeholder packaging.
  - `[ ]` Zero `"undefined"`, `"null"`, or blank product/collection names (`safeText()`).
- `[ ]` **B4 (Consistent Order Presentation):** Order ref, date, distributor, shop/customer, status badge (color + text + icon), total `₹`, and partial delivery progress consistent across all roles.
- `[ ]` **B5 (Direct Entity Inspection):** Tapping any Shop, Distributor, or Salesman opens its full Detail Sheet (`ShopDetailSheet`, `DistributorDetailSheet`, `SalesmanDetailSheet`) with clickable drill-down to Orders.
- `[ ]` **B6 (Safe-Area Forms & Dialogs):** Zero raw `<Modal><ScrollView>` without `useSafeAreaInsets()`; all 35 legacy modals migrated to `AppSheet` / `AppDialog` / `ConfirmDialog`; consistent `[Cancel]` (left) + `[Primary / Destructive]` (right) footer placement.
- `[ ]` **B7 (In-Context Distributor Pricing):** Direct `[Edit rate]` on Distributor Stock & Distributor Detail -> Stock & Rates, with inline price history and Reset to Standard.
- `[ ]` **B8 (Plain Business Terminology):** Verified across English, Gujarati, and Hindi strings.
- `[ ]` **B9 (Clean Metadata & Zero Stray Punctuation):** Every `.join(' · ')` filters empty strings; zero dangling `·` or `0` placeholders.
- `[ ]` **B10 (Shared i18n `en` / `gu` / `hi` & Slip Parity):** Switching language in Settings/More/Profile updates all screen headers, tabs, status labels, buttons, voice locale (`en-IN`/`gu-IN`/`hi-IN`), and WhatsApp slips (`orderSlip.ts`) immediately with zero clipped Gujarati/Devanagari ascenders/descenders.

### Section C — Financial, Stock & Data Integrity Checks
- `[ ]` **C1 (Primary vs Secondary Separation):** Admin Home, Admin Orders, and Distributor Reports never blend Company-to-Distributor stock sales with Retail Shop sales.
- `[ ]` **C2 (Booked = Delivered + Pending Parity):** Verified `AdminHome` Retail totals match `AdminOrders` summary identically for the same IST date range (excluding declined/cancelled).
- `[ ]` **C3 (Atomic Stock & Reversals):** Partial/full delivery, warehouse dispatch, stock count, and `[Undo batch]` / `[Undo dispatch]` atomically update stock balances and require mandatory reason (>= 3 chars) on every reversal.
- `[ ]` **C4 (Historical Immutability):** Editing a distributor rate or standard price does NOT retroactively mutate historical order totals or delivered amounts.
- `[ ]` **C5 (Mixed-Fragrance / Assorted Box Allocation):** Delivering an `Assorted box` line enforces `sum(allocated fragrances) === delivering qty`, deducting exact fragrance SKUs from distributor stock and restoring them on `[Undo batch]`.
- `[ ]` **C6 (Backorder Accuracy):** When `my_stock < remaining`, delivery caps cleanly at available stock and clearly shows remaining backorder quantity.
- `[ ]` **C7 (Attendance Lock & Payroll Audit):** Salesman cannot overwrite an `Admin edit` attendance day; cancelled payouts display struck-through with reason and are excluded from paid totals.
- `[ ]` **C8 (Offline Idempotency):** Placing an order offline saves to `SecureStore` with deterministic `request_key`; auto-sync & manual `[Sync now]` create exactly ONE order on server (zero duplicates on retry).
- `[ ]` **C9 (Role & RLS Isolation):** Distributor cannot view other distributors' stock/rates/orders; Salesman cannot edit `accepted`/`delivered` orders or view other salesmen's pay.

---

## 3. Responsive, Device, Accessibility & Network Verification

| Matrix Axis | Test Scenario | Required Pass Criteria |
|---|---|---|
| **Small Android (`360×640`)** | Every tab + `BookingScreen` + `AddDistributorSheet` + `DeliverOrderSheet` + `OrderDetailSheet` | `[ ]` Zero horizontal overflow; zero truncated primary CTAs; every tap target `>= 44×44dp`; sticky footers stay above keyboard. |
| **Normal Android (`412×915`)** | Complete Admin, Salesman, Distributor journeys | `[ ]` Clean 2-column KPI pairs; crisp typography scaling up to `1.3×` system font scale without clipping. |
| **Notched / Edge-to-Edge + Keyboard** | Android API 34/35 gesture nav + camera cutout + soft keyboard open | `[ ]` `AppHeader` clears cutout; `AppSheet` clears status bar by `>= 24dp`; bottom bar & sticky footers clear gesture bar (`insets.bottom`) and never hide behind keyboard. |
| **Desktop Web (`>= 900px` / `1180×760`)** | Admin & Distributor responsive shell | `[ ]` Left `DesktopNav` rail replaces `BottomNav`; forms constrained to `<= 720px` or centered `560px` modal; dashboards expand cleanly to 2–3 column grids. |
| **Offline & Flaky 3G** | Airplane mode toggle during Salesman booking, check-in, and list refresh | `[ ]` `OfflineBanner` visible immediately; cached catalogue & shops allow full offline booking; queued draft visible on `Home` and syncs cleanly once online; mutations show plain error (never raw stack traces) and never lose typed drafts. |
| **Languages (`en` / `gu` / `hi`)** | Switch language live across all 3 roles + preview WhatsApp slip | `[ ]` Zero untranslated hardcoded English keys; Gujarati & Hindi text wraps cleanly with `+2sp` line-height; WhatsApp slip matches active language. |
| **Pagination (25/page)** | Lists with `> 25` rows (Orders, Shops, Stock Requests, Stock History, Audit) | `[ ]` Top `"Showing X of Y"` counter accurate; auto-loads next 25 at 80% scroll with deduplication; manual `[Load more]` button works if scroll stalls. |

---

## 4. Five-Environment Test Evidence Matrix (`AGENTS.md` Section D)

> **Current Status:** All implementation phases are **Not yet implemented (Code Freeze Active)** pending owner approval of this design package and the 7 schema gaps in `docs/requirements-traceability.md`. Populate exact command outputs, screenshots, and device models during implementation phases.

| Feature / Phase | TypeScript (`tsc --noEmit`) | PostgreSQL / PGlite (`npm test`) | Browser (`1180×760` + `360×640` responsive) | Android Emulator (`360×640` & `412×915` API 35) | Real Android Hardware (Notched + Field 4G/Offline) | Untested / Notes |
|---|---|---|---|---|---|---|
| **Phase 0: Shared Primitives (`AppSheet`, `AppDialog`, `MultiFilterSheet`, `CalendarRangeModal`, `ProductBrowser`, `QuantityStepper`, `OrderCard`, `OrderDetailSheet`, `EntityRow`, `i18n`)** | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Spec complete in `UI_UX_DESIGN_SYSTEM.md`; prototype verified in `docs/prototype/index.html`. |
| **Phase 1: Admin 5-Tab Suite (Home, Stock/Inward/Transfer/Count, Distributor Stock + Chandanwood Rate Editor, Orders, Team/Payroll, Manage/Shops/Distributors)** | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Gaps 1, 2, 4, 5, 6, 7 tracked in `requirements-traceability.md`. |
| **Phase 2: Salesman 5-Tab Suite (Start/Attendance, Book Order + Voice + Schemes + Negotiated Rate, Offline Queue/Sync, Shops/Quick Add/Visit, Orders/Edit, Today's Sheet, WhatsApp EN/GU/HI)** | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Requires real-device GPS, mic voice (`en-IN`/`gu-IN`/`hi-IN`), WhatsApp intent & airplane-mode sync tests. |
| **Phase 3: Distributor 4-Tab Suite (Home + Inbox, Orders Accept/Adjust/Decline, Partial Delivery + Assorted Box SKU Allocation + Backorder, Stock/History/Replenish/Receipt, Retailers, Credit/Payments, Reports)** | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Gaps 3 & 5 (`Confirm receipt`, Credit/Payments RPCs) await owner schema approval. |
| **Phase 4: Orphaned Legacy File Cleanup & Full Regression Sweep** | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Not yet implemented (Code Freeze Active) | Remove 6 unused legacy files identified in `SCREEN_INVENTORY.md` after final verification. |
