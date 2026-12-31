import * as THREE from 'three';

export interface EnvironmentHandle {
  earth: THREE.Mesh;
  clouds: THREE.Mesh;
  moon: THREE.Mesh;
  envMap: THREE.Texture;
  timeScale: number;
  setLightLevel(level: number): void;
  update(dt: number): void;
}

const EARTH_RADIUS = 620;
const EARTH_CENTER_Y = -870;

const NOISE_SIZE = 256;
const noiseTable = new Float32Array(NOISE_SIZE * NOISE_SIZE);
{
  let seed = 123456789;
  for (let i = 0; i < noiseTable.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noiseTable[i] = seed / 4294967296;
  }
}

function smoothT(t: number): number {
  return t * t * (3 - 2 * t);
}

// 周期性二维值噪声：横向按周期回绕，保证经度接缝无缝
function tileNoise(x: number, y: number, period: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothT(x - ix);
  const fy = smoothT(y - iy);
  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const r0 = (y0 & 255) * NOISE_SIZE;
  const r1 = (y1 & 255) * NOISE_SIZE;
  const a = noiseTable[r0 + (x0 & 255)];
  const b = noiseTable[r0 + (x1 & 255)];
  const c = noiseTable[r1 + (x0 & 255)];
  const d = noiseTable[r1 + (x1 & 255)];
  const top = a + (b - a) * fx;
  const bot = c + (d - c) * fx;
  return top + (bot - top) * fy;
}

