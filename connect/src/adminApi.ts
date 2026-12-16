import { normalizeCatalogueRows, supabase, type CatalogueItem, type OrderDelivery } from './api';

type LooseRpc = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('Set the Supabase URL and publishable key to use this app.');
  const loose = supabase as unknown as LooseRpc;
  const { data, error } = await loose.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

export type AdminPeriodMetrics = {
  orders: number;
  booked: number;
  delivered: number;
  pending_amount?: number;
  delivered_count: number;
  pending_count?: number;
  not_delivered_count?: number;
  partially_delivered_count?: number;
  units?: number;
  delivered_units?: number;
  pending_units?: number;
  stock_orders_count: number;
  stock_orders_total: number;
};

export type AdminPrimaryPeriodMetrics = {
  booked_orders: number;
  booked_units: number;
  booked_amount: number;
  fulfilled_orders: number;
  fulfilled_units: number;
  fulfilled_amount: number;
  pending_orders: number;
  pending_units: number;
  pending_amount: number;
};

export type CompanyStockValuationCollection = {
  collection_id: string;
  collection: string;
  units: number;
  unit_price: number | null;
  mrp: number;
  cost_price: number | null;
  value: number;
  cost_missing: boolean;
};

export type CompanyStockValuationLocation = {
  location_id: string;
  location_name: string;
  kind: StockLocationKind;
  units: number;
  value: number;
};

export type CompanyStockValuation = {
  basis: 'mrp' | 'cost';
  basis_label: string;
  total_units: number;
  total_value: number;
  cost_missing_skus: number;
  by_collection: CompanyStockValuationCollection[];
  by_location: CompanyStockValuationLocation[];
};

export type AdminDashboardSummary = {
  today_ist: string;
  generated_at: string;
  sales: {
    today: AdminPeriodMetrics;
    month: AdminPeriodMetrics;
    year: AdminPeriodMetrics;
  };
  secondary?: {
    today: AdminPeriodMetrics;
    month: AdminPeriodMetrics;
    year: AdminPeriodMetrics;
  };
  primary?: {
    today: AdminPrimaryPeriodMetrics;
    month: AdminPrimaryPeriodMetrics;
    year: AdminPrimaryPeriodMetrics;
  };
  stock_valuation?: CompanyStockValuation;
  alerts: {
    pending_stock_orders: number;
    pending_stock_value: number;
    aging_retail_orders: number;
    company_low: number;
    company_out: number;
    distributor_low: number;
    distributor_out: number;
  };
  hygiene: {
    active_skus: number;
    provisional_shops: number;
    starter_passwords: number;
    distributors_total: number;
    distributors_no_login: number;
  };
  distributors: { id: string; name: string; territory: string | null }[];
  pending_stock_preview: {
    id: string;
    order_number: string;
    status: string;
    distributor_id: string;
    distributor_name: string;
    line_count: number;
    units: number;
    total: number;
    created_at: string;
    edited_at: string | null;
    placed_by_admin?: boolean;
  }[];
  team_today: {
    employee_id: string;
    name: string;
    attendance: string;
    today_orders: number;
    today_sales: number;
    last_ping_at: string | null;
  }[];
  recent_audit: AdminAuditLog[];
};

export function adminDashboardSummary(distributorId: string | null = null) {
  return rpc<AdminDashboardSummary>('admin_dashboard_summary', { p_distributor: distributorId });
}

// ── Orders ────────────────────────────────────────────────────────────────────

export type AdminOrderSummaryRow = {
  id: string;
  status: string;
  created_at: string;
  delivered_at: string | null;
  retailer_id: string | null;
  shop_name: string;
  shop_area: string | null;
  shop_phone: string | null;
  distributor_id: string | null;
  distributor_name: string | null;
  distributor_phone: string | null;
  salesman_name: string | null;
  field_note: string | null;
  status_note: string | null;
  line_count: number;
  units: number;
  delivered_units?: number;
  subtotal: number;
  discount: number;
  net_total: number;
  delivered_amount?: number;
  free_value: number;
  has_free: boolean;
  has_price_edit: boolean;
  was_adjusted: boolean;
  edit_count: number;
};

export type AdminOrdersResponse = {
  total_count: number;
  summary: {
    orders: number;
    active_orders: number;
    pending_count?: number;
    not_delivered_count?: number;
    partially_delivered_count?: number;
    units: number;
    delivered_units?: number;
    net_total: number;
    delivered_count: number;
    delivered_total: number;
    pending_total?: number;
    free_value: number;
  };
  orders: AdminOrderSummaryRow[];
};

