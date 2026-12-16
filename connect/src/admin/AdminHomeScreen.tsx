import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { adminDashboardSummary, type AdminDashboardSummary } from '../adminApi';
import { Dropdown } from '../Dropdown';
import { colour, dateRangeForPreset, errorMessage, formatDay, money, orderDate } from '../format';
import { Card, Feedback, InfoIcon, ListError } from '../ui';

export type AdminOrdersSeed = {
  agingOnly?: boolean;
  from?: string;
  to?: string;
  salesmanId?: string;
  distributorId?: string;
};

export type AdminHomeNav = {
  openStockRequests: () => void;
  openCompanyStock: () => void;
  openDistributorStock: () => void;
  openAgingOrders: () => void;
  openOrders: (seed?: AdminOrdersSeed) => void;
  openTeam: () => void;
  openShopsProvisional: () => void;
  openDistributors: () => void;
  openSettingsAccounts: () => void;
  openAuditLog: () => void;
};

export function AdminHomeScreen({ nav }: { nav: AdminHomeNav }) {
  const [distributorId, setDistributorId] = useState('');
  const [data, setData] = useState<AdminDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [showValBreakdown, setShowValBreakdown] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const res = await adminDashboardSummary(distributorId || null);
      setData(res);
    } catch (err) {
      setError(errorMessage(err, 'Could not load admin dashboard.'));
    } finally {
      setLoading(false);
    }
  }, [distributorId]);

  useEffect(() => { void load(); }, [load]);

  async function refresh() {
    setRefreshing(true);
    try { await load(true); } finally { setRefreshing(false); }
  }

  const distOptions = useMemo(
    () => (data?.distributors ?? []).map(d => ({
      value: d.id,
      label: d.territory ? `${d.name} · ${d.territory}` : d.name,
    })),
    [data?.distributors],
  );

  const alerts = data?.alerts;
  const secondary = data?.secondary ?? data?.sales;
  const primary = data?.primary;
  const valuation = data?.stock_valuation;
  const hygiene = data?.hygiene;

  const openOrdersPreset = (preset: 'today' | 'this_month' | 'this_year') => {
    const r = dateRangeForPreset(preset, data?.today_ist);
    nav.openOrders({ from: r.from, to: r.to, distributorId: distributorId || undefined });
  };

  return (
    <ScrollView
      contentContainerStyle={styles.pad}
      refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
    >
      <View style={styles.headRow}>
        <View style={styles.fill}>
          <Text accessibilityRole="header" style={styles.title}>PrayPure Admin</Text>
          <Text style={styles.meta}>
            {data?.today_ist ? formatDay(data.today_ist) : 'Live business overview'}
          </Text>
        </View>
        <Pressable accessibilityRole="button" onPress={() => void refresh()} style={styles.refreshBtn}>
          <Text style={styles.refreshText}>{refreshing ? 'Refreshing…' : 'Refresh'}</Text>
        </Pressable>
      </View>

      {distOptions.length > 0 ? (
        <Dropdown
          clearLabel="All distributors"
          label="Filter by distributor"
          onChange={setDistributorId}
          options={distOptions}
          placeholder="All distributors"
          searchable
          value={distributorId}
        />
      ) : null}

      <ListError error={error} onRetry={() => void load()} />
      {loading && !data ? <Feedback busy text="Loading business summary…" /> : null}

      {data && secondary && alerts && hygiene ? (
        <>
          <Card
            title="Secondary sales"
            subtitle="Salesmen → Retailers & Dealers (shops)"
            info="Orders recorded by salesmen for retailers and dealers (shops), excluding cancelled and declined orders. Uses the 0.1.22 parity rule: delivered units and rupees include partial deliveries, while partially delivered orders remain counted once in open & active orders."
          >
            <View style={styles.kpiGrid}>
              <KpiBox
                label="Today's book (Secondary)"
                info="Orders booked today by salesmen for retailers and dealers (secondary sales). Excludes cancelled and declined orders."
                value={money.format(secondary.today.booked)}
                sub={`${secondary.today.orders} orders · ${secondary.today.units ?? 0} bx${(secondary.today.partially_delivered_count ?? 0) > 0 ? ` (${secondary.today.partially_delivered_count} part)` : ''}`}
                detail={`Deliv ${money.format(secondary.today.delivered)} (${secondary.today.delivered_units ?? 0} bx) · Pend ${money.format(secondary.today.pending_amount ?? Math.max(0, secondary.today.booked - secondary.today.delivered))}`}
                onPress={() => openOrdersPreset('today')}
              />
              <KpiBox
                label="This month (MTD)"
                value={money.format(secondary.month.booked)}
                sub={`${secondary.month.orders} orders · ${secondary.month.units ?? 0} bx${(secondary.month.partially_delivered_count ?? 0) > 0 ? ` (${secondary.month.partially_delivered_count} part)` : ''}`}
                detail={`Deliv ${money.format(secondary.month.delivered)} (${secondary.month.delivered_units ?? 0} bx) · Pend ${money.format(secondary.month.pending_amount ?? Math.max(0, secondary.month.booked - secondary.month.delivered))}`}
                onPress={() => openOrdersPreset('this_month')}
              />
              <KpiBox
                label="This year (YTD)"
                value={money.format(secondary.year.booked)}
                sub={`${secondary.year.orders} orders · ${secondary.year.units ?? 0} bx${(secondary.year.partially_delivered_count ?? 0) > 0 ? ` (${secondary.year.partially_delivered_count} part)` : ''}`}
                detail={`Deliv ${money.format(secondary.year.delivered)} (${secondary.year.delivered_units ?? 0} bx) · Pend ${money.format(secondary.year.pending_amount ?? Math.max(0, secondary.year.booked - secondary.year.delivered))}`}
                onPress={() => openOrdersPreset('this_year')}
                wide
              />
            </View>
          </Card>

          {primary ? (
            <Card
              title="Primary sales"
              subtitle="Stock sold to Distributors (stock orders & admin on-behalf)"
              info="Primary sales track stock orders placed by distributors or by Admin on their behalf. Main headline shows Fulfilled primary sales (status = fulfilled, counted by fulfilment date in IST). Booked includes all non-cancelled stock orders (submitted, received, and fulfilled) by order date; Pending shows submitted/received orders awaiting fulfilment."
            >
              <View style={styles.kpiGrid}>
                <KpiBox
                  label="Today (Fulfilled)"
                  value={money.format(primary.today.fulfilled_amount)}
                  sub={`${primary.today.fulfilled_orders} fulfilled · ${primary.today.fulfilled_units} bx`}
                  detail={`Booked: ${primary.today.booked_orders} (${primary.today.booked_units} bx · ${money.format(primary.today.booked_amount)})${primary.today.pending_orders > 0 ? ` · Pend ${primary.today.pending_orders}` : ''}`}
                  onPress={nav.openStockRequests}
                />
                <KpiBox
                  label="This month (MTD)"
                  value={money.format(primary.month.fulfilled_amount)}
                  sub={`${primary.month.fulfilled_orders} fulfilled · ${primary.month.fulfilled_units} bx`}
                  detail={`Booked: ${primary.month.booked_orders} (${primary.month.booked_units} bx · ${money.format(primary.month.booked_amount)})${primary.month.pending_orders > 0 ? ` · Pend ${primary.month.pending_orders}` : ''}`}
                  onPress={nav.openStockRequests}
                />
                <KpiBox
                  label="This year (YTD)"
                  value={money.format(primary.year.fulfilled_amount)}
                  sub={`${primary.year.fulfilled_orders} fulfilled · ${primary.year.fulfilled_units} bx`}
                  detail={`Booked YTD: ${primary.year.booked_orders} (${primary.year.booked_units} bx · ${money.format(primary.year.booked_amount)}) · Pend: ${primary.year.pending_orders} (${money.format(primary.year.pending_amount)})`}
                  onPress={nav.openStockRequests}
                  wide
                />
              </View>
            </Card>
          ) : null}

          {valuation ? (
            <Card
              title="Company stock value"
              subtitle={`Valued at ${valuation.basis_label} · ${valuation.total_units} boxes across company & contractors`}
              info="Warehouse and contractor owned stock valuation. Currently valued at MRP; the valuation basis is controlled by a single database setting (stock_valuation_basis) so it can switch to cost price later without screen changes."
            >
              <View style={styles.valHero}>
                <View style={styles.fill}>
                  <Text style={styles.kpiLabel}>Total stock value ({valuation.basis_label})</Text>
                  <Text style={styles.valBig}>{money.format(valuation.total_value)}</Text>
                  <Text style={styles.meta}>
                    {valuation.total_units} total boxes · {valuation.by_collection.length} product groups
                    {valuation.basis === 'cost' && valuation.cost_missing_skus > 0
                      ? ` · ${valuation.cost_missing_skus} SKUs missing cost price`
                      : ''}
                  </Text>
                </View>
                <Pressable onPress={() => setShowValBreakdown(v => !v)} style={styles.refreshBtn}>
                  <Text style={styles.refreshText}>{showValBreakdown ? 'Hide ▴' : 'Breakdown ▾'}</Text>
                </Pressable>
              </View>

              {showValBreakdown ? (
                <View style={styles.valList}>
                  {valuation.by_location.length > 0 ? (
                    <View style={styles.valBlock}>
                      <Text style={styles.valSubhead}>By location</Text>
                      {valuation.by_location.map(loc => (
                        <View key={loc.location_id} style={styles.valRow}>
                          <Text style={styles.rowTitle}>{loc.location_name}</Text>
                          <Text style={styles.meta}>{loc.units} bx · <Text style={styles.rowAmount}>{money.format(loc.value)}</Text></Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  <View style={styles.valBlock}>
                    <Text style={styles.valSubhead}>By product collection ({valuation.basis_label})</Text>
                    {valuation.by_collection.length === 0 ? (
                      <Text style={styles.meta}>No positive company stock recorded yet.</Text>
                    ) : valuation.by_collection.map(col => (
                      <View key={col.collection_id} style={styles.valRow}>
                        <View style={styles.fill}>
                          <Text style={styles.rowTitle}>{col.collection}</Text>
                          <Text style={styles.meta}>
                            {col.units} bx × {col.unit_price != null ? money.format(col.unit_price) : 'Cost not set'} ({valuation.basis_label})
                          </Text>
                        </View>
                        <Text style={styles.rowAmount}>{money.format(col.value)}</Text>
                      </View>
                    ))}
                  </View>

                  <Pressable onPress={nav.openCompanyStock} style={styles.linkBtn}>
                    <Text style={styles.linkText}>Open Company Stock →</Text>
                  </Pressable>
                </View>
              ) : null}
            </Card>
          ) : null}

          <Card title="Action alerts">
            <View style={styles.alertStack}>
              <AlertRow
                count={alerts.pending_stock_orders}
                label="Pending distributor stock orders"
                detail={alerts.pending_stock_orders > 0 ? money.format(alerts.pending_stock_value) : 'All clear'}
                tone={alerts.pending_stock_orders > 0 ? 'warn' : 'ok'}
                onPress={nav.openStockRequests}
              />
              <AlertRow
                count={alerts.aging_retail_orders}
                label="Retail orders open > 24h"
                detail={alerts.aging_retail_orders > 0 ? 'Pending / partial needs follow-up' : 'None aging'}
                tone={alerts.aging_retail_orders > 0 ? 'warn' : 'ok'}
                onPress={nav.openAgingOrders}
              />
              <AlertRow
                count={alerts.company_out + alerts.company_low}
                label="Company stock low / out"
                detail={`${alerts.company_out} out · ${alerts.company_low} low`}
                tone={alerts.company_out > 0 ? 'danger' : alerts.company_low > 0 ? 'warn' : 'ok'}
                onPress={nav.openCompanyStock}
              />
              <AlertRow
                count={alerts.distributor_out + alerts.distributor_low}
                label="Distributor stock low / out"
                detail={`${alerts.distributor_out} out · ${alerts.distributor_low} low`}
                tone={alerts.distributor_out > 0 ? 'danger' : alerts.distributor_low > 0 ? 'warn' : 'ok'}
                onPress={nav.openDistributorStock}
              />
            </View>
          </Card>

          {data.pending_stock_preview.length > 0 ? (
            <Card title="Pending stock requests">
              {data.pending_stock_preview.map(item => (
                <Pressable key={item.id} onPress={nav.openStockRequests} style={styles.previewRow}>
                  <View style={styles.fill}>
                    <Text style={styles.rowTitle}>
                      {item.order_number} · {item.distributor_name}
                      {item.placed_by_admin ? ' · Placed by Admin' : ''}
                    </Text>
                    <Text style={styles.meta}>
                      {item.status.toUpperCase()} · {item.units} bx ({item.line_count} SKUs) · {orderDate.format(new Date(item.created_at))}
                    </Text>
                  </View>
                  <Text style={styles.rowAmount}>{money.format(item.total)}</Text>
                </Pressable>
              ))}
              <Pressable onPress={nav.openStockRequests} style={styles.linkBtn}>
                <Text style={styles.linkText}>Open Stock Requests →</Text>
              </Pressable>
            </Card>
          ) : null}

          <Card title="Field team today">
            {data.team_today.length === 0 ? (
              <Text style={styles.meta}>No active salesmen found.</Text>
            ) : (
              data.team_today.map(member => (
                <Pressable key={member.employee_id} onPress={nav.openTeam} style={styles.previewRow}>
                  <View style={styles.fill}>
                    <Text style={styles.rowTitle}>{member.name}</Text>
                    <Text style={styles.meta}>
                      {member.attendance || 'Not marked'}
                      {member.last_ping_at ? ` · Ping ${orderDate.format(new Date(member.last_ping_at))}` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.rowAmount}>{money.format(member.today_sales)}</Text>
                    <Text style={styles.meta}>{member.today_orders} orders</Text>
                  </View>
                </Pressable>
              ))
            )}
          </Card>

          <Card title="System hygiene">
            <View style={styles.badgeWrap}>
              <Pressable onPress={nav.openShopsProvisional} style={styles.hygienePill}>
                <Text style={styles.hygieneText}>Provisional shops: {hygiene.provisional_shops}</Text>
              </Pressable>
              <Pressable onPress={nav.openDistributors} style={styles.hygienePill}>
                <Text style={styles.hygieneText}>Distributors w/o login: {hygiene.distributors_no_login}/{hygiene.distributors_total}</Text>
              </Pressable>
              <Pressable onPress={nav.openSettingsAccounts} style={styles.hygienePill}>
                <Text style={styles.hygieneText}>Starter passwords: {hygiene.starter_passwords}</Text>
              </Pressable>
              <View style={styles.hygienePill}>
                <Text style={styles.hygieneText}>Active SKUs: {hygiene.active_skus}</Text>
              </View>
            </View>
          </Card>

          {data.recent_audit.length > 0 ? (
            <Card title="Recent admin activity">
              {data.recent_audit.slice(0, 6).map(log => (
                <View key={log.id} style={styles.auditRow}>
                  <Text style={styles.auditSummary}>{log.summary || `${log.domain}: ${log.action}`}</Text>
                  <Text style={styles.meta}>
                    {log.actor_name || 'Admin'} · {orderDate.format(new Date(log.created_at))}
                    {log.reason ? ` · "${log.reason}"` : ''}
                  </Text>
                </View>
              ))}
              <Pressable onPress={nav.openAuditLog} style={styles.linkBtn}>
                <Text style={styles.linkText}>View full Audit Log →</Text>
              </Pressable>
            </Card>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

function KpiBox({
  label, value, sub, detail, info, wide = false, onPress,
}: {
  label: string;
  value: string;
  sub: string;
  detail?: string;
  info?: string;
  wide?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.kpiBox, wide && styles.kpiBoxWide]}>
      <View style={styles.kpiHead}>
        <Text style={[styles.kpiLabel, styles.fill]}>{label}</Text>
        {info ? <InfoIcon label={label} text={info} /> : null}
      </View>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={styles.kpiSub}>{sub}</Text>
      {detail ? <Text style={styles.kpiDetail}>{detail}</Text> : null}
    </Pressable>
  );
}

function AlertRow({
  count, label, detail, tone, onPress,
}: {
  count: number;
  label: string;
  detail: string;
  tone: 'ok' | 'warn' | 'danger';
  onPress: () => void;
}) {
  const pillStyle = tone === 'danger' ? styles.pillDanger : tone === 'warn' ? styles.pillWarn : styles.pillOk;
  const textStyle = tone === 'danger' ? styles.pillDangerText : tone === 'warn' ? styles.pillWarnText : styles.pillOkText;
  return (
    <Pressable onPress={onPress} style={styles.alertRow}>
      <View style={[styles.countPill, pillStyle]}>
        <Text style={[styles.countText, textStyle]}>{count}</Text>
      </View>
      <View style={styles.fill}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={styles.meta}>{detail}</Text>
      </View>
      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pad: { padding: 14, gap: 12, paddingBottom: 28 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { color: colour.ink, fontSize: 24, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 12, lineHeight: 17 },
  refreshBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  refreshText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiBox: { width: '48%', flexGrow: 1, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.line, borderRadius: 12, padding: 11, gap: 3 },
  kpiBoxWide: { width: '100%' },
  kpiHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  kpiLabel: { color: colour.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  kpiValue: { color: colour.ink, fontSize: 19, fontWeight: '800' },
  kpiSub: { color: colour.ink, fontSize: 12, fontWeight: '600', lineHeight: 16 },
  kpiDetail: { color: colour.muted, fontSize: 11, lineHeight: 15 },
  valHero: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  valBig: { color: colour.brand, fontSize: 22, fontWeight: '800', marginTop: 2 },
  valList: { borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 10, marginTop: 6, gap: 10 },
  valBlock: { gap: 6 },
  valSubhead: { color: colour.muted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  valRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  alertStack: { gap: 8 },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.line, borderRadius: 12, padding: 10 },
  countPill: { minWidth: 36, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  pillOk: { backgroundColor: '#E1F0E4' },
  pillWarn: { backgroundColor: '#FDEBD0' },
  pillDanger: { backgroundColor: '#FADBD8' },
  countText: { fontSize: 14, fontWeight: '800' },
  pillOkText: { color: '#1F5E3B' },
  pillWarnText: { color: '#8C4D00' },
  pillDangerText: { color: '#922B21' },
  arrow: { color: colour.brand, fontSize: 22, fontWeight: '700' },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 8, marginTop: 4 },
  rowTitle: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  rowAmount: { color: colour.brand, fontSize: 14, fontWeight: '800' },
  linkBtn: { paddingTop: 6 },
  linkText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  hygienePill: { backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  hygieneText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  auditRow: { borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 6, marginTop: 4, gap: 2 },
  auditSummary: { color: colour.ink, fontSize: 13, fontWeight: '600' },
});
