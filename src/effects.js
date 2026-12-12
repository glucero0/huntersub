import * as THREE from 'three';
import { createSoftParticleTexture } from './textures.js';
import { getWaveHeight } from './ocean.js';

export class EffectsManager {
  constructor(scene, soundEngine) {
    this.scene = scene;
    this.sound = soundEngine;

    this.particles = [];
    this.debris = [];
    this.flashes = [];
    this.shockwaves = [];
    this.blastDomes = [];
    this.seaFires = [];

    this.texSmoke = createSoftParticleTexture('smoke');
    this.texFire = createSoftParticleTexture('fire');
    this.texRing = createSoftParticleTexture('ring');
    this.texScorch = createSoftParticleTexture('scorch');

    // Shared geometries for debris & water rings
    this.ringGeo = new THREE.PlaneGeometry(1, 1);
    this.ringGeo.rotateX(-Math.PI * 0.5);

    this.debrisGeo = new THREE.BoxGeometry(0.9, 0.25, 1.4);
    this.debrisMat = new THREE.MeshStandardMaterial({
      color: '#23272c',
      emissive: '#551a00',
      emissiveIntensity: 0.6,
      roughness: 0.7,
      metalness: 0.5,
    });
  }

  addSprite({
    pos,
    vel,
    size = 3,
    endSize = 10,
    color = '#ffffff',
    endColor = null,
    opacity = 0.8,
    life = 2.0,
    gravity = 0,
    drag = 0.98,
    additive = false,
    tex = null,
    stickToWater = false,
    waterOffset = 0.16,
  }) {
    // Cap particle count gracefully for smooth 60fps even during huge tanker blasts
    if (this.particles.length > 2200) {
      const oldest = this.particles.shift();
      this.scene.remove(oldest.sprite);
      oldest.sprite.material.dispose();
    }

    const mat = new THREE.SpriteMaterial({
      map: tex || this.texSmoke,
      color: new THREE.Color(color),
      transparent: true,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    mat.rotation = Math.random() * Math.PI * 2;

    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.set(size, size, 1);
    this.scene.add(sprite);

    this.particles.push({
      sprite,
      vel: vel.clone(),
      startSize: size,
      endSize,
      startColor: new THREE.Color(color),
      endColor: endColor ? new THREE.Color(endColor) : null,
      baseOpacity: opacity,
      age: 0,
      life,
      gravity,
      drag,
      stickToWater,
      waterOffset,
      rotSpeed: (Math.random() - 0.5) * 1.1,
    });
  }

  spawnWaterRing(x, y, z, startRadius = 2, endRadius = 35, life = 1.8, opacity = 0.85) {
    const mat = new THREE.MeshBasicMaterial({
      map: this.texRing,
      color: '#eef8ff',
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(x, y + 0.22, z);
    mesh.scale.set(startRadius, 1, startRadius);
    this.scene.add(mesh);

    this.shockwaves.push({
      mesh,
      startRadius,
      endRadius,
      baseOpacity: opacity,
      age: 0,
      life,
    });
  }

  // Visible foamy bubble wake behind running torpedo (tightly centered on torpedo track)
  spawnTorpedoTrail(x, waterY, z, dirX, dirZ) {
    // Dense bright white surface cavitation foam puff
    this.addSprite({
      pos: new THREE.Vector3(
        x + (Math.random() - 0.5) * 0.22,
        waterY + 0.22,
        z + (Math.random() - 0.5) * 0.22
      ),
      vel: new THREE.Vector3(
        -dirX * 1.4 + (Math.random() - 0.5) * 0.25,
        0.1,
        -dirZ * 1.4 + (Math.random() - 0.5) * 0.25
      ),
      size: 2.2,
      endSize: 6.8,
      color: '#f2fbff',
      endColor: '#b9dce8',
      opacity: 0.9,
      life: 4.4,
      drag: 0.92,
      stickToWater: true,
      waterOffset: 0.2,
    });

    // Fine surface spray mist kicked up above the wake so trail pops cleanly at range
    if (Math.random() < 0.65) {
      this.addSprite({
        pos: new THREE.Vector3(x, waterY + 0.5, z),
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 0.5,
          1.3 + Math.random() * 1.0,
          (Math.random() - 0.5) * 0.5
        ),
        size: 1.4,
        endSize: 3.6,
        color: '#ffffff',
        opacity: 0.55,
        life: 0.9,
        gravity: 3.8,
        drag: 0.96,
      });
    }
  }

  spawnShipWake(x, y, z, width = 5, isBow = false) {
    this.addSprite({
      pos: new THREE.Vector3(
        x + (Math.random() - 0.5) * width * 0.5,
        y,
        z + (Math.random() - 0.5) * width * 0.5
      ),
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 1.5,
        isBow ? 1.2 : 0.05,
        (Math.random() - 0.5) * 1.5
      ),
      size: width * (isBow ? 0.55 : 0.75),
      endSize: width * (isBow ? 1.5 : 2.4),
      color: '#e5f4fa',
      opacity: isBow ? 0.45 : 0.36,
      life: isBow ? 1.3 : 3.2,
      gravity: isBow ? 2.6 : 0,
      stickToWater: !isBow,
      waterOffset: 0.14,
    });
  }

  spawnFunnelSmoke(worldPos, scale = 1.6) {
    this.addSprite({
      pos: worldPos.clone(),
      vel: new THREE.Vector3(
        1.2 + (Math.random() - 0.5) * 0.8,
        3.0 + Math.random() * 1.4,
        -0.6 + (Math.random() - 0.5) * 0.8
      ),
      size: 1.8 * scale,
      endSize: 9.5 * scale,
      color: '#4c5258',
      endColor: '#7b838a',
      opacity: 0.34,
      life: 4.5,
      drag: 0.99,
    });
  }

  // Full dramatic torpedo impact explosion: fireball, towering water plume, shockwave ring & flying hull debris
  spawnTorpedoExplosion(hitPos, waterY, camDist = 300) {
    if (this.sound) {
      this.sound.playExplosion(camDist, false);
    }

    // 1. Dynamic orange point light flash
    const light = new THREE.PointLight('#ff9a3c', 4500, 260, 1.6);
    light.position.copy(hitPos).add(new THREE.Vector3(0, 4, 0));
    this.scene.add(light);
    this.flashes.push({ light, age: 0, life: 0.65, maxIntensity: 4500 });

    // 2. Expanding ocean shockwave rings
    this.spawnWaterRing(hitPos.x, waterY, hitPos.z, 4, 68, 1.9, 0.92);
    this.spawnWaterRing(hitPos.x, waterY, hitPos.z, 2, 42, 2.6, 0.65);

    // 3. Blinding core fireball burst
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 18;
      this.addSprite({
        pos: hitPos.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * 4,
          1 + Math.random() * 4,
          (Math.random() - 0.5) * 4
        )),
        vel: new THREE.Vector3(
          Math.cos(angle) * spd,
          6 + Math.random() * 18,
          Math.sin(angle) * spd
        ),
        size: 7 + Math.random() * 6,
        endSize: 24 + Math.random() * 14,
        color: '#fff4c2',
        endColor: '#e03c00',
        opacity: 0.96,
        life: 0.75 + Math.random() * 0.55,
        drag: 0.92,
        additive: true,
        tex: this.texFire,
      });
    }

