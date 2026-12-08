/* Ausschnitt der Kameravorschau: CSS-object-fit cover → Videokoordinaten.
   Der Rahmen kommt in Bildschirmkoordinaten relativ zur Videofläche. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ForintCrop = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function coverScale(videoW, videoH, viewW, viewH) {
    return Math.max(viewW / videoW, viewH / videoH);
  }

  // Bildschirmkoordinate (relativ zur Videofläche, CSS-Pixel) → Videopixel.
  // object-fit: cover, object-position: center.
  function screenToVideo(videoW, videoH, viewW, viewH, x, y) {
    const scale = coverScale(videoW, videoH, viewW, viewH);
    const offX = (videoW * scale - viewW) / 2;
    const offY = (videoH * scale - viewH) / 2;
    return { x: (offX + x) / scale, y: (offY + y) / scale, scale };
  }

  function videoToScreen(videoW, videoH, viewW, viewH, vx, vy) {
    const scale = coverScale(videoW, videoH, viewW, viewH);
    const offX = (videoW * scale - viewW) / 2;
    const offY = (videoH * scale - viewH) / 2;
    return { x: vx * scale - offX, y: vy * scale - offY, scale };
  }

  // frame: {x, y, w, h} in CSS-Pixeln relativ zur Videofläche (der sichtbare Rahmen).
  // Liefert das Quellrechteck für drawImage. Liegt der Rahmen teilweise außerhalb, wird beschnitten.
  function mapCoverCrop(videoW, videoH, viewW, viewH, frame) {
    if (!(videoW > 0) || !(videoH > 0) || !(viewW > 0) || !(viewH > 0) || !frame) return null;
    const fw = frame.w, fh = frame.h;
    if (!(fw > 0) || !(fh > 0)) return null;
    const origin = screenToVideo(videoW, videoH, viewW, viewH, frame.x, frame.y);
    const scale = origin.scale;
    let sx = origin.x;
    let sy = origin.y;
    let sw = fw / scale;
    let sh = fh / scale;
    if (sx < 0) { sw += sx; sx = 0; }
    if (sy < 0) { sh += sy; sy = 0; }
    if (sx + sw > videoW) sw = videoW - sx;
    if (sy + sh > videoH) sh = videoH - sy;
    if (!(sw > 1) || !(sh > 1)) return null;
    return { sx, sy, sw, sh, scale };
  }

  return { screenToVideo, videoToScreen, mapCoverCrop };
});
