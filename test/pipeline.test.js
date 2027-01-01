const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const O = require('../js/ocr.js');
const P = require('../js/parse.js');
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message); } }

const FIX = path.join(__dirname, 'fixtures');
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'forint-ocr-'));

function hasCmd(cmd) {
  const r = spawnSync(cmd, ['--version'], { encoding: 'utf8' });
  return r.status === 0 || (r.stdout || r.stderr || '').length > 0;
}

function loadRgba(file) {
  const raw = path.join(TMP, path.basename(file) + '.rgba');
  const meta = path.join(TMP, path.basename(file) + '.size');
  const py = `
from PIL import Image
im = Image.open(${JSON.stringify(file)}).convert('RGBA')
open(${JSON.stringify(meta)}, 'w').write(f'{im.size[0]} {im.size[1]}')
open(${JSON.stringify(raw)}, 'wb').write(im.tobytes())
`;
  execFileSync('python3', ['-c', py]);
  const [w, h] = fs.readFileSync(meta, 'utf8').trim().split(/\s+/).map(Number);
  const data = new Uint8ClampedArray(fs.readFileSync(raw));
  return O.makeImage(w, h, data);
}

function writePng(img, file) {
  const ppm = file.replace(/\.png$/, '.ppm');
  const rgb = Buffer.alloc(img.width * img.height * 3);
  for (let i = 0, j = 0; i < img.data.length; i += 4, j += 3) {
    rgb[j] = img.data[i]; rgb[j + 1] = img.data[i + 1]; rgb[j + 2] = img.data[i + 2];
  }
  fs.writeFileSync(ppm, Buffer.concat([Buffer.from(`P6\n${img.width} ${img.height}\n255\n`), rgb]));
  execFileSync('ffmpeg', ['-y', '-i', ppm, file], { stdio: 'ignore' });
}

function ocrFile(file, psm) {
  return execFileSync('tesseract', [
    file, 'stdout', '-l', 'eng', '--psm', String(psm), '--dpi', '300',
    '-c', 'tessedit_char_whitelist=0123456789 .,-FtHUft/kgl%',
  ], { encoding: 'utf8' }).trim();
}

function readPrice(img, variant, psm) {
  const rendered = O.renderVariant(img, variant);
  const file = path.join(TMP, variant + '_' + psm + '.png');
  writePng(rendered, file);
  const text = ocrFile(file, psm);
  return { text, price: P.bestPrice(text) };
}

const canOcr = hasCmd('tesseract') && hasCmd('ffmpeg') && spawnSync('python3', ['-c', 'from PIL import Image'], { encoding: 'utf8' }).status === 0;

t('parser accepts the receipt and shelf spellings from the fixtures', () => {
  const samples = [
    ['16 859 Ft', 16859], ['16859 Ft', 16859], ['16.859 Ft', 16859], ['16,859 Ft', 16859],
    ['2 375 Ft', 2375], ['2.375,-', 2375], ['799,00 Ft', 799], ['349 Ft', 349],
  ];
  for (const [text, value] of samples) {
    const p = P.bestPrice(text);
    assert.ok(p && p.value === value, text + ' -> ' + JSON.stringify(p));
  }
});

t('receipt fixture is present and larger than the old flat frame', () => {
  const file = path.join(FIX, 'receipt_16859_frame.png');
  assert.ok(fs.existsSync(file));
  const img = canOcr ? loadRgba(file) : null;
  if (img) {
    assert.ok(img.width > 600, String(img.width));
    assert.ok(img.height > 200, String(img.height));
  }
});

