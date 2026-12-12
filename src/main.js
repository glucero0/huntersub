import * as THREE from 'three';
import { createEnvironment, getWaveHeight } from './ocean.js';
import { SHIP_CLASSES, createShipEntity } from './ships.js';
import { EffectsManager, createTorpedoProjectile } from './effects.js';
import { SoundEngine } from './audio.js';

// --- Renderer, Scene & Periscope Camera ---
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const BASE_FOV = 52;
const ZOOM_LEVELS = [
  { mult: 1.0, label: '1.0x WIDE', fov: 52 },
  { mult: 2.5, label: '2.5x MED', fov: 22 },
  { mult: 5.0, label: '5.0x TELE', fov: 11 },
];

const camera = new THREE.PerspectiveCamera(
  BASE_FOV,
  window.innerWidth / window.innerHeight,
  0.5,
  7500
);

const sound = new SoundEngine();
const env = createEnvironment(scene);
const effects = new EffectsManager(scene, sound);

let isPaused = false;
let isQuitConfirmOpen = false;
let wasPausedBeforeQuit = false;
let gamePhase = 'TITLE'; // 'TITLE' | 'SCENARIO' | 'PLAYING' | 'GAMEOVER'

// --- Scenario Configuration State ---
const scenarioConfig = {
  category: 'Civilian',
  selectedShips: [],
  difficulty: 50, // 0..100 (defaults to middle = 50)
};

const CATEGORY_DESCRIPTIONS = {
  Civilian:
    'Unarmed civilian shipping lanes: Grand Ocean Liners, Passenger Steam Ferries, and Coastal Fishing Trawlers.',
  Transport:
    'Strategic merchant supply convoys: Cargo Freighters, Naval Supply Transports, and volatile Heavy Oil Tankers.',
  Military:
    'Armored naval task forces: fast Patrol Corvettes, Fleet Destroyers, and towering Dreadnought Battleships.',
  Mixed:
    'Full theater operations: choose freely from all Civilian, Transport, and Military surface vessels.',
};

function getDifficultyProfile(val) {
  const v = Number(val);
  if (v <= 12) {
    return {
      escortCount: 1,
      densityLabel: 'MINIMAL (1 CAUTIOUS ESCORT)',
      deadlinessLabel: 'VERY LOW — ABANDONS ON DIVE',
      boxClass: 'extreme-low',
      message: 'Once you submerge, destroyers will abandon the search.',
    };
  }
  if (v <= 37) {
    return {
      escortCount: 1,
      densityLabel: 'LIGHT (1 PATROL DESTROYER)',
      deadlinessLabel: 'LOW — BRIEF SONAR SEARCH',
      boxClass: '',
      message:
        'Light destroyer patrols. Submerging quickly breaks their sonar lock after a brief search.',
    };
  }
  if (v <= 62) {
    return {
      escortCount: 2,
      densityLabel: 'MODERATE (2 ESCORT DESTROYERS)',
      deadlinessLabel: 'STANDARD ASDIC & CHARGES',
      boxClass: '',
      message:
        'Balanced destroyer patrols. Escorts actively ping sonar and drop depth charges, but deep evasive maneuvers can shake them.',
    };
  }
  if (v <= 87) {
    return {
      escortCount: 3,
      densityLabel: 'HEAVY (3 HUNTER-KILLERS)',
      deadlinessLabel: 'HIGH — PERSISTENT DEEP SONAR',
      boxClass: '',
      message:
        'Heavy hunter-killer destroyer screens. Fast, accurate depth-charge barrages and persistent sonar tracking even at 200 ft.',
    };
  }
  return {
    escortCount: 4,
    densityLabel: 'WOLFPACK (4 HUNTER-KILLERS)',
    deadlinessLabel: 'LETHAL — RELENTLESS PURSUIT',
    boxClass: 'extreme-high',
    message: 'Destroyers will relentlessly pursue you until you are dead.',
  };
}

const PERISCOPE_DEPTH_FT = 45;
const DIVE_DEPTH_FT = 200;
const SUBMERGED_VIEW_THRESHOLD_FT = 62;

// --- Submarine State ---
const sub = {
  pos: new THREE.Vector3(0, 0, 0),
  heading: 0,           // radians; 0 = +Z (Compass 000°), decreases clockwise
  periscopeOffset: 0,   // independent periscope pan offset relative to sub bow
  pitch: 0.01,          // slight vertical elevation control
  depthFt: PERISCOPE_DEPTH_FT,
  targetDepthFt: PERISCOPE_DEPTH_FT,
  isSubmergedView: false,
  throttleSpeed: 0,     // persistent target speed set via W / S (m/s)
  stopDetentTimer: 0,   // brief pause at 0 m/s when crossing ALL STOP
  forwardSpeed: 0,      // actual current hull speed (m/s)
  strafeSpeed: 0,       // m/s
  maxForwardSpeed: 34,  // flank ahead speed for open-ocean hunting
  maxReverseSpeed: 17,  // full astern speed
  turnVelocity: 0,
  zoomIdx: 0,
  currentFov: BASE_FOV,
  shakeIntensity: 0,
  hull: 100,
  maxHull: 100,
  damageFlash: 0,
  tubes: [
    { ready: true, cooldown: 0, reloadTime: 7.5 },
    { ready: true, cooldown: 0, reloadTime: 7.5 },
    { ready: true, cooldown: 0, reloadTime: 7.5 },
    { ready: true, cooldown: 0, reloadTime: 7.5 },
  ],
  shipsSunk: 0,
  tonnageSunk: 0,
};

// --- Input Handling (WASD + Enter + Zoom + Optional Periscope Pan) ---
const keys = new Set();
let isDragging = false;
let lastMouseX = 0;
let lastMouseY = 0;

window.addEventListener('keydown', (e) => {
  sound.init();

  if (gamePhase === 'TITLE') {
    if (!e.repeat) {
      e.preventDefault();
      openScenarioScreen(1);
    }
    return;
  }

  // Handle Escape confirmation dialog when in an active game (or game over)
  if (isQuitConfirmOpen) {
    if (!e.repeat) {
      if (e.code === 'Escape' || e.code === 'KeyN') {
        e.preventDefault();
        closeQuitConfirm();
      } else if (e.code === 'KeyY') {
        e.preventDefault();
        quitToTitleScreen();
      }
    }
    return;
  }

  if ((gamePhase === 'PLAYING' || gamePhase === 'GAMEOVER') && e.code === 'Escape') {
    if (!e.repeat) {
      e.preventDefault();
      openQuitConfirm();
    }
    return;
  }

  if (gamePhase !== 'PLAYING') return;

  const code = e.code;
  keys.add(code);

  if (code === 'Space') {
    e.preventDefault();
    if (!e.repeat) {
      togglePause();
    }
    return;
  }

  if (isPaused) return;

  if (code === 'Enter' || code === 'NumpadEnter') {
    e.preventDefault();
    if (!e.repeat) {
      fireTorpedo();
    }
  } else if (code === 'ArrowDown') {
    e.preventDefault();
    if (!e.repeat) {
      commandDive();
    }
  } else if (code === 'ArrowUp') {
    e.preventDefault();
    if (!e.repeat) {
      commandPeriscopeDepth();
    }
  } else if (code === 'KeyZ' && !e.repeat) {
    if (!sub.isSubmergedView) cycleZoom(1);
  } else if (code === 'KeyC' && !e.repeat) {
    sub.periscopeOffset = 0;
    sub.pitch = 0.01;
  } else if (code === 'KeyP' && !e.repeat) {
    sound.playSonarPing();
  } else if (code === 'KeyX' && !e.repeat) {
    sub.throttleSpeed = 0;
  }
});

function commandDive() {
  if (sub.targetDepthFt === DIVE_DEPTH_FT) return;
  sub.targetDepthFt = DIVE_DEPTH_FT;
  sub.periscopeOffset = 0;
  sub.pitch = 0.01;
  sound.playBallastDive(true);
  addCombatLog('DIVE! DIVE! FLOODING BALLAST — DESCENDING TO 200 FT');
}

function commandPeriscopeDepth() {
  if (sub.targetDepthFt === PERISCOPE_DEPTH_FT) return;
  sub.targetDepthFt = PERISCOPE_DEPTH_FT;
  sound.playBallastDive(false);
  addCombatLog('BLOWING BALLAST — RISING TO PERISCOPE DEPTH (45 FT)');
}

function togglePause() {
  isPaused = !isPaused;
  const overlay = document.getElementById('pause-overlay');
  if (overlay) {
    overlay.classList.toggle('hidden', !isPaused);
  }
  if (isPaused) {
    keys.clear();
    sound.updateSubMovement(0);
  }
}

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

canvas.addEventListener('mousedown', (e) => {
  sound.init();
  if (gamePhase !== 'PLAYING' || isQuitConfirmOpen) return;
  if (e.button === 0) {
    isDragging = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  }
});

window.addEventListener('mousemove', (e) => {
  if (gamePhase !== 'PLAYING' || !isDragging || isPaused || isQuitConfirmOpen || sub.isSubmergedView) return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;

  const sens = 0.0028 / ZOOM_LEVELS[sub.zoomIdx].mult;
  sub.periscopeOffset -= dx * sens;
  sub.pitch = THREE.MathUtils.clamp(sub.pitch - dy * sens * 0.7, -0.22, 0.32);
});

window.addEventListener('mouseup', () => {
  isDragging = false;
});

window.addEventListener(
  'wheel',
  (e) => {
    if (gamePhase !== 'PLAYING' || isPaused || isQuitConfirmOpen || sub.isSubmergedView) return;
    sound.init();
    if (e.deltaY < 0) {
      cycleZoom(1);
    } else if (e.deltaY > 0) {
      cycleZoom(-1);
    }
  },
  { passive: true }
);

function cycleZoom(dir) {
  sub.zoomIdx = (sub.zoomIdx + dir + ZOOM_LEVELS.length) % ZOOM_LEVELS.length;
  document.getElementById('hud-zoom').textContent = ZOOM_LEVELS[sub.zoomIdx].label;
}

// --- Helper Math ---
function radToCompass(yawRad) {
  // yawRad = 0 -> 000°, yawRad decreases when turning right (clockwise)
  return ((-THREE.MathUtils.radToDeg(yawRad)) % 360 + 360) % 360;
}

function formatDeg(deg) {
  return `${Math.round(deg) % 360}`.padStart(3, '0') + '°';
}

// --- Fleet Spawning, Scenario Wizard & Destroyer ASW Combat ---
const ships = [];
const torpedoes = [];
const pendingDepthCharges = [];
const pendingShells = [];
const radarBlasts = [];
let lockedShip = null;

function initDestroyerAI(ship) {
  const relentless = scenarioConfig.difficulty >= 88;
  ship.aiControlled = true;
  ship.aiState = relentless ? 'PURSUE' : 'PATROL';
  ship.aiSpeedMult = relentless ? 1.32 : 0.94;
  ship.lastKnownSubPos = sub.pos.clone();
  ship.searchTimer = relentless ? Infinity : 0;
  ship.attackCooldown = 3.5 + Math.random() * 2.5;
  ship.asdicTimer = 1.2 + Math.random() * 2.2;
  ship.patrolTurnTimer = 4 + Math.random() * 5;
  ship.desiredHeading = ship.heading;
}

