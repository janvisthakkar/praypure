import 'react-native-url-polyfill/auto';
import { createClient, type Session } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';

import type { OrderLocation } from './orderLocation';

export type { Session } from '@supabase/supabase-js';
export type { OrderLocation } from './orderLocation';

export type Role = 'admin' | 'salesman' | 'distributor' | 'retailer';
export type OrderKind = 'retail' | 'replenishment';

export type Profile = {
  user_id: string;
  role: Role;
  employee_id: string | null;
  distributor_id: string | null;
  retailer_id: string | null;
  language: 'en' | 'gu' | 'hi' | null;
  active: boolean;
};

export type CatalogueItem = {
  id: string;
  sku: string;
  collection_name: string;
  fragrance: string;
  mrp: number;
  unit_price: number;
};

export type Distributor = {
  id: string;
  code: string;
  name: string;
  business_name: string | null;
  territory: string | null;
  phone: string | null;
  active: boolean;
};

export type Retailer = {
  id: string;
  name: string | null;
  phone: string | null;
  address: string | null;
  area: string | null;
  distributor_id: string | null;
  provisional: boolean;
};

export type OrderStatus = 'pending' | 'approved' | 'partially_delivered' | 'delivered' | 'cancelled' | 'declined';

export type Order = {
  id: string;
  kind: OrderKind;
  status: OrderStatus;
  created_at: string;
  status_changed_at?: string | null;
  status_changed_by_name?: string | null;
  status_note?: string | null;
  edited_at?: string | null;
  delivered_at?: string | null;
  discount?: number | null;
  retailer_id: string | null;
  distributor_id: string | null;
  employee_id: string | null;
  created_by: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  delivery_accuracy_m: number | null;
  delivery_located_at: string | null;
};

export type Area = { id: string; name: string; distributor_id: string };

export type Attendance = {
  employee_id: string;
  day: string;
  status: 'present' | 'unpaid_leave' | 'paid_leave' | 'holiday' | string;
  market_visit: boolean;
};

export type EmployeeProfile = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  joining_date: string;
  monthly_salary: number;
  daily_allowance: number;
  allowance_basis: string;
  monthly_target: number | null;
  work_start: string | null;
  work_end: string | null;
  weekly_holiday: number | null;
};

export type LineMarks = {
  added_by_role?: string | null;
  original_unit_price?: number | null;
  price_edited?: boolean;
};
export type OrderDeliveryItem = {
  id?: string;
  product_id: string | null;
  collection_name: string | null;
  fragrance: string | null;
  sku?: string | null;
  quantity: number;
  unit_price: number;
};
export type OrderDelivery = {
  id: string;
  delivered_at: string;
  delivered_by_name: string | null;
  delivered_by_role: string | null;
  note: string | null;
  reversed_at: string | null;
  reversed_by_name: string | null;
  reversal_reason: string | null;
  units?: number;
  amount?: number;
  items: OrderDeliveryItem[];
};
export type DayLine = {
  product_id?: string | null;
  sku?: string | null;
  collection: string;
  fragrance: string | null;
  quantity: number;
  delivered_quantity?: number;
  unit_price: number;
} & LineMarks;
export type DayMix = {
  collection: string;
  quantity: number;
  delivered_quantity?: number;
  unit_price: number;
} & LineMarks;
export type DayOrder = {
  id: string;
  kind: string;
  status: string;
  created_at: string;
  note: string | null;
  distributor: string | null;
  distributor_id: string | null;
  distributor_phone: string | null;
  status_note?: string | null;
  status_changed_at?: string | null;
  status_changed_by?: string | null;
  edited_at?: string | null;
  delivered_at?: string | null;
  shop: string;
  phone: string | null;
  area: string | null;
  salesman: string | null;
  lines: DayLine[];
  mix: DayMix[];
  discount?: number;
  units?: number;
  delivered_units?: number;
  total?: number;
  delivered_amount?: number;
  deliveries?: OrderDelivery[];
  location?: OrderLocation | null;
};
export const VISIT_REASONS = [
  'No need today',
  'Come next time',
  'Have enough stock',
  'Owner not available',
  'Order later',
  'Payment pending',
  'Other',
] as const;
export type VisitReason = (typeof VISIT_REASONS)[number];
export type DayVisit = {
  id: string;
  shop: string | null;
  phone: string | null;
  note: string;
  reason?: string | null;
  location?: OrderLocation | null;
  created_at: string;
};
export type DaySheetSummary = {
  orders: number;
  pending: number;
  not_delivered: number;
  partially_delivered: number;
  delivered: number;
  cancelled_or_declined: number;
  units: number;
  delivered_units: number;
  pending_units: number;
  amount: number;
  delivered_amount: number;
  pending_amount: number;
};
export type DaySheet = {
  day: string;
  salesman: string | null;
  role: string;
  summary?: DaySheetSummary;
  orders: DayOrder[];
  visits: DayVisit[];
};
export type InboxLine = DayLine & { product_id?: string; sku?: string | null };
export type InboxOrder = {
  id: string;
  kind: string;
  status: string;
  created_at: string;
  status_note?: string | null;
  status_changed_at?: string | null;
  status_changed_by?: string | null;
  edited_at?: string | null;
  delivered_at?: string | null;
  distributor_id?: string | null;
  distributor_phone?: string | null;
  shop: string;
  phone?: string | null;
  area?: string | null;
  distributor: string | null;
  salesman: string | null;
  note: string | null;
  units: number;
  delivered_units?: number;
  discount?: number | null;
  total?: number | null;
  delivered_amount?: number | null;
  lines?: InboxLine[];
  mix?: DayMix[];
  deliveries?: OrderDelivery[];
  location?: OrderLocation | null;
};

export type OrderLine = {
  product_id: string;
  quantity: number;
  unit_price: number;
  delivered_quantity: number;
  added_by_name?: string | null;
} & LineMarks;

export type BookOrderInput = {
  requestId: string;
  distributorId: string | null;
  retailerId: string | null;
  shop: string | null;
  phone: string | null;
  address: string | null;
  lines: { product_id: string; quantity: number; unit_price?: number }[];
  mix?: { collection_name: string; quantity: number; unit_price?: number }[];
  kind: OrderKind;
  location?: OrderLocation | null;
};

export type OrderEvent = {
  id: string;
  order_id: string;
  event: 'placed' | 'accepted' | 'declined' | 'cancelled' | 'partially_delivered' | 'delivered' | 'edited' | 'delivery_reversed' | 'adjusted' | 'reopened';
  from_status: string | null;
  to_status: string | null;
  changed_by_name: string | null;
  changed_by_role: string | null;
  note: string | null;
  created_at: string;
};

export type OrderChange = {
  id: string;
  order_id: string;
  change: 'added' | 'removed' | 'quantity_changed' | 'price_changed' | 'discount_changed' | 'delivered' | 'delivery_reversed';
  label: string | null;
  old_quantity: number | null;
  new_quantity: number | null;
  old_price: number | null;
  new_price: number | null;
  free: boolean;
  changed_by_name: string | null;
  changed_by_role: string | null;
  created_at: string;
};

export type OrderAction = 'accept' | 'decline' | 'cancel' | 'deliver' | 'reverse' | 'reopen';
export type StockEntryKind = 'opening' | 'received' | 'adjustment' | 'count';

export type StockSku = {
  product_id: string;
  sku: string;
  collection: string;
  fragrance: string;
  opening: number;
  received: number;
  adjusted: number;
  delivered_out: number;
  current: number;
  reorder_level: number;
  needs_restock: boolean;
  shortfall: number;
};
export type StockMovement = {
  id: string;
  at: string;
  delta: number;
  reason: string;
  note: string | null;
  sku: string | null;
  fragrance: string | null;
  collection: string | null;
};
export type StockStatement = {
  distributor_id: string;
  skus: StockSku[];
  mix_out: { collection: string; units: number }[];
  recent: StockMovement[];
};

export type MixLine = {
  collection_name: string;
  quantity: number;
  delivered_quantity?: number;
  unit_price: number;
  added_by_name?: string | null;
} & LineMarks;

export type Employee = { id: string; code: string; name: string };

export type Payout = {
  id: string;
  employee_id: string;
  amount: number;
  category: 'salary' | 'allowance' | 'advance' | 'expense' | 'bonus';
  paid_on: string | null;
  notes: string | null;
};

type ReadTable<Row> = {
  Row: Row;
  Insert: never;
  Update: never;
  Relationships: [];
};

