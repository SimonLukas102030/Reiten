# Galoppade — 3D-Reit-Trainer

Browser-basierter 3D-Simulator zum Üben des Hürdensprungs. Erste-Person aus
dem Sattel, zwei Knöpfe für die Stride-Länge, Sprung wird automatisch
ausgelöst wenn der Take-off-Abstand passt. Mit optionalem Google-Login werden
Fortschritt und Statistik geräteübergreifend in Firebase gespeichert; ohne
Login fällt es auf `localStorage` zurück.

## Was wird trainiert?

Das Spiel modelliert den **Take-off-Punkt** — das Kernproblem des
Spring-Reitens. Drei Größen interagieren:

| Größe | Bedeutung im Spiel |
|---|---|
| **Hürdenhöhe** (`h`) | Steht in der Mitte des Reitplatzes. Konfigurierbar 0,4 – 1,5 m. |
| **Stride-Länge** | Länge eines Galoppsprungs in Metern (typisch 3,5 m). Mit den zwei großen Knöpfen verkürzt oder verlängerst du den Stride live im Anlauf. |
| **Take-off-Distanz** | Wo das Pferd vor der Hürde abspringt. Faustregel im Reiten: ideal ist ~1× Hürdenhöhe vor der Stange. |

### Sprung-Bewertung (`progress.js#verdictForRatio`)

Das Verhältnis `ratio = takeoff_distance / fence_height` entscheidet:

| ratio | Bewertung | XP |
|---|---|---|
| `< 0.45` | Stange gerissen — zu nah | 3 |
| `0.45 – 0.65` | Mit Glück drüber | 6 |
| `0.65 – 0.85` | Sauber | 12 |
| `0.85 – 1.30` | **Perfekt** | 25 |
| `1.30 – 1.55` | Sauber | 12 |
| `1.55 – 1.85` | Mit Glück drüber | 6 |
| `> 1.85` oder kein Sprung | Verweigerung | 1 |

### Verbesserungsvorschläge

`progress.js#analyzeRecent` schaut sich die letzten 10 Versuche an und gibt
bis zu 3 konkrete Tipps zurück. Aggregierte Indikatoren:

- **Mittelwert von `ratio`** > 1.35 → "du springst zu früh ab, verkürze früher"
- **Mittelwert von `ratio`** < 0.75 → "du kommst zu nah, längerer Stride im Anlauf"
- **3+ Verweigerungen** in 10 → "fang früher mit Stride-Anpassen an"
- **3+ Stangen** in 10 → "längere Stride, dann springt das Pferd früher ab"
- **Stddev > 0.45** → "deine Sprünge schwanken — Stride früher fixieren"
- **Stddev < 0.15 und mean in idealer Zone** → "sehr konstant, probier was Höheres"

## Architektur

```
projects/pferde-springen/
├── index.html         Landing (Hero, Features, How-it-works)
├── trainer.html       3D-Trainer (Vollbild Canvas + HUD)
├── profil.html        Dashboard (Level, Stats, Tipps, Historie)
├── style.css          Eigenes Design — warmes Sattel/Sand-Theme,
│                      Fraunces (Display) + Inter (Body)
├── trainer.js         Three.js-Scene, Galopp-Bewegung, Sprung-Logik
├── profil.js          Dashboard-Renderer
├── progress.js        XP-/Level-/Bewertungs-Logik (pure functions)
├── app.js             Auth + Storage-Layer
│                      → Firestore wenn eingeloggt
│                      → localStorage als Fallback
├── firebase-config.js Firebase-API-Keys (Platzhalter, MUSST DU ausfüllen)
└── README.md
```

**Three.js** wird per ESM-CDN importiert (`unpkg.com/three@0.160.0`), keine
Build-Pipeline. Funktioniert auf jedem statischen Hosting.

**Firebase** wird per ESM-CDN dynamisch nachgeladen — wenn `CONFIGURED=false`
in `firebase-config.js` steht, läuft das Modul gar nicht erst los, alle Daten
landen in `localStorage`. Erst wenn du echte Keys einträgst, wird der
Login-Knopf aktiv.

## Firebase einrichten (für Login + Cloud-Speicher)

