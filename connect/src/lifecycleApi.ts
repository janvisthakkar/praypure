import {
  supabase,
  type BookOrderInput, type OrderChange, type OrderEvent, type OrderStatus, type OrderAction, type StockEntryKind, type StockStatement,
} from './api';

function client() {
  if (!supabase) throw new Error('Set the Supabase URL and publishable key to use this app.');
  return supabase;
}

function lifecycleError(error: { message: string }): Error {
  return /change_order_status|edit_order|amend_order|adjust_order|order_catalogue|distributor_stock|record_stock|set_reorder_level|schema cache|Could not find the function/i.test(error.message)
    ? new Error('This needs the order lifecycle database update, which has not been applied yet.')
    : new Error(error.message);
}

export async function changeOrderStatus(orderId: string, action: OrderAction, reason?: string): Promise<{ id: string; status: OrderStatus; changed: boolean }> {
  const { data, error } = await client().rpc('change_order_status', { p_order: orderId, p_action: action, p_reason: reason?.trim() || null });
  if (error) throw lifecycleError(error);
  if (!data || typeof data !== 'object') throw new Error('The server did not confirm the change.');
  return data;
}

export async function editOrder(input: {
  orderId: string;
  distributorId: string | null;
  lines: BookOrderInput['lines'];
  mix: NonNullable<BookOrderInput['mix']>;
  address: string | null;
  note: string | null;
}): Promise<{ id: string; status: OrderStatus; was: OrderStatus }> {
  const { data, error } = await client().rpc('edit_order', {
    p_order: input.orderId,
    p_distributor: input.distributorId,
    p_lines: input.lines,
    p_mix: input.mix,
    p_address: input.address,
    p_note: input.note,
  });
  if (error) throw lifecycleError(error);
  if (!data || typeof data !== 'object') throw new Error('The server did not confirm the edit.');
  return data;
}

export type OrderEditResult = { id: string; status: OrderStatus; was: OrderStatus; changed: boolean; changes: number };

/** A salesman (or admin) changes an order they placed, with a final-amount discount. The order goes back to Placed. */
export async function amendOrder(input: {
  orderId: string;
  distributorId: string | null;
  lines: BookOrderInput['lines'];
  mix: NonNullable<BookOrderInput['mix']>;
  address: string | null;
  note: string | null;
  discount: number;
}): Promise<OrderEditResult> {
  const { data, error } = await client().rpc('amend_order', {
    p_order: input.orderId,
    p_distributor: input.distributorId,
    p_lines: input.lines,
    p_mix: input.mix,
    p_address: input.address,
    p_note: input.note,
    p_discount: input.discount,
  });
  if (error) throw lifecycleError(error);
  if (!data || typeof data !== 'object') throw new Error('The server did not confirm the edit.');
  return data;
}

/** The distributor adds products, changes line prices or the final amount. The order status does not change. */
export async function adjustOrder(input: {
  orderId: string;
  lines: BookOrderInput['lines'];
  mix: NonNullable<BookOrderInput['mix']>;
  discount: number;
  note?: string | null;
}): Promise<OrderEditResult> {
  const { data, error } = await client().rpc('adjust_order', {
    p_order: input.orderId,
    p_lines: input.lines,
    p_mix: input.mix,
    p_discount: input.discount,
    p_note: input.note?.trim() || null,
  });
  if (error) throw lifecycleError(error);
  if (!data || typeof data !== 'object') throw new Error('The server did not confirm the change.');
  return data;
}

export async function getOrderChanges(orderId: string): Promise<OrderChange[]> {
  const { data, error } = await client()
    .from('order_line_changes')
    .select('id,order_id,change,label,old_quantity,new_quantity,old_price,new_price,free,changed_by_name,changed_by_role,created_at')
    .eq('order_id', orderId)
    .order('created_at', { ascending: true });
  if (error) {
    if (/order_line_changes|schema cache|Could not find/i.test(error.message)) return [];
    throw new Error(error.message);
  }
  return data ?? [];
}

