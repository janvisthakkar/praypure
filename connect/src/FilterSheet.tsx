import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colour } from './format';
import { Button, useKeyboardHeight } from './ui';

export function FilterSheet({
  visible,
  title = 'Filters',
  onClose,
  onClear,
  onApply,
  children,
}: {
  visible: boolean;
  title?: string;
  onClose: () => void;
  onClear?: () => void;
  onApply?: () => void;
  children: ReactNode;
}) {
  const kbHeight = useKeyboardHeight();
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <Pressable onPress={onClose} style={styles.dismiss} />
        <View style={styles.sheet}>
          <View style={styles.head}>
            <Text style={styles.title}>{title}</Text>
            <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={[styles.body, kbHeight > 0 && { paddingBottom: kbHeight + 30 }]}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          <View style={styles.footer}>
            {onClear ? <View style={styles.half}><Button label="Reset" onPress={onClear} quiet /></View> : null}
            <View style={styles.half}><Button label="Apply" onPress={() => { onApply?.(); onClose(); }} /></View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.45)', justifyContent: 'flex-end' },
  dismiss: { flex: 1 },
  sheet: {
    maxHeight: '88%',
    backgroundColor: colour.paper,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderColor: colour.outline,
    borderWidth: 1,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colour.line },
  title: { color: colour.ink, fontSize: 19, fontWeight: '800' },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colour.background, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  body: { gap: 12, paddingVertical: 12 },
  footer: { flexDirection: 'row', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: colour.line },
  half: { flex: 1 },
});
