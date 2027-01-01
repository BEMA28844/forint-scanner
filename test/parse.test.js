const assert = require('assert');
const P = require('../js/parse.js');
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message); } }
const bp = s => (P.bestPrice(s) || {}).value;

t('space thousands + Ft', () => assert.strictEqual(bp('1 299 Ft'), 1299));
t('dot thousands + Ft', () => assert.strictEqual(bp('1.299 Ft'), 1299));
t('comma dash', () => assert.strictEqual(bp('1299,-'), 1299));
t('HUF suffix', () => assert.strictEqual(bp('549 HUF'), 549));
t('HUF prefix', () => assert.strictEqual(bp('HUF 12 990'), 12990));
t('FT uppercase', () => assert.strictEqual(bp('899 FT'), 899));
t('Ft glued', () => assert.strictEqual(bp('899Ft'), 899));
t('ocr F1', () => assert.strictEqual(bp('2 499 F1'), 2499));
t('nbsp', () => assert.strictEqual(bp('3\u00a0490\u00a0Ft'), 3490));
t('decimals ,00', () => assert.strictEqual(bp('499,00 Ft'), 499));
t('big number on tag', () => assert.strictEqual(bp('Tej 2,8%\n1 L\n349'), 349));
t('unit price ignored', () => assert.strictEqual(bp([{text:'Pick szalámi 899 Ft', height: 40},{text:'Egységár: 4 495 Ft/kg', height: 12}]), 899));
t('unit price only line low', () => assert.strictEqual(bp('2 598 Ft/kg\n1 299 Ft'), 1299));
t('percent ignored', () => assert.strictEqual(bp('-30%\n699 Ft'), 699));
t('none', () => assert.strictEqual(P.bestPrice('Hello world'), null));
t('larger line wins', () => assert.strictEqual(bp([{text:'129', height:10},{text:'1 990', height: 60}]), 1990));
t('manual huf integer', () => assert.strictEqual(P.parseManualHuf('479'), 479));
t('manual huf comma decimal', () => assert.strictEqual(P.parseManualHuf('479,4'), 479));
t('manual huf dot decimal', () => assert.strictEqual(P.parseManualHuf('479.6'), 480));
t('manual huf comma zero', () => assert.strictEqual(P.parseManualHuf('479,00'), 479));
t('manual huf thousands space', () => assert.strictEqual(P.parseManualHuf('1 299'), 1299));
t('manual huf thousands dot', () => assert.strictEqual(P.parseManualHuf('1.299'), 1299));
t('manual huf ft suffix', () => assert.strictEqual(P.parseManualHuf('718 Ft'), 718));
t('manual huf invalid empty', () => assert.strictEqual(P.parseManualHuf(''), null));
t('manual huf invalid text', () => assert.strictEqual(P.parseManualHuf('abc'), null));
t('manual huf invalid zero', () => assert.strictEqual(P.parseManualHuf('0'), null));
t('manual huf invalid negative', () => assert.strictEqual(P.parseManualHuf('-12'), null));
t('manual eur comma', () => assert.deepStrictEqual(P.parseManualEur('1,99'), { ok: true, value: 1.99 }));
t('manual eur dot', () => assert.deepStrictEqual(P.parseManualEur('1.99'), { ok: true, value: 1.99 }));
t('manual eur empty clears', () => assert.deepStrictEqual(P.parseManualEur(''), { ok: true, value: null }));
t('manual eur suffix', () => assert.deepStrictEqual(P.parseManualEur('1,99 €'), { ok: true, value: 1.99 }));
t('manual eur invalid', () => assert.strictEqual(P.parseManualEur('abc').ok, false));
t('manual eur zero', () => assert.strictEqual(P.parseManualEur('0').ok, false));
t('de compare cheaper', () => {
  const c = P.deCompare(1.45, 1.99);
  assert.strictEqual(c.kind, 'cheaper');
  assert.strictEqual(c.diff, -0.54);
  assert.strictEqual(c.pct, -27);
});
t('de compare dearer', () => {
  const c = P.deCompare(2.29, 1.99);
  assert.strictEqual(c.kind, 'dearer');
  assert.strictEqual(c.diff, 0.3);
  assert.strictEqual(c.pct, 15);
});
t('de compare same', () => assert.strictEqual(P.deCompare(1.99, 1.99).kind, 'same'));
t('de compare missing', () => assert.strictEqual(P.deCompare(1.45, null), null));
t('signed eur', () => assert.strictEqual(P.formatSignedEur(-0.54), '-0,54\u00a0€'));
t('signed pct', () => assert.strictEqual(P.formatSignedPct(-27), '-27 %'));
t('formatHuf', () => assert.strictEqual(P.formatHuf(1299), '1\u00a0299\u00a0Ft'));
t('formatEur', () => assert.strictEqual(P.formatEur(3.3189), '3,32\u00a0€'));
t('formatEur thousands', () => assert.strictEqual(P.formatEur(1234.5), '1.234,50\u00a0€'));
t('normName', () => assert.strictEqual(P.normName('Túró Rudi  Pöttyös!'), 'turo rudi pottyos'));

