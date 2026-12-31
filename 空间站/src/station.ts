import * as THREE from 'three';

export interface StationBuild {
  root: THREE.Group;
  groups: Record<string, THREE.Group>;
  docked: Record<string, THREE.Vector3>;
  explodeOffset: Record<string, THREE.Vector3>;
  labelLocal: Record<string, THREE.Vector3>;
}

interface Mats {
  hull: THREE.MeshStandardMaterial;
  hullShade: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  solar: THREE.MeshStandardMaterial;
  radiator: THREE.MeshStandardMaterial;
}

function makeSolarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 256, 128);
    g.addColorStop(0, '#0a2554');
    g.addColorStop(0.5, '#14428c');
    g.addColorStop(1, '#0a2350');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = 'rgba(130, 190, 255, 0.42)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= 256; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, 128);
      ctx.stroke();
    }
    for (let y = 0; y <= 128; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(256, y + 0.5);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(160, 210, 255, 0.16)';
    for (let x = 0; x < 256; x += 16) {
      for (let y = 0; y < 128; y += 16) {
        if ((x / 16 + y / 16) % 2 === 0) {
          ctx.fillRect(x + 2, y + 2, 12, 12);
        }
      }
    }
    ctx.strokeStyle = 'rgba(190, 225, 255, 0.7)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 254, 126);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

function createMats(): Mats {
  return {
    hull: new THREE.MeshStandardMaterial({ color: 0xe7ecf2, metalness: 0.18, roughness: 0.55 }),
    hullShade: new THREE.MeshStandardMaterial({ color: 0xc2ccd8, metalness: 0.22, roughness: 0.6 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc79a3f, metalness: 0.72, roughness: 0.36 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x4b5666, metalness: 0.45, roughness: 0.5 }),
    solar: new THREE.MeshStandardMaterial({
      map: makeSolarTexture(),
      color: 0xffffff,
      metalness: 0.35,
      roughness: 0.42
    }),
    radiator: new THREE.MeshStandardMaterial({ color: 0xf4f8ff, metalness: 0.08, roughness: 0.78 })
  };
}

function cylZ(parent: THREE.Object3D, z0: number, z1: number, r: number, mat: THREE.Material, seg = 28, rEnd?: number): THREE.Mesh {
  const len = Math.abs(z1 - z0);
  const geo = new THREE.CylinderGeometry(rEnd ?? r, r, len, seg, 1, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.z = (z0 + z1) / 2;
  parent.add(mesh);
  return mesh;
}

function cylX(parent: THREE.Object3D, x0: number, x1: number, r: number, mat: THREE.Material, seg = 28, rEnd?: number): THREE.Mesh {
  const len = Math.abs(x1 - x0);
  const geo = new THREE.CylinderGeometry(rEnd ?? r, r, len, seg, 1, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.z = -Math.PI / 2;
  mesh.position.x = (x0 + x1) / 2;
  parent.add(mesh);
  return mesh;
}

function addRingZ(parent: THREE.Object3D, z: number, radius: number, tube: number, mat: THREE.Material): void {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 36), mat);
  ring.position.z = z;
  parent.add(ring);
}

function addRingX(parent: THREE.Object3D, x: number, radius: number, tube: number, mat: THREE.Material): void {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 36), mat);
  ring.rotation.y = Math.PI / 2;
  ring.position.x = x;
  parent.add(ring);
}

function addPort(parent: THREE.Object3D, x: number, y: number, z: number, axis: 'z' | '-z' | 'x' | '-x', mats: Mats): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (axis === '-z') g.rotation.y = Math.PI;
  else if (axis === 'x') g.rotation.y = Math.PI / 2;
  else if (axis === '-x') g.rotation.y = -Math.PI / 2;

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.13, 10, 28), mats.dark);
  g.add(ring);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.4, 24), mats.hullShade);
  inner.rotation.x = Math.PI / 2;
  inner.position.z = -0.1;
  g.add(inner);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.66, 24), mats.dark);
  cap.position.z = 0.12;
  g.add(cap);
  parent.add(g);
}

function addHatch(parent: THREE.Object3D, x: number, y: number, z: number, mats: Mats): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.13, 10, 28), mats.dark);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.74, 24), mats.hullShade);
  cap.rotation.x = -Math.PI / 2;
  cap.position.y = 0.02;
  g.add(cap);
  parent.add(g);
}

function addWingX(parent: THREE.Object3D, y: number, z: number, dir: 1 | -1, startX: number, length: number, width: number, mats: Mats): void {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 0.12), mats.dark);
  bar.position.set(dir * (startX + 0.5), y, z);
  parent.add(bar);

  const panel = new THREE.Mesh(new THREE.BoxGeometry(length, 0.07, width), mats.solar);
  panel.position.set(dir * (startX + 1.0 + length / 2), y, z);
  parent.add(panel);

  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, width * 0.9), mats.dark);
  tip.position.set(dir * (startX + 1.0 + length), y, z);
  parent.add(tip);
}

