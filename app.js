/* Seconde Chance : dépôt d'un objet par photo, utilisable sans réseau.
   Un dépôt est d'abord gardé sur le téléphone, puis envoyé quand le réseau est là. */
(() => {
  "use strict";
  const C = window.SC_CONFIG || {};
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const MAX_PHOTOS = 3, MAX_OBJETS = 10, COTE_MAX = 1600, GARDE_JOURS = 30;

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
  if (parametres.get("equipe")) memoire.ecrire("sc_equipe", parametres.get("equipe").slice(0, 40));
  // Lien « Installer l'application » du site : l'accueil s'ouvre sur l'installation.
  const versInstallation = parametres.has("installer");
  if (parametres.get("equipe") || versInstallation) history.replaceState(null, "", location.pathname);
  let equipe = memoire.lire("sc_equipe");

  // ---------- Le dépôt en cours : un ou plusieurs objets, chacun avec ses photos et sa précision.
  // À l'envoi, chaque objet devient un dépôt séparé, avec son propre numéro.
  const identifiant = () => crypto.randomUUID ? crypto.randomUUID()
    : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
  const nouveau = () => ({ id: identifiant(), cree: new Date().toISOString(), statut: "brouillon", objets: [], mode: null });
  let depot = nouveau();
  let adresses = [];   // adresses temporaires des vignettes

  // ---------- Navigation : le bouton retour du téléphone revient à l'étape précédente
  const etapes = () => equipe ? ["photo", "contact"] : ["photo", "transport", "contact"];
  function montrer(vue) {
    if (["transport", "contact"].includes(vue) && !depot.objets.length) vue = "accueil";
    $$(".vue").forEach(v => { v.hidden = v.dataset.vue !== vue; });
    const rang = etapes().indexOf(vue);
    $$(".etape").forEach(e => { e.textContent = `Étape ${rang + 1} sur ${etapes().length}`; });
    if (vue === "accueil") peindreAccueil();
    if (vue === "contact") preparerContact();
    window.scrollTo(0, 0);
    $("#contenu").focus({ preventScroll: true });
  }
  let nouvelleVersion = false;
  function aller(vue, remplacer) {
    history[remplacer ? "replaceState" : "pushState"]({ vue }, "", "#" + vue);
    if (vue === "accueil" && nouvelleVersion) { location.reload(); return; }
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
  // Range des photos : dans l'objet « cible » (son rang), dans un nouvel objet, ou un objet par photo.
  async function ranger(fichiers, cible) {
    const erreur = $("#erreur-photo"); erreur.hidden = true;
    const dire = t => { erreur.textContent = t; erreur.hidden = false; };
    let objet = typeof cible === "number" ? depot.objets[cible] : null;
    for (const f of [...fichiers]) {
      if (cible === "chacun") objet = null;
      if (objet && objet.photos.length >= MAX_PHOTOS) { dire(`${MAX_PHOTOS} photos au plus par objet.`); break; }
      if (!objet && depot.objets.length >= MAX_OBJETS) { dire(`${MAX_OBJETS} objets au plus par dépôt. Envoyez ceux-ci, puis recommencez.`); break; }
      try {
        const photo = await reduire(f);
        if (!objet) { objet = { photos: [], remarque: "" }; depot.objets.push(objet); }
        objet.photos.push(photo);
      } catch { dire("Cette image n'a pas pu être lue. Essayez avec l'appareil photo."); }
    }
    if (!depot.debut) depot.debut = Date.now();
    await garder(depot).catch(() => {});
    peindrePhotos();
  }
  const element = (nom, classe, texte) => { const e = document.createElement(nom); if (classe) e.className = classe; if (texte) e.textContent = texte; return e; };
  let frappe;
  function peindrePhotos() {
    adresses.forEach(a => URL.revokeObjectURL(a)); adresses = [];
    const n = depot.objets.length;
    $("#objets").replaceChildren(...depot.objets.map((objet, rang) => {
      const bloc = element("li", "objet");
      if (n > 1) bloc.append(element("h2", "", `Objet ${rang + 1}`));
      const liste = element("ul", "vignettes");
      objet.photos.forEach((p, i) => {
        const adresse = URL.createObjectURL(new Blob([p.data], { type: p.type })); adresses.push(adresse);
        const li = element("li"), img = element("img"), retirer = element("button", "", "×");
        img.src = adresse; img.alt = `Objet ${rang + 1}, photo ${i + 1}`;
        retirer.type = "button"; retirer.setAttribute("aria-label", `Retirer la photo ${i + 1} de l'objet ${rang + 1}`);
        retirer.onclick = async () => {
          objet.photos.splice(i, 1);
          if (!objet.photos.length) depot.objets.splice(rang, 1);
          await garder(depot).catch(() => {}); peindrePhotos();
        };
        li.append(img, retirer); liste.append(li);
      });
      if (objet.photos.length < MAX_PHOTOS) {
        const li = element("li"), plus = element("label", "vignettes__plus", "Même objet");
        plus.htmlFor = "prise"; plus.dataset.cible = rang; li.append(plus); liste.append(li);
      }
      const champ = element("input"); champ.type = "text"; champ.maxLength = 300; champ.value = objet.remarque || "";
      champ.placeholder = "Une précision ? (facultatif)"; champ.setAttribute("aria-label", `Précision sur l'objet ${rang + 1}, facultatif`);
      champ.oninput = () => {
        objet.remarque = champ.value;
        // Enregistré au fil de la frappe : rien n'est perdu si l'application se ferme.
        clearTimeout(frappe); const enCours = depot;
        frappe = setTimeout(() => { if (enCours === depot) garder(enCours).catch(() => {}); }, 300);
      };
      bloc.append(liste, champ); return bloc;
    }));
    $("#cadre").classList.toggle("rempli", n > 0);
    $("#cadre").classList.toggle("plein", n >= MAX_OBJETS);
    $("#texte-prise").textContent = n ? "Ajouter un autre objet" : "Prendre une photo";
    $("#suite-photo").disabled = n === 0;
    $("#suite-photo").textContent = n > 1 ? `Continuer avec ${n} objets` : "Continuer";
    $("#question").hidden = true;
  }
  // Appareil photo : la cible est le bouton touché (« Même objet » ou un nouvel objet).
  let ciblePrise = "nouveau";
  document.addEventListener("click", e => {
    const etiquette = e.target.closest('label[for="prise"]');
    if (etiquette) ciblePrise = etiquette.dataset.cible === undefined ? "nouveau" : Number(etiquette.dataset.cible);
  });
  $("#prise").addEventListener("change", async e => { await ranger(e.target.files, ciblePrise); e.target.value = ""; ciblePrise = "nouveau"; });
  // Galerie : on demande ce que montrent les photos dès qu'il peut y avoir un doute.
  $("#galerie").addEventListener("change", async e => {
    const fichiers = [...e.target.files]; e.target.value = "";
    const n = depot.objets.length, dernier = depot.objets[n - 1];
    if (!fichiers.length) return;
    if (!n && fichiers.length === 1) return ranger(fichiers, "nouveau");
    const choix = [];
    if (fichiers.length > 1) choix.push(["Un objet par photo", "chacun"]);
    choix.push([n ? (fichiers.length > 1 ? "Un seul autre objet" : "Un autre objet") : "Un seul objet", "nouveau"]);
    if (dernier && dernier.photos.length < MAX_PHOTOS) choix.push([n > 1 ? `Encore l'objet ${n}` : "Le même objet", n - 1]);
    $("#question-titre").textContent = fichiers.length > 1 ? `Ces ${fichiers.length} photos montrent :` : "Cette photo montre :";
    $("#question-choix").replaceChildren(...choix.map(([texte, cible]) => {
      const b = element("button", "bouton bouton--second", texte); b.type = "button";
      b.onclick = () => ranger(fichiers, cible); return b;
    }));
    $("#question").hidden = false; $("#question").scrollIntoView({ block: "nearest" });
  });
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
      $("#erreur-transport").hidden = true;
      // Sans réseau, la position suffit : l'adresse sera retrouvée à la réception du dépôt.
      const plusTard = "Position notée. Nous retrouverons l'adresse à la réception. Vous pouvez aussi l'écrire.";
      if (!navigator.onLine) { etat.textContent = plusTard; return; }
      try {
        const r = await fetch(`${C.adresse}?lon=${depot.lon}&lat=${depot.lat}&limit=1`);
        const trouve = (await r.json()).features[0];
        if (!trouve) throw new Error("aucune adresse");
        $("#adresse").value = trouve.properties.label;
        etat.textContent = "Adresse trouvée. Corrigez-la si besoin.";
      } catch { etat.textContent = plusTard; }
    }, () => { etat.textContent = "Position refusée ou introuvable. Écrivez l'adresse."; },
    { enableHighAccuracy: true, timeout: 15000 });
  });
  $("#suite-transport").addEventListener("click", () => {
    const erreur = $("#erreur-transport");
    const dire = t => { erreur.textContent = t; erreur.hidden = false; };
    if (!depot.mode) return dire("Choisissez l'une des deux réponses.");
    if (depot.mode === "collecte" && !$("#adresse").value.trim() && depot.lat == null) return dire("Indiquez où se trouve l'objet : votre position ou une adresse.");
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
    const total = depot.objets.length, collecte = !equipe && depot.mode === "collecte";
    const commun = {
      statut: "attente", nom, tel, mail, mode: equipe ? "sur_place" : depot.mode,
      adresse: collecte ? $("#adresse").value.trim() : "", acces: collecte ? $("#acces").value.trim() : "", dispo: collecte ? $("#dispo").value.trim() : "",
      lat: collecte ? depot.lat : null, lon: collecte ? depot.lon : null, piege: $("#site").value,
      duree: depot.debut ? Math.round((Date.now() - depot.debut) / 1000) : 0, total
    };
    // Le numéro de chaque objet est fixé une fois pour toutes, même si l'on touche deux fois « Envoyer ».
    const faits = depot.objets.map((o, i) => ({ ...commun, id: o.id || (o.id = identifiant()), cree: depot.cree, rang: i + 1, remarque: (o.remarque || "").trim(), photos: o.photos }));
    const apercus = faits.map(f => URL.createObjectURL(new Blob([f.photos[0].data], { type: f.photos[0].type })));
    clearTimeout(frappe);
    const bouton = $("#envoyer"); bouton.disabled = true;
    const rendre = () => { bouton.disabled = false; bouton.textContent = "Envoyer mon dépôt"; };
    try {
      await operer("readwrite", s => { faits.forEach(f => s.put(f)); return s.delete(depot.id); });
    } catch {
      rendre();
      return dire("Ce téléphone refuse d'enregistrer le dépôt. Libérez de la place, puis réessayez.");
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    for (const f of faits) {
      bouton.textContent = total > 1 ? `Envoi de l'objet ${f.rang} sur ${total}…` : "Envoi en cours…";
      await envoyer(f);
    }
    rendre();
    finir(faits, apercus);
  });

  function finir(faits, apercus) {
    const n = faits.length, combien = st => faits.filter(f => f.statut === st).length;
    const envoyes = combien("envoye"), refuses = combien("refuse"), attente = combien("attente"), mode = faits[0].mode;
    const tampon = $("#tampon"), titre = $("#titre-fin"), texte = $("#texte-fin"), s = n > 1 ? "s" : "";
    tampon.classList.toggle("tampon--attente", envoyes < n);
    if (envoyes === n) {
      tampon.textContent = "Bien reçu";
      titre.textContent = n > 1 ? `Merci, vos ${n} objets sont arrivés` : "Merci, votre dépôt est arrivé";
      texte.textContent = mode === "sur_place" ? "À valider par l'équipe dans la liste des dépôts."
        : mode === "collecte" ? `Nous regardons vos photos et nous vous disons si nous pouvons venir chercher ${n > 1 ? "les objets" : "l'objet"}.`
        : `Nous regardons vos photos et nous vous répondons. Attendez notre réponse avant d'apporter ${n > 1 ? "les objets" : "l'objet"}.`;
    } else if (refuses) {
      tampon.textContent = "Non enregistré";
      titre.textContent = n > 1 ? `${refuses} objet${refuses > 1 ? "s" : ""} sur ${n} n'${refuses > 1 ? "ont" : "a"} pas pu être enregistré${refuses > 1 ? "s" : ""}` : "Ce dépôt n'a pas pu être enregistré";
      texte.textContent = "Recommencez le dépôt. Si cela se reproduit, contactez la recyclerie.";
    } else {
      tampon.textContent = "En attente";
      titre.textContent = n > 1 ? `${attente} objet${attente > 1 ? "s" : ""} sur ${n} gardé${attente > 1 ? "s" : ""} sur ce téléphone` : "Dépôt gardé sur ce téléphone";
      texte.textContent = C.envoi
        ? `${attente > 1 ? "Ils partiront" : "Il partira"} dès que vous rouvrirez l'application avec du réseau. Gardez l'application d'ici là.`
        : "L'application est en essai : l'envoi n'est pas encore branché.";
    }
    // Équipe : la référence à recopier sur l'étiquette de chaque objet, à côté de sa photo
    const refs = faits.map((f, i) => ({ ref: f.ref, image: apercus[i] })).filter(x => x.ref && mode === "sur_place");
    $("#reference").hidden = !refs.length;
    $("#reference-texte").textContent = refs.length > 1 ? "Écrivez ces références sur les étiquettes" : "Écrivez cette référence sur l'étiquette";
    $("#reference-liste").replaceChildren(...refs.map(x => {
      const li = element("li"), img = element("img"); img.src = x.image; img.alt = "";
      li.append(img, element("strong", "", x.ref)); return li;
    }));
    // Remise à zéro pour le dépôt suivant
    depot = nouveau();
    $("#formulaire").reset(); $("#adresse").value = $("#acces").value = $("#dispo").value = "";
    $$('input[name="mode"]').forEach(r => { r.checked = false; });
    $("#bloc-collecte").hidden = true; $("#etat-position").textContent = "";
    peindrePhotos();
    delete $("#etat-prevenir").dataset.message;
    aller("fin", true);
    // Rattache ces dépôts au téléphone s'il est déjà abonné, sinon propose de prévenir.
    suivre().then(peindrePrevenir);
  }

  // ---------- Envoi
  const enVol = new Set();
  async function envoyer(d) {
    if (!C.envoi || !navigator.onLine || enVol.has(d.id)) return "attente";
    enVol.add(d.id);
    const f = new FormData();
    const champs = { id: d.id, cree: d.cree, mode: d.mode, nom: d.nom, telephone: d.tel, email: d.mail, remarque: d.remarque,
      adresse: d.adresse, lat: d.lat, lon: d.lon, acces: d.acces, disponibilites: d.dispo,
      equipe: equipe || "", site: d.piege, duree: d.duree, photos: d.photos.length, objet: d.rang, objets: d.total };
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
    await suivre();
    if (!$('.vue[data-vue="accueil"]').hidden) peindreAccueil();
  }
  addEventListener("online", vider);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) vider(); });
  $("#envoyer-tout").addEventListener("click", vider);

  // ---------- Accueil
  const quand = iso => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  async function peindreAccueil() {
    $("#badge-equipe").hidden = $("#note-equipe").hidden = !equipe;
    peindrePrevenir();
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
      const decision = d.statut === "envoye" && d.etat;
      const date = `${quand(d.cree)}, ${n} photo${n > 1 ? "s" : ""}`;
      if (decision && d.objet) texte.append(element("strong", "", d.objet), element("span", "date", date));
      else texte.textContent = (d.ref && d.mode === "sur_place" ? d.ref + ", " : "") + date;
      if (decision && SCSuivi.detail(d)) texte.append(element("span", "reponse", SCSuivi.detail(d)));
      etat.className = "etat etat--" + (decision ? "d-" + d.etat : d.statut);
      etat.textContent = decision ? SCSuivi.LIBELLES[d.etat] || "Envoyé" : { envoye: "Envoyé", refuse: "Non enregistré", attente: "En attente" }[d.statut];
      li.append(texte, etat); return li;
    }));
  }
  $("#quitter-equipe").addEventListener("click", () => { memoire.ecrire("sc_equipe", null); equipe = null; peindreAccueil(); });

  // ---------- Réponses de la recyclerie et notifications
  const peutPrevenir = () => !!C.cleNotifications && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const abonnement = async () => {
    if (!peutPrevenir() || Notification.permission !== "granted" || memoire.lire("sc_sans_notification")) return null;
    const fiche = await navigator.serviceWorker.getRegistration();
    return fiche ? fiche.pushManager.getSubscription() : null;
  };
  // Demande l'état des dépôts. Un téléphone abonné y rattache aussi ses nouveaux dépôts.
  async function suivre() {
    if (!navigator.onLine) return;
    const a = await abonnement().catch(() => null);
    await SCSuivi.actualiser({ abonnement: a ? a.endpoint : "" }).catch(() => {});
  }
  async function peindrePrevenir() {
    const abonne = !!(await abonnement().catch(() => null));
    const suivis = equipe ? 0 : (await SCSuivi.suivis().catch(() => [])).length;
    $$("[data-prevenir]").forEach(b => { b.hidden = !suivis || abonne || !peutPrevenir() || Notification.permission === "denied"; });
    $("#note-prevenir").hidden = !abonne;
    // iPhone : les notifications n'existent que dans l'application installée.
    const etat = $("#etat-prevenir"), installer = suivis && !peutPrevenir() && iphone && !enApp();
    if (installer) etat.textContent = "Pour être prévenu sur cet iPhone, installez l'application depuis l'accueil, puis faites-y vos prochains dépôts.";
    etat.hidden = !installer && !etat.dataset.message;
  }
  function direPrevenir(t) { const e = $("#etat-prevenir"); e.textContent = t; e.dataset.message = "1"; e.hidden = false; }
  async function prevenir() {
    try {
      if (await Notification.requestPermission() !== "granted") { direPrevenir("Notifications refusées. Vous recevrez la réponse par e-mail si vous en avez donné un."); return; }
      memoire.ecrire("sc_sans_notification", null);
      const fiche = await navigator.serviceWorker.ready;
      const cle = Uint8Array.from(atob(C.cleNotifications.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
      const a = await fiche.pushManager.getSubscription() || await fiche.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle });
      await SCSuivi.actualiser({ abonnement: a.endpoint });
      direPrevenir("C'est noté. Ce téléphone vous préviendra de notre réponse.");
    } catch { direPrevenir("Les notifications n'ont pas pu être activées. Réessayez avec du réseau."); }
    finally { peindrePrevenir(); peindreAccueil(); }
  }
  $$("[data-prevenir]").forEach(b => b.addEventListener("click", prevenir));
  $("#ne-plus-prevenir").addEventListener("click", async () => {
    const a = await abonnement().catch(() => null);
    memoire.ecrire("sc_sans_notification", true);
    if (a) { await SCSuivi.actualiser({ abonnement: a.endpoint, arret: true }).catch(() => {}); await a.unsubscribe().catch(() => {}); }
    peindrePrevenir();
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => {
    if (e.data === "accueil") aller("accueil"); else if (e.data === "suivi") peindreAccueil();
  });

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
    const brouillon = liste.find(d => d.statut === "brouillon" && ((d.objets || []).length || (d.photos || []).length));
    if (brouillon) {
      // Brouillon d'une version précédente : toutes ses photos montraient un seul objet.
      if (!brouillon.objets) { brouillon.objets = [{ photos: brouillon.photos, remarque: "" }]; delete brouillon.photos; }
      depot = brouillon;
    }
    peindrePhotos();
    aller("accueil", true);
    if (versInstallation && !$("#installer").hidden) {
      if (iphone) $("#bouton-installer").click();
      $("#installer").scrollIntoView({ block: "center" });
    }
    vider();
  })();
  // Nouvelle version : elle s'applique tout de suite à l'accueil, sinon au retour à l'accueil, jamais pendant une saisie.
  if ("serviceWorker" in navigator) {
    const dejaInstallee = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!dejaInstallee) return;
      nouvelleVersion = true;
      if (!$('.vue[data-vue="accueil"]').hidden) location.reload();
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(fiche => {
      document.addEventListener("visibilitychange", () => { if (!document.hidden) fiche.update().catch(() => {}); });
    }).catch(() => {});
  }
})();
