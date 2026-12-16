import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { listShopsIn, pinShop, recordShopNote, VISIT_REASONS, type OrderLocation, type Profile, type ShopListItem } from './api';
import { Dropdown } from './Dropdown';
import { AUTO_FIX_TIMEOUT_MS, captureOrderLocation } from './orderLocation';
import { colour, errorMessage, phoneValidationHint, retailerTitle, validateIndianPhone } from './format';
import { useRecords } from './useRecords';
import { useShopFilter } from './useShopFilter';
import { BackButton, Button, Feedback, IconButton, ListError, useKeyboardHeight } from './ui';
import type { NewShopSeed } from './NewShopScreen';

const reasonOptions = VISIT_REASONS.map(reason => ({ value: reason, label: reason }));
const FRESH_FIX_MS = 120_000;

export function VisitScreen({ profile, onClose, onAddShop }: { profile: Profile; onClose: () => void; onAddShop?: (seed: NewShopSeed) => void }) {
  const filter = useShopFilter(profile.user_id);
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [shop, setShop] = useState<ShopListItem | null>(null);
  const [typed, setTyped] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const fix = useRef<OrderLocation | null>(null);
  const pending = useRef<Promise<void> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [requestId, setRequestId] = useState(randomUUID);

  const load = useCallback(
    () => filter.ready ? listShopsIn(submitted, filter.cityId || null, filter.area) : Promise.resolve([] as ShopListItem[]),
    [filter.area, filter.cityId, filter.ready, submitted],
  );
  const shops = useRecords(load);

  const locate = useCallback((timeoutMs: number) => {
    const run = captureOrderLocation(timeoutMs).then(result => {
      if (result.ok) fix.current = result.location;
    }, () => undefined).finally(() => { pending.current = null; });
    pending.current = run;
    return run;
  }, []);

  useEffect(() => { void locate(AUTO_FIX_TIMEOUT_MS); }, [locate]);

  async function locationForNote(): Promise<OrderLocation | null> {
    const fresh = () => (fix.current && Date.now() - Date.parse(fix.current.at) < FRESH_FIX_MS ? fix.current : null);
    if (fresh()) return fresh();
    await (pending.current ?? locate(5_000));
    return fresh() ?? fix.current;
  }

  async function save() {
    const name = shop?.name?.trim() || typed.trim();
    if (!name || (!note.trim() && !reason) || busy) {
      setFailed(true);
      setMessage('Choose or type a shop, then write a note or select a reason.');
      return;
    }
    let normalizedPhone: string | null = shop?.phone?.trim() || null;
    if (!shop) {
      const phoneCheck = validateIndianPhone(phone, false);
      if (!phoneCheck.ok) {
        setFailed(true);
        setMessage(phoneCheck.error);
        return;
      }
      normalizedPhone = phoneCheck.normalized;
    }
    setBusy(true);
    setFailed(false);
    setMessage('');
    try {
      const location = await locationForNote();
      await recordShopNote({
        requestId,
        retailerId: shop?.id ?? null,
        shop: name,
        phone: normalizedPhone,
        note: note.trim(),
        reason: reason || null,
        location,
      });
      const retailerId = shop?.id;
      if (retailerId && location) {
        void pinShop(retailerId, { latitude: location.lat, longitude: location.lng }).catch(() => undefined);
      }
      setFailed(false);
      setMessage('Visit saved. No order was placed.');
      setShop(null);
      setTyped('');
      setPhone('');
      setNote('');
      setReason('');
      fix.current = null;
      void locate(AUTO_FIX_TIMEOUT_MS);
      setRequestId(randomUUID());
    } catch (error) {
      setFailed(true);
      const text = errorMessage(error, 'Could not save this visit.');
      setMessage(/record_shop_visit|schema cache|Could not find the function/i.test(text)
        ? 'Visit notes need the field-day database update before they can be saved.'
        : text);
    } finally {
      setBusy(false);
    }
  }

  const kbHeight = useKeyboardHeight();
  return (
    <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 28 }]} keyboardShouldPersistTaps="handled">
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>Log a visit</Text>
      <Text style={styles.meta}>Use this when the shop does not order today. {profile.role === 'salesman' ? 'It is saved on your name.' : ''}</Text>
      {filter.cities.length > 0 ? (
        <Dropdown
          label="City"
          onChange={value => { filter.chooseCity(value); setShop(null); }}
          options={filter.cities.map(city => ({ value: city.id, label: city.name }))}
          placeholder="Choose a city"
          value={filter.cityId}
        />
      ) : null}
      <Dropdown
        label="Area"
        clearLabel="All areas"
        disabled={!filter.ready}
        hint={filter.error || undefined}
        onChange={value => { filter.chooseArea(value); setShop(null); }}
        options={filter.areaOptions}
        placeholder="All areas"
        value={filter.area}
      />
      <View style={styles.searchRow}>
        <TextInput
          accessibilityLabel="Search shops"
          onChangeText={setQuery}
          onSubmitEditing={() => setSubmitted(query.trim())}
          placeholder="Search shop, area, or phone"
          placeholderTextColor={colour.muted}
          style={[styles.input, styles.searchInput]}
          value={query}
        />
        {onAddShop ? <IconButton icon="＋" label="Add a new shop" onPress={() => onAddShop({ name: query.trim() || undefined, cityId: filter.cityId, area: filter.area })} /> : null}
      </View>
      <Button label="Search" onPress={() => setSubmitted(query.trim())} quiet />
      <ListError error={shops.error} onRetry={() => void shops.reload()} />
      <Dropdown
        clearLabel="Type a shop instead"
        disabled={!filter.ready || shops.loading}
        label="Shop"
        onChange={id => {
          const matched = shops.records.find(item => item.id === id) ?? null;
          setShop(matched);
          if (matched) setTyped('');
        }}
        options={shops.records.map(item => ({ value: item.id, label: retailerTitle(item) }))}
        placeholder={shops.loading ? 'Loading shops…' : 'Choose a shop'}
        value={shop?.id ?? ''}
      />
      {!shop ? (
        <>
          <Text style={styles.section}>Or type the shop</Text>
          <TextInput accessibilityLabel="Shop name" maxLength={160} onChangeText={setTyped} placeholder="Shop name" placeholderTextColor={colour.muted} style={styles.input} value={typed} />
          <TextInput accessibilityLabel="Phone" keyboardType="phone-pad" maxLength={20} onChangeText={setPhone} placeholder="10-digit phone (optional)" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
          {phoneValidationHint(phone) ? <Text style={styles.phoneErr}>{phoneValidationHint(phone)}</Text> : null}
        </>
      ) : null}
      <Text style={styles.section}>Note</Text>
      <TextInput
        accessibilityLabel="Visit note"
        maxLength={280}
        multiline
        onChangeText={setNote}
        placeholder="Write a note, for example items to bring next time"
        placeholderTextColor={colour.muted}
        style={[styles.input, styles.note]}
        value={note}
      />
      <Dropdown
        clearLabel="No reason"
        label="Select reason"
        onChange={setReason}
        options={reasonOptions}
        placeholder="Select reason (optional)"
        value={reason}
      />
      <Text style={styles.meta}>Your location is saved with the note when the phone can find it. The note is saved either way.</Text>
      <Button label={busy ? 'Saving…' : 'Save visit'} disabled={busy} onPress={() => void save()} />
      {message ? <Feedback text={message} error={failed} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 10 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  section: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 14, lineHeight: 20 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1 },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  note: { minHeight: 88, paddingVertical: 10, textAlignVertical: 'top' },
  phoneErr: { color: colour.error, fontSize: 13, fontWeight: '600' },
});