const receipt = `LIDL Magyarország Bt.
1037 Budapest, Montevideo u. 1.
ADÓSZÁM: 12345678-2-44
TEJ 2,8% 1L          B00     349
KENYÉR FEHÉR         B00     599
2 db x 299
TÚRÓ RUDI            C00     598
PAPRIKA KG           B00   1 249
KEDVEZMÉNY                  -100
ÖSSZESEN:                  2 695
BANKKÁRTYA                 2 695
`;
t('receipt items', () => {
  const r = P.parseReceipt(receipt);
  assert.deepStrictEqual(r.items.map(i => [i.name, i.huf]), [['TEJ 2,8% 1L', 349], ['KENYÉR FEHÉR', 599], ['TÚRÓ RUDI', 598], ['PAPRIKA KG', 1249]]);
  assert.strictEqual(r.items[2].qty, 2);
  assert.strictEqual(r.total, 2695);
  assert.strictEqual(r.market, 'Lidl');
  assert.strictEqual(r.discounts.length, 1);
});
t('receipt Ft suffix', () => {
  const r = P.parseReceipt('SPAR\nCOCA COLA 1,75L 649 Ft\nÖSSZESEN 649 Ft');
  assert.deepStrictEqual(r.items.map(i => [i.name, i.huf]), [['COCA COLA 1,75L', 649]]);
  assert.strictEqual(r.market, 'Spar');
});
t('coop receipt lines with tax codes and spaced thousands', () => {
  const text = `NYUGTA
C00 ALGIDA SMILE NEOPOL1800   2 469
C00 MERCI DESSZ. PIROS 250G   2 399
B00 ARANYTALC.NERO VAL.400G   1 999
C00 COOP KAKAOPOR 75G   579
C00 COCA-COLA PET DRS 1.75L   849
E00 VISSZAVALTASI DIJ PET   50
C00 COOP TORTADARA KAK.80G   559
ÖSSZESEN:   8 904 Ft`;
  const r = P.parseReceipt(text);
  assert.deepStrictEqual(r.items.map(i => i.huf), [2469, 2399, 1999, 579, 849, 50, 559]);
  assert.strictEqual(r.items.length, 7);
  assert.strictEqual(r.total, 8904);
  assert.strictEqual(r.sum, 8904);
  assert.strictEqual(r.sumOk, true);
  assert.ok(!/^C00/.test(r.items[0].name));
});
t('receipt OCR noise keeps the seven coop amounts when the price column agrees with the sum', () => {
  const hun = `000 ALGIDA SMILE WEGPOL1800 2 469 !
CD0 MERCI DESSZ, PIROS 2506 2 399
BOD ARANYTÁLC,NÉRŐ VAL. 4006 1 999
C00 CO0P KAKAÓPOR 756 579
C0Ű COCA-COLA PET DRS 1.75. 849
EOD VISSZAVÁLTÁSI DÍJ PET 50
C00 CO0P TORTADÁRA KAK.806 559
SSZESEN ! ő 904 Ft`;
  const parsed = P.parseReceipt(hun);
  const prices = P.parsePriceColumn('2 469\n2 399\n1 999\n979\n849\n50\n559\n8 904 Ft');
  const merged = P.applyReceiptPrices(parsed, prices);
  assert.strictEqual(merged.items.length, 7);
  assert.deepStrictEqual(merged.items.map(i => i.huf), [2469, 2399, 1999, 579, 849, 50, 559]);
  assert.strictEqual(merged.total, 8904);
  assert.strictEqual(merged.sumOk, true);
});
t('receipt OCR tax code noise', () => {
  const r = P.parseReceipt('TEJ 2,85 1L BoO0 - 349\nKENYER FEHER Boo - 599');
  assert.deepStrictEqual(r.items.map(i => [i.name, i.huf]), [['TEJ 2,85 1L', 349], ['KENYER FEHER', 599]]);
});
t('edge-cut number penalised', () => assert.strictEqual(bp([{text:'1 299 Ft', height: 90},{text:'299', height: 99, edge: true}]), 1299));
t('ocr glare O as zero', () => assert.strictEqual(bp('2O37 Ft'), 2037));
t('ocr glare l as one', () => assert.strictEqual(bp('l299 Ft'), 1299));
t('ocr glare question mark', () => assert.strictEqual(bp('?899 Ft'), 899));
t('ocr glare S as five', () => assert.strictEqual(bp('S49 Ft'), 549));
t('repair keeps Ft', () => assert.strictEqual(P.repairShelfOcr('899 Ft'), '899 Ft'));
t('space thousands receipt', () => assert.strictEqual(bp('16 859 Ft'), 16859));
t('dot thousands receipt', () => assert.strictEqual(bp('16.859 Ft'), 16859));
t('comma thousands receipt', () => assert.strictEqual(bp('16,859 Ft'), 16859));
t('plain 16859 Ft', () => assert.strictEqual(bp('16859 Ft'), 16859));
t('space 2 375 Ft', () => assert.strictEqual(bp('2 375 Ft'), 2375));
t('dot dash 2.375,-', () => assert.strictEqual(bp('2.375,-'), 2375));
t('decimal 799,00 Ft', () => assert.strictEqual(bp('799,00 Ft'), 799));
t('cut off line ignored when a full price is present', () => {
  assert.strictEqual(bp([
    { text: '16 859 Ft', height: 80 },
    { text: '16 859 Ft', height: 28, cut: true },
  ]), 16859);
});
t('largest full line wins over a smaller neighbour', () => {
  assert.strictEqual(bp([
    { text: '349 Ft', height: 18 },
    { text: '16 859 Ft', height: 70 },
  ]), 16859);
});
console.log(`${n - fail}/${n} Tests bestanden`);
process.exit(fail ? 1 : 0);
