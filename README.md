# Seconde Chance

Application web pour téléphone de la recyclerie [Seconde Nature](https://www.seconde-nature.net) : déposer un objet avec une photo.

## État

L'écran « Déposer mes objets » fonctionne, y compris sans réseau. Chaque dépôt devient une demande à traiter par l'équipe de la recyclerie.

À venir : proposition de fiche à partir de la photo, puis « Derniers arrivages » pour les adhérents.

## Ce que fait l'application

1. **Photo** : une à trois photos, réduites à 1 600 px sur le téléphone. La position enregistrée dans la photo est retirée.
2. **Transport** : « Je l'apporte » ou « Je ne peux pas le transporter ». Dans le second cas, l'adresse est proposée à partir de la position (service public de l'IGN) et reste modifiable.
3. **Contact** : nom, téléphone ou e-mail, accord de don.

Un dépôt est d'abord gardé sur le téléphone, puis envoyé. Sans réseau, il part à la réouverture de l'application. Chaque dépôt porte un numéro unique : le serveur répond `409` s'il l'a déjà reçu. Une réponse `408`, `429` ou `5xx` fait réessayer plus tard ; une autre réponse `4xx` marque le dépôt comme refusé.

**Mode équipe** : ouvrir l'application avec `?equipe=CODE` enregistre le code sur le téléphone. Le parcours passe à deux étapes (photo, prénom) pour les objets déjà sur place.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Les écrans |
| `app.css` | L'apparence |
| `app.js` | Photos, stockage sur le téléphone, envoi |
| `sw.js` | Ouverture sans réseau. Changer `VERSION` à chaque mise en ligne |
| `config.js` | Adresses des services. **Aucun secret : ce dépôt est public** |
| `polices/` | Bricolage Grotesque, licence SIL OFL |

Pas d'outil de construction ni de dépendance : ce sont des fichiers statiques.

## Essayer sur son ordinateur

```sh
python3 -m http.server 8000
```

Puis ouvrir `http://localhost:8000`.

## Envoi d'un dépôt

`POST` en `multipart/form-data` vers l'adresse `envoi`, avec les champs `id`, `cree`, `mode` (`apport`, `collecte` ou `sur_place`), `nom`, `telephone`, `email`, `remarque`, `adresse`, `lat`, `lon`, `acces`, `disponibilites`, `equipe`, `duree`, `photos`, et les fichiers `photo1` à `photo3`. Le champ `site` est un piège à robots : il doit arriver vide.