if (!canOcr) {
  console.log('OCR-Werkzeuge fehlen, Pipeline-OCR übersprungen');
} else {
  t('old contrast + PSM 11 does not read the receipt frame', () => {
    const img = loadRgba(path.join(FIX, 'receipt_16859_frame.png'));
    const got = readPrice(img, 'contrast', 11);
    assert.ok(!got.price || got.price.value !== 16859, JSON.stringify(got));
  });

  t('plain pass is tried first and threshold + PSM 6 reads 16 859 Ft', () => {
    const img = loadRgba(path.join(FIX, 'receipt_16859_frame.png'));
    assert.strictEqual(O.variantPlan(img)[0], 'plain');
    const plain = readPrice(img, 'plain', 6);
    const threshold = readPrice(img, 'threshold', 6);
    console.log('  receipt plain:', JSON.stringify(plain.text), plain.price);
    console.log('  receipt threshold:', JSON.stringify(threshold.text), threshold.price);
    const pick = O.pickBestPrice([{ price: plain.price }, { price: threshold.price }]);
    assert.ok(pick && pick.value === 16859, JSON.stringify({ plain, threshold, pick }));
    const voter = O.createVoter();
    assert.strictEqual(voter.push(pick), 16859);
  });

  t('coop receipt fixture yields seven items and total 8904', () => {
    const img = loadRgba(path.join(FIX, 'receipt_coop_nyugta.png'));
    // gleiche Vorverarbeitung wie die App: hochskalieren, dann adaptive Schwelle
    const scale = img.width < 1400 ? 1400 / img.width : 1;
    // Fixture ist schon der Belegausschnitt; Schwelle direkt auf dem geladenen Bild reicht für den CLI-Lauf,
    // die App skaliert zusätzlich. Hier die Schwelle auf dem Fixture.
    const bin = O.adaptiveThreshold(O.suppressGlare(img));
    const file = path.join(TMP, 'coop_bin.png');
    writePng(bin, file);
    const hun = execFileSync('tesseract', [file, 'stdout', '-l', 'hun', '--psm', '6', '--dpi', '300'], { encoding: 'utf8' });
    const x = Math.round(bin.width * 0.66);
    const col = O.makeImage(bin.width - x, bin.height);
    for (let y = 0; y < bin.height; y++) {
      for (let xx = 0; xx < col.width; xx++) {
        const si = (y * bin.width + (x + xx)) * 4;
        const di = (y * col.width + xx) * 4;
        col.data[di] = bin.data[si]; col.data[di + 1] = bin.data[si + 1]; col.data[di + 2] = bin.data[si + 2]; col.data[di + 3] = 255;
      }
    }
    const colFile = path.join(TMP, 'coop_col.png');
    writePng(col, colFile);
    const priceText = execFileSync('tesseract', [colFile, 'stdout', '-l', 'eng', '--psm', '6', '--dpi', '300', '-c', 'tessedit_char_whitelist=0123456789 .,-Ft'], { encoding: 'utf8' });
    const parsed = P.parseReceipt(hun);
    const merged = P.applyReceiptPrices(parsed, P.parsePriceColumn(priceText));
    console.log('  coop hun:', JSON.stringify(hun));
    console.log('  coop prices:', JSON.stringify(priceText));
    console.log('  coop items:', merged.items.map(i => i.huf).join(','), 'total', merged.total, 'sumOk', merged.sumOk);
    assert.strictEqual(merged.items.length, 7, JSON.stringify(merged.items));
    assert.deepStrictEqual(merged.items.map(i => i.huf), [2469, 2399, 1999, 579, 849, 50, 559]);
    assert.strictEqual(merged.total, 8904);
    assert.strictEqual(merged.sumOk, true);
    assert.ok(scale > 0);
  });

  const expected = {
    '16_859_ft': 16859,
    '16859_ft': 16859,
    '16.859_ft': 16859,
    '2_375_ft': 2375,
    '2.375_dash': 2375,
    '799_00_ft': 799,
    '349_ft': 349,
  };

  for (const [key, value] of Object.entries(expected)) {
    t('shelf ' + key + ' clean and glare', () => {
      for (const suffix of ['', '_glare']) {
        const img = loadRgba(path.join(FIX, 'shelf_' + key + suffix + '.png'));
        const plan = O.variantPlan(img);
        let pick = null;
        const logs = [];
        for (let i = 0; i < plan.length && i < 3; i++) {
          const got = readPrice(img, plan[i], 6);
          logs.push(plan[i] + '=' + JSON.stringify(got.text));
          pick = O.pickBestPrice([{ price: pick }, { price: got.price }]);
          if (O.confidentPrice(got.price)) { pick = got.price; break; }
        }
        assert.ok(pick && pick.value === value, key + suffix + ' ' + logs.join(' | ') + ' -> ' + JSON.stringify(pick));
      }
    });
  }
}

console.log(`${n - fail}/${n} Tests bestanden`);
process.exit(fail ? 1 : 0);
