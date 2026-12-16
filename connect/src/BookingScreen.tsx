import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Alert, BackHandler, Linking, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  bookFieldOrder, bookOrder, clearPendingOrder, findOrderByRequestId, getCatalogue, getDistributors, getOrderLines, getOrderMix,
  getPendingOrder, getSession, getTodayDistributor, latestRetailOrder, listShopsIn, pinOrderShop, saveOrderNote, setPendingOrder,
  type BookOrderInput, type CatalogueItem, type OrderKind, type OrderLocation, type Profile, type ShopListItem,
} from './api';
import { accuracyLabel, AUTO_FIX_TIMEOUT_MS, captureOrderLocation, mapsUrl, MANUAL_FIX_TIMEOUT_MS, type LocationFailure } from './orderLocation';
import { chargeForLine, colour, errorMessage, lineUnitFor, mixUnitFor, mixUnitKey, money, orderDate, parseLinePrice, phoneValidationHint, pricesApply, quantityLabel, retailerTitle, unitAmount, unitStep, validateIndianPhone, type LineUnit } from './format';
import { MAX_DRAFT_LINES, saveDraft, type DraftQuantities } from './offlineDraft';
import { ProductBrowser } from './ProductBrowser';
import { PriceField } from './PriceField';
import { useRecords } from './useRecords';
import type { OrderCart } from './useCart';
import { BackButton, Button, Feedback, ListError, QuantityStepper, useKeyboardHeight } from './ui';
import { DiscardButton, confirmDiscardDraft } from './DiscardDraft';
import { orderSlipText, type OrderSlip } from './orderSlip';
import { VoiceOrderButton } from './VoiceOrderButton';
import type { VoiceChange } from './voiceOrder';
import { useShopsWithOrders } from './useShopsWithOrders';
import { Dropdown } from './Dropdown';
import { useShopFilter } from './useShopFilter';
import type { NewShopSeed } from './NewShopScreen';
import { buildRepeatPlan } from './repeatOrder';

const SUBMIT_LOCATION_WAIT_MS = 2_500;

export type CustomerDraft = {
  kind: OrderKind;
  distributorId: string;
  shopDistributorId: string;
  orderDistributorId: string;
  retailerId: string;
  newShop: boolean;
  shop: string;
  phone: string;
  address: string;
  note: string;
};

export const emptyCustomer: CustomerDraft = {
  kind: 'retail', distributorId: '', shopDistributorId: '', orderDistributorId: '', retailerId: '', newShop: false, shop: '', phone: '', address: '', note: '',
};

type Step = 'shop' | 'products' | 'review';

