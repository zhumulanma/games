import * as THREE from 'three';
import { INTERIOR_MODULES, InteriorModuleDef } from './interiorData';

export interface Seg {
  z0: number;
  z1: number;
  r0: number;
  r1: number;
}

export interface InteriorModuleBuild {
  def: InteriorModuleDef;
  group: THREE.Group;
  segments: Seg[];
  zMin: number;
  zMax: number;
  startPos: THREE.Vector3;
  startYaw: number;
}

export interface InteriorBuild {
  root: THREE.Group;
  modules: Record<string, InteriorModuleBuild>;
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function radiusAt(segs: Seg[], z: number): number {
  if (z <= segs[0].z0) return segs[0].r0;
  for (const s of segs) {
    if (z >= s.z0 && z <= s.z1) {
      const t = (z - s.z0) / Math.max(0.0001, s.z1 - s.z0);
      return s.r0 + (s.r1 - s.r0) * t;
    }
  }
  const last = segs[segs.length - 1];
  return last.r1;
}

/* ------------------------------ 程序化贴图 ------------------------------ */

function makePanelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#e3e7ec';
    ctx.fillRect(0, 0, 512, 512);
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, 'rgba(255,255,255,0.32)');
    g.addColorStop(0.5, 'rgba(220,228,238,0.1)');
    g.addColorStop(1, 'rgba(120,134,152,0.24)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(88,104,124,0.36)';
    ctx.lineWidth = 3;
    for (let x = 0; x <= 512; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x + 1.5, 0);
      ctx.lineTo(x + 1.5, 512);
      ctx.stroke();
    }
    for (let y = 0; y <= 512; y += 256) {
      ctx.beginPath();
      ctx.moveTo(0, y + 1.5);
      ctx.lineTo(512, y + 1.5);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(96,112,132,0.55)';
    for (let x = 12; x < 512; x += 128) {
      for (let y = 14; y < 512; y += 64) {
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(104,120,140,0.32)';
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(144 + (i % 2) * 256, 200 + i * 15, 54, 4);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 2);
  return t;
}

function makeScreenTexture(accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#061425';
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = 'rgba(70,150,210,0.28)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= 256; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, 160);
      ctx.stroke();
    }
    for (let y = 0; y <= 160; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(256, y + 0.5);
      ctx.stroke();
    }
    ctx.fillStyle = accent;
    for (let i = 0; i < 9; i++) {
      const h = 14 + ((i * 37) % 62);
      ctx.fillRect(18 + i * 25, 132 - h, 13, h);
    }
    ctx.strokeStyle = '#e8f6ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(14, 46);
    for (let i = 1; i <= 8; i++) {
      ctx.lineTo(14 + i * 28, 46 + Math.sin(i * 1.3) * 18);
    }
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.fillRect(14, 10, 70, 6);
    ctx.fillRect(14, 22, 44, 5);
    ctx.strokeStyle = 'rgba(140,215,255,0.8)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 252, 156);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makePortholeTexture(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#02040c';
    ctx.fillRect(0, 0, s, s);
    ctx.save();
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    // 星空
    for (let i = 0; i < 70; i++) {
      const x = (i * 73) % s;
      const y = (i * 151) % 130;
      const a = 0.35 + ((i * 7) % 10) / 14;
      ctx.fillStyle = `rgba(230,240,255,${a.toFixed(2)})`;
      ctx.fillRect(x, y, i % 5 === 0 ? 2 : 1.4, i % 5 === 0 ? 2 : 1.4);
    }
    // 地球弧面
    const cx = s / 2;
    const cy = s + 46;
    const R = 152;
    const grad = ctx.createRadialGradient(cx - 34, cy - 178, 18, cx, cy, R);
    grad.addColorStop(0, '#3f8fe0');
    grad.addColorStop(0.45, '#1f6bc4');
    grad.addColorStop(0.82, '#1550a0');
    grad.addColorStop(1, '#0c3a7a');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    // 云带
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    for (let i = 0; i < 16; i++) {
      const x = cx - 120 + ((i * 47) % 240);
      const y = cy - 150 + ((i * 29) % 130);
      const rx = 18 + (i % 4) * 12;
      const g2 = ctx.createRadialGradient(x, y, 0, x, y, rx);
      g2.addColorStop(0, 'rgba(255,255,255,0.78)');
      g2.addColorStop(0.6, 'rgba(255,255,255,0.28)');
      g2.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.ellipse(x, y, rx * 1.5, rx * 0.55, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // 大气辉光
    ctx.strokeStyle = 'rgba(120,205,255,0.9)';
    ctx.lineWidth = 7;
    ctx.shadowColor = 'rgba(90,185,255,0.95)';
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(cx, cy, R + 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // 窗框内阴影
    const shade = ctx.createRadialGradient(s / 2, s / 2, s * 0.32, s / 2, s / 2, s / 2);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------ 材质 ------------------------------ */

interface InteriorMats {
  wall: THREE.MeshStandardMaterial;
  cap: THREE.MeshStandardMaterial;
  capDoor: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  panelGray: THREE.MeshStandardMaterial;
  panelDark: THREE.MeshStandardMaterial;
  rackWhite: THREE.MeshStandardMaterial;
  podInner: THREE.MeshStandardMaterial;
  belt: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  handrail: THREE.MeshStandardMaterial;
  light: THREE.MeshStandardMaterial;
  suit: THREE.MeshStandardMaterial;
  visor: THREE.MeshStandardMaterial;
  porthole: THREE.MeshBasicMaterial;
  screenA: THREE.MeshBasicMaterial;
  screenB: THREE.MeshBasicMaterial;
  screenC: THREE.MeshBasicMaterial;
  accBlue: THREE.MeshStandardMaterial;
  accOrange: THREE.MeshStandardMaterial;
  accGreen: THREE.MeshStandardMaterial;
  accRed: THREE.MeshStandardMaterial;
  accPurple: THREE.MeshStandardMaterial;
  accCyan: THREE.MeshStandardMaterial;
}

function createMats(): InteriorMats {
  const panelTex = makePanelTexture();
  const std = (color: number, metalness = 0.15, roughness = 0.62) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });
  return {
    wall: new THREE.MeshStandardMaterial({
      color: 0xbfc7d1,
      map: panelTex,
      metalness: 0.12,
      roughness: 0.72,
      side: THREE.BackSide
    }),
    cap: std(0xaeb7c2, 0.12, 0.7),
    capDoor: std(0xc7ced8, 0.2, 0.58),
    trim: std(0x566273, 0.5, 0.45),
    panelGray: std(0xcdd4dc, 0.1, 0.66),
    panelDark: std(0x2c3746, 0.45, 0.42),
    rackWhite: std(0xe9edf1, 0.14, 0.56),
    podInner: std(0x2f4660, 0.25, 0.62),
    belt: std(0x1f252d, 0.2, 0.8),
    gold: new THREE.MeshStandardMaterial({ color: 0xc9a04a, metalness: 0.72, roughness: 0.38 }),
    handrail: std(0xe8b93f, 0.35, 0.46),
    light: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xf2f8ff,
      emissiveIntensity: 1.35,
      roughness: 0.4,
      metalness: 0
    }),
    suit: std(0xf1f3f5, 0.05, 0.72),
    visor: std(0xd9a43a, 0.85, 0.18),
    porthole: new THREE.MeshBasicMaterial({ map: makePortholeTexture() }),
    screenA: new THREE.MeshBasicMaterial({ map: makeScreenTexture('#39c8f0') }),
    screenB: new THREE.MeshBasicMaterial({ map: makeScreenTexture('#f0b24a') }),
    screenC: new THREE.MeshBasicMaterial({ map: makeScreenTexture('#5ee39a') }),
    accBlue: std(0x2f74bb, 0.3, 0.45),
    accOrange: std(0xdb8b2c, 0.3, 0.46),
    accGreen: std(0x2f9d6c, 0.3, 0.46),
    accRed: std(0xbc4a4a, 0.3, 0.46),
    accPurple: std(0x6f5cb8, 0.3, 0.46),
    accCyan: std(0x2aa3c8, 0.3, 0.44)
  };
}

