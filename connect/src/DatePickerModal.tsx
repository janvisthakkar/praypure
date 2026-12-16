import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CalendarGrid } from './CalendarGrid';
import { colour, kolkataDay, monthIso } from './format';
import { Button } from './ui';

export function DatePickerModal({
  visible,
  title = 'Pick a date',
  value,
  disableFuture = true,
  onSelect,
  onClear,
  onClose,
}: {
  visible: boolean;
  title?: string;
  value: string;
  disableFuture?: boolean;
  onSelect: (isoDay: string) => void;
  onClear?: () => void;
  onClose: () => void;
}) {
  const today = kolkataDay();
  const [month, setMonth] = useState(() => monthIso(value || today));

  useEffect(() => {
    if (visible) setMonth(monthIso(value || today));
  }, [visible, value, today]);

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.backdrop}>
        <Pressable onPress={e => e.stopPropagation()} style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <CalendarGrid
            disableFuture={disableFuture}
            month={month}
            onChangeMonth={setMonth}
            onSelectDay={day => { onSelect(day); onClose(); }}
            selectedDay={value || today}
            today={today}
          />
          <View style={styles.footer}>
            {onClear ? <Button label="Clear" onPress={() => { onClear(); onClose(); }} quiet /> : null}
            <Button label="Today" onPress={() => { onSelect(today); onClose(); }} quiet />
            <Button label="Close" onPress={onClose} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.45)', justifyContent: 'center', padding: 18 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 16, padding: 14, gap: 12 },
  title: { color: colour.ink, fontSize: 17, fontWeight: '800' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
});
