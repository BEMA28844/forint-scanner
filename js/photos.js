/* Produktfotos: verkleinern, Ausrichtung, Löschregeln.
   Unabhängig von der Verlaufsliste, damit eine spätere Einkaufsliste dieselben Fotos nutzen kann. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ForintPhotos = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FULL_MAX = 1280;
  const THUMB_MAX = 160;
  const JPEG_QUALITY = 0.72;
  const THUMB_QUALITY = 0.7;
  const STORE = 'photos';

  function photoKey(scanId) {
    const id = Number(scanId);
    return id > 0 ? id : 0;
  }

  function fitSize(width, height, maxSide) {
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    const max = Number(maxSide) || 0;
    if (!(w > 0) || !(h > 0) || !(max > 0)) return { w: 0, h: 0 };
    const k = Math.min(1, max / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }

  function sourceSize(src) {
    if (!src) return { w: 0, h: 0 };
    return {
      w: src.width || src.naturalWidth || 0,
      h: src.height || src.naturalHeight || 0,
    };
  }

  function deletePhotoDecision(confirmed) {
    return { deletePhoto: !!confirmed, deleteProduct: false };
  }

  function deleteProductDecision(confirmed) {
    return { deletePhoto: !!confirmed, deleteProduct: !!confirmed };
  }

  function confirmPhotoDeleteText() {
    return 'Foto dieses Artikels wirklich löschen? Der Artikel bleibt gespeichert.';
  }

  function confirmProductDeleteText(hasPhoto) {
    return hasPhoto
      ? 'Diesen Artikel und sein Foto wirklich löschen?'
      : 'Diesen Artikel wirklich löschen?';
  }

  function canvasToJpeg(canvas, quality) {
    return new Promise((res, rej) => {
      if (!canvas || typeof canvas.toBlob !== 'function') {
        rej(new Error('Foto konnte nicht gespeichert werden'));
        return;
      }
      canvas.toBlob((blob) => {
        if (blob) res(blob);
        else rej(new Error('Foto konnte nicht gespeichert werden'));
      }, 'image/jpeg', quality);
    });
  }

  function drawFitted(source, maxSide) {
    const size = sourceSize(source);
    const fitted = fitSize(size.w, size.h, maxSide);
    if (!(fitted.w > 0) || !(fitted.h > 0)) throw new Error('Foto konnte nicht gelesen werden');
    const canvas = document.createElement('canvas');
    canvas.width = fitted.w;
    canvas.height = fitted.h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, fitted.w, fitted.h);
    ctx.drawImage(source, 0, 0, fitted.w, fitted.h);
    return canvas;
  }

  function loadHtmlImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); res(img); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Foto konnte nicht gelesen werden')); };
      img.src = url;
    });
  }

  async function decodeImageFile(file) {
    if (!file) throw new Error('Kein Foto ausgewählt');
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch (e) {
        try { return await createImageBitmap(file); } catch (e2) { /* HTML-Bild als Ersatz */ }
      }
    }
    return loadHtmlImage(file);
  }

  async function preparePhoto(file) {
    const source = await decodeImageFile(file);
    try {
      const fullCanvas = drawFitted(source, FULL_MAX);
      const thumbCanvas = drawFitted(source, THUMB_MAX);
      const blob = await canvasToJpeg(fullCanvas, JPEG_QUALITY);
      const thumb = await canvasToJpeg(thumbCanvas, THUMB_QUALITY);
      return {
        blob,
        thumb,
        mime: 'image/jpeg',
        w: fullCanvas.width,
        h: fullCanvas.height,
        bytes: blob.size,
        ts: Date.now(),
      };
    } finally {
      if (source && typeof source.close === 'function') source.close();
    }
  }

  return {
    FULL_MAX, THUMB_MAX, JPEG_QUALITY, THUMB_QUALITY, STORE,
    photoKey, fitSize, sourceSize,
    deletePhotoDecision, deleteProductDecision,
    confirmPhotoDeleteText, confirmProductDeleteText,
    decodeImageFile, preparePhoto,
  };
});