type Database = {
  public: {
    Tables: {
      profiles: ReadTable<Profile>;
      distributors: ReadTable<Distributor>;
      retailers: ReadTable<Retailer>;
      orders: ReadTable<Order & { request_key: string; created_by: string | null; delivery_address: string | null; field_note: string | null }>;
      order_status_history: ReadTable<OrderEvent>;
      order_line_changes: ReadTable<OrderChange>;
      order_lines: ReadTable<OrderLine & { id: string; order_id: string }>;
      order_mix_lines: ReadTable<MixLine & { id: string; order_id: string }>;
      employees: ReadTable<Employee & {
        phone: string | null;
        joining_date: string;
        monthly_salary: number;
        daily_allowance: number;
        allowance_basis: string;
        monthly_target: number | null;
        work_start: string | null;
        work_end: string | null;
        weekly_holiday: number | null;
      }>;
      employee_payments: ReadTable<Payout & { request_key: string | null }>;
      areas: ReadTable<Area>;
      attendance: ReadTable<Attendance>;
    };
    Views: Record<never, never>;
    Functions: {
      catalogue: { Args: Record<never, never>; Returns: CatalogueItem[] };
      list_shops: {
        Args: { p_query: string | null; p_area?: string | null };
        Returns: {
          id: string;
          name: string | null;
          phone: string | null;
          address: string | null;
          area: string | null;
          distributor_id: string | null;
          provisional: boolean;
          distributor_name: string | null;
        }[];
      };
      record_gps_checkin: {
        Args: { p_latitude: number; p_longitude: number; p_request: string };
        Returns: string;
      };
      book_field_order: {
        Args: {
          p_request: string;
          p_distributor: string | null;
          p_retailer: string | null;
          p_shop: string | null;
          p_phone: string | null;
          p_address: string | null;
          p_lines: BookOrderInput['lines'];
          p_kind: OrderKind;
          p_mix: NonNullable<BookOrderInput['mix']>;
          p_location?: OrderLocation | null;
        };
        Returns: string;
      };
      register_distributor: {
        Args: {
          p_request: string;
          p_name: string;
          p_business: string | null;
          p_phone: string | null;
          p_address: string | null;
          p_territory: string | null;
          p_email: string;
          p_password: string;
        };
        Returns: string;
      };
      register_salesman: {
        Args: {
          p_request: string;
          p_name: string;
          p_phone: string | null;
          p_distributor: string;
          p_email: string;
          p_password: string;
        };
        Returns: string;
      };
      register_retailer: {
        Args: {
          p_request: string;
          p_distributor: string;
          p_name: string;
          p_phone: string | null;
          p_area: string | null;
          p_address: string | null;
          p_email: string | null;
          p_password: string | null;
        };
        Returns: string;
      };
      record_payout: {
        Args: {
          p_request: string;
          p_employee: string;
          p_amount: number;
          p_category: Payout['category'];
          p_paid_on: string;
          p_notes: string | null;
        };
        Returns: string;
      };
      book_order: {
        Args: {
          p_request: string;
          p_distributor: string | null;
          p_retailer: string | null;
          p_shop: string | null;
          p_phone: string | null;
          p_address: string | null;
          p_lines: BookOrderInput['lines'];
          p_kind: OrderKind;
          p_location?: OrderLocation | null;
        };
        Returns: string;
      };
      save_order_note: { Args: { p_order: string; p_note: string }; Returns: string };
      save_shop: {
        Args: {
          p_request: string;
          p_name: string;
          p_phone: string | null;
          p_area: string | null;
          p_address: string | null;
          p_distributor: string | null;
        };
        Returns: string;
      };
      record_shop_visit: {
        Args: {
          p_request: string;
          p_retailer: string | null;
          p_shop: string | null;
          p_phone: string | null;
          p_note: string;
        };
        Returns: string;
      };
      mark_attendance: { Args: { p_status: string }; Returns: string };
      set_today_distributor: { Args: { p_distributor: string }; Returns: string };
      my_today_distributor: { Args: Record<never, never>; Returns: string };
      day_sheet: { Args: { p_day: string | null; p_status?: string | null }; Returns: DaySheet };
      change_order_status: {
        Args: { p_order: string; p_action: OrderAction; p_reason?: string | null };
        Returns: { id: string; status: OrderStatus; changed: boolean };
      };
      edit_order: {
        Args: {
          p_order: string;
          p_distributor: string | null;
          p_lines: BookOrderInput['lines'];
          p_mix: NonNullable<BookOrderInput['mix']>;
          p_address: string | null;
          p_note: string | null;
          p_location?: OrderLocation | null;
        };
        Returns: { id: string; status: OrderStatus; was: OrderStatus };
      };
      amend_order: {
        Args: {
          p_order: string;
          p_distributor: string | null;
          p_lines: BookOrderInput['lines'];
          p_mix: NonNullable<BookOrderInput['mix']>;
          p_address: string | null;
          p_note: string | null;
          p_discount: number;
        };
        Returns: { id: string; status: OrderStatus; was: OrderStatus; changed: boolean; changes: number };
      };
      adjust_order: {
        Args: {
          p_order: string;
          p_lines: BookOrderInput['lines'];
          p_mix: NonNullable<BookOrderInput['mix']>;
          p_discount: number;
          p_note?: string | null;
        };
        Returns: { id: string; status: OrderStatus; was: OrderStatus; changed: boolean; changes: number };
      };
      order_catalogue: { Args: { p_order: string }; Returns: CatalogueItem[] };
      record_stock: {
        Args: {
          p_request: string;
          p_distributor: string;
          p_product: string;
          p_quantity: number;
          p_unit: 'box' | 'dozen';
          p_kind: StockEntryKind;
          p_note?: string | null;
        };
        Returns: string | null;
      };
      set_reorder_level: { Args: { p_distributor: string; p_product: string; p_level: number }; Returns: number };
      distributor_stock: { Args: { p_distributor?: string | null }; Returns: StockStatement };
      order_inbox: { Args: { p_limit: number }; Returns: InboxOrder[] };
      pin_shop: { Args: { p_retailer: string; p_latitude: number; p_longitude: number }; Returns: string };
      pin_order_shop: { Args: { p_order: string; p_latitude: number; p_longitude: number }; Returns: string | null };
      nearby_shops: {
        Args: { p_latitude: number; p_longitude: number };
        Returns: {
          id: string;
          name: string | null;
          phone: string | null;
          address: string | null;
          area: string | null;
          distributor_id: string | null;
          provisional: boolean;
          distributor_name: string | null;
          distance_m: number;
        }[];
      };
      my_beat: { Args: Record<never, never>; Returns: { due: BeatShop[]; open: BeatShop[] } };
      my_display_name: { Args: Record<never, never>; Returns: string | null };
      my_pay: { Args: Record<never, never>; Returns: MyPay };
      admin_roster: { Args: Record<never, never>; Returns: AdminRoster };
      my_attendance_month: { Args: { p_month?: string | null }; Returns: AttendanceMonth };
      place_stock_order: {
        Args: {
          p_request: string;
          p_lines: { product_id: string; unit: 'box' | 'dozen'; quantity: number }[];
          p_note?: string | null;
          p_distributor?: string | null;
        };
        Returns: { id: string; order_number?: string; status: string; units: number; total: number };
      };
      edit_stock_order: {
        Args: {
          p_order: string;
          p_lines: { product_id: string; unit: 'box' | 'dozen'; quantity: number }[];
          p_note?: string | null;
          p_reason?: string | null;
        };
        Returns: { id: string; order_number: string; status: string; edited_at: string; edit_count: number; units: number; total: number };
      };
      cancel_stock_order: {
        Args: { p_order: string; p_reason?: string | null };
        Returns: { id: string; order_number: string; status: string; changed: boolean };
      };
      admin_stock_order_status: {
        Args: { p_order: string; p_action: 'receive' | 'fulfil' | 'undo_fulfil' | 'cancel'; p_reason?: string | null };
        Returns: { id: string; order_number: string; status: string; changed: boolean };
      };
      my_stock_orders: { Args: { p_limit?: number; p_distributor?: string | null }; Returns: StockOrder[] };
      admin_stock_orders: {
        Args: {
          p_status?: string | null;
          p_distributor?: string | null;
          p_from?: string | null;
          p_to?: string | null;
          p_limit?: number;
        };
        Returns: AdminStockOrdersResult;
      };
      my_distributor_profile: { Args: { p_distributor?: string | null }; Returns: DistributorProfile };
      distributor_salesman_visit_days: {
        Args: { p_month?: string | null; p_distributor?: string | null };
        Returns: DistributorVisitDays;
      };
    };
  };
};

const storageOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const CHUNK = 1800;
const storageQueues = new Map<string, Promise<unknown>>();

function storageKey(key: string) {
  return key.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
}

function enqueueStorage(key: string, run: () => Promise<void>) {
  const pending = Promise.resolve(storageQueues.get(key)).catch(() => undefined).then(run);
  storageQueues.set(key, pending);
  const release = () => { if (storageQueues.get(key) === pending) storageQueues.delete(key); };
  void pending.then(release, release);
  return pending;
}

async function deleteChunk(key: string) {
  await SecureStore.deleteItemAsync(key, storageOptions).catch(() => undefined);
}

