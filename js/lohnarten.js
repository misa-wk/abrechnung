/*
 * Lohnarten-Kataloge nach den Verdienstabrechnungen der Firma (Firma).
 * Die Firma hat das Lohnabrechnungssystem gewechselt:
 *   – PAISY  bis Abrechnungsmonat 07/2025 (Belege 01–07/2025)
 *   – LOGA   ab  Abrechnungsmonat 08/2025 (Belege 08/2025–11/2026; Hinweis auf der Abrechnung 08/2025)
 * Reihenfolge, Lohnart-Schlüssel und Texte entsprechen der jeweiligen Firmenabrechnung.
 *
 *  art:    bezug | info | summe | abzug | netto | auszahlung
 *  codes:  Schlüssel, unter denen die alte Excel diese Lohnart geführt hat (Standard: [la])
 *  excel:  Muster für die Bezeichnung in der alten Excel (für Zeilen mit falschem/fehlendem Schlüssel)
 *  belegt: false = in den vorliegenden Firmenabrechnungen (2025/2026) nicht vorgekommen – Text unbestätigt
 *  belegt2015: true = Text durch die eingescannten PAISY-Abrechnungen 2015 bestätigt
 *  belegt2014: true = nur in den eingescannten PAISY-Abrechnungen 2014 (859/861 freiwillige KV, 325 direkt)
 *  belegt2012: true = nur in den eingescannten PAISY-Abrechnungen 2011/2012 (Tarifgehalt, Zulagen 350, 500 Auslösung, 659,
 *                    2011 auch 420 Urlaubsgeld, 452 Unfall, 640 Weihnachtsgeld, 722/737 davon Einmal;
 *                    2009 665 ERA-Strukturkomponente, 760/790 Kranken-/Pflegeversicherung als Pflichtversicherung; 2008 607 Pensionskasse; 2007 228 Korrektur Entgelt;
 *                    2006 480 unbez. Kranktage, 664 Tarifl. Erhöhungsbetrag, 761/791 KV/PV davon Einmal;
 *                    2005 661 Bereitschaft; 2002 475 Unbezahlte Fehlzeiten; 2001 580 Zuschuss Krankengeld;
 *                    1998 202 Freiw. Zulage, 483 Tage vor Eintritt/nach Austritt, 550 Fahrgeld)
 *                    – nach 2012 keine leeren Zeilen
 */