function addShip(classKey, x, z, headingRad, turnRate = 0, role = 'QUARRY') {
  const ship = createShipEntity(classKey);
  ship.mesh.position.set(x, 0, z);
  ship.heading = headingRad;
  ship.turnRate = turnRate;
  ship.role = role; // 'QUARRY' | 'ESCORT'
  if (classKey === 'DESTROYER') {
    initDestroyerAI(ship);
  }
  scene.add(ship.mesh);

  // Create persistent DOM marker elements via safe textContent nodes
  const el = document.createElement('div');
  el.className = 'ship-marker';

  const classSpan = document.createElement('span');
  classSpan.className = 'm-class';
  classSpan.textContent = ship.spec.className.toUpperCase();

  const distSpan = document.createElement('span');
  distSpan.className = 'm-dist';
  distSpan.textContent = '0m';

  el.append(classSpan, distSpan);
  document.getElementById('world-markers').appendChild(el);
  ship.markerEl = el;
  ship.markerClassEl = classSpan;
  ship.markerDistEl = distSpan;

  ships.push(ship);
  return ship;
}

// Lead aim indicator DOM element
const leadEl = document.createElement('div');
leadEl.className = 'lead-pip';
leadEl.style.display = 'none';
document.getElementById('world-markers').appendChild(leadEl);

const MAX_QUARRY_SHIPS = 2;

function getSelectedQuarryPool() {
  if (scenarioConfig.selectedShips.length > 0) {
    return scenarioConfig.selectedShips;
  }
  return Object.keys(SHIP_CLASSES);
}

function clearWorldEntities() {
  for (const s of ships) {
    scene.remove(s.mesh);
    if (s.markerEl) s.markerEl.remove();
  }
  ships.length = 0;

  for (const t of torpedoes) {
    scene.remove(t.mesh);
  }
  torpedoes.length = 0;

  pendingDepthCharges.length = 0;
  pendingShells.length = 0;
  radarBlasts.length = 0;
  lockedShip = null;
  leadEl.style.display = 'none';
}

function spawnInitialFleet() {
  const pool = getSelectedQuarryPool();
  const onlyDestroyersSelected = pool.length === 1 && pool[0] === 'DESTROYER';
  const diffProfile = getDifficultyProfile(scenarioConfig.difficulty);

  // 1. Spawn primary quarry vessel ahead in periscope sector (~650m)
  const firstClass = pool[Math.floor(Math.random() * pool.length)];
  addShip(
    firstClass,
    65 + (Math.random() - 0.5) * 80,
    660 + Math.random() * 110,
    -Math.PI * 0.44,
    -0.0018,
    'QUARRY'
  );

  // 2. Spawn second quarry vessel further out on a flank bearing (~1.75 km - 2.15 km)
  if (!onlyDestroyersSelected) {
    const otherChoices = pool.filter((k) => k !== firstClass);
    const secondPool = otherChoices.length > 0 ? otherChoices : pool;
    const secondClass = secondPool[Math.floor(Math.random() * secondPool.length)];
    const flankAngle = (Math.random() < 0.5 ? 1 : -1) * (0.95 + Math.random() * 0.85);
    const flankDist = 1720 + Math.random() * 420;
    addShip(
      secondClass,
      Math.sin(flankAngle) * flankDist,
      Math.cos(flankAngle) * flankDist,
      flankAngle + Math.PI * 0.55,
      0.0018,
      'QUARRY'
    );
  }

  // 3. Spawn Escort / Hunter Destroyers scaled by Difficulty Slider's Destroyer Density
  const currentDestroyerCount = ships.filter((s) => s.spec.id === 'DESTROYER').length;
  const targetEscorts = Math.max(0, diffProfile.escortCount - (onlyDestroyersSelected ? currentDestroyerCount : 0));

  for (let i = 0; i < targetEscorts; i++) {
    const sectorAngle =
      ((i + 0.5) / Math.max(1, targetEscorts)) * Math.PI * 1.5 -
      Math.PI * 0.75 +
      (Math.random() - 0.5) * 0.35;
    // Closer & more menacing as difficulty increases
    const diffNorm = scenarioConfig.difficulty / 100;
    const baseDist = THREE.MathUtils.lerp(1680, 1080, diffNorm) + i * 240;
    const dx = Math.sin(sectorAngle) * baseDist;
    const dz = Math.cos(sectorAngle) * baseDist;
    const patrolHdg = sectorAngle + Math.PI + (i % 2 === 0 ? 0.42 : -0.42);
    addShip('DESTROYER', dx, dz, patrolHdg, 0, 'ESCORT');
  }
}

function spawnReplacementQuarryShip() {
  const pool = getSelectedQuarryPool();
  const activeIds = new Set(
    ships.filter((s) => !s.sunk && s.role === 'QUARRY').map((s) => s.spec.id)
  );
  const candidates = pool.filter((k) => !activeIds.has(k));
  const pickPool = candidates.length > 0 ? candidates : pool;
  const chosenClass = pickPool[Math.floor(Math.random() * pickPool.length)];

  let sx = 0;
  let sz = 0;
  let spawnAngle = 0;
  let dist = 1800;

  for (let attempt = 0; attempt < 8; attempt++) {
    spawnAngle = sub.heading + (Math.random() - 0.5) * Math.PI * 1.7;
    dist = 1650 + Math.random() * 750;
    sx = sub.pos.x + Math.sin(spawnAngle) * dist;
    sz = sub.pos.z + Math.cos(spawnAngle) * dist;

    const tooClose = ships.some(
      (other) => !other.sunk && Math.hypot(other.mesh.position.x - sx, other.mesh.position.z - sz) < 1150
    );
    if (!tooClose) break;
  }

  const crossDir = Math.random() < 0.5 ? 1 : -1;
  const shipHeading = spawnAngle + Math.PI + crossDir * (0.6 + Math.random() * 0.5);

  const newShip = addShip(chosenClass, sx, sz, shipHeading, (Math.random() - 0.5) * 0.003, 'QUARRY');
  const brg = formatDeg(radToCompass(spawnAngle));
  addCombatLog(
    `HYDROPHONE CONTACT: DISTANT ${newShip.spec.className.toUpperCase()} BEARING ${brg} (${Math.round(dist)}m)`
  );
  sound.playSonarPing();
}

function spawnReplacementEscortDestroyer() {
  const diffNorm = scenarioConfig.difficulty / 100;
  const spawnAngle = sub.heading + (Math.random() - 0.5) * Math.PI * 1.8;
  const dist = THREE.MathUtils.lerp(2250, 1550, diffNorm) + Math.random() * 350;
  const sx = sub.pos.x + Math.sin(spawnAngle) * dist;
  const sz = sub.pos.z + Math.cos(spawnAngle) * dist;
  const inboundHdg = spawnAngle + Math.PI + (Math.random() - 0.5) * 0.5;

  const dd = addShip('DESTROYER', sx, sz, inboundHdg, 0, 'ESCORT');
  const brg = formatDeg(radToCompass(spawnAngle));
  addCombatLog(
    `WARNING: ENEMY ${dd.spec.className.toUpperCase()} (${dd.name}) ENTERING SECTOR BRG ${brg}!`,
    'hit'
  );
  sound.playHostileAsdicPing(dist);
}

// --- Combat Event Feed ---
const logContainer = document.getElementById('combat-log');

function addCombatLog(text, type = 'normal') {
  const div = document.createElement('div');
  div.className = `log-entry ${type}`;
  div.textContent = text;
  logContainer.prepend(div);

  while (logContainer.children.length > 5) {
    logContainer.removeChild(logContainer.lastChild);
  }

  setTimeout(() => {
    if (div.parentNode) {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.5s';
      setTimeout(() => div.remove(), 500);
    }
  }, 6500);
}

// --- Title Screen & Scenario Screen UI Wiring ---
const titleScreenEl = document.getElementById('title-screen');
const scenarioScreenEl = document.getElementById('scenario-screen');
const hudEl = document.getElementById('hud');
const worldMarkersEl = document.getElementById('world-markers');
const gameoverOverlayEl = document.getElementById('gameover-overlay');
const quitConfirmOverlayEl = document.getElementById('quit-confirm-overlay');
const step1El = document.getElementById('scenario-step-1');
const step2El = document.getElementById('scenario-step-2');
const step3El = document.getElementById('scenario-step-3');
const stepLabelEl = document.getElementById('scenario-step-label');
const categorySelectEl = document.getElementById('scenario-category');
const categoryDescEl = document.getElementById('category-intel-desc');
const shipListEl = document.getElementById('ship-checkbox-list');
const shipHintEl = document.getElementById('ship-selection-hint');
const step2NextBtn = document.getElementById('step2-next-btn');
const diffSliderEl = document.getElementById('difficulty-slider');
const diffMsgEl = document.getElementById('difficulty-message');
const diffMsgBoxEl = document.getElementById('difficulty-message-box');
const diffDensityEl = document.getElementById('diff-density-val');
const diffDeadlinessEl = document.getElementById('diff-deadliness-val');

function setScenarioStep(stepNum) {
  stepLabelEl.textContent = `STEP ${stepNum} OF 3`;
  step1El.classList.toggle('hidden', stepNum !== 1);
  step2El.classList.toggle('hidden', stepNum !== 2);
  step3El.classList.toggle('hidden', stepNum !== 3);
}

function openScenarioScreen(initialStep = 1) {
  gamePhase = 'SCENARIO';
  isPaused = false;
  isQuitConfirmOpen = false;
  keys.clear();
  sound.updateSubMovement(0);

  titleScreenEl.classList.add('hidden');
  hudEl.classList.add('hidden');
  worldMarkersEl.classList.add('hidden');
  gameoverOverlayEl.classList.add('hidden');
  quitConfirmOverlayEl.classList.add('hidden');
  document.getElementById('pause-overlay').classList.add('hidden');
  document.getElementById('periscope-optics').style.display = 'block';

  scenarioScreenEl.classList.remove('hidden');
  setScenarioStep(initialStep);
}

function openQuitConfirm() {
  if (isQuitConfirmOpen) return;
  isQuitConfirmOpen = true;
  wasPausedBeforeQuit = isPaused;
  isDragging = false;
  keys.clear();
  sound.updateSubMovement(0);

  if (wasPausedBeforeQuit) {
    document.getElementById('pause-overlay').classList.add('hidden');
  }
  quitConfirmOverlayEl.classList.remove('hidden');
}

function closeQuitConfirm() {
  if (!isQuitConfirmOpen) return;
  isQuitConfirmOpen = false;
  quitConfirmOverlayEl.classList.add('hidden');

  if (gamePhase === 'PLAYING') {
    if (wasPausedBeforeQuit && isPaused) {
      document.getElementById('pause-overlay').classList.remove('hidden');
    } else {
      sound.updateSubMovement(sub.forwardSpeed / sub.maxForwardSpeed);
    }
  }
}

function quitToTitleScreen() {
  isQuitConfirmOpen = false;
  wasPausedBeforeQuit = false;
  isPaused = false;
  isDragging = false;
  keys.clear();
  sound.updateSubMovement(0);

  clearWorldEntities();
  logContainer.replaceChildren();
  sub.damageFlash = 0;
  document.getElementById('damage-flash').style.opacity = '0';

  camera.fov = BASE_FOV;
  camera.updateProjectionMatrix();
  document.getElementById('periscope-optics').style.display = 'block';

  quitConfirmOverlayEl.classList.add('hidden');
  gameoverOverlayEl.classList.add('hidden');
  scenarioScreenEl.classList.add('hidden');
  document.getElementById('pause-overlay').classList.add('hidden');
  hudEl.classList.add('hidden');
  worldMarkersEl.classList.add('hidden');

  gamePhase = 'TITLE';
  titleScreenEl.classList.remove('hidden');
}

