import * as THREE from 'three';
import {
  createHullTexture,
  createSuperstructureTexture,
  createDeckTexture,
  createHullNumberTexture,
} from './textures.js';
import { getWaveHeight, getWaveSlope } from './ocean.js';

export const SHIP_CLASSES = {
  // --- CIVILIAN ---
  TRAWLER: {
    id: 'TRAWLER',
    className: 'Coastal Fishing Trawler',
    category: 'CIVILIAN VESSEL',
    scenarioCategory: 'Civilian',
    length: 54,
    beam: 9.2,
    draft: 3.4,
    freeboard: 3.8,
    tonnage: 1250,
    maxHp: 1,
    speedKts: 12,
    points: 800,
    hullColor: '#2b4c65',
    deckStyle: 'wood',
    names: ['FV NORTH CAPE', 'FV SEA HARVEST', 'FV STELLA MARIS', 'FV SILVER COD', 'FV ALBATROSS'],
  },
  FERRY: {
    id: 'FERRY',
    className: 'Passenger Steam Ferry',
    category: 'CIVILIAN PASSENGER',
    scenarioCategory: 'Civilian',
    length: 92,
    beam: 15.2,
    draft: 4.5,
    freeboard: 5.4,
    tonnage: 4600,
    maxHp: 2,
    speedKts: 15,
    points: 1800,
    hullColor: '#1f364d',
    deckStyle: 'wood',
    names: ['MV FJORD QUEEN', 'SS CHANNEL STAR', 'MV ISLAND PRINCESS', 'SS CALEDONIA', 'MV NORDIC EXPRESS'],
  },
  LINER: {
    id: 'LINER',
    className: 'Grand Ocean Liner',
    category: 'CIVILIAN LINER',
    scenarioCategory: 'Civilian',
    length: 196,
    beam: 26.5,
    draft: 8.8,
    freeboard: 8.2,
    tonnage: 28500,
    maxHp: 3,
    speedKts: 19,
    points: 5200,
    hullColor: '#1c2128',
    deckStyle: 'wood',
    names: ['RMS EMPRESS', 'SS OLYMPIA', 'RMS ATLANTICA', 'SS MAJESTIC STAR', 'RMS AURORA'],
  },

  // --- TRANSPORT ---
  FREIGHTER: {
    id: 'FREIGHTER',
    className: 'Cargo Freighter',
    category: 'MEDIUM MERCHANT',
    scenarioCategory: 'Transport',
    length: 114,
    beam: 16.5,
    draft: 6.0,
    freeboard: 6.4,
    tonnage: 7400,
    maxHp: 2,
    speedKts: 11,
    points: 2200,
    hullColor: '#363d45',
    deckStyle: 'steel',
    names: ['SS ATLANTIC TRADER', 'MV NORTHERN STAR', 'SS CAPE VERDE', 'MV BALTIC CROWN', 'SS MERIDIAN'],
  },
  TROOPSHIP: {
    id: 'TROOPSHIP',
    className: 'Naval Supply Transport',
    category: 'HEAVY TRANSPORT',
    scenarioCategory: 'Transport',
    length: 146,
    beam: 19.6,
    draft: 6.8,
    freeboard: 6.8,
    tonnage: 12800,
    maxHp: 3,
    speedKts: 14,
    points: 3400,
    hullColor: '#434d4b',
    deckStyle: 'steel',
    names: ['USAT RESOLUTE', 'SS LIBERTY BELL', 'MV VICTORY SUPPLY', 'SS ARGOSY', 'MV PIONEER'],
  },
  TANKER: {
    id: 'TANKER',
    className: 'Heavy Oil Tanker',
    category: 'LARGE AUXILIARY',
    scenarioCategory: 'Transport',
    length: 172,
    beam: 24.0,
    draft: 8.2,
    freeboard: 6.2,
    tonnage: 18500,
    maxHp: 3,
    speedKts: 9.5,
    points: 4500,
    hullColor: '#272d33',
    deckStyle: 'tanker',
    names: ['MT PACIFIC GULF', 'MT SOVEREIGN OIL', 'MT TITANIC SUN', 'MT NEPTUNE CRUDE', 'MT BLACKWATER'],
  },

  // --- MILITARY ---
  CORVETTE: {
    id: 'CORVETTE',
    className: 'Patrol Corvette',
    category: 'SMALL ESCORT',
    scenarioCategory: 'Military',
    length: 48,
    beam: 8.2,
    draft: 3.2,
    freeboard: 3.6,
    tonnage: 950,
    maxHp: 1,
    speedKts: 19,
    points: 1000,
    hullColor: '#566573',
    deckStyle: 'steel',
    names: ['PC-14 KESTREL', 'PC-22 HARRIER', 'PC-09 CORMORANT', 'PC-31 PETREL', 'PC-18 OSPREY'],
  },
  DESTROYER: {
    id: 'DESTROYER',
    className: 'Fleet Destroyer',
    category: 'WARSHIP ESCORT',
    scenarioCategory: 'Military',
    length: 128,
    beam: 13.6,
    draft: 5.2,
    freeboard: 5.6,
    tonnage: 2650,
    maxHp: 2,
    speedKts: 22,
    points: 3200,
    hullColor: '#5d6b78',
    deckStyle: 'steel',
    names: ['DD-412 VANGUARD', 'DD-389 TEMPEST', 'DD-451 RESOLUTE', 'DD-504 TALON', 'DD-477 SABRE'],
  },
  BATTLESHIP: {
    id: 'BATTLESHIP',
    className: 'Dreadnought Battleship',
    category: 'CAPITAL WARSHIP',
    scenarioCategory: 'Military',
    length: 220,
    beam: 31.0,
    draft: 9.5,
    freeboard: 8.5,
    tonnage: 42000,
    maxHp: 4,
    speedKts: 16,
    points: 8000,
    hullColor: '#4c5866',
    deckStyle: 'wood',
    names: ['BB-61 IRON DUKE', 'BB-64 LEVIATHAN', 'BB-58 MONARCH', 'BB-67 COLOSSUS', 'BB-70 IMPERATOR'],
  },
};

// Evaluate half-width profile along ship normalized coordinate s in [-1 (stern), +1 (bow)]
function evalDeckHalfBeam(s, halfBeam, sharpWarship = false) {
  if (s >= 0) {
    // Bow taper
    const p = sharpWarship ? 1.55 : 2.15;
    return halfBeam * Math.max(0.015, 1.0 - Math.pow(s, p));
  } else {
    // Stern taper
    const st = -s;
    const transom = sharpWarship ? 0.24 : 0.34;
    if (st < 0.55) return halfBeam;
    const t = (st - 0.55) / 0.45;
    return halfBeam * (1.0 - (1.0 - transom) * (t * t));
  }
}

function evalSheer(s, freeboard) {
  if (s > 0.35) {
    const t = (s - 0.35) / 0.65;
    return freeboard * 0.24 * (t * t);
  }
  if (s < -0.55) {
    const t = (-s - 0.55) / 0.45;
    return freeboard * 0.1 * (t * t);
  }
  return 0;
}

/**
 * Builds a smooth lofted 3D ship hull + contoured main deck + deck railings
 */
