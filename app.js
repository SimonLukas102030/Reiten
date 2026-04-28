/* ============================================================
   app.js — Auth-Layer (Firebase Google) + Storage-Layer
   ============================================================
   Bietet eine einheitliche API, egal ob:
     - User eingeloggt ist  → Firestore
     - User Gast ist        → localStorage
     - Firebase nicht konfiguriert ist → localStorage (immer)

   Wird auf jeder Seite geladen, damit das Auth-Widget in der
   Navigation überall stimmig ist.
============================================================ */

import { firebaseConfig, CONFIGURED } from './firebase-config.js';
import { newProfile, applyAttempt, levelForXp, levelProgress } from './progress.js';

const FB_VERSION = '10.13.0';
const LS_KEY     = 'galoppade-profile-v1';

let _fb = null;          // { auth, db, provider, ...sdk-fns }
let _user = null;        // Firebase user oder null
let _profile = null;     // gecachtes Profil-Objekt
let _initPromise = null;

const _profileListeners = new Set();
const _authListeners    = new Set();

// ---------- Firebase-Init (lazy + safe) ----------

async function ensureFirebase() {
  if (!CONFIGURED) return null;
  if (_fb) return _fb;
  if (_initPromise) return _initPromise;

  _initPromise = (async () => {
    try {
      const [appMod, authMod, fsMod] = await Promise.all([
        import(`https://www.gstatic.com/firebasejs/${FB_VERSION}/firebase-app.js`),
        import(`https://www.gstatic.com/firebasejs/${FB_VERSION}/firebase-auth.js`),
        import(`https://www.gstatic.com/firebasejs/${FB_VERSION}/firebase-firestore.js`),
      ]);
      const app  = appMod.initializeApp(firebaseConfig);
      const auth = authMod.getAuth(app);
      const db   = fsMod.getFirestore(app);
      const provider = new authMod.GoogleAuthProvider();

      _fb = {
        app, auth, db, provider,
        signInWithPopup:  authMod.signInWithPopup,
        signOut:          authMod.signOut,
        onAuthStateChanged: authMod.onAuthStateChanged,
        doc:              fsMod.doc,
        getDoc:           fsMod.getDoc,
        setDoc:           fsMod.setDoc,
        updateDoc:        fsMod.updateDoc,
        serverTimestamp:  fsMod.serverTimestamp,
      };

      // Auth-Listener wiring
      _fb.onAuthStateChanged(auth, async (u) => {
        _user = u || null;
        if (u) {
          _profile = await loadProfileFromFirestore(u);
        } else {
          _profile = loadProfileFromLocal();
        }
        _emitAuth();
        _emitProfile();
      });

      return _fb;
    } catch (e) {
      console.warn('[Galoppade] Firebase nicht ladbar — Gast-Modus.', e);
      _fb = null;
      return null;
    }
  })();
  return _initPromise;
}

// ---------- Storage: Firestore vs localStorage ----------

async function loadProfileFromFirestore(user) {
  const ref = _fb.doc(_fb.db, 'users', user.uid);
  const snap = await _fb.getDoc(ref);
  if (!snap.exists()) {
    const fresh = {
      ...newProfile(),
      displayName: user.displayName || 'Reiter',
      email:       user.email || null,
      photoURL:    user.photoURL || null,
      createdAt:   _fb.serverTimestamp(),
    };
    await _fb.setDoc(ref, fresh);
    return fresh;
  }
  return snap.data();
}

async function saveProfileToFirestore(user, profile) {
  const ref = _fb.doc(_fb.db, 'users', user.uid);
  // setDoc mit merge=true, damit createdAt etc. erhalten bleiben
  await _fb.setDoc(ref, profile, { merge: true });
}

function loadProfileFromLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return newProfile();
    const parsed = JSON.parse(raw);
    return { ...newProfile(), ...parsed };
  } catch {
    return newProfile();
  }
}

function saveProfileToLocal(profile) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(profile)); }
  catch (e) { console.warn('[Galoppade] localStorage schreibt nicht', e); }
}

// ---------- Public API ----------

/** Liefert das gecachte Profil (oder lädt es lokal, wenn Firebase aus). */
export async function getProfile() {
  if (_profile) return _profile;
  await ensureFirebase();
  if (!_user) _profile = loadProfileFromLocal();
  // mit Login lädt der Auth-Listener — hier könnte _profile noch null sein,
  // bis der Listener feuert. In dem Fall: kurz auf Login-State warten.
  if (!_profile) _profile = newProfile();
  return _profile;
}

/** Liefert den aktuellen User (Firebase user oder null). */
export function getCurrentUser() { return _user; }

