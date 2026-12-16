import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  adminCompanyStockHistory, adminCompanyStockOverview, adminDistributorCatalogue,
  adminDistributorPriceHistory, adminDistributorStockHistory, adminListDistributors,
  adminListStockLocations, adminReconcileCompanyStock, adminRecordCompanyStockBatch,
  adminRecordDistributorStockBatch, adminSetCompanyReorderLevel, adminSetDistributorPrices,
  adminTransferCompanyStock, adminUpsertStockLocation,
  type AdminDistributorCatalogueItem, type AdminDistributorRow, type AdminStockLocation,
  type CompanyStockMovement, type CompanyStockOverview, type CompanyStockSku,
  type DistributorPriceHistoryRow, type DistributorStockHistoryDay,
  type StockLocationKind,
} from '../adminApi';
import { getDistributorStock, setReorderLevel } from '../lifecycleApi';
import {
  placeStockOrder, updateAdminStockOrderStatus,
  type CatalogueItem, type StockEntryKind, type StockStatement,
} from '../api';
import { AdminStockOrdersScreen } from '../AdminStockOrdersScreen';
import { Dropdown } from '../Dropdown';
import { OrderDateBar } from '../OrderDateBar';
import { ProductBrowser } from '../ProductBrowser';
import { VoiceOrderButton } from '../VoiceOrderButton';
import type { VoiceChange } from '../voiceOrder';
import {
  colour, companyStockReasonNames, dateRangeForPreset, errorMessage, formatShortDay,
  lineUnitFor, money, orderDate, quantityLabel, safeText, unitStep, type LineUnit,
} from '../format';
import type { DraftQuantities } from '../offlineDraft';
import { Button, Card, Feedback, ListError, useKeyboardHeight } from '../ui';

export type AdminStockSegment = 'owned' | 'requests' | 'distributors';

const ENTRY_REASONS: { value: 'opening' | 'production_inward' | 'purchase_inward' | 'wastage' | 'damage' | 'sample' | 'adjustment'; label: string; negative?: boolean }[] = [
  { value: 'production_inward', label: 'Production inward (+)' },
  { value: 'purchase_inward', label: 'Purchase inward (+)' },
  { value: 'opening', label: 'Opening stock (+)' },
  { value: 'adjustment', label: 'Adjustment (+)' },
  { value: 'wastage', label: 'Wastage (-)', negative: true },
  { value: 'damage', label: 'Damage (-)', negative: true },
  { value: 'sample', label: 'Sample (-)', negative: true },
];

const DIST_STOCK_KINDS: { value: StockEntryKind; label: string }[] = [
  { value: 'received', label: 'Stock received (+)' },
  { value: 'opening', label: 'Opening stock (+)' },
  { value: 'adjustment', label: 'Adjustment (+)' },
  { value: 'count', label: 'Physical count (set)' },
];

const EMPTY_MIX = {};
const EMPTY_QTY: DraftQuantities = {};

function companySkusToCatalogue(skus: CompanyStockSku[]): CatalogueItem[] {
  return skus
    .filter(s => Boolean(s?.product_id && safeText(s.collection) && safeText(s.fragrance)))
    .map(s => ({
      id: s.product_id,
      sku: safeText(s.sku),
      collection_name: safeText(s.collection),
      fragrance: safeText(s.fragrance),
      unit_price: Number(s.valuation_unit_price ?? s.mrp ?? 0),
      mrp: Number(s.mrp ?? 0),
    }));
}

