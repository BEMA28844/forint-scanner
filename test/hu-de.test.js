const assert = require('assert');
const fs = require('fs');
const path = require('path');
const H = require('../js/hu-de.js');
const P = require('../js/parse.js');
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message); } }

const receipt = `LIDL Magyarország Bt.
TEJ 2,8% 1L          349
KENYER FEHER         599
TURO RUDI            598
CSIRKE MELL          1299
ALMA                 499
SOR 0,5L             399
ASVANYVIZ SZENSAVAS  199
VAJ                  899
ZSIROS SERTES KOLBASZ 1290
HABCSÓK EPRES        349
ÖSSZESEN            6840
KÉSZPÉNZ            7000
VISSZAJÁRÓ           160
ÁFA
KEDVEZMÉNY           100
BETÉTDÍJ              50
`;

t('dictionary has a few hundred terms', () => {
  assert.ok(H.dictionarySize >= 200, String(H.dictionarySize));
});

t('sample receipt: common lines offline, rare line not covered', () => {
  const lines = receipt.split(/\n/).map(l => l.replace(/\s+\d[\d .]*$/, '').trim()).filter(l => /[a-z]/i.test(l));
  const rows = lines.map(l => ({ l, t: H.translateLine(l) }));
  const by = (s) => rows.find(r => H.fold(r.l).includes(H.fold(s)));
  assert.strictEqual(by('tej').t.de, 'Milch 2,8% 1l');
  assert.strictEqual(by('tej').t.complete, true);
  assert.strictEqual(by('kenyer').t.de, 'Weißbrot');
  assert.strictEqual(by('csirke').t.de, 'Hähnchenbrust');
  assert.strictEqual(by('asvanyviz').t.de, 'Mineralwasser mit Kohlensäure');
  assert.strictEqual(by('zsiros').t.complete, true);
  assert.strictEqual(by('zsiros').t.de, 'fett Schwein Wurst');
  const rare = by('habcsok');
  assert.strictEqual(rare.t.complete, false);
  assert.ok(rare.t.unknown.length >= 1);
});

t('header terms', () => {
  const h = H.headerLabels(receipt);
  ['Summe', 'Bar', 'Rückgeld', 'MwSt', 'Rabatt', 'Pfand'].forEach(w => assert.ok(h.includes(w), w + ' missing in ' + h.join(',')));
});

t('ocr without accents still matches', () => {
  const t1 = H.translateLine('ZSIRSZEGENY TEJ 1L');
  assert.ok(t1.de.toLowerCase().includes('milch'), t1.de);
  assert.strictEqual(t1.complete, true);
});

t('shelf offers and units', () => {
  const akcio = H.shelfLines('akció -20%');
  assert.strictEqual(akcio.length, 1);
  assert.strictEqual(akcio[0].de, 'Aktion -20%');
  assert.ok(akcio[0].hu.includes('-20%'));
  const kedv = H.shelfLines('kedvezmény');
  assert.strictEqual(kedv[0].de, 'Rabatt');
  const db = H.shelfLines('2 db');
  assert.strictEqual(db[0].de, '2 Stk');
  assert.strictEqual(db[0].hu, '2 db');
  assert.strictEqual(H.shelfLines('2db')[0].de, '2 Stk');
  const kg = H.shelfLines('paprika kg');
  assert.ok(/paprika/i.test(kg[0].de), kg[0].de);
  assert.ok(/\bkg\b/i.test(kg[0].hu));
});

