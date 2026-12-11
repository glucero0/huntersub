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

// --- Submarine State ---
const sub = {
  pos: new THREE.Vector3(0, 0, 0),
  heading: 0,           // radians; 0 = +Z (Compass 000°), decreases clockwise
  periscopeOffset: 0,   // independent periscope pan offset relative to sub bow
  pitch: 0.01,          // slight vertical elevation control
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
  } else if (code === 'KeyZ' && !e.repeat) {
    cycleZoom(1);
  } else if (code === 'KeyC' && !e.repeat) {
    sub.periscopeOffset = 0;
    sub.pitch = 0.01;
  } else if (code === 'KeyP' && !e.repeat) {
    sound.playSonarPing();
  } else if (code === 'KeyX' && !e.repeat) {
    sub.throttleSpeed = 0;
  }
});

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
  if (e.button === 0) {
    isDragging = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  }
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging || isPaused) return;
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
    sound.init();
    if (isPaused) return;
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

// --- Fleet Spawning & Management ---
const ships = [];
const torpedoes = [];
let lockedShip = null;

function addShip(classKey, x, z, headingRad, turnRate = 0) {
  const ship = createShipEntity(classKey);
  ship.mesh.position.set(x, 0, z);
  ship.heading = headingRad;
  ship.turnRate = turnRate;
  scene.add(ship.mesh);

  // Create persistent DOM marker element for HUD world projection
  const el = document.createElement('div');
  el.className = 'ship-marker';
  el.innerHTML = `<span class="m-class">${ship.spec.className.toUpperCase()}</span><span class="m-dist">0m</span>`;
  document.getElementById('world-markers').appendChild(el);
  ship.markerEl = el;

  ships.push(ship);
  return ship;
}

// Lead aim indicator DOM element
const leadEl = document.createElement('div');
leadEl.className = 'lead-pip';
leadEl.style.display = 'none';
document.getElementById('world-markers').appendChild(leadEl);

const MAX_ACTIVE_SHIPS = 2;

function spawnInitialFleet() {
  // Sparse open-ocean patrol: start with a Heavy Oil Tanker ahead (~620m) + 1 distant contact (~2 km away)
  addShip('TANKER', 55, 620, -Math.PI * 0.46, -0.002);

  // Second ship far off on a flank bearing (~1.95 km away) so the sub must travel to hunt it
  const otherClasses = Object.keys(SHIP_CLASSES).filter((k) => k !== 'TANKER');
  const secondClass = otherClasses[Math.floor(Math.random() * otherClasses.length)];
  const flankAngle = (Math.random() < 0.5 ? 1 : -1) * (1.25 + Math.random() * 0.85);
  const flankDist = 1850 + Math.random() * 450;
  addShip(
    secondClass,
    Math.sin(flankAngle) * flankDist,
    Math.cos(flankAngle) * flankDist,
    flankAngle + Math.PI * 0.55,
    0.002
  );
}

function spawnReplacementShip() {
  const keysList = Object.keys(SHIP_CLASSES);
  const activeIds = new Set(ships.filter((s) => !s.sunk).map((s) => s.spec.id));
  const candidates = keysList.filter((k) => !activeIds.has(k));
  const pool = candidates.length > 0 ? candidates : keysList;
  const chosenClass = pool[Math.floor(Math.random() * pool.length)];

  // Spawn far out (1.65 km - 2.45 km) across a wide patrol sector, well separated from existing contacts
  let sx = 0;
  let sz = 0;
  let spawnAngle = 0;
  let dist = 1800;

  for (let attempt = 0; attempt < 8; attempt++) {
    spawnAngle = sub.heading + (Math.random() - 0.5) * Math.PI * 1.7;
    dist = 1650 + Math.random() * 800;
    sx = sub.pos.x + Math.sin(spawnAngle) * dist;
    sz = sub.pos.z + Math.cos(spawnAngle) * dist;

    const tooClose = ships.some(
      (other) => !other.sunk && Math.hypot(other.mesh.position.x - sx, other.mesh.position.z - sz) < 1300
    );
    if (!tooClose) break;
  }

  // Course roughly crossing orangled gently inward toward the patrol area
  const crossDir = Math.random() < 0.5 ? 1 : -1;
  const shipHeading = spawnAngle + Math.PI + crossDir * (0.65 + Math.random() * 0.5);

  const newShip = addShip(chosenClass, sx, sz, shipHeading, (Math.random() - 0.5) * 0.003);
  const brg = formatDeg(radToCompass(spawnAngle));
  addCombatLog(
    `HYDROPHONE CONTACT: DISTANT ${newShip.spec.className.toUpperCase()} BEARING ${brg} (${Math.round(dist)}m)`
  );
  sound.playSonarPing();
}

