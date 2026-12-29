// Réglages de l'application. Aucun secret ici : ce fichier est public.
self.SC_CONFIG = {
  // Adresse qui reçoit les dépôts. Elle n'accepte que les envois faits depuis le site de l'association.
  envoi: "https://n8n.seconde-nature.net/webhook/seconde-chance/depot",
  // État des dépôts d'un téléphone, et inscription aux notifications.
  suivi: "https://n8n.seconde-nature.net/webhook/seconde-chance/suivi",
  // Clé publique des notifications. La clé privée est dans n8n.
  cleNotifications: "BOAVabeZlPnYJ0_FLic8vOI8M1F2jcUBfHRkhh9CIoBdZXAL7S95uNlHVUewpdFCZBK3BtABk5at-aIcAdjM8Uc",
  // Service public de l'IGN : adresse à partir d'une position.
  adresse: "https://data.geopf.fr/geocodage/reverse",
  // Page du site qui dit ce que la recyclerie accepte.
  liste: "https://www.seconde-nature.net/collected_items/"
};
