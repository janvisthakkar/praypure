import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  addCity, adminDeleteArea, adminFindDuplicateShops, adminListCitiesAndAreas, adminListDistributors,
  adminListShops, adminMergeShops, adminRenameArea, adminSetShopActive, adminUpdateCity,
  adminUpsertAreaMapping, adminUpsertShop,
  type AdminCitiesAndAreas, type AdminDistributorRow, type AdminShopRow, type DuplicateShopGroup,
} from '../adminApi';
import { ConfirmSheet } from '../ConfirmSheet';
import { Dropdown } from '../Dropdown';
import { colour, errorMessage } from '../format';
import { BackButton, Button, Card, Feedback, ListError, useKeyboardHeight } from '../ui';

type ShopsSegment = 'shops' | 'duplicates' | 'geo';

export function AdminShopsScreen({
  onClose,
  initialProvisional = false,
}: {
  onClose: () => void;
  initialProvisional?: boolean;
}) {
  const [segment, setSegment] = useState<ShopsSegment>('shops');

  return (
    <View style={styles.flex}>
      <View style={styles.topBar}>
        <BackButton onPress={onClose} />
        <View style={styles.segBar}>
          {([
            ['shops', 'Shops'],
            ['duplicates', 'Duplicates'],
            ['geo', 'Cities & Areas'],
          ] as [ShopsSegment, string][]).map(([k, lbl]) => (
            <Pressable key={k} onPress={() => setSegment(k)} style={[styles.segBtn, segment === k && styles.segBtnOn]}>
              <Text style={[styles.segText, segment === k && styles.segTextOn]}>{lbl}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {segment === 'shops' ? <ShopsListPane initialProvisional={initialProvisional} /> : null}
      {segment === 'duplicates' ? <DuplicatesPane /> : null}
      {segment === 'geo' ? <CitiesAreasPane /> : null}
    </View>
  );
}

function ShopsListPane({ initialProvisional }: { initialProvisional: boolean }) {
  const [search, setSearch] = useState('');
  const [provisional, setProvisional] = useState<'all' | 'provisional' | 'verified'>(initialProvisional ? 'provisional' : 'all');
  const [active, setActive] = useState<'active' | 'inactive' | 'all'>('active');
  const [shops, setShops] = useState<AdminShopRow[]>([]);
  const [total, setTotal] = useState(0);
  const [distributors, setDistributors] = useState<AdminDistributorRow[]>([]);
  const [geo, setGeo] = useState<AdminCitiesAndAreas | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [editing, setEditing] = useState<null | Partial<AdminShopRow>>(null);
  const [toggleTarget, setToggleTarget] = useState<AdminShopRow | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      adminListDistributors({ active: 'active' }).catch(() => []),
      adminListCitiesAndAreas().catch(() => null),
    ]).then(([d, g]) => { setDistributors(d); setGeo(g); });
  }, []);

  const load = useCallback(async (offset: number, quiet = false) => {
    if (offset === 0 && !quiet) setLoading(true);
    setError('');
    try {
      const res = await adminListShops({
        query: search.trim() || null,
        provisional,
        active,
        limit: 30,
        offset,
      });
      setTotal(res.total_count);
      setShops(cur => (offset === 0 ? res.shops : [...cur, ...res.shops]));
    } catch (e) {
      setError(errorMessage(e, 'Could not load shops.'));
    } finally {
      setLoading(false);
    }
  }, [search, provisional, active]);

  useEffect(() => {
    const t = setTimeout(() => { void load(0); }, 180);
    return () => clearTimeout(t);
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    try { await load(0, true); } finally { setRefreshing(false); }
  }

  async function confirmToggle(reason: string) {
    if (!toggleTarget || toggleBusy) return;
    setToggleBusy(true);
    try {
      await adminSetShopActive(toggleTarget.id, !toggleTarget.active, reason || null);
      setBanner(`${toggleTarget.name || 'Shop'} ${toggleTarget.active ? 'deactivated' : 'reactivated'}.`);
      setToggleTarget(null);
      await load(0, true);
    } catch (e) {
      setError(errorMessage(e, 'Could not update shop.'));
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
        <View style={styles.headRow}>
          <Text style={styles.title}>Shops ({total})</Text>
          <Pressable onPress={() => setEditing({ active: true, provisional: false })} style={styles.addBtn}>
            <Text style={styles.addBtnText}>+ Add shop</Text>
          </Pressable>
        </View>

        <TextInput
          onChangeText={setSearch}
          placeholder="Search shop, owner, phone, area…"
          placeholderTextColor={colour.muted}
          style={styles.input}
          value={search}
        />

        <View style={styles.chips}>
          {(['all', 'provisional', 'verified'] as const).map(v => (
            <Pressable key={v} onPress={() => setProvisional(v)} style={[styles.chip, provisional === v && styles.chipOn]}>
              <Text style={[styles.chipText, provisional === v && styles.chipTextOn]}>{v[0].toUpperCase() + v.slice(1)}</Text>
            </Pressable>
          ))}
          {(['active', 'inactive', 'all'] as const).map(v => (
            <Pressable key={`a-${v}`} onPress={() => setActive(v)} style={[styles.chip, active === v && styles.chipOn]}>
              <Text style={[styles.chipText, active === v && styles.chipTextOn]}>{v[0].toUpperCase() + v.slice(1)}</Text>
            </Pressable>
          ))}
        </View>

        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load(0)} />
        {loading && shops.length === 0 ? <Feedback busy text="Loading shops…" /> : null}

        {shops.map(s => (
          <Card key={s.id}>
            <View style={styles.headRow}>
              <View style={styles.fill}>
                <Text style={styles.name}>{s.name || 'Unnamed shop'}{!s.active ? ' (Inactive)' : ''}</Text>
                {s.owner_name ? <Text style={styles.meta}>Owner: {s.owner_name}</Text> : null}
                <Text style={styles.meta}>
                  {[s.phone, s.area, s.city_name].filter(Boolean).join(' · ')}
                </Text>
              </View>
              {s.provisional ? (
                <View style={styles.provTag}><Text style={styles.provText}>Provisional</Text></View>
              ) : null}
            </View>
            <Text style={styles.meta}>
              Distributor: {s.distributor_name || 'Unassigned'} · Orders: {s.orders_count}
            </Text>
            <View style={styles.miniRow}>
              <Pressable onPress={() => setEditing(s)} style={styles.miniBtn}><Text style={styles.miniBtnText}>Edit</Text></Pressable>
              <Pressable onPress={() => setToggleTarget(s)} style={styles.miniBtn}>
                <Text style={styles.miniBtnText}>{s.active ? 'Deactivate' : 'Reactivate'}</Text>
              </Pressable>
            </View>
          </Card>
        ))}

        {shops.length < total ? (
          <Button label={`Load more (${shops.length}/${total})`} onPress={() => void load(shops.length)} quiet />
        ) : null}
      </ScrollView>

      {editing ? (
        <ShopEditorModal
          initial={editing}
          cities={geo?.cities ?? []}
          distributors={distributors}
          onClose={() => setEditing(null)}
          onSaved={msg => { setEditing(null); setBanner(msg); void load(0, true); }}
        />
      ) : null}

      <ConfirmSheet
        visible={Boolean(toggleTarget)}
        title={toggleTarget?.active ? `Deactivate ${toggleTarget.name}?` : `Reactivate ${toggleTarget?.name}?`}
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

function ShopEditorModal({
  initial, cities, distributors, onClose, onSaved,
}: {
  initial: Partial<AdminShopRow>;
  cities: { id: string; name: string }[];
  distributors: AdminDistributorRow[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [name, setName] = useState(initial.name ?? '');
  const [ownerName, setOwnerName] = useState(initial.owner_name ?? '');
  const [phone, setPhone] = useState(initial.phone ?? '');
  const [cityId, setCityId] = useState(initial.city_id ?? '');
  const [area, setArea] = useState(initial.area ?? '');
  const [address, setAddress] = useState(initial.address ?? '');
  const [distributorId, setDistributorId] = useState(initial.distributor_id ?? '');
  const [provisional, setProvisional] = useState(Boolean(initial.provisional));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kb = useKeyboardHeight();

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setErr('');
    try {
      await adminUpsertShop({
        id: initial.id ?? null,
        name,
        ownerName: ownerName.trim() || null,
        phone: phone.trim() || null,
        cityId: cityId || null,
        area: area.trim() || null,
        address: address.trim() || null,
        distributorId: distributorId || null,
        provisional,
      });
      onSaved(initial.id ? `Updated ${name.trim()}.` : `Added ${name.trim()}.`);
    } catch (e) {
      setErr(errorMessage(e, 'Could not save shop.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={{ paddingBottom: kb + 24 }} keyboardShouldPersistTaps="handled">
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{initial.id ? 'Edit shop' : 'Add shop'}</Text>
            <TextInput onChangeText={setName} placeholder="Shop name *" placeholderTextColor={colour.muted} style={styles.input} value={name} />
            <TextInput onChangeText={setOwnerName} placeholder="Owner / contact name" placeholderTextColor={colour.muted} style={styles.input} value={ownerName} />
            <TextInput keyboardType="phone-pad" onChangeText={setPhone} placeholder="Phone" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
            <Dropdown clearLabel="No city" label="City" onChange={setCityId} options={cities.map(c => ({ value: c.id, label: c.name }))} placeholder="Select city" value={cityId} />
            <TextInput onChangeText={setArea} placeholder="Area / locality" placeholderTextColor={colour.muted} style={styles.input} value={area} />
            <TextInput onChangeText={setAddress} placeholder="Address" placeholderTextColor={colour.muted} style={styles.input} value={address} />
            <Dropdown
              clearLabel="Unassigned"
              label="Distributor"
              onChange={setDistributorId}
              options={distributors.map(d => ({ value: d.id, label: d.display_name }))}
              placeholder="Assign distributor"
              searchable
              value={distributorId}
            />
            <Pressable onPress={() => setProvisional(v => !v)} style={styles.toggleRow}>
              <Text style={styles.name}>Provisional shop (needs verification)</Text>
              <Text style={styles.linkText}>{provisional ? 'Yes' : 'Verified'}</Text>
            </Pressable>
            {err ? <Feedback error text={err} /> : null}
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={onClose} quiet /></View>
              <View style={styles.fill}><Button disabled={busy || !name.trim()} label={busy ? 'Saving…' : 'Save'} onPress={() => void save()} /></View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function DuplicatesPane() {
  const [groups, setGroups] = useState<DuplicateShopGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [merging, setMerging] = useState<{ primaryId: string; duplicateId: string; primaryName: string; dupName: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setGroups(await adminFindDuplicateShops());
    } catch (e) {
      setError(errorMessage(e, 'Could not scan duplicate shops.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function doMerge(reason: string) {
    if (!merging || busy) return;
    setBusy(true);
    try {
      const res = await adminMergeShops(merging.primaryId, merging.duplicateId, {}, reason || 'Duplicate phone merge');
      setBanner(`Merged! Moved ${res.orders_moved} orders & ${res.visits_moved} visits into ${merging.primaryName}.`);
      setMerging(null);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not merge shops.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.pad}>
        <Text style={styles.title}>Duplicate shops</Text>
        <Text style={styles.meta}>Active shops sharing the same phone number. Tap "Keep primary" to merge the duplicate into it.</Text>
        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading ? <Feedback busy text="Scanning for duplicates…" /> : null}
        {!loading && groups.length === 0 ? <Feedback text="No duplicate shops found." /> : null}

        {groups.map(g => (
          <Card key={g.phone} title={`Phone: ${g.phone} (${g.shops.length} shops)`}>
            {g.shops.map((s, idx) => {
              const other = g.shops.find(x => x.id !== s.id);
              return (
                <View key={s.id} style={idx > 0 ? styles.auditRow : undefined}>
                  <Text style={styles.name}>{s.name || 'Unnamed'}{s.provisional ? ' (Provisional)' : ''}</Text>
                  <Text style={styles.meta}>
                    {[s.owner_name, s.area, s.city_name, s.distributor_name].filter(Boolean).join(' · ')}
                  </Text>
                  <Text style={styles.meta}>Orders: {s.orders_count} · Visits: {s.visits_count}</Text>
                  {other ? (
                    <Pressable
                      onPress={() => setMerging({ primaryId: s.id, duplicateId: other.id, primaryName: s.name || 'Shop', dupName: other.name || 'Shop' })}
                      style={[styles.miniBtn, { alignSelf: 'flex-start', marginTop: 4 }]}
                    >
                      <Text style={styles.miniBtnText}>Keep this &amp; merge {other.name || 'duplicate'}</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </Card>
        ))}
      </ScrollView>

      <ConfirmSheet
        visible={Boolean(merging)}
        title="Merge duplicate shop?"
        message={merging ? `All orders and visits from "${merging.dupName}" will move to "${merging.primaryName}", and "${merging.dupName}" will be archived.` : ''}
        confirmLabel="Merge shops"
        destructive
        reasonLabel="Reason (optional)"
        busy={busy}
        onCancel={() => setMerging(null)}
        onConfirm={r => void doMerge(r)}
      />
    </View>
  );
}

function CitiesAreasPane() {
  const [cityId, setCityId] = useState<string | null>(null);
  const [data, setData] = useState<AdminCitiesAndAreas | null>(null);
  const [distributors, setDistributors] = useState<AdminDistributorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [newCityName, setNewCityName] = useState('');
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaDist, setNewAreaDist] = useState('');
  const [renameTarget, setRenameTarget] = useState<{ oldName: string; nextName: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [geo, dists] = await Promise.all([
        adminListCitiesAndAreas(cityId),
        adminListDistributors({ active: 'active' }),
      ]);
      setData(geo);
      setDistributors(dists);
      if (!cityId && geo.selected_city) setCityId(geo.selected_city);
    } catch (e) {
      setError(errorMessage(e, 'Could not load cities and areas.'));
    } finally {
      setLoading(false);
    }
  }, [cityId]);

  useEffect(() => { void load(); }, [load]);

  const activeCityId = cityId || data?.selected_city || '';

  async function createCity() {
    if (!newCityName.trim() || busy) return;
    setBusy(true);
    try {
      const id = await addCity(newCityName.trim());
      setNewCityName('');
      setCityId(id);
      setBanner('City added.');
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not add city.'));
    } finally {
      setBusy(false);
    }
  }

  async function saveArea(name: string, distId: string | null) {
    if (!activeCityId || !name.trim() || busy) return;
    setBusy(true);
    try {
      await adminUpsertAreaMapping(activeCityId, name.trim(), distId || null);
      setNewAreaName('');
      setBanner(`Area "${name.trim()}" saved.`);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not save area.'));
    } finally {
      setBusy(false);
    }
  }

  async function doRename() {
    if (!activeCityId || !renameTarget || !renameTarget.nextName.trim() || busy) return;
    setBusy(true);
    try {
      await adminRenameArea(activeCityId, renameTarget.oldName, renameTarget.nextName.trim());
      setRenameTarget(null);
      setBanner('Area renamed.');
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not rename area.'));
    } finally {
      setBusy(false);
    }
  }

  async function removeArea(name: string) {
    if (!activeCityId || busy) return;
    setBusy(true);
    try {
      await adminDeleteArea(activeCityId, name);
      setBanner(`Removed area "${name}".`);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not delete area.'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCity(c: { id: string; name: string; active: boolean; sort_order: number }) {
    if (busy) return;
    setBusy(true);
    try {
      await adminUpdateCity(c.id, c.name, c.sort_order, !c.active);
      setBanner(`${c.name} ${c.active ? 'deactivated' : 'activated'}.`);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'Could not update city.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.pad}>
        {banner ? <Feedback text={banner} /> : null}
        <ListError error={error} onRetry={() => void load()} />
        {loading && !data ? <Feedback busy text="Loading geography…" /> : null}

        <Card title="Cities">
          <View style={styles.chips}>
            {(data?.cities ?? []).map(c => (
              <Pressable
                key={c.id}
                onLongPress={() => void toggleCity(c)}
                onPress={() => setCityId(c.id)}
                style={[styles.chip, activeCityId === c.id && styles.chipOn, !c.active && { opacity: 0.5 }]}
              >
                <Text style={[styles.chipText, activeCityId === c.id && styles.chipTextOn]}>
                  {c.name} ({c.area_count})
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.headRow}>
            <TextInput
              onChangeText={setNewCityName}
              placeholder="New city name…"
              placeholderTextColor={colour.muted}
              style={[styles.input, styles.fill]}
              value={newCityName}
            />
            <Pressable disabled={busy || !newCityName.trim()} onPress={() => void createCity()} style={styles.addBtn}>
              <Text style={styles.addBtnText}>Add</Text>
            </Pressable>
          </View>
        </Card>

        {activeCityId ? (
          <Card title="Add / map area">
            <TextInput
              onChangeText={setNewAreaName}
              placeholder="Area name *"
              placeholderTextColor={colour.muted}
              style={styles.input}
              value={newAreaName}
            />
            <Dropdown
              clearLabel="No default distributor"
              label="Default distributor"
              onChange={setNewAreaDist}
              options={distributors.map(d => ({ value: d.id, label: d.display_name }))}
              placeholder="Optional distributor"
              searchable
              value={newAreaDist}
            />
            <Button disabled={busy || !newAreaName.trim()} label="Save area mapping" onPress={() => void saveArea(newAreaName, newAreaDist || null)} />
          </Card>
        ) : null}

        {(data?.unmapped_areas ?? []).length > 0 ? (
          <Card title="Unmapped shop areas">
            {data!.unmapped_areas.map(u => (
              <View key={u.name} style={styles.headRow}>
                <Text style={styles.meta}>{u.name} ({u.shop_count} shops)</Text>
                <Pressable onPress={() => void saveArea(u.name, null)} style={styles.miniBtn}>
                  <Text style={styles.miniBtnText}>Add to list</Text>
                </Pressable>
              </View>
            ))}
          </Card>
        ) : null}

        <Card title={`Mapped areas (${data?.areas.length ?? 0})`}>
          {(data?.areas ?? []).map(a => (
            <View key={a.name} style={styles.auditRow}>
              <View style={styles.headRow}>
                <View style={styles.fill}>
                  <Text style={styles.name}>{a.name}</Text>
                  <Text style={styles.meta}>
                    {a.distributor_name || 'No default distributor'} · {a.shop_count} shops
                  </Text>
                </View>
                <View style={styles.miniRow}>
                  <Pressable onPress={() => setRenameTarget({ oldName: a.name, nextName: a.name })} style={styles.miniBtn}>
                    <Text style={styles.miniBtnText}>Rename</Text>
                  </Pressable>
                  <Pressable onPress={() => void removeArea(a.name)} style={styles.miniBtn}>
                    <Text style={styles.miniBtnText}>Remove</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ))}
        </Card>
      </ScrollView>

      <Modal visible={Boolean(renameTarget)} transparent animationType="fade" onRequestClose={() => setRenameTarget(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Rename area</Text>
            <Text style={styles.meta}>From: {renameTarget?.oldName}</Text>
            <TextInput
              onChangeText={v => setRenameTarget(cur => cur ? { ...cur, nextName: v } : null)}
              placeholder="New area name"
              placeholderTextColor={colour.muted}
              style={styles.input}
              value={renameTarget?.nextName ?? ''}
            />
            <View style={styles.modalBtns}>
              <View style={styles.fill}><Button label="Cancel" onPress={() => setRenameTarget(null)} quiet /></View>
              <View style={styles.fill}><Button disabled={busy} label="Rename" onPress={() => void doRename()} /></View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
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
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  addBtn: { paddingHorizontal: 12, minHeight: 40, borderRadius: 10, backgroundColor: colour.brand, alignItems: 'center', justifyContent: 'center' },
  addBtnText: { color: colour.white, fontSize: 13, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  provTag: { backgroundColor: '#FDEBD0', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  provText: { color: '#8C4D00', fontSize: 11, fontWeight: '800' },
  miniRow: { flexDirection: 'row', gap: 6 },
  miniBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  miniBtnText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  linkText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: colour.paper, borderRadius: 16, borderWidth: 1, borderColor: colour.outline, padding: 16, gap: 10 },
  modalTitle: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  modalBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  auditRow: { borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 6, marginTop: 4, gap: 2 },
});
