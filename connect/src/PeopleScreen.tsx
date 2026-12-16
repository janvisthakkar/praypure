import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { getAdminRoster, type AdminRoster } from './api';
import { colour, errorMessage, money, weekdayName } from './format';
import { BackButton, Button, Feedback, ListError } from './ui';

export function PeopleScreen({ showPay, onAdd, onClose }: {
  showPay: boolean;
  onAdd: () => void;
  onClose: () => void;
}) {
  const [roster, setRoster] = useState<AdminRoster | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const next = await getAdminRoster();
      setRoster(next);
    } catch (err) {
      setError(errorMessage(err, 'Could not load people and zones.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>People and zones</Text>
      <Text style={styles.meta}>Admin view of distributors, salesmen, and territories loaded live from the server.</Text>
      <ListError error={error} onRetry={() => void load()} />
      {loading && !roster ? <Feedback text="Loading roster…" busy /> : null}
      {roster ? (
        <>
          <Text style={styles.section}>Distributors</Text>
          {roster.distributors.length === 0 ? <Text style={styles.meta}>No distributors yet.</Text> : null}
          {roster.distributors.map(person => (
            <View key={person.id} style={styles.card}>
              <Text style={styles.name}>{person.business_name ? `${person.name} · ${person.business_name}` : person.name}</Text>
              <Text style={styles.meta}>
                {[person.territory, person.credit_days ? `${person.credit_days} days credit` : null].filter(Boolean).join(' · ') || 'No territory set'}
              </Text>
              {person.phone ? <Text style={styles.body}>{person.phone}</Text> : null}
              {person.address ? <Text style={styles.body}>{person.address}</Text> : null}
              {person.started_on ? <Text style={styles.body}>Started {person.started_on}</Text> : null}
              {person.areas.length > 0 ? <Text style={styles.body}>Areas: {person.areas.join(', ')}</Text> : null}
              <Text style={styles.body}>
                {person.salesmen.length > 0 ? `Salesman: ${person.salesmen.join(', ')}` : 'No salesman assigned'}
              </Text>
            </View>
          ))}
          <Text style={styles.section}>Salesmen</Text>
          {roster.salesmen.length === 0 ? <Text style={styles.meta}>No salesmen yet.</Text> : null}
          {roster.salesmen.map(person => (
            <View key={person.id} style={styles.card}>
              <Text style={styles.name}>{person.name}</Text>
              {person.phone ? <Text style={styles.body}>{person.phone}</Text> : null}
              <Text style={styles.body}>
                {[
                  person.joining_date ? `Joined ${person.joining_date}` : null,
                  person.work_start && person.work_end ? `${person.work_start.slice(0, 5)}–${person.work_end.slice(0, 5)}` : null,
                  person.weekly_holiday != null ? `${weekdayName(person.weekly_holiday)} off` : null,
                ].filter(Boolean).join(' · ')}
              </Text>
              {person.areas.length > 0 ? <Text style={styles.body}>Areas: {person.areas.join(', ')}</Text> : null}
              {person.distributors.length > 0 ? <Text style={styles.body}>Distributors: {person.distributors.join(', ')}</Text> : null}
              {showPay ? (
                <>
                  <Text style={styles.body}>
                    {money.format(person.monthly_salary)} monthly · {money.format(person.daily_allowance)}/day ({person.allowance_basis === 'market' ? 'market visits' : 'attended days'})
                  </Text>
                  {person.monthly_target ? <Text style={styles.body}>Target {money.format(person.monthly_target)}</Text> : null}
                </>
              ) : null}
            </View>
          ))}
          {showPay ? <Button label="Add someone who is not on this list" onPress={onAdd} /> : null}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 10 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  section: { color: colour.ink, fontSize: 18, fontWeight: '800', marginTop: 8 },
  name: { color: colour.ink, fontSize: 17, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 14, lineHeight: 20 },
  body: { color: colour.ink, fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 14, gap: 4 },
});
