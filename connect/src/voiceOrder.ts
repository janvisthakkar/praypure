import type { CatalogueItem } from './api';
import { canSwitchUnit, sellsByDozen } from './format';

export type VoiceChange = {
  label: string;
  collection: string;
  units: number;
  dozen: boolean;
  productId?: string;
};

export type VoiceSuggestion = {
  label: string;
  collection: string;
  productId?: string;
  mix?: boolean;
  units?: number;
  dozen?: boolean;
};

export type VoiceParseResult = {
  changes: VoiceChange[];
  suggestions: VoiceSuggestion[];
  unrecognized: string[];
  warnings: string[];
};

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, twentyfive: 25, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  // Transliterated Gujarati & Hindi
  ek: 1, aik: 1, be: 2, bay: 2, do: 2, tran: 3, teen: 3, tin: 3, char: 4, chaar: 4,
  panch: 5, paanch: 5, chha: 6, chhe: 6, che: 6, saat: 7, sat: 7, aath: 8, ath: 8,
  nav: 9, nau: 9, no: 9, das: 10, dus: 10, agiyar: 11, gyarah: 11, bar: 12, baar: 12, barah: 12,
  ter: 13, terah: 13, chaud: 14, chaudah: 14, pandar: 15, pandrah: 15, sol: 16, solah: 16,
  sattar: 17, satrah: 17, adhar: 18, atharah: 18, ognis: 19, unnis: 19,
  vis: 20, vees: 20, bees: 20, bis: 20, pachis: 25, pachees: 25,
  tris: 30, tees: 30, tis: 30, tetrees: 33, tetis: 33, chalis: 40, chaalis: 40,
  pachas: 50, pachaas: 50, saath: 60, sath: 60, siter: 70, sattar70: 70,
  ensi: 80, assi: 80, nevu: 90, nabbe: 90, so: 100, sau: 100,
};

/** Converts Gujarati (૦-૯) and Devanagari (०-९) digits into ASCII 0-9. */
export function normalizeDigits(input: string) {
  return input
    .replace(/[\u0AE6-\u0AEF]/g, ch => String(ch.charCodeAt(0) - 0x0AE6))
    .replace(/[\u0966-\u096F]/g, ch => String(ch.charCodeAt(0) - 0x0966));
}

/**
 * Maps Gujarati script, Devanagari script, and common Indian-English speech recognition
 * mishearings (such as "google" for "gugal" or "chandan" for "ChandanWood") to clean ASCII tokens.
 */
