import * as THREE from 'three';
import { makeTextSprite } from './labels';

export interface PlayerModel {
  group: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  head: THREE.Mesh;
  maskMat: THREE.MeshStandardMaterial;
  label: THREE.Sprite;
  ringMat: THREE.MeshBasicMaterial;
  ring: THREE.Mesh;
}

export function createPlayerModel(color: number, name: string): PlayerModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const suitMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15 });
  const suitDark = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.55), roughness: 0.65 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe8b38d, roughness: 0.7 });
  const maskMat = new THREE.MeshStandardMaterial({
    color: 0x8fdcf0,
    roughness: 0.15,
    metalness: 0.4,
    transparent: true,
    opacity: 0.85,
    emissive: 0x1b5a6b,
    emissiveIntensity: 0.4,
  });
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xb8c4c8, roughness: 0.35, metalness: 0.7 });

  // 身体
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.5, 8, 18), suitMat);
  torso.position.y = 1.16;
  torso.scale.set(1, 1, 0.82);
  body.add(torso);

  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.08, 6, 16), suitDark);
  hips.position.y = 0.83;
  hips.scale.set(1, 1, 0.85);
  body.add(hips);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.045, 8, 20), tankMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.95;
  body.add(belt);

  // 头
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.235, 20, 16), skinMat);
  head.position.y = 1.68;
  body.add(head);

  const mask = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.19, 0.14), maskMat);
  mask.position.set(0, 1.69, 0.18);
  body.add(mask);

  const maskStrap = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.025, 6, 20), suitDark);
  maskStrap.rotation.x = Math.PI / 2;
  maskStrap.position.y = 1.69;
  body.add(maskStrap);

  // 氧气瓶
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.62, 12), tankMat);
  tank.position.set(0, 1.18, -0.3);
  body.add(tank);
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8), suitDark);
  valve.position.set(0, 1.53, -0.3);
  body.add(valve);

  // 手臂
  const armGeo = new THREE.CapsuleGeometry(0.075, 0.34, 6, 12);
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.35, 1.45, 0);
  const leftArmMesh = new THREE.Mesh(armGeo, suitMat);
  leftArmMesh.position.y = -0.22;
  leftArmMesh.position.z = 0.02;
  leftArm.add(leftArmMesh);
  const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), skinMat);
  leftHand.position.y = -0.44;
  leftArm.add(leftHand);
  body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.35, 1.45, 0);
  const rightArmMesh = new THREE.Mesh(armGeo, suitMat);
  rightArmMesh.position.y = -0.22;
  rightArmMesh.position.z = 0.02;
  rightArm.add(rightArmMesh);
  const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), skinMat);
  rightHand.position.y = -0.44;
  rightArm.add(rightHand);
  body.add(rightArm);

  // 腿
  const legGeo = new THREE.CapsuleGeometry(0.095, 0.4, 6, 12);
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.15, 0.78, 0);
  const leftLegMesh = new THREE.Mesh(legGeo, suitDark);
  leftLegMesh.position.y = -0.28;
  leftLeg.add(leftLegMesh);
  const leftFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.34), tankMat);
  leftFin.position.set(0, -0.55, 0.1);
  leftLeg.add(leftFin);
  body.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.15, 0.78, 0);
  const rightLegMesh = new THREE.Mesh(legGeo, suitDark);
  rightLegMesh.position.y = -0.28;
  rightLeg.add(rightLegMesh);
  const rightFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.34), tankMat);
  rightFin.position.set(0, -0.55, 0.1);
  rightLeg.add(rightFin);
  body.add(rightLeg);

  // 地面/水中状态环
  const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.5, 24), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  group.add(ring);

  // 名字
  const label = makeTextSprite(name, { color: '#f2fbff', bg: 'rgba(8,20,26,0.55)', fontSize: 36, scale: 0.0072 });
  label.position.set(0, 2.28, 0);
  group.add(label);

  return { group, body, leftArm, rightArm, leftLeg, rightLeg, head, maskMat, label, ringMat, ring };
}

export interface BossModel {
  group: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  head: THREE.Group;
  jaw: THREE.Mesh;
  tail: THREE.Group;
  tailTip: THREE.Object3D;
  eyeMat: THREE.MeshBasicMaterial;
  hammerL: THREE.Group;
  hammerR: THREE.Group;
  hookAnchor: THREE.Object3D;
}

