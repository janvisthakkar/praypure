import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colour, money, parseLinePrice } from './format';

export function PriceField({ label, catalog, value, onChange, compact = false }: {
  label: string;
  catalog: number | null;
  value: string | undefined;
  onChange: (text: string) => void;
  compact?: boolean;
}) {
  const catalogText = catalog == null ? '' : String(catalog);
  const [text, setText] = useState(value?.trim() ? value : catalogText);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (focused) return;
    setText(value?.trim() ? value : catalogText);
  }, [catalogText, focused, value]);
  const parsed = parseLinePrice(text);
  const error = text.trim() && !parsed.ok ? parsed.reason : '';
  const changed = Boolean(value?.trim()) && !(catalog != null && Number(value) === catalog);
  return (
    <View style={compact ? styles.compactBlock : styles.priceBlock}>
      <View style={styles.line}>
        <Text style={styles.meta}>{compact ? 'Price ₹' : `Catalogue ${catalog == null ? 'not set' : money.format(catalog)}`}</Text>
        <TextInput
          accessibilityLabel={`Price for ${label}`}
          keyboardType="decimal-pad"
          onBlur={() => {
            setFocused(false);
            if (!text.trim()) setText(catalogText);
          }}
          onChangeText={next => {
            setText(next);
            const nextParsed = parseLinePrice(next);
            if (!next.trim() || (nextParsed.ok && nextParsed.price != null && catalog != null && nextParsed.price === catalog)) onChange('');
            else onChange(next);
          }}
          onFocus={() => setFocused(true)}
          placeholder={catalogText || 'Price'}
          placeholderTextColor={colour.muted}
          style={[compact ? styles.compactInput : styles.priceInput, changed && styles.priceChanged, error ? styles.priceBad : null]}
          value={text}
        />
        {compact && changed && catalog != null ? <Text style={styles.meta}>was {money.format(catalog)}</Text> : null}
      </View>
      {error ? <Text style={styles.priceError}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  priceBlock: { marginTop: 6, gap: 2 },
  compactBlock: { marginTop: 4, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  meta: { color: colour.muted, fontSize: 13 },
  priceInput: { minHeight: 44, width: 120, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 10, fontSize: 16, paddingHorizontal: 10 },
  compactInput: { minHeight: 38, width: 84, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 8, fontSize: 15, paddingHorizontal: 8 },
  priceChanged: { borderColor: colour.brand, borderWidth: 2 },
  priceBad: { borderColor: colour.error },
  priceError: { color: colour.error, fontSize: 12 },
});