/* ------------------------------ 几何构件 ------------------------------ */

function addHull(g: THREE.Group, segs: Seg[], mats: InteriorMats): void {
  for (const s of segs) {
    const len = s.z1 - s.z0;
    const geo = new THREE.CylinderGeometry(s.r1, s.r0, len, 40, 1, true);
    const mesh = new THREE.Mesh(geo, mats.wall);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.z = (s.z0 + s.z1) / 2;
    g.add(mesh);
  }
  // 环形加强筋
  const ringZs: number[] = [];
  for (let i = 0; i < segs.length; i++) {
    ringZs.push(segs[i].z0);
    if (i === segs.length - 1) ringZs.push(segs[i].z1);
  }
  for (const z of ringZs) {
    const r = radiusAt(segs, z);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.max(0.2, r - 0.025), 0.05, 8, 40), mats.trim);
    ring.position.z = z;
    g.add(ring);
  }
}

function addRib(g: THREE.Group, z: number, r: number, mats: InteriorMats): void {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.max(0.2, r - 0.025), 0.04, 8, 40), mats.trim);
  ring.position.z = z;
  g.add(ring);
}

function addEndCap(g: THREE.Group, z: number, r: number, dir: -1 | 1, mats: InteriorMats, kind: 'hatch' | 'cargo' = 'hatch'): void {
  const cap = new THREE.Mesh(new THREE.CircleGeometry(r, 36), mats.cap);
  if (dir === 1) cap.rotation.y = Math.PI;
  cap.position.z = z;
  g.add(cap);
  const inward = dir === -1 ? 1 : -1;
  const zf = z + inward * 0.025;
  if (kind === 'cargo') {
    const s = Math.min(1.5, r * 1.45);
    const top = new THREE.Mesh(new THREE.BoxGeometry(s, 0.08, 0.06), mats.trim);
    top.position.set(0, s / 2, zf);
    g.add(top);
    const bottom = top.clone();
    bottom.position.y = -s / 2;
    g.add(bottom);
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.08, s, 0.06), mats.trim);
    left.position.set(-s / 2, 0, zf);
    g.add(left);
    const right = left.clone();
    right.position.x = s / 2;
    g.add(right);
    const door = new THREE.Mesh(new THREE.BoxGeometry(s - 0.16, s - 0.16, 0.03), mats.capDoor);
    door.position.set(0, 0, zf - inward * 0.012);
    g.add(door);
    for (let i = -1; i <= 1; i++) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(s - 0.3, 0.045, 0.045), mats.trim);
      rail.position.set(0, i * 0.24, zf + inward * 0.022);
      g.add(rail);
    }
  } else {
    const ringR = Math.min(0.62, r * 0.56);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(ringR, 0.055, 10, 32), mats.trim);
    ring.position.set(0, 0, zf);
    g.add(ring);
    const door = new THREE.Mesh(new THREE.CircleGeometry(ringR - 0.07, 32), mats.capDoor);
    if (dir === 1) door.rotation.y = Math.PI;
    door.position.set(0, 0, zf - inward * 0.012);
    g.add(door);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.028, 8, 24), mats.trim);
    wheel.position.set(0, 0, zf + inward * 0.045);
    g.add(wheel);
    const spoke1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.03), mats.trim);
    spoke1.position.set(0, 0, zf + inward * 0.045);
    g.add(spoke1);
    const spoke2 = spoke1.clone();
    spoke2.rotation.z = Math.PI / 2;
    g.add(spoke2);
  }
}

function addSideHatch(g: THREE.Group, z: number, angleDeg: number, r: number, mats: InteriorMats): void {
  const holder = new THREE.Group();
  holder.position.z = z;
  holder.rotation.z = (angleDeg * Math.PI) / 180;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 10, 32), mats.trim);
  ring.rotation.y = Math.PI / 2;
  ring.position.x = r - 0.03;
  holder.add(ring);
  const door = new THREE.Mesh(new THREE.CircleGeometry(0.44, 32), mats.capDoor);
  door.rotation.y = -Math.PI / 2;
  door.position.x = r - 0.015;
  holder.add(door);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.028, 8, 24), mats.trim);
  wheel.rotation.y = Math.PI / 2;
  wheel.position.x = r - 0.085;
  holder.add(wheel);
  const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.03), mats.trim);
  s1.position.x = r - 0.085;
  holder.add(s1);
  const s2 = s1.clone();
  s2.rotation.x = Math.PI / 2;
  holder.add(s2);
  g.add(holder);
}

type RackKind = 'rack' | 'console' | 'pod' | 'locker' | 'kitchen' | 'foil';

