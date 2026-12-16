import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { getCatalogue, getDistributors, type CatalogueItem, type Distributor, type Profile, type StockEntryKind, type StockSku, type StockStatement } from './api';
import { getDistributorStock, recordStock, setReorderLevel } from './lifecycleApi';
import { canSwitchUnit, colour, errorMessage, orderDate, quantityText, safeText, sellsByDozen, unitName, type LineUnit } from './format';
import { BackButton, Button, Feedback, ListError, useKeyboardHeight } from './ui';
import { Dropdown } from './Dropdown';
import { ProductBrowser } from './ProductBrowser';

const EMPTY_MIX = {};
const EMPTY_QTY = {};

const reasonNames: Record<string, string> = {
  opening: 'Opening stock',
  received: 'Stock received',
  adjustment: 'Adjustment',
  count: 'Stock count correction',
  delivered: 'Delivered out',
  delivery_reversed: 'Delivery reversed',
};

const kinds: { key: StockEntryKind; label: string; help: string }[] = [
  { key: 'received', label: 'Received', help: 'New stock that arrived from the factory.' },
  { key: 'opening', label: 'Opening', help: 'Stock you already had when you started using the app.' },
  { key: 'count', label: 'Count', help: 'Type what is physically on the shelf now. The difference is recorded.' },
  { key: 'adjustment', label: 'Adjust', help: 'Add or remove a few for breakage, samples or corrections.' },
];

function amount(units: number, collection: string) {
  const text = quantityText(Math.abs(units), collection);
  return units < 0 ? `-${text}` : text;
}

function naturalUnit(collection: string): LineUnit {
  return sellsByDozen(collection) ? 'dozen' : 'box';
}

