/* ============================================================
   profil.js — Dashboard-Renderer
   ============================================================
   Holt das aktuelle Profil aus app.js (Firestore wenn eingeloggt,
   sonst localStorage) und rendert Level, Stats, Tipps und
   Sprung-Historie.
============================================================ */

import {
  getCurrentUser, onAuthChange, onProfileChange, signIn, signOutUser,
  authAvailable, getProfile,
} from './app.js';
import { levelProgress, analyzeRecent, xpForLevel } from './progress.js';

const $ = (id) => document.getElementById(id);

const dom = {
  loginBlock:    $('login-required-block'),
  btnLoginBanner:$('btn-login-banner'),
  content:       $('profil-content'),

  avatar:        $('prof-avatar'),
  name:          $('prof-name'),
  meta:          $('prof-meta'),
  level:         $('prof-level'),
  xpInto:        $('prof-xp-into'),
  xpSpan:        $('prof-xp-span'),
  xpNext:        $('prof-xp-next'),
  xpTotal:       $('prof-xp-total'),
  levelBar:      $('prof-level-bar'),

  total:         $('stat-total'),
  perfect:       $('stat-perfect'),
  perfectPct:    $('stat-perfect-pct'),
  good:          $('stat-good'),
  knocked:       $('stat-knocked'),
  refused:       $('stat-refused'),
  best:          $('stat-best'),

  tips:          $('tips-list'),
  history:       $('history-list'),

  btnLogout:     $('btn-logout'),
};

dom.btnLoginBanner?.addEventListener('click', () => signIn());
dom.btnLogout?.addEventListener('click', async () => {
  await signOutUser();
  // nach Logout: Reload damit der State korrekt von vorne aufgebaut wird
  location.reload();
});

// ---------- Render-Funktionen ----------

function fmtRatio(r) {
  if (r == null || isNaN(r)) return '—';
  return r.toFixed(2);
}

