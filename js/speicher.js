/*
 * Speichern und Laden der Datendatei.
 * Variante "lokaler Ordner" (Edge/Chrome, File System Access API):
 *   Der Benutzer wählt einmal den Ordner "daten". Die App liest/schreibt dort "abrechnung-daten.json"
 *   und legt beim ersten Speichern eines Tages eine Sicherung in "sicherungen/" an.
 *   Der Ordnerzugriff wird im Browser gemerkt (IndexedDB) und muss nach einem Neustart nur bestätigt werden.
 * Variante "lokaler Server" (eigener PC, http://localhost): Server.ps1 schreibt in den Datenordner.
 * Variante "OneDrive" (Web-Version auf Laptop, iPad, Handy): siehe onedrive.js.
 * Bei Server und OneDrive wird nie eine Fassung überschrieben, die ein anderes Gerät inzwischen gespeichert hat (KonfliktFehler).
 */
(function (global) {
  'use strict';
  const DATEI = 'abrechnung-daten.json';
  const DB = 'abrechnungs-app', STORE = 'handles';

  function idb(modus, fn) {
    return new Promise((ok, err) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onerror = () => err(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction(STORE, modus);
        const r = fn(tx.objectStore(STORE));
        tx.oncomplete = () => ok(r && r.result);
        tx.onerror = () => err(tx.error);
      };
    });
  }
  const merken = h => idb('readwrite', s => s.put(h, 'datenordner'));
  const gemerkt = () => idb('readonly', s => s.get('datenordner')).catch(() => null);

  let ordner = null;

  async function berechtigung(h) {
    const opt = { mode: 'readwrite' };
    if ((await h.queryPermission(opt)) === 'granted') return true;
    return (await h.requestPermission(opt)) === 'granted';
  }

  // Auf dem eigenen PC (gestartet über "Abrechnung starten.cmd") speichert der lokale Server direkt in den Datenordner.
  const LOKAL = global.location && global.location.hostname === 'localhost';

  const WEB = !LOKAL && !!global.OneDrive && global.OneDrive.eingerichtet();
  let lokalStand = null;   // Kennung der zuletzt geladenen/gespeicherten Fassung (lokaler Server)
  const konflikt = () => Object.assign(new Error('Ein anderes Gerät hat inzwischen gespeichert.'), { name: 'KonfliktFehler' });

  const Speicher = {
    lokal: LOKAL,
    onedrive: WEB,
    unterstuetzt: () => LOKAL || WEB || !!global.showDirectoryPicker,
    hatOrdner: () => LOKAL || WEB || !!ordner,
    ordnerName: () => LOKAL ? 'daten (auf diesem PC)' : WEB ? 'OneDrive' : (ordner ? ordner.name : ''),
    /** Hat ein anderes Gerät seit dem Laden gespeichert? kopien = von OneDrive angelegte Konfliktkopien */
    async neuerStand() {
      if (WEB) return { neu: await global.OneDrive.neuerStand(), kopien: [] };
      if (!LOKAL || !lokalStand) return { neu: false, kopien: [] };
      const r = await fetch('/stand', { cache: 'no-store' });
      if (!r.ok) return { neu: false, kopien: [] };
      const j = await r.json();
      return { neu: !!j.stand && j.stand !== lokalStand, kopien: j.kopien || [] };
    },
    /** Der geladene Stand wurde nicht übernommen – das nächste Speichern muss den Konflikt wieder melden */
    standVerwerfen() { if (WEB) global.OneDrive.standVerwerfen(); else lokalStand = 'veraltet'; },
    /** Eigene Fassung nach einem Konflikt unter „sicherungen“ ablegen */
    async konfliktSichern(daten) {
      const name = `konflikt_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`, text = JSON.stringify(daten);
      if (WEB) await global.OneDrive.konfliktSichern(name, text);
      else {
        const r = await fetch('/konflikt?name=' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text });
        if (!r.ok) throw new Error(await r.text());
      }
      return name;
    },
    async lokalLaden() {
      const r = await fetch('/daten/abrechnung-daten.json', { cache: 'no-store' });
      if (!r.ok) throw new Error('Die Datendatei wurde nicht gefunden (daten\\abrechnung-daten.json).');
      lokalStand = r.headers.get('X-Stand');
      return r.json();
    },

    /** Zuletzt benutzten Ordner holen (ohne Rückfrage, nur wenn Berechtigung noch besteht) */
    async letzterOrdner() {
      const h = await gemerkt();
      return h || null;
    },
    /** Ordner per Dialog wählen (oder gemerkten Ordner erneut freigeben) und Daten laden */
    async ordnerOeffnen(gemerkterHandle) {
      const h = gemerkterHandle || await global.showDirectoryPicker({ id: 'abrechnung-daten', mode: 'readwrite' });
      if (!(await berechtigung(h))) throw new Error('Kein Zugriff auf den Ordner erlaubt.');
      let datei;
      try { datei = await (await h.getFileHandle(DATEI)).getFile(); }
      catch (e) { throw new Error(`Im Ordner „${h.name}“ liegt keine Datei ${DATEI}. Bitte den Ordner „daten“ wählen.`); }
      const daten = JSON.parse(await datei.text());
      ordner = h; await merken(h);
      return daten;
    },
    /** Speichern; beim ersten Speichern eines Tages vorher Sicherung der bisherigen Datei anlegen */
    async speichern(daten) {
      if (WEB) {
        const stand = new Date().toISOString();
        await global.OneDrive.speichern(JSON.stringify(Object.assign({}, daten, { gespeichert: stand })));
        daten.gespeichert = stand;
        return stand;
      }
      if (LOKAL) {
        const stand = new Date().toISOString();
        const kopie = Object.assign({}, daten, { gespeichert: stand });
        const r = await fetch('/speichern' + (lokalStand ? '?stand=' + lokalStand : ''), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(kopie) });
        if (r.status === 409) throw konflikt();
        if (!r.ok) throw new Error((await r.text()) || 'Der lokale Server hat das Speichern abgelehnt.');
        lokalStand = r.headers.get('X-Stand') || lokalStand;
        daten.gespeichert = stand;
        return stand;
      }
      if (!ordner) await Speicher.ordnerOeffnenNurZumSpeichern();
      const heute = new Date().toISOString().slice(0, 10);
      const sich = await ordner.getDirectoryHandle('sicherungen', { create: true });
      const sichName = `abrechnung-daten_${heute}.json`;
      let vorhanden = true;
      try { await sich.getFileHandle(sichName); } catch (e) { vorhanden = false; }
      if (!vorhanden) {
        try {
          const alt = await (await ordner.getFileHandle(DATEI)).getFile();
          const w = await (await sich.getFileHandle(sichName, { create: true })).createWritable();
          await w.write(await alt.text()); await w.close();
        } catch (e) { /* noch keine Datei vorhanden */ }
      }
      daten.gespeichert = new Date().toISOString();
      const w = await (await ordner.getFileHandle(DATEI, { create: true })).createWritable();
      await w.write(JSON.stringify(daten)); await w.close();
      return daten.gespeichert;
    },
    async ordnerOeffnenNurZumSpeichern() {
      const h = await global.showDirectoryPicker({ id: 'abrechnung-daten', mode: 'readwrite' });
      if (!(await berechtigung(h))) throw new Error('Kein Zugriff auf den Ordner erlaubt.');
      ordner = h; await merken(h);
    }
  };
  global.Speicher = Speicher;
})(window);