spawnInitialFleet();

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

addCombatLog('PERISCOPE UP — USE W/S FOR THROTTLE & HYDROPHONE PLOT TO HUNT');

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

function drawRadarScope(time) {
  const w = radarCanvas.width;
  const h = radarCanvas.height;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const radius = cx - 10;
  const maxRange = 2800; // 2.8 km long-range North-Up hydrophone plot

  radarCtx.clearRect(0, 0, w, h);

  // Range rings
  radarCtx.strokeStyle = 'rgba(85, 235, 162, 0.22)';
  radarCtx.lineWidth = 1;
  for (const rFrac of [0.33, 0.66, 1.0]) {
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, radius * rFrac, 0, Math.PI * 2);
    radarCtx.stroke();
  }

  // North-Up Crosshair axes + Cardinal N label
  radarCtx.beginPath();
  radarCtx.moveTo(cx - radius, cy);
  radarCtx.lineTo(cx + radius, cy);
  radarCtx.moveTo(cx, cy - radius);
  radarCtx.lineTo(cx, cy + radius);
  radarCtx.stroke();

  radarCtx.fillStyle = '#62b88e';
  radarCtx.font = 'bold 9px Consolas, monospace';
  radarCtx.textAlign = 'center';
  radarCtx.fillText('N', cx, 10);

  // Periscope viewing cone (true compass direction on North-Up plot)
  const viewYaw = sub.heading + sub.periscopeOffset;
  const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.55);
  const lookClock = -viewYaw - Math.PI * 0.5;
  radarCtx.fillStyle = 'rgba(110, 255, 185, 0.12)';
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy);
  radarCtx.arc(cx, cy, radius, lookClock - halfFovRad, lookClock + halfFovRad);
  radarCtx.closePath();
  radarCtx.fill();

  // Dashed submarine bow heading line so turning with A/D is immediately visible on plot
  const subBowClock = -sub.heading - Math.PI * 0.5;
  radarCtx.save();
  radarCtx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  radarCtx.setLineDash([3, 4]);
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy);
  radarCtx.lineTo(cx + Math.cos(subBowClock) * (radius * 0.55), cy + Math.sin(subBowClock) * (radius * 0.55));
  radarCtx.stroke();
  radarCtx.restore();

  // Rotating sonar sweep line
  const sweepAngle = (time * 1.4) % (Math.PI * 2);
  radarCtx.strokeStyle = 'rgba(110, 255, 185, 0.4)';
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy);
  radarCtx.lineTo(cx + Math.cos(sweepAngle) * radius, cy + Math.sin(sweepAngle) * radius);
  radarCtx.stroke();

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
      radarCtx.fillStyle = '#ffffff';
      radarCtx.beginPath();
      radarCtx.arc(px, py, 2.2, 0, Math.PI * 2);
      radarCtx.fill();
    }
  }

  // Plot ships at true compass positions
  for (const ship of ships) {
    if (ship.sunk) continue;
    const dx = ship.mesh.position.x - sub.pos.x;
    const dz = ship.mesh.position.z - sub.pos.z;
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
    const blipSize = Math.max(3, ship.spec.length / 42);

    radarCtx.save();
    radarCtx.translate(px, py);
    radarCtx.rotate(-ship.heading);

    if (ship.sinking) {
      radarCtx.fillStyle = '#ff594d';
    } else if (ship === lockedShip) {
      radarCtx.fillStyle = '#ffd166';
    } else {
      radarCtx.fillStyle = '#6dffb8';
    }
    radarCtx.fillRect(-2, -blipSize, 4, blipSize * 2);

    if (ship === lockedShip) {
      radarCtx.strokeStyle = '#ffd166';
      radarCtx.lineWidth = 1;
      radarCtx.strokeRect(-5, -blipSize - 3, 10, blipSize * 2 + 6);
    }
    radarCtx.restore();
  }

  // Player submarine icon at center — rotates live as A and D turn the submarine!
  radarCtx.save();
  radarCtx.translate(cx, cy);
  radarCtx.rotate(-sub.heading);
  radarCtx.fillStyle = '#ffffff';
  radarCtx.beginPath();
  radarCtx.moveTo(0, -6.5);
  radarCtx.lineTo(-3.8, 4.5);
  radarCtx.lineTo(0, 2.5);
  radarCtx.lineTo(3.8, 4.5);
  radarCtx.closePath();
  radarCtx.fill();
  radarCtx.restore();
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

  // Helm, Telegraph Throttle & Torpedo Tube UI
  const speedKts = sub.forwardSpeed / 0.5144;
  const speedLabel =
    Math.abs(speedKts) < 0.2
      ? '0.0 kts'
      : speedKts > 0
      ? `${speedKts.toFixed(1)} kts`
      : `${Math.abs(speedKts).toFixed(1)} kts REV`;
  document.getElementById('hud-sub-speed').textContent = speedLabel;
  document.getElementById('hud-active-torps').textContent = `${torpedoes.length} IN WATER`;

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

  // Project visible ships onto screen & pick primary reticle target (closest to center crosshair)
  let bestTarget = null;
  let bestCenterDist = Infinity;
  const visibleMarkers = [];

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
        ship.markerEl.innerHTML = `<span class="m-class">${ship.spec.className.toUpperCase()}${statusTag}</span><span class="m-dist">${Math.round(dist)} m</span>`;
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

    badge.textContent = lockedShip.sinking ? 'SINKING' : 'LOCKED';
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
  if (keys.has('KeyW') || keys.has('ArrowUp')) throttleDelta += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) throttleDelta -= 1;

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

  // Optional independent periscope pan via Left/Right Arrow keys
  const panSpeed = 0.9 / ZOOM_LEVELS[sub.zoomIdx].mult;
  if (keys.has('ArrowLeft')) sub.periscopeOffset += panSpeed * dt;
  if (keys.has('ArrowRight')) sub.periscopeOffset -= panSpeed * dt;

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

  // Periscope eye height gently riding ocean waves + explosion concussion shake
  const waveY = getWaveHeight(sub.pos.x, sub.pos.z, time);
  const periscopeHeight = 5.2 + waveY * 0.55;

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

function animate(now) {
  requestAnimationFrame(animate);

  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (isPaused) {
    renderer.render(scene, camera);
    return;
  }

  clockTime += dt;

  updateSubmarine(dt, clockTime);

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
    ship.update(dt, clockTime, effects, shipCallbacks);

    const dist = sub.pos.distanceTo(ship.mesh.position);
    if (ship.sunk || (dist > 3600 && !ship.sinking)) {
      scene.remove(ship.mesh);
      if (ship.markerEl) ship.markerEl.remove();
      ships.splice(i, 1);
    }
  }

  // Keep only 2 spread-out ships in the patrol sector so the submarine travels to hunt
  spawnCheckTimer -= dt;
  if (spawnCheckTimer <= 0) {
    spawnCheckTimer = 8.0;
    const afloatCount = ships.filter((s) => !s.sunk && !s.sinking).length;
    if (afloatCount < MAX_ACTIVE_SHIPS) {
      spawnReplacementShip();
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