function buildLoftedHull(spec, sharpWarship = false) {
  const group = new THREE.Group();
  const L = spec.length;
  const halfB = spec.beam * 0.5;
  const H = spec.freeboard;
  const D = spec.draft;

  const zSegs = 36;
  const vProfile = [
    // [vNorm (0=deck, 1=keel), yFactor (1=deck, -D/H=keel), widthScaleAtMid, bowBulbScale]
    [0.0, 1.0, 1.0, 1.0],      // Deck gunwale (with bow flare)
    [0.24, 0.58, 0.98, 0.82],
    [0.52, 0.08, 0.96, 0.62],   // Near waterline
    [0.74, -0.38 * (D / H), 0.90, 0.52],
    [0.90, -0.78 * (D / H), 0.72, 0.45],
    [1.0, -1.0 * (D / H), 0.12, 0.08], // Keel spine
  ];

  const rows = vProfile.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  const uRepeat = Math.max(2, Math.round(L / 26));

  // Build starboard (+X) and port (-X) hull skins
  for (let side of [1, -1]) {
    const baseVertex = positions.length / 3;

    for (let iz = 0; iz <= zSegs; iz++) {
      const u = iz / zSegs;
      const s = u * 2 - 1; // -1 stern to +1 bow
      const z = s * (L * 0.5);
      const deckW = evalDeckHalfBeam(s, halfB, sharpWarship);
      const sheer = evalSheer(s, H);
      const bowFactor = Math.max(0, (s - 0.35) / 0.65);

      for (let ir = 0; ir < rows; ir++) {
        const [vNorm, yFac, midScale, bowScale] = vProfile[ir];
        const flareScale = THREE.MathUtils.lerp(midScale, bowScale, bowFactor * 0.85);
        // Stern underwater taper so propeller/rudder area pinches realistically
        const sternFactor = Math.max(0, (-s - 0.55) / 0.45);
        const sternPinch = 1.0 - sternFactor * vNorm * 0.68;

        const x = side * deckW * flareScale * sternPinch;
        const y = yFac >= 0 ? yFac * (H + sheer) : yFac * H;

        positions.push(x, y, z);
        uvs.push(u * uRepeat, vNorm);
      }
    }

    for (let iz = 0; iz < zSegs; iz++) {
      for (let ir = 0; ir < rows - 1; ir++) {
        const a = baseVertex + iz * rows + ir;
        const b = baseVertex + (iz + 1) * rows + ir;
        const c = baseVertex + (iz + 1) * rows + (ir + 1);
        const d = baseVertex + iz * rows + (ir + 1);

        if (side === 1) {
          indices.push(a, d, b);
          indices.push(b, d, c);
        } else {
          indices.push(a, b, d);
          indices.push(b, c, d);
        }
      }
    }
  }

  // Close stern transom cap
  const transomBase = positions.length / 3;
  {
    const s = -1;
    const z = -L * 0.5;
    const deckW = evalDeckHalfBeam(s, halfB, sharpWarship);
    const sheer = evalSheer(s, H);

    for (let ir = 0; ir < rows; ir++) {
      const [vNorm, yFac, midScale] = vProfile[ir];
      const sternPinch = 1.0 - vNorm * 0.68;
      const w = deckW * midScale * sternPinch;
      const y = yFac >= 0 ? yFac * (H + sheer) : yFac * H;

      positions.push(-w, y, z);
      uvs.push(0.0, vNorm);
      positions.push(w, y, z);
      uvs.push(0.5, vNorm);
    }

    for (let ir = 0; ir < rows - 1; ir++) {
      const p0 = transomBase + ir * 2;
      const s0 = p0 + 1;
      const p1 = transomBase + (ir + 1) * 2;
      const s1 = p1 + 1;
      indices.push(p0, s0, p1);
      indices.push(s0, s1, p1);
    }
  }

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  hullGeo.setIndex(indices);
  hullGeo.computeVertexNormals();

  const hullMat = new THREE.MeshStandardMaterial({
    map: createHullTexture(spec.hullColor, { portholes: spec.id !== 'TANKER' }),
    roughness: 0.62,
    metalness: 0.25,
  });

  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.name = 'hull';
  group.add(hullMesh);

  // Main Deck Surface matching exact hull gunwale contour
  const deckPos = [];
  const deckUvs = [];
  const deckIdx = [];
  for (let iz = 0; iz <= zSegs; iz++) {
    const u = iz / zSegs;
    const s = u * 2 - 1;
    const z = s * (L * 0.5);
    const w = evalDeckHalfBeam(s, halfB, sharpWarship) * 0.99;
    const y = H + evalSheer(s, H) - 0.05;

    deckPos.push(-w, y, z);
    deckUvs.push(0, u * (L / 16));
    deckPos.push(w, y, z);
    deckUvs.push(1, u * (L / 16));
  }
  for (let iz = 0; iz < zSegs; iz++) {
    const p0 = iz * 2;
    const s0 = p0 + 1;
    const p1 = (iz + 1) * 2;
    const s1 = p1 + 1;
    deckIdx.push(p0, p1, s0);
    deckIdx.push(s0, p1, s1);
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
  deckGeo.setIndex(deckIdx);
  deckGeo.computeVertexNormals();

  const deckTex = createDeckTexture(spec.deckStyle).clone();
  deckTex.needsUpdate = true;
  deckTex.repeat.set(Math.max(1, spec.beam / 10), Math.max(2, L / 24));
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.8,
    metalness: 0.12,
  });
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  group.add(deckMesh);

  // Perimeter deck safety railings & stanchions + anchor hawsepipes + bollards
  const railMat = new THREE.MeshStandardMaterial({
    color: sharpWarship ? '#7b8996' : '#cfd6dc',
    roughness: 0.5,
    metalness: 0.4,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#20262c',
    roughness: 0.55,
    metalness: 0.65,
  });

  const railHeight = 1.05;
  for (let side of [-1, 1]) {
    const railPtsTop = [];
    const railPtsMid = [];
    for (let iz = 1; iz <= zSegs - 1; iz++) {
      const u = iz / zSegs;
      const s = u * 2 - 1;
      const z = s * (L * 0.5);
      const w = evalDeckHalfBeam(s, halfB, sharpWarship) * 0.965;
      const y = H + evalSheer(s, H);
      railPtsTop.push(new THREE.Vector3(side * w, y + railHeight, z));
      railPtsMid.push(new THREE.Vector3(side * w, y + railHeight * 0.52, z));

      // Vertical stanchion post every 2 segments
      if (iz % 2 === 0) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.055, 0.055, railHeight, 5),
          railMat
        );
        post.position.set(side * w, y + railHeight * 0.5, z);
        group.add(post);
      }

      // Deck mooring bollards periodically
      if (iz % 7 === 3) {
        const bollard = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.2, 0.55, 6),
          darkSteelMat
        );
        bollard.position.set(side * (w * 0.85), y + 0.25, z);
        group.add(bollard);
      }
    }

    const topCurve = new THREE.CatmullRomCurve3(railPtsTop);
    const topRail = new THREE.Mesh(new THREE.TubeGeometry(topCurve, 28, 0.045, 5, false), railMat);
    group.add(topRail);

    const midCurve = new THREE.CatmullRomCurve3(railPtsMid);
    const midRail = new THREE.Mesh(new THREE.TubeGeometry(midCurve, 28, 0.035, 4, false), railMat);
    group.add(midRail);

    // Bow anchor & hawsepipe detail
    const sAnchor = 0.84;
    const zAnchor = sAnchor * (L * 0.5);
    const wAnchor = evalDeckHalfBeam(sAnchor, halfB, sharpWarship) * 0.96;
    const yAnchor = H + evalSheer(sAnchor, H) - 1.3;
    const anchorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.5, 1.8), darkSteelMat);
    anchorPlate.position.set(side * wAnchor, yAnchor, zAnchor);
    anchorPlate.rotation.y = side * 0.22;
    group.add(anchorPlate);
  }

  // Bow jackstaff & Stern flagstaff with colored naval ensign flag
  const mastMat = new THREE.MeshStandardMaterial({ color: '#abb5bf', roughness: 0.5 });
  const jackStaff = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 6), mastMat);
  jackStaff.position.set(0, H + evalSheer(0.98, H) + 1.5, L * 0.485);
  group.add(jackStaff);

  const sternStaff = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 4.0, 6), mastMat);
  sternStaff.position.set(0, H + evalSheer(-0.98, H) + 1.9, -L * 0.49);
  sternStaff.rotation.x = -0.18;
  group.add(sternStaff);

  const flagColor = sharpWarship ? '#b82828' : '#235789';
  const flagMat = new THREE.MeshStandardMaterial({
    color: flagColor,
    side: THREE.DoubleSide,
    roughness: 0.7,
  });
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.45, 5, 2), flagMat);
  flag.rotation.y = Math.PI * 0.5;
  flag.position.set(0, H + evalSheer(-0.98, H) + 3.1, -L * 0.49 - 1.5);
  flag.name = 'ensignFlag';
  group.add(flag);

  return { group, hullMesh };
}