function fbm2(u: number, v: number, basePeriod: number, octaves: number): number {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u * period, v * period, period);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function mixv(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function makeEarthTexture(): THREE.CanvasTexture {
  const w = 1536;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    let p = 0;
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      const lat = (0.5 - v) * Math.PI;
      const absLat = Math.abs(lat);
      const trop = Math.cos(lat * 2.0) * 0.5 + 0.5;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        // 大陆与地形
        const elev = fbm2(u + 0.11, v + 0.27, 6, 4);
        const detail = fbm2(u + 0.53, v + 0.71, 32, 2);
        const landVal = elev + (detail - 0.5) * 0.16;
        const land = smoothstep(0.54, 0.59, landVal);
        const shallow = smoothstep(0.49, 0.56, landVal) * (1 - land);

        // 海洋：深蓝到亮蓝，浅海泛青
        const oceanDepth = fbm2(u + 0.37, v + 0.19, 24, 3);
        const oceanMix = Math.max(0, Math.min(1, oceanDepth * 1.3 - 0.2));
        let r = mixv(6, 14, oceanMix);
        let g = mixv(34, 92, oceanMix);
        let b = mixv(92, 188, oceanMix);
        r += 6 * trop;
        g += 14 * trop;
        b += 12 * trop;
        r = mixv(r, 42, shallow * 0.6);
        g = mixv(g, 152, shallow * 0.6);
        b = mixv(b, 216, shallow * 0.6);

        // 陆地
        if (land > 0.001) {
          const veg = fbm2(u + 0.73, v + 0.43, 20, 2);
          const dry = fbm2(u + 0.29, v + 0.61, 12, 2);
          let lr = mixv(46, 128, dry);
          let lg = mixv(104, 118, dry);
          let lb = mixv(58, 74, dry);
          if (veg > 0.58) {
            lr = 34;
            lg = 92;
            lb = 48;
          }
          const high = smoothstep(0.62, 0.74, landVal);
          lr = mixv(lr, 176, high * 0.5);
          lg = mixv(lg, 160, high * 0.5);
          lb = mixv(lb, 128, high * 0.5);
          const snow = smoothstep(1.02, 1.22, absLat) * 0.85;
          r = mixv(mixv(r, lr, land), 228, snow);
          g = mixv(mixv(g, lg, land), 238, snow);
          b = mixv(mixv(b, lb, land), 246, snow);
        }

        // 极地冰盖
        const cap = smoothstep(1.18, 1.34, absLat);
        if (cap > 0) {
          const n = detail * 0.5 + 0.5;
          r = mixv(r, 230 + n * 16, cap);
          g = mixv(g, 240 + n * 12, cap);
          b = mixv(b, 250, cap);
        }
        data[p++] = Math.max(0, Math.min(255, Math.round(r)));
        data[p++] = Math.max(0, Math.min(255, Math.round(g)));
        data[p++] = Math.max(0, Math.min(255, Math.round(b)));
        data[p++] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCloudTexture(): THREE.CanvasTexture {
  const w = 1536;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    let p = 0;
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      const lat = (0.5 - v) * Math.PI;
      // 纬向云带：赤道辐合带与中纬度气旋带
      const band = 0.5 + 0.5 * Math.cos(lat * 5.2 + 0.5);
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        // 域扭曲形成旋涡与流线
        const wx = fbm2(u + 0.13, v + 0.41, 16, 2) - 0.5;
        const wy = fbm2(u + 0.57, v + 0.23, 16, 2) - 0.5;
        const pu = u + wx * 0.05;
        const pv = v + wy * 0.05;
        const base = fbm2(pu + 0.31, pv + 0.17, 32, 4);
        const fine = fbm2(pu + 0.77, pv + 0.59, 80, 2);
        const val = base * 0.82 + band * 0.16 + (fine - 0.5) * 0.22;
        const core = smoothstep(0.59, 0.74, val);
        const wisp = smoothstep(0.51, 0.63, val) * 0.3;
        const alpha = Math.min(1, core + wisp * (1 - core));
        const shade = 0.84 + fine * 0.16;
        data[p++] = Math.max(0, Math.min(255, Math.round(226 + 29 * shade)));
        data[p++] = Math.max(0, Math.min(255, Math.round(236 + 19 * shade)));
        data[p++] = Math.max(0, Math.min(255, Math.round(248 + 7 * shade)));
        data[p++] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeMoonTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#b9bdc6';
    ctx.fillRect(0, 0, w, h);
    let seed = 13579;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 90; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 1 + rnd() * 7;
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(120,124,134,0.5)' : 'rgba(225,228,234,0.35)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(140,144,154,0.35)';
    for (let i = 0; i < 8; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      ctx.beginPath();
      ctx.ellipse(x, y, 12 + rnd() * 18, 8 + rnd() * 10, rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSunTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,246,214,0.95)');
    g.addColorStop(0.42, 'rgba(255,206,120,0.45)');
    g.addColorStop(1, 'rgba(255,180,80,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildStars(): THREE.Group {
  const group = new THREE.Group();
  const count = 3200;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let seed = 20261231;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const u = rnd() * 2 - 1;
    const theta = rnd() * Math.PI * 2;
    const r = 1900 + rnd() * 500;
    const s = Math.sqrt(1 - u * u);
    positions[i * 3] = r * s * Math.cos(theta);
    positions[i * 3 + 1] = r * u;
    positions[i * 3 + 2] = r * s * Math.sin(theta);
    const base = 0.72 + rnd() * 0.28;
    const tint = rnd();
    colors[i * 3] = base * (tint > 0.82 ? 1.0 : 0.88);
    colors[i * 3 + 1] = base * 0.94;
    colors[i * 3 + 2] = base * (tint < 0.32 ? 1.0 : 0.86);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 2.1,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false
  });
  group.add(new THREE.Points(geo, mat));

  // 银河带
  const bandCount = 1500;
  const bandPos = new Float32Array(bandCount * 3);
  const bandCol = new Float32Array(bandCount * 3);
  const axisA = new THREE.Vector3(1, 0.3, 0.2).normalize();
  const axisB = new THREE.Vector3(-0.2, 1, 0.35).normalize();
  const axisC = new THREE.Vector3(0.3, -0.25, 1).normalize();
  for (let i = 0; i < bandCount; i++) {
    const a = rnd() * Math.PI * 2;
    const spread = (rnd() + rnd() + rnd() - 1.5) * 0.16;
    const v = new THREE.Vector3()
      .addScaledVector(axisA, Math.cos(a))
      .addScaledVector(axisB, Math.sin(a))
      .addScaledVector(axisC, spread)
      .normalize()
      .multiplyScalar(2100 + rnd() * 200);
    bandPos[i * 3] = v.x;
    bandPos[i * 3 + 1] = v.y;
    bandPos[i * 3 + 2] = v.z;
    const b = 0.45 + rnd() * 0.35;
    bandCol[i * 3] = b * 0.82;
    bandCol[i * 3 + 1] = b * 0.9;
    bandCol[i * 3 + 2] = b;
  }
  const bandGeo = new THREE.BufferGeometry();
  bandGeo.setAttribute('position', new THREE.BufferAttribute(bandPos, 3));
  bandGeo.setAttribute('color', new THREE.BufferAttribute(bandCol, 3));
  const bandMat = new THREE.PointsMaterial({
    size: 1.8,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    depthWrite: false
  });
  group.add(new THREE.Points(bandGeo, bandMat));
  return group;
}

function makeEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(60, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: [
      'varying vec3 vDir;',
      'void main() {',
      '  vDir = normalize(position);',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}'
    ].join('\n'),
    fragmentShader: [
      'varying vec3 vDir;',
      'void main() {',
      '  vec3 d = normalize(vDir);',
      '  float up = d.y * 0.5 + 0.5;',
      '  vec3 space = mix(vec3(0.02, 0.035, 0.07), vec3(0.08, 0.14, 0.26), up);',
      '  float earthGlow = smoothstep(0.18, -0.85, d.y);',
      '  vec3 col = space + vec3(0.13, 0.40, 0.82) * earthGlow;',
      '  float sd = max(dot(d, normalize(vec3(0.69, 0.47, 0.54))), 0.0);',
      '  col += vec3(1.0, 0.96, 0.88) * pow(sd, 26.0) * 7.0;',
      '  col += vec3(0.32, 0.46, 0.70) * pow(sd, 4.0) * 0.55;',
      '  gl_FragColor = vec4(col, 1.0);',
      '}'
    ].join('\n')
  });
  envScene.add(new THREE.Mesh(geo, mat));

  // 太阳亮斑与冷色反光带，为金属外壳提供高光与轮廓反射
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(4.2, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(6.0, 5.6, 5.0) })
  );
  sunMesh.position.set(37, 25, 29);
  envScene.add(sunMesh);
  const topBand = new THREE.Mesh(
    new THREE.BoxGeometry(34, 6, 30),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.34, 0.52, 0.86) })
  );
  topBand.position.set(-22, 30, -26);
  envScene.add(topBand);
  const earthBand = new THREE.Mesh(
    new THREE.BoxGeometry(46, 8, 46),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.36, 0.74) })
  );
  earthBand.position.set(0, -32, 0);
  envScene.add(earthBand);

  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return rt.texture;
}

