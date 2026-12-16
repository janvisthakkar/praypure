import type { ReactNode } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { StockOrder } from './api';
import { colour, money, orderDate, stockOrderEventNames, stockOrderStatusNames } from './format';
import { Button, OrderItemRow } from './ui';

export function StockOrderStatusChip({ status }: { status: string }) {
  const label = stockOrderStatusNames[status] ?? status;
  const tone = status === 'fulfilled'
    ? styles.chipFulfilled
    : status === 'received'
      ? styles.chipReceived
      : status === 'cancelled'
        ? styles.chipCancelled
        : styles.chipSubmitted;
  const textTone = status === 'fulfilled'
    ? styles.chipFulfilledText
    : status === 'received'
      ? styles.chipReceivedText
      : status === 'cancelled'
        ? styles.chipCancelledText
        : styles.chipSubmittedText;
  return (
    <View style={[styles.chip, tone]}>
      <Text style={[styles.chipText, textTone]}>{label}</Text>
    </View>
  );
}

export function StockOrderDetailModal({
  order,
  showDistributor = false,
  onClose,
  footer,
}: {
  order: StockOrder | null;
  showDistributor?: boolean;
  onClose: () => void;
  footer?: ReactNode;
}) {
  if (!order) return null;

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={Boolean(order)}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.head}>
            <View style={styles.headText}>
              <View style={styles.titleRow}>
                <Text style={styles.title}>{order.order_number || 'Stock order'}</Text>
                <StockOrderStatusChip status={order.status} />
                {order.placed_by_admin ? (
                  <View style={styles.adminBadge}>
                    <Text style={styles.adminBadgeText}>Placed by Admin</Text>
                  </View>
                ) : null}
                {order.edit_count > 0 ? (
                  <View style={styles.editedBadge}>
                    <Text style={styles.editedBadgeText}>Edited</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.meta}>
                Placed {orderDate.format(new Date(order.created_at))}
                {order.placed_by_admin && order.placed_by_name ? ` · by ${order.placed_by_name} (Admin)` : ''}
              </Text>
              {order.edited_at ? (
                <Text style={styles.editedMeta}>
                  Edited {orderDate.format(new Date(order.edited_at))}{order.edit_count > 1 ? ` (${order.edit_count} edits)` : ''}
                </Text>
              ) : null}
            </View>
            <Pressable accessibilityLabel="Close" accessibilityRole="button" hitSlop={8} onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {showDistributor ? (
              <View style={styles.infoCard}>
                <Text style={styles.sectionTitle}>{order.distributor_name}</Text>
                {order.distributor_territory ? <Text style={styles.meta}>Territory: {order.distributor_territory}</Text> : null}
                {order.distributor_phone ? (
                  <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${order.distributor_phone}`)}>
                    <Text style={styles.phoneLink}>Call distributor: {order.distributor_phone}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {order.note ? (
              <View style={styles.noteBox}>
                <Text style={styles.noteLabel}>Order note</Text>
                <Text style={styles.noteText}>{order.note}</Text>
              </View>
            ) : null}

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Items ({order.lines.length})</Text>
              {order.lines.map((line, idx) => {
                const qtyText = line.requested_unit === 'dozen'
                  ? `${line.requested_qty} DZ (${line.units} bx)`
                  : `${line.units} bx`;
                return (
                  <OrderItemRow
                    key={line.id || `${line.product_id}-${idx}`}
                    index={idx + 1}
                    name={line.fragrance || line.collection}
                    subtitle={line.fragrance ? line.collection : null}
                    quantity={qtyText}
                    rate={line.price_edited ? `${money.format(line.unit_price)}/bx (custom)` : `${money.format(line.unit_price)}/bx`}
                    amount={money.format(line.units * line.unit_price)}
                  />
                );
              })}
              <View style={styles.totalRow}>
                <Text style={styles.totalMeta}>{order.lines.length} {order.lines.length === 1 ? 'line' : 'lines'} · {order.units} boxes</Text>
                <Text style={styles.totalAmt}>{money.format(order.total)}</Text>
              </View>
            </View>

            {order.history.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>History</Text>
                {order.history.map(item => (
                  <View key={item.id} style={styles.histRow}>
                    <Text style={styles.histEvent}>
                      {stockOrderEventNames[item.event] ?? item.event}
                      {item.changed_by_name ? ` · ${item.changed_by_name}` : ''}
                    </Text>
                    <Text style={styles.meta}>{orderDate.format(new Date(item.created_at))}</Text>
                    {item.note ? <Text style={styles.histNote}>“{item.note}”</Text> : null}
                  </View>
                ))}
              </View>
            ) : null}

            {footer ? <View style={styles.footer}>{footer}</View> : null}
            <Button label="Close" onPress={onClose} quiet />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.45)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colour.paper,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderColor: colour.outline,
    borderWidth: 1,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colour.line },
  headText: { flex: 1, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  title: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  editedMeta: { color: '#9A5B13', fontSize: 12, fontWeight: '700' },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colour.background, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  scroll: { gap: 12, paddingTop: 12, paddingBottom: 12 },
  infoCard: { backgroundColor: colour.background, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, padding: 12, gap: 3 },
  phoneLink: { color: colour.brand, fontSize: 14, fontWeight: '700', marginTop: 2 },
  noteBox: { backgroundColor: colour.third, borderRadius: 10, padding: 10, gap: 2 },
  noteLabel: { color: colour.ink, fontSize: 12, fontWeight: '800' },
  noteText: { color: colour.ink, fontSize: 13, lineHeight: 18 },
  section: { backgroundColor: colour.background, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  sectionTitle: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, borderTopWidth: 1, borderTopColor: colour.line },
  totalMeta: { color: colour.muted, fontSize: 13, fontWeight: '700' },
  totalAmt: { color: colour.brand, fontSize: 18, fontWeight: '800' },
  histRow: { paddingTop: 6, borderTopWidth: 1, borderTopColor: colour.line, gap: 1 },
  histEvent: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  histNote: { color: colour.ink, fontSize: 12, fontStyle: 'italic' },
  footer: { gap: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  chipText: { fontSize: 12, fontWeight: '800' },
  chipSubmitted: { backgroundColor: '#FDEBD0' },
  chipSubmittedText: { color: '#9A5B13' },
  chipReceived: { backgroundColor: '#E3EFFC' },
  chipReceivedText: { color: '#1B4F9C' },
  chipFulfilled: { backgroundColor: '#E2F3E7' },
  chipFulfilledText: { color: '#1F5A2E' },
  chipCancelled: { backgroundColor: '#FCEEEB' },
  chipCancelledText: { color: colour.error },
  adminBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: '#E3EFFC', borderWidth: 1, borderColor: '#A9CBEF' },
  adminBadgeText: { color: '#1B4F9C', fontSize: 11, fontWeight: '800' },
  editedBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colour.accent, borderWidth: 1, borderColor: colour.outline },
  editedBadgeText: { color: colour.ink, fontSize: 11, fontWeight: '800' },
});