function addWingZ(parent: THREE.Object3D, x: number, y: number, dir: 1 | -1, startZ: number, length: number, width: number, mats: Mats): void {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.0), mats.dark);
  bar.position.set(x, y, dir * (startZ + 0.5));
  parent.add(bar);

  const panel = new THREE.Mesh(new THREE.BoxGeometry(length, 0.07, width), mats.solar);
  panel.rotation.y = Math.PI / 2;
  panel.position.set(x, y, dir * (startZ + 1.0 + length / 2));
  parent.add(panel);

  const tip = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, 0.12, 0.12), mats.dark);
  tip.position.set(x, y, dir * (startZ + 1.0 + length));
  parent.add(tip);
}

function buildArm(g: THREE.Object3D, mats: Mats): void {
  const y = 2.45;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.5, 16), mats.gold);
  base.position.set(0, 2.2, -0.4);
  g.add(base);

  const s1 = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 3.6, 14), mats.hull);
  s1.rotation.x = Math.PI / 2;
  s1.position.set(0, y, 1.4);
  g.add(s1);

  const j1 = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 14), mats.gold);
  j1.position.set(0, y, 3.2);
  g.add(j1);

  const s2 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 4.2, 14), mats.hull);
  s2.rotation.z = -Math.PI / 2;
  s2.position.set(2.1, y, 3.2);
  g.add(s2);

  const j2 = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), mats.gold);
  j2.position.set(4.2, y, 3.2);
  g.add(j2);

  const s3 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.4, 14), mats.hull);
  s3.rotation.x = Math.PI / 2;
  s3.position.set(4.2, y, 4.4);
  g.add(s3);

  const end = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.7), mats.dark);
  end.position.set(4.2, y, 5.7);
  g.add(end);
}

function buildSmallArm(g: THREE.Object3D, x: number, y: number, z: number, mats: Mats): void {
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.4, 14), mats.gold);
  base.position.set(x, y + 0.15, z);
  g.add(base);

  const s1 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 2.4, 12), mats.hull);
  s1.rotation.x = Math.PI / 2;
  s1.position.set(x, y + 0.4, z + 1.2);
  g.add(s1);

  const j1 = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), mats.gold);
  j1.position.set(x, y + 0.4, z + 2.4);
  g.add(j1);

  const s2 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.0, 12), mats.hull);
  s2.rotation.z = -Math.PI / 2;
  s2.position.set(x + 1.0, y + 0.4, z + 2.4);
  g.add(s2);

  const j2 = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), mats.gold);
  j2.position.set(x + 2.0, y + 0.4, z + 2.4);
  g.add(j2);
}

function buildCore(mats: Mats): THREE.Group {
  const g = new THREE.Group();

  cylZ(g, -8.3, -4.5, 1.32, mats.gold, 24);
  cylZ(g, -4.5, -3.2, 1.46, mats.hullShade, 28);
  cylZ(g, -3.2, 2.8, 2.1, mats.hull, 36);
  addRingZ(g, -3.1, 2.13, 0.08, mats.dark);
  addRingZ(g, 2.7, 2.13, 0.08, mats.dark);

  cylZ(g, 2.8, 5.25, 1.42, mats.hull, 28);
  addRingZ(g, 5.2, 1.46, 0.07, mats.dark);

  const node = new THREE.Mesh(new THREE.SphereGeometry(1.5, 32, 22), mats.hull);
  node.position.z = 6.7;
  g.add(node);

  addPort(g, 0, 0, 8.12, 'z', mats);
  addPort(g, 1.42, 0, 6.7, 'x', mats);
  addPort(g, -1.42, 0, 6.7, '-x', mats);
  addPort(g, 0, 0, -8.3, '-z', mats);

  addWingX(g, 0, -5.6, 1, 2.1, 7.2, 2.2, mats);
  addWingX(g, 0, -5.6, -1, 2.1, 7.2, 2.2, mats);

  const rad1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 4.0, 2.4), mats.radiator);
  rad1.position.set(0, 4.1, -1.0);
  g.add(rad1);
  const rad2 = rad1.clone();
  rad2.position.y = -4.1;
  g.add(rad2);

  buildArm(g, mats);
  return g;
}

function buildWentian(mats: Mats): THREE.Group {
  const g = new THREE.Group();

  cylX(g, 0, 1.0, 1.32, mats.hullShade, 28);
  cylX(g, 1.0, 12.6, 2.1, mats.hull, 36);
  addRingX(g, 1.1, 2.13, 0.07, mats.dark);
  addRingX(g, 12.5, 2.13, 0.07, mats.dark);

  cylX(g, 12.6, 15.6, 2.1, mats.hullShade, 36);
  addRingX(g, 12.6, 2.14, 0.1, mats.gold);
  cylX(g, 15.6, 17.9, 1.5, mats.gold, 28);

  addHatch(g, 14.1, 2.12, 0, mats);

  addWingZ(g, 16.7, 0, 1, 2.2, 9.8, 2.6, mats);
  addWingZ(g, 16.7, 0, -1, 2.2, 9.8, 2.6, mats);

  buildSmallArm(g, 8.5, 2.12, 0, mats);
  return g;
}

