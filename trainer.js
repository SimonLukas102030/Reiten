/* ============================================================
   trainer.js — 3D-Reit-Trainer
   ============================================================
   Three.js-Scene aus First-Person-Perspektive im Sattel.
   Galopp-Rhythmus, Take-off-Logik, Sprung-Animation, UI-Wiring.
============================================================ */

import * as THREE from 'three';
import { recordAttempt } from './app.js';
import { verdictForRatio, analyzeRecent } from './progress.js';

// ---------- State ----------

const state = {
  // Welt-Setup (über Settings veränderbar)
  fenceHeight:    0.90,
  fenceZ:         0,
  approach:       28,

  // Pferd / Bewegung
  pos:            -28,
  speed:          7.0,
  startStride:    3.5,
  startSpeed:     7.0,
  stride:         3.5,
  desiredStride:  3.5,
  strideProgress: 0,
  strideCount:    0,

  // Sprung
  phase:          'galloping',  // galloping | jumping | past
  jumpProgress:   0,
  takeoffPos:     null,
  takeoffRatio:   null,
  attemptResolved: false,

  // Anzeige
  showMarker:        true,
  showStrideMarkers: false,

  // Session
  sessionAttempts: 0,
  sessionPerfect:  0,
};

// ---------- DOM ----------

const $ = (id) => document.getElementById(id);
const dom = {
  loading:        $('loading'),
  canvasHost:     $('canvas-host'),

  hudStride:      $('hud-stride'),
  hudStrideBar:   $('hud-stride-bar'),
  hudDistance:    $('hud-distance'),
  hudDistanceBar: $('hud-distance-bar'),
  hudStrides:     $('hud-strides'),

  readoutStride:  $('readout-stride'),
  btnStrideUp:    $('btn-stride-up'),
  btnStrideDown:  $('btn-stride-down'),

  btnRestart:     $('btn-restart'),
  btnSettings:    $('btn-settings'),
  btnSettingsClose: $('btn-settings-close'),
  btnApply:       $('btn-apply'),
  btnRestartFromSettings: $('btn-restart-from-settings'),
  panelSettings:  $('settings-panel'),

  setStride:      $('set-stride'),
  setStrideVal:   $('set-stride-val'),
  setSpeed:       $('set-speed'),
  setSpeedVal:    $('set-speed-val'),
  setFence:       $('set-fence'),
  setFenceVal:    $('set-fence-val'),
  setApproach:    $('set-approach'),
  setApproachVal: $('set-approach-val'),

  togMarker:      $('tog-marker'),
  togStrides:     $('tog-strides'),

  verdictOverlay: $('verdict-overlay'),
  verdictCard:    $('verdict-card'),
  verdictTitle:   $('verdict-title'),
  verdictDistance: $('verdict-distance'),
  verdictRatio:   $('verdict-ratio'),
  verdictTipBody: $('verdict-tip-body'),
  verdictEyebrow: $('verdict-eyebrow'),
  btnVerdictDismiss: $('btn-verdict-dismiss'),
  btnVerdictRestart: $('btn-verdict-restart'),

  startHint:      $('start-hint'),

  sessionAttempts: $('session-attempts'),
  sessionPerfect:  $('session-perfect'),
};