interface RackOpts {
  len?: number;
  width?: number;
  depth?: number;
  body?: THREE.Material;
  accent?: THREE.Material;
  screen?: THREE.Material;
  kind?: RackKind;
}

function addRack(g: THREE.Group, z: number, angleDeg: number, r: number, mats: InteriorMats, opts: RackOpts = {}): THREE.Group {
  const kind = opts.kind ?? 'rack';
  const len = opts.len ?? 0.86;
  const width = opts.width ?? 1.02;
  const depth = opts.depth ?? (kind === 'pod' ? 0.56 : 0.3);
  const body = opts.body ?? mats.rackWhite;
  const accent = opts.accent ?? mats.accBlue;
  const holder = new THREE.Group();
  holder.position.z = z;
  holder.rotation.z = (angleDeg * Math.PI) / 180;

  const box = new THREE.Mesh(new THREE.BoxGeometry(depth, width, len), body);
  box.position.x = r - depth / 2;
  holder.add(box);

  const frontX = r - depth - 0.012;

  if (kind === 'pod') {
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.03, width * 0.66, len * 0.78), mats.podInner);
    inner.position.set(frontX - 0.005, -0.02, 0);
    holder.add(inner);
    const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.025, width * 0.2, len * 0.78), accent);
    curtain.position.set(frontX - 0.012, width * 0.33, 0);
    holder.add(curtain);
    const rimTop = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.05, len * 0.9), mats.trim);
    rimTop.position.set(frontX, width * 0.47, 0);
    holder.add(rimTop);
    const rimBottom = rimTop.clone();
    rimBottom.position.y = -width * 0.47;
    holder.add(rimBottom);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.035, len * 0.5), mats.light);
    lamp.position.set(frontX - 0.02, width * 0.42, 0);
    holder.add(lamp);
  } else if (kind === 'console') {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.03, width * 0.62, len * 0.84), mats.panelDark);
    panel.position.set(frontX - 0.005, 0.02, 0);
    holder.add(panel);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.52, width * 0.34), opts.screen ?? mats.screenA);
    scr.rotation.y = -Math.PI / 2;
    scr.position.set(frontX - 0.032, width * 0.2, 0.02);
    holder.add(scr);
    const keys = new THREE.Mesh(new THREE.BoxGeometry(0.03, width * 0.12, len * 0.5), accent);
    keys.position.set(frontX - 0.022, -width * 0.2, 0.02);
    holder.add(keys);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.16, 8), mats.trim);
    stick.rotation.z = Math.PI / 2;
    stick.position.set(frontX - 0.09, -width * 0.1, -len * 0.28);
    holder.add(stick);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), accent);
    knob.position.set(frontX - 0.18, -width * 0.1, -len * 0.28);
    holder.add(knob);
  } else if (kind === 'kitchen') {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.03, width * 0.5, len * 0.52), mats.panelDark);
    door.position.set(frontX - 0.005, 0.08, -len * 0.1);
    holder.add(door);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.34, width * 0.26), mats.screenB);
    glass.rotation.y = -Math.PI / 2;
    glass.position.set(frontX - 0.026, 0.1, -len * 0.1);
    holder.add(glass);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, len * 0.86), accent);
    strip.position.set(frontX, width * 0.42, 0);
    holder.add(strip);
    for (let i = 0; i < 2; i++) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 10), mats.trim);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(frontX - 0.06, -width * 0.24, len * 0.24 + i * 0.16);
      holder.add(cup);
    }
  } else if (kind === 'locker') {
    for (let i = -1; i <= 1; i++) {
      const cell = new THREE.Mesh(new THREE.BoxGeometry(0.025, width * 0.82, len * 0.27), mats.panelGray);
      cell.position.set(frontX - 0.004, 0, i * len * 0.31);
      holder.add(cell);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.14), mats.trim);
      handle.position.set(frontX - 0.025, -width * 0.28, i * len * 0.31);
      holder.add(handle);
    }
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.05, len * 0.88), accent);
    strip.position.set(frontX, width * 0.44, 0);
    holder.add(strip);
  } else if (kind === 'foil') {
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, len * 0.9), mats.trim);
    seam.position.set(frontX, width * 0.3, 0);
    holder.add(seam);
    const seam2 = seam.clone();
    seam2.position.y = -width * 0.3;
    holder.add(seam2);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, len * 0.36), mats.handrail);
    handle.position.set(frontX - 0.02, 0, 0);
    holder.add(handle);
  } else {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.028, width * 0.72, len * 0.78), mats.panelGray);
    panel.position.set(frontX - 0.004, -0.02, 0);
    holder.add(panel);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, len * 0.9), accent);
    strip.position.set(frontX, width * 0.43, 0);
    holder.add(strip);
    if (opts.screen) {
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.42, width * 0.3), opts.screen);
      scr.rotation.y = -Math.PI / 2;
      scr.position.set(frontX - 0.024, width * 0.12, len * 0.16);
      holder.add(scr);
      for (let i = 0; i < 3; i++) {
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.035, 0.035), mats.light);
        led.position.set(frontX - 0.03, width * 0.12 + 0.09 - i * 0.09, -len * 0.3);
        holder.add(led);
      }
    }
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, len * 0.3), mats.trim);
    handle.position.set(frontX - 0.025, -width * 0.34, 0);
    holder.add(handle);
  }
  g.add(holder);
  return holder;
}

function addGlovePorts(holder: THREE.Group, r: number, depth: number, len: number, mats: InteriorMats): void {
  const fx = r - depth - 0.04;
  for (let i = -1; i <= 1; i += 2) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.028, 8, 20), mats.trim);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(fx, -0.08, i * len * 0.2);
    holder.add(ring);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), mats.podInner);
    glove.position.set(fx - 0.02, -0.08, i * len * 0.2);
    glove.scale.set(0.45, 1, 1);
    holder.add(glove);
  }
}

function addHandrail(g: THREE.Group, z0: number, z1: number, angleDeg: number, r: number, mats: InteriorMats): void {
  const holder = new THREE.Group();
  holder.rotation.z = (angleDeg * Math.PI) / 180;
  const rr = r - 0.15;
  const len = z1 - z0;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 8), mats.handrail);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(rr, 0, (z0 + z1) / 2);
  holder.add(bar);
  const n = Math.max(2, Math.round(len / 0.8) + 1);
  for (let i = 0; i < n; i++) {
    const z = z0 + (len * i) / (n - 1);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 6), mats.trim);
    post.rotation.z = Math.PI / 2;
    post.position.set(r - 0.075, 0, z);
    holder.add(post);
  }
  g.add(holder);
}

