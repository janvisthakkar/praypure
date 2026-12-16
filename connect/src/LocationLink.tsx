import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { accuracyLabel, mapsUrl } from './orderLocation';
import { orderDate, colour } from './format';
import { Feedback, InfoIcon } from './ui';

export function LocationLink({ lat, lng, accuracy, at, label = 'Delivery location' }: {
  lat: number;
  lng: number;
  accuracy?: number | null;
  at?: string | null;
  label?: string;
}) {
  const [problem, setProblem] = useState('');
  const detail = [accuracyLabel(accuracy), at && Number.isFinite(Date.parse(at)) ? orderDate.format(new Date(at)) : '']
    .filter(Boolean).join(' · ');

  async function open() {
    setProblem('');
    try {
      await Linking.openURL(mapsUrl({ lat, lng }));
    } catch {
      setProblem('Could not open Maps on this phone. The link is in the WhatsApp slip.');
    }
  }

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Pressable accessibilityHint="Opens Google Maps" accessibilityLabel={label} accessibilityRole="link" hitSlop={8} onPress={() => void open()} style={styles.link}>
          <Text style={styles.pin}>📍</Text>
          <Text style={styles.name}>{label}</Text>
        </Pressable>
        {detail ? <InfoIcon label={label} text={detail} /> : null}
      </View>
      {problem ? <Feedback text={problem} error /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 4, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  pin: { fontSize: 16 },
  name: { color: colour.brand, fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' },
});