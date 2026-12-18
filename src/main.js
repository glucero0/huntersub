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
let gamePhase = 'TITLE'; // 'TITLE' | 'SCENARIO' | 'PLAYING' | 'GAMEOVER' | 'VICTORY'
let victoryUnlockTime = 0;
let titleUnlockTime = 0;

const RADAR_MAX_RANGE = 2800; // 2.8 km immediate vicinity & hydrophone scope range

const RADAR_SIZE_LEVELS = [
  { mult: 1.0, label: '1.0x' },
  { mult: 1.5, label: '1.5x' },
  { mult: 2.05, label: '2.0x' },
  { mult: 2.65, label: '2.6x' },
];
let radarSizeIdx = 0;
let currentMiniRadarCssSize = 180;

// Submarine plotted path trail (~1 to 2 inches behind the center caret before falling off)
const SUB_TRAIL_MAX_DIST_M = 2050;
const SUB_TRAIL_SAMPLE_STEP_M = 7.5;
const subTrail = [];

function applyRadarGadgetSize() {
  const panelEl = document.getElementById('mini-radar-panel');
  const canvasEl = document.getElementById('radar-canvas');
  if (!panelEl || !canvasEl) return;

  const baseSize = window.innerWidth <= 1060 ? 148 : 180;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (radarSizeIdx === 0) {
    currentMiniRadarCssSize = baseSize;
    panelEl.style.width = '';
    canvasEl.style.width = '';
    canvasEl.style.height = '';
    panelEl.classList.remove('radar-zoomed');
  } else {
    const maxFit = Math.max(
      baseSize + 60,
      Math.min(window.innerHeight - 108, window.innerWidth - 64)
    );
    const maxMult = RADAR_SIZE_LEVELS[RADAR_SIZE_LEVELS.length - 1].mult;
    const fullMax = Math.min(Math.round(baseSize * maxMult), maxFit);
    const stepFrac = (RADAR_SIZE_LEVELS[radarSizeIdx].mult - 1) / (maxMult - 1);
    const targetSize = Math.round(baseSize + (fullMax - baseSize) * stepFrac);

    currentMiniRadarCssSize = targetSize;
    canvasEl.style.width = `${targetSize}px`;
    canvasEl.style.height = `${targetSize}px`;
    panelEl.style.width = `${targetSize + 28}px`;
    panelEl.classList.add('radar-zoomed');
  }

  const targetBufferPx = Math.round(currentMiniRadarCssSize * dpr);
  if (canvasEl.width !== targetBufferPx || canvasEl.height !== targetBufferPx) {
    canvasEl.width = targetBufferPx;
    canvasEl.height = targetBufferPx;
  }
}

function cycleRadarSize() {
  radarSizeIdx = (radarSizeIdx + 1) % RADAR_SIZE_LEVELS.length;
  applyRadarGadgetSize();
  sound.playScopeZoom(radarSizeIdx);
}

function updateSubTrail() {
  const curX = sub.pos.x;
  const curZ = sub.pos.z;
  if (subTrail.length === 0) {
    subTrail.push({ x: curX, z: curZ });
    return;
  }

  const last = subTrail[subTrail.length - 1];
  if (Math.hypot(curX - last.x, curZ - last.z) >= SUB_TRAIL_SAMPLE_STEP_M) {
    subTrail.push({ x: curX, z: curZ });
  }

  let prevX = curX;
  let prevZ = curZ;
  let accumDist = 0;

  for (let i = subTrail.length - 1; i >= 0; i--) {
    const pt = subTrail[i];
    const segLen = Math.hypot(prevX - pt.x, prevZ - pt.z);
    if (accumDist + segLen >= SUB_TRAIL_MAX_DIST_M) {
      const remain = SUB_TRAIL_MAX_DIST_M - accumDist;
      if (remain < 0.05 && i < subTrail.length - 1) {
        subTrail.splice(0, i + 1);
      } else {
        const t = segLen > 0.0001 ? remain / segLen : 0;
        pt.x = prevX + (pt.x - prevX) * t;
        pt.z = prevZ + (pt.z - prevZ) * t;
        if (i > 0) {
          subTrail.splice(0, i);
        }
      }
      break;
    }
    accumDist += segLen;
    prevX = pt.x;
    prevZ = pt.z;
  }
}

// --- Scenario Configuration & Active Boxed Patrol State ---
const scenarioConfig = {
  category: 'Civilian',
  selectedShips: [],
  difficulty: 50, // 0..100 (defaults to middle = 50)
};

const scenarioState = {
  totalTargets: 2,
  targetsDestroyed: 0,
  boxHalfSize: 3000,
  isEasyMode: true,
  victoryPending: false,
  victoryTimer: 0,
  distantFlashActive: false,
  distantBearingRad: 0,
  distantDistM: 0,
  boundaryWarnCooldown: 0,
};

const CATEGORY_DESCRIPTIONS = {
  Civilian:
    'Unarmed civilian shipping lanes: Grand Ocean Liners, Passenger Steam Ferries, and Coastal Fishing Trawlers. Win by destroying all target ships in the patrol box (located in your immediate vicinity on easy modes, or dispersed across outer sectors on harder modes).',
  Transport:
    'Strategic merchant supply convoys: Cargo Freighters, Naval Supply Transports, and volatile Heavy Oil Tankers. Win by destroying all target ships in the patrol box (located in your immediate vicinity on easy modes, or dispersed across outer sectors on harder modes).',
  Military:
    'Armored naval task forces: fast Patrol Corvettes, Fleet Destroyers, and towering Dreadnought Battleships. Win by destroying all target warships in the patrol box (located in your immediate vicinity on easy modes, or dispersed across outer sectors on harder modes).',
  Mixed:
    'Full theater operations: choose freely from all Civilian, Transport, and Military surface vessels. Win by destroying all target ships in the patrol box (in your immediate vicinity on easy modes, or requiring outer-sector exploration on harder modes).',
};

