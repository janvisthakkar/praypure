import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getDistributorSalesmanVisitDays, getMyDistributorProfile,
  type DistributorPeriodTotals, type DistributorProfile, type DistributorVisitDays, type SalesmanVisitDay,
} from './api';
import { colour, formatDay, formatMonthTitle, kolkataDay, money, monthIso, shiftMonthIso } from './format';
import { deliveredProgressLabel, pendingBreakdownLabel } from './orderStats';
import { Button, Card, Feedback, ListError } from './ui';
import { useRecords } from './useRecords';

function PeriodBlock({ label, data }: { label: string; data: DistributorPeriodTotals }) {
  return (
    <View style={styles.periodCard}>
      <Text style={styles.periodLabel}>{label}</Text>
      <View style={styles.periodGrid}>
        <View style={styles.periodCell}>
          <Text style={styles.cellLabel}>Orders</Text>
          <Text style={styles.cellCount}>{data.orders}</Text>
          <Text style={styles.cellAmt}>{money.format(data.amount)}</Text>
          {data.units > 0 ? <Text style={styles.cellSub}>{data.units} bx</Text> : null}
        </View>
        <View style={styles.periodCell}>
          <Text style={styles.cellLabel}>Delivered</Text>
          <Text style={[styles.cellCount, styles.okVal]}>{data.delivered}</Text>
          <Text style={styles.cellAmt}>{money.format(data.delivered_amount)}</Text>
          {data.delivered_units > 0 ? <Text style={styles.cellSub}>{data.delivered_units}/{data.units} bx</Text> : null}
        </View>
        <View style={styles.periodCell}>
          <Text style={styles.cellLabel}>Pending</Text>
          <Text style={[styles.cellCount, data.pending > 0 && styles.brandVal]}>{data.pending}</Text>
          <Text style={styles.cellSub}>{pendingBreakdownLabel(data)}</Text>
          {data.pending_amount > 0 ? <Text style={styles.cellSub}>{money.format(data.pending_amount)} left</Text> : null}
        </View>
      </View>
      {data.partially_delivered > 0 ? (
        <Text style={styles.partialNote}>
          Includes {data.partially_delivered} partially delivered {data.partially_delivered === 1 ? 'order' : 'orders'} (counted once under Orders &amp; Pending; delivered boxes &amp; value {deliveredProgressLabel(data)} reflected under Delivered).
        </Text>
      ) : null}
    </View>
  );
}

function visitActivitySummary(row: SalesmanVisitDay): string {
  const parts: string[] = [];
  if (row.orders_count > 0) parts.push(`${row.orders_count} ${row.orders_count === 1 ? 'order' : 'orders'}`);
  if (row.visits_count > 0) parts.push(`${row.visits_count} ${row.visits_count === 1 ? 'visit' : 'visits'}`);
  if (row.new_shops_count > 0) parts.push(`${row.new_shops_count} new ${row.new_shops_count === 1 ? 'shop' : 'shops'}`);
  if (parts.length === 0 && row.selected_day) return 'Selected for daily route';
  return parts.join(' · ') || 'Territory activity';
}