function addLightStrip(g: THREE.Group, z0: number, z1: number, angleDeg: number, r: number, mats: InteriorMats): void {
  const holder = new THREE.Group();
  holder.rotation.z = (angleDeg * Math.PI) / 180;
  const len = z1 - z0;
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.17, len + 0.06), mats.trim);
  housing.position.set(r - 0.02, 0, (z0 + z1) / 2);
  holder.add(housing);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, len), mats.light);
  strip.position.set(r - 0.06, 0, (z0 + z1) / 2);
  holder.add(strip);
  g.add(holder);
}

function addPorthole(g: THREE.Group, z: number, angleDeg: number, r: number, mats: InteriorMats): void {
  const holder = new THREE.Group();
  holder.position.z = z;
  holder.rotation.z = (angleDeg * Math.PI) / 180;
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.245, 32), mats.porthole);
  glass.rotation.y = -Math.PI / 2;
  glass.position.x = r - 0.02;
  holder.add(glass);
  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.05, 12, 32), mats.trim);
  frame.rotation.y = Math.PI / 2;
  frame.position.x = r - 0.04;
  holder.add(frame);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.025, 10, 32), mats.rackWhite);
  ring.rotation.y = Math.PI / 2;
  ring.position.x = r - 0.062;
  holder.add(ring);
  g.add(holder);
}

function addTreadmill(g: THREE.Group, z: number, angleDeg: number, r: number, mats: InteriorMats): void {
  const holder = new THREE.Group();
  holder.position.z = z;
  holder.rotation.z = (angleDeg * Math.PI) / 180;
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.05, 1.75), mats.rackWhite);
  base.position.x = r - 0.18;
  holder.add(base);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.56, 1.5), mats.belt);
  belt.position.x = r - 0.38;
  holder.add(belt);
  for (let i = -1; i <= 1; i += 2) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.6), mats.handrail);
    rail.position.set(r - 0.42, i * 0.36, 0);
    holder.add(rail);
  }
  for (let i = -1; i <= 1; i += 2) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.44, 8), mats.trim);
    post.rotation.z = Math.PI / 2;
    post.position.set(r - 0.58, 0, i * 0.62);
    holder.add(post);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.32, 8), mats.handrail);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(r - 0.8, 0, 0);
  holder.add(bar);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.4), mats.panelDark);
  panel.position.set(r - 0.5, 0, 0.78);
  holder.add(panel);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.2), mats.screenB);
  scr.rotation.y = -Math.PI / 2;
  scr.position.set(r - 0.53, 0.06, 0.78);
  holder.add(scr);
  g.add(holder);
}

function addBike(g: THREE.Group, z: number, angleDeg: number, r: number, mats: InteriorMats): void {
  const holder = new THREE.Group();
  holder.position.z = z;
  holder.rotation.z = (angleDeg * Math.PI) / 180;
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.9), mats.trim);
  base.position.set(r - 0.2, 0, 0);
  holder.add(base);
  const fly = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.09, 24), mats.rackWhite);
  fly.rotation.z = Math.PI / 2;
  fly.position.set(r - 0.36, -0.02, -0.38);
  holder.add(fly);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.12, 16), mats.accOrange);
  hub.rotation.z = Math.PI / 2;
  hub.position.set(r - 0.4, -0.02, -0.38);
  holder.add(hub);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.72), mats.rackWhite);
  frame.position.set(r - 0.42, -0.04, 0.02);
  holder.add(frame);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.34), mats.podInner);
  seat.position.set(r - 0.5, 0, 0.36);
  holder.add(seat);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 8), mats.trim);
  stem.position.set(r - 0.42, 0, -0.3);
  holder.add(stem);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.5, 8), mats.handrail);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(r - 0.42, 0, -0.3);
  holder.add(bar);
  for (let i = -1; i <= 1; i += 2) {
    const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.08), mats.accOrange);
    pedal.position.set(r - 0.5, i * 0.14, 0.12);
    holder.add(pedal);
  }
  g.add(holder);
}

function addSuit(g: THREE.Group, z: number, angleDeg: number, r: number, mats: InteriorMats): void {
  const holder = new THREE.Group();
  holder.position.z = z;
  holder.rotation.z = (angleDeg * Math.PI) / 180;
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.5, 0.42), mats.rackWhite);
  pack.position.set(r - 0.2, 0.12, 0);
  holder.add(pack);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.4, 6, 14), mats.suit);
  torso.position.set(r - 0.42, 0.08, 0);
  holder.add(torso);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 14), mats.suit);
  helmet.position.set(r - 0.44, 0.62, 0);
  holder.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), mats.visor);
  visor.position.set(r - 0.52, 0.63, 0);
  visor.scale.set(0.7, 1, 1);
  holder.add(visor);
  for (let i = -1; i <= 1; i += 2) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.42, 4, 10), mats.suit);
    arm.position.set(r - 0.44, 0.02, i * 0.32);
    arm.rotation.x = i * 0.35;
    holder.add(arm);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.48, 4, 10), mats.suit);
    leg.position.set(r - 0.42, -0.62, i * 0.13);
    holder.add(leg);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.16), i > 0 ? mats.accRed : mats.accBlue);
    stripe.position.set(r - 0.62, 0.2, i * 0.16);
    holder.add(stripe);
  }
  g.add(holder);
}

function addLights(g: THREE.Group, zs: number[], intensity: number): void {
  for (const z of zs) {
    const l = new THREE.PointLight(0xdcecff, intensity, 12, 1.5);
    l.position.set(0, 0.25, z);
    g.add(l);
  }
}

/* ------------------------------ 天和核心舱 ------------------------------ */