function getDifficultyProfile(val) {
  const v = Number(val);
  if (v <= 12) {
    return {
      tierLabel: 'EASY • IMMEDIATE VICINITY',
      isEasyMode: true,
      immediateTargets: 2,
      outerSectors: 0,
      targetsPerOuterSector: 0,
      totalTargets: 2,
      boxHalfSize: 3000,
      areaLabel: 'IMMEDIATE VICINITY (6×6 KM)',
      targetsLabel: '2 SHIPS (ALL IN VICINITY)',
      escortCount: 1,
      densityLabel: 'MINIMAL (1 CAUTIOUS ESCORT)',
      deadlinessLabel: 'VERY LOW — ABANDONS ON DIVE',
      boxClass: 'extreme-low',
      message: 'Once you submerge, destroyers will abandon the search.',
    };
  }
  if (v <= 37) {
    return {
      tierLabel: 'EASY • IMMEDIATE VICINITY',
      isEasyMode: true,
      immediateTargets: 3,
      outerSectors: 0,
      targetsPerOuterSector: 0,
      totalTargets: 3,
      boxHalfSize: 3000,
      areaLabel: 'IMMEDIATE VICINITY (6×6 KM)',
      targetsLabel: '3 SHIPS (ALL IN VICINITY)',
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
      tierLabel: 'MODERATE • SECTOR EXPLORATION',
      isEasyMode: false,
      immediateTargets: 2,
      outerSectors: 1,
      targetsPerOuterSector: 2,
      totalTargets: 4,
      boxHalfSize: 7500,
      areaLabel: 'EXTENDED BOX (15×15 KM)',
      targetsLabel: '4 SHIPS (2 LOCAL + 2 DISTANT)',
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
      tierLabel: 'HARD • MULTI-SECTOR HUNT',
      isEasyMode: false,
      immediateTargets: 2,
      outerSectors: 2,
      targetsPerOuterSector: 2,
      totalTargets: 6,
      boxHalfSize: 7800,
      areaLabel: 'WIDE BOX (2 OUTER SECTORS)',
      targetsLabel: '6 SHIPS (2 LOCAL + 4 DISTANT)',
      escortCount: 3,
      densityLabel: 'HEAVY (3 HUNTER-KILLERS)',
      deadlinessLabel: 'HIGH — PERSISTENT DEEP SONAR',
      boxClass: '',
      message:
        'Heavy hunter-killer destroyer screens. Fast, accurate depth-charge barrages and persistent sonar tracking even at 200 ft.',
    };
  }
  return {
    tierLabel: 'EXTREME • FULL THEATER HUNT',
    isEasyMode: false,
    immediateTargets: 2,
    outerSectors: 3,
    targetsPerOuterSector: 2,
    totalTargets: 8,
    boxHalfSize: 8200,
    areaLabel: 'THEATER BOX (3 OUTER SECTORS)',
    targetsLabel: '8 SHIPS (2 LOCAL + 6 DISTANT)',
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

// --- Submarine Hydrodynamic Handling Constants ---
const SUB_HANDLING = {
  longAccelRate: 1.55,      // longitudinal thrust/drag response under power (1/s)
  longCoastDrag: 0.82,      // streamlined water drag when coasting at ALL STOP (1/s)
  rudderFormDrag: 0.09,     // longitudinal drag from a hard-over rudder (1/s at full throw)
  rudderSlewRate: 2.2,      // hydraulic rudder deflection rate (full throw in ~0.45s)
  rudderCenterRate: 2.6,    // hydraulic rudder return-to-amidships rate (~0.38s)
  steeragewaySpeed: 2.4,    // water flow (m/s, ~4.7 kts) needed for solid rudder bite
  minTurnRadius: 28.0,      // tightest hydrodynamic turning radius at slow speed (m)
  maxTurnRate: 0.56,        // asymptotic yaw rate cap at flank flow (rad/s)
  aheadPropWash: 0.11,      // slipstream over rudder from excess ahead screw thrust
  reverseRudderEff: 0.6,    // reduced rudder authority when backing astern
  baseYawInertiaRate: 1.15, // hull rotational inertia / water damping in low flow (1/s)
  flowYawInertiaRate: 0.75, // extra rotational responsiveness at full water flow (1/s)
  rudderSideKick: 0.11,     // outward stern-kick lateral accel per (m/s * full rudder)
  lateralDragLinear: 1.65,  // linear keel/broadside water resistance opposing drift (1/s)
  lateralDragQuad: 0.14,    // quadratic broadside water resistance limiting high-speed slide (1/m)
};

// --- Submarine State ---
const sub = {
  pos: new THREE.Vector3(0, 0, 0),
  velX: 0,              // world-space X velocity including leeway/drift (m/s)
  velZ: 0,              // world-space Z velocity including leeway/drift (m/s)
  heading: 0,           // radians; 0 = +Z (Compass 000°), decreases clockwise
  periscopeOffset: 0,   // independent periscope pan offset relative to sub bow
  pitch: 0.01,          // slight vertical elevation control
  depthFt: PERISCOPE_DEPTH_FT,
  targetDepthFt: PERISCOPE_DEPTH_FT,
  isSubmergedView: false,
  throttleSpeed: 0,     // persistent target speed set via W / S (m/s)
  stopDetentTimer: 0,   // brief pause at 0 m/s when crossing ALL STOP
  forwardSpeed: 0,      // longitudinal hull speed along keel (m/s)
  strafeSpeed: 0,       // lateral leeway/drift speed across beam (+starboard, m/s)
  maxForwardSpeed: 34,  // flank ahead speed for open-ocean hunting
  maxReverseSpeed: 17,  // full astern speed
  rudderAngle: 0,       // normalized rudder deflection [-1 starboard .. +1 port]
  turnVelocity: 0,      // yaw angular velocity (rad/s)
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
    if (!e.repeat && performance.now() >= titleUnlockTime) {
      e.preventDefault();
      openScenarioScreen(1);
    }
    return;
  }

  if (gamePhase === 'VICTORY') {
    if (!e.repeat && performance.now() >= victoryUnlockTime) {
      e.preventDefault();
      quitToTitleScreen();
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
  } else if (code === 'KeyH' && !e.repeat) {
    if (!sub.isSubmergedView) cycleRadarSize();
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

function addShip(classKey, x, z, headingRad, turnRate = 0, role = 'QUARRY', patrolZone = null) {
  const ship = createShipEntity(classKey);
  ship.mesh.position.set(x, 0, z);
  ship.heading = headingRad;
  ship.turnRate = turnRate;
  ship.role = role; // 'QUARRY' (Mission Target) | 'ESCORT' (ASW Screen)
  ship.isTarget = role === 'QUARRY';
  ship.countedDestroyed = false;
  ship.homeCenter = patrolZone
    ? new THREE.Vector2(patrolZone.x, patrolZone.z)
    : new THREE.Vector2(0, 0);
  ship.patrolRadius = patrolZone ? patrolZone.radius : 2050;
  ship.patrolOrbitSign = turnRate >= 0 ? 1 : -1;
  ship.enteredLocalRadar = Math.hypot(x, z) <= RADAR_MAX_RANGE;

  if (classKey === 'DESTROYER') {
    initDestroyerAI(ship);
  }
  scene.add(ship.mesh);

  // Create persistent DOM marker elements via safe textContent nodes
  const el = document.createElement('div');
  el.className = 'ship-marker';

  const classSpan = document.createElement('span');
  classSpan.className = 'm-class';
  const roleTag = ship.isTarget ? '' : ' [ESCORT]';
  classSpan.textContent = `${ship.spec.className.toUpperCase()}${roleTag}`;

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

function getSelectedQuarryPool() {
  if (scenarioConfig.selectedShips.length > 0) {
    return scenarioConfig.selectedShips;
  }
  return Object.keys(SHIP_CLASSES);
}

function buildTargetClassQueue(pool, count) {
  const queue = [];
  while (queue.length < count) {
    const batch = [...pool];
    for (let i = batch.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [batch[i], batch[j]] = [batch[j], batch[i]];
    }
    queue.push(...batch);
  }
  return queue.slice(0, count);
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
  subTrail.length = 0;
  lockedShip = null;
  leadEl.style.display = 'none';
}

function spawnInitialFleet() {
  const pool = getSelectedQuarryPool();
  const onlyDestroyersSelected = pool.length === 1 && pool[0] === 'DESTROYER';
  const diffProfile = getDifficultyProfile(scenarioConfig.difficulty);
  const diffNorm = scenarioConfig.difficulty / 100;

  scenarioState.totalTargets = diffProfile.totalTargets;
  scenarioState.targetsDestroyed = 0;
  scenarioState.boxHalfSize = diffProfile.boxHalfSize;
  scenarioState.isEasyMode = diffProfile.isEasyMode;
  scenarioState.victoryPending = false;
  scenarioState.victoryTimer = 0;
  scenarioState.distantFlashActive = false;
  scenarioState.distantBearingRad = 0;
  scenarioState.distantDistM = 0;
  scenarioState.boundaryWarnCooldown = 0;

  const targetQueue = buildTargetClassQueue(pool, diffProfile.totalTargets);
  let qIdx = 0;

  // 1. Immediate-vicinity target vessels (inside the 2.8 km local radar sector)
  const localZonePrimary = { x: 0, z: 0, radius: 1950 };
  const localZoneFlank = { x: 0, z: 0, radius: 2120 };

  addShip(
    targetQueue[qIdx++],
    55 + (Math.random() - 0.5) * 85,
    670 + Math.random() * 110,
    -Math.PI * 0.44,
    -0.0022,
    'QUARRY',
    localZonePrimary
  );

  const flankSide = Math.random() < 0.5 ? 1 : -1;
  if (qIdx < diffProfile.immediateTargets) {
    const flankAngle1 = flankSide * (0.95 + Math.random() * 0.72);
    const flankDist1 = 1520 + Math.random() * 360;
    addShip(
      targetQueue[qIdx++],
      Math.sin(flankAngle1) * flankDist1,
      Math.cos(flankAngle1) * flankDist1,
      flankAngle1 + Math.PI * 0.58,
      0.0022 * flankSide,
      'QUARRY',
      localZoneFlank
    );
  }

  if (qIdx < diffProfile.immediateTargets) {
    const flankAngle2 = -flankSide * (0.92 + Math.random() * 0.8);
    const flankDist2 = 1640 + Math.random() * 380;
    addShip(
      targetQueue[qIdx++],
      Math.sin(flankAngle2) * flankDist2,
      Math.cos(flankAngle2) * flankDist2,
      flankAngle2 - Math.PI * 0.55,
      -0.0022 * flankSide,
      'QUARRY',
      localZoneFlank
    );
  }

  // 2. Outer patrol sectors on harder difficulty modes (beyond immediate 2.8 km radar scope)
  const outerSectorCenters = [];
  const baseOuterBearing = Math.random() * Math.PI * 2;
  const maxCenterCoord = diffProfile.boxHalfSize - 1350;

  for (let s = 0; s < diffProfile.outerSectors; s++) {
    const sectorBearing =
      baseOuterBearing +
      (s / Math.max(1, diffProfile.outerSectors)) * Math.PI * 2 +
      (Math.random() - 0.5) * 0.42;
    const sectorDist = 4350 + s * 620 + Math.random() * 420;
    const cx = THREE.MathUtils.clamp(
      Math.sin(sectorBearing) * sectorDist,
      -maxCenterCoord,
      maxCenterCoord
    );
    const cz = THREE.MathUtils.clamp(
      Math.cos(sectorBearing) * sectorDist,
      -maxCenterCoord,
      maxCenterCoord
    );
    const outerZone = { x: cx, z: cz, radius: 1050 };
    outerSectorCenters.push(outerZone);

    const convoyHeading = sectorBearing + Math.PI * 0.5 * (s % 2 === 0 ? 1 : -1);
    const perpX = Math.cos(convoyHeading);
    const perpZ = -Math.sin(convoyHeading);

    for (let k = 0; k < diffProfile.targetsPerOuterSector && qIdx < targetQueue.length; k++) {
      const lateralOffset = (k - (diffProfile.targetsPerOuterSector - 1) * 0.5) * 680;
      const alongOffset = (Math.random() - 0.5) * 260;
      const sx = cx + perpX * lateralOffset + Math.sin(convoyHeading) * alongOffset;
      const sz = cz + perpZ * lateralOffset + Math.cos(convoyHeading) * alongOffset;

      addShip(
        targetQueue[qIdx++],
        sx,
        sz,
        convoyHeading + (Math.random() - 0.5) * 0.25,
        (k % 2 === 0 ? 1 : -1) * 0.002,
        'QUARRY',
        outerZone
      );
    }
  }

  // 3. Finite ASW Escort Destroyers distributed across immediate & outer patrol boxes
  if (!onlyDestroyersSelected) {
    const totalEscorts = diffProfile.escortCount;
    for (let i = 0; i < totalEscorts; i++) {
      if (i === 0 || outerSectorCenters.length === 0) {
        // Immediate sector escort screen
        const sectorAngle =
          (i === 0 ? -flankSide * 0.68 : flankSide * 1.25) + (Math.random() - 0.5) * 0.3;
        const baseDist = THREE.MathUtils.lerp(1680, 1120, diffNorm) + i * 240;
        const dx = Math.sin(sectorAngle) * baseDist;
        const dz = Math.cos(sectorAngle) * baseDist;
        const patrolHdg = sectorAngle + Math.PI + (i % 2 === 0 ? 0.42 : -0.42);
        addShip('DESTROYER', dx, dz, patrolHdg, 0, 'ESCORT', { x: 0, z: 0, radius: 2150 });
      } else {
        // Outer sector convoy escort screen
        const assignedZone = outerSectorCenters[(i - 1) % outerSectorCenters.length];
        const guardAngle = Math.atan2(-assignedZone.x, -assignedZone.z) + (Math.random() - 0.5) * 0.7;
        const guardDist = 540 + Math.random() * 220;
        const dx = assignedZone.x + Math.sin(guardAngle) * guardDist;
        const dz = assignedZone.z + Math.cos(guardAngle) * guardDist;
        addShip(
          'DESTROYER',
          dx,
          dz,
          guardAngle + Math.PI * 0.5,
          0,
          'ESCORT',
          { x: assignedZone.x, z: assignedZone.z, radius: 1220 }
        );
      }
    }
  }
}

function updateShipPatrolBox(ship, dt) {
  if (ship.sunk || ship.sinking || ship.aiControlled || !ship.homeCenter) return;
  const ox = ship.mesh.position.x - ship.homeCenter.x;
  const oz = ship.mesh.position.z - ship.homeCenter.z;
  const distFromHome = Math.hypot(ox, oz);

  if (distFromHome > ship.patrolRadius * 0.78) {
    const toCenterBearing = Math.atan2(-ox, -oz) + ship.patrolOrbitSign * 0.42;
    const angleDiff = normalizeAngleRad(toCenterBearing - ship.heading);
    const maxBoxTurnRate = 0.15;
    ship.heading += THREE.MathUtils.clamp(angleDiff, -maxBoxTurnRate * dt, maxBoxTurnRate * dt);
  }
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
const victoryOverlayEl = document.getElementById('victory-overlay');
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
const diffAreaEl = document.getElementById('diff-area-val');
const diffTargetsEl = document.getElementById('diff-targets-val');
const diffDensityEl = document.getElementById('diff-density-val');
const diffDeadlinessEl = document.getElementById('diff-deadliness-val');
const scenarioBriefingBoxEl = document.getElementById('scenario-briefing-box');
const scenarioModePillEl = document.getElementById('scenario-mode-pill');
const scenarioDescTextEl = document.getElementById('scenario-desc-text');
const scenarioWinTextEl = document.getElementById('scenario-win-text');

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
  victoryOverlayEl.classList.add('hidden');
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
      sound.updateSubMovement(Math.hypot(sub.velX, sub.velZ) / sub.maxForwardSpeed);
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
  radarSizeIdx = 0;
  applyRadarGadgetSize();
  sub.damageFlash = 0;
  document.getElementById('damage-flash').style.opacity = '0';

  camera.fov = BASE_FOV;
  camera.updateProjectionMatrix();
  document.getElementById('periscope-optics').style.display = 'block';

  quitConfirmOverlayEl.classList.add('hidden');
  gameoverOverlayEl.classList.add('hidden');
  victoryOverlayEl.classList.add('hidden');
  scenarioScreenEl.classList.add('hidden');
  document.getElementById('pause-overlay').classList.add('hidden');
  hudEl.classList.add('hidden');
  worldMarkersEl.classList.add('hidden');

  gamePhase = 'TITLE';
  titleUnlockTime = performance.now() + 350;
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

function formatSelectedTargetSummary() {
  const ids =
    scenarioConfig.selectedShips.length > 0
      ? scenarioConfig.selectedShips
      : getShipsForCategory(scenarioConfig.category).map((s) => s.id);
  const names = ids.map((id) => SHIP_CLASSES[id]?.className).filter(Boolean);
  if (names.length === 0) return 'selected surface vessels';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
  return `${names.length} selected vessel classes (${names.slice(0, 2).join(', ')}, and more)`;
}

function updateDifficultyUI() {
  const val = Number(diffSliderEl.value);
  scenarioConfig.difficulty = val;
  const prof = getDifficultyProfile(val);

  diffAreaEl.textContent = prof.areaLabel;
  diffTargetsEl.textContent = prof.targetsLabel;
  diffDensityEl.textContent = prof.densityLabel;
  diffDeadlinessEl.textContent = prof.deadlinessLabel;
  diffMsgEl.textContent = prof.message;
  diffMsgBoxEl.className = `difficulty-effect-box ${prof.boxClass}`.trim();

  // Populate live Scenario Description & Winning Conditions
  const targetSummary = formatSelectedTargetSummary();
  const onlyDestroyers =
    scenarioConfig.selectedShips.length === 1 && scenarioConfig.selectedShips[0] === 'DESTROYER';
  const boxKm = ((prof.boxHalfSize * 2) / 1000).toFixed(0);

  scenarioModePillEl.textContent = prof.tierLabel;
  scenarioBriefingBoxEl.classList.toggle('exploration-mode', !prof.isEasyMode);

  if (prof.isEasyMode) {
    const escortClause = onlyDestroyers
      ? 'operating inside your local patrol box'
      : `screened by ${prof.escortCount} patrol destroyer`;
    scenarioDescTextEl.textContent =
      `Boxed ${scenarioConfig.category} patrol (${boxKm}×${boxKm} km). ` +
      `All ${prof.totalTargets} target ships (${targetSummary}) are concentrated in your immediate vicinity, ${escortClause}.`;
    scenarioWinTextEl.textContent =
      `Destroy all ${prof.totalTargets} target ships in the immediate vicinity to win. ` +
      `Every target vessel starts within your local 2.8 km radar area — no outer-sector exploration is required.`;
  } else {
    const distantCount = prof.totalTargets - prof.immediateTargets;
    const sectorWord = prof.outerSectors === 1 ? 'sector' : 'sectors';
    const escortClause = onlyDestroyers
      ? 'hunting across the theater'
      : `defended by ${prof.escortCount} escort destroyers`;
    scenarioDescTextEl.textContent =
      `Boxed ${scenarioConfig.category} theater patrol (${boxKm}×${boxKm} km). ` +
      `${prof.immediateTargets} target ships (${targetSummary}) operate in your immediate vicinity, while ${distantCount} more are stationed outside the immediate area across ${prof.outerSectors} outer ${sectorWord}, ${escortClause}.`;
    scenarioWinTextEl.textContent =
      `Explore the patrol box to find and destroy all ${prof.totalTargets} target ships. ` +
      `Target ships are NOT all in the immediate vicinity — once all enemies in the immediate area are destroyed, your radar will flash red in the direction more ships can be found.`;
  }
}

titleScreenEl.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.init();
  if (gamePhase === 'TITLE' && performance.now() >= titleUnlockTime) {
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

victoryOverlayEl.addEventListener('mousedown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  sound.init();
  if (gamePhase === 'VICTORY' && performance.now() >= victoryUnlockTime) {
    quitToTitleScreen();
  }
});

victoryOverlayEl.addEventListener('contextmenu', (e) => {
  if (gamePhase === 'VICTORY') {
    e.preventDefault();
  }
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
  sub.velX = 0;
  sub.velZ = 0;
  sub.heading = 0;
  sub.periscopeOffset = 0;
  sub.pitch = 0.01;
  sub.depthFt = PERISCOPE_DEPTH_FT;
  sub.targetDepthFt = PERISCOPE_DEPTH_FT;
  sub.isSubmergedView = false;
  sub.throttleSpeed = 0;
  sub.stopDetentTimer = 0;
  sub.forwardSpeed = 0;
  sub.strafeSpeed = 0;
  sub.rudderAngle = 0;
  sub.turnVelocity = 0;
  sub.zoomIdx = 0;
  camera.fov = BASE_FOV;
  camera.updateProjectionMatrix();
  document.getElementById('hud-zoom').textContent = ZOOM_LEVELS[0].label;
  radarSizeIdx = 0;
  applyRadarGadgetSize();
  subTrail.length = 0;
  subTrail.push({ x: sub.pos.x, z: sub.pos.z });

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

  titleScreenEl.classList.add('hidden');
  scenarioScreenEl.classList.add('hidden');
  gameoverOverlayEl.classList.add('hidden');
  victoryOverlayEl.classList.add('hidden');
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
  addCombatLog(`PATROL COMMENCED — ${scenarioConfig.category.toUpperCase()} BOX (${shipNames})`);
  if (prof.isEasyMode) {
    addCombatLog(`MISSION: DESTROY ALL ${prof.totalTargets} TARGET SHIPS IN IMMEDIATE VICINITY.`);
  } else {
    addCombatLog(
      `MISSION: DESTROY ALL ${prof.totalTargets} TARGET SHIPS — FOLLOW RED RADAR FLASH AFTER CLEARING LOCAL AREA.`
    );
  }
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
  if (gamePhase !== 'PLAYING' || scenarioState.victoryPending) return;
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

function recordShipDestroyed(ship) {
  if (ship.countedDestroyed) return;
  ship.countedDestroyed = true;
  sub.shipsSunk += 1;
  sub.tonnageSunk += ship.spec.tonnage;

  if (ship.isTarget) {
    scenarioState.targetsDestroyed = Math.min(
      scenarioState.totalTargets,
      scenarioState.targetsDestroyed + 1
    );

    if (
      scenarioState.targetsDestroyed >= scenarioState.totalTargets &&
      !scenarioState.victoryPending &&
      gamePhase === 'PLAYING'
    ) {
      scenarioState.victoryPending = true;
      scenarioState.victoryTimer = ship.spec.id === 'TANKER' ? 3.4 : 2.6;
      scenarioState.distantFlashActive = false;
      addCombatLog('ALL TARGET SHIPS DESTROYED — PATROL VICTORY!', 'hit');
    }
  }
}

function triggerVictory() {
  gamePhase = 'VICTORY';
  victoryUnlockTime = performance.now() + 450;
  scenarioState.victoryPending = false;
  scenarioState.distantFlashActive = false;
  keys.clear();
  sound.updateSubMovement(0);
  sound.playVictoryFanfare();

  const areaNote = scenarioState.isEasyMode
    ? 'in the immediate vicinity'
    : 'across the patrol sector box';
  document.getElementById('victory-summary').textContent =
    `All ${scenarioState.totalTargets} target ships destroyed ${areaNote} (${scenarioConfig.category} scenario).`;
  document.getElementById('vic-targets-sunk').textContent =
    `${scenarioState.targetsDestroyed} / ${scenarioState.totalTargets}`;
  document.getElementById('vic-ships-sunk').textContent = String(sub.shipsSunk);
  document.getElementById('vic-tonnage-sunk').textContent = `${sub.tonnageSunk.toLocaleString()} t`;
  document.getElementById('vic-hull-left').textContent = `${sub.hull}%`;
  victoryOverlayEl.classList.remove('hidden');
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
      // Submerged at 200 ft: detection depends on noise (hull speed through water), proximity & difficulty
      const speedNoise = Math.min(1, Math.hypot(sub.velX, sub.velZ) / sub.maxForwardSpeed);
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
    // PATROL: screen assigned home sector box (immediate sector or outer convoy sector)
    ship.aiSpeedMult = 0.92;
    maxTurnRate = 0.16;
    const homeX = ship.homeCenter ? ship.homeCenter.x : 0;
    const homeZ = ship.homeCenter ? ship.homeCenter.z : 0;
    const homeRad = ship.patrolRadius || 2100;
    const distFromHome = Math.hypot(ship.mesh.position.x - homeX, ship.mesh.position.z - homeZ);

    ship.patrolTurnTimer -= dt;
    if (ship.patrolTurnTimer <= 0 || distFromHome > homeRad) {
      ship.patrolTurnTimer = distFromHome > homeRad ? 3.5 : 7 + Math.random() * 6;
      if (distFromHome > homeRad * 0.88) {
        const toHome = Math.atan2(homeX - ship.mesh.position.x, homeZ - ship.mesh.position.z);
        ship.desiredHeading = toHome + (Math.random() - 0.5) * 0.65;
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
      recordShipDestroyed(ship);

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

function drawSubTrail(ctx, cx, cy, radius, maxRange, detailed, uiScale) {
  if (subTrail.length === 0) return;

  const pts = [{ x: cx, y: cy, wx: sub.pos.x, wz: sub.pos.z, d: 0 }];
  let totalDist = 0;

  for (let i = subTrail.length - 1; i >= 0; i--) {
    const tp = subTrail[i];
    const prev = pts[pts.length - 1];
    const segM = Math.hypot(tp.x - prev.wx, tp.z - prev.wz);
    if (segM < 0.4) continue;

    totalDist += segM;
    const dx = tp.x - sub.pos.x;
    const dz = tp.z - sub.pos.z;
    const px = cx + (-dx / maxRange) * radius;
    const py = cy - (dz / maxRange) * radius;
    pts.push({ x: px, y: py, wx: tp.x, wz: tp.z, d: totalDist });
  }

  if (pts.length < 2 || totalDist < 3.0) return;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
  ctx.clip();

  const segCount = pts.length - 1;
  const bandCount = Math.min(22, segCount);
  const headWidth = detailed ? 2.8 : 1.85 * uiScale;
  const tailWidth = detailed ? 1.0 : 0.75 * uiScale;

  for (let b = 0; b < bandCount; b++) {
    const idxStart = Math.floor((b * segCount) / bandCount);
    const idxEnd = Math.floor(((b + 1) * segCount) / bandCount);
    if (idxEnd <= idxStart) continue;

    const dMid = 0.5 * (pts[idxStart].d + pts[idxEnd].d);
    const distFrac = THREE.MathUtils.clamp(dMid / SUB_TRAIL_MAX_DIST_M, 0, 1);
    const fade = Math.pow(1 - distFrac, 1.25);
    const tipTaper = THREE.MathUtils.clamp((totalDist - dMid) / 45, 0.14, 1);
    const alpha = 0.86 * fade * tipTaper;
    if (alpha <= 0.015) continue;

    ctx.strokeStyle = `rgba(110, 255, 200, ${alpha.toFixed(3)})`;
    ctx.lineWidth = THREE.MathUtils.lerp(headWidth, tailWidth, distFrac);
    ctx.lineJoin = 'round';
    ctx.lineCap = b === 0 || b === bandCount - 1 ? 'round' : 'butt';

    ctx.beginPath();
    ctx.moveTo(pts[idxStart].x, pts[idxStart].y);
    for (let k = idxStart + 1; k <= idxEnd; k++) {
      ctx.lineTo(pts[k].x, pts[k].y);
    }
    ctx.stroke();
  }

  ctx.restore();
}

function drawRadarPlot(ctx, canvasEl, time, detailed = false, logicalSize = 0) {
  const w = logicalSize || canvasEl.width;
  const h = logicalSize || canvasEl.height;
  const scaleX = canvasEl.width / w;
  const scaleY = canvasEl.height / h;

  ctx.save();
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

  const zoomFactor = detailed ? 1.0 : Math.max(1.0, w / 180);
  const uiScale = detailed ? 1.0 : 1 + (zoomFactor - 1) * 0.36;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const margin = detailed ? 38 : Math.round(10 * Math.pow(zoomFactor, 0.55));
  const radius = cx - margin;
  const maxRange = RADAR_MAX_RANGE; // 2.8 km immediate vicinity North-Up hydrophone plot

  ctx.clearRect(0, 0, w, h);

  // Draw Scenario Patrol Box boundary if any box edge is within radar range
  {
    const boxHalf = scenarioState.boxHalfSize;
    // World +X is West (left on radar), -X is East (right on radar), +Z is North (top)
    const boxLeft = cx + (-(boxHalf - sub.pos.x) / maxRange) * radius;
    const boxRight = cx + (-(-boxHalf - sub.pos.x) / maxRange) * radius;
    const boxTop = cy - ((boxHalf - sub.pos.z) / maxRange) * radius;
    const boxBottom = cy - ((-boxHalf - sub.pos.z) / maxRange) * radius;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = detailed ? 'rgba(255, 209, 102, 0.44)' : 'rgba(255, 209, 102, 0.36)';
    ctx.lineWidth = detailed ? 1.6 : 1.1 * uiScale;
    ctx.setLineDash(detailed ? [7, 5] : [4 * uiScale, 4 * uiScale]);
    ctx.strokeRect(boxLeft, boxTop, boxRight - boxLeft, boxBottom - boxTop);
    ctx.restore();
  }

  // Flashing red directional radar indicator when immediate area is cleared and distant targets remain
  if (scenarioState.distantFlashActive) {
    const flashWave = 0.5 + 0.5 * Math.sin(time * 7.6);
    const flashAlpha = 0.14 + 0.86 * Math.pow(flashWave, 1.3);
    const ang = scenarioState.distantCanvasAngle;
    const halfArc = 0.42; // ~24° directional sector

    ctx.save();
    // Radial red sector glow toward distant contacts
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.34, cx, cy, radius);
    grad.addColorStop(0, 'rgba(255, 36, 30, 0)');
    grad.addColorStop(0.62, `rgba(255, 42, 36, ${(0.2 * flashAlpha).toFixed(3)})`);
    grad.addColorStop(1, `rgba(255, 48, 40, ${(0.56 * flashAlpha).toFixed(3)})`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, ang - halfArc, ang + halfArc);
    ctx.closePath();
    ctx.fill();

    // Thick pulsing red rim arc along radar perimeter
    ctx.strokeStyle = `rgba(255, 58, 48, ${flashAlpha.toFixed(3)})`;
    ctx.lineWidth = detailed ? 6.5 : 4.2 * uiScale;
    ctx.beginPath();
    ctx.arc(cx, cy, radius - (detailed ? 3.5 : 2.2 * uiScale), ang - halfArc, ang + halfArc);
    ctx.stroke();

    // Outward-pointing red directional beacon chevron
    const tipR = radius - (detailed ? 7 : 4 * uiScale);
    const baseR = tipR - (detailed ? 13 : 7.5 * uiScale);
    const wingSpan = detailed ? 8.5 : 5 * uiScale;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const perpX = -sinA;
    const perpY = cosA;

    ctx.fillStyle = `rgba(255, 95, 86, ${Math.min(1, flashAlpha + 0.12).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(cx + cosA * tipR, cy + sinA * tipR);
    ctx.lineTo(cx + cosA * baseR + perpX * wingSpan, cy + sinA * baseR + perpY * wingSpan);
    ctx.lineTo(cx + cosA * baseR - perpX * wingSpan, cy + sinA * baseR - perpY * wingSpan);
    ctx.closePath();
    ctx.fill();

    if (detailed || zoomFactor >= 1.9) {
      const brgStr = formatDeg(radToCompass(scenarioState.distantBearingRad));
      const distKm = (scenarioState.distantDistM / 1000).toFixed(1);
      const labelR = radius * 0.72;
      const lx = cx + cosA * labelR;
      const ly = cy + sinA * labelR;
      ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(255, 130, 122, ${Math.max(0.45, flashAlpha).toFixed(3)})`;
      ctx.fillText(`MORE TARGETS BRG ${brgStr}`, lx, ly - 7);
      ctx.font = '10px Consolas, monospace';
      ctx.fillText(`(${distKm} KM — EXPLORE)`, lx, ly + 7);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
  }

  // Range rings (4 rings on detailed large plot, 3 on mini plot)
  const ringFracs = detailed ? [0.25, 0.5, 0.75, 1.0] : [0.33, 0.66, 1.0];
  ctx.strokeStyle = detailed ? 'rgba(85, 235, 162, 0.26)' : 'rgba(85, 235, 162, 0.22)';
  ctx.lineWidth = 1;
  for (const rFrac of ringFracs) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * rFrac, 0, Math.PI * 2);
    ctx.stroke();

    if (detailed || (zoomFactor >= 1.45 && rFrac < 1.0)) {
      const kmVal = ((maxRange * rFrac) / 1000).toFixed(1);
      const lx = cx + Math.cos(-Math.PI * 0.25) * (radius * rFrac) + 4;
      const ly = cy + Math.sin(-Math.PI * 0.25) * (radius * rFrac) - 4;
      ctx.fillStyle = 'rgba(120, 225, 175, 0.62)';
      ctx.font = `${detailed ? 10 : Math.round(9 * uiScale)}px Consolas, monospace`;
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
    const fontSize = Math.round(9 * uiScale);
    ctx.fillStyle = '#62b88e';
    ctx.font = `bold ${fontSize}px Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, Math.round(10 * uiScale));
    if (zoomFactor >= 1.45) {
      ctx.fillText('S', cx, h - Math.round(4 * uiScale));
      ctx.fillText('E', w - Math.round(7 * uiScale), cy + Math.round(3 * uiScale));
      ctx.fillText('W', Math.round(7 * uiScale), cy + Math.round(3 * uiScale));
    }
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
  ctx.lineWidth = detailed ? 1.5 : 1 * uiScale;
  ctx.setLineDash(detailed ? [6, 6] : [3 * uiScale, 4 * uiScale]);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(subBowClock) * lineLen, cy + Math.sin(subBowClock) * lineLen);
  ctx.stroke();
  ctx.restore();

  // Rotating hydrophone sweep wedge & leading line
  const sweepAngle = (time * 1.4) % (Math.PI * 2);
  if (detailed || zoomFactor >= 1.45) {
    ctx.fillStyle = 'rgba(90, 255, 175, 0.08)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, sweepAngle - 0.36, sweepAngle);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(110, 255, 185, 0.48)';
  ctx.lineWidth = detailed ? 1.6 : 1 * uiScale;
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

      if (detailed || zoomFactor >= 1.9) {
        const wakeLen = detailed ? 18 : 13 * uiScale;
        const wakeX = px - (-torp.dirX) * wakeLen;
        const wakeY = py - (-torp.dirZ) * wakeLen;
        ctx.strokeStyle = 'rgba(190, 245, 255, 0.65)';
        ctx.lineWidth = detailed ? 2 : 1.5 * uiScale;
        ctx.beginPath();
        ctx.moveTo(wakeX, wakeY);
        ctx.lineTo(px, py);
        ctx.stroke();

        if (detailed) {
          ctx.fillStyle = '#d6f8ff';
          ctx.font = 'bold 10px Consolas, monospace';
          ctx.textAlign = 'left';
          ctx.fillText('TORP', px + 6, py + 3);
        }
      }

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, detailed ? 3.5 : 2.2 * uiScale, 0, Math.PI * 2);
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
      ctx.lineWidth = detailed ? 1.8 : 1.1 * uiScale;
      ctx.beginPath();
      ctx.arc(px, py, rPx, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Plot ships within immediate 2.8 km radar range at true compass positions
  for (const ship of ships) {
    if (ship.sunk) continue;
    const dx = ship.mesh.position.x - sub.pos.x;
    const dz = ship.mesh.position.z - sub.pos.z;
    const trueDist = Math.hypot(dx, dz);
    if (trueDist > maxRange) continue;

    const eastFrac = -dx / maxRange;
    const northFrac = dz / maxRange;

    const px = cx + eastFrac * radius;
    const py = cy - northFrac * radius;
    const scaleMult = detailed ? 2.1 : uiScale;
    const blipSize = Math.max(3, ship.spec.length / 42) * scaleMult;
    const blipHalfW = detailed ? 3.5 : 2 * uiScale;
    const isHuntingDD = ship.spec.id === 'DESTROYER' && !ship.sinking && ship.aiState && ship.aiState !== 'PATROL';

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-ship.heading);

    // Course velocity leader line on large or zoomed plot
    if ((detailed || zoomFactor >= 1.45) && !ship.sinking && ship.currentSpeedMs > 0.5) {
      ctx.strokeStyle = isHuntingDD
        ? 'rgba(255, 92, 77, 0.8)'
        : ship === lockedShip
        ? 'rgba(255, 209, 102, 0.7)'
        : 'rgba(109, 255, 184, 0.55)';
      ctx.lineWidth = detailed ? 1.4 : 1.15 * uiScale;
      ctx.beginPath();
      ctx.moveTo(0, -blipSize);
      ctx.lineTo(0, -blipSize - (detailed ? 18 : 11 * uiScale));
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
      const pad = detailed ? 4 : 3.5 * uiScale;
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = detailed ? 1.5 : 1 * uiScale;
      ctx.strokeRect(-blipHalfW - pad, -blipSize - pad, (blipHalfW + pad) * 2, (blipSize + pad) * 2);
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
      const roleBadge = ship.isTarget ? ' [TARGET]' : ' [ESCORT]';
      const stateBadge = ship.sinking
        ? ' [SINKING]'
        : isHuntingDD
        ? ` [${ship.aiState === 'PURSUE' ? 'PURSUING' : 'SEARCHING'}]`
        : roleBadge;
      const titleTag = `${ship.spec.className.toUpperCase()}${stateBadge}`;
      ctx.fillText(titleTag, labelX, py - 3);

      ctx.font = '10px Consolas, monospace';
      ctx.fillStyle = isHuntingDD ? '#ffb4ab' : '#7bd9ab';
      ctx.fillText(`BRG ${brgDeg} • ${Math.round(trueDist)}m • ${spdKts}kt`, labelX, py + 10);
    }
  }

  // Plotted submarine path trail following behind the center caret (~1 to 2 inches, then falling off)
  drawSubTrail(ctx, cx, cy, radius, maxRange, detailed, uiScale);

  // True course-over-ground velocity vector (shows leeway/drift divergence from bow heading in turns)
  const subWaterSpeed = Math.hypot(sub.velX, sub.velZ);
  if (subWaterSpeed > 0.8) {
    const cogClock = Math.atan2(-sub.velZ, -sub.velX);
    const speedFrac = Math.min(1, subWaterSpeed / sub.maxForwardSpeed);
    const vecLen = (detailed ? 20 : 10 * uiScale) + speedFrac * (detailed ? 36 : 16 * uiScale);
    ctx.save();
    ctx.strokeStyle = detailed ? 'rgba(110, 240, 255, 0.72)' : 'rgba(110, 240, 255, 0.58)';
    ctx.lineWidth = detailed ? 2.0 : 1.3 * uiScale;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(cogClock) * vecLen, cy + Math.sin(cogClock) * vecLen);
    ctx.stroke();
    ctx.restore();
  }

  // Player submarine icon at center — rotates live as A and D turn the submarine!
  const subScale = detailed ? 1.65 : uiScale;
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

  ctx.restore();
}

function drawRadarScope(time) {
  if (sub.isSubmergedView) {
    drawRadarPlot(largeRadarCtx, largeRadarCanvas, time, true);
  } else {
    drawRadarPlot(radarCtx, radarCanvas, time, false, currentMiniRadarCssSize);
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

  // Scenario target objective tracker
  document.getElementById('hud-targets-progress').textContent =
    `${scenarioState.targetsDestroyed} / ${scenarioState.totalTargets}`;
  const objPct =
    scenarioState.totalTargets > 0
      ? Math.min(100, (scenarioState.targetsDestroyed / scenarioState.totalTargets) * 100)
      : 0;
  document.getElementById('hud-targets-bar').style.width = `${objPct}%`;

  const activeShips = ships.filter((s) => !s.sunk);
  const localContacts = activeShips.filter(
    (s) => sub.pos.distanceTo(s.mesh.position) <= RADAR_MAX_RANGE
  );
  document.getElementById('hud-contacts-count').textContent = String(localContacts.length);

  // Sync radar panel & footer status for distant red directional bearing guidance
  const miniRadarPanelEl = document.getElementById('mini-radar-panel');
  const radarFooterEl = document.getElementById('radar-footer');
  const submergedRadarStatusEl = document.getElementById('submerged-radar-status');
  miniRadarPanelEl.classList.toggle('distant-alert', scenarioState.distantFlashActive);
  radarFooterEl.classList.toggle('distant-alert', scenarioState.distantFlashActive);
  if (submergedRadarStatusEl) {
    submergedRadarStatusEl.classList.toggle('distant-alert', scenarioState.distantFlashActive);
  }
  if (scenarioState.distantFlashActive) {
    const alertBrg = formatDeg(radToCompass(scenarioState.distantBearingRad));
    const alertKm = (scenarioState.distantDistM / 1000).toFixed(1);
    radarFooterEl.textContent =
      radarSizeIdx > 0
        ? `MORE SHIPS: BRG ${alertBrg} (${alertKm} KM) • PLOT ${RADAR_SIZE_LEVELS[radarSizeIdx].label}`
        : `MORE SHIPS: BRG ${alertBrg}`;
    if (submergedRadarStatusEl) {
      submergedRadarStatusEl.textContent =
        `AREA CLEAR — MORE TARGETS BEARING ${alertBrg} (${alertKm} KM)`;
    }
  } else {
    radarFooterEl.textContent =
      radarSizeIdx > 0
        ? `RANGE SCALE: 2.8 KM • PLOT ${RADAR_SIZE_LEVELS[radarSizeIdx].label}`
        : 'RANGE SCALE: 2.8 KM';
    if (submergedRadarStatusEl) {
      submergedRadarStatusEl.textContent = 'RANGE SCALE: 2.8 KM (NORTH-UP)';
    }
  }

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
    // Track local hydrophone contact (within 2.8 km) closest to submarine's bow heading line
    const subFwdX = Math.sin(sub.heading);
    const subFwdZ = Math.cos(sub.heading);
    let bestAngleDiff = Infinity;
    for (const ship of ships) {
      if (ship.sunk) continue;
      const dx = ship.mesh.position.x - sub.pos.x;
      const dz = ship.mesh.position.z - sub.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > RADAR_MAX_RANGE) continue;
      const len = dist || 1;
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
      const maxOpticalLockRange = RADAR_MAX_RANGE + (zoomMult - 1) * 320;

      if (onScreen && dist <= maxOpticalLockRange) {
        // Weight center screen proximity so aiming near a ship locks onto it smoothly
        const ndcDist = Math.hypot(projVec.x, projVec.y * 0.65);
        if (ndcDist < 0.45 && ndcDist < bestCenterDist) {
          bestCenterDist = ndcDist;
          bestTarget = ship;
        }

        if (withinTagRange || ndcDist < 0.22) {
          const sx = THREE.MathUtils.clamp((projVec.x * 0.5 + 0.5) * w, 95, w - 95);
          const sy = THREE.MathUtils.clamp((-projVec.y * 0.5 + 0.5) * h, 105, h - 140);

          const roleTag = ship.isTarget ? '' : ' [ESCORT]';
          const statusTag = ship.sinking ? ' [SINKING]' : roleTag;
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
    document.getElementById('target-category').textContent = lockedShip.isTarget
      ? `TARGET • ${lockedShip.spec.category}`
      : 'ASW ESCORT';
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

  // 1. Rudder Actuator Deflection (hydraulic helm travel time)
  const rudderRate = turnInput !== 0 ? SUB_HANDLING.rudderSlewRate : SUB_HANDLING.rudderCenterRate;
  const rudderStep = rudderRate * dt;
  if (Math.abs(turnInput - sub.rudderAngle) <= rudderStep) {
    sub.rudderAngle = turnInput;
  } else {
    sub.rudderAngle += Math.sign(turnInput - sub.rudderAngle) * rudderStep;
  }

  // 2. Speed-Dependent Turning & Angular Inertia
  // Water flow over the stern rudder comes from longitudinal hull velocity plus a small ahead screw slipstream.
  const aheadSlip =
    sub.throttleSpeed > 0
      ? Math.max(0, sub.throttleSpeed - Math.max(0, sub.forwardSpeed)) * SUB_HANDLING.aheadPropWash
      : 0;
  const rawFlow = sub.forwardSpeed + aheadSlip;
  const rudderFlow = rawFlow >= 0 ? rawFlow : rawFlow * SUB_HANDLING.reverseRudderEff;
  const absFlow = Math.abs(rudderFlow);

  // Rudder lift builds quadratically through steerageway, then widens turning radius at higher speeds:
  // R(u) = |u| / |omega| grows from ~40m at tactical maneuvering speed to ~70m+ at flank speed.
  const radiusAtFlow = Math.hypot(
    SUB_HANDLING.minTurnRadius,
    absFlow / SUB_HANDLING.maxTurnRate
  );
  const flowDenominator =
    SUB_HANDLING.steeragewaySpeed * SUB_HANDLING.minTurnRadius + absFlow * radiusAtFlow;
  const targetTurnRate =
    flowDenominator > 0
      ? sub.rudderAngle * ((rudderFlow * absFlow) / flowDenominator)
      : 0;

  // Hull angular inertia resists instant rotation; yaw authority scales with water flow over stern planes
  const flowRatio = Math.min(1, absFlow / sub.maxForwardSpeed);
  const yawInertiaRate =
    SUB_HANDLING.baseYawInertiaRate + SUB_HANDLING.flowYawInertiaRate * flowRatio;
  sub.turnVelocity += (targetTurnRate - sub.turnVelocity) * (1 - Math.exp(-yawInertiaRate * dt));
  if (Math.abs(targetTurnRate) < 0.0005 && Math.abs(sub.turnVelocity) < 0.0008) {
    sub.turnVelocity = 0;
  }

  sub.heading += sub.turnVelocity * dt;

  // 3. Leeway, Drift & Longitudinal Hull Dynamics
  // Project existing world-space momentum onto the newly rotated hull axes so the hull
  // naturally carries lateral drift outward through turns rather than pivoting on a point.
  const fwdX = Math.sin(sub.heading);
  const fwdZ = Math.cos(sub.heading);
  const rightX = -Math.cos(sub.heading);
  const rightZ = Math.sin(sub.heading);

  let longSpeed = sub.velX * fwdX + sub.velZ * fwdZ;
  let latSpeed = sub.velX * rightX + sub.velZ * rightZ;

  // Longitudinal propulsion & drag (including induced form drag from a deflected rudder)
  const longRate =
    Math.abs(sub.throttleSpeed) > 0.05 ? SUB_HANDLING.longAccelRate : SUB_HANDLING.longCoastDrag;
  longSpeed += (sub.throttleSpeed - longSpeed) * (1 - Math.exp(-longRate * dt));
  longSpeed *= Math.exp(-Math.abs(sub.rudderAngle) * SUB_HANDLING.rudderFormDrag * dt);
  if (sub.throttleSpeed === 0 && Math.abs(longSpeed) < 0.05) {
    longSpeed = 0;
  }

  // Stern-rudder side force kicks the stern outward, while broadside water resistance damps lateral drift
  latSpeed += sub.rudderAngle * rudderFlow * SUB_HANDLING.rudderSideKick * dt;
  const effectiveLatDrag =
    SUB_HANDLING.lateralDragLinear + SUB_HANDLING.lateralDragQuad * Math.abs(latSpeed);
  latSpeed *= Math.exp(-effectiveLatDrag * dt);
  if (
    Math.abs(sub.turnVelocity) < 0.001 &&
    Math.abs(sub.rudderAngle) < 0.001 &&
    Math.abs(latSpeed) < 0.03
  ) {
    latSpeed = 0;
  }

  sub.forwardSpeed = longSpeed;
  sub.strafeSpeed = latSpeed;
  sub.velX = fwdX * longSpeed + rightX * latSpeed;
  sub.velZ = fwdZ * longSpeed + rightZ * latSpeed;

  sub.pos.x += sub.velX * dt;
  sub.pos.z += sub.velZ * dt;

  // Enforce Scenario Patrol Box boundary so submarine remains inside the boxed AO
  if (scenarioState.boundaryWarnCooldown > 0) {
    scenarioState.boundaryWarnCooldown -= dt;
  }
  const boxLimit = scenarioState.boxHalfSize;
  if (Math.abs(sub.pos.x) > boxLimit || Math.abs(sub.pos.z) > boxLimit) {
    if ((sub.pos.x > boxLimit && sub.velX > 0) || (sub.pos.x < -boxLimit && sub.velX < 0)) {
      sub.velX = 0;
    }
    if ((sub.pos.z > boxLimit && sub.velZ > 0) || (sub.pos.z < -boxLimit && sub.velZ < 0)) {
      sub.velZ = 0;
    }
    sub.pos.x = THREE.MathUtils.clamp(sub.pos.x, -boxLimit, boxLimit);
    sub.pos.z = THREE.MathUtils.clamp(sub.pos.z, -boxLimit, boxLimit);
    sub.forwardSpeed = sub.velX * fwdX + sub.velZ * fwdZ;
    sub.strafeSpeed = sub.velX * rightX + sub.velZ * rightZ;
    if (scenarioState.boundaryWarnCooldown <= 0) {
      scenarioState.boundaryWarnCooldown = 6.0;
      addCombatLog('PATROL SECTOR BOUNDARY REACHED — TURN INWARD TO REMAIN IN AO.', 'hit');
    }
  }

  // Shallow / periscope-depth hull collision & ramming physics
  // Deep-submerged at 200 ft, the submarine passes safely underneath surface ship keels.
  for (const ship of ships) {
    if (ship.ramCooldown > 0) {
      ship.ramCooldown = Math.max(0, ship.ramCooldown - dt);
    }
    if (ship.sunk) continue;
    if (ship.sinking && ship.sinkDepth > ship.spec.freeboard + 4.0) continue;

    // Submarine sail & upper hull clear the vessel's keel once deeper than ~58 ft + ship draft
    const keelClearanceDepthFt = 58.0 + ship.spec.draft * 3.28084;
    if (sub.depthFt > keelClearanceDepthFt) continue;

    const dx = sub.pos.x - ship.mesh.position.x;
    const dz = sub.pos.z - ship.mesh.position.z;
    const sfx = Math.sin(ship.heading);
    const sfz = Math.cos(ship.heading);
    const srx = -Math.cos(ship.heading);
    const srz = Math.sin(ship.heading);

    const along = dx * sfx + dz * sfz;
    const across = dx * srx + dz * srz;
    const halfL = ship.spec.length * 0.49 + 6.0;
    if (Math.abs(along) >= halfL) continue;

    const normS = THREE.MathUtils.clamp(along / (ship.spec.length * 0.49), -1, 1);
    const halfW = ship.spec.beam * 0.5 * Math.max(0.28, 1 - 0.48 * normS * normS) + 6.0;
    if (Math.abs(across) >= halfW) continue;

    // Determine minimum-penetration contact normal (bow/stern vs broadside)
    const overlapAlong = halfL - Math.abs(along);
    const overlapAcross = halfW - Math.abs(across);
    let nx;
    let nz;
    let overlap;
    if (overlapAlong < overlapAcross) {
      const endSign = along >= 0 ? 1 : -1;
      nx = sfx * endSign;
      nz = sfz * endSign;
      overlap = overlapAlong;
    } else {
      const sideSign = across >= 0 ? 1 : -1;
      nx = srx * sideSign;
      nz = srz * sideSign;
      overlap = overlapAcross;
    }

    // Separate submarine cleanly outside ship hull envelope
    sub.pos.x += nx * (overlap + 1.2);
    sub.pos.z += nz * (overlap + 1.2);

    // Relative velocity between submarine and moving ship
    const subSpeedBefore = Math.hypot(sub.velX, sub.velZ);
    const shipVelX = sfx * ship.currentSpeedMs;
    const shipVelZ = sfz * ship.currentSpeedMs;
    const relVelX = sub.velX - shipVelX;
    const relVelZ = sub.velZ - shipVelZ;
    const relNormalVel = relVelX * nx + relVelZ * nz;
    const closingSpeed = Math.max(0, -relNormalVel);
    const relTotalSpeed = Math.hypot(relVelX, relVelZ);
    const effectiveImpactSpeed = Math.max(closingSpeed, relTotalSpeed * 0.45);

    // Rebound submarine away from the ship's steel hull in world space
    if (relNormalVel < 3.5) {
      const bounceDelta = -relNormalVel + Math.max(3.8, closingSpeed * 0.38);
      sub.velX += nx * bounceDelta;
      sub.velZ += nz * bounceDelta;
    }

    // Jar telegraph down if the submarine drove bow-first into the hull under ahead power
    const bowIntoHull = fwdX * nx + fwdZ * nz;
    if (bowIntoHull < -0.45 && sub.throttleSpeed > 0 && closingSpeed > 4.0) {
      sub.throttleSpeed *= 0.3;
    }

    // Impart slight rotational yaw deflection from glancing / off-center hull contact
    const crossTorque = fwdX * nz - fwdZ * nx;
    sub.turnVelocity = THREE.MathUtils.clamp(
      sub.turnVelocity - crossTorque * Math.min(0.35, 0.08 + effectiveImpactSpeed * 0.012),
      -0.75,
      0.75
    );

    sub.forwardSpeed = sub.velX * fwdX + sub.velZ * fwdZ;
    sub.strafeSpeed = sub.velX * rightX + sub.velZ * rightZ;

    // Apply collision damage, audio/visual feedback & destroyer alert (with per-ship cooldown)
    if (!ship.ramCooldown || ship.ramCooldown <= 0) {
      ship.ramCooldown = 1.35;

      const tonnageNorm = THREE.MathUtils.clamp(
        Math.log(ship.spec.tonnage / 950) / Math.log(42000 / 950),
        0,
        1
      );
      const tonnageMult = THREE.MathUtils.lerp(0.75, 1.48, tonnageNorm);
      const isBowRammed = along > ship.spec.length * 0.34 && ship.currentSpeedMs > 3.5;
      const bowRamMult = isBowRammed ? 1.25 : 1.0;
      const baseDmg = 6 + effectiveImpactSpeed * 1.85;
      const dmg = THREE.MathUtils.clamp(
        Math.round(baseDmg * tonnageMult * bowRamMult),
        5,
        100
      );

      const severity = THREE.MathUtils.clamp(dmg / 55, 0.3, 1.0);
      sound.playHullCollision(severity);

      const contactX = sub.pos.x - nx * 5.0;
      const contactZ = sub.pos.z - nz * 5.0;
      const contactWaterY = getWaveHeight(contactX, contactZ, time);
      effects.spawnWaterRing(contactX, contactWaterY, contactZ, 2.5, 18 + severity * 16, 1.4, 0.85);
      effects.spawnDepthChargePlume(contactX, contactWaterY, contactZ, 0.4 + severity * 0.42);

      radarBlasts.push({
        x: contactX,
        z: contactZ,
        age: 0,
        life: 1.3,
        maxRadius: 110,
        color: '255, 120, 75',
      });

      const isShipRammingSub = isBowRammed || ship.currentSpeedMs > subSpeedBefore * 1.15;
      addCombatLog(
        isShipRammingSub
          ? `RAMMED BY ${ship.name} (${ship.spec.className.toUpperCase()})!`
          : `HULL COLLISION WITH ${ship.name} (${ship.spec.className.toUpperCase()})!`,
        'hit'
      );

      applySubDamage(
        dmg,
        isShipRammingSub
          ? `ramming attack from ${ship.name}`
          : `hull collision with ${ship.name}`
      );
      alertNearbyDestroyers(sub.pos, 'HULL COLLISION TRANSIENT');
    }
  }

  updateSubTrail();
  sound.updateSubMovement(Math.hypot(sub.velX, sub.velZ) / sub.maxForwardSpeed);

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
  applyRadarGadgetSize();
});

applyRadarGadgetSize();

function updateDistantRadarGuidance() {
  if (scenarioState.victoryPending || gamePhase !== 'PLAYING') {
    scenarioState.distantFlashActive = false;
    return;
  }

  let localTargetsAfloat = 0;
  let nearestDistantTarget = null;
  let nearestDistantDist = Infinity;

  for (const ship of ships) {
    if (ship.sunk) continue;
    const dx = ship.mesh.position.x - sub.pos.x;
    const dz = ship.mesh.position.z - sub.pos.z;
    const dist = Math.hypot(dx, dz);

    // Announce newly discovered contacts entering the 2.8 km hydrophone/radar scope
    if (!ship.enteredLocalRadar && dist <= RADAR_MAX_RANGE) {
      ship.enteredLocalRadar = true;
      const brg = formatDeg(radToCompass(Math.atan2(dx, dz)));
      const tag = ship.isTarget ? 'TARGET CONTACT' : 'ESCORT CONTACT';
      addCombatLog(
        `HYDROPHONE ${tag}: ${ship.spec.className.toUpperCase()} BEARING ${brg} (${Math.round(dist)}m)`
      );
      sound.playSonarPing();
    }

    if (!ship.isTarget || ship.sinking) continue;

    if (dist <= RADAR_MAX_RANGE) {
      localTargetsAfloat += 1;
    } else if (dist < nearestDistantDist) {
      nearestDistantDist = dist;
      nearestDistantTarget = ship;
    }
  }

  if (localTargetsAfloat === 0 && nearestDistantTarget) {
    const dx = nearestDistantTarget.mesh.position.x - sub.pos.x;
    const dz = nearestDistantTarget.mesh.position.z - sub.pos.z;
    const bearingYaw = Math.atan2(dx, dz);
    const wasActive = scenarioState.distantFlashActive;

    scenarioState.distantFlashActive = true;
    scenarioState.distantBearingRad = bearingYaw;
    scenarioState.distantCanvasAngle = Math.atan2(-dz, -dx);
    scenarioState.distantDistM = nearestDistantDist;

    if (!wasActive) {
      const brgStr = formatDeg(radToCompass(bearingYaw));
      sound.playRadarBearingAlert();
      addCombatLog(
        `IMMEDIATE AREA CLEARED — RADAR FLASHING RED TOWARD MORE SHIPS (BRG ${brgStr})!`,
        'hit'
      );
    }
  } else {
    scenarioState.distantFlashActive = false;
  }
}

// --- Main Animation Loop ---
let lastTime = performance.now();
let clockTime = 0;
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

  if (
    isPaused ||
    isQuitConfirmOpen ||
    gamePhase === 'GAMEOVER' ||
    gamePhase === 'VICTORY'
  ) {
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

  if (scenarioState.victoryPending) {
    scenarioState.victoryTimer -= dt;
    if (scenarioState.victoryTimer <= 0) {
      triggerVictory();
      renderer.render(scene, camera);
      return;
    }
  }

  updateSubmarine(dt, clockTime);
  updateIncomingAttacks(dt, clockTime);

  // Update Ships within their patrol boxes & remove fully sunk vessels
  const shipCallbacks = {
    getCamDist: (pos) => sub.pos.distanceTo(pos),
    onBlastShake: (camDist, mult = 1.0) => {
      sub.shakeIntensity = Math.max(
        sub.shakeIntensity,
        Math.min(2.2, (580 / Math.max(90, camDist)) * mult)
      );
    },
    onCookoffFatal: (s) => {
      recordShipDestroyed(s);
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
    } else {
      updateShipPatrolBox(ship, dt);
    }
    ship.update(dt, clockTime, effects, shipCallbacks);

    if (ship.sunk) {
      scene.remove(ship.mesh);
      if (ship.markerEl) ship.markerEl.remove();
      ships.splice(i, 1);
    }
  }

  updateDistantRadarGuidance();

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