function getShipsForCategory(cat) {
  const allSpecs = Object.values(SHIP_CLASSES);
  if (cat === 'Mixed') return allSpecs;
  return allSpecs.filter((s) => s.scenarioCategory === cat);
}

function updateShipSelectionState() {
  const checkboxes = shipListEl.querySelectorAll('input[type="checkbox"]');
  const selected = [];
  checkboxes.forEach((cb) => {
    const row = cb.closest('.ship-check-item');
    if (row) row.classList.toggle('checked', cb.checked);
    if (cb.checked) selected.push(cb.value);
  });
  scenarioConfig.selectedShips = selected;
  step2NextBtn.disabled = selected.length === 0;

  if (selected.length === 0) {
    shipHintEl.textContent = 'Select one or more ships to continue.';
    shipHintEl.style.color = '#ffd166';
  } else {
    shipHintEl.textContent = `${selected.length} ship ${selected.length === 1 ? 'class' : 'classes'} selected for patrol.`;
    shipHintEl.style.color = '#7bffbf';
  }
}

function populateShipCheckboxList(category) {
  const availableShips = getShipsForCategory(category);
  const prevSet = new Set(scenarioConfig.selectedShips);
  shipListEl.replaceChildren();

  document.getElementById('step2-category-subtitle').textContent =
    category === 'Mixed'
      ? 'Mixed Theater — select one or more vessels from all categories:'
      : `${category} Category — select one or more vessels to encounter:`;

  for (const spec of availableShips) {
    const label = document.createElement('label');
    label.className = 'ship-check-item';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = spec.id;
    cb.checked = prevSet.has(spec.id);
    cb.addEventListener('change', updateShipSelectionState);

    const infoWrap = document.createElement('div');
    infoWrap.className = 'ship-check-info';

    const leftDiv = document.createElement('div');
    const nameDiv = document.createElement('div');
    nameDiv.className = 'ship-check-name';
    nameDiv.textContent = spec.className;

    const metaDiv = document.createElement('div');
    metaDiv.className = 'ship-check-meta';
    metaDiv.textContent = `${spec.length}m • ${spec.tonnage.toLocaleString()}t • ${spec.speedKts} kts • ${spec.maxHp} ${spec.maxHp === 1 ? 'Hit' : 'Hits'}`;
    leftDiv.append(nameDiv, metaDiv);

    const catPill = document.createElement('span');
    catPill.className = `ship-cat-tag cat-${spec.scenarioCategory}`;
    catPill.textContent = spec.scenarioCategory.toUpperCase();

    infoWrap.append(leftDiv, catPill);
    label.append(cb, infoWrap);
    shipListEl.appendChild(label);
  }

  updateShipSelectionState();
}

function updateDifficultyUI() {
  const val = Number(diffSliderEl.value);
  scenarioConfig.difficulty = val;
  const prof = getDifficultyProfile(val);
  diffDensityEl.textContent = prof.densityLabel;
  diffDeadlinessEl.textContent = prof.deadlinessLabel;
  diffMsgEl.textContent = prof.message;
  diffMsgBoxEl.className = `difficulty-effect-box ${prof.boxClass}`.trim();
}

titleScreenEl.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.init();
  if (gamePhase === 'TITLE') {
    openScenarioScreen(1);
  }
});

categorySelectEl.addEventListener('change', () => {
  scenarioConfig.category = categorySelectEl.value;
  categoryDescEl.textContent = CATEGORY_DESCRIPTIONS[scenarioConfig.category] || '';
});

document.getElementById('step1-next-btn').addEventListener('click', () => {
  sound.init();
  scenarioConfig.category = categorySelectEl.value;
  // Filter previous selection to valid ships in chosen category
  const validIds = new Set(getShipsForCategory(scenarioConfig.category).map((s) => s.id));
  scenarioConfig.selectedShips = scenarioConfig.selectedShips.filter((id) => validIds.has(id));
  populateShipCheckboxList(scenarioConfig.category);
  setScenarioStep(2);
});

document.getElementById('ships-select-all').addEventListener('click', () => {
  shipListEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = true;
  });
  updateShipSelectionState();
});

document.getElementById('ships-clear-all').addEventListener('click', () => {
  shipListEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = false;
  });
  updateShipSelectionState();
});

document.getElementById('step2-back-btn').addEventListener('click', () => {
  setScenarioStep(1);
});

step2NextBtn.addEventListener('click', () => {
  if (scenarioConfig.selectedShips.length === 0) return;
  updateDifficultyUI();
  setScenarioStep(3);
});

diffSliderEl.addEventListener('input', updateDifficultyUI);
diffSliderEl.addEventListener('change', updateDifficultyUI);

document.getElementById('step3-back-btn').addEventListener('click', () => {
  setScenarioStep(2);
});

document.getElementById('step3-next-btn').addEventListener('click', () => {
  sound.init();
  startScenarioPatrol();
});

document.getElementById('pause-resume-btn').addEventListener('click', () => {
  if (gamePhase === 'PLAYING' && isPaused) togglePause();
});

document.getElementById('pause-scenario-btn').addEventListener('click', () => {
  clearWorldEntities();
  openScenarioScreen(1);
});

document.getElementById('go-retry-btn').addEventListener('click', () => {
  startScenarioPatrol();
});

document.getElementById('go-scenario-btn').addEventListener('click', () => {
  clearWorldEntities();
  openScenarioScreen(1);
});

document.getElementById('quit-yes-btn').addEventListener('click', () => {
  quitToTitleScreen();
});

document.getElementById('quit-no-btn').addEventListener('click', () => {
  closeQuitConfirm();
});

function startScenarioPatrol() {
  clearWorldEntities();
  logContainer.replaceChildren();

  // Reset Submarine State
  sub.pos.set(0, 0, 0);
  sub.heading = 0;
  sub.periscopeOffset = 0;
  sub.pitch = 0.01;
  sub.depthFt = PERISCOPE_DEPTH_FT;
  sub.targetDepthFt = PERISCOPE_DEPTH_FT;
  sub.isSubmergedView = false;
  sub.throttleSpeed = 0;
  sub.stopDetentTimer = 0;
  sub.forwardSpeed = 0;
  sub.turnVelocity = 0;
  sub.zoomIdx = 0;
  camera.fov = BASE_FOV;
  camera.updateProjectionMatrix();
  document.getElementById('hud-zoom').textContent = ZOOM_LEVELS[0].label;

  sub.shakeIntensity = 0;
  sub.hull = 100;
  sub.damageFlash = 0;
  document.getElementById('damage-flash').style.opacity = '0';
  sub.shipsSunk = 0;
  sub.tonnageSunk = 0;

  for (const t of sub.tubes) {
    t.ready = true;
    t.cooldown = 0;
  }

  isPaused = false;
  isQuitConfirmOpen = false;
  wasPausedBeforeQuit = false;
  keys.clear();
  gamePhase = 'PLAYING';
  spawnCheckTimer = 6.0;
  escortSpawnTimer = 14.0;

  titleScreenEl.classList.add('hidden');
  scenarioScreenEl.classList.add('hidden');
  gameoverOverlayEl.classList.add('hidden');
  quitConfirmOverlayEl.classList.add('hidden');
  document.getElementById('pause-overlay').classList.add('hidden');
  hudEl.classList.remove('hidden');
  worldMarkersEl.classList.remove('hidden');

  spawnInitialFleet();

  const prof = getDifficultyProfile(scenarioConfig.difficulty);
  const shipNames = scenarioConfig.selectedShips
    .map((id) => SHIP_CLASSES[id]?.className)
    .filter(Boolean)
    .join(', ');
  addCombatLog(`PATROL COMMENCED — ${scenarioConfig.category.toUpperCase()} SECTOR (${shipNames})`);
  addCombatLog(`ASW INTEL: ${prof.message}`);
}

// Initialize Category & Difficulty UI previews
categoryDescEl.textContent = CATEGORY_DESCRIPTIONS[categorySelectEl.value];
updateDifficultyUI();

