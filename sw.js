// Garde l'application disponible sans réseau. Changer VERSION à chaque mise en ligne.
importScripts("config.js", "suivi.js");
const VERSION = "sc-11";
const FICHIERS = ["./", "index.html", "app.css", "app.js", "suivi.js", "config.js", "donnees.html", "manifest.webmanifest",
  "polices/bricolage.woff2", "icones/icone.svg", "icones/icone-192.png", "icones/icone-512.png", "icones/icone-masque-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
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
      const reseau = fetch(e.request, { cache: "no-cache" }).then(r => {
        if (r.ok) caches.open(VERSION).then(c => c.put(e.request, r.clone()));
        return r.clone();
      }).catch(() => garde || caches.match("index.html"));
      return garde || reseau;
    })
  );
});

// Notification : le signal reçu est vide. L'application va chercher elle-même la réponse, puis l'affiche.
self.addEventListener("push", e => {
  e.waitUntil((async () => {
    let messages = [];
    try {
      messages = (await SCSuivi.actualiser()).map(SCSuivi.notification).filter(Boolean);
    } catch { /* sans réseau */ }
    // Rien de lisible, ou réponse déjà vue dans l'application : le téléphone exige quand même un message.
    if (!messages.length) messages = [{ titre: "Seconde Nature vous a répondu", texte: "Ouvrez l'application pour lire la réponse à votre dépôt.", cle: "general" }];
    await Promise.all(messages.slice(0, 5).map(m => self.registration.showNotification(m.titre, { body: m.texte, tag: m.cle, icon: "icones/icone-192.png", badge: "icones/icone-192.png", lang: "fr" })));
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage("suivi");
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const ouverte = fenetres.find(c => c.url.startsWith(self.registration.scope));
    if (ouverte) { ouverte.postMessage("accueil"); return ouverte.focus(); }
    return self.clients.openWindow("./");
  })());
});
