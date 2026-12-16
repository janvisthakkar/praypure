import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import type { CatalogueItem } from './api';
import { colour, quantityLabel, sellsByDozen } from './format';
import { parseVoiceAlternatives, type VoiceChange, type VoiceSuggestion } from './voiceOrder';
import { Feedback } from './ui';

const LOCALES = [
  {
    id: 'en-IN',
    label: 'English',
    hint: 'Try: “2 box Mogra 100g” or “1 dozen mix 10 sticks dhoop”.',
    extraStrings: ['mix', 'dozen', 'box', 'agarbatti', 'dhoop', 'zipper', 'loose', 'chandan', 'gugal', 'mogra', 'rose', 'oudh', 'musky', 'loban', 'kapur'],
  },
  {
    id: 'hi-IN',
    label: 'Hindi',
    hint: 'बोलें: “2 बॉक्स मोगरा 100 ग्राम” या “1 दर्जन मिक्स 10 स्टिक धूप”.',
    extraStrings: ['बॉक्स', 'दर्जन', 'मिक्स', 'अगरबत्ती', 'धूप', 'मोगरा', 'गुलाब', 'चंदन', 'गुगल', 'ऊद', 'मस्की', 'कपूर', 'लोबान', 'ज़िपर', 'लूज़', 'कप'],
  },
  {
    id: 'gu-IN',
    label: 'Gujarati',
    hint: 'બોલો: “2 બોક્સ મોગરા 100 ગ્રામ” અથવા “1 ડઝન મિક્સ 10 સ્ટિક ધૂપ”.',
    extraStrings: ['બોક્સ', 'ડઝન', 'મિક્સ', 'અગરબત્તી', 'ધૂપ', 'મોગરા', 'ગુલાબ', 'ચંદન', 'ગુગળ', 'ઉદ', 'મસ્કી', 'કપૂર', 'લોબાન', 'ઝિપર', 'લૂઝ', 'કપ'],
  },
] as const;

type LocaleId = (typeof LOCALES)[number]['id'];
const storeOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const VOICE_LOCALE_KEY = 'praypure.voice.locale';

/** Standard clean microphone silhouette (capsule + U-cradle + stem + base), matching WhatsApp / Google style. */
function MicIcon({ color }: { color: string }) {
  return (
    <View style={iconStyles.wrap}>
      <View style={[iconStyles.capsule, { backgroundColor: color }]} />
      <View style={[iconStyles.cradle, { borderColor: color }]} />
      <View style={[iconStyles.stem, { backgroundColor: color }]} />
      <View style={[iconStyles.base, { backgroundColor: color }]} />
    </View>
  );
}

function StopIcon({ color }: { color: string }) {
  return <View style={[iconStyles.stop, { backgroundColor: color }]} />;
}

