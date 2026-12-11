import * as THREE from 'three';

// Shared wave parameters used both in GPU ocean shader and CPU buoyancy sampling
const WAVES = [
  { dirX: 0.82, dirZ: 0.57, amp: 0.62, freq: 0.032, speed: 1.35 },
  { dirX: -0.45, dirZ: 0.89, amp: 0.42, freq: 0.054, speed: 1.75 },
  { dirX: 0.94, dirZ: -0.34, amp: 0.24, freq: 0.095, speed: 2.3 },
  { dirX: -0.71, dirZ: -0.70, amp: 0.14, freq: 0.16, speed: 2.9 },
];

export function getWaveHeight(x, z, time) {
  let h = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i];
    const phase = (x * w.dirX + z * w.dirZ) * w.freq + time * w.speed;
    h += Math.sin(phase) * w.amp;
  }
  return h;
}

export function getWaveSlope(x, z, time, sampleDist = 2.5) {
  const hL = getWaveHeight(x - sampleDist, z, time);
  const hR = getWaveHeight(x + sampleDist, z, time);
  const hB = getWaveHeight(x, z - sampleDist, time);
  const hF = getWaveHeight(x, z + sampleDist, time);
  return {
    dhdX: (hR - hL) / (2 * sampleDist),
    dhdZ: (hF - hB) / (2 * sampleDist),
  };
}