t('prices are stripped and never altered', () => {
  const label = 'CSIRKE MELL FILÉ\n1 299 Ft\nakció -20%\nÁr: 1 299 Ft\nEgységár: 4 495 Ft/kg\n2 db';
  assert.strictEqual(P.bestPrice(label).value, 1299);
  assert.strictEqual(P.bestPrice('1 299 Ft').value, 1299);
  assert.strictEqual(P.bestPrice('499 Ft/kg\n1 299 Ft').value, 1299);
  const rows = H.shelfLines(label);
  const blob = rows.map(r => r.de + '\n' + r.hu).join('\n');
  assert.ok(!/1\s?299|4\s?495|4495/.test(blob), blob);
  assert.ok(rows.some(r => /hähnchenbrustfilet/i.test(r.de)), blob);
  assert.ok(rows.some(r => r.de === 'Aktion -20%'), blob);
  rows.forEach(r => {
    assert.ok(H.digitsPreserved(r.hu, r.de), r.de + ' vs ' + r.hu);
    H.wordsForOnline(r.unknown).forEach(w => assert.ok(!/\d/.test(w), w));
  });
  assert.deepStrictEqual(H.shelfLines('1 299 Ft\n499 Ft/kg\n1299\n-100 Ft'), []);
});

t('product quantities survive, price amounts do not', () => {
  assert.strictEqual(H.stripPricesForShelf('TEJ 2,8% 1L'), 'TEJ 2,8% 1L');
  assert.strictEqual(H.stripPricesForShelf('1 299 Ft'), '');
  assert.strictEqual(H.stripPricesForShelf('499 Ft/kg'), '');
  assert.strictEqual(H.stripPricesForShelf('HUF 12 990'), '');
  assert.strictEqual(H.stripPricesForShelf('akció -20%'), 'akció -20%');
  assert.strictEqual(H.stripPricesForShelf('KEDVEZMÉNY -100'), 'KEDVEZMÉNY');
  assert.strictEqual(H.stripPricesForShelf('Egységár: 4 495 Ft/kg'), 'Egységár');
  const milk = H.shelfLines('TEJ 2,8% 1L\n349 Ft');
  assert.strictEqual(milk.length, 1);
  assert.strictEqual(milk[0].de, 'Milch 2,8% 1l');
  assert.ok(milk[0].de.includes('2,8%') && milk[0].de.includes('1l'));
  assert.ok(!/349/.test(milk[0].de + milk[0].hu));
});

t('online word map cannot inject numbers', () => {
  const de = H.applyWordMap('Habcsók epres', { habcsok: 'Schaumkeks', epres: '3 Stück' });
  assert.ok(de.includes('Schaumkeks'), de);
  assert.ok(de.includes('epres'), de);
  assert.ok(!/\d/.test(de), de);
  assert.deepStrictEqual(H.wordsForOnline(['1299', 'Ft', '2,8%', 'ab', 'Habcsók']), ['Habcsók']);
});

t('price OCR path is unchanged in the app', () => {
  const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.ok(app.includes("tessedit_char_whitelist: '0123456789 .,-FtHUft/kgl%'"));
  assert.ok(app.includes("tessedit_pageseg_mode: '6'"));
  assert.ok(sw.includes("const VERSION = 'forint-v1.6.4'"));
  assert.ok(sw.includes("'js/crop.js'"));
  assert.ok(sw.includes("'js/ocr.js'"));
  assert.ok(html.includes('js/ocr.js'));
  assert.ok(app.includes('ForintCrop.mapCoverCrop'));
  assert.ok(app.includes("('#scanFrame')"));
  assert.ok(!app.includes('el.height * 0.30'));
  assert.ok(app.includes('readShelf(shelfFromCrop(c))'));
  assert.ok(app.includes('recognizePrice(c)'));
});

t('shelf text keeps several lines, drops amounts, stays near 300 characters', () => {
  const sentence = 'Kedves Kövessi Péterné köszönjük szépen a gyors választ heute morgen';
  const block = Array.from({ length: 10 }, (_, i) => sentence + ' ' + i).join('\n');
  const lines = H.shelfTextLines(block);
  assert.ok(lines.length >= 2 && lines.length <= 6, String(lines.length));
  assert.ok(lines.join('\n').length <= 300, String(lines.join('\n').length));
  const priced = H.shelfTextLines('Lakásbiztosítás Hegymagas\nKedves Kövessi Péterné! 12 990 Ft\nKöszönjük szépen a gyors választ.');
  assert.ok(priced.length >= 2, priced.join(' | '));
  assert.ok(!/12\s?990|\bFt\b/i.test(priced.join(' ')), priced.join(' | '));
});

