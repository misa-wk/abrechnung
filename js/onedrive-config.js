/* Einstellungen der Web-Version. Die Anwendungs-ID ist kein Geheimnis: Sie benennt nur die App, ein Zugriff geht erst nach Anmeldung. */
window.ONEDRIVE_CONFIG = {
  appId: 'bb3b2fde-a0b3-4889-bf74-3cdd53fa2d7c',   // „Anwendungs-ID (Client)“ aus der App-Registrierung bei Microsoft; leer = Web-Version noch nicht eingerichtet
  anmeldung: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/',   // nur private Microsoft-Konten
  graph: 'https://graph.microsoft.com/v1.0/me/drive/special/approot'       // nur der eigene App-Ordner im OneDrive
};
