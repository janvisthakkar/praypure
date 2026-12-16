import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colour } from './format';

export type DropdownOption = { value: string; label: string; subtitle?: string };

export function Dropdown({
  label, value, options, onChange, placeholder = 'Select…', clearLabel, disabled = false, hint, searchable = false,
}: {
  label: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  clearLabel?: string;
  disabled?: boolean;
  hint?: string;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find(option => option.value === value);
  const showSearch = searchable || options.length >= 8;

  const rows = useMemo(() => {
    const base: DropdownOption[] = clearLabel ? [{ value: '', label: clearLabel }, ...options] : options;
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(item =>
      item.label.toLowerCase().includes(q) || (item.subtitle ?? '').toLowerCase().includes(q),
    );
  }, [clearLabel, options, query]);

  function close() {
    setOpen(false);
    setQuery('');
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[styles.field, disabled && styles.disabled]}
      >
        <Text numberOfLines={1} style={[styles.value, !selected && styles.placeholder]}>{selected ? selected.label : placeholder}</Text>
        <Text style={styles.caret}>▾</Text>
      </Pressable>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <Modal animationType="fade" onRequestClose={close} transparent visible={open}>
        <Pressable accessibilityLabel="Close" onPress={close} style={styles.backdrop}>
          <Pressable onPress={event => event.stopPropagation()} style={styles.sheet}>
            <Text style={styles.sheetTitle}>{label}</Text>
            {showSearch ? (
              <TextInput
                onChangeText={setQuery}
                placeholder={`Search ${label.toLowerCase()}…`}
                placeholderTextColor={colour.muted}
                style={styles.search}
                value={query}
              />
            ) : null}
            <FlatList
              data={rows}
              keyExtractor={item => item.value || '__none'}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={styles.empty}>No matches</Text>}
              renderItem={({ item }) => {
                const on = item.value === value;
                return (
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => { onChange(item.value); close(); }}
                    style={[styles.row, on && styles.rowOn]}
                  >
                    <View style={styles.rowBody}>
                      <Text style={[styles.rowText, on && styles.rowTextOn]}>{item.label}</Text>
                      {item.subtitle ? <Text style={styles.rowSub}>{item.subtitle}</Text> : null}
                    </View>
                    {on ? <Text style={styles.rowTextOn}>✓</Text> : null}
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function MultiDropdown({
  label, values, options, onChange, placeholder, disabled = false, hint,
}: {
  label: string;
  values: string[];
  options: DropdownOption[];
  onChange: (next: string[]) => void;
  placeholder: string;
  disabled?: boolean;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selectedSet = useMemo(() => new Set(values), [values]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(item =>
      item.label.toLowerCase().includes(q) || (item.subtitle ?? '').toLowerCase().includes(q),
    );
  }, [options, query]);

  const summary = useMemo(() => {
    const labels = options.filter(o => selectedSet.has(o.value)).map(o => o.label);
    if (!labels.length) return '';
    if (labels.length <= 2) return labels.join(', ');
    return `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`;
  }, [options, selectedSet]);

  function toggle(val: string) {
    if (selectedSet.has(val)) onChange(values.filter(v => v !== val));
    else onChange([...values, val]);
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[styles.field, disabled && styles.disabled]}
      >
        <Text numberOfLines={1} style={[styles.value, !summary && styles.placeholder]}>{summary || placeholder}</Text>
        <Text style={styles.caret}>▾</Text>
      </Pressable>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <Modal animationType="fade" onRequestClose={() => { setOpen(false); setQuery(''); }} transparent visible={open}>
        <Pressable accessibilityLabel="Close" onPress={() => { setOpen(false); setQuery(''); }} style={styles.backdrop}>
          <Pressable onPress={event => event.stopPropagation()} style={styles.sheet}>
            <View style={styles.multiHead}>
              <Text style={styles.sheetTitle}>{label}</Text>
              <Text style={styles.countText}>{values.length} selected</Text>
            </View>
            <TextInput
              onChangeText={setQuery}
              placeholder={`Search ${label.toLowerCase()}…`}
              placeholderTextColor={colour.muted}
              style={styles.search}
              value={query}
            />
            <FlatList
              data={rows}
              keyExtractor={item => item.value}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={styles.empty}>No matches</Text>}
              renderItem={({ item }) => {
                const on = selectedSet.has(item.value);
                return (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    onPress={() => toggle(item.value)}
                    style={[styles.row, on && styles.rowOn]}
                  >
                    <View style={[styles.box, on && styles.boxOn]}>
                      {on ? <Text style={styles.boxCheck}>✓</Text> : null}
                    </View>
                    <View style={styles.rowBody}>
                      <Text style={[styles.rowText, on && styles.rowTextOn]}>{item.label}</Text>
                      {item.subtitle ? <Text style={styles.rowSub}>{item.subtitle}</Text> : null}
                    </View>
                  </Pressable>
                );
              }}
            />
            <View style={styles.multiFooter}>
              <Pressable onPress={() => onChange([])} style={styles.multiBtnQuiet}>
                <Text style={styles.multiBtnQuietText}>Clear</Text>
              </Pressable>
              <Pressable onPress={() => { setOpen(false); setQuery(''); }} style={styles.multiBtn}>
                <Text style={styles.multiBtnText}>Done</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4 },
  label: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  field: {
    minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, paddingHorizontal: 12,
  },
  disabled: { opacity: 0.5 },
  value: { color: colour.ink, fontSize: 15, flexShrink: 1 },
  placeholder: { color: colour.muted },
  caret: { color: colour.muted, fontSize: 16 },
  hint: { color: colour.muted, fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: colour.white, borderRadius: 16, maxHeight: '76%', paddingVertical: 8 },
  sheetTitle: { color: colour.ink, fontSize: 17, fontWeight: '800', paddingHorizontal: 16, paddingVertical: 8 },
  search: {
    marginHorizontal: 12, marginBottom: 8, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: colour.outline,
    backgroundColor: colour.background, paddingHorizontal: 12, color: colour.ink, fontSize: 15,
  },
  empty: { color: colour.muted, fontSize: 14, textAlign: 'center', paddingVertical: 18 },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 16, paddingVertical: 8 },
  rowOn: { backgroundColor: colour.accent },
  rowBody: { flex: 1, gap: 1 },
  rowText: { color: colour.ink, fontSize: 15 },
  rowSub: { color: colour.muted, fontSize: 12 },
  rowTextOn: { color: colour.brand, fontWeight: '800' },
  multiHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 16 },
  countText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colour.outline, alignItems: 'center', justifyContent: 'center', backgroundColor: colour.white },
  boxOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  boxCheck: { color: colour.white, fontSize: 13, fontWeight: '800' },
  multiFooter: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: colour.line },
  multiBtn: { flex: 1, minHeight: 44, borderRadius: 10, backgroundColor: colour.brand, alignItems: 'center', justifyContent: 'center' },
  multiBtnText: { color: colour.white, fontSize: 15, fontWeight: '800' },
  multiBtnQuiet: { paddingHorizontal: 16, minHeight: 44, borderRadius: 10, backgroundColor: colour.third, alignItems: 'center', justifyContent: 'center' },
  multiBtnQuietText: { color: colour.ink, fontSize: 14, fontWeight: '700' },
});
