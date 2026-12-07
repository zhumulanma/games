import * as THREE from 'three';
import type { RoleId } from '../config';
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

export function createPlayerModel(color: number, name: string, role: RoleId): PlayerModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  // 整体缩小玩家，让鼠王显得更具压迫感
  body.scale.setScalar(0.8);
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
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b373d, roughness: 0.42, metalness: 0.68 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xc9f2fa,
    roughness: 0.06,
    metalness: 0.12,
    transparent: true,
    opacity: 0.42,
    emissive: 0x1d5360,
    emissiveIntensity: 0.25,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: role === 'doctor' ? 0x9fc9d6 : 0x2e383b,
    roughness: 0.78,
    metalness: 0.08,
  });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x22292d, roughness: 0.72, metalness: 0.22 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.92 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.82 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xe04a3a, roughness: 0.42, metalness: 0.08 });

  // 身体（第一个子节点保持为躯干，受击闪光依赖此顺序）
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.5, 8, 18), suitMat);
  torso.position.y = 1.16;
  torso.scale.set(1, 1, 0.82);
  body.add(torso);

  const chestPlate = new THREE.Mesh(new THREE.CapsuleGeometry(0.245, 0.2, 6, 16), suitDark);
  chestPlate.position.set(0, 1.27, 0.12);
  chestPlate.scale.set(1, 1, 0.62);
  body.add(chestPlate);

  const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.46, 0.03), tankMat);
  zipper.position.set(0, 1.22, 0.235);
  body.add(zipper);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 6, 18), suitDark);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.53;
  body.add(collar);

  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.08, 6, 16), suitDark);
  hips.position.y = 0.83;
  hips.scale.set(1, 1, 0.85);
  body.add(hips);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.045, 8, 20), tankMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.95;
  body.add(belt);
  for (const side of [-1, 1]) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.15, 0.08), bootMat);
    pouch.position.set(side * 0.23, 0.92, 0.06);
    pouch.rotation.z = side * 0.08;
    body.add(pouch);
  }

  // 肩甲
  for (const side of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), suitDark);
    pad.scale.set(1.15, 0.7, 1.05);
    pad.position.set(side * 0.3, 1.45, 0.01);
    body.add(pad);
    const padRim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 5, 14), tankMat);
    padRim.rotation.x = Math.PI / 2;
    padRim.position.set(side * 0.3, 1.39, 0.01);
    body.add(padRim);
  }

  // 头
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.14, 14), skinMat);
  neck.position.y = 1.56;
  body.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.235, 22, 18), skinMat);
  head.position.y = 1.68;
  body.add(head);

  // 耳朵、发帽与鼻梁
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), skinMat);
    ear.scale.set(0.7, 1, 0.55);
    ear.position.set(side * 0.235, 1.68, 0.0);
    body.add(ear);
  }
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.242, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    hairMat
  );
  hair.position.set(0, 1.7, -0.01);
  hair.scale.set(1, 0.92, 1.02);
  body.add(hair);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), skinMat);
  nose.position.set(0, 1.655, 0.228);
  nose.scale.set(1, 0.9, 1.2);
  body.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.016, 0.015), suitDark);
  mouth.position.set(0, 1.6, 0.225);
  body.add(mouth);

  // 潜水面镜：框体 + 双镜片 + 呼吸调节器
  const maskFrame = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.2, 0.12), frameMat);
  maskFrame.position.set(0, 1.7, 0.19);
  body.add(maskFrame);
  const maskGlass = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.145, 0.035), maskMat);
  maskGlass.position.set(0, 1.7, 0.26);
  body.add(maskGlass);
  const maskDivider = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.14, 0.04), frameMat);
  maskDivider.position.set(0, 1.7, 0.275);
  body.add(maskDivider);
  for (const side of [-1, 1]) {
    const lensRim = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.012, 5, 16), frameMat);
    lensRim.position.set(side * 0.078, 1.705, 0.282);
    body.add(lensRim);
    const maskBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.025, 8), tankMat);
    maskBolt.rotation.x = Math.PI / 2;
    maskBolt.position.set(side * 0.16, 1.7, 0.255);
    body.add(maskBolt);
  }
  const regulator = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.042, 0.09, 10), frameMat);
  regulator.rotation.x = Math.PI / 2;
  regulator.position.set(0, 1.585, 0.27);
  body.add(regulator);
  const maskStrap = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.025, 6, 20), suitDark);
  maskStrap.rotation.x = Math.PI / 2;
  maskStrap.position.y = 1.69;
  body.add(maskStrap);

  // 背包与职业装备（不同职业有明显剪影）
  if (role === 'diver') {
    // 双氧气瓶
    [-0.12, 0.12].forEach((x) => {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.62, 14), tankMat);
      tank.position.set(x, 1.18, -0.3);
      body.add(tank);
      for (const bandY of [1.02, 1.34]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.015, 5, 16), frameMat);
        band.rotation.x = Math.PI / 2;
        band.position.set(x, bandY, -0.3);
        body.add(band);
      }
      const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.1, 8), suitDark);
      valve.position.set(x, 1.54, -0.3);
      body.add(valve);
      const hoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, 1.53, -0.3),
        new THREE.Vector3(x * 1.25, 1.72, -0.08),
        new THREE.Vector3(Math.sign(x) * 0.18, 1.72, 0.16),
      ]);
      const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 12, 0.021, 6, false), bootMat);
      body.add(hose);
    });
    const tankStrapGeo = new THREE.BoxGeometry(0.045, 0.42, 0.035);
    [-0.16, 0.16].forEach((x) => {
      const strap = new THREE.Mesh(tankStrapGeo, bootMat);
      strap.position.set(x, 1.38, -0.16);
      body.add(strap);
    });
    const headLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 12), frameMat);
    headLamp.rotation.x = Math.PI / 2;
    headLamp.position.set(0, 1.85, 0.18);
    body.add(headLamp);
    const lampGlass = new THREE.Mesh(new THREE.CircleGeometry(0.042, 16), glassMat);
    lampGlass.position.set(0, 1.85, 0.218);
    body.add(lampGlass);
  } else if (role === 'mechanic') {
    // 工具箱 + 扳手
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.24), new THREE.MeshStandardMaterial({ color: 0xc2762c, roughness: 0.6, metalness: 0.3 }));
    box.position.set(0, 1.18, -0.3);
    body.add(box);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 6, 12, Math.PI), tankMat);
    handle.position.set(0, 1.32, -0.3);
    body.add(handle);
    const wrenchShaft = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.05), tankMat);
    wrenchShaft.position.set(0.3, 1.12, -0.2);
    wrenchShaft.rotation.z = 0.45;
    body.add(wrenchShaft);
    const wrenchHead = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.03, 6, 10, Math.PI * 1.3), tankMat);
    wrenchHead.position.set(0.42, 1.36, -0.2);
    wrenchHead.rotation.z = 0.45;
    body.add(wrenchHead);
    // 安全帽
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0xffc23c, roughness: 0.45, metalness: 0.2 }));
    helmet.position.set(0, 1.82, 0);
    helmet.scale.set(1, 0.9, 1);
    body.add(helmet);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.035, 18), new THREE.MeshStandardMaterial({ color: 0xe0a22c, roughness: 0.5 }));
    brim.position.set(0, 1.78, 0.03);
    body.add(brim);
    const helmetLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.07, 10), frameMat);
    helmetLamp.rotation.x = Math.PI / 2;
    helmetLamp.position.set(0, 1.86, 0.2);
    body.add(helmetLamp);
    const helmetLens = new THREE.Mesh(new THREE.CircleGeometry(0.038, 14), glassMat);
    helmetLens.position.set(0, 1.86, 0.238);
    body.add(helmetLens);
    for (const side of [-1, 1]) {
      const goggle = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.014, 5, 14), frameMat);
      goggle.position.set(side * 0.08, 1.82, 0.205);
      body.add(goggle);
      const goggleGlass = new THREE.Mesh(new THREE.CircleGeometry(0.043, 14), glassMat);
      goggleGlass.position.set(side * 0.08, 1.82, 0.218);
      body.add(goggleGlass);
    }
    // 背带工装与工具腰带
    const bib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.055), suitDark);
    bib.position.set(0, 1.24, 0.225);
    body.add(bib);
    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.03), bootMat);
      strap.position.set(side * 0.115, 1.43, 0.21);
      strap.rotation.z = side * 0.08;
      body.add(strap);
      const beltPouch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.09), new THREE.MeshStandardMaterial({ color: 0x6a4a2c, roughness: 0.88 }));
      beltPouch.position.set(side * 0.23, 0.93, 0.1);
      body.add(beltPouch);
    }
    const boxLatchGeo = new THREE.BoxGeometry(0.06, 0.04, 0.02);
    for (const side of [-1, 1]) {
      const latch = new THREE.Mesh(boxLatchGeo, tankMat);
      latch.position.set(side * 0.12, 1.3, -0.42);
      body.add(latch);
    }
  } else if (role === 'doctor') {
    // 白大褂 + 红十字 + 药箱
    const coatMat = new THREE.MeshStandardMaterial({ color: 0xf2f0e8, roughness: 0.82 });
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0xe63a3a,
      emissive: 0x7a1010,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    });
    const coat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.045), coatMat);
    coat.position.set(0, 1.08, 0.27);
    body.add(coat);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.02), crossMat);
    crossV.position.set(0, 1.2, 0.3);
    body.add(crossV);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.02), crossMat);
    crossH.position.set(0, 1.2, 0.3);
    body.add(crossH);
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.035), coatMat);
      lapel.position.set(side * 0.11, 1.39, 0.285);
      lapel.rotation.z = side * 0.5;
      body.add(lapel);
      const button = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 8), suitDark);
      button.rotation.x = Math.PI / 2;
      button.position.set(0, 1.33 - side * 0.1, 0.3);
      body.add(button);
    }
    // 听诊器
    const stethoTorus = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.018, 5, 20), frameMat);
    stethoTorus.rotation.x = Math.PI / 2;
    stethoTorus.position.set(0, 1.53, 0.05);
    body.add(stethoTorus);
    for (const side of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.14, 1.51, 0.06),
        new THREE.Vector3(side * 0.17, 1.35, 0.18),
        new THREE.Vector3(side * 0.07, 1.2, 0.28),
      ]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.014, 5, false), frameMat);
      body.add(tube);
    }
    const chestPiece = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 12), tankMat);
    chestPiece.rotation.x = Math.PI / 2;
    chestPiece.position.set(0, 1.18, 0.29);
    body.add(chestPiece);
    // 眼镜
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.01, 5, 14), frameMat);
      rim.position.set(side * 0.078, 1.705, 0.24);
      body.add(rim);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 14), glassMat);
      lens.position.set(side * 0.078, 1.705, 0.252);
      body.add(lens);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.015), frameMat);
    bridge.position.set(0, 1.705, 0.245);
    body.add(bridge);
    const kit = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.22), coatMat);
    kit.position.set(0, 1.18, -0.34);
    body.add(kit);
    const kitHandle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 5, 14, Math.PI), tankMat);
    kitHandle.position.set(0, 1.31, -0.34);
    body.add(kitHandle);
    for (const side of [-1, 1]) {
      const kitLatch = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.02), tankMat);
      kitLatch.position.set(side * 0.1, 1.24, -0.46);
      body.add(kitLatch);
    }
    const kitCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.02), crossMat);
    kitCrossV.position.set(0, 1.18, -0.46);
    body.add(kitCrossV);
    const kitCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.02), crossMat);
    kitCrossH.position.set(0, 1.18, -0.46);
    body.add(kitCrossH);
    const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.018, 16), tankMat);
    mirror.rotation.x = Math.PI / 2;
    mirror.position.set(0, 1.84, 0.19);
    body.add(mirror);
    const mirrorRim = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.014, 5, 18), frameMat);
    mirrorRim.position.set(0, 1.84, 0.2);
    body.add(mirrorRim);
    const mirrorStrap = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.016, 5, 20), bootMat);
    mirrorStrap.rotation.x = Math.PI / 2;
    mirrorStrap.position.set(0, 1.8, -0.02);
    body.add(mirrorStrap);
  } else {
    // 厨师：汤锅背包 + 围裙 + 厨师帽
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.34, 16), tankMat);
    pot.position.set(0, 1.18, -0.33);
    body.add(pot);
    for (const side of [-1, 1]) {
      const potHandle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 5, 12, Math.PI), frameMat);
      potHandle.rotation.y = Math.PI / 2;
      potHandle.rotation.z = side * Math.PI * 0.5;
      potHandle.position.set(side * 0.21, 1.22, -0.33);
      body.add(potHandle);
    }
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.04, 16), suitDark);
    lid.position.set(0, 1.37, -0.33);
    body.add(lid);
    const lidKnob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), tankMat);
    lidKnob.position.set(0, 1.41, -0.33);
    body.add(lidKnob);
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.04), whiteMat);
    apron.position.set(0, 1.06, 0.27);
    body.add(apron);
    for (const side of [-1, 1]) {
      const apronStrap = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.025), whiteMat);
      apronStrap.position.set(side * 0.14, 1.44, 0.22);
      apronStrap.rotation.z = side * 0.16;
      body.add(apronStrap);
    }
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.025), new THREE.MeshStandardMaterial({ color: 0xe4e0d2, roughness: 0.88 }));
    pocket.position.set(0.08, 0.98, 0.29);
    body.add(pocket);
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.025), new THREE.MeshStandardMaterial({ color: 0xcf5a48, roughness: 0.9 }));
    towel.position.set(-0.12, 1.0, 0.3);
    towel.rotation.z = 0.14;
    body.add(towel);
    const neckerchief = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.028, 5, 16), redMat);
    neckerchief.rotation.x = Math.PI / 2;
    neckerchief.position.set(0, 1.52, 0.02);
    body.add(neckerchief);
    // 腰侧厨具
    const ladleHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 8), tankMat);
    ladleHandle.position.set(-0.31, 1.02, 0.02);
    ladleHandle.rotation.z = 0.28;
    body.add(ladleHandle);
    const ladleBowl = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), tankMat);
    ladleBowl.position.set(-0.37, 0.84, 0.02);
    ladleBowl.rotation.x = Math.PI;
    body.add(ladleBowl);
    const cleaver = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.2, 0.025), tankMat);
    cleaver.position.set(0.31, 0.94, 0.05);
    cleaver.rotation.z = -0.12;
    body.add(cleaver);
    const cleaverHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 8), bootMat);
    cleaverHandle.position.set(0.28, 1.1, 0.05);
    cleaverHandle.rotation.z = -0.12;
    body.add(cleaverHandle);
    const hatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.18, 16), whiteMat);
    hatBase.position.set(0, 1.91, 0);
    body.add(hatBase);
    const hatBand = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.018, 5, 18), suitDark);
    hatBand.rotation.x = Math.PI / 2;
    hatBand.position.set(0, 1.84, 0);
    body.add(hatBand);
    const hatPuff = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), new THREE.MeshStandardMaterial({ color: 0xf7f5ea, roughness: 0.9 }));
    hatPuff.position.set(0, 2.06, 0);
    hatPuff.scale.set(1, 0.75, 1);
    body.add(hatPuff);
    for (const [px, py, pr] of [
      [-0.14, 2.04, 0.14],
      [0.14, 2.04, 0.14],
      [0, 2.12, 0.13],
    ]) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(pr, 12, 9), whiteMat);
      puff.position.set(px, py, 0);
      body.add(puff);
    }
  }

  // 手臂
  const armGeo = new THREE.CapsuleGeometry(0.075, 0.34, 6, 12);
  const makeArm = (side: number): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.35, 1.45, 0);
    const upper = new THREE.Mesh(armGeo, suitMat);
    upper.position.y = -0.22;
    upper.position.z = 0.02;
    arm.add(upper);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), suitDark);
    elbow.position.set(0, -0.4, 0.02);
    arm.add(elbow);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.06, 10), suitDark);
    cuff.position.set(0, -0.4, 0.02);
    arm.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), gloveMat);
    hand.scale.set(0.9, 1.05, 0.85);
    hand.position.set(0, -0.47, 0.03);
    arm.add(hand);
    for (let f = 0; f < 3; f++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.055, 4, 6), gloveMat);
      finger.position.set(-0.035 + f * 0.035, -0.54, 0.04);
      arm.add(finger);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.04, 4, 6), gloveMat);
    thumb.position.set(side * -0.065, -0.49, 0.06);
    thumb.rotation.z = side * 0.7;
    arm.add(thumb);
    body.add(arm);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 腿
  const legGeo = new THREE.CapsuleGeometry(0.095, 0.4, 6, 12);
  const makeLeg = (side: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.15, 0.78, 0);
    const shin = new THREE.Mesh(legGeo, suitDark);
    shin.position.y = -0.28;
    leg.add(shin);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), suitMat);
    knee.position.set(0, -0.27, 0.045);
    knee.scale.set(1, 0.8, 0.75);
    leg.add(knee);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.12, 0.2), bootMat);
    boot.position.set(0, -0.48, 0.03);
    leg.add(boot);
    const bootCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.05, 10), suitMat);
    bootCuff.position.set(0, -0.41, 0.02);
    leg.add(bootCuff);
    if (role === 'diver') {
      // 脚蹼：更长的蹼面 + 固定带
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.045, 0.4), tankMat);
      fin.position.set(0, -0.54, 0.16);
      fin.rotation.x = 0.08;
      leg.add(fin);
      const finStrap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.05), bootMat);
      finStrap.position.set(0, -0.51, 0.0);
      leg.add(finStrap);
    } else {
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.25), new THREE.MeshStandardMaterial({ color: 0x161b1e, roughness: 0.9 }));
      sole.position.set(0, -0.55, 0.05);
      leg.add(sole);
      const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), tankMat);
      toeCap.scale.set(1, 0.55, 0.8);
      toeCap.position.set(0, -0.51, 0.15);
      leg.add(toeCap);
    }
    body.add(leg);
    return leg;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // 地面/水中状态环
  const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.5, 24), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.scale.setScalar(0.85);
  group.add(ring);

  // 名字
  const label = makeTextSprite(name, { color: '#f2fbff', bg: 'rgba(8,20,26,0.55)', fontSize: 36, scale: 0.0072 });
  label.position.set(0, 1.95, 0);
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
  tailSegments: THREE.Group[];
  tailTip: THREE.Object3D;
  tailHook: THREE.Group;
  eyeMat: THREE.MeshBasicMaterial;
  hammerL: THREE.Group;
  hammerR: THREE.Group;
  hookAnchor: THREE.Object3D;
}