// --- Destroyer Detection, Pursuit & Depth-Charge / Gunfire Combat ---
function normalizeAngleRad(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function alertNearbyDestroyers(originPos, reasonText) {
  const abandonOnSubmerge = scenarioConfig.difficulty <= 12;
  if (abandonOnSubmerge && sub.isSubmergedView) return;

  const diffNorm = scenarioConfig.difficulty / 100;
  const alertRadius = 1150 + diffNorm * 1850;

  for (const ship of ships) {
    if (ship.sunk || ship.sinking || ship.spec.id !== 'DESTROYER') continue;
    const d = ship.mesh.position.distanceTo(originPos);
    if (d <= alertRadius) {
      const wasPatrol = ship.aiState === 'PATROL';
      ship.aiState = 'PURSUE';
      ship.lastKnownSubPos.copy(originPos);
      ship.searchTimer =
        scenarioConfig.difficulty >= 88
          ? Infinity
          : THREE.MathUtils.lerp(7.5, 44.0, diffNorm);
      if (wasPatrol) {
        addCombatLog(`ALERT! ${ship.name} DETECTED ${reasonText} — CLOSING TO ATTACK!`, 'hit');
        sound.playHostileAsdicPing(d);
      }
    }
  }
}

function applySubDamage(dmg, causeDesc) {
  if (gamePhase !== 'PLAYING') return;
  sub.hull = Math.max(0, sub.hull - dmg);
  sub.damageFlash = Math.min(0.95, 0.48 + dmg * 0.018);
  sub.shakeIntensity = Math.max(sub.shakeIntensity, Math.min(2.6, 0.85 + dmg * 0.055));

  if (sub.hull <= 0) {
    triggerGameOver(`Destroyed by ${causeDesc}.`);
  } else {
    addCombatLog(
      `PRESSURE HULL HIT (-${dmg}%)! INTEGRITY AT ${sub.hull}%!`,
      'sink'
    );
  }
}

function triggerGameOver(causeText) {
  gamePhase = 'GAMEOVER';
  keys.clear();
  sound.updateSubMovement(0);
  sound.playCatastrophicExplosion(140);

  document.getElementById('gameover-cause').textContent = causeText;
  document.getElementById('go-ships-sunk').textContent = String(sub.shipsSunk);
  document.getElementById('go-tonnage-sunk').textContent = `${sub.tonnageSunk.toLocaleString()} t`;
  gameoverOverlayEl.classList.remove('hidden');
}

function updateDestroyerAI(ship, dt, time) {
  if (ship.sunk || ship.sinking || ship.spec.id !== 'DESTROYER') return;

  const diffNorm = scenarioConfig.difficulty / 100;
  const abandonOnSubmerge = scenarioConfig.difficulty <= 12;
  const relentless = scenarioConfig.difficulty >= 88;
  const distToSub = sub.pos.distanceTo(ship.mesh.position);

  // 1. Slider Far-Left Rule: "Once you submerge, destroyers will abandon the search"
  if (abandonOnSubmerge && sub.isSubmergedView) {
    if (ship.aiState !== 'PATROL') {
      ship.aiState = 'PATROL';
      ship.searchTimer = 0;
      ship.aiSpeedMult = 0.9;
      // Turn away from the submarine's last bearing
      ship.desiredHeading = Math.atan2(
        ship.mesh.position.x - sub.pos.x,
        ship.mesh.position.z - sub.pos.z
      );
      addCombatLog(`${ship.name} LOST CONTACT ON DIVE — ABANDONING SEARCH!`);
    }
  } else if (relentless) {
    // 2. Slider Far-Right Rule: "Destroyers will relentlessly pursue you until you are dead"
    ship.aiState = 'PURSUE';
    ship.searchTimer = Infinity;
    ship.lastKnownSubPos.copy(sub.pos);
  } else {
    // 3. Dynamic Optical / Radar & ASDIC Sonar Detection scaled by difficulty
    if (!sub.isSubmergedView) {
      const visualRange = THREE.MathUtils.lerp(620, 1780, diffNorm);
      if (distToSub <= visualRange) {
        if (ship.aiState === 'PATROL') {
          addCombatLog(`WARNING! ${ship.name} SPOTTED OUR PERISCOPE (${Math.round(distToSub)}m)!`, 'hit');
          sound.playHostileAsdicPing(distToSub);
        }
        ship.aiState = 'PURSUE';
        ship.lastKnownSubPos.copy(sub.pos);
        ship.searchTimer = THREE.MathUtils.lerp(6.5, 42.0, diffNorm);
      }
    } else {
      // Submerged at 200 ft: detection depends on noise (throttle speed), proximity & difficulty
      const speedNoise = Math.abs(sub.forwardSpeed) / sub.maxForwardSpeed;
      const asdicRange =
        abandonOnSubmerge
          ? 0
          : THREE.MathUtils.lerp(170, 860, diffNorm) * (0.52 + 0.78 * speedNoise);

      if (distToSub <= asdicRange) {
        if (ship.aiState === 'PATROL') {
          addCombatLog(`ASDIC CONTACT! ${ship.name} LOCKED ONTO OUR PROPELLER NOISE!`, 'hit');
        }
        ship.aiState = 'PURSUE';
        ship.lastKnownSubPos.copy(sub.pos);
        ship.searchTimer = THREE.MathUtils.lerp(7.0, 44.0, diffNorm);
      } else if (ship.aiState === 'PURSUE') {
        ship.aiState = 'SEARCH';
      }

      if (ship.aiState === 'SEARCH') {
        ship.searchTimer -= dt;
        if (ship.searchTimer <= 0) {
          ship.aiState = 'PATROL';
          ship.desiredHeading = Math.atan2(
            ship.mesh.position.x - sub.pos.x,
            ship.mesh.position.z - sub.pos.z
          );
          addCombatLog(`${ship.name} LOST SONAR CONTACT — ABANDONING SEARCH.`);
        }
      }
    }
  }

  // Steering & Propulsion by AI State
  let maxTurnRate = 0.24 + diffNorm * 0.24;
  if (ship.aiState === 'PURSUE') {
    ship.aiSpeedMult = 1.06 + diffNorm * 0.34;
    const dx = ship.lastKnownSubPos.x - ship.mesh.position.x;
    const dz = ship.lastKnownSubPos.z - ship.mesh.position.z;
    ship.desiredHeading = Math.atan2(dx, dz);
  } else if (ship.aiState === 'SEARCH') {
    ship.aiSpeedMult = 1.0 + diffNorm * 0.16;
    const dx = ship.lastKnownSubPos.x - ship.mesh.position.x;
    const dz = ship.lastKnownSubPos.z - ship.mesh.position.z;
    const distToMark = Math.hypot(dx, dz);
    if (distToMark > 130) {
      ship.desiredHeading = Math.atan2(dx, dz);
    } else {
      // Sweep circle around last datum
      ship.desiredHeading = ship.heading + 0.45 * dt;
    }
  } else {
    // PATROL: screen the sector within ~1.1 km - 2.3 km of submarine patrol area
    ship.aiSpeedMult = 0.92;
    maxTurnRate = 0.16;
    ship.patrolTurnTimer -= dt;
    if (ship.patrolTurnTimer <= 0) {
      ship.patrolTurnTimer = 7 + Math.random() * 6;
      if (distToSub > 2350) {
        const toArea = Math.atan2(sub.pos.x - ship.mesh.position.x, sub.pos.z - ship.mesh.position.z);
        ship.desiredHeading = toArea + (Math.random() - 0.5) * 0.85;
      } else {
        ship.desiredHeading = ship.heading + (Math.random() - 0.5) * 0.7;
      }
    }
  }

  const angleDiff = normalizeAngleRad(ship.desiredHeading - ship.heading);
  ship.heading += THREE.MathUtils.clamp(angleDiff, -maxTurnRate * dt, maxTurnRate * dt);

  // Active hostile ASDIC sonar ping audio & radar pulse when hunting
  if (ship.aiState !== 'PATROL' && distToSub < 1850) {
    ship.asdicTimer -= dt;
    if (ship.asdicTimer <= 0) {
      ship.asdicTimer = THREE.MathUtils.lerp(4.0, 1.85, diffNorm);
      sound.playHostileAsdicPing(distToSub);
      radarBlasts.push({
        x: ship.mesh.position.x,
        z: ship.mesh.position.z,
        age: 0,
        life: 1.2,
        maxRadius: 320,
        color: '255, 180, 70',
      });
    }
  }

  // Attack Runs: Depth Charges (close range) & Naval Deck Guns (surface/periscope range)
  if (ship.aiState === 'PATROL') return;

  ship.attackCooldown -= dt;
  if (ship.attackCooldown > 0) return;

  if (distToSub <= 275) {
    // Close-in Depth-Charge Barrage!
    ship.attackCooldown = THREE.MathUtils.lerp(10.5, 4.3, diffNorm);
    const chargeCount = diffNorm >= 0.65 ? 3 : 2;
    const scatter = THREE.MathUtils.lerp(105, 15, diffNorm);

    addCombatLog(`DEPTH CHARGES IN THE WATER! ${ship.name} ATTACKING!`, 'sink');

    for (let c = 0; c < chargeCount; c++) {
      const targetX =
        THREE.MathUtils.lerp(ship.mesh.position.x, sub.pos.x, 0.45 + diffNorm * 0.45) +
        (Math.random() - 0.5) * scatter * 2;
      const targetZ =
        THREE.MathUtils.lerp(ship.mesh.position.z, sub.pos.z, 0.45 + diffNorm * 0.45) +
        (Math.random() - 0.5) * scatter * 2;

      pendingDepthCharges.push({
        x: targetX,
        z: targetZ,
        fuseTimer: 1.25 + c * 0.48,
        shipName: ship.name,
      });
    }
  } else if (!sub.isSubmergedView && ship.aiState === 'PURSUE' && distToSub <= 680 + diffNorm * 720) {
    // Medium-range Main Battery Deck-Gun Salvo against Periscope!
    ship.attackCooldown = THREE.MathUtils.lerp(8.5, 3.7, diffNorm);
    const fwdX = Math.sin(ship.heading);
    const fwdZ = Math.cos(ship.heading);
    const muzzlePos = new THREE.Vector3(
      ship.mesh.position.x + fwdX * 36,
      getWaveHeight(ship.mesh.position.x, ship.mesh.position.z, time) + ship.spec.freeboard + 3.2,
      ship.mesh.position.z + fwdZ * 36
    );
    const toSubX = (sub.pos.x - muzzlePos.x) / Math.max(1, distToSub);
    const toSubZ = (sub.pos.z - muzzlePos.z) / Math.max(1, distToSub);
    effects.spawnGunMuzzleFlash(muzzlePos, toSubX, toSubZ);
    sound.playExplosion(distToSub * 1.4, false);

    const scatter = THREE.MathUtils.lerp(82, 13, diffNorm);
    pendingShells.push({
      x: sub.pos.x + (Math.random() - 0.5) * scatter * 2,
      z: sub.pos.z + (Math.random() - 0.5) * scatter * 2,
      flightTimer: Math.min(1.3, distToSub / 680),
      shipName: ship.name,
    });
  }
}

function updateIncomingAttacks(dt, time) {
  const diffNorm = scenarioConfig.difficulty / 100;

  // Resolve sinking depth charges
  for (let i = pendingDepthCharges.length - 1; i >= 0; i--) {
    const dc = pendingDepthCharges[i];
    dc.fuseTimer -= dt;
    if (dc.fuseTimer <= 0) {
      const wy = getWaveHeight(dc.x, dc.z, time);
      effects.spawnDepthChargePlume(dc.x, wy, dc.z, 1.15);

      radarBlasts.push({
        x: dc.x,
        z: dc.z,
        age: 0,
        life: 1.8,
        maxRadius: 150,
        color: '255, 75, 65',
      });

      const blastDist = Math.hypot(dc.x - sub.pos.x, dc.z - sub.pos.z);
      const lethalRadius = THREE.MathUtils.lerp(52, 88, diffNorm);
      const hitSub = blastDist <= lethalRadius;

      sound.playDepthChargeBlast(blastDist, hitSub);

      if (hitSub) {
        const prox = 1 - blastDist / lethalRadius;
        const maxDmg = THREE.MathUtils.lerp(13, 38, diffNorm);
        const dmg = Math.max(4, Math.round(maxDmg * (0.35 + 0.65 * prox)));
        applySubDamage(dmg, `${dc.shipName} depth-charge barrage`);
      } else {
        sub.shakeIntensity = Math.max(
          sub.shakeIntensity,
          Math.min(0.9, 135 / Math.max(45, blastDist))
        );
      }

      pendingDepthCharges.splice(i, 1);
    }
  }

  // Resolve incoming destroyer deck-gun shells
  for (let i = pendingShells.length - 1; i >= 0; i--) {
    const sh = pendingShells[i];
    sh.flightTimer -= dt;
    if (sh.flightTimer <= 0) {
      const wy = getWaveHeight(sh.x, sh.z, time);
      effects.spawnDepthChargePlume(sh.x, wy, sh.z, 0.78);

      const splashDist = Math.hypot(sh.x - sub.pos.x, sh.z - sub.pos.z);
      const hitRadius = THREE.MathUtils.lerp(24, 42, diffNorm);
      const hitSub = !sub.isSubmergedView && splashDist <= hitRadius;

      sound.playShellSplash(splashDist, hitSub);

      if (hitSub) {
        const dmg = Math.round(THREE.MathUtils.lerp(7, 23, diffNorm));
        applySubDamage(dmg, `${sh.shipName} naval gunfire`);
      } else if (splashDist < 120) {
        sub.shakeIntensity = Math.max(sub.shakeIntensity, 0.45);
        addCombatLog(`NEAR MISS! ${sh.shipName} SHELLING OUR PERISCOPE — DIVE!`, 'hit');
      }

      pendingShells.splice(i, 1);
    }
  }

  // Update radar blast shockwave rings
  for (let i = radarBlasts.length - 1; i >= 0; i--) {
    radarBlasts[i].age += dt;
    if (radarBlasts[i].age >= radarBlasts[i].life) {
      radarBlasts.splice(i, 1);
    }
  }
}

// --- Torpedo Launch (Always fires dead-straight forward from Periscope View) ---
const _camForward = new THREE.Vector3();

function fireTorpedo() {
  const readyIdx = sub.tubes.findIndex((t) => t.ready);
  if (readyIdx === -1) {
    sound.playEmptyTube();
    addCombatLog('ALL TORPEDO TUBES RELOADING — STAND BY');
    return;
  }

  const tube = sub.tubes[readyIdx];
  tube.ready = false;
  tube.cooldown = tube.reloadTime;

  // Project exact current periscope camera forward direction onto horizontal sea plane
  camera.getWorldDirection(_camForward);
  const horizLen = Math.hypot(_camForward.x, _camForward.z) || 1;
  const dirX = _camForward.x / horizLen;
  const dirZ = _camForward.z / horizLen;
  const fireBearing = Math.atan2(dirX, dirZ);

  // Spawn dead-center on the periscope optical center ray (zero lateral offset)
  const spawnX = camera.position.x + dirX * 6.0;
  const spawnZ = camera.position.z + dirZ * 6.0;
  const launchPos = new THREE.Vector3(
    spawnX,
    getWaveHeight(spawnX, spawnZ, clockTime) - 0.32,
    spawnZ
  );

  const torp = createTorpedoProjectile(launchPos, fireBearing);
  scene.add(torp.mesh);
  torpedoes.push(torp);

  // Launch impulse water foam burst directly ahead on periscope center line
  effects.spawnWaterRing(launchPos.x, launchPos.y + 0.4, launchPos.z, 1.0, 8.0, 0.9, 0.7);
  sound.playTorpedoLaunch();

  const brgStr = formatDeg(radToCompass(fireBearing));
  addCombatLog(`TUBE ${readyIdx + 1} FIRED — BRG ${brgStr}`);
  alertNearbyDestroyers(sub.pos, 'TORPEDO LAUNCH TRANSIENT');
}

// --- Torpedo Impact Check & Ship Damage ---
function checkTorpedoCollisions(torp, prevPos, time) {
  // Sub-step 5 points along movement segment so fast torpedoes never skip narrow hulls
  const steps = 5;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const px = THREE.MathUtils.lerp(prevPos.x, torp.mesh.position.x, t);
    const pz = THREE.MathUtils.lerp(prevPos.z, torp.mesh.position.z, t);

    for (const ship of ships) {
      if (ship.sunk) continue;
      // Allow hitting sinking ships only during early sinking before deck goes under
      if (ship.sinking && ship.sinkDepth > ship.spec.freeboard * 0.85) continue;

      const dx = px - ship.mesh.position.x;
      const dz = pz - ship.mesh.position.z;
      const maxR = ship.spec.length * 0.55;
      if (dx * dx + dz * dz > maxR * maxR) continue;

      const fx = Math.sin(ship.heading);
      const fz = Math.cos(ship.heading);
      const rx = -Math.cos(ship.heading);
      const rz = Math.sin(ship.heading);

      const along = dx * fx + dz * fz;
      const across = dx * rx + dz * rz;

      const halfL = ship.spec.length * 0.485;
      if (Math.abs(along) <= halfL) {
        const normS = along / halfL;
        const hullHalfW = ship.spec.beam * 0.5 * Math.max(0.22, 1 - 0.52 * normS * normS) + 1.8;

        if (Math.abs(across) <= hullHalfW) {
          // IMPACT! Place hit on outer hull skin facing incoming torpedo
          const hitSide = across >= 0 ? 1 : -1;
          const surfaceAcross = hitSide * Math.max(1.0, hullHalfW - 1.5);
          const hitX = ship.mesh.position.x + fx * along + rx * surfaceAcross;
          const hitZ = ship.mesh.position.z + fz * along + rz * surfaceAcross;
          const waterY = getWaveHeight(hitX, hitZ, time);
          const hitPos = new THREE.Vector3(hitX, waterY + 1.4, hitZ);

          handleTorpedoHit(ship, hitPos, waterY, normS, hitSide);
          torp.alive = false;
          return true;
        }
      }
    }
  }
  return false;
}