export function StockScreen({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const admin = profile.role === 'admin';
  const [distributors, setDistributors] = useState<Distributor[]>([]);
  const [distributorId, setDistributorId] = useState<string | null>(admin ? null : profile.distributor_id);
  const [statement, setStatement] = useState<StockStatement | null>(null);
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [kind, setKind] = useState<StockEntryKind>('received');
  const [product, setProduct] = useState<CatalogueItem | null>(null);
  const [unit, setUnit] = useState<LineUnit>('box');
  const [qty, setQty] = useState('');
  const [remove, setRemove] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [levelFor, setLevelFor] = useState<string | null>(null);
  const [level, setLevel] = useState('');
  const requestId = useRef(randomUUID());

  useEffect(() => {
    if (!admin) return;
    getDistributors().then(rows => {
      setDistributors(rows);
      setDistributorId(current => current ?? rows[0]?.id ?? null);
    }, () => undefined);
  }, [admin]);

  useEffect(() => {
    getCatalogue().then(setCatalogue, () => undefined);
  }, []);

  const load = useCallback(async () => {
    if (!distributorId) return;
    setLoading(true);
    setError('');
    try {
      setStatement(await getDistributorStock(distributorId));
    } catch (err) {
      setError(errorMessage(err, 'Could not load the stock statement.'));
    } finally {
      setLoading(false);
    }
  }, [distributorId]);

  useEffect(() => { void load(); }, [load]);

  function pick(item: CatalogueItem) {
    setProduct(item);
    setUnit(canSwitchUnit(item.collection_name) ? 'box' : naturalUnit(item.collection_name));
  }

  async function save() {
    if (!distributorId || !product || saving) return;
    const quantity = Math.trunc(Number(qty));
    if (!Number.isFinite(quantity) || (quantity <= 0 && !(kind === 'count' && quantity === 0))) {
      setProblem(kind === 'count' ? 'Enter the counted quantity.' : 'Enter a quantity above zero.');
      return;
    }
    setSaving(true);
    setProblem('');
    setMessage('');
    try {
      await recordStock({
        requestId: requestId.current,
        distributorId,
        productId: product.id,
        quantity: kind === 'adjustment' && remove ? -quantity : quantity,
        unit,
        kind,
        note: note.trim() || null,
      });
      requestId.current = randomUUID();
      setMessage(`${kinds.find(item => item.key === kind)?.label} saved for ${product.collection_name} · ${product.fragrance}.`);
      setProduct(null);
      setQty('');
      setNote('');
      setRemove(false);
      await load();
    } catch (err) {
      setProblem(errorMessage(err, 'Could not save this stock entry.'));
    } finally {
      setSaving(false);
    }
  }

  async function saveLevel(sku: StockSku) {
    if (!distributorId) return;
    const value = Math.trunc(Number(level));
    if (!Number.isFinite(value) || value < 0) {
      setProblem('Enter the reorder level as zero or more.');
      return;
    }
    const units = value * (naturalUnit(sku.collection) === 'dozen' ? 12 : 1);
    try {
      await setReorderLevel(distributorId, sku.product_id, units);
      setLevelFor(null);
      setLevel('');
      setProblem('');
      await load();
    } catch (err) {
      setProblem(errorMessage(err, 'Could not save the reorder level.'));
    }
  }

  const skus = statement?.skus ?? [];
  const skuById = useMemo(() => {
    const map = new Map<string, StockSku>();
    for (const s of skus) map.set(s.product_id, s);
    return map;
  }, [skus]);

  const stockCatalogue = useMemo((): CatalogueItem[] => {
    if (catalogue.length > 0) return catalogue;
    return skus
      .filter(s => Boolean(s.product_id && safeText(s.collection) && safeText(s.fragrance)))
      .map(s => ({
        id: s.product_id,
        sku: safeText(s.sku),
        collection_name: safeText(s.collection),
        fragrance: safeText(s.fragrance),
        unit_price: 0,
        mrp: 0,
      }));
  }, [catalogue, skus]);

  const low = skus.filter(item => item.needs_restock);
  const kindHelp = kinds.find(item => item.key === kind)?.help;
  const canPickUnit = product ? canSwitchUnit(product.collection_name) : false;

  const kbHeight = useKeyboardHeight();
  return (
    <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 28 }]} keyboardShouldPersistTaps="handled">
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>Stock</Text>
      {admin ? (
        <Dropdown
          label="Distributor"
          onChange={setDistributorId}
          options={distributors.map(item => ({ value: item.id, label: item.business_name || item.name }))}
          placeholder="Select a distributor"
          searchable
          value={distributorId ?? ''}
        />
      ) : null}
      {!distributorId ? <Feedback text={admin ? 'Choose a distributor.' : 'This login is not linked to a distributor.'} error={!admin} /> : null}
      {loading ? <Feedback text="Loading stock…" busy /> : null}
      <ListError error={error} onRetry={() => void load()} />
      {statement && !loading ? (
        <>
          <Text style={low.length ? styles.alert : styles.meta}>
            {low.length ? `${low.length} SKU${low.length === 1 ? '' : 's'} need restocking` : skus.length ? 'Nothing needs restocking' : 'No stock recorded yet. Add your opening stock below.'}
          </Text>
          <Button label={formOpen ? 'Hide stock entry' : 'Record stock'} onPress={() => setFormOpen(value => !value)} quiet={formOpen} />
          {formOpen ? (
            <View style={styles.card}>
              <View style={styles.wrap}>
                {kinds.map(item => (
                  <Pressable accessibilityRole="button" key={item.key} onPress={() => setKind(item.key)} style={[styles.chip, item.key === kind && styles.chipOn]}>
                    <Text style={[styles.chipText, item.key === kind && styles.chipTextOn]}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>
              {kindHelp ? <Text style={styles.meta}>{kindHelp}</Text> : null}
              {product ? (
                <View style={styles.selected}>
                  <Text style={[styles.name, styles.grow]}>{product.collection_name} · {product.fragrance}</Text>
                  <Pressable accessibilityRole="button" onPress={() => setProduct(null)}><Text style={styles.link}>Change</Text></Pressable>
                </View>
              ) : (
                <ProductBrowser
                  embedded
                  emptyText="No products found."
                  error=""
                  loading={false}
                  mix={EMPTY_MIX}
                  onRetry={() => undefined}
                  products={catalogue}
                  quantity={EMPTY_QTY}
                  renderItemRight={item => (
                    <Pressable accessibilityRole="button" onPress={() => pick(item)} style={styles.pickBtn}>
                      <Text style={styles.pickBtnText}>Select</Text>
                    </Pressable>
                  )}
                />
              )}
              {product ? (
                <>
                  {kind === 'adjustment' ? (
                    <View style={styles.wrap}>
                      <Pressable accessibilityRole="button" onPress={() => setRemove(false)} style={[styles.chip, !remove && styles.chipOn]}><Text style={[styles.chipText, !remove && styles.chipTextOn]}>Add</Text></Pressable>
                      <Pressable accessibilityRole="button" onPress={() => setRemove(true)} style={[styles.chip, remove && styles.chipOn]}><Text style={[styles.chipText, remove && styles.chipTextOn]}>Remove</Text></Pressable>
                    </View>
                  ) : null}
                  <View style={styles.wrap}>
                    <TextInput
                      accessibilityLabel="Quantity"
                      keyboardType="number-pad"
                      onChangeText={setQty}
                      placeholder="Quantity"
                      placeholderTextColor={colour.muted}
                      style={[styles.input, styles.qty]}
                      value={qty}
                    />
                    {canPickUnit ? (
                      (['box', 'dozen'] as LineUnit[]).map(item => (
                        <Pressable accessibilityRole="button" key={item} onPress={() => setUnit(item)} style={[styles.chip, unit === item && styles.chipOn]}>
                          <Text style={[styles.chipText, unit === item && styles.chipTextOn]}>{unitName(item)}</Text>
                        </Pressable>
                      ))
                    ) : <Text style={styles.body}>{unitName(unit)}</Text>}
                  </View>
                  <TextInput
                    accessibilityLabel="Note"
                    maxLength={280}
                    onChangeText={setNote}
                    placeholder="Note (optional), for example invoice number"
                    placeholderTextColor={colour.muted}
                    style={styles.input}
                    value={note}
                  />
                  <Button label={saving ? 'Saving…' : 'Save stock entry'} disabled={saving || !qty.trim()} onPress={() => void save()} />
                </>
              ) : null}
              {problem ? <Feedback text={problem} error /> : null}
            </View>
          ) : null}
          {message ? <Feedback text={message} /> : null}
          {!formOpen && problem ? <Feedback text={problem} error /> : null}

          <Text style={styles.section}>Stock by product</Text>
          <ProductBrowser
            embedded
            emptyText="Nothing here yet."
            error=""
            groupSubtitle={(name, items) => {
              const total = items.reduce((s, it) => s + (skuById.get(it.id)?.current ?? 0), 0);
              const restock = items.filter(it => skuById.get(it.id)?.needs_restock).length;
              return restock > 0
                ? `${amount(total, name)} · ${restock} restock`
                : amount(total, name);
            }}
            loading={false}
            mix={EMPTY_MIX}
            onRetry={() => void load()}
            products={stockCatalogue}
            quantity={EMPTY_QTY}
            renderItemFooter={item => {
              const s = skuById.get(item.id);
              if (!s) return null;
              return (
                <View style={styles.skuFooter}>
                  <Text style={styles.meta}>
                    Opening {amount(s.opening, s.collection)} · Recv {amount(s.received, s.collection)}
                    {s.adjusted ? ` · Adj ${amount(s.adjusted, s.collection)}` : ''} · Deliv {amount(s.delivered_out, s.collection)}
                  </Text>
                  <Text style={styles.meta}>
                    {s.reorder_level > 0 ? `Reorder at ${amount(s.reorder_level, s.collection)}` : 'No reorder level set'}
                    {s.needs_restock && s.shortfall > 0 ? ` · short by ${amount(s.shortfall, s.collection)}` : ''}
                  </Text>
                  {levelFor === s.product_id ? (
                    <View style={styles.wrap}>
                      <TextInput
                        accessibilityLabel="Reorder level"
                        keyboardType="number-pad"
                        onChangeText={setLevel}
                        placeholder={`Reorder at (${unitName(naturalUnit(s.collection))})`}
                        placeholderTextColor={colour.muted}
                        style={[styles.input, styles.qty]}
                        value={level}
                      />
                      <Button label="Save" onPress={() => void saveLevel(s)} />
                      <Button label="Cancel" onPress={() => setLevelFor(null)} quiet />
                    </View>
                  ) : (
                    <Pressable accessibilityRole="button" onPress={() => { setLevelFor(s.product_id); setLevel(''); }}>
                      <Text style={styles.link}>Set reorder level</Text>
                    </Pressable>
                  )}
                </View>
              );
            }}
            renderItemRight={item => {
              const s = skuById.get(item.id);
              const cur = s?.current ?? 0;
              return (
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <Text style={styles.bigSmall}>{amount(cur, item.collection_name)}</Text>
                  {s?.needs_restock ? <Text style={styles.lowTag}>Restock</Text> : null}
                </View>
              );
            }}
          />

          {statement.mix_out.length ? (
            <>
              <Text style={styles.section}>Mixes delivered</Text>
              <View style={styles.card}>
                {statement.mix_out.map(item => (
                  <Text key={item.collection} style={styles.body}>{item.collection} · {quantityText(item.units, item.collection)}</Text>
                ))}
                <Text style={styles.meta}>Mixes are tracked as a total only, not by fragrance.</Text>
              </View>
            </>
          ) : null}

          <Text style={styles.section}>Recent movements</Text>
          {statement.recent.length === 0 ? <Text style={styles.meta}>No movements yet.</Text> : null}
          {statement.recent.map(item => (
            <View key={item.id} style={styles.movement}>
              <View style={styles.grow}>
                <Text style={styles.body}>{reasonNames[item.reason] ?? item.reason}</Text>
                <Text style={styles.meta}>
                  {[item.collection, item.fragrance].filter(Boolean).join(' · ') || 'Mix'} · {orderDate.format(new Date(item.at))}
                  {item.note ? ` · ${item.note}` : ''}
                </Text>
              </View>
              <Text style={[styles.delta, item.delta < 0 && styles.deltaOut]}>
                {item.delta > 0 ? '+' : '-'}{item.sku ? amount(Math.abs(item.delta), item.collection ?? '') : quantityText(Math.abs(item.delta), item.collection ?? '')}
              </Text>
            </View>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 10 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  section: { color: colour.ink, fontSize: 18, fontWeight: '800', marginTop: 8 },
  name: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  bigSmall: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 19 },
  body: { color: colour.ink, fontSize: 14, lineHeight: 20 },
  alert: { color: '#7a1f18', fontSize: 15, fontWeight: '800' },
  link: { color: colour.brand, fontSize: 14, fontWeight: '700', paddingVertical: 4 },
  grow: { flexShrink: 1, flexGrow: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  chip: { borderColor: colour.outline, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colour.white },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  input: { color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
  qty: { minWidth: 110 },
  pickBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: colour.brand },
  pickBtnText: { color: colour.white, fontSize: 12, fontWeight: '800' },
  skuFooter: { borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 6, gap: 3 },
  selected: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 14, gap: 6 },
  lowTag: { backgroundColor: '#f6d6d2', color: '#7a1f18', fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },
  movement: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colour.paper, borderRadius: 12, borderColor: colour.outline, borderWidth: 1, padding: 10 },
  delta: { color: '#1f6b33', fontSize: 15, fontWeight: '800' },
  deltaOut: { color: '#7a1f18' },
});
