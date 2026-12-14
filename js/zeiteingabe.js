/*
 * Schnelleingabe von Uhrzeiten über den Ziffernblock.
 *   "7"     -> "07:00"     "15,3"  -> "15:30"    "15,45" -> "15:45"
 *   "7,15"  -> "07:15"     "730"   -> "07:30"    "1530"  -> "15:30"
 *   "24"    -> "24:00" (nur als Ende erlaubt)
 * Komma, Punkt und Doppelpunkt werden gleich behandelt.
 */
(function (global) {
  'use strict';
  function parse(eingabe) {
    let s = String(eingabe == null ? '' : eingabe).trim().replace(/\s+/g, '');
    if (s === '') return { ok: true, wert: null };
    s = s.replace(/[.,;]/g, ':');
    let h, m;
    let t = s.match(/^(\d{1,2}):(\d{0,2})$/);
    if (t) {
      h = Number(t[1]);
      const mm = t[2];
      m = mm === '' ? 0 : (mm.length === 1 ? Number(mm) * 10 : Number(mm)); // 15,3 -> 30 Minuten
    } else if ((t = s.match(/^(\d{1,2})$/))) {
      h = Number(t[1]); m = 0;
    } else if ((t = s.match(/^(\d{1,2})(\d{2})$/))) {
      h = Number(t[1]); m = Number(t[2]);                                   // 730 -> 7:30, 1530 -> 15:30
    } else return { ok: false, fehler: `„${eingabe}“ ist keine gültige Uhrzeit.` };
    if (m > 59) return { ok: false, fehler: `Minuten über 59 in „${eingabe}“.` };
    if (h > 24 || (h === 24 && m > 0)) return { ok: false, fehler: `Uhrzeit über 24:00 in „${eingabe}“.` };
    return { ok: true, wert: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` };
  }
  const min = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

  /** Prüft einen kompletten Tag; gibt Liste von Fehlermeldungen zurück */
  function pruefeTag(t) {
    const f = [];
    const paar = (an, ab, nr) => {
      if (an && !ab) f.push(`Zeitraum ${nr}: Bitte auch die Abmeldezeit eintragen.`);
      if (!an && ab) f.push(`Zeitraum ${nr}: Bitte auch die Anmeldezeit eintragen.`);
      if (an === '24:00') f.push(`Zeitraum ${nr}: 24:00 ist nur als Ende möglich.`);
      if (an && ab && min(ab) <= min(an)) f.push(`Zeitraum ${nr}: Ende muss nach dem Beginn liegen (über Mitternacht: bis 24:00 eintragen, Rest am Folgetag ab 0).`);
    };
    for (let n = 1; t['an' + n] || t['ab' + n]; n++) {
      paar(t['an' + n], t['ab' + n], n);
      if (n > 1 && t['ab' + (n - 1)] && t['an' + n] && min(t['an' + n]) < min(t['ab' + (n - 1)])) {
        f.push(`Der ${n}. Zeitraum muss nach dem ${n - 1}. enden bzw. beginnen.`);
      }
    }
    if (t.abw === 'GZ' && t.an1) f.push('Gleitzeit (GZ) nur an Tagen ohne Arbeitszeit.');
    return f;
  }
  global.Zeiteingabe = { parse, pruefeTag };
})(window);
