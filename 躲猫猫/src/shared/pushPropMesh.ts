import * as THREE from 'three';
import type { PushItemDef } from './pushProps';

/** 根据小物件定义构建 Three.js 外观（单机与联机渲染共用） */
export function createPushPropMesh(def: PushItemDef): THREE.Group {
  const group = new THREE.Group();
  const mainMat = new THREE.MeshStandardMaterial({
    color: def.color,
    roughness: def.kind === 'vase' ? 0.35 : 0.68,
    metalness: def.kind === 'vase' ? 0.08 : 0.16,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: def.accent,
    roughness: 0.55,
    metalness: 0.2,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: 0.6, metalness: 0.25 });

  const add = (mesh: THREE.Mesh, castShadow = true) => {
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  if (def.kind === 'books') {
    // 三本厚书叠放，封面与书页错落
    const layers = 3;
    const t = (def.hy * 2) / layers;
    for (let i = 0; i < layers; i++) {
      const w = def.hx * 2 * (0.98 - i * 0.05);
      const d = def.hz * 2 * (0.96 - i * 0.06);
      const book = new THREE.Mesh(new THREE.BoxGeometry(w, t * 0.86, d), mainMat);
      book.position.y = -def.hy + t * (i + 0.5);
      book.rotation.y = (i === 0 ? 0.04 : i === 1 ? -0.12 : 0.1) * (def.hx > 0.1 ? 1 : -1);
      add(book);
      const pages = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, t * 0.52, d * 0.96), accentMat);
      pages.position.copy(book.position);
      pages.position.z += 0.004;
      pages.rotation.y = book.rotation.y;
      add(pages);
    }
  } else if (def.kind === 'clock') {
    // 木壳座钟：钟体 + 拱顶 + 底座 + 圆形表盘与指针
    const body = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 2, def.hy * 1.75, def.hz * 2), mainMat);
    body.position.y = -def.hy * 0.08;
    add(body);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 2.1, def.hy * 0.14, def.hz * 2.12), mainMat);
    crown.position.y = def.hy * 0.93;
    add(crown);
    const base = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 2.12, def.hy * 0.24, def.hz * 2.15), accentMat);
    base.position.y = -def.hy * 0.88;
    add(base);
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(def.hx * 0.7, def.hx * 0.7, 0.012, 20), accentMat);
    dial.rotation.x = Math.PI / 2;
    dial.position.set(0, 0.006, def.hz + 0.004);
    add(dial, false);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.008, def.hx * 0.42, 0.006), darkMat);
    hand.position.set(0, 0.006 + def.hx * 0.16, def.hz + 0.012);
    add(hand, false);
    const hand2 = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 0.34, 0.008, 0.006), darkMat);
    hand2.position.set(def.hx * 0.14, 0.006, def.hz + 0.012);
    add(hand2, false);
  } else if (def.kind === 'vase') {
    // 青瓷花瓶：车削轮廓 + 釉色环带
    const R = def.radius;
    const H = def.hy;
    const pts = [
      new THREE.Vector2(R * 0.52, -H),
      new THREE.Vector2(R * 0.72, -H * 0.82),
      new THREE.Vector2(R, -H * 0.25),
      new THREE.Vector2(R * 0.96, H * 0.12),
      new THREE.Vector2(R * 0.56, H * 0.55),
      new THREE.Vector2(R * 0.44, H * 0.76),
      new THREE.Vector2(R * 0.66, H * 0.94),
      new THREE.Vector2(R * 0.58, H),
    ];
    const vase = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), mainMat);
    add(vase);
    const band = new THREE.Mesh(new THREE.TorusGeometry(R * 0.62, 0.008, 6, 20), accentMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = H * 0.68;
    add(band, false);
  } else if (def.kind === 'crate') {
    // 木收纳箱：箱体 + 深色包边 + 金属锁扣
    const body = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 2, def.hy * 2, def.hz * 2), mainMat);
    add(body);
    for (const sy of [-1, 1]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 2.06, def.hy * 0.22, def.hz * 2.06), accentMat);
      trim.position.y = sy * def.hy * 0.86;
      add(trim, false);
    }
    for (const sx of [-1, 1]) {
      const corner = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 0.16, def.hy * 2.04, def.hz * 2.04), accentMat);
      corner.position.x = sx * def.hx * 0.9;
      add(corner, false);
    }
    const lock = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 0.32, def.hy * 0.42, 0.012), accentMat);
    lock.position.set(0, def.hy * 0.1, def.hz + 0.006);
    add(lock, false);
  } else {
    // 老式收音机：机身 + 面板 + 扬声器 + 旋钮 + 提手
    const body = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 2, def.hy * 2, def.hz * 2), mainMat);
    add(body);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 1.84, def.hy * 1.66, 0.01), accentMat);
    panel.position.z = def.hz + 0.004;
    add(panel, false);
    const speaker = new THREE.Mesh(new THREE.CylinderGeometry(def.hy * 0.56, def.hy * 0.56, 0.014, 18), darkMat);
    speaker.rotation.x = Math.PI / 2;
    speaker.position.set(-def.hx * 0.36, 0, def.hz + 0.012);
    add(speaker, false);
    for (const dy of [-0.35, 0.35]) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(def.hy * 0.15, def.hy * 0.15, 0.02, 12), darkMat);
      knob.rotation.x = Math.PI / 2;
      knob.position.set(def.hx * 0.5, def.hy * dy, def.hz + 0.015);
      add(knob, false);
    }
    const handle = new THREE.Mesh(new THREE.BoxGeometry(def.hx * 0.9, 0.022, 0.03), accentMat);
    handle.position.y = def.hy * 0.94;
    add(handle, false);
  }

  return group;
}
