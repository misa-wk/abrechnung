/*
 * Lohnabrechnung eines Monats im Aufbau der Firmenabrechnung (LOGA).
 *
 * Regeln (geprüft am echten Beleg November 2026, alle Beträge centgenau außer SZF/BSL, siehe unten):
 *  - Stunden und Zuschläge kommen aus der Stempelkarte des VORMONATS (Abrechnung immer einen Monat später).
 *  - Stundensatz = Stundenlohn aus den Voreinstellungen (Monatsgehalt / 174 Std.).
 *    300 bezahlte Überstunden 100 % · 331 = Stempelkarte 301 (25 %) · 332 = 302 (50 %) · 314 = 309 (Nacht 19–20 Uhr, 30 %)
 *    31F = 310 (Nacht 20–6 Uhr, 30 %) · 315 = 311 (Nachtmehrarbeit 20 %) · 310 = 320 (Sonntag 50 %)
 *    322 = Feiertag an arbeitsfreiem Tag (100 %) · 325 = Feiertag an Werktag sowie Oster-/Pfingstsonntag, Weihnachten (150 %)
 *  - Erfolgsbeteiligung 254 = Ist-Anwesenheit (inkl. Urlaub) / Soll-Stunden des Vormonats × Erfolgswert.
 *  - Steuerfrei (§ 3b EStG) je Stunde höchstens: Nacht 25 %, Sonntag 50 %, Feiertag 125 % (25./26.12. und 1.5.: 150 %)
 *    des Grundlohns = (Gehalt + VWL + Auslandszulage + 314 + 315) / Monatsstunden (max. 50 €/Std.), Höchstbetrag je Stunde
 *    auf Cent gerundet; Nachtzuschläge 31F + 315 gemeinsam. Damit sind BSL/LSt/Soli/Auszahlung 11/2026 centgenau.
 *  - RV/AV: Beitrag AN = Bemessung × halber Satz. Freiwillige KV/PV: AN = Gesamtbeitrag − AG-Hälfte (je gerundet).
 *  - Einmalzahlungen (Urlaubs-/Weihnachtsgeld): Lohnsteuer als sonstiger Bezug (Jahreshochrechnung),
 *    SV nur bis zur anteiligen Jahres-Beitragsbemessungsgrenze.
 * Alle Beträge in Euro.
 */
