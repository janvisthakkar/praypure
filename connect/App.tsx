import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { getMyPasswordStatus, getProfile, getSession, signIn, signOut, supabase, type Profile, type Session } from './src/api';
import { AdminHomeScreen } from './src/admin/AdminHomeScreen';
import { AdminLockScreen, clearAdminPin, getAdminPin, useAdminIdleLock } from './src/admin/AdminLockScreen';
import { AdminManageScreen, type ManageRoute } from './src/admin/AdminManageScreen';
import { AdminOrdersScreen } from './src/admin/AdminOrdersScreen';
import { AdminStockScreen, type AdminStockSegment } from './src/admin/AdminStockScreen';
import { AdminTeamScreen } from './src/admin/AdminTeamScreen';
import { AttendanceScreen } from './src/AttendanceScreen';
import { BookingScreen, emptyCustomer } from './src/BookingScreen';
import { ChangePasswordScreen } from './src/ChangePasswordScreen';
import { DistributorHomeScreen } from './src/DistributorHomeScreen';
import { DistributorOrdersScreen } from './src/DistributorOrdersScreen';
import { DistributorProfileScreen } from './src/DistributorProfileScreen';
import { DistributorStockScreen, type StockMode } from './src/DistributorStockScreen';
import { NewShopScreen, type NewShopSeed } from './src/NewShopScreen';
import { bookingEnabled, colour, errorMessage, loginFromPhoneOrEmail, phoneValidationHint, roleNames, validateIndianPhone } from './src/format';
import { HomeScreen } from './src/HomeScreen';
import { OnboardingScreen } from './src/OnboardingScreen';
import { PayScreen } from './src/PayScreen';
import { OrdersScreen } from './src/OrdersScreen';
import { TodayScreen } from './src/TodayScreen';
import { VisitScreen } from './src/VisitScreen';
import { ProductsScreen } from './src/ProductsScreen';
import { ShopsScreen, type SavedShop } from './src/ShopsScreen';
import { useOrderCart } from './src/useCart';
import { useTracking } from './src/useTracking';
import { TrackingConsent } from './src/TrackingConsent';
import { stopTracking } from './src/tracking';
import { Button, Feedback, ListError, useKeyboardHeight } from './src/ui';
import { buildRepeatPlan } from './src/repeatOrder';

type Tab = 'Home' | 'Shops' | 'Orders' | 'Products' | 'More';
type DistTab = 'Home' | 'Orders' | 'Stock' | 'Profile';
type AdminTab = 'Home' | 'Stock' | 'Orders' | 'Team' | 'Manage';

