import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DatePickerModal } from './DatePickerModal';
import {
  colour,
  dateRangeForPreset,
  formatRangeLabel,
  formatShortDay,
  kolkataDay,
  type DatePresetKey,
} from './format';

const PRESET_LABELS: Record<DatePresetKey, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  this_week: 'This week',
  this_month: 'This month',
  last_30_days: 'Last 30 days',
  last_month: 'Last month',
  this_year: 'This year',
};

const DEFAULT_PRESETS: DatePresetKey[] = ['today', 'yesterday', 'this_week', 'this_month', 'last_30_days'];

export function OrderDateBar({
  from,
  to,
  onChange,
  presets = DEFAULT_PRESETS,
  allowRange = true,
  label,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  presets?: DatePresetKey[];
  allowRange?: boolean;
  label?: string;
}) {
  const [pickTarget, setPickTarget] = useState<'single' | 'from' | 'to' | null>(null);
  const [customExpanded, setCustomExpanded] = useState(false);
  const today = kolkataDay();

  const matchedPreset = presets.find(key => {
    const r = dateRangeForPreset(key, today);
    return r.from === from && r.to === to;
  }) ?? null;

  function applyPreset(key: DatePresetKey) {
    const r = dateRangeForPreset(key, today);
    setCustomExpanded(false);
    onChange(r.from, r.to);
  }

  function handleSelectDate(isoDay: string) {
    if (pickTarget === 'single') {
      onChange(isoDay, isoDay);
    } else if (pickTarget === 'from') {
      onChange(isoDay, isoDay > to ? isoDay : to);
    } else if (pickTarget === 'to') {
      onChange(isoDay < from ? isoDay : from, isoDay);
    }
    setPickTarget(null);
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.topRow}>
        <Text style={styles.summary}>
          {label ? `${label}: ` : ''}
          {formatRangeLabel(from, to)}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (allowRange) setCustomExpanded(v => !v);
            else setPickTarget('single');
          }}
          style={[styles.customBtn, (customExpanded || matchedPreset === null) && styles.customBtnActive]}
        >
          <Text style={[styles.customBtnText, (customExpanded || matchedPreset === null) && styles.customBtnTextActive]}>
            {allowRange ? (customExpanded ? 'Hide calendar ▴' : 'Pick date / range ▾') : 'Pick date'}
          </Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {presets.map(key => {
          const active = matchedPreset === key && !customExpanded;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              onPress={() => applyPreset(key)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{PRESET_LABELS[key]}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {allowRange && customExpanded ? (
        <View style={styles.rangeRow}>
          <Pressable accessibilityRole="button" onPress={() => setPickTarget('from')} style={styles.dateBox}>
            <Text style={styles.dateLabel}>From</Text>
            <Text style={styles.dateVal}>{formatShortDay(from)}</Text>
          </Pressable>
          <Text style={styles.dash}>→</Text>
          <Pressable accessibilityRole="button" onPress={() => setPickTarget('to')} style={styles.dateBox}>
            <Text style={styles.dateLabel}>To</Text>
            <Text style={styles.dateVal}>{formatShortDay(to)}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setPickTarget('single')} style={styles.singleBtn}>
            <Text style={styles.singleBtnText}>Single day</Text>
          </Pressable>
        </View>
      ) : null}

      <DatePickerModal
        disableFuture
        onClose={() => setPickTarget(null)}
        onSelect={handleSelectDate}
        title={
          pickTarget === 'from' ? 'Select start date'
            : pickTarget === 'to' ? 'Select end date'
              : 'Select a date'
        }
        value={pickTarget === 'to' ? to : from}
        visible={pickTarget !== null}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colour.paper,
    borderColor: colour.outline,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
    gap: 8,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  summary: { color: colour.ink, fontSize: 13, fontWeight: '800', flexShrink: 1 },
  customBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colour.outline,
    backgroundColor: colour.white,
  },
  customBtnActive: { backgroundColor: colour.third, borderColor: colour.brand },
  customBtnText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  customBtnTextActive: { color: colour.ink },
  chips: { gap: 6, paddingRight: 4 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colour.outline,
    backgroundColor: colour.white,
  },
  chipActive: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: colour.white },
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 2 },
  dateBox: {
    flex: 1,
    minWidth: 105,
    backgroundColor: colour.white,
    borderWidth: 1,
    borderColor: colour.outline,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  dateLabel: { color: colour.muted, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  dateVal: { color: colour.ink, fontSize: 13, fontWeight: '800', marginTop: 1 },
  dash: { color: colour.muted, fontSize: 14, fontWeight: '800' },
  singleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colour.brand,
    backgroundColor: colour.third,
  },
  singleBtnText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
});