function buildCore(mats: InteriorMats): THREE.Group {
  const g = new THREE.Group();
  const segs: Seg[] = [
    { z0: -8.2, z1: -4.6, r0: 1.15, r1: 1.15 },
    { z0: -4.6, z1: -3.4, r0: 1.15, r1: 1.92 },
    { z0: -3.4, z1: 2.8, r0: 1.92, r1: 1.92 },
    { z0: 2.8, z1: 3.8, r0: 1.92, r1: 1.2 },
    { z0: 3.8, z1: 5.3, r0: 1.2, r1: 1.2 },
    { z0: 5.3, z1: 5.7, r0: 1.2, r1: 1.45 },
    { z0: 5.7, z1: 7.5, r0: 1.45, r1: 1.45 }
  ];
  addHull(g, segs, mats);
  addEndCap(g, -8.2, 1.15, -1, mats);
  addEndCap(g, 7.5, 1.45, 1, mats);

  // 大柱段加强筋
  for (const z of [-2.3, -1.35, -0.45, 0.5, 1.5, 2.45]) addRib(g, z, 1.92, mats);
  addRib(g, 4.6, 1.2, mats);

  const R = 1.92;
  // 左侧舱壁（工作与生活设施）
  addRack(g, -2.75, 180, R, mats, { kind: 'console', screen: mats.screenA, accent: mats.accBlue });
  addRack(g, -1.8, 180, R, mats, { kind: 'rack', screen: mats.screenC, accent: mats.accGreen });
  addRack(g, -0.9, 180, R, mats, { kind: 'rack', accent: mats.accOrange });
  addRack(g, 0.05, 180, R, mats, { kind: 'locker', accent: mats.accGreen });
  addRack(g, 1.05, 180, R, mats, { kind: 'locker', accent: mats.accBlue });
  addRack(g, 2.05, 180, R, mats, { kind: 'rack', accent: mats.accCyan });
  // 右侧舱壁
  addRack(g, -2.75, 0, R, mats, { kind: 'console', screen: mats.screenB, accent: mats.accOrange });
  addRack(g, -1.8, 0, R, mats, { kind: 'locker', accent: mats.accBlue });
  addRack(g, -0.9, 0, R, mats, { kind: 'kitchen', accent: mats.accOrange });
  addPorthole(g, 0.0, 0, R, mats);
  addRack(g, 0.95, 0, R, mats, { kind: 'pod', len: 1.02, accent: mats.accBlue });
  addRack(g, 2.05, 0, R, mats, { kind: 'pod', len: 1.0, accent: mats.accGreen });
  // 顶部储物
  addRack(g, -2.5, 90, R, mats, { kind: 'locker', accent: mats.accBlue });
  addRack(g, -1.2, 90, R, mats, { kind: 'locker', accent: mats.accOrange });
  addRack(g, 1.0, 90, R, mats, { kind: 'locker', accent: mats.accGreen });
  addRack(g, 2.1, 90, R, mats, { kind: 'locker', accent: mats.accBlue });
  // 底部设备与锻炼设施
  addRack(g, -2.6, -90, R, mats, { kind: 'locker', accent: mats.accOrange });
  addRack(g, -1.4, -90, R, mats, { kind: 'rack', accent: mats.accBlue });
  addRack(g, 1.9, -90, R, mats, { kind: 'rack', accent: mats.accGreen });
  addTreadmill(g, 0.55, -90, R, mats);
  addBike(g, 0.05, 180, R, mats);

  // 灯光与扶手
  addLightStrip(g, -3.25, 2.7, 60, R, mats);
  addLightStrip(g, -3.25, 2.7, 120, R, mats);
  addLightStrip(g, -3.25, 2.7, 240, R, mats);
  addLightStrip(g, -3.25, 2.7, 300, R, mats);
  for (const a of [45, 135, 225, 315]) {
    addHandrail(g, -3.0, -1.6, a, R, mats);
    addHandrail(g, -1.2, 0.4, a, R, mats);
    addHandrail(g, 0.7, 2.3, a, R, mats);
  }

  // 小柱段（连接节点舱）
  addLightStrip(g, 3.9, 5.2, 90, 1.2, mats);
  addHandrail(g, 3.9, 5.2, 0, 1.2, mats);
  addHandrail(g, 3.9, 5.2, 180, 1.2, mats);
  addRack(g, 4.6, -90, 1.2, mats, { kind: 'locker', len: 0.8, width: 0.9, depth: 0.24, accent: mats.accBlue });

  // 节点舱
  addLightStrip(g, 5.85, 7.35, 45, 1.45, mats);
  addLightStrip(g, 5.85, 7.35, 135, 1.45, mats);
  addSideHatch(g, 6.5, 0, 1.45, mats);
  addSideHatch(g, 6.5, 180, 1.45, mats);
  addSideHatch(g, 6.5, 90, 1.45, mats);
  addHandrail(g, 5.9, 7.2, 225, 1.45, mats);
  addHandrail(g, 5.9, 7.2, 315, 1.45, mats);

  // 资源舱
  addLightStrip(g, -8.0, -4.8, 90, 1.15, mats);
  addRack(g, -6.4, 0, 1.15, mats, { kind: 'foil', body: mats.gold, len: 0.95, width: 0.92, depth: 0.24 });
  addRack(g, -7.4, 0, 1.15, mats, { kind: 'foil', body: mats.gold, len: 0.8, width: 0.92, depth: 0.24 });
  addRack(g, -6.4, 180, 1.15, mats, { kind: 'foil', body: mats.gold, len: 0.95, width: 0.92, depth: 0.24 });
  addRack(g, -7.4, 180, 1.15, mats, { kind: 'foil', body: mats.gold, len: 0.8, width: 0.92, depth: 0.24 });
  addRack(g, -6.6, -90, 1.15, mats, { kind: 'foil', body: mats.gold, len: 1.2, width: 0.92, depth: 0.24 });
  addHandrail(g, -7.9, -4.9, 45, 1.15, mats);
  addHandrail(g, -7.9, -4.9, 135, 1.15, mats);

  addLights(g, [-6.6, -2.4, 0.4, 4.6, 6.6], 6.5);
  return g;
}

/* ------------------------------ 问天实验舱 ------------------------------ */

