/*
 * Service Worker der Web-Version – nur für „Teilen“ am Handy (Web Share Target).
 * Eine geteilte PDF kommt als POST an ./?teilen=1, wird kurz auf dem Gerät abgelegt,
 * danach öffnet sich die App und liest sie ein. Sonst greift er nicht ein und speichert nichts zwischen.
 */
const SPEICHER = 'abrechnung-geteilt';   // gleicher Name wie in app.js
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'POST' || !url.searchParams.has('teilen')) return;
  e.respondWith((async () => {
    const dateien = (await e.request.formData()).getAll('pdf').filter(f => f && typeof f !== 'string');
    await caches.delete(SPEICHER);
    const c = await caches.open(SPEICHER);
    let i = 0;
    for (const f of dateien) await c.put(new Request(`./geteilt/${i++}/${encodeURIComponent(f.name || 'n2f.pdf')}`), new Response(f, { headers: { 'Content-Type': 'application/pdf' } }));
    return Response.redirect(new URL('./?geteilt=1', self.registration.scope).href, 303);
  })());
});