// ---------- Three.js Scene ----------

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
dom.canvasHost.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb8d0e2);
scene.fog = new THREE.Fog(0xb8d0e2, 80, 280);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 600);
const CAM_BASE_Y = 1.95;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Licht
const sun = new THREE.DirectionalLight(0xfff0d4, 1.5);
sun.position.set(40, 60, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -40; sun.shadow.camera.right = 40;
sun.shadow.camera.top = 40;   sun.shadow.camera.bottom = -40;
sun.shadow.camera.near = 1;   sun.shadow.camera.far = 200;
scene.add(sun);

const hemi = new THREE.HemisphereLight(0xc6dcec, 0xc6a878, 0.55);
scene.add(hemi);

// --- Boden (Reitplatz-Sand)
const groundMat = new THREE.MeshStandardMaterial({ color: 0xc9a574, roughness: 0.96 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// --- Reitplatz-Begrenzung (helle Holz-Stangen seitlich)
function makeArenaRails() {
  const group = new THREE.Group();
  const railMat = new THREE.MeshStandardMaterial({ color: 0xf3e6c9, roughness: 0.7 });
  const railLen = 100;
  const railH = 0.55;
  for (const side of [-13, 13]) {
    // obere Stange
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, railLen), railMat);
    top.position.set(side, railH, -10);
    top.castShadow = true; top.receiveShadow = true;
    group.add(top);
    // untere Stange
    const bot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, railLen), railMat);
    bot.position.set(side, railH * 0.55, -10);
    group.add(bot);
    // Pfosten alle 5m
    for (let z = -55; z <= 35; z += 5) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, railH + 0.15, 0.1), railMat);
      p.position.set(side, (railH + 0.15) / 2, z);
      p.castShadow = true;
      group.add(p);
    }
  }
  return group;
}
scene.add(makeArenaRails());

// --- Bäume (Hintergrund-Atmosphäre)
function makeTrees() {
  const group = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3520, roughness: 0.9 });
  const leafMats = [
    new THREE.MeshStandardMaterial({ color: 0x4a6840, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x5e7a4a, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x3d5a3d, roughness: 0.9 }),
  ];
  // deterministisches Pseudo-Random damit Bäume bei jedem Reload gleich stehen
  let seed = 1337;
  const rng = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };

  for (let i = 0; i < 36; i++) {
    const x = (rng() - 0.5) * 160;
    const z = -(rng() * 80) - 30;
    if (Math.abs(x) < 16) continue;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 4, 6), trunkMat);
    trunk.position.set(x, 2, z);
    trunk.castShadow = true;
    group.add(trunk);
    const leaves = new THREE.Mesh(
      new THREE.SphereGeometry(1.8 + rng() * 1.2, 8, 6),
      leafMats[i % leafMats.length]
    );
    leaves.position.set(x, 4.6 + rng() * 0.6, z);
    leaves.castShadow = true;
    group.add(leaves);
  }
  // Reihe weit entfernt
  for (let i = 0; i < 24; i++) {
    const x = (i - 12) * 8;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 5, 6), trunkMat);
    trunk.position.set(x, 2.5, 60);
    group.add(trunk);
    const leaves = new THREE.Mesh(
      new THREE.SphereGeometry(2.5, 8, 6),
      leafMats[i % leafMats.length]
    );
    leaves.position.set(x, 6, 60);
    group.add(leaves);
  }
  return group;
}
scene.add(makeTrees());

// --- Hürde
let fence;
function buildFence(height) {
  if (fence) scene.remove(fence);
  const group = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0xefe2d0, roughness: 0.6 });
  const railMatA = new THREE.MeshStandardMaterial({ color: 0xc44b3e, roughness: 0.5 });
  const railMatB = new THREE.MeshStandardMaterial({ color: 0xefe2d0, roughness: 0.6 });

  const width = 3.4;
  const postH = height + 0.32;

  for (const x of [-width / 2, width / 2]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.10, postH, 0.10), postMat);
    p.position.set(x, postH / 2, 0);
    p.castShadow = true;
    group.add(p);
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), postMat);
    top.position.set(x, postH, 0);
    group.add(top);
  }

  function rail(y, mat) {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, width, 14), mat);
    r.rotation.z = Math.PI / 2;
    r.position.set(0, y, 0);
    r.castShadow = true;
    return r;
  }
  group.add(rail(height, railMatA));
  if (height > 0.5)  group.add(rail(height * 0.62, railMatB));
  if (height > 0.85) group.add(rail(height * 0.32, railMatA));

  // Bodenplanke
  const ground = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.18, 0.5), railMatB);
  ground.position.set(0, 0.09, 0);
  ground.castShadow = true;
  group.add(ground);

  group.position.set(0, 0, state.fenceZ);
  scene.add(group);
  fence = group;
}