const PHRASE_MAP: [RegExp, string][] = [
  // Multi-word conjunctions & separators first
  [/[;\n]+/g, ' , '],
  [/(?:^|\s)(?:અને|તથા|પછી|और|तथा|फिर|एवं|plus|pachhi|phir)(?=\s|$)/gu, ' , '],

  // Gujarati & Hindi number words -> ASCII digits
  [/(?:^|\s)(?:એક|एक)(?=\s|$)/gu, ' 1 '],
  [/(?:^|\s)(?:બે|दो)(?=\s|$)/gu, ' 2 '],
  [/(?:^|\s)(?:ત્રણ|तीन)(?=\s|$)/gu, ' 3 '],
  [/(?:^|\s)(?:ચાર|चार)(?=\s|$)/gu, ' 4 '],
  [/(?:^|\s)(?:પાંચ|पांच|पाँच)(?=\s|$)/gu, ' 5 '],
  [/(?:^|\s)(?:છ|छह|छः|छ)(?=\s|$)/gu, ' 6 '],
  [/(?:^|\s)(?:સાત|सात)(?=\s|$)/gu, ' 7 '],
  [/(?:^|\s)(?:આઠ|आठ)(?=\s|$)/gu, ' 8 '],
  [/(?:^|\s)(?:નવ|नौ|नव)(?=\s|$)/gu, ' 9 '],
  [/(?:^|\s)(?:દસ|દશ|दस)(?=\s|$)/gu, ' 10 '],
  [/(?:^|\s)(?:અગિયાર|ग्यारह)(?=\s|$)/gu, ' 11 '],
  [/(?:^|\s)(?:બાર|बारह)(?=\s|$)/gu, ' 12 '],
  [/(?:^|\s)(?:તેર|तेरह)(?=\s|$)/gu, ' 13 '],
  [/(?:^|\s)(?:ચૌદ|चौदह)(?=\s|$)/gu, ' 14 '],
  [/(?:^|\s)(?:પંદર|पंद्रह|पन्द्रह)(?=\s|$)/gu, ' 15 '],
  [/(?:^|\s)(?:સોળ|सोलह)(?=\s|$)/gu, ' 16 '],
  [/(?:^|\s)(?:સત્તર|सत्रह)(?=\s|$)/gu, ' 17 '],
  [/(?:^|\s)(?:અઢાર|अठारह)(?=\s|$)/gu, ' 18 '],
  [/(?:^|\s)(?:ઓગણીસ|उन्नीस)(?=\s|$)/gu, ' 19 '],
  [/(?:^|\s)(?:વીસ|વિસ|बीस)(?=\s|$)/gu, ' 20 '],
  [/(?:^|\s)(?:પચ્ચીસ|પચીસ|पच्चीस)(?=\s|$)/gu, ' 25 '],
  [/(?:^|\s)(?:ત્રીસ|ત્રિસ|तीस)(?=\s|$)/gu, ' 30 '],
  [/(?:^|\s)(?:તેત્રીસ|તૈત્રીસ|तैंतीस|तेतीस)(?=\s|$)/gu, ' 33 '],
  [/(?:^|\s)(?:ચાલીસ|ચાલિસ|चालीस)(?=\s|$)/gu, ' 40 '],
  [/(?:^|\s)(?:પચાસ|पचास)(?=\s|$)/gu, ' 50 '],
  [/(?:^|\s)(?:સાઠ|साठ)(?=\s|$)/gu, ' 60 '],
  [/(?:^|\s)(?:સિત્તેર|सत्तर)(?=\s|$)/gu, ' 70 '],
  [/(?:^|\s)(?:એંસી|अस्सी)(?=\s|$)/gu, ' 80 '],
  [/(?:^|\s)(?:નેવું|નેવુ|नब्बे)(?=\s|$)/gu, ' 90 '],
  [/(?:^|\s)(?:સો|સૌ|सौ)(?=\s|$)/gu, ' 100 '],

  // Units in Gujarati & Hindi
  [/(?:બોક્સ|બોક્ષ|બોકસ|બૉક્સ|ડબ્બા|ડબ્બો|ડબા|ડબો|પેકેટ|પીસ|बॉक्स|बाक्स|बक्सा|डिब्बा|डब्बा|पैकेट|पीस)/gu, ' box '],
  [/(?:ડઝન|દર્જન|ડર્જન|दर्जन|डज़न|डजन)/gu, ' dozen '],

  // Mix in Gujarati & Hindi
  [/(?:મિક્સ|મિકસ|મિક્ષ|मिक्स|मिक्स्ड|miks|mixed)/giu, ' mix '],

  // Pack / collection words in Gujarati & Hindi
  [/(?:ગ્રામ|ગ્રા|ग्राम|ग्रैम)/gu, ' g '],
  [/(?:સ્ટિક્સ|સ્ટિક|સ્ટીક્સ|સ્ટીક|સળી|કડી|स्टिक्स|स्टिक|स्टीक|काड़ी|तीली)/gu, ' stick '],
  [/(?:કપ્સ|કપ|कप्स|कप)/gu, ' cup '],
  [/(?:અગરબત્તી|અગરબતી|અગરબતિ|બત્તી|अगरबत्ती|अगरबती|बत्ती|agarbati|aggarbatti|agarbathi|incense)/giu, ' agarbatti '],
  [/(?:ધૂપબત્તી|ધૂપ|ધુપ|धूपबत्ती|धूप|धुप|dhup|doop|dup)/giu, ' dhoop '],
  [/(?:લૂઝ|લુઝ|છૂટા|છુટા|ખુલ્લા|लूज़|लूज|खुला|खुले|luz|lus|khula|chhuta)/giu, ' loose '],
  [/(?:ઝિપર|ઝીપર|જીપર|જિપર|ઝિપ|પાઉચ|ज़िपर|जिपर|ज़िप|जिप|पाउच|jipper|jip|zip|pouch)/giu, ' zipper '],

  // Compound fragrances FIRST (before single-word fragrance replacements)
  [/(?:કેસર\s*ચંદન|केसर\s*चंदन|kesar\s*chandan|kesar)/giu, ' kesar chandan '],
  [/(?:કસ્તુરી\s*મસ્ક|કસ્તૂરી\s*મસ્ક|કસ્તુરી|કસ્તૂરી|कस्तूरी\s*मस्क|कस्तूरी|कस्तुरी|kasturi\s*musk|kastoori\s*musk|kasturi|kastoori)/giu, ' kasturi musk '],
  [/(?:કપૂર\s*ગુગળ|કપુર\s*ગુગળ|કપૂર\s*ગુગલ|કપૂર|કપુર|कपूर\s*गुगल|कपूर\s*गूगल|कपूर|kapoor\s*gugal|kapoor\s*google|kapur\s*google|kapoor|kapur|camphor)/giu, ' kapur gugal '],
  [/(?:અફઘાની\s*લોબાન|અફગાની\s*લોબાન|લોબાન|લુબાન|अफगानी\s*लोबान|अफ़गानी\s*लोबान|लोबान|लोभान|afgani\s*loban|loban|lobaan|luban)/giu, ' afghani loban '],
  [/(?:ગૌ\s*નિર્મળ|ગૌ\s*નિર્મલ|ગૌનિર્મલ|નિર્મળ|નિર્મલ|गौ\s*निर्मल|गौनिर्मल|गो\s*निर्मल|निर्मल|gounirmal|go\s*nirmal|gao\s*nirmal|nirmal)/giu, ' gau nirmal '],
  [/(?:ગોલ્ડન\s*એમ્બર|ગોલ્ડન\s*અંબર|એમ્બર|અંબર|गोल्डन\s*एम्बर|गोल्डन\s*अंबर|एम्बर|अंबर|golden\s*ambar|amber|ambar)/giu, ' golden amber '],
  [/(?:રોયલ\s*બ્લિસ|રોયલ|બ્લિસ|रॉयल\s*ब्लिस|रॉयल|ब्लिस|royal\s*bliss|royal|bliss)/giu, ' royal bliss '],

  // 3 in 1 / 4 in 1 (English, Gujarati, Hindi)
  [/(?:3\s*(?:in|ઇન|इन)\s*1|3in1|three\s*in\s*one|teen\s*in\s*one|tran\s*in\s*one)/giu, ' 3 in 1 '],
  [/(?:4\s*(?:in|ઇન|इन)\s*1|4in1|four\s*in\s*one|char\s*in\s*one)/giu, ' 4 in 1 '],

  // Single-word fragrances (Gujarati, Hindi, and common ASR mishearings)
  [/(?:ચંદન\s*વુડ|ચંદનવુડ|ચંદન|સેન્ડલ\s*વુડ|સેન્ડલ|चंदन\s*वुड|चंदनवुड|चंदन|चन्दन|सैंडल\s*वुड|सैंडल|chandan\s*wood|chandanwood|sandal\s*wood|sandalwood|sandal|\bchandan\b)/giu, ' chandanwood '],
  [/(?:ગુગળ|ગૂગળ|ગુગ્ગળ|ગુગલ|ગૂગલ|गुगल|गूगल|गुग्गल|गुग्गुल|\bguggal\b|\bguggul\b|\bgoogle\b|\bgoogal\b|\bgogal\b)/giu, ' gugal '],
  [/(?:મોગરાં|મોગરા|મોગરો|मोगरा|मोगरे|चमेली|\bmogara\b|\bmogro\b|\bjasmine\b)/giu, ' mogra '],
  [/(?:ગુલાબ|રોઝ|રોજ|गुलाब|रोज़|रोज|\bgulab\b|\bgulaab\b|\broj\b)/giu, ' rose '],
  [/(?:મસ્કી|મસ્કિ|મસ્ક|मस्की|मस्क|\bmaski\b|\bmusk\b)/giu, ' musky '],
  [/(?:ઊદ|ઉદ|ઔદ|ઊધ|ઉધ|ऊद|उद|औद|ऊध|\boud\b|\budh\b|\booth\b|\bwood\b)/giu, ' oudh '],

  // Keep "kesar chandan" and "kasturi musk" intact after chandan/musk rules
  [/\bkesar\s+chandanwood\b/g, 'kesar chandan'],
  [/\bkasturi\s+musky\b/g, 'kasturi musk'],
];

