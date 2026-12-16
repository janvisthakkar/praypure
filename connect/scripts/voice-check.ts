import type { CatalogueItem } from '../src/api';
import { canSwitchUnit, chargeForLine, lineUnitFor, mixByDozen, parseLinePrice, sellsByDozen } from '../src/format';
import { parseVoiceOrder } from '../src/voiceOrder';

const products: CatalogueItem[] = [
  item('1', '10 Sticks Dhoop', 'Rose'),
  item('2', '10 Sticks Dhoop', 'Jasmine'),
  item('3', '10 Sticks Loose Agarbatti', 'Sandal'),
  item('4', '100 g Agarbatti', 'Rose'),
  item('5', '100 g Dhoop', 'Mogra'),
  item('6', '33 Sticks Agarbatti', 'Kevda'),
  item('7', '12 Cup Dhoop', 'Loban'),
  item('8', '90 g Loose Dhoop', 'Chandan'),
];

function item(id: string, collection_name: string, fragrance: string): CatalogueItem {
  return { id, sku: id, collection_name, fragrance, mrp: 10, unit_price: 8 };
}

function assert(name: string, condition: boolean) {
  if (!condition) {
    console.error('FAIL', name);
    process.exitCode = 1;
  } else {
    console.log('ok', name);
  }
}

const fuzzy = parseVoiceOrder('ten sticks do', products);
assert('ten sticks do adds nothing', fuzzy.changes.length === 0);
assert('ten sticks do suggests dhoop', fuzzy.suggestions.some(row => row.collection === '10 Sticks Dhoop'));
assert('ten sticks do suggests loose agarbatti', fuzzy.suggestions.some(row => row.collection === '10 Sticks Loose Agarbatti'));
assert('ten sticks do does not invent 10 dozen', fuzzy.suggestions.every(row => row.units == null || row.units === 0));
assert('ten sticks do skips other sizes', fuzzy.suggestions.every(row => !/100|33|12 cup|90 g/i.test(row.collection)));

const fuzzyQty = parseVoiceOrder('2 box ten sticks do', products);
assert('fuzzy 2 box does not auto-add', fuzzyQty.changes.length === 0 && fuzzyQty.suggestions.length > 0);

const heard = parseVoiceOrder('ten sticks dhoop', products);
assert('ten sticks dhoop adds nothing', heard.changes.length === 0);

const boxed = parseVoiceOrder('2 box rose 10 sticks dhoop', products);
assert('2 box rose is one line', boxed.changes.length === 1 && boxed.suggestions.length === 0);
assert('2 box rose is 2 boxes', boxed.changes[0]?.units === 2 && boxed.changes[0]?.dozen === false && boxed.changes[0]?.productId === '1');

const dozen = parseVoiceOrder('one dozen mix ten sticks dhoop', products);
assert('mix dozen is one line', dozen.changes.length === 1);
assert('mix is 1 dozen stored as 12', dozen.changes[0]?.units === 12 && dozen.changes[0]?.dozen === true && !dozen.changes[0]?.productId);

const gram = parseVoiceOrder('2 box rose 100 g agarbatti', products);
assert('100 g is not the quantity', gram.changes.length === 1 && gram.changes[0]?.units === 2 && gram.changes[0]?.productId === '4');

const cup = parseVoiceOrder('3 box loban 12 cup dhoop', products);
assert('12 cup is not the quantity', cup.changes.length === 1 && cup.changes[0]?.units === 3 && cup.changes[0]?.productId === '7');

const ek = parseVoiceOrder('ek box sandal', products);
assert('ek box uses the fragrance', ek.changes.length === 1 && ek.changes[0]?.units === 1 && ek.changes[0]?.productId === '3');

assert('mix is dozens', mixByDozen('100 g Agarbatti') && mixByDozen('10 Sticks Dhoop'));
assert('10 sticks dhoop can switch and defaults to box', canSwitchUnit('10 Sticks Dhoop') && lineUnitFor('10 Sticks Dhoop') === 'box');
assert('10 sticks loose agarbatti can switch', canSwitchUnit('10 Sticks Loose Agarbatti') && !sellsByDozen('10 Sticks Loose Agarbatti'));
assert('100 g stays boxes', !canSwitchUnit('100 g Agarbatti') && !sellsByDozen('100 g Agarbatti') && !sellsByDozen('100 g Dhoop'));
assert('33, 12 cup, 90 g stay boxes', !sellsByDozen('33 Sticks Agarbatti') && !sellsByDozen('12 Cup Dhoop') && !sellsByDozen('90 g Loose Dhoop'));
assert('those products cannot switch', !canSwitchUnit('33 Sticks Agarbatti') && !canSwitchUnit('12 Cup Dhoop') && !canSwitchUnit('90 g Loose Dhoop') && !canSwitchUnit('100 g Dhoop'));

const blank = parseLinePrice('  ');
assert('blank price resets', blank.ok && blank.price == null);
const priced = parseLinePrice('12.50');
assert('typed price is kept', priced.ok && priced.price === 12.5);
assert('negative price is rejected', !parseLinePrice('-1').ok);
assert('empty word is rejected', !parseLinePrice('abc').ok);
assert('too many decimals are rejected', !parseLinePrice('1.234').ok);
const same = chargeForLine(80, '');
assert('blank uses catalogue', same.ok && same.price === 80);
const edited = chargeForLine(80, '70');
assert('typed price replaces catalogue for this line', edited.ok && edited.price === 70);
