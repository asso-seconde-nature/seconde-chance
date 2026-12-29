/* Suivi des dépôts : demande leur état et prépare les messages.
   Partagé par l'application et par le service worker, qui reçoit les notifications application fermée. */
self.SCSuivi = (() => {
  "use strict";
  const C = self.SC_CONFIG || {};
  let base;
  const ouvrir = () => base || (base = new Promise((ok, ko) => {
    const r = indexedDB.open("seconde-chance", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("depots", { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  }));
  const operer = async (mode, f) => {
    const db = await ouvrir();
    return new Promise((ok, ko) => {
      const t = db.transaction("depots", mode), d = f(t.objectStore("depots"));
      t.oncomplete = () => ok(d && d.result);
      t.onerror = t.onabort = () => ko(t.error);
    });
  };
  // Dépôts du public déjà reçus par la recyclerie. Ceux de l'équipe n'attendent pas de réponse.
  const suivis = async () => (await operer("readonly", s => s.getAll())).filter(d => d.statut === "envoye" && d.mode !== "sur_place");

  // Demande l'état des dépôts, et inscrit (ou retire) ce téléphone. Renvoie ceux dont l'état vient de changer.
  async function actualiser({ abonnement = "", arret = false } = {}) {
    const depots = (await suivis()).sort((a, b) => b.cree.localeCompare(a.cree)).slice(0, 30);
    if (!C.suivi || (!depots.length && !arret)) return [];
    const corps = new URLSearchParams({ depots: depots.map(d => d.id).join(",") });
    if (abonnement) corps.set("abonnement", abonnement);
    if (arret) corps.set("arret", "1");
    const r = await fetch(C.suivi, { method: "POST", body: corps });
    if (!r.ok) throw new Error("suivi " + r.status);
    const etats = (await r.json()).etats || [], changes = [];
    for (const e of etats) {
      const avant = depots.find(d => d.id === e.depot);
      if (!avant || (avant.etat === e.etat && avant.objet === e.objet && avant.motif === e.motif)) continue;
      await operer("readwrite", s => {
        const lecture = s.get(e.depot);
        lecture.onsuccess = () => { if (lecture.result) s.put({ ...lecture.result, etat: e.etat, objet: e.objet, motif: e.motif }); };
      });
      if ((avant.etat || "recu") !== e.etat) changes.push({ ...avant, etat: e.etat, objet: e.objet, motif: e.motif });
    }
    return changes;
  }

  const LIBELLES = { recu: "Reçu", accepte: "Accepté", collecte: "Collecte prévue", refuse: "Refusé", sur_place: "Arrivé" };
  function detail(d) {
    if (d.etat === "accepte") return (d.mode === "collecte" ? "Nous ne pouvons pas venir le chercher, mais vous pouvez l'apporter" : "Vous pouvez l'apporter") + " lors du prochain créneau de dépôt.";
    if (d.etat === "collecte") return "Nous venons le chercher et vous contactons pour fixer le rendez-vous.";
    if (d.etat === "refuse") return "Nous sommes désolés, nous ne pouvons pas le prendre" + (d.motif ? " : " + d.motif : ".");
    return "";
  }
  function notification(d) {
    const objet = d.objet || "votre objet";
    const titre = { accepte: "C'est d'accord : " + objet, collecte: "Nous venons chercher : " + objet, refuse: "Notre réponse : " + objet }[d.etat];
    return titre && { titre, texte: detail(d), cle: d.id };
  }
  return { actualiser, suivis, detail, notification, LIBELLES };
})();
