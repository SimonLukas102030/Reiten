/* ============================================================
   Firebase-Konfiguration
   ============================================================
   Anleitung (siehe README.md, Abschnitt "Firebase einrichten"):
   1.  https://console.firebase.google.com → "Projekt hinzufügen"
   2.  Authentication → Sign-in method → Google aktivieren
   3.  Firestore Database → Datenbank erstellen (Region: eur3)
   4.  Projektübersicht → Web-App registrieren → Config kopieren
   5.  Werte unten ersetzen, dann CONFIGURED = true setzen.

   Wenn CONFIGURED = false bleibt, läuft Galoppade ohne Login —
   Fortschritt wird nur lokal in localStorage gespeichert.
============================================================ */

export const firebaseConfig = {
  apiKey:            "YOUR_API_KEY",
  authDomain:        "YOUR_PROJECT.firebaseapp.com",
  projectId:         "YOUR_PROJECT",
  storageBucket:     "YOUR_PROJECT.appspot.com",
  messagingSenderId: "0000000000",
  appId:             "1:0000000000:web:abcdef",
};

// Auf true setzen, sobald die Werte oben echt sind.
export const CONFIGURED = false;