    // 4. Towering white naval torpedo water geyser column (shoots 35-55m skyward!)
    for (let i = 0; i < 28; i++) {
      const frac = i / 28;
      const spread = (Math.random() - 0.5) * 9;
      const spreadZ = (Math.random() - 0.5) * 9;
      this.addSprite({
        pos: new THREE.Vector3(hitPos.x + spread * 0.3, waterY + 1.0, hitPos.z + spreadZ * 0.3),
        vel: new THREE.Vector3(
          spread * 1.3,
          20 + frac * 34 + Math.random() * 8,
          spreadZ * 1.3
        ),
        size: 5 + (1 - frac) * 6,
        endSize: 18 + frac * 14,
        color: '#f5fbff',
        endColor: '#c9e0ec',
        opacity: 0.85,
        life: 2.0 + Math.random() * 1.1,
        gravity: 21.0,
        drag: 0.985,
      });
    }

    // 5. Dense black explosion smoke cloud lingering above blast
    for (let i = 0; i < 16; i++) {
      this.addSprite({
        pos: hitPos.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * 6,
          3 + Math.random() * 6,
          (Math.random() - 0.5) * 6
        )),
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          7 + Math.random() * 11,
          (Math.random() - 0.5) * 10
        ),
        size: 8,
        endSize: 32,
        color: '#1b1d20',
        endColor: '#35393e',
        opacity: 0.82,
        life: 3.4 + Math.random() * 1.6,
        drag: 0.95,
      });
    }

    // 6. Flying burning steel hull debris chunks that arc and splash into sea
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      mesh.position.copy(hitPos).add(new THREE.Vector3(0, 2.5, 0));
      const sc = 0.6 + Math.random() * 1.4;
      mesh.scale.set(sc, sc, sc);
      this.scene.add(mesh);

      const ang = Math.random() * Math.PI * 2;
      const hSpd = 10 + Math.random() * 24;
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(ang) * hSpd,
          16 + Math.random() * 22,
          Math.sin(ang) * hSpd
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9
        ),
        age: 0,
        life: 4.0,
        trailTimer: 0,
      });
    }
  }

  spawnSecondaryExplosion(worldPos, radius = 14) {
    if (this.sound) {
      this.sound.playExplosion(350, true);
    }

    const light = new THREE.PointLight('#ff7722', 3200, 220, 1.6);
    light.position.copy(worldPos).add(new THREE.Vector3(0, 5, 0));
    this.scene.add(light);
    this.flashes.push({ light, age: 0, life: 0.8, maxIntensity: 3200 });

    for (let i = 0; i < 16; i++) {
      this.addSprite({
        pos: worldPos.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * radius * 0.6,
          Math.random() * 4,
          (Math.random() - 0.5) * radius * 0.6
        )),
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          9 + Math.random() * 16,
          (Math.random() - 0.5) * 14
        ),
        size: 8,
        endSize: 28,
        color: '#ffe29a',
        endColor: '#c92a00',
        opacity: 0.95,
        life: 1.0 + Math.random() * 0.5,
        drag: 0.93,
        additive: true,
        tex: this.texFire,
      });
    }
  }

  // Volatile pressurized fuel-manifold eruption when an Oil Tanker is critically damaged
  spawnTankerCookoffBurst(worldPos, camDist = 400) {
    if (this.sound) {
      this.sound.playExplosion(camDist * 1.15, false);
    }

    const light = new THREE.PointLight('#ff8822', 5200, 320, 1.5);
    light.position.copy(worldPos).add(new THREE.Vector3(0, 8, 0));
    this.scene.add(light);
    this.flashes.push({ light, age: 0, life: 0.7, maxIntensity: 5200 });

    for (let i = 0; i < 14; i++) {
      this.addSprite({
        pos: worldPos.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * 6,
          Math.random() * 3,
          (Math.random() - 0.5) * 6
        )),
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 12,
          18 + Math.random() * 24,
          (Math.random() - 0.5) * 12
        ),
        size: 7 + Math.random() * 5,
        endSize: 26 + Math.random() * 12,
        color: '#fff2b2',
        endColor: '#d92e00',
        opacity: 0.95,
        life: 0.9 + Math.random() * 0.45,
        drag: 0.94,
        additive: true,
        tex: this.texFire,
      });
    }
  }

  // Multi-stage colossal crude-oil cargo detonation & mushroom cloud for Heavy Oil Tankers
  spawnCatastrophicTankerExplosion(worldPos, waterY, stage = 3, camDist = 400) {
    if (stage < 3) {
      // Stages 1 & 2: Massive rolling fore/aft cargo tank ruptures leading into the main blast
      if (this.sound) {
        this.sound.playExplosion(camDist, true);
      }

      const light = new THREE.PointLight('#ff8c2a', 9500, 520, 1.5);
      light.position.copy(worldPos).add(new THREE.Vector3(0, 12, 0));
      this.scene.add(light);
      this.flashes.push({ light, age: 0, life: 1.0, maxIntensity: 9500 });

      this.spawnWaterRing(worldPos.x, waterY, worldPos.z, 8, 95, 2.2, 0.9);

      for (let i = 0; i < 24; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 8 + Math.random() * 24;
        this.addSprite({
          pos: worldPos.clone().add(new THREE.Vector3(
            (Math.random() - 0.5) * 14,
            2 + Math.random() * 6,
            (Math.random() - 0.5) * 14
          )),
          vel: new THREE.Vector3(Math.cos(ang) * spd, 14 + Math.random() * 28, Math.sin(ang) * spd),
          size: 12 + Math.random() * 8,
          endSize: 42 + Math.random() * 20,
          color: '#fff6c8',
          endColor: '#d92800',
          opacity: 0.96,
          life: 1.2 + Math.random() * 0.7,
          drag: 0.93,
          additive: true,
          tex: this.texFire,
        });
      }

      for (let i = 0; i < 12; i++) {
        const mesh = new THREE.Mesh(this.debrisGeo, this.debrisMat);
        mesh.position.copy(worldPos).add(new THREE.Vector3(0, 4, 0));
        const sc = 1.0 + Math.random() * 1.8;
        mesh.scale.set(sc, sc, sc);
        this.scene.add(mesh);
        const ang = Math.random() * Math.PI * 2;
        const hSpd = 16 + Math.random() * 30;
        this.debris.push({
          mesh,
          vel: new THREE.Vector3(Math.cos(ang) * hSpd, 22 + Math.random() * 26, Math.sin(ang) * hSpd),
          rotVel: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10),
          age: 0,
          life: 5.0,
          trailTimer: 0,
        });
      }
      return;
    }

    // STAGE 3: COLOSSAL MAIN CRUDE-OIL BUNKER DETONATION & RISING MUSHROOM CLOUD!
    if (this.sound) {
      this.sound.playCatastrophicExplosion(camDist);
    }

    // 1. Horizon-lighting dynamic orange flash
    const megaLight = new THREE.PointLight('#ff9436', 32000, 1400, 1.35);
    megaLight.position.copy(worldPos).add(new THREE.Vector3(0, 28, 0));
    this.scene.add(megaLight);
    this.flashes.push({ light: megaLight, age: 0, life: 2.6, maxIntensity: 32000 });

    // 2. 3D Expanding Fireball Core Hemisphere + Supersonic Wilson-Cloud Shockwave Dome
    const coreDomeGeo = new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const coreDomeMat = new THREE.MeshBasicMaterial({
      color: '#ffd984',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const coreDome = new THREE.Mesh(coreDomeGeo, coreDomeMat);
    coreDome.position.set(worldPos.x, waterY, worldPos.z);
    this.scene.add(coreDome);
    this.blastDomes.push({
      mesh: coreDome,
      startRadius: 8,
      endRadius: 72,
      baseOpacity: 0.92,
      age: 0,
      life: 1.05,
    });

    const shockDomeGeo = new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const shockDomeMat = new THREE.MeshBasicMaterial({
      color: '#eef8ff',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shockDome = new THREE.Mesh(shockDomeGeo, shockDomeMat);
    shockDome.position.set(worldPos.x, waterY, worldPos.z);
    this.scene.add(shockDome);
    this.blastDomes.push({
      mesh: shockDome,
      startRadius: 14,
      endRadius: 215,
      baseOpacity: 0.55,
      age: 0,
      life: 1.45,
    });

    // 3. Concentric supersonic ocean surface shockwave rings (up to 250m radius!)
    this.spawnWaterRing(worldPos.x, waterY, worldPos.z, 12, 245, 2.8, 0.96);
    this.spawnWaterRing(worldPos.x, waterY, worldPos.z, 8, 165, 3.6, 0.78);
    this.spawnWaterRing(worldPos.x, waterY, worldPos.z, 5, 105, 4.4, 0.62);

    // 4. Searing base & rising fiery mushroom stem
    for (let i = 0; i < 32; i++) {
      const frac = i / 32;
      const ang = Math.random() * Math.PI * 2;
      const rad = (1 - frac * 0.5) * (6 + Math.random() * 24);
      this.addSprite({
        pos: new THREE.Vector3(
          worldPos.x + Math.cos(ang) * rad,
          waterY + 4 + frac * 34,
          worldPos.z + Math.sin(ang) * rad
        ),
        vel: new THREE.Vector3(
          Math.cos(ang) * (4 + Math.random() * 10),
          20 + frac * 32 + Math.random() * 14,
          Math.sin(ang) * (4 + Math.random() * 10)
        ),
        size: 20 + Math.random() * 14,
        endSize: 56 + Math.random() * 24,
        color: '#fff9d6',
        endColor: '#e03500',
        opacity: 0.96,
        life: 1.6 + Math.random() * 1.1,
        drag: 0.955,
        additive: true,
        tex: this.texFire,
      });
    }

    // 5. Towering expanding fiery Mushroom Cloud Cap (billowing 80m - 135m into the sky!)
    for (let i = 0; i < 38; i++) {
      const ang = (i / 38) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const outSpd = 14 + Math.random() * 24;
      this.addSprite({
        pos: new THREE.Vector3(
          worldPos.x + Math.cos(ang) * (6 + Math.random() * 12),
          waterY + 24 + Math.random() * 18,
          worldPos.z + Math.sin(ang) * (6 + Math.random() * 12)
        ),
        vel: new THREE.Vector3(
          Math.cos(ang) * outSpd,
          36 + Math.random() * 24,
          Math.sin(ang) * outSpd
        ),
        size: 24 + Math.random() * 12,
        endSize: 78 + Math.random() * 28,
        color: '#ffe394',
        endColor: '#b81d00',
        opacity: 0.94,
        life: 2.3 + Math.random() * 1.3,
        drag: 0.945,
        additive: true,
        tex: this.texFire,
      });
    }

    // 6. Enormous lingering pitch-black boiling crude-oil mushroom smoke cloud
    for (let i = 0; i < 36; i++) {
      const ang = Math.random() * Math.PI * 2;
      const outSpd = 8 + Math.random() * 22;
      const high = i % 2 === 0;
      this.addSprite({
        pos: new THREE.Vector3(
          worldPos.x + (Math.random() - 0.5) * 28,
          waterY + (high ? 32 : 10) + Math.random() * 20,
          worldPos.z + (Math.random() - 0.5) * 28
        ),
        vel: new THREE.Vector3(
          Math.cos(ang) * outSpd + 1.5,
          (high ? 26 : 14) + Math.random() * 18,
          Math.sin(ang) * outSpd
        ),
        size: 24 + Math.random() * 14,
        endSize: 88 + Math.random() * 36,
        color: '#141518',
        endColor: '#292d33',
        opacity: 0.88,
        life: 8.5 + Math.random() * 4.0,
        drag: 0.965,
      });
    }

    // 7. Massive 80-meter displaced ocean water plumes flanking the tanker blast
    for (let i = 0; i < 34; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rOff = 12 + Math.random() * 26;
      this.addSprite({
        pos: new THREE.Vector3(
          worldPos.x + Math.cos(ang) * rOff,
          waterY + 1.5,
          worldPos.z + Math.sin(ang) * rOff
        ),
        vel: new THREE.Vector3(
          Math.cos(ang) * (8 + Math.random() * 12),
          32 + Math.random() * 42,
          Math.sin(ang) * (8 + Math.random() * 12)
        ),
        size: 10 + Math.random() * 6,
        endSize: 32 + Math.random() * 16,
        color: '#f2faff',
        endColor: '#bed7e5',
        opacity: 0.82,
        life: 2.8 + Math.random() * 1.2,
        gravity: 20.0,
        drag: 0.985,
      });
    }

    // 8. Rain of 34 huge burning hull plates & flaming pipeline debris across 200m radius
    for (let i = 0; i < 34; i++) {
      const mesh = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      mesh.position.copy(worldPos).add(new THREE.Vector3(
        (Math.random() - 0.5) * 30,
        6 + Math.random() * 8,
        (Math.random() - 0.5) * 30
      ));
      const sc = 1.4 + Math.random() * 2.8;
      mesh.scale.set(sc, sc, sc);
      this.scene.add(mesh);

      const ang = Math.random() * Math.PI * 2;
      const hSpd = 22 + Math.random() * 48;
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * hSpd, 28 + Math.random() * 38, Math.sin(ang) * hSpd),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 11, (Math.random() - 0.5) * 11, (Math.random() - 0.5) * 11),
        age: 0,
        life: 6.5,
        trailTimer: 0,
      });
    }

    // 9. Burning crude-oil slick patches floating right on the ocean waves around the shattered tanker!
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const dist = 14 + Math.random() * 42;
      this.seaFires.push({
        x: worldPos.x + Math.cos(ang) * dist,
        z: worldPos.z + Math.sin(ang) * dist,
        intensity: 1.2 + Math.random() * 0.7,
        age: 0,
        life: 16 + Math.random() * 9,
        timer: Math.random() * 0.08,
      });
    }
  }

  // Attaches permanent visible 3D hull breach crater, twisted hull plating & glowing embers to the struck ship
  attachHullBreachMesh(ship, worldHitPos) {
    ship.mesh.updateMatrixWorld(true);
    const invMat = ship.mesh.matrixWorld.clone().invert();
    const localHit = worldHitPos.clone().applyMatrix4(invMat);

    // Clamp vertical position onto visible freeboard / waterline belt so player sees clear hull hole & fire
    localHit.y = THREE.MathUtils.clamp(localHit.y, 1.1, ship.spec.freeboard * 0.85);

    // Push slightly outward to the struck side of the hull
    const side = localHit.x >= 0 ? 1 : -1;
    const breachGroup = new THREE.Group();
    breachGroup.position.copy(localHit);

    // Scorch decal quad facing outward from port/starboard side
    const scorchMat = new THREE.MeshBasicMaterial({
      map: this.texScorch,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const craterSize = Math.min(11, Math.max(5.5, ship.spec.freeboard * 1.15));
    const scorchPlane = new THREE.Mesh(new THREE.PlaneGeometry(craterSize * 1.4, craterSize), scorchMat);
    scorchPlane.rotation.y = side * Math.PI * 0.5;
    scorchPlane.position.x = side * 0.32;
    breachGroup.add(scorchPlane);

    // Dark jagged 3D breach cavity box + glowing red-orange burning interior core
    const cavityMat = new THREE.MeshBasicMaterial({ color: '#090808' });
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, craterSize * 0.42, craterSize * 0.58),
      cavityMat
    );
    cavity.position.x = side * 0.05;
    breachGroup.add(cavity);

    const emberMat = new THREE.MeshBasicMaterial({ color: '#ff5900' });
    const emberCore = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, craterSize * 0.24, craterSize * 0.36),
      emberMat
    );
    emberCore.position.x = side * 0.14;
    breachGroup.add(emberCore);

    // Twisted peeled-back charred hull steel shards around the hole
    const shardMat = new THREE.MeshStandardMaterial({
      color: '#1b1d20',
      roughness: 0.85,
      metalness: 0.4,
    });
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const shard = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.3, 1.8), shardMat);
      shard.position.set(
        side * 0.45,
        Math.sin(ang) * craterSize * 0.24,
        Math.cos(ang) * craterSize * 0.32
      );
      shard.rotation.set(ang, side * 0.45, Math.cos(ang) * 0.5);
      breachGroup.add(shard);
    }

    ship.mesh.add(breachGroup);

    // Register persistent fire & thick black oil smoke emitter on the ship
    const fireAnchor = localHit.clone();
    fireAnchor.x += side * 0.6;
    fireAnchor.y += 0.6;
    ship.fires.push({
      localPos: fireAnchor,
      intensity: ship.spec.length > 130 ? 1.45 : 1.0,
      timer: 0,
    });

    // Also ignite a deck fire slightly topside if ship is badly wounded
    if (ship.hp < ship.maxHp) {
      const deckFirePos = new THREE.Vector3(
        localHit.x * 0.35,
        ship.spec.freeboard + 0.8,
        localHit.z + (Math.random() - 0.5) * 6
      );
      ship.fires.push({
        localPos: deckFirePos,
        intensity: ship.spec.length > 130 ? 1.6 : 1.1,
        timer: 0.02,
      });
    }
  }

  // Continuous burning hull flames & towering black smoke column
  spawnHullFireAndSmoke(worldPos, intensity = 1.0) {
    // Flickering bright flame tongue
    this.addSprite({
      pos: worldPos.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 1.8 * intensity,
        Math.random() * 1.2,
        (Math.random() - 0.5) * 1.8 * intensity
      )),
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 2.2,
        4.5 + Math.random() * 4.5 * intensity,
        (Math.random() - 0.5) * 2.2
      ),
      size: (2.8 + Math.random() * 1.8) * intensity,
      endSize: 0.8 * intensity,
      color: '#ffdf7a',
      endColor: '#d92b00',
      opacity: 0.9,
      life: 0.55 + Math.random() * 0.35,
      drag: 0.96,
      additive: true,
      tex: this.texFire,
    });

    // Rising thick black oil smoke column visible across the horizon
    if (Math.random() < 0.7) {
      this.addSprite({
        pos: worldPos.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * 2.0,
          2.2 * intensity,
          (Math.random() - 0.5) * 2.0
        )),
        vel: new THREE.Vector3(
          1.6 + (Math.random() - 0.5) * 2.0,
          7.0 + Math.random() * 3.8,
          -0.8 + (Math.random() - 0.5) * 2.0
        ),
        size: 3.8 * intensity,
        endSize: 22.0 * intensity,
        color: '#181a1d',
        endColor: '#2d3238',
        opacity: 0.72,
        life: 4.8 + Math.random() * 1.8,
        drag: 0.992,
      });
    }
  }

  spawnSteamPuff(x, y, z, intensity = 1.0) {
    this.addSprite({
      pos: new THREE.Vector3(x, y, z),
      vel: new THREE.Vector3((Math.random() - 0.5) * 2, 5 + Math.random() * 4, (Math.random() - 0.5) * 2),
      size: 3.0 * intensity,
      endSize: 12.0 * intensity,
      color: '#e8eff4',
      opacity: 0.6,
      life: 2.2,
      drag: 0.97,
    });
  }

  spawnSinkingFoam(x, y, z, spread = 5) {
    this.addSprite({
      pos: new THREE.Vector3(x, y + 0.2, z),
      vel: new THREE.Vector3((Math.random() - 0.5) * 2, 0.2, (Math.random() - 0.5) * 2),
      size: spread * 0.6,
      endSize: spread * 2.0,
      color: '#eef9ff',
      opacity: 0.55,
      life: 2.8,
      stickToWater: true,
      waterOffset: 0.18,
    });
  }

  // Destroyer main battery muzzle flash & smoke puff when shelling periscope
  spawnGunMuzzleFlash(worldPos, dirX, dirZ) {
    const light = new THREE.PointLight('#ffae42', 1800, 140, 1.8);
    light.position.copy(worldPos);
    this.scene.add(light);
    this.flashes.push({ light, age: 0, life: 0.22, maxIntensity: 1800 });

    for (let i = 0; i < 6; i++) {
      this.addSprite({
        pos: worldPos.clone(),
        vel: new THREE.Vector3(
          dirX * (8 + Math.random() * 10) + (Math.random() - 0.5) * 4,
          2 + Math.random() * 5,
          dirZ * (8 + Math.random() * 10) + (Math.random() - 0.5) * 4
        ),
        size: 3.2,
        endSize: 9.5,
        color: '#fff2b8',
        endColor: '#d9480f',
        opacity: 0.92,
        life: 0.35 + Math.random() * 0.2,
        drag: 0.9,
        additive: true,
        tex: this.texFire,
      });
    }

    this.addSprite({
      pos: worldPos.clone(),
      vel: new THREE.Vector3(dirX * 5, 3.5, dirZ * 5),
      size: 4,
      endSize: 16,
      color: '#767d85',
      endColor: '#a4abb3',
      opacity: 0.5,
      life: 2.0,
      drag: 0.95,
    });
  }

  // Tall white water geyser when destroyer shell or depth charge erupts near submarine
  spawnDepthChargePlume(x, waterY, z, scale = 1.0) {
    this.spawnWaterRing(x, waterY, z, 2.5 * scale, 42 * scale, 1.8, 0.88);
    this.spawnWaterRing(x, waterY, z, 1.5 * scale, 24 * scale, 2.3, 0.6);

    for (let i = 0; i < 20; i++) {
      const frac = i / 20;
      const spreadX = (Math.random() - 0.5) * 6 * scale;
      const spreadZ = (Math.random() - 0.5) * 6 * scale;
      this.addSprite({
        pos: new THREE.Vector3(x + spreadX * 0.3, waterY + 0.6, z + spreadZ * 0.3),
        vel: new THREE.Vector3(
          spreadX * 1.2,
          (18 + frac * 26 + Math.random() * 7) * scale,
          spreadZ * 1.2
        ),
        size: (4 + (1 - frac) * 5) * scale,
        endSize: (14 + frac * 12) * scale,
        color: '#f2faff',
        endColor: '#bfd9e8',
        opacity: 0.85,
        life: 1.7 + Math.random() * 0.9,
        gravity: 20.0,
        drag: 0.985,
      });
    }
  }

  update(dt, time) {
    // Update sprite particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }

      const t = p.age / p.life;
      p.vel.y -= p.gravity * dt;
      const damp = Math.pow(p.drag, dt * 60);
      p.vel.multiplyScalar(damp);
      p.sprite.position.addScaledVector(p.vel, dt);

      if (p.stickToWater) {
        p.sprite.position.y = getWaveHeight(p.sprite.position.x, p.sprite.position.z, time) + p.waterOffset;
      }

      const curSize = THREE.MathUtils.lerp(p.startSize, p.endSize, t);
      p.sprite.scale.set(curSize, curSize, 1);
      p.sprite.material.rotation += p.rotSpeed * dt;

      if (p.endColor) {
        p.sprite.material.color.copy(p.startColor).lerp(p.endColor, t);
      }

      // Smooth fade-in and fade-out
      const fadeIn = Math.min(1.0, t * 8.0);
      const fadeOut = 1.0 - t * t;
      p.sprite.material.opacity = p.baseOpacity * fadeIn * fadeOut;
    }

    // Update water shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.life) {
        this.scene.remove(sw.mesh);
        sw.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = sw.age / sw.life;
      const ease = 1 - Math.pow(1 - t, 2.2);
      const r = THREE.MathUtils.lerp(sw.startRadius, sw.endRadius, ease);
      sw.mesh.scale.set(r, 1, r);
      sw.mesh.position.y = getWaveHeight(sw.mesh.position.x, sw.mesh.position.z, time) + 0.24;
      sw.mesh.material.opacity = sw.baseOpacity * (1 - t);
    }

    // Update 3D blast domes / Wilson condensation shockwaves
    for (let i = this.blastDomes.length - 1; i >= 0; i--) {
      const bd = this.blastDomes[i];
      bd.age += dt;
      if (bd.age >= bd.life) {
        this.scene.remove(bd.mesh);
        bd.mesh.geometry.dispose();
        bd.mesh.material.dispose();
        this.blastDomes.splice(i, 1);
        continue;
      }
      const t = bd.age / bd.life;
      const ease = 1 - Math.pow(1 - t, 2.4);
      const r = THREE.MathUtils.lerp(bd.startRadius, bd.endRadius, ease);
      bd.mesh.scale.set(r, r * 0.82, r);
      bd.mesh.material.opacity = bd.baseOpacity * Math.pow(1 - t, 1.5);
    }

    // Update floating burning crude-oil slick patches on the ocean surface
    for (let i = this.seaFires.length - 1; i >= 0; i--) {
      const sf = this.seaFires[i];
      sf.age += dt;
      if (sf.age >= sf.life) {
        this.seaFires.splice(i, 1);
        continue;
      }
      sf.timer -= dt;
      if (sf.timer <= 0) {
        sf.timer = 0.085;
        const fade = 1.0 - sf.age / sf.life;
        const wy = getWaveHeight(sf.x, sf.z, time);
        this.spawnHullFireAndSmoke(new THREE.Vector3(sf.x, wy + 0.35, sf.z), sf.intensity * (0.45 + 0.55 * fade));
      }
    }

    // Update explosion light flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const fl = this.flashes[i];
      fl.age += dt;
      if (fl.age >= fl.life) {
        this.scene.remove(fl.light);
        this.flashes.splice(i, 1);
        continue;
      }
      const t = fl.age / fl.life;
      fl.light.intensity = fl.maxIntensity * Math.pow(1 - t, 2.5);
    }

    // Update flying debris chunks
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      d.vel.y -= 24.0 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;

      d.trailTimer -= dt;
      if (d.trailTimer <= 0) {
        d.trailTimer = 0.05;
        this.addSprite({
          pos: d.mesh.position.clone(),
          vel: new THREE.Vector3(0, 1.5, 0),
          size: 1.4,
          endSize: 4.5,
          color: '#2c3035',
          opacity: 0.55,
          life: 1.1,
        });
      }

      const waterY = getWaveHeight(d.mesh.position.x, d.mesh.position.z, time);
      if (d.mesh.position.y <= waterY || d.age >= d.life) {
        if (d.mesh.position.y <= waterY) {
          // Splash plume when debris hits water
          this.spawnWaterRing(d.mesh.position.x, waterY, d.mesh.position.z, 0.8, 7.0, 0.9, 0.65);
          this.addSprite({
            pos: new THREE.Vector3(d.mesh.position.x, waterY + 0.5, d.mesh.position.z),
            vel: new THREE.Vector3(0, 7, 0),
            size: 2.2,
            endSize: 5.5,
            color: '#f0faff',
            opacity: 0.75,
            life: 0.8,
            gravity: 14,
          });
        }
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }
  }
}