function fmtTimeAgo(ts) {
  if (!ts) return '';
  // Firestore-Timestamp-Objekt? Wenn ja, .toMillis()
  let ms = typeof ts === 'number' ? ts : (ts.toMillis ? ts.toMillis() : Date.parse(ts));
  if (isNaN(ms)) return '';
  const diff = (Date.now() - ms) / 1000;
  if (diff < 60)        return 'gerade eben';
  if (diff < 3600)      return `vor ${Math.floor(diff / 60)} min`;
  if (diff < 86400)     return `vor ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 7) return `vor ${Math.floor(diff / 86400)} Tagen`;
  return new Date(ms).toLocaleDateString('de-DE');
}

function verdictTone(verdict) {
  if (verdict === 'perfect' || verdict === 'good') return 'good';
  if (verdict === 'rough')                          return 'ok';
  return 'bad';
}

function verdictLabel(v) {
  switch (v) {
    case 'perfect':   return 'Perfekt';
    case 'good':      return 'Sauber';
    case 'rough':     return 'Mit Glück';
    case 'too_close': return 'Stange';
    case 'refused':   return 'Verweigerung';
    default:          return v || '—';
  }
}

function renderProfile(profile, user) {
  // --- Avatar / Name ---
  if (user) {
    dom.avatar.src = user.photoURL || '';
    dom.avatar.alt = user.displayName || 'Reiter';
    dom.name.textContent = user.displayName || 'Reiter';
    dom.meta.textContent = user.email || '';
    dom.btnLogout.classList.remove('hidden');
  } else {
    // Gast (lokales Profil)
    dom.avatar.src = '';
    dom.avatar.alt = 'Gast';
    // Fallback: SVG-Pferdekopf statt fehlendem Bild
    dom.avatar.style.background = 'var(--surface-2)';
    dom.name.textContent = 'Gast-Modus';
    dom.meta.textContent = authAvailable()
      ? 'Ohne Login — dein Fortschritt liegt nur lokal in diesem Browser.'
      : 'Login ist noch nicht eingerichtet — Fortschritt liegt nur lokal.';
    dom.btnLogout.classList.add('hidden');
  }

  // --- Level / XP ---
  const xp = profile.xp || 0;
  const { level, into, span, percent } = levelProgress(xp);
  dom.level.textContent = String(level);
  dom.xpInto.textContent = String(into);
  dom.xpSpan.textContent = String(span);
  dom.xpNext.textContent = String(xpForLevel(level + 1));
  dom.xpTotal.textContent = String(xp);
  dom.levelBar.style.width = `${(percent * 100).toFixed(1)}%`;

  // --- Stats ---
  const total = profile.totalAttempts || 0;
  dom.total.textContent   = total;
  dom.perfect.textContent = profile.perfect || 0;
  dom.good.textContent    = profile.good || 0;
  dom.knocked.textContent = profile.knocked || 0;
  dom.refused.textContent = profile.refused || 0;

  if (total > 0) {
    const pct = ((profile.perfect || 0) / total * 100).toFixed(0);
    dom.perfectPct.textContent = `${pct}% Quote`;
  } else {
    dom.perfectPct.textContent = '—';
  }

  dom.best.textContent = profile.bestRatio != null ? profile.bestRatio.toFixed(2) : '—';

  // --- Tipps ---
  const tips = analyzeRecent(profile.recentAttempts || []);
  dom.tips.innerHTML = tips.map(t => `
    <div class="tip-card tone-${t.tone}">
      <div class="tip-title">${escapeHtml(t.title)}</div>
      <p>${escapeHtml(t.body)}</p>
    </div>
  `).join('');

  // --- Historie ---
  const recent = profile.recentAttempts || [];
  if (recent.length === 0) {
    dom.history.innerHTML = `
      <div class="empty-state">
        <h3>Noch keine Sprünge</h3>
        <p>Spring im Trainer ein paar Mal — die Historie und Statistik füllt sich von selbst.</p>
        <a class="btn btn-primary btn-sm" href="trainer.html">Trainer öffnen</a>
      </div>`;
  } else {
    dom.history.innerHTML = recent.map(a => {
      const tone = verdictTone(a.verdict);
      const ratio = (typeof a.ratio === 'number' && !isNaN(a.ratio))
        ? `${a.ratio.toFixed(2)}× · ${(a.ratio * (a.fenceHeight || 1)).toFixed(2)} m`
        : '—';
      return `
        <div class="history-row">
          <span class="verdict-dot ${tone}"></span>
          <span class="verdict-name">${escapeHtml(verdictLabel(a.verdict))}</span>
          <span class="ratio">${ratio}</span>
          <span class="ts">${escapeHtml(fmtTimeAgo(a.ts))}</span>
        </div>`;
    }).join('');
  }
}

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

// ---------- Sichtbarkeits-Logik ----------

let currentProfile = null;
let currentUser    = null;

async function decideView() {
  const profile = currentProfile || await getProfile();
  const user    = currentUser;

  // Hat der Nutzer überhaupt schon was gemacht? (lokale Daten oder Cloud-Daten)
  const hasData = !!(profile && (profile.totalAttempts > 0 || profile.xp > 0));

  if (!user && authAvailable() && !hasData) {
    // Login möglich, aber Nutzer ist Gast OHNE Daten → Login-Block zeigen
    dom.loginBlock.classList.remove('hidden');
    dom.content.classList.add('hidden');
  } else {
    // Profil zeigen (entweder eingeloggt, oder Gast mit lokalen Daten,
    // oder Firebase nicht konfiguriert → reiner localStorage-Modus)
    dom.loginBlock.classList.add('hidden');
    dom.content.classList.remove('hidden');
    renderProfile(profile, user);
  }
}

onAuthChange((u) => {
  currentUser = u;
  decideView();
});

onProfileChange((p) => {
  currentProfile = p;
  decideView();
});
