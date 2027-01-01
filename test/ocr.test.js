const assert = require('assert');
const fs = require('fs');
const path = require('path');
const O = require('../js/ocr.js');
const P = require('../js/parse.js');
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message); } }

function fill(w, h, rgb) {
  const img = O.makeImage(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = 255;
  }
  return img;
}

function paintRect(img, x0, y0, x1, y1, rgb) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2];
    }
  }
}

function meanLuma(img, x0, y0, x1, y1) {
  let s = 0, c = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      s += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
      c++;
    }
  }
  return s / c;
}

t('glare score rises on a blown highlight', () => {
  const clean = fill(40, 20, [180, 180, 180]);
  const glare = fill(40, 20, [180, 180, 180]);
  paintRect(glare, 10, 4, 30, 16, [255, 255, 255]);
  assert.ok(O.glareScore(clean) < 0.01);
  assert.ok(O.glareScore(glare) > 0.2, String(O.glareScore(glare)));
});

t('suppressGlare fills a highlight from neighbouring label pixels', () => {
  const img = fill(48, 24, [40, 40, 40]);
  paintRect(img, 8, 6, 40, 18, [210, 210, 210]);
  paintRect(img, 18, 8, 30, 16, [255, 255, 255]);
  const before = meanLuma(img, 18, 8, 30, 16);
  const after = O.suppressGlare(img);
  const mid = meanLuma(after, 18, 8, 30, 16);
  assert.ok(before > 250, String(before));
  assert.ok(mid < 230, 'glare should drop toward the label, got ' + mid);
  assert.ok(mid > 150, 'label tone should remain, got ' + mid);
});

t('contrast stretch spreads a flat gray crop', () => {
  const img = fill(32, 16, [110, 110, 110]);
  paintRect(img, 0, 0, 16, 16, [90, 90, 90]);
  paintRect(img, 16, 0, 32, 16, [130, 130, 130]);
  const out = O.stretchContrast(img);
  const dark = meanLuma(out, 2, 2, 10, 10);
  const light = meanLuma(out, 20, 2, 28, 10);
  assert.ok(light - dark > 80, 'spread ' + (light - dark));
});

t('adaptive threshold keeps dark digits on a lit label', () => {
  const img = fill(64, 32, [200, 200, 200]);
  paintRect(img, 20, 8, 28, 24, [20, 20, 20]);
  paintRect(img, 0, 0, 64, 6, [255, 255, 255]);
  const bin = O.adaptiveThreshold(O.suppressGlare(img));
  const digit = meanLuma(bin, 21, 10, 27, 22);
  const paper = meanLuma(bin, 40, 12, 50, 22);
  assert.ok(digit < 40, 'digit ' + digit);
  assert.ok(paper > 200, 'paper ' + paper);
});

t('invert turns a dark price light', () => {
  const img = fill(16, 8, [10, 10, 10]);
  const inv = O.invertGray(img);
  assert.ok(meanLuma(inv, 0, 0, 16, 8) > 240);
});

t('min channel keeps the darker ink under a coloured reflection', () => {
  const img = fill(12, 8, [30, 180, 40]);
  const min = O.grayImage(img, 'min');
  assert.ok(Math.abs(min.data[0] - 30) < 1);
});

t('variant plan starts with the plain pass, glare only as fallback', () => {
  const shiny = fill(30, 16, [250, 250, 250]);
  const calm = fill(30, 16, [120, 120, 120]);
  assert.strictEqual(O.variantPlan(shiny)[0], 'plain');
  assert.strictEqual(O.variantPlan(calm)[0], 'plain');
  assert.ok(O.variantPlan(calm).includes('threshold'));
  const rendered = O.renderVariant(shiny, 'threshold');
  assert.strictEqual(rendered.width, 30);
  assert.strictEqual(rendered.height, 16);
  const plain = O.renderVariant(calm, 'plain');
  assert.ok(plain.data[0] > 80 && plain.data[0] < 180);
});

t('best plausible price prefers Ft and agreement across variants', () => {
  const a = P.bestPrice('4 495 Ft/kg');
  const b = P.bestPrice('899 Ft');
  const c = P.bestPrice('899');
  const pick = O.pickBestPrice([{ price: a }, { price: b }, { price: c }]);
  assert.strictEqual(pick.value, 899);
});

t('a confident Ft read is accepted on the first frame', () => {
  const v = O.createVoter({ windowSize: 4, need: 2 });
  assert.strictEqual(v.push({ value: 16859, explicit: true }), 16859);
  assert.ok(O.confidentPrice({ value: 16859, explicit: true, unit: false }));
});

t('a bare number still needs two agreeing frames', () => {
  const v = O.createVoter({ windowSize: 4, need: 2 });
  assert.strictEqual(v.push({ value: 237, explicit: false }), null);
  assert.strictEqual(v.push(null), null);
  assert.strictEqual(v.push({ value: 237, explicit: false }), 237);
  v.reset();
  assert.strictEqual(v.push(199), null);
  assert.strictEqual(v.push(199), 199);
});

t('scan frame is taller and no longer capped by the old max-height', () => {
  const css = fs.readFileSync(path.join(__dirname, '../css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  assert.ok(css.includes('--scan-h:clamp(132px,36%,220px)'));
  assert.ok(css.includes('height:var(--scan-h)'));
  assert.ok(!css.includes('max-height:calc(48% - 128px)'));
  assert.ok(!css.includes('height:20%;max-height:calc(48% - 128px)'));
  assert.ok(app.includes('ForintCrop.mapCoverCrop'));
  assert.ok(app.includes("fr.left - view.left"));
  assert.ok(app.includes('createVoter'));
  assert.ok(app.includes('recognizePrice'));
});

console.log(`${n - fail}/${n} Tests bestanden`);
process.exit(fail ? 1 : 0);
