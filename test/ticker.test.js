const assert = require('assert');
const fs = require('fs');
const path = require('path');
const P = require('../js/parse.js');
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message); } }

const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../css/styles.css'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');

t('ticker uses the same DE comparison as Verlauf', () => {
  assert.ok(app.includes('function tickerPriceClass(s)'));
  assert.ok(app.includes('P.deCompare(hufToEur(s.huf), s.deEur)'));
  assert.ok(app.includes("cmp.kind === 'dearer' || cmp.kind === 'cheaper'"));
  assert.ok(app.includes('class="tickEur'));
  assert.ok(app.includes('function refreshEurs() { renderTicker(); renderHistory(); }'));
});

t('ticker colors mark dearer red and cheaper green', () => {
  assert.ok(css.includes('#tickerInner b.dearer,#tickerInner .tickEur.dearer{color:#ff6b6b}'));
  assert.ok(css.includes('#tickerInner b.cheaper,#tickerInner .tickEur.cheaper{color:#4ade80}'));
  assert.ok(css.includes('#tickerInner b{color:var(--accent2)}'));
});

t('equal cents and missing DE price stay without ticker highlight', () => {
  assert.strictEqual(P.deCompare(1.99, 1.99).kind, 'same');
  assert.strictEqual(P.deCompare(1.994, 1.99).kind, 'same');
  assert.strictEqual(P.deCompare(1.45, null), null);
  assert.strictEqual(P.deCompare(2.29, 1.99).kind, 'dearer');
  assert.strictEqual(P.deCompare(1.45, 1.99).kind, 'cheaper');
});

t('service worker cache version is bumped for the ticker colors', () => {
  assert.ok(sw.includes("const VERSION = 'forint-v1.5.5'"));
});

console.log(`${n - fail}/${n} Tests bestanden`);
process.exit(fail ? 1 : 0);
