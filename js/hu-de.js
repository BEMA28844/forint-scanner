/* Ungarisch → Deutsch für Kassenbons: offline Wörterbuch, OCR-Varianten, Wortstämme.
   Was fehlt, kann die App optional online nachschlagen. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ForintHuDe = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function fold(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/ß/g, 'ss').replace(/[^a-z0-9%]+/g, ' ').trim();
  }

  // [ungarisch, deutsch] – Mehrwort-Begriffe zuerst beim Nachschlagen
  const RAW = [
    ['ásványvíz szénsavas', 'Mineralwasser mit Kohlensäure'], ['asvanyviz szensavas', 'Mineralwasser mit Kohlensäure'],
    ['ásványvíz mentes', 'Mineralwasser still'], ['szénsavmentes', 'ohne Kohlensäure'], ['szénsavas', 'mit Kohlensäure'],
    ['teljes kiőrlésű', 'Vollkorn'], ['fehér kenyér', 'Weißbrot'], ['barna kenyér', 'Schwarzbrot'], ['rozsos kenyér', 'Roggenbrot'],
    ['zsírszegény tej', 'fettarme Milch'], ['zsírszegény', 'fettarm'], ['félzsíros', 'halbfett'], ['teljes tej', 'Vollmilch'],
    ['csirke mell filé', 'Hähnchenbrustfilet'], ['csirke mell', 'Hähnchenbrust'], ['csirke comb', 'Hähnchenschenkel'],
    ['csirke szárny', 'Hähnchenflügel'], ['csirke máj', 'Hähnchenleber'], ['sertés karaj', 'Schweinekotelett'],
    ['sertés tarja', 'Schweinenacken'], ['sertés oldalas', 'Schweinerippchen'], ['sertés comb', 'Schweineschinken'],
    ['marha darált', 'Rinderhack'], ['sertés darált', 'Schweinehack'], ['darált hús', 'Hackfleisch'],
    ['túró rudi', 'Túró Rudi'], ['pöttyös', 'Pöttyös'], ['trappista sajt', 'Trappistenkäse'],
    ['füstölt sajt', 'Räucherkäse'], ['ömlesztett sajt', 'Schmelzkäse'], ['fejes saláta', 'Kopfsalat'],
    ['jégsaláta', 'Eisbergsalat'], ['sárgarépa', 'Karotte'], ['vöröshagyma', 'Zwiebel'], ['lilahagyma', 'rote Zwiebel'],
    ['újburgonya', 'Frühkartoffel'], ['fokhagyma', 'Knoblauch'], ['zöldpaprika', 'grüner Paprika'],
    ['tv paprika', 'Paprika'], ['kaliforniai paprika', 'Paprika'], ['cseresznye', 'Kirsche'],
    ['őszibarack', 'Pfirsich'], ['sárgadinnye', 'Honigmelone'], ['görögdinnye', 'Wassermelone'],
    ['narancslé', 'Orangensaft'], ['almalé', 'Apfelsaft'], ['üdítőital', 'Erfrischungsgetränk'],
    ['ivóvíz', 'Trinkwasser'], ['ásványvíz', 'Mineralwasser'], ['szódavíz', 'Sodawasser'],
    ['bankkártya', 'Karte'], ['készpénz', 'Bar'], ['visszajáró', 'Rückgeld'], ['fizetendő', 'zu zahlen'],
    ['részösszeg', 'Zwischensumme'], ['összesen', 'Summe'], ['kedvezmény', 'Rabatt'], ['betétdíj', 'Pfand'],
    ['kerekítés', 'Rundung'], ['áfa', 'MwSt'], ['szatyor', 'Tüte'], ['nejlonzacskó', 'Plastiktüte'],
    ['wc papír', 'Toilettenpapier'], ['toalettpapír', 'Toilettenpapier'], ['papírzsebkendő', 'Taschentuch'],
    ['mosogatószer', 'Spülmittel'], ['mosószer', 'Waschmittel'], ['öblítő', 'Weichspüler'],
    ['fogkrém', 'Zahnpasta'], ['sampon', 'Shampoo'], ['szappan', 'Seife'], ['tusfürdő', 'Duschgel'],
    ['tejföl', 'saure Sahne'], ['tejszín', 'Sahne'], ['habtejszín', 'Schlagsahne'], ['tejpor', 'Milchpulver'],
    ['joghurt', 'Joghurt'], ['kefir', 'Kefir'], ['vajkrém', 'Buttercreme'], ['margarin', 'Margarine'],
    ['kenyér fehér', 'Weißbrot'], ['kenyér barna', 'Schwarzbrot'],
    ['kenyér', 'Brot'], ['zsemle', 'Brötchen'], ['kifli', 'Hörnchen'], ['bagett', 'Baguette'],
    ['pogácsa', 'Pogatschen'], ['kalács', 'Hefezopf'], ['rétes', 'Strudel'], ['péksütemény', 'Gebäck'],
    ['toast kenyér', 'Toastbrot'], ['toast', 'Toast'],
    ['tej', 'Milch'], ['vaj', 'Butter'], ['sajt', 'Käse'], ['túró', 'Quark'], ['tojás', 'Ei'],
    ['gomolya', 'Gomolya'], ['mozzarella', 'Mozzarella'], ['parmezán', 'Parmesan'], ['cheddar', 'Cheddar'],
    ['sertés', 'Schwein'], ['csirke', 'Hähnchen'], ['marha', 'Rind'], ['pulyka', 'Pute'], ['kacsa', 'Ente'],
    ['sonka', 'Schinken'], ['szalámi', 'Salami'], ['kolbász', 'Wurst'], ['virsli', 'Würstchen'],
    ['bacon', 'Speck'], ['szalonna', 'Speck'], ['máj', 'Leber'], ['májkrém', 'Lebercreme'],
    ['comb', 'Keule'], ['mell', 'Brust'], ['szárny', 'Flügel'], ['darált', 'Hackfleisch'],
    ['karaj', 'Kotelett'], ['tarja', 'Nacken'], ['oldalas', 'Rippchen'], ['fasírt', 'Frikadelle'],
    ['párizsi', 'Pariser'], ['felvágott', 'Aufschnitt'], ['gépsonka', 'Formschinken'], ['tarja szelet', 'Nackenscheibe'],
    ['alma', 'Apfel'], ['banán', 'Banane'], ['paradicsom', 'Tomate'], ['uborka', 'Gurke'], ['paprika', 'Paprika'],
    ['burgonya', 'Kartoffel'], ['krumpli', 'Kartoffel'], ['hagyma', 'Zwiebel'], ['káposzta', 'Kohl'],
    ['saláta', 'Salat'], ['citrom', 'Zitrone'], ['narancs', 'Orange'], ['szőlő', 'Traube'],
    ['eper', 'Erdbeere'], ['barack', 'Pfirsich'], ['meggy', 'Sauerkirsche'], ['körte', 'Birne'],
    ['dinnye', 'Melone'], ['cukkini', 'Zucchini'], ['gomba', 'Pilz'], ['petrezselyem', 'Petersilie'],
    ['zeller', 'Sellerie'], ['retek', 'Rettich'], ['cékla', 'Rote Bete'], ['spenót', 'Spinat'],
    ['brokkoli', 'Brokkoli'], ['karfiol', 'Blumenkohl'], ['padlizsán', 'Aubergine'], ['tök', 'Kürbis'],
    ['málna', 'Himbeere'], ['áfonya', 'Heidelbeere'], ['szilva', 'Pflaume'], ['kiwi', 'Kiwi'], ['ananász', 'Ananas'],
    ['sör', 'Bier'], ['bor', 'Wein'], ['pezsgő', 'Sekt'], ['kávé', 'Kaffee'], ['tea', 'Tee'],
    ['szörp', 'Sirup'], ['kóla', 'Cola'], ['cola', 'Cola'], ['üdítő', 'Limonade'], ['szóda', 'Soda'],
    ['víz', 'Wasser'], ['menta', 'Minze'], ['cukor', 'Zucker'], ['liszt', 'Mehl'], ['rizs', 'Reis'],
    ['olaj', 'Öl'], ['napraforgóolaj', 'Sonnenblumenöl'], ['olívaolaj', 'Olivenöl'], ['ecet', 'Essig'],
    ['só', 'Salz'], ['bors', 'Pfeffer'], ['tészta', 'Nudeln'], ['konzerv', 'Konserve'],
    ['lekvár', 'Marmelade'], ['méz', 'Honig'], ['müzli', 'Müsli'], ['zabpehely', 'Haferflocken'],
    ['ketchup', 'Ketchup'], ['mustár', 'Senf'], ['majonéz', 'Mayonnaise'], ['ételízesítő', 'Speisewürze'],
    ['leves', 'Suppe'], ['leveskocka', 'Brühewürfel'], ['fűszer', 'Gewürz'], ['paprikakrém', 'Paprikacreme'],
    ['csemege', 'delikat'], ['csípős', 'scharf'], ['édes', 'süß'], ['sós', 'salzig'],
    ['zsíros', 'fett'], ['sovány', 'mager'],
    ['friss', 'frisch'], ['fagyasztott', 'tiefgekühlt'], ['bio', 'Bio'], ['magyar', 'ungarisch'],
    ['szeletelt', 'aufgeschnitten'], ['csomagolt', 'verpackt'], ['füstölt', 'geräuchert'], ['főtt', 'gekocht'],
    ['pácolt', 'mariniert'], ['natúr', 'natur'], ['light', 'light'], ['ízesített', 'aromatisiert'],
    ['fehér', 'weiß'], ['barna', 'braun'], ['rozzsal', 'mit Roggen'], ['teljes', 'voll'],
    ['görög', 'griechisch'], ['natúr joghurt', 'Naturjoghurt'], ['gyümölcsjoghurt', 'Fruchtjoghurt'],
    ['kakaó', 'Kakao'], ['kakaópor', 'Kakaopulver'], ['kakaopor', 'Kakaopulver'], ['csokoládé', 'Schokolade'], ['csoki', 'Schokolade'], ['keksz', 'Keks'],
    ['visszaváltási díj', 'Pfand'], ['visszavaltasi dij', 'Pfand'], ['visszaváltási', 'Pfand'], ['visszavaltasi', 'Pfand'],
    ['tortadara', 'Tortengrieß'], ['búzadara', 'Grieß'], ['dara', 'Grieß'], ['desszert', 'Dessert'], ['dessz', 'Dessert'],
    ['ostya', 'Waffel'], ['nápolyi', 'Waffel'], ['cukorka', 'Bonbon'], ['rágó', 'Kaugummi'],
    ['chips', 'Chips'], ['ropogós', 'Knabbergebäck'], ['pattogatott', 'Popcorn'], ['mogyoró', 'Haselnuss'],
    ['dió', 'Walnuss'], ['mandula', 'Mandel'], ['napraforgómag', 'Sonnenblumenkerne'],
    ['uborkasaláta', 'Gurkensalat'], ['káposztasaláta', 'Krautsalat'], ['savanyúság', 'Essiggurke'],
    ['kovászos uborka', 'Salzgurke'], ['csemegeuborka', 'Gewürzgurke'],
    ['hal', 'Fisch'], ['tonhal', 'Thunfisch'], ['lazac', 'Lachs'], ['hekk', 'Seehecht'],
    ['ponty', 'Karpfen'], ['pisztráng', 'Forelle'],
    ['szósz', 'Soße'], ['mártás', 'Soße'], ['dresszing', 'Dressing'],
    ['pelenka', 'Windel'], ['betét', 'Einlage'], ['tampon', 'Tampon'],
    ['szalvéta', 'Serviette'], ['alufólia', 'Alufolie'], ['folpack', 'Frischhaltefolie'],
    ['mosogatószivacs', 'Spülschwamm'], ['szivacs', 'Schwamm'], ['tisztítószer', 'Reiniger'],
    ['öblítő', 'Weichspüler'], ['folttisztító', 'Fleckenentferner'],
    ['gyümölcs', 'Obst'], ['zöldség', 'Gemüse'], ['hús', 'Fleisch'], ['pékáru', 'Backware'],
    ['felár', 'Aufpreis'], ['akció', 'Aktion'], ['leárazás', 'Reduzierung'], ['engedmény', 'Rabatt'],
    ['egységár', 'Grundpreis'], ['eladási ár', 'Verkaufspreis'], ['akciós ár', 'Aktionspreis'],
    ['darabár', 'Stückpreis'], ['régi ár', 'alter Preis'], ['új ár', 'neuer Preis'],
    ['heti ajánlat', 'Angebot der Woche'], ['kiemelt ajánlat', 'Top-Angebot'],
    ['akciós', 'im Angebot'], ['ajánlat', 'Angebot'], ['ajándék', 'Geschenk'],
    ['megtakarítás', 'Ersparnis'], ['féláron', 'zum halben Preis'], ['ingyen', 'gratis'],
    ['olcsóbb', 'günstiger'], ['leárazva', 'reduziert'], ['árengedmény', 'Preisnachlass'],
    ['csak ma', 'nur heute'], ['csak most', 'nur jetzt'], ['helyett', 'statt'],
    ['akár', 'bis zu'], ['csak', 'nur'], ['most', 'jetzt'], ['új', 'neu'], ['régi', 'alt'],
    ['ár', 'Preis'], ['százalék', 'Prozent'],
    ['darab', 'Stück'], ['liter', 'Liter'], ['gramm', 'Gramm'], ['milliliter', 'Milliliter'],
    ['dekagramm', 'Dekagramm'], ['kiszerelés', 'Packungsgröße'], ['nettó', 'netto'], ['bruttó', 'brutto'],
    ['karton', 'Karton'], ['rekesz', 'Kiste'], ['tálca', 'Schale'], ['zacskó', 'Beutel'],
    ['palack', 'Flasche'], ['hűtött', 'gekühlt'], ['mélyhűtött', 'tiefgekühlt'], ['hűtőpult', 'Kühlregal'],
    ['darabolt', 'zerteilt'], ['laktózmentes', 'laktosefrei'], ['gluténmentes', 'glutenfrei'],
    ['cukormentes', 'zuckerfrei'], ['hozzáadott cukor nélkül', 'ohne Zuckerzusatz'],
    ['magyar termék', 'ungarisches Produkt'], ['saját márka', 'Eigenmarke'],
    ['friss áru', 'frische Ware'], ['tejtermék', 'Milchprodukt'], ['tejtermékek', 'Milchprodukte'],
    ['húspult', 'Fleischtheke'], ['minőségét megőrzi', 'mindestens haltbar bis'],
    ['szavatosság', 'Haltbarkeit'], ['lejárat', 'Ablaufdatum'], ['fogyasztható', 'verzehrbar'],
    ['nyitva', 'geöffnet'], ['zárva', 'geschlossen'], ['nyitvatartás', 'Öffnungszeiten'],
    ['bejárat', 'Eingang'], ['kijárat', 'Ausgang'], ['vész kijárat', 'Notausgang'],
    ['mosdó', 'Toilette'], ['információ', 'Information'], ['vigyázat', 'Vorsicht'],
    ['figyelem', 'Achtung'], ['tilos', 'verboten'], ['csúszós', 'rutschig'],
    ['önkiszolgáló', 'Selbstbedienung'], ['személyzet', 'Personal'], ['csak személyzet', 'nur für Personal'],
    ['mérleg', 'Waage'], ['kassza', 'Kasse'], ['visszaváltó', 'Pfandautomat'],
    ['kupon', 'Coupon'], ['törzsvásárló', 'Stammkunde'],
    ['és', 'und'], ['vagy', 'oder'], ['nélkül', 'ohne'],
    ['kukorica', 'Mais'], ['csemegekukorica', 'Zuckermais'], ['borsó', 'Erbse'], ['lencse', 'Linse'],
    ['bab', 'Bohne'], ['savanyú káposzta', 'Sauerkraut'], ['lecsó', 'Letscho'],
    ['pörkölt', 'Gulasch'], ['gulyás', 'Gulasch'], ['étolaj', 'Speiseöl'],
    ['zsemlemorzsa', 'Semmelbrösel'], ['puding', 'Pudding'],
    ['rántott csirkecomb', 'panierte Hähnchenschenkel'], ['rántott csirke', 'paniertes Hähnchen'],
    ['rántott sajt', 'panierter Käse'], ['rántott hús', 'paniertes Fleisch'], ['rántott', 'paniert'],
    ['hasábburgonyával', 'mit Pommes frites'], ['hasábburgonya', 'Pommes frites'],
    ['gulyásleves', 'Gulaschsuppe'], ['halászlé', 'Fischsuppe'], ['húsleves', 'Fleischsuppe'],
    ['túrós palacsinta', 'Quarkpalatschinke'], ['hortobágyi palacsinta', 'Hortobágyer Palatschinke'],
    ['palacsinta', 'Palatschinke'], ['lángos', 'Langos'], ['főzelék', 'Gemüseeintopf'],
    ['töltött káposzta', 'Kohlroulade'], ['somlói galuska', 'Somlauer Nockerl'],
    ['rántotta', 'Rührei'], ['sült csirke', 'Brathähnchen'], ['sült', 'gebraten'],
    ['köszönjük szépen a gyors választ', 'Vielen Dank für die schnelle Antwort'],
    ['köszönjük szépen', 'Vielen Dank'], ['gyors választ', 'schnelle Antwort'],
    ['a jövő hónaptól él', 'gilt ab dem nächsten Monat'],
    ['kedves vásárlóink', 'liebe Kunden'], ['kedves', 'Sehr geehrte'], ['tisztelt', 'sehr geehrte'],
    ['üdvözlettel', 'mit freundlichen Grüßen'], ['szíves', 'freundlich'],
    ['lakásbiztosítás', 'Wohnungsversicherung'], ['biztosítás', 'Versicherung'], ['szerződés', 'Vertrag'],
    ['ügyfélszolgálat', 'Kundendienst'], ['vásárlóink', 'unsere Kunden'], ['vásárló', 'Kunde'],
    ['hétfőtől', 'ab Montag'], ['péntekig', 'bis Freitag'], ['óráig', 'Uhr'],
    ['hétfő', 'Montag'], ['kedd', 'Dienstag'], ['szerda', 'Mittwoch'], ['csütörtök', 'Donnerstag'],
    ['péntek', 'Freitag'], ['szombat', 'Samstag'], ['vasárnap', 'Sonntag'],
    ['utalvány', 'Gutschein'], ['visszaváltás', 'Pfandrückgabe'], ['göngyöleg', 'Leergut'],
    ['nyugta', 'Beleg'], ['pénztár', 'Kasse'], ['köszönjük', 'Danke'], ['viszontlátásra', 'Auf Wiedersehen'],
    ['db', 'Stk'], ['dkg', 'dag'], ['kg', 'kg'], ['csomag', 'Packung'], ['doboz', 'Schachtel'],
    ['üveg', 'Flasche'], ['tasak', 'Beutel'], ['pohár', 'Becher'], ['flakon', 'Flasche'],
    ['szelet', 'Scheibe'], ['karika', 'Ring'], ['cső', 'Stange'], ['szál', 'Stange'],
    ['1l', '1 l'], ['0,5l', '0,5 l'], ['1,5l', '1,5 l'], ['2l', '2 l'],
  ];

  const DICT = new Map();
  const ACCENT = new Map();
  function rememberSpelling(word) {
    const k = fold(word);
    if (k && k.length >= 3 && !ACCENT.has(k)) ACCENT.set(k, word.toLowerCase());
  }
  RAW.forEach(([hu, de]) => {
    const k = fold(hu);
    if (k && !DICT.has(k)) DICT.set(k, de);
    String(hu).split(/\s+/).forEach(rememberSpelling);
  });
  // Schreibweisen nur für die Akzent-Wiederherstellung, nicht als eigene Übersetzung.
  ['szépen', 'gyors', 'választ', 'jövő', 'hónap', 'hónaptól', 'péterné', 'válasz', 'óra'].forEach(rememberSpelling);
  const PHRASES = [...DICT.keys()].filter(k => k.includes(' ')).sort((a, b) => b.length - a.length);
  const WORDS = [...DICT.keys()].filter(k => !k.includes(' ') && k.length >= 3).sort((a, b) => b.length - a.length);

  const HEADER_KEYS = ['osszesen', 'fizetendo', 'keszpenz', 'bankkartya', 'kartya', 'visszajaro', 'afa', 'kedvezmeny', 'betetdij', 'engedmeny', 'kerekites', 'reszosszeg', 'gongyoleg', 'visszavaltas'];

  function dist(a, b) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 2) return 9;
    const m = [];
    for (let i = 0; i <= a.length; i++) {
      m[i] = [i];
      for (let j = 1; j <= b.length; j++) {
        if (!i) { m[i][j] = j; continue; }
        m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return m[a.length][b.length];
  }

  function lookupWord(token) {
    if (DICT.has(token)) return DICT.get(token);
    if (token.length < 4) return null;
    let best = null, bestD = 2;
    for (let i = 0; i < WORDS.length; i++) {
      const w = WORDS[i];
      if (token.startsWith(w) && token.length - w.length <= 3 && w.length >= 4) return DICT.get(w);
      if (w.startsWith(token) && w.length - token.length <= 1 && token.length >= 5) return DICT.get(w);
      if (Math.abs(w.length - token.length) > 1 || token.length < 5) continue;
      const d = dist(token, w);
      if (d < bestD) { bestD = d; best = DICT.get(w); if (d === 0) break; }
    }
    return best;
  }

  function isKeep(tok) {
    return /^[\d]+(?:[,.]\d+)?%?$/.test(tok) || /^\d+(?:[,.]\d+)?(?:l|ml|cl|g|kg|dkg|db|mg)$/.test(tok);
  }

  function translateLine(line) {
    const original = String(line || '').replace(/\s+/g, ' ').trim();
    if (!original) return { de: '', hu: '', offline: true, complete: true, unknown: [] };
    const tokens = original.split(/\s+/);
    const norms = tokens.map(t => fold(t));
    const out = [];
    const unknown = [];
    let i = 0, known = 0, words = 0;
    while (i < tokens.length) {
      if (isKeep(norms[i]) || /^[\d.,/%+-]+$/.test(tokens[i])) { out.push(tokens[i].replace(/L$/i, 'l')); i++; continue; }
      let hit = null, take = 1;
      const max = Math.min(6, tokens.length - i);
      for (let n = max; n >= 1; n--) {
        const phrase = norms.slice(i, i + n).join(' ');
        if (n > 1 && DICT.has(phrase)) { hit = DICT.get(phrase); take = n; break; }
        if (n === 1) { hit = lookupWord(phrase); take = 1; }
      }
      words++;
      if (hit) { known++; out.push(hit); }
      else { unknown.push(tokens[i]); out.push(tokens[i]); }
      i += take;
    }
    const de = out.join(' ').replace(/\s+/g, ' ').trim();
    return { de, hu: original, offline: true, complete: words === 0 || known === words, unknown, coverage: words ? known / words : 1 };
  }

  function headerLabels(text) {
    const n = fold(text);
    const found = [];
    HEADER_KEYS.forEach(k => { if (n.includes(k) && DICT.has(k)) found.push(DICT.get(k)); });
    return [...new Set(found)];
  }

  function digitRuns(s) {
    return (String(s || '').match(/\d+(?:[,.]\d+)?/g) || []).map(d => d.replace(',', '.'));
  }

  // Jede Zifferngruppe im Ergebnis muss schon im Ausgangstext stehen.
  function digitsPreserved(src, out) {
    const have = digitRuns(src);
    return digitRuns(out).every(d => have.includes(d));
  }

  // Preise und Währungsbeträge aus einer Schildzeile nehmen, Mengen (1 l, 2,8 %, 2 db) behalten.
  function stripPricesForShelf(line) {
    let s = String(line || '').replace(/[\u00a0\u202f\r]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const keeps = [];
    const hold = (re) => {
      s = s.replace(re, (m) => {
        const token = '\uE000' + keeps.length + '\uE001';
        keeps.push(m.trim());
        return ' ' + token + ' ';
      });
    };
    // Prozente und Mengenangaben schützen, bevor Preis-Ziffern entfernt werden.
    hold(/[-–]?\s*\d+(?:[,.]\d+)?\s*%/g);
    hold(/\d\s*\+\s*\d+/g);
    hold(/\d+(?:[,.]\d+)?\s*(?:ml|cl|dkg|kg|db|mg|l|g)\b/gi);
    s = s.replace(/\b(?:huf|ft)\s*\d[\d\s.,]*/gi, ' ');
    s = s.replace(/[-–]?\s*\d[\d\s.,]*\s*(?:ft|huf|forint)\b/gi, ' ');
    s = s.replace(/[,.]-+/g, ' ');
    s = s.replace(/\d{1,3}(?:[ .]\d{3})+(?:[,.]\d{1,2})?/g, ' ');
    s = s.replace(/\b\d{3,}(?:[,.]\d{1,2})?\b/g, ' ');
    s = s.replace(/\s*\/\s*(?:kg|dkg|db|l|ml|g|100\s*g|m)\b/gi, ' ');
    s = s.replace(/\b(?:ft|huf|forint)\b/gi, ' ');
    s = s.replace(/\uE000(\d+)\uE001/g, (_, i) => keeps[Number(i)]);
    s = s.replace(/[-–](?=\s|$)/g, ' ');
    s = s.replace(/\s{2,}/g, ' ').trim();
    s = s.replace(/^[\s:;|/]+|[\s:;|/]+$/g, '').trim();
    return s;
  }

  // „2db“ aus der Texterkennung wie „2 db“ behandeln. „1L“ bleibt ein Token (wird zu „1l“).
  function loosenUnits(s) {
    return String(s || '').replace(/(\d)\s*(db|dkg|kg|ml|mg)\b/gi, '$1 $2');
  }

  const HU_LETTER = 'A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű';

  function applyHuCase(canon, src) {
    if (src.length > 1 && src === src.toLocaleUpperCase('hu')) return canon.toLocaleUpperCase('hu');
    if (src[0] === src[0].toLocaleUpperCase('hu')) return canon.charAt(0).toLocaleUpperCase('hu') + canon.slice(1);
    return canon;
  }

  // ő ű á é í ó ö ú ü aus dem Wörterbuch zurückholen, wenn die Erkennung sie verschluckt hat.
  function restoreAccents(line) {
    return String(line || '').split(/(\s+)/).map(tok => {
      if (!tok || /\s/.test(tok)) return tok;
      const m = tok.match(new RegExp('^([^' + HU_LETTER + ']*)([' + HU_LETTER + ']+)([^' + HU_LETTER + ']*)$'));
      if (!m || m[2].length < 3) return tok;
      const canon = ACCENT.get(fold(m[2]));
      if (!canon) return tok;
      return m[1] + applyHuCase(canon, m[2]) + m[3];
    }).join('');
  }

  // Bindestrich-Trennung zusammenziehen, Rauschzeilen verwerfen, abgerissene Zeilen zum Satz fügen.
  function cleanOcrForShelf(text) {
    let s = String(text || '').replace(/\r/g, '').replace(/\u00ad/g, '');
    s = s.replace(new RegExp('([' + HU_LETTER + '])-\\n\\s*([' + HU_LETTER.toLowerCase() + '])', 'g'), '$1$2');
    const kept = [];
    s.split(/\n/).forEach(raw => {
      const line = raw.replace(/[|¦]+/g, ' ').replace(/[_=~]{2,}/g, ' ').replace(/\s+/g, ' ').trim();
      if (!line) return;
      const letters = (line.match(new RegExp('[' + HU_LETTER + ']', 'g')) || []).length;
      if (letters < 2) return;
      if (letters < 3 && !/\d/.test(line)) return;
      kept.push(restoreAccents(line));
    });
    const merged = [];
    kept.forEach(line => {
      const prev = merged[merged.length - 1];
      if (prev && !/[.!?…:]$/.test(prev) && new RegExp('^[' + HU_LETTER.toLowerCase() + ']').test(line)) {
        merged[merged.length - 1] = prev + ' ' + line;
      } else merged.push(line);
    });
    return merged.join('\n');
  }

  const SHELF_MAX_LINES = 6;
  const SHELF_MAX_CHARS = 300;

  // Zeilen für die Kamera: Beträge weg, höchstens 6 Zeilen bzw. etwa 300 Zeichen.
  function shelfTextLines(text) {
    const seen = new Set();
    const rows = [];
    let chars = 0;
    let stop = false;
    const cap = (s) => {
      const t = String(s || '').trim();
      if (t.length <= SHELF_MAX_CHARS) return t;
      const cut = t.slice(0, SHELF_MAX_CHARS).replace(/\s+\S*$/, '').trim();
      return cut || t.slice(0, SHELF_MAX_CHARS);
    };
    cleanOcrForShelf(text).split(/\n/).forEach(line => {
      if (stop || rows.length >= SHELF_MAX_LINES) return;
      let stripped = loosenUnits(stripPricesForShelf(line));
      if (!stripped) return;
      const key = fold(stripped);
      if (!key || seen.has(key)) return;
      const tr = translateLine(stripped);
      if (!tr.de || !digitsPreserved(stripped, tr.de)) return;
      const meaningful = /[a-z]{3}/i.test(key) || fold(tr.de) !== key;
      if (!meaningful) return;
      if (!rows.length) stripped = cap(stripped);
      const extra = stripped.length + (rows.length ? 1 : 0);
      if (rows.length && chars + extra > SHELF_MAX_CHARS) { stop = true; return; }
      seen.add(key);
      rows.push(stripped);
      chars += extra;
    });
    return rows;
  }

  // Wörterbuch-Ansicht der Schildzeilen (Kassenbon-Tests und Offline-Fallback).
  function shelfLines(text) {
    return shelfTextLines(text).map(stripped => {
      const tr = translateLine(stripped);
      return {
        hu: stripped,
        de: tr.de,
        complete: !!tr.complete,
        unknown: tr.unknown || [],
        coverage: tr.coverage == null ? 0 : tr.coverage,
      };
    });
  }

  // Kurze, vollständig bekannte Produktzeilen brauchen kein MyMemory.
  // Sätze (Satzzeichen, viele Wörter oder Lücken im Wörterbuch) schon.
  function lineNeedsMachine(hu, off) {
    const tr = off || translateLine(hu);
    const s = String(hu || '');
    const words = s.split(/\s+/).filter(w => /[a-z]/i.test(w));
    if (!tr.complete) return true;
    if (/[.!?…]/.test(s)) return true;
    if (words.length > 6) return true;
    return false;
  }

  // MyMemory-Antwort annehmen: keine Warnung, keine neuen Beträge, keine Währung.
  function acceptMachineTranslation(src, out) {
    if (out == null) return null;
    const de = String(out).replace(/\s+/g, ' ').trim();
    if (!de) return null;
    if (/mymemory|query length|invalid language|\bwarning\b/i.test(de)) return null;
    if (!digitsPreserved(src, de)) return null;
    if (/€/.test(de) && !/€/.test(String(src))) return null;
    if (/\b(ft|huf|forint)\b/i.test(de)) return null;
    return de;
  }

  function splitMachineTranslation(sources, combined) {
    const parts = String(combined || '').replace(/\r/g, '').split(/\n/);
    if (parts.length !== sources.length) return null;
    const out = [];
    for (let i = 0; i < sources.length; i++) {
      const de = acceptMachineTranslation(sources[i], parts[i]);
      if (!de) return null;
      out.push(de);
    }
    return out;
  }

  // Eine Anfrage für alle Sätze. Passen die Zeilen, zeilenweise; sonst ein Absatz.
  function bundleMachineTranslation(sources, text) {
    const list = sources || [];
    if (!list.length) return null;
    const parts = splitMachineTranslation(list, text);
    if (parts) return { mode: 'lines', parts };
    const flat = String(text || '').replace(/\s*\n\s*/g, ' ').trim();
    const de = acceptMachineTranslation(list.join('\n'), flat);
    if (!de) return null;
    return { mode: 'block', de };
  }

  // Anzeigeplan: Cache/MyMemory, sonst Wörterbuch. pending = Sätze für eine Anfrage.
  function composeShelf(lines, cache, opts) {
    const mode = (opts && opts.mode) || 'pending';
    const src = cache || {};
    const slots = (lines || []).map(hu => {
      const off = translateLine(hu);
      const needs = lineNeedsMachine(hu, off);
      const own = acceptMachineTranslation(hu, src[fold(hu)]);
      return { hu, off, needs, own };
    });
    const machine = slots.filter(s => s.needs && !s.own).map(s => s.hu);
    const blockKey = machine.length ? fold(machine.join('\n')) : '';
    const block = blockKey ? acceptMachineTranslation(machine.join('\n'), src[blockKey]) : null;
    const show = [];
    const pending = [];
    let usedDictionaryFallback = false;
    let placed = false;
    slots.forEach(s => {
      if (!s.needs || s.own) {
        show.push({ hu: s.hu, de: s.own || s.off.de, via: s.own ? 'online' : 'dictionary' });
        return;
      }
      if (placed) return;
      placed = true;
      if (block) {
        show.push({ huLines: machine.slice(), de: block, via: 'online' });
        return;
      }
      if (mode === 'offline' || mode === 'failed') {
        usedDictionaryFallback = true;
        machine.forEach(hu => show.push({ hu, de: translateLine(hu).de, via: 'dictionary' }));
        return;
      }
      pending.push(...machine);
      show.push({ huLines: machine.slice(), de: '', via: 'pending' });
    });
    return {
      show,
      pending,
      blockKey,
      note: usedDictionaryFallback ? 'Nur Wörterbuch (offline)' : '',
    };
  }

  // Kleine OCR-Schwankungen (ein Buchstabe) zählen als derselbe Text, ein anderes Schild nicht.
  function nearKey(a, b) {
    if (a === b) return true;
    const tok = (s) => String(s || '').split(' ').filter(w => w.length > 2);
    const as = tok(a);
    const bs = tok(b);
    if (!as.length || !bs.length) return false;
    if (Math.abs(as.length - bs.length) > 2) return false;
    const set = new Set(bs);
    const hit = as.filter(w => set.has(w)).length;
    return hit / Math.max(as.length, bs.length) >= 0.8;
  }

  // Erst übersetzen, wenn derselbe Text stabil ist; dann entprellen und drosseln.
  function createTranslateGate(opts) {
    const stableReads = (opts && opts.stableReads) || 2;
    const debounceMs = (opts && opts.debounceMs) != null ? opts.debounceMs : 800;
    const minIntervalMs = (opts && opts.minIntervalMs) != null ? opts.minIntervalMs : 8000;
    let candidate = '';
    let hits = 0;
    let stableSince = null;
    let lastSent = '';
    let lastSentAt = null;
    return {
      observe(key, now) {
        const t = now || 0;
        if (!key) return { state: 'empty' };
        if (key === lastSent) return { state: 'same' };
        if (key !== candidate) {
          candidate = key;
          hits = 1;
          stableSince = null;
          return { state: 'unstable' };
        }
        hits += 1;
        if (hits < stableReads) return { state: 'unstable' };
        if (stableSince == null) stableSince = t;
        if (t - stableSince < debounceMs) return { state: 'debounce', waitMs: debounceMs - (t - stableSince) };
        if (lastSentAt != null && t - lastSentAt < minIntervalMs) return { state: 'throttle', waitMs: minIntervalMs - (t - lastSentAt) };
        return { state: 'send' };
      },
      markSent(key, now) {
        lastSent = key;
        lastSentAt = now;
        candidate = key;
        hits = stableReads;
        stableSince = now;
      },
      forget() {
        lastSent = '';
        candidate = '';
        hits = 0;
        stableSince = null;
      },
    };
  }

  // Nur echte Wörter, nie Ziffern – für die optionale Online-Nachfrage.
  function wordsForOnline(unknown) {
    const out = [];
    const seen = new Set();
    (unknown || []).forEach(w => {
      const raw = String(w || '').trim();
      if (!raw || /\d/.test(raw)) return;
      const k = fold(raw);
      if (k.length < 4 || seen.has(k)) return;
      if (!/^[a-z]+$/.test(k)) return;
      if (/^(ft|huf|forint|eur|euro|kg|dkg|db)$/.test(k)) return;
      seen.add(k);
      out.push(raw);
    });
    return out;
  }

  // Ersetzt nur einzelne Wörter. Ergebnisse mit Ziffern oder Währung werden verworfen.
  function applyWordMap(de, map) {
    const src = map || {};
    return String(de || '').split(/\s+/).filter(Boolean).map(tok => {
      const repl = src[fold(tok)];
      if (repl == null) return tok;
      const clean = String(repl).replace(/\s+/g, ' ').trim();
      if (!clean || /\d/.test(clean) || /€/.test(clean) || /\bft\b/i.test(clean) || /mymemory/i.test(clean)) return tok;
      return clean;
    }).join(' ');
  }

  return {
    fold, translateLine, headerLabels, dictionarySize: DICT.size,
    stripPricesForShelf, shelfLines, shelfTextLines, cleanOcrForShelf, restoreAccents, digitsPreserved, wordsForOnline, applyWordMap,
    lineNeedsMachine, acceptMachineTranslation, splitMachineTranslation, bundleMachineTranslation,
    composeShelf, createTranslateGate, nearKey,
  };
});