function handleTorpedoHit(ship, hitPos, waterY, normS, hitSide) {
  const camDist = sub.pos.distanceTo(hitPos);

  // Trigger explosion visual & audio + camera concussion shake
  effects.spawnTorpedoExplosion(hitPos, waterY, camDist);
  sub.shakeIntensity = Math.max(sub.shakeIntensity, Math.min(1.2, 340 / Math.max(90, camDist)));

  // Attach permanent 3D scorched hull breach crater & continuous fires
  effects.attachHullBreachMesh(ship, hitPos);
  alertNearbyDestroyers(sub.pos, 'TORPEDO DETONATION');

  if (!ship.sinking) {
    ship.hp = Math.max(0, ship.hp - 1);

    // Progressive list toward struck side & trim toward struck end (bow/stern)
    ship.damageListDir = -hitSide;
    const dmgFrac = 1 - ship.hp / ship.maxHp;
    ship.targetListAngle = ship.damageListDir * (0.12 + dmgFrac * 0.16);
    ship.targetPitchAngle = -normS * 0.07 * dmgFrac;

    if (ship.hp <= 0) {
      ship.sinking = true;
      ship.sinkPitchDir = normS >= 0 ? -1 : 1; // Bow hit plunges bow, stern hit plunges stern
      sub.shipsSunk += 1;
      sub.tonnageSunk += ship.spec.tonnage;

      if (ship.spec.id === 'TANKER') {
        ship.triggerTankerCatastrophe();
        addCombatLog(
          `DIRECT HIT ON ${ship.name} CARGO TANKS — CATASTROPHIC EXPLOSION IMMINENT!`,
          'sink'
        );
      } else {
        sound.playSinkingGroan(camDist);
        addCombatLog(
          `CRITICAL HIT! ${ship.name} (${ship.spec.className.toUpperCase()}) IS SINKING! (+${ship.spec.tonnage.toLocaleString()}t)`,
          'sink'
        );
      }
    } else if (ship.spec.id === 'TANKER' && ship.hp === 1) {
      // Massive damage (2/3 hull destroyed) on an Oil Tanker ignites volatile cargo tank cook-off!
      ship.tankerCookoff = true;
      ship.tankerCookoffTimer = 6.0;
      ship.tankerFlareTimer = 0.45;
      for (const zPipe of [-12, 22]) {
        ship.fires.push({
          localPos: new THREE.Vector3((Math.random() - 0.5) * 6, ship.spec.freeboard + 1.0, zPipe),
          intensity: 2.0,
          timer: 0,
        });
      }
      addCombatLog(
        `MASSIVE DAMAGE! ${ship.name} CRUDE OIL TANKS COOKING OFF — STAND CLEAR!`,
        'hit'
      );
    } else {
      addCombatLog(
        `TORPEDO HIT! ${ship.name} — HULL BREACHED & ON FIRE (${ship.hp}/${ship.maxHp} HULL)`,
        'hit'
      );
    }
  } else {
    addCombatLog(`COUP DE GRÂCE ON SINKING ${ship.name}!`, 'hit');
  }
}

// --- HUD Canvas Renderers (Compass Strip & Surface Sonar/Radar) ---
const compassCanvas = document.getElementById('compass-canvas');
const compassCtx = compassCanvas.getContext('2d');
const radarCanvas = document.getElementById('radar-canvas');
const radarCtx = radarCanvas.getContext('2d');
const largeRadarCanvas = document.getElementById('large-radar-canvas');
const largeRadarCtx = largeRadarCanvas.getContext('2d');

const CARDINALS = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

function drawCompassTape(bearingDeg) {
  const displayW = compassCanvas.parentElement
    ? compassCanvas.parentElement.clientWidth
    : 420;
  if (displayW > 0 && compassCanvas.width !== displayW) {
    compassCanvas.width = displayW;
  }
  const w = compassCanvas.width;
  const h = compassCanvas.height;
  compassCtx.clearRect(0, 0, w, h);

  const pxPerDeg = 5.2;
  const center = w * 0.5;
  const minDeg = Math.floor(bearingDeg - 48);
  const maxDeg = Math.ceil(bearingDeg + 48);

  compassCtx.font = 'bold 11px Consolas, monospace';
  compassCtx.textAlign = 'center';

  for (let d = minDeg; d <= maxDeg; d++) {
    const normD = ((d % 360) + 360) % 360;
    const x = center + (d - bearingDeg) * pxPerDeg;

    if (normD % 15 === 0) {
      compassCtx.strokeStyle = 'rgba(115, 255, 186, 0.85)';
      compassCtx.lineWidth = 1.5;
      compassCtx.beginPath();
      compassCtx.moveTo(x, 2);
      compassCtx.lineTo(x, 14);
      compassCtx.stroke();

      const label = CARDINALS[normD]
        ? `${CARDINALS[normD]} ${String(normD).padStart(3, '0')}`
        : String(normD).padStart(3, '0');
      compassCtx.fillStyle = CARDINALS[normD] ? '#ffd166' : '#9effce';
      compassCtx.fillText(label, x, 29);
    } else if (normD % 5 === 0) {
      compassCtx.strokeStyle = 'rgba(90, 235, 165, 0.45)';
      compassCtx.lineWidth = 1;
      compassCtx.beginPath();
      compassCtx.moveTo(x, 2);
      compassCtx.lineTo(x, 9);
      compassCtx.stroke();
    }
  }
}

