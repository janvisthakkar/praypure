import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { getMyEmployee, type EmployeeProfile, type Profile } from './api';
import { colour, errorMessage, formatDay, weekdayName } from './format';
import { BackButton, Feedback, ListError } from './ui';

function clock(value: string | null) {
  return value ? value.slice(0, 5) : '';
}

export function ProfileScreen({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const [employee, setEmployee] = useState<EmployeeProfile | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(profile.employee_id));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!profile.employee_id) return;
    let live = true;
    setLoading(true);
    setError('');
    getMyEmployee(profile.employee_id).then(next => {
      if (live) setEmployee(next);
    }, err => {
      if (live) setError(errorMessage(err, 'Could not load your profile.'));
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [profile.employee_id, attempt]);

  const hours = employee ? [clock(employee.work_start), clock(employee.work_end)].filter(Boolean).join('–') : '';
  const basis = employee?.allowance_basis === 'market'
    ? 'Allowance is paid on market days.'
    : employee?.allowance_basis === 'attendance'
      ? 'Allowance is paid on attended working days.'
      : '';

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>My profile</Text>
      {!profile.employee_id ? <Feedback text="This login is not linked to an employee record." /> : null}
      {loading ? <Feedback text="Loading joining details…" busy /> : null}
      <ListError error={error} onRetry={() => setAttempt(value => value + 1)} />
      {employee ? (
        <View style={styles.card}>
          <Text style={styles.section}>Joining details</Text>
          <Text style={styles.name}>{employee.name}</Text>
          <Text style={styles.body}>Code {employee.code}</Text>
          {employee.phone ? <Text style={styles.body}>{employee.phone}</Text> : null}
          <Text style={styles.body}>Joined {formatDay(employee.joining_date)}</Text>
          {hours ? <Text style={styles.body}>Hours {hours}</Text> : null}
          <Text style={styles.body}>Weekly holiday: {weekdayName(employee.weekly_holiday)}</Text>
          {basis ? <Text style={styles.body}>{basis}</Text> : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 10 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  section: { color: colour.ink, fontSize: 18, fontWeight: '800' },
  name: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  body: { color: colour.ink, fontSize: 16, lineHeight: 22 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 14, gap: 6 },
});