export function adminListOrders(filters: {
  from?: string | null;
  to?: string | null;
  status?: string | null;
  distributorId?: string | null;
  salesmanId?: string | null;
  cityId?: string | null;
  area?: string | null;
  query?: string | null;
  priceEdited?: boolean;
  freeOnly?: boolean;
  discountOnly?: boolean;
  adjustedOnly?: boolean;
  agingOnly?: boolean;
  limit?: number;
  offset?: number;
} = {}) {
  return rpc<AdminOrdersResponse>('admin_list_orders', {
    p_from: filters.from || null,
    p_to: filters.to || null,
    p_status: filters.status || null,
    p_distributor: filters.distributorId || null,
    p_salesman: filters.salesmanId || null,
    p_city: filters.cityId || null,
    p_area: filters.area || null,
    p_query: filters.query?.trim() || null,
    p_price_edited: Boolean(filters.priceEdited),
    p_free_only: Boolean(filters.freeOnly),
    p_discount_only: Boolean(filters.discountOnly),
    p_adjusted_only: Boolean(filters.adjustedOnly),
    p_aging_only: Boolean(filters.agingOnly),
    p_limit: filters.limit ?? 25,
    p_offset: filters.offset ?? 0,
  });
}

export type AdminOrderDetailLine = {
  id: string;
  product_id: string;
  sku: string | null;
  collection_name: string;
  fragrance: string | null;
  quantity: number;
  delivered_quantity: number;
  unit_price: number;
  original_unit_price: number | null;
  price_edited?: boolean;
  added_by_role: string | null;
  added_by_name: string | null;
};

export type AdminOrderDetailMix = {
  id: string;
  collection_name: string;
  quantity: number;
  delivered_quantity: number;
  unit_price: number;
  original_unit_price: number | null;
  price_edited?: boolean;
  added_by_role: string | null;
  added_by_name: string | null;
};

export type AdminOrderDetail = {
  id: string;
  kind: string;
  status: string;
  created_at: string;
  delivered_at: string | null;
  discount: number;
  field_note: string | null;
  status_note: string | null;
  delivery_address: string | null;
  retailer_id: string | null;
  shop_name: string;
  shop_owner_name: string | null;
  shop_area: string | null;
  shop_phone: string | null;
  distributor_id: string | null;
  distributor_name: string | null;
  distributor_phone: string | null;
  employee_id: string | null;
  salesman_name: string | null;
  location: { lat: number; lng: number; accuracy_m: number | null; at: string | null } | null;
  lines: AdminOrderDetailLine[];
  mix: AdminOrderDetailMix[];
  deliveries?: OrderDelivery[];
  history: {
    id: string;
    event: string;
    from_status: string | null;
    to_status: string | null;
    changed_by_name: string | null;
    changed_by_role: string | null;
    reason?: string | null;
    note?: string | null;
    created_at: string;
  }[];
  line_changes: {
    id: string;
    change: string;
    label: string | null;
    old_quantity: number | null;
    new_quantity: number | null;
    old_price: number | null;
    new_price: number | null;
    free: boolean;
    changed_by_name: string | null;
    changed_by_role: string | null;
    created_at: string;
  }[];
};

export function adminGetOrderDetail(orderId: string) {
  return rpc<AdminOrderDetail>('admin_get_order_detail', { p_order: orderId });
}

// ── Company & Contractor Stock ────────────────────────────────────────────────

export type StockLocationKind = 'company_warehouse' | 'contractor' | 'transit';

export type AdminStockLocation = {
  id: string;
  code: string;
  name: string;
  kind: StockLocationKind;
  contact_person: string | null;
  phone: string | null;
  city: string | null;
  address: string | null;
  arrangement: string | null;
  gstin: string | null;
  notes: string | null;
  active: boolean;
  sku_count: number;
  total_units: number;
};

export type CompanyStockSku = {
  product_id: string;
  sku: string;
  collection_id: string;
  collection: string;
  fragrance: string;
  mrp?: number;
  cost_price?: number | null;
  distributor_price: number;
  valuation_unit_price?: number | null;
  valuation_amount?: number;
  owned: number;
  at_warehouse: number;
  at_contractors: number;
  reserved: number;
  atp: number;
  reorder_level: number;
  low: boolean;
  out: boolean;
  breakdown: { location_id: string; name?: string; location_name?: string; kind: StockLocationKind; units: number; reorder_level: number }[];
};

export type CompanyStockOverview = {
  summary: {
    owned: number;
    at_warehouse: number;
    at_contractors: number;
    reserved: number;
    atp: number;
    low_skus: number;
    out_skus: number;
  };
  valuation?: CompanyStockValuation;
  locations: AdminStockLocation[];
  skus: CompanyStockSku[];
};

export type CompanyStockMovement = {
  id: string;
  created_at: string;
  location_id: string;
  location_name: string;
  location_kind: StockLocationKind;
  product_id: string;
  sku: string;
  collection: string;
  fragrance: string;
  delta: number;
  reason: string;
  batch_ref: string | null;
  note: string | null;
  actor_name: string | null;
};

export function adminListStockLocations(includeInactive = false) {
  return rpc<AdminStockLocation[]>('admin_list_stock_locations', { p_include_inactive: includeInactive });
}

export function adminUpsertStockLocation(input: {
  id?: string | null;
  name: string;
  kind: StockLocationKind;
  contactPerson?: string | null;
  phone?: string | null;
  city?: string | null;
  address?: string | null;
  arrangement?: string | null;
  gstin?: string | null;
  notes?: string | null;
  active?: boolean;
}) {
  return rpc<string>('admin_upsert_stock_location', {
    p_id: input.id || null,
    p_name: input.name.trim(),
    p_kind: input.kind,
    p_contact_person: input.contactPerson?.trim() || null,
    p_phone: input.phone?.trim() || null,
    p_city: input.city?.trim() || null,
    p_address: input.address?.trim() || null,
    p_arrangement: input.arrangement?.trim() || null,
    p_gstin: input.gstin?.trim() || null,
    p_notes: input.notes?.trim() || null,
    p_active: input.active ?? true,
  });
}

