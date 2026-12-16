import { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import type { OrderAction, OrderStatus, Role } from './api';
import { changeOrderStatus } from './lifecycleApi';
import { colour, errorMessage, orderIsOpen } from './format';
import { Button, Feedback, IconButton } from './ui';

type ReasonMode = null | 'decline' | 'cancel' | 'reverse' | 'reopen';

const reasonCopy: Record<Exclude<ReasonMode, null>, { title: string; hint: string; confirm: string; action: OrderAction; required: boolean }> = {
  decline: { title: 'Decline this order', hint: 'Reason (the salesman will see it)', confirm: 'Decline order', action: 'decline', required: true },
  cancel: { title: 'Cancel this order', hint: 'Reason (optional)', confirm: 'Cancel order', action: 'cancel', required: false },
  reverse: { title: 'Undo delivery', hint: 'Reason (optional — deducted stock returns to on-hand)', confirm: 'Undo delivery', action: 'reverse', required: false },
  reopen: { title: 'Reopen order to Placed', hint: 'Reason (optional)', confirm: 'Reopen order', action: 'reopen', required: false },
};

export function OrderActions({
  orderId,
  status,
  role,
  onChanged,
  onEdit,
  onDeliver,
  onUndoDelivery,
}: {
  orderId: string;
  status: string;
  role: Role;
  onChanged: (status: OrderStatus) => void;
  onEdit?: () => void;
  onDeliver?: () => void;
  onUndoDelivery?: () => void;
}) {
  const [mode, setMode] = useState<ReasonMode>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const supplier = role === 'distributor' || role === 'admin';
  const open = orderIsOpen(status);
  const partiallyDelivered = status === 'partially_delivered';
  const canEdit = Boolean(onEdit) && open && (role === 'distributor' ? status !== 'declined' : role === 'salesman' || role === 'admin');

  async function run(action: OrderAction, text?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await changeOrderStatus(orderId, action, text);
      setMode(null);
      setReason('');
      onChanged(result.status);
    } catch (err) {
      setError(errorMessage(err, 'Could not change this order.'));
    } finally {
      setBusy(false);
    }
  }

  function handleDeliverPress() {
    if (onDeliver) {
      onDeliver();
      return;
    }
    Alert.alert(
      'Mark as delivered?',
      'This checks your stock and deducts the items on this order. A delivered order can no longer be edited or cancelled.',
      [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Mark delivered', onPress: () => void run('deliver') },
      ],
    );
  }

  if (mode) {
    const copy = reasonCopy[mode];
    const ready = !copy.required || reason.trim().length > 0;
    return (
      <View style={styles.box}>
        <Text style={styles.title}>{copy.title}</Text>
        <TextInput
          accessibilityLabel={copy.hint}
          maxLength={280}
          multiline
          onChangeText={setReason}
          placeholder={copy.hint}
          placeholderTextColor={colour.muted}
          style={styles.input}
          value={reason}
        />
        {error ? <Feedback text={error} error /> : null}
        <Button label={busy ? 'Saving…' : copy.confirm} disabled={busy || !ready} onPress={() => void run(copy.action, reason)} />
        <Button label="Back" disabled={busy} onPress={() => { setMode(null); setError(''); }} quiet />
      </View>
    );
  }

  const canDeliver = supplier && (status === 'pending' || status === 'approved' || partiallyDelivered);
  const canUndoDelivery = supplier && (status === 'delivered' || partiallyDelivered);
  const canReopen = supplier && (status === 'declined' || status === 'cancelled');
  const nothing = !open && !canDeliver && !canUndoDelivery && !canReopen;
  if (nothing) return null;

  return (
    <View style={styles.box}>
      {supplier && status === 'pending' ? (
        <View style={styles.row}>
          <View style={styles.half}><Button label={busy ? 'Saving…' : 'Accept'} disabled={busy} onPress={() => void run('accept')} /></View>
          <View style={styles.half}><Button label="Decline" disabled={busy} onPress={() => setMode('decline')} quiet /></View>
        </View>
      ) : null}
      {canDeliver ? (
        <Button
          label={busy ? 'Saving…' : partiallyDelivered ? 'Deliver remaining' : 'Deliver items'}
          disabled={busy}
          onPress={handleDeliverPress}
        />
      ) : null}
      {canEdit || open ? (
        <View style={styles.icons}>
          {canEdit ? <IconButton icon="✎" label="Edit order" disabled={busy} onPress={() => onEdit?.()} /> : null}
          {open ? <IconButton icon="🗑" label="Cancel order" danger disabled={busy} onPress={() => setMode('cancel')} /> : null}
        </View>
      ) : null}
      {canUndoDelivery ? (
        <Button
          label="Undo delivery"
          disabled={busy}
          onPress={() => {
            if (onUndoDelivery) onUndoDelivery();
            else setMode('reverse');
          }}
          quiet
        />
      ) : null}
      {canReopen ? <Button label="Reopen to Placed" disabled={busy} onPress={() => setMode('reopen')} quiet /> : null}
      {error ? <Feedback text={error} error /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, marginTop: 6 },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  icons: { flexDirection: 'row', gap: 8 },
  title: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  input: { minHeight: 64, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12, paddingVertical: 8, textAlignVertical: 'top' },
});
