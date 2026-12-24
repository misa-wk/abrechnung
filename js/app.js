/* Abrechnungs-App – Oberfläche (Version 0.2: Eingabe, Speichern, N2F-Import, einheitliche Jahreswerte) */
(function () {
  'use strict';

  const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const WT = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const ABWESENHEITEN = [['', '– keine –'], ['UR', 'UR – Urlaub'], ['FT', 'FT – Feiertag'], ['GZ', 'GZ – Gleitzeit'], ['Km', 'Km – Krank'],
    ['Y', 'Y – Unfall'], ['BF', 'BF – Bezahlte Freistellung'], ['SU', 'SU – Sonderurlaub']];
  const BERECHNETE_FELDER = ['pause', 'ist', 'soll', 'mehrarbeit', 'gleitzeit', 'gzKonto', 'lohnarten', 'ausloesungFirma'];

  // Bis einschließlich daten.einstellungen.historieBis gelten die übernommenen Excel-Werte als abgeschlossene Historie.
  let NEUE_LOGIK_AB = '2026-12-01';
  const istHistorie = (jahr, monat) => `${jahr}-${String(monat).padStart(2, '0')}-01` < NEUE_LOGIK_AB;
  const tagIstHistorie = d => d < NEUE_LOGIK_AB;

  const zustand = { daten: null, quelle: '', ansicht: 'monat', jahr: null, monat: null, reiter: 'stempel', ergebnisse: {}, geaendert: false, speichertGerade: false };
  const $ = s => document.querySelector(s);

  // ---------- Formatierung ----------
  const fmtZahl = (n, nk = 2) => (n == null || n === '' || isNaN(n)) ? '' : Number(n).toLocaleString('de-DE', { minimumFractionDigits: nk, maximumFractionDigits: nk });
  const fmtStd = n => (!n || Math.abs(n) < 0.0001) ? '' : fmtZahl(n, 2);
  const fmtEur = n => (n == null || isNaN(n) || Math.abs(n) < 0.005) ? '' : fmtZahl(n, 2) + ' €';
  const fmtDatum = d => d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.` : '';
  const tagHtml = d => `<span class="wt">${WT[Stunden.wochentag(d)]}</span> ${fmtDatum(d)}`;   // für Tabellen: Kürzel und Datum stehen jeweils genau untereinander
  const heuteIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const vz = n => n < 0 ? 'neg' : (n > 0 ? 'pos' : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function meldung(text, art) {
    const el = $('#meldung'); el.textContent = text; el.className = 'meldung sichtbar ' + (art || '');
    clearTimeout(meldung.t); meldung.t = setTimeout(() => el.classList.remove('sichtbar'), 4000);
  }

  // =====================================================================
  // Laden & Speichern
  // =====================================================================
  function laden(daten, quelle) {
    if (daten.format !== 'abrechnungs-app') { alert('Das ist keine Datendatei der Abrechnungs-App.'); return; }
    zustand.daten = daten; zustand.quelle = quelle; zustand.geaendert = false; abCache.clear();
    daten.einsaetze = daten.einsaetze || []; daten.auslagen = daten.auslagen || [];
    const hb = daten.einstellungen && daten.einstellungen.historieBis;
    if (hb) { const [j, m] = hb.split('-').map(Number); NEUE_LOGIK_AB = m === 12 ? `${j + 1}-01-01` : `${j}-${String(m + 1).padStart(2, '0')}-01`; }
    voreinstellungenVorbereiten(daten);
    neuBerechnen();
    const heute = new Date();
    const jahre = Object.keys(daten.jahre).map(Number);
    if (!zustand.jahr) { zustand.jahr = jahre.includes(heute.getFullYear()) ? heute.getFullYear() : Math.max(...jahre); zustand.monat = heute.getMonth() + 1; }
    statusZeigen(); zeichnen();
    pdfListeLaden();
  }
  function statusZeigen() {
    const s = $('#dateistatus');
    if (!zustand.daten) { s.textContent = 'Keine Daten geladen'; return; }
    // dezente Anzeige: gespeichert wird automatisch; der Knopf erscheint nur bei ungespeicherten Änderungen
    const zeit = zustand.daten.gespeichert ? new Date(zustand.daten.gespeichert).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
    s.innerHTML = zustand.speichertGerade ? 'speichert …'
      : zustand.geaendert ? '<b class="warn">● nicht gespeichert</b>'
      : (zeit ? `✓ gespeichert ${zeit}` : '');
    s.title = Speicher.hatOrdner() ? `Datenordner: ${Speicher.ordnerName()}` : zustand.quelle;
    $('#btnSpeichern').hidden = !zustand.geaendert;
  }
  function geaendert() {
    abCache.clear();
    zustand.geaendert = true; aenderung++; statusZeigen();
    // automatisch speichern, wenn ein Datenordner verbunden ist
    if (Speicher.hatOrdner()) { clearTimeout(geaendert.t); geaendert.t = setTimeout(speichern, Speicher.onedrive ? 3000 : 1200); }
  }
  let aenderung = 0, anmeldeHinweis = false;
  async function speichern() {
    if (!zustand.daten || zustand.speichertGerade) return;
    clearTimeout(geaendert.t);
    zustand.speichertGerade = true; statusZeigen();
    const fassung = aenderung; let konflikt = false;
    try {
      await Speicher.speichern(zustand.daten);
      // während des Speicherns weiter geändert? Dann gleich noch einmal speichern
      if (aenderung === fassung) { zustand.geaendert = false; meldung('Gespeichert.', 'gut'); }
      else geaendert.t = setTimeout(speichern, 800);
    } catch (e) {
      if (e.name === 'KonfliktFehler') konflikt = true;
      else if (e.name === 'AnmeldungFehler') anmeldungNoetig();
      else if (e.name === 'NetzFehler') { meldung('Noch nicht gespeichert – ' + e.message + ' Neuer Versuch folgt.'); geaendert.t = setTimeout(speichern, 20000); }
      else if (e.name !== 'AbortError') alert('Speichern fehlgeschlagen: ' + e.message);
    } finally { zustand.speichertGerade = false; statusZeigen(); }
    if (konflikt) await konfliktLoesen();
  }
  const datenHolen = () => Speicher.onedrive ? OneDrive.laden() : Speicher.lokalLaden();
  // Ein anderes Gerät war schneller: eigene Fassung unter „sicherungen“ ablegen, dann den gespeicherten Stand laden
  async function konfliktLoesen() {
    if (!confirm('Ein anderes Gerät hat inzwischen gespeichert. Deine letzten Änderungen hier sind noch nicht gespeichert.\n\n' +
      'OK = neuen Stand laden. Deine Fassung wird vorher als Sicherungskopie abgelegt; die letzten Änderungen bitte danach noch einmal eintragen.\n' +
      'Abbrechen = hier erst nachsehen, was du geändert hast. Überschrieben wird nichts.')) return;
    try {
      const name = await Speicher.konfliktSichern(zustand.daten);
      laden(await datenHolen(), zustand.quelle);
      meldung(`Neuer Stand geladen. Deine Fassung: sicherungen/${name}`);
    } catch (e) { if (e.name === 'AnmeldungFehler') anmeldungNoetig(); else alert('Das hat nicht geklappt, es wurde nichts verändert: ' + e.message); }
  }
  // Anmeldung abgelaufen: in einem zweiten Fenster erneuern, die Änderungen hier bleiben erhalten
  function anmeldungNoetig() { anmeldeHinweis = true; $('#btnAnmelden').hidden = false; meldung('Die Anmeldung ist abgelaufen – bitte oben auf „Neu anmelden“ tippen.'); }
  $('#btnAnmelden').addEventListener('click', async () => {
    try {
      await OneDrive.anmeldenImFenster();
      anmeldeHinweis = false; $('#btnAnmelden').hidden = true;
      if (zustand.geaendert) await speichern(); else await standPruefen();
    } catch (e) { alert(e.message); }
  });
  $('#btnAbmelden').addEventListener('click', () => {
    if (!confirm(zustand.geaendert ? 'Es gibt ungespeicherte Änderungen, die beim Abmelden verloren gehen. Trotzdem abmelden?' : 'Von der Abrechnung auf diesem Gerät abmelden?')) return;
    zustand.geaendert = false; OneDrive.abmelden(); location.reload();
  });
  // Beim Zurückkehren zur App (und jede Minute) nachsehen, ob ein anderes Gerät gespeichert hat – dann still neu laden
  let standLaeuft = false, kopienGemeldet = false;
  async function standPruefen() {
    const frei = () => zustand.daten && !zustand.geaendert && !zustand.speichertGerade && !document.querySelector('dialog[open]') &&
      !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
    if (standLaeuft || anmeldeHinweis || document.hidden || !frei()) return;
    standLaeuft = true;
    try {
      const s = await Speicher.neuerStand();
      if (s.kopien.length && !kopienGemeldet) {
        kopienGemeldet = true;
        alert('OneDrive hat eine zweite Fassung der Daten angelegt, weil zwei Geräte gleichzeitig gespeichert haben:\n\n' + s.kopien.join('\n') + '\n\nBitte prüfen, ob darin Einträge stehen, die hier fehlen.');
      }
      if (s.neu) {
        const vorher = aenderung, neu = await datenHolen();
        // in der Zwischenzeit hier etwas geändert? Dann nicht ersetzen – beim Speichern muss der Konflikt wieder auffallen
        if (aenderung === vorher && frei()) { laden(neu, zustand.quelle); meldung('Neuer Stand von einem anderen Gerät geladen.', 'gut'); }
        else {   // gerade etwas geöffnet oder geändert: nicht austauschen, das nächste Speichern meldet den Konflikt
          Speicher.standVerwerfen();
          if (zustand.geaendert) await konfliktLoesen();
        }
      }
    } catch (e) { if (e.name === 'AnmeldungFehler') anmeldungNoetig(); /* sonst offline – beim nächsten Mal wieder */ }
    finally { standLaeuft = false; }
  }
  if (Speicher.lokal || Speicher.onedrive) {
    setInterval(standPruefen, 60000);
    window.addEventListener('focus', standPruefen);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) standPruefen(); else if (zustand.geaendert && Speicher.onedrive && !anmeldeHinweis) speichern(); });
  }
  async function ordnerOeffnen(gemerkt) {
    if (zustand.geaendert && !confirm('Es gibt ungespeicherte Änderungen. Trotzdem neu laden?')) return;
    try { laden(await Speicher.ordnerOeffnen(gemerkt), 'Datenordner'); }
    catch (e) { if (e.name !== 'AbortError') alert(e.message); }
  }
  $('#btnOeffnen').addEventListener('click', () => ordnerOeffnen());
  $('#btnSpeichern').addEventListener('click', speichern);
  document.addEventListener('keydown', ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 's') { ev.preventDefault(); speichern(); } });
  window.addEventListener('beforeunload', ev => { if (zustand.geaendert) { ev.preventDefault(); ev.returnValue = ''; } });
  // Lebenszeichen an den lokalen Server: Wird die App geschlossen, beendet sich das Hilfsfenster von selbst
  if (Speicher.lokal) {
    const lebt = () => fetch('/lebt', { cache: 'no-store' }).catch(() => {});
    lebt(); setInterval(lebt, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) lebt(); });
    window.addEventListener('pagehide', () => { try { navigator.sendBeacon('/tschuess'); } catch (e) { /* egal */ } });
  }

  // =====================================================================
  // Voreinstellungen: Stände "gültig ab Monat" – ein Stand gilt bis zur nächsten Änderung.
  // Monate der Historie (bis einstellungen.historieBis) behalten die aus der Excel übernommenen Monatswerte.
  // =====================================================================
  const VOR_GRUPPEN = [
    ['Urlaub', [['urlaubsanspruch', 'Urlaubsanspruch pro Jahr', 'Tage']]],
    ['Verpflegungsmehraufwand Inland', [['abwesenheit8bis24Firma', 'Abwesenheit 8–24 Std. Firma', '€'], ['abwesenheit8bis24Privat', 'Abwesenheit 8–24 Std. Privat', '€'],
      ['abwesenheit24Firma', 'Abwesenheit 24 Std. Firma', '€'], ['abwesenheit24Privat', 'Abwesenheit 24 Std. Privat', '€']]],
    ['Vermögensbildende Leistungen', [['vwlArbeitgeber', 'Arbeitgeberanteil', '€'], ['vwlArbeitnehmer', 'Arbeitnehmeranteil', '€']]],
    ['Auslandszulage', [['auslandszulageTag', 'Auslandspauschale pro Tag', '€'], ['auslandszulageWoche', 'Auslandspauschale pro Woche', '€']]],
    ['Übernachtungskosten (Privatübernachtung)', [['uebernachtungInland', 'Inland', '€'], ['uebernachtungAusland', 'Ausland', '€']]],
    ['Tarifdaten', [['stundenlohn', 'Stundenlohn', '€'], ['sollStundenTag', 'Arbeitszeit pro Tag', 'Std.'], ['wochenstunden', 'Wochenarbeitszeit', 'Std.'],
      ['monatsgehalt', 'Monatsgehalt (LA 102)', '€'], ['urlaubsgeldProzent', 'Urlaubsgeld im Juni (LA 702)', '% Gehalt'],
      ['weihnachtsgeldProzent', 'Weihnachtsgeld im November (LA 703)', '% Gehalt'], ['kvArbeitgeberzuschuss', 'KV-Arbeitgeberzuschuss (LA 809)', '€']]],
    ['Steuerdaten', [['steuerklasse', 'Steuerklasse', ''], ['faktor', 'Faktor (nur Steuerklasse 4)', ''], ['kinderfreibetraege', 'Kinderfreibeträge', '', '0; 0,5; 1,0; 1,5 …'],
      ['kirchensteuerSatz', 'Kirchensteuer', '%', '0 = keine, 8 oder 9']]],
    ['Sozialversicherungsdaten', [['kinderlos', 'Kinderlos und über 23 Jahre', '', '0 = nein, 1 = ja'], ['ostdeutschland', 'Arbeitsstelle in Ostdeutschland', '', '0 = nein, 1 = ja'],
      ['bbgRvOst', 'Beitragsbemessungsgrenze RV/AV Ost', '€/Jahr'], ['bbgRvWest', 'Beitragsbemessungsgrenze RV/AV West', '€/Jahr'],
      ['rvSatz', 'Rentenversicherung', '%'], ['avSatz', 'Arbeitslosenversicherung', '%'], ['bbgKvPv', 'Beitragsbemessungsgrenze KV/PV', '€/Jahr'],
      ['kvSatz', 'Krankenversicherung', '%'], ['kvZusatzSatz', 'KV-Zusatzbeitrag', '%'], ['pvSatz', 'Pflegeversicherung', '%']]]
  ];
  const ersterNeuerMonat = () => NEUE_LOGIK_AB.slice(0, 7);
  // Beim ersten Start: Stand aus dem letzten Historienmonat (Excel) anlegen
  function voreinstellungenVorbereiten(daten) {
    if (daten.voreinstellungen && daten.voreinstellungen.staende && daten.voreinstellungen.staende.length) {
      const w0 = daten.voreinstellungen.staende[0].werte;
      if (w0.urlaubsgeldProzent == null) w0.urlaubsgeldProzent = 50;
      if (w0.weihnachtsgeldProzent == null) w0.weihnachtsgeldProzent = 50;
      return;
    }
    const [hj, hm] = (daten.einstellungen && daten.einstellungen.historieBis || '2026-11').split('-').map(Number);
    const j = daten.jahre[hj] || {}, m = (j.monate || [])[hm - 1] || {};
    const werte = Object.assign({ urlaubsanspruch: j.urlaubsanspruch }, j.saetze, m.tarif, m.steuer, { urlaubsgeldProzent: 50, weihnachtsgeldProzent: 50 });
    daten.voreinstellungen = { staende: [{ ab: ersterNeuerMonat(), werte }] };
  }
  const staende = () => zustand.daten.voreinstellungen.staende;
  function standFuer(key) { let w = staende()[0]; for (const s of staende()) if (s.ab <= key) w = s; return w; }
  // Alle Voreinstellungen, die in einem Monat gelten
  function vorgabe(jahr, monat) {
    if (istHistorie(jahr, monat)) {
      const j = zustand.daten.jahre[jahr], m = j && j.monate[monat - 1];
      if (m && m.tarif) return Object.assign({ urlaubsanspruch: j.urlaubsanspruch }, j.saetze, m.tarif, m.steuer);
    }
    return standFuer(monatsSchluessel(jahr, monat)).werte;
  }
  const vorgabeFuerDatum = d => vorgabe(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
  function sollStundenFuer(d) { return vorgabeFuerDatum(d).sollStundenTag || 8; }
  // Urlaub eines Jahres: Anspruch (Historie: aus der Excel, sonst Voreinstellung im Dezember) + Übertrag aus dem Vorjahr
  function urlaubFuer(jahr) {
    const j = zustand.daten.jahre[jahr] || {};
    const anspruch = j.urlaubsanspruch != null ? j.urlaubsanspruch : (vorgabe(jahr, 12).urlaubsanspruch || 0);
    let uebertrag = j.urlaubUebertrag;
    if (uebertrag == null) {
      if (!zustand.daten.jahre[jahr - 1]) uebertrag = 0;
      else { const v = urlaubFuer(jahr - 1); let gen = 0; for (let m = 1; m <= 12; m++) gen += tageZaehlen(jahr - 1, m).ur; uebertrag = v.anspruch + v.uebertrag - gen; }
    }
    return { anspruch, uebertrag };
  }
  // Neues Jahr anlegen (z. B. 2027), sobald man dorthin blättert
  function jahrSicherstellen(jahr) {
    if (zustand.daten.jahre[jahr]) return true;
    const vorhanden = Object.keys(zustand.daten.jahre).map(Number);
    if (jahr !== Math.max(...vorhanden) + 1 || jahr > new Date().getFullYear() + 1) return false;
    const feiertage = feiertageBerlin(jahr);
    zustand.daten.jahre[jahr] = { monate: MONATE.map((_, i) => ({ monat: i + 1 })), abrechnungen: {}, feiertage };
    // Feiertage wie in der Excel als "FT" in die Stempelkarte eintragen
    for (const f of feiertage) {
      const t = zustand.daten.tage[f.datum];
      if (!t) zustand.daten.tage[f.datum] = { datum: f.datum, abw: 'FT' };
      else if (!t.abw && !t.an1) t.abw = 'FT';
    }
    neuBerechnen(); geaendert();
    return true;
  }
  // Gesetzliche Feiertage Berlin (wie Liste "Feiertage Berlin" der Excel, inkl. Oster- und Pfingstsonntag)
  function feiertageBerlin(jahr) {
    const o = Stunden.ostersonntag(jahr), p = n => Stunden.plusTage(o, n), f = md => `${jahr}-${md}`;
    return [[f('01-01'), 'Neujahr'], [f('03-08'), 'Frauentag'], [p(-2), 'Karfreitag'], [o, 'Ostersonntag'], [p(1), 'Ostermontag'],
      [f('05-01'), 'Maifeiertag'], [p(39), 'Christi Himmelfahrt'], [p(49), 'Pfingstsonntag'], [p(50), 'Pfingstmontag'],
      [f('10-03'), 'Tag der deutschen Einheit'], [f('12-25'), '1.Weihnachtsfeiertag'], [f('12-26'), '2.Weihnachtsfeiertag']]
      .map(([datum, name]) => ({ datum, name })).sort((a, b) => a.datum.localeCompare(b.datum));
  }
  function neuBerechnen() { abCache.clear(); zustand.ergebnisse = Stunden.berechneAlle(zustand.daten.tage, sollStundenFuer); }

  // Werte eines Tages: Historie = gespeicherte Excel-Werte, danach von der App berechnet
  function tageswerte(t) {
    if (!tagIstHistorie(t.datum)) return zustand.ergebnisse[t.datum];
    const la = t.lohnarten || {};
    return {
      pause: t.pause || 0, ist: t.ist || 0, soll: t.soll != null ? t.soll : Stunden.soll(t, sollStundenFuer(t.datum)), mehrarbeit: t.mehrarbeit || 0, gleitzeit: t.gleitzeit || 0, gzKonto: t.gzKonto || 0,
      l301: la['301'] || 0, l302: la['302'] || 0, l309_310: la['309_310'] || 0, l311: la['311'] || 0, l32x: la['32x'] || 0, l380: la['380'] || 0
    };
  }

  // =====================================================================
  // Kennzahlen aus den Abrechnungszeilen (für alle Jahre gleich definiert)
  // =====================================================================
  // Historie: Abrechnung aus der Excel. Ab dem ersten neuen Monat rechnet die App selbst (bis einschließlich des aktuellen Monats).
  function abrechnung(jahr, monat) {
    if (!istHistorie(jahr, monat)) return monatsSchluessel(jahr, monat) <= heuteIso().slice(0, 7) ? berechneteAbrechnung(jahr, monat) : null;
    const j = zustand.daten.jahre[jahr]; return j && j.abrechnungen[monat];
  }

  // =====================================================================
  // Lohnabrechnung (ab dem ersten Monat nach der Historie)
  // =====================================================================
  const abCache = new Map();
  const vormonatVon = (jahr, monat) => monat === 1 ? [jahr - 1, 12] : [jahr, monat - 1];
  // Stunden der Stempelkarte des Vormonats – werden im Abrechnungsmonat bezahlt
  function stundenFuerAbrechnung(jahr, monat) {
    const [vj, vm] = vormonatVon(jahr, monat);
    const p = monatsSchluessel(vj, vm);
    const s = { vormonat: p, bezahlt: 0, l301: 0, l302: 0, l309: 0, l310: 0, l311: 0, l320: 0, l322: 0, l325: 0, l325voll: 0, l380: 0, ist: 0, urlaub: 0, istAnw: 0, sollStd: 0 };
    const tage = new Date(vj, vm, 0).getDate();
    for (let d = 1; d <= tage; d++) {
      const datum = `${p}-${String(d).padStart(2, '0')}`;
      const t = zustand.daten.tage[datum];
      const sollTag = sollStundenFuer(datum);
      if (Stunden.wochentag(datum) < 6 && !(t && t.abw === 'FT')) s.sollStd += sollTag;
      if (!t) continue;
      if (t.abw === 'UR') { s.urlaub++; s.istAnw += sollTag; }
      if (!(t.an1 || t.ist)) continue;
      let w;
      if (tagIstHistorie(datum)) {
        const la = t.lohnarten || {};
        w = { ist: t.ist || 0, mehrarbeit: t.mehrarbeit || 0, gzKonto: t.gzKonto || 0, l301: la['301'] || 0, l302: la['302'] || 0,
          l309: la['309'] || 0, l310: la['310'] != null ? la['310'] : (la['309_310'] || 0) - (la['309'] || 0), l311: la['311'] || 0,
          l320: la['320'] || 0, l322: la['322'] || 0, l325: la['325'] || 0, l380: la['380'] || 0 };
      } else w = zustand.ergebnisse[datum];
      if (!w) continue;
      s.ist += w.ist || 0; s.istAnw += w.ist || 0;
      s.bezahlt += (w.mehrarbeit || 0) - (w.gzKonto || 0);
      for (const k of ['l301', 'l302', 'l309', 'l310', 'l311', 'l320', 'l322', 'l325', 'l380']) s[k] += w[k] || 0;
      if (/-(12-25|12-26|05-01)$/.test(datum)) s.l325voll += w.l325 || 0;
    }
    for (const k in s) if (typeof s[k] === 'number') s[k] = Math.round(s[k] * 10000) / 10000;
    return s;
  }
  // Eingaben je Monat (Rufbereitschaft, Erfolgswert, Einmalzahlungen …) mit Vorschlägen
  function monatseingaben(jahr, monat) {
    const key = monatsSchluessel(jahr, monat);
    const gespeichert = (zustand.daten.monatseingaben || {})[key] || {};
    const v = vorgabe(jahr, monat);
    const ein = Object.assign({ rufbereitschaft: 0, nettoBezug: 0 }, gespeichert);
    if (ein.erfolgswert == null) {   // Vorschlag: Erfolgswert des Vormonats
      const [vj, vm] = vormonatVon(jahr, monat);
      const vorher = (zustand.daten.monatseingaben || {})[monatsSchluessel(vj, vm)];
      const vorAb = istHistorie(vj, vm) ? abrechnung(vj, vm) : null;
      const z254 = vorAb && vorAb.zeilen.find(z => z.lohnart === '254');
      // aus der Historie: Betrag der Excel-Zeile zurückgerechnet = Betrag × Soll / Ist-Anwesenheit (11/2026: 103,98 → 75 €)
      let ausHistorie = 0;
      if (z254) {
        const tatsaechlich = Number(z254.betrag) || 0;
        const sollVor = stundenFuerAbrechnung(vj, vm).sollStd;
        ausHistorie = (z254.zeit > 0 && sollVor > 0) ? Math.round(tatsaechlich * sollVor / z254.zeit * 100) / 100 : (z254.faktor || 0);
      }
      ein.erfolgswert = (vorher && vorher.erfolgswert != null) ? vorher.erfolgswert : ausHistorie;
      ein.erfolgswertVorschlag = true;
    }
    if (!ein.einmal) {   // Vorschlag: Urlaubsgeld im Juni, Weihnachtsgeld im November (je % vom Monatsgehalt)
      ein.einmal = [];
      const g = Number(v.monatsgehalt) || 0;
      const ug = v.urlaubsgeldProzent != null ? v.urlaubsgeldProzent : 50, wg = v.weihnachtsgeldProzent != null ? v.weihnachtsgeldProzent : 50;
      if (monat === 6 && ug) ein.einmal.push({ la: '702', text: 'Urlaubsgeld (JEE)', betrag: Math.round(g * ug) / 100 });
      if (monat === 11 && wg) ein.einmal.push({ la: '703', text: 'Weihnachtsgeld (JEE)', betrag: Math.round(g * wg) / 100 });
      ein.einmalVorschlag = true;
    }
    return ein;
  }
  // Summen der Vormonate eines Jahres (für sonstige Bezüge und anteilige Beitragsbemessungsgrenze)
  function jahresWerte(jahr, bisMonat) {
    const w = { bsl: 0, bse: 0, brr: 0, ber: 0, kvb: 0, kve: 0, quelle: [] };
    let start = 1;
    // jüngster eingelesener Firmenbeleg liefert die Jahreswerte bis dahin
    for (let m = bisMonat - 1; m >= 1; m--) {
      const beleg = (zustand.daten.belege || {})[monatsSchluessel(jahr, m)];
      if (!beleg) continue;
      const jw = la => { const z = beleg.zeilen.find(x => x.la === la && x.jahreswert != null); return z ? Math.abs(z.jahreswert) : 0; };
      w.bsl = jw('BSL'); w.bse = jw('BSE'); w.brr = jw('BRR'); w.ber = jw('BER');
      const v = vorgabe(jahr, m); w.kvb = Math.min(w.bsl, (Number(v.bbgKvPv) || 0) / 12 * m);
      w.quelle.push(`Firmenbeleg ${MONATE[m - 1]}`); start = m + 1; break;
    }
    for (let m = start; m < bisMonat; m++) {
      const absch = abschluss(jahr, m);   // abgeschlossener Monat: festgeschriebene Summen
      if (absch && absch.summen) { const s = absch.summen; w.bsl += s.BSL; w.bse += s.BSE; w.brr += s.BRR; w.ber += s.BER; w.kvb += s.KVB; w.kve += s.KVE; continue; }
      const ab = abrechnung(jahr, m); if (!ab) continue;
      if (ab.summen) { const s = ab.summen; w.bsl += s.BSL; w.bse += s.BSE; w.brr += s.BRR; w.ber += s.BER; w.kvb += s.KVB; w.kve += s.KVE; continue; }
      const v = vorgabe(jahr, m);
      const g = la => { const z = ab.zeilen.find(x => x.lohnart === la); return z ? Math.abs(z.betrag || 0) : 0; };
      const bsl = g('BSL'); w.bsl += bsl; w.bse += g('BSE');
      w.brr += g('BRR') || Math.min(bsl, (Number(v.bbgRvWest) || 0) / 12); w.ber += g('BER');
      w.kvb += Math.min(bsl, (Number(v.bbgKvPv) || 0) / 12);
      if (m === start) w.quelle.push('Excel-Abrechnungen');
    }
    return w;
  }
  // Über N2F eingereichte Auslandszulage: wird von der Firma über die Lohnabrechnung (677) gezahlt, nicht als Erstattung
  const istLohnAuslage = a => a.lohnart === '677' || (a.quelle === 'n2f' && N2F.istAuslandszulage(a));
  // Über N2F eingereichte Verpflegungspauschale: zählt als Reisekosten (Verdienst), nicht als Auslage
  const istReiseAuslage = a => !istLohnAuslage(a) && (a.reisekosten || (a.quelle === 'n2f' && N2F.istVerpflegung(a)));
  // Reisekosten-Posten aus N2F für einen Tag (für das €-Zeichen in der Stempelkarte)
  const reisekostenAmTag = datum => zustand.daten.auslagen.filter(a => a.datum === datum && istReiseAuslage(a));
  // Monat, in dem ein Posten bezahlt wird: beim N2F-Import der Monat, der gerade geöffnet war (Feld „monat“),
  // bei der Excel das Monatsblatt, auf dem er stand, sonst der Belegmonat. Summenzeilen der Excel (ohne Datum) nie.
  const auslageMonat = a => !a.datum ? '' : a.monat || (a.quelle === 'excel' && a.abrechnungsmonat) || a.datum.slice(0, 7);
  function berechneteAbrechnung(jahr, monat) {
    const key = monatsSchluessel(jahr, monat);
    if (abCache.has(key)) return abCache.get(key);
    abCache.set(key, null);   // Schutz gegen Rekursion
    const p = key;
    // Ab 12/2026 kommen Reisekosten (Verpflegungspauschale), Auslandszulage und Auslagen nur noch über N2F –
    // Einsätze aus der Excel werden für die von der App berechneten Monate nicht mehr gezählt.
    const ausl = zustand.daten.auslagen.filter(a => auslageMonat(a) === p);
    const summe = f => ausl.filter(f).reduce((s, a) => s + (a.betrag || 0), 0);
    const ytd = jahresWerte(jahr, monat);
    const erg = Lohnabrechnung.berechne({
      jahr, monat, v: vorgabe(jahr, monat), std: stundenFuerAbrechnung(jahr, monat), ein: monatseingaben(jahr, monat), ytd,
      auslandszulage: summe(istLohnAuslage),
      reisekosten: summe(istReiseAuslage),
      auslagen: summe(a => !istLohnAuslage(a) && !istReiseAuslage(a))
    });
    erg.ytd = ytd; erg.std = stundenFuerAbrechnung(jahr, monat);
    abCache.set(key, erg);
    return erg;
  }
  // für Tests in der Browser-Konsole
  window.AbrechnungsApp = { stundenFuerAbrechnung, vorgabe, monatseingaben, jahresWerte, berechneteAbrechnung,
    svWerteVonTk: j => svWerteVonTk(j) };
  function zeile(ab, lohnarten, re) {
    if (!ab) return null;
    return ab.zeilen.find(z => (z.lohnart && lohnarten.includes(z.lohnart)) || (re && re.test(z.bezeichnung))) || null;
  }
  const betrag = z => (z && z.betrag) || 0;
  // Verdienst neben dem Lohn: Reisekosten Inland (Verpflegung) und Ausland ("Montage Ausland") – zählt zum Gesamtbrutto
  const RE_AUSLOESUNG = /^Auslösung$|^Reisekosten$|Verpflegungsmehraufwand|Montage Ausland/;
  const RE_AUSLANDSZULAGE = /Auslandszulage/;
  // Auslagen: Erstattung vorgestreckter Kosten (Übernachtung, Benzin, Material, N2F) – kein Verdienst
  const RE_AUSLAGEN = /^Auslagen|Übernachtung|Benzin/;

  /**
   * Monatswerte, für alle Jahre gleich definiert:
   *   Lohnbrutto      = Gehalt, Mehrarbeit, Zuschläge usw. (Gesamtbrutto der Abrechnung ohne die unten genannten Posten)
   *   + Reisekosten (Inland + Montage Ausland) + Auslandszulage
   *   = Gesamtbrutto (Verdienst)
   *   Nettolohn       = Auszahlung + Reisekosten/Auslandszulage, soweit nicht schon darin (N2F), ohne Auslagen
   *   Insgesamt erhalten = Nettolohn + Auslagen
   * Über "formelZeilen" der Zeile Gesamtbrutto ist bekannt, welche Posten die Excel im jeweiligen Monat ins Brutto
   * (und damit in die Überweisung) gerechnet hat.
   */
  function kennzahlen(jahr, monat) {
    // abgeschlossener Monat: festgeschriebene Werte
    const absch = abschluss(jahr, monat);
    if (absch && absch.kennzahlen) return Object.assign({}, absch.kennzahlen);
    const ab = abrechnung(jahr, monat);
    const k = { abrechnungsbrutto: 0, bruttolohn: 0, ausloesung: 0, verdienstBrutto: 0, steuerbrutto: 0, lohnsteuer: 0,
      auszahlung: 0, nettolohn: 0, auslagen: 0, auslandszulage: 0, erhalten: 0 };
    if (!ab || !ab.zeilen.length) return k;
    const brg = zeile(ab, ['BRG'], /^Gesamt\s*-\s*Brutto$/);
    const imBrutto = new Set((brg && brg.formelZeilen) || []);
    let nichtLohnImBrutto = 0, auslagenImBrutto = 0, verdienstImBrutto = 0;
    // 08–09/2025 zeigt die Excel Reisekosten und Auslagen zweimal an: als Summenzeile ("Reisekosten", "Auslagen")
    // und aufgeschlüsselt (5xx "Verpflegungsmehraufwand Inland", "Übernachtung Inland" …) – gerechnet wird nur die Summenzeile
    const hatSummeReise = ab.zeilen.some(z => z.bezeichnung === 'Reisekosten');
    const hatSummeAuslagen = ab.zeilen.some(z => z.bezeichnung === 'Auslagen');
    for (const z of ab.zeilen) {
      if (!z.betrag) continue;
      // Auslandszulage: teils über die Lohnabrechnung (dann im Gesamtbrutto), bis 07/2025 auch über N2F (dann nicht darin)
      const art = RE_AUSLANDSZULAGE.test(z.bezeichnung) ? 'auslandszulage' : RE_AUSLOESUNG.test(z.bezeichnung) ? 'ausloesung'
        : RE_AUSLAGEN.test(z.bezeichnung) ? 'auslagen' : null;
      if (!art) continue;
      if (art === 'ausloesung' && hatSummeReise && z.bezeichnung !== 'Reisekosten') continue;
      if (art === 'auslagen' && hatSummeAuslagen && z.bezeichnung !== 'Auslagen') continue;
      k[art] += z.betrag;
      if (imBrutto.has(z.zeile)) { nichtLohnImBrutto += z.betrag; if (art === 'auslagen') auslagenImBrutto += z.betrag; else verdienstImBrutto += z.betrag; }
    }
    // Seit 08/2025 enthält die Excel-Zeile "Reisekosten" auch die Auslandszulage, die bereits eigene Zeile hat -> nicht doppelt zählen
    if (!ab.berechnet && k.auslandszulage && ab.zeilen.some(z => z.bezeichnung === 'Reisekosten' && z.betrag)) {
      k.ausloesung -= Math.min(k.auslandszulage, k.ausloesung);
    }
    k.abrechnungsbrutto = betrag(brg);
    k.bruttolohn = k.abrechnungsbrutto - nichtLohnImBrutto;
    k.verdienstBrutto = k.bruttolohn + k.ausloesung + k.auslandszulage;
    k.steuerbrutto = betrag(zeile(ab, ['BSL'], /^Steuer\s*-\s*Brutto$/));
    // laufende Lohnsteuer + Lohnsteuer auf sonstige Bezüge; Vorzeichen war nicht in allen Jahren gleich
    k.lohnsteuer = Math.abs(betrag(zeile(ab, ['LST'], /^Lohnsteuer$/))) + Math.abs(betrag(zeile(ab, ['LSE'], /^Lohnsteuer aus sonstigen Bezügen$/)));
    k.auszahlung = betrag(zeile(ab, ['AZB'], /^Überweisung$/));
    // Reisekosten/Auslandszulage, die nicht über die Abrechnung kamen (über N2F), gehören trotzdem zum Netto-Verdienst
    k.nettolohn = k.auszahlung - auslagenImBrutto + (k.ausloesung + k.auslandszulage - verdienstImBrutto);
    k.erhalten = k.nettolohn + k.auslagen;
    // Abgleich mit dem Firmenbeleg: übernommene Firmenwerte ersetzen die eigenen Werte
    const ag = (zustand.daten.abgleich || {})[monatsSchluessel(jahr, monat)];
    if (ag) {
      const d = la => (ag[la] && ag[la].aktion === 'uebernommen') ? ag[la].differenz : 0;
      k.abrechnungsbrutto += d('BRG'); k.bruttolohn += d('BRG'); k.verdienstBrutto += d('BRG');
      // korrigierte Auslandszulage (677) gehört in die Spalte Auslandszulage, nicht ins Lohnbrutto
      k.auslandszulage += d('677'); k.bruttolohn -= d('677');
      k.steuerbrutto += d('BSL');
      k.lohnsteuer -= d('LST') + d('LSE');
      k.auszahlung += d('AZB'); k.nettolohn += d('AZB'); k.erhalten += d('AZB');
    }
    // eigene Korrekturen in der Tabelle (Klick auf eine Zeile) – Korrektur = Firmenwert − Wert der Abrechnung
    const kd = la => korrekturDelta(jahr, monat, la);
    const dBrg = kd('BRG') + bruttoAnpassung(jahr, monat);
    k.abrechnungsbrutto += dBrg; k.bruttolohn += dBrg - kd('677'); k.verdienstBrutto += dBrg;
    k.auslandszulage += kd('677');
    k.steuerbrutto += kd('BSL');
    k.lohnsteuer -= kd('LST') + kd('LSE');
    k.auszahlung += kd('AZB'); k.nettolohn += kd('AZB'); k.erhalten += kd('AZB');
    return k;
  }
  const monatsSchluessel = (jahr, monat) => `${jahr}-${String(monat).padStart(2, '0')}`;
  // Jahre, die nur aus eingescannten Verdienstabrechnungen bestehen (2015) – ohne Stempelkarte und Einsätze
  const istScanJahr = jahr => (zustand.daten.jahre[jahr] || {}).quelle === 'scan';
  // Tage eines Scan-Monats (Arbeitsmonat): Urlaub/Krank aus der Abrechnung des Folgemonats (Lohnarten 400/450), Feiertage aus der Liste
  function scanTage(jahr, monat, st) {
    const j = zustand.daten.jahre[jahr] || {};
    st = st || ((j.monate || []).find(m => m.monat === monat) || {}).excelStatistik || {};
    const p = monatsSchluessel(jahr, monat);
    const ft = (j.feiertage || []).filter(f => f.datum.startsWith(p) && Stunden.wochentag(f.datum) < 6).length;
    const ur = st.urlaubTage || 0, kr = st.krankTage || 0;
    return { ur, kr, ft, glz: 0, frei: ur + ft };
  }
  // Tage zählen (statt der Excel-Statistik, die im August einen Bereichsfehler hatte)
  function tageZaehlen(jahr, monat) {
    const p = `${jahr}-${String(monat).padStart(2, '0')}`;
    const r = { ur: 0, kr: 0, ft: 0, glz: 0, frei: 0 };
    for (const [d, t] of Object.entries(zustand.daten.tage)) {
      if (!d.startsWith(p)) continue;
      if (t.abw === 'UR') r.ur++; else if (['Km', 'Y', 'BF'].includes(t.abw)) { if (Stunden.wochentag(d) < 6) r.kr++; } else if (t.abw === 'FT' && Stunden.wochentag(d) < 6) r.ft++;   // Krank- und Feiertage nur Mo–Fr (wie bei den Scan-Jahren)
      // genommene Gleitzeit = Minusstunden (ganze GZ-Tage und kürzere Tage), wie Spalte "Glz" der Excel
      const w = tageswerte(t);
      if (w && w.gleitzeit) r.glz += w.gleitzeit;
    }
    r.glz = Math.abs(r.glz);   // Excel: ABS(SUMME(Glz)) je Monat
    // Freie Tage ohne Krank = Urlaub + Feiertage + Gleitzeitstunden in Tagen (je Monat gerundet, wie in der Excel)
    r.frei = r.ur + r.ft + Math.round(r.glz / sollStundenFuer(`${p}-01`));
    return r;
  }

  // =====================================================================
  // Zeichnen & Navigation
  // =====================================================================
  function zeichnen() {
    document.querySelectorAll('#hauptnav button').forEach(b => b.classList.toggle('aktiv', b.dataset.ansicht === zustand.ansicht));
    if (!zustand.daten) return;
    const ziel = $('#inhalt');
    // Jahr und Gesamt: breite Tabellen – ganze Fensterbreite nutzen, damit kein Scrollbalken nötig ist
    ziel.classList.toggle('breit', zustand.ansicht === 'jahr' || zustand.ansicht === 'gesamt');
    if (zustand.ansicht === 'monat') ziel.innerHTML = ansichtMonat();
    else if (zustand.ansicht === 'jahr') ziel.innerHTML = ansichtJahr();
    else if (zustand.ansicht === 'voreinstellungen') ziel.innerHTML = ansichtVoreinstellungen();
    else ziel.innerHTML = ansichtGesamt();
  }
  // Höhe der Kopfzeile für die feststehende Monatsleiste darunter (CSS-Variable --kopf-h)
  const kopfHoeheSetzen = () => document.documentElement.style.setProperty('--kopf-h', $('.kopf').offsetHeight + 'px');
  kopfHoeheSetzen(); new ResizeObserver(kopfHoeheSetzen).observe($('.kopf'));   // auch nachdem Logo/Schrift geladen sind

  // Tabellen scrollen in sich (Spaltenüberschriften bleiben stehen). Die Höhe wird so verteilt, dass alle Tabellen
  // der Seite ins Fenster passen: kurze Tabellen behalten ihre Höhe, lange werden gleichmäßig gekürzt.
  const TAB_MIN = 140, FENSTER_RAND = 12;
  let tabPlanung = 0;
  function tabellenEinpassen() {
    tabPlanung = 0;
    const inhalt = $('#inhalt');
    for (const t of inhalt.querySelectorAll('.karte table.tab')) {
      if (t.parentElement.classList.contains('tab-scroll')) continue;
      const w = document.createElement('div'); w.className = 'tab-scroll';
      t.parentNode.insertBefore(w, t); w.appendChild(t);
    }
    const ws = [...inhalt.querySelectorAll('.tab-scroll')];
    // messen ohne Scrollbalken der Seite (der nimmt Breite weg und lässt die Kacheln anders umbrechen)
    const html = document.documentElement, ueberlauf = html.style.overflowY;
    html.style.overflowY = 'hidden';
    ws.forEach(w => { w.style.maxHeight = ''; });
    // Unterkante des Inhalts selbst messen (scrollHeight ist nie kleiner als das Fenster und würde unnötig kürzen)
    const zuViel = Math.ceil(inhalt.getBoundingClientRect().bottom + scrollY - html.clientHeight);
    const h = ws.map(w => w.offsetHeight);
    html.style.overflowY = ueberlauf;
    if (!ws.length || zuViel <= 0) return;
    const kuerzung = c => h.reduce((s, x) => s + Math.max(0, x - Math.max(c, TAB_MIN)), 0);
    let lo = TAB_MIN, hi = Math.max(...h), deckel;
    if (kuerzung(lo) <= zuViel) {
      // kleiner Bildschirm – passt nicht alles: Kacheln scrollen unter die graue Leiste, die Tabelle füllt dann das Fenster darunter
      const leiste = inhalt.querySelector('.leiste');
      const oben = (parseFloat(getComputedStyle(html).getPropertyValue('--kopf-h')) || 57) + (leiste ? leiste.offsetHeight : 0);
      const karte = ws[0].closest('.karte'), rahmen = karte ? karte.offsetHeight - ws[0].offsetHeight : 0;
      deckel = Math.max(TAB_MIN, Math.floor(html.clientHeight - oben - rahmen - FENSTER_RAND));
    } else {
      for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (kuerzung(m) > zuViel) lo = m; else hi = m; }
      deckel = Math.floor(Math.max(hi, TAB_MIN));
    }
    ws.forEach((w, i) => { if (h[i] > deckel) w.style.maxHeight = deckel + 'px'; });
  }
  const tabellenPlanen = () => { if (!tabPlanung) tabPlanung = setTimeout(tabellenEinpassen, 0); };
  new MutationObserver(tabellenPlanen).observe($('#inhalt'), { childList: true, subtree: true });
  window.addEventListener('resize', tabellenPlanen);
  $('#hauptnav').addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    zustand.ansicht = b.dataset.ansicht; zeichnen();
  });
  $('#inhalt').addEventListener('click', ev => {
    const b = ev.target.closest('[data-aktion]'); if (!b) return;
    if (b.type !== 'checkbox') ev.preventDefault();
    const a = b.dataset.aktion;
    if (a === 'zurueck' || a === 'vor') {
      const d = a === 'vor' ? 1 : -1;
      if (zustand.ansicht === 'monat') {
        zustand.monat += d;
        if (zustand.monat < 1) { zustand.monat = 12; zustand.jahr--; }
        if (zustand.monat > 12) { zustand.monat = 1; zustand.jahr++; }
      } else zustand.jahr += d;
      if (!zustand.daten.jahre[zustand.jahr] && !(d > 0 && jahrSicherstellen(zustand.jahr))) { zustand.jahr -= d; if (zustand.ansicht === 'monat') zustand.monat = d > 0 ? 12 : 1; }
    }
    if (a === 'heute') {
      const h = new Date();
      if (zustand.daten.jahre[h.getFullYear()] || jahrSicherstellen(h.getFullYear())) { zustand.jahr = h.getFullYear(); zustand.monat = h.getMonth() + 1; }
    }
    if (a === 'reiter') zustand.reiter = b.dataset.reiter;
    if (a === 'alleZeilen') { zustand.alleZeilen = b.checked; }
    if (a === 'monat') { zustand.ansicht = 'monat'; zustand.jahr = Number(b.dataset.jahr); zustand.monat = Number(b.dataset.monat); }
    if (a === 'jahr') { zustand.ansicht = 'jahr'; zustand.jahr = Number(b.dataset.jahr); }
    if (a === 'tag') { tagBearbeiten(b.dataset.datum); return; }
    if (a === 'vorNeu') { vorNeu(); return; }
    if (a === 'zeitraum') { zeitraumOeffnen(zustand.jahr, zustand.monat); return; }
    if (a === 'fsm') { fsmHolen(b); return; }
    if (a === 'scan') { scanOeffnen(b.dataset.datei); return; }
    if (a === 'svAbruf') {
      if (!Speicher.lokal) { alert('Der Abruf von der TK geht nur, wenn die App über „Abrechnung starten“ läuft.'); return; }
      const j = Number($('#vorJahr').value); b.disabled = true; b.textContent = 'Lade von tk.de …';
      svAbruf(j, true).catch(e => alert('Abruf fehlgeschlagen: ' + e.message)).finally(() => { b.disabled = false; b.textContent = 'SV-Werte von der TK laden'; });
      return;
    }
    if (a === 'eingaben') { eingabenFenster(true); return; }
    if (a === 'zeileBearbeiten') { zeileBearbeiten(b.dataset.id); return; }
    if (a === 'abschliessen') { monatAbschliessen(zustand.jahr, zustand.monat); return; }
    if (a === 'bezahlt') {
      const key = monatsSchluessel(zustand.jahr, zustand.monat), art = b.dataset.art;
      const alle = zustand.daten.bezahlt = zustand.daten.bezahlt || {};
      const m = alle[key] = alle[key] || {};
      if (m[art]) delete m[art]; else m[art] = new Date().toISOString();
      if (!Object.keys(m).length) delete alle[key];
      geaendert(); zeichnen(); return;
    }
    if (a === 'abschlussAufheben') { abschlussAufheben(zustand.jahr, zustand.monat); return; }
    if (a === 'vorLoeschen') {
      if (!confirm(`Die Änderung „ab ${monatsText(b.dataset.ab)}“ löschen? Ab dann gelten wieder die Werte der Spalte davor.`)) return;
      const i = staende().findIndex(s => s.ab === b.dataset.ab); if (i > 0) staende().splice(i, 1);
      geaendert(); neuBerechnen(); zeichnen(); return;
    }
    if (a === 'n2f') { $('#n2fInput').click(); return; }
    if (a === 'n2fEinfuegen') { n2fAusZwischenablage(); return; }
    if (a === 'skEinlesen') { $('#skInput').click(); return; }
    if (a === 'skEntfernen') {
      if (!confirm(`Abgleich mit der Stempelkarte für ${MONATE[zustand.monat - 1]} ${zustand.jahr} entfernen? (Die Stunden in der App bleiben unverändert.)`)) return;
      delete zustand.daten.stempelkartenLB[monatsSchluessel(zustand.jahr, zustand.monat)]; geaendert(); zeichnen(); return;
    }
    if (a === 'belegEinlesen') { $('#belegInput').click(); return; }
    if (a === 'belegErfassen') { belegErfassen(); return; }
    if (a === 'uebernehmen') { abgleichSetzen(b.dataset.la, 'uebernommen'); return; }
    if (a === 'offenLassen') { offenLassen(b.dataset.la); return; }
    if (a === 'abgleichZurueck') { abgleichZurueck(b.dataset.la); return; }
    if (a === 'postenErledigt') {
      const p = (zustand.daten.offenePosten || []).find(x => x.id === b.dataset.id);
      if (p) { const n = prompt('Erledigt – optional eine Notiz (z. B. „mit Abrechnung Dezember als Auszahlungskorrektur erhalten“):', ''); if (n === null) return;
        p.erledigt = { am: new Date().toISOString(), notiz: n }; geaendert(); }
      zeichnen(); return;
    }
    zeichnen();
  });

  // Navigationsleiste: Pfeile + Schnellauswahl (Monat/Jahr als Auswahllisten) + "Heute"
  function navLeiste(zusatz, mitReitern) {
    const jahre = Object.keys(zustand.daten.jahre).map(Number).sort((a, b) => b - a);
    const monatWahl = zustand.ansicht === 'monat'
      ? `<select class="wahl" data-wahl="monat" title="Monat wählen">${MONATE.map((m, i) => `<option value="${i + 1}" ${zustand.monat === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select>` : '';
    const jahrWahl = `<select class="wahl" data-wahl="jahr" title="Jahr wählen">${jahre.map(j => `<option value="${j}" ${zustand.jahr === j ? 'selected' : ''}>${j}</option>`).join('')}</select>`;
    const reiter = mitReitern ? `<div class="reiter">${[['stempel', 'Stempelkarte'], ['reise', 'Reisekosten & Auslagen'], ['verdienst', 'Verdienstabrechnung']]
      .map(([k, n]) => `<button data-aktion="reiter" data-reiter="${k}" class="${zustand.reiter === k ? 'aktiv' : ''}">${n}</button>`).join('')}</div>` : '';
    return `<div class="leiste"><button class="knopf" data-aktion="zurueck" title="zurück">◀</button>` +
      `<div class="titelwahl">${zustand.ansicht === 'jahr' ? '<span class="titelwort">Jahr</span>' : ''}${monatWahl}${jahrWahl}${zusatz || ''}</div>` +
      `<button class="knopf" data-aktion="vor" title="vor">▶</button><button class="knopf klein-knopf" data-aktion="heute" title="zum aktuellen Monat">Heute</button>${reiter}</div>`;
  }
  $('#inhalt').addEventListener('change', ev => {
    const s = ev.target.closest('[data-wahl]'); if (!s) return;
    if (s.dataset.wahl === 'monat') zustand.monat = Number(s.value);
    if (s.dataset.wahl === 'jahr') zustand.jahr = Number(s.value);
    zeichnen();
  });

  // ---- Erläuterungen zu den Spalten der Stempelkarte (aus den Kommentaren der Excel übernommen) ----
  const ERKLAERUNGEN = {
    pause: ['Pause', 'Wird aus der Anwesenheit berechnet: über 6 Stunden 30 Minuten, über 9,5 Stunden 45 Minuten (bei genau 9,5 Stunden 30 Minuten). Ein Korrekturwert beim Tag wird dazugerechnet.'],
    soll: ['Sollstunden', 'Die Stunden, die an einem Wochentag gearbeitet werden müssen, wenn nicht Feiertag, Urlaub, Krankheit oder bezahlte Freistellung vorliegen würden.'],
    ist: ['Iststunden', 'Die Stunden, die an einem Arbeitstag gearbeitet wurden, minus der Pausenzeit.'],
    mehrarbeit: ['Mehrarbeit (Überstunden)', 'Arbeitsstunden, die zusätzlich zur Sollarbeitszeit anfallen: Istzeit minus Sollzeit. Am Wochenende sind die Überstunden gleich der Istzeit. Bezahlt werden sie mit der Abrechnung des Folgemonats.'],
    glz: ['Gleitzeit', 'Minusstunden. Gleitzeit liegt vor, wenn weniger als die Sollarbeitszeit gearbeitet wurde oder als Abwesenheitsgrund Gleitzeit (GZ) angegeben wurde. An einem Feiertag kann keine Gleitzeit anfallen.'],
    gzkonto: ['Gleitzeitkonto', 'Plusstunden. Wird mehr als die Sollarbeitszeit gearbeitet, geht maximal die erste Überstunde des Tages auf das Gleitzeitkonto. Gilt nicht am Wochenende und an Feiertagen.'],
    l301: ['301 – Mehrarbeitszuschlag 25 %', 'Die ersten beiden Überstunden pro Tag, solange in dieser Woche weniger als 10 Mehrarbeitsstunden gearbeitet wurden. Samstags für die Zeit von 6 bis 12 Uhr.\n– gilt nicht am Sonntag\n– gilt nicht am Feiertag'],
    l302: ['302 – Mehrarbeitszuschlag 50 %', 'Alle weiteren Überstunden pro Tag und alle Überstunden, wenn in dieser Woche bereits 10 Mehrarbeitsstunden erreicht sind.\n– gilt nicht am Sonntag\n– gilt nicht am Feiertag'],
    l30910: ['309/310 – Nachtarbeit 30 %', '309: Nachtarbeit zwischen 19:00 und 20:00 Uhr (30 % Zuschlag).\n310: Nachtarbeit von 0:00 bis 6:00 Uhr und von 20:00 bis 24:00 Uhr (30 % Zuschlag, davon 25 % steuerfrei).\nFällt die 6-Stunden-Grenze in dieses Zeitfenster, wird die Pause von 30 Minuten dort abgezogen.'],
    l311: ['311 – Nachtmehrarbeit 20 %', 'Überstunden in der Nacht.\n– in der Woche nur für die Zeit von 19:00 bis 24:00 Uhr (morgens werden keine Überstunden angenommen)\n– an Samstagen von 0:00 bis 6:00 und 19:00 bis 24:00 Uhr, da der Samstag voll als Überstunde gilt\n– gilt nicht an Sonntagen'],
    l32x: ['320/322/325 – Sonn- und Feiertagszuschläge', '320: Sonntagszuschlag 50 % (steuerfrei), gilt nicht an Feiertagen.\n322: Feiertagszuschlag 100 % (steuerfrei), nur an arbeitsfreien Tagen, nicht an Ostersonntag, Pfingstsonntag und den Weihnachtstagen.\n325: Feiertagszuschlag 150 % (steuerfrei), an arbeitspflichtigen Wochentagen sowie Ostersonntag, Pfingstsonntag und den Weihnachtstagen.'],
    l380: ['380 – Arbeit 0 bis 4 Uhr', 'Steuerfreiheit zwischen 0:00 und 4:00 Uhr, wenn die Arbeit vor 0:00 Uhr begonnen wurde.\n– gilt nicht am Montag (dort Sonntagszuschlag 320)']
  };
  // Erläuterungen zu den Spalten von Jahr/Gesamt und den Kacheln der Verdienstabrechnung (erscheinen beim Darüberfahren)
  Object.assign(ERKLAERUNGEN, {
    t_urlaub: ['Urlaub', 'Urlaubstage im Monat – Tage mit „UR“ in der Stempelkarte.\nJahre aus dem Scan (2014, 2015): LA 400 „MA-Durchschnitt Urlaub“ aus der Abrechnung des Folgemonats.'],
    t_krank: ['Krank', 'Krankheitstage im Monat – Tage mit „Km“, „Y“ oder „BF“ in der Stempelkarte.\nJahre aus dem Scan (2014, 2015): LA 450 „MA-Durchschnitt Krank“ aus der Abrechnung des Folgemonats.'],
    t_feiertag: ['Feiertage', 'Gesetzliche Feiertage in Berlin, die auf einen Wochentag (Mo–Fr) fallen.'],
    t_ueberstd: ['Überstunden', 'Im Monat gearbeitete Überstunden (Mehrarbeit: Istzeit über der Sollzeit).\nBezahlt werden sie mit der Abrechnung des Folgemonats.'],
    t_bezahlt: ['Überstunden bezahlt', 'Für die Arbeit dieses Monats bezahlte Überstunden – LA 299 „MA-Grundvergütung“ auf der Abrechnung des Folgemonats.'],
    t_gzkonto: ['Gleitzeitkonto', 'Stand des Gleitzeitkontos (Plusstunden) am Monatsende. Höchstgrenze 40 Stunden.'],
    t_glz: ['Genommene Gleitzeitstunden', 'Minusstunden im Jahr: ganze Gleitzeittage („GZ“) und Tage, an denen weniger als die Sollzeit gearbeitet wurde.'],
    t_frei: ['Freie Tage ohne Krank', 'Urlaubstage + Feiertage + genommene Gleitzeitstunden, in Tage umgerechnet (je Monat gerundet).'],
    g_bruttolohn: ['Lohnbrutto', 'Der Lohn ohne Reisekosten und Auslagen:\nGehalt, Mehrarbeit (299), Zuschläge (Mehrarbeit, Nacht, Sonntag, Feiertag), Urlaubs- und Krankheitsdurchschnitt, Bonus, Sonderzahlung, Urlaubs- und Weihnachtsgeld, AG-Anteil Vermögensbildung usw.\n\nGerechnet: Gesamt-Brutto der Abrechnung (699) minus Reisekosten, Auslandszulage und Auslagen, soweit sie darin enthalten sind.'],
    g_ausloesung: ['Reisekosten', 'Reisekosten Inland und Ausland: Auslösung bzw. Verpflegungsmehraufwand (520) und „Montage Ausland“ (502).\nZählen zum Verdienst – auch soweit sie über N2F statt über die Lohnabrechnung erstattet wurden.'],
    g_auslandszulage: ['Auslandszulage', 'Zulage für Auslandseinsätze (332). Zählt zum Verdienst – kam teils über die Lohnabrechnung, bis 07/2025 auch über N2F.'],
    g_verdienstBrutto: ['Gesamtbrutto', 'Der gesamte Verdienst des Monats:\nLohnbrutto + Reisekosten + Auslandszulage\n\nOhne Auslagen – die sind Erstattungen, kein Verdienst. Deshalb kann der Wert vom Gesamt-Brutto (699) auf dem Papier abweichen.'],
    g_lohnsteuer: ['Lohnsteuer', 'Lohnsteuer laut Abrechnung (710) einschließlich der Lohnsteuer auf sonstige Bezüge (z. B. Bonus, Sonderzahlung).\nOhne Solidaritätszuschlag und Sozialversicherung.'],
    g_nettolohn: ['Nettolohn', 'Der ausgezahlte Verdienst:\nÜberweisung (995) ohne die darin enthaltenen Auslagen\n+ Reisekosten und Auslandszulage, die über N2F statt über die Abrechnung bezahlt wurden.'],
    g_auslagen: ['Auslagen', 'Erstattung vorgestreckter Kosten: Übernachtung (503/504), Benzin (505), Benzin und Material (508) und Auslagen über N2F.\nKein Verdienst.'],
    g_erhalten: ['Insgesamt erhalten', 'Alles, was du für den Monat bekommen hast (Lohnabrechnung und N2F):\nNettolohn + Auslagen'],
    g_schnitt: ['Ø Netto/Monat', 'Nettolohn des Jahres geteilt durch die Zahl der Monate mit einer Überweisung.']
  });
  const info = key => ` <button type="button" class="info" data-info="${key}" title="${esc(ERKLAERUNGEN[key][1])}" aria-label="Erläuterung">i</button>`;
  // Überschrift mit Erklärung beim Darüberfahren
  const tip = (key, text) => `<span class="tip" data-tip="${key}">${text}</span>`;
  const infoBox = document.createElement('div'); infoBox.className = 'infobox'; infoBox.hidden = true; document.body.appendChild(infoBox);
  function infoZeigen(el, key) {
    const [titel, text] = ERKLAERUNGEN[key];
    infoBox.dataset.key = key;
    infoBox.innerHTML = `<b>${esc(titel)}</b><div>${esc(text).replace(/\n/g, '<br>')}</div>`;
    infoBox.hidden = false;
    const r = el.getBoundingClientRect();
    const breite = infoBox.offsetWidth;
    infoBox.style.left = Math.max(8, Math.min(r.left + r.width / 2 + window.scrollX - breite / 2, window.innerWidth - breite - 8)) + 'px';
    infoBox.style.top = (r.bottom + window.scrollY + 6) + 'px';
  }
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-info]');
    if (!b) { if (!ev.target.closest('.infobox')) infoBox.hidden = true; return; }
    ev.stopPropagation();
    if (!infoBox.hidden && infoBox.dataset.key === b.dataset.info) { infoBox.hidden = true; return; }
    infoZeigen(b, b.dataset.info);
  }, true);
  document.addEventListener('mouseover', ev => {
    const el = ev.target.closest && ev.target.closest('[data-tip]');
    if (el && ERKLAERUNGEN[el.dataset.tip]) infoZeigen(el, el.dataset.tip);
  });
  document.addEventListener('mouseout', ev => {
    const el = ev.target.closest && ev.target.closest('[data-tip]');
    if (el && !(ev.relatedTarget && el.contains(ev.relatedTarget))) infoBox.hidden = true;
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') infoBox.hidden = true; });

  // ----- Monat -----
  function tageDesMonats(jahr, monat) {
    const praefix = `${jahr}-${String(monat).padStart(2, '0')}`;
    const anzahl = new Date(jahr, monat, 0).getDate();
    const liste = [];
    for (let d = 1; d <= anzahl; d++) {
      const datum = `${praefix}-${String(d).padStart(2, '0')}`;
      liste.push(zustand.daten.tage[datum] || { datum });
    }
    return liste;
  }
  function ansichtMonat() {
    const { jahr, monat } = zustand;
    const absch = abschluss(jahr, monat);
    let html = navLeiste((absch
      ? `<span class="schloss" title="Verdienstabrechnung geprüft und abgeschlossen am ${new Date(absch.datum).toLocaleDateString('de-DE')} – festgeschrieben">🔒 <span class="klein">geprüft</span></span>`
      : istHistorie(jahr, monat) ? '<span class="schloss" title="Historie – abgeschlossen, nicht änderbar">🔒</span>' : '') + pdfKnoepfe(jahr, monat), true);
    if (zustand.reiter === 'stempel') html += monatStempel(jahr, monat);
    else if (zustand.reiter === 'reise') html += monatReise(jahr, monat);
    else html += monatVerdienst(jahr, monat);
    return html;
  }

  // ----- Eingescannte Verdienstabrechnungen (Ordner daten\Verdienstabrechnung, Dateien „JJJJ-MM….pdf“) -----
  // Liste kommt vom lokalen Server; je Monat ein Knopf, der die PDF in einem neuen Fenster öffnet.
  async function pdfListeLaden() {
    if (Speicher.onedrive) {
      if (zustand.pdfs) return;
      try { zustand.pdfs = await OneDrive.pdfListe(); zeichnen(); } catch (e) { /* Scans fehlen dann nur als Knopf */ }
      return;
    }
    if (!Speicher.lokal) return;
    try { const r = await fetch('/verdienstabrechnungen', { cache: 'no-store' }); if (r.ok) { zustand.pdfs = await r.json(); zeichnen(); } }
    catch (e) { /* ältere Server-Version ohne PDF-Liste */ }
  }
  function pdfKnoepfe(jahr, monat) {
    const key = monatsSchluessel(jahr, monat);
    const dateien = (zustand.pdfs || []).filter(n => n.startsWith(key));
    return dateien.map((n, i) => `<a class="knopf pdf-knopf" ${Speicher.onedrive ? `href="#" data-aktion="scan" data-datei="${esc(n)}"` : `href="/daten/Verdienstabrechnung/${encodeURIComponent(n)}" target="_blank" rel="noopener"`} ` +
      `title="Eingescannte Verdienstabrechnung öffnen (${esc(n)})">📄 Abrechnung (PDF)${dateien.length > 1 ? ' ' + (i + 1) : ''}</a>`).join('');
  }

  // Web-Version: Scan aus OneDrive holen und in einem neuen Fenster zeigen (Fenster sofort öffnen, sonst blockiert es der Browser)
  async function scanOeffnen(name) {
    const w = window.open('', '_blank');
    meldung('Scan wird geladen …');
    try {
      const url = URL.createObjectURL(await OneDrive.pdf(name));
      if (w) w.location.href = url; else location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 10 * 60000);
    } catch (e) { if (w) w.close(); if (e.name === 'AnmeldungFehler') anmeldungNoetig(); else alert(e.message); }
  }

  // ----- Resturlaub und Gleitzeitkonto -----
  const GLEITZEIT_GRENZE = 40;   // mehr wird bei Firma ausbezahlt (Auszahlung noch nicht in der App abgebildet)
  function resturlaub(jahr) {
    const u = urlaubFuer(jahr); let genommen = 0;
    for (let m = 1; m <= 12; m++) genommen += istScanJahr(jahr) ? scanTage(jahr, m).ur : tageZaehlen(jahr, m).ur;
    return { anspruch: u.anspruch, uebertrag: u.uebertrag, genommen, rest: u.anspruch + u.uebertrag - genommen };
  }
  function kachelResturlaub(jahr) {
    const r = resturlaub(jahr);
    return `<div class="kachel" title="Anspruch ${fmtZahl(r.anspruch, 0)} + Übertrag ${fmtZahl(r.uebertrag, 1)} − eingetragene Urlaubstage ${r.genommen} (ganzes Jahr ${jahr}, auch geplante)">
      <div class="titel">Resturlaub ${jahr}</div><div class="wert ${r.rest < 0 ? 'neg' : ''}">${fmtZahl(r.rest, r.rest % 1 ? 1 : 0)} Tage</div>
      <div class="unter">${fmtZahl(r.anspruch + r.uebertrag, (r.anspruch + r.uebertrag) % 1 ? 1 : 0)} gesamt − ${r.genommen} eingetragen</div></div>`;
  }
  // Übertrag ins Jahr: aus der Excel (Historie), sonst Stand Ende Vorjahr
  function gleitzeitUebertrag(jahr) {
    const j = zustand.daten.jahre[jahr];
    if (j && j.gleitzeitUebertrag != null) return j.gleitzeitUebertrag;
    return zustand.daten.jahre[jahr - 1] ? gleitzeitStand(jahr - 1, 12) : 0;
  }
  // Stand am Monatsende = Übertrag + Zugänge (GZ-Konto) + Abgänge (genommene Gleitzeit, negativ) bis einschließlich Monat
  function gleitzeitStand(jahr, monat) {
    let s = gleitzeitUebertrag(jahr);
    const bis = monatsSchluessel(jahr, monat);
    for (const [d, t] of Object.entries(zustand.daten.tage)) {
      if (!d.startsWith(jahr + '-') || d.slice(0, 7) > bis) continue;
      const w = (t.an1 || t.abw || t.ist || t.gzKonto || t.gleitzeit) ? tageswerte(t) : null;
      if (w) s += (w.gzKonto || 0) + (w.gleitzeit || 0);
    }
    return Math.round(s * 100) / 100;
  }
  function kachelGleitzeit(jahr, monat) {
    const s = gleitzeitStand(jahr, monat), frei = GLEITZEIT_GRENZE - s;
    const unter = s > GLEITZEIT_GRENZE ? `${fmtZahl(s - GLEITZEIT_GRENZE)} h über der Grenze von ${GLEITZEIT_GRENZE} h – nehmen oder wird ausbezahlt`
      : s < 0 ? 'Konto im Minus' : `noch ${fmtZahl(frei)} h bis zur Grenze von ${GLEITZEIT_GRENZE} h`;
    return `<div class="kachel ${s > GLEITZEIT_GRENZE ? 'warn' : ''}" title="Übertrag ${jahr}: ${fmtZahl(gleitzeitUebertrag(jahr))} h + Zugänge − genommene Gleitzeit bis Ende ${MONATE[monat - 1]}">
      <div class="titel">Gleitzeitkonto Ende ${MONATE[monat - 1]}</div><div class="wert ${vz(s)}">${fmtZahl(s)} h</div>
      <div class="unter">${unter}</div></div>`;
  }

  // ----- Abgleich mit der Stempelkarte der Lohnbuchhaltung (Tisoware-PDF „Monatsübersicht“) -----
  const LB_FELDER = [['pause', 'Pause'], ['soll', 'Soll'], ['ist', 'Ist'], ['mehrarbeit', 'Mehrarbeit'], ['gleitzeit', 'Glz'], ['gzKonto', 'GZ-Konto'],
    ['l301', '301 25%'], ['l302', '302 50%'], ['l309_310', '309/310'], ['l311', '311'], ['l32x', '320/322/325'], ['l380', '380']];
  // Spalten, die die App nicht führt – fällt nur auf, wenn bei der Lohnbuchhaltung etwas drinsteht
  const LB_NUR_DORT = [['l290', '299/290'], ['l308', '308 20%'], ['l306', '306 € 1,75']];
  const lbStempelkarte = (jahr, monat) => (zustand.daten.stempelkartenLB || {})[monatsSchluessel(jahr, monat)] || null;
  const uhr = z => z === '23:59' ? '24:00' : (z || '');
  /** Abweichungen je Tag: { datum: { feld: { app, lb, text } } } */
  function lbAbweichungen(jahr, monat, lb) {
    const erg = {};
    for (const t of tageDesMonats(jahr, monat)) {
      const p = lb.tage[t.datum] || {}, w = (t.an1 || t.abw || t.ist) ? tageswerte(t) : null, d = {};
      const zr = Stunden.zeitraeume(t).filter(z => z.an), an = zr.length ? zr[0].an : '', ab = zr.length ? zr[zr.length - 1].ab : '';
      if (uhr(an) !== uhr(p.an) || uhr(ab) !== uhr(p.ab)) d.zeiten = { text: `Zeiten: App ${an ? `${an}–${ab}` : '–'} · Lohnbuchhaltung ${p.an ? `${p.an}–${p.ab || ''}` : '–'}` };
      if ((t.abw || '').toUpperCase() !== (p.abw || '').toUpperCase() && !(t.abw === 'FT' && !p.abw && !p.soll))
        d.abw = { text: `Abwesenheit: App ${t.abw || '–'} · Lohnbuchhaltung ${p.abw || '–'}` };
      const soll = w ? w.soll : Stunden.soll(t, sollStundenFuer(t.datum));
      for (const [f, name] of LB_FELDER) {
        const a = f === 'soll' ? (soll || 0) : (w ? (w[f] || 0) : 0), b = p[f] || 0;
        // Pause: Rundung „23:59“ statt „24:00“ (0,48 statt 0,50) zählt nicht, solange die Istzeit stimmt
        if (f === 'pause' && Math.abs(a - b) < 0.025) continue;
        if (Math.abs(a - b) > 0.004) d[f] = { app: a, lb: b, text: `${name}: App ${fmtStd(a) || '–'} · Lohnbuchhaltung ${fmtStd(b) || '–'}` };
      }
      for (const [f, name] of LB_NUR_DORT) if (p[f]) d[f] = { lb: p[f], text: `${name}: nur bei der Lohnbuchhaltung ${fmtStd(p[f])} (führt die App nicht)` };
      if (Object.keys(d).length) erg[t.datum] = d;
    }
    return erg;
  }
  function lbKarte(jahr, monat, lb, abw, S) {
    if (!lb) return `<div class="leiste2"><button class="knopf" data-aktion="skEinlesen">📄 Stempelkarte der Lohnbuchhaltung prüfen …</button>` +
      `<span class="hinweis">PDF auswählen oder einfach ins Fenster ziehen – Abweichungen werden rot markiert.</span></div>`;
    const tage = Object.keys(abw), anz = tage.reduce((s, d) => s + Object.keys(abw[d]).length, 0);
    const s = lb.summen || {};
    const vortrag = gleitzeitStand(jahr, monat - 1), stand = gleitzeitStand(jahr, monat);
    const zeilen = [['Sollzeit', S.soll, s.sollzeit], ['Istzeit', S.ist, s.istzeit], ['Saldo', S.ist - S.soll, s.saldo],
      ['Überstunden bezahlt', S.mehrarbeit - S.gzKonto, s.ueberstundenBezahlt], ['GZ-Konto (Zugang)', S.gzKonto, s.gzKonto], ['Gleitzeit genommen', -S.gleitzeit, s.gleitzeitGenommen],
      ['301 25%', S.l301, s.l301], ['302 50%', S.l302, s.l302], ['309/310', S.l309_310, s.l309_310], ['311', S.l311, s.l311], ['320/322/325', S.l32x, s.l32x], ['380', S.l380, s.l380],
      ['Gleitzeitkonto Vormonat', vortrag, s.gleitzeitVortrag], ['Gleitzeitkonto Monatsende', stand, s.gleitzeitSaldo]]
      .filter(([, a, b]) => b != null || Math.abs(a || 0) > 0.004);
    const summenFalsch = [];
    const summenHtml = zeilen.map(([n, a, b]) => {
      const falsch = Math.abs((a || 0) - (b || 0)) > 0.004; if (falsch) summenFalsch.push(`<li><b>Summe ${esc(n)}</b> App ${fmtZahl(a || 0)} · Lohnbuchhaltung ${fmtZahl(b || 0)}</li>`);
      return `<tr class="${falsch ? 'lb-zeile' : ''}"><td class="l">${n}</td><td>${fmtZahl(a || 0)}</td><td>${fmtZahl(b || 0)}</td><td class="l">${falsch ? `<b class="neg">Differenz ${fmtZahl((a || 0) - (b || 0))}</b>` : '✓'}</td></tr>`;
    }).join('');
    const summenAbw = summenFalsch.length;
    const liste = tage.map(d => `<li><b>${WT[Stunden.wochentag(d)]} ${fmtDatum(d)}</b> ${Object.values(abw[d]).map(x => esc(x.text)).join(' · ')}</li>`).join('') + summenFalsch.join('');
    const ok = !anz && !summenAbw;
    return `<div class="karte lb-karte ${ok ? 'lb-ok' : 'lb-fehler'}"><div class="kartenkopf"><h2>${ok ? '✓' : '⚠'} Abgleich mit der Stempelkarte der Lohnbuchhaltung</h2>` +
      `<span><button class="knopf klein-knopf" data-aktion="skEinlesen" title="Neueres PDF einlesen (ersetzt diesen Abgleich)">neu einlesen …</button> ` +
      `<button class="knopf klein-knopf" data-aktion="skEntfernen" title="Abgleich für diesen Monat entfernen">entfernen</button></span></div>` +
      `<div class="hinweis">PDF ${lb.druckdatum ? `vom ${fmtDatum(lb.druckdatum)}${lb.druckdatum.slice(0, 4)}` : ''}${lb.datei ? ` (${esc(lb.datei)})` : ''}, eingelesen am ${new Date(lb.eingelesen).toLocaleDateString('de-DE')}. ` +
      (ok ? 'Alle Tage und Summen stimmen mit der App überein.' : `<b>${anz} Abweichung${anz === 1 ? '' : 'en'} an ${tage.length} Tag${tage.length === 1 ? '' : 'en'}</b>${summenAbw ? `, ${summenAbw} bei den Summen` : ''} – in der Tabelle rot markiert (Maus drauf zeigt den Wert der Lohnbuchhaltung).`) + `</div>` +
      (liste ? `<ul class="lb-liste">${liste}</ul>` : '') +
      `<details><summary>alle Summen vergleichen</summary><table class="lb-summen"><thead><tr><th class="l"></th><th>App</th><th>Lohnbuchhaltung</th><th></th></tr></thead><tbody>${summenHtml}</tbody></table></details></div>`;
  }
  async function stempelkarteEinlesen(datei) {
    try {
      const e = await StempelkartePdf.lesen(datei);
      if (!zustand.daten.jahre[e.jahr]) throw new Error(`Für ${e.jahr} gibt es keine Daten in der App.`);
      const key = monatsSchluessel(e.jahr, e.monat);
      zustand.daten.stempelkartenLB = zustand.daten.stempelkartenLB || {};
      zustand.daten.stempelkartenLB[key] = { eingelesen: new Date().toISOString(), druckdatum: e.druckdatum, datei: datei.name || null, tage: e.tage, summen: e.summen };
      // gleich den passenden Monat zeigen
      zustand.ansicht = 'monat'; zustand.jahr = e.jahr; zustand.monat = e.monat; zustand.reiter = 'stempel';
      geaendert(); zeichnen();
      const n = Object.keys(lbAbweichungen(e.jahr, e.monat, zustand.daten.stempelkartenLB[key])).length;
      meldung(`Stempelkarte ${MONATE[e.monat - 1]} ${e.jahr} eingelesen: ${n ? `Abweichungen an ${n} Tag${n === 1 ? '' : 'en'}` : 'alles stimmt'}.`, n ? '' : 'gut');
    } catch (err) { alert('Stempelkarte: ' + err.message); }
  }
  $('#skInput').addEventListener('change', ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) stempelkarteEinlesen(f); });
  // PDF ins Fenster ziehen: Stempelkarte der Lohnbuchhaltung wird erkannt und abgeglichen
  window.addEventListener('dragover', ev => { if ([...ev.dataTransfer.items].some(i => i.kind === 'file')) ev.preventDefault(); });
  window.addEventListener('drop', async ev => {
    const f = [...ev.dataTransfer.files].find(x => /\.pdf$/i.test(x.name)); if (!f) return;
    ev.preventDefault();
    if (!zustand.daten) return;
    if (await StempelkartePdf.istStempelkarte(f)) stempelkarteEinlesen(f);
    else alert('Das PDF ist keine Stempelkarte der Lohnbuchhaltung (Tisoware „Monatsübersicht“). N2F-Abrechnungen bitte über „Reisekosten & Auslagen“ → „N2F-PDF einlesen …“.');
  });

  function monatStempel(jahr, monat) {
    if (istScanJahr(jahr)) {
      const t = scanTage(jahr, monat), st = (zustand.daten.jahre[jahr].monate.find(m => m.monat === monat) || {}).excelStatistik || {};
      const folge = monat === 12 ? `Januar ${jahr + 1}` : `${MONATE[monat]} ${jahr}`;
      return `<div class="kacheln">
        <div class="kachel"><div class="titel">Überstunden bezahlt</div><div class="wert">${fmtZahl(st.bezahlteUeberstunden || 0)} h</div><div class="unter">laut Abrechnung ${folge} (LA 299)</div></div>
        <div class="kachel"><div class="titel">Urlaub · Krank · Feiertag</div><div class="wert">${t.ur} · ${t.kr} · ${t.ft}</div><div class="unter">Urlaub/Krank laut Abrechnung ${folge}</div></div>
        ${kachelResturlaub(jahr)}</div>
        <div class="karte"><div class="hinweis">🔒 Für ${jahr} gibt es keine Stempelkarte – nur die eingescannten Verdienstabrechnungen. ` +
        `Überstunden, Urlaub und Krankheit dieses Monats wurden mit der Abrechnung des Folgemonats (${folge}) abgerechnet und stehen deshalb hier beim Arbeitsmonat.</div></div>`;
    }
    const tage = tageDesMonats(jahr, monat);
    const hist = istHistorie(jahr, monat);
    const S = { soll: 0, ist: 0, mehrarbeit: 0, gleitzeit: 0, gzKonto: 0, l301: 0, l302: 0, l309_310: 0, l311: 0, l32x: 0, l380: 0, ur: 0, km: 0, ft: 0 };
    const lb = lbStempelkarte(jahr, monat), lbAbw = lb ? lbAbweichungen(jahr, monat, lb) : {};
    let zeilen = '';
    for (const t of tage) {
      const wt = Stunden.wochentag(t.datum);
      const w = (t.an1 || t.abw || t.ist) ? tageswerte(t) : null;
      const soll = w ? w.soll : Stunden.soll(t, sollStundenFuer(t.datum));
      if (w) for (const k of ['ist', 'mehrarbeit', 'gleitzeit', 'gzKonto', 'l301', 'l302', 'l309_310', 'l311', 'l32x', 'l380']) S[k] += w[k] || 0;
      if (t.datum <= heuteIso()) S.soll += soll || 0; // Soll nur bis heute, damit der Saldo stimmt
      if (t.abw === 'UR') S.ur++; if (['Km', 'Y'].includes(t.abw) && wt < 6) S.km++; if (t.abw === 'FT' && wt < 6) S.ft++;   // Krank- und Feiertage nur Mo–Fr (wie bei den Scan-Jahren)
      const klasse = [t.abw === 'FT' ? 'ft' : (t.abw === 'UR' ? 'ur' : (wt > 5 ? 'we' : '')), hist ? '' : 'klickbar', t.datum === heuteIso() ? 'heute' : ''].join(' ');
      const zeiten = Stunden.zeitraeume(t).filter(z => z.an).map(z => `${z.an}–${z.ab || ''}`).join(', ');
      // €: Reisekosten für diesen Tag sind im Programm – ab 12/2026 nur aus N2F, davor aus der Excel
      const rk = reisekostenAmTag(t.datum);
      const einsatz = rk.length ? ` <span class="badge" title="Reisekosten aus N2F: ${esc(rk.map(a => `${fmtEur(a.betrag) || '0,00 €'}${a.satz ? ` (${a.satz})` : ''}`).join(', '))}">€</span>`
        : (hist && t.ausloesungFirma) ? ` <span class="badge" title="Reisekosten (aus der Excel)">€</span>` : '';
      // Abweichung zur Stempelkarte der Lohnbuchhaltung: Zelle rot, Maus drauf zeigt beide Werte
      const ta = lbAbw[t.datum] || {};
      const zelle = (f, inhalt, kl = '') => ta[f] ? `<td class="${kl} lb-abw" title="${esc(ta[f].text)}">${inhalt || '–'}</td>` : `<td class="${kl}">${inhalt}</td>`;
      const nurDort = LB_NUR_DORT.filter(([f]) => ta[f]).map(([f]) => ta[f].text);
      zeilen += `<tr class="${klasse}${Object.keys(ta).length ? ' lb-tag' : ''}" ${hist ? '' : `data-aktion="tag" data-datum="${t.datum}"`}><td class="l">${tagHtml(t.datum)}</td>${zelle('zeiten', zeiten + einsatz, 'l')}${zelle('abw', esc(t.abw || ''), 'l abw')}` +
        (w ? `${zelle('pause', fmtStd(w.pause))}${zelle('soll', fmtStd(soll))}${zelle('ist', fmtStd(w.ist))}${zelle('mehrarbeit', fmtStd(w.mehrarbeit))}${zelle('gleitzeit', fmtStd(w.gleitzeit), vz(w.gleitzeit))}${zelle('gzKonto', fmtStd(w.gzKonto))}` +
          `${zelle('l301', fmtStd(w.l301))}${zelle('l302', fmtStd(w.l302))}${zelle('l309_310', fmtStd(w.l309_310))}${zelle('l311', fmtStd(w.l311))}${zelle('l32x', fmtStd(w.l32x))}${zelle('l380', fmtStd(w.l380))}`
          : `${zelle('pause', '')}${zelle('soll', fmtStd(soll))}${['ist', 'mehrarbeit', 'gleitzeit', 'gzKonto', 'l301', 'l302', 'l309_310', 'l311', 'l32x', 'l380'].map(f => zelle(f, '')).join('')}`) +
        `<td class="l notiz">${esc(t.notiz || '')}${nurDort.length ? ` <span class="lb-hinweis" title="${esc(nurDort.join('\n'))}">⚠ ${nurDort.length > 1 ? nurDort.length + ' Werte' : 'Wert'} nur bei der Lohnbuchhaltung</span>` : ''}</td></tr>`;
    }
    const saldo = S.ist - S.soll;
    const kacheln = `<div class="kacheln">
      <div class="kachel"><div class="titel">Sollzeit bis heute</div><div class="wert">${fmtZahl(S.soll)} h</div></div>
      <div class="kachel ${fsmMoeglich(jahr, monat) ? 'kachel-mit-knopf' : ''}"><div class="titel">Istzeit</div><div class="wert">${fmtZahl(S.ist)} h</div>
        ${fsmMoeglich(jahr, monat) ? '<button class="kachel-knopf" data-aktion="fsm" title="Arbeitszeiten aus der SAP-Field-Service-App holen (die App wird vorher automatisch synchronisiert)">⟳ Aus Field Service holen …</button>' : ''}</div>
      <div class="kachel"><div class="titel">Saldo</div><div class="wert ${vz(saldo)}">${fmtZahl(saldo)} h</div></div>
      <div class="kachel"><div class="titel">Überstunden bezahlt</div><div class="wert">${fmtZahl(S.mehrarbeit - S.gzKonto)} h</div></div>
      <div class="kachel"><div class="titel">Gleitzeitkonto (Zugang / Abgang)</div><div class="wert">${fmtZahl(S.gzKonto)} / ${fmtZahl(S.gleitzeit)}</div></div>
      <div class="kachel kachel-mit-knopf"><div class="titel">Urlaub · Krank · Feiertag</div><div class="wert">${S.ur} · ${S.km} · ${S.ft}</div>
        <button class="kachel-knopf" data-aktion="zeitraum" title="Urlaub, Gleitzeit, Krank usw. für mehrere Tage auf einmal eintragen">📅 Zeitraum eintragen …</button></div>
      ${kachelResturlaub(jahr)}${kachelGleitzeit(jahr, monat)}
    </div>`;
    const hinweis = hist
      ? '🔒 Historie: Werte unverändert aus der Excel-Datei übernommen und bereits geprüft – sie werden nicht neu berechnet.'
      : '✎ Tag anklicken zum Eintragen. Stunden und Zuschläge berechnet die App selbst (Regeln wie in den Excel-Makros); abgerechnet wird im Folgemonat.';
    return kacheln + lbKarte(jahr, monat, lb, lbAbw, S) + `<div class="karte"><table class="tab"><thead><tr><th class="l">Tag</th><th class="l">Zeiten</th><th class="l">Abw.</th><th>Pause${info('pause')}</th><th>Soll${info('soll')}</th><th>Ist${info('ist')}</th><th>Mehrarb.${info('mehrarbeit')}</th><th>Glz${info('glz')}</th><th>GZ-Konto${info('gzkonto')}</th>` +
      `<th>301 25%${info('l301')}</th><th>302 50%${info('l302')}</th><th>309/310${info('l30910')}</th><th>311${info('l311')}</th><th>320/322/325${info('l32x')}</th><th>380${info('l380')}</th><th class="l">Notiz</th></tr></thead><tbody>${zeilen}` +
      `<tr class="summe"><td class="l" colspan="4">Summe</td><td>${fmtStd(S.soll)}</td><td>${fmtStd(S.ist)}</td><td>${fmtStd(S.mehrarbeit)}</td><td>${fmtStd(S.gleitzeit)}</td><td>${fmtStd(S.gzKonto)}</td>` +
      `<td>${fmtStd(S.l301)}</td><td>${fmtStd(S.l302)}</td><td>${fmtStd(S.l309_310)}</td><td>${fmtStd(S.l311)}</td><td>${fmtStd(S.l32x)}</td><td>${fmtStd(S.l380)}</td><td></td></tr>` +
      `</tbody></table><div class="hinweis">${hinweis}</div></div>`;
  }

  // ----- Zeitraum eintragen (Urlaub, Gleitzeit, Krank … von–bis in einem Schritt) -----
  const ZR_ARTEN = ABWESENHEITEN.filter(([k]) => k && k !== 'FT').concat([['-', '– Eintrag entfernen –']]);
  $('#zrArt').innerHTML = ZR_ARTEN.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
  function zeitraumOeffnen(jahr, monat) {
    const heute = heuteIso(), ersterTag = `${monatsSchluessel(jahr, monat)}-01`;
    let von = heute.slice(0, 7) === ersterTag.slice(0, 7) ? heute : ersterTag;
    if (von < NEUE_LOGIK_AB) von = NEUE_LOGIK_AB;
    $('#zrVon').value = von; $('#zrBis').value = von; $('#zrArt').value = 'UR'; $('#zrNotiz').value = '';
    $('#zrFehler').textContent = '';
    zeitraumVorschau(); $('#zrDialog').showModal(); $('#zrVon').focus();
  }
  // Welche Tage werden wie behandelt?
  function zeitraumPlanen() {
    const von = $('#zrVon').value, bis = $('#zrBis').value, art = $('#zrArt').value;
    const fehler = [];
    if (!von || !bis) fehler.push('Bitte Von- und Bis-Datum angeben.');
    else if (bis < von) fehler.push('Das Bis-Datum liegt vor dem Von-Datum.');
    else if (von < NEUE_LOGIK_AB) fehler.push(`Vor dem ${fmtDatum(NEUE_LOGIK_AB)}${NEUE_LOGIK_AB.slice(0, 4)} ist Historie aus der Excel – dort kann nichts eingetragen werden.`);
    else if ((new Date(bis) - new Date(von)) / 864e5 > 366) fehler.push('Der Zeitraum ist länger als ein Jahr.');
    const plan = { eintragen: [], frei: [], belegt: [], ersetzt: [], schon: [], fehler, art };
    if (fehler.length) return plan;
    const ft = new Set();
    // Feiertage des Jahres aus den Daten (dort stehen auch einmalige wie der 8. Mai 2025), sonst die Berliner Regel-Feiertage
    for (let j = Number(von.slice(0, 4)); j <= Number(bis.slice(0, 4)); j++) {
      const liste = (zustand.daten.jahre[j] && (zustand.daten.jahre[j].feiertage || []).length) ? zustand.daten.jahre[j].feiertage : feiertageBerlin(j);
      for (const f of liste) ft.add(f.datum);
    }
    for (let d = von; d <= bis; d = Stunden.plusTage(d, 1)) {
      const t = zustand.daten.tage[d] || {};
      const feiertag = t.abw === 'FT' || ft.has(d), we = Stunden.wochentag(d) > 5;
      if (art === '-') { if (t.abw && t.abw !== 'FT') plan.eintragen.push(d); continue; }
      if (t.an1) { plan.belegt.push(d); continue; }                  // Tag mit Arbeitszeiten bleibt unverändert
      if (feiertag || we) { plan.frei.push(d); continue; }            // Urlaub, Gleitzeit, Krank usw. nur Mo–Fr
      if (t.abw === art) { plan.schon.push(d); continue; }            // steht schon drin
      if (t.abw && t.abw !== 'FT') plan.ersetzt.push(d);
      plan.eintragen.push(d);
    }
    return plan;
  }
  const datumKurz = d => `${WT[Stunden.wochentag(d)]} ${fmtDatum(d)}`;
  function zeitraumVorschau() {
    const p = zeitraumPlanen(); const art = (ZR_ARTEN.find(([k]) => k === p.art) || [, ''])[1];
    $('#zrFehler').textContent = p.fehler.join(' ');
    if (p.fehler.length) { $('#zrVorschau').innerHTML = ''; $('#btnZrOk').disabled = true; return; }
    let h = p.art === '-' ? `<b>${p.eintragen.length}</b> Einträge werden entfernt.` : `<b>${p.eintragen.length}</b> Tage werden als „${esc(art)}“ eingetragen.`;
    if (p.schon.length) h += `<br>Stehen schon drin: ${p.schon.map(datumKurz).join(', ')}`;
    if (p.frei.length) h += `<br>Übersprungen (Wochenende/Feiertag): ${p.frei.length}`;
    if (p.ersetzt.length) h += `<br>Bisheriger Eintrag wird ersetzt: ${p.ersetzt.map(d => `${datumKurz(d)} (${esc(zustand.daten.tage[d].abw)})`).join(', ')}`;
    if (p.belegt.length) h += `<br>Nicht geändert, weil dort Arbeitszeiten stehen: ${p.belegt.map(datumKurz).join(', ')}`;
    if (p.art === 'UR' && p.eintragen.length) {
      const j = Number(p.eintragen[0].slice(0, 4)), r = resturlaub(j);
      const neuImJahr = p.eintragen.filter(d => d.startsWith(j + '-')).length;
      h += `<br>Resturlaub ${j} danach: ${fmtZahl(r.rest - neuImJahr, (r.rest - neuImJahr) % 1 ? 1 : 0)} Tage`;
    }
    $('#zrVorschau').innerHTML = h; $('#btnZrOk').disabled = !p.eintragen.length;
  }
  function zeitraumEintragen() {
    const p = zeitraumPlanen(); if (p.fehler.length || !p.eintragen.length) return;
    const notiz = $('#zrNotiz').value.trim();
    for (const d of p.eintragen) {
      if (!jahrSicherstellen(Number(d.slice(0, 4)))) { $('#zrFehler').textContent = `Das Jahr ${d.slice(0, 4)} kann noch nicht angelegt werden.`; return; }
    }
    for (const d of p.eintragen) {
      const alt = zustand.daten.tage[d] || { datum: d };
      const neu = Object.assign({}, alt, { datum: d });
      for (const f of BERECHNETE_FELDER) if (f !== 'ausloesungFirma') delete neu[f];
      if (p.art === '-') delete neu.abw; else neu.abw = p.art;
      if (notiz) neu.notiz = notiz;
      const leer = !neu.an1 && !neu.abw && !neu.notiz && !neu.korrekturen && !neu.ausloesungFirma;
      if (leer) delete zustand.daten.tage[d]; else zustand.daten.tage[d] = neu;
    }
    neuBerechnen(); geaendert(); $('#zrDialog').close(); zeichnen();
    meldung(p.art === '-' ? `${p.eintragen.length} Einträge entfernt.` : `${p.eintragen.length} Tage eingetragen.`, 'gut');
  }
  for (const id of ['#zrVon', '#zrBis', '#zrArt']) $(id).addEventListener('change', zeitraumVorschau);
  $('#zrVon').addEventListener('change', () => { if ($('#zrBis').value < $('#zrVon').value) { $('#zrBis').value = $('#zrVon').value; zeitraumVorschau(); } });
  $('#btnZrOk').addEventListener('click', zeitraumEintragen);
  $('#btnZrAbbrechen').addEventListener('click', () => $('#zrDialog').close());
  $('#zrDialog').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.tagName !== 'BUTTON') { ev.preventDefault(); zeitraumEintragen(); } });

  // ----- Arbeitszeiten aus SAP Field Service holen (Knopf in der Stempelkarte) -----
  // Der lokale Server liest die Datenbank der FSM-App nur lesend und liefert je Tag die zusammengefassten Zeitblöcke
  // (auf die Viertelstunde gerundet). Geholt wird erst ab FSM_AB und nur für Monate, die noch nicht abgeschlossen sind.
  // Leere Tage werden vorgeschlagen, abweichende nur angezeigt (Haken selbst setzen) – nichts wird ungefragt überschrieben.
  const FSM_AB = '2026-12-01';
  const fsmMoeglich = (jahr, monat) => Speicher.lokal && !istHistorie(jahr, monat) && !abschluss(jahr, monat) &&
    `${monatsSchluessel(jahr, monat)}-01` >= FSM_AB.slice(0, 8) + '01';
  const FSM_SYNC_MAX_MIN = 60;   // älter als 1 Stunde → vor dem Holen nachfragen
  let fsmPlan = [];
  const zeitenText = t => Stunden.zeitraeume(t).filter(z => z.an && z.ab).map(z => `${z.an}–${z.ab}`).join(', ');
  async function fsmHolen(knopf) {
    let von = FSM_AB > NEUE_LOGIK_AB ? FSM_AB : NEUE_LOGIK_AB;
    const bis = heuteIso();
    // abgeschlossene Monate am Anfang überspringen
    while (von <= bis && abschluss(Number(von.slice(0, 4)), Number(von.slice(5, 7)))) {
      const [j, m] = [Number(von.slice(0, 4)), Number(von.slice(5, 7))];
      von = m === 12 ? `${j + 1}-01-01` : `${j}-${String(m + 1).padStart(2, '0')}-01`;
    }
    if (von > bis) { meldung('Es gibt keinen offenen Zeitraum zum Holen.'); return; }
    const text = knopf.textContent; knopf.disabled = true; knopf.textContent = 'Synchronisiere Field Service …';
    let tage, syncInfo = '', frisch = false;
    try {
      // Zuerst die FSM-App selbst synchronisieren lassen (der Server drückt deren Sync-Knopf)
      const zs = await fetch('/fsm-synchronisieren', { method: 'POST', cache: 'no-store' }).catch(() => null);
      if (zs && zs.ok) {
        const z = await zs.json();
        if (z.ok) {
          const w = new Date(z.letzte);
          syncInfo = `✓ Field-Service-App eben synchronisiert (${w.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr)${z.gestartet ? ', dafür gestartet' : ''}.`;
          frisch = true;
        }
      } else if (zs && zs.status !== 404) meldung('Automatisches Synchronisieren hat nicht geklappt: ' + (await zs.text()).slice(0, 200));
      knopf.textContent = 'Lese Field Service …';
      // Sonst prüfen, wann die FSM-App zuletzt synchronisiert hat (Einträge vom Handy kommen erst danach an)
      const sr = frisch ? null : await fetch('/fsm-sync', { cache: 'no-store' }).catch(() => null);
      if (frisch) { /* schon frisch */ }
      else if (sr && sr.ok) {
        const { letzte, jetzt } = await sr.json();
        const min = letzte ? Math.round((jetzt - letzte) / 60000) : null;
        const wann = letzte ? new Date(letzte) : null;
        const zeit = wann ? `${wann.toLocaleDateString('de-DE')} um ${wann.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : 'unbekannt';
        const vor = min == null ? '' : min < 60 ? `vor ${min} Min.` : min < 48 * 60 ? `vor ${Math.floor(min / 60)} Std. ${min % 60} Min.` : `vor ${Math.floor(min / 1440)} Tagen`;
        syncInfo = `Letzte Synchronisation der Field-Service-App: <b>${zeit}</b>${vor ? ` (${vor})` : ''}.`;
        if (min == null || min > FSM_SYNC_MAX_MIN) {
          const weiter = confirm(`Die Field-Service-App wurde zuletzt am ${zeit} synchronisiert${vor ? ` (${vor})` : ''}.\n\n` +
            'Einträge, die seitdem gemacht wurden (z. B. auf dem Handy), fehlen dann noch.\n' +
            'Am besten jetzt in der Field-Service-App synchronisieren und dann erneut holen.\n\n' +
            'Trotzdem mit dem jetzigen Stand holen?');
          if (!weiter) return;
          syncInfo = `<span class="warn">⚠ ${syncInfo} Nicht frisch synchronisiert.</span>`;
        }
      } else syncInfo = 'Synchronisationsstand konnte nicht geprüft werden (App einmal neu starten).';

      const r = await fetch(`/fsm?von=${von}&bis=${bis}`, { cache: 'no-store' });
      if (!r.ok) throw new Error((await r.text()) || 'Der lokale Server kennt den Field-Service-Abruf noch nicht – bitte die App einmal neu starten.');
      tage = await r.json();
    } catch (e) { alert('Field Service konnte nicht gelesen werden.\n\n' + e.message); return; }
    finally { knopf.disabled = false; knopf.textContent = text; }
    fsmPlan = [];
    let gleich = 0;
    for (const f of (tage || [])) {
      if (abschluss(Number(f.datum.slice(0, 4)), Number(f.datum.slice(5, 7)))) continue;
      const t = zustand.daten.tage[f.datum] || { datum: f.datum };
      const fsm = f.bloecke.map(([an, ab]) => `${an}–${ab}`).join(', '), sk = zeitenText(t);
      if (sk === fsm) { gleich++; continue; }
      const leer = !t.an1 && (!t.abw || t.abw === 'FT');
      fsmPlan.push({ datum: f.datum, bloecke: f.bloecke, fsm, sk, abw: t.abw || '', leer, auftraege: f.auftraege || [] });
    }
    const zeilen = fsmPlan.map((p, i) => `<tr class="${p.leer ? 'neu' : 'warnzeile'}"><td><input type="checkbox" data-fsm="${i}" ${p.leer ? 'checked' : ''}></td>` +
      `<td class="l">${tagHtml(p.datum)}</td><td class="l">${esc(p.sk)}${p.abw ? ` <span class="abw">${esc(p.abw)}</span>` : ''}</td><td class="l"><b>${esc(p.fsm)}</b></td>` +
      `<td class="l klein" title="${esc(p.auftraege.join('\n'))}">${esc(p.auftraege.map(a => a.split(' - ')[0]).join(', '))}</td></tr>`).join('');
    $('#fsmInhalt').innerHTML = (syncInfo ? `<div class="klein" style="margin-bottom:4px">${syncInfo}</div>` : '') + `<div class="klein">Zeitraum ${fmtDatum(von)}${von.slice(0, 4)} bis heute · Zeiten auf die Viertelstunde gerundet, ` +
      `aneinanderhängende Einsätze (auch Fahrtzeit) zu einem Block zusammengefasst. Pause rechnet die App wie immer selbst.</div>` +
      (fsmPlan.length ? `<div class="tabellenbox" style="margin-top:10px"><table class="tab"><thead><tr><th></th><th class="l">Tag</th><th class="l">Stempelkarte jetzt</th>` +
        `<th class="l">Field Service</th><th class="l">Aufträge</th></tr></thead><tbody>${zeilen}</tbody></table></div>` +
        `<div class="klein" style="margin-top:6px">Grün: Tag ist noch leer – wird eingetragen. Gelb: Stempelkarte weicht ab – nur mit Haken wird sie durch die Field-Service-Zeiten ersetzt.</div>`
        : '<p>Nichts Neues – alles stimmt schon mit der Stempelkarte überein.</p>') +
      (gleich ? `<div class="klein" style="margin-top:6px">${gleich} ${gleich === 1 ? 'Tag stimmt' : 'Tage stimmen'} schon überein.</div>` : '');
    $('#fsmFehler').textContent = '';
    $('#btnFsmOk').hidden = !fsmPlan.length;
    $('#fsmDialog').showModal();
  }
  function fsmUebernehmen() {
    const gewaehlt = [...document.querySelectorAll('#fsmInhalt input[data-fsm]:checked')].map(c => fsmPlan[Number(c.dataset.fsm)]);
    if (!gewaehlt.length) { $('#fsmFehler').textContent = 'Kein Tag ausgewählt.'; return; }
    for (const p of gewaehlt) if (!jahrSicherstellen(Number(p.datum.slice(0, 4)))) { $('#fsmFehler').textContent = `Das Jahr ${p.datum.slice(0, 4)} kann noch nicht angelegt werden.`; return; }
    for (const p of gewaehlt) {
      const neu = Object.assign({}, zustand.daten.tage[p.datum] || {}, { datum: p.datum });
      for (const k of Object.keys(neu)) if (/^(an|ab)\d+$/.test(k)) delete neu[k];
      for (const f of BERECHNETE_FELDER) if (f !== 'ausloesungFirma') delete neu[f];
      p.bloecke.forEach(([an, ab], i) => { neu['an' + (i + 1)] = an; neu['ab' + (i + 1)] = ab; });
      zustand.daten.tage[p.datum] = neu;
    }
    neuBerechnen(); geaendert(); $('#fsmDialog').close(); zeichnen();
    meldung(`${gewaehlt.length} ${gewaehlt.length === 1 ? 'Tag' : 'Tage'} aus Field Service übernommen.`, 'gut');
  }
  $('#btnFsmOk').addEventListener('click', fsmUebernehmen);
  $('#btnFsmAbbrechen').addEventListener('click', () => $('#fsmDialog').close());

  // Reisekosten und Auslagen eines Scan-Jahres (2015) – aus den Verdienstabrechnungen, zugeordnet zum Arbeitsmonat:
  // Die Abrechnung eines Monats zahlt Reisekosten, Benzin usw. für den Vormonat.
  const SCAN_REISE = [['520', 'Auslösung', 'reise'], ['502', 'Montage Ausland', 'reise'], ['504', 'Übernachtung', 'ausl'], ['503', 'Übernachtungsrechnung', 'ausl'],
    ['505', 'Benzin', 'ausl'], ['508', 'Benzin und Material', 'ausl']];
  function scanReisePosten(abJahr, abMonat) {
    const ab = abrechnung(abJahr, abMonat); if (!ab) return null;
    return SCAN_REISE.map(([la, text, art]) => { const z = ab.zeilen.find(x => x.lohnart === la); return { la, text, art, betrag: (z && z.betrag) || 0, notiz: (z && z.notiz) || '' }; })
      .filter(p => Math.abs(p.betrag) >= 0.005);
  }
  function monatReiseScan(jahr, monat) {
    const [fj, fm] = monat === 12 ? [jahr + 1, 1] : [jahr, monat + 1];
    // je eine Tabelle: Reisekosten (Auslösung 520, Montage Ausland 502 – Verdienst) und Auslagen (503, 504, 505, 508 – Erstattung)
    const tabelle = (titel, posten, art, leer) => {
      const p = posten.filter(x => x.art === art), summe = p.reduce((s, x) => s + x.betrag, 0);
      return `<div class="karte"><h2>${titel}</h2><table class="tab"><thead><tr><th class="l">LA</th><th class="l">Art</th><th class="l">Notiz</th><th>Betrag</th></tr></thead><tbody>` +
        (p.length ? p.map(x => `<tr><td class="l">${x.la}</td><td class="l">${esc(x.text)}</td><td class="l klein">${esc(x.notiz)}</td><td>${fmtEur(x.betrag)}</td></tr>`).join('')
          : `<tr><td class="l" colspan="4">${leer}</td></tr>`) +
        `<tr class="summe"><td class="l" colspan="3">Summe</td><td>${fmtEur(summe) || '0,00 €'}</td></tr></tbody></table></div>`;
    };
    const block = (zeitraum, posten, unter) => {
      if (!posten) return `<div class="karte"><h2>${zeitraum}</h2><div class="hinweis">Für ${MONATE[fm - 1]} ${fj} liegt keine Abrechnung vor.</div></div>`;
      return tabelle(`Reisekosten ${zeitraum}`, posten, 'reise', 'Keine Reisekosten.') +
        tabelle(`Auslagen ${zeitraum}`, posten, 'ausl', 'Keine Auslagen.') + `<div class="hinweis">${unter}</div>`;
    };
    let html = block(`für ${MONATE[monat - 1]} ${jahr}`, scanReisePosten(fj, fm),
      `Ausgezahlt mit der Verdienstabrechnung ${MONATE[fm - 1]} ${fj}. Reisekosten (Auslösung, Montage Ausland) zählen zum Verdienst, Auslagen (Übernachtungsrechnung, Übernachtung, Benzin, Benzin und Material) sind Erstattungen. ` +
      'In der Verdienstabrechnung und der Jahresübersicht stehen die Beträge – wie auf dem Papier – beim Auszahlungsmonat.');
    // Januar: die Januar-Abrechnung zahlt den Dezember des Vorjahres – gibt es das Vorjahr nicht, hier zeigen
    if (monat === 1 && !zustand.daten.jahre[jahr - 1]) {
      html += block(`aus Dezember ${jahr - 1} (mit der Abrechnung Januar ${jahr} ausgezahlt)`, scanReisePosten(jahr, 1),
        `Das Jahr ${jahr - 1} ist nicht in der App; diese Beträge stehen in der Verdienstabrechnung Januar ${jahr}.`);
    }
    return html;
  }
  function monatReise(jahr, monat) {
    if (istScanJahr(jahr)) return monatReiseScan(jahr, monat);
    const praefix = `${jahr}-${String(monat).padStart(2, '0')}`;
    // Einsätze aus der Excel nur in der Historie; ab 12/2026 kommen die Reisekosten aus N2F (Verpflegungspauschale)
    const hist = istHistorie(jahr, monat);
    // Feld „monat“: Einsatz gehört zu den Reisekosten eines anderen Monats (z. B. 01./02.11.2026 noch zum Oktober)
    const eins = hist ? zustand.daten.einsaetze.filter(e => e.datum && (e.monat || e.datum.slice(0, 7)) === praefix) : [];
    const alleAusl = zustand.daten.auslagen.filter(a => auslageMonat(a) === praefix).sort((a, b) => a.datum.localeCompare(b.datum));
    const reise = alleAusl.filter(istReiseAuslage), ausl = alleAusl.filter(a => !istReiseAuslage(a));
    // „Bezahlt“-Vermerk je Monat: Reisekosten bzw. Auslagen wurden von der Firma (N2F) überwiesen
    const bez = (zustand.daten.bezahlt || {})[praefix] || {};
    const datumText = iso => new Date(iso).toLocaleDateString('de-DE');
    const bezahltKnopf = art => bez[art]
      ? `<span><span class="bezahlt-marke">✔ bezahlt (bestätigt am ${datumText(bez[art])})</span><button class="knopf klein-knopf" data-aktion="bezahlt" data-art="${art}" title="Vermerk „bezahlt“ wieder entfernen">zurücknehmen</button></span>`
      : `<button class="knopf" data-aktion="bezahlt" data-art="${art}" title="Die Firma hat diesen Betrag überwiesen">✔ als bezahlt markieren</button>`;
    const bezahltText = art => bez[art] ? ' <span class="klein">– bezahlt ✔</span>' : '';
    let html = `<div class="leiste2"><a class="knopf n2f-link" href="https://app.n2f.com/legacy/Reports/List" target="_blank" rel="noopener" title="N2F im Browser öffnen (Meine Abrechnungen)"><img src="https://app.n2f.com/assets/shared/logo/n2fLogo.png" alt="N2F" onerror="this.replaceWith(document.createTextNode('N2F'))"> öffnen</a>` +
      `<button class="knopf primaer" data-aktion="n2fEinfuegen" title="In N2F die Abrechnung öffnen, Strg+A und Strg+C drücken – dann hier klicken (oder Strg+V)">📋 Aus N2F einfügen</button>` +
      `<button class="knopf" data-aktion="n2f">N2F-PDF einlesen …</button><span class="hinweis">In N2F die Abrechnung öffnen, <b>Strg+A</b>, <b>Strg+C</b> – hier <b>Strg+V</b>. Bereits vorhandene Belege werden erkannt.</span></div><div>`;
    let summeE = 0;
    let summeAzE = 0;
    html += `<div class="karte"><div class="kartenkopf"><h2>Einsätze / Reisekosten</h2>${bezahltKnopf('reisekosten')}</div><table class="tab"><thead><tr><th class="l">Datum</th><th class="l" title="Belegnummer aus der N2F-Abrechnung">#</th><th class="l">Einsatzort</th>` +
      `<th class="l" title="Mind. 8 Stunden = eintägig · An/Abreise und Mind. 24 Stunden = mehrtägige Reise">Satz</th><th>Pauschale</th><th>Abzug Frühstück</th><th>Abzug Mittagessen</th><th>Abzug Abendessen</th><th>Reisekosten</th><th>Auslandszul.</th></tr></thead><tbody>`;
    const abzugZelle = v => `<td class="${v ? 'neg' : ''}">${v ? fmtEur(v) : ''}</td>`;
    // Satz der Verpflegungspauschale: zeigt, ob eintägig (Mind. 8 Stunden) oder mehrtägig (An/Abreise, Mind. 24 Stunden)
    const SATZ_EXCEL = { E: 'Mind. 8 Stunden', AnM: 'An/Abreise', AbM: 'An/Abreise', M: 'Mind. 24 Stunden' };
    const satzN2F = a => a.satz || ((String(a.zusatz || '').match(/€\s*\((?!Abzug)([^)]+)\)/) || [])[1] || '').trim();
    const satzZelle = s => `<td class="l satz${/24|An\/Ab/.test(s) ? ' mehrtaegig' : ''}">${esc(s || '')}</td>`;
    for (const e of eins) {
      summeE += e.ausloesungMitAbzug || 0; summeAzE += e.auslandszulageBetrag || 0;
      // # = Belegnummer der N2F-Abrechnung (statt der Art) – Excel-Einsätze haben sie nur, wenn sie aus dem N2F-PDF nachgetragen wurde
      html += `<tr><td class="l">${fmtDatum(e.datum)}</td><td class="l" ${e.n2fBericht ? `title="N2F ${esc(e.n2fBericht)}"` : ''}>${e.n2fNr ? '#' + esc(e.n2fNr) : ''}</td><td class="l">${esc(e.einsatzort || '')}</td>${satzZelle(SATZ_EXCEL[e.kuerzel] || e.kuerzel || '')}` +
        `<td>${fmtEur(e.ausloesungOhneAbzug)}</td>${abzugZelle(e.abzugFruehstueck)}${abzugZelle(e.abzugMittag)}${abzugZelle(e.abzugAbend)}` +
        `<td>${fmtEur(e.ausloesungMitAbzug)}</td><td>${fmtEur(e.auslandszulageBetrag)}</td></tr>`;
    }
    // N2F-Verpflegungspauschale: Pauschale und Abzüge stehen im Zusatztext des Belegs
    for (const a of reise) {
      summeE += a.betrag || 0;
      const d = N2F.verpflegungsDetails(a.zusatz);
      html += `<tr><td class="l">${fmtDatum(a.datum)}</td><td class="l" title="N2F ${esc(a.n2fBericht || '')}">#${esc(a.n2fNr || '')}</td>` +
        `<td class="l">${esc(N2F.stadt(a.ort || a.art))}</td>${satzZelle(satzN2F(a))}<td>${d.pauschale != null ? fmtEur(d.pauschale) : ''}</td>` +
        `${abzugZelle(d.fruehstueck)}${abzugZelle(d.mittag)}${abzugZelle(d.abend)}<td>${fmtEur(a.betrag) || '0,00 €'}</td><td></td></tr>`;
    }
    if (!eins.length && !reise.length) html += '<tr><td class="l" colspan="10">Keine Reisekosten in diesem Monat.</td></tr>';
    html += `<tr class="summe${bez.reisekosten ? ' bezahlt' : ''}"><td class="l" colspan="8">Summe${bezahltText('reisekosten')}</td><td>${fmtEur(summeE) || '0,00 €'}</td><td>${fmtEur(summeAzE)}</td></tr></tbody></table>` +
      `<div class="hinweis">${hist ? 'Einsätze aus der Excel' + (reise.length ? ' und Verpflegungspauschalen aus N2F' : '') + '.'
        : 'Reisekosten kommen über den N2F-Import („N2F-PDF einlesen …“): Verpflegungspauschale eintägig und mehrtägig, je Tag ein Posten.'}</div></div>`;
    let summeA = 0;
    html += `<div class="karte"><div class="kartenkopf"><h2>Auslagen</h2>${bezahltKnopf('auslagen')}</div><table class="tab"><thead><tr><th class="l">Datum</th><th class="l">Art</th><th class="l">Kostenstelle / Auftrag</th><th class="l">Quelle</th><th>Betrag</th></tr></thead><tbody>`;
    let summeAZ = 0;
    for (const a of ausl) {
      const lohn = istLohnAuslage(a);
      if (lohn) summeAZ += a.betrag || 0; else summeA += a.betrag || 0;
      const q = a.quelle === 'n2f' ? `N2F ${esc(a.n2fBericht)} #${a.n2fNr}` : 'Excel';
      html += `<tr class="${lohn ? 'grau' : ''}" ${lohn ? 'title="Über N2F eingereicht, von der Firma aber über die Lohnabrechnung gezahlt (Lohnart 677) – nicht in der Erstattung"' : ''}>` +
        `<td class="l">${fmtDatum(a.datum)}</td><td class="l">${esc(a.art || '')}${a.kategorie && a.kategorie !== a.art ? ` <span class="klein">(${esc(a.kategorie)})</span>` : ''}${lohn ? ' <span class="badge">→ Lohn 677</span>' : ''}</td>` +
        `<td class="l">${esc([a.kostenstelle, a.auftrag || a.aufwandskonto].filter(Boolean).join(' / '))}</td><td class="l klein">${q}</td><td>${fmtEur(a.betrag)}</td></tr>`;
    }
    if (!ausl.length) html += '<tr><td class="l" colspan="5">Keine Auslagen in diesem Monat.</td></tr>';
    html += `<tr class="summe${bez.auslagen ? ' bezahlt' : ''}"><td class="l" colspan="4">Summe Erstattung${bezahltText('auslagen')}</td><td>${fmtEur(summeA) || '0,00 €'}</td></tr></tbody></table>` +
      (summeAZ ? `<div class="hinweis">Auslandszulage ${fmtEur(summeAZ)} aus N2F wird nicht erstattet, sondern mit der Lohnabrechnung ${MONATE[monat - 1]} gezahlt (Lohnart 677).</div>` : '') +
      `</div></div>`;
    if (jahr < 2026) html += '<div class="hinweis">Reisekosten vor 2026 liegen im alten Excel-Format im Archiv der Datendatei; die Beträge stehen in der Verdienstabrechnung.</div>';
    return html;
  }

  // ----- Monat abschließen: geprüfte Abrechnung festschreiben -----
  // Gespeichert werden die Kennzahlen (Kacheln, Jahr/Gesamt) und die Tabellen so, wie sie beim Abschluss angezeigt wurden.
  // Danach ändern weder neue Rechenregeln noch Eingaben etwas an diesem Monat – bis der Abschluss aufgehoben wird.
  const abschluss = (jahr, monat) => (zustand.daten.abschluesse || {})[monatsSchluessel(jahr, monat)] || null;
  const kachelnHtml = k => `<div class="kacheln">
      <div class="kachel"><div class="titel">${tip('g_verdienstBrutto', 'Gesamtbrutto (inkl. Reisekosten/Auslandszulage)')}</div><div class="wert">${fmtEur(k.verdienstBrutto)}</div></div>
      <div class="kachel"><div class="titel">${tip('g_nettolohn', 'Nettolohn (inkl. Reisekosten/Auslandszulage)')}</div><div class="wert">${fmtEur(k.nettolohn)}</div></div>
      <div class="kachel"><div class="titel">${tip('g_ausloesung', 'Reisekosten')}</div><div class="wert">${fmtEur(k.ausloesung) || '0,00 €'}</div>
        ${k.auslandszulage ? `<div class="unter">dazu Auslandszulage ${fmtEur(k.auslandszulage)}</div>` : ''}</div>
      <div class="kachel"><div class="titel">${tip('g_auslagen', 'Auslagen (Erstattung)')}</div><div class="wert">${fmtEur(k.auslagen) || '0,00 €'}</div></div>
      <div class="kachel"><div class="titel">${tip('g_erhalten', 'Insgesamt erhalten')}</div><div class="wert">${fmtEur(k.erhalten)}</div></div></div>`;
  function monatVerdienst(jahr, monat) {
    const absch = abschluss(jahr, monat);
    if (!absch) return monatVerdienstOffen(jahr, monat);
    return kachelnHtml(absch.kennzahlen) +
      `<div class="abgeschlossen-leiste">🔒 <b>Abgeschlossen am ${new Date(absch.datum).toLocaleDateString('de-DE')}</b> – geprüft und festgeschrieben, ` +
      `Auszahlungsbetrag ${fmtEur(absch.kennzahlen.auszahlung)}. Werte und Tabelle ändern sich nicht mehr.` +
      `<span class="abstand"></span><button class="knopf" data-aktion="abschlussAufheben">Abschluss aufheben …</button></div>` +
      absch.html;
  }
  function monatAbschliessen(jahr, monat) {
    const k = kennzahlen(jahr, monat);
    if (!confirm(`${MONATE[monat - 1]} ${jahr} als geprüft abschließen?\n\nAuszahlungsbetrag ${fmtEur(k.auszahlung)}, Gesamtbrutto ${fmtEur(k.abrechnungsbrutto)}.\n` +
      'Danach bleiben alle Werte dieses Monats so, wie sie jetzt sind – auch wenn sich später Rechenregeln oder Eingaben ändern.')) return;
    // Tabellen ohne „Zeilen ohne Wert“ und ohne Knöpfe/Klickflächen festhalten
    const alle = zustand.alleZeilen; zustand.alleZeilen = false;
    const tmp = document.createElement('div'); tmp.innerHTML = monatVerdienstOffen(jahr, monat);
    zustand.alleZeilen = alle;
    tmp.querySelectorAll('button, input, label.schalter, .vor-aktion').forEach(e => e.remove());
    tmp.querySelectorAll('[data-aktion]').forEach(e => { e.removeAttribute('data-aktion'); e.removeAttribute('title'); e.classList.remove('klickbar'); });
    const html = [...tmp.querySelectorAll('.ab-snap')].map(e => e.outerHTML).join('');
    const ab = abrechnung(jahr, monat);
    const alleAbs = zustand.daten.abschluesse = zustand.daten.abschluesse || {};
    alleAbs[monatsSchluessel(jahr, monat)] = { datum: new Date().toISOString(), kennzahlen: k, summen: ab && ab.summen ? ab.summen : null, html };
    geaendert(); neuBerechnen(); zeichnen();
    meldung(`${MONATE[monat - 1]} ${jahr} abgeschlossen.`, 'gut');
  }
  function abschlussAufheben(jahr, monat) {
    if (!confirm(`Abschluss für ${MONATE[monat - 1]} ${jahr} aufheben?\n\nDanach rechnet die App den Monat wieder neu; die Werte können sich ändern.`)) return;
    delete zustand.daten.abschluesse[monatsSchluessel(jahr, monat)];
    geaendert(); neuBerechnen(); zeichnen();
    meldung('Abschluss aufgehoben.', 'gut');
  }

  function monatVerdienstOffen(jahr, monat) {
    const ab = abrechnung(jahr, monat);
    if (!ab || !ab.zeilen.length) return '<div class="karte">Für diesen Monat liegt keine Abrechnung vor.</div>';
    const k = kennzahlen(jahr, monat);
    let html = kachelnHtml(k) + `<div class="leiste2"><button class="knopf" data-aktion="abschliessen" title="Geprüfte Abrechnung festschreiben – danach ändert sich nichts mehr">✔ Geprüft – Monat abschließen …</button></div>`;
    const alle = zustand.alleZeilen;
    const hatWert = n => n != null && Math.abs(n) >= 0.005;
    const schalter = `<label class="schalter"><input type="checkbox" data-aktion="alleZeilen" ${alle ? 'checked' : ''}> auch Zeilen ohne Wert anzeigen</label>`;
    const kopf = `<thead><tr><th class="l">LA</th><th class="l">Text</th><th>Menge</th><th class="l"></th><th>Satz</th><th>Betrag EUR</th><th>Korrektur</th><th class="l">Notiz</th></tr></thead>`;
    // Jede Zeile ist anklickbar: Korrektur und Notiz lassen sich nachträglich ändern (gespeichert in zeilenAenderungen)
    const key = monatsSchluessel(jahr, monat);
    const aenderungen = (zustand.daten.zeilenAenderungen || {})[key] || {};
    zeilenFuerBearbeitung.clear();
    const zeileHtml = (z, la, text, zusatz, klasse, id) => {
      const a = id && aenderungen[id];
      const diff = a && a.betrag != null ? Math.round((a.betrag - (a.betragAlt || 0)) * 100) / 100 : 0;
      const korr = a ? diff : z.korrektur, notiz = a ? a.notiz : z.notiz;
      if (id) zeilenFuerBearbeitung.set(id, { la, text, betrag: z.betrag, korrektur: z.korrektur || 0, notiz: z.notiz || '' });
      return `<tr class="${klasse || ''}${id ? ' klickbar' : ''}" ${id ? `data-aktion="zeileBearbeiten" data-id="${esc(id)}" title="Klicken: Korrektur oder Notiz ändern"` : ''}><td class="l">${esc(la || '')}</td><td class="l">${esc(text)}${zusatz ? ` <span class="klein">${zusatz}</span>` : ''}</td>` +
      `<td>${hatWert(z.zeit) ? fmtZahl(z.zeit) : ''}</td><td class="l">${esc(z.einheit || '')}</td>` +
      `<td>${hatWert(z.faktor) ? fmtZahl(z.faktor) : (hatWert(z.prozent) ? fmtZahl(z.prozent * 100, 0) + ' %' : '')}</td>` +
      (a && diff ? `<td class="${vz(a.betrag)} geaendert-zelle" title="bisher ${fmtZahl(a.betragAlt || 0)}">${fmtZahl(a.betrag)}</td>`
        : `<td class="${vz(z.betrag)}">${hatWert(z.betrag) ? fmtZahl(z.betrag) : (alle ? '0,00' : '')}</td>`) +
      `<td class="${a && diff ? 'geaendert-zelle' : ''}">${fmtEur(korr)}</td><td class="l ${a ? 'geaendert-zelle' : ''}">${esc(notiz || '')}</td></tr>`;
    };
    const fuss = `<div class="hinweis">${istScanJahr(jahr)
      ? '🔒 Historie: Werte aus der eingescannten Verdienstabrechnung abgelesen. Korrekturabrechnungen (z. B. 02.15/2) sind in ihren Abrechnungsmonat eingerechnet – ' +
        'Spalte „Korrektur“ und Notiz zeigen, was dazugekommen ist. Ausgezahlt wurde ihr Netto wie auf dem Papier erst mit einem späteren Monat ' +
        '(990 Übertrag auf lfd. Abrechnung → 991 Übertrag aus Nachberechnung), deshalb stimmt die Überweisung mit der Firmenabrechnung überein. ' +
        'Zuschläge, Reisekosten und Auslagen auf der Abrechnung gehören zur Arbeit im Vormonat.'
      : istHistorie(jahr, monat)
      ? '🔒 Historie: Werte unverändert aus der Excel-Datei (einschließlich deiner Korrekturen).'
      : `Von der App berechnet: Stunden und Zuschläge aus der Stempelkarte ${MONATE[Number(ab.std.vormonat.slice(5, 7)) - 1]}, ` +
        'Lohnsteuer und Soli nach dem amtlichen Programmablaufplan, Sozialversicherung mit den Sätzen aus den Voreinstellungen.'}</div>`;
    // Eingaben (Rufbereitschaft, Erfolgswert, …) liegen in einem eigenen Fenster; Warnungen bleiben sichtbar
    const einKnopf = ab.berechnet ? `<button class="knopf" data-aktion="eingaben" title="Rufbereitschaft, Erfolgswert, Netto-Bezug und Einmalzahlungen für diesen Monat ändern">✎ Eingaben ${MONATE[monat - 1]} …</button>` : '';
    const einWarn = ab.berechnet && ab.hinweise.length ? `<div class="hinweis warn">⚠ ${ab.hinweise.map(esc).join('<br>⚠ ')}</div>` : '';

    // --- Aufbau wie die Verdienstabrechnung der Firma: PAISY bis 07/2025, LOGA ab 08/2025 ---
    const schema = Lohnarten.schemaFuer(jahr, monat);
    html += offenePostenBox(jahr, monat);
    if (schema.name !== 'LOGA' && einKnopf) html += `<div class="leiste2">${einKnopf}</div>`;
    if (schema.name === 'LOGA') {
      const beleg = (zustand.daten.belege || {})[monatsSchluessel(jahr, monat)];
      html += `<div class="leiste2"><button class="knopf primaer" data-aktion="belegEinlesen">Verdienstbeleg einlesen (Scan/Foto) …</button>` +
        `<button class="knopf" data-aktion="belegErfassen">${beleg ? 'Beleg bearbeiten' : 'Beleg von Hand erfassen'}</button>${einKnopf}` +
        `<span class="hinweis">${beleg ? `Firmenbeleg eingelesen am ${new Date(beleg.eingelesen).toLocaleDateString('de-DE')} (${esc(beleg.quelle || '')}).` : 'Lies deine Verdienstabrechnung der Firma ein, um sie Zeile für Zeile zu vergleichen.'}</span></div>`;
      html += einWarn;
      if (beleg) return html + `<div class="ab-snap">${vergleichAnsicht(jahr, monat, ab, beleg, schema)}</div>`;
    } else html += einWarn;
    const brg = ab.zeilen.find(z => ['BRG', '699'].includes(z.lohnart));
    const imBrutto = new Set((brg && brg.formelZeilen) || []);
    // Schlüssel je Katalogeintrag: meist die Lohnart, bei mehrfach belegten Lohnarten (2012: 350, 500) die eigene id
    const kk = kat => kat.id || kat.la;
    const zuKat = new Map(); const ohneKat = [];
    for (const z of ab.zeilen) {
      const kat = Lohnarten.zuordnen(z, schema);
      if (kat) { if (!zuKat.has(kk(kat))) zuKat.set(kk(kat), []); zuKat.get(kk(kat)).push(z); } else ohneKat.push(z);
    }
    // Lohnarten ohne Excel-Zeile (z. B. Weihnachtsgeld): leere Zeile, damit man dort einen Betrag eintragen kann.
    // Sichtbar bei „auch Zeilen ohne Wert anzeigen“ oder sobald ein Betrag/eine Notiz eingetragen ist.
    // Lohnarten, die es nur 2011/2012 gab, bekommen in späteren Jahren keine leere Zeile.
    for (const kat of schema.katalog) {
      if (kat.belegt2012 && Number(jahr) > 2012) continue;
      if (!zuKat.has(kk(kat)) && (alle || aenderungen[`${kk(kat)}#0`])) zuKat.set(kk(kat), [{ lohnart: kat.la, bezeichnung: kat.text, betrag: 0, leer: true }]);
    }
    const sichtbar = (z, kat, id) => alle || hatWert(z.betrag) || (id && aenderungen[id]) || (kat && kat.art === 'info' && hatWert(z.zeit));
    let zeilen = '', bezuegeFertig = false;
    // Excel-Zeilen ohne Gegenstück auf der Firmenabrechnung, die aber im Excel-Gesamtbrutto stecken -> bei den Bezügen zeigen
    const imBruttoOhneKat = ohneKat.filter(z => imBrutto.has(z.zeile));
    for (const kat of schema.katalog) {
      if (!bezuegeFertig && kat.art === 'summe') {
        bezuegeFertig = true;
        for (const z of imBruttoOhneKat) {
          if (entfaellt391(jahr, monat, z)) continue;
          const id = zeilenId(null, z);
          if (!sichtbar(z, null, id)) continue;
          const h = Lohnarten.hinweis(schema, z);
          zeilen += zeileHtml(z, z.lohnart, z.bezeichnung, '⚠ nur in der Excel' + (h ? ` – ${esc(h)}` : ' – nicht auf der Firmenabrechnung, aber im Excel-Gesamtbrutto enthalten'), 'warnzeile', id);
        }
      }
      for (const [i, z] of (zuKat.get(kk(kat)) || []).entries()) {
        const id = zeilenId(kk(kat), z, i);
        if (!sichtbar(z, kat, id)) continue;
        const hinweise = [];
        if (!z.leer) {
          if (z.lohnart && z.lohnart !== kat.la) hinweise.push(`Excel: LA ${esc(z.lohnart)}`);
          const norm = s => String(s || '').replace(/\((JLL|JFL|JEE)\)/g, '').replace(/\s+/g, ' ').trim();
          if (z.bezeichnung && kat.excel && norm(z.bezeichnung) !== norm(kat.text)) hinweise.push(`Excel: „${esc(z.bezeichnung)}“`);
          if (kat.belegt === false) hinweise.push('Text noch nicht durch Firmenabrechnung bestätigt');
        }
        const klasse = ['summe', 'netto', 'auszahlung'].includes(kat.art) ? 'zwischensumme' : '';
        // Menge/Satz nur bei Bezügen und Tageangaben – bei Steuer/SV enthält die Excel dort eigene Rechenwerte
        let anzeigen = (kat.art === 'bezug' || ['SVT', 'STT', '001', '002', '058', '059'].includes(kat.la)) ? z : Object.assign({}, z, { zeit: null, einheit: null, faktor: null, prozent: null });
        // Gesamtbrutto: geänderte Bezugszeilen einrechnen (und 391 ab LOGA herausnehmen)
        if (['BRG', '699'].includes(kat.la) && i === 0 && !z.leer) {
          const anp = bruttoAnpassung(jahr, monat);
          if (anp) {
            anzeigen = Object.assign({}, anzeigen, { betrag: (Number(z.betrag) || 0) + anp, korrektur: (Number(z.korrektur) || 0) + anp });
            hinweise.push(`angepasst um ${fmtZahl(anp)} € (geänderte Zeilen${ab.zeilen.some(x => entfaellt391(jahr, monat, x) && hatWert(x.betrag)) ? ', ohne 391' : ''}; Excel: ${fmtZahl(z.betrag)})`);
          }
        }
        zeilen += zeileHtml(anzeigen, kat.la, kat.text, hinweise.join(' · '), klasse, id);
      }
    }
    html += `<div class="karte ab-snap"><div class="kartenkopf"><h2>Verdienstabrechnung <span class="klein">(Aufbau wie Firmenabrechnung – ${esc(schema.titel)})</span></h2>${schalter}</div><table class="tab">${kopf}<tbody>${zeilen}</tbody></table>${fuss}</div>`;

    // Zusatzzeilen der Excel (nicht auf der Firmenabrechnung) – nur für die Excel-Historie;
    // ab den von der App berechneten Monaten (12/2026) stehen Reisekosten und Auslagen schon oben in den Kacheln
    if (!istHistorie(jahr, monat)) return html;
    const extra =ohneKat.filter(z => !imBrutto.has(z.zeile) && !entfaellt391(jahr, monat, z) && (alle || hatWert(z.betrag) || hatWert(z.zeit)));
    if (extra.length) {
      html += `<div class="karte ab-snap"><h2>Zusätzliche Angaben ${ab.berechnet ? '' : 'aus deiner Excel '}<span class="klein">(stehen nicht auf der Firmenabrechnung)</span></h2><table class="tab">${kopf}<tbody>` +
        extra.map(z => zeileHtml(z, z.lohnart, z.bezeichnung, '', /Gesamtverdienst|Summe/.test(z.bezeichnung) ? 'zwischensumme' : '', zeilenId(null, z))).join('') +
        `</tbody></table><div class="hinweis">${schema.name === 'LOGA' ? 'Reisekosten und Auslagen werden über N2F erstattet und erscheinen deshalb nicht auf der Verdienstabrechnung.' : 'Diese Zeilen hat nur deine Excel geführt.'}</div></div>`;
    }
    return html;
  }

  // ----- Zeilen der Verdienstabrechnung nachträglich bearbeiten (Korrektur, Notiz) -----
  // Kennung einer Zeile: Lohnart der Firmenabrechnung (+ laufende Nr.), sonst Excel-Zeile/Bezeichnung
  const zeilenId = (la, z, i) => la ? `${la}#${i || 0}` : `x:${z.zeile != null ? z.zeile : ''}:${z.bezeichnung || ''}`;
  const zeilenFuerBearbeitung = new Map();
  let zeBearb = null;
  function zeileBearbeiten(id) {
    const info = zeilenFuerBearbeitung.get(id); if (!info) return;
    const key = monatsSchluessel(zustand.jahr, zustand.monat);
    const a = ((zustand.daten.zeilenAenderungen || {})[key] || {})[id];
    zeBearb = { key, id, info };
    $('#zeTitel').textContent = `${info.la ? info.la + ' – ' : ''}${info.text}`;
    $('#zeInfo').innerHTML = `${MONATE[zustand.monat - 1]} ${zustand.jahr} · bisheriger Betrag ${fmtZahl(info.betrag || 0)} €` +
      (info.korrektur || info.notiz ? `<br><span class="klein">aus der Excel: Korrektur ${fmtEur(info.korrektur) || '–'}${info.notiz ? `, Notiz „${esc(info.notiz)}“` : ''}</span>` : '');
    const rd2 = v => Math.round((Number(v) || 0) * 100) / 100;
    $('#zeKorrektur').value = zahlText(rd2(a && a.betrag != null ? a.betrag : info.betrag));
    $('#zeNotiz').value = a ? (a.notiz || '') : info.notiz;
    $('#btnZeZurueck').hidden = !a;
    $('#zeFehler').textContent = '';
    $('#zeDialog').showModal(); $('#zeKorrektur').focus(); $('#zeKorrektur').select();
  }
  function zeileSpeichern() {
    const roh = $('#zeKorrektur').value.trim(), n = roh === '' ? 0 : zahlLesen(roh);   // leeres Feld = Betrag gelöscht (0)
    if (isNaN(n)) { $('#zeFehler').textContent = 'Bitte einen Betrag eingeben (z. B. 1.234,56 oder -1.234,56).'; return; }
    const { key, id, info } = zeBearb;
    const alt = Math.round((Number(info.betrag) || 0) * 100) / 100, neu = Math.round(n * 100) / 100, notiz = $('#zeNotiz').value.trim();
    const alle = zustand.daten.zeilenAenderungen = zustand.daten.zeilenAenderungen || {};
    const m = alle[key] = alle[key] || {};
    if (neu === alt && notiz === (info.notiz || '')) { delete m[id]; if (!Object.keys(m).length) delete alle[key]; }
    else m[id] = { betrag: neu, betragAlt: alt, notiz, la: info.la || null, text: info.text, geaendert: new Date().toISOString() };
    $('#zeDialog').close(); geaendert(); zeichnen();
    meldung('Zeile gespeichert.', 'gut');
  }
  function zeileZuruecksetzen() {
    const { key, id } = zeBearb; const alle = zustand.daten.zeilenAenderungen || {};
    if (alle[key]) { delete alle[key][id]; if (!Object.keys(alle[key]).length) delete alle[key]; }
    $('#zeDialog').close(); geaendert(); zeichnen();
    meldung('Ursprünglicher Wert wiederhergestellt.', 'gut');
  }
  $('#btnZeOk').addEventListener('click', zeileSpeichern);
  $('#btnZeAbbrechen').addEventListener('click', () => $('#zeDialog').close());
  $('#btnZeZurueck').addEventListener('click', zeileZuruecksetzen);
  $('#zeDialog').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { ev.preventDefault(); zeileSpeichern(); } });
  // Geänderte Korrekturen in wichtigen Zeilen wirken auf die Kennzahlen (nur die Änderung gegenüber der Excel)
  function korrekturDelta(jahr, monat, la) {
    const m = (zustand.daten.zeilenAenderungen || {})[monatsSchluessel(jahr, monat)] || {};
    let d = 0;
    for (const [id, a] of Object.entries(m)) if (id.startsWith(la + '#') && a.betrag != null) d += a.betrag - (a.betragAlt || 0);
    return d;
  }

  // LA 391 (stpfl. Teil Nachtarbeit) gibt es ab LOGA (08/2025) nicht mehr – die Excel hat sie noch geführt
  const entfaellt391 = (jahr, monat, z) => z.lohnart === '391' && Lohnarten.schemaFuer(jahr, monat).name === 'LOGA';
  // Anpassung des Gesamtbruttos: geänderte Bezugszeilen fließen ein, 391 fällt ab LOGA heraus
  function bruttoAnpassung(jahr, monat) {
    const ab = abrechnung(jahr, monat); if (!ab || !ab.zeilen) return 0;
    const schema = Lohnarten.schemaFuer(jahr, monat);
    const brg = ab.zeilen.find(z => ['BRG', '699'].includes(z.lohnart));
    const imBrutto = new Set((brg && brg.formelZeilen) || []);
    const m = (zustand.daten.zeilenAenderungen || {})[monatsSchluessel(jahr, monat)] || {};
    let d = 0;
    for (const [id, a] of Object.entries(m)) {
      if (a.betrag == null) continue;
      const bezug = id.startsWith('x:') ? imBrutto.has(Number(id.split(':')[1]))
        : schema.katalog.some(k => (k.id || k.la) === id.split('#')[0] && k.art === 'bezug');
      if (bezug) d += a.betrag - (a.betragAlt || 0);
    }
    for (const z of ab.zeilen) if (entfaellt391(jahr, monat, z) && imBrutto.has(z.zeile)) d -= Number(z.betrag) || 0;
    return Math.round(d * 100) / 100;
  }

  // Eingaben für die berechnete Abrechnung eines Monats
  function eingabenKarte(jahr, monat, ab) {
    const ein = monatseingaben(jahr, monat), s = ab.std;
    const vm = MONATE[Number(s.vormonat.slice(5, 7)) - 1];
    const feld = (name, wert, titel, hilfe) => `<label>${titel}<input class="vor-eingabe" data-ein="${name}" value="${wert ? zahlText(wert) : ''}" placeholder="0">${hilfe ? `<span class="klein">${hilfe}</span>` : ''}</label>`;
    const einmal = (ein.einmal || []).map((x, i) => `<div class="ein-zeile"><select data-ein-einmal="${i}" data-teil="la">` +
      [['702', 'Urlaubsgeld (JEE)'], ['703', 'Weihnachtsgeld (JEE)'], ['650', 'Sonderzahlung'], ['641', 'Bonus']].map(([la, t]) => `<option value="${la}" ${x.la === la ? 'selected' : ''}>${la} ${t}</option>`).join('') +
      `</select><input class="vor-eingabe" data-ein-einmal="${i}" data-teil="betrag" value="${zahlText(x.betrag)}"> € <button class="vor-entf" data-aktion="einmalWeg" data-i="${i}" title="entfernen">✕</button></div>`).join('');
    const stdText = [['bezahlte Überstunden', s.bezahlt], ['301', s.l301], ['302', s.l302], ['309', s.l309], ['310', s.l310], ['311', s.l311], ['320', s.l320], ['322', s.l322], ['325', s.l325]]
      .filter(([, h]) => h).map(([n, h]) => `${n}: ${fmtZahl(h)} h`).join(' · ') || 'keine';
    return `<div class="ein-raster">
      ${feld('rufbereitschaft', ein.rufbereitschaft, 'Pauschale Rufbereitschaft (241) €')}
      ${feld('erfolgswert', ein.erfolgswert, 'Erfolgswert (254) €', ein.erfolgswertVorschlag ? 'Vorschlag aus dem Vormonat' : '')}
      ${feld('nettoBezug', ein.nettoBezug, 'Sonstiger Netto-Bezug (800) €')}
      <div><div class="ein-titel">Einmalzahlungen${ein.einmalVorschlag && ein.einmal.length ? ' <span class="klein">(Vorschlag)</span>' : ''}</div>${einmal}
        <button class="knopf klein-knopf" data-aktion="einmalNeu">+ Einmalzahlung</button></div></div>
      <div class="hinweis">Stunden aus der Stempelkarte ${vm}: ${stdText}. Ist-Anwesenheit für die Erfolgsbeteiligung ${fmtZahl(s.istAnw)} von ${fmtZahl(s.sollStd)} Soll-Stunden.
        Auslandszulage, Reisekosten und Auslagen: aus dem Reiter „Reisekosten &amp; Auslagen“ dieses Monats.
        ${ab.ytd && ab.ytd.quelle.length ? `Jahreswerte der Vormonate aus: ${ab.ytd.quelle.join(', ')}.` : ''}</div>
      <div class="hinweis">Normalerweise kommen diese Werte über den eingelesenen Firmenbeleg – hier nur im Ausnahmefall ändern.
        Änderungen werden sofort gespeichert und neu gerechnet.</div>`;
  }
  // Fenster „Eingaben“ öffnen bzw. nach einer Änderung neu füllen
  function eingabenFenster(oeffnen) {
    const d = $('#einDialog'), ab = abrechnung(zustand.jahr, zustand.monat);
    if (!ab || !ab.berechnet) { if (d.open) d.close(); return; }
    if (!oeffnen && !d.open) return;
    $('#einTitel').textContent = `Eingaben für ${MONATE[zustand.monat - 1]} ${zustand.jahr}`;
    $('#einInhalt').innerHTML = eingabenKarte(zustand.jahr, zustand.monat, ab);
    if (oeffnen) d.showModal();
  }
  $('#btnEinOk').addEventListener('click', () => $('#einDialog').close());
  $('#einDialog').addEventListener('click', ev => {
    const b = ev.target.closest('[data-aktion]'); if (!b) return;
    ev.preventDefault();
    if (b.dataset.aktion === 'einmalNeu') eingabeSpeichern(zustand.jahr, zustand.monat, e => e.einmal.push({ la: '650', text: 'Sonderzahlung', betrag: 0 }));
    if (b.dataset.aktion === 'einmalWeg') eingabeSpeichern(zustand.jahr, zustand.monat, e => e.einmal.splice(Number(b.dataset.i), 1));
  });
  function eingabeSpeichern(jahr, monat, aenderung) {
    const key = monatsSchluessel(jahr, monat);
    zustand.daten.monatseingaben = zustand.daten.monatseingaben || {};
    const akt = monatseingaben(jahr, monat);
    const neu = { rufbereitschaft: akt.rufbereitschaft, erfolgswert: akt.erfolgswert, nettoBezug: akt.nettoBezug, einmal: (akt.einmal || []).map(x => Object.assign({}, x)) };
    aenderung(neu);
    zustand.daten.monatseingaben[key] = neu;
    geaendert(); zeichnen(); eingabenFenster(false);
  }
  const zahlLesen = s => { let r = String(s || '').trim().replace(/\s|€/g, ''); if (r.includes(',')) r = r.replace(/\./g, '').replace(',', '.'); return r === '' ? 0 : Number(r); };
  $('#einDialog').addEventListener('change', ev => {
    const el = ev.target;
    if (el.dataset.ein) {
      const n = zahlLesen(el.value); if (isNaN(n)) { alert('Bitte eine Zahl eingeben.'); return; }
      eingabeSpeichern(zustand.jahr, zustand.monat, e => { e[el.dataset.ein] = n; });
    } else if (el.dataset.einEinmal != null) {
      const i = Number(el.dataset.einEinmal), teil = el.dataset.teil;
      const wert = teil === 'betrag' ? zahlLesen(el.value) : el.value;
      if (teil === 'betrag' && isNaN(wert)) { alert('Bitte eine Zahl eingeben.'); return; }
      eingabeSpeichern(zustand.jahr, zustand.monat, e => {
        e.einmal[i][teil] = wert;
        if (teil === 'la') e.einmal[i].text = { '702': 'Urlaubsgeld (JEE)', '703': 'Weihnachtsgeld (JEE)', '650': 'Sonderzahlung', '641': 'Bonus' }[wert];
      });
    }
  });

  // =====================================================================
  // Abgleich mit dem Verdienstbeleg der Firma
  // =====================================================================
  const fmtBetrag = n => (n == null || isNaN(n)) ? '' : fmtZahl(n);
  function parseDe(s) {
    s = String(s == null ? '' : s).trim().replace(/\s/g, '').replace('€', '');
    if (s === '') return null;
    if (/,/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s); return isNaN(n) ? NaN : n;
  }
  /** Werte der App je Lohnart (Excel-Zeilen auf Lohnarten der Firma abgebildet) */
  function appWerte(ab, schema) {
    const m = new Map();
    for (const z of ab.zeilen) {
      const k = Lohnarten.zuordnen(z, schema); if (!k) continue;
      const e = m.get(k.la) || { betrag: 0, menge: null, einheit: '', satz: null, hat: false };
      if (z.betrag != null) { e.betrag += z.betrag; e.hat = true; }
      if (k.art === 'bezug' && z.zeit != null && e.menge == null) { e.menge = z.zeit; e.einheit = z.einheit; e.satz = z.faktor; }
      m.set(k.la, e);
    }
    return m;
  }
  function vergleichAnsicht(jahr, monat, ab, beleg, schema) {
    const key = monatsSchluessel(jahr, monat);
    const ag = (zustand.daten.abgleich || {})[key] || {};
    const app = appWerte(ab, schema);
    const firma = new Map();
    for (const z of beleg.zeilen) {
      const e = firma.get(z.la) || { betrag: 0, menge: z.menge, einheit: z.einheit, satz: z.satz, hat: false, jahreswert: z.jahreswert };
      if (z.betrag != null) { e.betrag += z.betrag; e.hat = true; }
      firma.set(z.la, e);
    }
    let zeilen = '', anzDiff = 0, anzOffen = 0;
    for (const kat of schema.katalog) {
      const a = app.get(kat.la), f = firma.get(kat.la);
      if (!a && !f) continue;
      const av = a && a.hat ? a.betrag : 0, fv = f && f.hat ? f.betrag : 0;
      if (!zustand.alleZeilen && Math.abs(av) < 0.005 && Math.abs(fv) < 0.005 && !(kat.art === 'info' && f && f.menge)) continue;
      const diff = Math.round((fv - av) * 100) / 100;
      const entscheidung = ag[kat.la];
      let status;
      const nurInfo = kat.art === 'info' && !(a && a.hat);   // Infozeile, die die App/Excel gar nicht führt
      if (Math.abs(diff) < 0.005) status = '<span class="status-ok">✓ gleich</span>';
      else if (nurInfo) status = '<span class="klein">ℹ nur auf der Firmenabrechnung (Info)</span>';
      else if (entscheidung && entscheidung.aktion === 'uebernommen') status = `<span class="status-uebernommen">✓ Firmenwert übernommen</span> <button class="aktion-knopf" data-aktion="abgleichZurueck" data-la="${kat.la}">rückgängig</button>`;
      else if (entscheidung && entscheidung.aktion === 'offen') { anzOffen++; status = `<span class="status-offen">⏳ offen: ${esc(entscheidung.notiz)}</span> <button class="aktion-knopf" data-aktion="abgleichZurueck" data-la="${kat.la}">rückgängig</button>`; }
      else { anzDiff++; status = `<button class="aktion-knopf" data-aktion="uebernehmen" data-la="${kat.la}">Firmenwert übernehmen</button><button class="aktion-knopf" data-aktion="offenLassen" data-la="${kat.la}">Differenz offen lassen …</button>`; }
      const mengeQuelle = (f && f.menge != null) ? f : a;
      const klasse = ['summe', 'netto', 'auszahlung'].includes(kat.art) ? 'zwischensumme' : (Math.abs(diff) >= 0.005 && !entscheidung && !nurInfo ? 'warnzeile' : '');
      zeilen += `<tr class="${klasse}"><td class="l">${esc(kat.la)}</td><td class="l">${esc(kat.text)}</td>` +
        `<td>${mengeQuelle && mengeQuelle.menge != null ? fmtZahl(mengeQuelle.menge) : ''}</td><td class="l">${esc((mengeQuelle && mengeQuelle.einheit) || '')}</td>` +
        `<td>${a && a.hat ? fmtBetrag(av) : ''}</td><td>${f && f.hat ? fmtBetrag(fv) : ''}</td>` +
        `<td class="diff ${Math.abs(diff) >= 0.005 && !nurInfo ? vz(diff) : ''}">${Math.abs(diff) >= 0.005 && !nurInfo ? (diff > 0 ? '+' : '') + fmtZahl(diff) : ''}</td><td class="l">${status}</td></tr>`;
    }
    const kopfzeile = anzDiff ? `<span class="neg"><b>${anzDiff}</b> Differenz${anzDiff > 1 ? 'en' : ''} noch nicht entschieden</span>` : '<span class="pos">✓ alle Zeilen abgeglichen</span>';
    return `<div class="karte"><div class="kartenkopf"><h2>Vergleich mit der Firmenabrechnung <span class="klein">(${esc(schema.titel)})</span></h2>` +
      `<label class="schalter"><input type="checkbox" data-aktion="alleZeilen" ${zustand.alleZeilen ? 'checked' : ''}> auch Zeilen ohne Wert anzeigen</label></div>` +
      `<p>${kopfzeile}${anzOffen ? ` · <span class="status-offen">${anzOffen} offen (Nachzahlung erwartet)</span>` : ''}</p>` +
      `<table class="tab"><thead><tr><th class="l">LA</th><th class="l">Text</th><th>Menge</th><th class="l"></th><th>App / Excel</th><th>Firma</th><th>Differenz</th><th class="l">Abgleich</th></tr></thead><tbody>${zeilen}</tbody></table>` +
      `<div class="hinweis"><b>Firmenwert übernehmen</b>: Der Wert der Firmenabrechnung gilt (z. B. weil die App falsch gerechnet hat). ` +
      `<b>Differenz offen lassen</b>: Die Firma hat sich vermutlich geirrt – die Differenz wird mit deiner Notiz als erwartete Nachzahlung im Folgemonat angezeigt, bis du sie als erledigt markierst.</div></div>`;
  }

  // ----- Offene Posten (erwartete Nachzahlungen) -----
  function offenePostenBox(jahr, monat) {
    const key = monatsSchluessel(jahr, monat);
    const liste = (zustand.daten.offenePosten || []).filter(p => !p.erledigt && (p.monat === key || p.erwartet <= key));
    if (!liste.length) return '';
    const mon = k => `${MONATE[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
    return `<div class="offenbox"><h2>⏳ Offene Differenzen / erwartete Nachzahlungen</h2><table>` +
      liste.map(p => `<tr><td>${mon(p.monat)}</td><td><b>${esc(p.la)}</b> ${esc(p.text)}</td><td class="${vz(p.differenz)}">${p.differenz > 0 ? '+' : ''}${fmtZahl(p.differenz)} €</td>` +
        `<td>${esc(p.notiz)}</td><td>erwartet: ${mon(p.erwartet)}</td><td><button class="aktion-knopf" data-aktion="postenErledigt" data-id="${p.id}">erledigt ✓</button></td></tr>`).join('') +
      `</table><div class="klein">Wenn die Nachzahlung auf einer Abrechnung angekommen ist (meist als „Auszahlungskorrektur“ oder Rückrechnung), markiere den Posten als erledigt.</div></div>`;
  }

  function abgleichSetzen(la, aktion, extra) {
    const key = monatsSchluessel(zustand.jahr, zustand.monat);
    const ab = abrechnung(zustand.jahr, zustand.monat);
    const schema = Lohnarten.schemaFuer(zustand.jahr, zustand.monat);
    const beleg = zustand.daten.belege[key];
    const av = (appWerte(ab, schema).get(la) || { betrag: 0 }).betrag;
    const fv = beleg.zeilen.filter(z => z.la === la && z.betrag != null).reduce((s, z) => s + z.betrag, 0);
    zustand.daten.abgleich = zustand.daten.abgleich || {};
    const ag = zustand.daten.abgleich[key] = zustand.daten.abgleich[key] || {};
    ag[la] = Object.assign({ aktion, app: av, firma: fv, differenz: Math.round((fv - av) * 100) / 100, am: new Date().toISOString() }, extra || {});
    if (aktion === 'offen') {
      zustand.daten.offenePosten = zustand.daten.offenePosten || [];
      const kat = schema.katalog.find(k => k.la === la);
      zustand.daten.offenePosten.push({ id: `${key}-${la}-${Date.now()}`, monat: key, la, text: kat ? kat.text : la,
        differenz: Math.round((av - fv) * 100) / 100, notiz: extra.notiz, erwartet: extra.erwartet, erledigt: null });
    }
    geaendert(); zeichnen();
  }
  function abgleichZurueck(la) {
    const key = monatsSchluessel(zustand.jahr, zustand.monat);
    const ag = (zustand.daten.abgleich || {})[key]; if (!ag) return;
    delete ag[la];
    zustand.daten.offenePosten = (zustand.daten.offenePosten || []).filter(p => !(p.monat === key && p.la === la && !p.erledigt));
    geaendert(); zeichnen();
  }

  // ----- Dialog "Differenz offen lassen" -----
  const offenDlg = $('#offenDialog'); let offenLa = null;
  function offenLassen(la) {
    offenLa = la;
    const key = monatsSchluessel(zustand.jahr, zustand.monat);
    const naechster = zustand.monat === 12 ? `${zustand.jahr + 1}-01` : `${zustand.jahr}-${String(zustand.monat + 1).padStart(2, '0')}`;
    const kat = Lohnarten.schemaFuer(zustand.jahr, zustand.monat).katalog.find(k => k.la === la);
    $('#offenText').innerHTML = `Lohnart <b>${esc(la)}</b> ${esc(kat ? kat.text : '')} im ${MONATE[zustand.monat - 1]} ${zustand.jahr}: Die Firma hat einen anderen Wert abgerechnet. Der eigene Wert bleibt bestehen; die Differenz wird als erwartete Nachzahlung vorgemerkt.`;
    $('#offenNotiz').value = ''; $('#offenMonat').value = naechster; $('#offenFehler').textContent = '';
    offenDlg.showModal(); $('#offenNotiz').focus();
    void key;
  }
  $('#btnOffenAbbrechen').addEventListener('click', () => offenDlg.close());
  $('#btnOffenOk').addEventListener('click', () => {
    const notiz = $('#offenNotiz').value.trim();
    if (!notiz) { $('#offenFehler').textContent = 'Bitte eine Notiz eintragen.'; return; }
    offenDlg.close();
    abgleichSetzen(offenLa, 'offen', { notiz, erwartet: $('#offenMonat').value || null });
  });

  // ----- Dialog "Verdienstbeleg prüfen" -----
  const belegDlg = $('#belegDialog');
  let belegEntwurf = null;   // { monate: { key: [zeilen] }, quelle, rueckrechnungen }
  function belegDialogOeffnen(entwurf, startMonat) {
    belegEntwurf = entwurf;
    const keys = Object.keys(entwurf.monate).sort();
    $('#belegMonat').innerHTML = keys.map(k => `<option value="${k}" ${k === startMonat ? 'selected' : ''}>${MONATE[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}${(zustand.daten.belege || {})[k] ? ' (bereits vorhanden – wird ersetzt)' : ''}</option>`).join('');
    const kat = Lohnarten.SCHEMATA.LOGA.katalog;
    $('#belegNeueLa').innerHTML = kat.map(k => `<option value="${k.la}">${k.la} – ${esc(k.text)}</option>`).join('');
    const rueck = entwurf.rueckrechnungen || [];
    $('#belegInfo').textContent = `${keys.length} Abrechnungsmonat${keys.length > 1 ? 'e' : ''} erkannt` +
      (rueck.length ? ` · ${rueck.length} Rückrechnungsseite(n) erkannt und nicht übernommen` : '') + (entwurf.quelle ? ` · Datei: ${entwurf.quelle}` : '') +
      (entwurf.digital ? ' · ✓ digitale Abrechnung – Werte exakt übernommen' : (entwurf.quelle && entwurf.quelle !== 'von Hand' ? ' · ⚠ Scan/Foto per Texterkennung gelesen – bitte jede Zahl prüfen' : ''));
    belegTabelleZeichnen();
    belegDlg.showModal();
  }
  function belegTabelleZeichnen() {
    const key = $('#belegMonat').value;
    const zeilen = belegEntwurf.monate[key] || [];
    $('#belegTitel').textContent = `Verdienstbeleg prüfen – ${MONATE[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
    $('#belegTabelle').innerHTML = `<thead><tr><th class="l">LA</th><th class="l">Text</th><th>Menge</th><th>Satz</th><th>Betrag EUR</th><th>Jahreswert</th><th class="l">erkannter Text</th><th></th></tr></thead><tbody>` +
      zeilen.map((z, i) => `<tr data-i="${i}"><td class="l">${esc(z.la)}</td><td class="l">${esc(z.text)}</td>` +
        `<td><input class="schmal" data-feld="menge" value="${z.menge != null ? fmtZahl(z.menge) : ''}"></td>` +
        `<td><input class="schmal" data-feld="satz" value="${z.satz != null ? fmtZahl(z.satz) : ''}"></td>` +
        `<td><input data-feld="betrag" value="${z.betrag != null ? fmtZahl(z.betrag) : ''}"></td>` +
        `<td><input data-feld="jahreswert" value="${z.jahreswert != null ? fmtZahl(z.jahreswert) : ''}"></td>` +
        `<td class="l roh" title="${esc(z.roh || '')}">${esc(z.roh || '')}</td><td><button class="aktion-knopf" data-entf="${i}" title="Zeile entfernen">×</button></td></tr>`).join('') + '</tbody>';
    belegKontrollen();
  }
  function belegKontrollen() {
    const key = $('#belegMonat').value;
    const p = Beleg.kontrollen(belegEntwurf.monate[key] || [], Lohnarten.SCHEMATA.LOGA.katalog);
    $('#belegKontrollen').innerHTML = '<b>Rechenkontrollen</b>' + (p.length ? p.map(x => `<div class="${x.ok ? 'ok' : 'nok'}">${esc(x.text)}${x.ok ? '' : ` – Abweichung ${fmtZahl(x.differenz)} € (Lesefehler? Bitte Werte prüfen)`}</div>`).join('') : '<div>Noch keine Summenzeilen erkannt.</div>');
  }
  $('#belegMonat').addEventListener('change', belegTabelleZeichnen);
  $('#belegTabelle').addEventListener('input', ev => {
    const inp = ev.target.closest('input[data-feld]'); if (!inp) return;
    const i = Number(inp.closest('tr').dataset.i), key = $('#belegMonat').value;
    const v = parseDe(inp.value);
    inp.classList.toggle('fehler', Number.isNaN(v));
    if (!Number.isNaN(v)) { belegEntwurf.monate[key][i][inp.dataset.feld] = v; belegKontrollen(); }
  });
  $('#belegTabelle').addEventListener('click', ev => {
    const b = ev.target.closest('[data-entf]'); if (!b) return;
    belegEntwurf.monate[$('#belegMonat').value].splice(Number(b.dataset.entf), 1); belegTabelleZeichnen();
  });
  $('#btnBelegZeile').addEventListener('click', () => {
    const la = $('#belegNeueLa').value, kat = Lohnarten.SCHEMATA.LOGA.katalog.find(k => k.la === la);
    belegEntwurf.monate[$('#belegMonat').value].push({ la, text: kat.text, menge: null, einheit: '', satz: null, betrag: null, jahreswert: null, roh: '(von Hand)' });
    belegTabelleZeichnen();
  });
  $('#btnBelegAbbrechen').addEventListener('click', () => belegDlg.close());
  $('#btnBelegLoeschen').addEventListener('click', () => {
    const key = $('#belegMonat').value;
    if (!(zustand.daten.belege || {})[key]) { belegDlg.close(); return; }
    if (!confirm('Den gespeicherten Beleg dieses Monats und alle Abgleich-Entscheidungen löschen?')) return;
    delete zustand.daten.belege[key];
    if (zustand.daten.abgleich) delete zustand.daten.abgleich[key];
    zustand.daten.offenePosten = (zustand.daten.offenePosten || []).filter(p => p.monat !== key || p.erledigt);
    belegDlg.close(); geaendert(); zeichnen();
  });
  $('#btnBelegSpeichern').addEventListener('click', () => {
    const key = $('#belegMonat').value;
    zustand.daten.belege = zustand.daten.belege || {};
    const zeilen = (belegEntwurf.monate[key] || []).map(z => ({ la: z.la, text: z.text, menge: z.menge, einheit: z.einheit, satz: z.satz, betrag: z.betrag, jahreswert: z.jahreswert }));
    zustand.daten.belege[key] = { quelle: belegEntwurf.quelle || 'von Hand', eingelesen: new Date().toISOString(), zeilen };
    delete belegEntwurf.monate[key];
    geaendert();
    const rest = Object.keys(belegEntwurf.monate);
    meldung(`Beleg ${MONATE[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)} gespeichert.`, 'gut');
    if (rest.length) belegDialogOeffnen(belegEntwurf, rest.sort()[0]);
    else { belegDlg.close(); zustand.jahr = Number(key.slice(0, 4)); zustand.monat = Number(key.slice(5, 7)); zustand.reiter = 'verdienst'; zeichnen(); }
  });
  $('#belegInput').addEventListener('change', async ev => {
    const datei = ev.target.files[0]; ev.target.value = '';
    if (!datei) return;
    const el = $('#meldung');
    try {
      const erg = await Beleg.lesen(datei, Lohnarten.SCHEMATA.LOGA.katalog, t => { el.textContent = t; el.className = 'meldung sichtbar'; clearTimeout(meldung.t); });
      el.classList.remove('sichtbar');
      if (!Object.keys(erg.monate).length) { alert('Auf dem Beleg wurde kein Abrechnungsmonat erkannt. Du kannst den Beleg auch von Hand erfassen.'); return; }
      const aktuell = monatsSchluessel(zustand.jahr, zustand.monat);
      belegDialogOeffnen({ monate: erg.monate, quelle: datei.name, rueckrechnungen: erg.rueckrechnungen, digital: !!erg.istDigital }, erg.monate[aktuell] ? aktuell : Object.keys(erg.monate).sort()[0]);
    } catch (e) { el.classList.remove('sichtbar'); alert('Beleg konnte nicht gelesen werden: ' + e.message); }
  });
  function belegErfassen() {
    const key = monatsSchluessel(zustand.jahr, zustand.monat);
    const vorhanden = (zustand.daten.belege || {})[key];
    let zeilen;
    if (vorhanden) zeilen = vorhanden.zeilen.map(z => Object.assign({ roh: '' }, z));
    else {
      // leere Vorlage mit den Lohnarten, die die App in diesem Monat hat
      const app = appWerte(abrechnung(zustand.jahr, zustand.monat), Lohnarten.SCHEMATA.LOGA);
      zeilen = Lohnarten.SCHEMATA.LOGA.katalog.filter(k => app.has(k.la) && app.get(k.la).hat && Math.abs(app.get(k.la).betrag) >= 0.005)
        .map(k => ({ la: k.la, text: k.text, menge: null, einheit: '', satz: null, betrag: null, jahreswert: null, roh: '(von Hand)' }));
    }
    belegDialogOeffnen({ monate: { [key]: zeilen }, quelle: vorhanden ? vorhanden.quelle : 'von Hand', rueckrechnungen: [] }, key);
  }

  // ----- Jahr -----
  function jahresZeilen(jahr) {
    const j = zustand.daten.jahre[jahr];
    // Jahre nur aus eingescannten Abrechnungen (2015): keine Stempelkarte – Tage aus den Abrechnungen
    const tage = m => istScanJahr(jahr) ? scanTage(jahr, m.monat, m.excelStatistik || {}) : tageZaehlen(jahr, m.monat);
    return j.monate.map(m => ({ monat: m.monat, st: m.excelStatistik || {}, k: kennzahlen(jahr, m.monat), t: tage(m) }));
  }
  // [Feld, Überschrift, CSS-Klasse] – Lohnbrutto + Reisekosten + Auslandszulage = Gesamtbrutto
  const SPALTEN_GELD = [['bruttolohn', 'Lohnbrutto'], ['ausloesung', 'Reisekosten'], ['auslandszulage', 'Auslandszulage'],
    ['verdienstBrutto', 'Gesamtbrutto', 'summenspalte'], ['lohnsteuer', 'Lohnsteuer'], ['nettolohn', 'Nettolohn', 'summenspalte'],
    ['auslagen', 'Auslagen'], ['erhalten', 'Insgesamt erhalten']];
  const thGeld = () => SPALTEN_GELD.map(s => `<th class="${s[2] || ''}">${tip('g_' + s[0], s[1])}</th>`).join('');
  const tdGeld = f => SPALTEN_GELD.map(s => `<td class="${s[2] || ''}">${fmtEur(f(s[0]))}</td>`).join('');
  function ansichtJahr() {
    const jahr = zustand.jahr, j = zustand.daten.jahre[jahr];
    const z = jahresZeilen(jahr);
    const sum = f => z.reduce((s, r) => s + (f(r) || 0), 0);
    let html = navLeiste('', false);
    html += `<div class="kacheln">
      <div class="kachel"><div class="titel">${tip('g_bruttolohn', 'Lohnbrutto')}</div><div class="wert">${fmtEur(sum(r => r.k.bruttolohn))}</div></div>
      <div class="kachel"><div class="titel">${tip('g_ausloesung', 'Reisekosten / Auslandszulage')}</div><div class="wert">${fmtEur(sum(r => r.k.ausloesung + r.k.auslandszulage)) || '0,00 €'}</div></div>
      <div class="kachel"><div class="titel">${tip('g_verdienstBrutto', 'Gesamtbrutto')}</div><div class="wert">${fmtEur(sum(r => r.k.verdienstBrutto))}</div></div>
      <div class="kachel"><div class="titel">${tip('g_nettolohn', 'Nettolohn')}</div><div class="wert">${fmtEur(sum(r => r.k.nettolohn))}</div></div>
      <div class="kachel"><div class="titel">Überstunden (gearbeitet / bezahlt)</div><div class="wert">${fmtZahl(sum(r => r.st.ueberstunden), 1)} / ${fmtZahl(sum(r => r.st.bezahlteUeberstunden), 1)}</div></div>
      <div class="kachel"><div class="titel">Urlaub (genommen / Anspruch)</div><div class="wert">${sum(r => r.t.ur)} / ${(u => u.anspruch + u.uebertrag)(urlaubFuer(jahr))}</div></div>
      <div class="kachel"><div class="titel">Kranktage</div><div class="wert">${sum(r => r.t.kr)}</div></div></div>`;
    html += `<div class="karte"><table class="tab"><thead><tr><th class="l">Monat</th><th>${tip('t_urlaub', 'Urlaub')}</th><th>${tip('t_krank', 'Krank')}</th><th>${tip('t_feiertag', 'Feiert.')}</th><th>${tip('t_ueberstd', 'Überstd.')}</th><th>${tip('t_bezahlt', 'ÜS bezahlt')}</th><th>${tip('t_gzkonto', 'GZ-Konto')}</th>${thGeld()}</tr></thead><tbody>`;
    for (const r of z) {
      html += `<tr><td class="l"><a href="#" data-aktion="monat" data-jahr="${jahr}" data-monat="${r.monat}">${MONATE[r.monat - 1]}</a>${istHistorie(jahr, r.monat) ? '' : ' <span class="klein">(offen)</span>'}</td>` +
        `<td>${r.t.ur || ''}</td><td>${r.t.kr || ''}</td><td>${r.t.ft || ''}</td><td>${fmtStd(r.st.ueberstunden)}</td><td>${fmtStd(r.st.bezahlteUeberstunden)}</td>` +
        `<td class="${vz(r.st.gleitzeitkonto)}">${fmtStd(r.st.gleitzeitkonto)}</td>${tdGeld(f => r.k[f])}</tr>`;
    }
    html += `<tr class="summe"><td class="l">Summe</td><td>${sum(r => r.t.ur)}</td><td>${sum(r => r.t.kr)}</td><td>${sum(r => r.t.ft)}</td><td>${fmtStd(sum(r => r.st.ueberstunden))}</td><td>${fmtStd(sum(r => r.st.bezahlteUeberstunden))}</td>` +
      `<td>${fmtStd(sum(r => r.st.gleitzeitkonto))}</td>${tdGeld(f => sum(r => r.k[f]))}</tr></tbody></table></div>`;
    return html;
  }

  // ----- Gesamt -----
  function ansichtGesamt() {
    const jahre = Object.keys(zustand.daten.jahre).map(Number).sort();
    let html = `<div class="leiste"><h1 style="text-align:left">Gesamtübersicht</h1></div><div class="karte"><table class="tab"><thead><tr><th class="l">Jahr</th><th>${tip('t_urlaub', 'Urlaub')}</th><th>${tip('t_krank', 'Krank')}</th><th>${tip('t_feiertag', 'Feiertage')}</th><th>${tip('t_glz', 'genommene<br>Glz-Std.')}</th><th>${tip('t_frei', 'Freie Tage<br>ohne Krank')}</th><th>${tip('t_ueberstd', 'Überstd.')}</th><th>${tip('t_bezahlt', 'ÜS<br>bezahlt')}</th>${thGeld()}<th>${tip('g_schnitt', 'Ø Netto/Monat')}</th></tr></thead><tbody>`;
    const T = { ur: 0, kr: 0, ft: 0, glz: 0, frei: 0, ue: 0, bz: 0 }; const TG = {};
    const zellenTage = r => `<td>${r.ur}</td><td>${r.kr}</td><td>${r.ft}</td><td>${fmtStd(r.glz)}</td><td>${r.frei}</td><td>${fmtStd(r.ue)}</td><td>${fmtStd(r.bz)}</td>`;
    for (const jahr of jahre) {
      const z = jahresZeilen(jahr);
      const sum = f => z.reduce((s, r) => s + (f(r) || 0), 0);
      const r = { ur: sum(r => r.t.ur), kr: sum(r => r.t.kr), ft: sum(r => r.t.ft), glz: sum(r => r.t.glz), frei: sum(r => r.t.frei),
        ue: sum(r => r.st.ueberstunden), bz: sum(r => r.st.bezahlteUeberstunden) };
      for (const k in r) T[k] += r[k];
      const g = {}; for (const [k] of SPALTEN_GELD) { g[k] = sum(x => x.k[k]); TG[k] = (TG[k] || 0) + g[k]; }
      const monate = z.filter(x => x.k.auszahlung).length || 1;
      html += `<tr><td class="l"><a href="#" data-aktion="jahr" data-jahr="${jahr}">${jahr}</a></td>${zellenTage(r)}` +
        `${tdGeld(f => g[f])}<td>${fmtEur(g.nettolohn / monate)}</td></tr>`;
    }
    html += `<tr class="summe"><td class="l">Gesamt</td>${zellenTage(T)}${tdGeld(f => TG[f])}<td></td></tr></tbody></table></div>`;
    return html;
  }

  // ----- Voreinstellungen -----
  const monatsText = key => `${MONATE[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const zahlText = v => (v == null || v === '') ? '' : String(v).replace('.', ',');
  function ansichtVoreinstellungen() {
    const st = staende().slice().sort((a, b) => a.ab.localeCompare(b.ab));
    const p = zustand.daten.person || {};
    const h = new Date(); const vorschlagJahr = h.getMonth() === 11 ? h.getFullYear() + 1 : h.getFullYear();
    const vorschlagMonat = h.getMonth() === 11 ? 1 : h.getMonth() + 2;
    let html = `<div class="leiste"><h1 style="text-align:left">Voreinstellungen</h1></div>`;
    html += `<div class="karte"><h2>Person</h2><div class="vor-person">
      <label>Name <input data-person="name" value="${esc(p.name)}"></label>
      <label>Personalnummer <input data-person="personalnr" value="${esc(p.personalnr)}"></label></div></div>`;
    html += `<div class="karte"><h2>Werte mit Gültigkeit ab Monat</h2>
      <div class="vor-neu">Neue Änderung gültig ab
        <select id="vorMonat">${MONATE.map((m, i) => `<option value="${i + 1}" ${i + 1 === vorschlagMonat ? 'selected' : ''}>${m}</option>`).join('')}</select>
        <input id="vorJahr" type="number" min="2000" max="2100" value="${vorschlagJahr}">
        <button class="knopf" data-aktion="vorNeu">Änderung anlegen</button>
        <button class="knopf" data-aktion="svAbruf" title="Beitragsbemessungsgrenzen und Beitragssätze (inkl. TK-Zusatzbeitrag) für das gewählte Jahr von tk.de laden und ab Januar eintragen">SV-Werte von der TK laden</button></div>
      <table class="tab vor-tab"><thead><tr><th class="l">Einstellung</th><th class="l">Einheit</th>` +
      st.map((s, i) => `<th>ab ${monatsText(s.ab)}${i ? ` <button class="vor-entf" data-aktion="vorLoeschen" data-ab="${s.ab}" title="Diese Änderung löschen">✕</button>` : ''}</th>`).join('') +
      `</tr></thead><tbody>`;
    for (const [gruppe, felder] of VOR_GRUPPEN) {
      html += `<tr class="vor-gruppe"><td class="l" colspan="${2 + st.length}">${gruppe}</td></tr>`;
      for (const [feld, name, einheit, hilfe] of felder) {
        html += `<tr><td class="l">${name}${hilfe ? ` <span class="klein">(${hilfe})</span>` : ''}</td><td class="l klein">${einheit}</td>` +
          st.map((s, i) => {
            const v = s.werte[feld], vorher = i ? st[i - 1].werte[feld] : v;
            return `<td><input class="vor-eingabe ${i && v !== vorher ? 'vor-anders' : ''}" data-vor="${s.ab}" data-feld="${feld}" value="${zahlText(v)}"></td>`;
          }).join('') + `</tr>`;
      }
    }
    html += `</tbody></table><div class="hinweis">Jede Spalte gilt ab dem genannten Monat bis zur nächsten Änderung und fließt automatisch in die Berechnung ein
      (Sollstunden, Gleitzeit, Reisekosten, Urlaubsanspruch usw.). Farbig markiert = gegenüber der vorigen Spalte geändert.
      Der Urlaubsanspruch eines Jahres ist der Wert, der im Dezember gilt.
      Die Monate bis ${monatsText(zustand.daten.einstellungen.historieBis || '2026-11')} sind Historie aus der Excel und werden nicht verändert.
      Die Mehrarbeitszuschläge (301–325) werden unverändert weitergeführt.</div></div>`;
    // Feiertage Berlin: aktuelles und nächstes Jahr
    const fj = Object.keys(zustand.daten.jahre).map(Number).filter(j => j >= new Date().getFullYear()).sort();
    html += `<div class="karte"><h2>Feiertage Berlin</h2><div class="vor-feiertage">` + fj.map(j => {
      const liste = (zustand.daten.jahre[j].feiertage && zustand.daten.jahre[j].feiertage.length) ? zustand.daten.jahre[j].feiertage : feiertageBerlin(j);
      return `<table class="tab"><thead><tr><th class="l" colspan="2">${j}</th></tr></thead><tbody>` +
        liste.map(f => `<tr><td class="l">${f.name}</td><td class="l">${tagHtml(f.datum)}${f.datum.slice(0, 4)}</td></tr>`).join('') + `</tbody></table>`;
    }).join('') + `</div><div class="hinweis">Wird ein neues Jahr angelegt (Blättern mit ▶ oder „Heute“), werden diese Feiertage automatisch berechnet
      und als „FT“ in die Stempelkarte eingetragen. Ein einzelner Tag lässt sich dort wie gewohnt ändern.</div></div>`;
    return html;
  }
  function vorNeu() {
    const m = Number($('#vorMonat').value), j = Number($('#vorJahr').value);
    if (!j || j < 2000 || j > 2100) { alert('Bitte ein gültiges Jahr eingeben.'); return; }
    const key = monatsSchluessel(j, m);
    if (key < ersterNeuerMonat()) { alert(`Änderungen sind erst ab ${monatsText(ersterNeuerMonat())} möglich – davor ist Historie aus der Excel.`); return; }
    if (staende().some(s => s.ab === key)) { alert(`Für ${monatsText(key)} gibt es schon eine Spalte – bitte dort ändern.`); return; }
    staende().push({ ab: key, werte: Object.assign({}, standFuer(key).werte) });
    staende().sort((a, b) => a.ab.localeCompare(b.ab));
    geaendert(); neuBerechnen(); zeichnen();
    meldung(`Neue Spalte „ab ${monatsText(key)}“ angelegt – jetzt die geänderten Werte eintragen.`, 'gut');
  }
  // ----- Sozialversicherungswerte jährlich von der TK holen -----
  // Der lokale Server (/tk?url=…) holt die öffentlichen TK-Seiten; hier werden die Tabellen ausgewertet.
  const TK = 'https://www.tk.de';
  const TK_UEBERSICHTEN = ['/firmenkunden/versicherung/jahreswechsel/jw-beitraege-und-rechengroessen-2228284',
    '/firmenkunden/versicherung/beitraege-faq-und-mehr-2028444'];
  const TK_SAETZE = '/firmenkunden/versicherung/beitraege-faq-und-mehr/beitragssaetze/aktuelle-beitragssaetze-in-der-sozialversicherung-2031554';
  const SV_FELDER = [['bbgRvWest', 'BBG Renten-/Arbeitslosenversicherung', '€/Jahr'], ['bbgKvPv', 'BBG Kranken-/Pflegeversicherung', '€/Jahr'],
    ['kvSatz', 'Krankenversicherung', '%'], ['kvZusatzSatz', 'TK-Zusatzbeitrag', '%'], ['pvSatz', 'Pflegeversicherung', '%'],
    ['rvSatz', 'Rentenversicherung', '%'], ['avSatz', 'Arbeitslosenversicherung', '%']];
  async function tkSeite(pfad) {
    const r = await fetch('/tk?url=' + encodeURIComponent(TK + pfad));
    if (!r.ok) throw new Error((await r.text()) || ('HTTP ' + r.status));
    return new DOMParser().parseFromString(await r.text(), 'text/html');
  }
  const tkZahl = s => { const m = String(s).replace(/\s/g, '').match(/\d[\d.]*(,\d+)?/); return m ? Number(m[0].replace(/\./g, '').replace(',', '.')) : null; };
  const zellen = tr => [...tr.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim());
  // Tabellen mit der jeweils davor stehenden Überschrift
  const tabellenMitUeberschrift = doc => { let h = ''; const out = [];
    for (const el of doc.querySelectorAll('h1,h2,h3,h4,h5,tkds-headline,table')) {
      if (el.tagName === 'TABLE') { const c = el.querySelector('caption'); out.push({ h: c ? c.textContent.replace(/\s+/g, ' ').trim() : h, t: el }); }
      else h = el.textContent.replace(/\s+/g, ' ').trim();
    }
    return out; };
  async function svWerteVonTk(jahr) {
    const werte = {}, quellen = [], fehler = [];
    // 1) Beitragsbemessungsgrenzen: Seite „Sozialversicherungs-Rechengrößen <jahr>“
    try {
      let pfad = null;
      for (const u of TK_UEBERSICHTEN) {
        const doc = await tkSeite(u);
        const a = [...doc.querySelectorAll('[href]')].find(x => new RegExp(`sv-rechengroessen-${jahr}-\\d+`).test(x.getAttribute('href')));
        if (a) { pfad = new URL(a.getAttribute('href'), TK).pathname; break; }
      }
      if (!pfad) throw new Error(`Seite „Rechengrößen ${jahr}“ noch nicht veröffentlicht`);
      const doc = await tkSeite(pfad); quellen.push(TK + pfad);
      for (const { t } of tabellenMitUeberschrift(doc)) {
        const kopf = t.rows.length ? zellen(t.rows[0]) : [];
        const sp = kopf.findIndex(k => k.includes(`${jahr} jährlich`));
        if (sp < 0) continue;
        for (const tr of [...t.rows].slice(1)) {
          const z = zellen(tr); if (!z[sp]) continue;
          if (/^Krankenversicherung/.test(z[0]) && werte.bbgKvPv == null) werte.bbgKvPv = tkZahl(z[sp]);
          else if (/^(Arbeitslosen- und Rentenversicherung|Renten- und Arbeitslosenversicherung)/.test(z[0]) && werte.bbgRvWest == null) werte.bbgRvWest = tkZahl(z[sp]);
        }
      }
    } catch (e) { fehler.push('Beitragsbemessungsgrenzen: ' + e.message); }
    // 2) Beitragssätze inkl. TK-Zusatzbeitrag: nur übernehmen, wenn die Tabelle ausdrücklich für <jahr> gilt
    try {
      const doc = await tkSeite(TK_SAETZE); quellen.push(TK + TK_SAETZE);
      for (const { h, t } of tabellenMitUeberschrift(doc)) {
        if (!h.includes(String(jahr))) continue;
        for (const tr of t.rows) {
          const z = zellen(tr); if (z.length < 2) continue;
          if (/allgemeiner Beitragssatz/.test(z[0]) && /^Krankenversicherung/.test(z[0])) werte.kvSatz = tkZahl(z[1]);
          else if (/TK-Zusatzbeitragssatz/.test(z[0])) werte.kvZusatzSatz = tkZahl(z[1]);
          else if (/^Rentenversicherung/.test(z[0])) werte.rvSatz = tkZahl(z[1]);
          else if (/^Arbeitslosenversicherung/.test(z[0])) werte.avSatz = tkZahl(z[1]);
          else if (/mit 1 Kind/.test(z[0])) werte.pvSatz = tkZahl(z[1]);
        }
      }
      if (werte.kvZusatzSatz == null) {   // Fließtext „… liegt seit dem 1. Januar <jahr> bei 2,69 Prozent“
        const m = doc.body.textContent.replace(/\s+/g, ' ').match(new RegExp(`Zusatzbeitragssatz der TK liegt seit dem 1\\. Januar ${jahr} bei (\\d+,\\d+) Prozent`));
        if (m) werte.kvZusatzSatz = tkZahl(m[1]);
      }
    } catch (e) { fehler.push('Beitragssätze: ' + e.message); }
    for (const k of Object.keys(werte)) if (!(werte[k] > 0)) delete werte[k];
    if (werte.bbgRvWest) werte.bbgRvOst = werte.bbgRvWest;   // seit 2025 einheitlich
    const fehlt = SV_FELDER.filter(([f]) => werte[f] == null).map(([, n]) => n);
    return { werte, quellen, fehler, fehlt };
  }
  // Werte als Spalte „ab Januar <jahr>“ eintragen; liefert die Änderungen
  function svWerteEintragen(jahr, werte) {
    const key = monatsSchluessel(jahr, 1);
    let s = staende().find(x => x.ab === key);
    if (!s) { s = { ab: key, werte: Object.assign({}, standFuer(key).werte) }; staende().push(s); staende().sort((a, b) => a.ab.localeCompare(b.ab)); }
    const aend = [];
    for (const [f, n, e] of SV_FELDER) {
      if (werte[f] == null) continue;
      if (Number(s.werte[f]) !== werte[f]) aend.push({ n, e, alt: s.werte[f], neu: werte[f] });
      s.werte[f] = werte[f];
    }
    if (werte.bbgRvOst != null) s.werte.bbgRvOst = werte.bbgRvOst;
    return aend;
  }
  function svDialogZeigen(jahr, erg, aend, manuell) {
    const fmtW = (v, e) => v == null || v === '' ? '–' : (e === '%' ? fmtZahl(v, String(v).includes('.') ? String(v).split('.')[1].length : 1) + ' %' : fmtZahl(v, 0) + ' €');
    let html = `<p>Die Werte für ${jahr} wurden von der Techniker Krankenkasse geladen und in den Voreinstellungen ab <b>Januar ${jahr}</b> eingetragen.</p>
      <table class="tab"><thead><tr><th class="l">Wert</th><th>${jahr - 1}</th><th>${jahr}</th></tr></thead><tbody>` +
      SV_FELDER.filter(([f]) => erg.werte[f] != null).map(([f, n, e]) => { const alt = standFuer(monatsSchluessel(jahr - 1, 12)).werte[f];
        return `<tr><td class="l">${n}</td><td>${fmtW(alt, e)}</td><td class="${Number(alt) !== erg.werte[f] ? 'vor-anders' : ''}">${fmtW(erg.werte[f], e)}</td></tr>`; }).join('') +
      `</tbody></table>`;
    if (!Object.keys(erg.werte).length) html = `<p>Von der TK konnten keine Werte für ${jahr} gelesen werden. Die bisherigen Werte bleiben unverändert.</p>`;
    else if (!aend.length) html += `<p class="klein">Diese Werte waren bereits eingetragen – nichts geändert.</p>`;
    if (erg.fehlt.length) html += `<div class="hinweis warn">Noch nicht für ${jahr} veröffentlicht: ${erg.fehlt.join(', ')}. ` +
      (manuell ? '' : 'Die App versucht es beim nächsten Start (höchstens einmal täglich) automatisch wieder. ') + `Bis dahin gelten die bisherigen Werte.</div>`;
    if (erg.fehler.length) html += `<div class="hinweis klein">${erg.fehler.map(esc).join('<br>')}</div>`;
    html += `<div class="hinweis klein">Quelle: ${erg.quellen.map(q => esc(q.replace(TK, 'tk.de'))).join(', ') || 'tk.de'}</div>`;
    $('#svTitel').textContent = `Sozialversicherungswerte ${jahr}`;
    $('#svInhalt').innerHTML = html;
    $('#svDialog').showModal();
  }
  $('#btnSvOk').addEventListener('click', () => $('#svDialog').close());
  async function svAbruf(jahr, manuell) {
    if (monatsSchluessel(jahr, 1) < ersterNeuerMonat()) { if (manuell) alert(`Für ${jahr} gelten die Werte aus der Excel (Historie).`); return; }
    const erg = await svWerteVonTk(jahr);
    const aend = Object.keys(erg.werte).length ? svWerteEintragen(jahr, erg.werte) : [];
    const d = zustand.daten; d.svAbruf = d.svAbruf || {};
    const vorher = d.svAbruf[jahr] || {};
    const jetzt = d.svAbruf[jahr] = { datum: heuteIso(), vollstaendig: !erg.fehlt.length, werte: erg.werte, quellen: erg.quellen, gemeldet: !!vorher.gemeldet };
    // Fenster: beim Abruf von Hand immer; automatisch beim ersten Start im Jahr, bei Änderungen und wenn die Werte erstmals vollständig sind
    const zeigen = manuell || !vorher.gemeldet || aend.length || (jetzt.vollstaendig && !vorher.vollstaendig);
    if (zeigen && !manuell) jetzt.gemeldet = true;
    geaendert(); neuBerechnen(); zeichnen();
    if (zeigen) svDialogZeigen(jahr, erg, aend, manuell);
  }
  // Beim Start: im neuen Jahr einmal abrufen; fehlen noch Werte, höchstens einmal täglich erneut versuchen
  async function svJahresPruefung() {
    if (!Speicher.lokal) return;   // ohne lokalen Server kein Abruf möglich
    const jahr = new Date().getFullYear();
    const st = (zustand.daten.svAbruf || {})[jahr];
    if (st && st.vollstaendig) return;
    if (monatsSchluessel(jahr, 1) < ersterNeuerMonat()) return;
    const merk = 'svAbrufVersuch-' + jahr;
    if (localStorage.getItem(merk) === heuteIso()) return;
    localStorage.setItem(merk, heuteIso());
    try { await svAbruf(jahr, false); } catch (e) { console.warn('TK-Abruf fehlgeschlagen', e); }
  }

  $('#inhalt').addEventListener('change', ev => {
    const el = ev.target;
    if (el.dataset.person) {
      zustand.daten.person = zustand.daten.person || {};
      zustand.daten.person[el.dataset.person] = el.value.trim(); geaendert(); return;
    }
    if (!el.dataset.vor) return;
    const s = staende().find(x => x.ab === el.dataset.vor); if (!s) return;
    // "12,34" / "101.400" / "101400" / "2.69" – Komma ist Dezimalzeichen, Punkt nur bei Tausendergruppen Tausendertrenner
    let roh = el.value.trim().replace(/\s|€|%/g, '');
    if (roh.includes(',')) roh = roh.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(roh)) roh = roh.replace(/\./g, '');
    if (roh === '') s.werte[el.dataset.feld] = null;
    else if (isNaN(roh)) { alert('Bitte eine Zahl eingeben.'); el.value = zahlText(s.werte[el.dataset.feld]); return; }
    else s.werte[el.dataset.feld] = Number(roh);
    el.value = zahlText(s.werte[el.dataset.feld]);
    // Markierung "geändert gegenüber der Spalte davor" in dieser Zeile auffrischen (ohne neu zu zeichnen, damit Tab weiter funktioniert)
    const zeileEl = el.closest('tr'), st = staende();
    zeileEl.querySelectorAll('input[data-vor]').forEach(inp => {
      const i = st.findIndex(x => x.ab === inp.dataset.vor);
      inp.classList.toggle('vor-anders', i > 0 && st[i].werte[el.dataset.feld] !== st[i - 1].werte[el.dataset.feld]);
    });
    geaendert(); neuBerechnen();
  });

  // =====================================================================
  // Tag bearbeiten (Schnelleingabe)
  // =====================================================================
  const dlg = $('#tagDialog');
  let bearbDatum = null;
  const istZeitFeld = el => el && el.classList && el.classList.contains('zeit');

  // ---- Zeiträume: anfangs nur einer, weitere über "+" ----
  function zeitBlockHtml(n, an, ab) {
    return `<div class="zeitblock" data-nr="${n}">
      <label>${n > 1 ? n + '. ' : ''}Anmeldung<input class="zeit" id="f_an${n}" inputmode="decimal" autocomplete="off" value="${esc(an || '')}" ${n === 1 ? 'placeholder="z. B. 7"' : ''}></label>
      <label>${n > 1 ? n + '. ' : ''}Abmeldung<input class="zeit" id="f_ab${n}" inputmode="decimal" autocomplete="off" value="${esc(ab || '')}" ${n === 1 ? 'placeholder="z. B. 15,3"' : ''}></label>
      ${n > 1 ? `<button type="button" class="entfernen" data-entfernen="${n}" title="Zeitraum entfernen">×</button>` : '<span></span>'}
    </div>`;
  }
  function zeitBloeckeZeichnen(liste) {
    const l = liste.length ? liste : [{ an: '', ab: '' }];
    $('#zeitBloecke').innerHTML = l.map((z, i) => zeitBlockHtml(i + 1, z.an, z.ab)).join('');
  }
  function zeitBloeckeLesenRoh() {
    return [...document.querySelectorAll('#zeitBloecke .zeitblock')].map(b => ({
      an: b.querySelector('[id^=f_an]').value, ab: b.querySelector('[id^=f_ab]').value
    }));
  }
  function zeitraumHinzufuegen() {
    const l = zeitBloeckeLesenRoh(); l.push({ an: '', ab: '' });
    zeitBloeckeZeichnen(l);
    const neu = $('#f_an' + l.length); neu.focus();
    vorschau();
  }
  $('#btnZeitraumPlus').addEventListener('click', zeitraumHinzufuegen);
  $('#zeitBloecke').addEventListener('click', ev => {
    const b = ev.target.closest('[data-entfernen]'); if (!b) return;
    const l = zeitBloeckeLesenRoh(); l.splice(Number(b.dataset.entfernen) - 1, 1);
    zeitBloeckeZeichnen(l); vorschau(); $('#f_an1').focus();
  });

  function orte() {
    const s = new Set(); for (const e of zustand.daten.einsaetze) if (e.einsatzort) s.add(e.einsatzort);
    return [...s].sort((a, b) => a.localeCompare(b, 'de'));
  }
  function tagBearbeiten(datum) {
    if (tagIstHistorie(datum)) { meldung('Dieser Monat ist abgeschlossene Historie und kann nicht geändert werden.'); return; }
    bearbDatum = datum;
    const t = zustand.daten.tage[datum] || { datum };
    const wt = Stunden.wochentag(datum);
    $('#tagTitel').textContent = `${['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'][wt]}, ${datum.slice(8, 10)}.${datum.slice(5, 7)}.${datum.slice(0, 4)}`;
    zeitBloeckeZeichnen(Stunden.zeitraeume(t));
    $('#f_notiz').value = t.notiz || '';
    $('#f_abw').innerHTML = ABWESENHEITEN.map(([k, n]) => `<option value="${k}" ${(t.abw || '') === k ? 'selected' : ''}>${n}</option>`).join('');
    $('#satzText').textContent = fmtEur(vorgabeFuerDatum(datum).abwesenheit8bis24Firma || 14);
    const eins = zustand.daten.einsaetze.find(e => e.datum === datum);
    const mehrtaegig = eins && eins.kuerzel !== 'E';
    $('#f_einsatz').checked = !!(eins && eins.kuerzel === 'E');
    $('#f_einsatz').disabled = !!mehrtaegig;
    $('#f_einsatzort').value = (eins && eins.einsatzort) || '';
    $('#f_einsatzort').disabled = !!mehrtaegig;
    $('#einsatzHinweis').textContent = mehrtaegig ? `Mehrtägiger Einsatz (${eins.kuerzel}) – wird über die Reisekosten gepflegt.` : '';
    $('#orteListe').innerHTML = orte().map(o => `<option value="${esc(o)}">`).join('');
    const k = t.korrekturen || {};
    document.querySelectorAll('[data-korr]').forEach(el => { el.value = k[el.dataset.korr] != null ? String(k[el.dataset.korr]).replace('.', ',') : ''; });
    $('#korrDetails').open = Object.keys(k).length > 0;
    $('#tagFehler').textContent = '';
    vorschau();
    if (!dlg.open) dlg.showModal();
    $('#f_an1').focus(); $('#f_an1').select();
  }

  function formularLesen() {
    const t = { datum: bearbDatum };
    const fehler = [];
    // Zeiträume einlesen; komplett leere Zeiträume werden übersprungen, die Nummerierung bleibt lückenlos
    let n = 0;
    for (const block of document.querySelectorAll('#zeitBloecke .zeitblock')) {
      const elAn = block.querySelector('[id^=f_an]'), elAb = block.querySelector('[id^=f_ab]');
      const rAn = Zeiteingabe.parse(elAn.value), rAb = Zeiteingabe.parse(elAb.value);
      elAn.classList.toggle('fehler', !rAn.ok); elAb.classList.toggle('fehler', !rAb.ok);
      if (!rAn.ok) fehler.push(rAn.fehler); if (!rAb.ok) fehler.push(rAb.fehler);
      if (!rAn.ok || !rAb.ok || (!rAn.wert && !rAb.wert)) continue;
      n++;
      if (rAn.wert) t['an' + n] = rAn.wert;
      if (rAb.wert) t['ab' + n] = rAb.wert;
    }
    const abw = $('#f_abw').value; if (abw) t.abw = abw;
    const notiz = $('#f_notiz').value.trim(); if (notiz) t.notiz = notiz;
    const korr = {};
    document.querySelectorAll('[data-korr]').forEach(el => {
      const v = el.value.trim().replace(',', '.'); if (v !== '' && !isNaN(v) && Number(v) !== 0) korr[el.dataset.korr] = Number(v);
    });
    if (Object.keys(korr).length) t.korrekturen = korr;
    if (!fehler.length) fehler.push(...Zeiteingabe.pruefeTag(t));
    return { t, fehler };
  }

  function vorschau() {
    const { t, fehler } = formularLesen();
    const box = $('#tagVorschau');
    if (fehler.length) { box.innerHTML = ''; return; }
    const tage = Object.assign({}, zustand.daten.tage, { [t.datum]: t });
    const erg = {};
    const ctx = { sollStundenTag: sollStundenFuer(t.datum), tagHolen: d => tage[d], ergebnisHolen: d => erg[d] || zustand.ergebnisse[d] };
    const e = Stunden.berechneTag(t, ctx);
    const teile = [['Pause', e.pause], ['Ist', e.ist], ['Soll', e.soll], ['Mehrarbeit', e.mehrarbeit], ['Glz', e.gleitzeit], ['GZ-Konto', e.gzKonto],
      ['301', e.l301], ['302', e.l302], ['309/310', e.l309_310], ['311', e.l311], ['320/322/325', e.l32x], ['380', e.l380]]
      .filter(([n, v]) => v || ['Pause', 'Ist', 'Soll'].includes(n));
    box.innerHTML = teile.map(([n, v]) => `<span><b>${n}</b> ${fmtZahl(v)}</span>`).join('');
  }

  function tagSpeichern(weiter) {
    const { t, fehler } = formularLesen();
    if (fehler.length) { $('#tagFehler').innerHTML = fehler.map(esc).join('<br>'); return false; }
    const alt = zustand.daten.tage[t.datum] || {};
    // gespeicherte Rechenwerte aus der Excel verwerfen – die App rechnet selbst
    const neu = Object.assign({}, alt);
    for (const f of BERECHNETE_FELDER.concat(['abw', 'notiz', 'korrekturen', 'korrekturHinweis'])) delete neu[f];
    for (const f of Object.keys(neu)) if (/^(an|ab)\d+$/.test(f)) delete neu[f];
    Object.assign(neu, t);
    // Reisekosten werden hier nicht mehr eingetragen – sie kommen über den N2F-Import (Verpflegungspauschale)
    const leer = !neu.an1 && !neu.abw && !neu.notiz && !neu.korrekturen && !neu.ausloesungFirma;
    if (leer) delete zustand.daten.tage[t.datum]; else zustand.daten.tage[t.datum] = neu;
    neuBerechnen(); geaendert();
    if (weiter) {
      const naechster = Stunden.plusTage(t.datum, 1);
      if (naechster.slice(0, 7) === t.datum.slice(0, 7)) { zeichnen(); tagBearbeiten(naechster); return true; }
    }
    dlg.close(); zeichnen();
    return true;
  }

  // Tastatur: Enter = nächstes Feld (im letzten Feld = speichern & nächster Tag),
  // Strg+Enter = speichern & nächster Tag, "+" in einem Zeitfeld = weiterer Zeitraum
  dlg.addEventListener('keydown', ev => {
    const el = ev.target;
    if (ev.key === '+' && istZeitFeld(el)) { ev.preventDefault(); zeitFormatieren(el); zeitraumHinzufuegen(); return; }
    if (ev.key !== 'Enter' || el.tagName === 'BUTTON') return;
    ev.preventDefault();
    if (istZeitFeld(el)) zeitFormatieren(el);
    if (ev.ctrlKey || el.id === 'f_notiz') { tagSpeichern(true); return; }
    const reihenfolge = [...document.querySelectorAll('#zeitBloecke input.zeit')].map(e => e.id)
      .concat(['f_abw', 'f_einsatz', 'f_einsatzort', 'f_notiz']);
    let i = reihenfolge.indexOf(el.id);
    do { i++; } while (i < reihenfolge.length && $('#' + reihenfolge[i]).disabled);
    if (i >= reihenfolge.length) { tagSpeichern(true); return; }
    const n = $('#' + reihenfolge[i]); n.focus(); if (n.select) n.select();
  });
  function zeitFormatieren(el) {
    const r = Zeiteingabe.parse(el.value);
    el.classList.toggle('fehler', !r.ok);
    if (r.ok) el.value = r.wert || '';
    $('#tagFehler').textContent = r.ok ? '' : r.fehler;
  }
  $('#zeitBloecke').addEventListener('focusout', ev => { if (istZeitFeld(ev.target)) { zeitFormatieren(ev.target); vorschau(); } });
  dlg.addEventListener('input', () => { $('#tagFehler').textContent = ''; vorschau(); });
  dlg.addEventListener('change', vorschau);
  $('#btnTagWeiter').addEventListener('click', () => tagSpeichern(true));
  $('#btnTagOk').addEventListener('click', () => tagSpeichern(false));
  $('#btnTagAbbrechen').addEventListener('click', () => dlg.close());
  $('#btnTagLeeren').addEventListener('click', () => {
    zeitBloeckeZeichnen([]);
    for (const f of ['notiz', 'einsatzort']) $('#f_' + f).value = '';
    $('#f_abw').value = ''; $('#f_einsatz').checked = false;
    document.querySelectorAll('[data-korr]').forEach(el => { el.value = ''; });
    vorschau(); $('#f_an1').focus();
  });

  // =====================================================================
  // N2F-Import
  // =====================================================================
  const n2fDlg = $('#n2fDialog');
  let n2fErgebnis = null;
  $('#n2fInput').addEventListener('change', async ev => {
    const datei = ev.target.files[0]; ev.target.value = '';
    if (!datei) return;
    try {
      meldung('PDF wird gelesen …');
      n2fZeigen(await N2F.lesen(datei));
    } catch (e) { alert('N2F-Import: ' + e.message); }
  });
  // Kopierter Text der N2F-Webseite (Abrechnung öffnen, Strg+A, Strg+C) → in der App Strg+V oder Knopf „Aus N2F einfügen“
  function n2fTextEinfuegen(text) {
    if (!zustand.daten) return false;
    const bericht = N2F.parseSeite(text);
    if (!bericht) return false;
    if (zustand.ansicht !== 'monat') { alert('Bitte zuerst den Monat öffnen, in den die N2F-Belege gehören (dort werden sie bezahlt).'); return true; }
    if (zustand.reiter !== 'reise') { zustand.reiter = 'reise'; zeichnen(); }
    n2fZeigen(bericht);
    return true;
  }
  document.addEventListener('paste', ev => {
    if (ev.target.closest && ev.target.closest('input, textarea, [contenteditable="true"]')) return;   // normales Einfügen in Felder
    const text = ev.clipboardData && ev.clipboardData.getData('text/plain');
    if (text && n2fTextEinfuegen(text)) ev.preventDefault();
    else if (text && /n2f|Reisekosten/i.test(text)) meldung('Im kopierten Text wurde keine N2F-Abrechnung gefunden – in N2F die Abrechnung öffnen, dann Strg+A und Strg+C.');
  });
  async function n2fAusZwischenablage() {
    let text = '';
    try { text = await navigator.clipboard.readText(); }
    catch (e) { alert('Die Zwischenablage konnte nicht gelesen werden. Bitte einfach Strg+V drücken.'); return; }
    if (!n2fTextEinfuegen(text)) alert('In der Zwischenablage ist keine N2F-Abrechnung.\n\nSo geht es: In N2F die Abrechnung öffnen (z. B. „2026/12 Auslagen“), Strg+A und Strg+C drücken, dann hier „Aus N2F einfügen“ oder Strg+V.');
  }
  function n2fZeigen(bericht, geteilt) {
    {
      const vonSeite = bericht.quelle === 'seite';
      // Reisekosten der Excel-Historie (Einsätze) zählen als schon vorhanden – ab 12/2026 gilt nur N2F
      const abgleich = N2F.abgleichen(bericht, zustand.daten.auslagen, zustand.daten.einsaetze.filter(e => e.datum && tagIstHistorie(e.datum)));
      n2fErgebnis = { bericht, abgleich, geteilt };
      const neu = abgleich.filter(a => !a.vorhanden);
      $('#n2fTitel').textContent = `N2F-Abrechnung Nr. ${bericht.nr}${bericht.titel ? ' – ' + bericht.titel : ''}${vonSeite ? ' (aus der N2F-Seite)' : ''}`;
      const wo = vonSeite ? 'in N2F' : 'im PDF';
      $('#n2fInfo').innerHTML = `${bericht.posten.length} Belege, Summe ${fmtEur(bericht.summe)}` +
        (bericht.stimmig ? ` <span class="pos">✓ stimmt mit der Gesamtsumme ${wo} überein</span>` : ` <span class="neg">⚠ Gesamtsumme ${wo}: ${bericht.gesamt ? fmtEur(bericht.gesamt.brutto) : 'nicht gefunden'} – bitte prüfen</span>`) +
        `<br><b>${neu.length} neu</b>, ${abgleich.length - neu.length} bereits vorhanden.` +
        (!neu.length ? '' : geteilt ? `<br><label>Bezahlt im Monat <select id="n2fMonat">${n2fMonatsliste()}</select></label>`
          : ` Die neuen Belege kommen in den Monat <b>${MONATE[zustand.monat - 1]} ${zustand.jahr}</b> (dort bezahlt).`);
      $('#n2fTabelle').innerHTML = `<thead><tr><th class="l">Datum</th><th class="l">#</th><th class="l">Kategorie</th><th class="l">Beschreibung</th><th class="l">Kostenstelle / Auftrag</th><th>Brutto</th><th class="l">Status</th></tr></thead><tbody>` +
        abgleich.map(({ posten: p, vorhanden, grund, warnung }) => `<tr class="${vorhanden ? (warnung ? 'warnzeile' : 'grau') : 'neu'}"><td class="l">${fmtDatum(p.datum)}${p.datum.slice(2, 4)}</td><td class="l">${p.nr}</td><td class="l">${esc(p.kategorie)}</td><td class="l">${esc(p.beschreibung)}${p.zusatz ? `<div class="klein">${esc(p.zusatz)}</div>` : ''}</td>` +
          `<td class="l">${esc([p.kostenstelle, p.auftrag || p.aufwandskonto].filter(Boolean).join(' / '))}</td><td>${fmtEur(p.brutto) || '0,00 €'}</td><td class="l">${vorhanden ? esc(grund) : '<b>neu</b>'}${N2F.istAuslandszulage(p) ? ' · <span class="badge">→ Lohnabrechnung 677</span>' : ''}${N2F.istVerpflegung(p) ? ' · <span class="badge">→ Reisekosten</span>' : ''}</td></tr>`).join('') + '</tbody>';
      $('#btnN2fUebernehmen').textContent = neu.length ? `${neu.length} neue Belege übernehmen` : 'Nichts Neues';
      $('#btnN2fUebernehmen').disabled = !neu.length;
      n2fDlg.showModal();
    }
  }
  $('#btnN2fUebernehmen').addEventListener('click', () => {
    const { bericht, abgleich } = n2fErgebnis;
    // alle Belege dieser N2F-Abrechnung gehören in den gerade geöffneten Monat – dort werden sie bezahlt (unabhängig vom Belegdatum)
    const monat = monatsSchluessel(zustand.jahr, zustand.monat);
    const neu = abgleich.filter(a => !a.vorhanden).map(a => ({ ...N2F.alsAuslage(bericht, a.posten), monat }));
    zustand.daten.auslagen.push(...neu);
    n2fDlg.close(); geaendert(); zeichnen();
    meldung(`${neu.length} Belege aus N2F in ${MONATE[zustand.monat - 1]} ${zustand.jahr} übernommen.`, 'gut');
  });
  $('#btnN2fAbbrechen').addEventListener('click', () => n2fDlg.close());

  // ----- „Teilen“ am Handy: die PDF aus der N2F-App landet über sw.js im Zwischenspeicher und wird hier eingelesen -----
  const TEILEN_SPEICHER = 'abrechnung-geteilt';   // gleicher Name wie in sw.js
  /** Auswahl des Zahlmonats: drei Monate vor bis zwei nach dem geöffneten Monat, soweit es Daten dafür gibt */
  function n2fMonatsliste() {
    let h = '';
    for (let i = -3; i <= 2; i++) {
      const d = new Date(zustand.jahr, zustand.monat - 1 + i, 1), j = d.getFullYear(), m = d.getMonth() + 1;
      if (zustand.daten.jahre[j]) h += `<option value="${monatsSchluessel(j, m)}"${i ? '' : ' selected'}>${MONATE[m - 1]} ${j}</option>`;
    }
    return h;
  }
  function n2fMonatOeffnen(key) {
    const [j, m] = key.split('-').map(Number);
    if (zustand.daten.jahre[j]) { zustand.jahr = j; zustand.monat = m; }
    zustand.ansicht = 'monat'; zustand.reiter = 'reise'; zeichnen();
  }
  $('#n2fInfo').addEventListener('change', ev => { if (ev.target.id === 'n2fMonat') n2fMonatOeffnen(ev.target.value); });
  async function geteiltEinlesen() {
    if (!('caches' in window) || !zustand.daten) return;
    if (new URLSearchParams(location.search).has('geteilt')) history.replaceState(null, '', location.pathname);
    if (!(await caches.has(TEILEN_SPEICHER))) return;
    const c = await caches.open(TEILEN_SPEICHER), dateien = [];
    for (const k of await c.keys()) dateien.push(new File([await (await c.match(k)).blob()], decodeURIComponent(k.url.split('/').pop()), { type: 'application/pdf' }));
    await caches.delete(TEILEN_SPEICHER);
    for (const datei of dateien) {
      try {
        meldung('Geteilte PDF wird gelesen …');
        if (await StempelkartePdf.istStempelkarte(datei)) { await stempelkarteEinlesen(datei); continue; }
        const bericht = await N2F.lesen(datei);
        n2fMonatOeffnen(bericht.monat || monatsSchluessel(zustand.jahr, zustand.monat));
        n2fZeigen(bericht, true);
        await new Promise(ok => n2fDlg.addEventListener('close', ok, { once: true }));   // mehrere PDFs nacheinander
      } catch (e) { alert(`„${datei.name}“: ${e.message}`); }
    }
  }

  // =====================================================================
  // Alle Fenster (dialog.dialog) an der Titelzeile verschiebbar machen.
  // Die Position bleibt erhalten, solange die App offen ist; Doppelklick auf den Titel = zurück zur Mitte.
  // =====================================================================
  function verschiebbarMachen(d) {
    const griff = d.querySelector('h2'); if (!griff) return;
    griff.classList.add('griff');
    griff.title = 'Zum Verschieben ziehen · Doppelklick: zurück zur Mitte';
    let start = null;
    const setze = (x, y) => {
      const w = d.offsetWidth;
      x = Math.min(Math.max(x, 80 - w), window.innerWidth - 80);   // immer ein Stück sichtbar lassen
      y = Math.min(Math.max(y, 0), window.innerHeight - 40);
      Object.assign(d.style, { margin: '0', left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    };
    griff.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      const r = d.getBoundingClientRect();
      start = { x: ev.clientX, y: ev.clientY, l: r.left, t: r.top };
      griff.setPointerCapture(ev.pointerId); ev.preventDefault();
    });
    griff.addEventListener('pointermove', ev => { if (start) setze(start.l + ev.clientX - start.x, start.t + ev.clientY - start.y); });
    const ende = () => { start = null; };
    griff.addEventListener('pointerup', ende);
    griff.addEventListener('pointercancel', ende);
    griff.addEventListener('dblclick', () => { for (const p of ['margin', 'left', 'top', 'right', 'bottom']) d.style[p] = ''; });
  }
  document.querySelectorAll('dialog.dialog').forEach(verschiebbarMachen);

  // =====================================================================
  // Start
  // =====================================================================
  (async function start() {
    if (!Speicher.unterstuetzt()) {
      $('#inhalt').innerHTML = '<section class="leer"><h1>Browser nicht unterstützt</h1><p>Bitte Microsoft Edge oder Google Chrome verwenden.</p></section>';
      return;
    }
    // Auf dem eigenen PC: Daten sofort laden, gespeichert wird automatisch über den lokalen Server
    if (Speicher.lokal) {
      $('#btnOeffnen').hidden = true;   // auf dem eigenen PC liegen die Daten immer im Ordner "daten" – keine Auswahl nötig
      try { laden(await Speicher.lokalLaden(), 'daten (auf diesem PC)'); }
      catch (e) { $('#inhalt').innerHTML = `<section class="leer"><h1>Daten nicht gefunden</h1><p>${esc(e.message)}</p></section>`; return; }
      svJahresPruefung();   // im neuen Jahr: Beitragsbemessungsgrenzen und Beitragssätze von der TK holen
      return;
    }
    if (Speicher.onedrive) {   // Web-Version auf Laptop, iPad, Handy
      $('#btnOeffnen').hidden = true;
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* dann fehlt nur das Teilen */ });
      let hinweis = '';
      try {
        if (await OneDrive.rueckkehr() === 'fenster') { $('#inhalt').innerHTML = '<section class="leer"><h1>Angemeldet</h1><p>Dieses Fenster kann geschlossen werden.</p></section>'; return; }
        if (OneDrive.angemeldet()) {
          $('#inhalt').innerHTML = '<section class="leer"><p>Daten werden aus OneDrive geladen …</p></section>';
          const daten = await OneDrive.laden();
          $('#btnAbmelden').hidden = false;
          laden(daten, 'OneDrive');
          geteiltEinlesen().catch(e => alert('Teilen: ' + e.message));
          return;
        }
      } catch (e) { hinweis = e.message; }
      $('#inhalt').innerHTML = `<section class="leer"><h1>Abrechnung</h1>${hinweis ? `<p class="warn">${esc(hinweis)}</p>` : ''}
        <p>Melde dich mit deinem privaten Microsoft-Konto an. Deine Daten bleiben in deinem OneDrive.</p>
        <p><button class="knopf primaer gross" id="btnMsAnmelden">Mit Microsoft anmelden</button></p>
        <p><label><input type="checkbox" id="msMerken"> Auf diesem Gerät angemeldet bleiben (nur auf eigenen Geräten)</label></p>
        ${OneDrive.angemeldet() ? '<p><button class="knopf" id="btnNochmal">Noch einmal laden</button></p>' : ''}</section>`;
      $('#btnMsAnmelden').addEventListener('click', () => OneDrive.anmelden($('#msMerken').checked).catch(e => alert('Anmeldung nicht möglich: ' + e.message)));
      if ($('#btnNochmal')) $('#btnNochmal').addEventListener('click', () => location.reload());
      return;
    }
    const h = await Speicher.letzterOrdner();
    if (h) {
      $('#inhalt').innerHTML = `<section class="leer"><h1>Willkommen zurück</h1><p>Zuletzt verwendet: Ordner „${esc(h.name)}“</p>
        <button class="knopf primaer gross" id="btnWeiter">Weiter mit „${esc(h.name)}“</button></section>`;
      $('#btnWeiter').addEventListener('click', () => ordnerOeffnen(h));
    }
  })();
})();
