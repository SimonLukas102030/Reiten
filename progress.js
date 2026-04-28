/* ============================================================
   progress.js — Reine Logik für XP, Level, Sprung-Bewertung,
   Verbesserungsvorschläge.

   Alle Funktionen sind pur (keine Side-Effects, kein DOM, keine
   Storage-Calls) — damit sie unit-testbar bleiben und sowohl
   im Trainer als auch im Profil-Dashboard verwendet werden.
============================================================ */

// ---------- Sprung-Bewertung ----------

/**
 * Bewertet einen Sprung anhand des Take-off-Verhältnisses.
 *
 * `ratio` = (Distanz Pferd→Hürde beim Absprung) / Hürdenhöhe.
 *
 * Reit-Faustregel: idealer Take-off liegt bei ratio ~1.0 (1× Hürdenhöhe vor der Hürde).
 * Das Take-off-Window für einen überhaupt möglichen Sprung ist ~0.5–1.8.
 * Außerhalb davon: Verweigerung (zu weit weg) oder Crash (zu nah).
 *
 * @param {number} ratio
 * @returns {{verdict: string, label: string, tone: 'good'|'ok'|'bad', xp: number}}
 */
export function verdictForRatio(ratio) {
  if (ratio == null || isNaN(ratio)) {
    return { verdict: 'refused',     label: 'Verweigerung',       tone: 'bad', xp: 1 };
  }
  if (ratio < 0.45) {
    return { verdict: 'too_close',   label: 'Stange gerissen',    tone: 'bad', xp: 3 };
  }
  if (ratio > 1.85) {
    return { verdict: 'refused',     label: 'Verweigerung',       tone: 'bad', xp: 1 };
  }
  if (ratio >= 0.85 && ratio <= 1.30) {
    return { verdict: 'perfect',     label: 'Perfekt!',           tone: 'good', xp: 25 };
  }
  if (ratio >= 0.65 && ratio <= 1.55) {
    return { verdict: 'good',        label: 'Sauber gesprungen',  tone: 'good', xp: 12 };
  }
  // Restbereich [0.45..0.65] und [1.55..1.85]: knapp hingekommen
  return   { verdict: 'rough',       label: 'Mit Glück drüber',   tone: 'ok',   xp: 6 };
}

// ---------- Level-System ----------

/**
 * XP-Schwelle für ein bestimmtes Level.
 * Quadratisch wachsend → Levels werden zunehmend härter.
 *
 *   Level 1 → 0 XP
 *   Level 2 → 50 XP
 *   Level 3 → 130 XP
 *   Level 5 → 350 XP
 *   Level 10 → 1450 XP
 */
export function xpForLevel(level) {
  if (level <= 1) return 0;
  return 30 * (level - 1) + 20 * (level - 1) * (level - 1);
}

/** Level für gegebene Gesamt-XP. */
export function levelForXp(xp) {
  let lvl = 1;
  while (xpForLevel(lvl + 1) <= xp) lvl++;
  return lvl;
}

/** Gibt Fortschritt im aktuellen Level zurück (0..1) und Rohzahlen. */
export function levelProgress(xp) {
  const level = levelForXp(xp);
  const curLevelXp = xpForLevel(level);
  const nextLevelXp = xpForLevel(level + 1);
  const into = xp - curLevelXp;
  const span = nextLevelXp - curLevelXp;
  return { level, into, span, percent: Math.min(1, into / span) };
}

// ---------- Verbesserungsvorschläge ----------

/**
 * Analysiert die letzten Versuche und leitet 1–3 konkrete Tipps ab.
 *
 * @param {Array<{ratio:number, verdict:string, fenceHeight:number, stride:number}>} attempts
 *        Neuste zuerst, oder Reihenfolge egal — wir aggregieren über alle.
 * @returns {Array<{title:string, body:string, tone:'info'|'warn'|'good'}>}
 */