(function (global) {
  'use strict';

  const STICHTAG_LOGA = '2025-08';

  const PAISY = [
    { la: '001', text: 'wöchentl. Arbeitszeit', art: 'info' },
    { la: '002', text: 'Durchschn. f. Folgemonat', art: 'info', belegt2012: true },
    { la: '058', text: 'Resturlaub', art: 'info' },
    { la: '059', text: 'davon Vorjahr', art: 'info' },
    { la: '200', text: 'Tarifgehalt', art: 'bezug', belegt2012: true },
    { la: '201', text: 'Tarifl. Leistungszulage', art: 'bezug', belegt2012: true },
    { la: '202', text: 'Freiw. Zulage', art: 'bezug', belegt2012: true },
    { la: '210', text: 'Gehalt', art: 'bezug' },
    { la: '219', text: 'Gesamtentgelt', art: 'info' },
    { la: '228', text: 'Korrektur Entgelt', art: 'bezug', belegt2012: true },
    { la: '229', text: 'Entgeltkürzung', art: 'bezug', belegt: false },
    { la: '299', text: 'MA-Grundvergütung', art: 'bezug' },
    { la: '301', text: 'Mehrarbeitszuschlag', art: 'bezug' },
    { la: '302', text: 'Mehrarbeitszuschlag', art: 'bezug' },
    { la: '309', text: 'Nachtzuschl. 19-20 Uhr', art: 'bezug' },
    { la: '310', text: 'Nachtarbeit 30%', art: 'bezug' },
    { la: '311', text: 'Nachtmehrarbeit 20%', art: 'bezug' },
    { la: '320', text: 'Sonntagszuschlag 50%', art: 'bezug' },
    { la: '322', text: 'Feiertagszuschlag 100%', art: 'bezug' },
    { la: '323', text: 'Feiertagszuschlag 50%', art: 'bezug' },
    { la: '325', text: 'Feiertagszuschlag 150%', art: 'bezug', belegt2014: true },
    { la: '332', text: 'Auslandszulage', art: 'bezug' },
    // 2012: Lohnart 350 mehrfach (Höhen- und Schmutzzulagen) – Zuordnung über den Text
    { la: '350', id: '350H25', text: 'Höhenzulage > 25 m', art: 'bezug', excel: /^Höhenzulage > 25 m$/, belegt2012: true },
    { la: '350', id: '350H50', text: 'Höhenzulage > 50 m', art: 'bezug', excel: /^Höhenzulage > 50 m$/, belegt2012: true },
    { la: '350', id: '350H75', text: 'Höhenzulage > 75 m', art: 'bezug', excel: /^Höhenzulage > 75 m$/, belegt2012: true },
    { la: '350', id: '350H100', text: 'Höhenzulage > 100 m', art: 'bezug', excel: /^Höhenzulage > 100 m$/, belegt2012: true },
    { la: '350', id: '350H150', text: 'Höhenzulage > 150 m', art: 'bezug', excel: /^Höhenzulage > 150 m$/, belegt2012: true },
    { la: '350', id: '350S', text: 'Schmutzzulage', art: 'bezug', excel: /^Schmutzzulage$/, belegt2012: true },
    { la: '391', text: 'STPFL. Teil Nachtarbeit', art: 'bezug' },
    { la: '400', text: 'MA-Durchschnitt Urlaub', art: 'bezug' },
    { la: '450', text: 'MA-Durchschnitt Krank', art: 'bezug', belegt2015: true },
    { la: '480', text: 'Unbez. Kranktage', art: 'info', belegt2012: true },
    { la: '475', text: 'Unbezahlte Fehlzeiten', art: 'info', belegt2012: true },
    { la: '580', text: 'Zuschuss Krankengeld', art: 'bezug', belegt2012: true },
    { la: '483', text: 'Tage vor Eintritt/nach Austritt', art: 'info', belegt2012: true },
    { la: '452', text: 'MA-Durchschnitt Unfall', art: 'bezug', belegt2012: true },
    { la: '420', text: 'Jährliches Urlaubsgeld', art: 'bezug', belegt2012: true },
    { la: '425', text: 'Urlaubsgeld', art: 'bezug' },
    { la: '500', id: '500A', text: 'Auslösung (steuerpflichtig)', art: 'bezug', excel: /^Auslösung \(steuerpflichtig\)$/, belegt2012: true },
    { la: '500', text: 'Energiepreispauschale', art: 'bezug', belegt: false },
    { la: '502', text: 'Montage Ausland', art: 'bezug' },
    { la: '503', text: 'Übernachtungsrechnung', art: 'bezug', belegt2015: true },
    { la: '504', text: 'Übernachtung', art: 'bezug', belegt2015: true },
    { la: '505', text: 'Benzin', art: 'bezug' },
    { la: '508', text: 'Benzin und Material', art: 'bezug' },
    { la: '520', text: 'Reisekosten', art: 'bezug' },
    { la: '550', text: 'Fahrgeld', art: 'bezug', belegt2012: true },
    { la: '600', text: 'AG-Anteil Verm.-Bildung', art: 'bezug' },
    { la: '607', text: 'Pensionskasse', art: 'bezug', belegt2012: true },
    { la: '608', text: 'Pensionskasse', art: 'bezug', belegt2015: true },
    { la: '640', text: 'Weihnachtsgeld', art: 'bezug', belegt2012: true },
    { la: '641', text: 'Bonus', art: 'bezug', belegt2015: true },
    { la: '650', text: 'Sonderzahlung', art: 'bezug', belegt2015: true },
    { la: '659', text: 'Geldwerter Vorteil', art: 'bezug', belegt2012: true },
    { la: '661', text: 'Bereitschaft', art: 'bezug', belegt2012: true },
    { la: '664', text: 'Tarifl. Erhöhungsbetrag', art: 'bezug', belegt2012: true },
    { la: '665', text: 'ERA-Strukturkomponente', art: 'bezug', belegt2012: true },
    { la: '699', text: 'Gesamt-Brutto', art: 'summe' },
    { la: '705', text: 'Gesetzl. Gesamtbrutto', art: 'info' },
    { la: 'ST', text: 'ST-Brutto laufend', art: 'info', codes: [], excel: /^Steuer\s*-\s*Brutto$/ },
    { la: '710', text: 'Lohnsteuer', art: 'abzug' },
    { la: '720', text: 'Jahresausgleich Lohnsteuer', art: 'abzug', belegt2015: true },
    { la: '722', text: 'davon Einmal (Lohnsteuer)', art: 'abzug', belegt2012: true },
    { la: '734', text: 'Soli-Zuschlag', art: 'abzug' },
    { la: '737', text: 'Soli davon Einmal', art: 'abzug', belegt2012: true },
    { la: '743', text: 'Soli-Jahresausgleich', art: 'abzug', belegt2015: true },
    { la: '760', text: 'Krankenversicherung', art: 'abzug', belegt2012: true },
    { la: '761', text: 'KV davon Einmal', art: 'abzug', codes: ['761', '762'], belegt2012: true },
    { la: '770', text: 'Rentenversicherung', art: 'abzug' },
    { la: '772', text: 'davon Eb Rv (Einmalbezug)', art: 'abzug', codes: ['771', '772'] },
    { la: '780', text: 'Arbeitslosenversicherung', art: 'abzug' },
    { la: '782', text: 'davon Eb Av (Einmalbezug)', art: 'abzug', codes: ['781', '782'] },
    { la: '790', text: 'Pflegeversicherung', art: 'abzug', belegt2012: true },
    { la: '791', text: 'PV davon Einmal', art: 'abzug', codes: ['791', '792'], belegt2012: true },
    { la: '899', text: 'Netto', art: 'netto' },
    { la: '900', text: 'Gesetzliches Netto', art: 'info' },
    { la: '800', text: 'Vorschuss', art: 'abzug', belegt2015: true },
    { la: '805', text: 'Sonstiger Bezug', art: 'bezug', belegt: false },
    { la: '809', text: 'KV AG-Zuschuss', art: 'bezug' },
    { la: '810', text: 'KV Abrechnung Krk', art: 'abzug' },
    { la: '829', text: 'Einhalt APK', art: 'abzug', belegt2015: true },
    { la: '846', text: 'Vermögensbildung', art: 'abzug' },
    { la: '859', text: 'Freiw. KV-Beitrag', art: 'abzug', belegt2014: true },
    { la: '861', text: 'AG-Anteil freiw. KV', art: 'bezug', belegt2014: true },
    { la: '885', text: 'PV AG-Zuschuss', art: 'bezug' },
    { la: '890', text: 'PV Abführung Krk', art: 'abzug' },
    { la: '989', text: 'Summe pers. Be- u Ab', art: 'summe' },
    { la: '991', text: 'Übertrag aus Nachberechnung', art: 'bezug' },
    { la: '990', text: 'Übertrag auf lfd. Abrechnung', art: 'info' },
    { la: '995', text: 'Überweisung', art: 'auszahlung' }
  ];

  const LOGA = [
    { la: '102', text: 'Außertarifliches Grundgehalt (JLL)', art: 'bezug', excel: /^Außertarifliches Grundgehalt/ },
    { la: '241', text: 'pauschale Rufbereitschaft (JLL)', art: 'bezug', excel: /^pauschale Rufbereitschaft/ },
    { la: '254', text: 'Erfolgsbeteiligung (JLL)', art: 'bezug', excel: /^Erfolgsbeteiligung/ },
    { la: '300', text: 'Mehrarbeitsstunden (JLL)', art: 'bezug', excel: /^Mehrarbeitsstunden/ },
    { la: '310', text: 'Sonntagsarbeit 50% (50% frei) (JLL)', art: 'bezug', excel: /^Sonntags(zuschlag|arbeit)/ },
    { la: '314', text: 'Nachtarbeit 30% (JLL)', art: 'bezug', excel: /^Nachtarbeit 30% \(JLL\)/ },
    { la: '315', text: 'Nachtmehrarbeit 20% 20,00 % (JLL)', art: 'bezug', excel: /^Nachtmehrarbeit 20%/ },
    { la: '31F', text: 'Nachtarbeit 30% (25%frei) (JFL)', art: 'bezug', excel: /^Nachtarbeit (\(30%frei\)|30% \(25%frei\))/ },
    { la: '32F', text: 'Zuschlag Nachtschicht 30 % steuerfrei', art: 'bezug', belegt: false },
    { la: '331', text: 'Mehrarbeitszuschlag 25% Mo-Fr (JLL)', art: 'bezug', excel: /^Mehrarbeitszuschlag 25%/ },
    { la: '332', text: 'Mehrarbeitszuschlag 50% Mo-Fr (JLL)', art: 'bezug', excel: /^Mehrarbeitszuschlag 50%/ },
    { la: '322', text: 'Feiertagszuschlag 100%', art: 'bezug', excel: /^Feiertagszuschlag 100%/, belegt: false },
    { la: '325', text: 'Feiertagszuschlag 150%', art: 'bezug', excel: /^Feiertagszuschlag 150%/, belegt: false },
    { la: '36N', text: 'Ausgleich Urlaub (JLL)', art: 'bezug', excel: /^Ausgleich Urlaub/ },
    { la: '36O', text: 'Ausgleich Krank (JLL)', art: 'bezug', excel: /^Ausgleich Krank/ },
    { la: '677', text: 'Auslandszulage (JLL)', art: 'bezug', excel: /^Auslandszulage/ },
    { la: '702', text: 'Urlaubsgeld (JEE)', art: 'bezug', excel: /^Urlaubsgeld/ },
    { la: '703', text: 'Weihnachtsgeld (JEE)', art: 'bezug', excel: /^Weihnachtsgeld/ },
    { la: '200', text: 'AG-Anteil zur Vermögensbildung (JLL)', art: 'bezug', excel: /^AG-Anteil zur Vermögensbildung/ },
    { la: 'SVT', text: 'Sozialversicherungstage', art: 'info', nachSchluessel: true },
    { la: 'STT', text: 'Steuertage', art: 'info', nachSchluessel: true },
    { la: 'BRG', text: 'Gesamtbrutto', art: 'summe', nachSchluessel: true },
    { la: 'BSL', text: 'Steuerbrutto, laufende Bezüge', art: 'info', nachSchluessel: true },
    { la: 'BSE', text: 'Steuerbrutto, sonstige Bezüge', art: 'info', nachSchluessel: true },
    { la: 'SZS', text: 'St-frei, SV-pfl. SFN-Zuschläge', art: 'info', nachSchluessel: true },
    { la: 'SZF', text: 'Steuerfreie Sonn- / Feiertag + Nacht-Zuschläge', art: 'info', nachSchluessel: true },
    { la: 'LST', text: 'Lohnsteuer aus monatlichen Bezügen', art: 'abzug', nachSchluessel: true },
    { la: 'LSE', text: 'Lohnsteuer aus sonstigen Bezügen', art: 'abzug', nachSchluessel: true },
    { la: 'SOZ', text: 'Solidaritätszuschlag', art: 'abzug', nachSchluessel: true },
    { la: 'BRR', text: 'Rentenversicherungsbrutto', art: 'info', nachSchluessel: true },
    { la: 'BER', text: 'Rentenversicherungsbrutto Einmalbezüge', art: 'info', nachSchluessel: true },
    { la: 'RAN', text: 'Rentenversicherung AN [voller Beitrag]', art: 'abzug', nachSchluessel: true },
    { la: 'REN', text: 'Rentenversicherung AN Einmalbezug [voller Beitrag]', art: 'abzug', nachSchluessel: true },
    { la: 'AAN', text: 'Arbeitslosenversicherung AN [voller Beitrag]', art: 'abzug', nachSchluessel: true },
    { la: 'AEN', text: 'Arbeitslosenversicherung AN Einmalbezug [voller Beitrag]', art: 'abzug', nachSchluessel: true },
    { la: 'ZVM', text: 'Zusatzversorgung AN-Anteil steuer/svfrei', art: 'info', nachSchluessel: true },
    { la: 'GSN', text: 'Gesetzliches Netto', art: 'netto', nachSchluessel: true },
    { la: '800', text: 'Sonstiger Netto-Bezug', art: 'bezug', excel: /^(Vorschuss|Sonstiger Netto-Bezug)$/ },
    { la: 'KFP', text: 'Freiwillige Krankenversicherung AN [kv-freiw.]', art: 'abzug', nachSchluessel: true },
    { la: 'KZF', text: 'Freiw. Krankenversicherung Zusatzbeitrag AN [kv-freiw.]', art: 'abzug', nachSchluessel: true },
    { la: 'PFP', text: 'Freiwillige Pflegeversicherung AN [voller Beitrag]', art: 'abzug', nachSchluessel: true },
    { la: 'VLA', text: 'VL Allgemein', art: 'abzug', nachSchluessel: true },
    { la: 'ZVA', text: 'Zusatzversorgung', art: 'abzug', nachSchluessel: true },
    { la: 'AZR', text: 'Auszahlungskorrektur', art: 'abzug', nachSchluessel: true },
    { la: 'AZB', text: 'Auszahlungsbetrag', art: 'auszahlung', nachSchluessel: true }
  ];

  const SCHEMATA = {
    PAISY: { name: 'PAISY', titel: 'altes Abrechnungssystem PAISY, bis 07/2025', katalog: PAISY },
    LOGA: { name: 'LOGA', titel: 'Abrechnungssystem LOGA, ab 08/2025', katalog: LOGA }
  };

  // Excel-Zeilen, die es auf der Firmenabrechnung so nicht gibt – mit Erklärung
  const HINWEISE = {
    PAISY: { '325': 'ab 2015 auf der Firmenabrechnung als 322 Feiertagszuschlag 100% + 323 Feiertagszuschlag 50% (2014 noch als 325)' },
    LOGA: {}
  };

  function schemaFuer(jahr, monat) {
    const m = `${jahr}-${String(monat).padStart(2, '0')}`;
    return m >= STICHTAG_LOGA ? SCHEMATA.LOGA : SCHEMATA.PAISY;
  }

  /** Ordnet eine Abrechnungszeile (aus der Excel) der Lohnart der Firmenabrechnung zu – oder null */
  function zuordnen(z, schema) {
    const bez = (z.bezeichnung || '').trim();
    if (schema.name === 'PAISY') {
      // in der PAISY-Zeit hat die Excel die Schlüssel der Firma verwendet
      return schema.katalog.find(k => k.excel && k.excel.test(bez)) ||
        schema.katalog.find(k => (k.codes || [k.la]).includes(z.lohnart)) || null;
    }
    return schema.katalog.find(k => k.excel && k.excel.test(bez)) ||
      schema.katalog.find(k => k.nachSchluessel && k.la === z.lohnart) || null;
  }
  const hinweis = (schema, z) => (HINWEISE[schema.name] || {})[z.lohnart] || '';

  global.Lohnarten = { STICHTAG_LOGA, schemaFuer, zuordnen, hinweis, SCHEMATA };
})(window);
