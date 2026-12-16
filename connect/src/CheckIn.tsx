import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';

import { recordCheckIn } from './api';

type Point = { latitude: number; longitude: number; requestId: string };

async function currentPoint(): Promise<Point> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('Location access is required to record a check-in.');

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Could not get your location. Try again.')), 20_000);
      }),
    ]);
    if (Date.now() - fix.timestamp > 60_000) throw new Error('The location was too old. Try again.');
    return {
      latitude: fix.coords.latitude,
      longitude: fix.coords.longitude,
      requestId: randomUUID(),
    };
  } finally {
    clearTimeout(timer);
  }
}

export default function CheckIn({ userId }: { userId: string }) {
  const working = useRef(false);
  const pending = useRef<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function submit() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setFailed(false);
    setMessage('Checking in…');
    try {
      pending.current ??= await currentPoint();
      await recordCheckIn(userId, pending.current);
      pending.current = null;
      setMessage('Check-in recorded.');
    } catch (error) {
      setFailed(true);
      const detail = error instanceof Error ? error.message : 'Check-in could not be confirmed.';
      setMessage(pending.current ? detail + ' Retry to send the same check-in.' : detail);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>Check in</Text>
      <Text style={styles.body}>Record your current location for this check-in. Location access is requested when you tap the button.</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={() => void submit()}
        style={[styles.button, busy && styles.disabled]}
      >
        <Text style={styles.label}>
          {busy ? 'Checking in…' : pending.current ? 'Retry check-in' : 'Record my location'}
        </Text>
      </Pressable>
      <Text accessibilityLiveRegion="polite" style={[styles.body, failed && styles.error]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 24, gap: 16 },
  title: { fontSize: 26, fontWeight: '700', color: '#38251d' },
  body: { fontSize: 16, lineHeight: 23, color: '#38251d' },
  button: { alignSelf: 'flex-start', backgroundColor: '#674231', borderRadius: 10, minHeight: 48, justifyContent: 'center', paddingHorizontal: 18 },
  disabled: { opacity: 0.6 },
  label: { color: '#fff', fontSize: 16, fontWeight: '700' },
  error: { color: '#9d2622' },
});
