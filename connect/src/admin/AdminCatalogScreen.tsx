import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  adminListCatalog, adminListPriceHistory, adminSetProductActive, adminUpsertCollection, adminUpsertProduct,
  type AdminCollectionRow, type AdminProductRow, type PriceHistoryRow,
} from '../adminApi';
import type { CatalogueItem } from '../api';
import { ConfirmSheet } from '../ConfirmSheet';
import { Dropdown } from '../Dropdown';
import { ProductBrowser } from '../ProductBrowser';
import { colour, errorMessage, money, orderDate, safeText } from '../format';
import { BackButton, Button, Card, Feedback, ListError, useKeyboardHeight } from '../ui';

const EMPTY_MIX = {};
const EMPTY_QTY = {};

type CatSegment = 'collections' | 'products' | 'history';

export function AdminCatalogScreen({ onClose }: { onClose: () => void }) {
  const [segment, setSegment] = useState<CatSegment>('collections');
  const [collections, setCollections] = useState<AdminCollectionRow[]>([]);
  const [products, setProducts] = useState<AdminProductRow[]>([]);
  const [history, setHistory] = useState<PriceHistoryRow[]>([]);
  const [collectionFilter, setCollectionFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [editCol, setEditCol] = useState<null | Partial<AdminCollectionRow>>(null);
  const [editProd, setEditProd] = useState<null | Partial<AdminProductRow>>(null);
  const [toggleProd, setToggleProd] = useState<AdminProductRow | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const [cat, hist] = await Promise.all([
        adminListCatalog({
          collectionId: collectionFilter || null,
          active: activeFilter,
          query: search.trim() || null,
        }),
        adminListPriceHistory(60),
      ]);
      setCollections(cat.collections);
      setProducts(cat.products);
      setHistory(hist);
    } catch (e) {
      setError(errorMessage(e, 'Could not load catalog.'));
    } finally {
      setLoading(false);
    }
  }, [collectionFilter, activeFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 180);
    return () => clearTimeout(t);
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    try { await load(true); } finally { setRefreshing(false); }
  }

  async function confirmToggleProd(reason: string) {
    if (!toggleProd || toggleBusy) return;
    setToggleBusy(true);
    try {
      await adminSetProductActive(toggleProd.id, !toggleProd.active, reason || null);
      setBanner(`${toggleProd.fragrance} ${toggleProd.active ? 'archived' : 'restored'}.`);
      setToggleProd(null);
      await load(true);
    } catch (e) {
      setError(errorMessage(e, 'Could not update product status.'));
    } finally {
      setToggleBusy(false);
    }
  }

  return (
    <View style={styles.flex}>
      <View style={styles.topBar}>
        <BackButton onPress={onClose} />
        <View style={styles.segBar}>
          {([
            ['collections', 'Collections'],
            ['products', 'Products'],
            ['history', 'Price History'],
          ] as [CatSegment, string][]).map(([k, lbl]) => (
            <Pressable key={k} onPress={() => setSegment(k)} style={[styles.segBtn, segment === k && styles.segBtnOn]}>
              <Text style={[styles.segText, segment === k && styles.segTextOn]}>{lbl}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
      >
        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading && collections.length === 0 ? <Feedback busy text="Loading catalog…" /> : null}

        {segment === 'collections' ? (
          <>
            <View style={styles.headRow}>
              <Text style={styles.title}>Collections &amp; Pricing</Text>
              <Pressable onPress={() => setEditCol({ active: true, expected_skus: 6, sort_order: 0 })} style={styles.addBtn}>
                <Text style={styles.addBtnText}>+ Collection</Text>
              </Pressable>
            </View>
            {collections.map(c => (
              <Card key={c.id}>
                <View style={styles.headRow}>
                  <View style={styles.fill}>
                    <Text style={styles.name}>{c.name}{!c.active ? ' (Inactive)' : ''}</Text>
                    <Text style={styles.meta}>Active SKUs: {c.active_skus}/{c.total_skus}</Text>
                  </View>
                  <Pressable onPress={() => setEditCol(c)} style={styles.miniBtn}>
                    <Text style={styles.miniBtnText}>Edit pricing</Text>
                  </Pressable>
                </View>
                <Text style={styles.meta}>
                  MRP: {money.format(c.mrp)} · Distributor: {money.format(c.distributor_price)} · Retailer: {money.format(c.retailer_price)}
                </Text>
              </Card>
            ))}
          </>
        ) : null}

        {segment === 'products' ? (
          <>
            <View style={styles.headRow}>
              <Text style={styles.title}>Products ({products.length})</Text>
              <Pressable onPress={() => setEditProd({ active: true, collection_id: collections[0]?.id ?? '' })} style={styles.addBtn}>
                <Text style={styles.addBtnText}>+ Add SKU</Text>
              </Pressable>
            </View>
            <View style={styles.chips}>
              {(['active', 'inactive', 'all'] as const).map(v => (
                <Pressable key={v} onPress={() => setActiveFilter(v)} style={[styles.chip, activeFilter === v && styles.chipOn]}>
                  <Text style={[styles.chipText, activeFilter === v && styles.chipTextOn]}>{v[0].toUpperCase() + v.slice(1)}</Text>
                </Pressable>
              ))}
            </View>

            <ProductBrowser
              embedded
              emptyText="No products match the current filter."
              error={error}
              groupSubtitle={(name, items) => {
                const col = collections.find(c => c.name === name);
                return col
                  ? `${items.length} fragrances · MRP ${money.format(col.mrp)} · Dist ${money.format(col.distributor_price)}`
                  : `${items.length} fragrances`;
              }}
              loading={loading && products.length === 0}
              mix={EMPTY_MIX}
              onRetry={() => void load()}
              products={products
                .filter(p => Boolean(p.id && safeText(p.collection_name) && safeText(p.fragrance)))
                .map((p): CatalogueItem => ({
                  id: p.id,
                  sku: safeText(p.sku),
                  collection_name: safeText(p.collection_name),
                  fragrance: p.active ? safeText(p.fragrance) : `${safeText(p.fragrance)} (Archived)`,
                  unit_price: p.retailer_price,
                  mrp: p.mrp,
                }))}
              quantity={EMPTY_QTY}
              renderItemFooter={item => {
                const p = products.find(row => row.id === item.id);
                if (!p) return null;
                return (
                  <View style={styles.skuFoot}>
                    <Text style={styles.meta}>
                      Co: {p.company_stock} bx · Dist: {p.distributor_stock} bx
                      {p.purchase_cost != null ? ` · Cost ${money.format(p.purchase_cost)}` : ''}
                    </Text>
                    <View style={styles.miniRow}>
                      <Pressable onPress={() => setEditProd(p)} style={styles.miniBtn}><Text style={styles.miniBtnText}>Edit</Text></Pressable>
                      <Pressable onPress={() => setToggleProd(p)} style={styles.miniBtn}>
                        <Text style={styles.miniBtnText}>{p.active ? 'Archive' : 'Restore'}</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              }}
              renderItemMeta={item => {
                const p = products.find(row => row.id === item.id);
                return p ? <Text style={styles.meta}>SKU {safeText(p.sku)}</Text> : null;
              }}
              renderItemRight={item => {
                const p = products.find(row => row.id === item.id);
                if (!p) return null;
                return (
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.amount}>{money.format(p.retailer_price)}/bx</Text>
                    <Text style={styles.meta}>Dist {money.format(p.distributor_price)}</Text>
                  </View>
                );
              }}
            />
          </>
        ) : null}

        {segment === 'history' ? (
          <>
            <Text style={styles.title}>Price change history</Text>
            {history.length === 0 ? <Feedback text="No price changes recorded yet." /> : null}
            {history.map(h => (
              <Card key={h.id}>
                <View style={styles.headRow}>
                  <Text style={styles.name}>{h.collection_name}</Text>
                  <Text style={styles.meta}>{orderDate.format(new Date(h.created_at))}</Text>
                </View>
                <Text style={styles.meta}>
                  MRP: {h.old_mrp ?? '—'} → {h.new_mrp ?? '—'} · Dist: {h.old_distributor_price ?? '—'} → {h.new_distributor_price ?? '—'} · Ret: {h.old_retailer_price ?? '—'} → {h.new_retailer_price ?? '—'}
                </Text>
                <Text style={styles.meta}>
                  By {h.changed_by_name || 'Admin'}{h.reason ? ` · "${h.reason}"` : ''}
                </Text>
              </Card>
            ))}
          </>
        ) : null}
      </ScrollView>

      {editCol ? (
        <CollectionModal
          initial={editCol}
          onClose={() => setEditCol(null)}
          onSaved={msg => { setEditCol(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      {editProd ? (
        <ProductModal
          initial={editProd}
          collections={collections}
          onClose={() => setEditProd(null)}
          onSaved={msg => { setEditProd(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      <ConfirmSheet
        visible={Boolean(toggleProd)}
        title={toggleProd?.active ? `Archive ${toggleProd.fragrance}?` : `Restore ${toggleProd?.fragrance}?`}
        confirmLabel={toggleProd?.active ? 'Archive SKU' : 'Restore SKU'}
        destructive={Boolean(toggleProd?.active)}
        reasonLabel="Reason (optional)"
        busy={toggleBusy}
        onCancel={() => setToggleProd(null)}
        onConfirm={r => void confirmToggleProd(r)}
      />
    </View>
  );
}

function CollectionModal({
  initial, onClose, onSaved,
}: {
  initial: Partial<AdminCollectionRow>;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [name, setName] = useState(initial.name ?? '');
  const [mrp, setMrp] = useState(String(initial.mrp ?? ''));
  const [distPrice, setDistPrice] = useState(String(initial.distributor_price ?? ''));
  const [retPrice, setRetPrice] = useState(String(initial.retailer_price ?? ''));
  const [active, setActive] = useState(initial.active ?? true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  const priceChanged = Boolean(initial.id) && (
    Number(mrp) !== Number(initial.mrp)
    || Number(distPrice) !== Number(initial.distributor_price)
    || Number(retPrice) !== Number(initial.retailer_price)
  );

  async function save() {
    if (!name.trim() || busy) return;
    if (priceChanged && !reason.trim()) {
      setErr('Enter a reason for the price change (logged to Price History).');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await adminUpsertCollection({
        id: initial.id ?? null,
        name,
        mrp: Math.max(0, Number(mrp) || 0),
        distributorPrice: Math.max(0, Number(distPrice) || 0),
        retailerPrice: Math.max(0, Number(retPrice) || 0),
        expectedSkus: initial.expected_skus ?? 6,
        active,
        sortOrder: initial.sort_order ?? 0,
        reason: reason.trim() || null,
      });
      onSaved(initial.id ? `Updated ${name.trim()}.` : `Created ${name.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not save collection.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{initial.id ? 'Edit collection & prices' : 'New collection'}</Text>
            <TextInput onChangeText={setName} placeholder="Collection name *" placeholderTextColor={colour.muted} style={styles.input} value={name} />
            <Text style={styles.fieldLbl}>MRP (₹)</Text>
            <TextInput keyboardType="decimal-pad" onChangeText={setMrp} style={styles.input} value={mrp} />
            <Text style={styles.fieldLbl}>Distributor price (₹/bx)</Text>
            <TextInput keyboardType="decimal-pad" onChangeText={setDistPrice} style={styles.input} value={distPrice} />
            <Text style={styles.fieldLbl}>Retailer price (₹/bx)</Text>
            <TextInput keyboardType="decimal-pad" onChangeText={setRetPrice} style={styles.input} value={retPrice} />
            <Pressable onPress={() => setActive(v => !v)} style={styles.toggleRow}>
              <Text style={styles.name}>Active collection</Text>
              <Text style={styles.linkText}>{active ? 'Active' : 'Inactive'}</Text>
            </Pressable>
            <TextInput
              onChangeText={setReason}
              placeholder={priceChanged ? 'Reason for price change (required) *' : 'Audit note (optional)'}
              placeholderTextColor={colour.muted}
              style={styles.input}
              value={reason}
            />
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy} label={busy ? 'Saving…' : 'Save'} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function ProductModal({
  initial, collections, onClose, onSaved,
}: {
  initial: Partial<AdminProductRow>;
  collections: AdminCollectionRow[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [sku, setSku] = useState(initial.sku ?? '');
  const [collectionId, setCollectionId] = useState(initial.collection_id ?? collections[0]?.id ?? '');
  const [fragrance, setFragrance] = useState(initial.fragrance ?? '');
  const [purchaseCost, setPurchaseCost] = useState(initial.purchase_cost != null ? String(initial.purchase_cost) : '');
  const [quickQty, setQuickQty] = useState(initial.quick_quantity != null ? String(initial.quick_quantity) : '');
  const [cartonQty, setCartonQty] = useState(initial.carton_quantity != null ? String(initial.carton_quantity) : '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  async function save() {
    if (!sku.trim() || !fragrance.trim() || !collectionId || busy) {
      setErr('SKU, collection, and fragrance are required.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await adminUpsertProduct({
        id: initial.id ?? null,
        sku,
        collectionId,
        fragrance,
        purchaseCost: purchaseCost.trim() ? Number(purchaseCost) : null,
        quickQuantity: quickQty.trim() ? Math.round(Number(quickQty)) : null,
        cartonQuantity: cartonQty.trim() ? Math.round(Number(cartonQty)) : null,
        active: initial.active ?? true,
      });
      onSaved(initial.id ? `Updated ${fragrance.trim()}.` : `Added SKU ${sku.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not save product.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{initial.id ? 'Edit SKU' : 'Add SKU'}</Text>
            <TextInput autoCapitalize="characters" onChangeText={setSku} placeholder="SKU code *" placeholderTextColor={colour.muted} style={styles.input} value={sku} />
            <Dropdown label="Collection *" onChange={setCollectionId} options={collections.map(c => ({ value: c.id, label: c.name }))} value={collectionId} />
            <TextInput onChangeText={setFragrance} placeholder="Fragrance name *" placeholderTextColor={colour.muted} style={styles.input} value={fragrance} />
            <TextInput keyboardType="decimal-pad" onChangeText={setPurchaseCost} placeholder="Purchase cost (₹, optional)" placeholderTextColor={colour.muted} style={styles.input} value={purchaseCost} />
            <View style={styles.modalBtns}>
              <TextInput keyboardType="number-pad" onChangeText={setQuickQty} placeholder="Quick qty" placeholderTextColor={colour.muted} style={[styles.input, styles.fill]} value={quickQty} />
              <TextInput keyboardType="number-pad" onChangeText={setCartonQty} placeholder="Carton qty" placeholderTextColor={colour.muted} style={[styles.input, styles.fill]} value={cartonQty} />
            </View>
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy} label={busy ? 'Saving…' : 'Save'} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: { flex: 1 },
  topBar: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8, gap: 8, backgroundColor: colour.paper, borderBottomWidth: 1, borderBottomColor: colour.outline },
  segBar: { flexDirection: 'row', gap: 6 },
  segBtn: { flex: 1, minHeight: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  segBtnOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  segText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  segTextOn: { color: colour.white },
  pad: { padding: 14, gap: 10, paddingBottom: 28 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  skuFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 6 },
  title: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  name: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  amount: { color: colour.brand, fontSize: 15, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 12, lineHeight: 17 },
  fieldLbl: { color: colour.muted, fontSize: 12, fontWeight: '700', marginBottom: -4 },
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  addBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: colour.brand },
  addBtnText: { color: colour.white, fontSize: 13, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  miniRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  miniBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  miniBtnText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  linkText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: colour.paper, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, padding: 16, gap: 10 },
  modalTitle: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  modalBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
});
