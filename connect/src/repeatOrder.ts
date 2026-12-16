import type { CatalogueItem, MixLine, OrderLine } from './api';
import { mixUnitKey, sellsByDozen, type LineUnit } from './format';

export type RepeatPlan = {
  products: Record<string, string>;
  mix: Record<string, number>;
  lineUnits: Record<string, LineUnit>;
  skipped: number;
  count: number;
};

/**
 * Turns a previous order's SKU lines and mix lines into a cart draft filtered against the current catalogue.
 * When `catalogue` is omitted (for example when repeating directly from Orders before the catalogue screen opens),
 * all valid positive lines and mix lines are kept up to `maxLines`.
 */
export function buildRepeatPlan(
  lines: Pick<OrderLine, 'product_id' | 'quantity'>[],
  mixLines: Pick<MixLine, 'collection_name' | 'quantity'>[],
  catalogue: Pick<CatalogueItem, 'id' | 'collection_name'>[] | null,
  maxLines = 41,
): RepeatPlan {
  const productById = catalogue ? new Map(catalogue.map(item => [item.id, item])) : null;
  const collectionByKey = catalogue
    ? new Map(catalogue.map(item => [(item.collection_name || 'Other').trim().toLowerCase(), item.collection_name || 'Other']))
    : null;

  const products: Record<string, string> = {};
  const mix: Record<string, number> = {};
  const lineUnits: Record<string, LineUnit> = {};
  let count = 0;
  let skipped = 0;

  for (const line of lines) {
    const qty = Math.round(Number(line.quantity));
    if (!Number.isFinite(qty) || qty < 1) {
      skipped += 1;
      continue;
    }
    const item = productById ? productById.get(line.product_id) : undefined;
    if (productById && !item) {
      skipped += 1;
      continue;
    }
    if (count >= maxLines) {
      skipped += 1;
      continue;
    }
    if (!(line.product_id in products)) count += 1;
    products[line.product_id] = String(qty);
    const collection = item?.collection_name || '';
    if (sellsByDozen(collection)) {
      if (qty < 12 || qty % 12 !== 0) lineUnits[line.product_id] = 'box';
    } else if (qty >= 12 && qty % 12 === 0) {
      lineUnits[line.product_id] = 'dozen';
    }
  }

  for (const line of mixLines) {
    const qty = Math.round(Number(line.quantity));
    const rawName = (line.collection_name || '').trim();
    if (!rawName || !Number.isFinite(qty) || qty < 1) {
      skipped += 1;
      continue;
    }
    const canonical = collectionByKey ? collectionByKey.get(rawName.toLowerCase()) : rawName;
    if (!canonical) {
      skipped += 1;
      continue;
    }
    if (!(canonical in mix) && count >= maxLines) {
      skipped += 1;
      continue;
    }
    if (!(canonical in mix)) count += 1;
    mix[canonical] = qty;
    if (qty % 12 !== 0) lineUnits[mixUnitKey(canonical)] = 'box';
  }

  return { products, mix, lineUnits, skipped, count };
}