export function adminCompanyStockOverview(locationId: string | null = null, collection: string | null = null) {
  return rpc<CompanyStockOverview>('admin_company_stock_overview', {
    p_location: locationId,
    p_collection: collection,
  });
}

export function adminRecordCompanyStockBatch(input: {
  requestId: string;
  locationId: string;
  reason: 'opening' | 'production_inward' | 'purchase_inward' | 'wastage' | 'damage' | 'sample' | 'adjustment';
  lines: { product_id: string; delta: number }[];
  batchRef?: string | null;
  note?: string | null;
}) {
  return rpc<{ movements: number; net_units: number }>('admin_record_company_stock_batch', {
    p_request: input.requestId,
    p_location: input.locationId,
    p_reason: input.reason,
    p_lines: input.lines,
    p_batch_ref: input.batchRef?.trim() || null,
    p_note: input.note?.trim() || null,
  });
}

export function adminTransferCompanyStock(input: {
  requestId: string;
  fromLocationId: string;
  toKind: 'location' | 'distributor';
  toLocationId?: string | null;
  toDistributorId?: string | null;
  lines: { product_id: string; units: number }[];
  challanRef?: string | null;
  note?: string | null;
}) {
  return rpc<{ lines: number; units: number }>('admin_transfer_company_stock', {
    p_request: input.requestId,
    p_from_location: input.fromLocationId,
    p_to_kind: input.toKind,
    p_to_location: input.toLocationId || null,
    p_to_distributor: input.toDistributorId || null,
    p_lines: input.lines,
    p_challan_ref: input.challanRef?.trim() || null,
    p_note: input.note?.trim() || null,
  });
}

export function adminReconcileCompanyStock(input: {
  requestId: string;
  locationId: string;
  counts: { product_id: string; counted: number }[];
  note?: string | null;
}) {
  return rpc<{ adjusted: number; total_delta: number }>('admin_reconcile_company_stock', {
    p_request: input.requestId,
    p_location: input.locationId,
    p_counts: input.counts,
    p_note: input.note?.trim() || null,
  });
}

export function adminSetCompanyReorderLevel(locationId: string, productId: string, level: number) {
  return rpc<number>('admin_set_company_reorder_level', {
    p_location: locationId,
    p_product: productId,
    p_level: level,
  });
}

export function adminCompanyStockHistory(productId: string | null = null, locationId: string | null = null, limit = 60) {
  return rpc<CompanyStockMovement[]>('admin_company_stock_history', {
    p_product: productId,
    p_location: locationId,
    p_limit: limit,
  });
}

// ── Distributors ──────────────────────────────────────────────────────────────

export type TeamRangeSales = {
  orders: number;
  units: number;
  delivered_units: number;
  pending_units: number;
  amount: number;
  delivered_amount: number;
  pending_amount: number;
  delivered_count: number;
  pending_count: number;
  not_delivered_count: number;
  partially_delivered_count: number;
};

export type AdminDistributorRow = {
  id: string;
  code: string;
  name: string;
  business_name: string | null;
  display_name: string;
  phone: string | null;
  address: string | null;
  territory: string | null;
  credit_days: number | null;
  start_date: string | null;
  active: boolean;
  user_id: string | null;
  login_email: string | null;
  login_active: boolean | null;
  starter_password: boolean;
  areas: { name: string; city_id: string | null; city_name: string | null }[];
  salesmen: { employee_id: string; name: string; status: string }[];
  shop_count: number;
  open_orders: number;
  mtd_sales: number;
  range_sales?: TeamRangeSales;
  low_stock_skus: number;
  pending_stock_orders: number;
  custom_rates_count?: number;
};

export function adminListDistributors(filters: {
  query?: string | null;
  cityId?: string | null;
  salesmanId?: string | null;
  active?: 'active' | 'inactive' | 'all';
  loginFilter?: 'all' | 'has_login' | 'no_login';
  from?: string | null;
  to?: string | null;
} = {}) {
  return rpc<AdminDistributorRow[]>('admin_list_distributors', {
    p_query: filters.query?.trim() || null,
    p_city: filters.cityId || null,
    p_salesman: filters.salesmanId || null,
    p_active: filters.active ?? 'active',
    p_login_filter: filters.loginFilter ?? 'all',
    p_from: filters.from || null,
    p_to: filters.to || null,
  });
}

export function adminUpdateDistributor(input: {
  id: string;
  name: string;
  business?: string | null;
  phone?: string | null;
  address?: string | null;
  territory?: string | null;
  creditDays?: number | null;
  startDate?: string | null;
  updateLoginPhone?: boolean;
  reason?: string | null;
}) {
  return rpc<string>('admin_update_distributor', {
    p_id: input.id,
    p_name: input.name.trim(),
    p_business: input.business?.trim() || null,
    p_phone: input.phone?.trim() || null,
    p_address: input.address?.trim() || null,
    p_territory: input.territory?.trim() || null,
    p_credit_days: input.creditDays ?? null,
    p_start_date: input.startDate || null,
    p_update_login_phone: Boolean(input.updateLoginPhone),
    p_reason: input.reason?.trim() || null,
  });
}

