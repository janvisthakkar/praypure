import { useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { changeMyPassword } from './api';
import { colour, errorMessage } from './format';
import { BackButton, Button, Card, Feedback, useKeyboardHeight } from './ui';

const MIN_PASSWORD_LENGTH = 8;

function isPredictableDefault(password: string, displayName?: string | null) {
  const trimmed = password.trim();
  if (/^[a-z]{2,20}@1234$/i.test(trimmed)) return true;
  const firstWord = (displayName ?? '').trim().split(/\s+/)[0];
  if (firstWord && trimmed.toLowerCase() === `${firstWord.toLowerCase()}@1234`) return true;
  return false;
}

export function ChangePasswordScreen({
  onClose,
  onChanged,
  displayName,
  weakPrompt = false,
}: {
  onClose: () => void;
  onChanged?: () => void;
  displayName?: string | null;
  weakPrompt?: boolean;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const kbHeight = useKeyboardHeight();
  const scrollRef = useRef<ScrollView>(null);
  const newRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const fieldY = useRef<{ current: number; next: number; confirm: number }>({ current: 0, next: 0, confirm: 0 });

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) onClose();
      return true;
    });
    return () => sub.remove();
  }, [busy, onClose]);

  function scrollToField(y: number) {
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 24), animated: true });
    }, 120);
  }

  async function submit() {
    if (busy) return;
    setError('');
    setDone('');
    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from your current password.');
      return;
    }
    if (isPredictableDefault(newPassword, displayName)) {
      setError('Choose a stronger password than a simple Name@1234 default.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      await changeMyPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setDone('Password updated. Use your new password the next time you sign in.');
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err, 'Could not change your password. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 32 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.top}>
          <BackButton disabled={busy} onPress={onClose} />
          <Text accessibilityRole="header" style={styles.title}>Change password</Text>
        </View>

        {weakPrompt && !done ? (
          <View style={styles.warnBox}>
            <Text style={styles.warnTitle}>Replace your default password</Text>
            <Text style={styles.warnText}>
              Your account is still using its starter password. Choose a private password of at least {MIN_PASSWORD_LENGTH} characters to keep your orders and stock safe.
            </Text>
          </View>
        ) : null}

        <Card subtitle={`Use at least ${MIN_PASSWORD_LENGTH} characters. Avoid easy defaults like Name@1234.`} title="Update your password">
          <View onLayout={e => { fieldY.current.current = e.nativeEvent.layout.y; }} style={styles.field}>
            <Text style={styles.label}>Current password</Text>
            <View style={styles.pwRow}>
              <TextInput
                accessibilityLabel="Current password"
                autoCapitalize="none"
                autoComplete="current-password"
                editable={!busy}
                onChangeText={value => { setCurrentPassword(value); if (error) setError(''); }}
                onFocus={() => scrollToField(fieldY.current.current)}
                onSubmitEditing={() => newRef.current?.focus()}
                placeholder="Enter current password"
                placeholderTextColor={colour.muted}
                returnKeyType="next"
                secureTextEntry={!showCurrent}
                style={[styles.input, styles.pwInput]}
                value={currentPassword}
              />
              <Pressable
                accessibilityLabel={showCurrent ? 'Hide current password' : 'Show current password'}
                accessibilityRole="button"
                onPress={() => setShowCurrent(v => !v)}
                style={styles.eyeBtn}
              >
                <Text style={styles.eyeText}>{showCurrent ? 'Hide' : 'Show'}</Text>
              </Pressable>
            </View>
          </View>

          <View onLayout={e => { fieldY.current.next = e.nativeEvent.layout.y; }} style={styles.field}>
            <Text style={styles.label}>New password</Text>
            <View style={styles.pwRow}>
              <TextInput
                ref={newRef}
                accessibilityLabel="New password"
                autoCapitalize="none"
                autoComplete="new-password"
                editable={!busy}
                onChangeText={value => { setNewPassword(value); if (error) setError(''); }}
                onFocus={() => scrollToField(fieldY.current.next)}
                onSubmitEditing={() => confirmRef.current?.focus()}
                placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                placeholderTextColor={colour.muted}
                returnKeyType="next"
                secureTextEntry={!showNew}
                style={[styles.input, styles.pwInput]}
                value={newPassword}
              />
              <Pressable
                accessibilityLabel={showNew ? 'Hide new password' : 'Show new password'}
                accessibilityRole="button"
                onPress={() => setShowNew(v => !v)}
                style={styles.eyeBtn}
              >
                <Text style={styles.eyeText}>{showNew ? 'Hide' : 'Show'}</Text>
              </Pressable>
            </View>
          </View>

          <View onLayout={e => { fieldY.current.confirm = e.nativeEvent.layout.y; }} style={styles.field}>
            <Text style={styles.label}>Confirm new password</Text>
            <View style={styles.pwRow}>
              <TextInput
                ref={confirmRef}
                accessibilityLabel="Confirm new password"
                autoCapitalize="none"
                autoComplete="new-password"
                editable={!busy}
                onChangeText={value => { setConfirmPassword(value); if (error) setError(''); }}
                onFocus={() => scrollToField(fieldY.current.confirm)}
                onSubmitEditing={() => void submit()}
                placeholder="Re-enter new password"
                placeholderTextColor={colour.muted}
                returnKeyType="done"
                secureTextEntry={!showConfirm}
                style={[styles.input, styles.pwInput]}
                value={confirmPassword}
              />
              <Pressable
                accessibilityLabel={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                accessibilityRole="button"
                onPress={() => setShowConfirm(v => !v)}
                style={styles.eyeBtn}
              >
                <Text style={styles.eyeText}>{showConfirm ? 'Hide' : 'Show'}</Text>
              </Pressable>
            </View>
          </View>

          {error ? <Feedback text={error} error /> : null}
          {done ? (
            <View style={styles.okBox}>
              <Text style={styles.okText}>{done}</Text>
            </View>
          ) : null}

          <Button label={busy ? 'Updating password…' : 'Update password'} disabled={busy} onPress={() => void submit()} />
          {done ? <Button label="Back" onPress={onClose} quiet /> : null}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colour.background },
  pad: { padding: 14, gap: 12 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colour.ink, fontSize: 22, fontWeight: '800' },
  warnBox: { backgroundColor: colour.accent, borderColor: colour.outline, borderWidth: 1, borderRadius: 14, padding: 12, gap: 4 },
  warnTitle: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  warnText: { color: colour.ink, fontSize: 13, lineHeight: 18 },
  field: { gap: 6 },
  label: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  pwRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pwInput: { flex: 1 },
  eyeBtn: { minHeight: 48, minWidth: 64, borderRadius: 12, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  eyeText: { color: colour.brand, fontSize: 14, fontWeight: '700' },
  okBox: { backgroundColor: '#E8F3E8', borderColor: '#2E6B3E', borderWidth: 1, borderRadius: 12, padding: 12 },
  okText: { color: '#1F5A2E', fontSize: 14, fontWeight: '700', lineHeight: 20 },
});
