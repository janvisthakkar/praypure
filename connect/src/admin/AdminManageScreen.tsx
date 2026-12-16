import { useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChangePasswordScreen } from '../ChangePasswordScreen';
import { colour } from '../format';
import { Button } from '../ui';
import { AdminCatalogScreen } from './AdminCatalogScreen';
import { AdminDistributorsScreen } from './AdminDistributorsScreen';
import { AdminLockScreen, clearAdminPin } from './AdminLockScreen';
import { AdminSettingsScreen, type SettingsSegment } from './AdminSettingsScreen';
import { AdminShopsScreen } from './AdminShopsScreen';
import type { AdminOrdersSeed } from './AdminHomeScreen';

export type ManageRoute =
  | null
  | { page: 'distributors' }
  | { page: 'shops'; provisional?: boolean }
  | { page: 'catalog' }
  | { page: 'settings'; segment?: SettingsSegment }
  | { page: 'password' }
  | { page: 'pin' };

export function AdminManageScreen({
  userId,
  ending,
  onSignOut,
  initialRoute = null,
  onConsumeInitialRoute,
  onOpenOrders,
  onOpenDistributorStock,
}: {
  userId: string;
  ending: boolean;
  onSignOut: () => void;
  initialRoute?: ManageRoute;
  onConsumeInitialRoute?: () => void;
  onOpenOrders?: (seed: AdminOrdersSeed) => void;
  onOpenDistributorStock?: (distributorId: string) => void;
}) {
  const [route, setRoute] = useState<ManageRoute>(initialRoute);
  const [pinMsg, setPinMsg] = useState('');

  useEffect(() => {
    if (!initialRoute) return;
    setRoute(initialRoute);
    onConsumeInitialRoute?.();
  }, [initialRoute, onConsumeInitialRoute]);

  useEffect(() => {
    if (!route) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setRoute(null);
      return true;
    });
    return () => sub.remove();
  }, [route]);

  if (route?.page === 'distributors') {
    return (
      <AdminDistributorsScreen
        onClose={() => setRoute(null)}
        onOpenDistributorStock={onOpenDistributorStock}
        onOpenOrders={onOpenOrders}
      />
    );
  }
  if (route?.page === 'shops') {
    return <AdminShopsScreen initialProvisional={Boolean(route.provisional)} onClose={() => setRoute(null)} />;
  }
  if (route?.page === 'catalog') {
    return <AdminCatalogScreen onClose={() => setRoute(null)} />;
  }
  if (route?.page === 'settings') {
    return <AdminSettingsScreen initialSegment={route.segment ?? 'tracking'} onClose={() => setRoute(null)} />;
  }
  if (route?.page === 'password') {
    return <ChangePasswordScreen onClose={() => setRoute(null)} />;
  }
  if (route?.page === 'pin') {
    return (
      <AdminLockScreen
        mode="change"
        onCancel={() => setRoute(null)}
        onUnlocked={() => { setRoute(null); setPinMsg('Admin PIN updated.'); }}
        userId={userId}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text accessibilityRole="header" style={styles.title}>Manage</Text>
      <Text style={styles.meta}>Network, catalog, accounts, and admin security</Text>

      <View style={styles.stack}>
        <HubCard
          title="Distributors"
          subtitle="Create, edit, assign areas & salesmen, provision logins"
          onPress={() => setRoute({ page: 'distributors' })}
        />
        <HubCard
          title="Shops, Duplicates & Areas"
          subtitle="Verify provisional shops, merge duplicates, manage cities & area mappings"
          onPress={() => setRoute({ page: 'shops' })}
        />
        <HubCard
          title="Catalog & Pricing"
          subtitle="Collections, MRP / distributor / retailer rates, SKUs & price history"
          onPress={() => setRoute({ page: 'catalog' })}
        />
        <HubCard
          title="Settings, Accounts & Audit Log"
          subtitle="GPS tracking settings, user accounts, password resets & admin audit trail"
          onPress={() => setRoute({ page: 'settings', segment: 'tracking' })}
        />
      </View>

      <Text style={styles.section}>Admin account &amp; lock</Text>
      {pinMsg ? <Text style={styles.okNote}>{pinMsg}</Text> : null}
      <View style={styles.stack}>
        <HubCard
          title="Change 4-digit Admin PIN"
          subtitle="Update the quick-unlock PIN stored on this phone"
          onPress={() => { setPinMsg(''); setRoute({ page: 'pin' }); }}
        />
        <HubCard
          title="Change account password"
          subtitle="Update your PrayPure Admin login password"
          onPress={() => setRoute({ page: 'password' })}
        />
      </View>

      <View style={styles.signOutWrap}>
        <Button
          disabled={ending}
          label={ending ? 'Signing out…' : 'Sign out'}
          onPress={() => {
            void clearAdminPin(userId);
            onSignOut();
          }}
          quiet
        />
      </View>
    </ScrollView>
  );
}

function HubCard({ title, subtitle, onPress }: { title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <View style={styles.cardBody}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardSub}>{subtitle}</Text>
      </View>
      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 14, gap: 10, paddingBottom: 28 },
  title: { color: colour.ink, fontSize: 24, fontWeight: '800' },
  section: { color: colour.ink, fontSize: 16, fontWeight: '800', marginTop: 8 },
  meta: { color: colour.muted, fontSize: 13 },
  okNote: { color: '#1F5E3B', fontSize: 13, fontWeight: '700' },
  stack: { gap: 8 },
  card: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 14, padding: 14 },
  cardPressed: { backgroundColor: colour.third },
  cardBody: { flex: 1, gap: 3 },
  cardTitle: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  cardSub: { color: colour.muted, fontSize: 12, lineHeight: 17 },
  arrow: { color: colour.brand, fontSize: 24, fontWeight: '700', lineHeight: 26 },
  signOutWrap: { marginTop: 12 },
});