export function BookingScreen({
  profile, cart, customer, onCustomer, initialStep, onClose, prefillLast = false, onAddShop, savedShop,
}: {
  profile: Profile;
  cart: OrderCart;
  customer: CustomerDraft;
  onCustomer: Dispatch<SetStateAction<CustomerDraft>>;
  initialStep: Step;
  onClose: () => void;
  prefillLast?: boolean;
  onAddShop?: (seed: NewShopSeed) => void;
  savedShop?: { id: string; cityId: string; area: string } | null;
}) {
  const account = profile.user_id;
  const [step, setStep] = useState<Step>(initialStep);
  const [marker, setMarker] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lookupComplete, setLookupComplete] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [receipt, setReceipt] = useState('');
  const [repeating, setRepeating] = useState(false);
  const [noteWarning, setNoteWarning] = useState('');
  const [slip, setSlip] = useState<OrderSlip | null>(null);
  const [shareNote, setShareNote] = useState('');
  const [hasLast, setHasLast] = useState(false);
  const [pinnedCollection, setPinnedCollection] = useState('');
  const [pinToken, setPinToken] = useState(0);
  const [location, setLocation] = useState<OrderLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<{ reason: LocationFailure; message: string } | null>(null);
  const locateRun = useRef(0);
  const locatePromise = useRef<Promise<OrderLocation | null> | null>(null);
  const autoKey = useRef('');
  const declined = useRef(false);
  const autoLocate = profile.role !== 'retailer';
  const attempt = useRef<BookOrderInput | null>(null);
  const prefilled = useRef(false);
  const pendingRepeat = useRef<string | null>(null);
  const action = useRef(false);
  const chooseDistributor = profile.role === 'admin' || profile.role === 'salesman';
  const chooseRetailer = profile.role !== 'retailer' && customer.kind === 'retail';
  const supplyId = (chooseDistributor ? customer.orderDistributorId : '')
    || customer.shopDistributorId
    || (chooseDistributor ? customer.distributorId : profile.distributor_id || '');
  const scrollRef = useRef<ScrollView>(null);
  const orderY = useRef(0);
  const [collapseToken, setCollapseToken] = useState(0);
  const products = useRecords(getCatalogue);
  const loadDistributors = useCallback(() => chooseDistributor ? getDistributors() : Promise.resolve([]), [chooseDistributor]);
  const distributors = useRecords(loadDistributors);
  const replaceCart = cart.replaceCart;
  const replaceMix = cart.replaceMix;

  const recover = useCallback(async (allowClear = false) => {
    if (action.current) return;
    action.current = true;
    setChecking(true);
    setLookupComplete(false);
    setStorageError('');
    setFeedback('');
    try {
      const saved = await getPendingOrder(account);
      setMarker(saved);
      if (!saved) return;
      const order = await findOrderByRequestId(saved);
      if (order) {
        await replaceCart({});
        await replaceMix({});
        await clearPendingOrder(account, saved);
        setMarker(null);
        setReceipt(order.id);
      } else if (allowClear) {
        await clearPendingOrder(account, saved);
        setMarker(null);
      } else {
        setFeedback('The previous order is not visible yet. It may still have been received. Verify it before booking a replacement.');
        setLookupComplete(true);
      }
    } catch (error) {
      setStorageError(errorMessage(error, 'Could not verify order recovery. Try again.'));
    } finally {
      setChecking(false);
      action.current = false;
    }
  }, [account, replaceCart, replaceMix]);

  useEffect(() => {
    if (cart.ready) void recover();
  }, [cart.ready, recover]);

  useEffect(() => {
    let live = true;
    void getTodayDistributor(account).then(choice => {
      if (!live) return;
      const only = distributors.records.length === 1 ? distributors.records[0].id : '';
      const next = choice.id || only;
      if (!next) return;
      onCustomer(current => current.shopDistributorId || current.distributorId ? current : { ...current, distributorId: next });
    }, () => undefined);
    return () => { live = false; };
  }, [account, distributors.records, onCustomer]);

  function update(patch: Partial<CustomerDraft>) {
    onCustomer(current => ({ ...current, ...patch }));
  }

  function capture(timeoutMs: number): Promise<OrderLocation | null> {
    const run = ++locateRun.current;
    setLocating(true);
    setLocationError(null);
    const promise = captureOrderLocation(timeoutMs).then(result => {
      if (run !== locateRun.current) return null;
      setLocating(false);
      if (result.ok) {
        setLocation(result.location);
        return result.location;
      }
      setLocationError({ reason: result.reason, message: result.message });
      return null;
    });
    locatePromise.current = promise;
    void promise.finally(() => {
      if (locatePromise.current === promise) locatePromise.current = null;
    });
    return promise;
  }

  function recordLocation() {
    if (locating || action.current) return;
    declined.current = false;
    void capture(MANUAL_FIX_TIMEOUT_MS);
  }

  function clearLocation() {
    declined.current = true;
    locateRun.current += 1;
    locatePromise.current = null;
    setLocating(false);
    setLocation(null);
    setLocationError(null);
  }

  async function locationForOrder(): Promise<OrderLocation | null> {
    if (location) return location;
    const pending = locatePromise.current;
    if (!pending) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        pending,
        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), SUBMIT_LOCATION_WAIT_MS); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  useEffect(() => {
    locateRun.current += 1;
    locatePromise.current = null;
    declined.current = false;
    autoKey.current = '';
    setLocating(false);
    setLocation(null);
    setLocationError(null);
    onCustomer(current => current.orderDistributorId ? { ...current, orderDistributorId: '' } : current);
  }, [customer.retailerId]);

  useEffect(() => {
    if (!autoLocate || step === 'shop' || checking || receipt || marker || storageError || !cart.ready) return;
    const key = customer.retailerId || 'new';
    if (autoKey.current === key || declined.current) return;
    autoKey.current = key;
    void capture(AUTO_FIX_TIMEOUT_MS);
  }, [autoLocate, step, checking, receipt, marker, storageError, cart.ready, customer.retailerId]);

  async function openLocation() {
    if (!location) return;
    try {
      await Linking.openURL(mapsUrl(location));
    } catch {
      setLocationError({ reason: 'unavailable', message: 'Could not open Maps on this phone. The location is still saved with the order.' });
    }
  }

  function setLine(productId: string, next: number) {
    if (action.current || checking || receipt || marker) return 'invalid' as const;
    const result = cart.changeQuantity(productId, next > 0 ? String(next) : '');
    setFeedback(result === 'limit' ? 'One order can include up to 41 products, and at most 100,000 units of each.' : '');
    return result;
  }

  function setMix(collection: string, units: number) {
    if (action.current || checking || receipt || marker) return 'invalid' as const;
    const result = cart.changeMix(collection, units);
    setFeedback(result === 'limit' ? 'One order can include up to 41 lines, counting each mix as one line.' : '');
    return result;
  }

  function unitFor(id: string, collection: string) {
    return lineUnitFor(collection, cart.lineUnit[id]);
  }

  function toggleLineUnit(id: string, collection: string) {
    if (action.current || checking || receipt || marker) return;
    const result = cart.toggleUnit(id, collection);
    if (result === 'limit') setFeedback('One order can include up to 41 products, and at most 100,000 units of each.');
  }

  function applyVoice(changes: VoiceChange[]) {
    for (const change of changes) {
      const result = change.productId ? setLine(change.productId, change.units) : setMix(change.collection, change.units);
      if (result === 'limit') return;
      if (result === 'ok' && change.productId) cart.setLineUnit(change.productId, change.dozen ? 'dozen' : 'box');
      if (result === 'ok' && !change.productId) cart.setLineUnit(mixUnitKey(change.collection), 'dozen');
    }
  }

  useEffect(() => {
    if (customer.kind !== 'retail' || !customer.retailerId) {
      setHasLast(false);
      return;
    }
    let live = true;
    setHasLast(false);
    void latestRetailOrder(customer.retailerId).then(order => {
      if (live) setHasLast(Boolean(order));
    }, () => {
      if (live) setHasLast(false);
    });
    return () => { live = false; };
  }, [customer.kind, customer.retailerId]);

  async function repeatLast(retailerId = customer.retailerId, goTo: Step = 'review') {
    if (!retailerId || repeating) return;
    if (products.loading || (!products.records.length && !products.error)) {
      pendingRepeat.current = retailerId;
      setStep('products');
      setFeedback('Loading the last order…');
      return;
    }
    if (products.error) {
      setFeedback('Could not load the catalogue. Try again, then repeat the order.');
      return;
    }
    setRepeating(true);
    setFeedback('');
    try {
      const previous = await latestRetailOrder(retailerId);
      if (!previous) {
        setFeedback('This shop has no earlier retail order to repeat.');
        return;
      }
      const [lines, mixLines] = await Promise.all([
        getOrderLines(previous.id),
        getOrderMix(previous.id).catch(() => []),
      ]);
      const plan = buildRepeatPlan(lines, mixLines, products.records, MAX_DRAFT_LINES);
      if (plan.count === 0) {
        setFeedback('The last order has no products in the current catalogue.');
        return;
      }
      const apply = async () => {
        try {
          await replaceCart(plan.products);
          await replaceMix(plan.mix);
          cart.clearLineUnits();
          for (const [key, unit] of Object.entries(plan.lineUnits)) cart.setLineUnit(key, unit);
          cart.clearPrices();
          setFeedback(plan.skipped ? `${plan.skipped} previous ${plan.skipped === 1 ? 'line is' : 'lines are'} no longer available and ${plan.skipped === 1 ? 'was' : 'were'} left out.` : 'Same as last time. Change the quantities, then place the order.');
          setStep(goTo);
        } catch (error) {
          setFeedback(errorMessage(error, 'Could not save the repeated order on this phone.'));
        }
      };
      if (cart.count > 0) {
        Alert.alert('Same as last time?', 'This replaces the quantities currently in the cart.', [
          { text: 'Keep cart', style: 'cancel' },
          { text: 'Use last order', onPress: () => void apply() },
        ]);
      } else await apply();
    } catch (error) {
      setFeedback(errorMessage(error, 'Could not load the last order.'));
    } finally {
      setRepeating(false);
    }
  }

  useEffect(() => {
    const queued = pendingRepeat.current;
    const opening = prefillLast && !prefilled.current ? customer.retailerId : '';
    const retailerId = queued || opening;
    if (!retailerId || products.loading) return;
    if (products.error) {
      pendingRepeat.current = null;
      setFeedback('Could not load the catalogue. Try again, then repeat the order.');
      return;
    }
    if (!products.records.length) return;
    if (opening) prefilled.current = true;
    pendingRepeat.current = null;
    void repeatLast(retailerId, 'products');
  }, [prefillLast, customer.retailerId, products.loading, products.error, products.records.length]);

  function orderPriceProblem() {
    for (const text of Object.values(cart.priceRef.current)) {
      const parsed = parseLinePrice(text);
      if (!parsed.ok) return parsed.reason;
    }
    return '';
  }

  async function submit() {
    if (action.current || checking || receipt || storageError || (marker && !attempt.current)) return;
    let payload = attempt.current;
    const isRetry = Boolean(payload);
    if (!payload) {
      if (showPrice) {
        const problem = orderPriceProblem();
        if (problem) {
          setFeedback(problem);
          setStep('review');
          return;
        }
      }
      const available = new Set(products.records.map(item => item.id));
      const lines: BookOrderInput['lines'] = Object.entries(cart.draftRef.current).map(([product_id, value]) => {
        const row: BookOrderInput['lines'][number] = { product_id, quantity: Number(value) };
        const override = lineOverride(cart.priceRef.current[product_id]);
        if (showPrice && override != null) row.unit_price = override;
        return row;
      });
      const mix: NonNullable<BookOrderInput['mix']> = Object.entries(cart.mixRef.current).filter(([, quantity]) => quantity > 0).map(([collection_name, quantity]) => {
        const row: NonNullable<BookOrderInput['mix']>[number] = { collection_name, quantity };
        const override = lineOverride(cart.priceRef.current[`mix:${collection_name}`]);
        if (showPrice && override != null) row.unit_price = override;
        return row;
      });
      if ((!lines.length && !mix.length) || lines.some(line => !available.has(line.product_id))) {
        setFeedback('Choose products from the current catalogue and remove any unavailable cart items.');
        setStep('review');
        return;
      }
      if (profile.role !== 'retailer' && !supplyId) {
        setFeedback('Choose a distributor before placing this order. The shop can be new; the stock still has to land on a distributor.');
        setStep('review');
        return;
      }
      if (chooseRetailer && customer.newShop && !customer.shop.trim()) {
        setFeedback('Enter the shop name.');
        setStep('shop');
        return;
      }
      if (chooseRetailer && customer.newShop) {
        const phoneCheck = validateIndianPhone(customer.phone, false);
        if (!phoneCheck.ok) {
          setFeedback(phoneCheck.error);
          setStep('shop');
          return;
        }
      }
      if (chooseRetailer && !customer.newShop && !customer.retailerId) {
        setFeedback('Choose a shop, or type the shop name.');
        setStep('shop');
        return;
      }
      const normalizedPhone = chooseRetailer && customer.newShop
        ? validateIndianPhone(customer.phone, false).normalized
        : null;
      payload = {
        requestId: randomUUID(),
        distributorId: supplyId || null,
        kind: customer.kind,
        lines,
        mix,
        retailerId: chooseRetailer && !customer.newShop ? customer.retailerId || null : null,
        shop: chooseRetailer && customer.newShop ? customer.shop.trim() || null : null,
        phone: normalizedPhone,
        address: customer.kind === 'retail' ? customer.address.trim() || null : null,
        location,
      };
    }

    action.current = true;
    setBusy(true);
    setFeedback('');
    try {
      const session = await getSession();
      if (session?.user.id !== account) throw new Error('Sign in again before placing this order.');
      if (!isRetry && !payload.location && autoLocate && !declined.current && locatePromise.current) {
        const fix = await locationForOrder();
        if (fix) payload = { ...payload, location: fix };
      }
      if (!isRetry) {
        try {
          await saveDraft(account, cart.draftRef.current);
        } catch {
          throw new Error('Could not save the cart securely. Retry saving before placing this order.');
        }
      }
      await setPendingOrder(account, payload.requestId);
      setMarker(payload.requestId);
      attempt.current = payload;
      const bookedSlip = currentSlip(payload.location ?? null);
      try {
        if ((await getSession())?.user.id !== account) throw new Error('Sign in again before placing this order.');
        const id = payload.mix?.length ? await bookFieldOrder(payload) : await bookOrder(payload);
        let noteError = '';
        if (customer.note.trim()) {
          try {
            await saveOrderNote(id, customer.note.trim());
          } catch (error) {
            const text = errorMessage(error, 'The note was not saved.');
            noteError = /save_order_note|schema cache|Could not find the function/i.test(text)
              ? 'The order is booked. The note needs the field-day database update before it can be stored.'
              : `The order is booked. ${text}`;
          }
        }
        setNoteWarning(noteError);
        onCustomer(current => ({ ...emptyCustomer, distributorId: current.distributorId }));
        setSlip(bookedSlip);
        setReceipt(id);
        clearLocation();
        if (payload.location) {
          void pinOrderShop(id, { latitude: payload.location.lat, longitude: payload.location.lng }).catch(() => undefined);
        }
        attempt.current = null;
        await replaceCart({});
        await replaceMix({});
        cart.clearPrices();
        cart.clearLineUnits();
        await clearPendingOrder(account, payload.requestId);
        setMarker(null);
      } catch (error) {
        const rejected = !isRetry && typeof error === 'object' && error !== null &&
          'status' in error && error.status === 400 && 'code' in error &&
          typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code);
        if (rejected) {
          attempt.current = null;
          await clearPendingOrder(account, payload.requestId);
          setMarker(null);
          setFeedback(errorMessage(error, 'The order was rejected. Check your selections.'));
        } else {
          setFeedback(attempt.current
            ? 'Order status is uncertain. Retry this submission before booking another order.'
            : 'The recovery reference could not be cleared. Check the order before booking another.');
        }
      }
    } catch (error) {
      setFeedback(errorMessage(error, 'Could not safely submit this order.'));
    } finally {
      setBusy(false);
      action.current = false;
    }
  }

  const locked = checking || busy || Boolean(storageError || marker || receipt || cart.loadError);
  const hasDraft = cart.count > 0 || Boolean(customer.retailerId || customer.shop.trim() || customer.note.trim());

  function discardDraft() {
    confirmDiscardDraft(() => {
      void (async () => {
        try {
          await cart.discard();
          onCustomer(current => ({ ...emptyCustomer, distributorId: current.distributorId }));
          clearLocation();
          onClose();
        } catch (error) {
          setFeedback(errorMessage(error, 'Could not discard the draft. Try again.'));
        }
      })();
    });
  }
  const showPrice = pricesApply(profile.role, customer.kind);
  const shopName = customer.kind === 'replenishment'
    ? 'Distributor stock order'
    : customer.shop.trim() || (customer.retailerId ? 'Selected shop' : 'Shop not chosen');
  const lines = products.records.filter(item => Number(cart.quantity[item.id]) > 0);
  const unavailable = products.loading || products.error ? [] : Object.keys(cart.quantity).filter(id => !products.records.some(item => item.id === id));
  const priceProblem = showPrice ? orderPriceProblem() : '';
  const chargeOf = (catalog: number | null, key: string) => {
    const charge = chargeForLine(catalog, cart.prices[key]);
    return charge.ok ? charge.price : null;
  };
  const mixEstimate = Object.entries(cart.mix).reduce((sum, [name, units]) => {
    const sample = products.records.find(item => item.collection_name === name);
    return sum + (chargeOf(unitAmount(sample?.unit_price), `mix:${name}`) ?? 0) * units;
  }, 0);
  const estimate = showPrice && !priceProblem
    ? lines.reduce((sum, item) => sum + (chargeOf(unitAmount(item.unit_price), item.id) ?? 0) * Number(cart.quantity[item.id]), 0) + mixEstimate
    : null;

  function currentSlip(booked: OrderLocation | null): OrderSlip {
    const distributor = distributors.records.find(item => item.id === supplyId);
    const sku = Object.entries(cart.draftRef.current).flatMap(([id, qty]) => {
      const product = products.records.find(item => item.id === id);
      const quantity = Number(qty);
      if (!product || quantity < 1) return [];
      const price = chargeForLine(unitAmount(product.unit_price), cart.priceRef.current[id]);
      const each = price.ok ? price.price : 0;
      return [{
        label: product.fragrance ? `${product.collection_name} · ${product.fragrance}` : product.collection_name,
        quantity,
        dozen: lineUnitFor(product.collection_name || '', cart.lineUnit[id]) === 'dozen',
        unitPrice: each,
        amount: each * quantity,
      }];
    });
    const mixLines = Object.entries(cart.mixRef.current).filter(([, quantity]) => quantity > 0).map(([name, quantity]) => {
      const sample = products.records.find(item => item.collection_name === name);
      const price = chargeForLine(unitAmount(sample?.unit_price), cart.priceRef.current[`mix:${name}`]);
      const each = price.ok ? price.price : 0;
      return { label: `Mix ${name}`, quantity, dozen: mixUnitFor(cart.lineUnit[mixUnitKey(name)]) === 'dozen', unitPrice: each, amount: each * quantity };
    });
    const slipLines = [...mixLines, ...sku];
    return {
      shop: shopName,
      distributor: distributor ? (distributor.business_name || distributor.name) : '',
      distributorPhone: distributor?.phone?.trim() || '',
      lines: slipLines,
      total: slipLines.reduce((sum, line) => sum + line.amount, 0),
      location: booked ? { lat: booked.lat, lng: booked.lng } : null,
    };
  }

  async function shareSlip(language: 'en' | 'gu') {
    if (!slip) return;
    try {
      const outcome = await Share.share({ message: orderSlipText(slip, language), title: 'PrayPure order' });
      if (outcome.action === Share.dismissedAction) return;
      setShareNote('Choose WhatsApp and the distributor chat. Nothing is sent until you tap Send.');
    } catch (error) {
      setShareNote(errorMessage(error, 'Could not open the share sheet.'));
    }
  }

  function continueFromShop() {
    if (!chooseRetailer) {
      setFeedback('');
      setStep('products');
      return;
    }
    if (customer.newShop) {
      if (!customer.shop.trim()) {
        setFeedback('Enter the shop name, or choose a shop from the list.');
        return;
      }
      const phoneCheck = validateIndianPhone(customer.phone, false);
      if (!phoneCheck.ok) {
        setFeedback(phoneCheck.error);
        return;
      }
      setFeedback('');
      setStep('products');
      return;
    }
    if (!customer.retailerId) {
      setFeedback('Choose a shop, or type the shop name.');
      return;
    }
    setFeedback('');
    setStep('products');
  }

  const stepBack = useCallback(() => {
    if (busy) return true;
    if (receipt || locked) {
      onClose();
      return true;
    }
    if (step === 'review') {
      setStep('products');
      return true;
    }
    if (step === 'products' && profile.role !== 'retailer') {
      setStep('shop');
      return true;
    }
    onClose();
    return true;
  }, [busy, locked, onClose, profile.role, receipt, step]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', stepBack);
    return () => sub.remove();
  }, [stepBack]);

  const kbHeight = useKeyboardHeight();
  return (
    <View style={styles.fill}>
      <View style={styles.top}>
        <BackButton disabled={busy} onPress={stepBack} />
        <Text accessibilityRole="header" style={styles.title}>
          {receipt ? 'Order booked' : step === 'shop' ? 'Choose shop' : 'Order'}
        </Text>
        <View style={styles.topSpacer} />
        {hasDraft && !receipt ? <DiscardButton disabled={locked} onPress={discardDraft} /> : null}
      </View>
      {checking ? <Feedback text="Checking the previous order…" busy /> : null}
      {cart.loadError ? <ListError error={cart.loadError} onRetry={cart.reload} /> : null}
      <ListError error={storageError} onRetry={() => void recover()} />
      {receipt ? (
        <View style={styles.pad}>
          <Feedback text={`Order ${receipt} was booked.`} />
          {noteWarning ? <Feedback text={noteWarning} error /> : null}
          {slip?.location ? <Feedback text="Delivery location was saved with this order. The WhatsApp slip includes a Maps link." /> : null}
          {slip && !slip.location && profile.role !== 'retailer' ? <Text style={styles.meta}>No delivery location was recorded for this order (GPS off, not allowed, or no fix). The order was booked normally.</Text> : null}
          {slip ? (
            <>
              <Button label="WhatsApp slip · English" onPress={() => void shareSlip('en')} />
              <Button label="WhatsApp slip · ગુજરાતી" onPress={() => void shareSlip('gu')} quiet />
              <Text style={styles.meta}>Opens the share sheet for this order. Pick WhatsApp, then the distributor. Nothing is sent until you tap Send.</Text>
            </>
          ) : null}
          {shareNote ? <Feedback text={shareNote} /> : null}
          <Button label="Done" onPress={onClose} />
        </View>
      ) : null}
      {marker && !attempt.current && !checking && !receipt ? (
        <View style={styles.pad}>
          <Text selectable style={styles.meta}>Previous request {marker}</Text>
          {!storageError ? <Button label="Check order status" onPress={() => void recover()} quiet /> : null}
          {lookupComplete ? <Button label="Resolve previous request" onPress={() => Alert.alert(
            'Verify the previous order',
            'A missing order can still have been received. Check the order history or ask an administrator before clearing this request. Starting over could create a duplicate.',
            [{ text: 'Keep request', style: 'cancel' }, { text: 'Clear request', style: 'destructive', onPress: () => void recover(true) }],
          )} quiet /> : null}
        </View>
      ) : null}
      {!locked && step === 'shop' ? (
        <ShopStep
          customer={customer}
          onChange={update}
          onContinue={continueFromShop}
          onSameAsLast={item => {
            update({
              retailerId: item.id,
              newShop: false,
              shop: item.name ?? '',
              phone: item.phone ?? '',
              address: item.address || customer.address,
              shopDistributorId: item.distributor_id ?? '',
              distributorId: item.distributor_id || customer.distributorId,
            });
            void repeatLast(item.id, 'products');
          }}
          onAddShop={onAddShop}
          profile={profile}
          savedShop={savedShop}
        />
      ) : null}
      {!locked && (step === 'products' || step === 'review') ? (
        <View style={styles.fill}>
          <ScrollView ref={scrollRef} contentContainerStyle={[styles.orderScroll, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 24 }]} keyboardShouldPersistTaps="handled">
            <Text style={styles.name}>{shopName}</Text>
            {hasLast ? (
              <Pressable accessibilityRole="button" disabled={repeating || products.loading} onPress={() => void repeatLast(customer.retailerId, 'products')} style={styles.chip}>
                <Text style={styles.chipText}>{repeating ? 'Loading last order…' : 'Repeat last order'}</Text>
              </Pressable>
            ) : null}
            <VoiceOrderButton language={profile.language} onApply={applyVoice} onOpenCollection={name => { setPinnedCollection(name); setPinToken(value => value + 1); }} products={products.records} />
            {cart.count > 0 ? (
              <Pressable
                accessibilityLabel="Review the selected items"
                accessibilityRole="button"
                onPress={() => {
                  setCollapseToken(value => value + 1);
                  setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, orderY.current - 8), animated: true }), 250);
                }}
                style={styles.summary}
              >
                <Text style={styles.summaryText}>
                  Selected: {cart.count} {cart.count === 1 ? 'line' : 'lines'} · {cart.units} units{estimate == null ? '' : ` · ${money.format(estimate)}`}
                </Text>
                <Text style={styles.summaryAction}>Review ↓</Text>
              </Pressable>
            ) : null}
            <ProductBrowser
              collapseToken={collapseToken}
              embedded
              onPrice={(key, text) => cart.setLinePrice(key, text)}
              prices={cart.prices}
              showPrice={showPrice}
              error={products.error}
              lineUnits={cart.lineUnit}
              loading={products.loading}
              mix={cart.mix}
              onMix={setMix}
              onQuantity={setLine}
              onRetry={() => void products.reload()}
              onToggleUnit={id => {
                if (id.startsWith('mix:')) { toggleLineUnit(id, id.slice(4)); return; }
                const product = products.records.find(item => item.id === id);
                if (product) toggleLineUnit(id, product.collection_name || '');
              }}
              pinToken={pinToken}
              pinnedCollection={pinnedCollection}
              products={products.records}
              quantity={cart.quantity}
            />
            {cart.count > 0 ? (
              <>
                <Text onLayout={event => { orderY.current = event.nativeEvent.layout.y; }} style={styles.section}>This order</Text>
                {chooseDistributor ? (
                  <>
                    <Text style={styles.section}>Distributor for this order</Text>
                    <Text style={styles.meta}>
                      {customer.shopDistributorId
                        ? 'Starts as this shop’s usual distributor. Tap another to send only this order to them.'
                        : customer.retailerId
                          ? 'This shop is not linked yet. Choose who receives the stock before you place the order.'
                          : 'Choose who receives the stock. The shop did not need a distributor first.'}
                    </Text>
                    <ListError error={distributors.error} onRetry={() => void distributors.reload()} />
                    {!distributors.loading && !distributors.error && distributors.records.length === 0 ? <Feedback text="No distributor is available for this login." error /> : null}
                    <Dropdown
                      label="Distributor"
                      onChange={value => update({ orderDistributorId: value })}
                      options={distributors.records.map(item => {
                        const base = item.business_name || item.name;
                        const tag = item.id === customer.shopDistributorId ? ' (shop’s usual)' : item.id === customer.distributorId ? ' (today)' : '';
                        return { value: item.id, label: `${base}${tag}` };
                      })}
                      placeholder="Select a distributor"
                      value={supplyId}
                    />
                  </>
                ) : null}
                {profile.role === 'distributor' ? <Text style={styles.meta}>This order is booked to your distributor account.</Text> : null}
                {customer.phone ? <Text style={styles.meta}>{customer.phone}</Text> : null}
                {customer.kind === 'retail' ? (
                  <TextInput
                    accessibilityLabel="Delivery address"
                    maxLength={500}
                    onChangeText={address => update({ address })}
                    placeholder="Delivery address (optional)"
                    placeholderTextColor={colour.muted}
                    style={styles.input}
                    value={customer.address}
                  />
                ) : null}
                <View style={styles.locationBox}>
                  <Text style={styles.name}>Delivery location (optional)</Text>
                  {location ? (
                    <>
                      <Feedback text={`Location recorded · ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}${location.accuracy_m != null ? ` · ${accuracyLabel(location.accuracy_m)}` : ''} · ${orderDate.format(new Date(location.at))}`} />
                      {location.accuracy_m != null && location.accuracy_m > 100 ? (
                        <Text style={styles.meta}>The GPS fix is rough. Step outside or record again for a closer spot.</Text>
                      ) : null}
                      <View style={styles.locationActions}>
                        <Button label="Open in Maps" onPress={() => void openLocation()} quiet />
                        <Button label="Record again" onPress={() => void recordLocation()} disabled={locating} quiet />
                        <Button label="Clear location" onPress={clearLocation} quiet />
                      </View>
                    </>
                  ) : (
                    <>
                      <Text style={styles.meta}>
                        {autoLocate
                          ? 'Your current location is saved with this order automatically, so the distributor and delivery partner can find the exact spot.'
                          : 'Saves where you are standing with this order, so the distributor and delivery partner can find the exact spot.'}
                      </Text>
                      {locating ? <Feedback text="Getting your location… the order can still be placed while this runs." busy /> : null}
                      {locationError ? <Feedback text={locationError.message} error /> : null}
                      {locationError ? <Text style={styles.meta}>This does not stop the order. It will be booked without a location unless you record one.</Text> : null}
                      {!locating && !locationError && declined.current ? <Text style={styles.meta}>Location cleared. The order will be booked without one.</Text> : null}
                      <Button
                        label={locating ? 'Getting location…' : locationError ? 'Try again' : 'Record current location'}
                        onPress={() => void recordLocation()}
                        disabled={locating}
                      />
                      {locationError && locationError.reason === 'blocked' ? (
                        <Button label="Open phone settings" onPress={() => void Linking.openSettings().catch(() => undefined)} quiet />
                      ) : null}
                    </>
                  )}
                </View>
                <TextInput
                  accessibilityLabel="Order note"
                  maxLength={280}
                  onChangeText={note => update({ note })}
                  placeholder="Note for this order (optional)"
                  placeholderTextColor={colour.muted}
                  style={styles.input}
                  value={customer.note}
                />
                {Object.entries(cart.mix).filter(([, units]) => units > 0).map(([name, units], index) => {
                  const sample = products.records.find(item => item.collection_name === name);
                  const mixUnit = mixUnitFor(cart.lineUnit[mixUnitKey(name)]);
                  return (
                    <View key={name} style={styles.reviewRow}>
                      <View style={styles.itemNum}><Text style={styles.itemNumText}>{index + 1}</Text></View>
                      <View style={styles.fill}>
                        <Text style={styles.name}>Mix · {name}</Text>
                        <Text style={styles.meta}>{quantityLabel(units, mixUnit === 'dozen')}. Flavors are chosen at packing.</Text>
                        {showPrice ? (
                          <PriceField
                            catalog={unitAmount(sample?.unit_price)}
                            label={`Mix ${name}`}
                            onChange={text => cart.setLinePrice(`mix:${name}`, text)}
                            value={cart.prices[`mix:${name}`]}
                          />
                        ) : null}
                      </View>
                      <QuantityStepper label={`Mix ${name}`} onToggleUnit={() => toggleLineUnit(mixUnitKey(name), name)} onUnits={next => setMix(name, next)} step={unitStep(mixUnit)} unit={mixUnit} units={units} />
                    </View>
                  );
                })}
                {lines.map((item, index) => (
                  <ReviewLine
                    index={Object.values(cart.mix).filter(units => units > 0).length + index + 1}
                    item={item}
                    key={item.id}
                    onChange={next => setLine(item.id, next)}
                    onPrice={text => cart.setLinePrice(item.id, text)}
                    onToggleUnit={() => toggleLineUnit(item.id, item.collection_name || '')}
                    priceText={cart.prices[item.id]}
                    quantity={Number(cart.quantity[item.id])}
                    showPrice={showPrice}
                    unit={unitFor(item.id, item.collection_name || '')}
                  />
                ))}
                {unavailable.length > 0 ? (
                  <>
                    <Feedback text={`${unavailable.length} saved ${unavailable.length === 1 ? 'product is' : 'products are'} no longer in the catalogue.`} error />
                    <Button label="Remove unavailable products" onPress={() => {
                      const next = { ...cart.draftRef.current };
                      for (const id of unavailable) delete next[id];
                      void replaceCart(next);
                    }} quiet />
                  </>
                ) : null}
                <Text style={styles.meta}>{cart.count} lines · {cart.units} units{estimate == null ? '' : ` · ${money.format(estimate)}`}</Text>
                <Text style={styles.meta}>{showPrice ? 'Catalogue price is shown on each line. A change applies to this order only. Clear a price to use the catalogue price again.' : 'The server calculates the order price. The catalogue price on this account is for a different order type.'}</Text>
                {cart.draftState === 'error' ? <Feedback text="The latest quantities could not be saved on this phone." error /> : null}
                {chooseRetailer || chooseDistributor ? (
                  <Pressable accessibilityRole="button" onPress={() => setStep('shop')} style={styles.chip}>
                    <Text style={styles.chipText}>Edit shop</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
          </ScrollView>
          {locating && !busy ? (
            <View style={styles.orderNote}>
              <Text style={styles.meta}>Finding GPS in background — you can place the order now.</Text>
            </View>
          ) : null}
          {feedback || priceProblem ? <View style={styles.orderNote}><Feedback text={feedback || priceProblem} error /></View> : null}
          {cart.count > 0 ? (
            <CartBar
              count={cart.count}
              disabled={busy || products.loading || Boolean(products.error) || unavailable.length > 0 || Boolean(priceProblem) || (profile.role !== 'retailer' && !supplyId)}
              estimate={estimate}
              label={busy ? 'Submitting…' : 'Place order'}
              onPress={() => void submit()}
              units={cart.units}
            />
          ) : null}
        </View>
      ) : null}
      {attempt.current && !receipt ? (
        <View style={styles.pad}>
          <Button label={busy ? 'Submitting…' : 'Retry order submission'} disabled={busy} onPress={() => void submit()} />
        </View>
      ) : null}
      {feedback && (locked || step === 'shop') ? <View style={styles.pad}><Feedback text={feedback} error /></View> : null}
    </View>
  );
}