const UNIT = 'boxes|box|bax|baksa|dabba|daba|dabbo|dibba|packet|pkt|pack|dozen|dozens|darjan|darjen|dazan|dajan|dz|dzn';
const NUMBER = `\\d{1,6}|${Object.keys(WORDS).join('|')}`;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function transliterate(raw: string) {
  let text = normalizeDigits(raw).toLowerCase();
  // Separate attached pack units like "100g", "90gm", "10sticks", "12cups", "2box", "1dz"
  text = text.replace(/(\d+)(g|gm|gms|gram|grams|sticks?|cups?|boxes?|box|dz|dzn|dozen)\b/gi, '$1 $2');
  for (const [pattern, replacement] of PHRASE_MAP) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, ' ').trim();
}

function mentions(clause: string, phrase?: string | null) {
  const text = (phrase ?? '').toLowerCase().trim();
  if (text.length < 3) return false;
  const pattern = escapeRegExp(text);
  if (text.includes(' ')) return new RegExp(pattern).test(clause);
  return new RegExp(`\\b${pattern}\\b`).test(clause);
}

/** Pack sizes and fragrance names like "3 in 1" live in the product name. They are not an order quantity. */
function stripProductSizes(clause: string) {
  return clause
    .replace(/\b(?:ten|das|10)\s*sticks?\b/g, ' ')
    .replace(/\b(?:hundred|sau|so|100)\s*(?:g|gm|gms|gram|grams)\b/g, ' ')
    .replace(/\b(?:thirty[\s-]*three|tetrees|tetis|33)\s*sticks?\b/g, ' ')
    .replace(/\b(?:twelve|barah|12|bar)\s*cups?\b/g, ' ')
    .replace(/\b(?:ninety|nabbe|nevu|90)\s*(?:g|gm|gms|gram|grams)\b/g, ' ')
    .replace(/\b[34]\s*in\s*1\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readCount(raw: string) {
  const word = raw.toLowerCase();
  if (/^\d+$/.test(word)) return Number(word);
  return WORDS[word] ?? null;
}

function readQuantity(clause: string): { count: number; dozen: boolean; box: boolean; explicit: boolean } | null {
  const stripped = stripProductSizes(clause);
  const pair = new RegExp(`\\b(${NUMBER})\\s*(${UNIT})\\b|\\b(${UNIT})\\s*(${NUMBER})\\b`);
  const match = stripped.match(pair);
  if (match) {
    const count = readCount(match[1] || match[4] || '');
    const unit = (match[2] || match[3] || '').toLowerCase();
    if (count != null && count >= 1 && count <= 100_000) {
      return {
        count,
        dozen: /dozen|darjan|darjen|dazan|dajan|^dz$|^dzn$/.test(unit),
        box: /box|bax|baksa|dabba|daba|dabbo|dibba|packet|pkt|pack/.test(unit),
        explicit: true,
      };
    }
  }
  // Fallback: a standalone spoken number (without "box"/"dozen") after stripping pack sizes like 100g / 10 stick / 3 in 1
  const bareMatches = [...stripped.matchAll(new RegExp(`\\b(${NUMBER})\\b`, 'g'))];
  for (const bare of bareMatches) {
    const word = bare[1].toLowerCase();
    // Ignore "do" when it is more likely "dhoop" unless followed by a product without dhoop
    if (word === 'do' && !/\bdhoop\b/.test(stripped)) continue;
    const count = readCount(word);
    // Skip pack-size numbers (10, 12, 33, 90, 100) if they weren't paired with an explicit unit,
    // because people often say "100 agarbatti" or "90 zipper" meaning the pack size.
    if (count != null && count >= 1 && count <= 10_000 && ![10, 12, 33, 90, 100].includes(count)) {
      return { count, dozen: false, box: false, explicit: false };
    }
  }
  return null;
}

function doIsQuantity(clause: string) {
  const stripped = stripProductSizes(clause);
  return new RegExp(`\\bdo\\s*(?:${UNIT})\\b|\\b(?:${UNIT})\\s*do\\b`).test(stripped);
}

function normalizeClause(clause: string, keepDo: boolean) {
  let text = clause.toLowerCase()
    .replace(/\bten\b/g, '10')
    .replace(/\bhundred\b|\bsau\b|\bso\b/g, '100')
    .replace(/\bthirty[\s-]*three\b|\btetrees\b|\btetis\b/g, '33')
    .replace(/\btwelve\b|\bbarah\b/g, '12')
    .replace(/\bninety\b|\bnabbe\b|\bnevu\b/g, '90')
    .replace(/\bgrams?\b|\bgms?\b/g, 'g')
    .replace(/\bsticks\b/g, 'stick')
    .replace(/\bcups\b/g, 'cup')
    .replace(/\bdhup\b|\bdoop\b|\bdhoop\b|\bdup\b/g, 'dhoop');
  if (!keepDo) text = text.replace(/\bdo\b/g, 'dhoop');
  return text;
}

function fuzzyDhoop(clause: string) {
  return /\bdo\b/.test(clause) && !/\bdhoop\b|\bdhup\b|\bdoop\b|\bdup\b/.test(clause) && !doIsQuantity(clause);
}

function nameTokens(name: string) {
  return [...new Set(normalizeClause(name, true).split(/[^a-z0-9]+/).filter(token => token.length > 1 || /^\d+$/.test(token)))]
    .filter(token => !['box', 'gram'].includes(token));
}

function scoreName(name: string, clause: string) {
  let hits = 0;
  for (const token of nameTokens(name)) {
    if (new RegExp(`\\b${escapeRegExp(token)}\\b`).test(clause)) hits += token.length > 2 ? 2 : 1;
  }
  return hits;
}

function tenStickNames(names: string[], clause: string) {
  if (!/\b10\b/.test(clause) || !/\bstick/.test(clause)) return [];
  return names.filter(name => {
    const normalized = normalizeClause(name, true);
    return /\b10\b/.test(normalized) && /\bstick/.test(normalized);
  });
}

function decisiveCollection(names: string[], clause: string) {
  const ten = tenStickNames(names, clause);
  const pool = ten.length ? ten : names;
  const ranked = pool
    .map(name => ({ name, score: scoreName(name, clause) }))
    .filter(item => item.score >= 2)
    .sort((a, b) => b.score - a.score);
  if (!ranked.length) return null;
  if (ranked.length === 1) return ranked[0].score >= (ten.length ? 2 : 4) ? ranked[0].name : null;
  if (ranked[0].score >= ranked[1].score + 2 && ranked[0].score >= 4) return ranked[0].name;
  return null;
}

function candidateCollections(names: string[], clause: string) {
  const ten = tenStickNames(names, clause);
  const pool = ten.length ? ten : names;
  const ranked = pool
    .map(name => ({ name, score: scoreName(name, clause) }))
    .filter(item => item.score >= 2)
    .sort((a, b) => b.score - a.score);
  if (!ranked.length) return ten;
  const best = ranked[0].score;
  return ranked.filter(item => item.score >= best - 1).slice(0, 6).map(item => item.name);
}

function storedUnits(collection: string, count: number, spoken: { dozen: boolean; box: boolean }, mix: boolean) {
  if (mix) return { units: count * 12, dozen: true };
  if (canSwitchUnit(collection)) {
    const dozen = spoken.dozen || (!spoken.box && sellsByDozen(collection));
    return { units: dozen ? count * 12 : count, dozen };
  }
  const dozen = spoken.dozen || (sellsByDozen(collection) && !spoken.box);
  return { units: dozen ? count * 12 : count, dozen };
}

function collectionName(product: CatalogueItem) {
  return product.collection_name || 'Other';
}

/** Splits spoken multi-item orders even when the speaker omits "and" between "<qty> <unit> <item>" chunks. */
function splitClauses(normalized: string) {
  const rough = normalized.split(/\band\b|,|\baur\b|\bane\b/).map(part => part.trim()).filter(Boolean);
  const qtyStart = new RegExp(`(?<=\\S)\\s+(?=(?:${NUMBER})\\s*(?:${UNIT})\\b)`, 'g');
  const out: string[] = [];
  for (const part of rough) {
    const sub = part.split(qtyStart).map(s => s.trim()).filter(Boolean);
    if (sub.length > 1) {
      // Only split if the first chunk already has words beyond just a product prefix
      let current = sub[0];
      for (let i = 1; i < sub.length; i += 1) {
        if (readQuantity(current)) {
          out.push(current);
          current = sub[i];
        } else {
          current = `${current} ${sub[i]}`;
        }
      }
      if (current) out.push(current);
    } else {
      out.push(part);
    }
  }
  return out;
}

export function parseVoiceOrder(transcript: string, products: CatalogueItem[]): VoiceParseResult {
  const names = [...new Set(products.map(collectionName))];
  const prepared = transliterate(transcript);
  const clauses = splitClauses(prepared);
  const changes: VoiceChange[] = [];
  const suggestions: VoiceSuggestion[] = [];
  const unrecognized: string[] = [];
  const warnings: string[] = [];

  for (const clause of clauses) {
    const quantity = readQuantity(clause);
    const fuzzy = fuzzyDhoop(clause);
    const spoken = normalizeClause(clause, doIsQuantity(clause));
    const mixWord = /\bmix\b/.test(spoken);
    const family = candidateCollections(names, spoken);
    const inFamily = family.length ? products.filter(product => family.includes(collectionName(product))) : products;
    const fragranceHits = inFamily.filter(product => mentions(spoken, product.fragrance));
    const hits = fragranceHits.length ? fragranceHits : (family.length ? [] : products.filter(product => mentions(spoken, product.fragrance)));

    if (!quantity) {
      const rows = rowsFor(hits, family, null, false);
      if (rows.length) suggestions.push(...rows);
      else unrecognized.push(clause);
      continue;
    }

    if (!fuzzy && hits.length === 1) {
      const product = hits[0];
      const collection = collectionName(product);
      const stored = storedUnits(collection, quantity.count, quantity, false);
      changes.push({
        label: `${product.fragrance} · ${collection}`,
        collection,
        units: stored.units,
        dozen: stored.dozen,
        productId: product.id,
      });
      continue;
    }

    if (!fuzzy && hits.length > 1) {
      suggestions.push(...rowsFor(hits, [], quantity, false));
      continue;
    }

    const decided = fuzzy ? null : decisiveCollection(names, spoken);
    if (decided && (mixWord || hits.length === 0)) {
      const stored = storedUnits(decided, quantity.count, quantity, true);
      changes.push({ label: `Mix ${decided}`, collection: decided, units: stored.units, dozen: true });
      if (!quantity.dozen) warnings.push('Mix is dozens only.');
      continue;
    }

    const offerMix = mixWord || quantity.dozen;
    const rows = rowsFor(hits, family, quantity, offerMix);
    if (rows.length) suggestions.push(...rows);
    else unrecognized.push(clause);
  }

  return {
    changes,
    suggestions: dedupeSuggestions(suggestions).slice(0, 8),
    unrecognized,
    warnings: [...new Set(warnings)],
  };
}

/** Evaluates all ASR alternative transcripts and picks the one with the strongest product match. */
export function parseVoiceAlternatives(transcripts: string[], products: CatalogueItem[]) {
  const unique = [...new Set(transcripts.map(t => t.trim()).filter(Boolean))];
  if (!unique.length) return { transcript: '', parsed: parseVoiceOrder('', products) };
  let bestTranscript = unique[0];
  let bestParsed = parseVoiceOrder(unique[0], products);
  let bestScore = resultScore(bestParsed);

  for (let i = 1; i < unique.length; i += 1) {
    const parsed = parseVoiceOrder(unique[i], products);
    const score = resultScore(parsed);
    if (score > bestScore) {
      bestScore = score;
      bestTranscript = unique[i];
      bestParsed = parsed;
    }
  }
  return { transcript: bestTranscript, parsed: bestParsed };
}

function resultScore(result: VoiceParseResult) {
  return result.changes.length * 10 + result.suggestions.length * 3 - result.unrecognized.length * 2;
}

function rowsFor(
  hits: CatalogueItem[],
  collections: string[],
  quantity: { count: number; dozen: boolean; box: boolean } | null,
  offerMix: boolean,
) {
  const rows: VoiceSuggestion[] = [];
  for (const product of hits.slice(0, 8)) {
    const collection = collectionName(product);
    const stored = quantity ? storedUnits(collection, quantity.count, quantity, false) : undefined;
    rows.push({
      label: `${product.fragrance} · ${collection}`,
      collection,
      productId: product.id,
      units: stored?.units,
      dozen: stored?.dozen,
    });
  }
  if (hits.length) return rows;
  for (const collection of collections.slice(0, 6)) {
    if (offerMix && quantity) {
      const stored = storedUnits(collection, quantity.count, quantity, true);
      rows.push({ label: `Mix · ${collection}`, collection, mix: true, units: stored.units, dozen: true });
    }
    rows.push({ label: collection, collection });
  }
  return rows;
}

function dedupeSuggestions(rows: VoiceSuggestion[]) {
  const seen = new Set<string>();
  return rows.filter(row => {
    const key = `${row.productId ?? ''}|${row.mix ? 'mix' : ''}|${row.collection}|${row.units ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
