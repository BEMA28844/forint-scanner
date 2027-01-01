const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Ph = require('../js/photos.js');
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message); } }

const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
const db = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');

t('large photos shrink to the long side and keep aspect', () => {
  assert.deepStrictEqual(Ph.fitSize(4032, 3024, 1280), { w: 1280, h: 960 });
  assert.deepStrictEqual(Ph.fitSize(3024, 4032, 1280), { w: 960, h: 1280 });
  assert.deepStrictEqual(Ph.fitSize(100, 80, 1280), { w: 100, h: 80 });
  assert.deepStrictEqual(Ph.fitSize(1600, 1600, 160), { w: 160, h: 160 });
});

t('invalid sizes stay empty', () => {
  assert.deepStrictEqual(Ph.fitSize(0, 100, 1280), { w: 0, h: 0 });
  assert.deepStrictEqual(Ph.fitSize(100, 100, 0), { w: 0, h: 0 });
});

t('photo store key is the scan id so a later shopping list can reuse it', () => {
  assert.strictEqual(Ph.STORE, 'photos');
  assert.strictEqual(Ph.photoKey('12'), 12);
  assert.strictEqual(Ph.photoKey(0), 0);
  assert.ok(Ph.FULL_MAX <= 1280);
  assert.ok(Ph.THUMB_MAX <= 160);
});

t('cancel keeps photo and product', () => {
  assert.deepStrictEqual(Ph.deletePhotoDecision(false), { deletePhoto: false, deleteProduct: false });
  assert.deepStrictEqual(Ph.deleteProductDecision(false), { deletePhoto: false, deleteProduct: false });
});

t('photo delete keeps the product, product delete removes the photo', () => {
  assert.deepStrictEqual(Ph.deletePhotoDecision(true), { deletePhoto: true, deleteProduct: false });
  assert.deepStrictEqual(Ph.deleteProductDecision(true), { deletePhoto: true, deleteProduct: true });
  assert.ok(Ph.confirmPhotoDeleteText().includes('Artikel bleibt'));
  assert.ok(Ph.confirmProductDeleteText(true).includes('Foto'));
  assert.ok(!Ph.confirmProductDeleteText(false).includes('Foto'));
});

t('app stores photos in IndexedDB and offers camera plus library', () => {
  assert.ok(db.includes("indexedDB.open('forint-scanner', 3)"));
  assert.ok(db.includes("createObjectStore('photos'"));
  assert.ok(db.includes('putPhoto'));
  assert.ok(db.includes("t.objectStore('photos').delete"));
  assert.ok(html.includes('id="photoCam"'));
  assert.ok(html.includes('capture="environment"'));
  assert.ok(html.includes('id="photoLib"'));
  assert.ok(html.includes('Aus Mediathek'));
  assert.ok(html.includes('js/photos.js'));
  assert.ok(html.includes('camIcon'));
  assert.ok(html.includes('id="svPhotoCamHit"'));
  assert.ok(app.includes('photoCamHit'));
  assert.ok(app.includes('capture="environment"'));
  assert.ok(!app.includes('📷 Foto'));
  assert.ok(app.includes('Photos.preparePhoto'));
  assert.ok(app.includes('deletePhotoOnly'));
  assert.ok(!app.includes('localStorage.setItem(\'fs.photo'));
});

t('service worker caches photos.js and bumps the version', () => {
  assert.ok(sw.includes("const VERSION = 'forint-v1.6.3'"));
  assert.ok(sw.includes('js/photos.js'));
});

console.log(`${n - fail}/${n} Tests bestanden`);
process.exit(fail ? 1 : 0);