export function createBossModel(): BossModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const metal = new THREE.MeshPhysicalMaterial({
    color: 0xa7b4bb,
    roughness: 0.26,
    metalness: 0.95,
    clearcoat: 0.35,
    clearcoatRoughness: 0.4,
    emissive: 0x101a1e,
    emissiveIntensity: 0.5,
  });
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x3d474d, roughness: 0.42, metalness: 0.9 });
  const rust = new THREE.MeshStandardMaterial({ color: 0xa5673b, roughness: 0.86, metalness: 0.35 });
  const bone = new THREE.MeshStandardMaterial({ color: 0xb6a98d, roughness: 0.68, metalness: 0.04 });
  const fur = new THREE.MeshStandardMaterial({ color: 0x574c43, roughness: 0.96, metalness: 0.01 });
  const furDark = new THREE.MeshStandardMaterial({ color: 0x332d29, roughness: 0.98, metalness: 0.01 });
  const flesh = new THREE.MeshStandardMaterial({ color: 0x9c6a61, roughness: 0.86, metalness: 0.03 });
  const earInner = new THREE.MeshStandardMaterial({ color: 0x5d3a35, roughness: 0.9, metalness: 0.02 });
  const gum = new THREE.MeshStandardMaterial({ color: 0x6b3a3a, roughness: 0.72, metalness: 0.03 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.9, metalness: 0.08 });
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xd7c7a2, roughness: 0.46, metalness: 0.03 });
  const socketMat = new THREE.MeshStandardMaterial({ color: 0x101416, roughness: 0.75, metalness: 0.2 });
  const clawMat = new THREE.MeshStandardMaterial({ color: 0x292522, roughness: 0.38, metalness: 0.55 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xe02a1c, toneMapped: false });

  // 骨盆：圆润骨架 + 髋部装甲带
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.72, 24, 18), metalDark);
  pelvis.scale.set(1.05, 0.62, 0.86);
  pelvis.position.y = 1.55;
  body.add(pelvis);
  const hipBand = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.68, 0.24, 20, 1, true), rust);
  hipBand.position.y = 1.43;
  body.add(hipBand);
  for (const side of [-1, 1]) {
    const hipPlate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.38, 0.14), metal);
    hipPlate.position.set(side * 0.48, 1.52, 0.42);
    hipPlate.rotation.y = side * 0.35;
    body.add(hipPlate);
  }

  // 脊柱与椎节
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 1.46, 12), metal);
  spine.position.set(0, 2.3, -0.02);
  body.add(spine);
  for (let i = 0; i < 6; i++) {
    const vertebra = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.034, 6, 14), rust);
    vertebra.rotation.x = Math.PI / 2;
    vertebra.position.set(0, 1.74 + i * 0.18, -0.02);
    body.add(vertebra);
  }

  // 胸腔：圆弧胸廓 + 分层装甲
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.66, 24, 18), metalDark);
  chest.scale.set(0.95, 1.08, 0.74);
  chest.position.set(0, 2.4, 0);
  body.add(chest);
  for (let i = 0; i < 3; i++) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.62 - i * 0.04, 0.17, 0.12), metal);
    plate.position.set(0, 2.24 + i * 0.22, 0.38);
    plate.rotation.x = -0.1;
    body.add(plate);
    for (const side of [-1, 1]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), rust);
      rivet.position.set(side * (0.25 - i * 0.02), 2.24 + i * 0.22, 0.45);
      body.add(rivet);
    }
  }
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.1), metalDark);
  chestPlate.position.set(0, 2.48, 0.44);
  body.add(chestPlate);
  const emblem = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.04, 8, 20), rust);
  emblem.position.set(0, 2.48, 0.51);
  body.add(emblem);
  const emblemCore = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), metal);
  emblemCore.position.set(0, 2.48, 0.5);
  body.add(emblemCore);

  // 肋骨
  for (let i = 0; i < 5; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.6 - i * 0.035, 0.04, 6, 18, Math.PI * 1.25), rust);
    rib.rotation.x = Math.PI / 2;
    rib.rotation.z = -Math.PI * 0.125;
    rib.position.set(0, 2.7 - i * 0.18, 0);
    body.add(rib);
  }

  // 肩部：横梁 + 多层护肩 + 骨刺
  const shoulder = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.2, 6, 12), metalDark);
  shoulder.rotation.z = Math.PI / 2;
  shoulder.position.y = 2.98;
  body.add(shoulder);
  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.37, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      metal
    );
    pauldron.position.set(side * 1.0, 3.02, 0.02);
    pauldron.scale.set(1.05, 0.82, 1.08);
    pauldron.rotation.z = side * -0.08;
    body.add(pauldron);
    const pauldronRim = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.035, 6, 16), rust);
    pauldronRim.rotation.x = Math.PI / 2;
    pauldronRim.position.set(side * 1.0, 2.88, 0.02);
    body.add(pauldronRim);
    const pauldronBolt = new THREE.Mesh(new THREE.SphereGeometry(0.035, 7, 6), rust);
    pauldronBolt.position.set(side * 1.18, 3.08, 0.02);
    body.add(pauldronBolt);
  }

  // 颈部护环与鬃毛
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.32, 14), metalDark);
  neck.position.set(0, 3.02, 0.12);
  body.add(neck);
  const mane = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.13, 8, 20), fur);
  mane.rotation.x = Math.PI / 2;
  mane.position.set(0, 3.04, 0.16);
  mane.scale.set(1, 1, 0.72);
  body.add(mane);

  // 背部与肩部的厚重毛皮，让金属骨架更像活物
  const backFur = new THREE.Mesh(
    new THREE.SphereGeometry(0.58, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    furDark
  );
  backFur.scale.set(1.18, 0.5, 1.12);
  backFur.position.set(0, 2.62, -0.1);
  body.add(backFur);
  const backMantle = new THREE.Mesh(new THREE.SphereGeometry(0.55, 22, 16), fur);
  backMantle.scale.set(1.12, 0.76, 0.38);
  backMantle.position.set(0, 2.47, -0.46);
  body.add(backMantle);
  const rumpFur = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 12), furDark);
  rumpFur.scale.set(1.16, 0.58, 0.58);
  rumpFur.position.set(0, 1.7, -0.24);
  body.add(rumpFur);
  const tailRootFur = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.05, 7, 14), furDark);
  tailRootFur.rotation.x = Math.PI / 2;
  tailRootFur.position.set(0, 1.62, -0.5);
  body.add(tailRootFur);
  const bellyFur = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), furDark);
  bellyFur.scale.set(1.12, 0.68, 0.45);
  bellyFur.position.set(0, 2.08, 0.3);
  body.add(bellyFur);
  for (const side of [-1, 1]) {
    const chestRuff = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), furDark);
    chestRuff.scale.set(1.05, 0.55, 0.75);
    chestRuff.position.set(side * 0.27, 2.86, 0.16);
    chestRuff.rotation.z = side * -0.25;
    body.add(chestRuff);
  }

  // 头颅：圆颅骨、收窄吻部、鼠耳与獠牙
  const head = new THREE.Group();
  // 略微低头前探，形成掠食性姿态
  head.position.set(0, 3.12, 0.27);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.45, 32, 24), bone);
  skull.scale.set(0.88, 0.8, 1.1);
  skull.position.set(0, -0.02, 0.33);
  head.add(skull);

  // 后脑与颈后鬃毛过渡
  const skullBack = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 18), fur);
  skullBack.scale.set(0.96, 0.82, 0.78);
  skullBack.position.set(0, 0.0, 0.0);
  head.add(skullBack);

  // 颅顶与颞部毛发，压住生硬的球形轮廓
  const crownFur = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.48),
    furDark
  );
  crownFur.scale.set(0.96, 0.5, 1.08);
  crownFur.position.set(0, 0.18, 0.25);
  head.add(crownFur);
  for (const side of [-1, 1]) {
    const templeFur = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), fur);
    templeFur.scale.set(0.66, 1.0, 1.0);
    templeFur.position.set(side * 0.32, 0.06, 0.38);
    head.add(templeFur);
    const cheekTuft = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 5), fur);
    cheekTuft.position.set(side * 0.36, -0.2, 0.64);
    cheekTuft.rotation.z = -side * 2.0;
    cheekTuft.rotation.x = 0.3;
    head.add(cheekTuft);
    const jawTuft = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.18, 5), furDark);
    jawTuft.position.set(side * 0.23, -0.36, 0.68);
    jawTuft.rotation.z = -side * 2.2;
    jawTuft.rotation.x = -0.2;
    head.add(jawTuft);
  }

  // 前额铆钉，去掉整块金属护板，保留骨质与毛发的头部轮廓
  for (const side of [-1, 1]) {
    const browRivet = new THREE.Mesh(new THREE.SphereGeometry(0.023, 6, 6), rust);
    browRivet.position.set(side * 0.2, 0.31, 0.58);
    head.add(browRivet);
  }

  // 面颊与眼窝
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 14), fur);
    cheek.scale.set(1, 0.9, 1.25);
    cheek.position.set(side * 0.24, -0.12, 0.73);
    head.add(cheek);
  }

  // 吻部：根部与颅骨融合，前端下弯收窄
  const muzzleRoot = new THREE.Mesh(new THREE.SphereGeometry(0.29, 20, 14), bone);
  muzzleRoot.scale.set(1.0, 0.78, 0.98);
  muzzleRoot.position.set(0, -0.07, 0.72);
  head.add(muzzleRoot);
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.215, 0.92, 22), bone);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, -0.13, 1.08);
  head.add(snout);
  const snoutBridge = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), bone);
  snoutBridge.scale.set(1.02, 0.42, 2.5);
  snoutBridge.position.set(0, 0.005, 1.08);
  head.add(snoutBridge);
  for (const side of [-1, 1]) {
    const muzzleLip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), fur);
    muzzleLip.scale.set(0.7, 0.52, 2.0);
    muzzleLip.position.set(side * 0.125, -0.25, 1.1);
    head.add(muzzleLip);
  }

  // 鼻头、鼻孔与鼻侧皱褶
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.064, 14, 12), flesh);
  nose.scale.set(1.2, 0.8, 0.95);
  nose.position.set(0, -0.115, 1.535);
  head.add(nose);
  for (const side of [-1, 1]) {
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), socketMat);
    nostril.position.set(side * 0.026, -0.13, 1.585);
    head.add(nostril);
    const noseWrinkle = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.007, 4, 10, Math.PI), fur);
    noseWrinkle.rotation.set(0, side * 0.5, Math.PI * 0.5);
    noseWrinkle.position.set(side * 0.05, -0.03, 1.49);
    head.add(noseWrinkle);
  }

  // 鼠须：从面颊向外侧伸展，不横穿面部
  const whiskerMat = new THREE.MeshBasicMaterial({ color: 0xc4cbc7 });
  for (const side of [-1, 1]) {
    for (let w = 0; w < 4; w++) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.235, -0.17 + w * 0.07, 1.19);
      pivot.rotation.z = -side * (Math.PI / 2 - 0.14 - w * 0.06);
      pivot.rotation.y = side * (0.32 - w * 0.1);
      pivot.rotation.x = 0.04 + w * 0.035;
      const whisker = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0012, 0.8, 4), whiskerMat);
      whisker.position.y = 0.4;
      pivot.add(whisker);
      const root = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 5), socketMat);
      root.position.set(0, 0.01, 0);
      pivot.add(root);
      head.add(pivot);
    }
  }

  // 眼窝、眼球与眉灯
  for (const side of [-1, 1]) {
    const socket = new THREE.Mesh(new THREE.SphereGeometry(0.092, 16, 14), socketMat);
    socket.scale.set(1, 0.9, 0.72);
    socket.position.set(side * 0.218, 0.015, 0.84);
    head.add(socket);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.046, 18, 14), eyeMat);
    eye.position.set(side * 0.216, 0.015, 0.89);
    head.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), socketMat);
    pupil.scale.set(1, 1, 0.62);
    pupil.position.set(side * 0.216, 0.015, 0.927);
    head.add(pupil);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffd8cf }));
    glint.position.set(side * 0.203, 0.034, 0.948);
    head.add(glint);
    const eyeGlow = new THREE.PointLight(0xff2a1a, 0.8, 2.8, 2);
    eyeGlow.position.set(side * 0.215, 0.04, 0.94);
    head.add(eyeGlow);
    const eyeRim = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.01, 5, 16), metalDark);
    eyeRim.position.set(side * 0.216, 0.015, 0.908);
    head.add(eyeRim);
  }

  // 耳朵：外耳 + 内耳腔（同组旋转，避免穿插）
  for (const side of [-1, 1]) {
    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.36, 0.33, 0.11);
    earGroup.rotation.y = side * 0.38;
    earGroup.rotation.z = side * -0.1;
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.2, 22, 16), flesh);
    ear.scale.set(0.9, 1.18, 0.24);
    earGroup.add(ear);
    const earInnerMesh = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), earInner);
    earInnerMesh.scale.set(0.92, 1.1, 0.03);
    earInnerMesh.position.set(0, 0, 0.056);
    earGroup.add(earInnerMesh);
    const earBackFur = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), furDark);
    earBackFur.scale.set(0.88, 1.14, 0.14);
    earBackFur.position.set(0, 0, -0.045);
    earGroup.add(earBackFur);
    const earRim = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.019, 5, 18), fur);
    earRim.scale.set(0.95, 1.16, 0.6);
    earRim.position.set(0, 0, 0.025);
    earGroup.add(earRim);
    const earBolt = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 6), rust);
    earBolt.position.set(side * 0.12, 0.0, 0.02);
    earGroup.add(earBolt);
    head.add(earGroup);
  }

  // 下颌、口腔、獠牙与臼齿
  const mouthCavity = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), socketMat);
  mouthCavity.scale.set(1.2, 0.4, 1.25);
  mouthCavity.position.set(0, -0.28, 1.19);
  head.add(mouthCavity);
  const mouthLine = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.03), gum);
  mouthLine.position.set(0, -0.255, 1.38);
  head.add(mouthLine);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), fur);
  jaw.scale.set(1.5, 0.9, 2.0);
  jaw.position.set(0, -0.34, 1.0);
  head.add(jaw);
  const lowerLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.2, 4, 8), gum);
  lowerLip.rotation.z = Math.PI / 2;
  lowerLip.position.set(0, -0.022, 0.13);
  jaw.add(lowerLip);
  const chinFur = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.2, 6), fur);
  chinFur.position.set(0, -0.085, 0.12);
  chinFur.rotation.x = Math.PI;
  jaw.add(chinFur);
  for (const side of [-1, 1]) {
    const lowerIncisor = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 10), toothMat);
    lowerIncisor.position.set(side * 0.07, 0.095, 0.14);
    lowerIncisor.rotation.x = 0.16;
    lowerIncisor.rotation.z = side * -0.03;
    jaw.add(lowerIncisor);
  }

  // 鼻梁旧伤与头部铆钉
  const scar = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.015, 0.22), leather);
  scar.position.set(-0.1, -0.02, 1.23);
  scar.rotation.y = 0.3;
  scar.rotation.z = -0.1;
  head.add(scar);
  const headBolt = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), rust);
  headBolt.position.set(0.3, 0.18, 0.56);
  head.add(headBolt);
  const foreheadFur = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 10), furDark);
  foreheadFur.scale.set(1.05, 0.3, 0.7);
  foreheadFur.position.set(0, 0.26, 0.54);
  head.add(foreheadFur);

  body.add(head);

  // 手臂 + 大锤
  function makeArm(side: number): { arm: THREE.Group; hammer: THREE.Group } {
    const arm = new THREE.Group();
    arm.position.set(side * 1.0, 2.94, 0.05);
    const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12), metalDark);
    shoulderJoint.position.y = -0.06;
    arm.add(shoulderJoint);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.54, 8, 12), metal);
    upper.position.y = -0.36;
    arm.add(upper);
    const bicep = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 10), metalDark);
    bicep.scale.set(0.95, 1.15, 0.95);
    bicep.position.set(0, -0.3, -0.01);
    arm.add(bicep);
    const upperBand = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.028, 6, 12), rust);
    upperBand.rotation.x = Math.PI / 2;
    upperBand.position.y = -0.5;
    arm.add(upperBand);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), metalDark);
    elbow.position.y = -0.72;
    arm.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.5, 8, 12), metal);
    fore.position.set(0, -1.02, 0.16);
    fore.rotation.x = -0.4;
    arm.add(fore);
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.16, 12), leather);
    wrist.position.set(0, -1.24, 0.32);
    wrist.rotation.x = -0.4;
    arm.add(wrist);
    const wristFur = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 6, 14), fur);
    wristFur.rotation.x = Math.PI / 2 - 0.4;
    wristFur.position.set(0, -1.25, 0.32);
    arm.add(wristFur);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), flesh);
    palm.scale.set(1.05, 0.85, 0.95);
    palm.position.set(0, -1.31, 0.41);
    arm.add(palm);
    for (let f = 0; f < 3; f++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.14, 4, 8), flesh);
      finger.position.set(-0.085 + f * 0.085, -1.4, 0.5);
      finger.rotation.x = -0.38;
      arm.add(finger);
      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), flesh);
      knuckle.position.set(-0.085 + f * 0.085, -1.34, 0.47);
      arm.add(knuckle);
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.12, 6), clawMat);
      claw.position.set(-0.085 + f * 0.085, -1.46, 0.58);
      claw.rotation.x = Math.PI / 2;
      arm.add(claw);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.11, 4, 8), flesh);
    thumb.position.set(side * -0.13, -1.35, 0.45);
    thumb.rotation.z = side * 0.9;
    thumb.rotation.x = -0.2;
    arm.add(thumb);
    const thumbClaw = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.12, 6), clawMat);
    thumbClaw.position.set(side * -0.19, -1.37, 0.5);
    thumbClaw.rotation.z = side * 0.9;
    thumbClaw.rotation.x = Math.PI / 2;
    arm.add(thumbClaw);

    const hammer = new THREE.Group();
    hammer.position.set(0, -1.32, 0.42);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.75, 12), rust);
    handle.position.set(0, 0.5, 0.15);
    handle.rotation.x = 0.26;
    hammer.add(handle);
    for (let g = 0; g < 3; g++) {
      const grip = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.022, 5, 10), leather);
      grip.rotation.x = Math.PI / 2;
      grip.position.set(0, 0.22 + g * 0.26, 0.15 + (0.22 + g * 0.26) * 0.27);
      hammer.add(grip);
    }
    const headBox = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.68, 10), metal);
    headBox.rotation.z = Math.PI / 2;
    headBox.scale.set(1, 1, 0.92);
    headBox.position.set(0, 1.35, 0.37);
    hammer.add(headBox);
    for (const s of [-1, 1]) {
      const facePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.265, 0.055, 10), metalDark);
      facePlate.rotation.z = Math.PI / 2;
      facePlate.scale.set(1, 1, 0.92);
      facePlate.position.set(s * 0.36, 1.35, 0.37);
      hammer.add(facePlate);
      const faceRivet = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), rust);
      faceRivet.position.set(s * 0.395, 1.35, 0.37);
      hammer.add(faceRivet);
    }
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.258, 0.035, 6, 14), metalDark);
    band.rotation.y = Math.PI / 2;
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
    const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), metalDark);
    hipJoint.position.y = -0.02;
    leg.add(hipJoint);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.46, 8, 12), metal);
    thigh.position.set(0, -0.3, 0.02);
    leg.add(thigh);
    const thighMuscle = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 10), metalDark);
    thighMuscle.scale.set(0.95, 1.15, 0.95);
    thighMuscle.position.set(0, -0.23, 0.02);
    leg.add(thighMuscle);
    const thighBand = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.028, 6, 12), rust);
    thighBand.rotation.x = Math.PI / 2;
    thighBand.position.set(0, -0.2, 0.02);
    leg.add(thighBand);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), metalDark);
    knee.position.y = -0.63;
    leg.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.42, 8, 12), metal);
    shin.position.set(0, -0.9, 0.06);
    leg.add(shin);
    const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.14, 12), leather);
    ankle.position.set(0, -1.1, 0.12);
    leg.add(ankle);
    const ankleFur = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.032, 6, 14), fur);
    ankleFur.rotation.x = Math.PI / 2;
    ankleFur.position.set(0, -1.12, 0.1);
    leg.add(ankleFur);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.185, 16, 12), flesh);
    foot.scale.set(1.0, 0.5, 1.95);
    foot.position.set(0, -1.2, 0.22);
    leg.add(foot);
    const heel = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), flesh);
    heel.scale.set(1, 0.75, 1);
    heel.position.set(0, -1.17, -0.02);
    leg.add(heel);
    for (let toe = 0; toe < 4; toe++) {
      const toeMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.19, 4, 8), flesh);
      toeMesh.position.set(-0.12 + toe * 0.08, -1.22, 0.52);
      toeMesh.rotation.x = Math.PI / 2;
      toeMesh.rotation.y = (toe - 1.5) * 0.1;
      leg.add(toeMesh);
      const toeKnuckle = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), flesh);
      toeKnuckle.position.set(-0.12 + toe * 0.08, -1.21, 0.43);
      leg.add(toeKnuckle);
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.14, 6), clawMat);
      claw.position.set(-0.12 + toe * 0.08, -1.23, 0.66);
      claw.rotation.x = Math.PI / 2;
      leg.add(claw);
    }
    body.add(leg);
    return leg;
  }
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // 尾巴（分段）
  const tail = new THREE.Group();
  tail.position.set(0, 1.62, -0.42);
  const tailSegments: THREE.Group[] = [];
  let parent: THREE.Object3D = tail;
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, 0, -0.42);
    if (i === 0) seg.position.set(0, 0.05, -0.1);
    const baseRadius = 0.095 - i * 0.008;
    const link = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(0.028, baseRadius - 0.024), baseRadius, 0.44, 14),
      flesh
    );
    link.rotation.x = Math.PI / 2;
    seg.add(link);
    // 皮肤褶皱，而不是每节都像金属管
    for (let w = 0; w < 2; w++) {
      const wrinkle = new THREE.Mesh(new THREE.TorusGeometry(baseRadius * (0.97 - w * 0.04), 0.004, 4, 12), flesh);
      wrinkle.rotation.x = Math.PI / 2;
      wrinkle.position.z = 0.1 - w * 0.17;
      seg.add(wrinkle);
    }
    if (i === 0) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(baseRadius + 0.003, 0.009, 4, 12), rust);
      band.rotation.x = Math.PI / 2;
      band.position.z = -0.14;
      seg.add(band);
    }
    if (i === 0) {
      for (let t = 0; t < 4; t++) {
        const baseFur = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.2, 5), furDark);
        baseFur.position.set(Math.cos(t * 1.6) * 0.11, Math.sin(t * 1.6) * 0.1, -0.02);
        baseFur.rotation.z = -t * 1.6 + Math.PI;
        seg.add(baseFur);
      }
    }
    seg.rotation.y = i === 0 ? 0 : 0.12;
    parent.add(seg);
    parent = seg;
    tailSegments.push(seg);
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

  // 钩绳锚点与尾尖重合，保证甩钩时钩线始终连接最后一节尾巴
  const hookAnchor = new THREE.Object3D();
  hookAnchor.position.set(0, 0, 0);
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
    tailSegments,
    tailTip,
    tailHook: hookGroup,
    eyeMat,
    hammerL: left.hammer,
    hammerR: right.hammer,
    hookAnchor,
  };
}

export interface HookModel {
  group: THREE.Group;
  lines: THREE.Mesh[];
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
  const lineGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 5);
  const lines: THREE.Mesh[] = [];
  // 允许钩线按路径折线渲染：尾巴 → 洞口上方 → 洞内 → 钩子
  for (let i = 0; i < 6; i++) {
    const mesh = new THREE.Mesh(lineGeo, lineMat);
    mesh.visible = false;
    group.add(mesh);
    lines.push(mesh);
  }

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
  return { group, lines, head, light };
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