function addHullNumbers(group, spec, hullCode, sharpWarship = true) {
  const L = spec.length;
  const halfB = spec.beam * 0.5;
  const H = spec.freeboard;
  const s = 0.72;
  const z = s * (L * 0.5);
  const w = evalDeckHalfBeam(s, halfB, sharpWarship);
  const y = H * 0.66 + evalSheer(s, H) * 0.5;

  const numTex = createHullNumberTexture(hullCode);
  const mat = new THREE.MeshBasicMaterial({
    map: numTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const planeW = Math.min(9.5, L * 0.075);
  const planeH = planeW * 0.48;

  for (let side of [1, -1]) {
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), mat);
    decal.position.set(side * (w + 0.14), y, z);
    // Approximate bow taper angle so decal sits flush with hull side
    const bowAngle = side * (sharpWarship ? 0.21 : 0.28);
    decal.rotation.y = (side === 1 ? Math.PI * 0.5 : -Math.PI * 0.5) - bowAngle;
    group.add(decal);
  }
}

function createGunTurret(scale = 1.0, barrels = 2, color = '#53616e') {
  const turret = new THREE.Group();
  const armorMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.52,
    metalness: 0.35,
  });
  const darkBarrelMat = new THREE.MeshStandardMaterial({
    color: '#262d34',
    roughness: 0.4,
    metalness: 0.65,
  });
  const canvasBagMat = new THREE.MeshStandardMaterial({
    color: '#b9b2a2',
    roughness: 0.9,
  });

  // Barbette cylinder base
  const barbette = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1 * scale, 2.25 * scale, 1.5 * scale, 14),
    armorMat
  );
  barbette.position.y = 0.75 * scale;
  turret.add(barbette);

  // Sloped armored gunhouse
  const house = new THREE.Mesh(
    new THREE.BoxGeometry(4.1 * scale, 1.9 * scale, 5.2 * scale),
    armorMat
  );
  house.position.set(0, 2.1 * scale, -0.2 * scale);
  turret.add(house);

  // Rangefinder ears on sides of large turrets
  if (barrels >= 3) {
    const rf = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42 * scale, 0.42 * scale, 5.8 * scale, 8),
      armorMat
    );
    rf.rotation.z = Math.PI * 0.5;
    rf.position.set(0, 2.5 * scale, -1.4 * scale);
    turret.add(rf);
  }

  // Barrels + blast bags
  const spacing = barrels === 1 ? 0 : (2.4 * scale) / (barrels - 1);
  for (let i = 0; i < barrels; i++) {
    const bx = barrels === 1 ? 0 : -1.2 * scale + i * spacing;

    const bag = new THREE.Mesh(
      new THREE.SphereGeometry(0.45 * scale, 8, 8),
      canvasBagMat
    );
    bag.scale.set(0.9, 0.85, 1.4);
    bag.position.set(bx, 2.15 * scale, 2.5 * scale);
    turret.add(bag);

    const barrelLen = (barrels >= 3 ? 8.2 : 5.8) * scale;
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18 * scale, 0.28 * scale, barrelLen, 8),
      darkBarrelMat
    );
    barrel.rotation.x = Math.PI * 0.5 - 0.08; // Slight naval elevation
    barrel.position.set(bx, 2.45 * scale, 2.5 * scale + barrelLen * 0.48);
    turret.add(barrel);
  }

  return turret;
}

function createLifeboatWithDavits(scale = 1.0) {
  const grp = new THREE.Group();
  const boatMat = new THREE.MeshStandardMaterial({ color: '#e8edf2', roughness: 0.6 });
  const coverMat = new THREE.MeshStandardMaterial({ color: '#7a5c3e', roughness: 0.85 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#8d99a6', roughness: 0.5 });

  const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.75 * scale, 3.6 * scale, 4, 10), boatMat);
  hull.rotation.x = Math.PI * 0.5;
  hull.scale.set(1.0, 0.72, 1.0);
  hull.position.y = 1.5 * scale;
  grp.add(hull);

  const tarp = new THREE.Mesh(new THREE.BoxGeometry(1.3 * scale, 0.25 * scale, 4.4 * scale), coverMat);
  tarp.position.y = 1.9 * scale;
  grp.add(tarp);

  for (let dz of [-1.7 * scale, 1.7 * scale]) {
    const davit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09 * scale, 0.12 * scale, 2.4 * scale, 6),
      steelMat
    );
    davit.position.set(0, 1.1 * scale, dz);
    grp.add(davit);
  }
  return grp;
}

function createRadarMast(height = 12, color = '#647280') {
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.4 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#1e242b', roughness: 0.4, metalness: 0.7 });

  // Tripod masts
  const mainPole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, height, 8), mat);
  mainPole.position.y = height * 0.5;
  grp.add(mainPole);

  for (let sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, height * 0.78, 6), mat);
    leg.position.set(sx * 0.9, height * 0.37, -0.7);
    leg.rotation.z = sx * 0.11;
    leg.rotation.x = -0.09;
    grp.add(leg);
  }

  // Yardarms
  for (let yh of [0.58, 0.82]) {
    const yard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, height * (1.05 - yh * 0.6), 6),
      mat
    );
    yard.rotation.z = Math.PI * 0.5;
    yard.position.y = height * yh;
    grp.add(yard);
  }

  // Spinning radar dish assembly at top
  const radarSpinner = new THREE.Group();
  radarSpinner.position.y = height + 0.4;
  const dish = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.85, 0.25), darkMat);
  radarSpinner.add(dish);
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 6), mat);
  feed.rotation.x = Math.PI * 0.5;
  feed.position.z = 0.45;
  radarSpinner.add(feed);

  grp.add(radarSpinner);
  return { mast: grp, radarSpinner };
}

function createFunnel(radius = 1.8, height = 6.5, bodyColor = '#505c68', bandColor = '#1a1e24') {
  const grp = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.6, metalness: 0.25 });
  const topMat = new THREE.MeshStandardMaterial({ color: bandColor, roughness: 0.7 });

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.92, radius, height * 0.78, 14),
    bodyMat
  );
  body.scale.set(0.75, 1, 1.3);
  body.position.y = height * 0.39;
  grp.add(body);

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.9, radius * 0.93, height * 0.24, 14),
    topMat
  );
  cap.scale.set(0.75, 1, 1.3);
  cap.position.y = height * 0.88;
  grp.add(cap);

  grp.rotation.x = -0.14; // Naval rake angle
  return grp;
}

function createCargoDerrick(height = 11) {
  const grp = new THREE.Group();
  const mastMat = new THREE.MeshStandardMaterial({ color: '#c48f47', roughness: 0.55, metalness: 0.3 });
  const wireMat = new THREE.MeshBasicMaterial({ color: '#2b3036' });

  // Kingpost / Samson posts
  for (let sx of [-2.2, 2.2]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, height, 8), mastMat);
    post.position.set(sx, height * 0.5, 0);
    grp.add(post);

    // Angled derrick boom
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, height * 1.15, 6), mastMat);
    boom.position.set(sx * 0.7, height * 0.44, 4.4);
    boom.rotation.x = 0.82;
    boom.rotation.z = -sx * 0.05;
    grp.add(boom);

    // Topping lift cable from top of post to tip of boom
    const cablePts = [
      new THREE.Vector3(sx, height * 0.96, 0),
      new THREE.Vector3(sx * 0.4, height * 0.82, 8.6),
    ];
    const cableGeo = new THREE.TubeGeometry(new THREE.LineCurve3(cablePts[0], cablePts[1]), 2, 0.04, 4, false);
    grp.add(new THREE.Mesh(cableGeo, wireMat));
  }

  const crossBar = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.35, 0.45), mastMat);
  crossBar.position.y = height * 0.88;
  grp.add(crossBar);

  return grp;
}

