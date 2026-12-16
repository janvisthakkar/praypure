import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, Modal, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { colour, statusLook } from './format';

/** Live keyboard height in pixels so forms and ScrollViews always remain scrollable above the soft keyboard. */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvent, event => {
      setHeight(Math.max(0, Math.round(event.endCoordinates?.height ?? 0)));
    });
    const subHide = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);
  return height;
}

export function BackButton({ onPress, disabled = false }: { onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityLabel="Back"
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={styles.back}
    >
      <Text style={styles.backMark}>←</Text>
    </Pressable>
  );
}

export function Button({ label, onPress, disabled = false, quiet = false }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  quiet?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, quiet && styles.quietButton, (disabled || pressed) && styles.inactive]}
    >
      <Text style={[styles.buttonText, quiet && styles.quietButtonText]}>{label}</Text>
    </Pressable>
  );
}

/** A separate bordered card with a light border and a small radius. */
export function Card({ title, subtitle, info, children }: { title?: string; subtitle?: string; info?: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      {title ? (
        <View style={styles.cardHead}>
          <View style={styles.cardHeadText}>
            <Text accessibilityRole="header" style={styles.cardTitle}>{title}</Text>
            {subtitle ? <Text style={styles.cardSub}>{subtitle}</Text> : null}
          </View>
          {info ? <InfoIcon label={title} text={info} /> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** A small letter i in a circle. Opens a compact floating overlay near the icon without shifting layout. */
export function InfoIcon({ text, label = 'More information', children }: { text?: string; label?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const triggerRef = useRef<View>(null);
  const { width: winWidth, height: winHeight } = useWindowDimensions();

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setOpen(false), 10_000);
    return () => clearTimeout(timer);
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    if (triggerRef.current && typeof triggerRef.current.measureInWindow === 'function') {
      triggerRef.current.measureInWindow((x, y, width, height) => {
        setAnchor({ x, y, width, height });
        setOpen(true);
      });
    } else {
      setAnchor(null);
      setOpen(true);
    }
  }

  const popWidth = Math.min(280, Math.max(180, winWidth - 24));
  const left = anchor
    ? Math.max(12, Math.min(anchor.x + anchor.width - popWidth, winWidth - popWidth - 12))
    : Math.max(12, (winWidth - popWidth) / 2);
  const openBelow = !anchor || anchor.y + anchor.height + 150 <= winHeight;
  const top = anchor
    ? (openBelow ? anchor.y + anchor.height + 6 : Math.max(24, anchor.y - 120))
    : Math.max(60, winHeight * 0.28);

  return (
    <View ref={triggerRef} collapsable={false} style={styles.infoWrap}>
      <Pressable
        accessibilityLabel={`${label}: information`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={10}
        onPress={toggle}
        style={[styles.info, open && styles.infoOn]}
      >
        <Text style={[styles.infoMark, open && styles.infoMarkOn]}>i</Text>
      </Pressable>
      <Modal
        animationType="fade"
        onRequestClose={() => setOpen(false)}
        statusBarTranslucent
        transparent
        visible={open}
      >
        <Pressable accessibilityLabel="Close information" onPress={() => setOpen(false)} style={styles.infoBackdrop}>
          <Pressable
            onPress={event => event.stopPropagation()}
            style={[styles.infoPopover, { width: popWidth, left, top }]}
          >
            <View style={styles.infoPopoverHead}>
              <Text numberOfLines={1} style={styles.infoPopoverTitle}>{label}</Text>
              <Pressable accessibilityLabel="Dismiss" hitSlop={10} onPress={() => setOpen(false)} style={styles.infoClose}>
                <Text style={styles.infoCloseMark}>×</Text>
              </Pressable>
            </View>
            {text ? <Text style={styles.infoText}>{text}</Text> : null}
            {children ? <View style={styles.infoChildren}>{children}</View> : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** A small square icon button. The label is read aloud and used as the accessibility name. */
export function IconButton({ icon, label, onPress, disabled = false, danger = false }: {
  icon: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, danger && styles.iconButtonDanger, (disabled || pressed) && styles.inactive]}
    >
      <Text style={[styles.iconGlyph, danger && styles.iconGlyphDanger]}>{icon}</Text>
    </Pressable>
  );
}

export function OrderItemRow({
  index, name, subtitle, quantity, rate, amount, tags,
}: {
  index: number;
  name: string;
  subtitle?: string | null;
  quantity: string;
  rate: string;
  amount: string;
  tags?: string[];
}) {
  return (
    <View style={styles.itemRow}>
      <View style={styles.itemNum}>
        <Text style={styles.itemNumText}>{index}</Text>
      </View>
      <View style={styles.itemBody}>
        <Text style={styles.itemName}>{name}</Text>
        {subtitle ? <Text style={styles.itemSub}>{subtitle}</Text> : null}
        <View style={styles.itemCalc}>
          <Text style={styles.itemQty}>{quantity} · {rate}</Text>
          <Text style={styles.itemAmount}>{amount}</Text>
        </View>
        {tags && tags.length > 0 ? <Text style={styles.itemTags}>{tags.join(' · ')}</Text> : null}
      </View>
    </View>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const look = statusLook(status);
  return (
    <View accessibilityLabel={`Status ${look.label}`} style={[styles.badge, { backgroundColor: look.background }]}>
      <Text style={[styles.badgeText, { color: look.text }]}>{look.label}</Text>
    </View>
  );
}

export function Feedback({ text, busy = false, error = false }: { text: string; busy?: boolean; error?: boolean }) {
  return (
    <View style={styles.feedback}>
      {busy ? <ActivityIndicator color={colour.brand} accessibilityElementsHidden importantForAccessibility="no" /> : null}
      <Text accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite" style={[styles.body, error && styles.error]}>
        {text}
      </Text>
    </View>
  );
}

export function ListError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return error ? (
    <View style={styles.recovery}>
      <Feedback text={error} error />
      <Button label="Try again" onPress={onRetry} quiet />
    </View>
  ) : null;
}

export function QuantityStepper({ units, step = 1, unit, onUnits, onToggleUnit, label }: {
  units: number;
  step?: number;
  unit: string;
  onUnits: (units: number) => void;
  onToggleUnit?: () => void;
  label: string;
}) {
  const [unitOpen, setUnitOpen] = useState(false);
  const unitText = unit === 'dozen' ? 'DZ' : unit === 'box' ? 'Box' : unit;
  const shown = units > 0 ? units / step : 0;
  const text = shown > 0 ? String(Number.isInteger(shown) ? shown : shown.toFixed(1)) : '';
  return (
    <View style={styles.stepperWrap}>
      <View style={styles.stepper}>
        <Pressable
          accessibilityLabel={`Decrease ${label}`}
          accessibilityRole="button"
          disabled={units <= 0}
          hitSlop={6}
          onPress={() => onUnits(Math.max(0, units - step))}
          style={[styles.step, units <= 0 && styles.stepOff]}
        >
          <Text style={styles.stepText}>−</Text>
        </Pressable>
        <TextInput
          accessibilityLabel={`Quantity for ${label}`}
          keyboardType="decimal-pad"
          maxLength={6}
          onChangeText={entry => {
            if (entry === '') onUnits(0);
            else if (/^\d{0,5}(\.\d?)?$/.test(entry) && entry !== '.') onUnits(Math.round(Number(entry) * step));
          }}
          style={styles.stepInput}
          value={text}
        />
        {onToggleUnit ? (
          <Pressable accessibilityLabel={`Unit for ${label}, ${unit}`} accessibilityRole="button" hitSlop={6} onPress={() => setUnitOpen(open => !open)} style={styles.unitTap}>
            <Text style={styles.unit}>{unitText} ▾</Text>
          </Pressable>
        ) : (
          <Text style={styles.unit}>{unitText}</Text>
        )}
        <Pressable
          accessibilityLabel={`Increase ${label}`}
          accessibilityRole="button"
          hitSlop={6}
          onPress={() => onUnits(units + step)}
          style={styles.step}
        >
          <Text style={styles.stepText}>+</Text>
        </Pressable>
      </View>
      {unitOpen && onToggleUnit ? (
        <View style={styles.unitMenu}>
          {(['dozen', 'box'] as const).map(choice => (
            <Pressable
              key={choice}
              accessibilityRole="button"
              onPress={() => {
                setUnitOpen(false);
                if (choice !== unit) onToggleUnit();
              }}
              style={[styles.unitChoice, choice === unit && styles.unitChoiceOn]}
            >
              <Text style={styles.unitChoiceText}>{choice === 'dozen' ? 'DZ' : 'Box'}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', backgroundColor: colour.brand, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  buttonText: { color: colour.white, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  quietButton: { backgroundColor: colour.accent },
  quietButtonText: { color: colour.ink },
  inactive: { opacity: 0.65 },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 13, fontWeight: '800' },
  feedback: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingVertical: 8 },
  body: { color: colour.muted, fontSize: 15, lineHeight: 21, flexShrink: 1 },
  error: { color: colour.error },
  recovery: { alignItems: 'flex-start', gap: 8 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backMark: { color: colour.brand, fontSize: 24, fontWeight: '700', lineHeight: 28 },
  stepperWrap: { alignItems: 'flex-end', gap: 4 },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: colour.white, borderColor: colour.outline, borderRadius: 12, borderWidth: 1 },
  unitMenu: { flexDirection: 'row', borderWidth: 1, borderColor: colour.outline, borderRadius: 10, overflow: 'hidden', backgroundColor: colour.paper },
  unitChoice: { paddingHorizontal: 10, paddingVertical: 6 },
  unitChoiceOn: { backgroundColor: colour.accent },
  unitChoiceText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  step: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepOff: { opacity: 0.35 },
  stepText: { color: colour.ink, fontSize: 22, fontWeight: '700' },
  stepInput: { width: 44, height: 44, textAlign: 'center', color: colour.ink, fontSize: 17, fontWeight: '700' },
  unit: { color: colour.muted, fontSize: 12, fontWeight: '700' },
  unitTap: { paddingHorizontal: 4, paddingVertical: 6 },
  card: { backgroundColor: colour.paper, borderColor: colour.line, borderRadius: 10, borderWidth: 1, padding: 12, gap: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  cardHeadText: { flex: 1, gap: 2 },
  cardTitle: { color: colour.ink, fontSize: 17, fontWeight: '800' },
  cardSub: { color: colour.muted, fontSize: 13 },
  infoWrap: { alignItems: 'flex-end', flexShrink: 0 },
  info: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colour.muted, alignItems: 'center', justifyContent: 'center' },
  infoOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  infoMark: { color: colour.muted, fontSize: 13, fontWeight: '800', lineHeight: 16 },
  infoMarkOn: { color: colour.white },
  infoBackdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.14)' },
  infoPopover: {
    position: 'absolute',
    backgroundColor: colour.paper,
    borderColor: colour.outline,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  infoPopoverHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  infoPopoverTitle: { color: colour.ink, fontSize: 13, fontWeight: '800', flex: 1 },
  infoClose: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  infoCloseMark: { color: colour.muted, fontSize: 18, fontWeight: '700', lineHeight: 20 },
  infoText: { color: colour.ink, fontSize: 13, lineHeight: 18, textAlign: 'left' },
  infoChildren: { marginTop: 2 },
  iconButton: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white, alignItems: 'center', justifyContent: 'center' },
  iconButtonDanger: { borderColor: colour.error },
  iconGlyph: { color: colour.ink, fontSize: 20 },
  iconGlyphDanger: { color: colour.error },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: colour.line },
  itemNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: colour.third, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  itemNumText: { color: colour.ink, fontSize: 12, fontWeight: '800' },
  itemBody: { flex: 1, gap: 2 },
  itemName: { color: colour.ink, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  itemSub: { color: colour.muted, fontSize: 12, lineHeight: 16 },
  itemCalc: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 },
  itemQty: { color: colour.muted, fontSize: 13, flexShrink: 1 },
  itemAmount: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  itemTags: { color: colour.brand, fontSize: 12, fontWeight: '700', marginTop: 2 },
});