export function DistributorProfileScreen({
  ending,
  onSignOut,
  onOpenStock,
  onOpenChangePassword,
  passwordUpdatedToken = 0,
}: {
  ending: boolean;
  onSignOut: () => void;
  onOpenStock: () => void;
  onOpenChangePassword: (weakPrompt: boolean) => void;
  passwordUpdatedToken?: number;
}) {
  const currentMonth = useMemo(() => monthIso(kolkataDay()), []);
  const [visitMonth, setVisitMonth] = useState(currentMonth);
  const [refreshing, setRefreshing] = useState(false);

  const loadProfile = useCallback(async () => [await getMyDistributorProfile()], []);
  const loadVisits = useCallback(async () => [await getDistributorSalesmanVisitDays(visitMonth)], [visitMonth]);

  const distProfile = useRecords<DistributorProfile>(loadProfile);
  const visitDays = useRecords<DistributorVisitDays>(loadVisits);

  useEffect(() => {
    if (passwordUpdatedToken > 0) void distProfile.reload();
  }, [passwordUpdatedToken, distProfile.reload]);

  const data = distProfile.records[0] ?? null;
  const visits = visitDays.records[0] ?? null;

  async function refreshAll() {
    setRefreshing(true);
    try {
      await Promise.all([distProfile.reload(), visitDays.reload()]);
    } finally {
      setRefreshing(false);
    }
  }

  const nextMonth = shiftMonthIso(visitMonth, 1);
  const nextDisabled = nextMonth > currentMonth;

  return (
    <ScrollView
      contentContainerStyle={styles.pad}
      refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refreshAll()} refreshing={refreshing} />}
    >
      <Text accessibilityRole="header" style={styles.title}>Profile</Text>

      <ListError error={distProfile.error} onRetry={() => void distProfile.reload()} />
      {distProfile.loading && !data ? <Feedback busy text="Loading profile…" /> : null}

      {data ? (
        <>
          <Card title="My distributor details">
            <Text style={styles.name}>{data.distributor.business_name || data.distributor.name}</Text>
            {data.distributor.business_name ? <Text style={styles.meta}>Contact: {data.distributor.name}</Text> : null}
            {data.distributor.phone ? <Text style={styles.meta}>Phone: {data.distributor.phone}</Text> : null}
            {data.distributor.territory ? <Text style={styles.meta}>Territory: {data.distributor.territory}</Text> : null}
            {data.distributor.address ? <Text style={styles.meta}>Address: {data.distributor.address}</Text> : null}
            {data.distributor.credit_days != null ? (
              <View style={styles.pillRow}>
                <View style={styles.pill}>
                  <Text style={styles.pillText}>Credit period: {data.distributor.credit_days} days</Text>
                </View>
              </View>
            ) : null}
            {data.distributor.areas.length > 0 ? (
              <View style={styles.areasWrap}>
                <Text style={styles.subLabel}>Assigned areas</Text>
                <Text style={styles.meta}>{data.distributor.areas.join(', ')}</Text>
              </View>
            ) : null}
          </Card>

          <Card
            info="Active retail orders assigned to your distributorship across today, this month, and this year (IST). Cancelled and declined orders are excluded. Partially delivered orders stay counted once in Orders and Pending, while their delivered boxes and rupees are reflected in Delivered."
            title="Order & delivery totals"
          >
            <PeriodBlock data={data.totals.today} label="Today" />
            <PeriodBlock data={data.totals.month} label="This month" />
            <PeriodBlock data={data.totals.year} label="This year" />
          </Card>

          <Card title="Stock summary">
            <View style={styles.statGrid}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{data.stock.in_stock_skus}</Text>
                <Text style={styles.statLbl}>In stock</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, data.stock.low_stock_skus > 0 && styles.warnVal]}>{data.stock.low_stock_skus}</Text>
                <Text style={styles.statLbl}>Low stock</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, data.stock.out_of_stock_skus > 0 && styles.errVal]}>{data.stock.out_of_stock_skus}</Text>
                <Text style={styles.statLbl}>Out</Text>
              </View>
            </View>
            <Text style={styles.meta}>Total on hand: {data.stock.total_units} boxes across {data.stock.total_skus} SKUs</Text>
            <Button label="Manage stock" onPress={onOpenStock} quiet />
          </Card>
        </>
      ) : null}

      <Card
        info="Shows days when a salesman worked for your distributorship (placed an order, recorded a shop visit, added a shop, or selected your distributorship for the day). Read-only, own area only."
        title="Salesman visit days"
      >
        <View style={styles.monthBar}>
          <Pressable accessibilityRole="button" onPress={() => setVisitMonth(m => shiftMonthIso(m, -1))} style={styles.monthStep}>
            <Text style={styles.monthStepText}>‹ Prev</Text>
          </Pressable>
          <Text style={styles.monthTitle}>{formatMonthTitle(visitMonth)}</Text>
          <Pressable
            accessibilityRole="button"
            disabled={nextDisabled}
            onPress={() => setVisitMonth(nextMonth)}
            style={[styles.monthStep, nextDisabled && styles.monthStepOff]}
          >
            <Text style={styles.monthStepText}>Next ›</Text>
          </Pressable>
        </View>

        <ListError error={visitDays.error} onRetry={() => void visitDays.reload()} />
        {visitDays.loading && !visits ? <Feedback busy text="Loading visit days…" /> : null}

        {visits ? (
          visits.days.length === 0 ? (
            <Text style={styles.meta}>No salesman activity recorded for your distributorship in {formatMonthTitle(visitMonth)}.</Text>
          ) : (
            visits.days.map((row, idx) => (
              <View key={`${row.day}-${row.employee_id}-${idx}`} style={styles.visitRow}>
                <View style={styles.visitHead}>
                  <Text style={styles.visitDay}>{formatDay(row.day)}</Text>
                  <Text style={styles.visitName}>{row.salesman_name}</Text>
                </View>
                <Text style={styles.visitActivity}>{visitActivitySummary(row)}</Text>
              </View>
            ))
          )
        ) : null}
      </Card>

      <Card title="Account & security">
        {data?.password_needs_change ? (
          <View style={styles.warnBox}>
            <Text style={styles.warnText}>You are using your starter password. Please change it to a private password.</Text>
          </View>
        ) : null}
        <Button
          label="Change password"
          onPress={() => onOpenChangePassword(Boolean(data?.password_needs_change))}
        />
        <Button
          disabled={ending}
          label={ending ? 'Signing out…' : 'Sign out'}
          onPress={onSignOut}
          quiet
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 14, gap: 12, paddingBottom: 28 },
  title: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  name: { color: colour.ink, fontSize: 19, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  subLabel: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: colour.third },
  pillText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  areasWrap: { paddingTop: 6, borderTopWidth: 1, borderTopColor: colour.line, gap: 2 },
  periodCard: { backgroundColor: colour.background, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, padding: 10, gap: 8 },
  periodLabel: { color: colour.ink, fontSize: 14, fontWeight: '800' },
  periodGrid: { flexDirection: 'row', gap: 8 },
  periodCell: { flex: 1, backgroundColor: colour.paper, borderColor: colour.line, borderWidth: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', gap: 2 },
  cellLabel: { color: colour.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  cellCount: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  cellAmt: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  cellSub: { color: colour.muted, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  partialNote: { color: colour.muted, fontSize: 11, lineHeight: 16 },
  okVal: { color: '#1F5A2E' },
  brandVal: { color: colour.brand },
  statGrid: { flexDirection: 'row', gap: 8 },
  statBox: { flex: 1, backgroundColor: colour.background, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  statVal: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  statLbl: { color: colour.muted, fontSize: 12, fontWeight: '700' },
  warnVal: { color: '#9A5B13' },
  errVal: { color: colour.error },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  monthStep: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: colour.third },
  monthStepOff: { opacity: 0.4 },
  monthStepText: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  monthTitle: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  visitRow: { paddingTop: 10, borderTopWidth: 1, borderTopColor: colour.line, gap: 3 },
  visitHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  visitDay: { color: colour.ink, fontSize: 14, fontWeight: '800' },
  visitName: { color: colour.brand, fontSize: 14, fontWeight: '700' },
  visitActivity: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  warnBox: { backgroundColor: colour.accent, borderColor: colour.outline, borderWidth: 1, borderRadius: 10, padding: 10 },
  warnText: { color: colour.ink, fontSize: 13, fontWeight: '600', lineHeight: 18 },
});
