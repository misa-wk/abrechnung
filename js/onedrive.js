/*
 * OneDrive-Zugriff der Web-Version (Laptop, iPad, Handy) – ohne eigenen Server.
 *  - Anmeldung beim privaten Microsoft-Konto (OAuth 2.0, Authorization Code mit PKCE). Das Passwort sieht nur Microsoft.
 *  - Berechtigung „Files.ReadWrite.AppFolder“: nur der eigene App-Ordner, nicht das übrige OneDrive.
 *  - Schlüssel liegen im sessionStorage (weg beim Schließen) oder, wenn gewünscht, im localStorage dieses Geräts.
 */
(function (global) {
  'use strict';
  const CFG = global.ONEDRIVE_CONFIG || {};
  const UMFANG = 'Files.ReadWrite.AppFolder offline_access';
  const DATEI = 'abrechnung-daten.json';
  const S_TOKEN = 'abrechnung.zugang', S_ANFRAGE = 'abrechnung.anfrage', KANAL = 'abrechnung-anmeldung';
  const ZIEL = location.origin + location.pathname.replace(/index\.html$/, '');

  const fehler = (name, text) => Object.assign(new Error(text), { name });
  const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const zufall = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

  // ---------- Schlüssel ----------
  let dauerhaft = !!localStorage.getItem(S_TOKEN);
  const tokenLesen = () => { try { return JSON.parse((dauerhaft ? localStorage : sessionStorage).getItem(S_TOKEN)); } catch (e) { return null; } };
  function tokenSetzen(t) {
    localStorage.removeItem(S_TOKEN); sessionStorage.removeItem(S_TOKEN);
    if (t) (dauerhaft ? localStorage : sessionStorage).setItem(S_TOKEN, JSON.stringify(t));
  }
  async function tokenHolen(felder) {
    let r;
    try {
      r = await fetch(CFG.anmeldung + 'token', { method: 'POST', body: new URLSearchParams({ client_id: CFG.appId, scope: UMFANG, ...felder }) });
    } catch (e) { throw fehler('NetzFehler', 'Keine Internetverbindung.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status >= 500 || r.status === 429) throw fehler('NetzFehler', 'Die Microsoft-Anmeldung ist gerade nicht erreichbar.');
      throw fehler('AnmeldungFehler', 'Die Anmeldung ist abgelaufen.');
    }
    const alt = tokenLesen() || {};
    tokenSetzen({ zugriff: j.access_token, bis: Date.now() + (j.expires_in - 120) * 1000, erneuern: j.refresh_token || alt.erneuern });
    return j.access_token;
  }
  let laufend = null;   // gleichzeitige Erneuerungen zusammenfassen
  async function zugriff(erzwingen) {
    const t = tokenLesen();
    if (!t) throw fehler('AnmeldungFehler', 'Bitte anmelden.');
    if (!erzwingen && t.zugriff && t.bis > Date.now()) return t.zugriff;
    if (!t.erneuern) throw fehler('AnmeldungFehler', 'Die Anmeldung ist abgelaufen.');
    laufend = laufend || tokenHolen({ grant_type: 'refresh_token', refresh_token: t.erneuern }).finally(() => { laufend = null; });
    return laufend;
  }

  // ---------- Anmeldung ----------
  async function anfrage(art, merken) {
    const pruef = zufall(48), status = art + '.' + zufall(16);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pruef));
    const adresse = CFG.anmeldung + 'authorize?' + new URLSearchParams({ client_id: CFG.appId, response_type: 'code', redirect_uri: ZIEL,
      response_mode: 'fragment', scope: UMFANG, state: status, code_challenge: b64url(hash), code_challenge_method: 'S256' });
    return { adresse, daten: { pruef, status, merken: !!merken } };
  }
  async function einloesen(antwort, a) {
    if (!a || antwort.get('state') !== a.status) throw fehler('AnmeldungFehler', 'Die Anmeldung passt nicht zu dieser Seite. Bitte noch einmal anmelden.');
    if (antwort.get('error')) throw fehler('AnmeldungFehler', antwort.get('error') === 'access_denied' ? 'Die Anmeldung wurde abgebrochen.' : 'Microsoft meldet: ' + (antwort.get('error_description') || antwort.get('error')));
    dauerhaft = a.merken;
    await tokenHolen({ grant_type: 'authorization_code', code: antwort.get('code'), redirect_uri: ZIEL, code_verifier: a.pruef });
  }
  async function anmelden(merken) {
    const a = await anfrage('seite', merken);
    sessionStorage.setItem(S_ANFRAGE, JSON.stringify(a.daten));
    location.assign(a.adresse);
  }
  /** Erneut anmelden in einem zweiten Fenster – die offene Seite mit ungespeicherten Änderungen bleibt stehen */
  function anmeldenImFenster() {
    const w = global.open('', '_blank');   // sofort öffnen, sonst blockiert der Browser das Fenster
    if (!w) return Promise.reject(fehler('AnmeldungFehler', 'Der Browser hat das Anmeldefenster blockiert. Bitte Fenster für diese Seite erlauben.'));
    return anfrage('fenster', dauerhaft).then(a => new Promise((ok, err) => {
      const kanal = new BroadcastChannel(KANAL);
      const ende = setTimeout(() => { kanal.close(); err(fehler('AnmeldungFehler', 'Die Anmeldung wurde nicht abgeschlossen.')); }, 5 * 60000);
      kanal.onmessage = ev => {
        const antwort = new URLSearchParams(ev.data);
        if (antwort.get('state') !== a.daten.status) return;
        clearTimeout(ende); kanal.close();
        einloesen(antwort, a.daten).then(ok, err);
      };
      w.location.href = a.adresse;
    }));
  }
  /** Rückkehr von der Microsoft-Seite. Ergebnis 'fenster' = diese Seite war nur das Anmeldefenster. */
  async function rueckkehr() {
    const antwort = new URLSearchParams(location.hash.slice(1));
    const status = antwort.get('state');
    if (!status || !(antwort.get('code') || antwort.get('error'))) return '';
    history.replaceState(null, '', ZIEL);   // Anmeldecode sofort aus der Adresszeile entfernen
    if (status.startsWith('fenster.')) {
      const k = new BroadcastChannel(KANAL); k.postMessage(antwort.toString());
      setTimeout(() => { k.close(); global.close(); }, 300);
      return 'fenster';
    }
    let a = null; try { a = JSON.parse(sessionStorage.getItem(S_ANFRAGE)); } catch (e) { /* keine Anfrage */ }
    sessionStorage.removeItem(S_ANFRAGE);
    await einloesen(antwort, a);
    return 'angemeldet';
  }

  // ---------- Dateien im App-Ordner ----------
  const pfad = p => ':/' + p.split('/').map(encodeURIComponent).join('/');
  async function graph(adresse, opt = {}, zweiterVersuch) {
    const schluessel = await zugriff(zweiterVersuch);
    let r;
    try { r = await fetch(adresse.startsWith('http') ? adresse : CFG.graph + adresse, { cache: 'no-store', ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + schluessel } }); }
    catch (e) { throw fehler('NetzFehler', 'OneDrive ist nicht erreichbar. Bitte die Internetverbindung prüfen.'); }
    if (r.status === 401 && !zweiterVersuch) return graph(adresse, opt, true);
    if (r.status === 401) throw fehler('AnmeldungFehler', 'Die Anmeldung ist abgelaufen.');
    return r;
  }
  const pruefen = (r, was) => { if (!r.ok) throw new Error(`${was} (OneDrive-Fehler ${r.status}).`); return r; };
  async function eintrag(p) {
    const r = await graph(pfad(p));
    if (r.status === 404) return null;
    return pruefen(r, `„${p}“ konnte nicht gelesen werden`).json();
  }
  async function inhalt(e) {
    let r;
    try { r = await fetch(e['@microsoft.graph.downloadUrl'], { cache: 'no-store' }); }
    catch (x) { throw fehler('NetzFehler', 'OneDrive ist nicht erreichbar. Bitte die Internetverbindung prüfen.'); }
    return pruefen(r, `„${e.name}“ konnte nicht geladen werden`);
  }
  const schreiben = (p, text, kopf) => graph(pfad(p) + ':/content', { method: 'PUT', body: text, headers: { 'Content-Type': 'application/json', ...kopf } });

  let stand = null;          // Inhaltskennung (cTag) der zuletzt geladenen/gespeicherten Fassung
  let geladenerText = null;  // für die Tagessicherung

  const OneDrive = {
    eingerichtet: () => !!CFG.appId,
    angemeldet: () => !!tokenLesen(),
    anmelden, anmeldenImFenster, rueckkehr,
    abmelden() { tokenSetzen(null); stand = null; geladenerText = null; },
    async laden() {
      const e = await eintrag(DATEI);
      if (!e) throw fehler('KeineDatei', 'Im OneDrive-App-Ordner liegt noch keine Datendatei.');
      const text = await (await inhalt(e)).text();
      const daten = JSON.parse(text);
      stand = e.cTag; geladenerText = text;
      return daten;
    },
    standVerwerfen() { stand = 'veraltet'; },
    /** Hat inzwischen ein anderes Gerät gespeichert? */
    async neuerStand() {
      if (!stand) return false;
      const e = await eintrag(DATEI);
      return !!e && e.cTag !== stand;
    },
    async speichern(text) {
      const e = await eintrag(DATEI);
      if (!stand || !e || e.cTag !== stand) throw fehler('KonfliktFehler', 'Ein anderes Gerät hat inzwischen gespeichert.');
      const sicherung = `sicherungen/abrechnung-daten_${new Date().toISOString().slice(0, 10)}.json`;
      if (geladenerText) {   // erste Speicherung heute: bisherige Fassung sichern
        if (!(await eintrag(sicherung))) pruefen(await schreiben(sicherung, geladenerText), 'Die Tagessicherung konnte nicht angelegt werden');
        geladenerText = null;
      }
      const r = await schreiben(DATEI, text, { 'If-Match': e.eTag });   // schreibt nur, wenn die Datei noch unverändert ist
      if (r.status === 412 || r.status === 409) throw fehler('KonfliktFehler', 'Ein anderes Gerät hat inzwischen gespeichert.');
      stand = (await pruefen(r, 'Speichern fehlgeschlagen').json()).cTag;
    },
    async konfliktSichern(name, text) { pruefen(await schreiben('sicherungen/' + name, text), 'Die eigene Fassung konnte nicht gesichert werden'); },
    async pdfListe() {
      const namen = [];
      let adresse = pfad('Verdienstabrechnung') + ':/children?$select=name&$top=200';
      while (adresse) {
        const r = await graph(adresse);
        if (r.status === 404) break;
        const j = await pruefen(r, 'Die Scans konnten nicht aufgelistet werden').json();
        namen.push(...j.value.map(x => x.name).filter(n => /^\d{4}-\d{2}.*\.pdf$/i.test(n)));
        adresse = j['@odata.nextLink'];
      }
      return namen.sort();
    },
    async pdf(name) {
      const e = await eintrag('Verdienstabrechnung/' + name);
      if (!e) throw new Error('Die Datei wurde nicht gefunden.');
      return new Blob([await (await inhalt(e)).arrayBuffer()], { type: 'application/pdf' });
    }
  };
  global.OneDrive = OneDrive;
})(window);
