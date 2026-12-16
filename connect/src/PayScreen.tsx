import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { getMyPay, type MyPay } from './api';
import { colour, errorMessage, money, titleCase } from './format';
import { BackButton, Card, Feedback } from './ui';

const dayFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });

function paidDay(iso: string | null) {
  if (!iso) return 'Date not recorded';
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return iso;
  return dayFormat.format(new Date(Date.UTC(year, month - 1, day)));
}

export function PayScreen({ onClose }: { onClose: () => void }) {
  const [pay, setPay] = useState<MyPay | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    getMyPay().then(setPay, err => {
      const text = errorMessage(err, 'Could not load your pay.');
      setError(/my_pay|schema cache|Could not find the function/i.test(text) ? 'Pay details need the latest database update before they can load.' : text);
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  const terms = pay?.employee;

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>My pay</Text>
      {error ? <Feedback text={error} error /> : null}
      {!pay && !error ? <Feedback text="Loading…" busy /> : null}
      {pay && !terms ? <Text style={styles.meta}>No pay details are linked to this account.</Text> : null}
      {terms ? (
        <Card title="Pay terms" info="Only you can see this. Payments are entered by the office.">
          <Row label="Monthly salary" value={money.format(terms.monthly_salary)} />
          <Row
            label={terms.allowance_basis === 'attendance' ? 'Daily allowance (per day present)' : 'Daily allowance (per market day)'}
            value={money.format(terms.daily_allowance)}
          />
          {pay?.earned_allowance != null ? (
            <Row
              label={`Earned allowance (${pay.payable_days ?? 0} ${terms.allowance_basis === 'attendance' ? 'present' : 'market'} days)`}
              value={money.format(pay.earned_allowance)}
            />
          ) : null}
          {pay?.allowance_paid != null ? (
            <Row label="Allowance paid this month" value={money.format(pay.allowance_paid)} />
          ) : null}
          <Row label="Total paid this month" value={money.format(pay.paid_this_month)} />
        </Card>
      ) : null}
      {pay && terms ? (
        <Card title="Payments" subtitle={pay.payments.length ? `Latest ${pay.payments.length}` : undefined}>
          {pay.payments.length === 0 ? <Text style={styles.meta}>No payments have been recorded for you yet.</Text> : null}
          {pay.payments.map((row, index) => (
            <View key={row.id} style={[styles.payment, index > 0 && styles.line]}>
              <View style={styles.paymentTop}>
                <Text style={styles.name}>{money.format(row.amount)}</Text>
                <Text style={styles.meta}>{paidDay(row.paid_on)}</Text>
              </View>
              <Text style={styles.meta}>
                {[titleCase(row.category), row.edited_at ? 'Edited' : null, row.notes].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.meta, styles.rowLabel]}>{label}</Text>
      <Text style={styles.name}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 12 },
  title: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 15, lineHeight: 21 },
  name: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowLabel: { flexShrink: 1 },
  payment: { gap: 2, paddingVertical: 2 },
  paymentTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  line: { borderTopColor: colour.line, borderTopWidth: 1, paddingTop: 10 },
});