function buildMengtian(mats: Mats): THREE.Group {
  const g = new THREE.Group();

  cylX(g, 0, 1.0, 1.32, mats.hullShade, 28);
  cylX(g, 1.0, 10.4, 2.1, mats.hull, 36);
  addRingX(g, 1.1, 2.13, 0.07, mats.dark);
  addRingX(g, 10.3, 2.13, 0.07, mats.dark);

  cylX(g, 10.4, 14.2, 2.1, mats.hullShade, 36);
  cylX(g, 14.2, 16.2, 2.1, mats.hull, 36);
  addRingX(g, 14.2, 2.14, 0.1, mats.gold);
  cylX(g, 16.2, 17.9, 1.5, mats.gold, 28);

  addHatch(g, 15.2, 2.12, 0, mats);

  addWingZ(g, 16.7, 0, 1, 2.2, 9.8, 2.6, mats);
  addWingZ(g, 16.7, 0, -1, 2.2, 9.8, 2.6, mats);
  return g;
}

function buildShenzhou(mats: Mats): THREE.Group {
  const g = new THREE.Group();

  cylZ(g, 0, 0.8, 1.05, mats.hullShade, 24);
  cylZ(g, 0.8, 3.2, 1.25, mats.hull, 28);
  addRingZ(g, 3.2, 1.27, 0.06, mats.dark);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.28, 2.1, 28), mats.hullShade);
  cap.rotation.x = Math.PI / 2;
  cap.position.z = 4.25;
  g.add(cap);

  cylZ(g, 5.3, 8.6, 1.36, mats.hull, 28);
  addRingZ(g, 5.3, 1.38, 0.06, mats.gold);
  addRingZ(g, 8.5, 1.38, 0.06, mats.dark);

  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 0.5, 20), mats.dark);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.z = 8.85;
  g.add(nozzle);

  addWingX(g, 0, 7.4, 1, 1.36, 5.0, 1.9, mats);
  addWingX(g, 0, 7.4, -1, 1.36, 5.0, 1.9, mats);

  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 8), mats.dark);
  ant.position.set(0, 1.35, 2.2);
  g.add(ant);
  return g;
}

function buildTianzhou(mats: Mats): THREE.Group {
  const g = new THREE.Group();

  cylZ(g, 0, 0.8, 1.1, mats.hullShade, 24);
  cylZ(g, 0.8, 6.6, 1.75, mats.hull, 32);
  addRingZ(g, 0.9, 1.78, 0.06, mats.gold);
  addRingZ(g, 3.6, 1.78, 0.06, mats.dark);
  addRingZ(g, 6.5, 1.78, 0.06, mats.dark);

  cylZ(g, 6.6, 10.6, 1.5, mats.hullShade, 28);
  addRingZ(g, 10.5, 1.52, 0.06, mats.dark);

  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 0.55, 20), mats.dark);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.z = 10.88;
  g.add(nozzle);

  addWingX(g, 0, 9.1, 1, 1.5, 6.0, 2.0, mats);
  addWingX(g, 0, 9.1, -1, 1.5, 6.0, 2.0, mats);

  const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 2.2), mats.dark);
  box.position.set(0, 1.78, 2.4);
  g.add(box);
  return g;
}

export function buildStation(): StationBuild {
  const mats = createMats();
  const root = new THREE.Group();

  const core = buildCore(mats);
  const wentian = buildWentian(mats);
  const mengtian = buildMengtian(mats);
  mengtian.rotation.y = Math.PI;
  const shenzhou = buildShenzhou(mats);
  const tianzhou = buildTianzhou(mats);
  tianzhou.rotation.y = Math.PI;

  const groups: Record<string, THREE.Group> = { core, wentian, mengtian, shenzhou, tianzhou };

  const docked: Record<string, THREE.Vector3> = {
    core: new THREE.Vector3(0, 0, 0),
    wentian: new THREE.Vector3(1.5, 0, 6.7),
    mengtian: new THREE.Vector3(-1.5, 0, 6.7),
    shenzhou: new THREE.Vector3(0, 0, 8.2),
    tianzhou: new THREE.Vector3(0, 0, -8.3)
  };

  for (const id of Object.keys(groups)) {
    const g = groups[id];
    g.position.copy(docked[id]);
    g.userData.moduleId = id;
    g.traverse((o) => {
      o.userData.moduleId = id;
    });
    root.add(g);
  }

  const explodeOffset: Record<string, THREE.Vector3> = {
    core: new THREE.Vector3(0, 0, 0),
    wentian: new THREE.Vector3(8, 0, 0),
    mengtian: new THREE.Vector3(-8, 0, 0),
    shenzhou: new THREE.Vector3(0, 0, 7),
    tianzhou: new THREE.Vector3(0, 0, -7)
  };

  const labelLocal: Record<string, THREE.Vector3> = {
    core: new THREE.Vector3(0, 2.8, -1.5),
    wentian: new THREE.Vector3(10.5, 2.8, 0),
    mengtian: new THREE.Vector3(10.5, 2.8, 0),
    shenzhou: new THREE.Vector3(0, 1.8, 4.5),
    tianzhou: new THREE.Vector3(0, 2.2, 5.0)
  };

  return { root, groups, docked, explodeOffset, labelLocal };
}
