import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  adminCreateAdmin, adminGetTrackingSettings, adminListAccounts, adminListAuditLogs,
  adminResetUserPassword, adminRevokeUserSessions, adminRunPingPurge, adminSetAccountActive,
  adminUpdateTrackingSetting,
  type AdminAccountRow, type AdminAuditLog, type AdminTrackingSettings, type AllowedTrackingKey,
} from '../adminApi';
import { ConfirmSheet } from '../ConfirmSheet';
import { Dropdown } from '../Dropdown';
import { colour, errorMessage, orderDate, roleNames } from '../format';
import { BackButton, Button, Card, Feedback, ListError, useKeyboardHeight } from '../ui';

export type SettingsSegment = 'tracking' | 'accounts' | 'audit';

export function AdminSettingsScreen({
  onClose,
  initialSegment = 'tracking',
}: {
  onClose: () => void;
  initialSegment?: SettingsSegment;
}) {
  const [segment, setSegment] = useState<SettingsSegment>(initialSegment);

  useEffect(() => {
    setSegment(initialSegment);
  }, [initialSegment]);

  return (
    <View style={styles.flex}>
      <View style={styles.topBar}>
        <BackButton onPress={onClose} />
        <View style={styles.segBar}>
          {([
            ['tracking', 'Tracking'],
            ['accounts', 'Accounts'],
            ['audit', 'Audit Log'],
          ] as [SettingsSegment, string][]).map(([k, lbl]) => (
            <Pressable key={k} onPress={() => setSegment(k)} style={[styles.segBtn, segment === k && styles.segBtnOn]}>
              <Text style={[styles.segText, segment === k && styles.segTextOn]}>{lbl}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {segment === 'tracking' ? <TrackingPane /> : null}
      {segment === 'accounts' ? <AccountsPane /> : null}
      {segment === 'audit' ? <AuditLogPane /> : null}
    </View>
  );
}

function TrackingPane() {
  const [cfg, setCfg] = useState<AdminTrackingSettings | null>(null);
  const [intervalMin, setIntervalMin] = useState('');
  const [minDist, setMinDist] = useState('');
  const [heartbeat, setHeartbeat] = useState('');
  const [workStart, setWorkStart] = useState('');
  const [workEnd, setWorkEnd] = useState('');
  const [retention, setRetention] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const s = await adminGetTrackingSettings();
      setCfg(s);
      setIntervalMin(String(s.tracking_interval_minutes));
      setMinDist(String(s.tracking_min_distance_m));
      setHeartbeat(String(s.tracking_heartbeat_minutes));
      setWorkStart(s.tracking_default_work_start);
      setWorkEnd(s.tracking_default_work_end);
      setRetention(String(s.tracking_retention_days));
    } catch (e) {
      setError(errorMessage(e, 'Could not load tracking settings.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function saveKey(key: AllowedTrackingKey, value: unknown, label: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await adminUpdateTrackingSetting(key, value);
      setBanner(`Updated ${label}.`);
      await load();
    } catch (e) {
      setError(errorMessage(e, `Could not update ${label}.`));
    } finally {
      setBusy(false);
    }
  }

  async function saveNumericSettings() {
    if (busy || !cfg) return;
    setBusy(true);
    setError('');
    try {
      const updates: [AllowedTrackingKey, unknown][] = [
        ['tracking_interval_minutes', Math.max(1, Math.round(Number(intervalMin) || cfg.tracking_interval_minutes))],
        ['tracking_min_distance_m', Math.max(10, Math.round(Number(minDist) || cfg.tracking_min_distance_m))],
        ['tracking_heartbeat_minutes', Math.max(5, Math.round(Number(heartbeat) || cfg.tracking_heartbeat_minutes))],
        ['tracking_default_work_start', workStart.trim() || cfg.tracking_default_work_start],
        ['tracking_default_work_end', workEnd.trim() || cfg.tracking_default_work_end],
        ['tracking_retention_days', Math.max(7, Math.round(Number(retention) || cfg.tracking_retention_days))],
      ];
      for (const [k, v] of updates) {
        await adminUpdateTrackingSetting(k, v);
      }
      setBanner('Tracking settings saved.');
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not save tracking settings.'));
    } finally {
      setBusy(false);
    }
  }

  async function purgeNow() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await adminRunPingPurge();
      setBanner(`Purged ${res.deleted} old GPS pings (older than ${res.cutoff_days} days).`);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not purge pings.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text style={styles.title}>GPS &amp; Tracking settings</Text>
      {banner ? <Feedback text={banner} /> : null}
      <ListError error={error} onRetry={() => void load()} />
      {loading && !cfg ? <Feedback busy text="Loading settings…" /> : null}

      {cfg ? (
        <>
          <Card title="Switches">
            <Pressable
              disabled={busy}
              onPress={() => void saveKey('tracking_enabled', !cfg.tracking_enabled, 'Background GPS tracking')}
              style={styles.toggleRow}
            >
              <View style={styles.fill}>
                <Text style={styles.name}>Background GPS tracking</Text>
                <Text style={styles.meta}>Periodic field location pings during work hours</Text>
              </View>
              <Text style={styles.linkText}>{cfg.tracking_enabled ? 'ON' : 'OFF'}</Text>
            </Pressable>
            <Pressable
              disabled={busy}
              onPress={() => void saveKey('gps_checkin_enabled', !cfg.gps_checkin_enabled, 'Order & visit GPS check-in')}
              style={[styles.toggleRow, styles.auditRow]}
            >
              <View style={styles.fill}>
                <Text style={styles.name}>Order &amp; visit GPS capture</Text>
                <Text style={styles.meta}>Attach GPS pin when booking orders or logging shop visits</Text>
              </View>
              <Text style={styles.linkText}>{cfg.gps_checkin_enabled ? 'ON' : 'OFF'}</Text>
            </Pressable>
          </Card>

          <Card title="Parameters">
            <Text style={styles.fieldLbl}>Ping interval (minutes)</Text>
            <TextInput keyboardType="number-pad" onChangeText={setIntervalMin} style={styles.input} value={intervalMin} />
            <Text style={styles.fieldLbl}>Minimum movement distance (meters)</Text>
            <TextInput keyboardType="number-pad" onChangeText={setMinDist} style={styles.input} value={minDist} />
            <Text style={styles.fieldLbl}>Stationary heartbeat (minutes)</Text>
            <TextInput keyboardType="number-pad" onChangeText={setHeartbeat} style={styles.input} value={heartbeat} />
            <View style={styles.modalBtns}>
              <View style={styles.fill}>
                <Text style={styles.fieldLbl}>Default start (HH:MM)</Text>
                <TextInput onChangeText={setWorkStart} style={styles.input} value={workStart} />
              </View>
              <View style={styles.fill}>
                <Text style={styles.fieldLbl}>Default end (HH:MM)</Text>
                <TextInput onChangeText={setWorkEnd} style={styles.input} value={workEnd} />
              </View>
            </View>
            <Text style={styles.fieldLbl}>GPS ping retention (days)</Text>
            <TextInput keyboardType="number-pad" onChangeText={setRetention} style={styles.input} value={retention} />
            <Button disabled={busy} label={busy ? 'Saving…' : 'Save parameters'} onPress={() => void saveNumericSettings()} />
          </Card>

          <Card title="Data retention">
            <Text style={styles.meta}>
              Last ping purge: {cfg.tracking_last_purge ? orderDate.format(new Date(cfg.tracking_last_purge)) : 'Never'}
            </Text>
            <Button disabled={busy} label="Purge expired GPS pings now" onPress={() => void purgeNow()} quiet />
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}

function AccountsPane() {
  const [roleFilter, setRoleFilter] = useState('');
  const [search, setSearch] = useState('');
  const [accounts, setAccounts] = useState<AdminAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<AdminAccountRow | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<AdminAccountRow | null>(null);
  const [toggleTarget, setToggleTarget] = useState<AdminAccountRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      setAccounts(await adminListAccounts(roleFilter || null, search.trim() || null));
    } catch (e) {
      setError(errorMessage(e, 'Could not load accounts.'));
    } finally {
      setLoading(false);
    }
  }, [roleFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 180);
    return () => clearTimeout(t);
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    try { await load(true); } finally { setRefreshing(false); }
  }

  async function doRevoke(reason: string) {
    if (!revokeTarget || busy) return;
    setBusy(true);
    try {
      await adminRevokeUserSessions(revokeTarget.user_id, reason || null);
      setBanner(`Signed out all devices for ${revokeTarget.name}.`);
      setRevokeTarget(null);
      await load(true);
    } catch (e) {
      setError(errorMessage(e, 'Could not revoke sessions.'));
    } finally {
      setBusy(false);
    }
  }

  async function doToggle(reason: string) {
    if (!toggleTarget || busy) return;
    setBusy(true);
    try {
      await adminSetAccountActive(toggleTarget.user_id, !toggleTarget.active, reason || null);
      setBanner(`${toggleTarget.name} ${toggleTarget.active ? 'disabled' : 'enabled'}.`);
      setToggleTarget(null);
      await load(true);
    } catch (e) {
      setError(errorMessage(e, 'Could not update account.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
      >
        <View style={styles.headRow}>
          <Text style={styles.title}>Login accounts</Text>
          <Pressable onPress={() => setCreateOpen(true)} style={styles.addBtn}>
            <Text style={styles.addBtnText}>+ Add admin</Text>
          </Pressable>
        </View>

        <TextInput
          onChangeText={setSearch}
          placeholder="Search name, phone, email…"
          placeholderTextColor={colour.muted}
          style={styles.input}
          value={search}
        />

        <View style={styles.chips}>
          {([
            ['', 'All'],
            ['admin', 'Admin'],
            ['distributor', 'Distributor'],
            ['salesman', 'Salesman'],
            ['retailer', 'Shop'],
          ] as const).map(([v, lbl]) => (
            <Pressable key={v} onPress={() => setRoleFilter(v)} style={[styles.chip, roleFilter === v && styles.chipOn]}>
              <Text style={[styles.chipText, roleFilter === v && styles.chipTextOn]}>{lbl}</Text>
            </Pressable>
          ))}
        </View>

        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading && accounts.length === 0 ? <Feedback busy text="Loading accounts…" /> : null}

        {accounts.map(a => (
          <Card key={a.user_id}>
            <View style={styles.headRow}>
              <View style={styles.fill}>
                <Text style={styles.name}>
                  {a.name}{a.is_self ? ' (You)' : ''}{!a.active ? ' · Disabled' : ''}
                </Text>
                <Text style={styles.meta}>
                  {roleNames[a.role as keyof typeof roleNames] || a.role} · {a.phone || a.login_email || '—'}
                </Text>
              </View>
              {a.must_change_password || a.starter_password ? (
                <View style={styles.warnTag}><Text style={styles.warnText}>Starter PW</Text></View>
              ) : null}
            </View>
            <Text style={styles.meta}>
              Last sign-in: {a.last_sign_in_at ? orderDate.format(new Date(a.last_sign_in_at)) : 'Never'}
            </Text>
            {!a.is_self ? (
              <View style={styles.miniRow}>
                <Pressable onPress={() => setResetTarget(a)} style={styles.miniBtn}><Text style={styles.miniBtnText}>Reset PW</Text></Pressable>
                <Pressable onPress={() => setRevokeTarget(a)} style={styles.miniBtn}><Text style={styles.miniBtnText}>Sign out</Text></Pressable>
                <Pressable onPress={() => setToggleTarget(a)} style={styles.miniBtn}>
                  <Text style={styles.miniBtnText}>{a.active ? 'Disable' : 'Enable'}</Text>
                </Pressable>
              </View>
            ) : null}
          </Card>
        ))}
      </ScrollView>

      {createOpen ? (
        <CreateAdminModal
          onClose={() => setCreateOpen(false)}
          onSaved={msg => { setCreateOpen(false); setBanner(msg); void load(true); }}
        />
      ) : null}

      {resetTarget ? (
        <ResetPasswordModal
          account={resetTarget}
          onClose={() => setResetTarget(null)}
          onSaved={msg => { setResetTarget(null); setBanner(msg); void load(true); }}
        />
      ) : null}

      <ConfirmSheet
        visible={Boolean(revokeTarget)}
        title={`Sign out ${revokeTarget?.name}?`}
        message="Revokes all active sessions so they must sign in again."
        confirmLabel="Revoke sessions"
        destructive
        reasonLabel="Reason (optional)"
        busy={busy}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={r => void doRevoke(r)}
      />

      <ConfirmSheet
        visible={Boolean(toggleTarget)}
        title={toggleTarget?.active ? `Disable ${toggleTarget.name}?` : `Enable ${toggleTarget?.name}?`}
        confirmLabel={toggleTarget?.active ? 'Disable login' : 'Enable login'}
        destructive={Boolean(toggleTarget?.active)}
        reasonLabel="Reason (optional)"
        busy={busy}
        onCancel={() => setToggleTarget(null)}
        onConfirm={r => void doToggle(r)}
      />
    </View>
  );
}

function CreateAdminModal({ onClose, onSaved }: { onClose: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  async function save() {
    if (!name.trim() || !email.includes('@') || password.length < 8 || busy) {
      setErr('Enter name, valid email, and a password of at least 8 characters.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await adminCreateAdmin({ requestId: randomUUID(), name, email, password });
      onSaved(`Admin account created for ${email.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not create admin.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Create admin account</Text>
            <TextInput onChangeText={setName} placeholder="Full name *" placeholderTextColor={colour.muted} style={styles.input} value={name} />
            <TextInput autoCapitalize="none" keyboardType="email-address" onChangeText={setEmail} placeholder="Email address *" placeholderTextColor={colour.muted} style={styles.input} value={email} />
            <TextInput autoCapitalize="none" onChangeText={setPassword} placeholder="Password (min 8 chars) *" placeholderTextColor={colour.muted} style={styles.input} value={password} />
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy} label={busy ? 'Creating…' : 'Create admin'} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function ResetPasswordModal({
  account, onClose, onSaved,
}: {
  account: AdminAccountRow;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [password, setPassword] = useState('');
  const [requireChange, setRequireChange] = useState(true);
  const [revoke, setRevoke] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    if (password.length < 6 || busy) {
      setErr('New password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await adminResetUserPassword({
        userId: account.user_id,
        password,
        requireChange,
        revokeSessions: revoke,
        reason: reason.trim() || null,
      });
      onSaved(`Password reset for ${account.name}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not reset password.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Reset password · {account.name}</Text>
          <TextInput autoCapitalize="none" onChangeText={setPassword} placeholder="New temporary password (min 6 chars) *" placeholderTextColor={colour.muted} style={styles.input} value={password} />
          <Pressable onPress={() => setRequireChange(v => !v)} style={styles.toggleRow}>
            <Text style={styles.name}>Require password change on next login</Text>
            <Text style={styles.linkText}>{requireChange ? 'Yes' : 'No'}</Text>
          </Pressable>
          <Pressable onPress={() => setRevoke(v => !v)} style={styles.toggleRow}>
            <Text style={styles.name}>Sign out existing devices</Text>
            <Text style={styles.linkText}>{revoke ? 'Yes' : 'No'}</Text>
          </Pressable>
          <TextInput onChangeText={setReason} placeholder="Reason (optional)" placeholderTextColor={colour.muted} style={styles.input} value={reason} />
          {err ? <Feedback error text={err} /> : null}
          <View style={styles.modalBtns}>
            <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
            <View style={styles.fill}><Button disabled={busy} label={busy ? 'Resetting…' : 'Reset'} onPress={() => void save()} /></View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function AuditLogPane() {
  const [domain, setDomain] = useState('');
  const [search, setSearch] = useState('');
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminListAuditLogs({
        domain: domain || null,
        query: search.trim() || null,
        limit: 80,
      });
      setLogs(res.logs ?? []);
    } catch (e) {
      setError(errorMessage(e, 'Could not load audit log.'));
    } finally {
      setLoading(false);
    }
  }, [domain, search]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 180);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text style={styles.title}>Admin audit log</Text>
      <TextInput
        onChangeText={setSearch}
        placeholder="Search summary, reason, action…"
        placeholderTextColor={colour.muted}
        style={styles.input}
        value={search}
      />
      <Dropdown
        clearLabel="All domains"
        label="Domain"
        onChange={setDomain}
        options={[
          { value: 'stock', label: 'Company stock' },
          { value: 'distributors', label: 'Distributors' },
          { value: 'shops', label: 'Shops & areas' },
          { value: 'employees', label: 'Employees & attendance' },
          { value: 'catalog', label: 'Catalog & pricing' },
          { value: 'accounts', label: 'Accounts & security' },
          { value: 'settings', label: 'Settings' },
        ]}
        placeholder="All domains"
        value={domain}
      />
      <ListError error={error} onRetry={() => void load()} />
      {loading && logs.length === 0 ? <Feedback busy text="Loading audit logs…" /> : null}
      {!loading && logs.length === 0 ? <Feedback text="No audit entries found." /> : null}

      {logs.map(l => {
        const open = Boolean(expanded[l.id]);
        return (
          <Pressable key={l.id} onPress={() => setExpanded(cur => ({ ...cur, [l.id]: !cur[l.id] }))}>
            <Card>
              <View style={styles.headRow}>
                <Text style={[styles.name, styles.fill]}>{l.summary || `${l.domain}.${l.action}`}</Text>
                <Text style={styles.meta}>{l.domain}</Text>
              </View>
              <Text style={styles.meta}>
                {l.actor_name || 'Admin'} · {orderDate.format(new Date(l.created_at))}
              </Text>
              {l.reason ? <Text style={styles.meta}>Reason: {l.reason}</Text> : null}
              {open ? (
                <View style={styles.jsonBox}>
                  {l.before_state ? <Text style={styles.jsonText}>Before: {JSON.stringify(l.before_state)}</Text> : null}
                  {l.after_state ? <Text style={styles.jsonText}>After: {JSON.stringify(l.after_state)}</Text> : null}
                </View>
              ) : null}
            </Card>
          </Pressable>
        );
      })}
    </ScrollView>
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
  title: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  name: { color: colour.ink, fontSize: 15, fontWeight: '700' },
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
  warnTag: { backgroundColor: '#FDEBD0', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  warnText: { color: '#8C4D00', fontSize: 11, fontWeight: '800' },
  miniRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  miniBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  miniBtnText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  linkText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 4 },
  auditRow: { borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 8, marginTop: 4 },
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: colour.paper, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, padding: 16, gap: 10 },
  modalTitle: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  modalBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  jsonBox: { backgroundColor: colour.white, borderWidth: 1, borderColor: colour.line, borderRadius: 8, padding: 8, gap: 4, marginTop: 4 },
  jsonText: { color: colour.ink, fontSize: 11, fontFamily: 'monospace' },
});