export function adminSetDistributorActive(id: string, active: boolean, reason?: string | null) {
  return rpc<boolean>('admin_set_distributor_active', { p_id: id, p_active: active, p_reason: reason?.trim() || null });
}

export function adminSetDistributorAreas(distributorId: string, cityId: string, areas: string[], reason?: string | null) {
  return rpc<{ added: number; removed: number }>('admin_set_distributor_areas', {
    p_distributor: distributorId,
    p_city: cityId,
    p_areas: areas,
    p_reason: reason?.trim() || null,
  });
}

export function adminSetDistributorSalesmen(distributorId: string, employeeIds: string[], reason?: string | null) {
  return rpc<number>('admin_set_distributor_salesmen', {
    p_distributor: distributorId,
    p_employee_ids: employeeIds,
    p_reason: reason?.trim() || null,
  });
}

export function adminProvisionDistributorLogin(distributorId: string, phone: string, password: string, reason?: string | null) {
  return rpc<string>('admin_provision_distributor_login', {
    p_distributor: distributorId,
    p_phone: phone.trim(),
    p_password: password,
    p_reason: reason?.trim() || null,
  });
}

// ── Shops & Geography ─────────────────────────────────────────────────────────

export type AdminShopRow = {
  id: string;
  name: string | null;
  owner_name: string | null;
  phone: string | null;
  area: string | null;
  address: string | null;
  city_id: string | null;
  city_name: string | null;
  distributor_id: string | null;
  distributor_name: string | null;
  provisional: boolean;
  active: boolean;
  merged_into_id: string | null;
  latitude: number | null;
  longitude: number | null;
  orders_count: number;
  last_order_at: string | null;
  created_at: string;
};

export function adminListShops(filters: {
  query?: string | null;
  cityId?: string | null;
  area?: string | null;
  distributorId?: string | null;
  unassignedOnly?: boolean;
  provisional?: 'all' | 'provisional' | 'verified';
  active?: 'active' | 'inactive' | 'all';
  limit?: number;
  offset?: number;
} = {}) {
  return rpc<{ total_count: number; shops: AdminShopRow[] }>('admin_list_shops', {
    p_query: filters.query?.trim() || null,
    p_city: filters.cityId || null,
    p_area: filters.area?.trim() || null,
    p_distributor: filters.distributorId || null,
    p_unassigned_only: Boolean(filters.unassignedOnly),
    p_provisional: filters.provisional ?? 'all',
    p_active: filters.active ?? 'active',
    p_limit: filters.limit ?? 30,
    p_offset: filters.offset ?? 0,
  });
}

export function adminUpsertShop(input: {
  id?: string | null;
  name: string;
  ownerName?: string | null;
  phone?: string | null;
  cityId?: string | null;
  area?: string | null;
  address?: string | null;
  distributorId?: string | null;
  provisional?: boolean;
  lat?: number | null;
  lng?: number | null;
  reason?: string | null;
}) {
  return rpc<string>('admin_upsert_shop', {
    p_id: input.id || null,
    p_name: input.name.trim(),
    p_owner_name: input.ownerName?.trim() || null,
    p_phone: input.phone?.trim() || null,
    p_city: input.cityId || null,
    p_area: input.area?.trim() || null,
    p_address: input.address?.trim() || null,
    p_distributor: input.distributorId || null,
    p_provisional: Boolean(input.provisional),
    p_lat: input.lat ?? null,
    p_lng: input.lng ?? null,
    p_reason: input.reason?.trim() || null,
  });
}

export function adminSetShopActive(id: string, active: boolean, reason?: string | null) {
  return rpc<boolean>('admin_set_shop_active', { p_id: id, p_active: active, p_reason: reason?.trim() || null });
}

export type DuplicateShopGroup = {
  phone: string;
  shops: {
    id: string;
    name: string | null;
    owner_name: string | null;
    phone: string | null;
    area: string | null;
    address: string | null;
    city_id: string | null;
    city_name: string | null;
    distributor_id: string | null;
    distributor_name: string | null;
    provisional: boolean;
    orders_count: number;
    visits_count: number;
    created_at: string;
  }[];
};

export function adminFindDuplicateShops(cityId: string | null = null) {
  return rpc<DuplicateShopGroup[]>('admin_find_duplicate_shops', { p_city: cityId });
}

export function adminMergeShops(primaryId: string, duplicateId: string, fields: Record<string, unknown> = {}, reason?: string | null) {
  return rpc<{ primary_id: string; merged_id: string; orders_moved: number; visits_moved: number }>('admin_merge_shops', {
    p_primary: primaryId,
    p_duplicate: duplicateId,
    p_fields: fields,
    p_reason: reason?.trim() || null,
  });
}

