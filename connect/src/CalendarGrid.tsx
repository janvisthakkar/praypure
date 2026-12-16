import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colour, formatMonthTitle, kolkataDay, shiftMonthIso } from './format';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export type DayBadge = {
  background: string;
  text: string;
  border?: string;
  dot?: boolean;
};

export function CalendarGrid({
  month,
  selectedDay,
  today = kolkataDay(),
  badges,
  onChangeMonth,
  onSelectDay,
  disableFuture = false,
}: {
  month: string; // YYYY-MM
  selectedDay: string; // YYYY-MM-DD
  today?: string;
  badges?: Record<string, DayBadge>;
  onChangeMonth: (nextMonth: string) => void;
  onSelectDay: (isoDay: string) => void;
  disableFuture?: boolean;
}) {
  const [year, mon] = month.split('-').map(Number);
  const firstWeekday = new Date(Date.UTC(year, mon - 1, 1, 12, 0)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, mon, 0, 12, 0)).getUTCDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(`${String(year).padStart(4, '0')}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const rows: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));

  const nextMonth = shiftMonthIso(month, 1);
  const nextDisabled = disableFuture && nextMonth > today.slice(0, 7);

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Previous month"
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => onChangeMonth(shiftMonthIso(month, -1))}
          style={styles.navBtn}
        >
          <Text style={styles.navText}>‹</Text>
        </Pressable>
        <Text style={styles.monthTitle}>{formatMonthTitle(month)}</Text>
        <Pressable
          accessibilityLabel="Next month"
          accessibilityRole="button"
          disabled={nextDisabled}
          hitSlop={8}
          onPress={() => onChangeMonth(nextMonth)}
          style={[styles.navBtn, nextDisabled && styles.navDisabled]}
        >
          <Text style={styles.navText}>›</Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        {WEEKDAYS.map(label => (
          <View key={label} style={styles.weekCell}>
            <Text style={styles.weekText}>{label}</Text>
          </View>
        ))}
      </View>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.row}>
          {row.map((iso, colIndex) => {
            if (!iso) return <View key={`empty-${rowIndex}-${colIndex}`} style={styles.cell} />;
            const dayNum = Number(iso.slice(8, 10));
            const badge = badges?.[iso];
            const selected = iso === selectedDay;
            const isToday = iso === today;
            const future = disableFuture && iso > today;
            return (
              <Pressable
                key={iso}
                accessibilityLabel={iso}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: future }}
                disabled={future}
                onPress={() => onSelectDay(iso)}
                style={[
                  styles.cell,
                  badge ? { backgroundColor: badge.background, borderColor: badge.border ?? badge.background } : null,
                  isToday && !selected && styles.todayCell,
                  selected && styles.selectedCell,
                  future && styles.futureCell,
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    badge ? { color: badge.text } : null,
                    selected && styles.selectedText,
                    future && styles.futureText,
                  ]}
                >
                  {dayNum}
                </Text>
                {badge?.dot ? (
                  <View style={[styles.dot, selected && styles.dotSelected]} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  navBtn: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white, alignItems: 'center', justifyContent: 'center' },
  navDisabled: { opacity: 0.35 },
  navText: { color: colour.ink, fontSize: 22, fontWeight: '700', lineHeight: 24 },
  monthTitle: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 4 },
  weekCell: { flex: 1, alignItems: 'center', paddingVertical: 4 },
  weekText: { color: colour.muted, fontSize: 12, fontWeight: '700' },
  cell: {
    flex: 1,
    aspectRatio: 1,
    maxHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colour.white,
  },
  todayCell: { borderColor: colour.brand, borderWidth: 1.5 },
  selectedCell: { backgroundColor: colour.brand, borderColor: colour.brand, borderWidth: 1.5 },
  futureCell: { opacity: 0.35 },
  dayText: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  selectedText: { color: colour.white },
  futureText: { color: colour.muted },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colour.brand, marginTop: 2 },
  dotSelected: { backgroundColor: colour.accent },
});