function lineOverride(text: string | undefined) {
  const parsed = parseLinePrice(text ?? '');
  return parsed.ok ? parsed.price : null;
}

function ReviewLine({ index, item, quantity, showPrice, onChange, onPrice, priceText, unit, onToggleUnit }: {
  index: number;
  item: CatalogueItem;
  quantity: number;
  showPrice: boolean;
  priceText?: string;
  unit: LineUnit;
  onChange: (next: number) => void;
  onPrice: (text: string) => void;
  onToggleUnit?: () => void;
}) {
  const amount = unitAmount(item.unit_price);
  const dozen = unit === 'dozen';
  const charge = chargeForLine(amount, priceText);
  const each = charge.ok ? charge.price : amount;
  return (
    <View style={styles.reviewRow}>
      <View style={styles.itemNum}><Text style={styles.itemNumText}>{index}</Text></View>
      <View style={styles.fill}>
        <Text style={styles.name}>{item.fragrance}</Text>
        <Text style={styles.meta}>{item.collection_name} · {item.sku}</Text>
        <Text style={styles.meta}>{quantityLabel(quantity, dozen)}{showPrice && each != null ? ` · ${each === 0 ? 'Free (₹0)' : `${money.format(each)} each = ${money.format(each * quantity)}`}` : ''}</Text>
        {showPrice ? <PriceField catalog={amount} label={item.fragrance} onChange={onPrice} value={priceText} /> : null}
      </View>
      <QuantityStepper label={item.fragrance} onToggleUnit={onToggleUnit} onUnits={onChange} step={unitStep(unit)} unit={dozen ? 'dozen' : 'box'} units={quantity} />
    </View>
  );
}

