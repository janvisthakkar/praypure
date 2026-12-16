import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import * as SecureStore from 'expo-secure-store';
import { MAX_DRAFT_LINES, MAX_DRAFT_QUANTITY, loadDraft, saveDraft, type DraftQuantities } from './offlineDraft';
import { convertUnits, lineUnitFor, mixUnitFor, type LineUnit } from './format';
import type { OrderKind } from './api';

export type MixQuantities = Record<string, number>;

export type SavedCustomerDraft = {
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

export const emptySavedCustomer: SavedCustomerDraft = {
  kind: 'retail',
  distributorId: '',
  shopDistributorId: '',
  orderDistributorId: '',
  retailerId: '',
  newShop: false,
  shop: '',
  phone: '',
  address: '',
  note: '',
};

const storeOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const mixKey = (account: string) => `praypure.mix.${account}`;
const pricesKey = (account: string) => `praypure.prices.${account}`;
const unitsKey = (account: string) => `praypure.units.${account}`;
const customerKey = (account: string) => `praypure.customer.${account}`;

function lineCount(products: DraftQuantities, mix: MixQuantities) {
  return Object.keys(products).length + Object.values(mix).filter(value => value > 0).length;
}

async function readMix(account: string): Promise<MixQuantities> {
  const stored = await SecureStore.getItemAsync(mixKey(account), storeOptions);
  if (!stored) return {};
  const parsed: unknown = JSON.parse(stored);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('Saved mix could not be read.');
  const mix: MixQuantities = {};
  for (const [name, value] of Object.entries(parsed)) {
    if (name.length < 1 || name.length > 80 || !Number.isInteger(value) || value < 1 || value > MAX_DRAFT_QUANTITY) {
      throw new Error('Saved mix could not be read.');
    }
    mix[name] = value;
  }
  if (Object.keys(mix).length > MAX_DRAFT_LINES) throw new Error('Saved mix could not be read.');
  return mix;
}

async function writeMix(account: string, mix: MixQuantities) {
  const key = mixKey(account);
  if (!Object.keys(mix).length) {
    await SecureStore.deleteItemAsync(key, storeOptions).catch(() => undefined);
    return;
  }
  await SecureStore.setItemAsync(key, JSON.stringify(mix), storeOptions);
}

async function readPrices(account: string): Promise<Record<string, string>> {
  try {
    const stored = await SecureStore.getItemAsync(pricesKey(account), storeOptions);
    if (!stored) return {};
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim() && k.length <= 100 && v.length <= 20) next[k] = v;
    }
    return next;
  } catch {
    return {};
  }
}

async function writePricesStore(account: string, prices: Record<string, string>) {
  const key = pricesKey(account);
  if (!Object.keys(prices).length) {
    await SecureStore.deleteItemAsync(key, storeOptions).catch(() => undefined);
    return;
  }
  await SecureStore.setItemAsync(key, JSON.stringify(prices), storeOptions).catch(() => undefined);
}

async function readUnits(account: string): Promise<Record<string, LineUnit>> {
  try {
    const stored = await SecureStore.getItemAsync(unitsKey(account), storeOptions);
    if (!stored) return {};
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const next: Record<string, LineUnit> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if ((v === 'box' || v === 'dozen') && k.length <= 100) next[k] = v;
    }
    return next;
  } catch {
    return {};
  }
}

async function writeUnitsStore(account: string, units: Record<string, LineUnit>) {
  const key = unitsKey(account);
  if (!Object.keys(units).length) {
    await SecureStore.deleteItemAsync(key, storeOptions).catch(() => undefined);
    return;
  }
  await SecureStore.setItemAsync(key, JSON.stringify(units), storeOptions).catch(() => undefined);
}

async function readCustomer(account: string): Promise<SavedCustomerDraft> {
  try {
    const stored = await SecureStore.getItemAsync(customerKey(account), storeOptions);
    if (!stored) return emptySavedCustomer;
    const parsed = JSON.parse(stored) as Partial<SavedCustomerDraft> | null;
    if (!parsed || typeof parsed !== 'object') return emptySavedCustomer;
    return {
      kind: parsed.kind === 'replenishment' ? 'replenishment' : 'retail',
      distributorId: typeof parsed.distributorId === 'string' ? parsed.distributorId : '',
      shopDistributorId: typeof parsed.shopDistributorId === 'string' ? parsed.shopDistributorId : '',
      orderDistributorId: typeof parsed.orderDistributorId === 'string' ? parsed.orderDistributorId : '',
      retailerId: typeof parsed.retailerId === 'string' ? parsed.retailerId : '',
      newShop: Boolean(parsed.newShop),
      shop: typeof parsed.shop === 'string' ? parsed.shop : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      address: typeof parsed.address === 'string' ? parsed.address : '',
      note: typeof parsed.note === 'string' ? parsed.note : '',
    };
  } catch {
    return emptySavedCustomer;
  }
}

