import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  getCatalogue, getDistributors, getOrderCatalogue, getOrderForEdit, getOrderLines, getOrderMix,
  type BookOrderInput, type OrderStatus, type Profile,
} from './api';
import { adjustOrder, amendOrder } from './lifecycleApi';
import { chargeForLine, colour, errorMessage, lineUnitFor, mixUnitFor, mixUnitKey, money, parseLinePrice, pricesApply, quantityLabel, unitAmount } from './format';
import { ProductBrowser } from './ProductBrowser';
import { PriceField } from './PriceField';
import { useOrderCart } from './useCart';
import { useRecords } from './useRecords';
import { BackButton, Button, Feedback, ListError, QuantityStepper, StatusBadge, useKeyboardHeight } from './ui';
import { Dropdown } from './Dropdown';
import type { LineUnit } from './format';

export function EditOrderScreen({ profile, orderId, shop, onClose, onSaved }: {
  profile: Profile;
  orderId: string;
  shop: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const cart = useOrderCart(profile.user_id, true);
  const loadCatalogue = useCallback(
    () => getOrderCatalogue(orderId).catch(() => getCatalogue()),
    [orderId],
  );
  const products = useRecords(loadCatalogue);
  const adjusting = profile.role === 'distributor';
  const chooseDistributor = profile.role === 'admin' || profile.role === 'salesman';
  const [discount, setDiscount] = useState(0);
  const [finalText, setFinalText] = useState('');
  const [finalTouched, setFinalTouched] = useState(false);
  const loadDistributors = useCallback(() => chooseDistributor ? getDistributors() : Promise.resolve([]), [chooseDistributor]);
  const distributors = useRecords(loadDistributors);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<OrderStatus>('pending');
  const [kind, setKind] = useState<'retail' | 'replenishment'>('retail');
  const [distributorId, setDistributorId] = useState('');
  const [originalDistributor, setOriginalDistributor] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [initialNetTotal, setInitialNetTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [collapseToken, setCollapseToken] = useState(0);
  const kbHeight = useKeyboardHeight();
  const scrollRef = useRef<ScrollView>(null);
  const reviewY = useRef(0);
  const { replaceCart, replaceMix, setLinePrice, setLineUnit, ready } = cart;

  useEffect(() => {
    if (!ready) return;
    let live = true;
    setLoaded(false);
    setLoadError('');
    void (async () => {
      try {
        const [order, lines, mix] = await Promise.all([getOrderForEdit(orderId), getOrderLines(orderId), getOrderMix(orderId).catch(() => [])]);
        if (!live) return;
        const quantities: Record<string, string> = {};
        for (const line of lines) {
          quantities[line.product_id] = String(line.quantity);
          setLinePrice(line.product_id, String(Number(line.unit_price)));
          if (line.quantity >= 12 && line.quantity % 12 === 0) setLineUnit(line.product_id, 'dozen');
        }
        const mixes: Record<string, number> = {};
        for (const line of mix) {
          mixes[line.collection_name] = line.quantity;
          setLinePrice(`mix:${line.collection_name}`, String(Number(line.unit_price)));
          if (line.quantity % 12 !== 0) setLineUnit(mixUnitKey(line.collection_name), 'box');
        }
        await replaceCart(quantities);
        await replaceMix(mixes);
        if (!live) return;
        setStatus(order.status);
        setKind(order.kind);
        setDistributorId(order.distributor_id ?? '');
        setOriginalDistributor(order.distributor_id ?? '');
        setAddress(order.delivery_address ?? '');
        setNote(order.field_note ?? '');
        setAdjustNote('');
        const origDiscount = Number(order.discount ?? 0);
        const origGross = lines.reduce((sum, l) => sum + Number(l.unit_price) * Number(l.quantity), 0)
          + mix.reduce((sum, m) => sum + Number(m.unit_price) * Number(m.quantity), 0);
        setInitialNetTotal(Math.max(0, Math.round((origGross - origDiscount) * 100) / 100));
        setDiscount(origDiscount);
        setFinalText('');
        setFinalTouched(false);
        setLoaded(true);
      } catch (error) {
        if (live) setLoadError(errorMessage(error, 'Could not load this order.'));
      }
    })();
    return () => { live = false; };
  }, [ready, orderId, attempt, replaceCart, replaceMix, setLinePrice, setLineUnit]);

  const showPrice = adjusting || pricesApply(profile.role, kind);

  function setLine(productId: string, next: number) {
    if (busy) return 'invalid' as const;
    const result = cart.changeQuantity(productId, next > 0 ? String(next) : '');
    setFeedback(result === 'limit' ? 'One order can include up to 41 lines, and at most 100,000 units of each.' : '');
    return result;
  }

  function setMix(collection: string, units: number) {
    if (busy) return 'invalid' as const;
    const result = cart.changeMix(collection, units);
    setFeedback(result === 'limit' ? 'One order can include up to 41 lines, counting each mix as one line.' : '');
    return result;
  }

  function toggleUnit(id: string) {
    if (busy) return;
    let collection = '';
    if (id.startsWith('mix:')) collection = id.slice(4);
    else {
      const product = products.records.find(item => item.id === id);
      if (!product) return;
      collection = product.collection_name || '';
    }
    const result = cart.toggleUnit(id, collection);
    if (result === 'limit') setFeedback('One order can include up to 41 lines, and at most 100,000 units of each.');
  }

  function priceProblem() {
    for (const text of Object.values(cart.priceRef.current)) {
      const parsed = parseLinePrice(text);
      if (!parsed.ok) return parsed.reason;
    }
    return '';
  }

  function override(key: string) {
    const parsed = parseLinePrice(cart.priceRef.current[key] ?? '');
    return parsed.ok ? parsed.price : null;
  }

  async function save() {
    if (busy || !loaded) return;
    const problem = showPrice ? priceProblem() : '';
    if (problem) {
      setFeedback(problem);
      return;
    }
    const lines: BookOrderInput['lines'] = Object.entries(cart.draftRef.current).map(([product_id, value]) => {
      const row: BookOrderInput['lines'][number] = { product_id, quantity: Number(value) };
      const price = override(product_id);
      if (showPrice && price != null) row.unit_price = price;
      return row;
    });
    const mix: NonNullable<BookOrderInput['mix']> = Object.entries(cart.mixRef.current).filter(([, quantity]) => quantity > 0).map(([collection_name, quantity]) => {
      const row: NonNullable<BookOrderInput['mix']>[number] = { collection_name, quantity };
      const price = override(`mix:${collection_name}`);
      if (showPrice && price != null) row.unit_price = price;
      return row;
    });
    if (!lines.length && !mix.length) {
      setFeedback('An order needs at least one product. To drop the whole order, cancel it instead.');
      return;
    }
    const available = new Set(products.records.map(item => item.id));
    if (lines.some(line => !available.has(line.product_id))) {
      setFeedback('One of the products is no longer in the catalogue. Remove it and try again.');
      return;
    }
    const finalProblem = showPrice ? discountProblem : '';
    if (finalProblem) {
      setFeedback(finalProblem);
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      if (adjusting) {
        await adjustOrder({ orderId, lines, mix, discount: effectiveDiscount, note: adjustNote.trim() || null });
      } else {
        await amendOrder({
          orderId,
          distributorId: distributorId && distributorId !== originalDistributor ? distributorId : null,
          lines,
          mix,
          address: address.trim() || null,
          note: note.trim() || null,
          discount: showPrice ? effectiveDiscount : discount,
        });
      }
      onSaved();
    } catch (error) {
      setFeedback(errorMessage(error, 'Could not save the changes.'));
    } finally {
      setBusy(false);
    }
  }

  const lines = products.records.filter(item => Number(cart.quantity[item.id]) > 0);
  const total = lines.reduce((sum, item) => {
    const charge = chargeForLine(unitAmount(item.unit_price), cart.prices[item.id]);
    return sum + (charge.ok ? charge.price : 0) * Number(cart.quantity[item.id]);
  }, 0) + Object.entries(cart.mix).reduce((sum, [name, units]) => {
    const sample = products.records.find(item => item.collection_name === name);
    const charge = chargeForLine(unitAmount(sample?.unit_price), cart.prices[`mix:${name}`]);
    return sum + (charge.ok ? charge.price : 0) * units;
  }, 0);
  const grandTotal = Math.round(total * 100) / 100;
  const heldDiscount = Math.min(discount, grandTotal);
  const typedFinal = finalText.trim();
  let effectiveDiscount = heldDiscount;
  let discountProblem = '';
  if (finalTouched) {
    if (!typedFinal) effectiveDiscount = 0;
    else if (!/^\d+(\.\d{1,2})?$/.test(typedFinal)) discountProblem = 'Enter the final amount using numbers only, or clear it for no discount.';
    else if (Number(typedFinal) > grandTotal) discountProblem = `The final amount cannot be more than the total, ${money.format(grandTotal)}.`;
    else effectiveDiscount = Math.round((grandTotal - Number(typedFinal)) * 100) / 100;
  }
  const finalShown = finalTouched ? finalText : heldDiscount > 0 ? String(Math.round((grandTotal - heldDiscount) * 100) / 100) : '';

  return (
    <View style={styles.fill}>
      <View style={styles.top}>
        <BackButton disabled={busy} onPress={onClose} />
        <Text accessibilityRole="header" style={styles.title}>{adjusting ? 'Adjust order' : 'Edit order'}</Text>
      </View>
      <ListError error={loadError} onRetry={() => setAttempt(value => value + 1)} />
      {!loaded && !loadError ? <Feedback text="Loading the order…" busy /> : null}
      {loaded ? (
        <>
          <ScrollView ref={scrollRef} contentContainerStyle={[styles.scroll, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 24 }]} keyboardShouldPersistTaps="handled">
            <Text style={styles.name}>{shop}</Text>
            <StatusBadge status={status} />
            <Text style={styles.meta}>
              {adjusting
                ? `Shop rate is shown below (${kind === 'replenishment' ? 'trade rate' : 'retailer billing price'}). Add items, change quantities or rates, or set the final amount. Delivered orders cannot be changed.`
                : 'Saving puts this order back to Placed so the distributor can accept the new version. Prices can be changed and free items (price ₹0) added. Delivered orders cannot be edited.'}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setCollapseToken(value => value + 1);
                setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, reviewY.current - 8), animated: true }), 250);
              }}
              style={styles.summary}
            >
              <Text style={styles.summaryText}>{cart.count} {cart.count === 1 ? 'line' : 'lines'} · {cart.units} units{showPrice ? ` · ${money.format(total)}` : ''}</Text>
              <Text style={styles.summaryAction}>Review ↓</Text>
            </Pressable>
            <ProductBrowser
              collapseToken={collapseToken}
              embedded
              error={products.error}
              lineUnits={cart.lineUnit}
              loading={products.loading}
              mix={cart.mix}
              onMix={setMix}
              onPrice={(key, text) => cart.setLinePrice(key, text)}
              onQuantity={setLine}
              onRetry={() => void products.reload()}
              onToggleUnit={toggleUnit}
              prices={cart.prices}
              products={products.records}
              quantity={cart.quantity}
              showPrice={showPrice}
            />
            <Text onLayout={event => { reviewY.current = event.nativeEvent.layout.y; }} style={styles.section}>This order</Text>
            {lines.map((item, index) => {
              const qty = Number(cart.quantity[item.id]) || 0;
              const unit = lineUnitFor(item.collection_name || '', cart.lineUnit[item.id]);
              return (
                <View key={item.id} style={styles.reviewRow}>
                  <View style={styles.itemNum}><Text style={styles.itemNumText}>{index + 1}</Text></View>
                  <View style={styles.fill}>
                    <Text style={styles.name}>{item.fragrance}</Text>
                    <Text style={styles.meta}>{item.collection_name} · {item.sku}</Text>
                    <Text style={styles.meta}>
                      {quantityLabel(qty, unit === 'dozen')}
                      {showPrice ? (() => {
                        const charge = chargeForLine(unitAmount(item.unit_price), cart.prices[item.id]);
                        if (!charge.ok) return '';
                        return charge.price === 0 ? ' · Free (₹0)' : ` · ${money.format(charge.price)} each = ${money.format(charge.price * qty)}`;
                      })() : ''}
                    </Text>
                    <View style={styles.stepperGap}>
                      <QuantityStepper
                        label={item.fragrance}
                        onToggleUnit={() => toggleUnit(item.id)}
                        onUnits={next => setLine(item.id, next)}
                        step={unit === 'dozen' ? 12 : 1}
                        unit={unit}
                        units={qty}
                      />
                    </View>
                    {showPrice ? (
                      <>
                        <PriceField catalog={unitAmount(item.unit_price)} compact label={item.fragrance} onChange={text => cart.setLinePrice(item.id, text)} value={cart.prices[item.id]} />
                        {Number(cart.prices[item.id]) === 0 && cart.prices[item.id]?.trim() ? (
                          <Pressable accessibilityRole="button" accessibilityLabel={`Charge ${item.fragrance} at the normal price`} onPress={() => cart.setLinePrice(item.id, '')} style={styles.freeOn}>
                            <Text style={styles.freeOnText}>Free (scheme) · tap to charge</Text>
                          </Pressable>
                        ) : (
                          <Pressable accessibilityRole="button" accessibilityLabel={`Make ${item.fragrance} free`} onPress={() => cart.setLinePrice(item.id, '0')} style={styles.free}>
                            <Text style={styles.freeText}>Make free ₹0</Text>
                          </Pressable>
                        )}
                      </>
                    ) : null}
                  </View>
                </View>
              );
            })}
            {Object.entries(cart.mix).filter(([, units]) => units > 0).map(([name, units], index) => {
              const sample = products.records.find(item => item.collection_name === name);
              const key = `mix:${name}`;
              const unit = mixUnitFor(cart.lineUnit[mixUnitKey(name)]);
              return (
                <View key={name} style={styles.reviewRow}>
                  <View style={styles.itemNum}><Text style={styles.itemNumText}>{lines.length + index + 1}</Text></View>
                  <View style={styles.fill}>
                    <Text style={styles.name}>Mix · {name}</Text>
                    <Text style={styles.meta}>
                      {quantityLabel(units, unit === 'dozen')}
                      {showPrice ? (() => {
                        const charge = chargeForLine(unitAmount(sample?.unit_price), cart.prices[key]);
                        if (!charge.ok) return '';
                        return charge.price === 0 ? ' · Free (₹0)' : ` · ${money.format(charge.price)} each = ${money.format(charge.price * units)}`;
                      })() : ''}
                    </Text>
                    <View style={styles.stepperGap}>
                      <QuantityStepper
                        label={`Mix ${name}`}
                        onToggleUnit={() => toggleUnit(mixUnitKey(name))}
                        onUnits={next => setMix(name, next)}
                        step={unit === 'dozen' ? 12 : 1}
                        unit={unit}
                        units={units}
                      />
                    </View>
                    {showPrice ? (
                      <>
                        <PriceField catalog={unitAmount(sample?.unit_price)} compact label={`Mix ${name}`} onChange={text => cart.setLinePrice(key, text)} value={cart.prices[key]} />
                        {Number(cart.prices[key]) === 0 && cart.prices[key]?.trim() ? (
                          <Pressable accessibilityRole="button" accessibilityLabel={`Charge Mix ${name} at the normal price`} onPress={() => cart.setLinePrice(key, '')} style={styles.freeOn}>
                            <Text style={styles.freeOnText}>Free (scheme) · tap to charge</Text>
                          </Pressable>
                        ) : (
                          <Pressable accessibilityRole="button" accessibilityLabel={`Make Mix ${name} free`} onPress={() => cart.setLinePrice(key, '0')} style={styles.free}>
                            <Text style={styles.freeText}>Make free ₹0</Text>
                          </Pressable>
                        )}
                      </>
                    ) : null}
                  </View>
                </View>
              );
            })}
            {showPrice ? (
              <View style={styles.finalBox}>
                <Text style={styles.name}>Final amount</Text>
                {initialNetTotal != null ? (
                  <Text style={styles.meta}>
                    Before: {money.format(initialNetTotal)} → New: {money.format(Math.max(0, Math.round((grandTotal - effectiveDiscount) * 100) / 100))}
                  </Text>
                ) : null}
                <Text style={styles.meta}>Lines total {money.format(grandTotal)}. Type the amount agreed to give a discount; leave blank for none.</Text>
                <TextInput
                  accessibilityLabel="Final amount"
                  keyboardType="decimal-pad"
                  onChangeText={text => { setFinalTouched(true); setFinalText(text); }}
                  placeholder={money.format(grandTotal)}
                  placeholderTextColor={colour.muted}
                  style={styles.input}
                  value={finalShown}
                />
                {effectiveDiscount > 0 && !discountProblem ? (
                  <Text style={styles.meta}>Discount {money.format(effectiveDiscount)} · customer pays {money.format(Math.round((grandTotal - effectiveDiscount) * 100) / 100)}</Text>
                ) : null}
                {discountProblem ? <Text style={styles.problem}>{discountProblem}</Text> : null}
              </View>
            ) : null}
            {chooseDistributor ? (
              <Dropdown
                label="Distributor for this order"
                onChange={setDistributorId}
                options={distributors.records.map(item => ({ value: item.id, label: item.business_name || item.name }))}
                placeholder="Select a distributor"
                value={distributorId}
              />
            ) : null}
            {kind === 'retail' && !adjusting ? (
              <TextInput accessibilityLabel="Delivery address" maxLength={500} onChangeText={setAddress} placeholder="Delivery address (optional)" placeholderTextColor={colour.muted} style={styles.input} value={address} />
            ) : null}
            {adjusting ? (
              <TextInput accessibilityLabel="Adjustment note" maxLength={240} onChangeText={setAdjustNote} placeholder="Adjustment note (optional, e.g. 1 box free scheme)" placeholderTextColor={colour.muted} style={styles.input} value={adjustNote} />
            ) : (
              <TextInput accessibilityLabel="Order note" maxLength={280} onChangeText={setNote} placeholder="Note for this order (optional)" placeholderTextColor={colour.muted} style={styles.input} value={note} />
            )}
          </ScrollView>
          {feedback ? <View style={styles.note}><Feedback text={feedback} error /></View> : null}
          <View style={styles.footer}>
            <Button label={busy ? 'Saving…' : 'Save changes'} disabled={busy || cart.count === 0} onPress={() => void save()} />
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colour.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4 },
  title: { color: colour.ink, fontSize: 22, fontWeight: '800' },
  scroll: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 20, gap: 8 },
  name: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  meta: { color: colour.muted, fontSize: 13 },
  section: { color: colour.ink, fontSize: 18, fontWeight: '800', marginTop: 4 },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 44, backgroundColor: colour.accent, borderRadius: 12, paddingHorizontal: 12 },
  summaryText: { color: colour.ink, fontWeight: '700', flexShrink: 1 },
  summaryAction: { color: colour.brand, fontWeight: '800' },
  reviewRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 12, borderWidth: 1, padding: 10 },
  stepperGap: { marginTop: 6, marginBottom: 4 },
  itemNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: colour.third, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  itemNumText: { color: colour.ink, fontSize: 12, fontWeight: '800' },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  finalBox: { gap: 4, backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 12, borderWidth: 1, padding: 10 },
  problem: { color: colour.error, fontSize: 13 },
  free: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', marginTop: 4, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: colour.outline },
  freeText: { color: colour.brand, fontWeight: '700', fontSize: 13 },
  freeOn: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', marginTop: 4, paddingHorizontal: 10, borderRadius: 8, backgroundColor: colour.brand },
  freeOnText: { color: colour.white, fontWeight: '700', fontSize: 13 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pick: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  pickOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  pickText: { color: colour.ink, fontWeight: '700', fontSize: 15 },
  pickTextOn: { color: colour.white },
  note: { paddingHorizontal: 12, paddingBottom: 4 },
  footer: { padding: 12 },
});
