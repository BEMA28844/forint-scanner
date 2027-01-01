/* Preis-OCR: Zuschnitt bleibt der sichtbare Rahmen.
   Vorverarbeitung gegen Spiegelung, mehrere Varianten, Abstimmung über Frames. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ForintOcr = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  function makeImage(width, height, data) {
    const w = width | 0, h = height | 0;
    const n = Math.max(0, w * h * 4);
    const buf = data ? data : new Uint8ClampedArray(n);
    return { width: w, height: h, data: buf };
  }

  function cloneImage(img) {
    if (!img || !(img.width > 0) || !(img.height > 0) || !img.data) return null;
    return makeImage(img.width, img.height, new Uint8ClampedArray(img.data));
  }

  function lumaAt(data, i) {
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }

  function glareScore(img) {
    if (!img || !img.data || !(img.width > 0) || !(img.height > 0)) return 0;
    const d = img.data, n = img.width * img.height;
    let hot = 0;
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      const y = lumaAt(d, i);
      if (y >= 232 || (d[i] >= 248 && d[i + 1] >= 248 && d[i + 2] >= 248)) hot++;
    }
    return hot / n;
  }

  function grayImage(img, mode) {
    const src = cloneImage(img);
    if (!src) return null;
    const d = src.data, n = src.width * src.height;
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      let y;
      if (mode === 'min') y = Math.min(d[i], d[i + 1], d[i + 2]);
      else if (mode === 'max') y = Math.max(d[i], d[i + 1], d[i + 2]);
      else if (mode === 'r') y = d[i];
      else if (mode === 'g') y = d[i + 1];
      else if (mode === 'b') y = d[i + 2];
      else y = lumaAt(d, i);
      y = clamp(Math.round(y));
      d[i] = d[i + 1] = d[i + 2] = y;
      d[i + 3] = 255;
    }
    return src;
  }

  function suppressGlare(img) {
    const src = cloneImage(img);
    if (!src) return null;
    const w = src.width, h = src.height, d = src.data;
    const n = w * h;
    const hot = new Uint8Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      const y = lumaAt(d, i);
      hot[p] = (y >= 228 || (d[i] >= 246 && d[i + 1] >= 246 && d[i + 2] >= 246)) ? 1 : 0;
    }
    const out = new Uint8ClampedArray(d);
    const rad = Math.max(2, Math.min(6, Math.round(Math.min(w, h) / 40)));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (!hot[p]) continue;
        let sr = 0, sg = 0, sb = 0, c = 0;
        for (let dy = -rad; dy <= rad; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -rad; dx <= rad; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (hot[q]) continue;
            const j = q * 4;
            sr += d[j]; sg += d[j + 1]; sb += d[j + 2]; c++;
          }
        }
        const i = p * 4;
        if (c) {
          out[i] = Math.round(sr / c);
          out[i + 1] = Math.round(sg / c);
          out[i + 2] = Math.round(sb / c);
        } else {
          out[i] = Math.round(d[i] * 0.72);
          out[i + 1] = Math.round(d[i + 1] * 0.72);
          out[i + 2] = Math.round(d[i + 2] * 0.72);
        }
      }
    }
    src.data.set(out);
    return src;
  }

  function stretchContrast(img, loP, hiP) {
    const src = grayImage(img, 'luma');
    if (!src) return null;
    const d = src.data, n = src.width * src.height;
    const hist = new Uint32Array(256);
    for (let p = 0, i = 0; p < n; p++, i += 4) hist[d[i]]++;
    const loTarget = Math.max(1, Math.round(n * (loP == null ? 0.02 : loP)));
    const hiTarget = Math.max(1, Math.round(n * (hiP == null ? 0.98 : hiP)));
    let acc = 0, lo = 0, hi = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= loTarget) { lo = v; break; } }
    acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= hiTarget) { hi = v; break; } }
    if (hi <= lo + 8) { lo = Math.max(0, lo - 8); hi = Math.min(255, lo + 16); }
    const scale = 255 / (hi - lo);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      const y = clamp(Math.round((d[i] - lo) * scale));
      d[i] = d[i + 1] = d[i + 2] = y;
    }
    return src;
  }

  function adaptiveThreshold(img, t) {
    const src = grayImage(img, 'luma');
    if (!src) return null;
    const w = src.width, h = src.height, d = src.data;
    const integ = new Float64Array((w + 1) * (h + 1));
    for (let y = 1; y <= h; y++) {
      let row = 0;
      for (let x = 1; x <= w; x++) {
        row += d[((y - 1) * w + (x - 1)) * 4];
        integ[y * (w + 1) + x] = integ[(y - 1) * (w + 1) + x] + row;
      }
    }
    const win = Math.max(15, (Math.min(w, h) / 8) | 1);
    const half = win >> 1;
    const k = t == null ? 0.15 : t;
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - half), y1 = Math.min(h - 1, y + half);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - half), x1 = Math.min(w - 1, x + half);
        const A = integ[y0 * (w + 1) + x0];
        const B = integ[y0 * (w + 1) + (x1 + 1)];
        const C = integ[(y1 + 1) * (w + 1) + x0];
        const D = integ[(y1 + 1) * (w + 1) + (x1 + 1)];
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const mean = (D - B - C + A) / area;
        const i = (y * w + x) * 4;
        const v = d[i] < mean * (1 - k) ? 0 : 255;
        d[i] = d[i + 1] = d[i + 2] = v;
      }
    }
    return src;
  }

  function invertGray(img) {
    const src = grayImage(img, 'luma');
    if (!src) return null;
    const d = src.data;
    for (let i = 0; i < d.length; i += 4) {
      const y = 255 - d[i];
      d[i] = d[i + 1] = d[i + 2] = y;
    }
    return src;
  }

  function highContrast(img) {
    const src = stretchContrast(img, 0.04, 0.96);
    if (!src) return null;
    const d = src.data;
    for (let i = 0; i < d.length; i += 4) {
      const y = clamp(Math.round((d[i] - 128) * 1.55 + 128));
      d[i] = d[i + 1] = d[i + 2] = y;
    }
    return src;
  }

  // Milde Graustufe für den Normalfall. Kein hartes Stretching, das Schatten zudrückt.
  function plainGray(img) {
    const src = grayImage(img, 'luma');
    if (!src) return null;
    const d = src.data;
    for (let i = 0; i < d.length; i += 4) {
      const y = clamp(Math.round((d[i] - 128) * 1.2 + 128));
      d[i] = d[i + 1] = d[i + 2] = y;
    }
    return src;
  }

  // Zuerst die schnelle Normalvariante. Schwelle und Entspiegelung nur als Fallback.
  function variantPlan(img) {
    const glare = glareScore(img);
    if (glare >= 0.035) return ['plain', 'glare', 'threshold', 'invert'];
    return ['plain', 'threshold', 'glare', 'invert'];
  }

  function renderVariant(img, name) {
    if (!img) return null;
    if (name === 'plain') return plainGray(img);
    if (name === 'glare') return stretchContrast(suppressGlare(img));
    if (name === 'threshold') return adaptiveThreshold(suppressGlare(img));
    if (name === 'invert') return invertGray(stretchContrast(suppressGlare(img)));
    if (name === 'min') return stretchContrast(grayImage(suppressGlare(img), 'min'));
    if (name === 'max') return stretchContrast(grayImage(img, 'max'));
    if (name === 'contrast') return highContrast(img);
    return plainGray(img);
  }

  function nextVariantName(plan, attempt) {
    if (!plan || !plan.length) return 'plain';
    return plan[Math.abs(attempt | 0) % plan.length];
  }

  function confidentPrice(p) {
    return !!(p && p.value > 0 && p.explicit && !p.unit);
  }

  function candidateScore(p) {
    if (!p || !(p.value > 0)) return -1e9;
    let s = 0;
    if (p.explicit) s += 8;
    if (p.unit) s -= 6;
    if (p.value >= 20 && p.value <= 200000) s += 3;
    if (p.raw && /ft|huf/i.test(p.raw)) s += 3;
    return s;
  }

  function pickBestPrice(candidates) {
    let best = null, bestScore = -1e9;
    const votes = {};
    (candidates || []).forEach(c => {
      const p = c && (c.price || c);
      if (!p || !(p.value > 0)) return;
      votes[p.value] = (votes[p.value] || 0) + 1;
    });
    (candidates || []).forEach(c => {
      const p = c && (c.price || c);
      if (!p || !(p.value > 0)) return;
      const s = candidateScore(p) + 4 * ((votes[p.value] || 1) - 1);
      if (s > bestScore) { bestScore = s; best = p; }
    });
    return best;
  }

  function createVoter(opts) {
    const windowSize = (opts && opts.windowSize) || 4;
    const need = (opts && opts.need) || 2;
    let votes = [];
    return {
      push(reading) {
        const value = reading && typeof reading === 'object' ? reading.value : reading;
        const explicit = !!(reading && typeof reading === 'object' && reading.explicit && !reading.unit);
        votes.push(value > 0 ? value : null);
        if (votes.length > windowSize) votes.shift();
        // Ein klarer Treffer mit Ft oder ,- darf sofort gelten.
        if (explicit && value > 0) return value;
        const counts = {};
        votes.forEach(v => { if (v) counts[v] = (counts[v] || 0) + 1; });
        let best = null, n = 0;
        Object.keys(counts).forEach(k => {
          const c = counts[k];
          if (c > n) { n = c; best = Number(k); }
        });
        return n >= need ? best : null;
      },
      reset() { votes = []; },
      snapshot() { return votes.slice(); },
    };
  }

  return {
    makeImage, cloneImage, glareScore, grayImage, suppressGlare, stretchContrast,
    adaptiveThreshold, invertGray, highContrast, plainGray, variantPlan, renderVariant,
    nextVariantName, pickBestPrice, createVoter, candidateScore, confidentPrice,
  };
});
