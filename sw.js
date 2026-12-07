// Bandeja KNOVA · trabajador de fondo: solo para poder instalarla en el celular.
// Los mensajes nunca se guardan aquí: Supabase y Meta siempre van en vivo.
const VERSION = 'bandeja-2026-12-07a';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(['./', './manifest.webmanifest']).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k); await self.clients.claim(); })()); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  if (r.mode !== 'navigate') return;
  e.respondWith((async () => {
    try { const res = await fetch(r); if (res.ok) (await caches.open(VERSION)).put('./', res.clone()); return res; }
    catch { return (await caches.match('./')) || new Response('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font:16px system-ui;padding:24px;background:#0a0d14;color:#e9edf4">Sin internet. La bandeja necesita conexión.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }); }
  })());
});
