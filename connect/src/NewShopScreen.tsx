import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { getDistributors, pinShop, registerRetailer, saveShop, setShopCity, type Profile, type Retailer } from './api';
import { Dropdown } from './Dropdown';
import { bookingEnabled, colour, errorMessage, phoneValidationHint, validateIndianPhone } from './format';
import { readPin, type Pin } from './locationPin';
import { useRecords } from './useRecords';
import { useShopFilter } from './useShopFilter';
import { BackButton, Button, Feedback, ListError, useKeyboardHeight } from './ui';

const OTHER_AREA = '__other';

export type NewShopSeed = { name?: string; cityId?: string; area?: string };

export function NewShopScreen({ profile, seed, onClose, onSaved, onOrder }: {
  profile: Profile;
  seed?: NewShopSeed;
  onClose: () => void;
  onSaved: (retailer: Retailer, cityId: string, notice: string) => void;
  onOrder?: (retailer: Retailer) => void;
}) {
  const filter = useShopFilter(profile.user_id, { remember: false, cityId: seed?.cityId, area: seed?.area });
  const [name, setName] = useState(seed?.name ?? '');
  const [phone, setPhone] = useState('');
  const [otherArea, setOtherArea] = useState(false);
  const [newArea, setNewArea] = useState('');
  const [address, setAddress] = useState('');
  const [distributorId, setDistributorId] = useState(profile.distributor_id ?? '');
  const [pin, setPin] = useState<Pin | null>(null);
  const [pinState, setPinState] = useState<'finding' | 'found' | 'missing'>('finding');
  const [skipPin, setSkipPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const requestId = useRef(randomUUID());
  const finding = useRef(false);
  const choose = profile.role === 'admin' || profile.role === 'salesman';
  const loadDistributors = useCallback(() => choose ? getDistributors() : Promise.resolve([]), [choose]);
  const distributors = useRecords(loadDistributors);

  const capture = useCallback(async () => {
    if (finding.current) return;
    finding.current = true;
    setPinState('finding');
    const point = await readPin();
    finding.current = false;
    setPin(point);
    setPinState(point ? 'found' : 'missing');
  }, []);

  useEffect(() => { void capture(); }, [capture]);

  async function save(andOrder: boolean) {
    if (busy) return;
    if (!name.trim()) {
      setMessage('Enter the shop name.');
      return;
    }
    const phoneCheck = validateIndianPhone(phone, false);
    if (!phoneCheck.ok) {
      setMessage(phoneCheck.error);
      return;
    }
    const areaName = (otherArea ? newArea : filter.area).trim();
    const supply = profile.role === 'distributor' ? profile.distributor_id : distributorId;
    setBusy(true);
    setMessage('');
    try {
      const retailer: Retailer = {
        id: '',
        name: name.trim(),
        phone: phoneCheck.normalized,
        address: address.trim() || null,
        area: areaName || null,
        distributor_id: supply || null,
        provisional: profile.role !== 'admin',
      };
      retailer.id = supply
        ? await registerRetailer({
          requestId: requestId.current, distributorId: supply, name: retailer.name || '', phone: retailer.phone,
          area: retailer.area, address: retailer.address, email: null, password: null,
        })
        : await saveShop({
          requestId: requestId.current, name: retailer.name || '', phone: retailer.phone, area: retailer.area,
          address: retailer.address, distributorId: null,
        });
      requestId.current = randomUUID();
      const notices: string[] = [];
      if (filter.cityId) {
        await setShopCity(retailer.id, filter.cityId).catch(() => notices.push('The city could not be saved, so the shop may show under another city.'));
      }
      if (pin && !skipPin) {
        await pinShop(retailer.id, pin).catch(() => notices.push('The shop location could not be saved.'));
      }
      if (andOrder && onOrder) onOrder(retailer);
      else onSaved(retailer, filter.cityId, notices.join(' '));
    } catch (error) {
      const text = errorMessage(error, 'Could not save this shop.');
      setMessage(/save_shop|schema cache|Could not find the function/i.test(text)
        ? 'Saving a shop with no distributor needs the field-day database update. Choose a distributor to save it now, or type the shop while taking an order.'
        : text);
    } finally {
      setBusy(false);
    }
  }

  const areaChoices = [...filter.areaOptions, { value: OTHER_AREA, label: 'Other (type a new area)' }];
  const pinText = skipPin
    ? 'This shop will be saved without a location.'
    : pinState === 'finding'
      ? 'Finding your location…'
      : pin
        ? `Location captured (${pin.latitude.toFixed(5)}, ${pin.longitude.toFixed(5)}). Stand at the shop when you save.`
        : 'Could not read your location. Turn location on and retry, or save without it.';

  const kbHeight = useKeyboardHeight();
  return (
    <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 28 }]} keyboardShouldPersistTaps="handled">
      <BackButton disabled={busy} onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>New shop</Text>
      <Text style={styles.meta}>This only saves the shop. It does not place an order.</Text>
      <TextInput accessibilityLabel="Shop name" autoFocus={!seed?.name} maxLength={160} onChangeText={setName} placeholder="Shop name" placeholderTextColor={colour.muted} style={styles.input} value={name} />
      <TextInput accessibilityLabel="Phone" keyboardType="phone-pad" maxLength={20} onChangeText={setPhone} placeholder="10-digit phone (optional)" placeholderTextColor={colour.muted} style={styles.input} value={phone} />
      {phoneValidationHint(phone) ? <Text style={styles.phoneErr}>{phoneValidationHint(phone)}</Text> : null}
      {filter.cities.length > 0 ? (
        <Dropdown
          label="City"
          onChange={value => { setOtherArea(false); filter.chooseCity(value); }}
          options={filter.cities.map(city => ({ value: city.id, label: city.name }))}
          placeholder="Choose a city"
          value={filter.cityId}
        />
      ) : null}
      <Dropdown
        label="Area"
        clearLabel="No area"
        disabled={!filter.ready}
        hint={filter.error || undefined}
        onChange={value => {
          if (value === OTHER_AREA) { setOtherArea(true); filter.chooseArea(''); } else { setOtherArea(false); filter.chooseArea(value); }
        }}
        options={areaChoices}
        placeholder="Choose an area"
        value={otherArea ? OTHER_AREA : filter.area}
      />
      {otherArea ? (
        <TextInput accessibilityLabel="New area name" maxLength={80} onChangeText={setNewArea} placeholder="New area name" placeholderTextColor={colour.muted} style={styles.input} value={newArea} />
      ) : null}
      <TextInput accessibilityLabel="Address" maxLength={500} multiline onChangeText={setAddress} placeholder="Address (optional)" placeholderTextColor={colour.muted} style={[styles.input, styles.multiline]} value={address} />
      {choose ? (
        <>
          <ListError error={distributors.error} onRetry={() => void distributors.reload()} />
          <Dropdown
            label="Distributor (optional)"
            clearLabel="No distributor yet"
            hint="Leave this empty to save the shop without a distributor."
            onChange={setDistributorId}
            options={distributors.records.map(item => ({ value: item.id, label: item.business_name || item.name }))}
            placeholder="No distributor yet"
            value={distributorId}
          />
        </>
      ) : null}
      <View style={styles.pinBox}>
        <Text style={styles.label}>Shop location</Text>
        <Text style={styles.meta}>{pinText}</Text>
        <View style={styles.pinActions}>
          <Button label={pinState === 'finding' ? 'Finding…' : 'Retry location'} disabled={pinState === 'finding' || busy} onPress={() => { setSkipPin(false); void capture(); }} quiet />
          <Button label={skipPin ? 'Use my location' : 'Save without location'} disabled={busy} onPress={() => setSkipPin(value => !value)} quiet />
        </View>
      </View>
      <Button label={busy ? 'Saving…' : 'Save shop'} disabled={busy} onPress={() => void save(false)} />
      {onOrder && bookingEnabled ? <Button label="Save and take the order" disabled={busy} onPress={() => void save(true)} quiet /> : null}
      <Button label="Cancel" disabled={busy} onPress={onClose} quiet />
      {message ? <Feedback text={message} error /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 10 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  label: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  multiline: { minHeight: 76, paddingTop: 12, textAlignVertical: 'top' },
  pinBox: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 12, gap: 6 },
  pinActions: { gap: 8 },
  phoneErr: { color: colour.error, fontSize: 13, fontWeight: '600' },
});
