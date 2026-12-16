import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  adminAttendanceMonth, adminListDistributors, adminListEmployees, adminPayrollAndPayouts,
  adminSalesmanDayTimeline, adminSetAttendance, adminSetEmployeeActive, adminUpdateEmployee,
  adminUpdatePayout, adminVoidPayout,
  type AdminAttendanceMonth, type AdminDistributorRow, type AdminEmployeeRow,
  type AdminPayrollPayoutRow, type AdminPayrollResponse, type SalesmanDayTimeline,
} from '../adminApi';
import { getTeamLocations, recordPayout, registerSalesman, type Payout, type TeamMember } from '../api';
import { CalendarGrid, type DayBadge } from '../CalendarGrid';
import { ConfirmSheet } from '../ConfirmSheet';
import { DatePickerModal } from '../DatePickerModal';
import { Dropdown, MultiDropdown } from '../Dropdown';
import { LocationLink } from '../LocationLink';
import { OrderDateBar } from '../OrderDateBar';
import {
  colour, dateRangeForPreset, errorMessage, formatDay, formatRangeLabel, kolkataDay,
  loginFromPhoneOrEmail, money, monthIso, orderDate, shiftMonthIso, validateIndianPhone,
} from '../format';
import { Button, Card, Feedback, ListError, useKeyboardHeight } from '../ui';
import type { AdminOrdersSeed } from './AdminHomeScreen';

type TeamSegment = 'roster' | 'attendance' | 'locations' | 'payouts';

const WEEKDAYS = [
  { value: '0', label: 'Sunday' },
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
];