const secureAuthStorage = {
  async getItem(key: string) {
    const id = storageKey(key);
    const count = await SecureStore.getItemAsync(`${id}.n`, storageOptions);
    if (count === null) return SecureStore.getItemAsync(id, storageOptions);
    const parts = Number(count);
    if (!Number.isInteger(parts) || parts < 1 || parts > 16) return null;
    let value = '';
    for (let index = 0; index < parts; index += 1) {
      const part = await SecureStore.getItemAsync(`${id}.${index}`, storageOptions);
      if (part === null) return null;
      value += part;
    }
    return value;
  },
  setItem(key: string, value: string) {
    const id = storageKey(key);
    return enqueueStorage(id, async () => {
      if (value.length <= CHUNK) {
        await deleteChunk(`${id}.n`);
        await SecureStore.setItemAsync(id, value, storageOptions);
        for (let index = 0; index < 16; index += 1) await deleteChunk(`${id}.${index}`);
        return;
      }
      const parts = Math.ceil(value.length / CHUNK);
      for (let index = 0; index < parts; index += 1) {
        await SecureStore.setItemAsync(`${id}.${index}`, value.slice(index * CHUNK, (index + 1) * CHUNK), storageOptions);
      }
      await SecureStore.setItemAsync(`${id}.n`, String(parts), storageOptions);
      await deleteChunk(id);
      for (let index = parts; index < 16; index += 1) await deleteChunk(`${id}.${index}`);
    });
  },
  removeItem(key: string) {
    const id = storageKey(key);
    return enqueueStorage(id, async () => {
      await deleteChunk(id);
      await deleteChunk(`${id}.n`);
      for (let index = 0; index < 16; index += 1) await deleteChunk(`${id}.${index}`);
    });
  },
};

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabase = url && publishableKey?.startsWith('sb_publishable_')
  ? createClient<Database>(url, publishableKey, {
      auth: {
        storage: Platform.OS === 'web' ? undefined : secureAuthStorage,
        autoRefreshToken: true,
        persistSession: Platform.OS !== 'web',
        detectSessionInUrl: false,
      },
    })
  : null;

if (supabase && Platform.OS !== 'web') {
  const { auth } = supabase;
  AppState.addEventListener('change', state => {
    if (state === 'active') void auth.startAutoRefresh();
    else void auth.stopAutoRefresh();
  });
}

function client() {
  if (!supabase) throw new Error('Set the Supabase URL and publishable key to use this app.');
  return supabase;
}

export async function signIn(email: string, password: string): Promise<Session> {
  const { data, error } = await client().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  if (!data.session) throw new Error('No session was returned.');
  return data.session;
}

export type ShopListItem = Retailer & { distributor_name: string | null };
export type NearbyShop = ShopListItem & { distance_m: number };
export type BeatShop = {
  id: string;
  name: string | null;
  phone: string | null;
  area: string | null;
  address: string | null;
  distributor_id: string | null;
  note: string | null;
  reason?: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracy_m?: number | null;
};
export type BeatList = { due: BeatShop[]; open: BeatShop[] };

export async function listShops(query = '', area = ''): Promise<ShopListItem[]> {
  const areaName = area.trim();
  const args = { p_query: query.trim() || null, p_area: areaName || null };
  let { data, error } = await client().rpc('list_shops', args);
  if (error && areaName && missingRpc(error.message, 'list_shops')) {
    ({ data, error } = await client().rpc('list_shops', { p_query: areaName }));
  }
  if (error) throw error;
  return (data ?? []).map(item => ({
    id: item.id,
    name: item.name,
    phone: item.phone,
    address: item.address,
    area: item.area,
    distributor_id: item.distributor_id,
    provisional: item.provisional,
    distributor_name: item.distributor_name,
  }));
}

export async function signOut(): Promise<void> {
  const { error } = await client().auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export async function getSession(): Promise<Session | null> {
  const { data, error } = await client().auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getProfile(userId: string): Promise<Profile> {
  const { data, error } = await client()
    .from('profiles')
    .select('user_id,role,employee_id,distributor_id,retailer_id,language,active')
    .eq('user_id', userId)
    .eq('active', true)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('This account has no active Praypure profile. Contact the administrator.');
  return data;
}

function cleanLabel(value: unknown): string {
  if (value == null) return '';
  const text = String(value).trim();
  if (!text || text.toLowerCase() === 'undefined' || text.toLowerCase() === 'null') return '';
  return text;
}

export function normalizeCatalogueRows(rows: unknown): CatalogueItem[] {
  if (!Array.isArray(rows)) return [];
  const out: CatalogueItem[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const raw = row as Record<string, unknown>;
    const id = cleanLabel(raw.id);
    const collection_name = cleanLabel(raw.collection_name);
    const fragrance = cleanLabel(raw.fragrance);
    const sku = cleanLabel(raw.sku);
    if (!id || !collection_name || !fragrance) continue;
    out.push({
      id,
      sku,
      collection_name,
      fragrance,
      mrp: Number(raw.mrp ?? 0),
      unit_price: Number(raw.unit_price ?? 0),
    });
  }
  return out;
}

export async function getCatalogue(): Promise<CatalogueItem[]> {
  const { data, error } = await client().rpc('catalogue');
  if (error) throw error;
  return normalizeCatalogueRows(data);
}

/** The catalogue priced for one order: the retail price for a shop order, the distributor price for a stock order. */
export async function getOrderCatalogue(orderId: string): Promise<CatalogueItem[]> {
  const { data, error } = await client().rpc('order_catalogue', { p_order: orderId });
  if (error) throw error;
  return normalizeCatalogueRows(data);
}

export async function getDistributors(): Promise<Distributor[]> {
  const { data, error } = await client()
    .from('distributors')
    .select('id,code,name,business_name,territory,phone,active')
    .eq('active', true)
    .order('name');
  if (error) throw error;
  return data ?? [];
}

export async function getRetailers(distributorId: string): Promise<Retailer[]> {
  const { data, error } = await client()
    .from('retailers')
    .select('id,name,phone,address,area,distributor_id,provisional')
    .eq('distributor_id', distributorId)
    .order('name', { nullsFirst: false })
    .order('id');
  if (error) throw error;
  return data ?? [];
}

const orderColumns = 'id,kind,status,created_at,retailer_id,distributor_id,employee_id,created_by,delivery_lat,delivery_lng,delivery_accuracy_m,delivery_located_at';
const orderColumnsFull = `${orderColumns},status_changed_at,status_changed_by_name,status_note,edited_at,delivered_at,discount`;

export async function getOrders({ offset = 0, limit = 30 }: { offset?: number; limit?: number } = {}): Promise<Order[]> {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Invalid order page.');
  }
  const read = (columns: string) => client()
    .from('orders')
    .select(columns)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit - 1);
  let { data, error } = await read(orderColumnsFull);
  if (error && /status_changed|status_note|edited_at|delivered_at|discount|schema cache|column/i.test(error.message)) {
    ({ data, error } = await read(orderColumns));
  }
  if (error) throw error;
  return (data ?? []) as unknown as Order[];
}

export async function getOrderForEdit(orderId: string) {
  const { data, error } = await client()
    .from('orders')
    .select('id,kind,status,distributor_id,retailer_id,delivery_address,field_note,discount')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('This order is no longer visible.');
  return data;
}

export async function retailerIdsWithOrders(ids: string[]): Promise<string[]> {
  const wanted = [...new Set(ids.filter(id => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)))];
  const found = new Set<string>();
  for (let index = 0; index < wanted.length; index += 40) {
    const chunk = wanted.slice(index, index + 40);
    let from = 0;
    while (from < 5000) {
      const { data, error } = await client()
        .from('orders')
        .select('retailer_id')
        .eq('kind', 'retail')
        .in('retailer_id', chunk)
        .range(from, from + 999);
      if (error) throw error;
      for (const row of data ?? []) {
        if (row.retailer_id) found.add(row.retailer_id);
      }
      if (!data || data.length < 1000 || chunk.every(id => found.has(id))) break;
      from += 1000;
    }
  }
  return [...found];
}

export async function latestRetailOrder(retailerId: string): Promise<Order | null> {
  const { data: active, error: activeError } = await client()
    .from('orders')
    .select(orderColumns)
    .eq('retailer_id', retailerId)
    .eq('kind', 'retail')
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(1);
  if (activeError) throw activeError;
  if (active?.[0]) return active[0];
  const { data, error } = await client()
    .from('orders')
    .select(orderColumns)
    .eq('retailer_id', retailerId)
    .eq('kind', 'retail')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return data?.[0] ?? null;
}

export async function getOrderMix(orderId: string): Promise<MixLine[]> {
  let { data, error } = await client()
    .from('order_mix_lines')
    .select('collection_name,quantity,delivered_quantity,unit_price,added_by_role,added_by_name,original_unit_price,price_edited')
    .eq('order_id', orderId);
  if (error && /delivered_quantity|column|schema cache/i.test(error.message)) {
    const fallback = await client()
      .from('order_mix_lines')
      .select('collection_name,quantity,unit_price,added_by_role,added_by_name,original_unit_price,price_edited')
      .eq('order_id', orderId);
    if (fallback.error) throw fallback.error;
    return (fallback.data ?? []) as MixLine[];
  }
  if (error) throw error;
  return (data ?? []) as MixLine[];
}