function CartBar({ count, units, estimate, label, onPress, disabled = false }: {
  count: number;
  units: number;
  estimate: number | null;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.bar, disabled && styles.barOff]}>
      <Text style={styles.barText}>{count} lines · {units} units{estimate == null ? '' : ` · ${money.format(estimate)}`}</Text>
      <Text style={styles.barAction}>{label}</Text>
    </Pressable>
  );
}

function ShopStep({ profile, customer, onChange, onContinue, onSameAsLast, onAddShop, savedShop }: {
  profile: Profile;
  customer: CustomerDraft;
  onChange: (patch: Partial<CustomerDraft>) => void;
  onContinue: () => void;
  onSameAsLast: (item: ShopListItem) => void;
  onAddShop?: (seed: NewShopSeed) => void;
  savedShop?: { id: string; cityId: string; area: string } | null;
}) {
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const filter = useShopFilter(profile.user_id);
  const { ready, cityId, area, apply } = filter;
  const canSwitchKind = profile.role === 'admin' || profile.role === 'distributor';
  const retail = customer.kind === 'retail' && profile.role !== 'retailer';
  const loadShops = useCallback(
    () => retail && ready ? listShopsIn(submitted, cityId || null, area) : Promise.resolve([] as ShopListItem[]),
    [area, cityId, ready, retail, submitted],
  );
  const shops = useRecords(loadShops);
  const orderedShops = useShopsWithOrders(shops.records.map(item => item.id));

  const savedId = savedShop?.id;
  useEffect(() => {
    if (!ready || !savedShop) return;
    apply(savedShop.cityId || cityId, savedShop.area);
    setSubmitted('');
    setQuery('');
    // Only react to a newly saved shop, not to later filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, savedId]);

  function addShop() {
    const typed = (submitted || query).trim();
    const looksLikeName = typed !== '' && !/^[\d\s+()-]+$/.test(typed);
    onAddShop?.({ name: looksLikeName ? typed : undefined, cityId, area });
  }

  function chooseShop(item: ShopListItem) {
    onChange({
      retailerId: item.id,
      newShop: false,
      shop: item.name ?? '',
      phone: item.phone ?? '',
      address: item.address || customer.address,
      shopDistributorId: item.distributor_id ?? '',
      distributorId: item.distributor_id || customer.distributorId,
    });
  }

  const kbHeight = useKeyboardHeight();
  return (
    <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 28 }]} keyboardShouldPersistTaps="handled">
      {canSwitchKind ? (
        <View style={styles.segment}>
          {(['retail', 'replenishment'] as const).map(kind => (
            <Pressable key={kind} accessibilityRole="button" accessibilityState={{ selected: customer.kind === kind }} onPress={() => onChange({ kind, retailerId: '', newShop: false, shopDistributorId: '' })} style={[styles.segmentItem, customer.kind === kind && styles.segmentOn]}>
              <Text style={[styles.segmentText, customer.kind === kind && styles.segmentTextOn]}>{kind === 'retail' ? 'Shop order' : 'Stock order'}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {retail ? (
        <>
          <Text style={styles.section}>Shop</Text>
          <Text style={styles.meta}>Choose a shop, or type the name. The distributor is chosen when you review the order.</Text>
          {customer.retailerId && !customer.newShop ? (
            <View style={styles.choiceOn}>
              <Text style={styles.name}>{customer.shop.trim() || 'Selected shop'}</Text>
              {customer.phone ? <Text style={styles.meta}>{customer.phone}</Text> : null}
              {!customer.shopDistributorId ? <Text style={styles.meta}>Not under a distributor yet.</Text> : null}
              <Button label="Change shop" onPress={() => onChange({ retailerId: '', newShop: false, shop: '', phone: '', shopDistributorId: '' })} quiet />
            </View>
          ) : (
            <>
              {filter.cities.length > 0 ? (
                <Dropdown
                  label="City"
                  onChange={value => filter.chooseCity(value)}
                  options={filter.cities.map(city => ({ value: city.id, label: city.name }))}
                  placeholder="Choose a city"
                  value={cityId}
                />
              ) : null}
              <Dropdown
                label="Area"
                clearLabel="All areas"
                disabled={!ready}
                hint={filter.error || undefined}
                onChange={value => filter.chooseArea(value)}
                options={filter.areaOptions}
                placeholder="All areas"
                value={filter.area}
              />
              <View style={styles.searchRow}>
                <TextInput
                  accessibilityLabel="Search shops"
                  autoCapitalize="words"
                  onChangeText={setQuery}
                  onSubmitEditing={() => setSubmitted(query.trim())}
                  placeholder="Shop, area, or phone"
                  placeholderTextColor={colour.muted}
                  style={[styles.input, styles.searchInput]}
                  value={query}
                />
                {onAddShop ? (
                  <Pressable
                    accessibilityLabel="Add a new shop"
                    accessibilityRole="button"
                    hitSlop={6}
                    onPress={addShop}
                    style={({ pressed }) => [styles.plus, pressed && styles.plusPressed]}
                  >
                    <Text style={styles.plusMark}>＋</Text>
                    <Text style={styles.plusText}>New shop</Text>
                  </Pressable>
                ) : null}
              </View>
              <Button label="Search" onPress={() => setSubmitted(query.trim())} quiet />
              <ListError error={shops.error} onRetry={() => void shops.reload()} />
              {shops.loading || !ready ? <Feedback text="Loading shops…" busy /> : null}
              {!shops.loading && ready && shops.records.length === 0 && onAddShop ? <Feedback text="No shops match. Add the shop, or change the city or area." /> : null}
              {shops.records.map(item => (
                <View key={item.id} style={styles.choice}>
                  <Pressable accessibilityRole="button" onPress={() => chooseShop(item)}>
                    <Text style={styles.name}>{retailerTitle(item)}</Text>
                    <Text style={styles.meta}>{[item.phone, item.distributor_name || 'Not under a distributor yet'].filter(Boolean).join(' · ')}</Text>
                  </Pressable>
                  {orderedShops.has(item.id) ? <Button label="Same as last time" onPress={() => onSameAsLast(item)} quiet /> : null}
                </View>
              ))}
              <Button label={customer.newShop ? 'Typing a new shop' : 'Type a shop instead'} onPress={() => onChange({ newShop: true, retailerId: '', shopDistributorId: '', shop: '', phone: '' })} quiet />
              {customer.newShop ? (
                <>
                  <TextInput accessibilityLabel="Shop name" maxLength={160} onChangeText={shop => onChange({ shop, newShop: true, retailerId: '', shopDistributorId: '' })} placeholder="Shop name" placeholderTextColor={colour.muted} style={styles.input} value={customer.shop} />
                  <TextInput accessibilityLabel="Phone" keyboardType="phone-pad" maxLength={20} onChangeText={phone => onChange({ phone })} placeholder="10-digit phone (optional)" placeholderTextColor={colour.muted} style={styles.input} value={customer.phone} />
                  {phoneValidationHint(customer.phone) ? <Text style={styles.phoneErr}>{phoneValidationHint(customer.phone)}</Text> : null}
                  <TextInput accessibilityLabel="Address" maxLength={500} onChangeText={address => onChange({ address })} placeholder="Address (optional)" placeholderTextColor={colour.muted} style={styles.input} value={customer.address} />
                </>
              ) : null}
            </>
          )}
        </>
      ) : null}
      <Button label="Continue to products" onPress={onContinue} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colour.background },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1 },
  plus: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 24, backgroundColor: colour.brand, paddingHorizontal: 14 },
  plusPressed: { opacity: 0.8 },
  plusMark: { color: colour.white, fontSize: 20, fontWeight: '800' },
  plusText: { color: colour.white, fontSize: 14, fontWeight: '800' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4 },
  title: { color: colour.ink, fontSize: 22, fontWeight: '800', flexShrink: 1 },
  topSpacer: { flex: 1 },
  pad: { padding: 16, gap: 10 },
  orderScroll: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 20, gap: 8 },
  orderNote: { paddingHorizontal: 12, paddingBottom: 4 },
  locationBox: { gap: 8, backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 12, borderWidth: 1, padding: 12 },
  locationActions: { gap: 6 },
  chip: { alignSelf: 'flex-start', minHeight: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: colour.accent, alignItems: 'center', justifyContent: 'center' },
  chipText: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  section: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  name: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  meta: { color: colour.muted, fontSize: 13 },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  choice: { minHeight: 48, justifyContent: 'center', backgroundColor: colour.paper, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  choiceOn: { borderColor: colour.brand, backgroundColor: colour.accent, borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  segment: { flexDirection: 'row', backgroundColor: colour.third, borderRadius: 12, padding: 4, gap: 4 },
  segmentItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  segmentOn: { backgroundColor: colour.brand },
  segmentText: { color: colour.ink, fontWeight: '700' },
  segmentTextOn: { color: colour.white },
  reviewRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 12, borderWidth: 1, padding: 10 },
  itemNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: colour.third, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  itemNumText: { color: colour.ink, fontSize: 12, fontWeight: '800' },
  qty: { minWidth: 28, textAlign: 'center', color: colour.ink, fontWeight: '800', fontSize: 16 },
  mini: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: colour.accent, borderRadius: 10 },
  miniText: { color: colour.ink, fontSize: 20, fontWeight: '700' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: 12, minHeight: 56, backgroundColor: colour.brand, borderRadius: 14, paddingHorizontal: 16 },
  barText: { color: colour.white, fontWeight: '700', flexShrink: 1 },
  barAction: { color: colour.accent, fontWeight: '800' },
  barOff: { opacity: 0.55 },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 44, backgroundColor: colour.accent, borderRadius: 12, paddingHorizontal: 12 },
  summaryText: { color: colour.ink, fontWeight: '700', flexShrink: 1 },
  summaryAction: { color: colour.brand, fontWeight: '800' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pick: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  pickOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  pickText: { color: colour.ink, fontWeight: '700', fontSize: 15 },
  pickTextOn: { color: colour.white },
  pickTag: { color: colour.muted, fontSize: 11 },
  phoneErr: { color: colour.error, fontSize: 13, fontWeight: '600' },
});
