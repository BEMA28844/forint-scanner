/* Preis-Parser für Forint-Preisschilder und Kassenbons (UMD: Browser + Node-Tests) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ForintParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NBSP = '\u00a0';

  function normalizeOcr(s) {
    return String(s || '')
      .replace(/[\u2009\u202f\u00a0]/g, ' ')
      .replace(/[‘’´`']/g, "'")
      .replace(/[–—]/g, '-')
      .replace(/\bF[tT1l]\b|\bFT\b/g, 'Ft')
      .replace(/(\d)\s*[Ff][tTl1]\b/g, '$1 Ft');
  }

  // Typische OCR-Fehler auf spiegelnden Preisschildern, nur neben Ziffern.
  function repairShelfOcr(s) {
    let t = normalizeOcr(s).replace(/[?¿]/g, '');
    for (let i = 0; i < 3; i++) {
      t = t.replace(/(\d)[Oo]/g, '$10').replace(/[Oo](\d)/g, '0$1');
      t = t.replace(/(\d)[Il|]/g, '$11').replace(/[Il|](\d)/g, '1$1');
      t = t.replace(/(\d)[Ss]/g, '$15').replace(/[Ss](\d)/g, '5$1');
      t = t.replace(/(\d)[Bb](?=\d)/g, '$18').replace(/(\d)[Zz](?=\d)/g, '$12');
    }
    return t;
  }

  // Wandelt einen Zahl-Token (z. B. "1 299", "1.299", "12,990", "1299,-", "499,00") in eine Ganzzahl HUF um
  function tokenToHuf(tok) {
    let t = String(tok).trim().replace(/[,.]-+$/, '').replace(/-+$/, '');
    t = t.replace(/[,.]00$/, '');           // ",00" Nachkommastellen
    t = t.replace(/[ '.]/g, '');           // Tausendertrenner
    if (/,\d{3}$/.test(t)) t = t.replace(',', '');
    t = t.replace(/,\d{1,2}$/, '');         // sonstige Dezimalstellen abschneiden
    if (!/^\d+$/.test(t)) return null;
    const n = parseInt(t, 10);
    return Number.isFinite(n) ? n : null;
  }

  // Findet Preis-Kandidaten in einer Textzeile
  const NUM = "(\\d{1,3}(?:[ .']\\d{3})+|\\d{1,7})(?:[,.](?:-+|00|\\d{1,2}(?!\\d)))?";
  const RE_PRICE = new RegExp(
    '(?:(HUF|Ft)\\s*)?' + NUM + '\\s*(Ft|HUF|forint|,-|-)?(\\s*\\/\\s*(?:kg|l|db|liter|100\\s*g|m))?',
    'gi'
  );

  function findPrices(line) {
    // 16,859 Ft ist Tausenderkomma; 799,00 Ft bleibt Dezimal.
    const s = repairShelfOcr(line).replace(/(\d{1,3}),(\d{3})(?!\d)/g, '$1 $2');
    const out = [];
    RE_PRICE.lastIndex = 0;
    let m;
    while ((m = RE_PRICE.exec(s))) {
      const full = m[0];
      const prefix = m[1], num = m[2], suffix = m[3], unit = m[4];
      // Dezimal-Strich (",-") ist im Token selbst enthalten
      const dashEnd = /[,.]-+/.test(full);
      const value = tokenToHuf(full.replace(/^(HUF|Ft)\s*/i, '').replace(/\s*(Ft|HUF|forint)?(\s*\/.*)?$/i, ''));
      if (value == null || value <= 0) continue;
      let score = 0;
      if (suffix && /ft|huf|forint/i.test(suffix)) score += 5;
      if (prefix) score += 4;
      if (dashEnd || suffix === ',-') score += 4;
      if (/[ .']\d{3}/.test(num)) score += 2;
      if (unit) score -= 6;                   // Grundpreis (Ft/kg) ist meist nicht der Verkaufspreis
      if (value < 10) score -= 4;
      if (value > 2000000) score -= 10;
      if (/^\d{8,}$/.test(num.replace(/\D/g, ''))) score -= 10; // Barcodes etc.
      // Prozentangaben, Uhrzeiten, Datumsangaben ausschließen
      const after = s.slice(m.index + full.length, m.index + full.length + 2);
      const before = s.slice(Math.max(0, m.index - 1), m.index);
      if (/^\s?%/.test(after)) continue;
      if (/^[:.]\d/.test(after) || before === ':' ) score -= 6;
      out.push({ value, raw: full.trim(), score, unit: !!unit, explicit: score >= 4 });
    }
    return out;
  }

  // Bester Preis aus einem OCR-Ergebnis. lines: [{text, height}] oder string
  function bestPrice(input) {
    const lines = typeof input === 'string'
      ? input.split(/\n/).map(t => ({ text: t, height: 1 }))
      : input;
    let best = null;
    const usable = lines.filter(l => !l.cut);
    const pool = usable.length ? usable : lines;
    const maxH = Math.max(1, ...pool.map(l => l.height || 1));
    for (const l of pool) {
      for (const p of findPrices(l.text)) {
        const sc = p.score + 4 * ((l.height || 1) / maxH) - (l.edge ? 5 : 0);
        if (p.score < 0) continue;
        // Nackte Zahlen nur, wenn sie plausibel aussehen (>= 2 Ziffern)
        if (!p.explicit && p.value < 20) continue;
        if (!best || sc > best.sc) best = { ...p, sc };
      }
    }
    return best ? { value: best.value, raw: best.raw, explicit: best.explicit, unit: best.unit } : null;
  }

  // Handeingabe auf der Verlaufsseite: ganze Forint, Komma oder Punkt, optional Tausendertrenner.
  function parseManualHuf(input) {
    let s = String(input ?? '').trim();
    if (!s) return null;
    s = s.replace(/\s*(ft|huf|forint)\s*$/i, '').trim();
    s = s.replace(/[\u00a0\u202f\u2009 ']/g, '');
    if (!s) return null;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return null;
    const rounded = Math.round(n);
    return rounded > 0 ? rounded : null;
  }

  // Optionaler DE-Vergleichspreis: leer = entfernen, sonst Euro mit Komma oder Punkt.
  function parseManualEur(input) {
    let s = String(input ?? '').trim();
    if (!s) return { ok: true, value: null };
    s = s.replace(/\s*(€|eur|euro)\s*$/i, '').trim();
    s = s.replace(/[\u00a0\u202f\u2009 ']/g, '');
    if (!s) return { ok: true, value: null };
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return { ok: false, value: null };
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return { ok: false, value: null };
    return { ok: true, value: Math.round(n * 100) / 100 };
  }

  function roundEur(n) {
    return Math.round(Number(n) * 100) / 100;
  }

  // Vergleich Ungarn (€, aktueller Kurs) gegen den deutschen Preis.
  function deCompare(huEur, deEur) {
    if (!(deEur > 0) || huEur == null || !Number.isFinite(huEur)) return null;
    const hu = roundEur(huEur);
    const de = roundEur(deEur);
    const diff = roundEur(hu - de);
    const pct = Math.round((diff / de) * 100);
    const kind = diff < 0 ? 'cheaper' : diff > 0 ? 'dearer' : 'same';
    return { hu, de, diff, pct, kind };
  }

  function formatSignedEur(n) {
    if (n == null || !Number.isFinite(n)) return '–';
    const rounded = roundEur(n);
    if (rounded === 0) return formatEur(0);
    return (rounded > 0 ? '+' : '-') + formatEur(Math.abs(rounded));
  }

  function formatSignedPct(n) {
    if (n == null || !Number.isFinite(n)) return '–';
    const rounded = Math.round(n);
    if (rounded === 0) return '0 %';
    return (rounded > 0 ? '+' : '') + rounded + ' %';
  }

  function formatHuf(n) {
    if (n == null || !Number.isFinite(n)) return '–';
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, NBSP) + NBSP + 'Ft';
  }
  function formatEur(n) {
    if (n == null || !Number.isFinite(n)) return '–';
    return n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d),)/g, '.') + NBSP + '€';
  }

  function normName(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // ---------- Kassenbon ----------
  const SKIP = /(osszesen|osszeg|fizetend|visszajar|keszpenz|bankkartya|kartya|afa|ado\s?szam|adoszam|nyugta|penztar|kerekites|resz\s?osszeg|reszosszeg|szamla|nav|ap\s?[a-z]?\d|datum|ido|koszonjuk|tranz|terminal|egyenleg|bonus|pont|engedmeny osszesen|total|subtotal|cash|change|card|sum)/;
  const TOTAL = /(osszesen|fizetendo|total)/;
  const CHAINS = ['LIDL', 'ALDI', 'SPAR', 'INTERSPAR', 'TESCO', 'PENNY', 'AUCHAN', 'CBA', 'COOP', 'PRIMA', 'METRO', 'ROSSMANN', 'DM', 'MÜLLER', 'MOL', 'OMV', 'SHELL', 'REAL', 'NAPI', 'MANNA', 'ABC'];

  function detectMarket(text) {
    const head = normalizeOcr(text).split(/\n/).slice(0, 8).join(' ').toUpperCase();
    for (const c of CHAINS) {
      const re = new RegExp('(^|[^A-ZÁÉÍÓÖŐÚÜŰ])' + c + '([^A-ZÁÉÍÓÖŐÚÜŰ]|$)');
      if (re.test(head)) return c.charAt(0) + c.slice(1).toLowerCase();
    }
    return '';
  }

  function isReceiptTotalLine(line) {
    const n = normName(line);
    return TOTAL.test(n) || /(^| )(sszesen|szesen)( |$)/.test(n);
  }

  function cleanReceiptName(name) {
    let n = String(name || '').replace(/\s+/g, ' ').trim();
    n = n.replace(/^[^A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű0-9]+/, '');
    for (let k = 0; k < 2; k++) {
      n = n.replace(/^(?:[A-Z0-9]{3}|COO|BOD|COD|EOD)[.\s]+/i, (tok) => /\d/.test(tok) || /^(COO|BOD|COD|EOD)/i.test(tok) ? '' : tok).trim();
      n = n.replace(/^(?:[A-EBC][0O]{2}|[A-E]00|000|COO|BOD|COD|EOD|CO0|C0O)[.\s]+/i, '').trim();
      n = n.replace(/[\s\-–.:*]+$/, '').replace(/\s+[A-E5][0oOQD]{1,3}$/i, '').trim();
    }
    return n;
  }

  // Letzter Betrag der Zeile. Punkt bleibt Dezimaltrenner (1.75), Leerzeichen ist Tausender.
  // B00 349 darf nicht als 00349 gelesen werden.
  function trailingReceiptHuf(line) {
    let s = normalizeOcr(line).replace(/\s*Ft\s*$/i, '').replace(/[^0-9]+$/g, '').trim();
    s = s.replace(/\s+[A-E][0O]{0,2}$/i, '').trim();
    const thou = s.match(/(?:^|\s)(-?\d{1,3}(?: \d{3})+)$/);
    if (thou) {
      const raw = thou[1];
      const neg = raw.startsWith('-');
      const value = tokenToHuf(raw.replace('-', ''));
      if (value > 0 && value <= 500000) {
        const index = thou.index + (thou[0].length - raw.length);
        return { value: neg ? -value : value, raw, index };
      }
    }
    const last = s.match(/(?:^|\s)(-?\d{1,6})$/);
    if (!last) return null;
    const raw = last[1];
    const neg = raw.startsWith('-');
    const value = tokenToHuf(raw.replace('-', ''));
    if (!(value > 0)) return null;
    const index = last.index + (last[0].length - raw.length);
    return { value: neg ? -value : value, raw, index };
  }

  function parsePriceColumn(text) {
    return String(text || '').split(/\n/).map(l => trailingReceiptHuf(l)).filter(Boolean).map(x => Math.abs(x.value));
  }

  function applyReceiptPrices(parsed, prices) {
    if (!parsed) return parsed;
    const items = (parsed.items || []).map(it => ({ ...it }));
    let total = parsed.total;
    const hunSum = items.reduce((a, b) => a + b.huf, 0);
    const list = Array.isArray(prices) ? prices.filter(n => n > 0) : [];
    if (list.length === items.length + 1) {
      const priceTotal = list[list.length - 1];
      const priceSum = list.slice(0, -1).reduce((a, b) => a + b, 0);
      if (priceSum === priceTotal) {
        items.forEach((it, i) => { it.huf = list[i]; });
        total = priceTotal;
      } else if (hunSum === priceTotal) {
        total = priceTotal;
      } else if (!(total > 0) || total !== hunSum) {
        total = priceTotal;
      }
    } else if (list.length === items.length && hunSum !== total) {
      const priceSum = list.reduce((a, b) => a + b, 0);
      if (!(total > 0) || priceSum === total) items.forEach((it, i) => { it.huf = list[i]; });
    }
    const sum = items.reduce((a, b) => a + b.huf, 0);
    if ((!(total > 0) || total !== sum) && list.length && list[list.length - 1] === sum) total = sum;
    return { ...parsed, items, total, sum, sumOk: total > 0 && sum === total };
  }

  function parseReceipt(text) {
    const lines = normalizeOcr(text).split(/\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const items = [];
    let total = null;
    let pendingQty = null;
    for (const line of lines) {
      const n = normName(line);
      // Mengenzeile z. B. "2 db x 199" oder "2 x 199 Ft"
      const q = line.match(/^(\d+(?:[.,]\d+)?)\s*(?:db|kg|x|\*)\s*(?:x\s*)?(\d[\d .]*)\s*(?:Ft)?\s*\/?\s*(?:db|kg)?$/i);
      if (q) { pendingQty = parseFloat(q[1].replace(',', '.')); continue; }
      const amount = trailingReceiptHuf(line);
      if (isReceiptTotalLine(line)) {
        if (amount && total == null) total = Math.abs(amount.value);
        continue;
      }
      if (SKIP.test(n)) continue;
      if (!amount || !/[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű]/.test(line)) continue;
      let name = cleanReceiptName(line.slice(0, amount.index));
      if (!name || name.length < 2) continue;
      if (/^\d+$/.test(name.replace(/\s/g, ''))) continue;
      if (Math.abs(amount.value) > 500000) continue;
      if (Math.abs(amount.value) < 10 && !/(dij|betet|pfand|gongyol)/.test(n)) continue;
      items.push({ name, huf: amount.value, qty: pendingQty || 1 });
      pendingQty = null;
    }
    const kept = items.filter(i => i.huf > 0);
    const sum = kept.reduce((a, b) => a + b.huf, 0);
    return { items: kept, discounts: items.filter(i => i.huf < 0), total, market: detectMarket(text), sum, sumOk: total > 0 && sum === total };
  }

  return { findPrices, bestPrice, tokenToHuf, parseManualHuf, parseManualEur, deCompare, formatSignedEur, formatSignedPct, formatHuf, formatEur, normName, parseReceipt, parsePriceColumn, applyReceiptPrices, trailingReceiptHuf, detectMarket, normalizeOcr, repairShelfOcr };
});