function SignIn({ onSignedIn }: { onSignedIn: (session: Session) => void }) {
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const kbHeight = useKeyboardHeight();
  const scrollRef = useRef<ScrollView>(null);
  const passwordRef = useRef<TextInput>(null);
  const fieldY = useRef({ account: 0, password: 0 });

  const isEmail = account.includes('@');
  const phoneHint = !isEmail ? phoneValidationHint(account) : '';

  function scrollToField(y: number) {
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
    }, 120);
  }

  async function submit() {
    if (busy) return;
    const trimmed = account.trim();
    if (!trimmed || !password) {
      setError('Enter your mobile number or email and password.');
      return;
    }
    if (!trimmed.includes('@')) {
      const check = validateIndianPhone(trimmed, true);
      if (!check.ok) {
        setError(check.error);
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      const next = await signIn(loginFromPhoneOrEmail(trimmed), password);
      setPassword('');
      onSignedIn(next);
    } catch (err) {
      setError(errorMessage(err, 'Could not sign in. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.signIn,
          kbHeight > 0 && { justifyContent: 'flex-start', paddingBottom: kbHeight + 80 },
        ]}
      >
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>Welcome back</Text>
          <Text style={styles.meta}>Salesmen and distributors sign in with their 10-digit mobile number. Admins can sign in with email or mobile number.</Text>
          <View onLayout={e => { fieldY.current.account = e.nativeEvent.layout.y; }} style={styles.fieldGap}>
            <Text style={styles.label}>Mobile number or email</Text>
            <TextInput
              accessibilityLabel="Mobile number or email"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              editable={!busy}
              keyboardType="email-address"
              onChangeText={value => { setAccount(value); if (error) setError(''); }}
              onFocus={() => scrollToField(fieldY.current.account)}
              onSubmitEditing={() => passwordRef.current?.focus()}
              placeholder="10-digit mobile or admin email"
              placeholderTextColor={colour.muted}
              returnKeyType="next"
              style={styles.input}
              value={account}
            />
            {phoneHint ? <Text style={styles.phoneErr}>{phoneHint}</Text> : null}
          </View>
          <View onLayout={e => { fieldY.current.password = e.nativeEvent.layout.y; }} style={styles.fieldGap}>
            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordRow}>
              <TextInput
                ref={passwordRef}
                accessibilityLabel="Password"
                autoCapitalize="none"
                autoComplete="current-password"
                editable={!busy}
                onChangeText={value => { setPassword(value); if (error) setError(''); }}
                onFocus={() => scrollToField(fieldY.current.password)}
                onSubmitEditing={() => void submit()}
                returnKeyType="done"
                secureTextEntry={!showPassword}
                style={[styles.input, styles.passwordInput]}
                value={password}
              />
              <Pressable
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                accessibilityRole="button"
                onPress={() => setShowPassword(value => !value)}
                style={styles.eyeBtn}
              >
                <Text style={styles.eyeText}>{showPassword ? 'Hide' : 'Show'}</Text>
              </Pressable>
            </View>
          </View>
          {error ? <Feedback text={error} error /> : null}
          <Button label={busy ? 'Signing in…' : 'Sign in'} disabled={busy} onPress={() => void submit()} />
          <Text style={styles.helpNote}>Forgot your password? Contact your PrayPure administrator to reset it.</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function MoreCard({ title, subtitle, onPress }: { title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.moreCard, pressed && styles.moreCardPressed]}
    >
      <View style={styles.moreCardBody}>
        <Text style={styles.moreCardTitle}>{title}</Text>
        <Text style={styles.moreCardSub}>{subtitle}</Text>
      </View>
      <Text style={styles.moreCardArrow}>›</Text>
    </Pressable>
  );
}

function More({
  profile, ending, onSignOut, onOpenDayOrders, startOnboarding = false,
}: {
  profile: Profile;
  ending: boolean;
  onSignOut: () => void;
  onOpenDayOrders: (isoDay: string) => void;
  startOnboarding?: boolean;
}) {
  const [page, setPage] = useState<'menu' | 'onboarding' | 'pay' | 'attendance' | 'password'>(
    startOnboarding ? 'onboarding' : 'menu',
  );
  const salesman = profile.role === 'salesman';

  useEffect(() => {
    if (page === 'menu') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPage('menu');
      return true;
    });
    return () => sub.remove();
  }, [page]);

  if (page === 'password') {
    return <ChangePasswordScreen onClose={() => setPage('menu')} />;
  }
  if (page === 'onboarding') {
    return <OnboardingScreen onClose={() => setPage('menu')} profile={profile} />;
  }
  if (page === 'pay' && salesman) {
    return <PayScreen onClose={() => setPage('menu')} />;
  }
  if (page === 'attendance' && salesman) {
    return (
      <AttendanceScreen
        onClose={() => setPage('menu')}
        onOpenDayOrders={isoDay => {
          setPage('menu');
          onOpenDayOrders(isoDay);
        }}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text accessibilityRole="header" style={styles.title}>More</Text>
      <Text style={styles.meta}>{roleNames[profile.role]}</Text>
      {salesman ? (
        <View style={styles.moreStack}>
          <MoreCard
            title="Attendance history"
            subtitle="Monthly calendar, attendance status, and daily net sales"
            onPress={() => setPage('attendance')}
          />
          <MoreCard
            title="My pay & payouts"
            subtitle="Monthly salary, daily allowance, and payout history"
            onPress={() => setPage('pay')}
          />
          <MoreCard
            title="Onboard a shop"
            subtitle="Register a new shop with or without an app login"
            onPress={() => setPage('onboarding')}
          />
          <MoreCard
            title="Change password"
            subtitle="Update your sign-in password"
            onPress={() => setPage('password')}
          />
        </View>
      ) : (
        <View style={styles.moreStack}>
          <MoreCard
            title="Change password"
            subtitle="Update your sign-in password"
            onPress={() => setPage('password')}
          />
        </View>
      )}
      <View style={styles.signOutWrap}>
        <Button label={ending ? 'Signing out…' : 'Sign out'} disabled={ending} onPress={onSignOut} quiet />
      </View>
    </ScrollView>
  );
}

