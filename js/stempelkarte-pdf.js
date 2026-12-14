/*
 * Stempelkarte der Lohnbuchhaltung lesen: Tisoware-Druck „Monatsübersicht (1)“ (Atoria) als PDF.
 * Das PDF wird im Browser mit pdf.js gelesen (nichts wird hochgeladen). Die Zahlen werden über ihre
 * Position den Spalten zugeordnet, weil leere Spalten im Text sonst nicht zu erkennen sind.
 */
(function (global) {
  'use strict';
  const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const zahl = s => Number(String(s).replace(/\./g, '').replace(',', '.'));

  // Rechte Kante der Zahlenspalten (PDF-Punkte), gemessen an der Stempelkarte 11/2026, bezogen auf die Überschrift „Soll“.
  // Leere Spalten (290, 308, 380, 306) sind über den festen Spaltenabstand von ca. 19,85 Punkten bestimmt.
  const SOLL_KOPF = 268.3;
  const SPALTEN = [
    ['pause', 200.3], ['zeit', 220.2], ['soll', 282.5], ['ist', 302.4], ['mehrarbeit', 325.0], ['gleitzeit', 344.8],
    ['gzKonto', 367.6], ['l290', 387.4], ['l301', 407.3], ['l302', 427.1], ['l308', 446.9], ['l309_310', 466.8],
    ['l311', 486.6], ['l32x', 506.5], ['l380', 526.3], ['l306', 546.1]
  ];
  const RE_TAG = /^(\d{2})\.(Mo|Di|Mi|Do|Fr|Sa|So)$/;
  const RE_ZEIT = /^\d{1,2}:\d{2}$/;
  const RE_ZAHL = /^-?\d{1,3}(\.\d{3})*,\d{2}$/;

  /** Textstücke einer Seite mit Position; zusammengefasste Stücke („0,75 15,25“) werden in Wörter zerlegt */
  async function stueckeAusPdf(arrayBuffer) {
    const pdfjs = await global.N2F.pdfjsLaden();
    const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    const seiten = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const inhalt = await (await pdf.getPage(p)).getTextContent();
      const stuecke = [];
      for (const i of inhalt.items) {
        const s = i.str; if (!s.trim()) continue;
        const x0 = i.transform[4], y = i.transform[5], breite = i.width || 0, n = s.length || 1;
        // Wörter mit geschätzter Position (gleichmäßige Zeichenbreite innerhalb des Stücks)
        const re = /\S+/g; let m;
        while ((m = re.exec(s))) stuecke.push({ s: m[0], y, x: x0 + breite * m.index / n, r: x0 + breite * (m.index + m[0].length) / n });
      }
      seiten.push(stuecke);
    }
    return seiten;
  }
  function zeilenBilden(stuecke) {
    const sortiert = [...stuecke].sort((a, b) => (b.y - a.y) || (a.x - b.x));
    const zeilen = []; let akt = null;
    for (const st of sortiert) {
      if (!akt || Math.abs(akt.y - st.y) > 2.5) { akt = { y: st.y, teile: [] }; zeilen.push(akt); }
      akt.teile.push(st);
    }
    for (const z of zeilen) { z.teile.sort((a, b) => a.x - b.x); z.text = z.teile.map(t => t.s).join(' '); }
    return zeilen;
  }

  /** Liest die Monatsübersicht: { jahr, monat, tage: { 'JJJJ-MM-TT': {...} }, summen: {...}, druckdatum } */
  function auswerten(seiten) {
    let jahr = null, monat = null, druckdatum = null, versatz = 0;
    const tage = {}, summen = {};
    for (const stuecke of seiten) {
      const zeilen = zeilenBilden(stuecke);
      for (const z of zeilen) {
        if (!monat) {
          const m = z.text.match(new RegExp(`\\b(${MONATE.join('|')})\\b[\\s{}]*(\\d{4})`));   // „{ November }{ 2026 }“
          if (m) { monat = MONATE.indexOf(m[1]) + 1; jahr = Number(m[2]); }
        }
        if (!druckdatum) { const d = z.text.match(/Datum\s*:\s*(\d{2})\.(\d{2})\.(\d{2})/); if (d) druckdatum = `20${d[3]}-${d[2]}-${d[1]}`; }
        // Spaltenkopf: Lage der Überschrift „Soll“ gleicht kleine Verschiebungen im Druck aus
        const soll = z.teile.find(t => t.s === 'Soll');
        if (soll && z.teile.some(t => t.s === 'Ist')) versatz = soll.x - SOLL_KOPF;
      }
      if (!monat) continue;
      for (const z of zeilen) {
        const tm = z.teile.length && z.teile[0].s.match(RE_TAG);
        if (!tm) continue;
        const datum = `${jahr}-${String(monat).padStart(2, '0')}-${tm[1]}`;
        const t = { wt: tm[2] };
        const rest = z.teile.slice(1);
        const zeiten = rest.filter(x => RE_ZEIT.test(x.s));
        if (zeiten[0]) t.an = zeiten[0].s.padStart(5, '0');
        if (zeiten[1]) t.ab = zeiten[1].s.padStart(5, '0');
        // Abwesenheit: Buchstabenkürzel zwischen den Zeiten und den Zahlen (z. B. GZ, UR, FT)
        const abw = rest.find(x => /^[A-ZÄÖÜ][A-Za-zÄÖÜäöü]{0,3}$/.test(x.s) && x.x < 186 + versatz);
        if (abw) t.abw = abw.s;
        for (const x of rest) {
          if (!RE_ZAHL.test(x.s)) continue;
          // Sachnummer/ZM („8541 020“) haben kein Komma und fallen hier schon heraus
          let beste = null, abstand = Infinity;
          for (const [feld, r] of SPALTEN) { const a = Math.abs(x.r - (r + versatz)); if (a < abstand) { abstand = a; beste = feld; } }
          if (beste && abstand < 9) t[beste] = zahl(x.s);
        }
        tage[datum] = t;
      }
      // Summenblock unten
      const text = zeilenBilden(stuecke).map(z => z.text).join('\n');
      const finde = (re, feld) => { const m = text.match(re); if (m) summen[feld] = zahl(m[1]); };
      finde(/Bruttosollzeit\s*:\s*(-?[\d.]+,\d{2})/, 'sollzeit');
      finde(/Istzeit\s*:\s*(-?[\d.]+,\d{2})/, 'istzeit');
      finde(/Saldo\s*:\s*(-?[\d.]+,\d{2})/, 'saldo');
      finde(/ausbezahlt Überstunden\s*:\s*(-?[\d.]+,\d{2})/, 'ueberstundenBezahlt');
      finde(/GZ Konto\s*:\s*(-?[\d.]+,\d{2})/, 'gzKonto');
      finde(/Gleitzeit\/Monatstopf\s*:\s*(-?[\d.]+,\d{2})/, 'gleitzeitGenommen');
      finde(/301 25%\s*:\s*(-?[\d.]+,\d{2})/, 'l301');
      finde(/302 50%\s*:\s*(-?[\d.]+,\d{2})/, 'l302');
      finde(/309\/10 30%\s*:\s*(-?[\d.]+,\d{2})/, 'l309_310');
      finde(/311 20%\s*:\s*(-?[\d.]+,\d{2})/, 'l311');
      finde(/322\/25 320\s*:\s*(-?[\d.]+,\d{2})/, 'l32x');
      finde(/380 0-4\s*:\s*(-?[\d.]+,\d{2})/, 'l380');
      finde(/Gleitzeit-Vortrag\s*:\s*(-?[\d.]+,\d{2})/, 'gleitzeitVortrag');
      finde(/Gleitzeit-Saldo\s*:\s*(-?[\d.]+,\d{2})/, 'gleitzeitSaldo');
      const u = text.match(/Urlaub\s*:\s*([+-]?[\d.,]+)\s*Tage/); if (u) summen.urlaubTage = Number(u[1].replace(',', '.'));
    }
    if (!monat) throw new Error('Das PDF sieht nicht wie eine Stempelkarte (Tisoware „Monatsübersicht“) aus – Monat und Jahr nicht gefunden.');
    if (!Object.keys(tage).length) throw new Error('In dem PDF wurden keine Tageszeilen gefunden.');
    return { jahr, monat, druckdatum, tage, summen };
  }

  async function lesen(datei) { return auswerten(await stueckeAusPdf(await datei.arrayBuffer())); }
  async function istStempelkarte(datei) {
    try { const seiten = await stueckeAusPdf(await datei.arrayBuffer()); return seiten.some(s => s.some(x => x.s === 'Monatsübersicht')); } catch (e) { return false; }
  }

  global.StempelkartePdf = { lesen, istStempelkarte, auswerten, stueckeAusPdf };
})(window);
