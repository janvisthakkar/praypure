import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { CatalogueItem } from './api';
import { collectionNames, colour, lineUnitFor, matchesProduct, mixUnitFor, mixUnitKey, money, quantityLabel, safeText, unitAmount, unitStep, type LineUnit } from './format';
import type { DraftQuantities } from './offlineDraft';
import type { MixQuantities } from './useCart';
import { Feedback, InfoIcon, ListError, QuantityStepper } from './ui';
import { PriceField } from './PriceField';

export function ProductBrowser({
  products, loading, error, onRetry, quantity, mix, onQuantity, onMix, embedded = false, pinnedCollection, pinToken = 0, lineUnits, onToggleUnit,
  showPrice = false, prices, onPrice, collapseToken = 0, pricePrefix = '', renderItemMeta, renderItemRight, renderItemFooter, groupSubtitle, emptyText, info,
}: {
  products: CatalogueItem[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  quantity: DraftQuantities;
  mix: MixQuantities;
  onQuantity?: (productId: string, units: number) => 'ok' | 'limit' | 'invalid' | void;
  onMix?: (collection: string, units: number) => 'ok' | 'limit' | 'invalid' | void;
  embedded?: boolean;
  pinnedCollection?: string;
  pinToken?: number;
  lineUnits?: Record<string, LineUnit>;
  onToggleUnit?: (productId: string) => void;
  showPrice?: boolean;
  prices?: Record<string, string>;
  onPrice?: (key: string, text: string) => void;
  collapseToken?: number;
  pricePrefix?: string;
  renderItemMeta?: (item: CatalogueItem) => ReactNode;
  renderItemRight?: (item: CatalogueItem) => ReactNode;
  renderItemFooter?: (item: CatalogueItem) => ReactNode;
  groupSubtitle?: (name: string, items: CatalogueItem[], selectedCount: number) => string;
  emptyText?: string;
  info?: string;
}) {
  const [search, setSearch] = useState('');
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const [menuHidden, setMenuHidden] = useState(false);
  const [notice, setNotice] = useState('');

  const cleanProducts = products.filter(p => Boolean(p?.id && safeText(p.collection_name) && safeText(p.fragrance)));

  useEffect(() => {
    if (!pinnedCollection) return;
    setMenuHidden(false);
    setOpened(current => (current.has(pinnedCollection) ? current : new Set(current).add(pinnedCollection)));
  }, [pinnedCollection, pinToken]);
  useEffect(() => {
    if (collapseToken > 0) {
      setOpened(new Set());
      setMenuHidden(true);
    }
  }, [collapseToken]);
  const query = search.trim().toLocaleLowerCase();
  const names = collectionNames(cleanProducts).filter(name => {
    if (!query) return true;
    return name.toLowerCase().includes(query) || cleanProducts.some(product =>
      safeText(product.collection_name) === name && matchesProduct(product, query));
  });
  const selectedLines = cleanProducts.reduce((sum, product) => sum + (Number(quantity[product.id]) > 0 ? 1 : 0), 0)
    + Object.values(mix).filter(units => units > 0).length;

  function toggleGroup(name: string) {
    setOpened(current => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function collapseMenu() {
    setOpened(new Set());
    setMenuHidden(true);
  }

  function changeSearch(text: string) {
    setSearch(text);
    if (text.trim()) setMenuHidden(false);
  }

  function report(result: 'ok' | 'limit' | 'invalid' | void) {
    setNotice(result === 'limit' ? 'One order can include up to 41 lines, counting each mix as one line.' : '');
  }

  const priced = showPrice && Boolean(onPrice);

  const list = (
    <View style={styles.stack}>
      {names.map(name => {
        const mixUnit = mixUnitFor(lineUnits?.[mixUnitKey(name)]);
        const items = cleanProducts.filter(product => safeText(product.collection_name) === name
          && (!query || name.toLowerCase().includes(query) || matchesProduct(product, query)));
        const selected = items.reduce((sum, product) => sum + (Number(quantity[product.id]) > 0 ? 1 : 0), 0) + ((mix[name] ?? 0) > 0 ? 1 : 0);
        const expanded = opened.has(name) || Boolean(query);
        const mixSample = items[0];
        const subtitle = groupSubtitle
          ? groupSubtitle(name, items, selected)
          : `${items.length} ${items.length === 1 ? 'fragrance' : 'fragrances'}${selected ? ` · ${selected} selected` : ''}`;
        return (
          <View key={name} style={styles.group}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => { if (!query) toggleGroup(name); }} style={styles.header}>
              <View style={styles.fill}>
                <Text style={styles.name}>{name}</Text>
                <Text style={styles.meta}>{subtitle}</Text>
              </View>
              <Text style={styles.toggle}>{expanded ? 'Hide ▴' : 'Show ▾'}</Text>
            </Pressable>
            {expanded ? (
              <View style={styles.body}>
                {onMix ? (
                  <View style={styles.row}>
                    <View style={styles.fill}>
                      <Text style={styles.name}>Mix</Text>
                      <Text style={styles.meta}>
                        Flavors are chosen when the order is packed.
                        {(mix[name] ?? 0) > 0 ? ` ${quantityLabel(mix[name], mixUnit === 'dozen')}.` : ''}
                      </Text>
                      {priced && (mix[name] ?? 0) > 0 ? (
                        <PriceField
                          catalog={unitAmount(mixSample?.unit_price)}
                          compact
                          label={`Mix ${name}`}
                          onChange={text => onPrice?.(`mix:${name}`, text)}
                          value={prices?.[`mix:${name}`]}
                        />
                      ) : null}
                    </View>
                    <QuantityStepper
                      label={`Mix ${name}`}
                      onToggleUnit={onToggleUnit ? () => onToggleUnit(mixUnitKey(name)) : undefined}
                      onUnits={units => report(onMix(name, units))}
                      step={unitStep(mixUnit)}
                      unit={mixUnit}
                      units={mix[name] ?? 0}
                    />
                  </View>
                ) : null}
                {items.map(item => {
                  const amount = unitAmount(item.unit_price);
                  const units = Number(quantity[item.id] || 0);
                  const unit = lineUnitFor(name, lineUnits?.[item.id]);
                  const dozen = unit === 'dozen';
                  const customMeta = renderItemMeta ? renderItemMeta(item) : null;
                  const customFooter = renderItemFooter ? renderItemFooter(item) : null;
                  const fragLabel = safeText(item.fragrance, 'Fragrance');
                  const skuLabel = safeText(item.sku);
                  return (
                    <View key={item.id} style={styles.row}>
                      <View style={styles.fill}>
                        <Text style={styles.name}>{fragLabel}</Text>
                        <Text style={styles.meta}>
                          {skuLabel}
                          {amount == null || priced ? '' : `${skuLabel ? ' · ' : ''}${pricePrefix}${money.format(amount)}`}
                          {units > 0 ? ` · ${quantityLabel(units, dozen)}` : ''}
                        </Text>
                        {typeof customMeta === 'string'
                          ? (customMeta ? <Text style={styles.meta}>{customMeta}</Text> : null)
                          : customMeta}
                        {priced ? (
                          <PriceField
                            catalog={amount}
                            compact
                            label={`${fragLabel} ${skuLabel}`}
                            onChange={text => onPrice?.(item.id, text)}
                            value={prices?.[item.id]}
                          />
                        ) : null}
                        {customFooter}
                      </View>
                      {renderItemRight ? renderItemRight(item) : onQuantity ? (
                        <QuantityStepper
                          label={`${fragLabel} ${skuLabel}`}
                          onToggleUnit={onToggleUnit ? () => onToggleUnit(item.id) : undefined}
                          onUnits={next => report(onQuantity(item.id, next))}
                          step={unitStep(unit)}
                          unit={dozen ? 'dozen' : 'box'}
                          units={units}
                        />
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        );
      })}
      {!loading && !error && names.length === 0 ? <Feedback text={emptyText || 'No collection matches that search.'} /> : null}
    </View>
  );

  if (menuHidden && !query) {
    return (
      <View style={embedded ? undefined : styles.fill}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: false }} onPress={() => setMenuHidden(false)} style={[styles.showBar, embedded ? null : styles.showBarPad]}>
          <View style={styles.fill}>
            <Text style={styles.name}>Products hidden</Text>
            <Text style={styles.meta}>{selectedLines ? `${selectedLines} selected` : 'Tap to browse product groups'}</Text>
          </View>
          <Text style={styles.toggle}>Show products ▾</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={embedded ? undefined : styles.fill}>
      <View style={[styles.searchRow, embedded && styles.searchRowEmbedded]}>
        <TextInput
          accessibilityLabel="Search collections or fragrances"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={100}
          onChangeText={changeSearch}
          placeholder="Search zipper, agarbatti, dhoop…"
          placeholderTextColor={colour.muted}
          style={styles.input}
          value={search}
        />
        {info ? <InfoIcon label="Product browser help" text={info} /> : null}
      </View>
      {!query ? (
        <Pressable accessibilityRole="button" onPress={collapseMenu} style={styles.collapseAll}>
          <Text style={styles.toggle}>Collapse all ▴</Text>
        </Pressable>
      ) : null}
      {notice ? <Feedback text={notice} error /> : null}
      {loading ? <Feedback text="Loading products…" busy /> : null}
      <ListError error={error} onRetry={onRetry} />
      {embedded ? list : (
        <ScrollView style={styles.fill} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          {list}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 8 },
  searchRowEmbedded: { marginHorizontal: 0, marginTop: 0 },
  input: { flex: 1, minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  list: { padding: 16, gap: 8 },
  stack: { gap: 8 },
  collapseAll: { alignSelf: 'flex-end', minHeight: 36, justifyContent: 'center', paddingHorizontal: 8 },
  showBar: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  showBarPad: { margin: 16 },
  group: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48 },
  body: { gap: 6, paddingHorizontal: 8, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, backgroundColor: colour.background, borderRadius: 12, padding: 8 },
  name: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  meta: { color: colour.muted, fontSize: 13, marginTop: 2 },
  toggle: { color: colour.brand, fontSize: 13, fontWeight: '800' },
});
