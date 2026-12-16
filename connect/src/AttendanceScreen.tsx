import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { getMyAttendanceMonth, type AttendanceDaySummary, type AttendanceMonth } from './api';
import { CalendarGrid, type DayBadge } from './CalendarGrid';
import { colour, errorMessage, formatDay, kolkataDay, money, monthIso } from './format';
import { BackButton, Button, Card, Feedback, ListError } from './ui';

const STATUS_STYLE: Record<string, { label: string; background: string; text: string; border: string }> = {
  present: { label: 'Present', background: '#dbeed8', text: '#1f4d1b', border: '#9fd09a' },
  paid_leave: { label: 'Paid leave', background: '#dbe8f5', text: '#1b3a57', border: '#9cc0e4' },
  unpaid_leave: { label: 'Unpaid leave', background: '#fde8cc', text: '#7d4406', border: '#f0b975' },
  holiday: { label: 'Holiday', background: '#e8dff5', text: '#4a2978', border: '#c4aee6' },
};

export function AttendanceScreen({
  onClose,
  onOpenDayOrders,
}: {
  onClose: () => void;
  onOpenDayOrders: (isoDay: string) => void;
}) {
  const today = kolkataDay();
  const [month, setMonth] = useState(() => monthIso(today));
  const [selectedDay, setSelectedDay] = useState(today);
  const [data, setData] = useState<AttendanceMonth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (ym: string) => {
    setLoading(true);
    setError('');
    try {
      const next = await getMyAttendanceMonth(ym);
      setData(next);
    } catch (err) {
      setError(errorMessage(err, 'Could not load attendance history.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(month); }, [load, month]);

  const byDay = useMemo(() => {
    const map: Record<string, AttendanceDaySummary> = {};
    for (const row of data?.days ?? []) map[row.day] = row;
    return map;
  }, [data]);

  const badges = useMemo(() => {
    const map: Record<string, DayBadge> = {};
    for (const row of data?.days ?? []) {
      const look = row.status ? STATUS_STYLE[row.status] : null;
      if (look) {
        map[row.day] = { background: look.background, text: look.text, border: look.border, dot: row.order_count > 0 };
      } else if (row.order_count > 0) {
        map[row.day] = { background: colour.third, text: colour.ink, border: colour.outline, dot: true };
      }
    }
    return map;
  }, [data]);

  const counts = useMemo(() => {
    let present = 0;
    let paid = 0;
    let unpaid = 0;
    let holiday = 0;
    let monthSales = 0;
    let monthOrders = 0;
    for (const row of data?.days ?? []) {
      if (row.status === 'present') present += 1;
      else if (row.status === 'paid_leave') paid += 1;
      else if (row.status === 'unpaid_leave') unpaid += 1;
      else if (row.status === 'holiday') holiday += 1;
      monthSales += row.net_sales;
      monthOrders += row.order_count;
    }
    return { present, paid, unpaid, holiday, monthSales, monthOrders };
  }, [data]);

  const selectedInfo = byDay[selectedDay];
  const selectedStatus = selectedInfo?.status ? (STATUS_STYLE[selectedInfo.status]?.label ?? selectedInfo.status) : 'Not marked';

  function handleChangeMonth(nextMonth: string) {
    setMonth(nextMonth);
    setSelectedDay(nextMonth === monthIso(today) ? today : `${nextMonth}-01`);
  }

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>Attendance & daily sales</Text>
      <Text style={styles.meta}>Tap any day to see attendance status and net sales for that date.</Text>
      <ListError error={error} onRetry={() => void load(month)} />
      <Card>
        <CalendarGrid
          badges={badges}
          disableFuture
          month={month}
          onChangeMonth={handleChangeMonth}
          onSelectDay={setSelectedDay}
          selectedDay={selectedDay}
          today={today}
        />
        {loading ? <Feedback text="Loading month…" busy /> : null}
        <View style={styles.legend}>
          {Object.entries(STATUS_STYLE).map(([key, look]) => (
            <View key={key} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: look.background, borderColor: look.border }]} />
              <Text style={styles.legendText}>{look.label}</Text>
            </View>
          ))}
          <View style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: colour.white, borderColor: colour.outline }]} />
            <Text style={styles.legendText}>Unmarked</Text>
          </View>
        </View>
      </Card>

      <Card title={formatDay(selectedDay)}>
        <View style={styles.detailRow}>
          <Text style={styles.label}>Attendance</Text>
          <View
            style={[
              styles.pill,
              selectedInfo?.status && STATUS_STYLE[selectedInfo.status]
                ? { backgroundColor: STATUS_STYLE[selectedInfo.status].background }
                : styles.pillNeutral,
            ]}
          >
            <Text
              style={[
                styles.pillText,
                selectedInfo?.status && STATUS_STYLE[selectedInfo.status]
                  ? { color: STATUS_STYLE[selectedInfo.status].text }
                  : styles.pillNeutralText,
              ]}
            >
              {selectedStatus}
            </Text>
          </View>
        </View>
        <View style={styles.detailRow}>
          <Text style={styles.label}>Net sales</Text>
          <Text style={styles.salesValue}>{money.format(selectedInfo?.net_sales ?? 0)}</Text>
        </View>
        {selectedInfo && selectedInfo.delivered_units > 0 ? (
          <View style={styles.detailRow}>
            <Text style={styles.label}>Delivered</Text>
            <Text style={styles.meta}>
              {money.format(selectedInfo.delivered_sales)} ({selectedInfo.delivered_units}/{selectedInfo.units} bx)
            </Text>
          </View>
        ) : null}
        <Text style={styles.meta}>
          {selectedInfo?.order_count
            ? `${selectedInfo.order_count} ${selectedInfo.order_count === 1 ? 'order' : 'orders'} · ${selectedInfo.pending_count} pending${selectedInfo.partially_delivered_count > 0 ? ` (${selectedInfo.partially_delivered_count} partial)` : ''} · ${selectedInfo.delivered_count} delivered`
            : 'No orders recorded on this day.'}
        </Text>
        <Button label="View day’s orders" onPress={() => onOpenDayOrders(selectedDay)} quiet />
      </Card>

      <Card title="Month summary">
        <View style={styles.summaryGrid}>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryNum}>{counts.present}</Text>
            <Text style={styles.summaryLabel}>Present</Text>
          </View>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryNum}>{counts.paid}</Text>
            <Text style={styles.summaryLabel}>Paid leave</Text>
          </View>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryNum}>{counts.unpaid}</Text>
            <Text style={styles.summaryLabel}>Unpaid</Text>
          </View>
          <View style={styles.summaryBox}>
            <Text style={styles.summaryNum}>{counts.holiday}</Text>
            <Text style={styles.summaryLabel}>Holiday</Text>
          </View>
        </View>
        <View style={styles.monthTotalRow}>
          <Text style={styles.label}>Month net sales ({counts.monthOrders} {counts.monthOrders === 1 ? 'order' : 'orders'})</Text>
          <Text style={styles.salesValue}>{money.format(counts.monthSales)}</Text>
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 12 },
  title: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 14, lineHeight: 20 },
  label: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  salesValue: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  detailRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillNeutral: { backgroundColor: colour.third },
  pillText: { fontSize: 13, fontWeight: '800' },
  pillNeutralText: { color: colour.ink },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colour.line },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: { width: 14, height: 14, borderRadius: 4, borderWidth: 1 },
  legendText: { color: colour.muted, fontSize: 12, fontWeight: '600' },
  summaryGrid: { flexDirection: 'row', gap: 8 },
  summaryBox: { flex: 1, backgroundColor: colour.white, borderColor: colour.line, borderWidth: 1, borderRadius: 10, paddingVertical: 10, alignItems: 'center', gap: 2 },
  summaryNum: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  summaryLabel: { color: colour.muted, fontSize: 11, fontWeight: '700' },
  monthTotalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: colour.line },
});