// --- Take-off-Marker (idealer Absprungpunkt)
let marker;
function buildMarker(height) {
  if (marker) scene.remove(marker);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.75, 32),
    new THREE.MeshBasicMaterial({
      color: 0xd4a574, side: THREE.DoubleSide, transparent: true, opacity: 0.7,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.02, state.fenceZ - height);
  marker = ring;
  marker.visible = state.showMarker;
  scene.add(marker);
}

// --- Stride-Marker am Boden (wenn aktiviert)
let strideMarkerGroup = new THREE.Group();
scene.add(strideMarkerGroup);
function rebuildStrideMarkers() {
  while (strideMarkerGroup.children.length) {
    const c = strideMarkerGroup.children[0];
    strideMarkerGroup.remove(c);
    c.geometry?.dispose?.();
    c.material?.dispose?.();
  }
  if (!state.showStrideMarkers) return;
  const stride = state.startStride;
  const fenceZ = state.fenceZ;
  const lineMat = new THREE.MeshBasicMaterial({
    color: 0x7fa867, transparent: true, opacity: 0.55, depthWrite: false
  });
  for (let i = 1; i <= 8; i++) {
    const z = fenceZ - i * stride - state.fenceHeight; // ab idealer Absprung-Punkt rückwärts
    if (z < state.pos - 5) break;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.08), lineMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.025, z);
    strideMarkerGroup.add(line);
  }
}

// --- Pferdekopf (an die Kamera gehängt)
function makeHorseHead() {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4a3520, roughness: 0.7 });
  const muzzleMat = new THREE.MeshStandardMaterial({ color: 0x3a2818, roughness: 0.7 });
  const maneMat = new THREE.MeshStandardMaterial({ color: 0x1f1208, roughness: 0.85 });

  // Hals — Cylinder geneigt nach vorn-unten
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 1.05, 16), bodyMat);
  neck.rotation.x = Math.PI / 2.55;
  neck.position.set(0, -0.18, -0.55);
  group.add(neck);

  // Kopf
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.34, 0.55), bodyMat);
  head.position.set(0, -0.06, -1.05);
  group.add(head);

  // Schnauze
  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.20), muzzleMat);
  muzzle.position.set(0, -0.13, -1.36);
  group.add(muzzle);

  // Nüstern (zwei kleine schwarze Punkte vorne)
  const nostrilMat = new THREE.MeshStandardMaterial({ color: 0x0a0606, roughness: 0.3 });
  for (const x of [-0.07, 0.07]) {
    const n = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), nostrilMat);
    n.position.set(x, -0.16, -1.46);
    group.add(n);
  }

  // Augen
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a0e06, roughness: 0.3 });
  for (const x of [-0.13, 0.13]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), eyeMat);
    e.position.set(x, 0.02, -0.93);
    group.add(e);
  }

  // Ohren
  for (const x of [-0.11, 0.11]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 8), bodyMat);
    ear.position.set(x, 0.18, -0.92);
    group.add(ear);
  }

  // Mähne — mehrere Streifen entlang Hals
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.08), maneMat);
    const xJitter = (Math.sin(i * 4.3) * 0.5) * 0.08;
    m.position.set(xJitter, 0.07 - t * 0.04, -0.18 - t * 0.7);
    m.rotation.z = (Math.sin(i * 1.7)) * 0.18;
    m.rotation.x = -0.15;
    group.add(m);
  }

  return group;
}
const horseHead = makeHorseHead();
camera.add(horseHead);
scene.add(camera);

// ---------- Init ----------
buildFence(state.fenceHeight);
buildMarker(state.fenceHeight);

// Pferd start
camera.position.set(0, CAM_BASE_Y, state.pos);
camera.rotation.set(0, 0, 0);

// Loading-Screen ausblenden nach erstem Frame
requestAnimationFrame(() => {
  setTimeout(() => dom.loading?.classList.add('gone'), 200);
});

// ---------- Game-Loop ----------

let lastT = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

