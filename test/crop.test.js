const assert = require('assert');
const C = require('../js/crop.js');
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message); } }

function inside(crop, x, y) {
  return x >= crop.sx - 0.05 && x < crop.sx + crop.sw + 0.05 && y >= crop.sy - 0.05 && y < crop.sy + crop.sh + 0.05;
}

// iPhone-ähnliche Vorschau, Hochformat-Sensor. Der Rahmen sitzt in der unteren Hälfte.
const view = { w: 390, h: 520 };
const video = { w: 1080, h: 1920 };
const frame = { x: view.w * 0.04, y: view.h * 0.52, w: view.w * 0.92, h: view.h * 0.20 };

t('cover crop matches the visible frame, not the raw video percent', () => {
  const crop = C.mapCoverCrop(video.w, video.h, view.w, view.h, frame);
  assert.ok(crop);
  const back = C.videoToScreen(video.w, video.h, view.w, view.h, crop.sx, crop.sy);
  assert.ok(Math.abs(back.x - frame.x) < 0.6, 'x ' + back.x);
  assert.ok(Math.abs(back.y - frame.y) < 0.6, 'y ' + back.y);
  const above = C.screenToVideo(video.w, video.h, view.w, view.h, frame.x + 12, frame.y - 36);
  assert.ok(above.y < crop.sy - 1, 'text above the frame must stay outside the crop, y=' + above.y + ' sy=' + crop.sy);
  assert.strictEqual(inside(crop, above.x, above.y), false);
  const mid = C.screenToVideo(video.w, video.h, view.w, view.h, frame.x + frame.w / 2, frame.y + frame.h / 2);
  assert.strictEqual(inside(crop, mid.x, mid.y), true);
});

t('portrait cover keeps the vertical offset of the centered crop', () => {
  const crop = C.mapCoverCrop(video.w, video.h, view.w, view.h, frame);
  const scale = Math.max(view.w / video.w, view.h / video.h);
  const offY = (video.h * scale - view.h) / 2;
  assert.ok(offY > 40, 'portrait video is cropped top and bottom');
  assert.ok(Math.abs(crop.sy - (offY + frame.y) / scale) < 0.6);
  const forgot = C.videoToScreen(video.w, video.h, view.w, view.h, crop.sx, frame.y / scale);
  assert.ok(Math.abs(forgot.y - frame.y) > 40, 'dropping the cover offset shifts the frame');
});

t('landscape video is cropped on the sides and the frame still lines up', () => {
  const wide = { w: 1920, h: 1080 };
  const crop = C.mapCoverCrop(wide.w, wide.h, view.w, view.h, frame);
  const back = C.videoToScreen(wide.w, wide.h, view.w, view.h, crop.sx, crop.sy);
  assert.ok(Math.abs(back.y - frame.y) < 0.6);
  assert.ok(crop.sx > 40, 'left side of the sensor is outside the preview');
  const left = C.screenToVideo(wide.w, wide.h, view.w, view.h, 0, frame.y + 4);
  assert.ok(left.x > 0);
  assert.ok(!inside(crop, 0, crop.sy + 2));
});

t('moving the frame down moves the crop', () => {
  const high = C.mapCoverCrop(video.w, video.h, view.w, view.h, { ...frame, y: view.h * 0.30 });
  const low = C.mapCoverCrop(video.w, video.h, view.w, view.h, frame);
  assert.ok(low.sy > high.sy + 20);
});

t('a taller scan frame yields a taller OCR crop', () => {
  const short = C.mapCoverCrop(video.w, video.h, view.w, view.h, { ...frame, h: view.h * 0.12, y: view.h * 0.80 });
  const tall = C.mapCoverCrop(video.w, video.h, view.w, view.h, { x: view.w * 0.035, y: view.h * 0.58, w: view.w * 0.93, h: view.h * 0.36 });
  assert.ok(tall.sh > short.sh * 2, 'tall ' + tall.sh + ' short ' + short.sh);
  const back = C.videoToScreen(video.w, video.h, view.w, view.h, tall.sx, tall.sy);
  assert.ok(Math.abs(back.y - view.h * 0.58) < 0.8, 'y ' + back.y);
});

t('a frame that sticks out of the view is clamped to the video', () => {
  const crop = C.mapCoverCrop(100, 100, 100, 100, { x: -10, y: -8, w: 40, h: 30 });
  assert.strictEqual(crop.sx, 0);
  assert.strictEqual(crop.sy, 0);
  assert.ok(crop.sw < 40 && crop.sw > 20);
  assert.ok(crop.sh < 30 && crop.sh > 15);
  assert.strictEqual(C.mapCoverCrop(0, 100, 10, 10, frame), null);
});

console.log(`${n - fail}/${n} Tests bestanden`);
process.exit(fail ? 1 : 0);
