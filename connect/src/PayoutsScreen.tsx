import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { getEmployees, getPayouts, recordPayout, type Employee, type Payout } from './api';
import { colour, errorMessage, money, titleCase } from './format';
import { useRecords } from './useRecords';
import { Button, Feedback, ListError, useKeyboardHeight } from './ui';
import { Dropdown } from './Dropdown';

const categories: Payout['category'][] = ['salary', 'allowance', 'advance', 'expense', 'bonus'];

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function PayoutsScreen() {
  const employees = useRecords(getEmployees);
  const payouts = useRecords(getPayouts);
  const [employeeId, setEmployeeId] = useState('');
  const [category, setCategory] = useState<Payout['category']>('salary');
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const request = useState(() => randomUUID())[0];
  const [attempt, setAttempt] = useState(request);

  async function save() {
    const value = Number(amount);
    if (!employeeId || !Number.isFinite(value) || value <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) {
      setFailed(true);
      setMessage('Choose a person, an amount, and the date the company paid it.');
      return;
    }
    setBusy(true);
    setFailed(false);
    setMessage('');
    try {
      await recordPayout({
        requestId: attempt,
        employeeId,
        amount: Math.round(value * 100) / 100,
        category,
        paidOn,
        notes: notes.trim() || null,
      });
      setAmount('');
      setNotes('');
      setAttempt(randomUUID());
      setMessage('Payout recorded.');
      await payouts.reload();
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error, 'Could not record the payout. If this is the first time, the payout update still needs to be applied to the database.'));
    } finally {
      setBusy(false);
    }
  }

  const kbHeight = useKeyboardHeight();
  return (
    <ScrollView style={styles.flex} contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 28 }]} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>Record a payout</Text>
      <Text style={styles.meta}>Enter a payment the company has already made. This does not calculate salary.</Text>
      <ListError error={employees.error} onRetry={() => void employees.reload()} />
      <Dropdown
        label="Person"
        onChange={setEmployeeId}
        options={employees.records.map(person => ({ value: person.id, label: `${person.name} · ${person.code}` }))}
        placeholder="Select a person"
        value={employeeId}
      />
      <View style={styles.row}>
        {categories.map(item => (
          <Button key={item} label={titleCase(item)} quiet={category !== item} onPress={() => setCategory(item)} />
        ))}
      </View>
      <TextInput accessibilityLabel="Amount in rupees" keyboardType="decimal-pad" onChangeText={setAmount} placeholder="Amount paid" placeholderTextColor={colour.muted} style={styles.input} value={amount} />
      <TextInput accessibilityLabel="Date paid" autoCapitalize="none" onChangeText={setPaidOn} placeholder="YYYY-MM-DD" placeholderTextColor={colour.muted} style={styles.input} value={paidOn} />
      <TextInput accessibilityLabel="Note" maxLength={500} onChangeText={setNotes} placeholder="Note (optional)" placeholderTextColor={colour.muted} style={styles.input} value={notes} />
      <Button label={busy ? 'Saving…' : 'Save payout'} disabled={busy} onPress={() => void save()} />
      {message ? <Feedback text={message} error={failed} /> : null}
      <Text style={styles.section}>Recent payouts</Text>
      <ListError error={payouts.error} onRetry={() => void payouts.reload()} />
      {payouts.records.map(item => (
        <View key={item.id} style={styles.card}>
          <Text style={styles.name}>{personName(employees.records, item.employee_id)} · {money.format(Number(item.amount))}</Text>
          <Text style={styles.meta}>{titleCase(item.category)}{item.paid_on ? ` · ${item.paid_on}` : ''}{item.notes ? ` · ${item.notes}` : ''}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

function personName(people: Employee[], id: string) {
  return people.find(person => person.id === id)?.name ?? 'Person';
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { padding: 16, gap: 10 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  section: { color: colour.ink, fontSize: 18, fontWeight: '800', marginTop: 8 },
  name: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  meta: { color: colour.muted, fontSize: 14 },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 14, gap: 4 },
});
