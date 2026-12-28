/*!
 * Upper Limb AR. Created by Mahmoud Elhawary & Salma Elhawary. Copyright (c) 2026 Mahmoud Elhawary & Salma Elhawary. All rights reserved.
 * Copying, changing or republishing this app without written permission is not allowed. See LICENSE.txt.
 */
// Keeps the whole app, with the book, on the phone, so it opens without internet. Change VERSION with every release.
const VERSION = 'app-3';
const FILES = ['./', './style.css', './app.js', './reader.js', './licence.js', './recog.js', './fflate.js', './controller-mGt1s8dJ.js', './mindar-image-three.prod.js', './ui-fBadYuor.js', './three.module.min.js',
  './OrbitControls.js', './CSS3DRenderer.js', './manifest.json', './icon-192.png', './icon-512.png', './plex-400.woff2', './plex-500.woff2', './plex-600.woff2', './literata-500.woff2', './literata-600.woff2',
  './scenes.json', './parts.bin', './recog.bin', './tracks.bin', './book.json', './book-1.bin', './book-2.bin', './book-3.bin', './book-4.bin', './book-5.bin'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(VERSION);
  // One after the other: a slow phone line then loses one file at most, not all.
  for (const f of FILES) if (!await cache.match(f)) { const r = await fetch(f, { cache: 'reload' }); if (!r.ok) throw new Error(f + ' ' + r.status); await cache.put(f, r); }
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => (await (await caches.open(VERSION)).match(e.request, { ignoreSearch: true })) || fetch(e.request))());
});