export async function getEmployees(): Promise<Employee[]> {
  const { data, error } = await client().from('employees').select('id,code,name').order('name');
  if (error) throw error;
  return data ?? [];
}

export async function getPayouts(): Promise<Payout[]> {
  const { data, error } = await client()
    .from('employee_payments')
    .select('id,employee_id,amount,category,paid_on,notes')
    .order('paid_on', { ascending: false, nullsFirst: false })
    .limit(30);
  if (error) throw error;
  return data ?? [];
}

async function rpcId(name: 'register_distributor' | 'register_salesman' | 'register_retailer', args: Database['public']['Functions'][typeof name]['Args']) {
  const { data, error } = await client().rpc(name, args);
  if (error) throw error;
  if (typeof data !== 'string' || !data) throw new Error('The new record was not confirmed.');
  return data;
}

export function registerDistributor(input: {
  requestId: string;
  name: string;
  business: string | null;
  phone: string | null;
  address: string | null;
  territory: string | null;
  email: string;
  password: string;
}) {
  return rpcId('register_distributor', {
    p_request: input.requestId,
    p_name: input.name,
    p_business: input.business,
    p_phone: input.phone,
    p_address: input.address,
    p_territory: input.territory,
    p_email: input.email,
    p_password: input.password,
  });
}

export function registerSalesman(input: {
  requestId: string;
  name: string;
  phone: string | null;
  distributorId: string;
  email: string;
  password: string;
}) {
  return rpcId('register_salesman', {
    p_request: input.requestId,
    p_name: input.name,
    p_phone: input.phone,
    p_distributor: input.distributorId,
    p_email: input.email,
    p_password: input.password,
  });
}

export function registerRetailer(input: {
  requestId: string;
  distributorId: string;
  name: string;
  phone: string | null;
  area: string | null;
  address: string | null;
  email: string | null;
  password: string | null;
}) {
  return rpcId('register_retailer', {
    p_request: input.requestId,
    p_distributor: input.distributorId,
    p_name: input.name,
    p_phone: input.phone,
    p_area: input.area,
    p_address: input.address,
    p_email: input.email,
    p_password: input.password,
  });
}

export async function recordPayout(input: {
  requestId: string;
  employeeId: string;
  amount: number;
  category: Payout['category'];
  paidOn: string;
  notes: string | null;
}): Promise<string> {
  const { data, error } = await client().rpc('record_payout', {
    p_request: input.requestId,
    p_employee: input.employeeId,
    p_amount: input.amount,
    p_category: input.category,
    p_paid_on: input.paidOn,
    p_notes: input.notes,
  });
  if (error) throw error;
  if (typeof data !== 'string' || !data) throw new Error('Payout confirmation was unavailable.');
  return data;
}

export async function getOrderLines(orderId: string): Promise<OrderLine[]> {
  const { data, error } = await client()
    .from('order_lines')
    .select('product_id,quantity,unit_price,delivered_quantity,added_by_role,added_by_name,original_unit_price,price_edited')
    .eq('order_id', orderId);
  if (error) throw error;
  return data ?? [];
}

