# Forint → Euro Scanner (PWA, v1)

Statische Web-App ohne Backend. Alle Daten bleiben lokal (IndexedDB/localStorage).

- `index.html`, `css/`, `js/app.js` (Logik), `js/parse.js` (Preis-/Bon-Parser), `js/ocr.js` (Preis-OCR: Zuschnitt, Entspiegelung, Varianten), `js/hu-de.js` (Ungarisch→Deutsch, offline), `js/photos.js` (Produktfotos), `js/fuel.js` (Tankstellen/Preise), `js/db.js`
- Verlauf: gespeicherte Preise lassen sich auf der Karte ändern (Preis antippen oder „Ändern“). Der Euro-Betrag wird mit dem aktuellen Kurs neu berechnet. Optional kann ein deutscher Vergleichspreis in Euro hinterlegt werden; die Karte zeigt dann, ob der ungarische Preis günstiger, teurer oder gleich ist. Im Laufband sind Forint- und Europreis rot, wenn Ungarn teurer ist, und grün, wenn Ungarn günstiger ist. Ohne DE-Preis oder bei gleichem Centbetrag bleibt die bisherige Farbe.
- Produktfotos: im Verlauf hat jeder Artikel einen Fotoplatz mit Kamerazeichen. Ein Tipp darauf öffnet die Kamera, das Foto wird dem Artikel zugeordnet. Eine vorhandene Miniatur öffnet die große Ansicht zum Ersetzen, zur Mediathek oder zum Löschen nur des Fotos. Beim Merken gilt dasselbe Kamerafeld. Die Bilder liegen verkleinert in IndexedDB (`photos`, Schlüssel = Scan-Id), nicht in localStorage. Dieselbe Ablage kann später eine Einkaufsliste nutzen.
- Kamera: der weiße Rahmen sitzt unten über der Bedienleiste und ist hoch genug für ungarische Regalschilder samt Preis. Darüber füllt die Übersetzung den restlichen Platz bis knapp über den Rahmen und scrollt. Die Texterkennung schneidet genau den sichtbaren Rahmen aus. Zuerst wird die normale Aufnahme gelesen; klappt das nicht, folgen adaptive Schwelle und Entspiegelung. Ein klarer Preis mit Ft erscheint sofort, unsichere nackte Zahlen erst nach zwei gleichen Bildern. Der Text im Rahmen wird bereinigt (Akzente, Bindestriche, Rauschzeilen) und als Satz an MyMemory (`hu|de`) geschickt; ohne Antwort an die schlüssellose Google-Schnittstelle. Das Wörterbuch gilt offline oder als Fallback. Preise gehen nicht durch den Übersetzer.
- `vendor/leaflet/` Karte im Tanken-Tab (lokal, OSM-Kacheln)
- `sw.js` Service Worker (offline, cache-first). **Bei jeder Änderung `VERSION` in sw.js erhöhen**, sonst sieht das iPhone die alte Version.
- `vendor/tesseract/` Tesseract.js 5.1.1 + Sprachdaten eng/hun (lokal, ~13 MB, werden beim ersten Start gecacht)
- Tests: `node test/parse.test.js`, `node test/hu-de.test.js`, `node test/crop.test.js`, `node test/ocr.test.js`, `node test/pipeline.test.js`, `node test/fuel.test.js`, `node test/receipt-delete.test.js`, `node test/setup.test.js`, `node test/fuel-start.test.js`, `node test/ticker.test.js`, `node test/photos.test.js`

Datenquellen (kostenlos, ohne Schlüssel): Frankfurter API (EZB-Referenzkurs), Fallback open.er-api.com,
OpenStreetMap Overpass (Tankstellen, Märkte), Nominatim (Adresse und Ortssuche).
Spritpreise je Tankstelle: Tankerkönig (Deutschland, kostenloser Schlüssel auf https://creativecommons.tankerkoenig.de/),
nakordoni.eu Explorer (u. a. Ungarn, kostenlos auf https://nakordoni.eu/en/developers),
fuel-prices.eu wo echte Kassenpreise ohne Schlüssel liegen (nicht Ungarn, nicht Deutschland).
Landesdurchschnitt (kein Kassenpreis): EU Weekly Oil Bulletin über fuel-prices.eu.

Kamera braucht https → z. B. GitHub Pages hosten, dann in Safari öffnen › Teilen › „Zum Home-Bildschirm“.

Einrichtungs-Link (Einstellungen): der nakordoni-Schlüssel steht nur im URL-Fragment (`#nak=…`), nie in der Query und nie im Repository. `manifest.webmanifest` hat absichtlich kein `start_url`, damit iOS beim „Zum Home-Bildschirm“ die gerade geöffnete Adresse samt Fragment übernimmt. Safari und die Home-Bildschirm-App teilen sich keinen Speicher.