t('sentences go to MyMemory, the dictionary is only the fallback', () => {
  const lines = H.shelfTextLines('Kedves Kövessi Péterné! Köszönjük szépen a gyors választ.');
  assert.ok(lines.length >= 1);
  assert.ok(H.lineNeedsMachine(lines[0]));
  const pending = H.composeShelf(lines, {}, { mode: 'pending' });
  assert.ok(pending.pending.length >= 1);
  assert.strictEqual(pending.note, '');
  assert.ok(pending.show.some(s => s.via === 'pending' && !s.de));
  const offline = H.composeShelf(lines, {}, { mode: 'offline' });
  assert.strictEqual(offline.pending.length, 0);
  assert.strictEqual(offline.note, 'Nur Wörterbuch (offline)');
  assert.ok(offline.show.every(s => s.via === 'dictionary' && s.de));
  const de = 'Sehr geehrte Frau Kövessi! Vielen Dank für die schnelle Antwort.';
  const cache = {};
  cache[H.fold(pending.pending.join('\n'))] = de;
  const hit = H.composeShelf(lines, cache, { mode: 'pending' });
  assert.strictEqual(hit.pending.length, 0);
  assert.strictEqual(hit.note, '');
  assert.ok(hit.show.some(s => s.via === 'online' && s.de === de));
  const milk = H.composeShelf(['TEJ 2,8% 1L'], {}, { mode: 'offline' });
  assert.strictEqual(milk.note, '');
  assert.strictEqual(milk.show[0].de, 'Milch 2,8% 1l');
  assert.strictEqual(milk.pending.length, 0);
  assert.strictEqual(H.lineNeedsMachine('TEJ 2,8% 1L'), false);
});

