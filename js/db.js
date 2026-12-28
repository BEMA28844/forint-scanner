/* IndexedDB: Preis-Scans, Produktfotos und komplette Kassenbons. Bestehende Scans bleiben erhalten. */
const DB = (() => {
  let dbp;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('forint-scanner', 3);
      r.onupgradeneeded = (e) => {
        const db = r.result;
        const tx = e.target.transaction;
        if (!db.objectStoreNames.contains('scans')) {
          const s = db.createObjectStore('scans', { keyPath: 'id', autoIncrement: true });
          s.createIndex('ts', 'ts');
          s.createIndex('key', 'key');
          s.createIndex('receiptId', 'receiptId');
        } else if (!tx.objectStore('scans').indexNames.contains('receiptId')) {
          tx.objectStore('scans').createIndex('receiptId', 'receiptId');
        }
        if (!db.objectStoreNames.contains('receipts')) {
          const rec = db.createObjectStore('receipts', { keyPath: 'id', autoIncrement: true });
          rec.createIndex('ts', 'ts');
        }
        if (!db.objectStoreNames.contains('photos')) {
          db.createObjectStore('photos', { keyPath: 'scanId' });
        }
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  function tx(mode, fn) {
    return open().then(db => new Promise((res, rej) => {
      const t = db.transaction('scans', mode);
      const out = fn(t.objectStore('scans'));
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    }));
  }
  function photoTx(mode, fn) {
    return open().then(db => new Promise((res, rej) => {
      if (!db.objectStoreNames.contains('photos')) { res(mode === 'readonly' ? null : undefined); return; }
      const t = db.transaction('photos', mode);
      const out = fn(t.objectStore('photos'));
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    }));
  }
  function storesFor(db, names) {
    return names.filter(n => db.objectStoreNames.contains(n));
  }
  return {
    add: (rec) => tx('readwrite', s => s.add(rec)),
    addMany: (recs) => tx('readwrite', s => { recs.forEach(r => s.add(r)); }),
    del: (id) => open().then(db => new Promise((res, rej) => {
      const names = storesFor(db, ['scans', 'photos']);
      const t = db.transaction(names, 'readwrite');
      t.objectStore('scans').delete(Number(id));
      if (db.objectStoreNames.contains('photos')) t.objectStore('photos').delete(Number(id));
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    })),
    updatePrice: (id, huf, eurPerHuf, deEur) => open().then(db => new Promise((res, rej) => {
      const names = ['scans'].concat(db.objectStoreNames.contains('receipts') ? ['receipts'] : []);
      const t = db.transaction(names, 'readwrite');
      const scanStore = t.objectStore('scans');
      const req = scanStore.get(Number(id));
      req.onsuccess = () => {
        const scan = req.result;
        if (!scan) return;
        const oldHuf = scan.huf;
        scan.huf = huf;
        scan.eurPerHuf = eurPerHuf;
        if (deEur == null || !(deEur > 0)) delete scan.deEur;
        else scan.deEur = deEur;
        scanStore.put(scan);
        if (!scan.receiptId || !db.objectStoreNames.contains('receipts')) return;
        const recStore = t.objectStore('receipts');
        const recReq = recStore.get(Number(scan.receiptId));
        recReq.onsuccess = () => {
          const rec = recReq.result;
          if (!rec || !Array.isArray(rec.items)) return;
          let idx = rec.items.findIndex(it => it && it.name === scan.name && Number(it.huf) === Number(oldHuf));
          if (idx < 0) idx = rec.items.findIndex(it => it && it.name === scan.name);
          if (idx < 0) return;
          rec.items[idx] = { ...rec.items[idx], huf };
          rec.total = rec.items.reduce((sum, it) => sum + (Number(it && it.huf) || 0), 0);
          recStore.put(rec);
        };
      };
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    })),
    clear: () => open().then(db => new Promise((res, rej) => {
      const names = storesFor(db, ['scans', 'receipts', 'photos']);
      const t = db.transaction(names, 'readwrite');
      names.forEach(n => t.objectStore(n).clear());
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    })),
    all: () => tx('readonly', s => s.getAll()).then(a => (a || []).sort((x, y) => y.ts - x.ts)),
    putPhoto: (scanId, photo) => photoTx('readwrite', s => s.put({
      scanId: Number(scanId),
      blob: photo.blob,
      thumb: photo.thumb,
      mime: photo.mime || 'image/jpeg',
      w: photo.w || 0,
      h: photo.h || 0,
      bytes: photo.bytes || (photo.blob && photo.blob.size) || 0,
      ts: photo.ts || Date.now(),
    })),
    getPhoto: (scanId) => photoTx('readonly', s => s.get(Number(scanId))).then(rec => (rec && rec.scanId ? rec : null)),
    deletePhoto: (scanId) => photoTx('readwrite', s => s.delete(Number(scanId))),
    photoScanIds: () => photoTx('readonly', s => s.getAllKeys()).then(keys => (keys || []).map(Number)),
    receipts: () => open().then(db => new Promise((res, rej) => {
      if (!db.objectStoreNames.contains('receipts')) { res([]); return; }
      const t = db.transaction('receipts', 'readonly');
      const out = t.objectStore('receipts').getAll();
      t.oncomplete = () => res((out.result || []).sort((a, b) => b.ts - a.ts));
      t.onerror = () => rej(t.error);
    })),
    saveReceipt: (rec) => open().then(db => new Promise((res, rej) => {
      const t = db.transaction(['receipts', 'scans'], 'readwrite');
      const req = t.objectStore('receipts').add({
        market: rec.market || '', ts: rec.ts || Date.now(), total: rec.total || 0,
        items: rec.items || [],
      });
      req.onsuccess = () => {
        const id = req.result;
        (rec.items || []).forEach((item, i) => t.objectStore('scans').add({
          name: item.name, key: item.key, huf: item.huf, eurPerHuf: item.eurPerHuf,
          market: rec.market || '', ts: (rec.ts || Date.now()) + i, src: 'receipt',
          receiptId: id, hu: item.hu || '',
        }));
        t._id = id;
      };
      t.oncomplete = () => res(t._id);
      t.onerror = () => rej(t.error);
    })),
    deleteReceipt: (id) => open().then(db => new Promise((res, rej) => {
      const names = storesFor(db, ['receipts', 'scans', 'photos']);
      const t = db.transaction(names, 'readwrite');
      t.objectStore('receipts').delete(Number(id));
      const idx = t.objectStore('scans').index('receiptId');
      const req = idx.getAll(Number(id));
      req.onsuccess = () => (req.result || []).forEach(s => {
        t.objectStore('scans').delete(s.id);
        if (db.objectStoreNames.contains('photos')) t.objectStore('photos').delete(s.id);
      });
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    })),
  };
})();
