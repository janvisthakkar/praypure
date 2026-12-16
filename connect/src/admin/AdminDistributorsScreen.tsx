import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  adminListCitiesAndAreas, adminListDistributors, adminListEmployees, adminProvisionDistributorLogin,
  adminSetDistributorActive, adminSetDistributorAreas, adminSetDistributorSalesmen, adminUpdateDistributor,
  type AdminCitiesAndAreas, type AdminDistributorRow, type AdminEmployeeRow,
} from '../adminApi';
import { registerDistributor } from '../api';
import { ConfirmSheet } from '../ConfirmSheet';
import { Dropdown, MultiDropdown } from '../Dropdown';
import { OrderDateBar } from '../OrderDateBar';
import { colour, dateRangeForPreset, errorMessage, formatRangeLabel, loginFromPhoneOrEmail, money, validateIndianPhone } from '../format';
import { BackButton, Button, Card, Feedback, ListError, useKeyboardHeight } from '../ui';
import type { AdminOrdersSeed } from './AdminHomeScreen';

export function AdminDistributorsScreen({
  onClose,
  onOpenOrders,
  onOpenDistributorStock,
}: {
  onClose: () => void;
  onOpenOrders?: (seed: AdminOrdersSeed) => void;
  onOpenDistributorStock?: (distributorId: string) => void;
}) {
  const defaultRange = dateRangeForPreset('this_month');
  const [fromDay, setFromDay] = useState(defaultRange.from);
  const [toDay, setToDay] = useState(defaultRange.to);
  const [rows, setRows] = useState<AdminDistributorRow[]>([]);
  const [employees, setEmployees] = useState<AdminEmployeeRow[]>([]);
  const [geo, setGeo] = useState<AdminCitiesAndAreas | null>(null);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [loginFilter, setLoginFilter] = useState<'all' | 'has_login' | 'no_login'>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<AdminDistributorRow | null>(null);
  const [areasTarget, setAreasTarget] = useState<AdminDistributorRow | null>(null);
  const [salesmenTarget, setSalesmenTarget] = useState<AdminDistributorRow | null>(null);
  const [loginTarget, setLoginTarget] = useState<AdminDistributorRow | null>(null);
  const [toggleTarget, setToggleTarget] = useState<AdminDistributorRow | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const [dists, emps, cities] = await Promise.all([
        adminListDistributors({ query: search.trim() || null, active: activeFilter, loginFilter, from: fromDay, to: toDay }),
        adminListEmployees({ active: 'active' }),
        adminListCitiesAndAreas(),
      ]);
      setRows(dists);
      setEmployees(emps);
      setGeo(cities);
    } catch (e) {
      setError(errorMessage(e, 'Could not load distributors.'));
    } finally {
      setLoading(false);
    }
  }, [search, activeFilter, loginFilter, fromDay, toDay]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 180);
    return () => clearTimeout(t);
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    try { await load(true); } finally { setRefreshing(false); }
  }

  async function confirmToggle(reason: string) {
    if (!toggleTarget || toggleBusy) return;
    setToggleBusy(true);
    try {
      await adminSetDistributorActive(toggleTarget.id, !toggleTarget.active, reason || null);
      setBanner(`${toggleTarget.display_name} ${toggleTarget.active ? 'deactivated' : 'reactivated'}.`);
      setToggleTarget(null);
      await load(true);
    } catch (e) {
      setError(errorMessage(e, 'Could not update distributor status.'));
    } finally {
      setToggleBusy(false);
    }
  }

  return (
    <View style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
      >
        <BackButton onPress={onClose} />
        <View style={styles.headRow}>
          <Text style={styles.title}>Distributors</Text>
          <Pressable onPress={() => setAddOpen(true)} style={styles.addBtn}>
            <Text style={styles.addBtnText}>+ Add distributor</Text>
          </Pressable>
        </View>

        <OrderDateBar
          from={fromDay}
          label="Sales period"
          onChange={(f, t) => { setFromDay(f); setToDay(t); }}
          presets={['today', 'this_week', 'this_month', 'last_month', 'this_year']}
          to={toDay}
        />

        {rows.length > 0 ? (() => {
          const tot = rows.reduce(
            (acc, d) => {
              const rs = d.range_sales;
              acc.orders += rs?.orders ?? 0;
              acc.units += rs?.units ?? 0;
              acc.deliveredUnits += rs?.delivered_units ?? 0;
              acc.amount += rs?.amount ?? d.mtd_sales;
              acc.delivered += rs?.delivered_amount ?? 0;
              acc.pending += rs?.pending_amount ?? 0;
              return acc;
            },
            { orders: 0, units: 0, deliveredUnits: 0, amount: 0, delivered: 0, pending: 0 },
          );
          return (
            <Card
              title={`Distributor sales · ${formatRangeLabel(fromDay, toDay)}`}
              info="Secondary retail sales routed through listed distributors for the selected date range (excluding cancelled/declined)."
            >
              <View style={styles.headRow}>
                <Text style={styles.amount}>Booked: {money.format(tot.amount)}</Text>
                <Text style={styles.meta}>{tot.orders} orders · {tot.units} bx</Text>
              </View>
              <Text style={styles.meta}>
                Delivered: {money.format(tot.delivered)} ({tot.deliveredUnits} bx) · Pending: {money.format(tot.pending)}
              </Text>
            </Card>
          );
        })() : null}

        <TextInput
          onChangeText={setSearch}
          placeholder="Search name, territory, phone…"
          placeholderTextColor={colour.muted}
          style={styles.input}
          value={search}
        />

        <View style={styles.chips}>
          {(['active', 'inactive', 'all'] as const).map(v => (
            <Pressable key={v} onPress={() => setActiveFilter(v)} style={[styles.chip, activeFilter === v && styles.chipOn]}>
              <Text style={[styles.chipText, activeFilter === v && styles.chipTextOn]}>{v[0].toUpperCase() + v.slice(1)}</Text>
            </Pressable>
          ))}
          {([
            ['all', 'All logins'],
            ['has_login', 'Has login'],
            ['no_login', 'No login'],
          ] as const).map(([v, lbl]) => (
            <Pressable key={v} onPress={() => setLoginFilter(v)} style={[styles.chip, loginFilter === v && styles.chipOn]}>
              <Text style={[styles.chipText, loginFilter === v && styles.chipTextOn]}>{lbl}</Text>
            </Pressable>
          ))}
        </View>

        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading && rows.length === 0 ? <Feedback busy text="Loading distributors…" /> : null}

        {rows.map(d => {
          const rs = d.range_sales;
          const periodAmt = rs?.amount ?? d.mtd_sales;
          const periodOrd = rs?.orders ?? 0;
          const periodUnits = rs?.units ?? 0;
          const periodDeliv = rs?.delivered_amount ?? 0;
          const periodPend = rs?.pending_amount ?? Math.max(0, periodAmt - periodDeliv);
          return (
            <Card key={d.id}>
              <View style={styles.headRow}>
                <View style={styles.fill}>
                  <Text style={styles.name}>{d.display_name}{!d.active ? ' (Inactive)' : ''}</Text>
                  <Text style={styles.meta}>
                    {[d.name !== d.display_name ? d.name : '', d.phone, d.territory].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.amount}>{money.format(periodAmt)}</Text>
                  <Text style={styles.meta}>{periodOrd} ord · {periodUnits} bx</Text>
                </View>
              </View>
              <Text style={styles.meta}>
                Delivered: {money.format(periodDeliv)} ({rs?.delivered_units ?? 0} bx) · Pending: {money.format(periodPend)}
              </Text>
              <Text style={styles.meta}>
                Shops: {d.shop_count} · Open ord: {d.open_orders} · Low stock: {d.low_stock_skus} · Stock req: {d.pending_stock_orders}
                {(d.custom_rates_count ?? 0) > 0 ? ` · ${d.custom_rates_count} custom rates` : ''}
              </Text>
              <Text style={styles.meta}>
                Login: {d.user_id ? (d.login_active ? (d.starter_password ? 'Active (starter pw)' : 'Active') : 'Disabled') : 'Not provisioned'}
              </Text>
              {d.areas.length > 0 ? (
                <Text style={styles.meta}>Areas: {d.areas.map(a => a.name).join(', ')}</Text>
              ) : null}
              {d.salesmen.length > 0 ? (
                <Text style={styles.meta}>Salesmen: {d.salesmen.map(s => s.name).join(', ')}</Text>
              ) : null}

              <View style={styles.miniWrap}>
                {onOpenOrders ? (
                  <Pressable
                    onPress={() => onOpenOrders({ distributorId: d.id, from: fromDay, to: toDay })}
                    style={[styles.miniBtn, { backgroundColor: colour.brand, borderColor: colour.brand }]}
                  >
                    <Text style={[styles.miniBtnText, { color: colour.white }]}>View orders →</Text>
                  </Pressable>
                ) : null}
                {onOpenDistributorStock ? (
                  <Pressable onPress={() => onOpenDistributorStock(d.id)} style={styles.miniBtn}>
                    <Text style={styles.miniBtnText}>Stock &amp; Rates</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => setEditing(d)} style={styles.miniBtn}><Text style={styles.miniBtnText}>Edit</Text></Pressable>
                <Pressable onPress={() => setAreasTarget(d)} style={styles.miniBtn}><Text style={styles.miniBtnText}>Areas</Text></Pressable>
                <Pressable onPress={() => setSalesmenTarget(d)} style={styles.miniBtn}><Text style={styles.miniBtnText}>Salesmen</Text></Pressable>
                {!d.user_id ? (
                  <Pressable onPress={() => setLoginTarget(d)} style={styles.miniBtn}><Text style={styles.miniBtnText}>Create login</Text></Pressable>
                ) : null}
                <Pressable onPress={() => setToggleTarget(d)} style={styles.miniBtn}>
                  <Text style={styles.miniBtnText}>{d.active ? 'Deactivate' : 'Reactivate'}</Text>
                </Pressable>
              </View>
            </Card>
          );
        })}
      </ScrollView>

      {addOpen ? (
        <AddDistributorModal
          onClose={() => setAddOpen(false)}
          onSaved={msg => { setAddOpen(false); setBanner(msg); void load(true); }}
        />
      ) : null}

      {editing ? (
        <EditDistributorModal
          distributor={editing}
          onClose={() => setEditing(null)}
          onSaved={msg => { setEditing(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      {areasTarget && geo ? (
        <DistributorAreasModal
          distributor={areasTarget}
          cities={geo.cities}
          onClose={() => setAreasTarget(null)}
          onSaved={msg => { setAreasTarget(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      {salesmenTarget ? (
        <DistributorSalesmenModal
          distributor={salesmenTarget}
          employees={employees}
          onClose={() => setSalesmenTarget(null)}
          onSaved={msg => { setSalesmenTarget(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      {loginTarget ? (
        <ProvisionLoginModal
          distributor={loginTarget}
          onClose={() => setLoginTarget(null)}
          onSaved={msg => { setLoginTarget(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      <ConfirmSheet
        visible={Boolean(toggleTarget)}
        title={toggleTarget?.active ? `Deactivate ${toggleTarget.display_name}?` : `Reactivate ${toggleTarget?.display_name}?`}
        confirmLabel={toggleTarget?.active ? 'Deactivate' : 'Reactivate'}
        destructive={Boolean(toggleTarget?.active)}
        reasonLabel="Reason (optional)"
        busy={toggleBusy}
        onCancel={() => setToggleTarget(null)}
        onConfirm={r => void confirmToggle(r)}
      />
    </View>
  );
}

function AddDistributorModal({ onClose, onSaved }: { onClose: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState('');
  const [business, setBusiness] = useState('');
  const [phone, setPhone] = useState('');
  const [territory, setTerritory] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  async function save() {
    if (busy) return;
    const check = validateIndianPhone(phone, true);
    if (!name.trim()) { setErr('Enter contact name.'); return; }
    if (!check.ok) { setErr(check.error); return; }
    if (password.length < 6) { setErr('Password must be at least 6 characters.'); return; }
    setBusy(true);
    setErr('');
    try {
      await registerDistributor({
        requestId: randomUUID(),
        name: name.trim(),
        business: business.trim() || null,
        phone: check.digits,
        address: address.trim() || null,
        territory: territory.trim() || null,
        email: loginFromPhoneOrEmail(check.digits),
        password,
      });
      onSaved(`Added distributor ${business.trim() || name.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not add distributor.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add distributor</Text>
            <TextInput onChangeText={setBusiness} placeholder="Business / firm name" placeholderTextColor={colour.muted} style={styles.input} value={business} />
            <TextInput onChangeText={setName} placeholder="Owner / contact name *" placeholderTextColor={colour.muted} style={styles.input} value={name} />
            <TextInput keyboardType="phone-pad" onChangeText={setPhone} placeholder="10-digit mobile number *" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
            <TextInput onChangeText={setTerritory} placeholder="Territory / city" placeholderTextColor={colour.muted} style={styles.input} value={territory} />
            <TextInput onChangeText={setAddress} placeholder="Address" placeholderTextColor={colour.muted} style={styles.input} value={address} />
            <TextInput autoCapitalize="none" onChangeText={setPassword} placeholder="Initial password (min 6 chars) *" placeholderTextColor={colour.muted} style={styles.input} value={password} />
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy} label={busy ? 'Saving…' : 'Create'} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function EditDistributorModal({
  distributor, onClose, onSaved,
}: {
  distributor: AdminDistributorRow;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [name, setName] = useState(distributor.name);
  const [business, setBusiness] = useState(distributor.business_name ?? '');
  const [phone, setPhone] = useState(distributor.phone ?? '');
  const [territory, setTerritory] = useState(distributor.territory ?? '');
  const [address, setAddress] = useState(distributor.address ?? '');
  const [creditDays, setCreditDays] = useState(distributor.credit_days != null ? String(distributor.credit_days) : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setErr('');
    try {
      await adminUpdateDistributor({
        id: distributor.id,
        name,
        business: business.trim() || null,
        phone: phone.trim() || null,
        address: address.trim() || null,
        territory: territory.trim() || null,
        creditDays: creditDays.trim() ? Math.max(0, Math.round(Number(creditDays) || 0)) : null,
        reason: reason.trim() || null,
      });
      onSaved(`Updated ${business.trim() || name.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not update distributor.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit distributor</Text>
            <TextInput onChangeText={setBusiness} placeholder="Business name" placeholderTextColor={colour.muted} style={styles.input} value={business} />
            <TextInput onChangeText={setName} placeholder="Contact name *" placeholderTextColor={colour.muted} style={styles.input} value={name} />
            <TextInput keyboardType="phone-pad" onChangeText={setPhone} placeholder="Phone" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
            <TextInput onChangeText={setTerritory} placeholder="Territory" placeholderTextColor={colour.muted} style={styles.input} value={territory} />
            <TextInput onChangeText={setAddress} placeholder="Address" placeholderTextColor={colour.muted} style={styles.input} value={address} />
            <TextInput keyboardType="number-pad" onChangeText={setCreditDays} placeholder="Credit days (optional)" placeholderTextColor={colour.muted} style={styles.input} value={creditDays} />
            <TextInput onChangeText={setReason} placeholder="Audit reason (optional)" placeholderTextColor={colour.muted} style={styles.input} value={reason} />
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

function DistributorAreasModal({
  distributor, cities, onClose, onSaved,
}: {
  distributor: AdminDistributorRow;
  cities: { id: string; name: string }[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [cityId, setCityId] = useState(distributor.areas[0]?.city_id ?? cities[0]?.id ?? '');
  const [areasText, setAreasText] = useState(() =>
    distributor.areas.filter(a => !cityId || a.city_id === cityId).map(a => a.name).join(', '),
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setAreasText(distributor.areas.filter(a => a.city_id === cityId).map(a => a.name).join(', '));
  }, [cityId, distributor.areas]);

  async function save() {
    if (!cityId || busy) return;
    const list = areasText.split(',').map(s => s.trim()).filter(Boolean);
    setBusy(true);
    setErr('');
    try {
      const res = await adminSetDistributorAreas(distributor.id, cityId, list);
      onSaved(`Areas updated (+${res.added}, -${res.removed}).`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not save areas.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Areas for {distributor.display_name}</Text>
          <Dropdown label="City" onChange={setCityId} options={cities.map(c => ({ value: c.id, label: c.name }))} value={cityId} />
          <Text style={styles.meta}>Enter comma-separated area names in this city:</Text>
          <TextInput
            multiline
            onChangeText={setAreasText}
            placeholder="e.g. Navrangpura, Satellite, Bopal"
            placeholderTextColor={colour.muted}
            style={[styles.input, { minHeight: 80, textAlignVertical: 'top', paddingVertical: 10 }]}
            value={areasText}
          />
          {err ? <Feedback error text={err} /> : null}
          <View style={styles.modalBtns}>
            <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
            <View style={styles.fill}><Button disabled={busy} label={busy ? 'Saving…' : 'Save areas'} onPress={() => void save()} /></View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function DistributorSalesmenModal({
  distributor, employees, onClose, onSaved,
}: {
  distributor: AdminDistributorRow;
  employees: AdminEmployeeRow[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [ids, setIds] = useState<string[]>(distributor.salesmen.map(s => s.employee_id));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const count = await adminSetDistributorSalesmen(distributor.id, ids);
      onSaved(`Assigned ${count} salesmen to ${distributor.display_name}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not assign salesmen.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Salesmen for {distributor.display_name}</Text>
          <MultiDropdown
            label="Assigned salesmen"
            onChange={setIds}
            options={employees.map(e => ({ value: e.id, label: e.name }))}
            placeholder="Select salesmen"
            values={ids}
          />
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

function ProvisionLoginModal({
  distributor, onClose, onSaved,
}: {
  distributor: AdminDistributorRow;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [phone, setPhone] = useState(distributor.phone ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    if (busy) return;
    const check = validateIndianPhone(phone, true);
    if (!check.ok) { setErr(check.error); return; }
    if (password.length < 6) { setErr('Password must be at least 6 characters.'); return; }
    setBusy(true);
    setErr('');
    try {
      await adminProvisionDistributorLogin(distributor.id, check.digits, password);
      onSaved(`Login created for ${distributor.display_name}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not provision login.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Create login for {distributor.display_name}</Text>
          <TextInput keyboardType="phone-pad" onChangeText={setPhone} placeholder="10-digit mobile number *" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
          <TextInput autoCapitalize="none" onChangeText={setPassword} placeholder="Temporary password (min 6 chars) *" placeholderTextColor={colour.muted} style={styles.input} value={password} />
          {err ? <Feedback error text={err} /> : null}
          <View style={styles.modalBtns}>
            <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
            <View style={styles.fill}><Button disabled={busy} label={busy ? 'Creating…' : 'Create login'} onPress={() => void save()} /></View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: { flex: 1 },
  pad: { padding: 14, gap: 10, paddingBottom: 28 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colour.ink, fontSize: 22, fontWeight: '800' },
  name: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  amount: { color: colour.brand, fontSize: 15, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 12, lineHeight: 17 },
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  addBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: colour.brand },
  addBtnText: { color: colour.white, fontSize: 13, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  miniWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  miniBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  miniBtnText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: colour.paper, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, padding: 16, gap: 10 },
  modalTitle: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  modalBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
});