function drawRadarPlot(ctx, canvasEl, time, detailed = false) {
  const w = canvasEl.width;
  const h = canvasEl.height;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const margin = detailed ? 38 : 10;
  const radius = cx - margin;
  const maxRange = 2800; // 2.8 km long-range North-Up hydrophone plot

  ctx.clearRect(0, 0, w, h);

  // Range rings (4 rings on detailed large plot, 3 on mini plot)
  const ringFracs = detailed ? [0.25, 0.5, 0.75, 1.0] : [0.33, 0.66, 1.0];
  ctx.strokeStyle = detailed ? 'rgba(85, 235, 162, 0.26)' : 'rgba(85, 235, 162, 0.22)';
  ctx.lineWidth = 1;
  for (const rFrac of ringFracs) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * rFrac, 0, Math.PI * 2);
    ctx.stroke();

    if (detailed) {
      const kmVal = ((maxRange * rFrac) / 1000).toFixed(1);
      const lx = cx + Math.cos(-Math.PI * 0.25) * (radius * rFrac) + 4;
      const ly = cy + Math.sin(-Math.PI * 0.25) * (radius * rFrac) - 4;
      ctx.fillStyle = 'rgba(120, 225, 175, 0.65)';
      ctx.font = '10px Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${kmVal}km`, lx, ly);
    }
  }

  // North-Up Crosshair axes
  ctx.strokeStyle = 'rgba(85, 235, 162, 0.22)';
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  if (detailed) {
    // Diagonal 45° reference spokes & full 360° degree compass rose ticks
    ctx.strokeStyle = 'rgba(85, 235, 162, 0.1)';
    for (const diag of [Math.PI * 0.25, Math.PI * 0.75]) {
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(diag) * radius, cy - Math.sin(diag) * radius);
      ctx.lineTo(cx + Math.cos(diag) * radius, cy + Math.sin(diag) * radius);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = THREE.MathUtils.degToRad(deg) - Math.PI * 0.5;
      const isMajor = deg % 30 === 0;
      const isMed = deg % 10 === 0;
      const rIn = radius - (isMajor ? 10 : isMed ? 6 : 3);
      ctx.strokeStyle = isMajor
        ? 'rgba(130, 255, 190, 0.75)'
        : 'rgba(85, 235, 162, 0.35)';
      ctx.lineWidth = isMajor ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * rIn, cy + Math.sin(rad) * rIn);
      ctx.lineTo(cx + Math.cos(rad) * radius, cy + Math.sin(rad) * radius);
      ctx.stroke();

      if (isMajor) {
        const labelR = radius + 19;
        const card = CARDINALS[deg];
        ctx.font = card ? 'bold 12px Consolas, monospace' : '11px Consolas, monospace';
        ctx.fillStyle = card ? '#ffd166' : '#8be8bc';
        const txt = card ? `${card} ${String(deg).padStart(3, '0')}` : `${String(deg).padStart(3, '0')}°`;
        ctx.fillText(txt, cx + Math.cos(rad) * labelR, cy + Math.sin(rad) * labelR);
      }
    }
    ctx.textBaseline = 'alphabetic';
  } else {
    ctx.fillStyle = '#62b88e';
    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, 10);
  }

  // Periscope viewing cone when at periscope depth
  if (!sub.isSubmergedView) {
    const viewYaw = sub.heading + sub.periscopeOffset;
    const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.55);
    const lookClock = -viewYaw - Math.PI * 0.5;
    ctx.fillStyle = 'rgba(110, 255, 185, 0.12)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, lookClock - halfFovRad, lookClock + halfFovRad);
    ctx.closePath();
    ctx.fill();
  }

  // Dashed submarine bow heading / torpedo firing line
  const subBowClock = -sub.heading - Math.PI * 0.5;
  const lineLen = detailed ? radius * 0.94 : radius * 0.55;
  ctx.save();
  ctx.strokeStyle = detailed ? 'rgba(255, 220, 120, 0.65)' : 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = detailed ? 1.5 : 1;
  ctx.setLineDash(detailed ? [6, 6] : [3, 4]);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(subBowClock) * lineLen, cy + Math.sin(subBowClock) * lineLen);
  ctx.stroke();
  ctx.restore();

  // Rotating hydrophone sweep wedge & leading line
  const sweepAngle = (time * 1.4) % (Math.PI * 2);
  if (detailed) {
    ctx.fillStyle = 'rgba(90, 255, 175, 0.08)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, sweepAngle - 0.36, sweepAngle);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(110, 255, 185, 0.48)';
  ctx.lineWidth = detailed ? 1.6 : 1;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(sweepAngle) * radius, cy + Math.sin(sweepAngle) * radius);
  ctx.stroke();

  // Plot active torpedoes (North = +Z -> up; East = -X -> right)
  for (const torp of torpedoes) {
    if (!torp.alive) continue;
    const dx = torp.mesh.position.x - sub.pos.x;
    const dz = torp.mesh.position.z - sub.pos.z;
    const eastFrac = -dx / maxRange;
    const northFrac = dz / maxRange;
    if (eastFrac * eastFrac + northFrac * northFrac <= 1.0) {
      const px = cx + eastFrac * radius;
      const py = cy - northFrac * radius;

      if (detailed) {
        const wakeX = px - (-torp.dirX) * 18;
        const wakeY = py - (-torp.dirZ) * 18;
        ctx.strokeStyle = 'rgba(190, 245, 255, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(wakeX, wakeY);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.fillStyle = '#d6f8ff';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.fillText('TORP', px + 6, py + 3);
      }

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, detailed ? 3.5 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Plot ASDIC pulses & depth-charge shockwave rings
  for (const rb of radarBlasts) {
    const dx = rb.x - sub.pos.x;
    const dz = rb.z - sub.pos.z;
    const eastFrac = -dx / maxRange;
    const northFrac = dz / maxRange;
    if (eastFrac * eastFrac + northFrac * northFrac <= 1.05) {
      const px = cx + eastFrac * radius;
      const py = cy - northFrac * radius;
      const t = rb.age / rb.life;
      const rPx = Math.max(2, (rb.maxRadius / maxRange) * radius * t);
      ctx.strokeStyle = `rgba(${rb.color}, ${(1 - t) * 0.75})`;
      ctx.lineWidth = detailed ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.arc(px, py, rPx, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Plot ships at true compass positions
  for (const ship of ships) {
    if (ship.sunk) continue;
    const dx = ship.mesh.position.x - sub.pos.x;
    const dz = ship.mesh.position.z - sub.pos.z;
    const trueDist = Math.hypot(dx, dz);
    let eastFrac = -dx / maxRange;
    let northFrac = dz / maxRange;
    const dSq = eastFrac * eastFrac + northFrac * northFrac;
    if (dSq > 0.94) {
      const len = Math.sqrt(dSq);
      eastFrac = (eastFrac / len) * 0.96;
      northFrac = (northFrac / len) * 0.96;
    }

    const px = cx + eastFrac * radius;
    const py = cy - northFrac * radius;
    const scaleMult = detailed ? 2.1 : 1.0;
    const blipSize = Math.max(3, ship.spec.length / 42) * scaleMult;
    const blipHalfW = detailed ? 3.5 : 2;
    const isHuntingDD = ship.spec.id === 'DESTROYER' && !ship.sinking && ship.aiState && ship.aiState !== 'PATROL';

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-ship.heading);

    // Course velocity leader line on large plot
    if (detailed && !ship.sinking && ship.currentSpeedMs > 0.5) {
      ctx.strokeStyle = isHuntingDD
        ? 'rgba(255, 92, 77, 0.8)'
        : ship === lockedShip
        ? 'rgba(255, 209, 102, 0.7)'
        : 'rgba(109, 255, 184, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -blipSize);
      ctx.lineTo(0, -blipSize - 18);
      ctx.stroke();
    }

    if (ship.sinking) {
      ctx.fillStyle = '#ff594d';
    } else if (isHuntingDD) {
      ctx.fillStyle = ship.aiState === 'PURSUE' ? '#ff4d4d' : '#ff9f1c';
    } else if (ship === lockedShip) {
      ctx.fillStyle = '#ffd166';
    } else {
      ctx.fillStyle = '#6dffb8';
    }
    ctx.fillRect(-blipHalfW, -blipSize, blipHalfW * 2, blipSize * 2);

    if (ship === lockedShip) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = detailed ? 1.5 : 1;
      ctx.strokeRect(-blipHalfW - 4, -blipSize - 4, (blipHalfW + 4) * 2, (blipSize + 4) * 2);
    }
    ctx.restore();

    // Rich acoustic telemetry callout tag directly beside contact on the large plot
    if (detailed) {
      const brgDeg = formatDeg(radToCompass(Math.atan2(dx, dz)));
      const spdKts = (ship.currentSpeedMs / 0.5144).toFixed(1);
      const labelX = px + (eastFrac > 0.45 ? -14 : 14);
      ctx.textAlign = eastFrac > 0.45 ? 'right' : 'left';

      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillStyle = ship.sinking
        ? '#ff7b72'
        : isHuntingDD
        ? '#ff6b6b'
        : ship === lockedShip
        ? '#ffd166'
        : '#a8ffd4';
      const stateBadge = ship.sinking
        ? ' [SINKING]'
        : isHuntingDD
        ? ` [${ship.aiState === 'PURSUE' ? 'PURSUING' : 'SEARCHING'}]`
        : '';
      const titleTag = `${ship.spec.className.toUpperCase()}${stateBadge}`;
      ctx.fillText(titleTag, labelX, py - 3);

      ctx.font = '10px Consolas, monospace';
      ctx.fillStyle = isHuntingDD ? '#ffb4ab' : '#7bd9ab';
      ctx.fillText(`BRG ${brgDeg} • ${Math.round(trueDist)}m • ${spdKts}kt`, labelX, py + 10);
    }
  }

  // Player submarine icon at center — rotates live as A and D turn the submarine!
  const subScale = detailed ? 1.65 : 1.0;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-sub.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -6.5 * subScale);
  ctx.lineTo(-3.8 * subScale, 4.5 * subScale);
  ctx.lineTo(0, 2.5 * subScale);
  ctx.lineTo(3.8 * subScale, 4.5 * subScale);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRadarScope(time) {
  if (sub.isSubmergedView) {
    drawRadarPlot(largeRadarCtx, largeRadarCanvas, time, true);
  } else {
    drawRadarPlot(radarCtx, radarCanvas, time, false);
  }
}

// --- Target Acquisition & HUD Telemetry ---
const projVec = new THREE.Vector3();

function updateTargetingAndHUD() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const viewYaw = sub.heading + sub.periscopeOffset;

  // Update Compass & Top-Left Stats
  const brgDeg = radToCompass(viewYaw);
  const subDeg = radToCompass(sub.heading);
  drawCompassTape(brgDeg);

  document.getElementById('hud-bearing').textContent = formatDeg(brgDeg);
  document.getElementById('hud-sub-heading').textContent = formatDeg(subDeg);
  document.getElementById('hud-sunk-count').textContent = String(sub.shipsSunk);
  document.getElementById('hud-tonnage').textContent = `${sub.tonnageSunk.toLocaleString()} t`;

  const activeShips = ships.filter((s) => !s.sunk);
  document.getElementById('hud-contacts-count').textContent = String(activeShips.length);

  // Sub Hull Integrity & ASW Threat Status
  const hullEl = document.getElementById('hud-sub-hull');
  const subHullEl = document.getElementById('submerged-hull-val');
  const hullColor = sub.hull > 60 ? '#7bffbf' : sub.hull > 30 ? '#ffd166' : '#ff594d';
  hullEl.textContent = `${sub.hull}%`;
  hullEl.style.color = hullColor;
  if (subHullEl) {
    subHullEl.textContent = `${sub.hull}%`;
    subHullEl.style.color = hullColor;
  }

  const pursuingDD = activeShips.some(
    (s) => s.spec.id === 'DESTROYER' && !s.sinking && s.aiState === 'PURSUE'
  );
  const searchingDD = activeShips.some(
    (s) => s.spec.id === 'DESTROYER' && !s.sinking && s.aiState === 'SEARCH'
  );
  const threatEl = document.getElementById('hud-threat-status');
  if (pursuingDD) {
    threatEl.textContent = 'PURSUED!';
    threatEl.style.color = '#ff594d';
  } else if (searchingDD) {
    threatEl.textContent = 'SONAR SEARCH';
    threatEl.style.color = '#ffd166';
  } else {
    threatEl.textContent = 'CLEAR';
    threatEl.style.color = '#7bffbf';
  }

  // Helm, Telegraph Throttle & Torpedo Tube UI
  const speedKts = sub.forwardSpeed / 0.5144;
  const speedLabel =
    Math.abs(speedKts) < 0.2
      ? '0.0 kts'
      : speedKts > 0
      ? `${speedKts.toFixed(1)} kts`
      : `${Math.abs(speedKts).toFixed(1)} kts REV`;
  document.getElementById('hud-sub-speed').textContent = speedLabel;
  document.getElementById('hud-active-torps').textContent = `${torpedoes.length} ACTIVE`;

  const roundedDepth = Math.round(sub.depthFt);
  const depthTag =
    roundedDepth <= 50
      ? `${roundedDepth} ft (PERI)`
      : roundedDepth >= 195
      ? `${roundedDepth} ft (DEEP)`
      : sub.targetDepthFt > sub.depthFt
      ? `${roundedDepth} ft (DIVING)`
      : `${roundedDepth} ft (RISING)`;
  document.getElementById('hud-sub-depth').textContent = depthTag;

  // Update Submerged Plot Depth Gauge & Visibility Toggles
  const submergedScreen = document.getElementById('submerged-plot-screen');
  const periscopeOptics = document.getElementById('periscope-optics');
  const worldMarkers = document.getElementById('world-markers');
  const miniRadarPanel = document.getElementById('mini-radar-panel');

  submergedScreen.classList.toggle('hidden', !sub.isSubmergedView);
  periscopeOptics.style.display = sub.isSubmergedView ? 'none' : 'block';
  worldMarkers.style.display = sub.isSubmergedView ? 'none' : 'block';
  miniRadarPanel.style.display = sub.isSubmergedView ? 'none' : 'block';

  if (sub.isSubmergedView) {
    const depthPct = THREE.MathUtils.clamp((sub.depthFt / 220) * 100, 0, 100);
    document.getElementById('depth-meter-fill').style.height = `${depthPct}%`;
    document.getElementById('depth-meter-pointer').style.top = `${depthPct}%`;
    document.getElementById('submerged-depth-val').textContent = `${roundedDepth} FT`;
    document.getElementById('submerged-depth-tag').textContent =
      roundedDepth >= 195
        ? '200 FT KEEL'
        : sub.targetDepthFt > sub.depthFt
        ? 'DIVING'
        : 'SURFACING';
  }

  const telegraphEl = document.getElementById('hud-telegraph');
  const throttleFillEl = document.getElementById('hud-throttle-fill');
  const zeroPct = 33.3; // 0 speed sits at 1/3 along bar (left third = reverse, right two-thirds = ahead)
  if (Math.abs(sub.throttleSpeed) < 0.35) {
    telegraphEl.textContent = 'ALL STOP';
    throttleFillEl.style.left = `${zeroPct}%`;
    throttleFillEl.style.width = '0%';
    throttleFillEl.classList.remove('reverse');
  } else if (sub.throttleSpeed > 0) {
    const frac = sub.throttleSpeed / sub.maxForwardSpeed;
    const order =
      frac > 0.88 ? 'AHEAD FLANK' : frac > 0.58 ? 'AHEAD FULL' : frac > 0.28 ? 'AHEAD STD' : 'AHEAD SLOW';
    telegraphEl.textContent = `${order} ${Math.round(frac * 100)}%`;
    throttleFillEl.style.left = `${zeroPct}%`;
    throttleFillEl.style.width = `${frac * (100 - zeroPct)}%`;
    throttleFillEl.classList.remove('reverse');
  } else {
    const frac = Math.abs(sub.throttleSpeed) / sub.maxReverseSpeed;
    const order = frac > 0.6 ? 'FULL ASTERN' : 'SLOW ASTERN';
    telegraphEl.textContent = `${order} ${Math.round(frac * 100)}%`;
    const widthPct = frac * zeroPct;
    throttleFillEl.style.left = `${zeroPct - widthPct}%`;
    throttleFillEl.style.width = `${widthPct}%`;
    throttleFillEl.classList.add('reverse');
  }

  const tubeBoxes = document.querySelectorAll('.tube-box');
  sub.tubes.forEach((t, idx) => {
    const box = tubeBoxes[idx];
    const stateEl = box.querySelector('.tube-state');
    const fillEl = box.querySelector('.tube-fill');
    if (t.ready) {
      box.classList.add('ready');
      box.classList.remove('reloading');
      stateEl.textContent = 'READY';
      fillEl.style.width = '100%';
    } else {
      box.classList.remove('ready');
      box.classList.add('reloading');
      const pct = Math.max(0, Math.min(100, (1 - t.cooldown / t.reloadTime) * 100));
      stateEl.textContent = `${t.cooldown.toFixed(1)}s`;
      fillEl.style.width = `${pct}%`;
    }
  });

  // Project visible ships onto screen (when at periscope depth) or select hydrophone bow contact (when submerged)
  let bestTarget = null;
  let bestCenterDist = Infinity;
  const visibleMarkers = [];

  if (sub.isSubmergedView) {
    // Track contact closest to submarine's bow heading line on the Hydrophone Plot
    const subFwdX = Math.sin(sub.heading);
    const subFwdZ = Math.cos(sub.heading);
    let bestAngleDiff = Infinity;
    for (const ship of ships) {
      if (ship.sunk) continue;
      const dx = ship.mesh.position.x - sub.pos.x;
      const dz = ship.mesh.position.z - sub.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const cosAng = THREE.MathUtils.clamp((dx * subFwdX + dz * subFwdZ) / len, -1, 1);
      const angDiff = Math.acos(cosAng);
      if (angDiff < bestAngleDiff) {
        bestAngleDiff = angDiff;
        bestTarget = ship;
      }
    }
  } else {
    for (const ship of ships) {
      if (ship.sunk) {
        ship.markerEl.style.display = 'none';
        continue;
      }

      const dist = sub.pos.distanceTo(ship.mesh.position);
      const markerWorld = ship.mesh.position
        .clone()
        .add(new THREE.Vector3(0, ship.spec.freeboard + 16 + ship.spec.length * 0.06, 0));

      projVec.copy(markerWorld).project(camera);

      const onScreen =
        projVec.z < 1.0 &&
        projVec.x > -0.92 &&
        projVec.x < 0.92 &&
        projVec.y > -0.88 &&
        projVec.y < 0.88;

      const zoomMult = ZOOM_LEVELS[sub.zoomIdx].mult;
      const withinTagRange = dist < 1350 * Math.sqrt(zoomMult);

      if (onScreen) {
        // Weight center screen proximity so aiming near a ship locks onto it smoothly
        const ndcDist = Math.hypot(projVec.x, projVec.y * 0.65);
        if (ndcDist < 0.45 && ndcDist < bestCenterDist) {
          bestCenterDist = ndcDist;
          bestTarget = ship;
        }

        if (withinTagRange || ndcDist < 0.22) {
          const sx = THREE.MathUtils.clamp((projVec.x * 0.5 + 0.5) * w, 95, w - 95);
          const sy = THREE.MathUtils.clamp((-projVec.y * 0.5 + 0.5) * h, 105, h - 140);

          const statusTag = ship.sinking ? ' [SINKING]' : '';
          ship.markerClassEl.textContent = `${ship.spec.className.toUpperCase()}${statusTag}`;
          ship.markerDistEl.textContent = `${Math.round(dist)} m`;
          ship.markerEl.classList.toggle('sinking', ship.sinking);

          visibleMarkers.push({ ship, sx, sy, dist });
        } else {
          ship.markerEl.style.display = 'none';
        }
      } else {
        ship.markerEl.style.display = 'none';
      }
    }

    // De-overlap horizontally close ship markers so tags never collide
    visibleMarkers.sort((a, b) => a.sx - b.sx);
    for (let i = 0; i < visibleMarkers.length; i++) {
      const cur = visibleMarkers[i];
      for (let j = 0; j < i; j++) {
        const prev = visibleMarkers[j];
        if (Math.abs(cur.sx - prev.sx) < 135 && Math.abs(cur.sy - prev.sy) < 26) {
          cur.sy = Math.max(84, prev.sy - 28);
        }
      }
      cur.ship.markerEl.style.display = 'block';
      cur.ship.markerEl.style.left = `${cur.sx}px`;
      cur.ship.markerEl.style.top = `${cur.sy}px`;
    }
  }

  lockedShip = bestTarget;

  for (const ship of ships) {
    ship.markerEl.classList.toggle('locked', ship === lockedShip);
  }

  // Populate Detailed Optical Target Telemetry Panel
  const badge = document.getElementById('target-lock-badge');
  const hpBar = document.getElementById('target-hp-bar');

  if (lockedShip) {
    const dist = sub.pos.distanceTo(lockedShip.mesh.position);
    const dx = lockedShip.mesh.position.x - sub.pos.x;
    const dz = lockedShip.mesh.position.z - sub.pos.z;
    const targetYaw = Math.atan2(dx, dz);
    const targetBrg = radToCompass(targetYaw);
    const shipCourse = radToCompass(lockedShip.heading);
    const curKts = (lockedShip.currentSpeedMs / 0.5144).toFixed(1);
    const hpPct = Math.round((lockedShip.hp / lockedShip.maxHp) * 100);

    badge.textContent = lockedShip.sinking
      ? 'SINKING'
      : sub.isSubmergedView
      ? 'HYDROPHONE'
      : 'LOCKED';
    badge.classList.add('locked');

    document.getElementById('target-name').textContent = lockedShip.name;
    document.getElementById('target-class').textContent = lockedShip.spec.className;
    document.getElementById('target-category').textContent = lockedShip.spec.category;
    document.getElementById('target-distance').textContent = `${Math.round(dist)} m`;
    document.getElementById('target-specs').textContent =
      `${lockedShip.spec.length}m × ${lockedShip.spec.beam}m | ${lockedShip.spec.tonnage.toLocaleString()}t`;
    document.getElementById('target-motion').textContent =
      `${curKts} kts | CRS ${formatDeg(shipCourse)}`;
    document.getElementById('target-bearing').textContent = formatDeg(targetBrg);

    document.getElementById('target-hp-text').textContent = `${hpPct}% (${lockedShip.hp}/${lockedShip.maxHp})`;
    hpBar.style.width = `${hpPct}%`;
    if (hpPct > 60) {
      hpBar.style.background = 'linear-gradient(90deg, #2be38a, #7bffbf)';
    } else if (hpPct > 25) {
      hpBar.style.background = 'linear-gradient(90deg, #ff9f1c, #ffd166)';
    } else {
      hpBar.style.background = 'linear-gradient(90deg, #d90429, #ff5c4d)';
    }

    const statusEl = document.getElementById('target-status');
    statusEl.textContent = lockedShip.getStatusLabel();
    statusEl.style.color = lockedShip.sinking
      ? '#ff6b6b'
      : lockedShip.hp < lockedShip.maxHp
      ? '#ffd166'
      : '#8fffc7';

    // Project Torpedo Fire-Control Lead Pip on the waterline ahead of moving locked ship!
    if (!lockedShip.sinking && lockedShip.currentSpeedMs > 0.5) {
      const torpSpeed = 64.0;
      const timeToIntercept = dist / torpSpeed;
      const leadWorld = new THREE.Vector3(
        lockedShip.mesh.position.x + Math.sin(lockedShip.heading) * lockedShip.currentSpeedMs * timeToIntercept,
        lockedShip.mesh.position.y + 2.0,
        lockedShip.mesh.position.z + Math.cos(lockedShip.heading) * lockedShip.currentSpeedMs * timeToIntercept
      );
      projVec.copy(leadWorld).project(camera);
      if (projVec.z < 1.0 && Math.abs(projVec.x) < 0.92 && Math.abs(projVec.y) < 0.92) {
        leadEl.style.display = 'block';
        leadEl.style.left = `${(projVec.x * 0.5 + 0.5) * w}px`;
        leadEl.style.top = `${(-projVec.y * 0.5 + 0.5) * h}px`;
      } else {
        leadEl.style.display = 'none';
      }
    } else {
      leadEl.style.display = 'none';
    }
  } else {
    badge.textContent = 'SCANNING';
    badge.classList.remove('locked');
    document.getElementById('target-name').textContent = '—';
    document.getElementById('target-class').textContent = 'ALIGN RETICLE ON SHIP';
    document.getElementById('target-category').textContent = 'OPTICAL';
    document.getElementById('target-distance').textContent = '--- m';
    document.getElementById('target-specs').textContent = '—';
    document.getElementById('target-motion').textContent = '—';
    document.getElementById('target-bearing').textContent = '—';
    document.getElementById('target-hp-text').textContent = '—';
    hpBar.style.width = '0%';
    const statusEl = document.getElementById('target-status');
    statusEl.textContent = 'NO TARGET IN CROSSHAIRS';
    statusEl.style.color = '#62b88e';
    leadEl.style.display = 'none';
  }
}

// --- Submarine Physics & Periscope Camera Update ---
function updateSubmarine(dt, time) {
  // Persistent Submarine Throttle: W increases speed, S reduces speed / reverses
  let throttleDelta = 0;
  if (keys.has('KeyW')) throttleDelta += 1;
  if (keys.has('KeyS')) throttleDelta -= 1;

  // Smooth diving / surfacing depth transition between Periscope Depth (45 ft) and Deep Dive (200 ft)
  if (Math.abs(sub.depthFt - sub.targetDepthFt) > 0.1) {
    const diveRate = 85.0; // ft/sec (~1.8s between 45 ft and 200 ft)
    if (sub.depthFt < sub.targetDepthFt) {
      sub.depthFt = Math.min(sub.targetDepthFt, sub.depthFt + diveRate * dt);
    } else {
      sub.depthFt = Math.max(sub.targetDepthFt, sub.depthFt - diveRate * dt);
    }
  } else {
    sub.depthFt = sub.targetDepthFt;
  }
  sub.isSubmergedView = sub.depthFt > SUBMERGED_VIEW_THRESHOLD_FT;

  if (throttleDelta === 0) {
    sub.stopDetentTimer = 0;
    // Snap tiny residual throttle near zero cleanly to ALL STOP
    if (Math.abs(sub.throttleSpeed) < 0.35) {
      sub.throttleSpeed = 0;
    }
  } else if (sub.stopDetentTimer > 0) {
    sub.stopDetentTimer -= dt;
  } else {
    const prevThrottle = sub.throttleSpeed;
    const throttleRate = 18.0; // m/s per second of holding W or S
    sub.throttleSpeed = THREE.MathUtils.clamp(
      sub.throttleSpeed + throttleDelta * throttleRate * dt,
      -sub.maxReverseSpeed,
      sub.maxForwardSpeed
    );

    // Pause briefly at ALL STOP (0) when slowing from forward or slowing from reverse
    if ((prevThrottle > 0.05 && sub.throttleSpeed <= 0) || (prevThrottle < -0.05 && sub.throttleSpeed >= 0)) {
      sub.throttleSpeed = 0;
      sub.stopDetentTimer = 0.35;
    }
  }

  let turnInput = 0;
  if (keys.has('KeyA')) turnInput += 1; // Turn submarine left (+yaw)
  if (keys.has('KeyD')) turnInput -= 1; // Turn submarine right (-yaw)

  // Optional independent periscope pan via Left/Right Arrow keys (when at periscope depth)
  if (!sub.isSubmergedView) {
    const panSpeed = 0.9 / ZOOM_LEVELS[sub.zoomIdx].mult;
    if (keys.has('ArrowLeft')) sub.periscopeOffset += panSpeed * dt;
    if (keys.has('ArrowRight')) sub.periscopeOffset -= panSpeed * dt;
  }

  // Smooth submarine hull inertia toward persistent throttle setting
  sub.forwardSpeed = THREE.MathUtils.lerp(sub.forwardSpeed, sub.throttleSpeed, dt * 2.2);
  if (sub.throttleSpeed === 0 && Math.abs(sub.forwardSpeed) < 0.08) {
    sub.forwardSpeed = 0;
  }

  // Responsive rudder turning via A and D
  const maxTurnRate = 0.85;
  sub.turnVelocity = THREE.MathUtils.lerp(sub.turnVelocity, turnInput * maxTurnRate, dt * 5.0);
  sub.heading += sub.turnVelocity * dt;

  const fwdX = Math.sin(sub.heading);
  const fwdZ = Math.cos(sub.heading);

  sub.pos.x += fwdX * sub.forwardSpeed * dt;
  sub.pos.z += fwdZ * sub.forwardSpeed * dt;

  // Soft collision avoidance so submarine doesn't clip straight inside an afloat ship hull when inspecting super closely
  for (const ship of ships) {
    if (ship.sunk) continue;
    const dx = sub.pos.x - ship.mesh.position.x;
    const dz = sub.pos.z - ship.mesh.position.z;
    const sfx = Math.sin(ship.heading);
    const sfz = Math.cos(ship.heading);
    const srx = -Math.cos(ship.heading);
    const srz = Math.sin(ship.heading);

    const along = dx * sfx + dz * sfz;
    const across = dx * srx + dz * srz;
    const minAlong = ship.spec.length * 0.51 + 8;
    const minAcross = ship.spec.beam * 0.55 + 8;

    if (Math.abs(along) < minAlong && Math.abs(across) < minAcross) {
      const pushSide = across >= 0 ? 1 : -1;
      const overlap = minAcross - Math.abs(across);
      sub.pos.x += srx * pushSide * overlap;
      sub.pos.z += srz * pushSide * overlap;
    }
  }

  sound.updateSubMovement(sub.forwardSpeed / sub.maxForwardSpeed);

  // Reload torpedo tubes
  for (const t of sub.tubes) {
    if (!t.ready) {
      t.cooldown -= dt;
      if (t.cooldown <= 0) {
        t.cooldown = 0;
        t.ready = true;
      }
    }
  }

  // Smooth optical zoom FOV interpolation
  const targetFov = ZOOM_LEVELS[sub.zoomIdx].fov;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, dt * 10);
    camera.updateProjectionMatrix();
  }

  // Periscope eye height gently riding ocean waves (and dipping into waves as sub dives past 45 ft!)
  const waveY = getWaveHeight(sub.pos.x, sub.pos.z, time);
  const retractProgress = THREE.MathUtils.clamp((sub.depthFt - PERISCOPE_DEPTH_FT) / 18.0, 0, 1);
  const periscopeAboveWater = THREE.MathUtils.lerp(5.2, 0.7, retractProgress);
  const periscopeHeight = periscopeAboveWater + waveY * 0.55;

  let shakeX = 0;
  let shakeY = 0;
  if (sub.shakeIntensity > 0.005) {
    shakeX = (Math.random() - 0.5) * sub.shakeIntensity * 0.7;
    shakeY = (Math.random() - 0.5) * sub.shakeIntensity * 0.7;
    sub.shakeIntensity = Math.max(0, sub.shakeIntensity - dt * 1.6);
  }

  camera.position.set(sub.pos.x + shakeX, periscopeHeight + shakeY, sub.pos.z);

  const viewYaw = sub.heading + sub.periscopeOffset;
  const lookX = camera.position.x + Math.sin(viewYaw) * 100;
  const lookY = camera.position.y + Math.sin(sub.pitch) * 100;
  const lookZ = camera.position.z + Math.cos(viewYaw) * 100;
  camera.lookAt(lookX, lookY, lookZ);
}

