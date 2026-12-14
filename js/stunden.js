/*
 * Stundenberechnung eines Arbeitstages (Pause, Ist, Mehrarbeit, Gleitzeit, Lohnarten-Stunden).
 * Übertragen aus dem VBA-Makro "Stunden_Stempelkarte_neu_berechnen" der Excel-Datei
 * (gültig ab 10.02.2025). Abweichungen vom Makro sind mit "KORREKTUR" markiert.
 *
 * Ein Tag hat die Form:
 *   { datum:'2026-11-23', an1:'05:30', ab1:'19:00', an2, ab2, an3, ab3 …, abw:'FT'|'UR'|'Km'|'Y'|'BF'|'SU'|'GZ',
 *     korrekturen:{ pause, gleitzeit, gzKonto, '301','302','309','310','311','320','322','325','380' } }
 * Uhrzeiten als "HH:MM"; "24:00" = Arbeitsende um Mitternacht.
 */
(function (global) {
  'use strict';

  const OHNE_SOLL = ['FT', 'UR', 'Km', 'BF', 'SU'];

  function minuten(hhmm) {
    if (!hhmm) return null;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }
  function wochentag(datum) { // 1 = Montag … 7 = Sonntag
    const d = new Date(datum + 'T12:00:00');
    return ((d.getDay() + 6) % 7) + 1;
  }
  function plusTage(datum, n) {
    const d = new Date(datum + 'T12:00:00'); d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function ostersonntag(jahr) {
    const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
    return `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
  }
  // Ostersonntag, Pfingstsonntag, 1. und 2. Weihnachtstag (Zuschlag 150 % auch am Wochenende)
  function istOPW(datum) {
    const j = Number(datum.slice(0, 4)), o = ostersonntag(j);
    return datum === o || datum === plusTage(o, 49) || datum === `${j}-12-25` || datum === `${j}-12-26`;
  }
  // Minuten eines Zeitblocks innerhalb des Fensters [von, bis] (in Minuten seit 0 Uhr)
  function imFenster(an, ab, von, bis) {
    if (an == null || ab == null) return 0;
    return Math.max(0, Math.min(ab, bis) - Math.max(an, von));
  }
  /** Zeiträume eines Tages: an1/ab1, an2/ab2, an3/ab3 … (beliebig viele) */
  function zeitraeume(t) {
    const z = [];
    if (!t) return z;
    for (let n = 1; t['an' + n] || t['ab' + n]; n++) z.push({ an: t['an' + n] || null, ab: t['ab' + n] || null });
    return z;
  }
  function bloecke(t) {
    return zeitraeume(t).filter(z => z.an && z.ab).map(z => [minuten(z.an), minuten(z.ab)]);
  }
  function fenster(t, von, bis) { return bloecke(t).reduce((s, [a, e]) => s + imFenster(a, e, von, bis), 0); }
  function endetUm24(t) { return zeitraeume(t).some(z => z.ab === '24:00'); }
  const r2 = x => Math.round(x * 100) / 100;
  const k = (t, name) => Number((t.korrekturen && t.korrekturen[name]) || 0);

  /** Sollstunden eines Tages (Wochentag ohne Abwesenheitscode) */
  function soll(tag, sollStundenTag) {
    if (wochentag(tag.datum) > 5) return 0;
    return OHNE_SOLL.includes(tag.abw) ? 0 : sollStundenTag;
  }

  /**
   * Berechnet einen Tag.
   * @param tag             der Tag
   * @param ctx.sollStundenTag  Tarif-Sollstunden pro Tag (z. B. 8)
   * @param ctx.tagHolen     function(datum) -> Tag oder undefined (für Vortag/Woche)
   * @param ctx.ergebnisHolen function(datum) -> bereits berechnetes Ergebnis (für Wochensumme)
   */
  function berechneTag(tag, ctx) {
    const SollStd = ctx.sollStundenTag;
    const wt = wochentag(tag.datum);
    const werktag = wt < 6;
    const opw = istOPW(tag.datum);
    const J = tag.soll != null ? tag.soll : soll(tag, SollStd);
    const ft = tag.abw === 'FT';
    const b = bloecke(tag);

    const az = b.reduce((s, [a, e]) => s + r2((e - a) / 60), 0);
    let pause = 0;
    if (az > 6 && az <= 9.5) pause = 0.5;
    if (az > 9.5) pause = 0.75;
    pause += k(tag, 'pause');
    const ist = az - pause;

    const e = { pause, ist, soll: J, mehrarbeit: 0, gleitzeit: 0, gzKonto: 0,
      l299: 0, l301: 0, l302: 0, l311: 0, l320: 0, l322: 0, l325: 0, l309: 0, l310: 0, l380: 0 };

    // Mehrarbeit (Überstunden)
    if (werktag) {
      if (ft && ist > SollStd) e.mehrarbeit = ist - SollStd;
      else if (!ft && ist > J) e.mehrarbeit = ist - J;
    } else e.mehrarbeit = ist;

    // Gleitzeit (Minusstunden)
    if (werktag) {
      if (tag.abw === 'GZ') e.gleitzeit = -SollStd;
      else if (!tag.ab1) e.gleitzeit = 0;
      else if (J > ist) e.gleitzeit = ist - J;
    }
    // Gleitzeitkonto: max. 1 Std. pro Werktag
    if (werktag && !ft) e.gzKonto = Math.min(e.mehrarbeit, 1);
    const ueOhneGz = e.mehrarbeit - e.gzKonto;

    // 325: Feiertag an Werktag bzw. Ostern/Pfingsten/Weihnachten (150 %)
    if (ft && (werktag || opw)) e.l325 = ist;
    // 299/290
    if (e.l325 > 0) e.l299 = ist - J;

    // 311: Nachtmehrarbeit 19–24 Uhr (nicht sonntags)
    if (ueOhneGz > 0 && wt !== 7) e.l311 = fenster(tag, 19 * 60, 24 * 60) / 60;

    // Summe Mehrarbeit (ohne GZ) der Vortage dieser Woche
    function maWoche(bisWt) {
      let s = 0;
      for (let i = 1; i < bisWt; i++) {
        const d = plusTage(tag.datum, -(bisWt - i));
        const r = ctx.ergebnisHolen(d);
        if (r) s += (r.mehrarbeit || 0) - (r.gzKonto || 0);
      }
      return Math.max(0, 10 - s);
    }
    // 301: 25 % – werktags max. 2 Std./Tag, Samstag 6–12 Uhr, solange Woche < 10 Std.
    if (!ft && tag.ab1 && werktag && ueOhneGz > e.l311) {
      e.l301 = Math.min(ueOhneGz - e.l311, maWoche(wt), 2);
    }
    if (!ft && wt === 6) {
      e.l301 = Math.min(fenster(tag, 6 * 60, 12 * 60) / 60, maWoche(6));
    }
    // 302: 50 % – restliche Mehrarbeit Mo–Sa
    if (!ft && wt < 7) e.l302 = Math.max(0, ueOhneGz - e.l301 - e.l311);

    // 309: Nacht 19–20 Uhr (30 %), 310: 0–6 und 20–24 Uhr (30 %) – mit Pausenabzug,
    // wenn die 6-Stunden-Grenze in das Zeitfenster fällt (wie im Makro)
    // Verallgemeinert auf beliebig viele Zeiträume; bei 1–2 Zeiträumen identisch mit dem Makro:
    // wp1 = gearbeitete Minuten bis zum Fensterbeginn (alle früheren Zeiträume + letzter Zeitraum bis zur Grenze)
    function nacht(fensterListe, grenze) {
      let w = 0, wp1 = 0, wp2 = 0;
      for (const [a, e] of b) for (const [v, bis] of fensterListe) w += imFenster(a, e, v, bis);
      const spaet = fensterListe[fensterListe.length - 1];
      if (b.length) {
        const [aL, eL] = b[b.length - 1];
        const vorher = b.slice(0, -1).reduce((s, [a, e]) => s + (e - a), 0);
        wp1 = vorher + (grenze - aL);
        wp2 = wp1 + imFenster(aL, eL, spaet[0], spaet[1]);
      }
      if (w > 0 && 360 >= wp1 && 360 < wp2) w = Math.max(0, w - 30);
      return w / 60;
    }
    e.l309 = nacht([[19 * 60, 20 * 60]], 19 * 60);
    e.l310 = nacht([[0, 6 * 60], [20 * 60, 24 * 60]], 20 * 60);

    // 320: Sonntag 50 %; Montag 0–4 Uhr, wenn Sonntag bis 24 Uhr gearbeitet
    const vortag = ctx.tagHolen(plusTage(tag.datum, -1));
    if (!ft) {
      if (wt === 7) e.l320 = r2(e.mehrarbeit);
      if (wt === 1 && endetUm24(vortag)) e.l320 = fenster(tag, 0, 4 * 60) / 60;
    }
    // 322: Feiertag an arbeitsfreiem Tag (100 %), nicht Ostern/Pfingsten/Weihnachten
    if (ft && wt > 5 && !opw) e.l322 = e.mehrarbeit;
    // 380: 0–4 Uhr nach Arbeit über Mitternacht (Di–So)
    if (wt > 1 && endetUm24(vortag) && minuten(tag.an1) === 0) e.l380 = fenster(tag, 0, 4 * 60) / 60;

    // Korrekturwerte addieren
    e.gleitzeit += k(tag, 'gleitzeit');
    e.gzKonto += k(tag, 'gzKonto');
    e.l325 += k(tag, '325'); e.l311 += k(tag, '311'); e.l301 += k(tag, '301'); e.l302 += k(tag, '302');
    e.l309 += k(tag, '309'); e.l310 += k(tag, '310'); e.l320 += k(tag, '320'); e.l322 += k(tag, '322'); e.l380 += k(tag, '380');
    e.l309_310 = e.l309 + e.l310;
    e.l32x = e.l320 + e.l322 + e.l325;
    for (const key in e) if (typeof e[key] === 'number') e[key] = Math.round(e[key] * 10000) / 10000;
    return e;
  }

  /** Berechnet alle Tage in chronologischer Reihenfolge (Samstag nach den Werktagen der Woche). */
  function berechneAlle(tage, sollStundenFuer) {
    const ergebnisse = {};
    const daten = Object.keys(tage).sort();
    const ctx = {
      tagHolen: d => tage[d],
      ergebnisHolen: d => ergebnisse[d]
    };
    for (const d of daten) {
      ctx.sollStundenTag = sollStundenFuer(d);
      ergebnisse[d] = berechneTag(tage[d], ctx);
    }
    return ergebnisse;
  }

  global.Stunden = { berechneTag, berechneAlle, wochentag, ostersonntag, istOPW, soll, plusTage, zeitraeume };
})(typeof window !== 'undefined' ? window : globalThis);