export function createBossModel(): BossModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const metal = new THREE.MeshStandardMaterial({
    color: 0x9aa7ae,
    roughness: 0.32,
    metalness: 0.9,
    emissive: 0x141c20,
    emissiveIntensity: 0.6,
  });
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x4c575e, roughness: 0.48, metalness: 0.85 });
  const rust = new THREE.MeshStandardMaterial({ color: 0xa16c42, roughness: 0.8, metalness: 0.45 });
  const bone = new THREE.MeshStandardMaterial({ color: 0xd0c8b2, roughness: 0.66, metalness: 0.15 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3a2a });

  // 骨盆与脊柱
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.5, 0.7), metalDark);
  pelvis.position.y = 1.55;
  body.add(pelvis);

  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 1.5, 10), metal);
  spine.position.y = 2.3;
  body.add(spine);

  // 胸腔装甲
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.02, 0.42), metalDark);
  chest.position.set(0, 2.36, -0.02);
  body.add(chest);
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.08), metal);
  chestPlate.position.set(0, 2.4, 0.22);
  body.add(chestPlate);
  const emblem = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 16), rust);
  emblem.position.set(0, 2.42, 0.28);
  body.add(emblem);

  // 肋骨
  for (let i = 0; i < 5; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.62 - i * 0.04, 0.045, 6, 18, Math.PI * 1.35), rust);
    rib.rotation.x = Math.PI / 2;
    rib.rotation.z = -Math.PI * 0.175;
    rib.position.set(0, 2.72 - i * 0.2, 0);
    body.add(rib);
  }

  const shoulder = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.34, 0.55), metalDark);
  shoulder.position.y = 2.98;
  body.add(shoulder);
  [-1, 1].forEach((side) => {
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), metal);
    pauldron.position.set(side * 1.0, 3.02, 0.02);
    pauldron.scale.set(1, 0.8, 1);
    body.add(pauldron);
  });

  // 头颅
  const head = new THREE.Group();
  head.position.set(0, 3.18, 0.22);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.62, 0.95), bone);
  skull.position.set(0, 0, 0.35);
  head.add(skull);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.32, 0.7), bone);
  snout.position.set(0, -0.13, 1.0);
  head.add(snout);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), metalDark);
  nose.position.set(0, -0.1, 1.36);
  head.add(nose);

  // 鼠须
  const whiskerMat = new THREE.MeshBasicMaterial({ color: 0xcfd8d4 });
  [-1, 1].forEach((side) => {
    for (let w = 0; w < 3; w++) {
      const whisker = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.004, 0.95, 4), whiskerMat);
      whisker.position.set(side * 0.32, -0.12 + w * 0.09, 1.1);
      whisker.rotation.z = side * (Math.PI / 2 - 0.15);
      whisker.rotation.y = side * (0.25 - w * 0.2);
      head.add(whisker);
    }
  });

  const earGeo = new THREE.TorusGeometry(0.3, 0.08, 6, 14);
  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(earGeo, metalDark);
    ear.position.set(side * 0.42, 0.32, 0.18);
    ear.rotation.y = side * 0.45;
    head.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), eyeMat);
    eye.position.set(side * 0.22, 0.02, 0.76);
    head.add(eye);
    const eyeGlow = new THREE.PointLight(0xff2a1a, 3.5, 4.2, 2);
    eyeGlow.position.set(side * 0.22, 0.05, 0.86);
    head.add(eyeGlow);
  });

  // 下颌与牙齿
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.66), bone);
  jaw.position.set(0, -0.34, 0.92);
  head.add(jaw);
  for (let i = 0; i < 5; i++) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 6), bone);
    tooth.position.set(-0.16 + i * 0.08, -0.44, 1.1);
    tooth.rotation.x = Math.PI;
    head.add(tooth);
  }
  body.add(head);

  // 手臂 + 大锤
  function makeArm(side: number): { arm: THREE.Group; hammer: THREE.Group } {
    const arm = new THREE.Group();
    arm.position.set(side * 1.0, 2.94, 0.05);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.55, 6, 10), metal);
    upper.position.y = -0.35;
    arm.add(upper);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), metalDark);
    elbow.position.y = -0.72;
    arm.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.5, 6, 10), metal);
    fore.position.set(0, -1.02, 0.16);
    fore.rotation.x = -0.4;
    arm.add(fore);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.26), rust);
    hand.position.set(0, -1.28, 0.38);
    arm.add(hand);

    const hammer = new THREE.Group();
    hammer.position.set(0, -1.32, 0.42);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.75, 10), rust);
    handle.position.set(0, 0.5, 0.15);
    handle.rotation.x = 0.26;
    hammer.add(handle);
    const headBox = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.52, 0.52), metal);
    headBox.position.set(0, 1.35, 0.37);
    hammer.add(headBox);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 12), metalDark);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 1.35, 0.37);
    hammer.add(band);
    arm.add(hammer);
    body.add(arm);
    return { arm, hammer };
  }

  const left = makeArm(-1);
  const right = makeArm(1);

  // 腿
  function makeLeg(side: number): THREE.Group {
    const leg = new THREE.Group();
    leg.position.set(side * 0.52, 1.55, -0.05);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.48, 6, 10), metal);
    thigh.position.set(0, -0.3, 0.02);
    leg.add(thigh);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), metalDark);
    knee.position.y = -0.63;
    leg.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.42, 6, 10), metal);
    shin.position.set(0, -0.9, 0.06);
    leg.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.62), metalDark);
    foot.position.set(0, -1.2, 0.2);
    leg.add(foot);
    body.add(leg);
    return leg;
  }
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // 尾巴（分段）
  const tail = new THREE.Group();
  tail.position.set(0, 1.62, -0.42);
  let parent: THREE.Object3D = tail;
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, 0, -0.42);
    if (i === 0) seg.position.set(0, 0.05, -0.1);
    const link = new THREE.Mesh(new THREE.CylinderGeometry(0.07 - i * 0.006, 0.08 - i * 0.006, 0.44, 6), metalDark);
    link.rotation.x = Math.PI / 2;
    seg.add(link);
    seg.rotation.y = i === 0 ? 0 : 0.12;
    parent.add(seg);
    parent = seg;
  }
  const tailTip = new THREE.Object3D();
  tailTip.position.set(0, 0, -0.5);
  parent.add(tailTip);

  // 尾端鱼钩
  const hookGroup = new THREE.Group();
  const hookShank = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6), metal);
  hookShank.rotation.x = Math.PI / 2;
  hookGroup.add(hookShank);
  const hookCurve = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 6, 14, Math.PI * 1.35), rust);
  hookCurve.rotation.set(0, Math.PI / 2, Math.PI * 0.15);
  hookCurve.position.set(0, -0.16, -0.35);
  hookGroup.add(hookCurve);
  tailTip.add(hookGroup);
  body.add(tail);

  const hookAnchor = new THREE.Object3D();
  hookAnchor.position.set(0, -0.16, -0.42);
  tailTip.add(hookAnchor);

  return {
    group,
    body,
    leftArm: left.arm,
    rightArm: right.arm,
    leftLeg,
    rightLeg,
    head,
    jaw,
    tail,
    tailTip,
    eyeMat,
    hammerL: left.hammer,
    hammerR: right.hammer,
    hookAnchor,
  };
}

export interface HookModel {
  group: THREE.Group;
  line: THREE.Mesh;
  head: THREE.Group;
  light: THREE.PointLight;
}

export function createHookModel(): HookModel {
  const group = new THREE.Group();
  const lineMat = new THREE.MeshStandardMaterial({
    color: 0xb8c6cc,
    roughness: 0.3,
    metalness: 0.9,
    emissive: 0x173038,
  });
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 5), lineMat);
  group.add(line);

  const head = new THREE.Group();
  const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.36, 6), lineMat);
  head.add(shank);
  const curve = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 6, 14, Math.PI * 1.4), lineMat);
  curve.rotation.set(0, Math.PI / 2, Math.PI * 0.1);
  curve.position.set(0, -0.16, -0.3);
  head.add(curve);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 6), lineMat);
  tip.position.set(0, -0.34, -0.14);
  head.add(tip);
  group.add(head);

  const light = new THREE.PointLight(0xff6a4a, 1.8, 4.5, 2);
  head.add(light);

  group.visible = false;
  return { group, line, head, light };
}

export function createTelegraphRing(color = 0xff5a3c): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.7,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.02, 40), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  return { mesh, mat };
}