function AdminDashboard({
  profile,
  ending,
  onSignOut,
}: {
  profile: Profile;
  ending: boolean;
  onSignOut: () => void;
}) {
  const [tab, setTab] = useState<AdminTab>('Home');
  const [stockSegment, setStockSegment] = useState<AdminStockSegment>('owned');
  const [stockDistributorId, setStockDistributorId] = useState<string | null>(null);
  const [ordersSeed, setOrdersSeed] = useState<{
    token: number;
    agingOnly?: boolean;
    from?: string;
    to?: string;
    salesmanId?: string;
    distributorId?: string;
  }>({ token: 0 });
  const [manageRoute, setManageRoute] = useState<ManageRoute>(null);
  const [lockState, setLockState] = useState<'checking' | 'setup' | 'locked' | 'unlocked'>('checking');
  const tabs: AdminTab[] = ['Home', 'Stock', 'Orders', 'Team', 'Manage'];

  const openOrdersWithSeed = useCallback((seed?: {
    agingOnly?: boolean;
    from?: string;
    to?: string;
    salesmanId?: string;
    distributorId?: string;
  }) => {
    setOrdersSeed(prev => ({ token: prev.token + 1, ...seed }));
    setTab('Orders');
  }, []);

  useEffect(() => {
    let live = true;
    getAdminPin(profile.user_id).then(pin => {
      if (!live) return;
      setLockState(pin ? 'locked' : 'setup');
    });
    return () => { live = false; };
  }, [profile.user_id]);

  const handleIdleLock = useCallback(() => {
    setLockState(cur => (cur === 'unlocked' ? 'locked' : cur));
  }, []);

  useAdminIdleLock(lockState === 'unlocked', handleIdleLock);

  useEffect(() => {
    if (lockState !== 'unlocked') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab !== 'Home') {
        setTab('Home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [lockState, tab]);

  if (lockState === 'checking') {
    return <Feedback busy text="Checking Admin lock…" />;
  }

  if (lockState === 'setup' || lockState === 'locked') {
    return (
      <AdminLockScreen
        mode={lockState === 'setup' ? 'setup' : 'verify'}
        onSignOut={() => {
          void clearAdminPin(profile.user_id);
          onSignOut();
        }}
        onUnlocked={() => setLockState('unlocked')}
        userId={profile.user_id}
      />
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.flex}>
        {tab === 'Home' ? (
          <AdminHomeScreen
            nav={{
              openStockRequests: () => { setStockSegment('requests'); setTab('Stock'); },
              openCompanyStock: () => { setStockSegment('owned'); setTab('Stock'); },
              openDistributorStock: () => { setStockDistributorId(null); setStockSegment('distributors'); setTab('Stock'); },
              openAgingOrders: () => openOrdersWithSeed({ agingOnly: true }),
              openOrders: seed => openOrdersWithSeed(seed),
              openTeam: () => setTab('Team'),
              openShopsProvisional: () => { setManageRoute({ page: 'shops', provisional: true }); setTab('Manage'); },
              openDistributors: () => { setManageRoute({ page: 'distributors' }); setTab('Manage'); },
              openSettingsAccounts: () => { setManageRoute({ page: 'settings', segment: 'accounts' }); setTab('Manage'); },
              openAuditLog: () => { setManageRoute({ page: 'settings', segment: 'audit' }); setTab('Manage'); },
            }}
          />
        ) : null}
        {tab === 'Stock' ? <AdminStockScreen initialDistributorId={stockDistributorId} initialSegment={stockSegment} /> : null}
        {tab === 'Orders' ? <AdminOrdersScreen initialSeed={ordersSeed} profile={profile} /> : null}
        {tab === 'Team' ? (
          <AdminTeamScreen
            onOpenOrders={seed => openOrdersWithSeed(seed)}
          />
        ) : null}
        {tab === 'Manage' ? (
          <AdminManageScreen
            ending={ending}
            initialRoute={manageRoute}
            onConsumeInitialRoute={() => setManageRoute(null)}
            onOpenDistributorStock={distId => { setStockDistributorId(distId); setStockSegment('distributors'); setTab('Stock'); }}
            onOpenOrders={seed => openOrdersWithSeed(seed)}
            onSignOut={onSignOut}
            userId={profile.user_id}
          />
        ) : null}
      </View>
      <View style={styles.tabs}>
        {tabs.map(item => (
          <Pressable
            key={item}
            accessibilityRole="tab"
            accessibilityState={{ selected: item === tab }}
            onPress={() => {
              if (item === 'Orders') setOrdersSeed(prev => ({ token: prev.token + 1 }));
              setTab(item);
            }}
            style={[styles.tab, item === tab && styles.tabOn]}
          >
            <Text style={[styles.tabText, item === tab && styles.tabTextOn]}>{item}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function DistributorDashboard({ profile, ending, onSignOut }: { profile: Profile; ending: boolean; onSignOut: () => void }) {
  const [tab, setTab] = useState<DistTab>('Home');
  const [ordersScope, setOrdersScope] = useState<'today' | 'open' | 'all'>('today');
  const [stockMode, setStockMode] = useState<StockMode>('current');
  const [changePw, setChangePw] = useState<null | { weakPrompt: boolean }>(null);
  const [pwUpdatedToken, setPwUpdatedToken] = useState(0);
  const tabs: DistTab[] = ['Home', 'Orders', 'Stock', 'Profile'];

  useEffect(() => {
    if (changePw) return; // ChangePasswordScreen owns hardware BackHandler
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab !== 'Home') {
        setTab('Home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [changePw, tab]);

  if (changePw) {
    return (
      <ChangePasswordScreen
        onChanged={() => setPwUpdatedToken(v => v + 1)}
        onClose={() => setChangePw(null)}
        weakPrompt={changePw.weakPrompt}
      />
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.flex}>
        {tab === 'Home' ? (
          <DistributorHomeScreen
            onOpenChangePassword={weakPrompt => setChangePw({ weakPrompt })}
            onOpenOrderStock={() => { setStockMode('order'); setTab('Stock'); }}
            onOpenOrders={scope => { setOrdersScope(scope ?? 'today'); setTab('Orders'); }}
            onOpenStock={() => { setStockMode('current'); setTab('Stock'); }}
            onOpenStockOrders={() => { setStockMode('orders'); setTab('Stock'); }}
            passwordUpdatedToken={pwUpdatedToken}
            profile={profile}
          />
        ) : null}
        {tab === 'Orders' ? (
          <DistributorOrdersScreen
            initialScope={ordersScope}
            onOpenStock={() => { setStockMode('current'); setTab('Stock'); }}
            profile={profile}
          />
        ) : null}
        {tab === 'Stock' ? (
          <DistributorStockScreen initialMode={stockMode} profile={profile} />
        ) : null}
        {tab === 'Profile' ? (
          <DistributorProfileScreen
            ending={ending}
            onOpenChangePassword={weakPrompt => setChangePw({ weakPrompt })}
            onOpenStock={() => { setStockMode('current'); setTab('Stock'); }}
            onSignOut={onSignOut}
            passwordUpdatedToken={pwUpdatedToken}
          />
        ) : null}
      </View>
      <View style={styles.tabs}>
        {tabs.map(item => (
          <Pressable
            key={item}
            accessibilityRole="tab"
            accessibilityState={{ selected: item === tab }}
            onPress={() => setTab(item)}
            style={[styles.tab, item === tab && styles.tabOn]}
          >
            <Text style={[styles.tabText, item === tab && styles.tabTextOn]}>{item}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Dashboard({ profile, ending, onSignOut }: { profile: Profile; ending: boolean; onSignOut: () => void }) {
  const cart = useOrderCart(profile.user_id);
  const tracking = useTracking(profile);
  const [tab, setTab] = useState<Tab>('Home');
  const [ordersDay, setOrdersDay] = useState<string | null>(null);
  const [openOnboarding, setOpenOnboarding] = useState(false);
  const [extra, setExtra] = useState<null | 'today' | 'visit'>(null);
  const [newShop, setNewShop] = useState<NewShopSeed | null>(null);
  const [newShopForOrder, setNewShopForOrder] = useState(false);
  const [savedShop, setSavedShop] = useState<{ id: string; cityId: string; area: string } | null>(null);
  const [justSaved, setJustSaved] = useState<SavedShop | null>(null);
  const [booking, setBooking] = useState<null | { step: 'shop' | 'products' | 'review' }>(null);
  const [prefillLast, setPrefillLast] = useState(false);
  const tabs: Tab[] = profile.role === 'retailer'
    ? ['Home', 'Orders', 'Products', 'More']
    : ['Home', 'Shops', 'Orders', 'Products', 'More'];

  const customer = cart.customer;
  const setCustomer = cart.setCustomer;

  useEffect(() => {
    if (booking) return; // BookingScreen owns its own hardware BackHandler
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (newShop) {
        setNewShop(null);
        setNewShopForOrder(false);
        return true;
      }
      if (extra) {
        setExtra(null);
        return true;
      }
      if (tab !== 'Home') {
        setOpenOnboarding(false);
        setTab('Home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [booking, extra, newShop, tab]);

  function openRetailOrder(retailer: {
    id: string;
    name: string | null;
    phone: string | null;
    address?: string | null;
    distributor_id: string | null;
  }, sameAsLast: boolean) {
    setPrefillLast(sameAsLast);
    setCustomer(current => ({
      ...current,
      kind: 'retail',
      distributorId: retailer.distributor_id || current.distributorId,
      shopDistributorId: retailer.distributor_id ?? '',
      retailerId: retailer.id,
      newShop: false,
      shop: retailer.name ?? '',
      phone: retailer.phone ?? '',
      address: retailer.address ?? '',
      note: '',
    }));
    setBooking({ step: 'products' });
  }

  function startNewShopOrder() {
    setPrefillLast(false);
    setCustomer(current => ({
      ...current,
      kind: 'retail',
      retailerId: '',
      shopDistributorId: '',
      newShop: true,
      shop: '',
      phone: '',
      address: '',
      note: '',
    }));
    setBooking({ step: 'shop' });
  }

  if (tracking.needsConsent) return <TrackingConsent busy={tracking.busy} onAccept={() => void tracking.accept()} onLater={() => void tracking.later()} />;
  if (extra === 'today') return <TodayScreen onClose={() => setExtra(null)} profile={profile} />;
  if (extra === 'visit') return <VisitScreen onAddShop={seed => { setExtra(null); setNewShop(seed); }} onClose={() => setExtra(null)} profile={profile} />;
  if (newShop) {
    return (
      <NewShopScreen
        onClose={() => { setNewShop(null); setNewShopForOrder(false); }}
        onOrder={retailer => { setNewShop(null); setNewShopForOrder(false); openRetailOrder(retailer, false); }}
        onSaved={(retailer, cityId, notice) => {
          setNewShop(null);
          if (newShopForOrder && booking) {
            setNewShopForOrder(false);
            setSavedShop({ id: retailer.id, cityId, area: retailer.area ?? '' });
            setCustomer(current => ({
              ...current,
              kind: 'retail',
              retailerId: retailer.id,
              newShop: false,
              shop: retailer.name ?? '',
              phone: retailer.phone ?? '',
              address: retailer.address ?? current.address,
              shopDistributorId: retailer.distributor_id ?? '',
              distributorId: retailer.distributor_id || current.distributorId,
            }));
            return;
          }
          setJustSaved({ retailer, cityId, notice });
          setTab('Shops');
        }}
        profile={profile}
        seed={newShop}
      />
    );
  }

  if (booking && bookingEnabled) {
    return (
      <BookingScreen
        cart={cart}
        customer={customer}
        initialStep={booking.step}
        onClose={() => { setPrefillLast(false); setBooking(null); }}
        onCustomer={setCustomer}
        onAddShop={seed => { setNewShopForOrder(true); setNewShop(seed); }}
        prefillLast={prefillLast}
        profile={profile}
        savedShop={savedShop}
      />
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.flex}>
        {tab === 'Home' ? (
          <HomeScreen
            cart={cart}
            onAddDealer={() => setNewShop({})}
            onBook={() => { setPrefillLast(false); setBooking({ step: profile.role === 'retailer' ? 'products' : 'shop' }); }}
            onNewShop={startNewShopOrder}
            onOrderShop={(shop, sameAsLast) => openRetailOrder(shop, sameAsLast)}
            onOnboard={() => { setOpenOnboarding(true); setTab('More'); }}
            onReview={() => { setPrefillLast(false); setBooking({ step: 'review' }); }}
            onDiscard={async () => {
              await cart.discard();
              setCustomer(current => ({ ...emptyCustomer, distributorId: current.distributorId }));
              setPrefillLast(false);
            }}
            tracking={tracking}
            onToday={() => setExtra('today')}
            onVisit={() => setExtra('visit')}
            profile={profile}
          />
        ) : null}
        {tab === 'Shops' ? <ShopsScreen justSaved={justSaved} onAddShop={seed => setNewShop(seed)} onDismissSaved={() => setJustSaved(null)} onOrder={retailer => openRetailOrder(retailer, false)} onSameAsLast={retailer => openRetailOrder(retailer, true)} onRegister={() => { setOpenOnboarding(true); setTab('More'); }} profile={profile} /> : null}
        {tab === 'Orders' ? (
          <OrdersScreen
            initialDay={ordersDay}
            onConsumeInitialDay={() => setOrdersDay(null)}
            profile={profile}
            onRepeat={(order, lines, mix, shopName) => {
              const plan = buildRepeatPlan(lines, mix, null);
              cart.clearLineUnits();
              for (const [key, unit] of Object.entries(plan.lineUnits)) cart.setLineUnit(key, unit);
              cart.clearPrices();
              void (async () => {
                await cart.replaceCart(plan.products);
                await cart.replaceMix(plan.mix);
              })();
              setCustomer(current => ({
                ...current,
                kind: order.kind,
                retailerId: order.retailer_id ?? '',
                shop: order.kind === 'replenishment' ? '' : shopName,
                phone: '',
                address: '',
                distributorId: order.distributor_id ?? current.distributorId,
                shopDistributorId: order.retailer_id ? (order.distributor_id ?? '') : '',
                orderDistributorId: '',
                newShop: false,
                note: '',
              }));
              setPrefillLast(false);
              setBooking({ step: 'review' });
            }}
          />
        ) : null}
        {tab === 'Products' ? <ProductsScreen cart={cart} onReview={() => { setPrefillLast(false); setBooking({ step: cart.count ? 'review' : 'products' }); }} /> : null}
        {tab === 'More' ? (
          <More
            ending={ending}
            key={openOnboarding ? 'onboard' : 'menu'}
            onOpenDayOrders={isoDay => {
              setOrdersDay(isoDay);
              setTab('Orders');
            }}
            onSignOut={onSignOut}
            profile={profile}
            startOnboarding={openOnboarding}
          />
        ) : null}
      </View>
      <View style={styles.tabs}>
        {tabs.map(item => (
          <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === tab }} onPress={() => {
            if (item !== 'More') setOpenOnboarding(false);
            setTab(item);
          }} style={[styles.tab, item === tab && styles.tabOn]}>
            <Text style={[styles.tabText, item === tab && styles.tabTextOn]}>{item}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Connector() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [mustChangePw, setMustChangePw] = useState(false);
  const [starting, setStarting] = useState(Boolean(supabase));
  const [sessionError, setSessionError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [ending, setEnding] = useState(false);
  const userId = session?.user.id;

  useEffect(() => {
    if (!supabase) return;
    let current = true;
    let authEvent = false;
    setStarting(true);
    setSessionError('');
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (current && event !== 'INITIAL_SESSION') {
        authEvent = true;
        setSession(next);
        setStarting(false);
      }
    });
    void getSession().then(next => {
      if (current && !authEvent) setSession(next);
    }, error => {
      if (current && !authEvent) setSessionError(errorMessage(error, 'Could not restore your session.'));
    }).finally(() => { if (current) setStarting(false); });
    return () => {
      current = false;
      data.subscription.unsubscribe();
    };
  }, [sessionAttempt]);

  useEffect(() => {
    setProfile(null);
    setProfileError('');
    setMustChangePw(false);
    if (!userId) return;
    let current = true;
    void getProfile(userId).then(next => {
      if (!current) return;
      setProfile(next);
      if (next && next.active && next.role !== 'admin') {
        getMyPasswordStatus().then(st => {
          if (current && st.must_change_password) setMustChangePw(true);
        }, () => undefined);
      }
    }, error => {
      if (current) setProfileError(errorMessage(error, 'Could not check your account.'));
    });
    return () => { current = false; };
  }, [profileAttempt, userId]);

  async function logout() {
    if (ending) return;
    setEnding(true);
    setSessionError('');
    try {
      await stopTracking({ flush: true, clear: true }).catch(() => undefined);
      await signOut();
      setSession(null);
      setProfile(null);
      setMustChangePw(false);
    } catch (err) {
      setSessionError(errorMessage(err, 'Could not sign out. Try again.'));
    } finally {
      setEnding(false);
    }
  }

  let body;
  if (!supabase) body = <Feedback text="This build is missing its Supabase connection. Contact the app administrator." error />;
  else if (starting) body = <Feedback text="Opening PrayPure Connect…" busy />;
  else if (!session && sessionError) body = <ListError error={sessionError} onRetry={() => setSessionAttempt(attempt => attempt + 1)} />;
  else if (!session) body = <SignIn onSignedIn={setSession} />;
  else if (profileError) body = <ListError error={profileError} onRetry={() => setProfileAttempt(attempt => attempt + 1)} />;
  else if (profile?.user_id !== userId) body = <Feedback text="Checking your account…" busy />;
  else if (profile && (!profile.active || !roleNames[profile.role])) body = <Feedback text="This account is not provisioned yet. Contact your PrayPure administrator." error />;
  else if (mustChangePw) body = <ChangePasswordScreen onChanged={() => setMustChangePw(false)} onClose={() => setMustChangePw(false)} weakPrompt />;
  else if (profile && profile.role === 'admin') body = <AdminDashboard ending={ending} onSignOut={() => void logout()} profile={profile} />;
  else if (profile && profile.role === 'distributor') body = <DistributorDashboard ending={ending} onSignOut={() => void logout()} profile={profile} />;
  else if (profile) body = <Dashboard ending={ending} onSignOut={() => void logout()} profile={profile} />;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.brand}>PrayPure Connect</Text>
      </View>
      <SafeAreaView style={styles.body} edges={['bottom']}>{body}</SafeAreaView>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><Connector /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: colour.brand },
  body: { flex: 1, backgroundColor: colour.background },
  header: { paddingHorizontal: 20, paddingVertical: 12 },
  brand: { color: colour.white, fontSize: 22, fontWeight: '800' },
  signIn: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: { gap: 12, backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 20, padding: 22 },
  fieldGap: { gap: 6 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  label: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  meta: { color: colour.muted, fontSize: 15 },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  passwordRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  passwordInput: { flex: 1 },
  eyeBtn: { minHeight: 48, minWidth: 64, borderRadius: 12, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  eyeText: { color: colour.brand, fontSize: 14, fontWeight: '700' },
  phoneErr: { color: colour.error, fontSize: 13, fontWeight: '600', marginTop: -4 },
  helpNote: { color: colour.muted, fontSize: 13, textAlign: 'center', lineHeight: 18 },
  pad: { padding: 16, gap: 12 },
  moreStack: { gap: 10 },
  moreCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 14, padding: 16 },
  moreCardPressed: { backgroundColor: colour.third },
  moreCardBody: { flex: 1, gap: 3 },
  moreCardTitle: { color: colour.ink, fontSize: 17, fontWeight: '800' },
  moreCardSub: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  moreCardArrow: { color: colour.brand, fontSize: 26, fontWeight: '700', lineHeight: 28 },
  signOutWrap: { marginTop: 12 },
  tabs: { flexDirection: 'row', gap: 6, padding: 8, backgroundColor: colour.paper, borderTopColor: colour.outline, borderTopWidth: 1 },
  tab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  tabOn: { backgroundColor: colour.brand },
  tabText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  tabTextOn: { color: colour.white },
});