export type AdminCitiesAndAreas = {
  selected_city: string | null;
  cities: { id: string; name: string; active: boolean; sort_order: number; area_count: number; shop_count: number }[];
  areas: { name: string; distributor_id: string | null; distributor_name: string | null; shop_count: number }[];
  unmapped_areas: { name: string; shop_count: number }[];
};

export function adminListCitiesAndAreas(cityId: string | null = null) {
  return rpc<AdminCitiesAndAreas>('admin_list_cities_and_areas', { p_city: cityId });
}

export function addCity(name: string) {
  return rpc<string>('add_city', { p_name: name.trim() });
}

export function adminUpdateCity(id: string, name: string, sortOrder = 0, active = true, reason?: string | null) {
  return rpc<string>('admin_update_city', {
    p_id: id,
    p_name: name.trim(),
    p_sort_order: sortOrder,
    p_active: active,
    p_reason: reason?.trim() || null,
  });
}

export function adminUpsertAreaMapping(cityId: string, name: string, distributorId: string | null = null, reason?: string | null) {
  return rpc<string>('admin_upsert_area_mapping', {
    p_city: cityId,
    p_name: name.trim(),
    p_distributor: distributorId || null,
    p_reason: reason?.trim() || null,
  });
}

export function adminRenameArea(cityId: string, oldName: string, newName: string, reason?: string | null) {
  return rpc<number>('admin_rename_area', {
    p_city: cityId,
    p_old_name: oldName,
    p_new_name: newName.trim(),
    p_reason: reason?.trim() || null,
  });
}

export function adminDeleteArea(cityId: string, name: string, reason?: string | null) {
  return rpc<boolean>('admin_delete_area', { p_city: cityId, p_name: name, p_reason: reason?.trim() || null });
}

// ── Team, Attendance, Locations, Payroll ──────────────────────────────────────

export type AdminEmployeeRow = {
  id: string;
  code: string;
  name: string;
  display_name: string | null;
  phone: string | null;
  active: boolean;
  user_id: string | null;
  login_email: string | null;
  login_active: boolean | null;
  joining_date: string | null;
  monthly_salary: number;
  daily_allowance: number;
  allowance_basis: string;
  monthly_target: number;
  work_start: string;
  work_end: string;
  weekly_holiday: number;
  unpaid_leave_deduct: boolean;
  distributors: { distributor_id: string; name: string; status: string }[];
  mtd_orders: number;
  mtd_sales: number;
  mtd_delivered: number;
  ytd_sales: number;
  mtd_visits: number;
  mtd_unique_shops: number;
  range_sales?: TeamRangeSales;
};

export function adminListEmployees(filters: {
  distributorId?: string | null;
  active?: 'active' | 'inactive' | 'all';
  query?: string | null;
  from?: string | null;
  to?: string | null;
} = {}) {
  return rpc<AdminEmployeeRow[]>('admin_list_employees', {
    p_distributor: filters.distributorId || null,
    p_active: filters.active ?? 'active',
    p_query: filters.query?.trim() || null,
    p_from: filters.from || null,
    p_to: filters.to || null,
  });
}

export function adminUpdateEmployee(input: {
  id: string;
  name: string;
  displayName?: string | null;
  phone?: string | null;
  joiningDate?: string | null;
  monthlySalary: number;
  dailyAllowance: number;
  allowanceBasis: 'attendance' | 'market';
  monthlyTarget: number;
  workStart: string;
  workEnd: string;
  weeklyHoliday: number;
  unpaidLeaveDeduct: boolean;
  distributorIds?: string[] | null;
  updateLoginPhone?: boolean;
  reason?: string | null;
}) {
  return rpc<string>('admin_update_employee', {
    p_id: input.id,
    p_name: input.name.trim(),
    p_display_name: input.displayName?.trim() || null,
    p_phone: input.phone?.trim() || null,
    p_joining_date: input.joiningDate || null,
    p_monthly_salary: input.monthlySalary,
    p_daily_allowance: input.dailyAllowance,
    p_allowance_basis: input.allowanceBasis,
    p_monthly_target: input.monthlyTarget,
    p_work_start: input.workStart,
    p_work_end: input.workEnd,
    p_weekly_holiday: input.weeklyHoliday,
    p_unpaid_leave_deduct: input.unpaidLeaveDeduct,
    p_distributor_ids: input.distributorIds ?? null,
    p_update_login_phone: Boolean(input.updateLoginPhone),
    p_reason: input.reason?.trim() || null,
  });
}

export function adminSetEmployeeActive(id: string, active: boolean, reason?: string | null) {
  return rpc<boolean>('admin_set_employee_active', { p_id: id, p_active: active, p_reason: reason?.trim() || null });
}

export type AdminAttendanceMonth = {
  month: string;
  team: {
    employee_id: string;
    name: string;
    present: number;
    paid_leave: number;
    unpaid_leave: number;
    holiday: number;
    market_days: number;
    today_status: string | null;
    weekly_holiday: number;
  }[];
  days: {
    day: string;
    status: string;
    market_visit: boolean;
    overridden?: boolean;
    override_reason?: string | null;
    overridden_by_name?: string | null;
  }[];
};

