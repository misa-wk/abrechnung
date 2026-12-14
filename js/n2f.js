/*
 * Import von N2F-Reisekostenabrechnungen (PDF-Export "Reisekostenabrechnung Nr. …").
 * Das PDF wird im Browser mit pdf.js gelesen (nichts wird hochgeladen).
 */
(function (global) {
  'use strict';
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';

  function pdfjsLaden() {
    if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
    return new Promise((ok, err) => {
      const s = document.createElement('script');
      s.src = PDFJS + 'pdf.min.js'; s.crossOrigin = 'anonymous';
      s.integrity = 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e';   // nur genau diese Fassung ausführen
      s.onload = () => { global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(global.pdfjsLib); };
      s.onerror = () => err(new Error('Die PDF-Bibliothek konnte nicht geladen werden (Internetverbindung?).'));
      document.head.appendChild(s);
    });
  }

  /** Liest alle Textzeilen (nach Position sortiert) aus dem PDF */
  async function zeilenAusPdf(arrayBuffer) {
    const pdfjs = await pdfjsLaden();
    const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    const zeilen = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const inhalt = await (await pdf.getPage(p)).getTextContent();
      const items = inhalt.items.filter(i => i.str.trim() !== '').map(i => ({ x: i.transform[4], y: i.transform[5], s: i.str }));
      items.sort((a, b) => (b.y - a.y) || (a.x - b.x));
      let akt = null;
      for (const it of items) {
        if (!akt || Math.abs(akt.y - it.y) > 2.5) { akt = { y: it.y, teile: [] }; zeilen.push(akt); }
        akt.teile.push(it);
      }
    }
    return zeilen.map(z => z.teile.sort((a, b) => a.x - b.x).map(t => t.s).join(' ').replace(/\s+/g, ' ').trim());
  }

  const zahl = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
  const BETRAG = '(-?[\\d.]+,\\d{2}) €';
  // Beträge: Netto, MwSt., [Sonstiges,] Brutto – Berichte mit nur Verpflegungspauschalen haben keine Spalte „Sonstiges“
  const BETRAEGE = `${BETRAG}\\s+${BETRAG}\\s+${BETRAG}(?:\\s+${BETRAG})?`;
  const RE_POSTEN = new RegExp(`^(\\d{2})\\.(\\d{2})\\.(\\d{2}) #(\\d+) - (.+?)\\s+${BETRAEGE}$`);
  const RE_POSTEN_KOPF = /^(\d{2})\.(\d{2})\.(\d{2}) #(\d+) - (.+)$/;
  const RE_BETRAEGE = new RegExp(`^${BETRAEGE}$`);
  // [netto, mwst, sonstiges, brutto] aus 3 oder 4 Betragsspalten
  const betraege = (a, b, c, d) => d != null ? [zahl(a), zahl(b), zahl(c), zahl(d)] : [zahl(a), zahl(b), 0, zahl(c)];

  /** Zerlegt die Textzeilen in Bericht + Posten */
  function parse(zeilen) {
    const bericht = { nr: null, titel: null, monat: null, gesamt: null, posten: [] };
    let akt = null;
    for (const z of zeilen) {
      let m;
      if (!bericht.nr && (m = z.match(/Reisekostenabrechnung Nr\. (\d+)/))) { bericht.nr = m[1]; continue; }
      if (!bericht.titel && (m = z.match(/^(\d{4})\/(\d{2})\s*(.*)$/))) { bericht.titel = z; bericht.monat = `${m[1]}-${m[2]}`; continue; }
      if ((m = z.match(new RegExp(`^Gesamt (\\d+) ${BETRAEGE}`)))) {
        const [netto, mwst, sonstiges, brutto] = betraege(m[2], m[3], m[4], m[5]);
        bericht.gesamt = { anzahl: Number(m[1]), netto, mwst, sonstiges, brutto };
        akt = null; continue;
      }
      if (/^(Zusammenfassung|N2F - |Reisekostenabrechnung Nr|Datum Beschreibung|Rückerstattungsfähig)/.test(z)) { akt = null; continue; }
      if ((m = z.match(RE_POSTEN)) || (m = z.match(RE_POSTEN_KOPF))) {
        const [kat, ...rest] = m[5].split(' - ');
        const [netto, mwst, sonstiges, brutto] = m[6] ? betraege(m[6], m[7], m[8], m[9]) : [null, null, null, null];
        akt = {
          datum: `20${m[3]}-${m[2]}-${m[1]}`, nr: Number(m[4]), kategorie: kat.trim(), beschreibung: rest.join(' - ').trim(),
          netto, mwst, sonstiges, brutto, zusatz: [], angaben: ''
        };
        bericht.posten.push(akt); continue;
      }
      if (!akt) continue;
      if ((m = z.match(RE_BETRAEGE)) && akt.brutto == null) {
        [akt.netto, akt.mwst, akt.sonstiges, akt.brutto] = betraege(m[1], m[2], m[3], m[4]); continue;
      }
      // „Kostenstelle : … / Auftrag : … / Besuchter Ort : … / Satz : …“ – kann über mehrere Zeilen umbrechen
      if (/^Kostenstelle\s*:/.test(z) || (akt.angaben && /[:/]$/.test(akt.angaben))) {
        akt.angaben = (akt.angaben ? akt.angaben + ' ' : '') + z; continue;
      }
      // Zeilen mit Steueraufteilung (7% / 19%) überspringen, sonstige Zusatztexte merken
      if (/^\d{1,2}%/.test(z) || /^[\d.,]+ €$/.test(z) || /^\d{1,2}% [\d.,]+ €/.test(z)) continue;
      akt.zusatz.push(z);
    }
    // Zusatztext bereinigen: MwSt.-Aufteilung (z. B. "7% 6,78 €") und lose Beträge entfernen
    for (const p of bericht.posten) {
      const feld = name => { const m = p.angaben.match(new RegExp(`${name}\\s*:\\s*([^/]*?)\\s*(?:/|$)`)); return m && m[1] ? m[1].trim() : null; };
      if (p.angaben) {
        p.kostenstelle = feld('Kostenstelle'); p.auftrag = feld('Auftrag'); p.aufwandskonto = feld('Anderes Aufwandskonto');
        p.ort = feld('Besuchter Ort');
        const satz = p.angaben.match(/Satz\s*:\s*(.+)$/); p.satz = satz ? satz[1].trim() : null;   // z. B. „An/Abreise“ (enthält /)
      }
      delete p.angaben;
      p.zusatz = p.zusatz.join(' · ')
        .replace(/\d{1,2}%\s*[\d.]+,\d{2} €/g, '')
        .replace(/Betrag:\s*·?\s*([\d.]+,\d{2} €)/, 'Betrag: $1')
        .replace(/(^|·)\s*[\d.]+,\d{2} €\s*(?=·|$)/g, '$1')
        .replace(/\s*·\s*(·\s*)+/g, ' · ').replace(/^\s*·\s*|\s*·\s*$/g, '').replace(/\s{2,}/g, ' ').trim();
      // Satz der Verpflegungspauschale steht nur manchmal als „Satz : …“ – sonst aus „14 € (Mind. 8 Stunden)“ im Zusatz
      if (!p.satz) { const s = p.zusatz.match(/€\s*\((?!Abzug)([^)]+)\)/); if (s && istVerpflegung(p)) p.satz = s[1].trim(); }
      // Ort steht sonst nur in der Beschreibung „Heilbronn (Heilbronn, Deutschland)“
      if (!p.ort && istVerpflegung(p)) { const o = p.beschreibung.match(/\(([^()]+)\)\s*$/); if (o) p.ort = o[1].trim(); }
    }
    const summe = bericht.posten.reduce((s, p) => s + (p.brutto || 0), 0);
    bericht.summe = Math.round(summe * 100) / 100;
    bericht.stimmig = !!bericht.gesamt && Math.abs(bericht.summe - bericht.gesamt.brutto) < 0.01 && bericht.posten.length === bericht.gesamt.anzahl;
    return bericht;
  }

  /**
   * Kopierter Text der N2F-Webseite (Abrechnung geöffnet, Strg+A, Strg+C). Aufbau je Beleg:
   *   „Montag 01.01.24“ / „#1 - Verpflegungspauschale - Ort (Ort, Deutschland)“ /
   *   Zusatz („14,00 € (An/Abreise) - 5,60 € (Abzug Frühstück)“, „1 Nacht“) / Netto / [Steuer] / Brutto / [Hinweis]
   * Der Titel der Abrechnung steht in einem Eingabefeld und wird nicht mitkopiert.
   */
  function parseSeite(text) {
    const t = String(text || '').replace(/ /g, ' ');
    const kopf = t.match(/Reisekostenabrechnung Nr\.\s*(\d+)/);
    if (!kopf) return null;
    const bericht = { nr: kopf[1], titel: null, monat: null, gesamt: null, posten: [], quelle: 'seite' };
    const teil = t.slice(kopf.index);
    const zeilen = teil.split(/[\r\n\t]+/).map(z => z.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const RE_DATUM = /^(?:(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag)\s+)?(\d{2})\.(\d{2})\.(\d{2})$/;
    const RE_KOPF = /^#(\d+) - (.+)$/;
    const RE_EURO = /^-?[\d.]+(?:,\d{1,2})? €$/;
    const euro = s => zahl(s.replace(' €', ''));
    let akt = null, datum = null;
    const abschliessen = () => {
      if (!akt) return;
      const b = akt.betraege;
      if (b.length >= 3) [akt.netto, akt.mwst, akt.brutto] = [b[0], b[1], b[b.length - 1]];
      else if (b.length === 2) [akt.netto, akt.mwst, akt.brutto] = [b[0], 0, b[1]];
      else if (b.length === 1) [akt.netto, akt.mwst, akt.brutto] = [b[0], 0, b[0]];
      akt.sonstiges = 0;
      // Verpflegung: Ort und Satz stehen in der Beschreibung bzw. im Zusatz
      const ort = akt.beschreibung.match(/\(([^()]+)\)\s*$/); if (ort) akt.ort = ort[1].trim();
      const satz = akt.zusatz.join(' ').match(/€\s*\((?!Abzug)([^)]+)\)/); if (satz) akt.satz = satz[1].trim();
      const hinweis = akt.hinweis.filter(h => h !== stadt(akt.ort || ''));
      akt.zusatz = akt.zusatz.concat(hinweis.length ? ['Hinweis: ' + hinweis.join(' ')] : []).join(' · ');
      delete akt.betraege; delete akt.hinweis;
      akt = null;
    };
    for (let i = 0; i < zeilen.length; i++) {
      const z = zeilen[i]; let m;
      if (/^Gesamt\b/.test(z)) {
        abschliessen();
        // „Gesamt 4 265,1 € 35,32 € 300,42 €“ – Teile stehen je nach Kopie in einer oder mehreren Zeilen
        const rest = zeilen.slice(i, i + 6).join(' ').match(/^Gesamt\s+(\d+)\s+((?:-?[\d.]+(?:,\d{1,2})? €\s*){2,3})/);
        if (rest) { const b = rest[2].trim().split(/\s*€\s*/).filter(Boolean).map(zahl); bericht.gesamt = { anzahl: Number(rest[1]), brutto: b[b.length - 1] }; }
        break;
      }
      if ((m = z.match(RE_DATUM))) { abschliessen(); datum = `20${m[3]}-${m[2]}-${m[1]}`; continue; }
      if ((m = z.match(RE_KOPF)) && datum) {
        abschliessen();
        const [kat, ...rest] = m[2].split(' - ');
        akt = { datum, nr: Number(m[1]), kategorie: kat.trim(), beschreibung: rest.join(' - ').trim(), zusatz: [], hinweis: [], betraege: [] };
        bericht.posten.push(akt); continue;
      }
      if (!akt) continue;
      if (RE_EURO.test(z)) { akt.betraege.push(euro(z)); continue; }
      (akt.betraege.length ? akt.hinweis : akt.zusatz).push(z);
    }
    abschliessen();
    const summe = bericht.posten.reduce((s, p) => s + (p.brutto || 0), 0);
    bericht.summe = Math.round(summe * 100) / 100;
    bericht.stimmig = !!bericht.gesamt && Math.abs(bericht.summe - bericht.gesamt.brutto) < 0.01 && bericht.posten.length === bericht.gesamt.anzahl;
    return bericht.posten.length ? bericht : null;
  }

  async function lesen(datei) {
    const zeilen = await zeilenAusPdf(await datei.arrayBuffer());
    const b = parse(zeilen);
    if (!b.nr || !b.posten.length) throw new Error('Das PDF sieht nicht wie eine N2F-Reisekostenabrechnung aus.');
    return b;
  }

  /**
   * Prüft für jeden Posten, ob er bereits in den Auslagen vorhanden ist:
   *  1. gleicher N2F-Bericht und gleiche Belegnummer (#)
   *  2. sonst gleiches Datum und gleicher Bruttobetrag (z. B. früher in Excel erfasst)
   */
  function abgleichen(bericht, auslagen, excelEinsaetze) {
    const gleicherBetrag = (a, p) => Math.abs((a.betrag || 0) - (p.brutto || 0)) < 0.005;
    const text = s => String(s || '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
    return bericht.posten.map(p => {
      const schonN2F = auslagen.find(a => a.quelle === 'n2f' && a.n2fBericht === bericht.nr && a.n2fNr === p.nr);
      if (schonN2F) return { posten: p, vorhanden: true, grund: 'bereits aus N2F übernommen' };
      // Verpflegungspauschale an einem Tag, für den die Excel schon Reisekosten hat (Historie)
      const einsatz = istVerpflegung(p) && (excelEinsaetze || []).find(e => e.datum === p.datum);
      if (einsatz) {
        const excel = einsatz.ausloesungMitAbzug || 0, gleich = Math.abs(excel - (p.brutto || 0)) < 0.005;
        return { posten: p, vorhanden: true, warnung: !gleich,
          grund: gleich ? 'bereits in der Excel (Reisekosten)' : `bereits in der Excel mit ${String(excel.toFixed(2)).replace('.', ',')} € (abweichend – bitte prüfen)` };
      }
      const gleich = auslagen.find(a => a.quelle !== 'n2f' && a.datum === p.datum && gleicherBetrag(a, p));
      if (gleich) return { posten: p, vorhanden: true, grund: 'bereits erfasst (gleiches Datum und Betrag)' };
      // gleicher Betrag + gleicher Text, aber anderes Datum (z. B. Tippfehler beim Jahr)
      // Nur gegen Einträge aus der Excel/von Hand: N2F-Belege sind über Bericht + # eindeutig (andere # = anderer Beleg),
      // und Verpflegungspauschalen wiederholen sich täglich mit gleichem Betrag und Ort
      const aehnlich = !istVerpflegung(p) && auslagen.find(a => a.quelle !== 'n2f' && gleicherBetrag(a, p) && text(a.art) && text(a.art) === text(p.beschreibung));
      if (aehnlich) {
        const [j, m, t] = aehnlich.datum.split('-');
        return { posten: p, vorhanden: true, grund: `bereits erfasst am ${t}.${m}.${j} (Datum in N2F abweichend – bitte prüfen)`, warnung: true };
      }
      return { posten: p, vorhanden: false, grund: '' };
    });
  }

  /**
   * Auslandszulage wird zwar über N2F eingereicht, die Lohnbuchhaltung nimmt sie aber aus der N2F-Erstattung heraus
   * und zahlt sie über die Lohnabrechnung (Lohnart 677). Erkannt an Kategorie oder Beschreibung.
   */
  const RE_AUSLANDSZULAGE = /auslandszulage|auslandspauschale|auslandszuschlag/i;
  const istAuslandszulage = p => RE_AUSLANDSZULAGE.test(`${p.kategorie || ''} ${p.beschreibung || p.art || ''}`);

  /**
   * Verpflegungspauschale (Verpflegungsmehraufwand, früher „Auslösung“): eintägig und mehrtägig je ein Posten pro Tag,
   * Betrag bereits nach Abzügen für Mahlzeiten. Zählt als Reisekosten (Verdienst), nicht als Auslage.
   */
  const RE_VERPFLEGUNG = /verpflegung|auslösung|tagegeld/i;
  const istVerpflegung = p => !istAuslandszulage(p) && RE_VERPFLEGUNG.test(p.kategorie || '');

  /**
   * Pauschale und Abzüge aus dem Zusatztext, z. B.
   * „28 € (Mind. 24 Stunden) - 5,6 € (Abzug Frühstück) - 11,2 € (Abzug Mittagessen) - 11,2 € (Abzug Abendessen)“
   * → { pauschale: 28, fruehstueck: -5.6, mittag: -11.2, abend: -11.2 }  (Abzüge negativ wie in der Excel)
   */
  function verpflegungsDetails(text) {
    const t = String(text || '').replace(/\s*·\s*/g, ' ');
    const z = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
    const d = { pauschale: null, fruehstueck: 0, mittag: 0, abend: 0 };
    const p = t.match(/([\d.,]+)\s*€\s*\((?!Abzug)[^)]*\)/); if (p) d.pauschale = z(p[1]);
    const RE = /([\d.,]+)\s*€\s*\(Abzug (Frühstück|Mittagessen|Abendessen)\)/g; let m;
    while ((m = RE.exec(t))) d[{ 'Frühstück': 'fruehstueck', Mittagessen: 'mittag', Abendessen: 'abend' }[m[2]]] -= z(m[1]);
    return d;
  }
  // „Heilbronn, Germany“ → „Heilbronn“, „01 Dresden, Germany“ → „Dresden“
  const stadt = ort => String(ort || '').split(',')[0].replace(/^\d+\s+/, '').trim();

  function alsAuslage(bericht, p) {
    return {
      ...(istAuslandszulage(p) ? { lohnart: '677' } : {}),
      ...(istVerpflegung(p) ? { reisekosten: true, ort: p.ort || null, satz: p.satz || null } : {}),
      datum: p.datum, betrag: p.brutto, art: p.beschreibung || p.kategorie, kategorie: p.kategorie,
      netto: p.netto, mwst: p.mwst, sonstiges: p.sonstiges || 0,
      kostenstelle: p.kostenstelle || null, auftrag: p.auftrag || null, aufwandskonto: p.aufwandskonto || null,
      zusatz: p.zusatz || null, abrechnungsmonat: bericht.monat,
      quelle: 'n2f', n2fBericht: bericht.nr, n2fNr: p.nr, importiert: new Date().toISOString()
    };
  }

  global.N2F = { lesen, parse, parseSeite, abgleichen, alsAuslage, istAuslandszulage, istVerpflegung, verpflegungsDetails, stadt, zeilenAusPdf, pdfjsLaden };
})(window);