export async function findOrderByRequestId(requestId: string): Promise<Order | null> {
  const session = await getSession();
  if (!session) throw new Error('Sign in to check your order.');
  const { data, error } = await client()
    .from('orders')
    .select(orderColumns)
    .eq('request_key', requestId)
    .eq('created_by', session.user.id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function bookOrder(input: BookOrderInput): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const { data, error, status } = await client().rpc('book_order', {
      p_request: input.requestId,
      p_distributor: input.distributorId,
      p_retailer: input.retailerId,
      p_shop: input.shop,
      p_phone: input.phone,
      p_address: input.address,
      p_lines: input.lines,
      p_kind: input.kind,
      p_location: input.location ?? null,
    }).abortSignal(controller.signal);

    if (error) throw Object.assign(error, { status });
    if (typeof data !== 'string' || !data) throw new Error('Order confirmation was unavailable.');
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function bookFieldOrder(input: BookOrderInput): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const { data, error, status } = await client().rpc('book_field_order', {
      p_request: input.requestId,
      p_distributor: input.distributorId,
      p_retailer: input.retailerId,
      p_shop: input.shop,
      p_phone: input.phone,
      p_address: input.address,
      p_lines: input.lines,
      p_kind: input.kind,
      p_mix: input.mix ?? [],
      p_location: input.location ?? null,
    }).abortSignal(controller.signal);
    if (error) throw Object.assign(error, { status });
    if (typeof data !== 'string' || !data) throw new Error('Order confirmation was unavailable.');
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

function missingRpc(message: string, name: string) {
  return new RegExp(`${name}|schema cache|Could not find the function`, 'i').test(message);
}

function kolkataDayKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

function todayDistributorKey(userId: string) {
  return `pp.dist.${userId}.${kolkataDayKey()}`;
}

async function rpcText(name: 'save_order_note' | 'save_shop' | 'record_shop_visit' | 'mark_attendance' | 'set_today_distributor', args: Database['public']['Functions'][typeof name]['Args']) {
  const { data, error } = await client().rpc(name, args);
  if (error) throw error;
  if (typeof data !== 'string' || !data) throw new Error('The server did not confirm this.');
  return data;
}

export function saveOrderNote(orderId: string, note: string) {
  return rpcText('save_order_note', { p_order: orderId, p_note: note });
}

export function saveShop(input: {
  requestId: string;
  name: string;
  phone: string | null;
  area: string | null;
  address: string | null;
  distributorId: string | null;
}) {
  return rpcText('save_shop', {
    p_request: input.requestId,
    p_name: input.name,
    p_phone: input.phone,
    p_area: input.area,
    p_address: input.address,
    p_distributor: input.distributorId,
  });
}

export function recordShopVisit(input: {
  requestId: string;
  retailerId: string | null;
  shop: string | null;
  phone: string | null;
  note: string;
}) {
  return rpcText('record_shop_visit', {
    p_request: input.requestId,
    p_retailer: input.retailerId,
    p_shop: input.shop,
    p_phone: input.phone,
    p_note: input.note,
  });
}

type LooseRpc = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export async function recordShopNote(input: {
  requestId: string;
  retailerId: string | null;
  shop: string | null;
  phone: string | null;
  note: string;
  reason: string | null;
  location: OrderLocation | null;
}) {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('record_shop_visit', {
    p_request: input.requestId,
    p_retailer: input.retailerId,
    p_shop: input.shop,
    p_phone: input.phone,
    p_note: input.note,
    p_reason: input.reason,
    p_location: input.location,
  });
  if (error) {
    if (/schema cache|Could not find the function/i.test(error.message)) {
      const combined = [input.reason, input.note].filter(Boolean).join(': ');
      return recordShopVisit({ requestId: input.requestId, retailerId: input.retailerId, shop: input.shop, phone: input.phone, note: combined });
    }
    throw new Error(error.message);
  }
  if (typeof data !== 'string' || !data) throw new Error('The server did not confirm this.');
  return data;
}

export type TrackingConfig = {
  enabled: boolean;
  interval_minutes: number;
  min_distance_m: number;
  heartbeat_minutes: number;
  work_start: string;
  work_end: string;
  weekly_holiday: number | null;
  today: string;
  attendance: string | null;
  on_leave_today: boolean;
  reason?: string;
};

export type LocationPing = {
  id: string;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  at: string;
  source: 'background' | 'app_open' | 'heartbeat';
};

export async function getTrackingConfig(): Promise<TrackingConfig | null> {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('tracking_config', {});
  if (error) {
    if (missingRpc(error.message, 'tracking_config')) return null;
    throw new Error(error.message);
  }
  const raw = data as Partial<TrackingConfig> | null;
  if (!raw || typeof raw !== 'object') return null;
  return {
    enabled: raw.enabled === true,
    interval_minutes: Number(raw.interval_minutes) || 15,
    min_distance_m: Number.isFinite(Number(raw.min_distance_m)) ? Number(raw.min_distance_m) : 100,
    heartbeat_minutes: Number(raw.heartbeat_minutes) || 60,
    work_start: typeof raw.work_start === 'string' ? raw.work_start : '09:00',
    work_end: typeof raw.work_end === 'string' ? raw.work_end : '19:00',
    weekly_holiday: typeof raw.weekly_holiday === 'number' ? raw.weekly_holiday : null,
    today: typeof raw.today === 'string' ? raw.today : '',
    attendance: typeof raw.attendance === 'string' ? raw.attendance : null,
    on_leave_today: raw.on_leave_today === true,
    reason: typeof raw.reason === 'string' ? raw.reason : undefined,
  };
}

export async function sendLocationPings(pings: LocationPing[]): Promise<void> {
  const loose = client() as unknown as LooseRpc;
  const { error } = await loose.rpc('record_location_pings', { p_pings: pings });
  if (error) throw new Error(error.message);
}

export type TeamMember = {
  employee_id: string;
  name: string | null;
  code: string | null;
  attendance: string | null;
  count: number;
  first_at: string | null;
  last_at: string | null;
  latest: { lat: number; lng: number; accuracy_m: number | null; at: string } | null;
};

export async function getTeamLocations(): Promise<TeamMember[] | null> {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('team_locations', { p_day: null });
  if (error) {
    if (missingRpc(error.message, 'team_locations')) return null;
    throw new Error(error.message);
  }
  const team = (data as { team?: unknown } | null)?.team;
  return Array.isArray(team) ? (team as TeamMember[]) : [];
}

export function markAttendance(status: 'present' | 'unpaid_leave' | 'paid_leave') {
  return rpcText('mark_attendance', { p_status: status });
}

export async function getAttendance(employeeId: string, day: string): Promise<Attendance | null> {
  const { data, error } = await client()
    .from('attendance')
    .select('employee_id,day,status,market_visit')
    .eq('employee_id', employeeId)
    .eq('day', day)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function getAreas(): Promise<Area[]> {
  const { data, error } = await client().from('areas').select('id,name,distributor_id').order('name');
  if (error) throw error;
  return data ?? [];
}

export type City = { id: string; name: string };

/** Cities to filter by; null when the server has not been updated for cities yet. */
export async function getCities(): Promise<City[] | null> {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('list_cities', {});
  if (error) {
    if (missingRpc(error.message, 'list_cities')) return null;
    throw new Error(error.message);
  }
  return Array.isArray(data)
    ? data.filter((row): row is City => !!row && typeof row.id === 'string' && typeof row.name === 'string')
    : [];
}

export async function getCityAreas(cityId: string | null): Promise<string[]> {
  if (!cityId) {
    const areas = await getAreas();
    return [...new Set(areas.map(area => area.name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('list_city_areas', { p_city: cityId });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data.filter((name): name is string => typeof name === 'string') : [];
}

export async function listShopsIn(query: string, cityId: string | null, area: string): Promise<ShopListItem[]> {
  if (!cityId) return listShops(query, area);
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('list_shops_in_city', {
    p_query: query.trim() || null,
    p_city: cityId,
    p_area: area.trim() || null,
  });
  if (error) {
    if (missingRpc(error.message, 'list_shops_in_city')) return listShops(query, area);
    throw new Error(error.message);
  }
  return (Array.isArray(data) ? data : []).map((item: ShopListItem) => ({
    id: item.id,
    name: item.name,
    phone: item.phone,
    address: item.address,
    area: item.area,
    distributor_id: item.distributor_id,
    provisional: item.provisional,
    distributor_name: item.distributor_name,
  }));
}

export async function setShopCity(retailerId: string, cityId: string): Promise<void> {
  const loose = client() as unknown as LooseRpc;
  const { error } = await loose.rpc('set_shop_city', { p_retailer: retailerId, p_city: cityId });
  if (error) throw new Error(error.message);
}

export async function getMyEmployee(employeeId: string): Promise<EmployeeProfile | null> {
  const { data, error } = await client()
    .from('employees')
    .select('id,code,name,phone,joining_date,monthly_salary,daily_allowance,allowance_basis,monthly_target,work_start,work_end,weekly_holiday')
    .eq('id', employeeId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function getEmployeeNames(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await client().from('employees').select('id,name').order('name');
  if (error) throw error;
  return (data ?? []).map(row => ({ id: row.id, name: row.name }));
}

export async function getShopsByIds(ids: string[]): Promise<Retailer[]> {
  if (!ids.length) return [];
  const { data, error } = await client()
    .from('retailers')
    .select('id,name,phone,address,area,distributor_id,provisional')
    .in('id', ids);
  if (error) throw error;
  return data ?? [];
}

export async function getOrderLinesFor(orderIds: string[]): Promise<(OrderLine & { order_id: string })[]> {
  if (!orderIds.length) return [];
  const { data, error } = await client()
    .from('order_lines')
    .select('order_id,product_id,quantity,unit_price,delivered_quantity,added_by_role,added_by_name,original_unit_price,price_edited')
    .in('order_id', orderIds);
  if (error) throw error;
  return data ?? [];
}

export async function getOrderMixFor(orderIds: string[]): Promise<(MixLine & { order_id: string })[]> {
  if (!orderIds.length) return [];
  const { data, error } = await client()
    .from('order_mix_lines')
    .select('order_id,collection_name,quantity,unit_price,added_by_role,added_by_name,original_unit_price,price_edited')
    .in('order_id', orderIds);
  if (error) throw error;
  return data ?? [];
}

export async function fetchDaySheetRpc(day: string | null = null, status: 'open' | null = null): Promise<DaySheet | null> {
  const { data, error } = await client().rpc('day_sheet', status ? { p_day: day, p_status: status } : { p_day: day });
  if (error) {
    if (missingRpc(error.message, 'day_sheet')) return null;
    throw error;
  }
  if (!data || typeof data !== 'object') return null;
  return data;
}

export async function getOrderInbox(): Promise<InboxOrder[]> {
  const { data, error } = await client().rpc('order_inbox', { p_limit: 25 });
  if (!error && Array.isArray(data)) return data;
  if (error && !missingRpc(error.message, 'order_inbox')) throw error;
  const orders = await getOrders({ limit: 25 });
  const shopIds = orders.map(order => order.retailer_id).filter((id): id is string => Boolean(id));
  const orderIds = orders.map(order => order.id);
  const [shops, distributors, lines, mixes] = await Promise.all([
    getShopsByIds(shopIds),
    getDistributors().catch(() => []),
    getOrderLinesFor(orderIds).catch(() => []),
    getOrderMixFor(orderIds).catch(() => []),
  ]);
  const shopName = new Map(shops.map(shop => [shop.id, shop.name?.trim() || 'Shop']));
  const distributorName = new Map(distributors.map(item => [item.id, item.business_name || item.name]));
  return orders.map(order => {
    const units = lines.filter(line => line.order_id === order.id).reduce((sum, line) => sum + line.quantity, 0)
      + mixes.filter(line => line.order_id === order.id).reduce((sum, line) => sum + line.quantity, 0);
    return {
      id: order.id,
      kind: order.kind,
      status: order.status,
      created_at: order.created_at,
      shop: order.kind === 'replenishment'
        ? 'Stock order'
        : (order.retailer_id ? shopName.get(order.retailer_id) || 'Shop' : 'Shop'),
      distributor: order.distributor_id ? distributorName.get(order.distributor_id) ?? null : null,
      salesman: null,
      note: null,
      units,
      location: order.delivery_lat != null && order.delivery_lng != null
        ? { lat: Number(order.delivery_lat), lng: Number(order.delivery_lng), accuracy_m: order.delivery_accuracy_m, at: order.delivery_located_at ?? order.created_at }
        : null,
    };
  });
}

export async function getTodayDistributor(userId: string): Promise<{ id: string | null; where: 'server' | 'phone' | 'none' }> {
  const { data, error } = await client().rpc('my_today_distributor');
  if (!error && typeof data === 'string' && data) return { id: data, where: 'server' };
  if (error && !missingRpc(error.message, 'my_today_distributor')) throw error;
  const local = await SecureStore.getItemAsync(todayDistributorKey(userId), markerOptions).catch(() => null);
  return local ? { id: local, where: 'phone' } : { id: null, where: 'none' };
}

export async function setTodayDistributor(userId: string, distributorId: string): Promise<'server' | 'phone'> {
  const { error } = await client().rpc('set_today_distributor', { p_distributor: distributorId });
  if (!error) {
    await SecureStore.setItemAsync(todayDistributorKey(userId), distributorId, markerOptions).catch(() => undefined);
    return 'server';
  }
  if (missingRpc(error.message, 'set_today_distributor')) {
    await SecureStore.setItemAsync(todayDistributorKey(userId), distributorId, markerOptions);
    return 'phone';
  }
  throw error;
}

function pendingKey(userId: string) {
  return `praypure.pending-order.${userId}`;
}

const markerOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
let lastMarkerChange = Promise.resolve();

function changeMarker(mutate: () => Promise<void>): Promise<void> {
  const pendingChange = lastMarkerChange.then(mutate);
  lastMarkerChange = pendingChange.catch(() => {});
  return pendingChange;
}

export async function getPendingOrder(userId: string): Promise<string | null> {
  if (!(await SecureStore.isAvailableAsync())) {
    throw new Error('Secure order recovery storage is unavailable.');
  }
  return SecureStore.getItemAsync(pendingKey(userId), markerOptions);
}

export async function setPendingOrder(userId: string, requestId: string): Promise<void> {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(requestId)) {
    throw new Error('Invalid order request ID.');
  }
  await changeMarker(async () => {
    const existing = await getPendingOrder(userId);
    if (existing && existing !== requestId) throw new Error('Verify the previous order before booking another.');
    if (!existing) await SecureStore.setItemAsync(pendingKey(userId), requestId, markerOptions);
  });
}

export async function clearPendingOrder(userId: string, requestId: string): Promise<void> {
  await changeMarker(async () => {
    if (await getPendingOrder(userId) === requestId) {
      await SecureStore.deleteItemAsync(pendingKey(userId), markerOptions);
    }
  });
}

function asBeatShop(value: unknown): BeatShop | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<BeatShop>;
  if (typeof row.id !== 'string' || !row.id) return null;
  return {
    id: row.id,
    name: row.name ? String(row.name) : null,
    phone: row.phone ? String(row.phone) : null,
    area: row.area ? String(row.area) : null,
    address: row.address ? String(row.address) : null,
    distributor_id: row.distributor_id ? String(row.distributor_id) : null,
    note: row.note ? String(row.note) : null,
    reason: row.reason ? String(row.reason) : null,
    lat: typeof row.lat === 'number' ? row.lat : null,
    lng: typeof row.lng === 'number' ? row.lng : null,
    accuracy_m: typeof row.accuracy_m === 'number' ? row.accuracy_m : null,
  };
}

export async function getBeat(): Promise<BeatList | null> {
  const { data, error } = await client().rpc('my_beat');
  if (error) {
    if (missingRpc(error.message, 'my_beat')) return null;
    throw error;
  }
  const body = data && typeof data === 'object' ? data : { due: [], open: [] };
  const due = Array.isArray(body.due) ? body.due.map(asBeatShop).filter((row): row is BeatShop => Boolean(row)) : [];
  const open = Array.isArray(body.open) ? body.open.map(asBeatShop).filter((row): row is BeatShop => Boolean(row)) : [];
  return { due, open };
}

export async function nearbyShops(point: { latitude: number; longitude: number }): Promise<NearbyShop[] | null> {
  const { data, error } = await client().rpc('nearby_shops', {
    p_latitude: point.latitude,
    p_longitude: point.longitude,
  });
  if (error) {
    if (missingRpc(error.message, 'nearby_shops')) return null;
    throw error;
  }
  return (data ?? []).map(item => ({
    id: item.id,
    name: item.name,
    phone: item.phone,
    address: item.address,
    area: item.area,
    distributor_id: item.distributor_id,
    provisional: item.provisional,
    distributor_name: item.distributor_name,
    distance_m: Number(item.distance_m) || 0,
  }));
}

async function savePin(name: 'pin_shop' | 'pin_order_shop', args: Database['public']['Functions'][typeof name]['Args']) {
  const { error } = await client().rpc(name, args);
  if (error && !missingRpc(error.message, name)) throw error;
}

export function pinShop(retailerId: string, point: { latitude: number; longitude: number }) {
  return savePin('pin_shop', { p_retailer: retailerId, p_latitude: point.latitude, p_longitude: point.longitude });
}

export function pinOrderShop(orderId: string, point: { latitude: number; longitude: number }) {
  return savePin('pin_order_shop', { p_order: orderId, p_latitude: point.latitude, p_longitude: point.longitude });
}

export async function recordCheckIn(
  userId: string,
  point: { latitude: number; longitude: number; requestId: string },
): Promise<void> {
  const session = await getSession();
  if (session?.user.id !== userId) throw new Error('Sign in again to submit this check-in.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const { data, error } = await client().rpc('record_gps_checkin', {
      p_latitude: point.latitude,
      p_longitude: point.longitude,
      p_request: point.requestId,
    }).abortSignal(controller.signal);
    if (error) throw new Error(error.message);
    if (!data) throw new Error('The server did not confirm the check-in.');
  } finally {
    clearTimeout(timeout);
  }
}

export type MyPay = {
  employee: { name: string; monthly_salary: number; daily_allowance: number; allowance_basis: 'attendance' | 'market' } | null;
  month?: string;
  present_days?: number;
  market_days?: number;
  payable_days?: number;
  earned_allowance?: number;
  allowance_paid?: number;
  allowance_remaining?: number;
  paid_this_month: number;
  payments: { id: string; paid_on: string | null; amount: number; category: string; notes: string | null; edited_at?: string | null }[];
};

/** Name for the Home greeting. Null when the server has no name or is an older version. */
export async function getMyDisplayName(): Promise<string | null> {
  const { data, error } = await client().rpc('my_display_name');
  if (error) return null;
  return typeof data === 'string' && data ? data : null;
}

export async function getMyPay(): Promise<MyPay> {
  const { data, error } = await client().rpc('my_pay');
  if (error) throw error;
  const pay = (data ?? {}) as Partial<MyPay>;
  return {
    employee: pay.employee ?? null,
    month: pay.month ? String(pay.month) : undefined,
    present_days: pay.present_days != null ? Number(pay.present_days) : undefined,
    market_days: pay.market_days != null ? Number(pay.market_days) : undefined,
    payable_days: pay.payable_days != null ? Number(pay.payable_days) : undefined,
    earned_allowance: pay.earned_allowance != null ? Number(pay.earned_allowance) : undefined,
    allowance_paid: pay.allowance_paid != null ? Number(pay.allowance_paid) : undefined,
    allowance_remaining: pay.allowance_remaining != null ? Number(pay.allowance_remaining) : undefined,
    paid_this_month: Number(pay.paid_this_month ?? 0),
    payments: (pay.payments ?? []).map(row => ({
      ...row,
      amount: Number(row.amount),
      edited_at: row.edited_at ? String(row.edited_at) : null,
    })),
  };
}

export type AdminRosterDistributor = {
  id: string;
  code: string;
  name: string;
  business_name: string | null;
  phone: string | null;
  address: string | null;
  territory: string | null;
  started_on: string | null;
  credit_days: number | null;
  active: boolean;
  areas: string[];
  salesmen: string[];
};

export type AdminRosterSalesman = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  joining_date: string | null;
  monthly_salary: number;
  daily_allowance: number;
  allowance_basis: string | null;
  monthly_target: number | null;
  work_start: string | null;
  work_end: string | null;
  weekly_holiday: number | null;
  distributors: string[];
  areas: string[];
};

export type AdminRoster = {
  distributors: AdminRosterDistributor[];
  salesmen: AdminRosterSalesman[];
};

export async function getAdminRoster(): Promise<AdminRoster> {
  const { data, error } = await client().rpc('admin_roster');
  if (error) throw error;
  const raw = (data ?? {}) as Partial<AdminRoster>;
  return {
    distributors: Array.isArray(raw.distributors) ? raw.distributors : [],
    salesmen: Array.isArray(raw.salesmen) ? raw.salesmen.map(s => ({
      ...s,
      monthly_salary: Number(s.monthly_salary ?? 0),
      daily_allowance: Number(s.daily_allowance ?? 0),
      monthly_target: s.monthly_target != null ? Number(s.monthly_target) : null,
    })) : [],
  };
}

export type AttendanceDaySummary = {
  day: string;
  status: string | null;
  order_count: number;
  pending_count: number;
  not_delivered_count: number;
  partially_delivered_count: number;
  delivered_count: number;
  units: number;
  delivered_units: number;
  net_sales: number;
  delivered_sales: number;
};

export type AttendanceMonth = {
  month: string;
  today: string;
  today_orders: number;
  today_pending: number;
  today_not_delivered: number;
  today_partially_delivered: number;
  today_delivered: number;
  today_units: number;
  today_delivered_units: number;
  today_sales: number;
  today_delivered_sales: number;
  monthly_target: number | null;
  days: AttendanceDaySummary[];
};

export async function getMyAttendanceMonth(month?: string | null): Promise<AttendanceMonth> {
  const { data, error } = await client().rpc('my_attendance_month', { p_month: month ?? null });
  if (error) throw error;
  const raw = (data ?? {}) as Partial<AttendanceMonth>;
  return {
    month: typeof raw.month === 'string' ? raw.month : '',
    today: typeof raw.today === 'string' ? raw.today : '',
    today_orders: Number(raw.today_orders ?? 0),
    today_pending: Number(raw.today_pending ?? 0),
    today_not_delivered: Number(raw.today_not_delivered ?? 0),
    today_partially_delivered: Number(raw.today_partially_delivered ?? 0),
    today_delivered: Number(raw.today_delivered ?? 0),
    today_units: Number(raw.today_units ?? 0),
    today_delivered_units: Number(raw.today_delivered_units ?? 0),
    today_sales: Number(raw.today_sales ?? 0),
    today_delivered_sales: Number(raw.today_delivered_sales ?? 0),
    monthly_target: raw.monthly_target != null ? Number(raw.monthly_target) : null,
    days: Array.isArray(raw.days)
      ? raw.days.map(row => ({
        day: String(row.day),
        status: row.status ? String(row.status) : null,
        order_count: Number(row.order_count ?? 0),
        pending_count: Number(row.pending_count ?? 0),
        not_delivered_count: Number(row.not_delivered_count ?? 0),
        partially_delivered_count: Number(row.partially_delivered_count ?? 0),
        delivered_count: Number(row.delivered_count ?? 0),
        units: Number(row.units ?? 0),
        delivered_units: Number(row.delivered_units ?? 0),
        net_sales: Number(row.net_sales ?? 0),
        delivered_sales: Number(row.delivered_sales ?? 0),
      }))
      : [],
  };
}

export type StockOrderStatus = 'submitted' | 'received' | 'fulfilled' | 'cancelled';

export type StockOrderLine = {
  id?: string;
  product_id: string;
  collection: string;
  fragrance: string;
  sku: string;
  requested_unit: 'box' | 'dozen';
  requested_qty: number;
  units: number;
  unit_price: number;
  default_price?: number | null;
  price_edited?: boolean;
};

export type StockOrderHistoryItem = {
  id: string;
  event: string;
  from_status: string | null;
  to_status: string;
  changed_by_name: string | null;
  changed_by_role: string | null;
  note: string | null;
  created_at: string;
};

export type StockOrder = {
  id: string;
  order_number: string;
  distributor_id: string;
  distributor_name: string;
  distributor_phone?: string | null;
  distributor_territory?: string | null;
  status: StockOrderStatus;
  note: string | null;
  created_at: string;
  edited_at: string | null;
  edit_count: number;
  received_at: string | null;
  fulfilled_at: string | null;
  status_changed_at: string | null;
  status_changed_by: string | null;
  status_note: string | null;
  placed_by_admin?: boolean;
  placed_by_name?: string | null;
  placed_by_role?: string | null;
  line_count: number;
  units: number;
  total: number;
  lines: StockOrderLine[];
  history: StockOrderHistoryItem[];
};

export type AdminStockOrdersResult = {
  total_count: number;
  has_more: boolean;
  limit: number;
  offset: number;
  locations?: { id: string; name: string; kind: string; code?: string; active?: boolean }[];
  distributors: { id: string; name: string; territory: string | null }[];
  orders: StockOrder[];
};

function normStockOrder(raw: Partial<StockOrder>): StockOrder {
  const lines = Array.isArray(raw.lines)
    ? raw.lines.map(line => ({
      id: line.id ? String(line.id) : undefined,
      product_id: String(line.product_id),
      collection: cleanLabel(line.collection),
      fragrance: cleanLabel(line.fragrance),
      sku: cleanLabel(line.sku),
      requested_unit: (line.requested_unit === 'dozen' ? 'dozen' : 'box') as 'box' | 'dozen',
      requested_qty: Number(line.requested_qty ?? 0),
      units: Number(line.units ?? 0),
      unit_price: Number(line.unit_price ?? 0),
      default_price: line.default_price != null ? Number(line.default_price) : null,
      price_edited: Boolean(line.price_edited),
    }))
    : [];
  const history = Array.isArray(raw.history)
    ? raw.history.map(h => ({
      id: String(h.id ?? ''),
      event: String(h.event ?? ''),
      from_status: h.from_status ? String(h.from_status) : null,
      to_status: String(h.to_status ?? ''),
      changed_by_name: h.changed_by_name ? String(h.changed_by_name) : null,
      changed_by_role: h.changed_by_role ? String(h.changed_by_role) : null,
      note: h.note ? String(h.note) : null,
      created_at: String(h.created_at ?? ''),
    }))
    : [];
  const rawStatus = String(raw.status ?? 'submitted');
  const status: StockOrderStatus = (
    rawStatus === 'received' || rawStatus === 'fulfilled' || rawStatus === 'cancelled'
      ? rawStatus
      : 'submitted'
  );
  return {
    id: String(raw.id ?? ''),
    order_number: String(raw.order_number ?? ''),
    distributor_id: String(raw.distributor_id ?? ''),
    distributor_name: String(raw.distributor_name ?? ''),
    distributor_phone: raw.distributor_phone ? String(raw.distributor_phone) : null,
    distributor_territory: raw.distributor_territory ? String(raw.distributor_territory) : null,
    status,
    note: raw.note ? String(raw.note) : null,
    created_at: String(raw.created_at ?? ''),
    edited_at: raw.edited_at ? String(raw.edited_at) : null,
    edit_count: Number(raw.edit_count ?? 0),
    received_at: raw.received_at ? String(raw.received_at) : null,
    fulfilled_at: raw.fulfilled_at ? String(raw.fulfilled_at) : null,
    status_changed_at: raw.status_changed_at ? String(raw.status_changed_at) : null,
    status_changed_by: raw.status_changed_by ? String(raw.status_changed_by) : null,
    status_note: raw.status_note ? String(raw.status_note) : null,
    placed_by_admin: Boolean(raw.placed_by_admin || raw.placed_by_role === 'admin'),
    placed_by_name: raw.placed_by_name ? String(raw.placed_by_name) : null,
    placed_by_role: raw.placed_by_role ? String(raw.placed_by_role) : null,
    line_count: Number(raw.line_count ?? lines.length),
    units: Number(raw.units ?? 0),
    total: Number(raw.total ?? 0),
    lines,
    history,
  };
}

export async function placeStockOrder(input: {
  requestId: string;
  lines: { product_id: string; unit: 'box' | 'dozen'; quantity: number; unit_price?: number | null; save_rate?: boolean }[];
  note?: string | null;
  distributorId?: string | null;
}): Promise<{ id: string; order_number: string; status: string; units: number; total: number; placed_by_admin?: boolean }> {
  const { data, error } = await client().rpc('place_stock_order', {
    p_request: input.requestId,
    p_lines: input.lines,
    p_note: input.note?.trim() || null,
    p_distributor: input.distributorId ?? null,
  });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('Stock order confirmation was unavailable.');
  return {
    id: String(data.id),
    order_number: String(data.order_number ?? ''),
    status: String(data.status ?? 'submitted'),
    units: Number(data.units ?? 0),
    total: Number(data.total ?? 0),
    placed_by_admin: Boolean((data as Record<string, unknown>).placed_by_admin),
  };
}

export async function editStockOrder(input: {
  orderId: string;
  lines: { product_id: string; unit: 'box' | 'dozen'; quantity: number; unit_price?: number | null; save_rate?: boolean }[];
  note?: string | null;
  reason?: string | null;
}): Promise<{ id: string; order_number: string; status: string; edited_at: string; edit_count: number; units: number; total: number }> {
  const { data, error } = await client().rpc('edit_stock_order', {
    p_order: input.orderId,
    p_lines: input.lines,
    p_note: input.note?.trim() || null,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('Could not save stock order edits.');
  return {
    id: String(data.id),
    order_number: String(data.order_number ?? ''),
    status: String(data.status ?? 'submitted'),
    edited_at: String(data.edited_at ?? ''),
    edit_count: Number(data.edit_count ?? 1),
    units: Number(data.units ?? 0),
    total: Number(data.total ?? 0),
  };
}

export async function cancelStockOrder(orderId: string, reason?: string | null): Promise<{ id: string; order_number: string; status: string; changed: boolean }> {
  const { data, error } = await client().rpc('cancel_stock_order', {
    p_order: orderId,
    p_reason: reason?.trim() || null,
  });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('Could not cancel stock order.');
  return {
    id: String(data.id),
    order_number: String(data.order_number ?? ''),
    status: String(data.status ?? 'cancelled'),
    changed: data.changed === true,
  };
}

export async function getMyStockOrders(limit = 50, distributorId: string | null = null): Promise<StockOrder[]> {
  const { data, error } = await client().rpc('my_stock_orders', {
    p_limit: limit,
    p_distributor: distributorId,
  });
  if (error) throw error;
  return Array.isArray(data) ? data.map(item => normStockOrder(item as Partial<StockOrder>)) : [];
}

export async function getAdminStockOrders(filters?: {
  status?: string | null;
  distributorId?: string | null;
  from?: string | null;
  to?: string | null;
  limit?: number;
  offset?: number;
}): Promise<AdminStockOrdersResult> {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('admin_stock_orders', {
    p_status: filters?.status ?? null,
    p_distributor: filters?.distributorId ?? null,
    p_from: filters?.from ?? null,
    p_to: filters?.to ?? null,
    p_limit: filters?.limit ?? 25,
    p_offset: filters?.offset ?? 0,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Partial<AdminStockOrdersResult>;
  const orders = Array.isArray(raw.orders) ? raw.orders.map(item => normStockOrder(item as Partial<StockOrder>)) : [];
  const totalCount = Number(raw.total_count ?? orders.length);
  const offset = Number(raw.offset ?? filters?.offset ?? 0);
  const limit = Number(raw.limit ?? filters?.limit ?? 25);
  return {
    total_count: totalCount,
    has_more: typeof raw.has_more === 'boolean' ? raw.has_more : offset + orders.length < totalCount,
    limit,
    offset,
    locations: Array.isArray(raw.locations) ? raw.locations : undefined,
    distributors: Array.isArray(raw.distributors)
      ? raw.distributors.map(d => ({ id: String(d.id), name: String(d.name), territory: d.territory ? String(d.territory) : null }))
      : [],
    orders,
  };
}

export type PagedMyOrdersResult = {
  role: string;
  from: string;
  to: string;
  status: string;
  total_count: number;
  has_more: boolean;
  limit: number;
  offset: number;
  summary: DaySheetSummary;
  orders: InboxOrder[];
};

export async function listMyOrders(filters: {
  from?: string | null;
  to?: string | null;
  status?: 'all' | 'open' | 'pending' | 'partially_delivered' | 'delivered' | 'delivered_history' | 'cancelled' | string;
  query?: string | null;
  limit?: number;
  offset?: number;
} = {}): Promise<PagedMyOrdersResult> {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('list_my_orders', {
    p_from: filters.from || null,
    p_to: filters.to || null,
    p_status: filters.status || 'all',
    p_query: filters.query?.trim() || null,
    p_limit: filters.limit ?? 25,
    p_offset: filters.offset ?? 0,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Partial<PagedMyOrdersResult>;
  const orders = Array.isArray(raw.orders) ? raw.orders : [];
  const totalCount = Number(raw.total_count ?? orders.length);
  const offset = Number(raw.offset ?? filters.offset ?? 0);
  const limit = Number(raw.limit ?? filters.limit ?? 25);
  const s = (raw.summary ?? {}) as Partial<DaySheetSummary>;
  return {
    role: String(raw.role ?? ''),
    from: String(raw.from ?? ''),
    to: String(raw.to ?? ''),
    status: String(raw.status ?? 'all'),
    total_count: totalCount,
    has_more: typeof raw.has_more === 'boolean' ? raw.has_more : offset + orders.length < totalCount,
    limit,
    offset,
    summary: {
      orders: Number(s.orders ?? 0),
      pending: Number(s.pending ?? 0),
      not_delivered: Number(s.not_delivered ?? 0),
      partially_delivered: Number(s.partially_delivered ?? 0),
      delivered: Number(s.delivered ?? 0),
      cancelled_or_declined: Number(s.cancelled_or_declined ?? 0),
      units: Number(s.units ?? 0),
      delivered_units: Number(s.delivered_units ?? 0),
      pending_units: Number(s.pending_units ?? 0),
      amount: Number(s.amount ?? 0),
      delivered_amount: Number(s.delivered_amount ?? 0),
      pending_amount: Number(s.pending_amount ?? 0),
    },
    orders,
  };
}

export async function updateAdminStockOrderStatus(
  orderId: string,
  action: 'receive' | 'fulfil' | 'undo_fulfil' | 'cancel',
  reason?: string | null,
  options?: { sourceLocationId?: string | null; challanRef?: string | null },
): Promise<{ id: string; order_number: string; status: string; changed: boolean }> {
  const loose = client() as unknown as LooseRpc;
  const payload: Record<string, unknown> = {
    p_order: orderId,
    p_action: action,
    p_reason: reason?.trim() || null,
  };
  if (options?.sourceLocationId) payload.p_source_location = options.sourceLocationId;
  if (options?.challanRef?.trim()) payload.p_challan_ref = options.challanRef.trim();
  const { data, error } = await loose.rpc('admin_stock_order_status', payload);
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object') throw new Error('Could not update stock order status.');
  const raw = data as Record<string, unknown>;
  return {
    id: String(raw.id ?? ''),
    order_number: String(raw.order_number ?? ''),
    status: String(raw.status ?? ''),
    changed: raw.changed === true,
  };
}

export type DistributorPeriodTotals = {
  orders: number;
  delivered: number;
  pending: number;
  not_delivered: number;
  partially_delivered: number;
  units: number;
  delivered_units: number;
  pending_units: number;
  amount: number;
  delivered_amount: number;
  pending_amount: number;
};

export type DistributorProfile = {
  today: string;
  password_needs_change: boolean;
  pending_stock_orders: number;
  distributor: {
    id: string;
    code: string;
    name: string;
    business_name: string | null;
    phone: string | null;
    address: string | null;
    territory: string | null;
    started_on: string | null;
    credit_days: number | null;
    areas: string[];
  };
  totals: {
    today: DistributorPeriodTotals;
    month: DistributorPeriodTotals;
    year: DistributorPeriodTotals;
  };
  stock: {
    total_skus: number;
    in_stock_skus: number;
    total_units: number;
    low_stock_skus: number;
    out_of_stock_skus: number;
  };
};

function normPeriod(raw?: Partial<DistributorPeriodTotals>): DistributorPeriodTotals {
  const orders = Number(raw?.orders ?? 0);
  const delivered = Number(raw?.delivered ?? 0);
  const pending = Number(raw?.pending ?? 0);
  const partially_delivered = Number(raw?.partially_delivered ?? 0);
  const not_delivered = raw?.not_delivered != null
    ? Number(raw.not_delivered)
    : Math.max(0, pending - partially_delivered);
  const units = Number(raw?.units ?? 0);
  const delivered_units = Number(raw?.delivered_units ?? 0);
  const pending_units = raw?.pending_units != null
    ? Number(raw.pending_units)
    : Math.max(0, units - delivered_units);
  const amount = Number(raw?.amount ?? 0);
  const delivered_amount = Number(raw?.delivered_amount ?? 0);
  const pending_amount = raw?.pending_amount != null
    ? Number(raw.pending_amount)
    : Math.max(0, amount - delivered_amount);
  return {
    orders,
    delivered,
    pending,
    not_delivered,
    partially_delivered,
    units,
    delivered_units,
    pending_units,
    amount,
    delivered_amount,
    pending_amount,
  };
}

export async function getMyDistributorProfile(distributorId: string | null = null): Promise<DistributorProfile> {
  const { data, error } = await client().rpc('my_distributor_profile', { p_distributor: distributorId });
  if (error) throw error;
  const raw = (data ?? {}) as Partial<DistributorProfile>;
  if (!raw.distributor) throw new Error('Distributor profile was unavailable.');
  return {
    today: typeof raw.today === 'string' ? raw.today : '',
    password_needs_change: raw.password_needs_change === true,
    pending_stock_orders: Number(raw.pending_stock_orders ?? 0),
    distributor: {
      ...raw.distributor,
      credit_days: raw.distributor.credit_days != null ? Number(raw.distributor.credit_days) : null,
      areas: Array.isArray(raw.distributor.areas) ? raw.distributor.areas : [],
    },
    totals: {
      today: normPeriod(raw.totals?.today),
      month: normPeriod(raw.totals?.month),
      year: normPeriod(raw.totals?.year),
    },
    stock: {
      total_skus: Number(raw.stock?.total_skus ?? 0),
      in_stock_skus: Number(raw.stock?.in_stock_skus ?? 0),
      total_units: Number(raw.stock?.total_units ?? 0),
      low_stock_skus: Number(raw.stock?.low_stock_skus ?? 0),
      out_of_stock_skus: Number(raw.stock?.out_of_stock_skus ?? 0),
    },
  };
}

export type SalesmanVisitDay = {
  day: string;
  employee_id: string;
  salesman_name: string;
  orders_count: number;
  visits_count: number;
  new_shops_count: number;
  selected_day: boolean;
};

export type DistributorVisitDays = {
  month: string;
  days: SalesmanVisitDay[];
};

export async function getDistributorSalesmanVisitDays(
  month?: string | null,
  distributorId: string | null = null,
): Promise<DistributorVisitDays> {
  const { data, error } = await client().rpc('distributor_salesman_visit_days', {
    p_month: month ?? null,
    p_distributor: distributorId,
  });
  if (error) throw error;
  const raw = (data ?? {}) as Partial<DistributorVisitDays>;
  return {
    month: typeof raw.month === 'string' ? raw.month : '',
    days: Array.isArray(raw.days)
      ? raw.days.map(row => ({
        day: String(row.day),
        employee_id: String(row.employee_id),
        salesman_name: String(row.salesman_name),
        orders_count: Number(row.orders_count ?? 0),
        visits_count: Number(row.visits_count ?? 0),
        new_shops_count: Number(row.new_shops_count ?? 0),
        selected_day: row.selected_day === true,
      }))
      : [],
  };
}

export type PasswordStatus = {
  must_change_password: boolean;
  password_reset_at: string | null;
};

export async function getMyPasswordStatus(): Promise<PasswordStatus> {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('my_password_status', {});
  if (error) {
    if (missingRpc(error.message, 'my_password_status')) {
      return { must_change_password: false, password_reset_at: null };
    }
    throw new Error(error.message);
  }
  const raw = (data ?? {}) as Partial<PasswordStatus>;
  return {
    must_change_password: raw.must_change_password === true,
    password_reset_at: typeof raw.password_reset_at === 'string' ? raw.password_reset_at : null,
  };
}

export async function changeMyPassword(currentPassword: string, newPassword: string): Promise<void> {
  const session = await getSession();
  const email = session?.user.email;
  if (!email) throw new Error('Sign in again before changing your password.');
  const { error: verifyErr } = await client().auth.signInWithPassword({ email, password: currentPassword });
  if (verifyErr) throw new Error('Current password is incorrect.');
  const { error: updateErr } = await client().auth.updateUser({ password: newPassword });
  if (updateErr) throw updateErr;
  const loose = client() as unknown as LooseRpc;
  await loose.rpc('mark_password_changed', {}).then(() => undefined, () => undefined);
}