function update(dt) {
  if (state.phase === 'galloping') {
    // Stride smoothing
    state.stride += (state.desiredStride - state.stride) * Math.min(1, dt * 3.0);
    state.stride = Math.max(1.0, Math.min(state.stride, 6.0));

    // Vorwärts
    state.pos += state.speed * dt;

    // Stride-Phase
    const stridesPerSec = state.speed / state.stride;
    state.strideProgress += stridesPerSec * dt;

    // Take-off-Decision: bei jedem Stride-Ende prüfen
    if (state.strideProgress >= 1) {
      state.strideProgress -= 1;
      state.strideCount++;

      const distNow = state.fenceZ - state.pos;
      // Wenn der nächste Galoppsprung uns über die Hürde tragen würde,
      // muss das Pferd jetzt abspringen.
      if (distNow > 0 && distNow <= state.stride) {
        state.takeoffPos = state.pos;
        state.takeoffRatio = distNow / state.fenceHeight;
        startJump();
      } else if (distNow <= 0) {
        // Hürde ohne Sprung passiert (z.B. Stride zu klein und doch
        // versehentlich drunter durch, sehr selten)
        state.takeoffPos = state.pos;
        state.takeoffRatio = 0;
        startJump(); // wird als too_close enden
      }
    }

    // Galopp-Bounce: Doppelwelle (3-Schlag-Galopp ähnlich)
    const t = state.strideProgress;
    const bounceY = Math.sin(t * Math.PI * 2) * 0.075 - Math.sin(t * Math.PI * 4) * 0.018;
    const sway   = Math.sin(t * Math.PI * 2) * 0.012;
    camera.position.set(sway, CAM_BASE_Y + bounceY, state.pos);
    camera.rotation.z = Math.sin(t * Math.PI * 2) * 0.012;

    // Pferdekopf nickt im Galopp
    horseHead.rotation.x = Math.sin(t * Math.PI * 2) * 0.05;
    horseHead.position.y = -Math.sin(t * Math.PI * 2) * 0.025;

  } else if (state.phase === 'jumping') {
    state.jumpProgress += dt * 1.55;  // ~0.65 s Sprung
    if (state.jumpProgress >= 1) {
      state.jumpProgress = 1;
      state.phase = 'past';
      finalizeAttempt();
    }

    const t = state.jumpProgress;
    const tk = state.takeoffPos;
    const takeoffDist = state.fenceZ - tk;
    const landingDist = state.fenceHeight * 1.2 + 0.3;
    state.pos = tk + t * (takeoffDist + landingDist);

    // Höhe: Parabel mit Peak knapp über Hürde
    const peak = state.fenceHeight + 0.45;
    const y = CAM_BASE_Y + 4 * peak * t * (1 - t);

    camera.position.set(0, y, state.pos);
    // Kamera kippt: hoch beim Absprung, runter bei Landung
    camera.rotation.x = -0.32 * Math.sin(t * Math.PI);
    camera.rotation.z = 0;
    horseHead.rotation.x = -0.2 * Math.sin(t * Math.PI);
    horseHead.position.y = -0.05;

  } else if (state.phase === 'past') {
    state.pos += state.speed * 0.45 * dt;
    camera.position.set(0, CAM_BASE_Y, state.pos);
    camera.rotation.set(0, 0, 0);
    horseHead.rotation.x = 0;
    horseHead.position.y = 0;
  }

  updateHud();
}

function startJump() {
  state.phase = 'jumping';
  state.jumpProgress = 0;
}

// ---------- HUD ----------

function updateHud() {
  dom.hudStride.textContent  = state.stride.toFixed(2);
  dom.readoutStride.textContent = state.stride.toFixed(2);

  // Stride-Bar: 2.0m..5.5m → 0..1
  const sBar = Math.max(0, Math.min(1, (state.stride - 2.0) / (5.5 - 2.0)));
  dom.hudStrideBar.style.width = `${(sBar * 100).toFixed(1)}%`;

  const dist = Math.max(0, state.fenceZ - state.pos);
  dom.hudDistance.textContent = dist.toFixed(1);
  // Distance-Bar: 0..approach
  const dBar = Math.max(0, Math.min(1, dist / state.approach));
  dom.hudDistanceBar.style.width = `${(dBar * 100).toFixed(1)}%`;

  const stridesLeft = Math.max(0, Math.ceil((dist - state.fenceHeight) / state.stride));
  dom.hudStrides.textContent = state.phase === 'galloping' ? stridesLeft : '—';
}