function buildWentian(mats: InteriorMats): THREE.Group {
  const g = new THREE.Group();
  const segs: Seg[] = [
    { z0: 0.4, z1: 14.0, r0: 1.92, r1: 1.92 },
    { z0: 14.0, z1: 14.6, r0: 1.92, r1: 1.3 },
    { z0: 14.6, z1: 17.4, r0: 1.3, r1: 1.3 }
  ];
  addHull(g, segs, mats);
  addEndCap(g, 0.4, 1.92, -1, mats);
  addEndCap(g, 17.4, 1.3, 1, mats);

  addRib(g, 11.0, 1.92, mats);
  for (const z of [1.9, 2.9, 4.1, 5.35, 6.5, 7.7, 9.1, 10.3, 12.6, 13.4]) addRib(g, z, 1.92, mats);
  addRib(g, 15.6, 1.3, mats);

  const R = 1.92;
  // 左侧：睡眠区与实验柜
  addRack(g, 1.35, 180, R, mats, { kind: 'pod', len: 0.98, accent: mats.accBlue });
  addRack(g, 2.45, 180, R, mats, { kind: 'pod', len: 0.98, accent: mats.accBlue });
  addRack(g, 3.55, 180, R, mats, { kind: 'pod', len: 0.98, accent: mats.accCyan });
  addRack(g, 4.8, 180, R, mats, { kind: 'rack', screen: mats.screenC, accent: mats.accGreen });
  addRack(g, 5.95, 180, R, mats, { kind: 'locker', accent: mats.accBlue });
  const glove = addRack(g, 7.1, 180, R, mats, { kind: 'rack', screen: mats.screenA, accent: mats.accCyan });
  addGlovePorts(glove, R, 0.3, 0.86, mats);
  addRack(g, 8.5, 180, R, mats, { kind: 'locker', accent: mats.accOrange });
  addRack(g, 9.8, 180, R, mats, { kind: 'console', screen: mats.screenA, accent: mats.accBlue });
  // 右侧：卫生间、实验柜、舷窗
  addRack(g, 2.8, 0, R, mats, { kind: 'pod', len: 1.0, accent: mats.accGreen });
  addRack(g, 4.4, 0, R, mats, { kind: 'locker', accent: mats.accBlue });
  addRack(g, 5.9, 0, R, mats, { kind: 'rack', screen: mats.screenC, accent: mats.accPurple });
  addPorthole(g, 7.1, 0, R, mats);
  addRack(g, 8.3, 0, R, mats, { kind: 'rack', screen: mats.screenB, accent: mats.accOrange });
  addRack(g, 9.8, 0, R, mats, { kind: 'locker', accent: mats.accGreen });
  // 底部
  for (const z of [2.0, 4.0, 6.0, 8.0, 10.0]) {
    addRack(g, z, -90, R, mats, { kind: z % 4 === 0 ? 'locker' : 'rack', accent: z % 4 === 0 ? mats.accOrange : mats.accBlue, screen: z === 6.0 ? mats.screenB : undefined });
  }
  // 顶部
  for (const z of [2.5, 5.0, 7.5, 9.5]) {
    addRack(g, z, 90, R, mats, { kind: 'locker', accent: z === 5.0 ? mats.accGreen : mats.accBlue });
  }

  // 气闸舱：舱外航天服与出舱口
  addSuit(g, 11.9, 128, R, mats);
  addSuit(g, 11.9, 52, R, mats);
  addRack(g, 11.7, -90, R, mats, { kind: 'locker', accent: mats.accOrange });
  addRack(g, 12.8, -90, R, mats, { kind: 'rack', accent: mats.accBlue });
  addRack(g, 13.4, 180, R, mats, { kind: 'locker', len: 0.7, accent: mats.accBlue });
  addRack(g, 13.4, 0, R, mats, { kind: 'locker', len: 0.7, accent: mats.accOrange });

  addLightStrip(g, 0.8, 10.7, 60, R, mats);
  addLightStrip(g, 0.8, 10.7, 120, R, mats);
  addLightStrip(g, 0.8, 10.7, 240, R, mats);
  addLightStrip(g, 0.8, 10.7, 300, R, mats);
  addLightStrip(g, 11.2, 13.9, 60, R, mats);
  addLightStrip(g, 11.2, 13.9, 120, R, mats);
  addLightStrip(g, 11.2, 13.9, 240, R, mats);
  addLightStrip(g, 11.2, 13.9, 300, R, mats);
  for (const a of [45, 135, 225, 315]) {
    addHandrail(g, 0.9, 3.9, a, R, mats);
    addHandrail(g, 4.2, 7.3, a, R, mats);
    addHandrail(g, 7.6, 10.6, a, R, mats);
  }
  addHandrail(g, 11.2, 13.9, 225, R, mats);
  addHandrail(g, 11.2, 13.9, 315, R, mats);

  // 资源舱
  addLightStrip(g, 14.8, 17.2, 90, 1.3, mats);
  for (const z of [15.6, 16.6]) {
    addRack(g, z, 0, 1.3, mats, { kind: 'foil', body: mats.gold, len: 0.9, width: 0.95, depth: 0.24 });
    addRack(g, z, 180, 1.3, mats, { kind: 'foil', body: mats.gold, len: 0.9, width: 0.95, depth: 0.24 });
    addRack(g, z, -90, 1.3, mats, { kind: 'foil', body: mats.gold, len: 0.9, width: 0.95, depth: 0.24 });
  }
  addHandrail(g, 14.9, 17.2, 45, 1.3, mats);
  addHandrail(g, 14.9, 17.2, 135, 1.3, mats);

  addLights(g, [2.2, 5.2, 8.2, 12.4, 15.8], 6.5);
  return g;
}

/* ------------------------------ 梦天实验舱 ------------------------------ */

