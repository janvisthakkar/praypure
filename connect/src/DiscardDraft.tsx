import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { colour } from './format';

export function confirmDiscardDraft(onDiscard: () => void) {
  Alert.alert(
    'Discard this order draft?',
    'The items you added are removed from this phone. Orders already placed are not affected.',
    [
      { text: 'Keep', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onDiscard },
    ],
  );
}

export function DiscardButton({ onPress, disabled = false, onDark = false }: {
  onPress: () => void;
  disabled?: boolean;
  onDark?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel="Discard order draft"
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={[styles.mark, onDark && styles.markDark]}>✕</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  mark: { color: colour.muted, fontSize: 18, fontWeight: '800' },
  markDark: { color: colour.white },
});