export function analyzeRecent(attempts) {
  if (!attempts || attempts.length < 3) {
    return [{
      title: 'Mehr Anlauf nehmen',
      body:  'Spring noch ein paar Mal — ab drei Versuchen können wir dir konkrete Tipps geben.',
      tone:  'info',
    }];
  }

  const tips = [];
  const recent = attempts.slice(0, 10); // nur die letzten 10
  const valid = recent.filter(a => typeof a.ratio === 'number' && !isNaN(a.ratio));

  // --- Tendenz: zu früh / zu spät abspringen
  if (valid.length >= 3) {
    const avgRatio = valid.reduce((s, a) => s + a.ratio, 0) / valid.length;
    if (avgRatio > 1.35) {
      tips.push({
        title: 'Du springst zu früh ab',
        body:  `Im Schnitt warst du ${avgRatio.toFixed(2)}× Hürdenhöhe vor der Stange — ideal ist ~1,0×. Verkürze deinen Stride früher im Anlauf, damit dein letzter Galoppsprung näher an die Hürde kommt.`,
        tone:  'warn',
      });
    } else if (avgRatio < 0.75) {
      tips.push({
        title: 'Du kommst zu nah an die Hürde',
        body:  `Im Schnitt warst du nur ${avgRatio.toFixed(2)}× Hürdenhöhe vor der Stange — das ist eng. Lass deinen Stride etwas länger, damit du schon einen Galoppsprung früher abspringst.`,
        tone:  'warn',
      });
    } else {
      tips.push({
        title: 'Dein Take-off-Punkt sitzt',
        body:  `Mittel ${avgRatio.toFixed(2)}× — voll in der idealen Zone (0,85–1,30). Solide Linie. Halt das Niveau und probier eine höhere Hürde.`,
        tone:  'good',
      });
    }
  }

  // --- Häufige Verweigerungen
  const refused = recent.filter(a => a.verdict === 'refused').length;
  if (refused >= 3) {
    tips.push({
      title: `${refused} Verweigerungen in deinen letzten ${recent.length} Versuchen`,
      body:  'Verweigerungen kommen meist von einem zu großen Take-off-Abstand oder einem unsauberen Galopp. Fang früher mit dem Stride-Anpassen an — Galoppsprünge zählen statt am Sprung selbst zu reagieren.',
      tone:  'warn',
    });
  }

  // --- Häufiges Stange-Reißen
  const knocked = recent.filter(a => a.verdict === 'too_close').length;
  if (knocked >= 3) {
    tips.push({
      title: `${knocked}× Stange gerissen`,
      body:  'Du kommst zu nah ran und drückst die Stange beim Aufsteigen weg. Längere Stride im Anlauf hilft — dein Pferd springt dann einen Galoppsprung früher ab.',
      tone:  'warn',
    });
  }

  // --- Konsistenz prüfen
  if (valid.length >= 5) {
    const mean = valid.reduce((s, a) => s + a.ratio, 0) / valid.length;
    const variance = valid.reduce((s, a) => s + (a.ratio - mean) ** 2, 0) / valid.length;
    const stddev = Math.sqrt(variance);
    if (stddev > 0.45) {
      tips.push({
        title: 'Deine Sprünge schwanken stark',
        body:  `Standardabweichung von ${stddev.toFixed(2)} — du bist mal früh, mal spät dran. Konzentrier dich darauf, schon im Anlauf den Stride einzustellen, nicht erst kurz vor der Hürde.`,
        tone:  'info',
      });
    } else if (stddev < 0.15 && mean >= 0.85 && mean <= 1.30) {
      tips.push({
        title: 'Sehr konstant',
        body:  `Standardabweichung nur ${stddev.toFixed(2)} — das ist extrem gleichmäßig. Genau die Reproduzierbarkeit unterscheidet Wettkampf-Reiter von Anfängern.`,
        tone:  'good',
      });
    }
  }

  return tips.slice(0, 3); // max. 3 Tipps damit's nicht überfordert
}

// ---------- Default-Profil ----------

/** Frisches User-Profil — wird verwendet, wenn ein User zum ersten Mal eingeloggt ist. */
export function newProfile() {
  return {
    xp:             0,
    level:          1,
    totalAttempts:  0,
    perfect:        0,
    good:           0,
    rough:          0,
    knocked:        0,
    refused:        0,
    bestRatio:      null,
    recentAttempts: [],
  };
}

/**
 * Fügt einen Versuch ins Profil ein und aktualisiert XP/Stats.
 * Liefert das aktualisierte Profil zurück (immutable-style).
 */
export function applyAttempt(profile, attempt) {
  const v = verdictForRatio(attempt.ratio);
  const xp = (profile.xp || 0) + v.xp;

  const stats = {
    perfect:  profile.perfect  || 0,
    good:     profile.good     || 0,
    rough:    profile.rough    || 0,
    knocked:  profile.knocked  || 0,
    refused:  profile.refused  || 0,
  };
  if (v.verdict === 'perfect')   stats.perfect++;
  if (v.verdict === 'good')      stats.good++;
  if (v.verdict === 'rough')     stats.rough++;
  if (v.verdict === 'too_close') stats.knocked++;
  if (v.verdict === 'refused')   stats.refused++;

  // Best-Ratio = ratio mit kleinstem Abstand zu 1.0
  let best = profile.bestRatio;
  const r = attempt.ratio;
  if (typeof r === 'number' && !isNaN(r)) {
    if (best == null || Math.abs(r - 1.0) < Math.abs(best - 1.0)) best = r;
  }

  const enriched = {
    ts:             Date.now(),
    ratio:          attempt.ratio ?? null,
    verdict:        v.verdict,
    label:          v.label,
    fenceHeight:    attempt.fenceHeight,
    stride:         attempt.stride,
    speed:          attempt.speed,
    xpAwarded:      v.xp,
  };

  const recent = [enriched, ...(profile.recentAttempts || [])].slice(0, 30);

  return {
    ...profile,
    ...stats,
    xp,
    level:          levelForXp(xp),
    totalAttempts:  (profile.totalAttempts || 0) + 1,
    bestRatio:      best,
    recentAttempts: recent,
  };
}