function buildMengtian(mats: InteriorMats): THREE.Group {
  const g = new THREE.Group();
  const segs: Seg[] = [
    { z0: 0.4, z1: 16.2, r0: 1.92, r1: 1.92 },
    { z0: 16.2, z1: 16.7, r0: 1.92, r1: 1.3 },
    { z0: 16.7, z1: 17.4, r0: 1.3, r1: 1.3 }
  ];
  addHull(g, segs, mats);
  addEndCap(g, 0.4, 1.92, -1, mats);
  addEndCap(g, 16.2, 1.92, 1, mats, 'cargo');
  addEndCap(g, 17.4, 1.3, 1, mats);

  addRib(g, 10.4, 1.92, mats);
  addRib(g, 14.2, 1.92, mats);
  for (const z of [2.7, 4.0, 4.8, 5.6, 6.4, 7.2, 8.2, 9.4, 11.9, 13.1, 15.2]) addRib(g, z, 1.92, mats);

  const R = 1.92;
  // 工作舱左侧：工作区与实验柜
  addRack(g, 1.8, 180, R, mats, { kind: 'console', screen: mats.screenA, accent: mats.accBlue });
  addRack(g, 3.6, 180, R, mats, { kind: 'rack', screen: mats.screenA, accent: mats.accBlue });
  addRack(g, 5.2, 180, R, mats, { kind: 'rack', screen: mats.screenC, accent: mats.accCyan });
  addRack(g, 6.8, 180, R, mats, { kind: 'rack', screen: mats.screenB, accent: mats.accRed });
  addRack(g, 8.8, 180, R, mats, { kind: 'rack', screen: mats.screenC, accent: mats.accGreen });
  addRack(g, 9.8, 180, R, mats, { kind: 'locker', accent: mats.accBlue });
  // 工作舱右侧
  addPorthole(g, 2.8, 0, R, mats);
  addRack(g, 4.4, 0, R, mats, { kind: 'rack', screen: mats.screenA, accent: mats.accCyan });
  addRack(g, 6.0, 0, R, mats, { kind: 'rack', screen: mats.screenB, accent: mats.accOrange });
  addRack(g, 7.6, 0, R, mats, { kind: 'rack', screen: mats.screenC, accent: mats.accPurple });
  addRack(g, 9.2, 0, R, mats, { kind: 'locker', accent: mats.accOrange });
  // 底部
  for (const z of [2.5, 4.5, 6.5, 8.5]) {
    addRack(g, z, -90, R, mats, { kind: z % 4 === 2.5 ? 'locker' : 'rack', accent: mats.accBlue, screen: z === 4.5 ? mats.screenC : undefined });
  }
  // 顶部
  for (const z of [2.0, 4.0, 6.0, 8.0]) {
    addRack(g, z, 90, R, mats, { kind: 'locker', accent: z === 6.0 ? mats.accOrange : mats.accBlue });
  }

  // 载荷舱：实验载荷机柜
  const payloadAccents = [mats.accBlue, mats.accOrange, mats.accGreen, mats.accPurple, mats.accCyan, mats.accRed];
  const screens = [mats.screenA, mats.screenB, mats.screenC];
  let pi = 0;
  for (const z of [11.3, 12.5, 13.6]) {
    addRack(g, z, 180, R, mats, { kind: 'rack', screen: screens[pi % 3], accent: payloadAccents[pi % 6] });
    pi++;
    addRack(g, z, 0, R, mats, { kind: 'rack', screen: screens[pi % 3], accent: payloadAccents[pi % 6] });
    pi++;
  }
  for (const z of [11.6, 13.2]) {
    addRack(g, z, -90, R, mats, { kind: 'locker', accent: mats.accOrange });
    addRack(g, z, 90, R, mats, { kind: 'rack', accent: mats.accBlue });
  }

  // 货物气闸舱：轨道与货架
  addRack(g, 14.9, 180, R, mats, { kind: 'rack', accent: mats.accOrange, len: 0.7 });
  addRack(g, 14.9, 0, R, mats, { kind: 'rack', accent: mats.accOrange, len: 0.7 });
  addRack(g, 15.7, 180, R, mats, { kind: 'locker', accent: mats.accBlue, len: 0.7 });
  addRack(g, 15.7, 0, R, mats, { kind: 'locker', accent: mats.accBlue, len: 0.7 });
  for (let i = -1; i <= 1; i += 2) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 8), mats.handrail);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(i * 0.35, -R + 0.18, 15.2);
    g.add(rail);
  }

  addLightStrip(g, 0.8, 10.1, 60, R, mats);
  addLightStrip(g, 0.8, 10.1, 120, R, mats);
  addLightStrip(g, 0.8, 10.1, 240, R, mats);
  addLightStrip(g, 0.8, 10.1, 300, R, mats);
  addLightStrip(g, 10.8, 16.0, 60, R, mats);
  addLightStrip(g, 10.8, 16.0, 120, R, mats);
  addLightStrip(g, 10.8, 16.0, 240, R, mats);
  addLightStrip(g, 10.8, 16.0, 300, R, mats);
  for (const a of [45, 135, 225, 315]) {
    addHandrail(g, 0.9, 3.5, a, R, mats);
    addHandrail(g, 3.8, 6.9, a, R, mats);
    addHandrail(g, 7.2, 10.1, a, R, mats);
    addHandrail(g, 10.8, 13.9, a, R, mats);
  }
  addHandrail(g, 14.6, 15.9, 225, R, mats);
  addHandrail(g, 14.6, 15.9, 315, R, mats);

  // 资源舱
  addLightStrip(g, 16.85, 17.25, 90, 1.3, mats);
  addRack(g, 17.0, 0, 1.3, mats, { kind: 'foil', body: mats.gold, len: 0.55, width: 0.95, depth: 0.24 });
  addRack(g, 17.0, 180, 1.3, mats, { kind: 'foil', body: mats.gold, len: 0.55, width: 0.95, depth: 0.24 });

  addLights(g, [2.2, 5.0, 8.0, 12.2, 15.2], 6.5);
  return g;
}

/* ------------------------------ 汇总构建 ------------------------------ */

const MODULE_META: Record<string, { segs: Seg[]; zMin: number; zMax: number; start: [number, number, number]; yaw: number }> = {
  core: {
    segs: [
      { z0: -8.2, z1: -4.6, r0: 1.15, r1: 1.15 },
      { z0: -4.6, z1: -3.4, r0: 1.15, r1: 1.92 },
      { z0: -3.4, z1: 2.8, r0: 1.92, r1: 1.92 },
      { z0: 2.8, z1: 3.8, r0: 1.92, r1: 1.2 },
      { z0: 3.8, z1: 5.3, r0: 1.2, r1: 1.2 },
      { z0: 5.3, z1: 5.7, r0: 1.2, r1: 1.45 },
      { z0: 5.7, z1: 7.5, r0: 1.45, r1: 1.45 }
    ],
    zMin: -8.2,
    zMax: 7.5,
    start: [0, 0, 4.6],
    yaw: 0
  },
  wentian: {
    segs: [
      { z0: 0.4, z1: 14.0, r0: 1.92, r1: 1.92 },
      { z0: 14.0, z1: 14.6, r0: 1.92, r1: 1.3 },
      { z0: 14.6, z1: 17.4, r0: 1.3, r1: 1.3 }
    ],
    zMin: 0.4,
    zMax: 17.4,
    start: [0, 0, 1.35],
    yaw: Math.PI
  },
  mengtian: {
    segs: [
      { z0: 0.4, z1: 16.2, r0: 1.92, r1: 1.92 },
      { z0: 16.2, z1: 16.7, r0: 1.92, r1: 1.3 },
      { z0: 16.7, z1: 17.4, r0: 1.3, r1: 1.3 }
    ],
    zMin: 0.4,
    zMax: 17.4,
    start: [0, 0, 1.35],
    yaw: Math.PI
  }
};