export function createEnvironment(scene) {
  // Atmospheric fog blending distant sea into horizon sky
  const horizonColor = new THREE.Color('#8fb2c9');
  scene.background = horizonColor;
  scene.fog = new THREE.FogExp2(horizonColor, 0.00028);

  // Sky Dome with gradient + sunlit clouds + sun disc
  const skyGeo = new THREE.SphereGeometry(5500, 40, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.55, 0.34, -0.76).normalize() },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float elev = clamp(dir.y, 0.0, 1.0);

        vec3 zenith = vec3(0.17, 0.37, 0.62);
        vec3 midSky = vec3(0.42, 0.63, 0.80);
        vec3 horizon = vec3(0.60, 0.74, 0.83);

        vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.24, elev));
        col = mix(col, zenith, smoothstep(0.22, 0.85, elev));

        // Soft maritime cloud layers
        if (dir.y > 0.015) {
          vec2 uv = dir.xz / (dir.y + 0.14) * 1.35 + vec2(uTime * 0.004, uTime * 0.002);
          float c = fbm(uv);
          float cloudMask = smoothstep(0.47, 0.76, c) * smoothstep(0.015, 0.16, dir.y);
          float sunLit = max(0.0, dot(dir, uSunDir));
          vec3 cloudCol = mix(vec3(0.76, 0.82, 0.88), vec3(1.0, 0.97, 0.90), pow(sunLit, 3.0) * 0.7 + 0.3);
          col = mix(col, cloudCol, cloudMask * 0.65);
        }

        // Sun glow & disc
        float sunAmt = max(0.0, dot(dir, uSunDir));
        col += vec3(1.0, 0.88, 0.68) * pow(sunAmt, 14.0) * 0.32;
        col += vec3(1.0, 0.96, 0.86) * smoothstep(0.9985, 0.9996, sunAmt) * 1.4;

        // Horizon haze blend
        col = mix(vec3(0.56, 0.70, 0.79), col, smoothstep(-0.02, 0.06, dir.y));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyMesh);

  // Lighting
  const hemiLight = new THREE.HemisphereLight('#c5e0f5', '#1d3b4f', 1.15);
  scene.add(hemiLight);

  const sunDir = new THREE.Vector3(0.55, 0.34, -0.76).normalize();
  const dirLight = new THREE.DirectionalLight('#fff5e4', 2.2);
  dirLight.position.copy(sunDir).multiplyScalar(600);
  scene.add(dirLight);

  // Fill light from opposite horizon so shaded ship sides still show crisp detail
  const fillLight = new THREE.DirectionalLight('#8ab4d8', 0.65);
  fillLight.position.set(-300, 140, 400);
  scene.add(fillLight);

  // Custom GPU Shader Ocean Mesh (follows submarine X/Z so horizon is endless)
  const oceanGeo = new THREE.PlaneGeometry(6400, 6400, 260, 260);
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir },
      uCamPos: { value: new THREE.Vector3() },
      uFogColor: { value: horizonColor },
      uFogDensity: { value: 0.00028 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveHeight;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);

        float h = 0.0;
        h += sin((wp.x * 0.82 + wp.z * 0.57) * 0.032 + uTime * 1.35) * 0.62;
        h += sin((wp.x * -0.45 + wp.z * 0.89) * 0.054 + uTime * 1.75) * 0.42;
        h += sin((wp.x * 0.94 + wp.z * -0.34) * 0.095 + uTime * 2.30) * 0.24;
        h += sin((wp.x * -0.71 + wp.z * -0.70) * 0.160 + uTime * 2.90) * 0.14;

        wp.y += h;
        vWaveHeight = h;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uCamPos;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying float vWaveHeight;

      // Analytical normal + fine micro-ripples in fragment shader for crisp close-up water
      vec3 calcWaterNormal(vec2 p, float dist) {
        float dHx = 0.0;
        float dHz = 0.0;

        float p1 = (p.x * 0.82 + p.y * 0.57) * 0.032 + uTime * 1.35;
        dHx += cos(p1) * 0.62 * 0.82 * 0.032;
        dHz += cos(p1) * 0.62 * 0.57 * 0.032;

        float p2 = (p.x * -0.45 + p.y * 0.89) * 0.054 + uTime * 1.75;
        dHx += cos(p2) * 0.42 * -0.45 * 0.054;
        dHz += cos(p2) * 0.42 * 0.89 * 0.054;

        float p3 = (p.x * 0.94 + p.y * -0.34) * 0.095 + uTime * 2.30;
        dHx += cos(p3) * 0.24 * 0.94 * 0.095;
        dHz += cos(p3) * 0.24 * -0.34 * 0.095;

        float p4 = (p.x * -0.71 + p.y * -0.70) * 0.160 + uTime * 2.90;
        dHx += cos(p4) * 0.14 * -0.71 * 0.160;
        dHz += cos(p4) * 0.14 * -0.70 * 0.160;

        // Fine capillary chop faded out with distance to prevent aliasing
        float detailFade = 1.0 - smoothstep(40.0, 650.0, dist);
        float r1 = sin(p.x * 0.85 + p.y * 0.5 + uTime * 3.8) * 0.045;
        float r2 = cos(p.x * -0.6 + p.y * 1.1 - uTime * 4.3) * 0.04;
        dHx += (r1 + r2) * detailFade;
        dHz += (r1 - r2) * detailFade;

        return normalize(vec3(-dHx, 1.0, -dHz));
      }

      void main() {
        vec3 toCam = uCamPos - vWorldPos;
        float dist = length(toCam);
        vec3 viewDir = toCam / max(dist, 0.001);

        vec3 N = calcWaterNormal(vWorldPos.xz, dist);

        // Fresnel reflection
        float fresnel = pow(1.0 - max(0.0, dot(N, viewDir)), 4.0);
        fresnel = clamp(0.06 + fresnel * 0.92, 0.0, 1.0);

        vec3 deepWater = vec3(0.025, 0.12, 0.20);
        vec3 shallowCrest = vec3(0.06, 0.25, 0.34);
        vec3 skyReflect = vec3(0.46, 0.65, 0.79);

        // Subsurface scatter green-cyan tint in sunlit wave crests
        float crestFactor = smoothstep(0.15, 1.05, vWaveHeight);
        vec3 waterBase = mix(deepWater, shallowCrest, crestFactor * 0.75);

        vec3 col = mix(waterBase, skyReflect, fresnel * 0.78);

        // Whitecap foam on high wave peaks
        float foam = smoothstep(0.88, 1.28, vWaveHeight + sin(vWorldPos.x * 0.5 + vWorldPos.z * 0.4 + uTime) * 0.12);
        col = mix(col, vec3(0.86, 0.92, 0.95), foam * 0.42);

        // Sun specular glitter path on the ocean
        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(0.0, dot(N, halfVec)), 220.0);
        float broadSpec = pow(max(0.0, dot(N, halfVec)), 28.0);
        col += vec3(1.0, 0.93, 0.78) * (spec * 1.65 + broadSpec * 0.14);

        // Exponential distance fog matching scene.fog
        float fogFactor = 1.0 - exp(-(uFogDensity * dist) * (uFogDensity * dist));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.frustumCulled = false;
  scene.add(oceanMesh);

  return {
    oceanMesh,
    skyMesh,
    sunDir,
    dirLight,
    update(time, cameraPos) {
      oceanMat.uniforms.uTime.value = time;
      oceanMat.uniforms.uCamPos.value.copy(cameraPos);
      skyMat.uniforms.uTime.value = time;

      // Snap ocean grid roughly to player position so vertices stay dense near periscope
      oceanMesh.position.x = Math.round(cameraPos.x / 25) * 25;
      oceanMesh.position.z = Math.round(cameraPos.z / 25) * 25;
      skyMesh.position.copy(cameraPos);
    },
  };
}