(function (global) {
  'use strict';

  const rd = x => { const s = x < 0 ? -1 : 1; return s * Math.round(Math.abs(x) * 100 + 1e-7) / 100; };
  const cent = x => Math.round(x * 100);
  const TEXT = {
    '102': 'Außertarifliches Grundgehalt (JLL)', '241': 'pauschale Rufbereitschaft (JLL)', '254': 'Erfolgsbeteiligung (JLL)',
    '300': 'Mehrarbeitsstunden (JLL)', '310': 'Sonntagsarbeit 50% (50% frei) (JLL)', '314': 'Nachtarbeit 30% (JLL)',
    '315': 'Nachtmehrarbeit 20% 20,00 % (JLL)', '31F': 'Nachtarbeit 30% (25%frei) (JFL)', '331': 'Mehrarbeitszuschlag 25% Mo-Fr (JLL)',
    '332': 'Mehrarbeitszuschlag 50% Mo-Fr (JLL)', '322': 'Feiertagszuschlag 100%', '325': 'Feiertagszuschlag 150%',
    '677': 'Auslandszulage (JLL)', '702': 'Urlaubsgeld (JEE)', '703': 'Weihnachtsgeld (JEE)', '200': 'AG-Anteil zur Vermögensbildung (JLL)'
  };

  /**
   * @param e.jahr, e.monat
   * @param e.v     Voreinstellungen des Abrechnungsmonats
   * @param e.std   Stunden des Vormonats { bezahlt, l301, l302, l309, l310, l311, l320, l322, l325, l325voll, istAnw, sollStd }
   * @param e.ein   Monatseingaben { rufbereitschaft, erfolgswert, einmal:[{la,text,betrag}], nettoBezug }
   * @param e.auslandszulage, e.reisekosten, e.auslagen  (Beträge des Abrechnungsmonats)
   * @param e.ytd   Werte der Vormonate desselben Jahres { bsl, bse, brr, ber, kvb, kve }
   */
  function berechne(e) {
    const v = e.v || {}, s = e.std || {}, ein = e.ein || {}, ytd = Object.assign({ bsl: 0, bse: 0, brr: 0, ber: 0, kvb: 0, kve: 0 }, e.ytd);
    const hinweise = [];
    const SL = Number(v.stundenlohn) || 0;
    const zeilen = []; let nr = 0;
    const neu = (lohnart, bezeichnung, betrag, extra) => { const z = Object.assign({ zeile: ++nr, lohnart, bezeichnung, betrag }, extra || {}); zeilen.push(z); return z; };
    const bezug = []; // Zeilen im Gesamtbrutto
    const b = (la, betrag, extra) => { if (!betrag) return null; const z = neu(la, TEXT[la] || la, rd(betrag), extra); bezug.push(z); return z; };
    const std = (la, h, prozent) => h ? b(la, h * SL * prozent, { zeit: h, einheit: 'Std.', faktor: SL }) : null;

    // ---- Bezüge ----
    b('102', Number(v.monatsgehalt) || 0);
    b('241', Number(ein.rufbereitschaft) || 0);
    if (ein.erfolgswert && s.sollStd) b('254', s.istAnw / s.sollStd * ein.erfolgswert, { zeit: s.istAnw, einheit: 'Std.', faktor: Number(ein.erfolgswert) });
    const z300 = std('300', s.bezahlt, 1);
    const z310 = std('310', s.l320, 0.5);
    const z314 = std('314', s.l309, 0.3);
    const z315 = std('315', s.l311, 0.2);
    const z31F = std('31F', s.l310, 0.3);
    std('331', s.l301, 0.25);
    std('332', s.l302, 0.5);
    const z322 = std('322', s.l322, 1);
    const z325 = std('325', s.l325, 1.5);
    if (s.l380) hinweise.push(`Stempelkarte: ${s.l380} Std. Code 380 (0–4 Uhr) – auf der LOGA-Abrechnung noch nicht vorgekommen, nicht berechnet.`);
    if (z322 || z325) hinweise.push('Feiertagszuschläge: Lohnart und Text in LOGA noch nicht durch eine Firmenabrechnung bestätigt.');
    const az = Number(e.auslandszulage) || 0;
    b('677', az);
    const einmal = (ein.einmal || []).filter(x => Number(x.betrag));
    for (const x of einmal) { const z = b(x.la || '650', Number(x.betrag)); if (z && x.text) z.bezeichnung = x.text; }
    b('200', Number(v.vwlArbeitgeber) || 0);
    if (z300 && !SL) hinweise.push('Kein Stundenlohn in den Voreinstellungen hinterlegt.');

    const BRG = rd(bezug.reduce((a, z) => a + z.betrag, 0));
    const BSE = rd(einmal.reduce((a, x) => a + Number(x.betrag), 0));

    // ---- steuer- und SV-freie Zuschläge (§ 3b EStG) ----
    // Grundlohn je Stunde = (Gehalt + VWL + Auslandszulage + Nachtzuschläge 314/315) / Monatsstunden;
    // Höchstbetrag je Stunde auf Cent gerundet (so rechnet LOGA – am Beleg 11/2026 centgenau nachvollzogen)
    const monatsStd = (Number(v.wochenstunden) || 40) * 4.35;
    const grundlohn = ((Number(v.monatsgehalt) || 0) + (Number(v.vwlArbeitgeber) || 0) + az + (z314 ? z314.betrag : 0) + (z315 ? z315.betrag : 0)) / monatsStd;
    const bt = z => z ? z.betrag : 0;
    const frei = gl => {
      const proStd = p => rd(p * gl);
      return {
        nacht: rd(Math.min(bt(z31F) + bt(z315), s.l310 * proStd(0.25))),   // Nachtzuschläge werden gemeinsam bis zum Höchstbetrag frei gestellt
        sonntag: rd(Math.min(bt(z310), s.l320 * proStd(0.5))),
        feiertag: rd(Math.min(bt(z322), s.l322 * proStd(1.25)) +
          Math.min(bt(z325), (s.l325 - (s.l325voll || 0)) * proStd(1.25) + (s.l325voll || 0) * proStd(1.5)))
      };
    };
    const f50 = frei(Math.min(grundlohn, 50)), f25 = frei(Math.min(grundlohn, 25));
    const FREI = rd(f50.nacht + f50.sonntag + f50.feiertag);
    // SZF wie auf dem Beleg: steuerfreier Betrag über die schon als "frei" bezeichneten Lohnarten 31F und 310 hinaus
    const SZF = rd(FREI - Math.min(bt(z31F), f50.nacht) - f50.sonntag);
    // steuerfrei, aber SV-pflichtig (Grundlohn über 25 €/Std.) – bei den Nachtzuschlägen weist die Firma 0 aus (Beleg 11/2026)
    const SZS = rd((f50.sonntag + f50.feiertag) - (f25.sonntag + f25.feiertag));
    const BSL = rd(BRG - BSE - FREI);

    // ---- Sozialversicherung ----
    const bbgRv = (Number(v.ostdeutschland) === 1 ? Number(v.bbgRvOst) : Number(v.bbgRvWest)) || Number(v.bbgRvWest) || 0;
    const bbgKv = Number(v.bbgKvPv) || 0;
    const svLfd = BSL + SZS;
    const BRR = rd(Math.min(svLfd, bbgRv / 12));
    const KVB = rd(Math.min(svLfd, bbgKv / 12));
    const BER = BSE ? rd(Math.max(0, Math.min(BSE, bbgRv / 12 * e.monat - (ytd.brr + BRR) - ytd.ber))) : 0;
    const KVE = BSE ? rd(Math.max(0, Math.min(BSE, bbgKv / 12 * e.monat - (ytd.kvb + KVB) - ytd.kve))) : 0;
    const halb = (basis, satz) => rd(basis * satz / 200);
    const RAN = halb(BRR, v.rvSatz), REN = halb(BER, v.rvSatz), AAN = halb(BRR, v.avSatz), AEN = halb(BER, v.avSatz);
    const kvBasis = KVB + KVE;
    const anTeil = (satzGesamt, satzAG) => rd(rd(kvBasis * satzGesamt / 100) - rd(kvBasis * satzAG / 100));
    const KFP = anTeil(v.kvSatz, v.kvSatz / 2);
    const KZF = anTeil(v.kvZusatzSatz, v.kvZusatzSatz / 2);
    const pvZuschlag = Number(v.kinderlos) === 1 ? 0.6 : 0;
    const PFP = anTeil(Number(v.pvSatz) + pvZuschlag, v.pvSatz / 2);

    // ---- Lohnsteuer (amtlicher Programmablaufplan) ----
    let pj = e.jahr;
    if (!global.Lohnsteuer.hatJahr(pj)) { pj = global.Lohnsteuer.letztesJahr(); hinweise.push(`Lohnsteuer: Programmablaufplan ${e.jahr} ist noch nicht hinterlegt – vorläufig mit ${pj} gerechnet.`); }
    const stkl = Number(v.steuerklasse) || 1;
    const faktor = Number(v.faktor) || 1;
    const ls = global.Lohnsteuer.berechne({
      jahr: pj, LZZ: 2, STKL: stkl, af: stkl === 4 && faktor !== 1 ? 1 : 0, f: faktor, ZKF: Number(v.kinderfreibetraege) || 0,
      R: Number(v.kirchensteuerSatz) > 0 ? 1 : 0, RE4: cent(BSL), KVZ: Number(v.kvZusatzSatz) || 0, PVZ: pvZuschlag ? 1 : 0, PKV: 0,
      SONSTB: cent(BSE), JRE4: cent(ytd.bsl + BSL * (13 - e.monat) + ytd.bse)
    });
    const LST = ls.LSTLZZ / 100, LSE = ls.STS / 100, SOZ = (ls.SOLZLZZ + ls.SOLZS) / 100;
    const kiSatz = Number(v.kirchensteuerSatz) || 0;
    const KIS = kiSatz ? rd(ls.BK / 100 * kiSatz / 100) + rd(ls.BKS / 100 * kiSatz / 100) : 0;

    const GSN = rd(BRG - LST - LSE - SOZ - KIS - RAN - REN - AAN - AEN);
    const VLA = rd((Number(v.vwlArbeitgeber) || 0) + (Number(v.vwlArbeitnehmer) || 0));
    const netto800 = Number(ein.nettoBezug) || 0;
    const AZB = rd(GSN - KFP - KZF - PFP - VLA + netto800);

    // ---- Summen- und Abzugszeilen (Reihenfolge wie Firmenabrechnung) ----
    neu('SVT', 'Sozialversicherungstage', null, { zeit: 30, einheit: 'Tage' });
    neu('STT', 'Steuertage', null, { zeit: 30, einheit: 'Tage' });
    neu('BRG', 'Gesamtbrutto', BRG, { formelZeilen: bezug.map(z => z.zeile) });
    neu('BSL', 'Steuerbrutto, laufende Bezüge', BSL);
    if (BSE) neu('BSE', 'Steuerbrutto, sonstige Bezüge', BSE);
    if (SZS) neu('SZS', 'St-frei, SV-pfl. SFN-Zuschläge', SZS);
    if (SZF) neu('SZF', 'Steuerfreie Sonn- / Feiertag + Nacht-Zuschläge', SZF);
    neu('LST', 'Lohnsteuer aus monatlichen Bezügen', -LST);
    if (LSE) neu('LSE', 'Lohnsteuer aus sonstigen Bezügen', -LSE);
    if (SOZ) neu('SOZ', 'Solidaritätszuschlag', -SOZ);
    if (KIS) neu('KIS', 'Kirchensteuer', -KIS);
    neu('BRR', 'Rentenversicherungsbrutto', BRR);
    if (BER) neu('BER', 'Rentenversicherungsbrutto Einmalbezüge', BER);
    neu('RAN', 'Rentenversicherung AN [voller Beitrag]', -RAN);
    if (REN) neu('REN', 'Rentenversicherung AN Einmalbezug [voller Beitrag]', -REN);
    neu('AAN', 'Arbeitslosenversicherung AN [voller Beitrag]', -AAN);
    if (AEN) neu('AEN', 'Arbeitslosenversicherung AN Einmalbezug [voller Beitrag]', -AEN);
    neu('GSN', 'Gesetzliches Netto', GSN);
    if (netto800) neu('800', 'Sonstiger Netto-Bezug', netto800);
    neu('KFP', 'Freiwillige Krankenversicherung AN [kv-freiw.]', -KFP);
    neu('KZF', 'Freiw. Krankenversicherung Zusatzbeitrag AN [kv-freiw.]', -KZF);
    neu('PFP', 'Freiwillige Pflegeversicherung AN [voller Beitrag]', -PFP);
    if (VLA) neu('VLA', 'VL Allgemein', -VLA);
    neu('AZB', 'Auszahlungsbetrag', AZB);
    // nicht auf der Verdienstabrechnung: über N2F erstattet
    if (e.reisekosten) neu('', 'Reisekosten', rd(e.reisekosten));
    if (e.auslagen) neu('', 'Auslagen', rd(e.auslagen));

    return {
      zeilen, hinweise, berechnet: true,
      summen: { BRG, BSL, BSE, SZF, SZS, BRR, BER, KVB, KVE, LST, LSE, SOZ, KIS, RAN, REN, AAN, AEN, GSN, KFP, KZF, PFP, VLA, AZB, grundlohn: rd(grundlohn) }
    };
  }

  global.Lohnabrechnung = { berechne };
})(window);