1. **Projekt anlegen.** [console.firebase.google.com](https://console.firebase.google.com)
   → "Projekt hinzufügen" → Name z.B. "galoppade".
   Google Analytics kannst du deaktivieren, brauchst du nicht.

2. **Web-App registrieren.** Im Projekt-Übersicht auf das `</>`-Symbol klicken,
   App-Nickname eintragen, **kein** Firebase Hosting nötig. Du bekommst danach
   ein Code-Snippet mit `firebaseConfig`. Diese Werte (apiKey, authDomain,
   projectId, storageBucket, messagingSenderId, appId) ersetzt du in
   `firebase-config.js`. **Setze danach `CONFIGURED = true`.**

3. **Authentication aktivieren.** Linke Sidebar → "Authentication" → "Get
   started" → Tab "Sign-in method" → "Google" auswählen → "Aktivieren" →
   Support-Mail eintragen → speichern.

4. **Autorisierte Domains eintragen.** Auch unter "Authentication", Tab
   "Settings" → "Authorized domains". `localhost` ist schon drin (für lokales
   Testen). Für die Live-Site fügst du noch deinen GitHub-Pages-Host hinzu —
   z.B. `dein-username.github.io` und/oder `simonsstudios.de`.

5. **Firestore-Datenbank anlegen.** Linke Sidebar → "Firestore Database" →
   "Datenbank erstellen" → Modus: "Im Produktionsmodus starten" → Region
   `eur3 (europe-west)`. Region nicht vergessen — die ist später nicht mehr
   änderbar.

6. **Firestore-Rules setzen.** Sobald die Datenbank steht, Tab "Rules" →
   diesen Block einfügen, dann "Veröffentlichen":

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{uid} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```

   Bedeutung: jeder eingeloggte User darf **nur** sein eigenes
   `users/{seine-uid}`-Dokument lesen/schreiben. Niemand sonst.

Wenn du Schritt 1–6 durch hast, sollte der Login-Knopf in Galoppade
funktionieren. Beim ersten Login wird automatisch ein User-Dokument unter
`users/{uid}` angelegt.

## Deploy auf GitHub Pages

Galoppade ist reines HTML/CSS/JS — kein Build nötig. Zwei Wege:

### Variante A — als eigenständiges Repo (empfohlen, einfache URL)

```bash
cd projects/pferde-springen/
git init
git add .
git commit -m "Initial: Galoppade"
git branch -M main
gh repo create galoppade --public --source=. --push     # GitHub CLI
# oder manuell auf github.com/new das Repo anlegen + git remote add + git push
```

Dann auf github.com → Repo → Settings → Pages → Source: "Deploy from
branch", Branch: `main` / `(root)`. Nach 1–2 Minuten ist die Seite unter
`https://<username>.github.io/galoppade/` erreichbar.

**Wichtig:** diese Domain anschließend in den Firebase Authorized Domains
eintragen (Schritt 4 oben), sonst funktioniert der Google-Login dort nicht.

### Variante B — als Subpfad im IT-Hub-Repo

Wenn der ganze IT-Workspace mal in einem GitHub-Repo landet, ist Galoppade
unter `<username>.github.io/<repo>/projects/pferde-springen/` automatisch mit
deployed. Auch hier die Pages-Domain in Firebase eintragen.

## Lokal testen

Wegen ES-Modules braucht es einen lokalen Server (file:// blockiert
Module-Imports im Browser). Aus dem Projekt-Ordner:

```bash
py -m http.server 8000
```

Dann `http://localhost:8000/index.html` öffnen. Login-Tests funktionieren
auf `localhost` ohne weitere Domain-Eintragung in Firebase.

## Steuerung

- **+ / − Knöpfe** (oder ← / → auf der Tastatur): Stride verlängern/verkürzen
- **R** (oder Leertaste): Versuch neu starten
- **Esc**: Settings-Panel oder Verdict-Overlay schließen
- **Settings-Zahnrad** rechts oben: Hürdenhöhe, Anlauf, Tempo, Marker an/aus

## Reit-Vokabular (für die Entwickler-Note)

- **Stride** — ein Galoppsprung. Längen-Einheit beim Anlauf.
- **Take-off** — Absprung. Der Punkt, an dem das Pferd den Boden verlässt.
- **Galoppade** — die Galopp-Phase vor einer Hürde, in der die letzten 4–6
  Stride das Tempo + die Schrittlänge auf den idealen Take-off ausrichten.
- **Refusing** / Verweigerung — Pferd springt nicht, bremst oder dreht ab.
- **Knocking down** — Pferd berührt die Stange beim Drüberspringen, sie fällt.

## Bekannte Vereinfachungen

- Kein echter Pferde-Körper unter dem Reiter — nur Hals und Kopf vor der
  Kamera. Das spart Modellierung und ist optisch ähnlich der echten
  Reiter-Perspektive (man sieht ja unten am eigenen Pferd nicht den Bauch).
- Galopp-Rhythmus ist als Doppel-Sinus modelliert, nicht als echter
  3-Schlag-Galopp. Reicht fürs Gefühl, ist aber nicht biomechanisch akkurat.
- Die Take-off-Decision ist deterministisch (kommt der nächste Stride hinter
  die Hürde, springt das Pferd jetzt). Echte Pferde haben da mehr Eigenleben
  und können auch verweigern, wenn der Reiter "auf einer schlechten
  Distanz" ankommt — das ist im Modell als ratio > 1.85 abgebildet.
- Keine Sound-Effekte. Galopp-Geräusch + Sprung-Hopps wären schöner, sind
  aber ein eigener Schritt (autoplay-Restrictions im Browser, Asset-Hosting).