// --- Window Resize ---
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Main Animation Loop ---
let lastTime = performance.now();
let clockTime = 0;
let spawnCheckTimer = 2.0;
let escortSpawnTimer = 14.0;
const damageFlashEl = document.getElementById('damage-flash');

function animate(now) {
  requestAnimationFrame(animate);

  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Background ocean animation during Title Screen & Scenario Screen
  if (gamePhase === 'TITLE' || gamePhase === 'SCENARIO') {
    clockTime += dt;
    const waveY = getWaveHeight(0, 0, clockTime);
    camera.position.set(0, 5.2 + waveY * 0.55, 0);
    const gentlePan = Math.sin(clockTime * 0.12) * 0.35;
    camera.lookAt(Math.sin(gentlePan) * 100, camera.position.y + 1.2, Math.cos(gentlePan) * 100);
    env.update(clockTime, camera.position);
    renderer.render(scene, camera);
    return;
  }

  if (isPaused || isQuitConfirmOpen || gamePhase === 'GAMEOVER') {
    if (sub.damageFlash > 0) {
      sub.damageFlash = Math.max(0, sub.damageFlash - dt * 1.4);
      damageFlashEl.style.opacity = String(sub.damageFlash);
    }
    renderer.render(scene, camera);
    return;
  }

  clockTime += dt;

  if (sub.damageFlash > 0) {
    sub.damageFlash = Math.max(0, sub.damageFlash - dt * 1.8);
    damageFlashEl.style.opacity = String(sub.damageFlash);
  }

  updateSubmarine(dt, clockTime);
  updateIncomingAttacks(dt, clockTime);

  // Update Ships & cleanup far/sunk vessels
  const shipCallbacks = {
    getCamDist: (pos) => sub.pos.distanceTo(pos),
    onBlastShake: (camDist, mult = 1.0) => {
      sub.shakeIntensity = Math.max(
        sub.shakeIntensity,
        Math.min(2.2, (580 / Math.max(90, camDist)) * mult)
      );
    },
    onCookoffFatal: (s) => {
      sub.shipsSunk += 1;
      sub.tonnageSunk += s.spec.tonnage;
      addCombatLog(
        `${s.name} FUEL FIRES REACHED MAIN CARGO BUNKERS!`,
        'sink'
      );
    },
    onCatastrophicDetonation: (s, camDist) => {
      sub.shakeIntensity = Math.max(
        sub.shakeIntensity,
        Math.min(2.8, 920 / Math.max(100, camDist))
      );
      sound.playSinkingGroan(camDist);
      addCombatLog(
        `CATASTROPHIC DETONATION! ${s.name} OBLITERATED! (+${s.spec.tonnage.toLocaleString()}t)`,
        'sink'
      );
    },
  };

  for (let i = ships.length - 1; i >= 0; i--) {
    const ship = ships[i];
    if (ship.spec.id === 'DESTROYER') {
      updateDestroyerAI(ship, dt, clockTime);
    }
    ship.update(dt, clockTime, effects, shipCallbacks);

    const dist = sub.pos.distanceTo(ship.mesh.position);
    const despawnDist = ship.spec.id === 'DESTROYER' && ship.aiState === 'PURSUE' ? 5200 : 3600;
    if (ship.sunk || (dist > despawnDist && !ship.sinking)) {
      scene.remove(ship.mesh);
      if (ship.markerEl) ship.markerEl.remove();
      ships.splice(i, 1);
    }
  }

  // Maintain selected quarry ships in the patrol sector
  spawnCheckTimer -= dt;
  if (spawnCheckTimer <= 0) {
    spawnCheckTimer = 7.5;
    const pool = getSelectedQuarryPool();
    const onlyDestroyersSelected = pool.length === 1 && pool[0] === 'DESTROYER';
    if (!onlyDestroyersSelected) {
      const afloatQuarry = ships.filter((s) => !s.sunk && !s.sinking && s.role === 'QUARRY').length;
      if (afloatQuarry < MAX_QUARRY_SHIPS) {
        spawnReplacementQuarryShip();
      }
    }
  }

  // Maintain Escort / Hunter Destroyer density according to difficulty slider
  escortSpawnTimer -= dt;
  if (escortSpawnTimer <= 0) {
    const diffNorm = scenarioConfig.difficulty / 100;
    escortSpawnTimer = THREE.MathUtils.lerp(36.0, 14.0, diffNorm);
    const prof = getDifficultyProfile(scenarioConfig.difficulty);
    const afloatDestroyers = ships.filter(
      (s) => !s.sunk && !s.sinking && s.spec.id === 'DESTROYER'
    ).length;
    if (afloatDestroyers < prof.escortCount) {
      spawnReplacementEscortDestroyer();
    }
  }

  // Update Torpedoes & collisions
  for (let i = torpedoes.length - 1; i >= 0; i--) {
    const torp = torpedoes[i];
    const prevPos = torp.mesh.position.clone();
    torp.update(dt, clockTime, effects);
    if (torp.alive) {
      checkTorpedoCollisions(torp, prevPos, clockTime);
    }
    if (!torp.alive) {
      scene.remove(torp.mesh);
      torpedoes.splice(i, 1);
    }
  }

  effects.update(dt, clockTime);
  env.update(clockTime, camera.position);
  updateTargetingAndHUD();
  drawRadarScope(clockTime);

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
