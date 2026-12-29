/* Seconde Chance : dépôt d'un objet par photo, utilisable sans réseau.
   Un dépôt est d'abord gardé sur le téléphone, puis envoyé quand le réseau est là. */
(() => {
  "use strict";
  const C = window.SC_CONFIG || {};
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const MAX_PHOTOS = 3, COTE_MAX = 1600, GARDE_JOURS = 30;

  // ---------- Stockage sur le téléphone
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
      const t = db.transaction("depots", mode);
      const demande = f(t.objectStore("depots"));
      t.oncomplete = () => ok(demande.result);
      t.onerror = t.onabort = () => ko(t.error);
    });
  };
  const garder = d => operer("readwrite", s => s.put(d));
  const tous = () => operer("readonly", s => s.getAll());
  const oublier = id => operer("readwrite", s => s.delete(id));

  const memoire = {
    lire(cle) { try { return JSON.parse(localStorage.getItem(cle)); } catch { return null; } },
    ecrire(cle, v) { try { v == null ? localStorage.removeItem(cle) : localStorage.setItem(cle, JSON.stringify(v)); } catch { /* stockage refusé */ } }
  };

  // ---------- Mode équipe : lien avec un code, pour les bénévoles
  const parametres = new URLSearchParams(location.search);
  if (parametres.get("equipe")) {
    memoire.ecrire("sc_equipe", parametres.get("equipe").slice(0, 40));
    history.replaceState(null, "", location.pathname);
  }
  let equipe = memoire.lire("sc_equipe");

  // ---------- Le dépôt en cours
  const identifiant = () => crypto.randomUUID ? crypto.randomUUID()
    : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
  const nouveau = () => ({ id: identifiant(), cree: new Date().toISOString(), statut: "brouillon", photos: [], mode: null });
  let depot = nouveau();
  let adresses = [];   // adresses temporaires des vignettes

  // ---------- Navigation : le bouton retour du téléphone revient à l'étape précédente
  const etapes = () => equipe ? ["photo", "contact"] : ["photo", "transport", "contact"];
  function montrer(vue) {
    if (["transport", "contact"].includes(vue) && !depot.photos.length) vue = "accueil";
    $$(".vue").forEach(v => { v.hidden = v.dataset.vue !== vue; });
    const rang = etapes().indexOf(vue);
    $$(".etape").forEach(e => { e.textContent = `Étape ${rang + 1} sur ${etapes().length}`; });
    if (vue === "accueil") peindreAccueil();
    if (vue === "contact") preparerContact();
    window.scrollTo(0, 0);
    $("#contenu").focus({ preventScroll: true });
  }
  function aller(vue, remplacer) {
    history[remplacer ? "replaceState" : "pushState"]({ vue }, "", "#" + vue);
    montrer(vue);
  }
  addEventListener("popstate", e => montrer((e.state && e.state.vue) || "accueil"));
  document.addEventListener("click", e => {
    const cible = e.target.closest("[data-aller]");
    if (cible) { e.preventDefault(); aller(cible.dataset.aller); }
    if (e.target.closest("[data-nouveau]")) aller("photo");
  });

  // ---------- Étape 1 : photos
  async function reduire(fichier) {
    let image;
    try { image = await createImageBitmap(fichier, { imageOrientation: "from-image" }); }
    catch {
      image = await new Promise((ok, ko) => {
        const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = URL.createObjectURL(fichier);
      });
    }
    const l = image.width, h = image.height, k = Math.min(1, COTE_MAX / Math.max(l, h));
    const toile = document.createElement("canvas");
    toile.width = Math.round(l * k); toile.height = Math.round(h * k);
    toile.getContext("2d").drawImage(image, 0, 0, toile.width, toile.height);
    // Redessiner l'image retire aussi la position et les autres données cachées de la photo.
    const blob = await new Promise(ok => toile.toBlob(ok, "image/jpeg", 0.82));
    if (!blob) throw new Error("image illisible");
    return { type: "image/jpeg", data: await blob.arrayBuffer() };
  }
  async function ajouter(fichiers) {
    const erreur = $("#erreur-photo"); erreur.hidden = true;
    for (const f of [...fichiers].slice(0, MAX_PHOTOS - depot.photos.length)) {
      try { depot.photos.push(await reduire(f)); }
      catch { erreur.textContent = "Cette image n'a pas pu être lue. Essayez avec l'appareil photo."; erreur.hidden = false; }
    }
    if (!depot.debut) depot.debut = Date.now();
    await garder(depot).catch(() => {});
    peindrePhotos();
  }
  function peindrePhotos() {
    adresses.forEach(a => URL.revokeObjectURL(a)); adresses = [];
    const liste = $("#vignettes"); liste.replaceChildren();
    depot.photos.forEach((p, i) => {
      const adresse = URL.createObjectURL(new Blob([p.data], { type: p.type })); adresses.push(adresse);
      const li = document.createElement("li"), img = document.createElement("img"), retirer = document.createElement("button");
      img.src = adresse; img.alt = `Photo ${i + 1}`;
      retirer.type = "button"; retirer.textContent = "×"; retirer.setAttribute("aria-label", `Retirer la photo ${i + 1}`);
      retirer.onclick = async () => { depot.photos.splice(i, 1); await garder(depot).catch(() => {}); peindrePhotos(); };
      li.append(img, retirer); liste.append(li);
    });
    const n = depot.photos.length;
    $("#cadre").classList.toggle("rempli", n > 0);
    $("#cadre").classList.toggle("plein", n >= MAX_PHOTOS);
    $("#texte-prise").textContent = n ? "Ajouter une photo" : "Prendre une photo";
    $("#suite-photo").disabled = n === 0;
  }
  for (const id of ["#prise", "#galerie"]) $(id).addEventListener("change", async e => { await ajouter(e.target.files); e.target.value = ""; });
  $("#suite-photo").addEventListener("click", () => aller(etapes()[1]));
  $("#lien-liste").href = C.liste || "#";

  // ---------- Étape 2 : transport
  $$('input[name="mode"]').forEach(r => r.addEventListener("change", () => {
    depot.mode = r.value; $("#bloc-collecte").hidden = r.value !== "collecte"; $("#erreur-transport").hidden = true;
  }));
  $("#position").addEventListener("click", () => {
    const etat = $("#etat-position");
    if (!navigator.geolocation) { etat.textContent = "Ce téléphone ne donne pas sa position. Écrivez l'adresse."; return; }
    etat.textContent = "Recherche de votre position…";
    navigator.geolocation.getCurrentPosition(async p => {
      depot.lat = +p.coords.latitude.toFixed(5); depot.lon = +p.coords.longitude.toFixed(5);
      try {
        const r = await fetch(`${C.adresse}?lon=${depot.lon}&lat=${depot.lat}&limit=1`);
        const trouve = (await r.json()).features[0];
        if (!trouve) throw new Error("aucune adresse");
        $("#adresse").value = trouve.properties.label;
        etat.textContent = "Adresse trouvée. Corrigez-la si besoin.";
      } catch { etat.textContent = "Position notée, mais pas d'adresse trouvée. Écrivez-la."; }
    }, () => { etat.textContent = "Position refusée ou introuvable. Écrivez l'adresse."; },
    { enableHighAccuracy: true, timeout: 15000 });
  });
  $("#suite-transport").addEventListener("click", () => {
    const erreur = $("#erreur-transport");
    const dire = t => { erreur.textContent = t; erreur.hidden = false; };
    if (!depot.mode) return dire("Choisissez l'une des deux réponses.");
    if (depot.mode === "collecte" && !$("#adresse").value.trim()) return dire("Indiquez où se trouve l'objet.");
    erreur.hidden = true;
    aller("contact");
  });

  // ---------- Étape 3 : contact
  function preparerContact() {
    const moi = memoire.lire("sc_moi") || {};
    if (!$("#nom").value) $("#nom").value = moi.nom || "";
    if (!$("#tel").value) $("#tel").value = moi.tel || "";
    if (!$("#mail").value) $("#mail").value = moi.mail || "";
    $("#bloc-contact").hidden = $("#bloc-accord").hidden = !!equipe;
    $("#titre-contact").textContent = equipe ? "Qui dépose ?" : "Comment vous répondre ?";
    $("#lib-nom").textContent = equipe ? "Votre prénom" : "Nom et prénom";
  }
  $("#formulaire").addEventListener("submit", async e => {
    e.preventDefault();
    const erreur = $("#erreur-contact");
    const dire = (t, champ) => { erreur.textContent = t; erreur.hidden = false; if (champ) $(champ).focus(); };
    const nom = $("#nom").value.trim(), tel = $("#tel").value.trim(), mail = $("#mail").value.trim();
    if (!nom) return dire(equipe ? "Indiquez votre prénom." : "Indiquez votre nom et votre prénom.", "#nom");
    if (!equipe) {
      if (!tel && !mail) return dire("Indiquez un téléphone ou un e-mail pour vous répondre.", "#tel");
      if (mail && !$("#mail").validity.valid) return dire("Cet e-mail semble incomplet.", "#mail");
      if (!$("#accord").checked) return dire("Cochez la case pour confirmer votre don.", "#accord");
    }
    erreur.hidden = true;
    memoire.ecrire("sc_moi", $("#retenir").checked ? { nom, tel, mail } : null);
    Object.assign(depot, {
      statut: "attente", nom, tel, mail,
      mode: equipe ? "sur_place" : depot.mode,
      remarque: $("#remarque").value.trim(),
      adresse: depot.mode === "collecte" ? $("#adresse").value.trim() : "",
      acces: depot.mode === "collecte" ? $("#acces").value.trim() : "",
      dispo: depot.mode === "collecte" ? $("#dispo").value.trim() : "",
      piege: $("#site").value,
      duree: depot.debut ? Math.round((Date.now() - depot.debut) / 1000) : 0
    });
    const bouton = $("#envoyer"); bouton.disabled = true; bouton.textContent = "Envoi en cours…";
    try { await garder(depot); }
    catch {
      bouton.disabled = false; bouton.textContent = "Envoyer mon dépôt";
      return dire("Ce téléphone refuse d'enregistrer le dépôt. Libérez de la place, puis réessayez.");
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const fait = depot;
    const etat = await envoyer(fait);
    bouton.disabled = false; bouton.textContent = "Envoyer mon dépôt";
    finir(fait, etat);
  });

  function finir(d, etat) {
    const tampon = $("#tampon"), parti = etat === "envoye";
    let reference = "";
    tampon.classList.toggle("tampon--attente", !parti);
    if (etat === "refuse") {
      tampon.textContent = "Refusé";
      $("#titre-fin").textContent = "Ce dépôt n'a pas pu être enregistré";
      $("#texte-fin").textContent = "Recommencez le dépôt. Si cela se reproduit, contactez la recyclerie.";
    } else if (parti) {
      tampon.textContent = "Bien reçu";
      reference = d.mode === "sur_place" ? d.ref : "";
      $("#titre-fin").textContent = "Merci, votre dépôt est arrivé";
      $("#texte-fin").textContent = d.mode === "sur_place" ? "Il est dans la liste des dépôts à valider."
        : d.mode === "collecte" ? "Nous regardons vos photos et nous vous disons si nous pouvons venir chercher l'objet."
        : "Nous regardons vos photos et nous vous répondons. Attendez notre réponse avant d'apporter l'objet.";
    } else {
      tampon.textContent = "En attente";
      $("#titre-fin").textContent = "Dépôt gardé sur ce téléphone";
      $("#texte-fin").textContent = C.envoi
        ? "Il partira dès que vous rouvrirez l'application avec du réseau. Gardez l'application d'ici là."
        : "L'application est en essai : l'envoi n'est pas encore branché.";
    }
    // Équipe : la référence à recopier sur l'étiquette de l'objet
    $("#reference").hidden = !reference;
    $("#reference-numero").textContent = reference || "";
    // Remise à zéro pour le dépôt suivant
    depot = nouveau();
    $("#formulaire").reset(); $("#adresse").value = $("#acces").value = $("#dispo").value = "";
    $$('input[name="mode"]').forEach(r => { r.checked = false; });
    $("#bloc-collecte").hidden = true; $("#etat-position").textContent = "";
    peindrePhotos();
    aller("fin", true);
  }

  // ---------- Envoi
  const enVol = new Set();
  async function envoyer(d) {
    if (!C.envoi || !navigator.onLine || enVol.has(d.id)) return "attente";
    enVol.add(d.id);
    const f = new FormData();
    const champs = { id: d.id, cree: d.cree, mode: d.mode, nom: d.nom, telephone: d.tel, email: d.mail, remarque: d.remarque,
      adresse: d.adresse, lat: d.lat, lon: d.lon, acces: d.acces, disponibilites: d.dispo,
      equipe: equipe || "", site: d.piege, duree: d.duree, photos: d.photos.length };
    for (const [k, v] of Object.entries(champs)) if (v != null && v !== "") f.append(k, v);
    d.photos.forEach((p, i) => f.append(`photo${i + 1}`, new Blob([p.data], { type: p.type }), `${d.id}-${i + 1}.jpg`));
    const arret = new AbortController(), minuterie = setTimeout(() => arret.abort(), 60000);
    try {
      const r = await fetch(C.envoi, { method: "POST", body: f, signal: arret.signal });
      // 409 : le serveur a déjà ce dépôt. Il est donc bien arrivé.
      // 408, 429 et 5xx : à réessayer plus tard. Autre 4xx : dépôt refusé, inutile de le renvoyer.
      const arrive = r.ok || r.status === 409;
      if (!arrive && (r.status >= 500 || r.status === 408 || r.status === 429)) return "attente";
      const reponse = await r.json().catch(() => ({}));
      if (/^SC[0-9]+$/.test(reponse.ref || "")) d.ref = reponse.ref;
      Object.assign(d, { statut: arrive ? "envoye" : "refuse", envoye: new Date().toISOString(), nb: d.photos.length, photos: [] });
      await garder(d);
      return d.statut;
    } catch { return "attente"; }
    finally { clearTimeout(minuterie); enVol.delete(d.id); }
  }
  async function vider() {
    for (const d of (await tous()).filter(d => d.statut === "attente")) await envoyer(d);
    if (!$('.vue[data-vue="accueil"]').hidden) peindreAccueil();
  }
  addEventListener("online", vider);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) vider(); });
  $("#envoyer-tout").addEventListener("click", vider);

  // ---------- Accueil
  const quand = iso => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  async function peindreAccueil() {
    $("#badge-equipe").hidden = $("#note-equipe").hidden = !equipe;
    const liste = (await tous().catch(() => [])).filter(d => d.statut !== "brouillon").sort((a, b) => b.cree.localeCompare(a.cree));
    const attente = liste.filter(d => d.statut === "attente").length;
    const alerte = $("#alerte-attente");
    alerte.hidden = !attente && !!C.envoi;
    alerte.textContent = !C.envoi ? "Application en essai : les dépôts restent sur ce téléphone, l'envoi n'est pas encore branché."
      : attente === 1 ? "1 dépôt attend le réseau pour partir." : `${attente} dépôts attendent le réseau pour partir.`;
    $("#suivi").hidden = !liste.length;
    $("#envoyer-tout").hidden = !attente || !C.envoi;
    $("#liste-depots").replaceChildren(...liste.map(d => {
      const li = document.createElement("li"), texte = document.createElement("span"), etat = document.createElement("span");
      const n = d.statut === "attente" ? d.photos.length : d.nb;
      texte.textContent = `${d.ref && d.mode === "sur_place" ? d.ref + ", " : ""}${quand(d.cree)}, ${n} photo${n > 1 ? "s" : ""}`;
      etat.className = "etat etat--" + d.statut;
      etat.textContent = { envoye: "Envoyé", refuse: "Refusé", attente: "En attente" }[d.statut];
      li.append(texte, etat); return li;
    }));
  }
  $("#quitter-equipe").addEventListener("click", () => { memoire.ecrire("sc_equipe", null); equipe = null; peindreAccueil(); });

  // ---------- Installer sur l'écran d'accueil
  // Android : le navigateur propose lui-même l'installation. iPhone : aucun moyen de l'ouvrir, on montre les gestes.
  const enApp = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const mobile = iphone || /Android/.test(navigator.userAgent);
  let invite = null;
  function peindreInstaller() { $("#installer").hidden = enApp() || !(invite || mobile); }
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); invite = e; peindreInstaller(); });
  addEventListener("appinstalled", () => {
    invite = null;
    $("#bouton-installer").hidden = $("#aide-autre").hidden = true;
    $("#etat-installer").textContent = "C'est installé. Ouvrez Seconde Chance depuis l'écran d'accueil.";
    $("#etat-installer").hidden = false;
  });
  $("#bouton-installer").addEventListener("click", async () => {
    if (invite) {
      const demande = invite; invite = null;
      demande.prompt();
      const choix = await demande.userChoice.catch(() => null);
      if (!choix || choix.outcome !== "accepted") peindreInstaller();
      return;
    }
    const aide = $(iphone ? "#aide-iphone" : "#aide-autre");
    aide.hidden = !aide.hidden;
    $("#bouton-installer").setAttribute("aria-expanded", String(!aide.hidden));
    // Sur iPhone, l'application installée ne voit pas ce que Safari a retenu.
    // Le code d'équipe est donc remis dans l'adresse que l'icône enregistrera.
    if (iphone && equipe) {
      const fiche = $('link[rel="manifest"]'); if (fiche) fiche.remove();
      history.replaceState(history.state, "", location.pathname + (aide.hidden ? "" : "?equipe=" + encodeURIComponent(equipe)));
    }
  });
  peindreInstaller();

  // ---------- Démarrage
  (async () => {
    const liste = await tous().catch(() => []);
    const limite = Date.now() - GARDE_JOURS * 864e5;
    for (const d of liste) if (d.statut !== "attente" && d.statut !== "brouillon" && Date.parse(d.envoye) < limite) await oublier(d.id);
    const brouillon = liste.find(d => d.statut === "brouillon" && d.photos.length);
    if (brouillon) depot = brouillon;
    peindrePhotos();
    aller("accueil", true);
    vider();
  })();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