export function adminAttendanceMonth(month: string | null = null, employeeId: string | null = null) {
  return rpc<AdminAttendanceMonth>('admin_attendance_month', { p_month: month, p_employee: employeeId });
}

export function adminSetAttendance(input: {
  employeeId: string;
  day: string;
  status: 'present' | 'paid_leave' | 'unpaid_leave' | 'holiday';
  marketVisit: boolean;
  reason: string;
}) {
  return rpc<{ employee_id: string; day: string; status: string }>('admin_set_attendance', {
    p_employee: input.employeeId,
    p_day: input.day,
    p_status: input.status,
    p_market_visit: input.marketVisit,
    p_reason: input.reason.trim(),
  });
}

export type SalesmanDayTimeline = {
  employee_id: string;
  name: string;
  day: string;
  work_start: string;
  work_end: string;
  is_weekly_off: boolean;
  attendance: string | null;
  pings_count: number;
  orders_count: number;
  visits_count: number;
  events: {
    kind: 'ping' | 'order' | 'visit';
    at: string;
    title: string;
    detail: string | null;
    lat: number | null;
    lng: number | null;
    accuracy_m: number | null;
  }[];
};

export function adminSalesmanDayTimeline(employeeId: string, day: string | null = null) {
  return rpc<SalesmanDayTimeline>('admin_salesman_day_timeline', { p_employee: employeeId, p_day: day });
}

export type AdminPayrollPayoutRow = {
  id: string;
  employee_id: string;
  employee_name: string;
  amount: number;
  category: string;
  paid_on: string | null;
  notes: string | null;
  created_at?: string | null;
  created_by_name?: string | null;
  edited_at?: string | null;
  edited_by_name?: string | null;
  edit_count?: number;
  voided_at?: string | null;
  voided_by_name?: string | null;
  void_reason?: string | null;
};

export type AdminPayrollSummaryRow = {
  employee_id: string;
  name: string;
  monthly_salary: number;
  daily_allowance: number;
  allowance_basis: string;
  present_days: number;
  market_days: number;
  payable_days?: number;
  unpaid_days: number;
  earned_allowance: number;
  allowance_paid?: number;
  allowance_remaining?: number;
  unpaid_deduction: number;
  paid_total: number;
  estimated_remaining: number;
};

export type AdminPayrollResponse = {
  month: string;
  days_in_month: number;
  summaries: AdminPayrollSummaryRow[];
  payouts: AdminPayrollPayoutRow[];
  voided_payouts?: AdminPayrollPayoutRow[];
};

export function adminPayrollAndPayouts(month: string | null = null, employeeId: string | null = null, category: string | null = null) {
  return rpc<AdminPayrollResponse>('admin_payroll_and_payouts', {
    p_month: month,
    p_employee: employeeId,
    p_category: category,
  });
}

export function adminUpdatePayout(input: {
  id: string;
  employeeId: string;
  amount: number;
  category: string;
  paidOn: string;
  notes?: string | null;
  reason?: string | null;
}) {
  return rpc<{ id: string; edited_at: string; edit_count: number }>('admin_update_payout', {
    p_id: input.id,
    p_employee: input.employeeId,
    p_amount: input.amount,
    p_category: input.category,
    p_paid_on: input.paidOn,
    p_notes: input.notes?.trim() || null,
    p_reason: input.reason?.trim() || null,
  });
}

export function adminVoidPayout(id: string, reason?: string | null) {
  return rpc<{ id: string; voided_at: string }>('admin_void_payout', {
    p_id: id,
    p_reason: reason?.trim() || null,
  });
}

// ── Admin Distributor Stock, Rates & Stocking History (0.1.23) ───────────────

export type AdminDistributorCatalogueItem = CatalogueItem & {
  default_price: number;
  is_custom: boolean;
  custom_updated_at: string | null;
  custom_note: string | null;
};

export async function adminDistributorCatalogue(distributorId: string | null = null): Promise<AdminDistributorCatalogueItem[]> {
  const rows = await rpc<unknown>('admin_distributor_catalogue', { p_distributor: distributorId });
  if (!Array.isArray(rows)) return [];
  const base = normalizeCatalogueRows(rows);
  const byId = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    if (r && typeof r === 'object' && 'id' in r) byId.set(String((r as Record<string, unknown>).id), r as Record<string, unknown>);
  }
  return base.map(item => {
    const raw = byId.get(item.id) ?? {};
    return {
      ...item,
      default_price: Number(raw.default_price ?? item.unit_price),
      is_custom: Boolean(raw.is_custom),
      custom_updated_at: raw.custom_updated_at ? String(raw.custom_updated_at) : null,
      custom_note: raw.custom_note ? String(raw.custom_note) : null,
    };
  });
}

export function adminRecordDistributorStockBatch(input: {
  batchKey: string;
  distributorId: string;
  kind: 'opening' | 'received' | 'adjustment' | 'count';
  items: {
    product_id: string;
    quantity: number;
    unit: 'box' | 'dozen';
    unit_price?: number | null;
    save_rate?: boolean;
    reorder_level?: number | null;
  }[];
  note?: string | null;
}) {
  return rpc<{ batch_key: string; distributor_id: string; items_recorded: number; total_delta: number; idempotent: boolean }>(
    'admin_record_distributor_stock_batch',
    {
      p_batch_key: input.batchKey,
      p_distributor: input.distributorId,
      p_kind: input.kind,
      p_items: input.items,
      p_note: input.note?.trim() || null,
    },
  );
}