// ---------- Verdict / Ergebnis ----------

let verdictTimer = null;
function finalizeAttempt() {
  if (state.attemptResolved) return;
  state.attemptResolved = true;

  const ratio = state.takeoffRatio;
  const v = verdictForRatio(ratio);
  state.sessionAttempts++;
  if (v.verdict === 'perfect' || v.verdict === 'good') state.sessionPerfect++;
  dom.sessionAttempts.textContent = state.sessionAttempts;
  dom.sessionPerfect.textContent  = state.sessionPerfect;

  recordAttempt({
    ratio,
    fenceHeight: state.fenceHeight,
    stride:      state.stride,
    speed:       state.speed,
  }).then(profile => {
    showVerdictOverlay(v, profile);
  }).catch(() => {
    showVerdictOverlay(v, null);
  });
}

function showVerdictOverlay(v, profile) {
  dom.verdictTitle.textContent = v.label;
  dom.verdictCard.classList.remove('tone-good', 'tone-ok', 'tone-bad');
  dom.verdictCard.classList.add(`tone-${v.tone}`);

  if (typeof state.takeoffRatio === 'number' && !isNaN(state.takeoffRatio)) {
    const distM = state.takeoffRatio * state.fenceHeight;
    dom.verdictDistance.textContent = distM.toFixed(2);
    dom.verdictRatio.textContent    = state.takeoffRatio.toFixed(2);
  } else {
    dom.verdictDistance.textContent = '—';
    dom.verdictRatio.textContent    = '—';
  }
  dom.verdictEyebrow.textContent = `+${v.xp} XP`;

  // Tipp aus den letzten Versuchen ableiten
  const tips = profile?.recentAttempts ? analyzeRecent(profile.recentAttempts) : [];
  let tipText = '';
  if (tips.length) {
    tipText = tips[0].body;
  } else {
    // einzelner Tipp basierend auf diesem Versuch
    if (v.verdict === 'perfect') tipText = 'Genau in der idealen Zone abgesprungen. Behalt diesen Stride bei.';
    else if (v.verdict === 'good') tipText = 'Sauber drüber. Probier es noch ein paar Mal um konsistenter zu werden.';
    else if (v.verdict === 'too_close') tipText = 'Zu nah dran beim Absprung — verlängere den Stride früher im Anlauf.';
    else if (v.verdict === 'rough') tipText = 'Geht so. Idealer Take-off ist ~1× Hürdenhöhe vor der Stange.';
    else tipText = 'Pass deinen Stride früher an — nicht erst kurz vor der Hürde.';
  }
  dom.verdictTipBody.textContent = tipText;

  dom.verdictOverlay.classList.add('show');
  dom.verdictOverlay.setAttribute('aria-hidden', 'false');
}

function hideVerdictOverlay() {
  dom.verdictOverlay.classList.remove('show');
  dom.verdictOverlay.setAttribute('aria-hidden', 'true');
}

// ---------- Reset ----------

function resetRun() {
  state.pos = -state.approach;
  state.phase = 'galloping';
  state.stride = state.startStride;
  state.desiredStride = state.startStride;
  state.speed = state.startSpeed;
  state.strideProgress = 0;
  state.strideCount = 0;
  state.takeoffPos = null;
  state.takeoffRatio = null;
  state.attemptResolved = false;
  state.jumpProgress = 0;
  camera.rotation.set(0, 0, 0);
  camera.position.set(0, CAM_BASE_Y, state.pos);
  horseHead.rotation.set(0, 0, 0);
  horseHead.position.set(0, 0, 0);
  hideVerdictOverlay();
  rebuildStrideMarkers();
  dom.startHint?.classList.remove('hidden');
}

// ---------- Settings anwenden ----------

