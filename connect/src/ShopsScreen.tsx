import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { listShopsIn, nearbyShops, type NearbyShop, type Profile, type Retailer, type ShopListItem } from './api';
import { Dropdown } from './Dropdown';
import { bookingEnabled, colour, errorMessage, retailerTitle } from './format';
import { readPin } from './locationPin';
import type { NewShopSeed } from './NewShopScreen';
import { useRecords } from './useRecords';
import { useShopFilter } from './useShopFilter';
import { Button, Feedback, ListError } from './ui';
import { useShopsWithOrders } from './useShopsWithOrders';

export type SavedShop = { retailer: Retailer; cityId: string; notice: string };

export function ShopsScreen({ profile, onOrder, onSameAsLast, onRegister, onAddShop, justSaved, onDismissSaved }: {
  profile: Profile;
  onOrder: (retailer: Retailer) => void;
  onSameAsLast: (retailer: Retailer) => void;
  onRegister?: () => void;
  onAddShop: (seed: NewShopSeed) => void;
  justSaved: SavedShop | null;
  onDismissSaved: () => void;
}) {
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const filter = useShopFilter(profile.user_id);
  const [nearby, setNearby] = useState<NearbyShop[] | null>(null);
  const [nearbyNote, setNearbyNote] = useState('');
  const [nearbyError, setNearbyError] = useState(false);
  const [finding, setFinding] = useState(false);
  const { ready, cityId, area, apply } = filter;
  const loadShops = useCallback(
    () => ready ? listShopsIn(submitted, cityId || null, area) : Promise.resolve([] as ShopListItem[]),
    [area, cityId, ready, submitted],
  );
  const shops = useRecords(loadShops);
  const orderedShops = useShopsWithOrders([...shops.records.map(item => item.id), ...(nearby?.map(item => item.id) ?? [])]);
  const savedId = justSaved?.retailer.id;

  useEffect(() => {
    if (!ready || !justSaved) return;
    apply(justSaved.cityId || cityId, justSaved.retailer.area ?? '');
    setSubmitted('');
    setQuery('');
    // Only react to a newly saved shop, not to later filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, savedId]);

  function changeCity(value: string) {
    filter.chooseCity(value);
    setNearby(null);
  }

  function changeArea(value: string) {
    filter.chooseArea(value);
    setNearby(null);
  }

  function addShop() {
    const typed = (submitted || query).trim();
    const looksLikeName = typed !== '' && !/^[\d\s+()-]+$/.test(typed);
    onAddShop({ name: looksLikeName ? typed : undefined, cityId, area });
  }

  async function findNearby() {
    if (finding) return;
    setFinding(true);
    setNearbyError(false);
    setNearbyNote('Finding shops near you…');
    try {
      const point = await readPin();
      if (!point) {
        setNearby(null);
        setNearbyError(true);
        setNearbyNote('Location is off, so nearby shops stay hidden. Allow location to see shops within 2 km.');
        return;
      }
      const rows = await nearbyShops(point);
      if (rows === null) {
        setNearby(null);
        setNearbyError(true);
        setNearbyNote('Nearby shops need the database update before distances can be saved.');
        return;
      }
      setNearby(rows);
      setNearbyError(false);
      setNearbyNote(rows.length ? `${rows.length} shops within 2 km.` : 'No saved pins within 2 km. A pin is saved when you record a visit or an order.');
    } catch (error) {
      setNearby(null);
      setNearbyError(true);
      setNearbyNote(errorMessage(error, 'Could not load nearby shops.'));
    } finally {
      setFinding(false);
    }
  }

  function distanceLabel(metres: number) {
    if (metres < 1000) return `${Math.max(1, Math.round(metres))} m`;
    return `${(metres / 1000).toFixed(1)} km`;
  }

  const typedName = (submitted || query).trim();

  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>Shops</Text>
        <Pressable
          accessibilityLabel="Add a new shop"
          accessibilityRole="button"
          hitSlop={6}
          onPress={addShop}
          style={({ pressed }) => [styles.plus, pressed && styles.plusPressed]}
        >
          <Text style={styles.plusMark}>＋</Text>
          <Text style={styles.plusText}>New shop</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
        <Text style={styles.meta}>These are retail shops and dealers. Distributors are not listed here.</Text>
        {filter.cities.length > 0 ? (
          <Dropdown
            label="City"
            onChange={changeCity}
            options={filter.cities.map(city => ({ value: city.id, label: city.name }))}
            placeholder="Choose a city"
            value={cityId}
          />
        ) : null}
        <Dropdown
          label="Area"
          clearLabel="All areas"
          disabled={!ready}
          hint={filter.error || undefined}
          onChange={changeArea}
          options={filter.areaOptions}
          placeholder="All areas"
          value={filter.area}
        />
        <TextInput
          accessibilityLabel="Search shops"
          onChangeText={setQuery}
          onSubmitEditing={() => setSubmitted(query.trim())}
          placeholder="Search shop, area, or phone"
          placeholderTextColor={colour.muted}
          style={styles.input}
          value={query}
        />
        <Button label="Search" onPress={() => setSubmitted(query.trim())} quiet />
        {justSaved ? (
          <View style={styles.savedBox}>
            <Text style={styles.name}>{justSaved.retailer.name} is saved.</Text>
            <Text style={styles.meta}>{justSaved.notice || 'No order was placed.'}</Text>
            {bookingEnabled ? <Button label="Start order for this shop" onPress={() => { onDismissSaved(); onOrder(justSaved.retailer); }} /> : null}
            <Button label="Done" onPress={onDismissSaved} quiet />
          </View>
        ) : null}
        <ListError error={shops.error} onRetry={() => void shops.reload()} />
        {shops.loading || !ready ? <Feedback text="Loading shops…" busy /> : null}
        {!shops.loading && ready && shops.records.length === 0 ? (
          <>
            <Feedback text="No shops match. Add a dealer, or start an order and type the shop name." />
            <Button label={typedName && !/^[\d\s+()-]+$/.test(typedName) ? `＋ Add “${typedName}” as a new shop` : '＋ Add a new shop'} onPress={addShop} />
          </>
        ) : null}
        {shops.records.map((item: ShopListItem) => (
          <View key={item.id} style={[styles.card, item.id === savedId && styles.cardSaved]}>
            <Pressable accessibilityRole="button" disabled={!bookingEnabled} onPress={() => onOrder(item)}>
              <Text style={styles.name}>{retailerTitle(item)}</Text>
              <Text style={styles.meta}>
                {[
                  item.phone,
                  item.area,
                  item.distributor_name ? `via ${item.distributor_name}` : 'Not under a distributor yet',
                  item.provisional ? 'From sales history / new' : '',
                  bookingEnabled ? 'Tap to order' : '',
                ].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
            {bookingEnabled && orderedShops.has(item.id) ? <Button label="Same as last time" onPress={() => onSameAsLast(item)} quiet /> : null}
          </View>
        ))}
        <Button label={finding ? 'Finding…' : 'Shops near me'} disabled={finding} onPress={() => void findNearby()} quiet />
        {nearbyNote ? <Feedback text={nearbyNote} error={nearbyError} /> : null}
        {nearby?.map(item => (
          <View key={item.id} style={styles.card}>
            <Pressable accessibilityRole="button" disabled={!bookingEnabled} onPress={() => onOrder(item)}>
              <Text style={styles.name}>{retailerTitle(item)}</Text>
              <Text style={styles.meta}>{[distanceLabel(item.distance_m), item.phone, item.area].filter(Boolean).join(' · ')}</Text>
            </Pressable>
            {bookingEnabled && orderedShops.has(item.id) ? <Button label="Same as last time" onPress={() => onSameAsLast(item)} quiet /> : null}
          </View>
        ))}
        {bookingEnabled && onRegister ? <Button label="Full onboarding form" onPress={onRegister} quiet /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  plus: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 24, backgroundColor: colour.brand, paddingHorizontal: 16 },
  plusPressed: { opacity: 0.8 },
  plusMark: { color: colour.white, fontSize: 22, fontWeight: '800' },
  plusText: { color: colour.white, fontSize: 15, fontWeight: '800' },
  pad: { padding: 16, paddingTop: 8, gap: 10 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  name: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 14, gap: 4 },
  cardSaved: { backgroundColor: colour.accent, borderColor: colour.brand, borderWidth: 2 },
  savedBox: { backgroundColor: colour.accent, borderColor: colour.brand, borderRadius: 14, borderWidth: 1, padding: 14, gap: 8 },
});