export type DistributorStockHistoryFragrance = {
  id: string;
  product_id: string;
  fragrance: string;
  sku: string;
  delta: number;
  unit_price: number | null;
  reason: string;
  note: string | null;
};

export type DistributorStockHistoryProductGroup = {
  collection: string;
  sort_order: number;
  total_delta: number;
  fragrances: DistributorStockHistoryFragrance[];
};

export type DistributorStockHistoryEntry = {
  entry_key: string;
  created_at: string;
  source_kind: 'admin_adjustment' | 'admin_on_behalf_order' | 'distributor_order' | 'distributor_adjustment' | 'reversal' | string;
  source_label: string;
  actor_role: string | null;
  actor_name: string | null;
  order_number: string | null;
  reason: string | null;
  note: string | null;
  line_count: number;
  total_delta: number;
  products: DistributorStockHistoryProductGroup[];
};

export type DistributorStockHistoryDay = {
  day: string;
  entry_count: number;
  net_delta: number;
  entries: DistributorStockHistoryEntry[];
};

export type DistributorStockHistoryResponse = {
  distributor_id: string;
  total_entries: number;
  has_more: boolean;
  days: DistributorStockHistoryDay[];
};

export function adminDistributorStockHistory(filters: {
  distributorId: string;
  from?: string | null;
  to?: string | null;
  limit?: number;
  offset?: number;
}) {
  return rpc<DistributorStockHistoryResponse>('admin_distributor_stock_history', {
    p_distributor: filters.distributorId,
    p_from: filters.from || null,
    p_to: filters.to || null,
    p_limit: filters.limit ?? 20,
    p_offset: filters.offset ?? 0,
  });
}

export function adminSetDistributorPrices(input: {
  distributorId: string;
  items: { product_id: string; unit_price: number | null }[];
  note?: string | null;
  source?: string;
}) {
  return rpc<{ distributor_id: string; changed_count: number }>('admin_set_distributor_prices', {
    p_distributor: input.distributorId,
    p_items: input.items,
    p_note: input.note?.trim() || null,
    p_source: input.source ?? 'rate_sheet',
  });
}

export type DistributorPriceHistoryRow = {
  id: string;
  product_id: string;
  collection: string;
  fragrance: string;
  sku: string;
  old_price: number | null;
  new_price: number | null;
  source: string;
  note: string | null;
  changed_by_name: string | null;
  created_at: string;
};

export function adminDistributorPriceHistory(distributorId: string, limit = 60) {
  return rpc<DistributorPriceHistoryRow[]>('admin_distributor_price_history', {
    p_distributor: distributorId,
    p_limit: limit,
  });
}

// ── Catalog & Pricing ─────────────────────────────────────────────────────────

export type AdminCollectionRow = {
  id: string;
  name: string;
  mrp: number;
  distributor_price: number;
  retailer_price: number;
  expected_skus: number;
  active: boolean;
  sort_order: number;
  total_skus: number;
  active_skus: number;
};

export type AdminProductRow = {
  id: string;
  sku: string;
  collection_id: string;
  collection_name: string;
  collection_active: boolean;
  fragrance: string;
  mrp: number;
  distributor_price: number;
  retailer_price: number;
  purchase_cost: number | null;
  quick_quantity: number | null;
  carton_quantity: number | null;
  active: boolean;
  company_stock: number;
  distributor_stock: number;
};

export function adminListCatalog(filters: {
  collectionId?: string | null;
  active?: 'active' | 'inactive' | 'all';
  query?: string | null;
} = {}) {
  return rpc<{ collections: AdminCollectionRow[]; products: AdminProductRow[] }>('admin_list_catalog', {
    p_collection: filters.collectionId || null,
    p_active: filters.active ?? 'active',
    p_query: filters.query?.trim() || null,
  });
}

export function adminUpsertCollection(input: {
  id?: string | null;
  name: string;
  mrp: number;
  distributorPrice: number;
  retailerPrice: number;
  expectedSkus?: number;
  active?: boolean;
  sortOrder?: number;
  reason?: string | null;
}) {
  return rpc<string>('admin_upsert_collection', {
    p_id: input.id || null,
    p_name: input.name.trim(),
    p_mrp: input.mrp,
    p_distributor_price: input.distributorPrice,
    p_retailer_price: input.retailerPrice,
    p_expected_skus: input.expectedSkus ?? 1,
    p_active: input.active ?? true,
    p_sort_order: input.sortOrder ?? 0,
    p_reason: input.reason?.trim() || null,
  });
}