export function AdminTeamScreen({ onOpenOrders }: { onOpenOrders?: (seed: AdminOrdersSeed) => void } = {}) {
  const [segment, setSegment] = useState<TeamSegment>('roster');

  return (
    <View style={styles.flex}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.segScroll} contentContainerStyle={styles.segBar}>
        {([
          ['roster', 'Roster'],
          ['attendance', 'Attendance'],
          ['locations', 'Locations'],
          ['payouts', 'Payouts'],
        ] as [TeamSegment, string][]).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setSegment(key)}
            style={[styles.segBtn, segment === key && styles.segBtnOn]}
          >
            <Text style={[styles.segText, segment === key && styles.segTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {segment === 'roster' ? <RosterPane onOpenOrders={onOpenOrders} /> : null}
      {segment === 'attendance' ? <AttendancePane /> : null}
      {segment === 'locations' ? <LocationsPane /> : null}
      {segment === 'payouts' ? <PayoutsPane /> : null}
    </View>
  );
}

function RosterPane({ onOpenOrders }: { onOpenOrders?: (seed: AdminOrdersSeed) => void }) {
  const defaultRange = useMemo(() => dateRangeForPreset('this_month'), []);
  const [fromDay, setFromDay] = useState(defaultRange.from);
  const [toDay, setToDay] = useState(defaultRange.to);
  const [rows, setRows] = useState<AdminEmployeeRow[]>([]);
  const [distributors, setDistributors] = useState<AdminDistributorRow[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<AdminEmployeeRow | null>(null);
  const [toggleTarget, setToggleTarget] = useState<AdminEmployeeRow | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const [emps, dists] = await Promise.all([
        adminListEmployees({ active: showInactive ? 'all' : 'active', query: search.trim() || null, from: fromDay, to: toDay }),
        adminListDistributors({ active: 'active' }),
      ]);
      setRows(emps);
      setDistributors(dists);
    } catch (e) {
      setError(errorMessage(e, 'Could not load salesmen.'));
    } finally {
      setLoading(false);
    }
  }, [showInactive, search, fromDay, toDay]);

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
      await adminSetEmployeeActive(toggleTarget.id, !toggleTarget.active, reason || null);
      setBanner(`${toggleTarget.name} ${toggleTarget.active ? 'deactivated' : 'reactivated'}.`);
      setToggleTarget(null);
      await load(true);
    } catch (e) {
      setError(errorMessage(e, 'Could not update status.'));
    } finally {
      setToggleBusy(false);
    }
  }

  const teamTotals = useMemo(() => {
    return rows.reduce(
      (acc, emp) => {
        const rs = emp.range_sales;
        acc.orders += rs?.orders ?? emp.mtd_orders;
        acc.units += rs?.units ?? 0;
        acc.deliveredUnits += rs?.delivered_units ?? 0;
        acc.amount += rs?.amount ?? emp.mtd_sales;
        acc.delivered += rs?.delivered_amount ?? emp.mtd_delivered;
        acc.pending += rs?.pending_amount ?? Math.max(0, (rs?.amount ?? emp.mtd_sales) - (rs?.delivered_amount ?? emp.mtd_delivered));
        return acc;
      },
      { orders: 0, units: 0, deliveredUnits: 0, amount: 0, delivered: 0, pending: 0 },
    );
  }, [rows]);

  return (
    <View style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
      >
        <View style={styles.headRow}>
          <Text style={styles.title}>Sales team</Text>
          <Pressable onPress={() => setAddOpen(true)} style={styles.addBtn}>
            <Text style={styles.addBtnText}>+ Add salesman</Text>
          </Pressable>
        </View>

        <OrderDateBar
          from={fromDay}
          label="Sales period"
          onChange={(f, t) => { setFromDay(f); setToDay(t); }}
          presets={['today', 'this_week', 'this_month', 'last_month', 'this_year']}
          to={toDay}
        />

        {rows.length > 0 ? (
          <Card
            title={`Team sales · ${formatRangeLabel(fromDay, toDay)}`}
            info="Secondary retail sales for the selected date range (excluding cancelled/declined). Matches Orders & Admin Home totals."
          >
            <View style={styles.headRow}>
              <Text style={styles.amount}>Booked: {money.format(teamTotals.amount)}</Text>
              <Text style={styles.meta}>{teamTotals.orders} orders · {teamTotals.units} bx</Text>
            </View>
            <Text style={styles.meta}>
              Delivered: {money.format(teamTotals.delivered)} ({teamTotals.deliveredUnits} bx) · Pending: {money.format(teamTotals.pending)}
            </Text>
          </Card>
        ) : null}

        <View style={styles.headRow}>
          <TextInput
            onChangeText={setSearch}
            placeholder="Search salesman or phone…"
            placeholderTextColor={colour.muted}
            style={[styles.input, styles.fill]}
            value={search}
          />
          <Pressable onPress={() => setShowInactive(v => !v)} style={[styles.chip, showInactive && styles.chipOn]}>
            <Text style={[styles.chipText, showInactive && styles.chipTextOn]}>{showInactive ? 'All' : 'Active'}</Text>
          </Pressable>
        </View>

        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading && rows.length === 0 ? <Feedback busy text="Loading team…" /> : null}

        {rows.map(emp => {
          const rs = emp.range_sales;
          const periodAmt = rs?.amount ?? emp.mtd_sales;
          const periodOrd = rs?.orders ?? emp.mtd_orders;
          const periodDeliv = rs?.delivered_amount ?? emp.mtd_delivered;
          const periodPend = rs?.pending_amount ?? Math.max(0, periodAmt - periodDeliv);
          const periodUnits = rs?.units ?? 0;
          const periodDelivUnits = rs?.delivered_units ?? 0;
          return (
            <Card key={emp.id}>
              <View style={styles.headRow}>
                <View style={styles.fill}>
                  <Text style={styles.name}>{emp.name}{!emp.active ? ' (Inactive)' : ''}</Text>
                  <Text style={styles.meta}>
                    {[emp.phone, emp.code].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.amount}>{money.format(periodAmt)}</Text>
                  <Text style={styles.meta}>{periodOrd} ord · {periodUnits} bx</Text>
                </View>
              </View>
              <Text style={styles.meta}>
                Delivered: {money.format(periodDeliv)} ({periodDelivUnits} bx) · Pending: {money.format(periodPend)}
              </Text>
              <Text style={styles.meta}>
                MTD Visits: {emp.mtd_visits} · Shops: {emp.mtd_unique_shops} · YTD: {money.format(emp.ytd_sales)}
              </Text>
              <Text style={styles.meta}>
                Salary: {money.format(emp.monthly_salary)} · Allowance: {money.format(emp.daily_allowance)}/day ({emp.allowance_basis})
              </Text>
              {emp.distributors.length > 0 ? (
                <Text style={styles.meta}>Distributors: {emp.distributors.map(d => d.name).join(', ')}</Text>
              ) : null}
              <View style={styles.miniRow}>
                {onOpenOrders ? (
                  <Pressable
                    onPress={() => onOpenOrders({ salesmanId: emp.id, from: fromDay, to: toDay })}
                    style={[styles.miniBtn, styles.miniBtnPrimary]}
                  >
                    <Text style={styles.miniBtnPrimaryText}>View orders →</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => setEditing(emp)} style={styles.miniBtn}>
                  <Text style={styles.miniBtnText}>Edit details</Text>
                </Pressable>
                <Pressable onPress={() => setToggleTarget(emp)} style={styles.miniBtn}>
                  <Text style={styles.miniBtnText}>{emp.active ? 'Deactivate' : 'Reactivate'}</Text>
                </Pressable>
              </View>
            </Card>
          );
        })}
      </ScrollView>

      {addOpen ? (
        <AddSalesmanModal
          distributors={distributors}
          onClose={() => setAddOpen(false)}
          onSaved={msg => { setAddOpen(false); setBanner(msg); void load(true); }}
        />
      ) : null}

      {editing ? (
        <EditEmployeeModal
          employee={editing}
          distributors={distributors}
          onClose={() => setEditing(null)}
          onSaved={msg => { setEditing(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      <ConfirmSheet
        visible={Boolean(toggleTarget)}
        title={toggleTarget?.active ? `Deactivate ${toggleTarget.name}?` : `Reactivate ${toggleTarget?.name}?`}
        message={toggleTarget?.active ? 'This disables their login and hides them from active lists.' : 'This restores their login and active status.'}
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

function AddSalesmanModal({
  distributors, onClose, onSaved,
}: {
  distributors: AdminDistributorRow[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [distributorId, setDistributorId] = useState(distributors[0]?.id ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  async function save() {
    if (busy) return;
    const check = validateIndianPhone(phone, true);
    if (!name.trim()) { setErr('Enter salesman name.'); return; }
    if (!check.ok) { setErr(check.error); return; }
    if (!distributorId) { setErr('Pick a primary distributor.'); return; }
    if (password.length < 6) { setErr('Password must be at least 6 characters.'); return; }
    setBusy(true);
    setErr('');
    try {
      await registerSalesman({
        requestId: randomUUID(),
        name: name.trim(),
        phone: check.digits,
        distributorId,
        email: loginFromPhoneOrEmail(check.digits),
        password,
      });
      onSaved(`Added salesman ${name.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not add salesman.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add salesman</Text>
            <TextInput onChangeText={setName} placeholder="Full name *" placeholderTextColor={colour.muted} style={styles.input} value={name} />
            <TextInput keyboardType="phone-pad" onChangeText={setPhone} placeholder="10-digit mobile number *" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
            <Dropdown
              label="Primary distributor *"
              onChange={setDistributorId}
              options={distributors.map(d => ({ value: d.id, label: d.display_name }))}
              searchable
              value={distributorId}
            />
            <TextInput autoCapitalize="none" onChangeText={setPassword} placeholder="Initial password (min 6 chars) *" placeholderTextColor={colour.muted} style={styles.input} value={password} />
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy} label={busy ? 'Adding…' : 'Create salesman'} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function EditEmployeeModal({
  employee, distributors, onClose, onSaved,
}: {
  employee: AdminEmployeeRow;
  distributors: AdminDistributorRow[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [name, setName] = useState(employee.name);
  const [phone, setPhone] = useState(employee.phone ?? '');
  const [salary, setSalary] = useState(String(employee.monthly_salary ?? 0));
  const [allowance, setAllowance] = useState(String(employee.daily_allowance ?? 0));
  const [basis, setBasis] = useState<'attendance' | 'market'>(employee.allowance_basis === 'market' ? 'market' : 'attendance');
  const [target, setTarget] = useState(String(employee.monthly_target ?? 0));
  const [workStart, setWorkStart] = useState(employee.work_start || '09:00');
  const [workEnd, setWorkEnd] = useState(employee.work_end || '19:00');
  const [weeklyOff, setWeeklyOff] = useState(String(employee.weekly_holiday ?? 0));
  const [deductUnpaid, setDeductUnpaid] = useState(employee.unpaid_leave_deduct);
  const [distIds, setDistIds] = useState<string[]>(employee.distributors.map(d => d.distributor_id));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setErr('');
    try {
      await adminUpdateEmployee({
        id: employee.id,
        name,
        phone: phone.trim() || null,
        monthlySalary: Math.max(0, Number(salary) || 0),
        dailyAllowance: Math.max(0, Number(allowance) || 0),
        allowanceBasis: basis,
        monthlyTarget: Math.max(0, Number(target) || 0),
        workStart: workStart.trim() || '09:00',
        workEnd: workEnd.trim() || '19:00',
        weeklyHoliday: Number(weeklyOff) || 0,
        unpaidLeaveDeduct: deductUnpaid,
        distributorIds: distIds,
        reason: reason.trim() || null,
      });
      onSaved(`Updated ${name.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not update salesman.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit salesman</Text>
            <TextInput onChangeText={setName} placeholder="Name *" placeholderTextColor={colour.muted} style={styles.input} value={name} />
            <TextInput keyboardType="phone-pad" onChangeText={setPhone} placeholder="Mobile number" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
            <View style={styles.modalBtns}>
              <View style={styles.fill}>
                <Text style={styles.fieldLbl}>Monthly salary (₹)</Text>
                <TextInput keyboardType="number-pad" onChangeText={setSalary} style={styles.input} value={salary} />
              </View>
              <View style={styles.fill}>
                <Text style={styles.fieldLbl}>Daily allowance (₹)</Text>
                <TextInput keyboardType="number-pad" onChangeText={setAllowance} style={styles.input} value={allowance} />
              </View>
            </View>
            <Dropdown
              label="Allowance basis"
              onChange={v => setBasis(v as 'attendance' | 'market')}
              options={[
                { value: 'attendance', label: 'Present days (attendance)' },
                { value: 'market', label: 'Market visit days only' },
              ]}
              value={basis}
            />
            <Text style={styles.fieldLbl}>Monthly target (₹)</Text>
            <TextInput keyboardType="number-pad" onChangeText={setTarget} style={styles.input} value={target} />
            <View style={styles.modalBtns}>
              <View style={styles.fill}>
                <Text style={styles.fieldLbl}>Work start (HH:MM)</Text>
                <TextInput onChangeText={setWorkStart} style={styles.input} value={workStart} />
              </View>
              <View style={styles.fill}>
                <Text style={styles.fieldLbl}>Work end (HH:MM)</Text>
                <TextInput onChangeText={setWorkEnd} style={styles.input} value={workEnd} />
              </View>
            </View>
            <Dropdown label="Weekly holiday" onChange={setWeeklyOff} options={WEEKDAYS} value={weeklyOff} />
            <MultiDropdown
              label="Assigned distributors"
              onChange={setDistIds}
              options={distributors.map(d => ({ value: d.id, label: d.display_name }))}
              placeholder="Select distributors"
              values={distIds}
            />
            <Pressable onPress={() => setDeductUnpaid(v => !v)} style={styles.toggleRow}>
              <Text style={styles.name}>Deduct unpaid leave from salary</Text>
              <Text style={styles.linkText}>{deductUnpaid ? 'Yes' : 'No'}</Text>
            </Pressable>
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

function AttendancePane() {
  const today = kolkataDay();
  const [month, setMonth] = useState(() => monthIso(today));
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [data, setData] = useState<AdminAttendanceMonth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Override modal
  const [overrideDay, setOverrideDay] = useState<string | null>(null);
  const [ovStatus, setOvStatus] = useState<'present' | 'paid_leave' | 'unpaid_leave' | 'holiday'>('present');
  const [ovMarket, setOvMarket] = useState(true);
  const [ovReason, setOvReason] = useState('');
  const [ovBusy, setOvBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await adminAttendanceMonth(month, selectedEmpId));
    } catch (e) {
      setError(errorMessage(e, 'Could not load attendance.'));
    } finally {
      setLoading(false);
    }
  }, [month, selectedEmpId]);

  useEffect(() => { void load(); }, [load]);

  const badges = useMemo<Record<string, DayBadge>>(() => {
    const out: Record<string, DayBadge> = {};
    for (const d of data?.days ?? []) {
      if (d.status === 'present') out[d.day] = { background: '#E1F0E4', text: '#1F5E3B', dot: d.market_visit };
      else if (d.status === 'paid_leave') out[d.day] = { background: '#DCECFB', text: '#1565C0' };
      else if (d.status === 'unpaid_leave') out[d.day] = { background: '#FADBD8', text: '#922B21' };
      else out[d.day] = { background: '#FDEBD0', text: '#8C4D00' };
    }
    return out;
  }, [data?.days]);

  async function saveOverride() {
    if (!selectedEmpId || !overrideDay || !ovReason.trim() || ovBusy) return;
    setOvBusy(true);
    try {
      await adminSetAttendance({
        employeeId: selectedEmpId,
        day: overrideDay,
        status: ovStatus,
        marketVisit: ovMarket,
        reason: ovReason.trim(),
      });
      setOverrideDay(null);
      setOvReason('');
      setBanner(`Attendance updated for ${formatDay(overrideDay)}.`);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not override attendance.'));
    } finally {
      setOvBusy(false);
    }
  }

  const selectedMember = data?.team.find(t => t.employee_id === selectedEmpId);

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.pad}>
        <View style={styles.headRow}>
          <Pressable onPress={() => setMonth(m => shiftMonthIso(m, -1))} style={styles.miniBtn}><Text style={styles.miniBtnText}>‹ Prev</Text></Pressable>
          <Text style={styles.title}>{month}</Text>
          <Pressable onPress={() => setMonth(m => shiftMonthIso(m, 1))} style={styles.miniBtn}><Text style={styles.miniBtnText}>Next ›</Text></Pressable>
        </View>

        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading && !data ? <Feedback busy text="Loading attendance…" /> : null}

        {selectedEmpId && selectedMember ? (
          <Card title={`${selectedMember.name} · Calendar`}>
            <Pressable onPress={() => setSelectedEmpId(null)}>
              <Text style={styles.linkText}>← Back to all salesmen</Text>
            </Pressable>
            <CalendarGrid
              badges={badges}
              disableFuture={false}
              month={month}
              onChangeMonth={setMonth}
              onSelectDay={day => {
                const existing = data?.days.find(x => x.day === day);
                setOverrideDay(day);
                setOvStatus((existing?.status as typeof ovStatus) || 'present');
                setOvMarket(existing?.market_visit ?? true);
                setOvReason('');
              }}
              selectedDay={overrideDay || today}
              today={today}
            />
            <Text style={styles.meta}>Tap any date to override attendance (requires audit reason).</Text>
          </Card>
        ) : (
          (data?.team ?? []).map(m => (
            <Pressable key={m.employee_id} onPress={() => setSelectedEmpId(m.employee_id)}>
              <Card>
                <View style={styles.headRow}>
                  <Text style={styles.name}>{m.name}</Text>
                  <Text style={styles.linkText}>Open calendar ›</Text>
                </View>
                <Text style={styles.meta}>
                  Present: {m.present} · Market: {m.market_days} · Paid leave: {m.paid_leave} · Unpaid: {m.unpaid_leave} · Holiday: {m.holiday}
                </Text>
                <Text style={styles.meta}>Today: {m.today_status || 'Not marked'}</Text>
              </Card>
            </Pressable>
          ))
        )}
      </ScrollView>

      <Modal visible={Boolean(overrideDay)} transparent animationType="fade" onRequestClose={() => setOverrideDay(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Override attendance</Text>
            <Text style={styles.meta}>{selectedMember?.name} · {overrideDay ? formatDay(overrideDay) : ''}</Text>
            <Dropdown
              label="Status"
              onChange={v => setOvStatus(v as typeof ovStatus)}
              options={[
                { value: 'present', label: 'Present' },
                { value: 'paid_leave', label: 'Paid leave' },
                { value: 'unpaid_leave', label: 'Unpaid leave' },
                { value: 'holiday', label: 'Holiday' },
              ]}
              value={ovStatus}
            />
            <Pressable onPress={() => setOvMarket(v => !v)} style={styles.toggleRow}>
              <Text style={styles.name}>Count as market visit day</Text>
              <Text style={styles.linkText}>{ovMarket ? 'Yes' : 'No'}</Text>
            </Pressable>
            <TextInput
              onChangeText={setOvReason}
              placeholder="Reason for override (required) *"
              placeholderTextColor={colour.muted}
              style={styles.input}
              value={ovReason}
            />
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={() => setOverrideDay(null)} quiet /></View>
              <View style={styles.fill}><Button disabled={ovBusy || !ovReason.trim()} label={ovBusy ? 'Saving…' : 'Save'} onPress={() => void saveOverride()} /></View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function LocationsPane() {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Timeline modal
  const [timelineEmp, setTimelineEmp] = useState<{ id: string; name: string } | null>(null);
  const [timelineDay, setTimelineDay] = useState(() => kolkataDay());
  const [dateOpen, setDateOpen] = useState(false);
  const [timeline, setTimeline] = useState<SalesmanDayTimeline | null>(null);
  const [tlLoading, setTlLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await getTeamLocations();
      setMembers(list ?? []);
    } catch (e) {
      setError(errorMessage(e, 'Could not load team locations.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!timelineEmp) return;
    setTlLoading(true);
    adminSalesmanDayTimeline(timelineEmp.id, timelineDay)
      .then(setTimeline, e => setError(errorMessage(e, 'Could not load timeline.')))
      .finally(() => setTlLoading(false));
  }, [timelineEmp, timelineDay]);

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.pad}>
        <View style={styles.headRow}>
          <Text style={styles.title}>Live team locations</Text>
          <Pressable onPress={() => void load()} style={styles.miniBtn}><Text style={styles.miniBtnText}>Refresh</Text></Pressable>
        </View>
        <ListError error={error} onRetry={() => void load()} />
        {loading && members.length === 0 ? <Feedback busy text="Loading team locations…" /> : null}
        {!loading && members.length === 0 ? <Feedback text="No salesmen found." /> : null}

        {members.map(m => (
          <Card key={m.employee_id}>
            <View style={styles.headRow}>
              <View style={styles.fill}>
                <Text style={styles.name}>{m.name || 'Salesman'}</Text>
                <Text style={styles.meta}>
                  Attendance: {m.attendance || 'Not marked'} · Pings today: {m.count}
                </Text>
              </View>
              <Pressable onPress={() => { setTimelineEmp({ id: m.employee_id, name: m.name || 'Salesman' }); setTimelineDay(kolkataDay()); }} style={styles.miniBtn}>
                <Text style={styles.miniBtnText}>Timeline</Text>
              </Pressable>
            </View>
            {m.latest ? (
              <LocationLink accuracy={m.latest.accuracy_m} at={m.latest.at} lat={m.latest.lat} lng={m.latest.lng} />
            ) : (
              <Text style={styles.meta}>No GPS location recorded today.</Text>
            )}
          </Card>
        ))}
      </ScrollView>

      <Modal visible={Boolean(timelineEmp)} animationType="slide" onRequestClose={() => setTimelineEmp(null)}>
        <View style={styles.detailRoot}>
          <View style={styles.detailHead}>
            <Text style={styles.detailTitle}>{timelineEmp?.name} · Timeline</Text>
            <Pressable onPress={() => setTimelineEmp(null)} style={styles.closeBtn}><Text style={styles.closeText}>Close</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.pad}>
            <Pressable onPress={() => setDateOpen(true)} style={styles.dateBar}>
              <Text style={styles.name}>{formatDay(timelineDay)}</Text>
              <Text style={styles.linkText}>Change date ▾</Text>
            </Pressable>
            {tlLoading ? <Feedback busy text="Loading day timeline…" /> : null}
            {timeline ? (
              <>
                <Card>
                  <Text style={styles.meta}>
                    Attendance: {timeline.attendance || 'Not marked'} · Work hours: {timeline.work_start}–{timeline.work_end}
                  </Text>
                  <Text style={styles.meta}>
                    Orders: {timeline.orders_count} · Visits: {timeline.visits_count} · GPS pings: {timeline.pings_count}
                  </Text>
                </Card>
                {timeline.events.length === 0 ? <Feedback text="No GPS pings, orders, or visits on this date." /> : null}
                {timeline.events.map((ev, idx) => (
                  <Card key={`${ev.kind}-${ev.at}-${idx}`}>
                    <View style={styles.headRow}>
                      <Text style={styles.name}>{ev.title}</Text>
                      <Text style={styles.meta}>{orderDate.format(new Date(ev.at))}</Text>
                    </View>
                    {ev.detail ? <Text style={styles.meta}>{ev.detail}</Text> : null}
                    {ev.lat != null && ev.lng != null ? (
                      <LocationLink accuracy={ev.accuracy_m} at={ev.at} lat={ev.lat} lng={ev.lng} />
                    ) : null}
                  </Card>
                ))}
              </>
            ) : null}
          </ScrollView>
          <DatePickerModal
            visible={dateOpen}
            title="Pick timeline date"
            value={timelineDay}
            onSelect={setTimelineDay}
            onClose={() => setDateOpen(false)}
          />
        </View>
      </Modal>
    </View>
  );
}

function PayoutsPane() {
  const [month, setMonth] = useState(() => monthIso(kolkataDay()));
  const [data, setData] = useState<AdminPayrollResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [showVoided, setShowVoided] = useState(false);

  // Record / Edit payout modal
  const [payOpen, setPayOpen] = useState(false);
  const [editingPayout, setEditingPayout] = useState<AdminPayrollPayoutRow | null>(null);
  const [empId, setEmpId] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<Payout['category']>('salary');
  const [paidOn, setPaidOn] = useState(() => kolkataDay());
  const [dateOpen, setDateOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Void payout confirm
  const [voidTarget, setVoidTarget] = useState<AdminPayrollPayoutRow | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminPayrollAndPayouts(month);
      setData(res);
      if (res.summaries.length > 0) setEmpId(cur => cur || res.summaries[0].employee_id);
    } catch (e) {
      setError(errorMessage(e, 'Could not load payroll.'));
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { void load(); }, [load]);

  function openNewPayout() {
    setEditingPayout(null);
    setEmpId(data?.summaries[0]?.employee_id ?? '');
    setAmount('');
    setCategory('salary');
    setPaidOn(kolkataDay());
    setNotes('');
    setEditReason('');
    setFormErr('');
    setPayOpen(true);
  }

  function openEditPayout(p: AdminPayrollPayoutRow) {
    setEditingPayout(p);
    setEmpId(p.employee_id);
    setAmount(String(p.amount));
    setCategory(p.category as Payout['category']);
    setPaidOn(p.paid_on ? p.paid_on.slice(0, 10) : kolkataDay());
    setNotes(p.notes ?? '');
    setEditReason('');
    setFormErr('');
    setPayOpen(true);
  }

  async function savePayout() {
    if (!empId || busy) return;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) { setFormErr('Enter a positive amount.'); return; }
    if (amt > 10_000_000) { setFormErr('Amount is too large.'); return; }
    if (paidOn > kolkataDay()) { setFormErr('Payment date cannot be in the future.'); return; }
    setBusy(true);
    setFormErr('');
    try {
      if (editingPayout) {
        await adminUpdatePayout({
          id: editingPayout.id,
          employeeId: empId,
          amount: amt,
          category,
          paidOn,
          notes: notes.trim() || null,
          reason: editReason.trim() || null,
        });
        setBanner('Payout updated and logged.');
      } else {
        await recordPayout({
          requestId: randomUUID(),
          employeeId: empId,
          amount: amt,
          category,
          paidOn,
          notes: notes.trim() || null,
        });
        setBanner('Payout recorded.');
      }
      setPayOpen(false);
      setEditingPayout(null);
      setAmount('');
      setNotes('');
      setEditReason('');
      await load();
    } catch (e) {
      setFormErr(errorMessage(e, editingPayout ? 'Could not update payout.' : 'Could not record payout.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmVoid(reason: string) {
    if (!voidTarget || voidBusy) return;
    setVoidBusy(true);
    try {
      await adminVoidPayout(voidTarget.id, reason.trim() || null);
      setVoidTarget(null);
      setBanner('Payout voided and removed from totals.');
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not void payout.'));
    } finally {
      setVoidBusy(false);
    }
  }

  const selectedSummary = useMemo(
    () => (data?.summaries ?? []).find(s => s.employee_id === empId) ?? null,
    [data?.summaries, empId],
  );
  const voidedList = data?.voided_payouts ?? [];

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.pad}>
        <View style={styles.headRow}>
          <Pressable onPress={() => setMonth(m => shiftMonthIso(m, -1))} style={styles.miniBtn}><Text style={styles.miniBtnText}>‹ Prev</Text></Pressable>
          <Text style={styles.title}>{month}</Text>
          <Pressable onPress={() => setMonth(m => shiftMonthIso(m, 1))} style={styles.miniBtn}><Text style={styles.miniBtnText}>Next ›</Text></Pressable>
        </View>

        <Button label="+ Record payout" onPress={openNewPayout} />
        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading && !data ? <Feedback busy text="Loading payroll…" /> : null}

        {(data?.summaries ?? []).map(s => {
          const basisWord = s.allowance_basis === 'attendance' ? 'present' : 'market';
          const payableDays = s.payable_days ?? (s.allowance_basis === 'attendance' ? s.present_days : s.market_days);
          return (
            <Card key={s.employee_id}>
              <View style={styles.headRow}>
                <Text style={styles.name}>{s.name}</Text>
                <Text style={styles.amount}>Rem: {money.format(s.estimated_remaining)}</Text>
              </View>
              <Text style={styles.meta}>
                Salary: {money.format(s.monthly_salary)} · Unpaid deduct: −{money.format(s.unpaid_deduction)} ({s.unpaid_days}u)
              </Text>
              <Text style={styles.meta}>
                Allowance: {money.format(s.daily_allowance)}/day × {payableDays} {basisWord} {payableDays === 1 ? 'day' : 'days'} = {money.format(s.earned_allowance)} ({s.present_days}p / {s.market_days}m)
              </Text>
              <Text style={styles.meta}>
                Paid so far: {money.format(s.paid_total)}
                {s.allowance_paid != null ? ` (Allowance paid: ${money.format(s.allowance_paid)})` : ''}
              </Text>
            </Card>
          );
        })}

        {data && data.payouts.length > 0 ? (
          <Card title={`Payouts in ${month} (${data.payouts.length})`}>
            {data.payouts.map(p => (
              <View key={p.id} style={styles.auditRow}>
                <View style={styles.headRow}>
                  <View style={styles.fill}>
                    <View style={styles.tagRow}>
                      <Text style={styles.name}>{p.employee_name} · {p.category}</Text>
                      {p.edited_at ? (
                        <View style={styles.editedBadge}>
                          <Text style={styles.editedBadgeText}>Edited</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.meta}>
                      {p.paid_on ? formatDay(p.paid_on) : ''}{p.notes ? ` · ${p.notes}` : ''}
                    </Text>
                    {p.edited_at ? (
                      <Text style={styles.meta}>
                        Edited{p.edited_by_name ? ` by ${p.edited_by_name}` : ''} · {orderDate.format(new Date(p.edited_at))}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.amount}>{money.format(p.amount)}</Text>
                </View>
                <View style={styles.miniRow}>
                  <Pressable onPress={() => openEditPayout(p)} style={styles.miniBtn}>
                    <Text style={styles.miniBtnText}>Edit</Text>
                  </Pressable>
                  <Pressable onPress={() => setVoidTarget(p)} style={[styles.miniBtn, styles.miniBtnDanger]}>
                    <Text style={styles.miniBtnDangerText}>Void</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </Card>
        ) : data && !loading ? (
          <Card title={`Payouts in ${month}`}>
            <Text style={styles.meta}>No active payouts recorded for {month}.</Text>
          </Card>
        ) : null}

        {voidedList.length > 0 ? (
          <Card title={`Voided payouts (${voidedList.length})`} subtitle="Excluded from all totals and salesman pay screens">
            <Pressable onPress={() => setShowVoided(v => !v)} style={styles.miniBtn}>
              <Text style={styles.miniBtnText}>{showVoided ? 'Hide voided payouts ▴' : 'Show voided payouts ▾'}</Text>
            </Pressable>
            {showVoided ? voidedList.map(p => (
              <View key={p.id} style={styles.auditRow}>
                <View style={styles.headRow}>
                  <Text style={[styles.name, styles.voidText]}>{p.employee_name} · {p.category}</Text>
                  <Text style={[styles.amount, styles.voidText]}>{money.format(p.amount)}</Text>
                </View>
                <Text style={styles.meta}>
                  {p.paid_on ? formatDay(p.paid_on) : ''}{p.notes ? ` · ${p.notes}` : ''}
                </Text>
                <Text style={styles.meta}>
                  Voided{p.voided_by_name ? ` by ${p.voided_by_name}` : ''}{p.voided_at ? ` · ${orderDate.format(new Date(p.voided_at))}` : ''}{p.void_reason ? ` · "${p.void_reason}"` : ''}
                </Text>
              </View>
            )) : null}
          </Card>
        ) : null}
      </ScrollView>

      <Modal visible={payOpen} transparent animationType="slide" onRequestClose={() => setPayOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{editingPayout ? 'Edit payout' : 'Record payout'}</Text>
            <Dropdown
              label="Salesman"
              onChange={setEmpId}
              options={(data?.summaries ?? []).map(s => ({ value: s.employee_id, label: s.name }))}
              value={empId}
            />
            {selectedSummary ? (
              <View style={styles.allowanceHint}>
                <Text style={styles.meta}>
                  Salary: {money.format(selectedSummary.monthly_salary)} · Daily allowance: {money.format(selectedSummary.daily_allowance)}/day ({selectedSummary.allowance_basis})
                </Text>
                <Text style={styles.meta}>
                  Earned ({month}): {money.format(selectedSummary.earned_allowance)} ({selectedSummary.payable_days ?? (selectedSummary.allowance_basis === 'attendance' ? selectedSummary.present_days : selectedSummary.market_days)} {selectedSummary.allowance_basis === 'attendance' ? 'present' : 'market'} days) · Paid: {money.format(selectedSummary.paid_total)}
                </Text>
              </View>
            ) : null}
            <Dropdown
              label="Category"
              onChange={v => setCategory(v as Payout['category'])}
              options={[
                { value: 'salary', label: 'Salary' },
                { value: 'allowance', label: 'Allowance' },
                { value: 'advance', label: 'Advance' },
                { value: 'expense', label: 'Expense' },
                { value: 'bonus', label: 'Bonus' },
              ]}
              value={category}
            />
            <TextInput keyboardType="decimal-pad" onChangeText={setAmount} placeholder="Amount (₹) *" placeholderTextColor={colour.muted} style={styles.input} value={amount} />
            <Pressable onPress={() => setDateOpen(true)} style={styles.dateBar}>
              <Text style={styles.meta}>Paid on: {formatDay(paidOn)}</Text>
              <Text style={styles.linkText}>Pick date</Text>
            </Pressable>
            <TextInput onChangeText={setNotes} placeholder="Notes / UPI ref (optional)" placeholderTextColor={colour.muted} style={styles.input} value={notes} />
            {editingPayout ? (
              <TextInput onChangeText={setEditReason} placeholder="Reason for edit (optional, logged in audit)" placeholderTextColor={colour.muted} style={styles.input} value={editReason} />
            ) : null}
            {formErr ? <Feedback error text={formErr} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={() => setPayOpen(false)} quiet /></View>
              <View style={styles.fill}><Button disabled={busy} label={busy ? 'Saving…' : editingPayout ? 'Save changes' : 'Save payout'} onPress={() => void savePayout()} /></View>
            </View>
          </View>
        </View>
      </Modal>

      <DatePickerModal visible={dateOpen} title="Payment date" value={paidOn} onSelect={setPaidOn} onClose={() => setDateOpen(false)} />

      <ConfirmSheet
        visible={Boolean(voidTarget)}
        title={voidTarget ? `Void payout of ${money.format(voidTarget.amount)}?` : 'Void payout?'}
        message={voidTarget ? `This soft-voids ${voidTarget.employee_name}'s ${voidTarget.category} payout and immediately removes it from payroll totals and their pay screen. The change is recorded in the audit log.` : ''}
        confirmLabel="Void payout"
        destructive
        reasonLabel="Reason for voiding (optional)"
        busy={voidBusy}
        onCancel={() => setVoidTarget(null)}
        onConfirm={r => void confirmVoid(r)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: { flex: 1 },
  pad: { padding: 14, gap: 10, paddingBottom: 28 },
  segScroll: { flexGrow: 0, backgroundColor: colour.paper, borderBottomWidth: 1, borderBottomColor: colour.outline },
  segBar: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingVertical: 8 },
  segBtn: { paddingHorizontal: 14, minHeight: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  segBtnOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  segText: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  segTextOn: { color: colour.white },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  name: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  amount: { color: colour.brand, fontSize: 15, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 12, lineHeight: 17 },
  fieldLbl: { color: colour.muted, fontSize: 12, fontWeight: '700', marginBottom: 3 },
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  addBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: colour.brand },
  addBtnText: { color: colour.white, fontSize: 13, fontWeight: '800' },
  chip: { paddingHorizontal: 12, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  miniRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  miniBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  miniBtnText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  miniBtnPrimary: { backgroundColor: colour.brand, borderColor: colour.brand },
  miniBtnPrimaryText: { color: colour.white, fontSize: 12, fontWeight: '800' },
  miniBtnDanger: { borderColor: '#C0392B', backgroundColor: '#FDF2F2' },
  miniBtnDangerText: { color: '#922B21', fontSize: 12, fontWeight: '800' },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  editedBadge: { backgroundColor: '#FDEBD0', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  editedBadgeText: { color: '#8C4D00', fontSize: 10, fontWeight: '800' },
  voidText: { textDecorationLine: 'line-through', color: colour.muted },
  allowanceHint: { backgroundColor: colour.background, borderWidth: 1, borderColor: colour.line, borderRadius: 10, padding: 8, gap: 2 },
  linkText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: colour.paper, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, padding: 16, gap: 10 },
  modalTitle: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  modalBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  detailRoot: { flex: 1, backgroundColor: colour.background },
  detailHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: colour.brand },
  detailTitle: { color: colour.white, fontSize: 18, fontWeight: '800', flex: 1 },
  closeBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.2)' },
  closeText: { color: colour.white, fontSize: 13, fontWeight: '800' },
  dateBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, padding: 12 },
  auditRow: { borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 8, marginTop: 6, gap: 4 },
});