/**
 * Creates a physical 3D torpedo projectile with contra-rotating tail screw and red warhead
 */
export function createTorpedoProjectile(originPos, bearingRad) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#39424a',
    roughness: 0.35,
    metalness: 0.75,
  });
  const warheadMat = new THREE.MeshStandardMaterial({
    color: '#b83227',
    roughness: 0.4,
    metalness: 0.4,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#c9a23f',
    roughness: 0.3,
    metalness: 0.85,
  });

  // Main cylindrical torpedo body (6.2m long)
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 4.6, 12), bodyMat);
  tube.rotation.x = Math.PI * 0.5;
  group.add(tube);

  // Red hemispherical warhead nose (+Z forward)
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), warheadMat);
  nose.scale.set(1, 1, 1.8);
  nose.position.z = 2.3;
  group.add(nose);

  // Tail cone & cruciform guide fins (-Z aft)
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.32, 1.2, 10), bodyMat);
  tail.rotation.x = Math.PI * 0.5;
  tail.position.z = -2.9;
  group.add(tail);

  const fin1 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.75), bodyMat);
  fin1.position.z = -3.0;
  group.add(fin1);

  const fin2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.95, 0.75), bodyMat);
  fin2.position.z = -3.0;
  group.add(fin2);

  const prop = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.08), brassMat);
  prop.position.z = -3.55;
  group.add(prop);

  // Bright surface cavitation wake ribbon attached directly behind torpedo so trail is ultra clear immediately
  const wakeGeo = new THREE.PlaneGeometry(2.4, 22);
  wakeGeo.rotateX(-Math.PI * 0.5);
  wakeGeo.translate(0, 0, -11.5);
  const wakeMat = new THREE.MeshBasicMaterial({
    map: createSoftParticleTexture('smoke'),
    color: '#f2fbff',
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const wakeRibbon = new THREE.Mesh(wakeGeo, wakeMat);
  wakeRibbon.position.y = 0.48;
  group.add(wakeRibbon);

  group.position.copy(originPos);
  group.rotation.y = bearingRad;

  const dirX = Math.sin(bearingRad);
  const dirZ = Math.cos(bearingRad);

  return {
    mesh: group,
    prop,
    wakeRibbon,
    dirX,
    dirZ,
    bearingRad,
    speed: 64.0, // Fast naval torpedo speed so trail streaks briskly straight ahead of sub
    distanceTraveled: 0,
    maxRange: 2800,
    trailTimer: 0,
    alive: true,

    update(dt, time, effects) {
      if (!this.alive) return;

      const step = this.speed * dt;
      this.mesh.position.x += this.dirX * step;
      this.mesh.position.z += this.dirZ * step;
      this.distanceTraveled += step;

      const waterY = getWaveHeight(this.mesh.position.x, this.mesh.position.z, time);
      // Run just beneath wave surface so wake ribbon & foamy bubble trail ride the top of the waves
      this.mesh.position.y = waterY - 0.32;
      this.prop.rotation.z += dt * 42;

      this.trailTimer -= dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = 0.032;
        effects.spawnTorpedoTrail(
          this.mesh.position.x - this.dirX * 2.2,
          waterY,
          this.mesh.position.z - this.dirZ * 2.2,
          this.dirX,
          this.dirZ
        );
      }

      if (this.distanceTraveled >= this.maxRange) {
        this.alive = false;
      }
    },
  };
}