export function VoiceOrderButton({
  products, language, onApply, onOpenCollection,
}: {
  products: CatalogueItem[];
  language: 'en' | 'gu' | 'hi' | null;
  onApply: (changes: VoiceChange[]) => void;
  onOpenCollection?: (collection: string) => void;
}) {
  const defaultLocale: LocaleId = language === 'gu' ? 'gu-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
  const [listening, setListening] = useState(false);
  const [locale, setLocale] = useState<LocaleId>(defaultLocale);
  const [menu, setMenu] = useState(false);
  const [heard, setHeard] = useState('');
  const [proposal, setProposal] = useState<VoiceChange[]>([]);
  const [suggestions, setSuggestions] = useState<VoiceSuggestion[]>([]);
  const [note, setNote] = useState('');
  const selected = LOCALES.find(item => item.id === locale) ?? LOCALES[0];

  useEffect(() => {
    let live = true;
    SecureStore.getItemAsync(VOICE_LOCALE_KEY, storeOptions).then(saved => {
      if (!live) return;
      if (saved === 'en-IN' || saved === 'hi-IN' || saved === 'gu-IN') setLocale(saved);
    }, () => undefined);
    return () => { live = false; };
  }, []);

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('nomatch', () => {
    setListening(false);
    setNote(`Could not catch that. ${selected.hint}`);
  });
  useSpeechRecognitionEvent('error', event => {
    setListening(false);
    if (event.error === 'aborted') return;
    if (event.error === 'language-not-supported') {
      setNote(`This phone has no ${selected.label} speech recognizer. Install ${selected.label} in Google Voice Typing or switch language.`);
      return;
    }
    if (event.error === 'no-speech' || event.error === 'speech-timeout') {
      setNote(`No speech heard. Tap the mic and speak clearly. ${selected.hint}`);
      return;
    }
    setNote(event.message || 'Could not hear an order. Try again, or use plus and minus.');
  });
  useSpeechRecognitionEvent('result', event => {
    const transcripts = event.results.map(item => item.transcript).filter(Boolean);
    const liveText = transcripts[0] ?? '';
    if (!event.isFinal) {
      setHeard(liveText);
      return;
    }
    const { transcript, parsed } = parseVoiceAlternatives(transcripts, products);
    setHeard(transcript || liveText);
    setProposal(parsed.changes);
    setSuggestions(parsed.suggestions);
    if (parsed.changes.length) {
      setNote(parsed.warnings[0] || 'Check this, then add it. Nothing is booked yet.');
    } else if (parsed.suggestions.length) {
      setNote('Tap a match. Nothing was added.');
    } else {
      setNote(`No product matched. ${selected.hint}`);
    }
  });

  async function chooseLocale(next: typeof LOCALES[number]) {
    setLocale(next.id);
    setMenu(false);
    setNote('');
    void SecureStore.setItemAsync(VOICE_LOCALE_KEY, next.id, storeOptions).catch(() => undefined);
    try {
      const supported = await ExpoSpeechRecognitionModule.getSupportedLocales({});
      const codes = [...supported.locales, ...supported.installedLocales].map(code => code.toLowerCase().replace(/_/g, '-'));
      if (!codes.length) return;
      const prefix = next.id.slice(0, 2);
      const available = codes.some(code => code === next.id.toLowerCase() || code.startsWith(prefix));
      if (!available) setNote(`This phone has no ${next.label} speech recognizer.`);
    } catch {
      // Some older Android builds do not expose locale listing; start() still works.
    }
  }

  async function toggleListen() {
    if (listening) {
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch {
        setListening(false);
      }
      return;
    }
    setProposal([]);
    setSuggestions([]);
    setNote('');
    setHeard('');
    setMenu(false);
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        setNote('Microphone permission is needed to hear an order.');
        return;
      }
      const names = [...new Set(products.map(product => product.collection_name || '').filter(Boolean))];
      const fragrances = [...new Set(products.map(product => product.fragrance).filter(Boolean))];
      const hints = [...new Set([...selected.extraStrings, ...names, ...fragrances])].slice(0, 90);
      ExpoSpeechRecognitionModule.start({
        lang: locale,
        interimResults: true,
        maxAlternatives: 5,
        addsPunctuation: false,
        contextualStrings: hints,
      });
    } catch (error) {
      setListening(false);
      setNote(error instanceof Error ? error.message : 'Voice ordering is not available on this phone yet.');
    }
  }

  function pick(item: VoiceSuggestion) {
    if (item.mix && item.units) {
      setProposal([{ label: item.label, collection: item.collection, units: item.units, dozen: true }]);
      setSuggestions([]);
      setNote('Mix by voice is booked in DZ. Check this, then add it. Nothing is booked yet.');
      return;
    }
    if (item.productId) {
      const dozen = item.dozen ?? sellsByDozen(item.collection);
      const units = item.units ?? (dozen ? 12 : 1);
      setProposal([{ label: item.label, collection: item.collection, units, dozen, productId: item.productId }]);
      setSuggestions([]);
      setNote(item.units ? 'Check this, then add it. Nothing is booked yet.' : 'No quantity was spoken, so this is 1. Check it, then add it.');
      return;
    }
    onOpenCollection?.(item.collection);
    setSuggestions([]);
    setNote(`${item.label} is open. Set the quantity with plus and minus.`);
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.tools}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Order language ${selected.label}`} onPress={() => setMenu(open => !open)} style={styles.lang}>
          <Text style={styles.langText}>{selected.label} ▾</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listening ? 'Stop listening' : 'Speak the order'}
          onPress={() => void toggleListen()}
          style={[styles.mic, listening && styles.micOn]}
        >
          {listening ? <StopIcon color={colour.white} /> : <MicIcon color={colour.white} />}
        </Pressable>
        {listening ? <Text style={styles.listening}>Listening ({selected.label})… tap to stop</Text> : null}
      </View>
      {menu ? (
        <View style={styles.menu}>
          {LOCALES.map(item => (
            <Pressable key={item.id} accessibilityRole="button" onPress={() => void chooseLocale(item)} style={[styles.menuItem, item.id === locale && styles.menuOn]}>
              <Text style={styles.menuText}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {heard ? <Text style={styles.heard}>Heard: {heard}</Text> : null}
      {proposal.map(change => (
        <Text key={`${change.label}-${change.units}`} style={styles.line}>
          {change.label} · {quantityLabel(change.units, change.dozen)}
        </Text>
      ))}
      {suggestions.map(item => (
        <Pressable key={`${item.label}-${item.units ?? 'open'}`} accessibilityRole="button" onPress={() => pick(item)} style={styles.suggest}>
          <Text style={styles.line}>{item.label}{item.units ? ` · ${quantityLabel(item.units, Boolean(item.dozen))}` : ''}</Text>
        </Pressable>
      ))}
      {proposal.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => { onApply(proposal); setProposal([]); setSuggestions([]); setNote('Added to the order. Use plus and minus, then place the order.'); }} style={styles.add}>
          <Text style={styles.addText}>Add to order</Text>
        </Pressable>
      ) : null}
      {note ? <Feedback text={note} /> : null}
    </View>
  );
}

const iconStyles = StyleSheet.create({
  wrap: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  capsule: { width: 7, height: 10.5, borderRadius: 3.5 },
  cradle: { width: 13, height: 6.5, borderBottomLeftRadius: 6.5, borderBottomRightRadius: 6.5, borderLeftWidth: 1.8, borderRightWidth: 1.8, borderBottomWidth: 1.8, marginTop: -4.5 },
  stem: { width: 1.8, height: 2.8 },
  base: { width: 7.5, height: 1.8, borderRadius: 1 },
  stop: { width: 11, height: 11, borderRadius: 2.5 },
});

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  lang: { minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper, alignItems: 'center', justifyContent: 'center' },
  langText: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  mic: { width: 42, height: 42, borderRadius: 21, backgroundColor: colour.brand, alignItems: 'center', justifyContent: 'center' },
  micOn: { backgroundColor: colour.error },
  listening: { color: colour.error, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  menu: { alignSelf: 'flex-start', backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  menuItem: { paddingHorizontal: 12, paddingVertical: 8 },
  menuOn: { backgroundColor: colour.accent },
  menuText: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  heard: { color: colour.muted, fontSize: 13 },
  line: { color: colour.ink, fontSize: 14 },
  suggest: { alignSelf: 'flex-start', backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  add: { alignSelf: 'flex-start', minHeight: 36, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colour.brand, alignItems: 'center', justifyContent: 'center' },
  addText: { color: colour.white, fontSize: 14, fontWeight: '700' },
});
