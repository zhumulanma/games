import * as THREE from 'three';

export interface EnvironmentHandle {
  earth: THREE.Mesh;
  clouds: THREE.Mesh;
  moon: THREE.Mesh;
  timeScale: number;
  setLightLevel(level: number): void;
  update(dt: number): void;
}

const EARTH_RADIUS = 620;
const EARTH_CENTER_Y = -760;

function lonLatToXY(lon: number, lat: number, w: number, h: number): [number, number] {
  return [((lon + 180) / 360) * w, ((90 - lat) / 180) * h];
}

function drawLand(
  ctx: CanvasRenderingContext2D,
  points: number[][],
  w: number,
  h: number,
  fill: string,
  stroke?: string
): void {
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const p = lonLatToXY(points[i][0], points[i][1], w, h);
    if (i === 0) ctx.moveTo(p[0], p[1]);
    else ctx.lineTo(p[0], p[1]);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function makeEarthTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 1024;
  const k = w / 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const ocean = ctx.createLinearGradient(0, 0, 0, h);
    ocean.addColorStop(0, '#0a2f6e');
    ocean.addColorStop(0.3, '#0e4f9e');
    ocean.addColorStop(0.5, '#1466bd');
    ocean.addColorStop(0.7, '#0e4f9e');
    ocean.addColorStop(1, '#0a2f6e');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, w, h);

    // 海洋深浅纹理
    ctx.fillStyle = 'rgba(8, 40, 92, 0.35)';
    for (let i = 0; i < 92; i++) {
      const x = (i * 197) % w;
      const y = (i * 83) % h;
      ctx.beginPath();
      ctx.ellipse(x, y, (60 + (i % 5) * 22) * k, (18 + (i % 4) * 8) * k, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const green = '#3c8a53';
    const greenDark = '#2c6e42';
    const greenLight = '#5aa566';
    const coast = 'rgba(190, 230, 170, 0.55)';

    // 亚洲
    drawLand(ctx, [[26, 35], [42, 55], [60, 68], [90, 75], [130, 72], [165, 66], [172, 54], [152, 44], [142, 36], [126, 25], [120, 14], [105, 4], [96, 14], [80, 8], [72, 20], [58, 26], [46, 30], [36, 32]], w, h, green, coast);
    // 欧洲
    drawLand(ctx, [[-10, 36], [0, 44], [12, 44], [22, 55], [32, 60], [26, 70], [10, 60], [0, 52], [-5, 45]], w, h, greenLight, coast);
    // 非洲
    drawLand(ctx, [[-17, 15], [0, 30], [26, 32], [36, 20], [43, 10], [40, -10], [35, -25], [25, -34], [15, -30], [10, -5], [5, 5], [-10, 5]], w, h, green, coast);
    // 北美洲
    drawLand(ctx, [[-165, 60], [-150, 70], [-120, 72], [-90, 70], [-60, 60], [-55, 50], [-70, 42], [-80, 25], [-95, 18], [-110, 25], [-125, 40], [-140, 55]], w, h, green, coast);
    // 南美洲
    drawLand(ctx, [[-80, 10], [-60, 10], [-45, -5], [-35, -10], [-40, -25], [-55, -40], [-65, -50], [-72, -40], [-75, -20], [-80, -5]], w, h, greenDark, coast);
    // 澳大利亚
    drawLand(ctx, [[113, -22], [125, -15], [140, -12], [150, -20], [150, -35], [135, -38], [120, -34], [113, -28]], w, h, greenLight, coast);
    // 格陵兰冰盖
    drawLand(
      ctx,
      [[-44, 59], [-32, 60], [-22, 64], [-19, 70], [-22, 76], [-28, 81], [-40, 83], [-52, 81], [-58, 76], [-56, 69], [-50, 64], [-48, 60]],
      w,
      h,
      '#d5e3ec',
      'rgba(225, 242, 250, 0.65)'
    );
    ctx.fillStyle = 'rgba(150, 180, 205, 0.3)';
    for (let i = 0; i < 7; i++) {
      const p = lonLatToXY(-46 + (i % 3) * 9, 65 + Math.floor(i / 2) * 5, w, h);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], 26 * k, 12 * k, 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // 南极洲
    drawLand(ctx, [[-180, -66], [-120, -70], [-60, -66], [0, -70], [60, -66], [120, -70], [180, -66], [180, -90], [-180, -90]], w, h, '#c9d9de');

    // 沙漠与高原
    const sand = 'rgba(200, 172, 108, 0.72)';
    const blobs: number[][] = [
      [10, 22, 26, 10], [46, 22, 16, 9], [85, 40, 20, 9], [134, -25, 16, 8], [-108, 34, 12, 7], [-65, -25, 8, 9], [30, -22, 9, 7]
    ];
    ctx.fillStyle = sand;
    for (const b of blobs) {
      const p = lonLatToXY(b[0], b[1], w, h);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], (b[2] / 360) * w, (b[3] / 180) * h, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 深林区域
    ctx.fillStyle = 'rgba(34, 96, 58, 0.6)';
    const forests: number[][] = [
      [-62, -4, 14, 9], [22, 0, 12, 8], [100, 60, 26, 9], [-115, 55, 20, 8], [130, -5, 10, 5]
    ];
    for (const f of forests) {
      const p = lonLatToXY(f[0], f[1], w, h);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], (f[2] / 360) * w, (f[3] / 180) * h, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 两极冰盖
    const capTop = ctx.createLinearGradient(0, 0, 0, h * 0.055);
    capTop.addColorStop(0, 'rgba(238, 246, 252, 0.92)');
    capTop.addColorStop(1, 'rgba(238, 246, 252, 0)');
    ctx.fillStyle = capTop;
    ctx.fillRect(0, 0, w, h * 0.055);
    const capBottom = ctx.createLinearGradient(0, h, 0, h * 0.945);
    capBottom.addColorStop(0, 'rgba(238, 246, 252, 0.92)');
    capBottom.addColorStop(1, 'rgba(238, 246, 252, 0)');
    ctx.fillStyle = capBottom;
    ctx.fillRect(0, h * 0.945, w, h * 0.055);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCloudTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 1024;
  const k = w / 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    let seed = 987654321;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 240; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = (14 + rnd() * 44) * k;
      const alpha = 0.12 + rnd() * 0.3;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(3)})`);
      g.addColorStop(0.55, `rgba(255,255,255,${(alpha * 0.55).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.7, r * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 赤道云带
    for (let i = 0; i < 52; i++) {
      const x = (i / 52) * w + rnd() * 30 * k;
      const y = h * 0.5 + (rnd() - 0.5) * 46 * k;
      const r = (36 + rnd() * 44) * k;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.3)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.5, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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

export function buildEnvironment(scene: THREE.Scene): EnvironmentHandle {
  const hemi = new THREE.HemisphereLight(0x9ecbff, 0x0a1626, 0.95);
  scene.add(hemi);

  const sunDir = new THREE.Vector3(1200, 760, 900);
  const sunLight = new THREE.DirectionalLight(0xfff3df, 2.7);
  sunLight.position.copy(sunDir);
  scene.add(sunLight);

  const fill = new THREE.DirectionalLight(0x3f6ea8, 0.55);
  fill.position.set(-600, -300, -500);
  scene.add(fill);

  const baseHemi = hemi.intensity;
  const baseSun = sunLight.intensity;
  const baseFill = fill.intensity;

  const stars = buildStars();
  scene.add(stars);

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
  const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 64, 48);
  const earthMat = new THREE.MeshPhongMaterial({
    map: makeEarthTexture(),
    shininess: 10,
    specular: new THREE.Color(0x1a2f55)
  });
  const earth = new THREE.Mesh(earthGeo, earthMat);
  earth.position.set(0, EARTH_CENTER_Y, 0);
  earth.rotation.y = 2.2;
  scene.add(earth);

  // 云层
  const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS + 3.5, 64, 48);
  const cloudMat = new THREE.MeshLambertMaterial({
    map: makeCloudTexture(),
    transparent: true,
    opacity: 0.52,
    depthWrite: false
  });
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.position.copy(earth.position);
  clouds.rotation.y = 1.1;
  scene.add(clouds);

  // 大气辉光
  const atmoGeo = new THREE.SphereGeometry(EARTH_RADIUS + 22, 64, 48);
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0x4aa8ff) } },
    vertexShader: [
      'varying vec3 vNormal;',
      'varying vec3 vView;',
      'void main() {',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  vNormal = normalize(normalMatrix * normal);',
      '  vView = normalize(-mv.xyz);',
      '  gl_Position = projectionMatrix * mv;',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor;',
      'varying vec3 vNormal;',
      'varying vec3 vView;',
      'void main() {',
      '  float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));',
      '  float intensity = pow(rim, 3.0);',
      '  gl_FragColor = vec4(uColor, intensity * 0.85);',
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
    timeScale: 1,
    setLightLevel(level: number) {
      const k = Math.max(0, Math.min(1, level));
      hemi.intensity = baseHemi * k;
      sunLight.intensity = baseSun * k;
      fill.intensity = baseFill * k;
      sunMat.opacity = 0.95 * Math.min(1, k + 0.1);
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