export function buildInterior(): InteriorBuild {
  const mats = createMats();
  const root = new THREE.Group();
  const modules: Record<string, InteriorModuleBuild> = {};
  const builders: Record<string, (m: InteriorMats) => THREE.Group> = {
    core: buildCore,
    wentian: buildWentian,
    mengtian: buildMengtian
  };
  for (const def of INTERIOR_MODULES) {
    const group = builders[def.id](mats);
    const meta = MODULE_META[def.id];
    group.visible = false;
    root.add(group);
    modules[def.id] = {
      def,
      group,
      segments: meta.segs,
      zMin: meta.zMin,
      zMax: meta.zMax,
      startPos: new THREE.Vector3(meta.start[0], meta.start[1], meta.start[2]),
      startYaw: meta.yaw
    };
  }
  root.visible = false;
  return { root, modules };
}

/* ------------------------------ 第一人称漂浮控制 ------------------------------ */

const MOVE_SPEED = 2.6;

export class InteriorController {
  active = false;
  paused = false;
  moduleId = '';
  private camera: THREE.PerspectiveCamera;
  private dom: HTMLElement;
  private mod: InteriorModuleBuild | null = null;
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private keys: Record<string, boolean> = {};
  private joyX = 0;
  private joyY = 0;
  private dragId = -1;
  private lastX = 0;
  private lastY = 0;

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    this.camera = camera;
    this.dom = dom;
    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('pointercancel', this.onUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private onKeyDown = (ev: KeyboardEvent): void => {
    if (!this.active) return;
    const code = ev.code;
    if (
      code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
      code === 'KeyQ' || code === 'KeyE' ||
      code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight'
    ) {
      this.keys[code] = true;
      ev.preventDefault();
    }
  };

  private onKeyUp = (ev: KeyboardEvent): void => {
    this.keys[ev.code] = false;
  };

  private onDown = (ev: PointerEvent): void => {
    if (!this.active) return;
    if (ev.target !== this.dom) return;
    this.dragId = ev.pointerId;
    this.lastX = ev.clientX;
    this.lastY = ev.clientY;
    try {
      this.dom.setPointerCapture(ev.pointerId);
    } catch (e) {
      // 忽略不支持指针捕获的环境
    }
  };

  private onMove = (ev: PointerEvent): void => {
    if (!this.active || ev.pointerId !== this.dragId) return;
    const dx = ev.clientX - this.lastX;
    const dy = ev.clientY - this.lastY;
    this.lastX = ev.clientX;
    this.lastY = ev.clientY;
    this.yaw -= dx * 0.0042;
    this.pitch = clamp(this.pitch - dy * 0.0042, -1.32, 1.32);
  };

  private onUp = (ev: PointerEvent): void => {
    if (ev.pointerId === this.dragId) this.dragId = -1;
  };

  enter(mod: InteriorModuleBuild): void {
    this.mod = mod;
    this.moduleId = mod.def.id;
    this.pos.copy(mod.startPos);
    this.yaw = mod.startYaw;
    this.pitch = 0;
    this.vel.set(0, 0, 0);
    this.keys = {};
    this.joyX = 0;
    this.joyY = 0;
    this.dragId = -1;
    this.paused = false;
    this.active = true;
    this.applyCamera();
  }

  resume(): void {
    this.vel.set(0, 0, 0);
    this.keys = {};
    this.dragId = -1;
    this.paused = false;
    this.active = true;
    this.applyCamera();
  }

  deactivate(): void {
    this.active = false;
    this.dragId = -1;
    this.keys = {};
    this.joyX = 0;
    this.joyY = 0;
  }

  setJoystick(x: number, y: number): void {
    this.joyX = clamp(x, -1, 1);
    this.joyY = clamp(y, -1, 1);
  }

  private applyCamera(): void {
    this.camera.position.copy(this.pos);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  update(dt: number): void {
    if (!this.active || !this.mod) return;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const fwdX = -sy * cp;
    const fwdY = sp;
    const fwdZ = -cy * cp;
    const rightX = cy;
    const rightZ = -sy;

    let f = 0;
    let s = 0;
    let u = 0;
    if (!this.paused) {
      const k = this.keys;
      if (k['KeyW'] || k['ArrowUp']) f += 1;
      if (k['KeyS'] || k['ArrowDown']) f -= 1;
      if (k['KeyD'] || k['ArrowRight']) s += 1;
      if (k['KeyA'] || k['ArrowLeft']) s -= 1;
      if (k['KeyE']) u += 1;
      if (k['KeyQ']) u -= 1;
      f += -this.joyY;
      s += this.joyX;
    }
    let dx = fwdX * f + rightX * s;
    let dy = fwdY * f + u;
    let dz = fwdZ * f + rightZ * s;
    const mag = Math.hypot(dx, dy, dz);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
      dz /= mag;
    }
    const tx = dx * MOVE_SPEED;
    const ty = dy * MOVE_SPEED;
    const tz = dz * MOVE_SPEED;
    const k = 1 - Math.exp(-dt * 6.5);
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.y += (ty - this.vel.y) * k;
    this.vel.z += (tz - this.vel.z) * k;
    this.pos.addScaledVector(this.vel, dt);

    const mod = this.mod;
    const zMin = mod.zMin + 0.55;
    const zMax = mod.zMax - 0.55;
    if (this.pos.z < zMin) {
      this.pos.z = zMin;
      if (this.vel.z < 0) this.vel.z = 0;
    }
    if (this.pos.z > zMax) {
      this.pos.z = zMax;
      if (this.vel.z > 0) this.vel.z = 0;
    }
    const maxR = Math.max(0.3, radiusAt(mod.segments, this.pos.z) - 0.5);
    const d = Math.hypot(this.pos.x, this.pos.y);
    if (d > maxR) {
      const scale = maxR / d;
      this.pos.x *= scale;
      this.pos.y *= scale;
      const nx = this.pos.x / maxR;
      const ny = this.pos.y / maxR;
      const vn = this.vel.x * nx + this.vel.y * ny;
      if (vn > 0) {
        this.vel.x -= vn * nx;
        this.vel.y -= vn * ny;
      }
    }
    this.applyCamera();
  }
}
