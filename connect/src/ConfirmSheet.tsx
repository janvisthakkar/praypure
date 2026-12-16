import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { colour } from './format';
import { Button, Feedback, useKeyboardHeight } from './ui';

export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  reasonLabel,
  reasonPlaceholder = 'Reason…',
  reasonRequired = false,
  busy = false,
  error = '',
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonRequired?: boolean;
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const kbHeight = useKeyboardHeight();

  useEffect(() => {
    if (!visible) setReason('');
  }, [visible]);

  const ready = !busy && (!reasonRequired || reason.trim().length > 0);

  return (
    <Modal animationType="fade" onRequestClose={() => { if (!busy) onCancel(); }} transparent visible={visible}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <ScrollView
          contentContainerStyle={[styles.centerWrap, kbHeight > 0 && { paddingBottom: kbHeight + 24 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <Text style={styles.title}>{title}</Text>
            {message ? <Text style={styles.message}>{message}</Text> : null}
            {reasonLabel ? (
              <View style={styles.field}>
                <Text style={styles.label}>
                  {reasonLabel}{reasonRequired ? ' *' : ' (optional)'}
                </Text>
                <TextInput
                  editable={!busy}
                  maxLength={280}
                  multiline
                  onChangeText={setReason}
                  placeholder={reasonPlaceholder}
                  placeholderTextColor={colour.muted}
                  style={styles.input}
                  value={reason}
                />
              </View>
            ) : null}
            {error ? <Feedback error text={error} /> : null}
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                disabled={!ready}
                onPress={() => onConfirm(reason.trim())}
                style={[styles.primary, destructive && styles.danger, !ready && styles.off]}
              >
                <Text style={styles.primaryText}>{busy ? 'Working…' : confirmLabel}</Text>
              </Pressable>
              <Button disabled={busy} label={cancelLabel} onPress={onCancel} quiet />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.45)' },
  centerWrap: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 18, padding: 18, gap: 12 },
  title: { color: colour.ink, fontSize: 19, fontWeight: '800' },
  message: { color: colour.ink, fontSize: 14, lineHeight: 20 },
  field: { gap: 6 },
  label: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  input: {
    minHeight: 72, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline,
    borderRadius: 12, fontSize: 15, paddingHorizontal: 12, paddingVertical: 8, textAlignVertical: 'top',
  },
  actions: { gap: 8, marginTop: 4 },
  primary: { minHeight: 48, borderRadius: 12, backgroundColor: colour.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  danger: { backgroundColor: colour.error },
  off: { opacity: 0.5 },
  primaryText: { color: colour.white, fontSize: 16, fontWeight: '700' },
});
