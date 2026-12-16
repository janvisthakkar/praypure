import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { getTeamLocations, type TeamMember } from './api';
import { colour, errorMessage, orderDate } from './format';
import { LocationLink } from './LocationLink';
import { BackButton, Button, Feedback } from './ui';

const attendanceLabel: Record<string, string> = {
  present: 'Present',
  unpaid_leave: 'Unpaid leave',
  paid_leave: 'Paid leave',
  holiday: 'Holiday',
};

function time(iso: string | null) {
  return iso && Number.isFinite(Date.parse(iso)) ? orderDate.format(new Date(iso)) : '';
}

export function TeamLocationsScreen({ onClose }: { onClose: () => void }) {
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  const load = useCallback(() => {
    setBusy(true);
    setError('');
    getTeamLocations().then(rows => {
      setTeam(rows);
      setBusy(false);
    }, err => {
      setError(errorMessage(err, 'Could not load team locations.'));
      setBusy(false);
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>Team locations today</Text>
      <Text style={styles.meta}>Salesmen are recorded automatically during working hours, about every 15 minutes.</Text>
      {busy ? <Feedback text="Loading…" busy /> : null}
      {error ? <Feedback text={error} error /> : null}
      {team === null && !busy && !error ? <Text style={styles.meta}>This needs the location tracking database update.</Text> : null}
      {team?.length === 0 ? <Text style={styles.meta}>No salesmen found.</Text> : null}
      {team?.map(member => (
        <View key={member.employee_id} style={styles.card}>
          <Text style={styles.name}>{member.name || member.code || 'Salesman'}</Text>
          <Text style={styles.meta}>
            {member.attendance ? `${attendanceLabel[member.attendance] || member.attendance} · ` : ''}
            {member.count} {member.count === 1 ? 'point' : 'points'}
            {member.first_at ? ` · first ${time(member.first_at)}` : ''}
          </Text>
          {member.latest ? (
            <LocationLink
              accuracy={member.latest.accuracy_m}
              at={member.latest.at}
              label={`Last seen ${time(member.latest.at)}`}
              lat={member.latest.lat}
              lng={member.latest.lng}
            />
          ) : <Text style={styles.meta}>No location recorded yet today.</Text>}
        </View>
      ))}
      <Button label="Refresh" onPress={load} quiet />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 12 },
  title: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 15, lineHeight: 21 },
  name: { color: colour.ink, fontSize: 17, fontWeight: '700' },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 14, gap: 4 },
});
