import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { colour } from './format';
import { Button } from './ui';

export function TrackingConsent({ busy, onAccept, onLater }: {
  busy: boolean;
  onAccept: () => void;
  onLater: () => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text accessibilityRole="header" style={styles.title}>Location during work hours</Text>
      <View style={styles.card}>
        <Text style={styles.body}>
          PrayPure Connect records this phone’s location during your working hours, for field tracking. The office can see where you were during the day.
        </Text>
        <Text style={styles.point}>• About one point every 15 minutes, only on working days and inside your working hours.</Text>
        <Text style={styles.point}>• Nothing is recorded on leave days, weekly offs, or outside working hours.</Text>
        <Text style={styles.point}>• It runs in the background and shows a small notification while it is on. There is nothing to press each day.</Text>
        <Text style={styles.point}>• Points are kept for 90 days.</Text>
      </View>
      <Text style={styles.body}>
        On the next screen, choose “Allow all the time” for location. Without it, tracking can stop when the app is closed.
      </Text>
      <Text style={styles.hint}>
        On Xiaomi, Vivo, Oppo and Realme phones, also set Battery to “No restrictions” for PrayPure Connect and allow Autostart, otherwise the phone may stop tracking.
      </Text>
      <Button label={busy ? 'Opening…' : 'Continue'} disabled={busy} onPress={onAccept} />
      <Button label="Not now" disabled={busy} onPress={onLater} quiet />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 12 },
  title: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 14, gap: 8 },
  body: { color: colour.ink, fontSize: 16, lineHeight: 23 },
  point: { color: colour.ink, fontSize: 15, lineHeight: 22 },
  hint: { color: colour.muted, fontSize: 14, lineHeight: 20 },
});
