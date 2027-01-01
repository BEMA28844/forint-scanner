/* Forint → Euro Scanner – App-Logik */
(() => {
  'use strict';
  const P = window.ForintParse;
  const Photos = window.ForintPhotos;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS = {
    get: (k, d) => { try { const v = localStorage.getItem('fs.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => localStorage.setItem('fs.' + k, JSON.stringify(v)),
  };
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://lz4.overpass-api.de/api/interpreter', 'https://z.overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  const fmtDate = (ts) => new Date(ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  const fmtDay = (ts) => new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

  function toast(msg, ms = 2500) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms);
  }

  async function fetchJson(url, opts = {}, timeoutMs = 15000) {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { ...opts, signal: ctrl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(to); }
  }

  // ---------------- Wechselkurs ----------------
  const CAM_ICON = '<svg class="camIcon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 4.5 7.8 6H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2.8L15 4.5H9zm3 13.2A4.2 4.2 0 1 1 16.2 13.5 4.2 4.2 0 0 1 12 17.7zm0-1.8A2.4 2.4 0 1 0 9.6 13.5 2.4 2.4 0 0 0 12 15.9z"/></svg>';
  const state = { eurPerHuf: null, rateInfo: null, scans: [], paused: false, pos: null, market: '', photoIds: new Set() };
  const thumbUrls = new Map();
  let photoTarget = null; // { kind: 'scan'|'save', id }
  let pendingSavePhoto = null;
  let pendingSavePreviewUrl = '';
  let savePhotoPick = false;
  let viewingPhotoId = null;
  let histPhotoGen = 0;

  function hufToEur(huf) { return state.eurPerHuf ? huf * state.eurPerHuf : null; }

  function renderRate() {
    const manual = parseFloat(LS.get('manualRate', ''));
    if (manual > 0) {
      state.eurPerHuf = 1 / manual;
      $('#rateMain').textContent = `1 € = ${manual.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Ft`;
      $('#rateSub').textContent = 'Manueller Kurs (Einstellungen)';
      return;
    }
    const ri = LS.get('rate', null);
    if (!ri) { $('#rateMain').textContent = 'Kein Kurs – bitte online gehen'; $('#rateSub').textContent = ''; state.eurPerHuf = null; return; }
    state.eurPerHuf = ri.eurPerHuf;
    const hufPerEur = 1 / ri.eurPerHuf;
    $('#rateMain').textContent = `1 € = ${hufPerEur.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Ft · 1.000 Ft = ${P.formatEur(1000 * ri.eurPerHuf)}`;
    $('#rateSub').textContent = `${ri.source}, Stand ${new Date(ri.date).toLocaleDateString('de-DE')}${ri.offline ? ' (gespeichert, offline)' : ''}`;
  }

  async function loadRate() {
    renderRate();
    try {
      const j = await fetchJson('https://api.frankfurter.dev/v1/latest?from=HUF&to=EUR');
      if (!j.rates || !j.rates.EUR) throw new Error('kein Kurs');
      LS.set('rate', { eurPerHuf: j.rates.EUR, date: j.date, source: 'EZB-Referenzkurs', fetched: Date.now() });
    } catch (e) {
      try { // Ersatzquelle (kein EZB-Kurs, aber kostenlos)
        const j = await fetchJson('https://open.er-api.com/v6/latest/HUF');
        if (j.result !== 'success') throw new Error('fail');
        LS.set('rate', { eurPerHuf: j.rates.EUR, date: new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10), source: 'open.er-api.com (Marktkurs)', fetched: Date.now() });
      } catch (e2) {
        const ri = LS.get('rate', null); if (ri) { ri.offline = true; LS.set('rate', ri); }
      }
    }
    const ri = LS.get('rate', null); if (ri && navigator.onLine) { delete ri.offline; LS.set('rate', ri); }
    renderRate();
    refreshEurs();
  }

  // ---------------- Standort / Markt ----------------
  function getPos(opts = {}) {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error('Kein GPS verfügbar'));
      navigator.geolocation.getCurrentPosition(p => { state.pos = { lat: p.coords.latitude, lon: p.coords.longitude, ts: Date.now() }; res(state.pos); },
        e => rej(new Error(e.code === 1 ? 'Standortfreigabe verweigert' : e.code === 3 ? 'Standort-Zeitüberschreitung' : 'Standort nicht ermittelbar')),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000, ...opts });
    });
  }
  function distKm(a, b) {
    const R = 6371, toR = x => x * Math.PI / 180;
    const dLat = toR(b.lat - a.lat), dLon = toR(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // Fragt mehrere öffentliche Overpass-Server parallel (gestaffelt) ab, der schnellste gewinnt
  function overpass(q, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      let pending = OVERPASS.length, done = false;
      OVERPASS.forEach((url, i) => setTimeout(() => {
        if (done) { pending--; return; }
        fetchJson(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, timeoutMs)
          .then(j => { if (!done) { done = true; resolve(j); } })
          .catch(() => { if (--pending === 0 && !done) reject(new Error('Kartendienst (OpenStreetMap) gerade nicht erreichbar')); });
      }, i * 2500));
    });
  }
  let marketPromise = null;
  async function detectMarket(force) {
    const fixed = LS.get('fixedMarket', '');
    if (fixed) { state.market = fixed; $('#marketPill').textContent = '🏪 ' + fixed; return fixed; }
    if (marketPromise && !force) return marketPromise;
    marketPromise = (async () => {
      try {
        const pos = await getPos();
        let name = '';
        const nomP = fetchJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=de&lat=${pos.lat}&lon=${pos.lon}`).catch(() => null);
        try {
          const j = await overpass(`[out:json][timeout:15];nwr(around:200,${pos.lat},${pos.lon})[shop~"supermarket|convenience|discount|department_store|greengrocer|bakery|butcher|chemist|mall|general|kiosk"][name];out center tags;`);
          const els = (j.elements || []).map(e => ({ name: e.tags.name, brand: e.tags.brand, lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, city: e.tags['addr:city'] }))
            .filter(e => e.lat).map(e => ({ ...e, d: distKm(pos, e) })).sort((a, b) => a.d - b.d);
          const opts = els.map(e => e.name + (e.city ? ' ' + e.city : ''));
          LS.set('nearbyShops', [...new Set(opts)].slice(0, 10));
          if (els[0]) name = els[0].name + (els[0].city ? ' ' + els[0].city : '');
        } catch (e) { /* weiter mit Nominatim */ }
        if (!name) {
          const j = (await nomP) || {};
          const a = j.address || {};
          name = j.name || [a.shop, a.road, a.city || a.town || a.village].filter(Boolean).join(', ') || j.display_name || '';
        }
        state.market = name;
        $('#marketPill').textContent = name ? '🏪 ' + name : '';
        updateDatalists();
        return name;
      } catch (e) {
        $('#marketPill').textContent = '';
        return '';
      } finally { setTimeout(() => { marketPromise = null; }, 120000); }
    })();
    return marketPromise;
  }

  // ---------------- Daten ----------------
  async function loadScans() {
    state.scans = await DB.all();
    const ids = await DB.photoScanIds();
    state.photoIds = new Set(ids);
    pruneThumbUrls();
    renderTicker(); renderHistory(); updateDatalists();
  }
  function hasPhoto(id) { return state.photoIds.has(Number(id)); }
  function pruneThumbUrls() {
    for (const [id, url] of thumbUrls) {
      if (!state.photoIds.has(id)) { URL.revokeObjectURL(url); thumbUrls.delete(id); }
    }
  }
  function forgetThumb(id) {
    const url = thumbUrls.get(Number(id));
    if (url) { URL.revokeObjectURL(url); thumbUrls.delete(Number(id)); }
  }
  function clearPendingSavePhoto() {
    pendingSavePhoto = null;
    if (pendingSavePreviewUrl) { URL.revokeObjectURL(pendingSavePreviewUrl); pendingSavePreviewUrl = ''; }
    renderSavePhotoPreview();
  }
  function renderSavePhotoPreview() {
    const btn = $('#svPhotoPreview');
    const clear = $('#svPhotoClear');
    if (!btn) return;
    if (pendingSavePhoto && pendingSavePreviewUrl) {
      btn.classList.remove('empty');
      const face = $('#svPhotoFace');
      if (face) face.innerHTML = `<img src="${pendingSavePreviewUrl}" alt="Gewähltes Produktfoto">`;
      else btn.innerHTML = `<img src="${pendingSavePreviewUrl}" alt="Gewähltes Produktfoto">`;
      if (clear) clear.classList.remove('hidden');
    } else {
      btn.classList.add('empty');
      const face = $('#svPhotoFace');
      if (face) face.innerHTML = CAM_ICON;
      else btn.innerHTML = CAM_ICON;
      if (clear) clear.classList.add('hidden');
    }
  }
  function lastFor(name, excludeId) {
    const k = P.normName(name); if (!k) return null;
    return state.scans.find(s => s.key === k && s.id !== excludeId) || null;
  }
  function lastText(s) {
    return `Zuletzt: ${P.formatHuf(s.huf)} (${P.formatEur(hufToEur(s.huf))}) bei ${s.market || 'unbekannt'} am ${fmtDay(s.ts)}`;
  }
  function updateDatalists() {
    const names = [...new Set(state.scans.map(s => s.name))].slice(0, 200);
    $('#articleList').innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');
    const markets = [...new Set([state.market, ...LS.get('nearbyShops', []), ...state.scans.map(s => s.market)].filter(Boolean))].slice(0, 50);
    $('#marketList').innerHTML = markets.map(n => `<option value="${esc(n)}">`).join('');
  }
  function refreshEurs() { renderTicker(); renderHistory(); }

  function tickerPriceClass(s) {
    const cmp = P.deCompare(hufToEur(s.huf), s.deEur);
    return cmp && (cmp.kind === 'dearer' || cmp.kind === 'cheaper') ? cmp.kind : '';
  }
  function renderTicker() {
    const items = state.scans.slice(0, 20);
    const inner = $('#tickerInner');
    if (!items.length) { inner.innerHTML = '<span>Noch keine Preise gespeichert – scanne ein Preisschild oder einen Kassenbon.</span>'; return; }
    const html = items.map(s => {
      const kind = tickerPriceClass(s);
      const cls = kind ? ` class="${kind}"` : '';
      return `<span>${esc(s.name)} – <b${cls}>${esc(P.formatHuf(s.huf))}</b> <span class="tickEur${kind ? ' ' + kind : ''}">(${esc(P.formatEur(hufToEur(s.huf)))})</span> – ${esc(s.market || '?')}</span>`;
    }).join('');
    inner.innerHTML = html;
    inner.style.animationDuration = Math.max(20, items.length * 7) + 's';
  }

  let editingId = null, editingDraft = '', editingDeDraft = '', editingFocus = false;
  function previewEditEur(raw) {
    const huf = P.parseManualHuf(raw);
    return huf > 0 ? P.formatEur(hufToEur(huf)) : '–';
  }
  function deDraftFrom(s) {
    return s && s.deEur > 0 ? String(s.deEur).replace('.', ',') : '';
  }
  function deCompareHtml(s) {
    const cmp = P.deCompare(hufToEur(s.huf), s.deEur);
    if (!cmp) return '';
    const label = cmp.kind === 'cheaper' ? 'günstiger in Ungarn' : cmp.kind === 'dearer' ? 'teurer in Ungarn' : 'gleich';
    return `<div class="deCmp ${cmp.kind}"><span class="dePrice">DE: ${esc(P.formatEur(cmp.de))}</span><span>${esc(P.formatSignedEur(cmp.diff))} (${esc(P.formatSignedPct(cmp.pct))}) · ${label}</span></div>`;
  }
  function historyMeta(s) {
    const prev = lastFor(s.name, s.id) && state.scans.find(x => x.key === s.key && x.ts < s.ts);
    const diff = prev ? s.huf - prev.huf : 0;
    return `${esc(s.market || 'Markt unbekannt')} · ${esc(fmtDate(s.ts))}${s.src === 'receipt' ? ' · 🧾' : ''}${prev ? ` · vorher ${esc(P.formatHuf(prev.huf))} (${diff > 0 ? '+' : ''}${diff} Ft)` : ''}`;
  }
  function renderHistory() {
    const q = P.normName($('#histSearch').value);
    const list = state.scans.filter(s => !q || P.normName(s.name + ' ' + s.market).includes(q));
    if (editingId && !list.some(s => s.id === editingId)) { editingId = null; editingDraft = ''; editingDeDraft = ''; }
    const active = document.activeElement;
    const editingField = active && active.classList && (active.classList.contains('hufEdit') || active.classList.contains('deEurEdit')) ? active.classList.contains('deEurEdit') ? '.deEurEdit' : '.hufEdit' : '';
    const keepCaret = !editingFocus && !!editingField;
    const caret = keepCaret ? active.selectionStart : null;
    $('#histList').innerHTML = list.length ? list.map(s => {
      const photoBtn = hasPhoto(s.id)
        ? `<button type="button" class="histPhoto" data-photo="${s.id}" aria-label="Foto von ${esc(s.name)} ansehen"><img alt=""></button>`
        : `<label class="histPhoto empty" aria-label="Kamera für ${esc(s.name)} öffnen">${CAM_ICON}<input class="photoCamHit" type="file" accept="image/*" capture="environment" data-scan="${s.id}"></label>`;
      if (editingId === s.id) {
        return `<li class="editing histItem" data-id="${s.id}">${photoBtn}<div class="histBody"><div class="t"><span>${esc(s.name)}</span><span class="eur editEurLive">${esc(previewEditEur(editingDraft))}</span></div>
        <div class="m">${historyMeta(s)}</div>
        <div class="row editPrices">
          <label>Preis (Ft)
            <input class="hufEdit" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="${esc(editingDraft)}" aria-label="Preis in Forint">
          </label>
          <label>DE-Vergleichspreis (€)
            <input class="deEurEdit" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="optional, z. B. 1,99" value="${esc(editingDeDraft)}" aria-label="DE-Vergleichspreis in Euro">
          </label>
        </div>
        <div class="acts"><button type="button" class="saveEdit" data-save="${s.id}">Speichern</button><button type="button" data-cancel="${s.id}">Abbrechen</button></div></div></li>`;
      }
      return `<li class="histItem" data-id="${s.id}">${photoBtn}<div class="histBody"><div class="t"><span>${esc(s.name)}</span><button type="button" class="priceBtn" data-edit="${s.id}" aria-label="Preis von ${esc(s.name)} ändern">${esc(P.formatHuf(s.huf))} <span class="eur">${esc(P.formatEur(hufToEur(s.huf)))}</span></button></div>
        <div class="m">${historyMeta(s)}</div>
        ${deCompareHtml(s)}
        <div class="acts"><button type="button" data-edit="${s.id}">✏️ Ändern</button><button type="button" data-del="${s.id}">🗑 Löschen</button></div></div></li>`;
    }).join('') : '<li class="small">Keine Einträge.</li>';
    hydrateHistoryPhotos();
    if (editingFocus || keepCaret) {
      const input = $('#histList ' + (keepCaret ? editingField : '.hufEdit'));
      const selectAll = editingFocus;
      editingFocus = false;
      if (input) {
        input.focus();
        if (selectAll) input.select();
        else if (caret != null) input.setSelectionRange(caret, caret);
        if (selectAll) input.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }
  function startEdit(id) {
    const s = state.scans.find(x => x.id === Number(id));
    if (!s) return;
    editingId = s.id;
    editingDraft = String(s.huf);
    editingDeDraft = deDraftFrom(s);
    editingFocus = true;
    renderHistory();
  }
  function cancelEdit() {
    editingId = null;
    editingDraft = '';
    editingDeDraft = '';
    renderHistory();
  }
  async function saveEdit(id) {
    const huf = P.parseManualHuf(editingDraft);
    if (!(huf > 0)) { toast('Kein gültiger Preis'); const input = $('#histList .hufEdit'); if (input) input.focus(); return; }
    const de = P.parseManualEur(editingDeDraft);
    if (!de.ok) { toast('Kein gültiger DE-Vergleichspreis'); const input = $('#histList .deEurEdit'); if (input) input.focus(); return; }
    await DB.updatePrice(Number(id), huf, state.eurPerHuf, de.value);
    editingId = null;
    editingDraft = '';
    editingDeDraft = '';
    await loadScans();
    await renderReceiptList();
    toast(`Preis geändert: ${P.formatHuf(huf)}`);
  }
  $('#histSearch').addEventListener('input', renderHistory);
  $('#histList').addEventListener('click', async (e) => {
    const btn = e.target.closest('button'); if (!btn) return;
    if (btn.dataset.edit) { startEdit(btn.dataset.edit); return; }
    if (btn.dataset.cancel) { cancelEdit(); return; }
    if (btn.dataset.save) { await saveEdit(btn.dataset.save); return; }
    if (btn.dataset.photo && btn.classList.contains('histPhoto')) { openPhotoViewer(Number(btn.dataset.photo)); return; }
    const id = btn.dataset.del; if (!id) return;
    const decision = Photos.deleteProductDecision(confirm(Photos.confirmProductDeleteText(hasPhoto(id))));
    if (!decision.deleteProduct) return;
    if (editingId === Number(id)) { editingId = null; editingDraft = ''; editingDeDraft = ''; }
    forgetThumb(id);
    await DB.del(Number(id)); await loadScans();
    toast('Artikel gelöscht');
  });
  $('#histList').addEventListener('change', (e) => {
    const input = e.target;
    if (!input.classList || !input.classList.contains('photoCamHit')) return;
    photoTarget = { kind: 'scan', id: Number(input.dataset.scan) };
    applyPickedPhoto(input.files && input.files[0]);
  });
  $('#histList').addEventListener('input', (e) => {
    if (e.target.classList.contains('hufEdit')) {
      editingDraft = e.target.value;
      const eur = $('#histList .editEurLive');
      if (eur) eur.textContent = previewEditEur(editingDraft);
      return;
    }
    if (e.target.classList.contains('deEurEdit')) editingDeDraft = e.target.value;
  });
  $('#histList').addEventListener('keydown', (e) => {
    if (!e.target.classList.contains('hufEdit') && !e.target.classList.contains('deEurEdit')) return;
    if (e.key === 'Enter') { e.preventDefault(); saveEdit(editingId); }
    if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
  });
  $('#btnExport').addEventListener('click', () => {
    const rows = [['Datum', 'Artikel', 'Preis HUF', 'Preis EUR', 'Markt', 'Quelle', 'DE-Vergleichspreis EUR', 'Differenz EUR', 'Differenz %']]
      .concat(state.scans.map(s => {
        const hu = hufToEur(s.huf);
        const cmp = P.deCompare(hu, s.deEur);
        return [new Date(s.ts).toISOString(), s.name, s.huf, (hu || 0).toFixed(2), s.market, s.src, cmp ? cmp.de.toFixed(2) : '', cmp ? cmp.diff.toFixed(2) : '', cmp ? String(cmp.pct) : ''];
      }));
    const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
    a.download = 'forint-preise.csv'; a.click();
  });

  // ---------------- Tabs ----------------
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
    state.paused = b.dataset.view !== 'camera' || state.userPaused;
    if (b.dataset.view === 'fuel') { openFuelTab(); setTimeout(() => fuelMap && fuelMap.invalidateSize(), 60); }
    if (b.dataset.view === 'receipt') renderReceiptList();
  }));

  // ---------------- OCR ----------------
  const abs = (p) => new URL(p, location.href).href;
  const TESS = { workerPath: abs('vendor/tesseract/worker.min.js'), corePath: abs('vendor/tesseract/core'), langPath: abs('vendor/tesseract/lang') };
  let priceWorker = null, textWorker = null;
  async function getPriceWorker() {
    if (!priceWorker) priceWorker = (async () => {
      const w = await Tesseract.createWorker('eng', 1, TESS);
      await w.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '0123456789 .,-FtHUft/kgl%', user_defined_dpi: '300' });
      return w;
    })();
    return priceWorker;
  }
  async function getTextWorker() {
    if (!textWorker) textWorker = (async () => {
      const w = await Tesseract.createWorker('hun', 1, TESS);
      try { await w.setParameters({ preserve_interword_spaces: '1' }); } catch (e) { /* hun-Worker bleibt nutzbar */ }
      return w;
    })();
    return textWorker;
  }

  // ---------------- Kamera / Live-Erkennung ----------------
  const video = $('#video');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const ocrCanvas = document.createElement('canvas');
  const ocrCtx = ocrCanvas.getContext('2d', { willReadFrequently: true });
  const shelfCanvas = document.createElement('canvas');
  const shelfCtx = shelfCanvas.getContext('2d', { willReadFrequently: true });
  const priceVoter = window.ForintOcr ? window.ForintOcr.createVoter({ windowSize: 4, need: 2 }) : null;
  let stream = null, loopRunning = false, shown = null, shownAt = 0, frameNo = 0, ocrAttempt = 0;

  async function startCamera() {
    $('#camErr').textContent = '';
    if (!navigator.mediaDevices?.getUserMedia) { $('#camErr').textContent = 'Kamera nicht verfügbar. Die App muss über https geöffnet werden.'; return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      video.srcObject = stream; await video.play();
      $('#camStart').classList.add('hidden');
      if (priceVoter) priceVoter.reset();
      ocrAttempt = 0;
      renderTrPanel();
      LS.set('camOk', true);
      detectMarket();
      $('#ocrStatus').textContent = 'OCR lädt…';
      await getPriceWorker();
      $('#ocrStatus').textContent = 'Suche Preis…';
      if (!loopRunning) loop();
    } catch (e) {
      $('#camErr').textContent = 'Kamera-Fehler: ' + (e.name === 'NotAllowedError' ? 'Zugriff verweigert. In iOS: Einstellungen › Safari › Kamera › Erlauben.' : e.message);
    }
  }
  $('#btnStartCam').addEventListener('click', startCamera);

  function grabCrop() {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    // Dieselbe Fläche für Preis und Übersetzung: das Innere des sichtbaren Rahmens,
    // über object-fit: cover in Videokoordinaten (nicht ein festes Prozentband).
    const view = video.getBoundingClientRect();
    const frameEl = $('#scanFrame');
    if (!view.width || !view.height || !frameEl || !window.ForintCrop) return null;
    const fr = frameEl.getBoundingClientRect();
    const cs = getComputedStyle(frameEl);
    const bl = parseFloat(cs.borderLeftWidth) || 0;
    const br = parseFloat(cs.borderRightWidth) || 0;
    const bt = parseFloat(cs.borderTopWidth) || 0;
    const bb = parseFloat(cs.borderBottomWidth) || 0;
    const mapped = window.ForintCrop.mapCoverCrop(vw, vh, view.width, view.height, {
      x: (fr.left - view.left) + bl,
      y: (fr.top - view.top) + bt,
      w: Math.max(1, fr.width - bl - br),
      h: Math.max(1, fr.height - bt - bb),
    });
    if (!mapped) return null;
    // Kleine Ausschnitte hochskalieren, große auf OCR-taugliche Breite begrenzen.
    let k = 1;
    if (mapped.sw < 720) k = 720 / mapped.sw;
    if (mapped.sh * k < 180) k = 180 / mapped.sh;
    if (mapped.sw * k > 1200) k = 1200 / mapped.sw;
    canvas.width = Math.max(1, Math.round(mapped.sw * k));
    canvas.height = Math.max(1, Math.round(mapped.sh * k));
    ctx.filter = 'none';
    ctx.drawImage(video, mapped.sx, mapped.sy, mapped.sw, mapped.sh, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function paintImage(targetCanvas, targetCtx, img) {
    if (!img) return null;
    targetCanvas.width = img.width;
    targetCanvas.height = img.height;
    const id = targetCtx.createImageData(img.width, img.height);
    id.data.set(img.data);
    targetCtx.putImageData(id, 0, 0);
    return targetCanvas;
  }

  function shelfFromCrop(src) {
    shelfCanvas.width = src.width;
    shelfCanvas.height = src.height;
    shelfCtx.filter = 'grayscale(1) contrast(1.25)';
    shelfCtx.drawImage(src, 0, 0);
    shelfCtx.filter = 'none';
    return shelfCanvas;
  }

  function linesFromResult(data, width, height) {
    const W = width || canvas.width;
    const H = height || canvas.height;
    const lines = data.lines || [];
    const maxH = Math.max(1, ...lines.map(l => (l.bbox.y1 - l.bbox.y0) || 1));
    return lines.map(l => {
      const h = (l.bbox.y1 - l.bbox.y0) || 1;
      const cutBottom = l.bbox.y1 > H - 5 && h < maxH * 0.72;
      const cutTop = l.bbox.y0 < 5 && h < maxH * 0.55;
      return {
        text: l.text,
        height: h,
        edge: l.bbox.x0 < 6 || l.bbox.x1 > W - 6,
        cut: cutBottom || cutTop,
      };
    });
  }

  function priceFromOcr(data, width, height) {
    const lines = linesFromResult(data, width, height);
    return P.bestPrice(lines.length ? lines : data.text);
  }

  async function recognizePrice(src) {
    const O = window.ForintOcr;
    const w = await getPriceWorker();
    if (!O) {
      const { data } = await w.recognize(src);
      window.__lastOcr = { text: data.text, lines: linesFromResult(data, src.width, src.height) };
      return priceFromOcr(data, src.width, src.height);
    }
    const img = ctx.getImageData(0, 0, src.width, src.height);
    const plan = O.variantPlan(img);
    const found = [];
    // Normalfall zuerst. Weitere Varianten nur, wenn kein sicherer Preis da ist.
    for (let i = 0; i < plan.length && i < 3; i++) {
      const name = plan[i];
      const variant = O.renderVariant(img, name);
      const ocrCanvasNow = paintImage(ocrCanvas, ocrCtx, variant) || src;
      const result = await w.recognize(ocrCanvasNow);
      const price = priceFromOcr(result.data, ocrCanvasNow.width, ocrCanvasNow.height);
      found.push({ price, variant: name });
      window.__lastOcr = { text: result.data.text, lines: linesFromResult(result.data, ocrCanvasNow.width, ocrCanvasNow.height), variant: name };
      if (O.confidentPrice(price)) break;
    }
    ocrAttempt++;
    return O.pickBestPrice(found);
  }

  async function loop() {
    loopRunning = true;
    while (stream) {
      const t0 = Date.now();
      if (!state.paused && video.readyState >= 2) {
        try {
          const c = grabCrop();
          if (c) {
            const p = await recognizePrice(c);
            const accepted = priceVoter ? priceVoter.push(p) : (p ? p.value : null);
            if (accepted) { shown = accepted; shownAt = Date.now(); }
            frameNo++;
            // Text-OCR getrennt und gedrosselt: der Preis-Worker (nur Ziffern) bleibt unverändert.
            const dueMatch = LS.get('ocrText', false) && frameNo % 3 === 0;
            const dueTr = liveTranslateOn() && frameNo >= 2 && Date.now() >= trNextAt;
            if (dueMatch || dueTr) {
              if (liveTranslateOn()) trNextAt = Date.now() + TR_GAP;
              await readShelf(shelfFromCrop(c));
            }
          }
        } catch (e) { console.warn('OCR', e); }
        renderOverlay();
      }
      const wait = Math.max(80, 420 - (Date.now() - t0));
      await new Promise(r => setTimeout(r, wait));
    }
    loopRunning = false;
  }

  let matched = null, matchedAt = 0;
  let shelfGen = 0, trShown = [], trShownAt = 0, trNote = '', trNextAt = 0, trTimer = 0, trReq = 0, trActiveKey = '';
  let onlineBusy = false, stickKey = '', shownKey = '';
  const trGate = window.ForintHuDe.createTranslateGate({ stableReads: 2, debounceMs: 700, minIntervalMs: 8000 });
  const TR_GAP = 2800;

  function liveTranslateOn() { return LS.get('liveTranslate', true) !== false; }

  function renderTrLine(line) {
    const H = window.ForintHuDe;
    const hus = line.huLines && line.huLines.length ? line.huLines : (line.hu ? [line.hu] : []);
    const huHtml = hus.map(h => `<div class="hu">${esc(h)}</div>`).join('');
    if (!line.de) return `<div class="trLine">${huHtml}</div>`;
    const same = hus.length === 1 && H.fold(line.de) === H.fold(hus[0]);
    if (same) return `<div class="trLine"><div class="de">${esc(hus[0])}</div></div>`;
    return `<div class="trLine"><div class="de">${esc(line.de)}</div>${huHtml}</div>`;
  }

  function renderTrPanel() {
    const on = liveTranslateOn();
    const btn = $('#btnLiveTr');
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.textContent = on ? 'Übersetzen: an' : 'Übersetzen: aus';
      btn.classList.toggle('on', on);
    }
    const panel = $('#trPanel');
    if (!panel) return;
    const camOn = $('#camStart').classList.contains('hidden');
    if (!on || !camOn) { panel.classList.add('hidden'); return; }
    const fresh = trShown.length && (state.paused || Date.now() - trShownAt < 8000);
    panel.classList.remove('hidden');
    const pending = fresh && trShown.some(l => !l.de);
    const html = fresh
      ? trShown.map(renderTrLine).join('') + (pending ? '<div class="trWait">Übersetze…</div>' : '')
      : '<div class="trWait">Schildtext wird gelesen…</div>';
    const list = $('#trList');
    if (list && list.dataset.html !== html) { list.dataset.html = html; list.innerHTML = html; }
    const note = $('#trNote');
    if (note) note.textContent = fresh ? trNote : '';
  }

  function rememberLineCache(cache, key, de) {
    cache[key] = de;
    const keys = Object.keys(cache);
    while (keys.length > 100) delete cache[keys.shift()];
    LS.set('huDeLineCache', cache);
  }

  function updateShelfFromOcr(text) {
    const H = window.ForintHuDe;
    const lines = H.shelfTextLines(text);
    let key = lines.map(l => H.fold(l)).join('\n');
    if (!key) { renderTrPanel(); return; }
    // Ein verrutschter Buchstabe soll die laufende Übersetzung nicht verwerfen.
    if (stickKey && H.nearKey(stickKey, key)) key = stickKey;
    else stickKey = key;
    const decision = trGate.observe(key, Date.now());
    if (decision.state === 'same') {
      trShownAt = Date.now();
      renderTrPanel();
      return;
    }
    const cache = LS.get('huDeLineCache', {});
    const offline = navigator.onLine === false;
    const plan = H.composeShelf(lines, cache, { mode: offline ? 'offline' : 'pending' });
    const keepOnline = decision.state === 'unstable' && shownKey && H.nearKey(shownKey, key) && trShown.some(l => l.via === 'online');
    if (!keepOnline) {
      trActiveKey = key;
      shownKey = key;
      trShown = plan.show;
      trNote = plan.note;
      trShownAt = Date.now();
    } else trShownAt = Date.now();
    clearTimeout(trTimer);
    if (offline || !plan.pending.length) {
      if (!offline && !plan.pending.length) trGate.markSent(key, Date.now());
      renderTrPanel();
      return;
    }
    // MyMemory erst, wenn derselbe Text zweimal da war und die Entprellung vorbei ist.
    if (decision.state === 'unstable') { renderTrPanel(); return; }
    if (decision.state === 'send' && !onlineBusy) translateShelf(lines, key);
    else if (decision.waitMs) trTimer = setTimeout(() => updateShelfFromOcr(text), decision.waitMs + 30);
    renderTrPanel();
  }

  async function translateShelf(lines, key) {
    const H = window.ForintHuDe;
    const token = ++trReq;
    trGate.markSent(key, Date.now());
    const cache = LS.get('huDeLineCache', {});
    const plan = H.composeShelf(lines, cache, { mode: 'pending' });
    if (!plan.pending.length || navigator.onLine === false) {
      const done = H.composeShelf(lines, cache, { mode: navigator.onLine === false ? 'offline' : 'failed' });
      if (token !== trReq || key !== trActiveKey) return;
      trShown = done.show;
      trNote = done.note;
      trShownAt = Date.now();
      renderTrPanel();
      return;
    }
    onlineBusy = true;
    try {
      const text = await translateHuDeOnline(plan.pending.join('\n'));
      if (token !== trReq || key !== trActiveKey || !liveTranslateOn()) return;
      const bundled = text ? H.bundleMachineTranslation(plan.pending, text) : null;
      const fresh = LS.get('huDeLineCache', {});
      if (bundled && bundled.mode === 'lines') {
        plan.pending.forEach((hu, i) => rememberLineCache(fresh, H.fold(hu), bundled.parts[i]));
      } else if (bundled && bundled.mode === 'block') {
        rememberLineCache(fresh, H.fold(plan.pending.join('\n')), bundled.de);
      }
      const mode = bundled ? 'pending' : 'failed';
      const done = H.composeShelf(lines, LS.get('huDeLineCache', {}), { mode });
      if (token !== trReq || key !== trActiveKey) return;
      trShown = done.show;
      trNote = done.note;
      trShownAt = Date.now();
    } catch (e) {
      if (token !== trReq || key !== trActiveKey) return;
      const done = H.composeShelf(lines, LS.get('huDeLineCache', {}), { mode: 'failed' });
      trShown = done.show;
      trNote = done.note || 'Nur Wörterbuch (offline)';
      trShownAt = Date.now();
    } finally {
      onlineBusy = false;
      renderTrPanel();
    }
  }

  async function readShelf(c) {
    const gen = ++shelfGen;
    const wantTr = liveTranslateOn();
    try {
      const w = await getTextWorker();
      if (gen !== shelfGen || !stream) return;
      if (wantTr) await w.setParameters({ tessedit_pageseg_mode: '6' });
      const { data } = await w.recognize(c);
      if (gen !== shelfGen) return;
      const text = data.text || '';
      state.labelOcr = text;
      const txt = ' ' + P.normName(text) + ' ';
      const keys = [...new Set(state.scans.map(s => s.key))].filter(k => k.length >= 4);
      const hit = keys.find(k => txt.includes(' ' + k + ' ')) || keys.find(k => k.split(' ').filter(t => t.length >= 4).every(t => txt.includes(t)) && k.split(' ').some(t => t.length >= 4));
      if (hit) { matched = state.scans.find(s => s.key === hit); matchedAt = Date.now(); }
      if (wantTr && liveTranslateOn()) updateShelfFromOcr(text);
    } catch (e) { console.warn(e); }
    finally {
      if (wantTr) {
        try {
          const w = await getTextWorker();
          if (gen === shelfGen) await w.setParameters({ tessedit_pageseg_mode: '3' });
        } catch (e) { /* Worker bleibt nutzbar */ }
      }
    }
  }

  $('#btnLiveTr').addEventListener('click', () => {
    const on = !liveTranslateOn();
    LS.set('liveTranslate', on);
    if (on) trNextAt = 0;
    else { clearTimeout(trTimer); trReq++; }
    renderTrPanel();
  });
  window.addEventListener('online', () => { trGate.forget(); });

  function renderOverlay() {
    const ov = $('#overlay');
    if (shown && Date.now() - shownAt < 4000) {
      ov.classList.remove('hidden');
      $('#ovEur').textContent = state.eurPerHuf ? P.formatEur(hufToEur(shown)) : 'Kein Kurs';
      $('#ovHuf').textContent = P.formatHuf(shown);
      $('#ocrStatus').textContent = state.paused ? 'Pausiert' : 'Erkannt ✓';
    } else {
      ov.classList.add('hidden');
      $('#ocrStatus').textContent = state.paused ? 'Pausiert' : 'Suche Preis…';
    }
    const last = matched && Date.now() - matchedAt < 8000 ? matched : null;
    $('#ovLast').classList.toggle('hidden', !last);
    if (last) { $('#ovLast').textContent = `${last.name} · ${lastText(last)}`; ov.classList.remove('hidden'); }
    $('#camWrap').classList.toggle('priceShown', !ov.classList.contains('hidden'));
    renderTrPanel();
  }

  $('#btnPause').addEventListener('click', () => {
    state.userPaused = !state.userPaused; state.paused = state.userPaused;
    $('#btnPause').textContent = state.paused ? '▶︎ Weiter' : '⏸ Pause';
    if (state.paused) { shownAt = Date.now() + 1e9; } else { shownAt = Date.now(); }
    renderOverlay();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stream?.getTracks().forEach(t => t.stop()); stream = null; }
    else if (LS.get('camOk', false) && $('#view-camera').classList.contains('active') && !stream) startCamera();
  });

  // ---------------- Produktfotos ----------------
  async function hydrateHistoryPhotos() {
    const gen = ++histPhotoGen;
    const nodes = [...$('#histList').querySelectorAll('button.histPhoto[data-photo]')];
    for (const btn of nodes) {
      const id = Number(btn.dataset.photo);
      if (!hasPhoto(id)) continue;
      let url = thumbUrls.get(id);
      if (!url) {
        const rec = await DB.getPhoto(id);
        if (gen !== histPhotoGen) return;
        if (!rec || !rec.thumb) continue;
        url = URL.createObjectURL(rec.thumb);
        thumbUrls.set(id, url);
      }
      const img = btn.querySelector('img');
      if (img && img.src !== url) img.src = url;
    }
  }
  function scanById(id) { return state.scans.find(s => s.id === Number(id)) || null; }
  async function openPhotoViewer(id) {
    const rec = await DB.getPhoto(id);
    if (!rec || !rec.blob) { toast('Kein Foto gespeichert'); return; }
    const s = scanById(id);
    viewingPhotoId = Number(id);
    const img = $('#photoViewImg');
    if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    const url = URL.createObjectURL(rec.blob);
    img.dataset.url = url;
    img.src = url;
    img.alt = s ? ('Foto von ' + s.name) : 'Produktfoto';
    $('#photoViewTitle').textContent = s ? s.name : 'Produktfoto';
    $('#photoViewDlg').showModal();
  }
  function closePhotoViewer() {
    const dlgEl = $('#photoViewDlg');
    const img = $('#photoViewImg');
    if (img.dataset.url) { URL.revokeObjectURL(img.dataset.url); img.dataset.url = ''; }
    img.removeAttribute('src');
    viewingPhotoId = null;
    if (dlgEl.open) dlgEl.close();
  }
  function pickPhoto(source) {
    const input = source === 'cam' ? $('#photoCam') : $('#photoLib');
    if (!input) return;
    input.value = '';
    input.click();
  }
  async function storePreparedPhoto(scanId, prepared) {
    forgetThumb(scanId);
    await DB.putPhoto(scanId, prepared);
    state.photoIds.add(Number(scanId));
    const thumbUrl = URL.createObjectURL(prepared.thumb);
    thumbUrls.set(Number(scanId), thumbUrl);
  }
  async function applyPickedPhoto(file) {
    if (!file || !photoTarget) return;
    toast('Foto wird vorbereitet…', 1800);
    try {
      const prepared = await Photos.preparePhoto(file);
      if (photoTarget.kind === 'save') {
        pendingSavePhoto = prepared;
        if (pendingSavePreviewUrl) URL.revokeObjectURL(pendingSavePreviewUrl);
        pendingSavePreviewUrl = URL.createObjectURL(prepared.thumb);
        renderSavePhotoPreview();
        if (savePhotoPick && !$('#saveDlg').open) $('#saveDlg').showModal();
        savePhotoPick = false;
        toast('Foto bereit zum Speichern');
        return;
      }
      await storePreparedPhoto(photoTarget.id, prepared);
      closePhotoViewer();
      renderHistory();
      toast('Foto gespeichert');
    } catch (e) {
      savePhotoPick = false;
      if (photoTarget && photoTarget.kind === 'save' && !$('#saveDlg').open) $('#saveDlg').showModal();
      toast(e.message || 'Foto konnte nicht gelesen werden');
    }
  }
  async function deletePhotoOnly(id) {
    const decision = Photos.deletePhotoDecision(confirm(Photos.confirmPhotoDeleteText()));
    if (!decision.deletePhoto) return;
    forgetThumb(id);
    await DB.deletePhoto(id);
    state.photoIds.delete(Number(id));
    closePhotoViewer();
    renderHistory();
    toast('Foto gelöscht');
  }
  $('#photoViewClose').addEventListener('click', closePhotoViewer);
  $('#photoViewDlg').addEventListener('close', () => {
    const img = $('#photoViewImg');
    if (img.dataset.url) { URL.revokeObjectURL(img.dataset.url); img.dataset.url = ''; }
    viewingPhotoId = null;
  });
  $('#photoViewReplace').addEventListener('click', () => {
    const id = viewingPhotoId;
    if (!id) return;
    photoTarget = { kind: 'scan', id };
    closePhotoViewer();
    pickPhoto('cam');
  });
  $('#photoViewLib').addEventListener('click', () => {
    const id = viewingPhotoId;
    if (!id) return;
    photoTarget = { kind: 'scan', id };
    pickPhoto('lib');
  });
  $('#photoViewDelete').addEventListener('click', () => {
    if (viewingPhotoId) deletePhotoOnly(viewingPhotoId);
  });
  $('#photoCam').addEventListener('change', (e) => applyPickedPhoto(e.target.files && e.target.files[0]));
  $('#photoLib').addEventListener('change', (e) => applyPickedPhoto(e.target.files && e.target.files[0]));

  // ---------------- Speichern-Dialog ----------------
  const dlg = $('#saveDlg');
  function updSaveDlg() {
    const huf = parseInt($('#svHuf').value, 10);
    $('#svEur').value = huf > 0 && state.eurPerHuf ? P.formatEur(hufToEur(huf)) : '';
    const l = lastFor($('#svName').value);
    $('#svLast').textContent = l ? lastText(l) : '';
  }
  function openSave(huf) {
    $('#svHuf').value = huf || '';
    const remembered = matched && Date.now() - matchedAt < 8000 ? matched.name : '';
    const fromOcr = !remembered && state.labelOcr ? scanNameFromOcr(state.labelOcr) : '';
    const src = remembered || fromOcr || '';
    const tr = src && wantTranslate() ? window.ForintHuDe.translateLine(src) : null;
    if (tr && tr.de && tr.complete && window.ForintHuDe.fold(tr.de) !== window.ForintHuDe.fold(src)) {
      $('#svName').value = tr.de;
      $('#svHu').textContent = src;
    } else {
      $('#svName').value = remembered || src;
      $('#svHu').textContent = '';
      if (tr && !tr.complete && src) fillScanTranslation(src);
    }
    $('#svMarket').value = LS.get('fixedMarket', '') || state.market || '';
    if ($('#svDeEur')) $('#svDeEur').value = '';
    if (!savePhotoPick) clearPendingSavePhoto();
    updSaveDlg();
    dlg.showModal();
    if (!$('#svMarket').value) detectMarket().then(m => { if (!$('#svMarket').value) $('#svMarket').value = m; });
    setTimeout(() => $('#svName').focus(), 50);
  }
  ['input', 'change'].forEach(ev => { $('#svName').addEventListener(ev, updSaveDlg); $('#svHuf').addEventListener(ev, updSaveDlg); });
  $('#btnSave').addEventListener('click', () => openSave(shown && Date.now() - shownAt < 15000 ? shown : (shown || '')));
  $('#btnManual').addEventListener('click', () => openSave(''));
  $('#svPhotoCamHit').addEventListener('click', () => {
    photoTarget = { kind: 'save' };
    savePhotoPick = true;
  });
  $('#svPhotoCamHit').addEventListener('change', (e) => {
    photoTarget = { kind: 'save' };
    savePhotoPick = true;
    applyPickedPhoto(e.target.files && e.target.files[0]);
  });
  $('#svPhotoLib').addEventListener('click', () => {
    photoTarget = { kind: 'save' };
    savePhotoPick = true;
    pickPhoto('lib');
  });
  $('#svPhotoClear').addEventListener('click', () => clearPendingSavePhoto());
  dlg.addEventListener('close', async () => {
    if (savePhotoPick && dlg.returnValue !== 'ok') return;
    if (dlg.returnValue !== 'ok') { clearPendingSavePhoto(); return; }
    const huf = parseInt($('#svHuf').value, 10);
    const name = $('#svName').value.trim() || 'Artikel';
    if (!(huf > 0)) { toast('Kein gültiger Preis'); return; }
    const de = P.parseManualEur($('#svDeEur') ? $('#svDeEur').value : '');
    if (!de.ok) { toast('Kein gültiger DE-Vergleichspreis'); return; }
    const market = $('#svMarket').value.trim();
    const rec = { name, key: P.normName(name), huf, eurPerHuf: state.eurPerHuf, market, ts: Date.now(), lat: state.pos?.lat, lon: state.pos?.lon, src: 'camera' };
    if (de.value > 0) rec.deEur = de.value;
    const id = await DB.add(rec);
    if (pendingSavePhoto && id) await storePreparedPhoto(id, pendingSavePhoto);
    const hadPhoto = !!pendingSavePhoto;
    clearPendingSavePhoto();
    await loadScans();
    toast(hadPhoto ? `Gespeichert mit Foto: ${name}` : `Gespeichert: ${name} ${P.formatHuf(huf)}`);
  });

  // ---------------- Tankstellen ----------------
  const F = window.ForintFuel;
  let fuelSeq = 0, fuelGeoTimer = null, lastNominatim = 0, routeTarget = null, keepFuelHint = false;

  function mapsPref() {
    const v = LS.get('mapsApp', 'apple');
    return v === 'google' ? 'google' : 'apple';
  }
  function showFuelWhere(place) {
    const el = $('#fuelWhere');
    if (!el) return;
    el.textContent = F.placeHeading(place) || '';
  }
  function saveFuelPlace(loc) {
    const place = {
      lat: loc.lat, lon: loc.lon,
      label: loc.label || '',
      town: loc.town || '',
      postcode: loc.postcode || '',
      country: loc.country || '',
      query: loc.query || '',
      ts: Date.now(),
    };
    LS.set('fuelPos', place);
    showFuelWhere(place);
    const hint = $('#fuelHint');
    if (hint && !keepFuelHint) hint.classList.add('hidden');
    return place;
  }
  function showLastFuel() { showFuelWhere(LS.get('fuelPos', null)); }
  function kmText(d) { return (Math.round(d * 10) / 10).toFixed(1).replace('.', ',') + ' km'; }
  function whenText(v) { return v ? F.formatUpdatedAt(v) : ''; }
  function priceHtml(p) {
    const text = F.formatFuelPrice(p, state.eurPerHuf);
    if (!text) return '<span class="missing">Preis nicht verfügbar</span>';
    return '<b class="' + (p.stale ? 'stale' : '') + '">' + esc(text) + '</b>';
  }
  function openExternal(url) {
    // Home-Screen-PWA: ein echter target=_blank-Klick verlässt die App (Safari),
    // und Safari übergibt maps.apple.com / Google Maps an die Karten-App.
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  function openRouteSheet(st) {
    routeTarget = st;
    const pref = mapsPref();
    $('#routeName').textContent = (st.name || 'Tankstelle') + (st.address ? ' · ' + st.address : '');
    $('#routeApple').classList.toggle('primary', pref === 'apple');
    $('#routeGoogle').classList.toggle('primary', pref === 'google');
    $('#routeApple').textContent = pref === 'apple' ? '🍎 Apple Karten (Standard)' : '🍎 Apple Karten';
    $('#routeGoogle').textContent = pref === 'google' ? '🗺 Google Maps (Standard)' : '🗺 Google Maps';
    $('#routeDlg').showModal();
  }
  function chooseRoute(app) {
    if (!routeTarget) return;
    LS.set('mapsApp', app === 'google' ? 'google' : 'apple');
    const url = F.mapsUrl(app, routeTarget.lat, routeTarget.lon);
    const dlg = $('#routeDlg');
    if (dlg.open) dlg.close();
    openExternal(url);
  }
  $('#routeApple').addEventListener('click', () => chooseRoute('apple'));
  $('#routeGoogle').addEventListener('click', () => chooseRoute('google'));
  $('#routeCancel').addEventListener('click', () => { if ($('#routeDlg').open) $('#routeDlg').close(); });

  async function fetchJsonSoft(url, timeoutMs = 20000, headers) {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ctrl.signal, referrerPolicy: 'origin', headers: Object.assign({ Accept: 'application/json' }, headers || {}) });
      const json = await r.json().catch(() => null);
      return { http: r.status, json };
    } catch (e) {
      return { http: 0, json: null, error: e.name === 'AbortError' ? 'Zeitüberschreitung' : e.message };
    } finally { clearTimeout(to); }
  }
  async function nominatimGet(url) {
    const wait = Math.max(0, 1100 - (Date.now() - lastNominatim));
    if (wait) await new Promise(r => setTimeout(r, wait));
    lastNominatim = Date.now();
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await fetch(url, {
        signal: ctrl.signal, referrerPolicy: 'origin',
        headers: { Accept: 'application/json', 'Accept-Language': 'de' },
      });
      if (r.status === 429) throw new Error('Nominatim-Limit, bitte kurz warten');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(to); }
  }

  let fuelMap = null, fuelLayer = null, fuelHere = null, fuelCardStation = null;
  function ensureFuelMap() {
    const el = $('#fuelMap');
    el.classList.remove('hidden');
    if (fuelMap || !window.L) { if (fuelMap) setTimeout(() => fuelMap.invalidateSize(), 40); return fuelMap; }
    fuelMap = L.map(el, { zoomControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a>',
    }).addTo(fuelMap);
    fuelMap.setView([51.2, 10.4], 6);
    setTimeout(() => fuelMap.invalidateSize(), 60);
    return fuelMap;
  }
  function renderFuelMap(loc, stations) {
    const map = ensureFuelMap();
    if (!map || !loc) return;
    if (fuelLayer) map.removeLayer(fuelLayer);
    if (fuelHere) map.removeLayer(fuelHere);
    fuelLayer = L.layerGroup().addTo(map);
    fuelHere = L.circleMarker([loc.lat, loc.lon], { radius: 8, color: '#eef5f1', weight: 2, fillColor: '#2fbf71', fillOpacity: 1 })
      .addTo(map).bindTooltip('Standort');
    const bounds = [[loc.lat, loc.lon]];
    stations.forEach((s, i) => {
      const caption = F.pinCaption(s);
      const wide = Math.min(168, Math.max(34, caption.length * 7 + 12));
      const marker = L.marker([s.lat, s.lon], {
        title: s.name,
        icon: L.divIcon({
          className: 'fuel-pin-wrap',
          html: '<div class="fuel-pin">' + (i + 1) + '</div>' + (caption ? '<div class="fuel-pin-price">' + esc(caption) + '</div>' : ''),
          iconSize: caption ? [wide, 52] : [34, 34],
          iconAnchor: caption ? [wide / 2, 17] : [17, 17],
        }),
      });
      marker.on('click', () => showFuelCard(s, i));
      marker.addTo(fuelLayer);
      bounds.push([s.lat, s.lon]);
    });
    if (stations.length) map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    else map.setView([loc.lat, loc.lon], 13);
    setTimeout(() => { map.invalidateSize(); layoutPinLabels(); }, 80);
    if (!map._pinLayout) {
      map._pinLayout = () => layoutPinLabels();
      map.on('zoomend', map._pinLayout);
    }
  }
  function layoutPinLabels() {
    const nodes = [...document.querySelectorAll('#fuelMap .fuel-pin-price')];
    nodes.forEach(n => { n.style.transform = ''; });
    nodes.forEach((n, i) => {
      let guard = 0;
      while (guard < 5) {
        const a = n.getBoundingClientRect();
        const hit = nodes.slice(0, i).some(o => {
          const b = o.getBoundingClientRect();
          return Math.abs((a.left + a.width / 2) - (b.left + b.width / 2)) < (a.width + b.width) / 2 - 2
            && Math.abs((a.top + a.height / 2) - (b.top + b.height) / 2) < (a.height + b.height) / 2 + 2;
        });
        if (!hit) break;
        guard++;
        const shift = (guard % 2 ? 1 : -1) * 16 * Math.ceil(guard / 2);
        n.style.transform = 'translate(' + shift + 'px, ' + (guard % 2 ? 8 : 0) + 'px)';
      }
    });
  }
  function quoteMeta(q) {
    if (!q) return '';
    const updated = (q.petrol && q.petrol.updated) || (q.e10 && q.e10.updated) || (q.diesel && q.diesel.updated);
    const whenLabel = updated ? 'Aktualisiert: ' + whenText(updated) : '';
    if (String(q.source || '').toLowerCase().includes('nakordoni')) {
      return '<a href="https://nakordoni.eu" target="_blank" rel="noopener">Preise: nakordoni.eu</a>' + (whenLabel ? ' · ' + esc(whenLabel) : '');
    }
    return 'Quelle: ' + esc(q.source || '') + (whenLabel ? ' · ' + esc(whenLabel) : '');
  }
  function extraHtml(q) {
    if (!q || !q.extras || !q.extras.length) return '';
    return 'Weitere Sorten: ' + q.extras.map(x => esc(x.label || x.grade) + ' ' + priceHtml(x)).join(' · ');
  }
  function showFuelCard(s, index) {
    fuelCardStation = s;
    const q = s.quote;
    $('#fcName').textContent = (index + 1) + '. ' + (s.name || 'Tankstelle');
    $('#fcDist').textContent = kmText(s.d);
    $('#fcAddr').textContent = s.address || '';
    const grades = F.fuelGradeLines(q);
    $('#fcPetrol').innerHTML = esc(grades[0].label) + ': ' + priceHtml(grades[0].price);
    $('#fcE10').innerHTML = esc(grades[1].label) + ': ' + priceHtml(grades[1].price);
    $('#fcE10').classList.remove('hidden');
    $('#fcDiesel').innerHTML = esc(grades[2].label) + ': ' + priceHtml(grades[2].price);
    $('#fcExtra').innerHTML = extraHtml(q);
    $('#fcMeta').innerHTML = quoteMeta(q);
    const pref = mapsPref();
    $('#fcRoute').textContent = pref === 'google' ? 'Route in Google Maps' : 'Route in Apple Karten';
    $('#fcAlt').textContent = pref === 'google' ? 'Stattdessen Apple Karten' : 'Stattdessen Google Maps';
    $('#fuelCard').classList.remove('hidden');
    $('#fuelList').querySelectorAll('li').forEach(li => li.classList.toggle('active', Number(li.dataset.i) === index));
    if (fuelMap) fuelMap.panTo([s.lat, s.lon]);
  }
  function openFuelRoute(app) {
    if (!fuelCardStation) return;
    openExternal(F.mapsUrl(app, fuelCardStation.lat, fuelCardStation.lon));
  }
  $('#fcRoute').addEventListener('click', () => openFuelRoute(mapsPref()));
  $('#fcAlt').addEventListener('click', () => openFuelRoute(mapsPref() === 'google' ? 'apple' : 'google'));
  function renderFuel(stations, noteHtml) {
    $('#fuelInfo').innerHTML = noteHtml;
    $('#fuelList').innerHTML = stations.length ? stations.map((s, i) => {
      const title = esc(s.name) + (s.brand && s.name && s.brand !== s.name ? ' – ' + esc(s.brand) : '');
      const q = s.quote;
      return `<li data-i="${i}"><div class="t"><span>${i + 1}. ⛽ ${title}</span><span>${esc(kmText(s.d))}</span></div>
        <div class="m">${esc(s.address || '')}</div>
        <div class="fuelprices">${F.fuelGradeLines(q).map(g => `<span>${esc(g.label)}: ${priceHtml(g.price)}</span>`).join('')}</div>
        ${extraHtml(q) ? `<div class="m">${extraHtml(q)}</div>` : ''}
        ${q ? `<div class="m">${quoteMeta(q)}</div>` : ''}</li>`;
    }).join('') : '<li class="small">Keine Tankstelle im Umkreis von 10 km.</li>';
    $('#fuelList').querySelectorAll('li[data-i]').forEach(li => li.addEventListener('click', () => showFuelCard(stations[Number(li.dataset.i)], Number(li.dataset.i))));
  }
  function showFuelFail(loc, message) {
    $('#fuelInfo').innerHTML = esc(message) + '<br><button type="button" id="btnFuelRetry" class="secondary">Erneut versuchen</button>';
    const btn = $('#btnFuelRetry');
    if (btn) btn.addEventListener('click', () => { const seq = ++fuelSeq; loadFuelAt(loc, seq); });
    $('#fuelCard').classList.add('hidden');
    $('#fuelList').innerHTML = '';
    if (loc) renderFuelMap(loc, []);
  }
  function weeklyHtml(w) {
    if (!w) return '';
    const bit = (label, p) => {
      if (!p) return label + ': Preis nicht verfügbar';
      let s = label + ' ' + p.price.toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' €/l';
      if (p.local && p.local.currency === 'HUF') s += ' (ca. ' + Math.round(p.local.price) + ' Ft/l)';
      return s;
    };
    const where = w.countryName || w.country || '';
    return `Landesdurchschnitt ${esc(where)} (EU-Bulletin, Woche ${esc(String(w.week || '').slice(0, 10))}, <b>kein Kassenpreis</b>): ${esc(bit('Benzin 95', w.petrol))}, ${esc(bit('Diesel', w.diesel))}. Quelle: <a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">fuel-prices.eu</a>.`;
  }
  function keyHint(country) {
    const parts = [];
    if (!LS.get('fuelKey', '').trim() && (country === 'HU' || !country)) parts.push('Kassenpreise in Ungarn: kostenloser Schlüssel unter <a href="https://nakordoni.eu/en/developers" target="_blank" rel="noopener noreferrer">nakordoni.eu/en/developers</a> (Einstellungen).');
    if (!LS.get('tankerKey', '').trim() && (country === 'DE' || !country)) parts.push('Kassenpreise in Deutschland: kostenloser Tankerkönig-Schlüssel unter <a href="https://creativecommons.tankerkoenig.de/" target="_blank" rel="noopener noreferrer">creativecommons.tankerkoenig.de</a> (Einstellungen).');
    return parts.join(' ');
  }

  async function countryFor(loc) {
    if (loc.country && loc.town) return loc.country;
    try {
      const j = await nominatimGet(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=14&lat=${loc.lat}&lon=${loc.lon}`);
      const a = (j && j.address) || {};
      const cc = a.country_code ? String(a.country_code).toUpperCase() : '';
      const town = a.city || a.town || a.village || a.municipality || (j && j.name) || '';
      if (cc && !loc.country) loc.country = cc;
      if (town && !loc.town) loc.town = town;
      if (a.postcode && !loc.postcode) loc.postcode = String(a.postcode);
      if (town && (!loc.label || loc.label === 'Aktueller Standort')) loc.label = town;
    } catch (e) { /* Land unbekannt, Preise dann nur mit Schlüssel-Diensten */ }
    return loc.country || '';
  }

  async function fetchOverpassFuel(q, onStatus) {
    const errors = [];
    for (let i = 0; i < F.OVERPASS_FUEL.length; i++) {
      const url = F.OVERPASS_FUEL[i];
      const host = url.split('/')[2];
      if (onStatus) onStatus('Suche Tankstellen (' + (i + 1) + '/' + F.OVERPASS_FUEL.length + ', ' + host + ')…');
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 10000);
      try {
        const r = await fetch(url, {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: 'data=' + encodeURIComponent(q),
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        if (!j || !Array.isArray(j.elements)) throw new Error('keine Daten');
        return j;
      } catch (e) {
        errors.push(host + ': ' + (e.name === 'AbortError' ? 'Zeitüberschreitung' : e.message));
      } finally { clearTimeout(to); }
    }
    throw new Error(errors.join(' · '));
  }
  async function fetchNakordoni(lat, lon, key) {
    const qs = 'lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon) + '&radius_km=10&limit=5&lang=de';
    const headers = { Authorization: 'Bearer ' + key };
    const urls = [
      'https://nakordoni.eu/api/v2/data/fuel-stations?' + qs,
      'https://nakordoni.eu/api/v2/data/fuel?mode=nearest&' + qs,
    ];
    let last = { http: 0, json: null, error: 'nicht erreichbar' };
    for (let i = 0; i < urls.length; i++) {
      last = await fetchJsonSoft(urls[i], 15000, headers);
      if (last.http && last.http !== 404) break;
    }
    const parsed = F.parseNakordoniFuel(last.json || { ok: false, error: { message: last.error || ('HTTP ' + last.http) } });
    const code = last.json && last.json.error && (last.json.error.code || last.json.error.message);
    const diag = !parsed.ok
      ? 'nakordoni: HTTP ' + (last.http || 0) + (code ? ' ' + code : '')
      : parsed.stations.length
        ? 'nakordoni: HTTP ' + last.http + ', ' + parsed.stations.length + ' Stationen mit Preis'
        : 'nakordoni: HTTP ' + last.http + ', ' + (parsed.rows || 0) + ' Einträge, keine Preise';
    return { parsed, diag };
  }
  function nakoCredit(parsed) {
    const text = parsed && parsed.attribution ? parsed.attribution : 'Data by nakordoni.eu';
    const terms = parsed && parsed.terms ? parsed.terms : 'https://nakordoni.eu/en/p/developer_api_terms';
    return '<a href="https://nakordoni.eu" target="_blank" rel="noopener">' + esc(text) + '</a> · <a href="' + esc(terms) + '" target="_blank" rel="noopener">Nutzungsbedingungen</a>';
  }
  function showNakoStations(loc, seq, prefix, parsed) {
    const stations = parsed.stations.slice(0, 5).map(s => {
      if (s.d == null) s.d = distKm(loc, s);
      if (!s.quote) s.quote = { source: 'nakordoni.eu', petrol: s.petrol, e10: s.e10, diesel: s.diesel, extras: s.extras };
      return s;
    });
    if (!loc.country && stations[0] && stations[0].country) loc.country = stations[0].country;
    saveFuelPlace(loc);
    renderFuelMap(loc, stations);
    renderFuel(stations, stations.length + ' Tankstellen mit Preisen. ' + nakoCredit(parsed));
  }
  async function loadFuelAt(loc, seq, prefix) {
    const info = $('#fuelInfo');
    try {
      $('#fuelCard').classList.add('hidden');
      renderFuelMap(loc, []);
      const lat = Number(loc.lat).toFixed(6), lon = Number(loc.lon).toFixed(6);
      const nako = LS.get('fuelKey', '').trim();
      let nakoInfo = '';
      if (nako) {
        if (seq === fuelSeq) info.textContent = (prefix || '') + 'Lade Spritpreise (nakordoni)…';
        const res = await fetchNakordoni(lat, lon, nako);
        if (seq !== fuelSeq) return;
        if (res.parsed.ok && res.parsed.stations.length) {
          showNakoStations(loc, seq, prefix, res.parsed);
          return;
        }
        nakoInfo = res.diag || 'nakordoni ohne Stationen';
        info.textContent = (prefix || '') + nakoInfo + ' – OpenStreetMap als Ersatz…';
      }
      const countryP = countryFor(loc);
      let elements = null;
      try {
        const j = await fetchOverpassFuel(F.overpassFuelQuery(loc.lat, loc.lon), (msg) => { if (seq === fuelSeq) info.textContent = (prefix || '') + msg; });
        elements = j.elements || [];
      } catch (e) {
        if (seq !== fuelSeq) return;
        showFuelFail(loc, (prefix || '') + 'Tankstellen nicht geladen. ' + e.message);
        return;
      }
      if (seq !== fuelSeq) return;
      let stations = F.nearestFuelStations(elements, loc, 10, 5).map(s => ({ ...s, quote: null }));
      saveFuelPlace(loc);
      renderFuelMap(loc, stations);
      renderFuel(stations, stations.length + ' nächste Tankstellen im Umkreis von 10 km. Preise werden geladen…');
      const country = await countryP;
      if (seq !== fuelSeq) return;
      if (country && !loc.country) loc.country = country;
      saveFuelPlace(loc);
      const quotes = [];
      const warnings = [];
      const jobs = [];
      const tanker = LS.get('tankerKey', '').trim();
      const watch = (p) => p.catch(e => warnings.push(e.message || 'Preisquelle fehlgeschlagen'));
      if (tanker && (!country || country === 'DE')) jobs.push(watch(fetchJsonSoft('https://creativecommons.tankerkoenig.de/json/list.php?lat=' + lat + '&lng=' + lon + '&rad=10&sort=dist&type=all&apikey=' + encodeURIComponent(tanker)).then(r => {
        const parsed = F.parseTankerkoenig(r.json || { ok: false, message: r.error || ('HTTP ' + r.http) });
        if (!parsed.ok) warnings.push('Tankerkönig: HTTP ' + (r.http || 0) + ' ' + parsed.error);
        else { if (parsed.warning) warnings.push('Tankerkönig: ' + parsed.warning); quotes.push(...parsed.stations); }
      })));
      if (country && F.LIVE_STATION_COUNTRIES.includes(country)) jobs.push(watch(fetchJsonSoft('https://www.fuel-prices.eu/live/api.php?action=stations&country=' + country + '&lat=' + lat + '&lng=' + lon + '&radius=10&limit=20').then(r => {
        const parsed = F.parseFuelPricesStations(r.json || { ok: false, error: r.error || ('HTTP ' + r.http) }, Date.now());
        if (parsed.ok) quotes.push(...parsed.stations);
      })));
      let weekly = null;
      const slug = F.WEEKLY_SLUG[country];
      if (slug) jobs.push(watch(fetchJsonSoft('https://www.fuel-prices.eu/' + slug + '/?format=json').then(r => { weekly = F.parseWeeklyAverage(r.json); })));
      await Promise.all(jobs);
      if (seq !== fuelSeq) return;
      const matched = F.matchPrices(stations, quotes, 0.35);
      LS.set('fuelCache', { v: 2, ts: Date.now(), loc, stations: matched });
      const priced = matched.filter(s => s.quote).length;
      const bits = [matched.length + ' nächste Tankstellen im Umkreis von 10 km.'];
      if (priced) bits.push(priced + ' mit Kassenpreis.');
      else bits.push('Kein Kassenpreis zugeordnet.');
      if (nakoInfo) bits.push(nakoInfo);
      if (warnings.length) bits.push(warnings.join(' '));
      renderFuelMap(loc, matched);
      renderFuel(matched, bits.map(esc).join(' ') + (keyHint(country) ? ' ' + keyHint(country) : '') + (weeklyHtml(weekly) ? '<br>' + weeklyHtml(weekly) : ''));
    } catch (e) {
      if (seq !== fuelSeq) return;
      showFuelFail(loc, e.message || 'Suche fehlgeschlagen');
    }
  }

  function savedFuelPlace() {
    const saved = LS.get('fuelPos', null);
    return saved && Number.isFinite(Number(saved.lat)) && Number.isFinite(Number(saved.lon)) ? saved : null;
  }
  let fuelBoot = { status: 'idle', loc: null, at: 0 };
  function classifyGeoError(err) {
    const msg = err && err.message || '';
    if (msg === 'Standortfreigabe verweigert') return 'denied';
    if (msg === 'Standort-Zeitüberschreitung') return 'timeout';
    return 'unavailable';
  }
  function presentFuelDecision() {
    const decision = F.fuelStartDecision(fuelBoot, savedFuelPlace());
    const hint = $('#fuelHint');
    if (decision.action === 'loading' || decision.action === 'locate') {
      $('#fuelInfo').textContent = decision.info;
      if (hint) hint.classList.add('hidden');
      return;
    }
    if (decision.action === 'show' || decision.action === 'saved') {
      if (decision.loc) {
        showFuelWhere(decision.loc);
        const field = $('#fuelPlace');
        if (field && !field.value) field.value = F.shortPlace(decision.loc) || decision.loc.query || '';
      }
      keepFuelHint = decision.action === 'saved' && !!decision.info;
      if (hint) {
        if (keepFuelHint) {
          hint.textContent = decision.info;
          hint.classList.remove('hidden');
        } else hint.classList.add('hidden');
      }
      loadFuelAt(decision.loc, ++fuelSeq);
      return;
    }
    $('#fuelInfo').textContent = '';
    $('#fuelList').innerHTML = '';
    $('#fuelCard').classList.add('hidden');
    if (hint) {
      hint.textContent = decision.hint;
      hint.classList.remove('hidden');
    }
  }
  function bootFuelLocation(force) {
    if (!force && (fuelBoot.status === 'pending' || fuelBoot.status === 'ok')) return;
    if (fuelBoot.status === 'pending') return;
    fuelBoot = { status: 'pending', loc: null, at: 0 };
    if ($('#view-fuel').classList.contains('active')) presentFuelDecision();
    const posP = Promise.race([
      getPos({ timeout: 12000, maximumAge: 0 }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('Standort-Zeitüberschreitung')), 13500)),
    ]);
    posP.then(async (pos) => {
      const loc = { lat: pos.lat, lon: pos.lon, label: '' };
      await countryFor(loc);
      saveFuelPlace(loc);
      fuelBoot = { status: 'ok', loc, at: Date.now() };
      if ($('#view-fuel').classList.contains('active')) presentFuelDecision();
    }).catch((err) => {
      fuelBoot = { status: classifyGeoError(err), loc: null, at: Date.now() };
      if ($('#view-fuel').classList.contains('active')) presentFuelDecision();
    });
  }
  function openFuelTab() {
    $('#fuelSuggest').innerHTML = '';
    const fresh = fuelBoot.status === 'ok' && fuelBoot.loc && Date.now() - fuelBoot.at < 120000;
    if (fresh) { presentFuelDecision(); return; }
    if (fuelBoot.status === 'pending') { presentFuelDecision(); return; }
    bootFuelLocation(true);
  }
  function useDeviceLocation() { bootFuelLocation(true); }
  async function geocodeFuel(query) {
    const bias = LS.get('fuelPos', null);
    const tiers = [
      { countrycodes: F.GEO_PRIMARY, bias },
      { countrycodes: F.GEO_FALLBACK, bias },
      { bias },
    ];
    for (let i = 0; i < tiers.length; i++) {
      const arr = await nominatimGet(F.nominatimSearchUrl(query, tiers[i]));
      const places = F.parseNominatimSearch(arr);
      if (places.length) return places;
    }
    return [];
  }
  async function searchFuelPlace(q, autoPick) {
    keepFuelHint = false;
    const query = (q != null ? q : $('#fuelPlace').value).trim();
    if (query.length < 2) { $('#fuelSuggest').innerHTML = ''; return; }
    const seq = ++fuelSeq;
    $('#fuelInfo').textContent = 'Ort wird gesucht…';
    try {
      const places = await geocodeFuel(query);
      if (seq !== fuelSeq) return;
      if (!places.length) {
        $('#fuelSuggest').innerHTML = '<li class="small">Kein Ort gefunden.</li>';
        $('#fuelInfo').textContent = 'Kein Ort gefunden. Andere Schreibweise versuchen.';
        return;
      }
      const use = (p) => {
        $('#fuelSuggest').innerHTML = '';
        const loc = {
          lat: p.lat, lon: p.lon, label: p.label || '', country: p.country || '',
          town: p.town || '', postcode: p.postcode || '', query,
        };
        saveFuelPlace(loc);
        $('#fuelPlace').value = F.shortPlace(loc) || query;
        loadFuelAt(loc, ++fuelSeq);
      };
      const best = F.bestPlace(places, LS.get('fuelPos', null));
      if (autoPick || places.length === 1) { use(best); return; }
      const ordered = [best].concat(places.filter(p => p !== best));
      $('#fuelSuggest').innerHTML = ordered.map((p, i) => `<li data-i="${i}">${esc(F.shortPlace(p) || p.label)}</li>`).join('');
      $('#fuelSuggest').querySelectorAll('li').forEach(li => li.addEventListener('click', () => use(ordered[Number(li.dataset.i)])));
      $('#fuelInfo').textContent = 'Mehrere Treffer – einen antippen oder Suchen für den besten Treffer.';
    } catch (e) {
      if (seq !== fuelSeq) return;
      $('#fuelInfo').innerHTML = esc(e.message || 'Ortssuche fehlgeschlagen') + '<br><button type="button" id="btnFuelRetry" class="secondary">Erneut versuchen</button>';
      const btn = $('#btnFuelRetry');
      if (btn) btn.addEventListener('click', () => searchFuelPlace(query, true));
    }
  }
  $('#btnFuel').addEventListener('click', () => useDeviceLocation());
  $('#btnFuelSearch').addEventListener('click', () => searchFuelPlace(null, true));
  $('#fuelPlace').addEventListener('input', () => {
    clearTimeout(fuelGeoTimer);
    const q = $('#fuelPlace').value.trim();
    if (q.length < 2) { $('#fuelSuggest').innerHTML = ''; return; }
    fuelGeoTimer = setTimeout(() => searchFuelPlace(q), 800);
  });
  $('#fuelPlace').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(fuelGeoTimer); searchFuelPlace(null, true); }
  });
  showLastFuel();

  function wantTranslate() { return LS.get('translateReceipt', true) !== false; }
  async function myMemoryHuDe(q) {
    const r = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(q) + '&langpair=hu|de');
    if (!r.ok) return null;
    const j = await r.json();
    const text = j && j.responseData && j.responseData.translatedText;
    if (!text || j.quotaFinished || j.responseStatus !== 200 || /MYMEMORY WARNING|QUERY LENGTH|INVALID LANGUAGE/i.test(text)) return null;
    return String(text);
  }
  // Schlüsseloser Fallback, wenn MyMemory nichts liefert. Kein API-Key.
  async function googleHuDe(q) {
    const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=hu&tl=de&dt=t&q=' + encodeURIComponent(q));
    if (!r.ok) return null;
    const j = await r.json();
    if (!Array.isArray(j) || !Array.isArray(j[0])) return null;
    const text = j[0].map(part => (part && part[0]) || '').join('').trim();
    if (!text) return null;
    return text;
  }
  async function translateHuDeOnline(q) {
    try {
      const primary = await myMemoryHuDe(q);
      if (primary) return primary;
    } catch (e) { /* MyMemory aus, dann der schlüssellose Fallback */ }
    try { return await googleHuDe(q); } catch (e) { return null; }
  }
  function scanNameFromOcr(text) {
    const H = window.ForintHuDe;
    const lines = String(text || '').split(/\n/).map(s => s.trim()).filter(s => /[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű]{3}/.test(s));
    let best = '', score = 0;
    lines.forEach(l => {
      const t = H.translateLine(l);
      if (t.coverage > score) { score = t.coverage; best = l; }
    });
    return score >= 0.5 ? best : '';
  }
  async function fillScanTranslation(src) {
    const done = await translateNames([src]);
    if (!done[0] || window.ForintHuDe.fold(done[0].de) === window.ForintHuDe.fold(src)) return;
    if ($('#svName').value.trim() === src || $('#svName').value.trim() === '') {
      $('#svName').value = done[0].de;
      $('#svHu').textContent = src;
    }
  }
  async function translateNames(names) {
    const H = window.ForintHuDe;
    const cache = LS.get('huDeCache', {});
    const results = names.map(name => {
      const key = H.fold(name);
      if (cache[key]) return { de: cache[key], hu: name, via: 'cache', key };
      const off = H.translateLine(name);
      if (off.complete) return { de: off.de, hu: name, via: 'offline', key };
      return { de: off.de, hu: name, via: 'partial', key };
    });
    const pending = results.map((r, i) => ({ ...r, i })).filter(r => r.via === 'partial');
    if (wantTranslate() && pending.length && navigator.onLine !== false) {
      let buf = [], len = 0;
      const chunks = [];
      pending.forEach(p => {
        if (buf.length && (buf.length >= 6 || len + p.hu.length > 350)) { chunks.push(buf); buf = []; len = 0; }
        buf.push(p); len += p.hu.length + 1;
      });
      if (buf.length) chunks.push(buf);
      for (const chunk of chunks) {
        try {
          const q = chunk.map(p => p.hu).join('\n');
          const text = await myMemoryHuDe(q);
          if (!text) continue;
          const lines = String(text).split(/\n/);
          if (lines.length !== chunk.length) continue;
          chunk.forEach((p, i) => {
            const de = lines[i].trim();
            if (!de) return;
            cache[p.key] = de;
            results[p.i].de = de;
            results[p.i].via = 'online';
          });
        } catch (e) { /* Wörterbuch bleibt */ }
      }
      LS.set('huDeCache', cache);
    }
    return results;
  }
  function applyNameTranslation(input, huEl, tr) {
    if (!tr) return;
    const H = window.ForintHuDe;
    const different = tr.de && H.fold(tr.de) !== H.fold(tr.hu);
    if (different) {
      input.value = tr.de;
      huEl.textContent = tr.hu;
    } else huEl.textContent = '';
  }

  // ---------------- Kassenbon ----------------
  async function loadReceiptSource(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) {
      try { return await createImageBitmap(file); }
      catch (e2) {
        const url = URL.createObjectURL(file);
        try {
          return await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Belegbild konnte nicht gelesen werden'));
            img.src = url;
          });
        } finally { URL.revokeObjectURL(url); }
      }
    }
  }
  function drawReceiptCanvas(src) {
    const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
    let k = 1;
    if (sw < 1400) k = 1400 / sw;
    if (sw * k > 1800) k = 1800 / sw;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k));
    c.height = Math.max(1, Math.round(sh * k));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  function thresholdReceiptCanvas(srcCanvas) {
    const O = window.ForintOcr;
    const cx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const raw = cx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
    const bin = O ? O.adaptiveThreshold(O.suppressGlare(raw)) : null;
    if (!bin) return srcCanvas;
    const out = document.createElement('canvas');
    out.width = bin.width; out.height = bin.height;
    const ox = out.getContext('2d');
    const id = ox.createImageData(bin.width, bin.height);
    id.data.set(bin.data);
    ox.putImageData(id, 0, 0);
    return out;
  }
  function cropPriceColumn(srcCanvas) {
    const x = Math.round(srcCanvas.width * 0.66);
    const c = document.createElement('canvas');
    c.width = Math.max(1, srcCanvas.width - x);
    c.height = srcCanvas.height;
    c.getContext('2d').drawImage(srcCanvas, x, 0, c.width, c.height, 0, 0, c.width, c.height);
    return c;
  }
  async function prepReceiptImage(file) {
    const src = await loadReceiptSource(file);
    return drawReceiptCanvas(src);
  }
  async function handleReceipt(file) {
    if (!file) return;
    const st = $('#receiptStatus');
    $('#receiptImg').src = URL.createObjectURL(file); $('#receiptImg').classList.remove('hidden');
    $('#receiptForm').classList.add('hidden');
    st.textContent = 'Texterkennung läuft (ungarisch)… das kann 10–30 Sekunden dauern.';
    try {
      const c = await prepReceiptImage(file);
      const sharp = thresholdReceiptCanvas(c);
      const w = await getTextWorker();
      shelfGen++;
      await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
      const { data } = await w.recognize(sharp);
      await w.setParameters({ tessedit_pageseg_mode: '3' });
      let r = P.parseReceipt(data.text);
      try {
        const pw = await getPriceWorker();
        await pw.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '0123456789 .,-Ft' });
        const priceRead = await pw.recognize(cropPriceColumn(sharp));
        await pw.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '0123456789 .,-FtHUft/kgl%' });
        r = P.applyReceiptPrices(r, P.parsePriceColumn(priceRead.data.text));
      } catch (e) { console.warn('Bon-Preise', e); }
      $('#rcRaw').textContent = data.text;
      const fixed = LS.get('fixedMarket', '');
      $('#rcMarket').value = fixed || r.market || state.market || '';
      if (!$('#rcMarket').value) detectMarket().then(m => { if (!$('#rcMarket').value) $('#rcMarket').value = m; });
      const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
      $('#rcDate').value = d.toISOString().slice(0, 16);
      $('#rcTable tbody').innerHTML = '';
      r.items.forEach(it => addRcRow(it.name, it.huf));
      if (!r.items.length) addRcRow('', '');
      const sum = r.items.reduce((a, b) => a + b.huf, 0);
      const headers = window.ForintHuDe.headerLabels(data.text);
      const headerNote = headers.length ? ` · Beleg: ${headers.join(', ')}` : '';
      $('#rcTotal').textContent = `${r.items.length} Positionen erkannt, Summe ${P.formatHuf(sum)}` + (r.total ? ` · Bon-Summe laut Beleg ${P.formatHuf(r.total)} (${P.formatEur(hufToEur(r.total))})` : '') + headerNote + '. Bitte prüfen und korrigieren.';
      $('#receiptForm').classList.remove('hidden');
      st.textContent = '';
      if (wantTranslate() && r.items.length) {
        st.textContent = 'Übersetze Artikel…';
        const trs = [...$('#rcTable tbody').querySelectorAll('tr')];
        const translated = await translateNames(r.items.map(it => it.name));
        translated.forEach((t, i) => {
          const tr = trs[i];
          if (!tr) return;
          applyNameTranslation(tr.querySelector('.n'), tr.querySelector('.hu-orig'), t);
        });
        const online = translated.filter(t => t.via === 'online').length;
        const offline = translated.length - online;
        st.textContent = online ? `Übersetzt: ${offline} offline, ${online} online (MyMemory).` : 'Übersetzt mit dem Wörterbuch (offline).';
      }
    } catch (e) { st.textContent = 'Fehler bei der Texterkennung: ' + e.message; }
  }
  function addRcRow(name, huf) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input type="checkbox" checked></td><td class="namecell"><input class="n" list="articleList"><div class="hu-orig"></div></td><td><input class="h" type="number" inputmode="numeric"></td><td class="e"></td>`;
    const off = wantTranslate() ? window.ForintHuDe.translateLine(name) : null;
    if (off && off.complete && window.ForintHuDe.fold(off.de) !== window.ForintHuDe.fold(name)) {
      tr.querySelector('.n').value = off.de;
      tr.querySelector('.hu-orig').textContent = name;
    } else tr.querySelector('.n').value = name;
    tr.querySelector('.h').value = huf;
    const upd = () => { const v = parseInt(tr.querySelector('.h').value, 10); tr.querySelector('.e').textContent = v > 0 ? P.formatEur(hufToEur(v)) : ''; };
    tr.querySelector('.h').addEventListener('input', upd); upd();
    $('#rcTable tbody').appendChild(tr);
  }
  $('#rcAdd').addEventListener('click', () => addRcRow('', ''));
  $('#receiptCam').addEventListener('change', e => handleReceipt(e.target.files[0]));
  $('#receiptFile').addEventListener('change', e => handleReceipt(e.target.files[0]));
  $('#rcSave').addEventListener('click', async () => {
    const market = $('#rcMarket').value.trim();
    const ts = $('#rcDate').value ? new Date($('#rcDate').value).getTime() : Date.now();
    const recs = [...$('#rcTable tbody').querySelectorAll('tr')].filter(tr => tr.querySelector('input[type=checkbox]').checked)
      .map(tr => ({ name: tr.querySelector('.n').value.trim(), huf: parseInt(tr.querySelector('.h').value, 10) }))
      .filter(r => r.name && r.huf > 0)
      .map((r, i) => ({ ...r, key: P.normName(r.name), eurPerHuf: state.eurPerHuf, market, ts: ts + i, src: 'receipt' }));
    if (!recs.length) { toast('Nichts zum Speichern ausgewählt'); return; }
    const id = await DB.saveReceipt({ market, ts, total: recs.reduce((a, r) => a + r.huf, 0), items: recs });
    $('#receiptForm').dataset.receiptId = String(id);
    await loadScans();
    await renderReceiptList();
    toast(`${recs.length} Preise gespeichert`);
    clearReceiptForm();
  });
  function clearReceiptForm() {
    $('#receiptForm').classList.add('hidden');
    $('#receiptForm').dataset.receiptId = '';
    $('#receiptImg').classList.add('hidden');
    $('#rcTable tbody').innerHTML = '';
    $('#rcTotal').textContent = '';
    $('#receiptCam').value = '';
    $('#receiptFile').value = '';
  }
  async function renderReceiptList() {
    const el = $('#receiptSaved');
    if (!el) return;
    const list = await DB.receipts();
    el.innerHTML = list.map(r => `<article class="receiptCard">
      <div class="t"><span>${esc(r.market || 'Kassenbon')}</span><span>${esc(fmtDate(r.ts))}</span></div>
      <ul class="rcitems">${(r.items || []).map(it => `<li><span>${esc(it.name)}</span><span>${esc(P.formatHuf(it.huf))}</span></li>`).join('')}</ul>
      <button type="button" class="danger receiptDel" data-del="${r.id}">Beleg löschen</button>
    </article>`).join('');
    el.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', () => deleteReceiptUi(Number(btn.dataset.del))));
  }
  async function deleteReceiptUi(id) {
    if (!confirm('Diesen Kassenbon wirklich löschen?')) return;
    await DB.deleteReceipt(id);
    if (String($('#receiptForm').dataset.receiptId || '') === String(id)) clearReceiptForm();
    await loadScans();
    await renderReceiptList();
    toast('Kassenbon gelöscht');
  }
  $('#rcDelete').addEventListener('click', () => {
    const id = Number($('#receiptForm').dataset.receiptId || 0);
    if (id) { deleteReceiptUi(id); return; }
    if (!confirm('Diesen Kassenbon wirklich löschen?')) return;
    clearReceiptForm();
    toast('Kassenbon gelöscht');
  });

  // ---------------- Einstellungen ----------------
  const setDlg = $('#setDlg');
  $('#btnSettings').addEventListener('click', () => {
    $('#setMarket').value = LS.get('fixedMarket', '');
    $('#setRate').value = LS.get('manualRate', '');
    $('#setFuelKey').value = LS.get('fuelKey', '');
    $('#setTankerKey').value = LS.get('tankerKey', '');
    $('#setMapsApp').value = mapsPref();
    $('#setOcrText').checked = LS.get('ocrText', false);
    $('#setTranslate').checked = LS.get('translateReceipt', true) !== false;
    setDlg.showModal();
  });
  setDlg.addEventListener('close', () => {
    LS.set('fixedMarket', $('#setMarket').value.trim());
    LS.set('manualRate', $('#setRate').value.trim());
    LS.set('fuelKey', $('#setFuelKey').value.trim());
    LS.set('tankerKey', $('#setTankerKey').value.trim());
    LS.set('mapsApp', $('#setMapsApp').value === 'google' ? 'google' : 'apple');
    LS.set('ocrText', $('#setOcrText').checked);
    LS.set('translateReceipt', $('#setTranslate').checked);
    renderRate(); refreshEurs(); detectMarket(true);
    if ($('#view-fuel').classList.contains('active')) {
      const saved = LS.get('fuelPos', null);
      if (saved && Number.isFinite(saved.lat)) { const seq = ++fuelSeq; loadFuelAt(saved, seq); }
    }
  });
  $('#btnWipe').addEventListener('click', async () => {
    if (!confirm('Wirklich den gesamten Preisverlauf inklusive Fotos löschen?')) return;
    thumbUrls.forEach(url => URL.revokeObjectURL(url));
    thumbUrls.clear();
    await DB.clear(); await loadScans(); setDlg.close(); toast('Verlauf gelöscht');
  });

  // ---------------- Einrichtungs-Link ----------------
  function isStandaloneApp() {
    return window.ForintSetup.isStandalone(navigator, (q) => window.matchMedia(q));
  }
  function importSetupFromHash() {
    const parsed = window.ForintSetup.parseHash(location.hash);
    if (!parsed) return;
    if (parsed.nak) LS.set('fuelKey', parsed.nak);
    if (parsed.tk) LS.set('tankerKey', parsed.tk);
    if (parsed.map) LS.set('mapsApp', parsed.map);
    if (isStandaloneApp()) {
      history.replaceState(null, '', location.pathname + location.search);
      toast('Schlüssel gespeichert – Tankpreise sind jetzt aktiv.', 4500);
    } else {
      toast('Schlüssel gespeichert – Tankpreise sind jetzt aktiv.', 4500);
      const hint = $('#setupHint');
      if (hint) hint.classList.remove('hidden');
    }
  }
  $('#btnSetupLink').addEventListener('click', async (ev) => {
    ev.preventDefault();
    const nak = $('#setFuelKey').value.trim();
    const tk = $('#setTankerKey').value.trim();
    const map = $('#setMapsApp').value === 'google' ? 'google' : ($('#setMapsApp').value === 'apple' ? 'apple' : '');
    if (!nak && !tk) { toast('Zuerst einen Schlüssel eintragen.'); return; }
    const url = window.ForintSetup.buildLink(new URL('./', location.href).href, { nak, tk, map });
    try {
      if (navigator.share) await navigator.share({ title: 'Forint-Scanner', text: 'Einrichtung der Tankpreise', url });
      else if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        toast('Link kopiert');
      } else toast('Teilen nicht möglich');
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(url);
        toast('Link kopiert');
      } catch (e2) { toast('Teilen nicht möglich'); }
    }
  });

  // ---------------- Start ----------------
  renderTrPanel();
  importSetupFromHash();
  bootFuelLocation(false);
  renderReceiptList();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e));
  window.addEventListener('online', loadRate);
  loadRate();
  loadScans();
  if (LS.get('camOk', false)) startCamera();
  window.__app = { state, P, Photos, DB };
})();
