/*
 * Einlesen gescannter Verdienstbelege der Firma (LOGA-Aufbau ab 08/2025) per Texterkennung im Browser.
 *  - PDF (auch mehrseitig, mehrere Monate) oder Foto (JPG/PNG)
 *  - PDF-Seiten werden mit pdf.js in Bilder umgewandelt, Texterkennung mit Tesseract.js (deutsch)
 *  - Ablauf je Seite: Bild in Schwarz/Weiß umwandeln → Tabellenlinien finden → ganze Seite lesen (Zeilen + Positionen)
 *    → Beträge und Jahreswerte jeder Zeile einzeln ausschneiden und gezielt als Zahl lesen (genauer).
 *  - Nichts wird hochgeladen; die Programmbibliotheken werden beim ersten Mal aus dem Internet geladen.
 * Ergebnis je Abrechnungsmonat: Zeilen { la, text, menge, einheit, satz, betrag, jahreswert }.
 * Seiten mit "Rückrechnung" werden erkannt und getrennt gemeldet.
 */
(function (global) {
  'use strict';
  const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];

  function skriptLaden(src, globalName) {
    if (global[globalName]) return Promise.resolve(global[globalName]);
    return new Promise((ok, err) => {
      const s = document.createElement('script'); s.src = src; s.crossOrigin = 'anonymous';
      s.integrity = 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F';   // Tesseract 5.1.1 – nur genau diese Fassung ausführen
      s.onload = () => ok(global[globalName]);
      s.onerror = () => err(new Error('Programmbibliothek konnte nicht geladen werden (Internetverbindung?).'));
      document.head.appendChild(s);
    });
  }

  // ---------- Bilder ----------
  async function seitenBilder(datei, fortschritt) {
    if (/pdf$/i.test(datei.type) || /\.pdf$/i.test(datei.name)) {
      await N2F.pdfjsLaden();
      const pdf = await global.pdfjsLib.getDocument({ data: await datei.arrayBuffer() }).promise;
      const bilder = [];
      for (let p = 1; p <= pdf.numPages; p++) {
        fortschritt && fortschritt(`Seite ${p} von ${pdf.numPages} wird vorbereitet …`);
        const seite = await pdf.getPage(p);
        const vp = seite.getViewport({ scale: 3 });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
        await seite.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        bilder.push(c);
      }
      return bilder;
    }
    const img = new Image(); img.src = URL.createObjectURL(datei); await img.decode();
    // Fotos auf ca. 2500 px Breite bringen
    const f = Math.min(3, 2500 / img.naturalWidth);
    const c = document.createElement('canvas'); c.width = img.naturalWidth * f; c.height = img.naturalHeight * f;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return [c];
  }

  /** Schwarz/Weiß-Bild (graue Hinterlegung verschwindet) */
  function binarisieren(c) {
    const ctx = c.getContext('2d'), W = c.width, H = c.height;
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const s = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const l = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
      s[i] = l < 140 ? 1 : 0;
      const v = s[i] ? 0 : 255; d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = v; d[4 * i + 3] = 255;
    }
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    out.getContext('2d').putImageData(img, 0, 0);
    return { canvas: out, schwarz: s, W, H };
  }

  /** x-Positionen senkrechter Tabellenlinien */
  function senkrechteLinien(b) {
    const { schwarz, W, H } = b;
    const minLauf = H * 0.08, xs = [];
    for (let x = 0; x < W; x++) {
      let lauf = 0, max = 0;
      for (let y = 0; y < H; y++) { if (schwarz[y * W + x]) { lauf++; if (lauf > max) max = lauf; } else lauf = 0; }
      if (max > minLauf) xs.push(x);
    }
    const linien = [];
    for (const x of xs) { const l = linien[linien.length - 1]; if (l && x - l.bis <= 3) l.bis = x; else linien.push({ von: x, bis: x }); }
    return linien;
  }

  /** Ausschnitt aus dem Originalbild, doppelt vergrößert, Graustufen mit verstärktem Kontrast */
  function ausschnitt(c, x0, y0, x1, y1) {
    const w = Math.max(1, Math.round(x1 - x0)), h = Math.max(1, Math.round(y1 - y0)), f = 2, rand = 24;
    const o = document.createElement('canvas'); o.width = w * f + 2 * rand; o.height = h * f + 2 * rand;
    const ctx = o.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, o.width, o.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, x0, y0, w, h, rand, rand, w * f, h * f);
    const img = ctx.getImageData(0, 0, o.width, o.height), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = l > 175 ? 255 : Math.max(0, (l - 40) * 1.6);   // grauer Hintergrund -> weiß, Schrift dunkler
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
    return o;
  }

  // ---------- Text ----------
  const RE_ZAHL = /-?\d{1,3}(?:\.\d{3})*,\d{2}(?!\s*%)|-?\d+,\d{2}(?!\s*%)/g;
  const zahl = s => Number(s.replace(/\./g, '').replace(',', '.'));
  const norm = s => s.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');
  function zahlAusOcr(t) {
    if (!t) return null;
    let s = t.replace(/\s/g, '').replace(/[^0-9.,-]/g, '');
    const m = s.match(/-?[\d.]*\d,\d{2}/);
    return m ? zahl(m[0]) : null;
  }

  function kopfAuswerten(text) {
    const kopf = text.split('\n').slice(0, 30).join(' ');
    const r = { rueckrechnung: /R[üu]ckrechnung/i.test(kopf), monat: null, rueckFuer: null };
    const mm = kopf.match(/Abrechnungsmonat\s*([A-Za-zäÄ]+)\s*(\d{4})/i);
    if (mm) { const i = MONATE.indexOf(mm[1].toLowerCase()); if (i >= 0) r.monat = `${mm[2]}-${String(i + 1).padStart(2, '0')}`; }
    const rm = kopf.match(/R[üu]ckrechnung\s*([A-Za-zäÄ]+)\s*(\d{4})/i);
    if (rm) { const i = MONATE.indexOf(rm[1].toLowerCase()); if (i >= 0) r.rueckFuer = `${rm[2]}-${String(i + 1).padStart(2, '0')}`; }
    return r;
  }

  /** Zuordnung einer Textzeile zu einer Lohnart über den Text (robuster als der oft falsch gelesene Schlüssel) */
  function lohnartFinden(zeilenText, katalog) {
    const nz = norm(zeilenText);
    let best = null;
    for (const k of katalog) {
      // längster im Zeilentext enthaltener Anfang des Lohnart-Textes (ohne die ersten 2 Zeichen,
      // die am Spaltenrand oft abgeschnitten werden); längster Treffer gewinnt – so wird
      // „Nachtarbeit 30% (25%frei)“ nicht mit „Nachtarbeit 30%“ verwechselt
      const n = norm(k.text).slice(2);
      let len = 0;
      for (let L = n.length; L >= 8; L--) if (nz.includes(n.slice(0, L))) { len = L; break; }
      if (len >= 8 && (!best || len > best.len)) best = { k, len };
    }
    return best && best.k;
  }

  /**
   * Liest eine Seite. Nutzt Zeilen mit Positionen; Beträge werden einzeln nachgelesen.
   */
  async function seiteLesen(worker, zahlWorker, bild, katalog) {
    const b = binarisieren(bild);
    const { data } = await worker.recognize(b.canvas, {}, { blocks: true, text: true });
    const kopf = kopfAuswerten(data.text);
    const zeilen = [];
    for (const bl of data.blocks || []) for (const p of bl.paragraphs) for (const l of p.lines) zeilen.push(l);
    // Spalten über die senkrechten Tabellenlinien im rechten Seitenteil bestimmen:
    // [Text | Betrag EUR | Jahreswerte | rechter Rand] – der rechte Rand fehlt auf Scans oft.
    const rechtsLinien = senkrechteLinien(b).filter(l => l.von > b.W * 0.55).map(l => (l.von + l.bis) / 2);
    let betragL = null, jahrL = null, jahrR = null;
    if (rechtsLinien.length >= 3) [betragL, jahrL, jahrR] = rechtsLinien.slice(-3);
    else if (rechtsLinien.length === 2) { [betragL, jahrL] = rechtsLinien; jahrR = Math.min(b.W - 10, jahrL + (jahrL - betragL) + 10); }
    // Plausibilität: beide Spalten etwa gleich breit; sonst nur ganze Zeile auswerten
    if (betragL && (jahrR - jahrL < 0.6 * (jahrL - betragL) || jahrR - jahrL > 1.6 * (jahrL - betragL))) jahrR = Math.min(b.W - 10, jahrL + (jahrL - betragL) + 10);
    const ergebnis = { ...kopf, zeilen: [] };
    for (const l of zeilen) {
      const k = lohnartFinden(l.text, katalog);
      if (!k) continue;
      const z = { la: k.la, text: k.text, menge: null, einheit: '', satz: null, betrag: null, jahreswert: null, roh: l.text.trim() };
      // Menge/Satz aus dem Textbereich (links der Betragsspalte)
      const linksText = betragL ? l.words.filter(w => (w.bbox.x0 + w.bbox.x1) / 2 < betragL).map(w => w.text).join(' ') : l.text;
      z.einheit = /Std/.test(linksText) ? 'Std.' : (/Tage/.test(linksText) ? 'Tage' : '');
      const zl = (linksText.match(RE_ZAHL) || []).map(zahl);
      if (z.einheit && zl.length) { z.menge = zl[0]; if (zl.length > 1) z.satz = zl[1]; }
      else if (!z.einheit && zl.length) z.betrag = zl[zl.length - 1];   // z. B. Steuerbrutto steht in der mittleren Spalte
      if (betragL) {
        // Höhe der Zeile über die Wörter des Textbereichs bestimmen (Zeilen-Rahmen sind manchmal zu hoch)
        const xc = w => (w.bbox.x0 + w.bbox.x1) / 2, yc = w => (w.bbox.y0 + w.bbox.y1) / 2;
        const textW = l.words.filter(w => xc(w) < betragL && /[A-Za-zÄÖÜäöü]{3,}/.test(w.text));
        const mitte = textW.length ? textW.map(yc).sort((a, b) => a - b)[Math.floor(textW.length / 2)] : (l.bbox.y0 + l.bbox.y1) / 2;
        // Zahlenfeld einer Spalte: erkannte Wörter dieser Spalte auf Höhe der Zeile, eng ausschneiden und gezielt lesen
        // Schrifthöhe aus den Textwörtern; ausgeschnitten wird ein schmales Band genau auf Höhe der Zeile
        const hoehe = textW.length ? textW.map(w => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b)[Math.floor(textW.length / 2)] : 22;
        const lesen = async (xa, xb) => {
          const y0 = mitte - hoehe * 0.8, y1 = mitte + hoehe * 0.8;
          // nur lesen, wenn im Band überhaupt dunkle Pixel (Ziffern) sind
          let dunkel = 0;
          for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(xa + 8); x < xb - 8; x++) dunkel += b.schwarz[y * b.W + x];
          if (dunkel < hoehe * 3) return null;
          const { data: d } = await zahlWorker.recognize(ausschnitt(bild, xa + 7, y0, xb - 7, y1));
          let n = zahlAusOcr(d.text);
          if (n == null) {
            const ws = l.words.filter(w => xc(w) > xa && xc(w) < xb && Math.abs(yc(w) - mitte) < hoehe && /\d/.test(w.text));
            n = zahlAusOcr(ws.map(w => w.text).join(''));
          }
          return n;
        };
        const bet = await lesen(betragL, jahrL);
        if (bet != null) z.betrag = bet;
        if (jahrR) z.jahreswert = await lesen(jahrL, jahrR);
      } else {
        const zz = (l.text.match(RE_ZAHL) || []).map(zahl);
        if (zz.length >= 2) { z.betrag = zz[zz.length - 2]; z.jahreswert = zz[zz.length - 1]; }
      }
      // Abzüge stehen auf dem Beleg immer mit Minus – ein nicht erkanntes Minuszeichen ergänzen
      if (k.art === 'abzug' && k.la !== 'AZR') {
        if (z.betrag > 0) z.betrag = -z.betrag;
        if (z.jahreswert > 0) z.jahreswert = -z.jahreswert;
      }
      ergebnis.zeilen.push(z);
    }
    return ergebnis;
  }

  // =====================================================================
  // Digitale PDF (Entgeltbescheinigung als Datei von der Firma, ab 11/2026):
  // Text und Positionen stehen exakt in der PDF – keine Texterkennung nötig.
  // =====================================================================
  async function lesenDigital(datei, katalog) {
    await N2F.pdfjsLaden();
    const pdf = await global.pdfjsLib.getDocument({ data: await datei.arrayBuffer() }).promise;
    const ergebnis = { monate: {}, rueckrechnungen: [], seiten: pdf.numPages, digital: true };
    const kat = new Map(katalog.map(k => [k.la, k]));
    let zeichen = 0, letzterMonat = null, letzteRueck = false;
    for (let p = 1; p <= pdf.numPages; p++) {
      const items = (await (await pdf.getPage(p)).getTextContent()).items
        .filter(i => i.str.trim() !== '')
        .map(i => ({ s: i.str.trim(), x0: i.transform[4], x1: i.transform[4] + i.width, y: i.transform[5] }));
      zeichen += items.reduce((s, i) => s + i.s.length, 0);
      const seitenText = items.map(i => i.s).join(' ');
      const kopf = kopfAuswerten(seitenText.replace(/(Abrechnungsmonat|Rückrechnung)/g, '\n$1'));
      const monat = kopf.monat || letzterMonat, rueck = kopf.monat ? kopf.rueckrechnung : letzteRueck;
      letzterMonat = monat; letzteRueck = rueck;
      if (!monat) continue;
      if (rueck) { if (kopf.monat) ergebnis.rueckrechnungen.push({ abrechnungsmonat: monat, fuer: kopf.rueckFuer, seite: p }); continue; }
      // Spalten über die Überschriften
      const hB = items.find(i => /^Betrag\s*EUR/i.test(i.s)), hJ = items.find(i => /^(Jahreswerte|Differenzen)/i.test(i.s));
      const hT = items.find(i => i.s === 'Text');
      if (!hB || !hJ) continue;
      const textX = hT ? hT.x0 - 3 : hB.x0 / 4;
      // Zahlen stehen rechtsbündig: rechte Kanten clustern – rechteste Gruppe = Jahreswerte, nächste = Betrag
      const kanten = items.filter(i => /^-?[\d.]+,\d{2}$/.test(i.s)).map(i => i.x1).sort((a, b) => b - a);
      const gruppen = [];
      for (const x of kanten) { const g = gruppen.find(g => Math.abs(g.x - x) < 4); if (g) g.n++; else gruppen.push({ x, n: 1 }); }
      const spalten = gruppen.filter(g => g.n >= 2).sort((a, b) => b.x - a.x);
      const jahrX = spalten[0] ? spalten[0].x : hJ.x1, betragX = spalten[1] ? spalten[1].x : hB.x1;
      const grenzeTextBetrag = (betragX + hB.x0) / 2 - 30, grenzeBetragJahr = (betragX + jahrX) / 2;
      // Zeilen nach y gruppieren
      items.sort((a, b) => (b.y - a.y) || (a.x0 - b.x0));
      const zeilen = [];
      for (const it of items) {
        const z = zeilen[zeilen.length - 1];
        if (z && Math.abs(z.y - it.y) < 2) z.items.push(it); else zeilen.push({ y: it.y, items: [it] });
      }
      const liste = ergebnis.monate[monat] = ergebnis.monate[monat] || [];
      for (const z of zeilen) {
        const its = z.items.sort((a, b) => a.x0 - b.x0);
        const laItem = its[0];
        if (!(laItem.x1 < textX + 2 && /^[0-9A-Z]{3}$/.test(laItem.s))) continue;
        const la = laItem.s, k = kat.get(la);
        const r = { la, text: k ? k.text : '', menge: null, einheit: '', satz: null, betrag: null, jahreswert: null, roh: its.map(i => i.s).join(' '), unbekannt: !k };
        const textTeile = [], zahlenText = [];
        for (const it of its.slice(1)) {
          const istZahl = /^-?[\d.]+,\d{2}$/.test(it.s);
          if (!istZahl) {
            const me = it.s.match(/^(-?[\d.]+,\d{2})\s*(Std\.?|Tage?)$/);
            if (me) { r.menge = zahl(me[1]); r.einheit = me[2].startsWith('Std') ? 'Std.' : 'Tage'; continue; }
            if (/^(Std\.?|Tage|Tag|%)$/.test(it.s)) { if (it.s !== '%') r.einheit = it.s.startsWith('Std') ? 'Std.' : 'Tage'; }
            else if (it.x1 < grenzeTextBetrag) textTeile.push(it.s);
            continue;
          }
          const n = zahl(it.s);
          if (it.x1 > grenzeBetragJahr) r.jahreswert = n;
          else if (it.x1 > grenzeTextBetrag) r.betrag = n;
          else zahlenText.push({ n, x: it.x0, s: it.s });
        }
        if (!r.text) r.text = textTeile.join(' ').replace(/\s+\d[\d.,]*\s*%.*$/, '').trim();
        // Zahlen im Textbereich: Menge (vor "Std."/"Tage") und Satz; ohne Einheit = Wert der mittleren Spalte (z. B. Steuerbrutto)
        const ohneProzent = zahlenText.filter(t => !its.some(i => i.s === '%' && i.x0 > t.x && i.x0 - t.x < 60) && !/%/.test(t.s));
        if (r.menge != null) { if (ohneProzent.length) r.satz = ohneProzent[ohneProzent.length - 1].n; }
        else if (r.einheit && ohneProzent.length) { r.menge = ohneProzent[0].n; if (ohneProzent.length > 1) r.satz = ohneProzent[ohneProzent.length - 1].n; }
        else if (!r.einheit && ohneProzent.length && r.betrag == null) r.betrag = ohneProzent[ohneProzent.length - 1].n;
        liste.push(r);
      }
    }
    for (const k of Object.keys(ergebnis.monate)) if (!ergebnis.monate[k].length) delete ergebnis.monate[k];
    ergebnis.istDigital = zeichen > 300 && Object.keys(ergebnis.monate).length > 0;
    return ergebnis;
  }

  /** Liest eine Datei: { monate: { 'JJJJ-MM': [zeilen] }, rueckrechnungen: [...], seiten, digital } */
  async function lesen(datei, katalog, fortschritt) {
    if (/pdf$/i.test(datei.type) || /\.pdf$/i.test(datei.name)) {
      fortschritt && fortschritt('PDF wird gelesen …');
      const dig = await lesenDigital(datei, katalog);
      if (dig.istDigital) return dig;     // digitale Abrechnung – exakte Werte, fertig
      fortschritt && fortschritt('Keine digitale Abrechnung (Scan) – Texterkennung wird verwendet …');
    }
    return lesenScan(datei, katalog, fortschritt);
  }

  async function lesenScan(datei, katalog, fortschritt) {
    await skriptLaden(TESSERACT, 'Tesseract');
    const bilder = await seitenBilder(datei, fortschritt);
    fortschritt && fortschritt('Texterkennung wird gestartet (beim ersten Mal werden die deutschen Sprachdaten geladen) …');
    const worker = await global.Tesseract.createWorker('deu');
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    const zahlWorker = await global.Tesseract.createWorker('deu');
    await zahlWorker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789.,-' });
    const ergebnis = { monate: {}, rueckrechnungen: [], seiten: bilder.length };
    let letzterMonat = null, letzteRueck = false;
    try {
      for (let i = 0; i < bilder.length; i++) {
        fortschritt && fortschritt(`Texterkennung Seite ${i + 1} von ${bilder.length} …`);
        const s = await seiteLesen(worker, zahlWorker, bilder[i], katalog);
        const monat = s.monat || letzterMonat;            // Folgeseiten ohne Kopf gehören zur vorherigen Seite
        const rueck = s.monat ? s.rueckrechnung : letzteRueck;
        letzterMonat = monat; letzteRueck = rueck;
        if (!monat) continue;
        if (rueck) { if (s.monat) ergebnis.rueckrechnungen.push({ abrechnungsmonat: monat, fuer: s.rueckFuer, seite: i + 1 }); continue; }
        const liste = ergebnis.monate[monat] = ergebnis.monate[monat] || [];
        for (const z of s.zeilen) if (!liste.some(x => x.la === z.la && x.roh === z.roh)) liste.push(z);
      }
    } finally { await worker.terminate(); await zahlWorker.terminate(); }
    return ergebnis;
  }

  /** Rechenkontrollen eines Belegs (helfen, Lesefehler zu finden) */
  function kontrollen(zeilen, katalog) {
    const w = la => zeilen.filter(x => x.la === la && x.betrag != null).reduce((s, x) => s + x.betrag, 0);
    const da = la => zeilen.some(x => x.la === la && x.betrag != null);
    const summe = arr => arr.reduce((s, la) => s + w(la), 0);
    const bezuege = katalog.filter(k => k.art === 'bezug' && k.la !== '800').map(k => k.la);
    const pruef = [];
    if (da('BRG')) pruef.push({ text: 'Summe der Bezüge = Gesamtbrutto (BRG)', soll: w('BRG'), ist: summe(bezuege) });
    if (da('GSN') && da('BRG')) pruef.push({ text: 'Gesamtbrutto + Steuern/Sozialversicherung = Gesetzliches Netto (GSN)', soll: w('GSN'),
      ist: w('BRG') + summe(['LST', 'LSE', 'SOZ', 'RAN', 'REN', 'AAN', 'AEN']) });
    if (da('AZB') && da('GSN')) pruef.push({ text: 'Gesetzliches Netto + persönliche Be-/Abzüge = Auszahlungsbetrag (AZB)', soll: w('AZB'),
      ist: w('GSN') + summe(['800', 'KFP', 'KZF', 'PFP', 'VLA', 'ZVA', 'AZR']) });
    for (const p of pruef) { p.differenz = Math.round((p.soll - p.ist) * 100) / 100; p.ok = Math.abs(p.differenz) < 0.015; }
    return pruef;
  }

  global.Beleg = { lesen, lesenDigital, kontrollen, lohnartFinden, _seiteLesen: seiteLesen, _binarisieren: binarisieren, _linien: senkrechteLinien };
})(window);