export async function getOrderHistory(orderId: string): Promise<OrderEvent[]> {
  const { data, error } = await client()
    .from('order_status_history')
    .select('id,order_id,event,from_status,to_status,changed_by_name,changed_by_role,note,created_at')
    .eq('order_id', orderId)
    .order('created_at', { ascending: true });
  if (error) {
    if (/order_status_history|schema cache|Could not find/i.test(error.message)) return [];
    throw new Error(error.message);
  }
  return data ?? [];
}

export async function getDistributorStock(distributorId: string | null = null): Promise<StockStatement> {
  const { data, error } = await client().rpc('distributor_stock', { p_distributor: distributorId });
  if (error) throw lifecycleError(error);
  if (!data || typeof data !== 'object') throw new Error('The stock statement was unavailable.');
  return {
    distributor_id: String(data.distributor_id),
    skus: Array.isArray(data.skus) ? data.skus : [],
    mix_out: Array.isArray(data.mix_out) ? data.mix_out : [],
    recent: Array.isArray(data.recent) ? data.recent : [],
  };
}

export async function recordStock(input: {
  requestId: string;
  distributorId: string;
  productId: string;
  quantity: number;
  unit: 'box' | 'dozen';
  kind: StockEntryKind;
  note: string | null;
}): Promise<void> {
  const { error } = await client().rpc('record_stock', {
    p_request: input.requestId,
    p_distributor: input.distributorId,
    p_product: input.productId,
    p_quantity: input.quantity,
    p_unit: input.unit,
    p_kind: input.kind,
    p_note: input.note,
  });
  if (error) throw lifecycleError(error);
}

export async function setReorderLevel(distributorId: string, productId: string, level: number): Promise<void> {
  const { error } = await client().rpc('set_reorder_level', { p_distributor: distributorId, p_product: productId, p_level: level });
  if (error) throw lifecycleError(error);
}

type LooseRpc = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export type DeliverLineResult = {
  delivery_id: string;
  order_id: string;
  status: OrderStatus;
  units: number;
  amount: number;
  remaining_units: number;
  replayed?: boolean;
};

export async function deliverOrderLines(input: {
  requestId: string;
  orderId: string;
  lines: { product_id: string; quantity: number }[];
  mix: { collection_name: string; quantity: number }[];
  note?: string | null;
}): Promise<DeliverLineResult> {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('deliver_order_lines', {
    p_request: input.requestId,
    p_order: input.orderId,
    p_lines: input.lines,
    p_mix: input.mix,
    p_note: input.note?.trim() || null,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object') throw new Error('The server did not confirm the delivery.');
  const raw = data as Record<string, unknown>;
  return {
    delivery_id: String(raw.delivery_id ?? ''),
    order_id: String(raw.order_id ?? input.orderId),
    status: String(raw.status ?? 'partially_delivered') as OrderStatus,
    units: Number(raw.units ?? 0),
    amount: Number(raw.amount ?? 0),
    remaining_units: Number(raw.remaining_units ?? 0),
    replayed: raw.replayed === true,
  };
}

export async function undoOrderDelivery(
  orderId: string,
  deliveryId?: string | null,
  reason?: string | null,
): Promise<{ order_id: string; delivery_id: string; status: OrderStatus; restored_units: number }> {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('undo_order_delivery', {
    p_order: orderId,
    p_delivery: deliveryId ?? null,
    p_reason: reason?.trim() || null,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object') throw new Error('Could not undo delivery.');
  const raw = data as Record<string, unknown>;
  return {
    order_id: String(raw.order_id ?? orderId),
    delivery_id: String(raw.delivery_id ?? ''),
    status: String(raw.status ?? 'approved') as OrderStatus,
    restored_units: Number(raw.restored_units ?? 0),
  };
}

export async function getOrderDeliveries(orderId: string) {
  const loose = client() as unknown as LooseRpc;
  const { data, error } = await loose.rpc('order_deliveries_for_order', { p_order: orderId });
  if (error) {
    if (/order_deliveries_for_order|schema cache|Could not find/i.test(error.message)) return [];
    throw new Error(error.message);
  }
  return Array.isArray(data) ? data : [];
}
