// Garde l'application disponible sans réseau. Changer VERSION à chaque mise en ligne.
const VERSION = "sc-8";
const FICHIERS = ["./", "index.html", "app.css", "app.js", "config.js", "donnees.html", "manifest.webmanifest",
  "polices/bricolage.woff2", "icones/icone.svg", "icones/icone-192.png", "icones/icone-512.png", "icones/icone-masque-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(noms => Promise.all(noms.filter(n => n !== VERSION).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  // Seuls les fichiers de l'application passent par le cache. Les envois et l'adresse vont au réseau.
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(garde => {
      const reseau = fetch(e.request).then(r => {
        if (r.ok) caches.open(VERSION).then(c => c.put(e.request, r.clone()));
        return r.clone();
      }).catch(() => garde || caches.match("index.html"));
      return garde || reseau;
    })
  );
});