t('MyMemory answers are checked and can be one block', () => {
  assert.strictEqual(H.acceptMachineTranslation('Kedves', 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.'), null);
  assert.strictEqual(H.acceptMachineTranslation('Kedves', 'Sehr geehrte 1200'), null);
  assert.strictEqual(H.acceptMachineTranslation('Kedves', 'Preis 10 Ft'), null);
  assert.ok(H.acceptMachineTranslation('Kedves Kövessi!', 'Sehr geehrte Kövessi!'));
  assert.deepStrictEqual(H.splitMachineTranslation(['alma', 'tej'], 'Apfel\nMilch'), ['Apfel', 'Milch']);
  assert.strictEqual(H.splitMachineTranslation(['alma', 'tej'], 'Apfel und Milch'), null);
  const block = H.bundleMachineTranslation(
    ['Kedves Kövessi Péterné!', 'Köszönjük szépen.'],
    'Sehr geehrte Frau Kövessi! Vielen Dank.'
  );
  assert.strictEqual(block.mode, 'block');
  assert.ok(block.de.includes('Sehr geehrte'));
  const lines = H.bundleMachineTranslation(['alma', 'tej'], 'Apfel\nMilch');
  assert.strictEqual(lines.mode, 'lines');
  assert.deepStrictEqual(lines.parts, ['Apfel', 'Milch']);
});

t('ocr cleanup restores accents, joins hyphenation and drops noise', () => {
  const joined = H.cleanOcrForShelf('Lakásbiztosí-\ntás a jövő hónap-\ntól él.');
  assert.ok(joined.includes('Lakásbiztosítás'), joined);
  assert.ok(joined.includes('hónaptól'), joined);
  assert.ok(!joined.includes('\n'), joined);
  const restored = H.shelfTextLines('Koszonjuk szepen a gyors valaszt.');
  assert.ok(restored[0].includes('Köszönjük'), restored[0]);
  assert.ok(restored[0].includes('szépen'), restored[0]);
  assert.ok(restored[0].includes('választ'), restored[0]);
  const noise = H.shelfTextLines('A\n|||\nx\nNyitva\n1 299 Ft');
  assert.deepStrictEqual(noise.map(l => H.fold(l)), ['nyitva']);
});

t('menu, sign and letter lines translate further offline', () => {
  const beforeLetter = 'Kedves Kövessi Péterné! Danke szépen a gyors választ.';
  const letter = H.shelfLines('Kedves Kövessi Péterné! Köszönjük szépen a gyors választ.')[0];
  assert.ok(letter.de.includes('Sehr geehrte'), letter.de);
  assert.ok(/vielen Dank/i.test(letter.de), letter.de);
  assert.ok(/schnelle Antwort/i.test(letter.de), letter.de);
  assert.notStrictEqual(letter.de, beforeLetter);
  assert.strictEqual(H.shelfLines('Gulyásleves')[0].de, 'Gulaschsuppe');
  assert.strictEqual(H.shelfLines('Túrós palacsinta')[0].de, 'Quarkpalatschinke');
  const fried = H.shelfLines('Rántott csirkecomb hasábburgonyával')[0].de;
  assert.ok(/paniert/i.test(fried) && /pommes/i.test(fried), fried);
  const sign = H.shelfLines('Nyitva\nHétfőtől péntekig 8-18 óráig\nVasárnap zárva').map(r => r.de);
  assert.ok(sign.some(s => s === 'geöffnet'), sign.join(' | '));
  assert.ok(sign.some(s => /Montag/i.test(s) && /Freitag/i.test(s) && /8-18/.test(s)), sign.join(' | '));
  assert.ok(sign.some(s => /Sonntag/.test(s) && /geschlossen/.test(s)), sign.join(' | '));
});

t('small OCR changes count as the same shelf text', () => {
  const a = 'kedves kovessi peterné koszonjuk szepen a gyors valaszt';
  const b = 'kedves kovessi peterne koszonjuk szepen a gyors valaszt';
  assert.strictEqual(H.nearKey(a, b), true);
  assert.strictEqual(H.nearKey(a, 'tej 2 8 1l'), false);
  assert.strictEqual(H.nearKey(a, a), true);
});

t('translation is sent only after the text is stable', () => {
  const g = H.createTranslateGate({ stableReads: 2, debounceMs: 800, minIntervalMs: 5000 });
  assert.strictEqual(g.observe('a', 0).state, 'unstable');
  assert.strictEqual(g.observe('a', 0).state, 'debounce');
  assert.strictEqual(g.observe('a', 800).state, 'send');
  g.markSent('a', 800);
  assert.strictEqual(g.observe('a', 900).state, 'same');
  assert.strictEqual(g.observe('b', 900).state, 'unstable');
  assert.strictEqual(g.observe('b', 900).state, 'debounce');
  const throttled = g.observe('b', 1700);
  assert.strictEqual(throttled.state, 'throttle');
  assert.ok(throttled.waitMs > 0);
  assert.strictEqual(g.observe('b', 800 + 5000).state, 'send');
  const flicker = H.createTranslateGate({ stableReads: 2, debounceMs: 100, minIntervalMs: 0 });
  flicker.observe('a', 0);
  flicker.observe('b', 50);
  assert.strictEqual(flicker.observe('b', 50).state, 'debounce');
  flicker.markSent('b', 200);
  flicker.forget();
  assert.strictEqual(flicker.observe('b', 300).state, 'unstable');
});

t('deposit and cocoa powder translate on a receipt line', () => {
  assert.ok(/Pfand/.test(H.translateLine('VISSZAVÁLTÁSI DÍJ PET').de));
  assert.ok(/Kakaopulver/.test(H.translateLine('COOP KAKAÓPOR 75G').de));
});

console.log(`${n - fail}/${n} Tests bestanden`);
process.exit(fail ? 1 : 0);