export function buildEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer): EnvironmentHandle {
  const hemi = new THREE.HemisphereLight(0x9ecbff, 0x0a1626, 1.05);
  scene.add(hemi);

  const sunDir = new THREE.Vector3(1200, 760, 900);
  const sunLight = new THREE.DirectionalLight(0xfff3df, 2.7);
  sunLight.position.copy(sunDir);
  scene.add(sunLight);

  const fill = new THREE.DirectionalLight(0x3f6ea8, 0.8);
  fill.position.set(-600, -300, -500);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0x6fb6ff, 0.85);
  rim.position.set(-700, 420, -620);
  scene.add(rim);

  const baseHemi = hemi.intensity;
  const baseSun = sunLight.intensity;
  const baseFill = fill.intensity;
  const baseRim = rim.intensity;

  const stars = buildStars();
  scene.add(stars);

  const envMap = makeEnvTexture(renderer);

  // 太阳光晕
  const sunTex = makeSunTexture();
  const sunMat = new THREE.SpriteMaterial({
    map: sunTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.95
  });
  const sun = new THREE.Sprite(sunMat);
  sun.position.copy(sunDir);
  sun.scale.set(460, 460, 1);
  scene.add(sun);

  // 地球
  const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 96, 64);
  const earthMat = new THREE.MeshPhongMaterial({
    map: makeEarthTexture(),
    color: new THREE.Color(0xc6d4e6),
    shininess: 6,
    specular: new THREE.Color(0x0a1524)
  });
  const earth = new THREE.Mesh(earthGeo, earthMat);
  earth.position.set(0, EARTH_CENTER_Y, 0);
  earth.rotation.y = 2.2;
  scene.add(earth);

  // 云层
  const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS + 3.5, 96, 64);
  const cloudMat = new THREE.MeshLambertMaterial({
    map: makeCloudTexture(),
    color: new THREE.Color(0xdbe4f0),
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    emissive: new THREE.Color(0x121a28),
    emissiveIntensity: 0.3
  });
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.position.copy(earth.position);
  clouds.rotation.y = 1.1;
  scene.add(clouds);

  // 大气辉光：外层宽辉光 + 贴近地平线的亮青色细边
  const sunNorm = sunDir.clone().normalize();
  const atmoVert = [
    'varying vec3 vWN;',
    'varying vec3 vN;',
    'varying vec3 vV;',
    'void main() {',
    '  vec4 wp = modelMatrix * vec4(position, 1.0);',
    '  vWN = normalize(mat3(modelMatrix) * normal);',
    '  vec4 mv = viewMatrix * wp;',
    '  vN = normalize(normalMatrix * normal);',
    '  vV = normalize(-mv.xyz);',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');

  const atmoGeo = new THREE.SphereGeometry(EARTH_RADIUS + 30, 64, 48);
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x45b0ff) },
      uSunDir: { value: sunNorm },
      uLevel: { value: 1 }
    },
    vertexShader: atmoVert,
    fragmentShader: [
      'uniform vec3 uColor;',
      'uniform vec3 uSunDir;',
      'uniform float uLevel;',
      'varying vec3 vWN;',
      'varying vec3 vN;',
      'varying vec3 vV;',
      'void main() {',
      '  float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));',
      '  float glow = pow(rim, 2.3);',
      '  float sun = smoothstep(-0.45, 0.75, dot(normalize(vWN), normalize(uSunDir)));',
      '  float k = mix(0.25, 1.0, sun);',
      '  gl_FragColor = vec4(uColor, glow * k * 1.18 * uLevel);',
      '}'
    ].join('\n'),
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    depthWrite: false
  });
  const atmo = new THREE.Mesh(atmoGeo, atmoMat);
  atmo.position.copy(earth.position);
  scene.add(atmo);

  const rimGeo = new THREE.SphereGeometry(EARTH_RADIUS + 2.5, 64, 48);
  const rimMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xbfe9ff) },
      uSunDir: { value: sunNorm },
      uLevel: { value: 1 }
    },
    vertexShader: atmoVert,
    fragmentShader: [
      'uniform vec3 uColor;',
      'uniform vec3 uSunDir;',
      'uniform float uLevel;',
      'varying vec3 vWN;',
      'varying vec3 vN;',
      'varying vec3 vV;',
      'void main() {',
      '  float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));',
      '  float glow = pow(rim, 5.0);',
      '  float sun = smoothstep(-0.35, 0.7, dot(normalize(vWN), normalize(uSunDir)));',
      '  gl_FragColor = vec4(uColor, glow * sun * 1.25 * uLevel);',
      '}'
    ].join('\n'),
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    depthWrite: false
  });
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.position.copy(earth.position);
  scene.add(rimMesh);

  // 月球
  const moonGeo = new THREE.SphereGeometry(34, 36, 24);
  const moonMat = new THREE.MeshStandardMaterial({
    map: makeMoonTexture(),
    roughness: 0.95,
    metalness: 0.0
  });
  const moon = new THREE.Mesh(moonGeo, moonMat);
  moon.position.set(-430, 170, -540);
  scene.add(moon);

  const handle: EnvironmentHandle = {
    earth,
    clouds,
    moon,
    envMap,
    timeScale: 1,
    setLightLevel(level: number) {
      const k = Math.max(0, Math.min(1, level));
      hemi.intensity = baseHemi * k;
      sunLight.intensity = baseSun * k;
      fill.intensity = baseFill * k;
      rim.intensity = baseRim * k;
      sunMat.opacity = 0.95 * Math.min(1, k + 0.1);
      atmoMat.uniforms.uLevel.value = Math.max(0.22, k);
      rimMat.uniforms.uLevel.value = k;
    },
    update(dt: number) {
      const d = dt * handle.timeScale;
      earth.rotation.y += d * 0.014;
      clouds.rotation.y += d * 0.02;
      moon.rotation.y += d * 0.01;
    }
  };
  return handle;
}