/**
 * Assembles complete multi-detail 3D ship model for a given SHIP_CLASSES entry
 */
export function createShipEntity(classKey, customName = null) {
  const spec = SHIP_CLASSES[classKey];
  const isWarship = classKey === 'CORVETTE' || classKey === 'DESTROYER' || classKey === 'BATTLESHIP';
  const name = customName || spec.names[Math.floor(Math.random() * spec.names.length)];
  const hullCode = name.split(' ')[0].replace(/^[A-Z]+-?/, '') || '18';

  const { group, hullMesh } = buildLoftedHull(spec, isWarship);
  const H = spec.freeboard;
  const spinners = [];
  const smokeStacks = []; // Local Vec3 positions where exhaust smoke emits

  const superMatWhite = new THREE.MeshStandardMaterial({
    map: createSuperstructureTexture('#dce2e8', 2),
    roughness: 0.6,
    metalness: 0.15,
  });
  const superMatNaval = new THREE.MeshStandardMaterial({
    map: createSuperstructureTexture(spec.hullColor, 2),
    roughness: 0.58,
    metalness: 0.25,
  });
  const metalGray = new THREE.MeshStandardMaterial({
    color: '#677482',
    roughness: 0.5,
    metalness: 0.35,
  });

  if (classKey === 'CORVETTE') {
    addHullNumbers(group, spec, hullCode, true);

    // Raised forecastle deckhouse & bridge
    const deckHouse = new THREE.Mesh(new THREE.BoxGeometry(5.0, 2.4, 13.5), superMatNaval);
    deckHouse.position.set(0, H + 1.2, 1.5);
    group.add(deckHouse);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 5.2), superMatNaval);
    bridge.position.set(0, H + 3.4, 4.6);
    group.add(bridge);

    // Open bridge wings
    const wings = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.9, 2.4), metalGray);
    wings.position.set(0, H + 3.0, 5.0);
    group.add(wings);

    // Fore deck gun
    const gun = createGunTurret(0.55, 1, spec.hullColor);
    gun.position.set(0, H + 0.25, 13.5);
    group.add(gun);

    // Compact funnel & radar mast
    const funnel = createFunnel(0.95, 3.8, spec.hullColor, '#191d22');
    funnel.position.set(0, H + 2.3, -1.0);
    group.add(funnel);
    smokeStacks.push(new THREE.Vector3(0, H + 6.1, -1.5));

    const { mast, radarSpinner } = createRadarMast(7.5, spec.hullColor);
    mast.position.set(0, H + 2.4, 2.2);
    group.add(mast);
    spinners.push(radarSpinner);

    // Stern depth-charge racks
    for (let sx of [-1.8, 1.8]) {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 4.2), metalGray);
      rack.position.set(sx, H + 0.5, -18.5);
      group.add(rack);
    }
  } else if (classKey === 'FREIGHTER') {
    // Classic midships bridge superstructure + raised forecastle & poop deck + 4 cargo holds + cranes
    const fcastle = new THREE.Mesh(new THREE.BoxGeometry(11.5, 2.2, 16), metalGray);
    fcastle.position.set(0, H + 1.0, 46);
    group.add(fcastle);

    const midHouse1 = new THREE.Mesh(new THREE.BoxGeometry(13.8, 3.4, 22), superMatWhite);
    midHouse1.position.set(0, H + 1.7, -3);
    group.add(midHouse1);

    const midHouse2 = new THREE.Mesh(new THREE.BoxGeometry(11.6, 3.2, 14), superMatWhite);
    midHouse2.position.set(0, H + 5.0, 0);
    group.add(midHouse2);

    const wheelhouse = new THREE.Mesh(new THREE.BoxGeometry(9.8, 2.6, 7.5), superMatWhite);
    wheelhouse.position.set(0, H + 7.9, 2.8);
    group.add(wheelhouse);

    // Bridge wings extending to beam
    const wing = new THREE.Mesh(new THREE.BoxGeometry(16.2, 1.1, 3.0), superMatWhite);
    wing.position.set(0, H + 7.2, 3.5);
    group.add(wing);

    // Tall merchant funnel with red/black band
    const funnel = createFunnel(2.1, 7.8, '#c84b31', '#181c20');
    funnel.position.set(0, H + 6.4, -3.5);
    group.add(funnel);
    smokeStacks.push(new THREE.Vector3(0, H + 14.2, -4.5));

    // Lifeboats on port & starboard davits
    for (let sx of [-1, 1]) {
      const lb1 = createLifeboatWithDavits(1.0);
      lb1.position.set(sx * 6.8, H + 3.4, -7.5);
      group.add(lb1);
    }

    // Cargo Hatch Covers + Colorful/Weathered Deck Crates + Derrick Cranes
    const hatchMat = new THREE.MeshStandardMaterial({ color: '#5c3c28', roughness: 0.85 });
    const crateColors = ['#7c878e', '#8b5a2b', '#3f5e4d', '#7a3b2e'];
    const hatchZ = [31, 16, -22, -37];
    hatchZ.forEach((hz, idx) => {
      const hatch = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.3, 10.5), hatchMat);
      hatch.position.set(0, H + 0.65, hz);
      group.add(hatch);

      // Deck cargo containers / crates lashed atop hatches
      const cargoMat = new THREE.MeshStandardMaterial({
        color: crateColors[idx % crateColors.length],
        roughness: 0.75,
      });
      const stack = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.4, 8.2), cargoMat);
      stack.position.set(0, H + 2.4, hz);
      group.add(stack);
    });

    // Samson post cargo derricks fore and aft
    const derrickFore = createCargoDerrick(12.5);
    derrickFore.position.set(0, H, 23.5);
    group.add(derrickFore);

    const derrickAft = createCargoDerrick(12.0);
    derrickAft.rotation.y = Math.PI;
    derrickAft.position.set(0, H, -29.5);
    group.add(derrickAft);

    const { mast, radarSpinner } = createRadarMast(9.0, '#d0d7de');
    mast.position.set(0, H + 9.2, 2.5);
    group.add(mast);
    spinners.push(radarSpinner);
  } else if (classKey === 'DESTROYER') {
    addHullNumbers(group, spec, hullCode, true);

    // Tiered warship forward superstructure
    const foreDeck = new THREE.Mesh(new THREE.BoxGeometry(9.4, 3.0, 26), superMatNaval);
    foreDeck.position.set(0, H + 1.5, 12);
    group.add(foreDeck);

    const bridge1 = new THREE.Mesh(new THREE.BoxGeometry(8.2, 3.0, 11), superMatNaval);
    bridge1.position.set(0, H + 4.4, 18.5);
    group.add(bridge1);

    const pilothouse = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.5, 7.2), superMatNaval);
    pilothouse.position.set(0, H + 7.1, 19.5);
    group.add(pilothouse);

    // Superfiring forward twin-gun turrets (Turret A & Turret B)
    const turretA = createGunTurret(0.9, 2, spec.hullColor);
    turretA.position.set(0, H + 0.2, 43);
    group.add(turretA);

    const turretB = createGunTurret(0.88, 2, spec.hullColor);
    turretB.position.set(0, H + 3.0, 30.5);
    group.add(turretB);

    // Aft twin-gun turret (Turret X & Y)
    const aftHouse = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.6, 18), superMatNaval);
    aftHouse.position.set(0, H + 1.3, -25);
    group.add(aftHouse);

    const turretX = createGunTurret(0.88, 2, spec.hullColor);
    turretX.rotation.y = Math.PI;
    turretX.position.set(0, H + 2.6, -29);
    group.add(turretX);

    const turretY = createGunTurret(0.9, 2, spec.hullColor);
    turretY.rotation.y = Math.PI;
    turretY.position.set(0, H + 0.1, -43);
    group.add(turretY);

    // Twin raked naval funnels + midships torpedo launcher banks
    const f1 = createFunnel(1.65, 6.8, spec.hullColor, '#161a1f');
    f1.position.set(0, H + 3.0, 8.5);
    group.add(f1);
    smokeStacks.push(new THREE.Vector3(0, H + 9.8, 7.6));

    const f2 = createFunnel(1.6, 6.5, spec.hullColor, '#161a1f');
    f2.position.set(0, H + 1.5, -5.5);
    group.add(f2);
    smokeStacks.push(new THREE.Vector3(0, H + 8.0, -6.4));

    // Quad torpedo tube bank amidships
    const torpBank = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.3, 6.2), metalGray);
    torpBank.position.set(0, H + 1.4, -13.5);
    torpBank.rotation.y = 0.28;
    group.add(torpBank);

    // Tall tripod radar mast
    const { mast, radarSpinner } = createRadarMast(14.0, spec.hullColor);
    mast.position.set(0, H + 8.2, 15.5);
    group.add(mast);
    spinners.push(radarSpinner);

    for (let sx of [-1, 1]) {
      const lb = createLifeboatWithDavits(0.9);
      lb.position.set(sx * 5.2, H + 1.6, 1.5);
      group.add(lb);
    }
  } else if (classKey === 'TANKER') {
    // Massive heavy oil tanker: aft multi-story white accommodation tower, long pipeline deck, catwalk, manifolds
    const fcastle = new THREE.Mesh(new THREE.BoxGeometry(16, 2.4, 18), metalGray);
    fcastle.position.set(0, H + 1.1, 72);
    group.add(fcastle);

    // Aft 4-tier accommodation & bridge house
    const aftBase = new THREE.Mesh(new THREE.BoxGeometry(19.5, 4.0, 32), superMatWhite);
    aftBase.position.set(0, H + 2.0, -54);
    group.add(aftBase);

    const aftTier2 = new THREE.Mesh(new THREE.BoxGeometry(16.8, 3.6, 22), superMatWhite);
    aftTier2.position.set(0, H + 5.8, -51);
    group.add(aftTier2);

    const aftTier3 = new THREE.Mesh(new THREE.BoxGeometry(14.2, 3.4, 14), superMatWhite);
    aftTier3.position.set(0, H + 9.3, -48);
    group.add(aftTier3);

    const aftBridge = new THREE.Mesh(new THREE.BoxGeometry(17.5, 2.8, 8.2), superMatWhite);
    aftBridge.position.set(0, H + 12.3, -45.5);
    group.add(aftBridge);

    // Bridge wings extending out to full beam
    const bridgeWings = new THREE.Mesh(new THREE.BoxGeometry(23.8, 1.2, 3.4), superMatWhite);
    bridgeWings.position.set(0, H + 11.7, -45.0);
    group.add(bridgeWings);

    // Massive aft diesel funnel
    const funnel = createFunnel(2.8, 10.5, '#d97724', '#161a1f');
    funnel.position.set(0, H + 7.6, -59);
    group.add(funnel);
    smokeStacks.push(new THREE.Vector3(0, H + 18.2, -60.4));

    // Elevated central catwalk running from aft castle all the way to forecastle
    const catwalkMat = new THREE.MeshStandardMaterial({ color: '#c8d0d8', roughness: 0.55 });
    const catwalk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 102), catwalkMat);
    catwalk.position.set(0, H + 2.3, 13);
    group.add(catwalk);

    for (let cz = -34; cz <= 60; cz += 9.5) {
      const trestle = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.2, 0.4), metalGray);
      trestle.position.set(0, H + 1.1, cz);
      group.add(trestle);
    }

    // Longitudinal crude oil deck pipelines & cross-manifold valve stations
    const pipeMatRed = new THREE.MeshStandardMaterial({ color: '#8f342a', roughness: 0.45, metalness: 0.4 });
    const pipeMatSilver = new THREE.MeshStandardMaterial({ color: '#9aa5b1', roughness: 0.4, metalness: 0.6 });

    for (let px of [-6.5, -4.5, 4.5, 6.5]) {
      const pipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 98, 8),
        Math.abs(px) > 5 ? pipeMatRed : pipeMatSilver
      );
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(px, H + 0.7, 12);
      group.add(pipe);
    }

    // Transverse midships cargo manifold cranes & valve domes
    for (let mz = -26; mz <= 52; mz += 15.5) {
      const manifold = new THREE.Mesh(new THREE.BoxGeometry(17.5, 1.1, 1.6), pipeMatSilver);
      manifold.position.set(0, H + 0.85, mz);
      group.add(manifold);

      for (let vx of [-8.5, 8.5]) {
        const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 1.5, 10), pipeMatRed);
        dome.position.set(vx, H + 0.75, mz + 3.5);
        group.add(dome);
      }
    }

    // Midships hose-handling kingposts
    const hoseCrane = createCargoDerrick(13);
    hoseCrane.position.set(0, H, 10);
    group.add(hoseCrane);

    const { mast: aftMast, radarSpinner } = createRadarMast(11.5, '#dce2e8');
    aftMast.position.set(0, H + 13.7, -46);
    group.add(aftMast);
    spinners.push(radarSpinner);

    for (let sx of [-1, 1]) {
      const lb = createLifeboatWithDavits(1.15);
      lb.position.set(sx * 9.6, H + 4.0, -56);
      group.add(lb);
    }
  } else if (classKey === 'BATTLESHIP') {
    addHullNumbers(group, spec, hullCode, true);

    // Towering Dreadnought Capital Warship: 4 triple-barrel 16-inch main battery turrets, secondary batteries, armored citadel & pagoda tower
    const citadel = new THREE.Mesh(new THREE.BoxGeometry(21.5, 4.2, 96), superMatNaval);
    citadel.position.set(0, H + 2.1, -2);
    group.add(citadel);

    // 4 Triple Main Battery Turrets (2 fore superfiring, 2 aft superfiring)
    const t1 = createGunTurret(1.55, 3, spec.hullColor);
    t1.position.set(0, H + 0.3, 68);
    group.add(t1);

    const t2 = createGunTurret(1.55, 3, spec.hullColor);
    t2.position.set(0, H + 4.3, 47);
    group.add(t2);

    const t3 = createGunTurret(1.55, 3, spec.hullColor);
    t3.rotation.y = Math.PI;
    t3.position.set(0, H + 4.3, -52);
    group.add(t3);

    const t4 = createGunTurret(1.55, 3, spec.hullColor);
    t4.rotation.y = Math.PI;
    t4.position.set(0, H + 0.2, -74);
    group.add(t4);

    // Armored Conning Tower & Multi-tier Pagoda Bridge Superstructure
    const tower1 = new THREE.Mesh(new THREE.BoxGeometry(15.5, 5.2, 22), superMatNaval);
    tower1.position.set(0, H + 6.7, 25);
    group.add(tower1);

    const conning = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 5.5, 12), metalGray);
    conning.position.set(0, H + 8.5, 35);
    group.add(conning);

    const tower2 = new THREE.Mesh(new THREE.BoxGeometry(12.2, 5.0, 15), superMatNaval);
    tower2.position.set(0, H + 11.8, 24);
    group.add(tower2);

    const navBridge = new THREE.Mesh(new THREE.BoxGeometry(14.5, 3.4, 10.5), superMatNaval);
    navBridge.position.set(0, H + 15.8, 25);
    group.add(navBridge);

    const directorTop = createGunTurret(0.75, 2, '#3d4854');
    directorTop.position.set(0, H + 17.5, 25);
    group.add(directorTop);

    // Aft fire-control superstructure
    const aftTower = new THREE.Mesh(new THREE.BoxGeometry(13.5, 5.4, 20), superMatNaval);
    aftTower.position.set(0, H + 6.8, -32);
    group.add(aftTower);

    // Twin massive armored funnels
    const f1 = createFunnel(3.2, 11.5, spec.hullColor, '#14181d');
    f1.position.set(0, H + 4.2, 5);
    group.add(f1);
    smokeStacks.push(new THREE.Vector3(0, H + 15.6, 3.5));

    const f2 = createFunnel(3.0, 11.0, spec.hullColor, '#14181d');
    f2.position.set(0, H + 4.2, -13);
    group.add(f2);
    smokeStacks.push(new THREE.Vector3(0, H + 15.2, -14.5));

    // 6 Secondary Dual-purpose Twin Gun Turrets (3 port, 3 starboard)
    for (let sx of [-1, 1]) {
      for (let sz of [14, -3, -20]) {
        const sec = createGunTurret(0.62, 2, spec.hullColor);
        sec.position.set(sx * 9.6, H + 4.2, sz);
        sec.rotation.y = sx * Math.PI * 0.5;
        group.add(sec);
      }

      const lb = createLifeboatWithDavits(1.2);
      lb.position.set(sx * 11.2, H + 4.2, -31);
      group.add(lb);
    }

    // High main radar mast
    const { mast, radarSpinner } = createRadarMast(16.5, spec.hullColor);
    mast.position.set(0, H + 17.5, 21.5);
    group.add(mast);
    spinners.push(radarSpinner);
  } else if (classKey === 'TRAWLER') {
    // Coastal Fishing Trawler: raised bow forecastle, forward white wheelhouse, fishing derrick & stern A-frame gantry
    const fcastle = new THREE.Mesh(new THREE.BoxGeometry(6.6, 1.5, 11), metalGray);
    fcastle.position.set(0, H + 0.7, 18.5);
    group.add(fcastle);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.6, 12.5), superMatWhite);
    cabin.position.set(0, H + 1.3, 3.5);
    group.add(cabin);

    const wheelhouse = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.3, 5.4), superMatWhite);
    wheelhouse.position.set(0, H + 3.7, 6.2);
    group.add(wheelhouse);

    const funnel = createFunnel(0.85, 3.8, '#d9822b', '#1b2026');
    funnel.position.set(0, H + 2.6, 0.2);
    group.add(funnel);
    smokeStacks.push(new THREE.Vector3(0, H + 6.4, -0.3));

    const { mast, radarSpinner } = createRadarMast(7.2, '#e2e8f0');
    mast.position.set(0, H + 4.8, 5.2);
    group.add(mast);
    spinners.push(radarSpinner);

    // Stern trawl A-frame gantry & net winch drum
    const gantryMat = new THREE.MeshStandardMaterial({ color: '#c98838', roughness: 0.55, metalness: 0.3 });
    for (let sx of [-2.6, 2.6]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 7.2, 7), gantryMat);
      leg.position.set(sx, H + 3.3, -19.5);
      leg.rotation.z = sx > 0 ? 0.14 : -0.14;
      leg.rotation.x = -0.18;
      group.add(leg);
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.35, 0.45), gantryMat);
    crossBeam.position.set(0, H + 6.7, -20.1);
    group.add(crossBeam);

    const winch = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 3.2, 10), metalGray);
    winch.rotation.z = Math.PI * 0.5;
    winch.position.set(0, H + 0.9, -9.5);
    group.add(winch);
  } else if (classKey === 'FERRY') {
    // Passenger Steam Ferry: long two-deck white promenade superstructure, twin funnels, lifeboats
    const lowerDeck = new THREE.Mesh(new THREE.BoxGeometry(12.2, 3.2, 58), superMatWhite);
    lowerDeck.position.set(0, H + 1.6, 1.0);
    group.add(lowerDeck);

    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(10.6, 3.0, 44), superMatWhite);
    upperDeck.position.set(0, H + 4.7, 2.0);
    group.add(upperDeck);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(11.4, 2.5, 7.2), superMatWhite);
    bridge.position.set(0, H + 7.4, 18.5);
    group.add(bridge);

    const wings = new THREE.Mesh(new THREE.BoxGeometry(14.6, 1.0, 2.8), superMatWhite);
    wings.position.set(0, H + 6.9, 19.0);
    group.add(wings);

    for (let fz of [8.5, -5.5]) {
      const funnel = createFunnel(1.45, 5.8, '#e04f33', '#161a20');
      funnel.position.set(0, H + 6.2, fz);
      group.add(funnel);
      smokeStacks.push(new THREE.Vector3(0, H + 12.0, fz - 0.8));
    }

    for (let sx of [-1, 1]) {
      for (let lz of [9, -7]) {
        const lb = createLifeboatWithDavits(0.88);
        lb.position.set(sx * 5.8, H + 6.2, lz);
        group.add(lb);
      }
    }

    const { mast, radarSpinner } = createRadarMast(8.2, '#dce3ea');
    mast.position.set(0, H + 8.6, 17.5);
    group.add(mast);
    spinners.push(radarSpinner);
  } else if (classKey === 'LINER') {
    // Grand Ocean Liner: majestic 3-tier white promenade superstructure, 3 iconic buff/black funnels & row of lifeboats
    const promA = new THREE.Mesh(new THREE.BoxGeometry(21.5, 3.8, 124), superMatWhite);
    promA.position.set(0, H + 1.9, -2);
    group.add(promA);

    const promB = new THREE.Mesh(new THREE.BoxGeometry(19.2, 3.6, 102), superMatWhite);
    promB.position.set(0, H + 5.6, -1);
    group.add(promB);

    const boatDeck = new THREE.Mesh(new THREE.BoxGeometry(16.8, 3.2, 82), superMatWhite);
    boatDeck.position.set(0, H + 9.0, 1);
    group.add(boatDeck);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(18.6, 2.9, 9.5), superMatWhite);
    bridge.position.set(0, H + 12.0, 36);
    group.add(bridge);

    const bridgeWings = new THREE.Mesh(new THREE.BoxGeometry(24.8, 1.2, 3.4), superMatWhite);
    bridgeWings.position.set(0, H + 11.4, 36.8);
    group.add(bridgeWings);

    // Three tall raked ocean-liner funnels
    for (const fz of [21, 0, -21]) {
      const funnel = createFunnel(2.85, 11.2, '#d89b48', '#15181d');
      funnel.position.set(0, H + 10.6, fz);
      group.add(funnel);
      smokeStacks.push(new THREE.Vector3(0, H + 21.8, fz - 1.5));
    }

    // Lifeboats lined along port and starboard boat deck
    for (let sx of [-1, 1]) {
      for (const lz of [26, 13, 0, -13, -26]) {
        const lb = createLifeboatWithDavits(1.05);
        lb.position.set(sx * 9.3, H + 10.6, lz);
        group.add(lb);
      }
    }

    const { mast: foreMast, radarSpinner } = createRadarMast(14.5, '#e5ebf0');
    foreMast.position.set(0, H + 13.4, 34);
    group.add(foreMast);
    spinners.push(radarSpinner);

    const { mast: aftMast } = createRadarMast(13.0, '#e5ebf0');
    aftMast.position.set(0, H + 7.4, -56);
    group.add(aftMast);
  } else if (classKey === 'TROOPSHIP') {
    // Naval Supply Transport: heavy victory/liberty transport with twin cranes, midship castle, twin stacks & vehicle cargo
    const fcastle = new THREE.Mesh(new THREE.BoxGeometry(14.2, 2.4, 20), metalGray);
    fcastle.position.set(0, H + 1.1, 58);
    group.add(fcastle);

    const midBase = new THREE.Mesh(new THREE.BoxGeometry(16.2, 3.6, 36), superMatNaval);
    midBase.position.set(0, H + 1.8, 2);
    group.add(midBase);

    const midTier = new THREE.Mesh(new THREE.BoxGeometry(13.6, 3.4, 22), superMatWhite);
    midTier.position.set(0, H + 5.3, 4);
    group.add(midTier);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.8, 8.5), superMatWhite);
    bridge.position.set(0, H + 8.4, 9.5);
    group.add(bridge);

    for (const fz of [3.5, -6.5]) {
      const funnel = createFunnel(1.9, 7.2, '#4d5855', '#181c20');
      funnel.position.set(0, H + 7.0, fz);
      group.add(funnel);
      smokeStacks.push(new THREE.Vector3(0, H + 14.2, fz - 1.0));
    }

    const supplyMat = new THREE.MeshStandardMaterial({ color: '#4c5b46', roughness: 0.8 });
    for (const hz of [38, 24, -26, -42]) {
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(10.4, 2.8, 9.5), supplyMat);
      cargo.position.set(0, H + 1.4, hz);
      group.add(cargo);
    }

    const craneFore = createCargoDerrick(13.5);
    craneFore.position.set(0, H, 31);
    group.add(craneFore);

    const craneAft = createCargoDerrick(13.0);
    craneAft.rotation.y = Math.PI;
    craneAft.position.set(0, H, -34);
    group.add(craneAft);

    for (let sx of [-1, 1]) {
      for (const lz of [6, -6]) {
        const lb = createLifeboatWithDavits(0.95);
        lb.position.set(sx * 7.8, H + 3.6, lz);
        group.add(lb);
      }
    }

    const { mast, radarSpinner } = createRadarMast(10.5, '#7f8c8d');
    mast.position.set(0, H + 9.8, 8.0);
    group.add(mast);
    spinners.push(radarSpinner);
  }

  // Wrapper entity tracking physics, damage, fire attachments, and sinking animation
  const entity = {
    mesh: group,
    hullMesh,
    spec,
    name,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    speedMs: spec.speedKts * 0.5144, // knots -> m/s
    currentSpeedMs: spec.speedKts * 0.5144,
    heading: 0, // radians, 0 = +Z
    turnRate: 0,
    spinners,
    smokeStacks,
    fires: [],       // Persistent hull damage fire emitters attached in local space
    smokeTimer: 0,
    wakeTimer: 0,
    damageListDir: Math.random() < 0.5 ? -1 : 1,
    damageListAngle: 0,
    targetListAngle: 0,
    damagePitchAngle: 0,
    targetPitchAngle: 0,
    sinking: false,
    sunk: false,
    sinkTime: 0,
    sinkDuration: 22 + spec.length * 0.08, // Bigger ships take longer dramatic time to sink
    sinkPitchDir: Math.random() < 0.5 ? 1 : -1, // Plunge bow-first or stern-first
    sinkDepth: 0,
    secondaryBlastDone: false,
    tankerCookoff: false,
    tankerCookoffTimer: 0,
    tankerFlareTimer: 0,
    catastrophicStage: 0, // 0=none, 1=queued stage1, 2=queued stage2, 3=queued mega mushroom, 4=done
    catastrophicTimer: 0,

    triggerTankerCatastrophe() {
      if (this.catastrophicStage > 0) return;
      this.tankerCookoff = false;
      this.catastrophicStage = 1;
      this.catastrophicTimer = 0.35;
    },

    getStatusLabel() {
      if (this.sunk) return 'SUNK';
      if (this.spec.id === 'TANKER') {
        if (this.catastrophicStage >= 1 && this.catastrophicStage <= 3) {
          return 'CATASTROPHIC CARGO DETONATION!';
        }
        if (this.sinking) return 'SINKING — BURNING OIL WRECK';
        if (this.tankerCookoff) return 'CRITICAL — CARGO TANKS COOKING OFF!';
        if (this.hp < this.maxHp) return 'HULL BREACH — CRUDE OIL FIRE';
      }
      if (this.sinking) return 'SINKING — ABANDON SHIP';
      const ratio = this.hp / this.maxHp;
      if (ratio >= 0.99) return 'UNDAMAGED — UNDERWAY';
      if (ratio >= 0.5) return 'HULL BREACH — ON FIRE';
      return 'CRITICAL DAMAGE — HEAVY LIST';
    },

    update(dt, time, effects, callbacks = null) {
      if (this.sunk) return;

      // Spin radar antennas & flutter ensign flag
      for (const sp of this.spinners) {
        sp.rotation.y += dt * 2.1;
      }

      // Damaged ships lose propulsion proportionally; sinking ships coast to a halt
      const hpRatio = Math.max(0, this.hp / this.maxHp);
      const speedMult = this.aiSpeedMult || 1.0;
      const desiredSpeed = this.sinking
        ? 0
        : this.speedMs * speedMult * (0.35 + 0.65 * hpRatio);
      this.currentSpeedMs = THREE.MathUtils.lerp(this.currentSpeedMs, desiredSpeed, dt * 0.65);

      // Gentle patrol heading drift when healthy (unless actively steered by Destroyer AI)
      if (!this.aiControlled) {
        this.heading += this.turnRate * dt * (this.sinking ? 0.1 : 1.0);
      }

      // Advance world position along heading (0 rad = +Z, +PI/2 = +X)
      const fwdX = Math.sin(this.heading);
      const fwdZ = Math.cos(this.heading);
      this.mesh.position.x += fwdX * this.currentSpeedMs * dt;
      this.mesh.position.z += fwdZ * this.currentSpeedMs * dt;

      // Sample ocean waves at bow, stern, port, starboard for realistic ship buoyancy pitch & roll
      const halfL = this.spec.length * 0.36;
      const halfW = this.spec.beam * 0.45;
      const rightX = Math.cos(this.heading);
      const rightZ = -Math.sin(this.heading);

      const px = this.mesh.position.x;
      const pz = this.mesh.position.z;

      const hBow = getWaveHeight(px + fwdX * halfL, pz + fwdZ * halfL, time);
      const hStern = getWaveHeight(px - fwdX * halfL, pz - fwdZ * halfL, time);
      const hCenter = getWaveHeight(px, pz, time);
      const hStar = getWaveHeight(px + rightX * halfW, pz + rightZ * halfW, time);
      const hPort = getWaveHeight(px - rightX * halfW, pz - rightZ * halfW, time);

      const wavePitch = Math.atan2(hStern - hBow, halfL * 2) * 0.65;
      const waveRoll = Math.atan2(hPort - hStar, halfW * 2) * 0.55;

      // Oil Tanker massive-damage cook-off & 3-stage catastrophic cargo explosion sequence
      if (this.spec.id === 'TANKER') {
        if (this.tankerCookoff && !this.sinking) {
          this.tankerCookoffTimer -= dt;
          this.tankerFlareTimer -= dt;
          if (this.tankerFlareTimer <= 0 && effects) {
            this.tankerFlareTimer = 1.35;
            const alongOff = (Math.random() - 0.3) * this.spec.length * 0.45;
            const fx = px + fwdX * alongOff;
            const fz = pz + fwdZ * alongOff;
            const fy = getWaveHeight(fx, fz, time) + this.spec.freeboard + 1.5;
            const camDist = callbacks?.getCamDist ? callbacks.getCamDist(this.mesh.position) : 400;
            effects.spawnTankerCookoffBurst(new THREE.Vector3(fx, fy, fz), camDist);
          }

          if (this.tankerCookoffTimer <= 0) {
            // Uncontrolled oil fires reach main cargo bunkers!
            this.hp = 0;
            this.sinking = true;
            this.triggerTankerCatastrophe();
            if (callbacks?.onCookoffFatal) {
              callbacks.onCookoffFatal(this);
            }
          }
        }

        if (this.catastrophicStage >= 1 && this.catastrophicStage <= 3) {
          this.catastrophicTimer -= dt;
          if (this.catastrophicTimer <= 0 && effects) {
            const camDist = callbacks?.getCamDist ? callbacks.getCamDist(this.mesh.position) : 400;
            if (this.catastrophicStage === 1) {
              // Stage 1: Forward cargo tanks rupture
              const bx = px + fwdX * 36;
              const bz = pz + fwdZ * 36;
              const wy = getWaveHeight(bx, bz, time);
              effects.spawnCatastrophicTankerExplosion(
                new THREE.Vector3(bx, wy + this.spec.freeboard, bz),
                wy,
                1,
                camDist
              );
              if (callbacks?.onBlastShake) callbacks.onBlastShake(camDist, 0.9);
              this.catastrophicStage = 2;
              this.catastrophicTimer = 0.55;
            } else if (this.catastrophicStage === 2) {
              // Stage 2: Aft manifold & pump room rupture
              const bx = px - fwdX * 24;
              const bz = pz - fwdZ * 24;
              const wy = getWaveHeight(bx, bz, time);
              effects.spawnCatastrophicTankerExplosion(
                new THREE.Vector3(bx, wy + this.spec.freeboard, bz),
                wy,
                2,
                camDist
              );
              if (callbacks?.onBlastShake) callbacks.onBlastShake(camDist, 1.15);
              this.catastrophicStage = 3;
              this.catastrophicTimer = 0.6;
            } else if (this.catastrophicStage === 3) {
              // Stage 3: COLOSSAL MAIN CRUDE-OIL BUNKER MUSHROOM CLOUD DETONATION!
              const bx = px + fwdX * 6;
              const bz = pz + fwdZ * 6;
              const wy = getWaveHeight(bx, bz, time);
              effects.spawnCatastrophicTankerExplosion(
                new THREE.Vector3(bx, wy + this.spec.freeboard + 2, bz),
                wy,
                3,
                camDist
              );
              this.secondaryBlastDone = true;

              // Engulf the entire shattered pipeline deck in massive fires
              for (const zDeck of [-38, -14, 10, 34, 54]) {
                this.fires.push({
                  localPos: new THREE.Vector3((Math.random() - 0.5) * 8, this.spec.freeboard + 1.2, zDeck),
                  intensity: 2.3,
                  timer: Math.random() * 0.05,
                });
              }

              // Violent list & accelerated sinking after hull breaks open
              this.sinkTime = Math.max(this.sinkTime, this.sinkDuration * 0.16);
              if (callbacks?.onCatastrophicDetonation) {
                callbacks.onCatastrophicDetonation(this, camDist);
              }
              this.catastrophicStage = 4;
            }
          }
        }
      }

      if (this.sinking) {
        this.sinkTime += dt;
        const p = Math.min(1.0, this.sinkTime / this.sinkDuration);

        // Dramatic progressive roll (capsizing list) + bow/stern plunge + sinking below surface
        const easeP = p * p * (3 - 2 * p);
        this.damageListAngle = THREE.MathUtils.lerp(
          this.targetListAngle,
          this.damageListDir * (0.65 + (this.spec.id === 'CORVETTE' ? 0.45 : 0.25)),
          Math.min(1, p * 1.25)
        );
        this.damagePitchAngle = THREE.MathUtils.lerp(
          this.targetPitchAngle,
          this.sinkPitchDir * 0.36,
          easeP
        );

        // Settle slowly at first as compartments flood, then plunge down
        const totalSubmerge = this.spec.freeboard + this.spec.length * 0.28 + 18;
        this.sinkDepth = Math.pow(p, 1.55) * totalSubmerge;

        // Boiling white foam and air bubbles escaping flooded decks at waterline
        if (effects && Math.random() < 0.65) {
          const randAlong = (Math.random() - 0.5) * this.spec.length * 0.85;
          const wx = px + fwdX * randAlong + (Math.random() - 0.5) * this.spec.beam;
          const wz = pz + fwdZ * randAlong + (Math.random() - 0.5) * this.spec.beam;
          const wy = getWaveHeight(wx, wz, time);
          effects.spawnSinkingFoam(wx, wy, wz, this.spec.beam * 0.45);
        }

        // Secondary magazine/boiler explosion partway through sinking
        if (!this.secondaryBlastDone && p > 0.26) {
          this.secondaryBlastDone = true;
          if (effects) {
            const bx = px + fwdX * (this.sinkPitchDir * this.spec.length * 0.12);
            const bz = pz + fwdZ * (this.sinkPitchDir * this.spec.length * 0.12);
            const by = getWaveHeight(bx, bz, time) + this.spec.freeboard * 0.5;
            effects.spawnSecondaryExplosion(new THREE.Vector3(bx, by, bz), this.spec.beam * 0.9);
          }
        }

        if (p >= 1.0) {
          this.sunk = true;
        }
      } else {
        this.damageListAngle = THREE.MathUtils.lerp(this.damageListAngle, this.targetListAngle, dt * 1.1);
        this.damagePitchAngle = THREE.MathUtils.lerp(this.damagePitchAngle, this.targetPitchAngle, dt * 1.1);
      }

      const avgWaveY = (hBow + hStern + hCenter) / 3;
      this.mesh.position.y = avgWaveY - this.sinkDepth;

      // Apply YXZ Euler so yaw heading comes first, then pitch, then roll list
      this.mesh.rotation.order = 'YXZ';
      this.mesh.rotation.y = this.heading;
      this.mesh.rotation.x = wavePitch + this.damagePitchAngle;
      this.mesh.rotation.z = waveRoll + this.damageListAngle;

      // Emit funnel exhaust smoke & bow/stern wakes when afloat
      if (effects && this.sinkDepth < this.spec.freeboard * 1.1) {
        this.smokeTimer -= dt;
        if (this.smokeTimer <= 0) {
          this.smokeTimer = 0.22;
          for (const localStack of this.smokeStacks) {
            const worldStack = localStack.clone().applyMatrix4(this.mesh.matrixWorld);
            if (worldStack.y > avgWaveY + 0.5) {
              effects.spawnFunnelSmoke(worldStack, this.spec.length > 140 ? 2.4 : 1.4);
            }
          }
        }

        this.wakeTimer -= dt;
        if (this.wakeTimer <= 0 && this.currentSpeedMs > 1.0) {
          this.wakeTimer = 0.11;
          // Bow wave spray
          const bowX = px + fwdX * (this.spec.length * 0.47);
          const bowZ = pz + fwdZ * (this.spec.length * 0.47);
          effects.spawnShipWake(bowX, getWaveHeight(bowX, bowZ, time) + 0.25, bowZ, this.spec.beam * 0.36, true);

          // Churning propeller wash at stern
          const sternX = px - fwdX * (this.spec.length * 0.49);
          const sternZ = pz - fwdZ * (this.spec.length * 0.49);
          effects.spawnShipWake(sternX, getWaveHeight(sternX, sternZ, time) + 0.18, sternZ, this.spec.beam * 0.48, false);
        }
      }

      // Emit continuous fire & thick black oil smoke from every torpedo hit breach still above water!
      if (effects && this.fires.length > 0) {
        for (const fireSite of this.fires) {
          fireSite.timer -= dt;
          if (fireSite.timer <= 0) {
            fireSite.timer = 0.055;
            const worldHit = fireSite.localPos.clone().applyMatrix4(this.mesh.matrixWorld);
            const waterY = getWaveHeight(worldHit.x, worldHit.z, time);
            if (worldHit.y > waterY - 0.8) {
              effects.spawnHullFireAndSmoke(worldHit, fireSite.intensity);
            } else if (!this.sunk && Math.random() < 0.35) {
              // Hissing steam puff when burning breach dips under waves
              effects.spawnSteamPuff(worldHit.x, waterY + 0.3, worldHit.z, fireSite.intensity);
            }
          }
        }
      }
    },
  };

  return entity;
}