export function AdminStockScreen({
  initialSegment = 'owned',
  initialDistributorId = null,
}: {
  initialSegment?: AdminStockSegment;
  initialDistributorId?: string | null;
}) {
  const [segment, setSegment] = useState<AdminStockSegment>(initialSegment);

  useEffect(() => {
    setSegment(initialSegment);
  }, [initialSegment]);

  return (
    <View style={styles.flex}>
      <View style={styles.segBar}>
        {([
          ['owned', 'Owned'],
          ['requests', 'Requests'],
          ['distributors', 'Distributors'],
        ] as [AdminStockSegment, string][]).map(([key, label]) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === key }}
            onPress={() => setSegment(key)}
            style={[styles.segBtn, segment === key && styles.segBtnOn]}
          >
            <Text style={[styles.segText, segment === key && styles.segTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {segment === 'owned' ? <OwnedStockPane /> : null}
      {segment === 'requests' ? <AdminStockOrdersScreen embedded /> : null}
      {segment === 'distributors' ? <DistributorStockPane initialDistributorId={initialDistributorId} /> : null}
    </View>
  );
}

// ── Owned Company Stock Pane (Grouped Catalogue — Golden Rule) ───────────────

function OwnedStockPane() {
  const [locationId, setLocationId] = useState('');
  const [inDozen, setInDozen] = useState(false);
  const [showValuationBreakdown, setShowValuationBreakdown] = useState(false);
  const [overview, setOverview] = useState<CompanyStockOverview | null>(null);
  const [locations, setLocations] = useState<AdminStockLocation[]>([]);
  const [distributors, setDistributors] = useState<AdminDistributorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Modals
  const [locModal, setLocModal] = useState<null | Partial<AdminStockLocation>>(null);
  const [entryModal, setEntryModal] = useState(false);
  const [transferModal, setTransferModal] = useState(false);
  const [reconcileModal, setReconcileModal] = useState(false);
  const [reorderTarget, setReorderTarget] = useState<CompanyStockSku | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{ productId: string | null; title: string } | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const [ov, locs, dists] = await Promise.all([
        adminCompanyStockOverview(locationId || null, null),
        adminListStockLocations(true),
        adminListDistributors({ active: 'active' }),
      ]);
      setOverview(ov);
      setLocations(locs);
      setDistributors(dists);
    } catch (err) {
      setError(errorMessage(err, 'Could not load company stock.'));
    } finally {
      setLoading(false);
    }
  }, [locationId]);

  useEffect(() => { void load(); }, [load]);

  async function refresh() {
    setRefreshing(true);
    try { await load(true); } finally { setRefreshing(false); }
  }

  const activeLocations = useMemo(() => locations.filter(l => l.active), [locations]);

  const skuById = useMemo(() => {
    const map = new Map<string, CompanyStockSku>();
    for (const s of overview?.skus ?? []) map.set(s.product_id, s);
    return map;
  }, [overview?.skus]);

  const catalogueItems = useMemo(() => companySkusToCatalogue(overview?.skus ?? []), [overview?.skus]);
  const summary = overview?.summary;
  const valuation = overview?.valuation;

  return (
    <View style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
      >
        <View style={styles.headRow}>
          <View style={styles.fill}>
            <Text style={styles.title}>Company stock</Text>
            <Text style={styles.meta}>Warehouses &amp; manufacturing contractors</Text>
          </View>
          <Pressable onPress={() => setInDozen(v => !v)} style={styles.unitPill}>
            <Text style={styles.unitText}>{inDozen ? 'DZ' : 'Boxes'}</Text>
          </Pressable>
        </View>

        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading && !overview ? <Feedback busy text="Loading stock…" /> : null}

        {summary ? (
          <View style={styles.kpiRow}>
            <MiniKpi label="Owned" value={quantityLabel(summary.owned, inDozen)} />
            <MiniKpi label="Warehouse" value={quantityLabel(summary.at_warehouse, inDozen)} />
            <MiniKpi label="Contractors" value={quantityLabel(summary.at_contractors, inDozen)} />
            <MiniKpi label="Reserved" value={quantityLabel(summary.reserved, inDozen)} />
            <MiniKpi label="ATP" value={quantityLabel(summary.atp, inDozen)} accent />
          </View>
        ) : null}

        {valuation ? (
          <Card
            title={`Company stock value · ${valuation.basis_label}`}
            info="Total warehouse and contractor inventory valued using the configured valuation basis (currently MRP; switchable to cost price later without screen changes)."
          >
            <View style={styles.headRow}>
              <View style={styles.fill}>
                <Text style={styles.valTotal}>{money.format(valuation.total_value)}</Text>
                <Text style={styles.meta}>
                  {quantityLabel(valuation.total_units, inDozen)} · Valued at {valuation.basis_label}
                </Text>
              </View>
              <Pressable onPress={() => setShowValuationBreakdown(v => !v)} style={styles.miniBtn}>
                <Text style={styles.miniBtnText}>{showValuationBreakdown ? 'Hide split' : 'By collection'}</Text>
              </Pressable>
            </View>
            {showValuationBreakdown && valuation.by_collection.length > 0 ? (
              <View style={styles.valList}>
                {valuation.by_collection.map(c => (
                  <View key={c.collection} style={styles.valRow}>
                    <View style={styles.fill}>
                      <Text style={styles.valName}>{safeText(c.collection)}</Text>
                      <Text style={styles.meta}>{quantityLabel(c.units, inDozen)}</Text>
                    </View>
                    <Text style={styles.valAmt}>{money.format(c.value)}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
        ) : null}

        <View style={styles.actionRow}>
          <Pressable onPress={() => setEntryModal(true)} style={styles.actionBtn}>
            <Text style={styles.actionBtnText}>+ Entry</Text>
          </Pressable>
          <Pressable onPress={() => setTransferModal(true)} style={styles.actionBtn}>
            <Text style={styles.actionBtnText}>⇄ Transfer</Text>
          </Pressable>
          <Pressable onPress={() => setReconcileModal(true)} style={styles.actionBtn}>
            <Text style={styles.actionBtnText}>✓ Count</Text>
          </Pressable>
          <Pressable onPress={() => setHistoryTarget({ productId: null, title: 'All company stock movements' })} style={styles.actionBtn}>
            <Text style={styles.actionBtnText}>History</Text>
          </Pressable>
        </View>

        <Card title="Locations" info="Company warehouses and job-work contractors holding PrayPure stock.">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Pressable onPress={() => setLocationId('')} style={[styles.chip, !locationId && styles.chipOn]}>
              <Text style={[styles.chipText, !locationId && styles.chipTextOn]}>All locations</Text>
            </Pressable>
            {locations.map(loc => (
              <Pressable
                key={loc.id}
                onLongPress={() => setLocModal(loc)}
                onPress={() => setLocationId(cur => cur === loc.id ? '' : loc.id)}
                style={[styles.chip, locationId === loc.id && styles.chipOn, !loc.active && { opacity: 0.55 }]}
              >
                <Text style={[styles.chipText, locationId === loc.id && styles.chipTextOn]}>
                  {safeText(loc.name, 'Location')} ({loc.total_units})
                </Text>
              </Pressable>
            ))}
            <Pressable onPress={() => setLocModal({ kind: 'company_warehouse', active: true })} style={styles.chipAdd}>
              <Text style={styles.chipAddText}>+ Add location</Text>
            </Pressable>
          </ScrollView>
          {locationId ? (
            <Pressable
              onPress={() => {
                const found = locations.find(l => l.id === locationId);
                if (found) setLocModal(found);
              }}
            >
              <Text style={styles.linkText}>Edit selected location</Text>
            </Pressable>
          ) : null}
        </Card>

        <ProductBrowser
          embedded
          emptyText="No matching company stock items."
          error={error}
          groupSubtitle={(name, items) => {
            const ownedSum = items.reduce((s, it) => s + (skuById.get(it.id)?.owned ?? 0), 0);
            const valSum = items.reduce((s, it) => s + (skuById.get(it.id)?.valuation_amount ?? 0), 0);
            const lowCnt = items.filter(it => {
              const sk = skuById.get(it.id);
              return sk && (sk.out || sk.low);
            }).length;
            const parts = [quantityLabel(ownedSum, inDozen)];
            if (valSum > 0) parts.push(money.format(valSum));
            if (lowCnt > 0) parts.push(`${lowCnt} low/out`);
            return parts.join(' · ');
          }}
          loading={loading && catalogueItems.length === 0}
          mix={EMPTY_MIX}
          onRetry={() => void load()}
          products={catalogueItems}
          quantity={EMPTY_QTY}
          renderItemFooter={item => {
            const sku = skuById.get(item.id);
            if (!sku) return null;
            const locParts = (sku.breakdown ?? [])
              .map(b => `${safeText(b.location_name || b.name, 'Location')}: ${quantityLabel(b.units, inDozen)}`);
            return (
              <View style={styles.itemFooterWrap}>
                {locParts.length > 0 ? <Text style={styles.meta}>{locParts.join(' · ')}</Text> : null}
                <View style={styles.skuFooter}>
                  <Text style={styles.meta}>
                    Reorder {sku.reorder_level} bx · Reserved {sku.reserved}
                    {sku.valuation_amount != null && sku.valuation_amount > 0 ? ` · ${money.format(sku.valuation_amount)}` : ''}
                  </Text>
                  <View style={styles.miniRow}>
                    <Pressable onPress={() => setReorderTarget(sku)} style={styles.miniBtn}>
                      <Text style={styles.miniBtnText}>Reorder</Text>
                    </Pressable>
                    <Pressable onPress={() => setHistoryTarget({ productId: sku.product_id, title: `${safeText(sku.fragrance)} (${safeText(sku.sku)})` })} style={styles.miniBtn}>
                      <Text style={styles.miniBtnText}>Log</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            );
          }}
          renderItemMeta={item => {
            const sku = skuById.get(item.id);
            return sku ? <Text style={styles.meta}>SKU {safeText(sku.sku)}</Text> : null;
          }}
          renderItemRight={item => {
            const sku = skuById.get(item.id);
            if (!sku) return null;
            return (
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.skuQty, sku.out ? styles.qtyOut : sku.low ? styles.qtyLow : null]}>
                  {quantityLabel(sku.owned, inDozen)}
                </Text>
                <Text style={styles.meta}>ATP {quantityLabel(sku.atp, inDozen)}</Text>
              </View>
            );
          }}
        />
      </ScrollView>

      {locModal ? (
        <LocationModal
          initial={locModal}
          onClose={() => setLocModal(null)}
          onSaved={msg => { setLocModal(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      {entryModal && overview ? (
        <StockEntryModal
          locations={activeLocations}
          skus={overview.skus}
          onClose={() => setEntryModal(false)}
          onSaved={msg => { setEntryModal(false); setBanner(msg); void load(true); }}
        />
      ) : null}

      {transferModal && overview ? (
        <StockTransferModal
          locations={activeLocations}
          distributors={distributors}
          skus={overview.skus}
          onClose={() => setTransferModal(false)}
          onSaved={msg => { setTransferModal(false); setBanner(msg); void load(true); }}
        />
      ) : null}

      {reconcileModal && overview ? (
        <StockReconcileModal
          locations={activeLocations}
          skus={overview.skus}
          onClose={() => setReconcileModal(false)}
          onSaved={msg => { setReconcileModal(false); setBanner(msg); void load(true); }}
        />
      ) : null}

      {reorderTarget ? (
        <ReorderLevelModal
          locations={activeLocations}
          sku={reorderTarget}
          onClose={() => setReorderTarget(null)}
          onSaved={msg => { setReorderTarget(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      {historyTarget ? (
        <CompanyHistoryModal
          productId={historyTarget.productId}
          locationId={locationId || null}
          title={historyTarget.title}
          onClose={() => setHistoryTarget(null)}
        />
      ) : null}
    </View>
  );
}

// ── Distributor Stock, On-Behalf Ordering, Custom Rates & Stocking History ──

type DistSubTab = 'stock' | 'adjust' | 'order' | 'rates' | 'history';

function DistributorStockPane({ initialDistributorId = null }: { initialDistributorId?: string | null }) {
  const [distributors, setDistributors] = useState<AdminDistributorRow[]>([]);
  const [locations, setLocations] = useState<AdminStockLocation[]>([]);
  const [distributorId, setDistributorId] = useState(initialDistributorId ?? '');
  const [subTab, setSubTab] = useState<DistSubTab>('stock');
  const [statement, setStatement] = useState<StockStatement | null>(null);
  const [catalogue, setCatalogue] = useState<AdminDistributorCatalogueItem[]>([]);
  const [inDozen, setInDozen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Quick reorder level modal
  const [reorderSku, setReorderSku] = useState<{ productId: string; name: string; level: number } | null>(null);
  const [reorderVal, setReorderVal] = useState('');
  const [reorderBusy, setReorderBusy] = useState(false);

  // Batch adjust stock state
  const [adjKind, setAdjKind] = useState<StockEntryKind>('received');
  const [adjQty, setAdjQty] = useState<DraftQuantities>({});
  const [adjUnits, setAdjUnits] = useState<Record<string, LineUnit>>({});
  const [adjPrices, setAdjPrices] = useState<Record<string, string>>({});
  const [adjSaveRates, setAdjSaveRates] = useState(false);
  const [adjNote, setAdjNote] = useState('');
  const [adjPinned, setAdjPinned] = useState<string | undefined>(undefined);
  const [adjPinToken, setAdjPinToken] = useState(0);
  const [adjBusy, setAdjBusy] = useState(false);

  // Order on behalf state
  const [ordQty, setOrdQty] = useState<DraftQuantities>({});
  const [ordUnits, setOrdUnits] = useState<Record<string, LineUnit>>({});
  const [ordPrices, setOrdPrices] = useState<Record<string, string>>({});
  const [ordSaveRates, setOrdSaveRates] = useState(false);
  const [ordFulfilNow, setOrdFulfilNow] = useState(false);
  const [ordSourceLoc, setOrdSourceLoc] = useState('');
  const [ordNote, setOrdNote] = useState('');
  const [ordPinned, setOrdPinned] = useState<string | undefined>(undefined);
  const [ordPinToken, setOrdPinToken] = useState(0);
  const [ordBusy, setOrdBusy] = useState(false);

  // Distributor custom rate sheet state
  const [rateInputs, setRateInputs] = useState<Record<string, string>>({});
  const [rateNote, setRateNote] = useState('');
  const [rateBusy, setRateBusy] = useState(false);
  const [priceHistory, setPriceHistory] = useState<DistributorPriceHistoryRow[]>([]);
  const [showPriceHistory, setShowPriceHistory] = useState(false);

  // Stocking history state
  const defaultHistRange = useMemo(() => dateRangeForPreset('last_30_days'), []);
  const [histAllDates, setHistAllDates] = useState(false);
  const [histFrom, setHistFrom] = useState(defaultHistRange.from);
  const [histTo, setHistTo] = useState(defaultHistRange.to);
  const [histDays, setHistDays] = useState<DistributorStockHistoryDay[]>([]);
  const [histTotal, setHistTotal] = useState(0);
  const [histHasMore, setHistHasMore] = useState(false);
  const [histLoading, setHistLoading] = useState(false);
  const [histOffset, setHistOffset] = useState(0);

  useEffect(() => {
    if (initialDistributorId) setDistributorId(initialDistributorId);
  }, [initialDistributorId]);

  useEffect(() => {
    Promise.all([
      adminListDistributors({ active: 'active' }),
      adminListStockLocations(false),
    ]).then(([rows, locs]) => {
      setDistributors(rows);
      setLocations(locs);
      const primary = locs.find(l => l.kind === 'company_warehouse') ?? locs[0];
      if (primary) setOrdSourceLoc(cur => cur || primary.id);
      if (rows.length > 0) setDistributorId(cur => cur || rows[0].id);
      else setLoading(false);
    }, err => {
      setError(errorMessage(err, 'Could not load distributors.'));
      setLoading(false);
    });
  }, []);

  const loadDistributorData = useCallback(async () => {
    if (!distributorId) return;
    setLoading(true);
    setError('');
    try {
      const [stmt, cat] = await Promise.all([
        getDistributorStock(distributorId),
        adminDistributorCatalogue(distributorId),
      ]);
      setStatement(stmt);
      setCatalogue(cat);
      const nextRates: Record<string, string> = {};
      for (const item of cat) {
        nextRates[item.id] = item.is_custom ? String(item.unit_price) : '';
      }
      setRateInputs(nextRates);
    } catch (err) {
      setError(errorMessage(err, 'Could not load distributor stock.'));
    } finally {
      setLoading(false);
    }
  }, [distributorId]);

  useEffect(() => {
    setAdjQty({});
    setAdjPrices({});
    setOrdQty({});
    setOrdPrices({});
    void loadDistributorData();
  }, [loadDistributorData]);

  const loadHistory = useCallback(async (offset: number, append: boolean) => {
    if (!distributorId) return;
    setHistLoading(true);
    try {
      const res = await adminDistributorStockHistory({
        distributorId,
        from: histAllDates ? null : histFrom,
        to: histAllDates ? null : histTo,
        limit: 20,
        offset,
      });
      setHistTotal(res.total_entries);
      setHistHasMore(res.has_more);
      setHistOffset(offset + res.days.reduce((s, d) => s + d.entries.length, 0));
      setHistDays(prev => {
        if (!append) return res.days;
        const byDay = new Map<string, DistributorStockHistoryDay>();
        for (const d of prev) byDay.set(d.day, { ...d, entries: [...d.entries] });
        for (const d of res.days) {
          const existing = byDay.get(d.day);
          if (!existing) {
            byDay.set(d.day, d);
          } else {
            const seen = new Set(existing.entries.map(e => e.entry_key));
            for (const entry of d.entries) {
              if (!seen.has(entry.entry_key)) existing.entries.push(entry);
            }
            existing.entry_count = existing.entries.length;
            existing.net_delta = existing.entries.reduce((s, e) => s + e.total_delta, 0);
          }
        }
        return [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
      });
    } catch (err) {
      setError(errorMessage(err, 'Could not load stocking history.'));
    } finally {
      setHistLoading(false);
    }
  }, [distributorId, histAllDates, histFrom, histTo]);

  useEffect(() => {
    if (subTab === 'history' && distributorId) {
      void loadHistory(0, false);
    }
  }, [subTab, distributorId, loadHistory]);

  useEffect(() => {
    if (subTab === 'rates' && showPriceHistory && distributorId) {
      adminDistributorPriceHistory(distributorId, 60).then(setPriceHistory, () => undefined);
    }
  }, [subTab, showPriceHistory, distributorId]);

  const stockByProduct = useMemo(() => {
    const map = new Map<string, StockStatement['skus'][number]>();
    for (const s of statement?.skus ?? []) map.set(s.product_id, s);
    return map;
  }, [statement?.skus]);

  const catById = useMemo(() => {
    const map = new Map<string, AdminDistributorCatalogueItem>();
    for (const c of catalogue) map.set(c.id, c);
    return map;
  }, [catalogue]);

  const selectedDist = useMemo(
    () => distributors.find(d => d.id === distributorId) ?? null,
    [distributors, distributorId],
  );

  function applyVoiceChanges(
    changes: VoiceChange[],
    setQty: React.Dispatch<React.SetStateAction<DraftQuantities>>,
    setUnits: React.Dispatch<React.SetStateAction<Record<string, LineUnit>>>,
  ) {
    setQty(prev => {
      const next = { ...prev };
      for (const ch of changes) {
        if (!ch.productId) continue;
        const cur = Number(next[ch.productId] ?? 0) || 0;
        const nextNum = Math.max(0, cur + ch.units);
        if (nextNum <= 0) delete next[ch.productId];
        else next[ch.productId] = String(nextNum);
      }
      return next;
    });
    setUnits(prev => {
      const next = { ...prev };
      for (const ch of changes) {
        if (ch.productId) next[ch.productId] = ch.dozen ? 'dozen' : 'box';
      }
      return next;
    });
  }

  async function saveReorder() {
    if (!reorderSku || !distributorId || reorderBusy) return;
    const lvl = Math.max(0, Math.round(Number(reorderVal) || 0));
    setReorderBusy(true);
    try {
      await setReorderLevel(distributorId, reorderSku.productId, lvl);
      setReorderSku(null);
      setBanner('Reorder level updated.');
      await loadDistributorData();
    } catch (err) {
      setError(errorMessage(err, 'Could not update reorder level.'));
    } finally {
      setReorderBusy(false);
    }
  }

  // Adjust stock submission
  const adjEntries = useMemo(
    () => Object.entries(adjQty)
      .map(([pid, raw]): [string, number] => [pid, Number(raw) || 0])
      .filter(([, boxes]) => boxes > 0),
    [adjQty],
  );
  const adjTotalBoxes = useMemo(() => adjEntries.reduce((s, [, b]) => s + b, 0), [adjEntries]);

  async function submitAdjustBatch() {
    if (!distributorId || adjEntries.length === 0 || adjBusy) return;
    setAdjBusy(true);
    setError('');
    try {
      const items = adjEntries.map(([productId, boxes]) => {
        const colName = catById.get(productId)?.collection_name ?? '';
        const unit = lineUnitFor(colName, adjUnits[productId]);
        const step = unitStep(unit);
        const quantity = unit === 'dozen' && boxes % step === 0 ? boxes / step : boxes;
        const effectiveUnit: 'box' | 'dozen' = unit === 'dozen' && boxes % step === 0 ? 'dozen' : 'box';
        const priceStr = adjPrices[productId];
        const parsed = priceStr !== undefined && priceStr.trim() !== '' ? Number(priceStr) : null;
        return {
          product_id: productId,
          quantity,
          unit: effectiveUnit,
          unit_price: parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
          save_rate: adjSaveRates && parsed !== null && Number.isFinite(parsed) && parsed > 0,
        };
      });
      const res = await adminRecordDistributorStockBatch({
        batchKey: randomUUID(),
        distributorId,
        kind: adjKind,
        items,
        note: adjNote.trim() || null,
      });
      setAdjQty({});
      setAdjPrices({});
      setAdjNote('');
      setBanner(`Updated ${selectedDist?.display_name ?? 'distributor'} stock (${res.items_recorded} SKUs, ${res.total_delta >= 0 ? `+${res.total_delta}` : res.total_delta} bx).`);
      setSubTab('stock');
      await loadDistributorData();
    } catch (err) {
      setError(errorMessage(err, 'Could not save distributor stock batch.'));
    } finally {
      setAdjBusy(false);
    }
  }

  // Order on behalf submission
  const ordEntries = useMemo(
    () => Object.entries(ordQty)
      .map(([pid, raw]): [string, number] => [pid, Number(raw) || 0])
      .filter(([, boxes]) => boxes > 0),
    [ordQty],
  );
  const ordSummary = useMemo(() => {
    let boxes = 0;
    let total = 0;
    for (const [pid, b] of ordEntries) {
      boxes += b;
      const item = catById.get(pid);
      const custom = ordPrices[pid];
      const rate = custom !== undefined && custom.trim() !== '' && Number.isFinite(Number(custom)) && Number(custom) > 0
        ? Number(custom)
        : (item?.unit_price ?? 0);
      total += b * rate;
    }
    return { boxes, total };
  }, [ordEntries, catById, ordPrices]);

  async function submitOrderOnBehalf() {
    if (!distributorId || ordEntries.length === 0 || ordBusy) return;
    setOrdBusy(true);
    setError('');
    try {
      const lines = ordEntries.map(([productId, boxes]) => {
        const colName = catById.get(productId)?.collection_name ?? '';
        const unit = lineUnitFor(colName, ordUnits[productId]);
        const step = unitStep(unit);
        const quantity = unit === 'dozen' && boxes % step === 0 ? boxes / step : boxes;
        const effectiveUnit: 'box' | 'dozen' = unit === 'dozen' && boxes % step === 0 ? 'dozen' : 'box';
        const priceStr = ordPrices[productId];
        const parsed = priceStr !== undefined && priceStr.trim() !== '' ? Number(priceStr) : null;
        return {
          product_id: productId,
          unit: effectiveUnit,
          quantity,
          unit_price: parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
          save_rate: ordSaveRates && parsed !== null && Number.isFinite(parsed) && parsed > 0,
        };
      });
      const res = await placeStockOrder({
        requestId: randomUUID(),
        distributorId,
        lines,
        note: ordNote.trim() || null,
      });
      let msg = `Order ${res.order_number} placed on behalf of ${selectedDist?.display_name ?? 'distributor'} (${res.units} bx · ${money.format(res.total)}).`;
      if (ordFulfilNow) {
        await updateAdminStockOrderStatus(res.id, 'fulfil', ordNote.trim() || 'Fulfilled immediately on placement', {
          sourceLocationId: ordSourceLoc || null,
        });
        msg = `Order ${res.order_number} placed & fulfilled — ${res.units} bx added to ${selectedDist?.display_name ?? 'distributor'}'s stock.`;
      }
      setOrdQty({});
      setOrdPrices({});
      setOrdNote('');
      setBanner(msg);
      setSubTab('stock');
      await loadDistributorData();
    } catch (err) {
      setError(errorMessage(err, 'Could not place stock order on behalf of distributor.'));
    } finally {
      setOrdBusy(false);
    }
  }

  // Save custom distributor rates
  async function saveDistributorRates() {
    if (!distributorId || rateBusy) return;
    const changed: { product_id: string; unit_price: number | null }[] = [];
    for (const item of catalogue) {
      const raw = (rateInputs[item.id] ?? '').trim();
      const currentCustom = item.is_custom ? item.unit_price : null;
      if (raw === '') {
        if (currentCustom !== null) changed.push({ product_id: item.id, unit_price: null });
      } else {
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          setError(`Enter a valid positive rate for ${item.fragrance} (or leave blank for default).`);
          return;
        }
        if (currentCustom === null || Math.abs(parsed - currentCustom) > 0.001) {
          changed.push({ product_id: item.id, unit_price: parsed });
        }
      }
    }
    if (changed.length === 0) {
      setBanner('No rate changes to save.');
      return;
    }
    setRateBusy(true);
    setError('');
    try {
      const res = await adminSetDistributorPrices({
        distributorId,
        items: changed,
        note: rateNote.trim() || null,
        source: 'rate_sheet',
      });
      setRateNote('');
      setBanner(`Saved ${res.changed_count} rate ${res.changed_count === 1 ? 'change' : 'changes'} for ${selectedDist?.display_name ?? 'distributor'}.`);
      await loadDistributorData();
      if (showPriceHistory) {
        setPriceHistory(await adminDistributorPriceHistory(distributorId, 60));
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not save distributor rates.'));
    } finally {
      setRateBusy(false);
    }
  }

  const customRatesCount = useMemo(() => catalogue.filter(c => c.is_custom).length, [catalogue]);

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
        <View style={styles.headRow}>
          <View style={styles.fill}>
            <Text style={styles.title}>Distributor stock</Text>
            <Text style={styles.meta}>Stock levels, on-behalf orders, custom rates &amp; history</Text>
          </View>
          <Pressable onPress={() => setInDozen(v => !v)} style={styles.unitPill}>
            <Text style={styles.unitText}>{inDozen ? 'DZ' : 'Boxes'}</Text>
          </Pressable>
        </View>

        {banner ? <Feedback text={banner} /> : null}

        <Dropdown
          label="Distributor"
          onChange={setDistributorId}
          options={distributors.map(d => ({ value: d.id, label: d.territory ? `${d.display_name} · ${d.territory}` : d.display_name }))}
          placeholder="Select distributor"
          searchable
          value={distributorId}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {([
            ['stock', 'Stock'],
            ['adjust', 'Adjust stock'],
            ['order', 'Order on behalf'],
            ['rates', customRatesCount > 0 ? `Rates (${customRatesCount})` : 'Rates'],
            ['history', 'History'],
          ] as [DistSubTab, string][]).map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => { setError(''); setSubTab(key); }}
              style={[styles.chip, subTab === key && styles.chipOn]}
            >
              <Text style={[styles.chipText, subTab === key && styles.chipTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <ListError error={error} onRetry={() => void loadDistributorData()} />
        {loading && catalogue.length === 0 ? <Feedback busy text="Loading distributor stock…" /> : null}

        {/* 1. CURRENT STOCK (Grouped via ProductBrowser — Golden Rule) */}
        {subTab === 'stock' ? (
          <ProductBrowser
            embedded
            emptyText="No products found for this distributor."
            error={error}
            groupSubtitle={(name, items) => {
              const sum = items.reduce((s, it) => s + (stockByProduct.get(it.id)?.current ?? 0), 0);
              const restock = items.filter(it => stockByProduct.get(it.id)?.needs_restock).length;
              return restock > 0
                ? `${quantityLabel(sum, inDozen)} · ${restock} low`
                : quantityLabel(sum, inDozen);
            }}
            loading={loading && catalogue.length === 0}
            mix={EMPTY_MIX}
            onRetry={() => void loadDistributorData()}
            products={catalogue}
            quantity={EMPTY_QTY}
            renderItemFooter={item => {
              const st = stockByProduct.get(item.id);
              const cat = catById.get(item.id);
              return (
                <View style={styles.skuFooter}>
                  <Text style={styles.meta}>
                    Reorder {st?.reorder_level ?? 0} bx · Rate {money.format(cat?.unit_price ?? item.unit_price)}/bx
                    {cat?.is_custom ? ' (custom)' : ''}
                  </Text>
                  <Pressable
                    onPress={() => {
                      setReorderSku({ productId: item.id, name: `${item.fragrance} (${item.collection_name})`, level: st?.reorder_level ?? 0 });
                      setReorderVal(String(st?.reorder_level ?? 0));
                    }}
                    style={styles.miniBtn}
                  >
                    <Text style={styles.miniBtnText}>Set reorder</Text>
                  </Pressable>
                </View>
              );
            }}
            renderItemRight={item => {
              const st = stockByProduct.get(item.id);
              const cur = st?.current ?? 0;
              return (
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.skuQty, cur <= 0 ? styles.qtyOut : st?.needs_restock ? styles.qtyLow : null]}>
                    {quantityLabel(cur, inDozen)}
                  </Text>
                  <Text style={styles.meta}>On hand</Text>
                </View>
              );
            }}
          />
        ) : null}

        {/* 2. ADJUST EXISTING STOCK (Grouped ProductBrowser + Voice + Box/DZ + editable rate) */}
        {subTab === 'adjust' ? (
          <View style={{ gap: 10 }}>
            <Card title={`Adjust stock · ${selectedDist?.display_name ?? ''}`} info="Record opening stock, stock received, adjustments, or a physical stock count across multiple fragrances at once.">
              <Dropdown
                label="Entry type"
                onChange={v => setAdjKind(v as StockEntryKind)}
                options={DIST_STOCK_KINDS}
                value={adjKind}
              />
              <TextInput
                onChangeText={setAdjNote}
                placeholder="Reason / challan / note (optional)"
                placeholderTextColor={colour.muted}
                style={styles.input}
                value={adjNote}
              />
              <Pressable onPress={() => setAdjSaveRates(v => !v)} style={styles.toggleRow}>
                <Text style={styles.meta}>Also save any edited rates to this distributor&apos;s rate sheet</Text>
                <Text style={styles.linkText}>{adjSaveRates ? 'Yes' : 'No'}</Text>
              </Pressable>
            </Card>

            <VoiceOrderButton
              language="en"
              onApply={changes => applyVoiceChanges(changes, setAdjQty, setAdjUnits)}
              onOpenCollection={name => { setAdjPinned(name); setAdjPinToken(v => v + 1); }}
              products={catalogue}
            />

            <ProductBrowser
              embedded
              error={error}
              lineUnits={adjUnits}
              loading={loading && catalogue.length === 0}
              mix={EMPTY_MIX}
              onPrice={(key, val) => setAdjPrices(prev => ({ ...prev, [key]: val }))}
              onQuantity={(pid, boxes) => {
                setAdjQty(prev => {
                  const next = { ...prev };
                  if (boxes <= 0) delete next[pid];
                  else next[pid] = String(boxes);
                  return next;
                });
              }}
              onRetry={() => void loadDistributorData()}
              onToggleUnit={pid => setAdjUnits(prev => ({
                ...prev,
                [pid]: lineUnitFor(catById.get(pid)?.collection_name ?? '', prev[pid]) === 'dozen' ? 'box' : 'dozen',
              }))}
              pinnedCollection={adjPinned}
              pinToken={adjPinToken}
              prices={adjPrices}
              products={catalogue}
              quantity={adjQty}
              renderItemMeta={item => {
                const st = stockByProduct.get(item.id);
                const cat = catById.get(item.id);
                return (
                  <Text style={styles.meta}>
                    Current: {quantityLabel(st?.current ?? 0, inDozen)} · {money.format(cat?.unit_price ?? item.unit_price)}/bx{cat?.is_custom ? ' (custom)' : ''}
                  </Text>
                );
              }}
              showPrice
            />

            {adjEntries.length > 0 ? (
              <Card title={`Ready to save · ${adjEntries.length} SKUs · ${quantityLabel(adjTotalBoxes, inDozen)}`}>
                <Button
                  disabled={adjBusy}
                  label={adjBusy ? 'Saving stock…' : `Save ${DIST_STOCK_KINDS.find(k => k.value === adjKind)?.label ?? 'stock'}`}
                  onPress={() => void submitAdjustBatch()}
                />
              </Card>
            ) : null}
          </View>
        ) : null}

        {/* 3. ORDER ON BEHALF OF DISTRIBUTOR (Grouped ProductBrowser + Voice + Custom Rates + Optional Immediate Fulfil) */}
        {subTab === 'order' ? (
          <View style={{ gap: 10 }}>
            <Card
              title={`Order on behalf · ${selectedDist?.display_name ?? ''}`}
              info="Creates a distributor stock order tagged 'Placed by Admin' using this distributor's trade rates. Edit any line rate if needed."
            >
              <TextInput
                onChangeText={setOrdNote}
                placeholder="Order note / reference (optional)"
                placeholderTextColor={colour.muted}
                style={styles.input}
                value={ordNote}
              />
              <Pressable onPress={() => setOrdSaveRates(v => !v)} style={styles.toggleRow}>
                <Text style={styles.meta}>Save edited line rates to distributor&apos;s rate sheet</Text>
                <Text style={styles.linkText}>{ordSaveRates ? 'Yes' : 'No'}</Text>
              </Pressable>
              <Pressable onPress={() => setOrdFulfilNow(v => !v)} style={styles.toggleRow}>
                <Text style={styles.meta}>Mark fulfilled immediately (adds stock now)</Text>
                <Text style={styles.linkText}>{ordFulfilNow ? 'Fulfil now' : 'Keep Submitted'}</Text>
              </Pressable>
              {ordFulfilNow && locations.length > 0 ? (
                <Dropdown
                  clearLabel="Don't deduct company stock"
                  label="Dispatch from warehouse"
                  onChange={setOrdSourceLoc}
                  options={locations.map(l => ({ value: l.id, label: l.name }))}
                  placeholder="Select source warehouse"
                  value={ordSourceLoc}
                />
              ) : null}
            </Card>

            <VoiceOrderButton
              language="en"
              onApply={changes => applyVoiceChanges(changes, setOrdQty, setOrdUnits)}
              onOpenCollection={name => { setOrdPinned(name); setOrdPinToken(v => v + 1); }}
              products={catalogue}
            />

            <ProductBrowser
              embedded
              error={error}
              lineUnits={ordUnits}
              loading={loading && catalogue.length === 0}
              mix={EMPTY_MIX}
              onPrice={(key, val) => setOrdPrices(prev => ({ ...prev, [key]: val }))}
              onQuantity={(pid, boxes) => {
                setOrdQty(prev => {
                  const next = { ...prev };
                  if (boxes <= 0) delete next[pid];
                  else next[pid] = String(boxes);
                  return next;
                });
              }}
              onRetry={() => void loadDistributorData()}
              onToggleUnit={pid => setOrdUnits(prev => ({
                ...prev,
                [pid]: lineUnitFor(catById.get(pid)?.collection_name ?? '', prev[pid]) === 'dozen' ? 'box' : 'dozen',
              }))}
              pinnedCollection={ordPinned}
              pinToken={ordPinToken}
              prices={ordPrices}
              products={catalogue}
              quantity={ordQty}
              renderItemMeta={item => {
                const st = stockByProduct.get(item.id);
                const cat = catById.get(item.id);
                return (
                  <Text style={styles.meta}>
                    On hand: {quantityLabel(st?.current ?? 0, inDozen)} · Rate: {money.format(cat?.unit_price ?? item.unit_price)}/bx
                    {cat?.is_custom ? ' (custom)' : ''}
                  </Text>
                );
              }}
              showPrice
            />

            {ordEntries.length > 0 ? (
              <Card title={`Review on-behalf order · ${ordEntries.length} SKUs`}>
                <View style={styles.headRow}>
                  <Text style={styles.meta}>{quantityLabel(ordSummary.boxes, inDozen)}</Text>
                  <Text style={styles.valTotal}>{money.format(ordSummary.total)}</Text>
                </View>
                <Button
                  disabled={ordBusy}
                  label={ordBusy ? 'Placing order…' : ordFulfilNow ? 'Place & fulfil order' : 'Place stock order'}
                  onPress={() => void submitOrderOnBehalf()}
                />
              </Card>
            ) : null}
          </View>
        ) : null}

        {/* 4. DISTRIBUTOR RATE SHEET (Grouped via ProductBrowser + Rate Change History) */}
        {subTab === 'rates' ? (
          <View style={{ gap: 10 }}>
            <Card
              title={`Distributor rates · ${selectedDist?.display_name ?? ''}`}
              info="Leave a fragrance blank to inherit the default catalogue distributor rate. Custom overrides apply to this distributor's future stock orders and admin on-behalf orders."
            >
              <TextInput
                onChangeText={setRateNote}
                placeholder="Reason for rate change (optional)"
                placeholderTextColor={colour.muted}
                style={styles.input}
                value={rateNote}
              />
              <View style={styles.rowGap}>
                <View style={styles.fill}>
                  <Button
                    disabled={rateBusy}
                    label={rateBusy ? 'Saving rates…' : 'Save custom rates'}
                    onPress={() => void saveDistributorRates()}
                  />
                </View>
                <Pressable onPress={() => setShowPriceHistory(v => !v)} style={styles.miniBtn}>
                  <Text style={styles.miniBtnText}>{showPriceHistory ? 'Hide history' : 'Rate history'}</Text>
                </Pressable>
              </View>
            </Card>

            {showPriceHistory ? (
              <Card title="Recent rate changes">
                {priceHistory.length === 0 ? (
                  <Text style={styles.meta}>No custom rate changes recorded for this distributor yet.</Text>
                ) : (
                  priceHistory.map(h => (
                    <View key={h.id} style={styles.histRow}>
                      <Text style={styles.skuName}>{safeText(h.fragrance)} · {safeText(h.collection)}</Text>
                      <Text style={styles.meta}>
                        {h.old_price != null ? money.format(h.old_price) : 'Default'} → {h.new_price != null ? money.format(h.new_price) : 'Default'}
                        {h.changed_by_name ? ` · by ${h.changed_by_name}` : ''}
                      </Text>
                      <Text style={styles.meta}>
                        {orderDate.format(new Date(h.created_at))}{h.note ? ` · ${h.note}` : ''}
                      </Text>
                    </View>
                  ))
                )}
              </Card>
            ) : null}

            <ProductBrowser
              embedded
              emptyText="No catalogue items found."
              error={error}
              groupSubtitle={(name, items) => {
                const customCnt = items.filter(it => catById.get(it.id)?.is_custom).length;
                const defRate = catById.get(items[0]?.id ?? '')?.default_price ?? items[0]?.unit_price ?? 0;
                return customCnt > 0
                  ? `Default ${money.format(defRate)}/bx · ${customCnt} custom`
                  : `Default ${money.format(defRate)}/bx`;
              }}
              loading={loading && catalogue.length === 0}
              mix={EMPTY_MIX}
              onRetry={() => void loadDistributorData()}
              products={catalogue}
              quantity={EMPTY_QTY}
              renderItemMeta={item => {
                const cat = catById.get(item.id);
                return (
                  <Text style={styles.meta}>
                    Default {money.format(cat?.default_price ?? item.unit_price)}/bx
                    {cat?.is_custom ? ' · Custom active' : ''}
                  </Text>
                );
              }}
              renderItemRight={item => (
                <TextInput
                  keyboardType="decimal-pad"
                  onChangeText={t => setRateInputs(prev => ({ ...prev, [item.id]: t }))}
                  placeholder={String(catById.get(item.id)?.default_price ?? item.unit_price)}
                  placeholderTextColor={colour.muted}
                  style={styles.rateInput}
                  value={rateInputs[item.id] ?? ''}
                />
              )}
            />
          </View>
        ) : null}

        {/* 5. STOCKING HISTORY (Date -> Entry + Source Badge -> Product Group -> Fragrances) */}
        {subTab === 'history' ? (
          <View style={{ gap: 10 }}>
            <Card title={`Stocking history · ${selectedDist?.display_name ?? ''}`}>
              <View style={styles.chips}>
                <Pressable onPress={() => setHistAllDates(false)} style={[styles.chip, !histAllDates && styles.chipOn]}>
                  <Text style={[styles.chipText, !histAllDates && styles.chipTextOn]}>Date range</Text>
                </Pressable>
                <Pressable onPress={() => setHistAllDates(true)} style={[styles.chip, histAllDates && styles.chipOn]}>
                  <Text style={[styles.chipText, histAllDates && styles.chipTextOn]}>All dates</Text>
                </Pressable>
              </View>
              {!histAllDates ? (
                <OrderDateBar
                  from={histFrom}
                  onChange={(f, t) => { setHistFrom(f); setHistTo(t); }}
                  presets={['today', 'this_week', 'this_month', 'last_30_days', 'this_year']}
                  to={histTo}
                />
              ) : null}
              <Text style={styles.meta}>
                {histTotal} matching stocking {histTotal === 1 ? 'entry' : 'entries'}
              </Text>
            </Card>

            {histLoading && histDays.length === 0 ? <Feedback busy text="Loading stocking history…" /> : null}
            {!histLoading && histDays.length === 0 ? (
              <Card title="No stocking history">
                <Text style={styles.meta}>No stock adjustments or fulfilled stock orders recorded in this range.</Text>
              </Card>
            ) : null}

            {histDays.map(day => (
              <View key={day.day} style={styles.daySection}>
                <View style={styles.dayHeader}>
                  <Text style={styles.dayTitle}>{formatShortDay(day.day)}</Text>
                  <Text style={[styles.dayNet, day.net_delta >= 0 ? styles.qtyIn : styles.qtyOut]}>
                    {day.net_delta >= 0 ? `+${day.net_delta}` : day.net_delta} bx · {day.entry_count} {day.entry_count === 1 ? 'entry' : 'entries'}
                  </Text>
                </View>

                {day.entries.map(entry => (
                  <Card key={entry.entry_key}>
                    <View style={styles.headRow}>
                      <View style={styles.entryBadgeRow}>
                        <View style={[
                          styles.sourceBadge,
                          entry.source_kind === 'admin_on_behalf_order'
                            ? styles.sourceBlue
                            : entry.source_kind === 'reversal'
                              ? styles.sourceRed
                              : entry.source_kind === 'admin_adjustment'
                                ? styles.sourceAmber
                                : styles.sourceGreen,
                        ]}>
                          <Text style={styles.sourceBadgeText}>{entry.source_label}</Text>
                        </View>
                        {entry.order_number ? <Text style={styles.orderNumText}>{entry.order_number}</Text> : null}
                      </View>
                      <Text style={[styles.skuQty, entry.total_delta >= 0 ? styles.qtyIn : styles.qtyOut]}>
                        {entry.total_delta >= 0 ? `+${entry.total_delta}` : entry.total_delta} bx
                      </Text>
                    </View>
                    <Text style={styles.meta}>
                      {orderDate.format(new Date(entry.created_at))}
                      {entry.actor_name ? ` · ${entry.actor_name}` : ''}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </Text>

                    {entry.products.map(group => (
                      <View key={`${entry.entry_key}-${group.collection}`} style={styles.histGroup}>
                        <View style={styles.headRow}>
                          <Text style={styles.histGroupTitle}>{safeText(group.collection)}</Text>
                          <Text style={styles.histGroupDelta}>
                            {group.total_delta >= 0 ? `+${group.total_delta}` : group.total_delta} bx
                          </Text>
                        </View>
                        {group.fragrances.map(f => (
                          <View key={f.id} style={styles.histFragRow}>
                            <Text style={styles.histFragName}>{safeText(f.fragrance)}</Text>
                            <Text style={styles.histFragQty}>
                              {f.delta >= 0 ? `+${f.delta}` : f.delta} bx
                              {f.unit_price != null ? ` · ${money.format(f.unit_price)}` : ''}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ))}
                  </Card>
                ))}
              </View>
            ))}

            {histHasMore ? (
              <Button
                disabled={histLoading}
                label={histLoading ? 'Loading…' : 'Load earlier entries'}
                onPress={() => void loadHistory(histOffset, true)}
                quiet
              />
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <Modal visible={Boolean(reorderSku)} transparent animationType="fade" onRequestClose={() => setReorderSku(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Reorder level (boxes)</Text>
            <Text style={styles.meta}>{reorderSku?.name}</Text>
            <TextInput
              keyboardType="number-pad"
              onChangeText={setReorderVal}
              placeholder="Boxes"
              placeholderTextColor={colour.muted}
              style={styles.input}
              value={reorderVal}
            />
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={() => setReorderSku(null)} quiet /></View>
              <View style={styles.fill}><Button disabled={reorderBusy} label={reorderBusy ? 'Saving…' : 'Save'} onPress={() => void saveReorder()} /></View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ── Modals for Owned Stock (All Using Grouped ProductBrowser — Golden Rule) ──

function LocationModal({
  initial, onClose, onSaved,
}: {
  initial: Partial<AdminStockLocation>;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [name, setName] = useState(initial.name ?? '');
  const [kind, setKind] = useState<StockLocationKind>(initial.kind ?? 'company_warehouse');
  const [contact, setContact] = useState(initial.contact_person ?? '');
  const [phone, setPhone] = useState(initial.phone ?? '');
  const [city, setCity] = useState(initial.city ?? '');
  const [address, setAddress] = useState(initial.address ?? '');
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [active, setActive] = useState(initial.active ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setErr('');
    try {
      await adminUpsertStockLocation({
        id: initial.id ?? null,
        name,
        kind,
        contactPerson: contact,
        phone,
        city,
        address,
        notes,
        active,
      });
      onSaved(initial.id ? `Updated ${name.trim()}.` : `Added ${name.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not save location.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{initial.id ? 'Edit location' : 'Add stock location'}</Text>
            <TextInput onChangeText={setName} placeholder="Location name *" placeholderTextColor={colour.muted} style={styles.input} value={name} />
            <Dropdown
              label="Type"
              onChange={v => setKind(v as StockLocationKind)}
              options={[
                { value: 'company_warehouse', label: 'Company warehouse' },
                { value: 'contractor', label: 'Contractor / job-work' },
                { value: 'transit', label: 'In transit' },
              ]}
              value={kind}
            />
            <TextInput onChangeText={setContact} placeholder="Contact person" placeholderTextColor={colour.muted} style={styles.input} value={contact} />
            <TextInput keyboardType="phone-pad" onChangeText={setPhone} placeholder="Phone" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
            <TextInput onChangeText={setCity} placeholder="City" placeholderTextColor={colour.muted} style={styles.input} value={city} />
            <TextInput onChangeText={setAddress} placeholder="Address" placeholderTextColor={colour.muted} style={styles.input} value={address} />
            <TextInput onChangeText={setNotes} placeholder="Notes" placeholderTextColor={colour.muted} style={styles.input} value={notes} />
            {initial.id ? (
              <Pressable onPress={() => setActive(v => !v)} style={styles.toggleRow}>
                <Text style={styles.skuName}>Active location</Text>
                <Text style={styles.linkText}>{active ? 'Active' : 'Inactive'}</Text>
              </Pressable>
            ) : null}
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy || !name.trim()} label={busy ? 'Saving…' : 'Save'} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function StockEntryModal({
  locations, skus, onClose, onSaved,
}: {
  locations: AdminStockLocation[];
  skus: CompanyStockSku[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [reason, setReason] = useState<'opening' | 'production_inward' | 'purchase_inward' | 'wastage' | 'damage' | 'sample' | 'adjustment'>('production_inward');
  const [qty, setQty] = useState<DraftQuantities>({});
  const [units, setUnits] = useState<Record<string, LineUnit>>({});
  const [batchRef, setBatchRef] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  const catalogue = useMemo(() => companySkusToCatalogue(skus), [skus]);
  const catById = useMemo(() => new Map(catalogue.map(c => [c.id, c])), [catalogue]);
  const meta = ENTRY_REASONS.find(r => r.value === reason);
  const selected = useMemo(
    () => Object.entries(qty).map(([pid, raw]): [string, number] => [pid, Number(raw) || 0]).filter(([, b]) => b > 0),
    [qty],
  );

  async function save() {
    if (!locationId || busy) return;
    if (selected.length === 0) {
      setErr('Add quantity for at least one fragrance.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const lines = selected.map(([product_id, boxes]) => ({
        product_id,
        delta: meta?.negative ? -Math.abs(boxes) : Math.abs(boxes),
      }));
      const res = await adminRecordCompanyStockBatch({
        requestId: randomUUID(),
        locationId,
        reason,
        lines,
        batchRef: batchRef.trim() || null,
        note: note.trim() || null,
      });
      onSaved(`Stock entry saved (${res.net_units > 0 ? `+${res.net_units}` : res.net_units} bx).`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not record stock entry.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Record company stock entry</Text>
            <Dropdown
              label="Location"
              onChange={setLocationId}
              options={locations.map(l => ({ value: l.id, label: l.name }))}
              value={locationId}
            />
            <Dropdown
              label="Reason"
              onChange={v => setReason(v as typeof reason)}
              options={ENTRY_REASONS.map(r => ({ value: r.value, label: r.label }))}
              value={reason}
            />
            <Text style={styles.meta}>Select products &amp; quantities ({meta?.negative ? 'deducted' : 'added'}):</Text>
            <ProductBrowser
              embedded
              error=""
              lineUnits={units}
              loading={false}
              mix={EMPTY_MIX}
              onQuantity={(pid, boxes) => setQty(prev => {
                const next = { ...prev };
                if (boxes <= 0) delete next[pid];
                else next[pid] = String(boxes);
                return next;
              })}
              onRetry={() => undefined}
              onToggleUnit={pid => setUnits(prev => ({
                ...prev,
                [pid]: lineUnitFor(catById.get(pid)?.collection_name ?? '', prev[pid]) === 'dozen' ? 'box' : 'dozen',
              }))}
              products={catalogue}
              quantity={qty}
            />
            <TextInput onChangeText={setBatchRef} placeholder="Batch / Challan ref (optional)" placeholderTextColor={colour.muted} style={styles.input} value={batchRef} />
            <TextInput onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor={colour.muted} style={styles.input} value={note} />
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy || selected.length === 0} label={busy ? 'Saving…' : `Save (${selected.length})`} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function StockTransferModal({
  locations, distributors, skus, onClose, onSaved,
}: {
  locations: AdminStockLocation[];
  distributors: AdminDistributorRow[];
  skus: CompanyStockSku[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [fromLoc, setFromLoc] = useState(locations[0]?.id ?? '');
  const [toKind, setToKind] = useState<'location' | 'distributor'>('location');
  const [toLoc, setToLoc] = useState(locations[1]?.id ?? locations[0]?.id ?? '');
  const [toDist, setToDist] = useState(distributors[0]?.id ?? '');
  const [qty, setQty] = useState<DraftQuantities>({});
  const [units, setUnits] = useState<Record<string, LineUnit>>({});
  const [challanRef, setChallanRef] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  const catalogue = useMemo(() => companySkusToCatalogue(skus), [skus]);
  const catById = useMemo(() => new Map(catalogue.map(c => [c.id, c])), [catalogue]);
  const selected = useMemo(
    () => Object.entries(qty).map(([pid, raw]): [string, number] => [pid, Number(raw) || 0]).filter(([, b]) => b > 0),
    [qty],
  );

  async function save() {
    if (!fromLoc || busy) return;
    if (selected.length === 0) {
      setErr('Add boxes to transfer for at least one fragrance.');
      return;
    }
    if (toKind === 'location' && (!toLoc || toLoc === fromLoc)) {
      setErr('Pick a different destination location.');
      return;
    }
    if (toKind === 'distributor' && !toDist) {
      setErr('Pick a destination distributor.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const res = await adminTransferCompanyStock({
        requestId: randomUUID(),
        fromLocationId: fromLoc,
        toKind,
        toLocationId: toKind === 'location' ? toLoc : null,
        toDistributorId: toKind === 'distributor' ? toDist : null,
        lines: selected.map(([product_id, boxes]) => ({ product_id, units: boxes })),
        challanRef: challanRef.trim() || null,
        note: note.trim() || null,
      });
      onSaved(`Transferred ${res.units} boxes.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not transfer stock.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Transfer stock</Text>
            <Dropdown label="From location" onChange={setFromLoc} options={locations.map(l => ({ value: l.id, label: l.name }))} value={fromLoc} />
            <Dropdown
              label="Transfer destination"
              onChange={v => setToKind(v as 'location' | 'distributor')}
              options={[
                { value: 'location', label: 'Another warehouse / contractor' },
                { value: 'distributor', label: 'Dispatch to distributor' },
              ]}
              value={toKind}
            />
            {toKind === 'location' ? (
              <Dropdown label="To location" onChange={setToLoc} options={locations.map(l => ({ value: l.id, label: l.name }))} value={toLoc} />
            ) : (
              <Dropdown
                label="To distributor"
                onChange={setToDist}
                options={distributors.map(d => ({ value: d.id, label: d.display_name }))}
                searchable
                value={toDist}
              />
            )}
            <ProductBrowser
              embedded
              error=""
              lineUnits={units}
              loading={false}
              mix={EMPTY_MIX}
              onQuantity={(pid, boxes) => setQty(prev => {
                const next = { ...prev };
                if (boxes <= 0) delete next[pid];
                else next[pid] = String(boxes);
                return next;
              })}
              onRetry={() => undefined}
              onToggleUnit={pid => setUnits(prev => ({
                ...prev,
                [pid]: lineUnitFor(catById.get(pid)?.collection_name ?? '', prev[pid]) === 'dozen' ? 'box' : 'dozen',
              }))}
              products={catalogue}
              quantity={qty}
            />
            <TextInput onChangeText={setChallanRef} placeholder="Challan ref (optional)" placeholderTextColor={colour.muted} style={styles.input} value={challanRef} />
            <TextInput onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor={colour.muted} style={styles.input} value={note} />
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy || selected.length === 0} label={busy ? 'Saving…' : `Transfer (${selected.length})`} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function StockReconcileModal({
  locations, skus, onClose, onSaved,
}: {
  locations: AdminStockLocation[];
  skus: CompanyStockSku[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  const catalogue = useMemo(() => companySkusToCatalogue(skus), [skus]);
  const skuById = useMemo(() => {
    const map = new Map<string, CompanyStockSku>();
    for (const s of skus) map.set(s.product_id, s);
    return map;
  }, [skus]);

  const enteredCounts = useMemo(
    () => Object.entries(counts)
      .filter(([, text]) => text.trim() !== '')
      .map(([product_id, text]) => ({ product_id, counted: Math.round(Number(text)) }))
      .filter(c => Number.isFinite(c.counted) && c.counted >= 0),
    [counts],
  );

  async function save() {
    if (!locationId || busy) return;
    if (enteredCounts.length === 0) {
      setErr('Enter a physical count (0 or more) for at least one fragrance.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const res = await adminReconcileCompanyStock({
        requestId: randomUUID(),
        locationId,
        counts: enteredCounts,
        note: note.trim() || null,
      });
      onSaved(`Reconciled ${enteredCounts.length} SKUs (${res.total_delta >= 0 ? `+${res.total_delta}` : res.total_delta} bx adjustment).`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not reconcile stock.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Physical stock count</Text>
            <Dropdown label="Location" onChange={setLocationId} options={locations.map(l => ({ value: l.id, label: l.name }))} value={locationId} />
            <Text style={styles.meta}>Enter actual counted boxes for any SKU (leave blank to skip):</Text>
            <ProductBrowser
              embedded
              error=""
              loading={false}
              mix={EMPTY_MIX}
              onRetry={() => undefined}
              products={catalogue}
              quantity={EMPTY_QTY}
              renderItemMeta={item => {
                const sku = skuById.get(item.id);
                const cur = sku?.breakdown.find(b => b.location_id === locationId)?.units ?? 0;
                return <Text style={styles.meta}>System balance here: {cur} bx</Text>;
              }}
              renderItemRight={item => (
                <TextInput
                  keyboardType="number-pad"
                  onChangeText={t => setCounts(prev => ({ ...prev, [item.id]: t }))}
                  placeholder="Count"
                  placeholderTextColor={colour.muted}
                  style={styles.rateInput}
                  value={counts[item.id] ?? ''}
                />
              )}
            />
            <TextInput onChangeText={setNote} placeholder="Count note / reason" placeholderTextColor={colour.muted} style={styles.input} value={note} />
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy || enteredCounts.length === 0} label={busy ? 'Saving…' : `Save (${enteredCounts.length})`} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function ReorderLevelModal({
  locations, sku, onClose, onSaved,
}: {
  locations: AdminStockLocation[];
  sku: CompanyStockSku;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [levelText, setLevelText] = useState(String(sku.reorder_level));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    if (!locationId || busy) return;
    const level = Math.max(0, Math.round(Number(levelText) || 0));
    setBusy(true);
    setErr('');
    try {
      await adminSetCompanyReorderLevel(locationId, sku.product_id, level);
      onSaved(`Reorder level set to ${level} bx for ${safeText(sku.fragrance)}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not update reorder level.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Set reorder level</Text>
          <Text style={styles.meta}>{safeText(sku.fragrance)} · {safeText(sku.collection)}</Text>
          <Dropdown label="Location" onChange={setLocationId} options={locations.map(l => ({ value: l.id, label: l.name }))} value={locationId} />
          <TextInput keyboardType="number-pad" onChangeText={setLevelText} placeholder="Boxes" placeholderTextColor={colour.muted} style={styles.input} value={levelText} />
          {err ? <Feedback error text={err} /> : null}
          <View style={styles.modalBtns}>
            <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
            <View style={styles.fill}><Button disabled={busy} label={busy ? 'Saving…' : 'Save'} onPress={() => void save()} /></View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function CompanyHistoryModal({
  productId, locationId, title, onClose,
}: {
  productId: string | null;
  locationId: string | null;
  title: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<CompanyStockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  useEffect(() => {
    adminCompanyStockHistory(productId, locationId, 80).then(setRows, e => setErr(errorMessage(e, 'Could not load history.'))).finally(() => setLoading(false));
  }, [productId, locationId]);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.modalCard, { maxHeight: '85%' }]}>
          <Text style={styles.modalTitle}>{title}</Text>
          {loading ? <Feedback busy text="Loading movements…" /> : null}
          {err ? <Feedback error text={err} /> : null}
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8 }}>
            {!loading && rows.length === 0 ? <Text style={styles.meta}>No movements recorded.</Text> : null}
            {rows.map(m => (
              <View key={m.id} style={styles.histRow}>
                <View style={styles.headRow}>
                  <Text style={styles.skuName}>{safeText(m.fragrance || m.collection)}</Text>
                  <Text style={[styles.skuQty, m.delta >= 0 ? styles.qtyIn : styles.qtyOut]}>
                    {m.delta >= 0 ? `+${m.delta}` : m.delta} bx
                  </Text>
                </View>
                <Text style={styles.meta}>
                  {companyStockReasonNames[m.reason] || m.reason} · {safeText(m.location_name)} · {orderDate.format(new Date(m.created_at))}
                </Text>
                {m.batch_ref || m.note ? (
                  <Text style={styles.meta}>{[m.batch_ref, m.note].filter(Boolean).join(' · ')}</Text>
                ) : null}
              </View>
            ))}
          </ScrollView>
          <Button label="Close" onPress={onClose} quiet />
        </View>
      </View>
    </Modal>
  );
}

function MiniKpi({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={[styles.miniKpi, accent && styles.miniKpiAccent]}>
      <Text style={styles.miniKpiLabel}>{label}</Text>
      <Text style={[styles.miniKpiVal, accent && { color: colour.brand }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: { flex: 1 },
  pad: { padding: 14, gap: 10, paddingBottom: 28 },
  segBar: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colour.paper, borderBottomWidth: 1, borderBottomColor: colour.outline },
  segBtn: { flex: 1, minHeight: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  segBtnOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  segText: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  segTextOn: { color: colour.white },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colour.ink, fontSize: 22, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 12, lineHeight: 17 },
  unitPill: { paddingHorizontal: 12, minHeight: 38, borderRadius: 10, borderWidth: 1, borderColor: colour.brand, backgroundColor: colour.accent, alignItems: 'center', justifyContent: 'center' },
  unitText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  miniKpi: { minWidth: '30%', flexGrow: 1, backgroundColor: colour.paper, borderWidth: 1, borderColor: colour.outline, borderRadius: 10, padding: 8, gap: 2 },
  miniKpiAccent: { backgroundColor: colour.accent, borderColor: colour.brand },
  miniKpiLabel: { color: colour.muted, fontSize: 11, fontWeight: '700' },
  miniKpiVal: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  valTotal: { color: colour.brand, fontSize: 22, fontWeight: '800' },
  valList: { borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 8, gap: 6 },
  valRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  valName: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  valAmt: { color: colour.ink, fontSize: 14, fontWeight: '800' },
  actionRow: { flexDirection: 'row', gap: 6 },
  actionBtn: { flex: 1, minHeight: 40, borderRadius: 10, backgroundColor: colour.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  actionBtnText: { color: colour.white, fontSize: 12, fontWeight: '800' },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  chipAdd: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: colour.brand, backgroundColor: colour.accent },
  chipAddText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  rateInput: { minWidth: 82, minHeight: 38, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 10, fontSize: 14, fontWeight: '700', paddingHorizontal: 10, textAlign: 'right' },
  skuName: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  skuQty: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  qtyOut: { color: colour.error },
  qtyLow: { color: '#9A5B13' },
  qtyIn: { color: '#1F5E3B' },
  itemFooterWrap: { gap: 4, borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 6 },
  skuFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  miniRow: { flexDirection: 'row', gap: 6 },
  miniBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  miniBtnText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  linkText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: colour.paper, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, padding: 16, gap: 10 },
  modalTitle: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  modalBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  rowGap: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingVertical: 4 },
  histRow: { backgroundColor: colour.white, borderWidth: 1, borderColor: colour.line, borderRadius: 10, padding: 10, gap: 3 },
  daySection: { gap: 8 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingTop: 4 },
  dayTitle: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  dayNet: { fontSize: 13, fontWeight: '800' },
  entryBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 },
  sourceBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1 },
  sourceBlue: { backgroundColor: '#E3EFFC', borderColor: '#A9CBEF' },
  sourceAmber: { backgroundColor: '#FDEBD0', borderColor: '#E6B87A' },
  sourceGreen: { backgroundColor: '#E2F3E7', borderColor: '#A3D5B1' },
  sourceRed: { backgroundColor: '#FCEEEB', borderColor: '#E6A79E' },
  sourceBadgeText: { color: colour.ink, fontSize: 11, fontWeight: '800' },
  orderNumText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  histGroup: { backgroundColor: colour.background, borderRadius: 10, padding: 8, gap: 4, borderWidth: 1, borderColor: colour.line },
  histGroupTitle: { color: colour.ink, fontSize: 13, fontWeight: '800' },
  histGroupDelta: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  histFragRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 6 },
  histFragName: { color: colour.ink, fontSize: 13 },
  histFragQty: { color: colour.muted, fontSize: 12, fontWeight: '700' },
});