function isCustomerEmpty(c: SavedCustomerDraft) {
  return c.kind === 'retail'
    && !c.distributorId
    && !c.shopDistributorId
    && !c.orderDistributorId
    && !c.retailerId
    && !c.newShop
    && !c.shop
    && !c.phone
    && !c.address
    && !c.note;
}

async function writeCustomerStore(account: string, customer: SavedCustomerDraft) {
  const key = customerKey(account);
  if (isCustomerEmpty(customer)) {
    await SecureStore.deleteItemAsync(key, storeOptions).catch(() => undefined);
    return;
  }
  await SecureStore.setItemAsync(key, JSON.stringify(customer), storeOptions).catch(() => undefined);
}

export function useOrderCart(account: string, memoryOnly = false) {
  const [quantity, setQuantity] = useState<DraftQuantities>({});
  const [draftState, setDraftState] = useState<'saving' | 'saved' | 'error'>('saved');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [mix, setMix] = useState<MixQuantities>({});
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [lineUnit, setLineUnitState] = useState<Record<string, LineUnit>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [customer, setCustomerState] = useState<SavedCustomerDraft>(emptySavedCustomer);

  const draftRef = useRef<DraftQuantities>({});
  const mixRef = useRef<MixQuantities>({});
  const priceRef = useRef<Record<string, string>>({});
  const lineUnitRef = useRef<Record<string, LineUnit>>({});
  const customerRef = useRef<SavedCustomerDraft>(emptySavedCustomer);
  const draftVersion = useRef(0);
  const mixVersion = useRef(0);

  const writePrices = useCallback((next: Record<string, string>) => {
    priceRef.current = next;
    setPrices(next);
    if (!memoryOnly) void writePricesStore(account, next);
  }, [account, memoryOnly]);

  const setCustomer = useCallback((action: SetStateAction<SavedCustomerDraft>) => {
    const next = typeof action === 'function' ? action(customerRef.current) : action;
    customerRef.current = next;
    setCustomerState(next);
    if (!memoryOnly) void writeCustomerStore(account, next);
  }, [account, memoryOnly]);

  useEffect(() => {
    let live = true;
    setReady(false);
    setLoadError('');
    if (memoryOnly) {
      draftRef.current = {};
      mixRef.current = {};
      priceRef.current = {};
      lineUnitRef.current = {};
      customerRef.current = emptySavedCustomer;
      setQuantity({});
      setMix({});
      setPrices({});
      setLineUnitState({});
      setCustomerState(emptySavedCustomer);
      setReady(true);
      return () => { live = false; };
    }
    Promise.all([
      loadDraft(account),
      readMix(account),
      readPrices(account),
      readUnits(account),
      readCustomer(account),
    ]).then(([draft, savedMix, savedPrices, savedUnits, savedCustomer]) => {
      if (!live) return;
      draftRef.current = draft;
      mixRef.current = savedMix;
      priceRef.current = savedPrices;
      lineUnitRef.current = savedUnits;
      customerRef.current = savedCustomer;
      setQuantity(draft);
      setMix(savedMix);
      setPrices(savedPrices);
      setLineUnitState(savedUnits);
      setCustomerState(savedCustomer);
      setReady(true);
    }, () => {
      if (!live) return;
      setLoadError('Could not open the saved cart on this phone.');
      setReady(true);
    });
    return () => { live = false; };
  }, [account, loadAttempt, memoryOnly]);

  const replaceCart = useCallback(async (next: DraftQuantities) => {
    const revision = ++draftVersion.current;
    setDraftState('saving');
    if (!memoryOnly) await saveDraft(account, next);
    if (revision !== draftVersion.current) return;
    draftRef.current = next;
    setQuantity({ ...next });
    setDraftState('saved');
  }, [account, memoryOnly]);

  const changeQuantity = useCallback((product: string, entry: string) => {
    if (!/^\d{0,6}$/.test(entry)) return 'invalid' as const;
    const value = Number(entry);
    const next = { ...draftRef.current };
    if (value === 0) delete next[product];
    else next[product] = String(value);
    if (value > MAX_DRAFT_QUANTITY || lineCount(next, mixRef.current) > MAX_DRAFT_LINES) return 'limit' as const;
    if (value === 0 && product in priceRef.current) {
      const priced = { ...priceRef.current };
      delete priced[product];
      writePrices(priced);
    }
    draftRef.current = next;
    setQuantity(next);
    const revision = ++draftVersion.current;
    setDraftState('saving');
    void (memoryOnly ? Promise.resolve() : saveDraft(account, next)).then(() => {
      if (revision === draftVersion.current) setDraftState('saved');
    }, () => {
      if (revision === draftVersion.current) setDraftState('error');
    });
    return 'ok' as const;
  }, [account, memoryOnly, writePrices]);

  const replaceMix = useCallback(async (next: MixQuantities) => {
    const revision = ++mixVersion.current;
    setDraftState('saving');
    if (!memoryOnly) await writeMix(account, next);
    if (revision !== mixVersion.current) return;
    mixRef.current = next;
    setMix({ ...next });
    setDraftState('saved');
  }, [account, memoryOnly]);

  const changeMix = useCallback((collection: string, units: number) => {
    if (!Number.isInteger(units) || units < 0 || units > MAX_DRAFT_QUANTITY || collection.length < 1 || collection.length > 80) {
      return 'invalid' as const;
    }
    const next = { ...mixRef.current };
    if (units === 0) delete next[collection];
    else next[collection] = units;
    if (lineCount(draftRef.current, next) > MAX_DRAFT_LINES) return 'limit' as const;
    if (units === 0) {
      const key = `mix:${collection}`;
      if (key in priceRef.current) {
        const priced = { ...priceRef.current };
        delete priced[key];
        writePrices(priced);
      }
    }
    mixRef.current = next;
    setMix(next);
    const revision = ++mixVersion.current;
    setDraftState('saving');
    void (memoryOnly ? Promise.resolve() : writeMix(account, next)).then(() => {
      if (revision === mixVersion.current) setDraftState('saved');
    }, () => {
      if (revision === mixVersion.current) setDraftState('error');
    });
    return 'ok' as const;
  }, [account, memoryOnly, writePrices]);

  const setLinePrice = useCallback((key: string, text: string) => {
    const next = { ...priceRef.current };
    if (!text.trim()) delete next[key];
    else next[key] = text;
    writePrices(next);
  }, [writePrices]);

  const clearPrices = useCallback(() => writePrices({}), [writePrices]);

  const setLineUnit = useCallback((id: string, unit: LineUnit) => {
    const next = { ...lineUnitRef.current, [id]: unit };
    lineUnitRef.current = next;
    setLineUnitState(next);
    if (!memoryOnly) void writeUnitsStore(account, next);
  }, [account, memoryOnly]);

  const clearLineUnits = useCallback(() => {
    lineUnitRef.current = {};
    setLineUnitState({});
    if (!memoryOnly) void writeUnitsStore(account, {});
  }, [account, memoryOnly]);

  /** Switches a product row, or a mix when key is mix:<collection>, between DZ and Box and converts its quantity. */
  const toggleUnit = useCallback((key: string, collection: string) => {
    const isMix = key.startsWith('mix:');
    const current = isMix ? mixUnitFor(lineUnitRef.current[key]) : lineUnitFor(collection, lineUnitRef.current[key]);
    const next: LineUnit = current === 'dozen' ? 'box' : 'dozen';
    const qty = isMix ? (mixRef.current[collection] ?? 0) : Number(draftRef.current[key] || 0);
    if (qty > 0) {
      const converted = convertUnits(qty, next);
      const result = isMix ? changeMix(collection, converted) : changeQuantity(key, String(converted));
      if (result !== 'ok') return result;
    }
    setLineUnit(key, next);
    return 'ok' as const;
  }, [changeMix, changeQuantity, setLineUnit]);

  const discard = useCallback(async () => {
    await replaceCart({});
    await replaceMix({});
    writePrices({});
    lineUnitRef.current = {};
    setLineUnitState({});
    if (!memoryOnly) await writeUnitsStore(account, {});
    const keepDistributor = customerRef.current.distributorId;
    const cleared: SavedCustomerDraft = { ...emptySavedCustomer, distributorId: keepDistributor };
    customerRef.current = cleared;
    setCustomerState(cleared);
    if (!memoryOnly) await writeCustomerStore(account, cleared);
  }, [account, memoryOnly, replaceCart, replaceMix, writePrices]);

  const count = lineCount(quantity, mix);
  const units = Object.values(quantity).reduce((sum, value) => sum + Number(value), 0)
    + Object.values(mix).reduce((sum, value) => sum + value, 0);

  return {
    quantity,
    mix,
    draftRef,
    mixRef,
    draftState,
    ready,
    loadError,
    count,
    units,
    reload: () => setLoadAttempt(attempt => attempt + 1),
    replaceCart,
    replaceMix,
    changeQuantity,
    changeMix,
    lineUnit,
    setLineUnit,
    toggleUnit,
    clearLineUnits,
    prices,
    priceRef,
    setLinePrice,
    clearPrices,
    customer,
    setCustomer,
    discard,
  };
}

export type OrderCart = ReturnType<typeof useOrderCart>;
