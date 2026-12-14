/*
 * Lohnsteuer, Solidaritätszuschlag und Kirchensteuer-Bemessungsgrundlage
 * nach dem amtlichen Programmablaufplan (PAP) des BMF.
 *
 * Umgesetzt: PAP 2026 (Stand ITZBund 23.10.2025), Quelle:
 *   https://www.bmf-steuerrechner.de/interface/pseudocodes.xhtml  (Lohnsteuer2026.xml)
 *
 * Abgedeckt: laufender Arbeitslohn (Monat/Jahr/Woche/Tag), Steuerklassen I–VI,
 * Faktorverfahren, Kinderfreibeträge, gesetzliche/private KV, PV-Zuschlag/-Abschläge,
 * Lohnzahlungszeitraum-Freibetrag/-Hinzurechnung, sonstige Bezüge (z. B. Bonus, Sonderzahlung).
 * Nicht abgedeckt (für diesen Anwender nicht relevant): Versorgungsbezüge, Altersentlastungsbetrag,
 * Vermögensbeteiligungen, Entschädigungen (Fünftelregelung), DBA-Ausgaben.
 *
 * Alle Geldbeträge der Ein- und Ausgabe in CENT (wie im PAP).
 */
(function (global) {
  'use strict';

  // ---- Rundungshilfen (BigDecimal-Verhalten nachgebildet, Toleranz gegen Gleitkommafehler) ----
  const EPS = 1e-9;
  function down(x, s) { const f = Math.pow(10, s || 0); return (x >= 0 ? Math.floor(x * f + EPS) : -Math.ceil(-x * f - EPS)) / f; }
  function up(x, s) { const f = Math.pow(10, s || 0); return (x >= 0 ? Math.ceil(x * f - EPS) : -Math.floor(-x * f + EPS)) / f; }

  const PARAMETER = {
    2026: {
      BBGRVALV: 101400, AVSATZAN: 0.013, RVSATZAN: 0.093, BBGKVPV: 69750,
      PVSATZAN_BASIS: 0.018, PVSATZAN_SACHSEN: 0.023, PV_ZUSCHLAG: 0.006, PV_ABSCHLAG: 0.0025,
      W1STKL5: 14071, W2STKL5: 34939, W3STKL5: 222260,
      GFB: 12348, SOLZFREI: 20350,
      KFB_VOLL: 9756, KFB_HALB: 4878, EFA: 4260, SAP: 36, ANP: 1230, VSPHB_MAX: 1900,
      tarif: function (X, GFB) {
        if (X < GFB + 1) return 0;
        if (X < 17800) { const Y = down((X - GFB) / 10000, 6); return down((Y * 914.51 + 1400) * Y, 0); }
        if (X < 69879) { const Y = down((X - 17799) / 10000, 6); return down((Y * 173.1 + 2397) * Y + 1034.87, 0); }
        if (X < 277826) return down(X * 0.42 - 11135.63, 0);
        return down(X * 0.45 - 19470.38, 0);
      }
    }
  };

  const hatJahr = jahr => !!PARAMETER[jahr];
  const letztesJahr = () => Math.max(...Object.keys(PARAMETER).map(Number));

  function berechne(eingabe) {
    const e = Object.assign({
      jahr: 2026, LZZ: 2, STKL: 1, af: 0, f: 1.0, ZKF: 0, R: 0,
      RE4: 0, LZZFREIB: 0, LZZHINZU: 0,
      KRV: 0, ALV: 0, PKV: 0, KVZ: 0, PKPV: 0, PKPVAGZ: 0, PVS: 0, PVZ: 0, PVA: 0,
      SONSTB: 0, JRE4: 0, JFREIB: 0, JHINZU: 0
    }, eingabe);
    const P = PARAMETER[e.jahr];
    if (!P) throw new Error('Für das Jahr ' + e.jahr + ' ist kein Programmablaufplan hinterlegt.');
    const v = {}; // interne Felder
    const f = e.af === 0 ? 1 : e.f;

    // MPARA
    const KVSATZAN = e.KVZ / 2 / 100 + 0.07;
    let PVSATZAN = e.PVS === 1 ? P.PVSATZAN_SACHSEN : P.PVSATZAN_BASIS;
    PVSATZAN = e.PVZ === 1 ? PVSATZAN + P.PV_ZUSCHLAG : PVSATZAN - e.PVA * P.PV_ABSCHLAG;

    // Jahreshochrechnung (MRE4JL)
    function jahres(betragCent) {
      switch (e.LZZ) {
        case 1: return down(betragCent / 100, 2);
        case 2: return down(betragCent * 12 / 100, 2);
        case 3: return down(betragCent * 360 / 700, 2);
        default: return down(betragCent * 360 / 100, 2);
      }
    }
    function anteil(JW) {
      switch (e.LZZ) {
        case 1: return JW;
        case 2: return down(JW / 12, 0);
        case 3: return down(JW * 7 / 360, 0);
        default: return down(JW / 360, 0);
      }
    }

    function ztabfb(ZRE4) {
      let ANP = 0, SAP = 0, KFB = 0, EFA = 0, KZTAB = 1;
      if (e.STKL < 6 && ZRE4 > 0) ANP = ZRE4 < P.ANP ? up(ZRE4, 0) : P.ANP;
      switch (e.STKL) {
        case 1: SAP = P.SAP; KFB = down(e.ZKF * P.KFB_VOLL, 0); break;
        case 2: EFA = P.EFA; SAP = P.SAP; KFB = down(e.ZKF * P.KFB_VOLL, 0); break;
        case 3: KZTAB = 2; SAP = P.SAP; KFB = down(e.ZKF * P.KFB_VOLL, 0); break;
        case 4: SAP = P.SAP; KFB = down(e.ZKF * P.KFB_HALB, 0); break;
        case 5: SAP = P.SAP; break;
        default: break;
      }
      return { ANP, SAP, KFB, EFA, KZTAB, ZTABFB: down(EFA + ANP + SAP, 2) };
    }

    function vorsorge(ZRE4VP) {
      let VSPR = 0;
      if (e.KRV !== 1) VSPR = down(Math.min(ZRE4VP, P.BBGRVALV) * P.RVSATZAN, 2);
      const ZKV = Math.min(ZRE4VP, P.BBGKVPV);
      let VSPKVPV;
      if (e.PKV > 0) {
        if (e.STKL === 6) VSPKVPV = 0;
        else {
          const agz = down(e.PKPVAGZ * 12 / 100, 2);
          VSPKVPV = Math.max(0, down(e.PKPV * 12 / 100, 2) - agz);
        }
      } else {
        VSPKVPV = down(ZKV * (KVSATZAN + PVSATZAN), 2);
      }
      let VSP = up(VSPKVPV + VSPR, 0);
      if (e.ALV !== 1 && e.STKL !== 6) {
        const VSPALV = down(P.AVSATZAN * Math.min(ZRE4VP, P.BBGRVALV), 2);
        let VSPHB = down(VSPALV + VSPKVPV, 2);
        if (VSPHB > P.VSPHB_MAX) VSPHB = P.VSPHB_MAX;
        const VSPN = up(VSPR + VSPHB, 0);
        if (VSPN > VSP) VSP = VSPN;
      }
      return { VSP, VSPR, VSPKVPV };
    }

    function up56(ZX) {
      let X = down(ZX * 1.25, 0); const ST1 = P.tarif(X, P.GFB);
      X = down(ZX * 0.75, 0); const ST2 = P.tarif(X, P.GFB);
      const DIFF = (ST1 - ST2) * 2;
      const MIST = down(ZX * 0.14, 0);
      return MIST > DIFF ? MIST : DIFF;
    }
    function mst56(X) {
      const ZZX = X; let ST;
      if (ZZX > P.W2STKL5) {
        ST = up56(P.W2STKL5);
        if (ZZX > P.W3STKL5) {
          ST = down(ST + (P.W3STKL5 - P.W2STKL5) * 0.42, 0);
          ST = down(ST + (ZZX - P.W3STKL5) * 0.45, 0);
        } else {
          ST = down(ST + (ZZX - P.W2STKL5) * 0.42, 0);
        }
      } else {
        ST = up56(ZZX);
        if (ZZX > P.W1STKL5) {
          const VERGL = ST;
          const HOCH = down(up56(P.W1STKL5) + (ZZX - P.W1STKL5) * 0.42, 0);
          ST = HOCH < VERGL ? HOCH : VERGL;
        }
      }
      return ST;
    }
    function jahressteuer(ZRE4, ZRE4VP, zusatzFreibetrag) {
      const t = ztabfb(ZRE4);
      const vs = vorsorge(ZRE4VP);
      let ZVE = ZRE4 - t.ZTABFB - (zusatzFreibetrag || 0) - vs.VSP;
      let X;
      if (ZVE < 1) { ZVE = 0; X = 0; } else X = down(ZVE / t.KZTAB, 0);
      const ST = (e.STKL < 5 ? P.tarif(X, P.GFB) * t.KZTAB : mst56(X));
      return { ST, ZVE, t, vs };
    }

    // ---- laufender Arbeitslohn ----
    const ZRE4J = jahres(e.RE4);
    const JLFREIB = jahres(e.LZZFREIB);
    const JLHINZU = jahres(e.LZZHINZU);
    let ZRE4 = down(ZRE4J - JLFREIB + JLHINZU, 2); if (ZRE4 < 0) ZRE4 = 0;
    const ZRE4VP = ZRE4J;

    let r = jahressteuer(ZRE4, ZRE4VP, 0);
    const LSTJAHR = down(r.ST * f, 0);
    v.LSTLZZ = anteil(LSTJAHR * 100);
    let JBMG = LSTJAHR;
    const KZTAB = r.t.KZTAB;
    if (e.ZKF > 0) {
      const r2 = jahressteuer(ZRE4, ZRE4VP, r.t.KFB);
      JBMG = down(r2.ST * f, 0);
    }
    // MSOLZ
    const SOLZFREI = P.SOLZFREI * KZTAB;
    if (JBMG > SOLZFREI) {
      let SOLZJ = down(JBMG * 5.5 / 100, 2);
      const SOLZMIN = down((JBMG - SOLZFREI) * 11.9 / 100, 2);
      if (SOLZMIN < SOLZJ) SOLZJ = SOLZMIN;
      v.SOLZLZZ = anteil(down(SOLZJ * 100, 0));
    } else v.SOLZLZZ = 0;
    v.BK = e.R > 0 ? anteil(JBMG * 100) : 0;

    // ---- sonstige Bezüge (MSONST, ohne Versorgungsbezüge/Vermögensbeteiligungen) ----
    v.STS = 0; v.SOLZS = 0; v.BKS = 0;
    if (e.SONSTB > 0) {
      const z1 = down(e.JRE4 / 100, 2);
      const jf = down(e.JFREIB / 100, 2), jh = down(e.JHINZU / 100, 2);
      let zre = down(z1 - jf + jh, 2); if (zre < 0) zre = 0;
      const ohne = jahressteuer(zre, z1, 0);
      const LSTOSO = ohne.ST * 100;
      const z2 = down((e.JRE4 + e.SONSTB) / 100, 2);
      let zre2 = down(z2 - jf + jh, 2); if (zre2 < 0) zre2 = 0;
      const mit = jahressteuer(zre2, z2, 0);
      const LSTSO = mit.ST * 100;
      let STS = down((LSTSO - LSTOSO) * f / 100, 0) * 100;
      if (STS < 0) STS = 0;
      v.STS = STS;
      // MSOLZSTS
      let SOLZSZVE = e.ZKF > 0 ? mit.ZVE - mit.t.KFB : mit.ZVE;
      let X2; if (SOLZSZVE < 1) { SOLZSZVE = 0; X2 = 0; } else X2 = down(SOLZSZVE / KZTAB, 0);
      const ST2 = e.STKL < 5 ? P.tarif(X2, P.GFB) * KZTAB : mst56(X2);
      const SOLZSBMG = down(ST2 * f, 0);
      v.SOLZS = SOLZSBMG > SOLZFREI ? down(STS * 5.5 / 100, 0) : 0;
      v.BKS = e.R > 0 ? STS : 0;
    }

    return {
      LSTLZZ: v.LSTLZZ, SOLZLZZ: v.SOLZLZZ, BK: v.BK, STS: v.STS, SOLZS: v.SOLZS, BKS: v.BKS,
      details: { ZRE4J, ZVE: r.ZVE, VSP: r.vs.VSP, ZTABFB: r.t.ZTABFB, LSTJAHR, JBMG }
    };
  }

  global.Lohnsteuer = { berechne, hatJahr, letztesJahr, jahre: Object.keys(PARAMETER).map(Number) };
})(typeof window !== 'undefined' ? window : globalThis);