function applySettings() {
  state.startStride = parseFloat(dom.setStride.value);
  state.startSpeed  = parseFloat(dom.setSpeed.value);
  state.fenceHeight = parseFloat(dom.setFence.value);
  state.approach    = parseFloat(dom.setApproach.value);
  state.showMarker        = dom.togMarker.classList.contains('on');
  state.showStrideMarkers = dom.togStrides.classList.contains('on');

  buildFence(state.fenceHeight);
  buildMarker(state.fenceHeight);
  if (marker) marker.visible = state.showMarker;
  resetRun();
  closeSettings();
}

function syncSettingLabels() {
  dom.setStrideVal.textContent   = `${parseFloat(dom.setStride.value).toFixed(2)} m`;
  dom.setSpeedVal.textContent    = `${parseFloat(dom.setSpeed.value).toFixed(1)} m/s`;
  dom.setFenceVal.textContent    = `${parseFloat(dom.setFence.value).toFixed(2)} m`;
  dom.setApproachVal.textContent = `${parseFloat(dom.setApproach.value)} m`;
}

function openSettings()  { dom.panelSettings.classList.add('open');    dom.panelSettings.setAttribute('aria-hidden', 'false'); }
function closeSettings() { dom.panelSettings.classList.remove('open'); dom.panelSettings.setAttribute('aria-hidden', 'true'); }

// ---------- Stride-Steuerung ----------

const STRIDE_STEP = 0.20;
function strideUp()   { state.desiredStride = Math.min(6.0, state.desiredStride + STRIDE_STEP); dom.startHint?.classList.add('hidden'); }
function strideDown() { state.desiredStride = Math.max(1.0, state.desiredStride - STRIDE_STEP); dom.startHint?.classList.add('hidden'); }

// ---------- Wiring ----------
// (Stride-Buttons werden weiter unten via bindHold gewired — kein click-Listener
//  hier, sonst feuert beides bei einem Tap.)

dom.btnRestart.addEventListener('click', resetRun);
dom.btnVerdictRestart.addEventListener('click', resetRun);
dom.btnVerdictDismiss.addEventListener('click', hideVerdictOverlay);

dom.btnSettings.addEventListener('click', () => {
  syncSettingLabels();
  // Settings-Werte aus aktuellem state ziehen
  dom.setStride.value   = state.startStride;
  dom.setSpeed.value    = state.startSpeed;
  dom.setFence.value    = state.fenceHeight;
  dom.setApproach.value = state.approach;
  syncSettingLabels();
  openSettings();
});
dom.btnSettingsClose.addEventListener('click', closeSettings);
dom.btnApply.addEventListener('click', applySettings);
dom.btnRestartFromSettings.addEventListener('click', () => { applySettings(); });

[dom.setStride, dom.setSpeed, dom.setFence, dom.setApproach].forEach(input => {
  input.addEventListener('input', syncSettingLabels);
});

// Toggles
function bindToggle(el) {
  function flip() {
    el.classList.toggle('on');
    el.setAttribute('aria-checked', el.classList.contains('on') ? 'true' : 'false');
  }
  el.addEventListener('click', flip);
  el.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); }
  });
}
bindToggle(dom.togMarker);
bindToggle(dom.togStrides);

// Tastatur
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { e.preventDefault(); strideDown(); }
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { e.preventDefault(); strideUp(); }
  if (e.key === 'r' || e.key === 'R' || e.key === ' ')  { e.preventDefault(); resetRun(); }
  if (e.key === 'Escape') { closeSettings(); hideVerdictOverlay(); }
});

// Stride-Buttons: pointerdown statt click, damit "halten" auf Touch wiederholt
// triggert. preventDefault unterdrückt das nachfolgende Click-Event sauber.
function bindHold(btn, fn) {
  let timer = null;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    fn();
    timer = setTimeout(function repeat() {
      fn();
      timer = setTimeout(repeat, 110);
    }, 280);
  });
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
  btn.addEventListener('pointerup',     clear);
  btn.addEventListener('pointercancel', clear);
  btn.addEventListener('pointerleave',  clear);
  // Keyboard-Accessibility: Enter/Space auf fokussierten Button
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
  });
}
bindHold(dom.btnStrideUp,   strideUp);
bindHold(dom.btnStrideDown, strideDown);

// Initial-HUD-Sync
syncSettingLabels();
updateHud();