export function adminUpsertProduct(input: {
  id?: string | null;
  sku: string;
  collectionId: string;
  fragrance: string;
  purchaseCost?: number | null;
  quickQuantity?: number | null;
  cartonQuantity?: number | null;
  active?: boolean;
  reason?: string | null;
}) {
  return rpc<string>('admin_upsert_product', {
    p_id: input.id || null,
    p_sku: input.sku.trim(),
    p_collection_id: input.collectionId,
    p_fragrance: input.fragrance.trim(),
    p_purchase_cost: input.purchaseCost ?? null,
    p_quick_quantity: input.quickQuantity ?? null,
    p_carton_quantity: input.cartonQuantity ?? null,
    p_active: input.active ?? true,
    p_reason: input.reason?.trim() || null,
  });
}

export function adminSetProductActive(id: string, active: boolean, reason?: string | null) {
  return rpc<boolean>('admin_set_product_active', { p_id: id, p_active: active, p_reason: reason?.trim() || null });
}

export type PriceHistoryRow = {
  id: string;
  collection_id: string;
  collection_name: string;
  old_mrp: number | null;
  new_mrp: number | null;
  old_distributor_price: number | null;
  new_distributor_price: number | null;
  old_retailer_price: number | null;
  new_retailer_price: number | null;
  reason: string | null;
  changed_by_name: string | null;
  created_at: string;
};

export function adminListPriceHistory(limit = 60) {
  return rpc<PriceHistoryRow[]>('admin_list_price_history', { p_limit: limit });
}

// ── Accounts, Settings, Audit Log ─────────────────────────────────────────────

export type AdminAccountRow = {
  user_id: string;
  role: string;
  name: string;
  phone: string | null;
  login_email: string | null;
  active: boolean;
  is_self: boolean;
  must_change_password: boolean;
  starter_password: boolean;
  last_sign_in_at: string | null;
  employee_id: string | null;
  distributor_id: string | null;
  retailer_id: string | null;
};

export function adminListAccounts(role: string | null = null, query: string | null = null) {
  return rpc<AdminAccountRow[]>('admin_list_accounts', {
    p_role: role || null,
    p_query: query?.trim() || null,
  });
}

export function adminCreateAdmin(input: { requestId: string; name: string; email: string; password: string }) {
  return rpc<string>('admin_create_admin', {
    p_request: input.requestId,
    p_name: input.name.trim(),
    p_email: input.email.trim(),
    p_password: input.password,
  });
}

export function adminResetUserPassword(input: {
  userId: string;
  password: string;
  requireChange?: boolean;
  revokeSessions?: boolean;
  reason?: string | null;
}) {
  return rpc<{ user_id: string; reset: boolean }>('admin_reset_user_password', {
    p_user_id: input.userId,
    p_password: input.password,
    p_require_change: input.requireChange ?? true,
    p_revoke_sessions: input.revokeSessions ?? true,
    p_reason: input.reason?.trim() || null,
  });
}

export function adminRevokeUserSessions(userId: string, reason?: string | null) {
  return rpc<boolean>('admin_revoke_user_sessions', { p_user_id: userId, p_reason: reason?.trim() || null });
}

export function adminSetAccountActive(userId: string, active: boolean, reason?: string | null) {
  return rpc<boolean>('admin_set_account_active', { p_user_id: userId, p_active: active, p_reason: reason?.trim() || null });
}

export type AdminTrackingSettings = {
  tracking_enabled: boolean;
  gps_checkin_enabled: boolean;
  tracking_interval_minutes: number;
  tracking_min_distance_m: number;
  tracking_heartbeat_minutes: number;
  tracking_default_work_start: string;
  tracking_default_work_end: string;
  tracking_retention_days: number;
  tracking_last_purge: string | null;
};

export function adminGetTrackingSettings() {
  return rpc<AdminTrackingSettings>('admin_get_tracking_settings', {});
}

export type AllowedTrackingKey =
  | 'tracking_enabled'
  | 'gps_checkin_enabled'
  | 'tracking_interval_minutes'
  | 'tracking_min_distance_m'
  | 'tracking_heartbeat_minutes'
  | 'tracking_default_work_start'
  | 'tracking_default_work_end'
  | 'tracking_retention_days';

export function adminUpdateTrackingSetting(key: AllowedTrackingKey, value: unknown, reason?: string | null) {
  return rpc<{ key: string; value: unknown }>('admin_update_tracking_setting', {
    p_key: key,
    p_value: value,
    p_reason: reason?.trim() || null,
  });
}

export function adminRunPingPurge() {
  return rpc<{ deleted: number; cutoff_days: number }>('admin_run_ping_purge', {});
}

export type AdminAuditLog = {
  id: string;
  created_at: string;
  actor_id: string | null;
  actor_name: string | null;
  domain: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string | null;
  reason: string | null;
  before_state: unknown;
  after_state: unknown;
};

export function adminListAuditLogs(filters: {
  from?: string | null;
  to?: string | null;
  actorId?: string | null;
  domain?: string | null;
  query?: string | null;
  limit?: number;
  offset?: number;
} = {}) {
  return rpc<{ logs: AdminAuditLog[]; actors: { id: string; name: string }[] }>('admin_list_audit_logs', {
    p_from: filters.from || null,
    p_to: filters.to || null,
    p_actor: filters.actorId || null,
    p_domain: filters.domain || null,
    p_query: filters.query?.trim() || null,
    p_limit: filters.limit ?? 50,
    p_offset: filters.offset ?? 0,
  });
}
