import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  getAttendance, getBeat, getDistributors, getMyAttendanceMonth, getMyDisplayName, getOrderInbox, getOrders, getShopsByIds, getTodayDistributor,
  markAttendance, recordShopVisit, setTodayDistributor,
  type BeatList, type BeatShop, type Distributor, type InboxOrder, type Order, type Profile,
} from './api';
import { BookingPaused } from './BookingPaused';
import { bookingEnabled, colour, errorMessage, formatDay, greeting, kolkataDay, money, monthIso, orderDate, roleNames } from './format';
import type { OrderCart } from './useCart';
import { Dropdown, type DropdownOption } from './Dropdown';
import { Button, Card, Feedback, IconButton, InfoIcon, StatusBadge } from './ui';
import { OrderActions } from './OrderActions';
import { DiscardButton, confirmDiscardDraft } from './DiscardDraft';
import { LocationLink } from './LocationLink';
import { useShopsWithOrders } from './useShopsWithOrders';
import type { TrackingInfo } from './useTracking';

const recentCount = 3;

const attendanceLabel: Record<string, string> = {
  present: 'Present',
  unpaid_leave: 'Unpaid leave',
  paid_leave: 'Paid leave',
  holiday: 'Holiday',
};

export function HomeScreen({
  profile, cart, onBook, onNewShop, onAddDealer, onOnboard, onReview, onToday, onVisit, onOrderShop, onStock, onDiscard, tracking, onTeam,
}: {
  profile: Profile;
  cart: OrderCart;
  onBook: () => void;
  onNewShop: () => void;
  onAddDealer: () => void;
  onOnboard: () => void;
  onReview: () => void;
  onToday: () => void;
  onVisit: () => void;
  onOrderShop: (shop: BeatShop, sameAsLast: boolean) => void;
  onStock?: () => void;
  onDiscard: () => Promise<void>;
  tracking?: TrackingInfo;
  onTeam?: () => void;
}) {
  const [discardError, setDiscardError] = useState('');
  const salesman = profile.role === 'salesman' && Boolean(profile.employee_id);
  const distributor = profile.role === 'distributor';
  const [orders, setOrders] = useState<Order[]>([]);
  const [shopNames, setShopNames] = useState<Record<string, string>>({});
  const [inbox, setInbox] = useState<InboxOrder[]>([]);
  const [beat, setBeat] = useState<BeatList | null>(null);
  const [beatReady, setBeatReady] = useState(false);
  const [beatError, setBeatError] = useState('');
  const [checkingId, setCheckingId] = useState('');
  const [error, setError] = useState('');
  const [distributors, setDistributors] = useState<Distributor[]>([]);
  const [todayDistributor, setTodayId] = useState('');
  const [todayWhere, setTodayWhere] = useState<'server' | 'phone' | 'none'>('none');
  const [todayError, setTodayError] = useState('');
  const [attendance, setAttendance] = useState('');
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [choice, setChoice] = useState('');
  const [saved, setSaved] = useState('');
  const [name, setName] = useState('');
  const [attendanceError, setAttendanceError] = useState('');
  const [marking, setMarking] = useState(false);
  const [todaySales, setTodaySales] = useState<{
    orders: number;
    pending: number;
    partially_delivered: number;
    delivered: number;
    units: number;
    delivered_units: number;
    net: number;
    delivered_net: number;
  } | null>(null);
  const day = kolkataDay();

  const loadInbox = useCallback(() => {
    if (!distributor) return;
    getOrderInbox().then(setInbox, err => setError(errorMessage(err, 'Could not load orders for you.')));
  }, [distributor]);

  useEffect(() => {
    let live = true;
    if (!distributor) {
      getOrders({ limit: recentCount }).then(next => {
        if (!live) return;
        setOrders(next);
        const ids = next.map(order => order.retailer_id).filter((id): id is string => Boolean(id));
        if (!ids.length) return;
        getShopsByIds(ids).then(shops => {
          if (!live) return;
          const names: Record<string, string> = {};
          for (const shop of shops) if (shop.name?.trim()) names[shop.id] = shop.name.trim();
          setShopNames(names);
        }, () => undefined);
      }, err => {
        if (live) setError(errorMessage(err, 'Could not load recent orders.'));
      });
    }
    return () => { live = false; };
  }, [distributor]);

  useEffect(() => { loadInbox(); }, [loadInbox]);

  useEffect(() => {
    let live = true;
    getMyDisplayName().then(next => { if (live && next) setName(next); }, () => undefined);
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!salesman) return;
    let live = true;
    getDistributors().then(rows => { if (live) setDistributors(rows); }, () => undefined);
    getTodayDistributor(profile.user_id).then(choice => {
      if (!live) return;
      setTodayId(choice.id ?? '');
      setTodayWhere(choice.where);
    }, err => { if (live) setTodayError(errorMessage(err, 'Could not load today’s distributor.')); });
    if (profile.employee_id) {
      setAttendanceLoaded(false);
      getAttendance(profile.employee_id, day).then(row => {
        if (!live) return;
        const status = row?.status ?? '';
        setAttendance(status);
        setChoice(status);
        setAttendanceLoaded(true);
      }, () => {
        if (live) setAttendanceLoaded(true);
      });
    }
    getBeat().then(next => {
      if (!live) return;
      setBeat(next);
      setBeatReady(true);
    }, err => {
      if (live) setBeatError(errorMessage(err, 'Could not load today’s beat.'));
    });
    getMyAttendanceMonth(monthIso(day)).then(summary => {
      if (!live) return;
      setTodaySales({
        orders: summary.today_orders,
        pending: summary.today_pending,
        partially_delivered: summary.today_partially_delivered,
        delivered: summary.today_delivered,
        units: summary.today_units,
        delivered_units: summary.today_delivered_units,
        net: summary.today_sales,
        delivered_net: summary.today_delivered_sales,
      });
    }, () => undefined);
    return () => { live = false; };
  }, [salesman, profile.user_id, profile.employee_id, day]);

  async function chooseDistributor(id: string) {
    setTodayError('');
    try {
      const where = await setTodayDistributor(profile.user_id, id);
      setTodayId(id);
      setTodayWhere(where);
    } catch (err) {
      setTodayError(errorMessage(err, 'Could not save today’s distributor.'));
    }
  }

  function confirmSunday(): Promise<boolean> {
    return new Promise(resolve => {
      Alert.alert(
        'Sunday off',
        'Sunday is the weekly off. Mark present anyway?',
        [
          { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Mark present', onPress: () => resolve(true) },
        ],
      );
    });
  }

  async function mark(status: 'present' | 'unpaid_leave' | 'paid_leave') {
    if (marking) return;
    if (status === 'present' && kolkataWeekday() === 'Sun') {
      const confirmed = await confirmSunday();
      if (!confirmed) return;
    }
    setMarking(true);
    setAttendanceError('');
    setSaved('');
    try {
      const result = await markAttendance(status);
      setAttendance(result);
      setChoice(result);
      setSaved('Saved: ' + (attendanceLabel[result] || result) + '.');
      void tracking?.refresh();
    } catch (err) {
      const text = errorMessage(err, 'Could not mark attendance.');
      setAttendanceError(/mark_attendance|schema cache|Could not find the function/i.test(text)
        ? 'Attendance needs the field-day database update before it can be saved.'
        : text);
    } finally {
      setMarking(false);
    }
  }

  async function checkShop(shop: BeatShop) {
    if (checkingId) return;
    setCheckingId(shop.id);
    setBeatError('');
    try {
      await recordShopVisit({
        requestId: randomUUID(),
        retailerId: shop.id,
        shop: shop.name,
        phone: shop.phone,
        note: 'Checked',
      });
      setBeat(current => current ? {
        due: current.due.filter(item => item.id !== shop.id),
        open: current.open.filter(item => item.id !== shop.id),
      } : current);
    } catch (err) {
      const text = errorMessage(err, 'Could not save the check.');
      setBeatError(/record_shop_visit|schema cache|Could not find the function/i.test(text)
        ? 'A check needs the field-day database update before it can be saved.'
        : text);
    } finally {
      setCheckingId('');
    }
  }

  const pending = inbox.filter(order => order.status === 'pending' || order.status === 'approved' || order.status === 'partially_delivered').length;
  const beatShops = [...(beat?.due ?? []), ...(beat?.open ?? [])];
  const orderedShops = useShopsWithOrders(beatShops.map(shop => shop.id));
  const attendanceOptions: DropdownOption[] = [
    { value: 'present', label: 'Present' },
    { value: 'paid_leave', label: 'Paid leave' },
    { value: 'unpaid_leave', label: 'Unpaid leave' },
    ...(attendance === 'holiday' ? [{ value: 'holiday', label: 'Holiday (set by the office)' }] : []),
  ];
  const canSave = !marking && (choice === 'present' || choice === 'paid_leave' || choice === 'unpaid_leave') && choice !== attendance;
  const canOrder = bookingEnabled && (profile.role === 'admin' || profile.role === 'salesman' || distributor);

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text accessibilityRole="header" style={styles.title}>{name ? `${greeting()}, ${name}` : greeting()}</Text>
      {name ? null : <Text style={styles.meta}>{roleNames[profile.role]}</Text>}
      {tracking?.applies ? <TrackingBanner tracking={tracking} /> : null}
      {distributor ? (
        <Pressable accessibilityRole="button" onPress={onToday} style={styles.hero}>
          <Text style={styles.heroTitle}>Orders for you</Text>
          <Text style={styles.heroBody}>
            {pending ? `${pending} waiting for you to accept` : 'Nothing waiting to accept'}. Phone alerts are not set up. Open this list to accept, decline or deliver orders.
          </Text>
        </Pressable>
      ) : null}
      {bookingEnabled ? null : <BookingPaused />}
      <Card title="Quick actions">
        <View style={styles.tiles}>
          {bookingEnabled ? (
            <Tile icon="🛒" label={cart.count > 0 ? 'Continue order' : 'Take order'} onPress={cart.count > 0 ? onReview : onBook} />
          ) : null}
          {canOrder ? <Tile icon="🏪" label="New shop order" onPress={onNewShop} /> : null}
          {canOrder ? <Tile icon="🤝" label="Add dealer" onPress={onAddDealer} /> : null}
          <Tile icon="📋" label="Today’s orders" onPress={onToday} />
          {distributor && onStock ? <Tile icon="📦" label="Stock" onPress={onStock} /> : null}
        </View>
        {bookingEnabled && cart.count > 0 ? (
          <View style={styles.draft}>
            <Text style={[styles.meta, styles.draftText]}>{cart.count} lines · {cart.units} units saved on this phone</Text>
            <DiscardButton
              onPress={() => confirmDiscardDraft(() => {
                setDiscardError('');
                onDiscard().catch(() => setDiscardError('Could not discard the draft. Try again.'));
              })}
            />
          </View>
        ) : null}
        {bookingEnabled && cart.count > 0 ? <Button label="Choose a different shop" onPress={onBook} quiet /> : null}
        {discardError ? <Feedback text={discardError} error /> : null}
      </Card>
      {salesman ? (
        <>
          <Card
            title="Today’s sales"
            subtitle={formatDay(day)}
            info="Net order value booked by you today after discounts, excluding cancelled and declined orders."
          >
            {todaySales === null ? (
              <Text style={styles.meta}>Loading today’s sales…</Text>
            ) : (
              <View style={styles.salesRow}>
                <View style={styles.salesMain}>
                  <Text style={styles.salesAmount}>{money.format(todaySales.net)}</Text>
                  <Text style={styles.meta}>
                    {todaySales.orders === 0
                      ? 'No active orders booked today yet'
                      : `${todaySales.orders} ${todaySales.orders === 1 ? 'order' : 'orders'} · ${todaySales.pending} pending${todaySales.partially_delivered > 0 ? ` (${todaySales.partially_delivered} partial)` : ''} · ${todaySales.delivered} delivered`}
                  </Text>
                  {todaySales.delivered_units > 0 ? (
                    <Text style={styles.meta}>
                      Delivered: {money.format(todaySales.delivered_net)} ({todaySales.delivered_units}/{todaySales.units} bx)
                    </Text>
                  ) : null}
                </View>
                <Pressable accessibilityRole="button" onPress={onToday} style={styles.salesLink}>
                  <Text style={styles.salesLinkText}>View →</Text>
                </Pressable>
              </View>
            )}
          </Card>
          <Card title="Today’s beat" info="The shops to see today. Tap a shop to take an order. The tick records a visit without an order.">
            {!beatReady && !beatError ? <Feedback text="Loading the beat…" busy /> : null}
            {beatReady && beat === null ? <Text style={styles.meta}>The beat list needs the database update before it can load.</Text> : null}
            {beatReady && beat && beatShops.length === 0 ? <Text style={styles.meta}>No shops on the beat right now.</Text> : null}
            {beatShops.map((shop, index) => (
              <BeatRow key={shop.id} first={index === 0} busy={checkingId === shop.id} onCheck={() => void checkShop(shop)} onOrder={same => onOrderShop(shop, same)} repeat={orderedShops.has(shop.id)} shop={shop} />
            ))}
            {beatError ? <Feedback text={beatError} error /> : null}
            <Button label="Log a visit" onPress={onVisit} quiet />
          </Card>
          <Card title="Distributor for today" info={todayWhere === 'phone' ? 'Used as the default when you book orders today. You can still change it on an order. Saved on this phone until the database update is applied.' : 'Used as the default when you book orders today. You can still change it on an order.'}>
            <Dropdown
              label="Distributor"
              onChange={value => { if (value) void chooseDistributor(value); }}
              options={distributors.map(item => ({ value: item.id, label: item.business_name || item.name }))}
              placeholder="Choose a distributor"
              value={todayDistributor}
            />
            {todayError ? <Feedback text={todayError} error /> : null}
          </Card>
          <Card title="Attendance" subtitle={formatDay(day)}>
            {!attendanceLoaded ? (
              <Text style={styles.meta}>Checking today’s attendance…</Text>
            ) : attendance ? (
              <View style={styles.savedBadge}>
                <Text style={styles.savedBadgeText}>Marked for today: {attendanceLabel[attendance] || attendance}</Text>
              </View>
            ) : (
              <Text style={styles.meta}>Not marked yet for today.</Text>
            )}
            <Dropdown
              disabled={!attendanceLoaded || marking}
              label="Status"
              onChange={value => { setChoice(value); setSaved(''); }}
              options={attendanceOptions}
              placeholder="Select attendance"
              value={choice}
            />
            <Button label={marking ? 'Saving…' : attendance ? 'Update attendance' : 'Save'} disabled={!attendanceLoaded || !canSave} onPress={() => void mark(choice as 'present' | 'unpaid_leave' | 'paid_leave')} />
            {saved ? <Feedback text={saved} /> : null}
            {attendanceError ? <Feedback text={attendanceError} error /> : null}
          </Card>
        </>
      ) : null}
      {distributor ? (
        <Card title="Latest orders" info="These are orders for your distributor account. This is not a phone notification.">
          {error ? <Feedback text={error} error /> : null}
          {inbox.length === 0 && !error ? <Text style={styles.meta}>No orders are visible yet.</Text> : null}
          {inbox.map(order => (
            <View key={order.id} style={styles.card}>
              <View style={styles.statusRow}>
                <Text style={[styles.cardTitle, styles.statusName]}>{order.shop}</Text>
                <StatusBadge status={order.status} />
              </View>
              <Text style={styles.meta}>
                {orderDate.format(new Date(order.created_at))}
                {order.units ? ` · ${order.units} units` : ''}
                {order.salesman ? ` · ${order.salesman}` : ''}
              </Text>
              {order.note ? <Text style={styles.meta}>{order.note}</Text> : null}
              {order.location ? <LocationLink accuracy={order.location.accuracy_m} at={order.location.at} lat={order.location.lat} lng={order.location.lng} /> : null}
              {order.status_note ? <Text style={styles.meta}>Reason: {order.status_note}</Text> : null}
              <OrderActions onChanged={() => loadInbox()} orderId={order.id} role={profile.role} status={order.status} />
            </View>
          ))}
          <Button label="Refresh" onPress={loadInbox} quiet />
        </Card>
      ) : (
        <Card title="Recent orders" subtitle={`Latest ${recentCount} orders`}>
          {error ? <Feedback text={error} error /> : null}
          {orders.length === 0 && !error ? <Text style={styles.meta}>No orders are visible for this account yet.</Text> : null}
          {orders.map((order, index) => (
            <View key={order.id} style={[styles.recent, index > 0 && styles.recentLine]}>
              <Text style={styles.cardTitle}>
                {order.kind === 'replenishment' ? 'Stock order' : (order.retailer_id && shopNames[order.retailer_id]) || 'Shop'}
              </Text>
              <View style={styles.statusRow}>
                <Text style={styles.meta}>{orderDate.format(new Date(order.created_at))}</Text>
                <StatusBadge status={order.status} />
              </View>
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}
function kolkataWeekday() {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(new Date());
}

function TrackingBanner({ tracking }: { tracking: TrackingInfo }) {
  const status = tracking.status;
  if (!status) return null;
  const off = status.state === 'needs_permission' || status.state === 'error';
  const partial = status.state === 'running' && !status.allTheTime;
  if (!off && !partial) return null;
  return (
    <View style={styles.banner}>
      <Text style={styles.bannerTitle}>{off ? 'Location tracking is off' : 'Tracking works best with “Allow all the time”'}</Text>
      <Text style={styles.meta}>
        {off ? status.message : 'Set PrayPure Connect location to “Allow all the time” so tracking keeps working when the app is closed.'}
      </Text>
      <Button label={tracking.busy ? 'Opening…' : off ? 'Fix tracking' : 'Allow all the time'} disabled={tracking.busy} onPress={() => void tracking.fix()} quiet />
    </View>
  );
}

function Tile({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityLabel={label} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}>
      <Text style={styles.tileIcon}>{icon}</Text>
      <Text numberOfLines={2} style={styles.tileLabel}>{label}</Text>
    </Pressable>
  );
}

function BeatRow({ shop, first, busy, onOrder, onCheck, repeat }: {
  shop: BeatShop;
  first: boolean;
  busy: boolean;
  repeat: boolean;
  onOrder: (sameAsLast: boolean) => void;
  onCheck: () => void;
}) {
  const title = shop.name?.trim() || 'Shop';
  const details = [shop.reason, shop.note].filter(Boolean).join(' · ');
  const hasLocation = typeof shop.lat === 'number' && typeof shop.lng === 'number';
  return (
    <View style={[styles.beatRow, !first && styles.recentLine]}>
      <View style={styles.beatTop}>
        <View style={styles.beatText}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.meta}>{[shop.area, shop.phone].filter(Boolean).join(' · ') || ' '}</Text>
        </View>
        {details || hasLocation ? (
          <InfoIcon label={title} text={details || undefined}>
            {hasLocation ? <LocationLink accuracy={shop.accuracy_m} label="Where the note was written" lat={shop.lat as number} lng={shop.lng as number} /> : null}
          </InfoIcon>
        ) : null}
      </View>
      <View style={styles.beatActions}>
        <IconButton icon="🛒" label={`Take an order for ${title}`} onPress={() => onOrder(false)} />
        {repeat ? <IconButton icon="↻" label={`Same order as last time for ${title}`} onPress={() => onOrder(true)} /> : null}
        <IconButton icon={busy ? '…' : '✓'} label={`Mark ${title} as visited without an order`} disabled={busy} onPress={onCheck} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: '#FFF4E5', borderColor: '#F0B25A', borderRadius: 14, borderWidth: 1, padding: 14, gap: 6 },
  bannerTitle: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  statusName: { flexShrink: 1 },
  pad: { padding: 16, gap: 12 },
  title: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 15, lineHeight: 21 },
  hero: { backgroundColor: colour.brand, borderRadius: 14, padding: 16, gap: 6 },
  heroTitle: { color: colour.white, fontSize: 20, fontWeight: '800' },
  heroBody: { color: colour.accent, fontSize: 15, lineHeight: 21 },
  card: { backgroundColor: colour.white, borderColor: colour.line, borderRadius: 10, borderWidth: 1, padding: 12, gap: 4 },
  cardTitle: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '48%', flexGrow: 1, minHeight: 76, backgroundColor: colour.white, borderColor: colour.line, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 8 },
  tilePressed: { backgroundColor: colour.accent },
  tileIcon: { fontSize: 26 },
  tileLabel: { color: colour.ink, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  draft: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  draftText: { flex: 1 },
  beatRow: { gap: 8, paddingVertical: 4 },
  beatTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  beatText: { flex: 1, gap: 2 },
  beatActions: { flexDirection: 'row', gap: 8 },
  recent: { gap: 4, paddingVertical: 4 },
  recentLine: { borderTopColor: colour.line, borderTopWidth: 1, paddingTop: 10 },
  savedBadge: { alignSelf: 'flex-start', backgroundColor: '#dbeed8', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  savedBadgeText: { color: '#1f4d1b', fontSize: 13, fontWeight: '700' },
  salesRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  salesMain: { flex: 1, gap: 2 },
  salesAmount: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  salesLink: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: colour.accent },
  salesLinkText: { color: colour.ink, fontSize: 14, fontWeight: '800' },
});