/** Ist Firebase konfiguriert (also Login möglich)? */
export function authAvailable() { return CONFIGURED; }

/** Google-Login per Popup. Wirft, wenn Firebase nicht konfiguriert. */
export async function signIn() {
  const fb = await ensureFirebase();
  if (!fb) {
    alert(
      'Login ist noch nicht eingerichtet.\n\n' +
      'Trag in firebase-config.js die Firebase-Daten ein und setze CONFIGURED = true. ' +
      'Anleitung in der README.md.'
    );
    return;
  }
  try {
    await fb.signInWithPopup(fb.auth, fb.provider);
    // _profile wird im Auth-Listener neu gesetzt
  } catch (e) {
    console.error('[Galoppade] Sign-in failed', e);
    if (e?.code !== 'auth/popup-closed-by-user') {
      alert('Anmeldung fehlgeschlagen: ' + (e?.message || e));
    }
  }
}

/** Logout. Bei Gast-Modus: no-op. */
export async function signOutUser() {
  const fb = await ensureFirebase();
  if (!fb) return;
  await fb.signOut(fb.auth);
}

/** Versuch ins Profil schreiben (Firestore wenn Login, sonst localStorage). */
export async function recordAttempt(attempt) {
  await ensureFirebase();
  const before = await getProfile();
  const after  = applyAttempt(before, attempt);
  _profile = after;

  if (_user && _fb) {
    try { await saveProfileToFirestore(_user, after); }
    catch (e) {
      console.warn('[Galoppade] Firestore-Save scheitert — fallback localStorage', e);
      saveProfileToLocal(after);
    }
  } else {
    saveProfileToLocal(after);
  }

  _emitProfile();
  return after;
}

/** Listener: wird bei jedem Profil-Update gefeuert. */
export function onProfileChange(cb) {
  _profileListeners.add(cb);
  if (_profile) cb(_profile);
  return () => _profileListeners.delete(cb);
}

/** Listener: wird bei Login/Logout gefeuert. */
export function onAuthChange(cb) {
  _authListeners.add(cb);
  cb(_user);
  return () => _authListeners.delete(cb);
}

function _emitProfile() { for (const cb of _profileListeners) try { cb(_profile); } catch {} }
function _emitAuth()    { for (const cb of _authListeners)    try { cb(_user);    } catch {} }

// ---------- Auth-Widget in der Navigation ----------
// Wird auf jeder Seite ausgeführt, die diese app.js lädt — sucht nach den
// Standard-DOM-IDs (#btn-login, #user-pill, #user-avatar, #level-pill,
// #btn-login-cta) und wired sie an. Nicht-existente IDs werden ignoriert.

function wireAuthWidget() {
  const btnLogin    = document.getElementById('btn-login');
  const btnLoginCta = document.getElementById('btn-login-cta');
  const userPill    = document.getElementById('user-pill');
  const userAvatar  = document.getElementById('user-avatar');
  const levelPill   = document.getElementById('level-pill');

  if (btnLogin)    btnLogin.addEventListener('click',    () => signIn());
  if (btnLoginCta) btnLoginCta.addEventListener('click', () => signIn());

  function syncUI(user) {
    const profile = _profile;
    if (user) {
      btnLogin?.classList.add('hidden');
      btnLoginCta?.classList.add('hidden');
      userPill?.classList.remove('hidden');
      if (userAvatar && user.photoURL) userAvatar.src = user.photoURL;
      if (userAvatar) userAvatar.alt = user.displayName || 'Profil';
      if (levelPill && profile) levelPill.textContent = `Lvl ${levelForXp(profile.xp || 0)}`;
    } else {
      btnLogin?.classList.remove('hidden');
      btnLoginCta?.classList.remove('hidden');
      userPill?.classList.add('hidden');
    }
  }

  onAuthChange(syncUI);
  onProfileChange(() => syncUI(_user));
}

// Auto-init: läuft sobald das Modul auf einer Seite geladen wird.
if (typeof document !== 'undefined') {
  // DOM ggf. noch nicht ready — wenn ja, sofort wiren, sonst auf DOMContentLoaded warten.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireAuthWidget);
  } else {
    wireAuthWidget();
  }
  // Firebase-Init proaktiv anstoßen (asynchron, blockiert nichts)
  ensureFirebase();

  // Wenn kein Login möglich oder kein User → bereits jetzt das lokale Profil cachen,
  // damit Trainer/Profil sofort etwas zum Anzeigen haben.
  if (!_profile) _profile = loadProfileFromLocal();
  _emitProfile();
}
