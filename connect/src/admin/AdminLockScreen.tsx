import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { colour } from '../format';
import { Button, Feedback } from '../ui';

const IDLE_LOCK_MS = 10 * 60 * 1000;

function pinKey(userId: string) {
  return `pp.admin_pin.${userId.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
}

export async function getAdminPin(userId: string): Promise<string | null> {
  try {
    const val = await SecureStore.getItemAsync(pinKey(userId));
    return val && /^\d{4}$/.test(val) ? val : null;
  } catch {
    return null;
  }
}

export async function setAdminPin(userId: string, pin: string): Promise<void> {
  await SecureStore.setItemAsync(pinKey(userId), pin);
}

export async function clearAdminPin(userId: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(pinKey(userId));
  } catch {
    // ignore storage errors
  }
}

export function useAdminIdleLock(enabled: boolean, onLock: () => void) {
  useEffect(() => {
    if (!enabled) return;
    let backgroundAt: number | null = null;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background' || state === 'inactive') {
        if (backgroundAt === null) backgroundAt = Date.now();
      } else if (state === 'active') {
        if (backgroundAt !== null && Date.now() - backgroundAt >= IDLE_LOCK_MS) {
          onLock();
        }
        backgroundAt = null;
      }
    });
    return () => sub.remove();
  }, [enabled, onLock]);
}

export function AdminLockScreen({
  userId,
  mode,
  onUnlocked,
  onSignOut,
  onCancel,
}: {
  userId: string;
  mode: 'verify' | 'setup' | 'change';
  onUnlocked: () => void;
  onSignOut?: () => void;
  onCancel?: () => void;
}) {
  const [step, setStep] = useState<'enter' | 'confirm'>('enter');
  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const isSetup = mode === 'setup' || mode === 'change';

  async function submitDigit(digit: string) {
    if (busy || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setError('');
    if (next.length < 4) return;

    if (isSetup) {
      if (step === 'enter') {
        setFirstPin(next);
        setPin('');
        setStep('confirm');
        return;
      }
      if (next !== firstPin) {
        setError('PINs did not match. Enter a 4-digit PIN again.');
        setFirstPin('');
        setPin('');
        setStep('enter');
        return;
      }
      setBusy(true);
      try {
        await setAdminPin(userId, next);
        onUnlocked();
      } catch {
        setError('Could not save PIN on this device. Try again.');
        setPin('');
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      const saved = await getAdminPin(userId);
      if (!saved || saved === next) {
        onUnlocked();
      } else {
        setError('Wrong PIN. Try again or sign out to re-login.');
        setPin('');
      }
    } finally {
      setBusy(false);
    }
  }

  function backspace() {
    if (busy || pin.length === 0) return;
    setPin(cur => cur.slice(0, -1));
    setError('');
  }

  const title = isSetup
    ? (step === 'enter' ? (mode === 'change' ? 'Set new Admin PIN' : 'Set a 4-digit Admin PIN') : 'Confirm your 4-digit PIN')
    : 'Enter Admin PIN';

  const subtitle = isSetup
    ? 'Protects company stock, pricing, payroll, and accounts if this phone is unlocked. Locks after 10 minutes in background.'
    : 'Unlock PrayPure Admin on this device.';

  return (
    <View style={styles.root}>
      <View style={styles.card}>
        <Text style={styles.badge}>ADMIN LOCK</Text>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>

        <View style={styles.dots}>
          {[0, 1, 2, 3].map(idx => (
            <View key={idx} style={[styles.dot, pin.length > idx && styles.dotOn]} />
          ))}
        </View>

        {error ? <Feedback error text={error} /> : null}

        <View style={styles.pad}>
          {[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['', '0', '⌫']].map((row, rIdx) => (
            <View key={rIdx} style={styles.padRow}>
              {row.map((key, cIdx) => {
                if (!key) return <View key={cIdx} style={styles.keyEmpty} />;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => (key === '⌫' ? backspace() : void submitDigit(key))}
                    style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
                  >
                    <Text style={styles.keyText}>{key}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

        {onCancel ? <Button label="Cancel" onPress={onCancel} quiet /> : null}
        {onSignOut && !isSetup ? (
          <Button label="Forgot PIN? Sign out & re-login" onPress={onSignOut} quiet />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colour.background, justifyContent: 'center', padding: 20 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 20, padding: 20, gap: 14 },
  badge: { alignSelf: 'center', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, color: colour.brand, backgroundColor: colour.accent, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  title: { color: colour.ink, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: colour.muted, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 16, paddingVertical: 8 },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colour.outline, backgroundColor: colour.white },
  dotOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  pad: { gap: 10, paddingVertical: 4 },
  padRow: { flexDirection: 'row', justifyContent: 'center', gap: 12 },
  key: { width: 76, height: 58, borderRadius: 14, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white, alignItems: 'center', justifyContent: 'center' },
  keyPressed: { backgroundColor: colour.accent },
  keyEmpty: { width: 76, height: 58 },
  keyText: { color: colour.ink, fontSize: 24, fontWeight: '800' },
});
