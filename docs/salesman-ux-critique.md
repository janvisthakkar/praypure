---
cursor:
  subagentId: "bc-5d77fe56-3a27-599d-9886-b0075d8462e0"
---

# PrayPure Connect — Salesman Mobile UI/UX Critique

**Reviewed surface:** Entire `mobile/App.tsx`, `mobile/app.json`, and all 48 modules in `mobile/src/` (strictly read-only audit).  
**Critique persona:** Senior mobile UI/UX critic evaluating through the eyes of a Gujarati/Hindi-speaking Indian FMCG field salesman (e.g., Ketan Bhai) operating a budget Android phone one-handed in bright outdoor sunlight, on flaky 4G, standing at a crowded kirana counter.  
**Scope note on 0.1.17 / 0.1.18 queued items:** Items already in flight (repeat order fix, standard mic icon & voice parser upgrades, numbered aligned order items, distributor share dropdown, attendance starting unselected, Today's sales card on Home, compact floating `(i)` popups, More tab as cards + Attendance calendar, day-by-day sales in Orders, 10-digit phone validation) are **not** repeated as top findings unless exposing a deeper architectural/UX flaw or unaddressed edge case.

---

## 1. Executive Verdict & Top 7 Highest-Impact UX Flaws

### Executive Verdict
PrayPure Connect has strong data-integrity instincts under the hood (idempotent `request_key` order submission, SecureStore recovery markers, IST timezone discipline, multi-lingual ASR transliteration), **but its UI behaves like an internal admin web form ported to React Native rather than a one-handed field sales tool.**

Standing at a kirana counter, a salesman is punished by four systemic problems:
1. **Slow-path blocking & volatile state:** Auto-GPS disables the "Place order" button for 12–20 seconds inside shops; catalogue/shops/beat are completely unusable offline; and switching to WhatsApp can silently wipe negotiated line prices, `DZ`/`Box` units, and the selected shop while keeping cart quantities.
2. **Broken hardware & keyboard ergonomics:** Zero `BackHandler` support means Android's system Back button exits the app from deep forms; typing `1.5` dozens in `QuantityStepper` deletes the decimal point mid-keystroke; and `SignIn` submits on Mobile Enter instead of jumping to Password.
3. **Asymmetric order flows & missed FMCG deal mechanics:** Lump-sum discounts ("Final amount") and free goods ("Make free ₹0") exist in `EditOrderScreen` but **not** in `BookingScreen`; meanwhile `EditOrderScreen` strips out quantity steppers in Review and hides voice input.
4. **Growing-list & visual-hierarchy clutter:** Several screens still dump growing lists (distributors, shops, areas) as chip walls or stacks of identical full-width yellow buttons, washing out primary vs. secondary vs. destructive actions in sunlight.

---

### Top 7 Highest-Impact UX Flaws

#### 1. [P0] Auto-GPS Actively Blocks Order Placement (12–20s) & Competes with a Second GPS Call
* **Where:** `mobile/src/BookingScreen.tsx` (`CartBar` `disabled={busy || locating || ...}` at line 855; `locationForOrder` + `readPin()` at lines 428–443), `mobile/src/VisitScreen.tsx` (lines 59–61).
* **Why it hurts in the field:** Inside tin-roofed or concrete kirana shops, GPS takes 12–20 seconds to time out. Line 773 explicitly promises *"Getting your location… the order can still be placed while this runs"*, **but line 855 disables the "Place order" button whenever `locating` is true.** Worse, tapping "Place order" or "Save visit" fires `readPin()` (`locationPin.ts`, Balanced accuracy) at the exact same moment as `captureOrderLocation()` (`orderLocation.ts`, High accuracy), causing two competing location requests on low-RAM phones.
* **Exact fix:**
  * Remove `locating` from `CartBar`'s `disabled` condition. If a fresh cached fix (`< 120s`) exists, attach it immediately; otherwise bound submit-time wait to `<= 2–3s` (or attach asynchronously via `pin_order_shop` after booking) so the salesman is never trapped waiting for satellites.
  * Unify `orderLocation.ts` and `locationPin.ts` into one shared location cache; reuse the `OrderLocation` fix for `pinOrderShop`/`pinShop` instead of calling `readPin()` concurrently.

#### 2. [P0] No Android Hardware Back Handling — Back Button / Edge Swipe Exits the App Mid-Order
* **Where:** `mobile/App.tsx`, `BookingScreen.tsx`, `EditOrderScreen.tsx`, `VisitScreen.tsx`, `NewShopScreen.tsx`, `TodayScreen.tsx`, `PayScreen.tsx`, `OnboardingScreen.tsx`, `StockScreen.tsx`.
* **Why it hurts in the field:** Every sub-screen renders a top-left `<BackButton />`, but **none** of them register `BackHandler.addEventListener('hardwareBackPress', ...)`. On modern Android (gesture edge-swipe or bottom back button), Ketan Bhai instinctively swipes back from Review expecting to tweak products or close a form—and Android immediately kicks him out to the home screen. Furthermore, inside `BookingScreen`, the top-left `<BackButton />` closes the entire booking flow (`onClose`) instead of stepping `review -> products -> shop`.
* **Exact fix:** Add a centralized `BackHandler` hook for active sub-screens/steps. Inside `BookingScreen`, back should step `review -> products -> shop` (and confirm before discarding if a shop/note was entered), only returning to Home/Tabs from the root step.

#### 3. [P0] Zero Offline Read Cache & Partial Draft Persistence Silently Wipes Shop, Prices, and Units
* **Where:** `mobile/src/useRecords.ts`, `mobile/src/useCart.ts`, `mobile/src/BookingScreen.tsx`, `mobile/App.tsx` (`customer` state), `mobile/src/VisitScreen.tsx`.
* **Why it hurts in the field:** On flaky 4G:
  * **No offline read cache:** `getCatalogue()`, `listShopsIn()`, `getBeat()`, and `getDistributors()` hit the network on every mount with zero local persistence (`SecureStore`/AsyncStorage). Zero signal = cannot open products, cannot pick a shop, cannot view beat, cannot log a visit (`recordShopNote` fails immediately with no offline queue, unlike `tracking.ts`).
  * **Half-persisted draft:** `useCart` saves `quantity` and `mix` to `SecureStore`, **but keeps `customer` (selected shop, address, note, distributor), `prices` (negotiated line rates), and `lineUnit` (`DZ` vs `Box`) only in React state.** If Ketan switches to WhatsApp to check a rate and Android kills the backgrounded app (routine on 2–4 GB RAM phones), reopening shows `"Continue order"` for `"Shop not chosen"` with **all negotiated prices and DZ/Box choices silently reset to defaults.**
  * **Scary recovery trap:** If a 15s `bookOrder` request times out on weak 4G, `BookingScreen` locks completely behind `"Previous request <UUID>"` (`BookingScreen.tsx:630`)—displaying an opaque 36-char UUID with no shop name, item count, or ₹ total.
* **Exact fix:**
  * Cache catalogue, distributors, and today's beat/shops locally (stale-while-revalidate) so order taking & browsing work inside dead-zone shops.
  * Persist the full draft envelope (`customer`, `prices`, `lineUnit`, `quantity`, `mix`, plus human-readable `shopName` & `total` for the pending recovery card) in one local store.
  * Queue failed visit notes (`VisitScreen`) locally for retry/auto-flush just like `tracking.ts`.

#### 4. [P0] Strict Project Rule Violations: Growing Lists Still Rendered as Chip Walls & Button Stacks
* **Where (every occurrence across the app):**
  1. `BookingScreen.tsx:726–736` — **"Distributor for this order"**: `distributors.records.map(...)` rendered as wrapping `styles.pick` chips (`styles.chipWrap`).
  2. `EditOrderScreen.tsx:338–345` — **"Distributor for this order"**: `distributors.records.map(...)` rendered as wrapping `styles.pick` chips (`styles.chipWrap`).
  3. `OnboardingScreen.tsx:138–142` — **"Distributor"** (reachable by salesmen via `More -> ＋ Onboard a shop`): `distributors.records.map(...)` rendered as full-width radio `<Pressable style={styles.choice}>` buttons; also `Area` (`line 131`) is a free-text `<TextInput>` instead of City/Area `<Dropdown />`s, polluting the area taxonomy.
  4. `VisitScreen.tsx:122` — **Shop picker**: `shops.records.slice(0, 12).map(...)` rendered as up to 12 full-width yellow `<Button quiet />`s, with no City/Area `<Dropdown />` filters.
  5. *(Admin/shared codebase)* `StockScreen.tsx:162–173` — `distributors.map(...)` rendered as wrapping `styles.chip` chips; `PayoutsScreen.tsx:79–81` — `matches.map(...)` (employees, up to 12) rendered as full-width yellow `<Button quiet />`s.
  6. *(Component gap)* `Dropdown.tsx` itself has **no search/filter input** inside the modal—once areas or distributors exceed 20–30 items, scrolling a plain `FlatList` one-handed becomes slow.
* **Why it hurts in the field:** As PrayPure expands distributors, cities, and areas across Gujarat, chip walls and button stacks push primary fields and submit buttons off-screen and break consistency with `HomeScreen` and `NewShopScreen` (which already use `<Dropdown />`).
* **Exact fix:** Replace all 4 salesman-facing lists (plus the 2 admin lists) with `<Dropdown />`, add an inline search input inside `Dropdown.tsx` when `options.length > 8`, and reuse `useShopFilter` (`City` + `Area` `<Dropdown />`s) in `VisitScreen` and `OnboardingScreen`.

#### 5. [P1] `QuantityStepper` Eats Decimals (`1.5 DZ`), Corrupts Quantities on Unit Switch, and Has Sub-48dp Targets
* **Where:** `mobile/src/ui.tsx` (`QuantityStepper`, lines 160–259), `mobile/src/format.ts` (`convertUnits`, lines 179–182), `mobile/src/PriceField.tsx` (line 58).
* **Why it hurts in the field:**
  * **Broken decimal typing:** In `QuantityStepper`, typing `"1."` on `decimal-pad` to enter `1.5` dozen triggers `onUnits(Math.round(Number("1.") * 12))` immediately -> `units = 12` -> `shown = 1` -> `text = "1"`. **The decimal point is deleted the instant the user types it**, making `0.5` or `1.5` DZ impossible to type normally without pasting.
  * **Destructive unit toggle:** `convertUnits(18, 'box')` computes `Math.max(1, Math.round(18 / 12))` = **2 Boxes**, silently destroying a `1.5 DZ` (18-box) entry! Also, `unitTap` (`DZ ▾`) has no `minHeight` (`paddingVertical: 6`), `unitChoice` options in the inline popup are ~26dp tall, and `PriceField` `compactInput` is `38dp` tall and `84px` wide (clipping `1250.50`).
* **Exact fix:** Keep a local string draft while the `QuantityStepper` `TextInput` is focused (syncing to numeric `units` on valid parse/blur, just like `PriceField` already does!). Never divide by 12 destructively when switching display/entry units (or offer explicit *"2 DZ (24) vs 2 Box (2)"* conversion only on whole dozens, otherwise keep 18 boxes as 18 Boxes). Separate unit toggle into a clean `44–48dp` pill and widen `PriceField` `compactInput` to `>= 96px` / `minHeight: 44`.

#### 6. [P1] Booking vs. Edit Feature Asymmetry & Missing Core FMCG Deal Mechanics
* **Where:** `mobile/src/BookingScreen.tsx` vs. `mobile/src/EditOrderScreen.tsx` vs. `mobile/src/ProductBrowser.tsx`.
* **Why it hurts in the field:**
  * **No lump-sum discount ("Final amount") or "Make free ₹0" in `BookingScreen`:** At the counter, kirana owners routinely negotiate round totals (*"₹2,050 ni jagya e ₹2,000 pakka"* / *"10 box + 1 box free"*). `EditOrderScreen` has both `"Final amount"` and `"Make free ₹0"`, **but `BookingScreen` has neither.** Salesmen must book the wrong amount first, then go to Orders -> Edit Order -> apply discount/free item, which resets the order and logs an unnecessary amendment.
  * **Same-SKU scheme impossibility:** Because the cart is keyed by `productId` (`Record<string, string>`), a salesman cannot book `10 Box Mogra @ ₹100` + `1 Box Mogra @ ₹0 (Free scheme)` on the same order.
  * **Missing steppers & voice in `EditOrderScreen`:** Conversely, `EditOrderScreen`'s `This order` review list (`lines 261–299`) renders static text for quantities (forcing the salesman to scroll back up into `ProductBrowser` to change a qty or remove an item), omits `PriceField` and `"Make free"` on Mix rows in Review, and has no `VoiceOrderButton`.
  * **Confusing `Review ↓` collapse jump:** In `BookingScreen` (`674–679`) and `EditOrderScreen` (`234–238`), tapping `Review ↓` collapses the entire `ProductBrowser` into a `"Products hidden"` bar (`collapseToken`) while simultaneously running a `250ms` `scrollTo` against a stale `orderY` measured before collapse—often overshooting or disorienting the user.
* **Exact fix:** Use a true 3-step wizard (`Shop -> Products -> Review`) or sticky bottom tabs (`Browse` / `Cart (N)`) instead of stuffing `ProductBrowser` + `Review` into one giant `ScrollView`. Bring `"Final amount"` discount and `"Free / Scheme"` (including an optional separate free-qty field per SKU) into `BookingScreen`, and bring `QuantityStepper` + Mix price controls into `EditOrderScreen`'s Review step.

#### 7. [P1] Tab Unmounting, "Orders vs. Today's Orders" Split, and Manual-Submit Shop Search
* **Where:** `mobile/App.tsx:231–302`, `mobile/src/OrdersScreen.tsx`, `mobile/src/TodayScreen.tsx`, `mobile/src/ShopsScreen.tsx`, `mobile/src/VisitScreen.tsx`.
* **Why it hurts in the field:**
  * **Unmounted tabs:** `Dashboard` conditionally mounts `{tab === 'Orders' ? <OrdersScreen /> : null}`. Switching from `Orders` -> `Products` -> `Orders` destroys scroll position, search filters, expanded cards, and triggers fresh Supabase fetches every single time.
  * **Split order screens:** The permanent bottom tab `Orders` has **no WhatsApp share** (neither per-order slip nor day sheet) and **no Visits**. Meanwhile `TodayScreen` (which has WhatsApp sharing, date navigation, open orders, and visits) is hidden inside a Home Quick Action tile—and dumps a 100-line raw `<Text selectable>` WhatsApp wall inline in the middle of the scroll (`TodayScreen.tsx` preview block).
  * **Manual search friction:** In `ShopsScreen`, `VisitScreen`, and `BookingScreen`'s `ShopStep`, typing in `"Search shop, area, or phone"` does nothing until the user taps a separate full-width `"Search"` button below it—directly contradicting live search in `ProductBrowser` and `StockScreen`.
* **Exact fix:** Keep tab screens mounted (`display: none` or navigator state) and add tab icons; merge `TodayScreen` (Day Sheet / WhatsApp Share / Visits) into the `Orders` tab as the default `"Today / Day Sheet"` view alongside `"History"`; debounce live shop search (`300ms`) so typing filters immediately without a `"Search"` button.

---

## 2. Screen-by-Screen Critique

### A. Login (`mobile/App.tsx`: `SignIn`, lines 31–72)
* **Keyboard trap & premature submit:** `onSubmitEditing={() => void submit()}` is wired onto the **Mobile number** `TextInput` (`line 63`). Tapping the keyboard Next/Done button after typing a phone number immediately fires `submit()` and shows `"Enter your mobile number and password."` instead of moving focus to Password. `KeyboardAvoidingView` sets `behavior={Platform.OS === 'ios' ? 'padding' : undefined}`, giving Android zero avoidance.
* **No password visibility toggle:** `secureTextEntry` has no Show/Hide eye button—typing a temporary 8+ char password in bright sunlight on a budget keyboard is error-prone.
* **Missing context:** No "Forgot password? Contact administrator" helper text or app version indicator (`0.1.x`) for field troubleshooting.

### B. Home & Today's Beat (`mobile/src/HomeScreen.tsx`)
* **Information overload & mixed cadence:** `HomeScreen` stacks 6–7 sections in one long scroll: Greeting, Tracking Warning Banner, `Quick actions` (4 tiles), `Today's beat` (unbounded list), `Distributor for today`, `Attendance`, and `Recent orders`. Morning rituals (`Attendance`, `Distributor for today`) sit **below** the full `Today's beat` list—on a day with 15 beat shops, Ketan must scroll past all 15 shops just to mark Attendance or change today's distributor.
* **Confusing Quick Action labels:** `"Take order"` (turns into `"Continue order"` when cart > 0), `"New shop order"`, `"Add dealer"`, and `"Today's orders"` sit side-by-side. Calling a kirana shop a **"dealer"** on Home, **"New shop"** in `ShopsScreen`, **"Onboard a shop"** in `More`, and **"Type a shop instead"** in `BookingScreen` fractures mental models.
* **Cryptic Beat actions (`BeatRow`, lines 370–401):** Each beat shop shows three unlabeled icon-only `IconButton`s (`🛒`, `↻`, `✓`) plus a tiny `22x22` `InfoIcon`. In the field, `✓` (*"Mark visited without an order"*) immediately fires `recordShopVisit` with **zero confirmation and zero reason** (`note: 'Checked'`), making accidental one-handed taps irrecoverable from Beat (you can't undo a `✓`!). Worse, `BeatRow` doesn't show last order date/amount or shop address, only `area · phone`.
* **Dead `Recent orders` cards (lines 322–336):** Recent orders on Home are static non-tappable text rows. Tapping a recent order should open it or jump to its WhatsApp slip.
* **No pull-to-refresh (`RefreshControl`)**: Returning from an order or recovering from a network drop requires closing/reopening the app or tapping unrelated screens.

### C. Log a Visit (`mobile/src/VisitScreen.tsx`)
* **Growing-list violation & blind shop buttons (line 122):** `shops.records.slice(0, 12)` renders up to **12 huge full-width yellow `<Button quiet />`s** showing ONLY `item.name` (no area, no phone, no address). If two shops share a name (*"Ambika Kirana"*), Ketan cannot tell which is which. There are **no City or Area `<Dropdown />` filters** (`useShopFilter` isn't used here), and the 12 buttons push `"Or type the shop"` and `"Note"` far down the scroll.
* **Manual search button:** Typing in the search bar does nothing until `"Search"` or keyboard submit is pressed.
* **Pre-selected reason friction:** `"Select reason"` (`VISIT_REASONS`) is a modal `<Dropdown />` *below* the multiline `Note` box (`lines 133–151`), when in practice tapping a quick reason chip (`No need today`, `Owner not available`, `Payment pending`) is 90% of the flow and the typed note is optional.
* **Unlinked free-text shops & no offline queue:** Typing a shop name in `VisitScreen` logs a text-only visit without offering to save the shop or linking future visits, and fails immediately if 4G drops inside the shop.

### D. Shops & New Shop (`mobile/src/ShopsScreen.tsx`, `mobile/src/NewShopScreen.tsx`, `mobile/src/useShopFilter.ts`)
* **`ShopsScreen`:**
  * **Header + filter bloat before the first shop:** Before seeing a single shop card, the top of the screen burns ~380dp on: Title + `+ New shop` pill, explanatory subtitle, `City` dropdown, `Area` dropdown, `Search` text input, AND a full-width yellow `Search` button. On a 5.5–6.2" Android screen, **zero shops are visible above the fold** until you scroll!
  * **`"Shops near me"` buried at the very bottom (`line 183`):** Placed *after* the entire `shops.records` list! When Ketan stands outside a shop and wants `"Shops near me"` (within 2 km), he has to scroll past 30+ area shops just to reach the button!
  * **Jargon on cards (`line 175`):** `"From sales history / new"` and `"Tap to order"` add line noise on every card; `"Same as last time"` renders as a huge full-width yellow `<Button quiet />` inside every eligible shop card, doubling card height.
* **`NewShopScreen`:**
  * **Overwhelming stacked buttons (`lines 161–167`):** `Retry location`, `Save without location`, `Save shop` (brown), `Save and take the order` (yellow), and `Cancel` (yellow) stack vertically—**5 full-width buttons in one form**, 4 of them styled identically as yellow `quiet` buttons.
  * **No duplicate detection:** Typing `"Shreeji Kirana"` doesn't warn if `"Shreeji Kirana Store"` already exists in that area/phone.
  * **Area `Other` trap (`lines 132–141`):** Selecting `"Other (type a new area)"` leaves `filter.area` blank and adds a free-text input with no normalization, creating typos/duplicates in `areas`.

### E. Booking, Product Browser, Mix, Voice, Review & Edit Order
* **`BookingScreen` (`ShopStep`, lines 922–1067):**
  * Duplicates `ShopsScreen`'s entire City/Area/Search UI, again requiring a manual `"Search"` button tap, and renders all matching shops inline *above* `"Type a shop instead"` and `"Continue to products"`. If an area has 40 shops, `"Continue to products"` is buried 2,500px down—even after you've already tapped a shop (unless you scroll up to the `"Selected shop"` box or all the way down!).Wait: when `chooseShop(item)` runs (`line 960`), `customer.retailerId` is set, which hides the shop list and shows `choiceOn` + `"Continue to products"`. Good, *except* if you want `"Type a shop instead"`, it sits at the very bottom of the 40-shop list!
* **`ProductBrowser.tsx`:**
  * **Row wrapping & density:** Each SKU row (`styles.row`) has `flexDirection: 'row', flexWrap: 'wrap'`. When `showPrice` is true (or `PriceField` shows an error, or `QuantityStepper` opens its inline `unitMenu`), the stepper wraps onto a second line inconsistently across rows, making vertical scanning jittery.
  * **Price visibility confusion:** `BookingScreen.tsx:513` uses `pricesApply(profile.role, customer.kind)` (`(role === 'distributor') === (kind === 'replenishment')`). For a salesman taking a retail order, `showPrice` is **`false`**! Let's double check `format.ts:83-85` (`return (role === 'distributor') === (kind === 'replenishment')`): for `salesman` + `retail`, `(false) === (false)` -> **`true`**! (Okay, `showPrice` IS `true` for salesman retail, and `false` for salesman replenishment—good, though notice `ProductsScreen.tsx` passes `showPrice` as default `false`, so on the **`Products` tab**, salesmen **cannot see or check catalogue prices at all**? Wait: in `ProductBrowser.tsx:141`, `amount == null || priced ? '' : ' · ₹...'` shows the catalogue unit price in the subtitle when `showPrice` is `false`—so `ProductsScreen` shows unit price in subtitle, whereas `BookingScreen` hides it from the subtitle and puts it inside `PriceField`! That means in `BookingScreen`, `PriceField` is rendered on **every single SKU row inside every expanded collection**—even rows with quantity `0`! Rendering 10 editable `PriceField` `TextInput`s inside an expanded collection makes scrolling sluggish and causes accidental keyboard popups when Ketan's thumb grazes a row!).
  * **Mix UX:** Mix shows *"Flavors are chosen when the order is packed"* on every collection, and defaults to `DZ`, whereas SKU rows default per `sellsByDozen`. There is no visual distinction (badge/border) between the `Mix` row and fragrance rows beyond the text `"Mix"`.
* **`VoiceOrderButton.tsx` & `voiceOrder.ts`:**
  * **Silent partial drops:** `VoiceOrderButton.tsx:104–114` ignores `parsed.unrecognized` completely. If Ketan speaks 3 items and 1 isn't recognized, it shows the 2 recognized items with no warning that the 3rd item was dropped.
  * **Overwrite vs. increment ambiguity:** `applyVoice` (`BookingScreen.tsx:261`) calls `setLine(change.productId, change.units)`, overwriting whatever quantity was already in the cart for that SKU if spoken across two voice clips.
  * **Mix unit override:** `voiceOrder.ts:366–370` forces Mix to `dozen` even when `"box"` is explicitly spoken (`"2 box mix 100g"`), contradicting `format.ts:137` (`canSwitchUnit` / `mixByDozen`).
  * **Missing from `EditOrderScreen`:** Voice cannot be used when amending an existing order.
* **`BookingScreen` Review & Confirmation (`lines 611–868`):**
  * **Growing-list violation (`lines 726–736`):** `"Distributor for this order"` renders `distributors.records` as wrapping chips instead of `<Dropdown />`.
  * **Auto-GPS blocks `Place order` (`line 855`)** and lacks `"Final amount"` discount and `"Make free ₹0"` scheme controls.
  * **Post-booking WhatsApp flow (`lines 618–625`):** Opens generic Android `Share.share()` instead of trying direct `whatsapp://send?phone=91...` to `slip.distributorPhone` (with `Share.share` fallback). Also **no on-screen preview** of the slip before sharing, and tapping `"Done"` clears the slip immediately—if Ketan forgot to share the Gujarati slip or needs to re-send, he can't reopen that single-shop WhatsApp slip from `OrdersScreen`!
* **`EditOrderScreen.tsx`:**
  * **Growing-list violation (`lines 338–345`):** `"Distributor for this order"` renders chips instead of `<Dropdown />`.
  * **No `QuantityStepper` in `This order` review (`lines 261–291`), no `PriceField`/`Make free` on Mix rows in review (`lines 292–298`), no `VoiceOrderButton`.**
  * **Inconsistent price-clearing behavior:** In `EditOrderScreen`, `setLinePrice` is initialized to every existing line's `unit_price`, and there is no confirmation/highlight showing which lines differ from current catalogue price.

### F. Orders, History & Day Sheet Share (`mobile/src/OrdersScreen.tsx`, `TodayScreen.tsx`, `OrderActions.tsx`, `OrderHistory.tsx`)
* **Two disconnected order screens:** `Orders` tab = paginated history (`All` / `Today` chips), no WhatsApp share, no visits, no single-order slip share. `Home -> Today's orders` = `TodayScreen` (Day Sheet, date stepper, open orders, visits, WhatsApp share).
* **No search or status filter on `OrdersScreen`:** Once Ketan has 100+ orders, finding a specific shop's order from 2 weeks ago requires tapping `"Load more"` 20 orders at a time and scanning dates.
* **Single-order expand (`openId`)** means you can't compare two orders or keep one expanded while scrolling.
* **Direct phone slip missing:** Even on `TodayScreen`, sharing sends the *entire* day/distributor sheet; there is no 1-tap **"Share this shop's slip"** button inside an individual order card (`OrdersScreen` or `TodayScreen`) when a distributor or shop owner asks for *just their* bill on WhatsApp!
* **`TodayScreen` raw text wall:** Renders the full plain-text `ordersShareText(sheet)` inside a `<Text selectable>` box mid-screen (`TodayScreen.tsx`), cluttering the scroll between Orders and Visits.
* **Cancel / Decline friction (`OrderActions.tsx`):** `OrderActions` swaps the whole action row into an inline `<TextInput>` mode without focusing it or scrolling into view; on `OrdersScreen` (inside a `<Pressable>` card!), tapping `OrderActions` or `InfoIcon` inside a `Pressable` card works via nested `Pressable`s, which can occasionally swallow/conflict on older Android WebView/RN touch responders.

### G. More, Onboarding & My Pay (`mobile/App.tsx:74–119`, `OnboardingScreen.tsx`, `PayScreen.tsx`, `ProfileScreen.tsx`)
* *(Note: More tab as cards + Attendance calendar are queued in 0.1.17/0.1.18.)*
* **`ProfileScreen.tsx` is orphaned dead code!** `ProfileScreen` exists in `mobile/src/ProfileScreen.tsx` (showing employee code, joining date, work hours, weekly holiday, allowance basis), **but is never imported or reachable anywhere in `App.tsx` or `HomeScreen.tsx`!** A salesman has nowhere to verify his work hours (`10:00–17:00`), weekly holiday, or joining date.
* **`PayScreen.tsx`:** Shows `Monthly salary`, `Daily allowance`, `Paid this month`, and a flat list of `Payments`—**but no monthly breakdown / month filter, no calculation of earned allowance vs. attended days (`Attendance` count × `daily_allowance`), and no `₹ target` vs. achieved sales** (`employees.monthly_target` is fetched in `getMyEmployee` / `roster.ts` at ₹2,00,000 for Ketan, yet never surfaced on `PayScreen` or `HomeScreen`!).
* **`OnboardingScreen.tsx`:**
  * **Growing-list violation (`lines 138–142`):** `distributors.records` rendered as full-width radio button cards instead of `<Dropdown />`.
  * **Inconsistent shop creation:** `Area` is a free-text input (`line 131`) with no `City` dropdown and no GPS shop pin (`pinShop`), unlike `NewShopScreen`! So a salesman onboarding a shop via `More -> ＋ Onboard a shop` creates a shop **without a city or GPS pin**, while `NewShopScreen` creates a shop **with** city + GPS pin!

### H. Background Tracking & Permissions (`TrackingConsent.tsx`, `useTracking.ts`, `tracking.ts`)
* **Blocking wall on first login (`App.tsx:177`):** `TrackingConsent` takes over the entire app before Ketan can even view Home or take an order.
* **Dead-end `"Allow all the time"` & OEM battery instructions (`TrackingConsent.tsx:23–28`):** Tells Xiaomi/Vivo/Oppo/Realme users to set Battery to `"No restrictions"` and allow `"Autostart"`, **without any button to open App Info/Battery settings or visual steps**. Worse, on Android 11+, `requestBackgroundPermissionsAsync()` cannot show an `"Allow all the time"` popup directly—if the salesman picks `"While using the app"` and returns, `useTracking.ts:67` marks consent `accepted`, dismisses the screen, and immediately drops a persistent warning banner on Home.
* **Unclear tracking state to the salesman:** When tracking is paused (e.g., before `work_start`, on leave, or weekly off), Home hides the banner (`if (!off && !partial) return null` at `HomeScreen.tsx:349`), leaving the salesman unsure whether tracking is working or broken.

---

## 3. Cross-Cutting Mobile UX & Design System Issues

### 1. Visual Hierarchy & Sunlight Readability
* **Low-contrast warm surfaces:** `background: '#faf5e9'`, `paper: '#fffcf6'`, `third: '#efdfc5'`, and `line: '#e4d6c1'` (`format.ts:5–16`) look subtle indoors, **but wash into a single flat off-white sheet under direct afternoon Gujarat sunlight on budget 400-nit Android LCDs.** Cards (`#fffcf6` on `#faf5e9` with `1px` `#e4d6c1` border) have almost no elevation or contrast separation.
* **Two-button monotony (`ui.tsx:22–38`):** `Button` only has `brand` (`#563b32` brown) and `quiet` (`#f5d392` gold). As a result, `"Log a visit"`, `"Cancel"`, `"Save without location"`, `"Repeat this order"`, and 12 shop search results all look like bright primary call-to-action buttons. There is **no outline/ghost button, no subtle text link button, and no destructive button style** (`Button` lacks a `danger` prop).
* **Indistinguishable disabled state:** `inactive: { opacity: 0.65 }` (`ui.tsx:239`) leaves disabled brown/gold buttons looking nearly identical to active ones in bright glare, causing repeated frustrated taps (e.g., disabled Attendance `Save` or disabled `CartBar` while GPS is running).

### 2. Typography, Density & Scannability
* **Long unformatted prose walls:** Screens like `TrackingConsent`, `EditOrderScreen` (line 228), `BookingScreen` (lines 717, 770, 842), and `NewShopScreen` (line 95) explain internal system rules in 2–4 line muted paragraphs (`fontSize: 13–14`, `color: '#695248'`). Field salesmen scan numbers, shop names, and action labels—they do not read 40-word paragraphs while standing at a counter.
* **Inconsistent card radii and padding:** `ui.tsx` `Card` uses `borderRadius: 10, padding: 12`, `HomeScreen` `card` uses `borderRadius: 10, padding: 12`, `OrdersScreen` uses `borderRadius: 10, padding: 12`, while `TodayScreen`, `ShopsScreen`, `NewShopScreen`, `OnboardingScreen`, `StockScreen` use `borderRadius: 14, padding: 14` or `16`, and `App.tsx` SignIn uses `borderRadius: 20, padding: 22`.

### 3. Touch Targets & One-Handed Thumb Zone
* **Sub-48dp targets on high-frequency controls:**
  * `QuantityStepper` (`ui.tsx:254–259`): `step` buttons `40x44`, `unitTap` (`DZ ▾`) has no `minHeight` (`paddingVertical: 6`), `unitChoice` menu items are `paddingVertical: 6` (~26dp).
  * `PriceField` `compactInput` (`PriceField.tsx:58`): `minHeight: 38`, `width: 84` (too cramped for both fingers and 4–5 digit rupee amounts).
  * `BookingScreen` `.chip` (`Repeat last order`, `Edit shop`): `minHeight: 34`.
  * `ProductBrowser` `collapseAll`: `minHeight: 36`.
  * `LocationLink` `.link`: `minHeight: 36`.
  * `InfoIcon`: `22x22` visual circle (even with `hitSlop={10}`, visually tiny).
* **Top-corner primary actions:** `ShopsScreen`'s `+ New shop` button sits in the top-right header (hardest corner to reach one-handed on a 6.5" screen), and `<BackButton />` sits top-left while Android's hardware back is ignored.

### 4. Keyboard Handling & Scroll Traps
* **Zero `KeyboardAvoidingView` on any authenticated screen** (`BookingScreen`, `EditOrderScreen`, `VisitScreen`, `NewShopScreen`, `OnboardingScreen`, `StockScreen`, `OrderActions`), and `AndroidManifest.xml` uses `android:windowSoftInputMode="adjustResize"` while bottom sticky bars (`CartBar`, `EditOrderScreen` footer, `App.tsx` tab bar) remain pinned above the keyboard, shrinking the visible scroll area to a tiny slit when editing `PriceField`, `Order note`, or `Final amount` near the bottom.
* **Unnecessary `PriceField` `TextInput`s everywhere:** Rendering editable `PriceField`s on **unselected (`qty = 0`) SKU rows** inside `ProductBrowser` increases scroll jitter and accidental keyboard opens.
* **No `returnKeyType` / `ref` focus chaining** on multi-field forms (`SignIn`, `NewShopScreen`, `OnboardingScreen`, `VisitScreen`).

### 5. Loading, Error, Empty States & Refresh
* **No `RefreshControl` (pull-to-refresh)** on any `ScrollView` in the entire app (`HomeScreen`, `ShopsScreen`, `OrdersScreen`, `TodayScreen`, `PayScreen`).
* **Missing skeleton/inline progress feedback:** Most lists show a single generic `"Loading…"` spinner text, and `HomeScreen` silently swallows errors on `getDistributors()`, `getAttendance()`, and `getMyDisplayName()` (`.catch(() => undefined)`), leaving sections blank or incomplete without telling the user if 4G dropped.
* **Developer error leaks:** Strings like `"field-day database update"`, `"schema cache"`, `"onboarding database update"`, `"order lifecycle database update"`, and `"Previous request <UUID>"` appear across 8+ files (`HomeScreen`, `VisitScreen`, `NewShopScreen`, `BookingScreen`, `PayScreen`, `OrdersScreen`, `lifecycleApi`, `OnboardingScreen`).

### 6. Offline & Poor-Network Resilience
* **Asymmetric offline support:** GPS tracking (`tracking.ts`) has an 80-point local queue + 6-day retention; cart SKU quantities (`offlineDraft.ts`) have SecureStore persistence; **everything else fails online-only:**
  * Catalogue (`getCatalogue`) — not cached; blocks booking completely offline.
  * Shops (`listShopsIn`) & Beat (`my_beat`) — not cached; blocks shop lookup offline.
  * Visits (`recordShopNote`) — no offline queue.
  * Draft `customer`, `prices`, and `lineUnit` — not persisted in SecureStore.
  * No global offline banner (`NetInfo` or failed-request indicator) telling Ketan *"You're offline — working from saved data"*.

### 7. Consistency & Navigation Architecture
* **3 competing Shop Creation flows:**
  1. `Home -> Add dealer` / `Shops -> + New shop` (`NewShopScreen`: has City, Area, Address, Distributor, GPS Pin, NO login).
  2. `More -> ＋ Onboard a shop` (`OnboardingScreen`: has Distributor radio list, free-text Area, optional Shop Login, NO City, NO GPS Pin).
  3. `BookingScreen -> Type a shop instead` (inline Name/Phone/Address, NO City, NO Area, creates unlinked/provisional shop).
* **Inconsistent Search UX:** Live as-you-type in `ProductBrowser` and `StockScreen`, vs. manual `"Search"` button required in `ShopsScreen`, `VisitScreen`, and `BookingScreen` `ShopStep`.
* **Tab state loss:** Conditional rendering in `App.tsx` destroys state on every tab switch.

### 8. Language & Terminology Clarity
* **Unused `Profile.language` preference:** `Profile.language` (`'en' | 'gu' | 'hi'`) only sets the default mic language in `VoiceOrderButton`—navigation, statuses (`Placed`, `Accepted`, `Part delivered`), labels, errors, and buttons stay 100% English.
* **Non-standard field terms:** `"Add dealer"` (for retail shops), `"Provisional"` / `"From sales history / new"`, `"Replenishment"` (`Stock order`), `"Mix · Flavors are chosen when the order is packed"`, `"Verify the previous order before booking another"`—all use back-office/engineering vocabulary rather than kirana field terms (*Shop / Party*, *Distributor*, *Scheme / Free*, *Mix box*).

---

## 4. Prioritized Improvement Roadmap

### Tier 1: Quick Wins (Low effort, immediate field relief)
1. **Unblock `"Place order"` while GPS runs:** Remove `locating` from `CartBar` `disabled` in `BookingScreen.tsx:855`, bound submit-time GPS wait to `2–3s`, and drop the redundant concurrent `readPin()` call in `BookingScreen.tsx:443` and `VisitScreen.tsx:59`.
2. **Fix `QuantityStepper` decimal input & `convertUnits` bug:** Hold a local string while `QuantityStepper` is focused so typing `"1."` -> `"1.5"` works cleanly; stop `convertUnits(18, 'box')` from dividing 18 boxes down to 2 boxes; increase `unitTap`, `unitChoice`, and `PriceField.compactInput` touch heights to `>= 44dp`.
3. **Replace all remaining growing-list chips/buttons with `<Dropdown />`:** Convert `BookingScreen.tsx:726`, `EditOrderScreen.tsx:338`, `OnboardingScreen.tsx:138`, `VisitScreen.tsx:122` (plus `StockScreen.tsx:162` & `PayoutsScreen.tsx:79`), and wire `useShopFilter` (`City` + `Area` dropdowns) into `VisitScreen` and `OnboardingScreen`.
4. **Fix `SignIn` keyboard & visibility:** Change Mobile `onSubmitEditing` to focus the Password input, add a Show/Hide password toggle, and enable Android keyboard avoidance.
5. **Add `BackHandler` support & debounced live search:** Wire Android hardware back across sub-screens/booking steps; debounce shop search (`300ms`) in `ShopsScreen`, `VisitScreen`, and `ShopStep` so the redundant `"Search"` button can be removed.
6. **Direct WhatsApp deep-link + slip fallback:** Try `whatsapp://send?phone=91...&text=...` directly when `distributorPhone` is known (falling back to `Share.share`), and hide the raw 100-line `<Text selectable>` dump on `TodayScreen` behind a `"Copy / Preview text"` toggle.
7. **Clean up Quick Action & jargon labels:** Standardize `"New shop"` everywhere (retire `"Add dealer"`), add a `ghost` / `outline` / `danger` button variant in `ui.tsx` so everything stops looking like a yellow CTA, and replace `"schema cache / database update"` messages with plain field copy.

### Tier 2: High-Impact Redesigns (Core architecture & workflow fixes)
1. **Full Offline-Ready Booking & Complete Draft Persistence:** Cache `getCatalogue()`, `getDistributors()`, `getBeat()`, and `listShopsIn()` locally; persist `customer`, `prices`, and `lineUnit` alongside `quantity` and `mix` in `SecureStore`; show human-readable shop + item count + ₹ total in pending order recovery instead of a raw UUID; add an offline queue for `VisitScreen`.
2. **True Stepper Booking & Unified Booking/Edit Capabilities:** Separate `BookingScreen` into clean `Shop -> Products -> Review` steps (instead of `ProductBrowser` + `Review` jammed in one `ScrollView`); render `PriceField` only on lines with `qty > 0` (or via tap-to-edit rate); add **"Final amount" (discount)** and **"Free / Scheme (`₹0`)"** (including separate paid + free qty for the same SKU) to `BookingScreen`; restore `QuantityStepper`, Mix price editing, and `VoiceOrderButton` in `EditOrderScreen`.
3. **Unify `Orders` Tab + `TodayScreen` (Day Sheet) & Keep Tabs Mounted:** Preserve tab state across switches, add tab icons, make `Today / Day Sheet` (with WhatsApp share + Visits) and `History` (with search + status filter) sub-tabs inside `Orders`, and add a 1-tap **"Share WhatsApp slip"** button on every individual order card.
4. **Searchable `<Dropdown />` & Single Shop-Creation Flow:** Add an inline filter search box inside `Dropdown.tsx` for long area/distributor lists; consolidate `NewShopScreen` and shop onboarding in `OnboardingScreen` into one unified flow (City + Area dropdowns + GPS pin + optional shop login + duplicate phone/name check).
5. **Sunlight High-Contrast Theme Pass & Contextual Beat Rows:** Deepen card borders (`#c7ae95` or subtle shadow/elevation), raise muted text contrast (`#543f37`), add short text labels under Beat row actions (`Order`, `Repeat`, `Visited`) with confirmation/reason on `Visited` (`✓`), and move morning setup (`Attendance` + `Today's distributor`) into a collapsible top status strip on Home once completed.

### Tier 3: Nice-to-Haves (Field delight & retention)
1. **Gujarati / Hindi UI Localization (`Profile.language`):** Translate core labels, statuses, and buttons into Gujarati and Hindi—not just the voice recognizer and WhatsApp slip.
2. **Wire `ProfileScreen` & Enrich `PayScreen`:** Link the existing orphaned `ProfileScreen` from `More`, and add month-wise breakdown + attended-day allowance estimate + `monthly_target` progress bar to `PayScreen`.
3. **Guided OEM Battery/Background Setup:** Add deep links to Android App Info / Battery Optimization settings inside `TrackingConsent` and the Home tracking banner, plus a clear `"Tracking paused (Sunday off)"` / `"Tracking active"` pill so salesmen know where they stand.
4. **Voice Ordering Polish:** Surface `parsed.unrecognized` tokens clearly (*"Could not match: lavender — tap to pick"*), support incremental `"add"` vs `"set"`, and respect spoken `"box"` on Mix orders.
