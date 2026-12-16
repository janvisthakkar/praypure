import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getCatalogue } from './api';
import { bookingEnabled, chargeForLine, colour, money, unitAmount } from './format';
import { ProductBrowser } from './ProductBrowser';
import type { OrderCart } from './useCart';
import { useRecords } from './useRecords';

export function ProductsScreen({ cart, onReview }: { cart: OrderCart; onReview: () => void }) {
  const products = useRecords(getCatalogue);
  const estimate = products.records.reduce((sum, item) => {
    const charge = chargeForLine(unitAmount(item.unit_price), cart.prices[item.id]);
    return sum + (charge.ok ? charge.price : 0) * Number(cart.quantity[item.id] || 0);
  }, 0);

  return (
    <View style={styles.fill}>
      <Text accessibilityRole="header" style={styles.title}>Products</Text>
      <Text style={styles.meta}>Open one collection at a time. Search when you know the fragrance.</Text>
      <ProductBrowser
        error={products.error}
        loading={products.loading}
        lineUnits={cart.lineUnit}
        mix={cart.mix}
        onMix={bookingEnabled ? (collection, units) => cart.changeMix(collection, units) : undefined}
        onQuantity={bookingEnabled ? (id, next) => cart.changeQuantity(id, next > 0 ? String(next) : '') : undefined}
        onToggleUnit={bookingEnabled ? id => {
          if (id.startsWith('mix:')) {
            cart.toggleUnit(id, id.slice(4));
            return;
          }
          const product = products.records.find(item => item.id === id);
          if (product) cart.toggleUnit(id, product.collection_name || '');
        } : undefined}
        onRetry={() => void products.reload()}
        products={products.records}
        quantity={cart.quantity}
      />
      {bookingEnabled && cart.count > 0 ? (
        <Pressable accessibilityRole="button" onPress={onReview} style={styles.bar}>
          <Text style={styles.barText}>{cart.count} lines · {cart.units} units · {money.format(estimate)} · Review</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800', paddingHorizontal: 16, paddingTop: 16 },
  meta: { color: colour.muted, fontSize: 14, paddingHorizontal: 16, paddingTop: 4 },
  bar: { margin: 12, minHeight: 56, justifyContent: 'center', backgroundColor: colour.brand, borderRadius: 14, paddingHorizontal: 16 },
  barText: { color: colour.white, fontWeight: '700' },
});
