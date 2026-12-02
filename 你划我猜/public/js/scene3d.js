import * as THREE from 'three';

const DRAWER_SEAT = new THREE.Vector3(-1.35, 0, -2.0);
const GUESSER_SEAT = new THREE.Vector3(-1.35, 0, 2.0);
const EYE_HEIGHT = 1.66;

function makeNameLabel(text, color = '#f2c879') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.55, 0.3875, 1);

  function render(value) {
    ctx.clearRect(0, 0, 512, 128);
    ctx.fillStyle = 'rgba(7, 14, 22, 0.72)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    const w = 420;
    const h = 84;
    const x = (512 - w) / 2;
    const y = (128 - h) / 2;
    const r = 42;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eef5fb';
    ctx.font = '600 46px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, 256, 66);
    texture.needsUpdate = true;
  }

  render(text);
  sprite.userData.render = render;
  return sprite;
}

function createAvatar(shirtColor) {
  const group = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf7cba6, roughness: 0.68, metalness: 0.01 });
  const skinShadeMat = new THREE.MeshStandardMaterial({ color: 0xe5aa84, roughness: 0.72 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.7, metalness: 0.03 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf7f2e7, roughness: 0.66 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x33405a, roughness: 0.82 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x4a2f22, roughness: 0.58, metalness: 0.04 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xece4d6, roughness: 0.8 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x2b1d15, roughness: 0.48, metalness: 0.08 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xfdfcf7, roughness: 0.28 });
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x4d7f9e, roughness: 0.26 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x181f27, roughness: 0.22 });
  const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x9c4a42, roughness: 0.55 });
  const blushMat = new THREE.MeshBasicMaterial({
    color: 0xf58f7d,
    transparent: true,
    opacity: 0.42,
    depthWrite: false
  });
  const outlineMat = new THREE.MeshBasicMaterial({ color: 0x33210f, side: THREE.BackSide });

  // 反向外壳描边，让卡通轮廓更清晰
  function withOutline(mesh, scale = 1.05) {
    const hull = new THREE.Mesh(mesh.geometry, outlineMat);
    hull.scale.setScalar(scale);
    mesh.add(hull);
    return mesh;
  }

  // ---------- 躯干 ----------
  const torso = withOutline(new THREE.Mesh(new THREE.CapsuleGeometry(0.215, 0.31, 12, 28), shirtMat), 1.035);
  torso.position.y = 0.965;
  torso.scale.set(1.03, 1, 0.86);
  torso.castShadow = true;
  group.add(torso);

  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.168, 0.08, 8, 22), pantsMat);
  hips.position.y = 0.6;
  hips.scale.set(1.05, 1, 0.9);
  hips.castShadow = true;
  group.add(hips);

  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.26, 0.012), trimMat);
  placket.position.set(0, 1.0, 0.183);
  group.add(placket);

  [1.09, 1.0, 0.91].forEach((y) => {
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), trimMat);
    button.position.set(0, y, 0.19);
    group.add(button);
  });

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.088, 0.14, 18), skinMat);
  neck.position.y = 1.28;
  neck.castShadow = true;
  group.add(neck);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.024, 10, 28), trimMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.238;
  group.add(collar);

  // ---------- 手臂 ----------
  [-1, 1].forEach((side) => {
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.09, 18, 14), shirtMat);
    shoulder.position.set(side * 0.212, 1.152, 0);
    shoulder.scale.set(1, 0.95, 0.9);
    shoulder.castShadow = true;
    group.add(shoulder);

    const arm = new THREE.Group();
    arm.position.set(side * 0.262, 1.15, 0);
    arm.rotation.z = side * 0.2;
    arm.rotation.x = 0.04;

    const sleeve = withOutline(new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.07, 6, 16), shirtMat), 1.06);
    sleeve.position.y = -0.075;
    sleeve.castShadow = true;
    arm.add(sleeve);

    const cuffRing = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.016, 8, 20), trimMat);
    cuffRing.rotation.x = Math.PI / 2;
    cuffRing.position.y = -0.145;
    arm.add(cuffRing);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.12, 6, 14), skinMat);
    forearm.position.y = -0.235;
    forearm.castShadow = true;
    arm.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 18, 14), skinMat);
    hand.position.set(0, -0.33, 0.008);
    hand.scale.set(1, 1.05, 0.8);
    hand.castShadow = true;
    arm.add(hand);

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.021, 0.032, 4, 10), skinMat);
    thumb.position.set(-side * 0.052, -0.315, 0.025);
    thumb.rotation.z = side * 0.75;
    arm.add(thumb);

    group.add(arm);
  });

  // ---------- 腿与鞋 ----------
  const legGeo = new THREE.CapsuleGeometry(0.09, 0.24, 8, 20);
  [-1, 1].forEach((side) => {
    const leg = withOutline(new THREE.Mesh(legGeo, pantsMat), 1.05);
    leg.position.set(side * 0.102, 0.365, 0);
    leg.castShadow = true;
    group.add(leg);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.094, 0.032, 18), pantsMat);
    cuff.position.set(side * 0.102, 0.195, 0);
    group.add(cuff);

    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.073, 0.078, 0.08, 16), trimMat);
    sock.position.set(side * 0.102, 0.152, 0);
    group.add(sock);

    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.13, 8, 18), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.scale.set(1.12, 0.9, 0.9);
    shoe.position.set(side * 0.102, 0.088, 0.045);
    shoe.castShadow = true;
    group.add(shoe);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.05, 0.29), soleMat);
    sole.position.set(side * 0.102, 0.03, 0.05);
    group.add(sole);
  });

  // ---------- 头部 ----------
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.61;
  group.add(headGroup);

  const head = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.3, 44, 32), skinMat), 1.03);
  head.scale.set(1, 0.97, 0.95);
  head.castShadow = true;
  headGroup.add(head);

  // 耳朵
  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), skinMat);
    ear.position.set(side * 0.288, -0.005, 0.005);
    ear.scale.set(0.55, 1, 0.85);
    headGroup.add(ear);

    const earInner = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), skinShadeMat);
    earInner.position.set(side * 0.303, -0.005, 0.012);
    earInner.scale.set(0.4, 0.95, 0.7);
    headGroup.add(earInner);
  });

  // 眼睛：眼白 + 虹膜 + 瞳孔 + 高光
  const eyes = [];
  [-1, 1].forEach((side) => {
    const eye = new THREE.Group();
    eye.position.set(side * 0.105, 0.03, 0.238);

    const white = new THREE.Mesh(new THREE.SphereGeometry(0.068, 20, 16), eyeWhiteMat);
    white.scale.set(0.95, 1.12, 0.6);
    eye.add(white);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 14), irisMat);
    iris.position.set(0, -0.004, 0.02);
    iris.scale.set(1, 1.05, 0.55);
    eye.add(iris);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), pupilMat);
    pupil.position.set(0, -0.004, 0.034);
    pupil.scale.set(1, 1.05, 0.5);
    eye.add(pupil);

    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), shineMat);
    shine.position.set(side * -0.014, 0.016, 0.041);
    eye.add(shine);

    headGroup.add(eye);
    eyes.push(eye);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.017, 0.02), hairMat);
    brow.position.set(side * 0.105, 0.112, 0.245);
    brow.rotation.z = side * 0.1;
    brow.rotation.y = side * 0.3;
    headGroup.add(brow);

    const blush = new THREE.Mesh(new THREE.CircleGeometry(0.05, 20), blushMat);
    blush.position.set(side * 0.175, -0.048, 0.207);
    blush.rotation.y = side * 0.5;
    headGroup.add(blush);
  });

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 12), skinShadeMat);
  nose.position.set(0, -0.018, 0.28);
  nose.scale.set(1, 0.8, 0.55);
  headGroup.add(nose);

  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.011, 8, 22, Math.PI * 0.85), mouthMat);
  mouth.position.set(0, -0.072, 0.262);
  mouth.rotation.z = Math.PI * 1.075;
  headGroup.add(mouth);

  // 头发：发盖 + 后脑 + 刘海 + 鬓角 + 呆毛
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.318, 40, 26, 0, Math.PI * 2, 0, Math.PI * 0.42),
    hairMat
  );
  cap.scale.set(1, 0.99, 0.97);
  cap.position.y = 0.012;
  cap.castShadow = true;
  headGroup.add(cap);

  const backHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.318, 36, 24, Math.PI, Math.PI, 0, Math.PI * 0.78),
    hairMat
  );
  backHair.scale.set(1, 1, 0.98);
  headGroup.add(backHair);

  [
    { x: 0, y: 0.175, z: 0.213, rz: 0, w: 1.0 },
    { x: -0.115, y: 0.168, z: 0.193, rz: 0.26, w: 0.9 },
    { x: 0.115, y: 0.168, z: 0.193, rz: -0.26, w: 0.9 },
    { x: -0.205, y: 0.142, z: 0.148, rz: 0.48, w: 0.78 },
    { x: 0.205, y: 0.142, z: 0.148, rz: -0.48, w: 0.78 }
  ].forEach((b) => {
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.088, 18, 14), hairMat);
    lobe.position.set(b.x, b.y, b.z);
    lobe.scale.set(b.w * 1.1, b.w * 1.35, 0.62);
    lobe.rotation.z = b.rz;
    headGroup.add(lobe);
  });

  [-1, 1].forEach((side) => {
    const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.13, 6, 14), hairMat);
    strand.position.set(side * 0.252, -0.015, 0.028);
    strand.rotation.z = side * -0.12;
    strand.scale.set(1, 1, 0.75);
    headGroup.add(strand);
  });

  const ahoge = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.13, 10), hairMat);
  ahoge.position.set(0.045, 0.335, 0.03);
  ahoge.rotation.set(0.25, 0, -0.45);
  headGroup.add(ahoge);

  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.5, 0.56, 48),
    new THREE.MeshBasicMaterial({ color: 0xf2c879, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.02;
  group.add(halo);

  const label = makeNameLabel('队友');
  label.position.y = 2.2;
  group.add(label);

  // 呼吸 · 头部微摆 · 眨眼
  let blinkTimer = 1.8 + Math.random() * 1.5;
  let blinkTime = 0;

  function update(t, dt) {
    torso.scale.y = 1 + Math.sin(t * 1.9) * 0.014;
    headGroup.rotation.y = Math.sin(t * 0.7) * 0.08;
    headGroup.rotation.z = Math.sin(t * 0.5 + 0.6) * 0.02;

    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      blinkTime = 0.12;
      blinkTimer = 2.4 + Math.random() * 2.8;
    }
    let eyeScale = 1;
    if (blinkTime > 0) {
      blinkTime -= dt;
      const p = 1 - Math.max(0, blinkTime) / 0.12;
      eyeScale = 1 - Math.sin(p * Math.PI) * 0.88;
    }
    eyes.forEach((eye) => {
      eye.scale.y = eyeScale;
    });
  }

  group.userData = { label, halo, update };
  return group;
}

export function createGameScene(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x241a12);
  scene.fog = new THREE.Fog(0x241a12, 20, 46);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
  camera.position.set(0, EYE_HEIGHT, GUESSER_SEAT.z);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  // ---------- 灯光 ----------
  scene.add(new THREE.HemisphereLight(0xffd9a8, 0x3a2a1e, 1.15));
  scene.add(new THREE.AmbientLight(0xffd7b0, 0.55));

  const keyLight = new THREE.DirectionalLight(0xffe2b8, 2.1);
  keyLight.position.set(4, 8, 5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -9;
  keyLight.shadow.camera.right = 9;
  keyLight.shadow.camera.top = 9;
  keyLight.shadow.camera.bottom = -9;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xffa85c, 0.55);
  rimLight.position.set(-6, 4, -6);
  scene.add(rimLight);

  // ---------- 地面与空间 ----------
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 34),
    new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.88, metalness: 0.04 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const carpet = new THREE.Mesh(
    new THREE.CircleGeometry(3.6, 64),
    new THREE.MeshStandardMaterial({ color: 0x5a2f26, roughness: 0.85, metalness: 0.05 })
  );
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.y = 0.01;
  carpet.receiveShadow = true;
  scene.add(carpet);

  const grid = new THREE.GridHelper(26, 26, 0x2b4a63, 0x16293a);
  grid.position.y = 0.02;
  grid.material.opacity = 0.35;
  grid.material.transparent = true;
  scene.add(grid);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x6a5138, roughness: 0.92 });

  const backWallA = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 0.3), wallMat);
  backWallA.position.set(0, 3.6, 4.95);
  backWallA.receiveShadow = true;
  scene.add(backWallA);

  const backWallB = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 0.3), wallMat);
  backWallB.position.set(0, 3.6, -4.95);
  backWallB.receiveShadow = true;
  scene.add(backWallB);

  [-1, 1].forEach((side) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 8, 10), wallMat);
    wall.position.set(side * 6.4, 3.6, 0);
    wall.receiveShadow = true;
    scene.add(wall);
  });

  // 装饰光带
  [-1, 1].forEach((side) => {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 8.6),
      new THREE.MeshBasicMaterial({ color: side > 0 ? 0xf2c879 : 0xd08a4a })
    );
    strip.position.set(side * 4.4, 4.25, 0);
    scene.add(strip);
  });

  // ---------- 暖色木质书房背景 ----------
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 10),
    new THREE.MeshStandardMaterial({ color: 0x3c2b1d, roughness: 0.95, side: THREE.DoubleSide })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 7.55;
  scene.add(ceiling);

  const bookColors = ['#8c3b2e', '#2e5a4a', '#3b4a7a', '#b08a3e', '#6a4a2a', '#7a3550'];

  // 用一张手绘贴图表现书架，避免大量几何体拖慢渲染
  function makeShelfTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = 640;
    const g = canvas.getContext('2d');
    g.fillStyle = '#2f2015';
    g.fillRect(0, 0, 384, 640);
    g.strokeStyle = '#5b3d26';
    g.lineWidth = 18;
    g.strokeRect(9, 9, 366, 622);
    const rowH = 152;
    for (let row = 0; row < 4; row += 1) {
      const y = 34 + row * rowH;
      g.fillStyle = '#5b3d26';
      g.fillRect(18, y + 108, 348, 12);
      let x = 28;
      for (let i = 0; i < 9; i += 1) {
        const w = 22 + (i % 3) * 6;
        const h = 80 + (i % 4) * 8;
        g.fillStyle = bookColors[(row + i) % bookColors.length];
        g.fillRect(x, y + 108 - h, w, h);
        g.fillStyle = 'rgba(255, 255, 255, 0.18)';
        g.fillRect(x + 4, y + 114 - h, 3, h - 14);
        x += w + 6;
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  const shelfMaterial = new THREE.MeshStandardMaterial({ map: makeShelfTexture(), roughness: 0.9 });

  function addBookshelf(x, z, facing) {
    const shelf = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 3.3), shelfMaterial);
    shelf.position.set(x, 2.05, z);
    shelf.rotation.y = facing;
    scene.add(shelf);
  }

  addBookshelf(-4.2, 4.7, Math.PI);
  addBookshelf(4.7, 4.7, Math.PI);
  addBookshelf(-4.2, -4.7, 0);
  addBookshelf(4.7, -4.7, 0);

  // 吊灯
  [-1.9, 1.9].forEach((z) => {
    const lamp = new THREE.Group();
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 1.0, 6),
      new THREE.MeshStandardMaterial({ color: 0x241812 })
    );
    cord.position.y = 6.95;
    lamp.add(cord);
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.46, 0.42, 24, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0xd9a441,
        emissive: 0xffb04a,
        emissiveIntensity: 0.55,
        side: THREE.DoubleSide,
        roughness: 0.5
      })
    );
    shade.position.y = 6.38;
    lamp.add(shade);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe6b8 })
    );
    bulb.position.y = 6.22;
    lamp.add(bulb);
    const lampLight = new THREE.PointLight(0xffc27a, 55, 18, 2);
    lampLight.position.y = 6.1;
    lamp.add(lampLight);
    lamp.position.set(0, 0, z);
    scene.add(lamp);
  });

  // 侧墙壁灯
  [-1, 1].forEach((side) => {
    const sconce = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0 })
    );
    sconce.position.set(side * 6.18, 3.35, 0);
    scene.add(sconce);
    const glow = new THREE.PointLight(0xffb46b, 16, 9, 2);
    glow.position.set(side * 6.0, 3.35, 0);
    scene.add(glow);
  });

  // ---------- 画板 ----------
  const drawCanvas = document.createElement('canvas');
  drawCanvas.width = 900;
  drawCanvas.height = 675;
  const drawCtx = drawCanvas.getContext('2d');
  function clearDrawCanvas() {
    drawCtx.save();
    drawCtx.setTransform(1, 0, 0, 1, 0, 0);
    drawCtx.fillStyle = '#f8f6ef';
    drawCtx.fillRect(0, 0, drawCanvas.width, drawCanvas.height);
    drawCtx.restore();
  }
  clearDrawCanvas();

  const drawTexture = new THREE.CanvasTexture(drawCanvas);
  drawTexture.colorSpace = THREE.SRGBColorSpace;
  drawTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const drawBoardGroup = new THREE.Group();
  drawBoardGroup.position.set(0.35, 2.58, -4.42);

  const drawFrame = new THREE.Mesh(
    new THREE.BoxGeometry(4.36, 3.30, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x2a3a4c, roughness: 0.45, metalness: 0.5 })
  );
  drawFrame.position.z = -0.07;
  drawFrame.castShadow = true;
  drawBoardGroup.add(drawFrame);

  const drawPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 3.15),
    new THREE.MeshBasicMaterial({ map: drawTexture })
  );
  drawBoardGroup.add(drawPlane);

  const drawLight = new THREE.PointLight(0xfff2d8, 18, 9, 2);
  drawLight.position.set(0, 0.4, 1.3);
  drawBoardGroup.add(drawLight);

  scene.add(drawBoardGroup);

  // ---------- 题榜 ----------
  const questionCanvas = document.createElement('canvas');
  questionCanvas.width = 1024;
  questionCanvas.height = 512;
  const questionCtx = questionCanvas.getContext('2d');
  const questionTexture = new THREE.CanvasTexture(questionCanvas);
  questionTexture.colorSpace = THREE.SRGBColorSpace;
  questionTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const questionBoardGroup = new THREE.Group();
  questionBoardGroup.position.set(0.35, 3.22, 4.42);
  questionBoardGroup.rotation.y = Math.PI;

  const questionFrame = new THREE.Mesh(
    new THREE.BoxGeometry(4.16, 2.06, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x4a3a22, roughness: 0.4, metalness: 0.55 })
  );
  questionFrame.position.z = -0.07;
  questionFrame.castShadow = true;
  questionBoardGroup.add(questionFrame);

  const questionPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(4.0, 1.9),
    new THREE.MeshBasicMaterial({ map: questionTexture })
  );
  questionBoardGroup.add(questionPlane);

  const questionLight = new THREE.PointLight(0xffe3ad, 14, 8, 2);
  questionLight.position.set(0, 0, 1.1);
  questionBoardGroup.add(questionLight);

  scene.add(questionBoardGroup);

  function renderQuestionBoard(question) {
    const ctx = questionCtx;
    const W = questionCanvas.width;
    const H = questionCanvas.height;
    const gradient = ctx.createLinearGradient(0, 0, W, H);
    gradient.addColorStop(0, '#121d29');
    gradient.addColorStop(0.5, '#0d1722');
    gradient.addColorStop(1, '#101c28');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(242, 200, 121, 0.55)';
    ctx.lineWidth = 8;
    ctx.strokeRect(16, 16, W - 32, H - 32);

    if (!question) {
      ctx.fillStyle = '#7f93a8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 64px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText('等待题目…', W / 2, H / 2);
      questionTexture.needsUpdate = true;
      return;
    }

    ctx.fillStyle = '#f2c879';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 44px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(`【${question.category}】`, W / 2, 92);

    const text = question.text;
    const len = Array.from(text).length;
    const fontSize = len <= 5 ? 128 : len <= 8 ? 104 : len <= 12 ? 82 : 66;
    ctx.font = `800 ${fontSize}px "PingFang SC","Microsoft YaHei",sans-serif`;
    ctx.fillStyle = '#fff8e9';
    ctx.shadowColor = 'rgba(242, 200, 121, 0.35)';
    ctx.shadowBlur = 28;
    ctx.fillText(text, W / 2, H / 2 + 6);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#8ea3b8';
    ctx.font = '500 36px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(`共 ${question.chars} 个字`, W / 2, H - 64);

    questionTexture.needsUpdate = true;
  }
  renderQuestionBoard(null);

  // ---------- 人物 ----------
  const mateAvatar = createAvatar(0x3f7fa6);
  scene.add(mateAvatar);

  // 队友头顶气泡：显示猜题人的答案或比划人的表情反馈
  const bubbleCanvas = document.createElement('canvas');
  bubbleCanvas.width = 768;
  bubbleCanvas.height = 256;
  const bubbleCtx = bubbleCanvas.getContext('2d');
  const bubbleTexture = new THREE.CanvasTexture(bubbleCanvas);
  bubbleTexture.colorSpace = THREE.SRGBColorSpace;
  const bubbleSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: bubbleTexture, transparent: true, depthTest: false, depthWrite: false })
  );
  bubbleSprite.scale.set(1.9, 0.634, 1);
  bubbleSprite.position.y = 2.72;
  bubbleSprite.visible = false;
  bubbleSprite.renderOrder = 20;
  mateAvatar.add(bubbleSprite);

  function drawBubbleBase(tailRatio = 0.5) {
    const w = bubbleCanvas.width;
    const h = bubbleCanvas.height;
    bubbleCtx.clearRect(0, 0, w, h);
    const left = 14;
    const top = 14;
    const right = w - 14;
    const bottom = h - 58;
    const r = 46;
    bubbleCtx.beginPath();
    bubbleCtx.moveTo(left + r, top);
    bubbleCtx.arcTo(right, top, right, bottom, r);
    bubbleCtx.arcTo(right, bottom, left, bottom, r);
    bubbleCtx.arcTo(left, bottom, left, top, r);
    bubbleCtx.arcTo(left, top, right, top, r);
    bubbleCtx.closePath();
    bubbleCtx.fillStyle = 'rgba(255, 250, 240, 0.97)';
    bubbleCtx.fill();
    bubbleCtx.strokeStyle = 'rgba(217, 164, 65, 0.9)';
    bubbleCtx.lineWidth = 6;
    bubbleCtx.stroke();
    // 指向头顶的尾巴
    const tailX = w * tailRatio;
    bubbleCtx.beginPath();
    bubbleCtx.moveTo(tailX - 24, bottom - 2);
    bubbleCtx.lineTo(tailX, h - 12);
    bubbleCtx.lineTo(tailX + 24, bottom - 2);
    bubbleCtx.closePath();
    bubbleCtx.fillStyle = 'rgba(255, 250, 240, 0.97)';
    bubbleCtx.fill();
  }

  function setMateBubble(content) {
    if (!content) {
      bubbleSprite.visible = false;
      return;
    }
    const isAnswer = content.type !== 'emoji';
    // 答案气泡向队友右侧偏移，避免挡住题板文字
    bubbleSprite.position.x = isAnswer && localRole === 'drawer' ? 0.85 : 0;
    drawBubbleBase(isAnswer && localRole === 'drawer' ? 0.24 : 0.5);
    const w = bubbleCanvas.width;
    const h = bubbleCanvas.height;
    bubbleCtx.textAlign = 'center';
    bubbleCtx.textBaseline = 'middle';
    if (content.type === 'emoji') {
      bubbleCtx.font = '150px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
      bubbleCtx.fillStyle = '#24190a';
      bubbleCtx.fillText(content.emoji, w / 2, (h - 44) / 2 + 8, w - 90);
    } else {
      const text = String(content.text || '');
      const chars = Array.from(text);
      let size = 78;
      if (chars.length > 6) size = 64;
      if (chars.length > 10) size = 52;
      bubbleCtx.fillStyle = '#2b2013';
      bubbleCtx.font = `700 ${size}px "PingFang SC","Microsoft YaHei",sans-serif`;
      if (chars.length > 12) {
        const half = Math.ceil(chars.length / 2);
        bubbleCtx.fillText(chars.slice(0, half).join(''), w / 2, 86, w - 110);
        bubbleCtx.fillText(chars.slice(half).join(''), w / 2, 168, w - 110);
      } else {
        bubbleCtx.fillText(text, w / 2, (h - 44) / 2 + 6, w - 110);
      }
    }
    bubbleTexture.needsUpdate = true;
    bubbleSprite.visible = true;
  }

  const seatGlowMat = new THREE.MeshBasicMaterial({
    color: 0x4fd1c5,
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide
  });

  function glowRingAt(pos) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 40), seatGlowMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.03, pos.z);
    scene.add(ring);
  }
  glowRingAt(DRAWER_SEAT);
  glowRingAt(GUESSER_SEAT);

  let localRole = 'guesser';
  let focusMate = false;

  function setRole(role, names = {}) {
    localRole = role === 'drawer' ? 'drawer' : 'guesser';
    bubbleSprite.visible = false;
    const isDrawer = localRole === 'drawer';
    const mateName = names.mateName || '队友';
    const label = mateAvatar.userData.label;
    label.userData.render(mateName);

    if (isDrawer) {
      mateAvatar.position.set(GUESSER_SEAT.x, 0, GUESSER_SEAT.z);
      mateAvatar.rotation.y = Math.PI;
      seatGlowMat.color.set(0xf2c879);
    } else {
      mateAvatar.position.set(DRAWER_SEAT.x, 0, DRAWER_SEAT.z);
      mateAvatar.rotation.y = 0;
      seatGlowMat.color.set(0x4fd1c5);
    }
    setFocusMate(false);
  }

  function updateCameraFov() {
    camera.fov = localRole === 'guesser' || focusMate ? (camera.aspect < 1 ? 80 : 58) : 55;
    camera.updateProjectionMatrix();
  }

  function setFocusMate(focus) {
    focusMate = Boolean(focus);
    if (focusMate) {
      // 收起画板时正对题板，并整体后退一些
      camera.position.set(0.35, EYE_HEIGHT + 0.12, -3.7);
      camera.lookAt(0.35, 3.05, 4.42);
    } else if (localRole === 'drawer') {
      camera.position.set(0, EYE_HEIGHT, DRAWER_SEAT.z);
      camera.lookAt(0.35, 2.15, 2.6);
    } else {
      // 猜题人正对画板，并拉远距离
      camera.position.set(0.35, EYE_HEIGHT + 0.12, 3.7);
      camera.lookAt(0.35, 2.58, -4.42);
    }
    updateCameraFov();
  }

  function refreshBoard() {
    drawTexture.needsUpdate = true;
  }

  function setQuestion(question) {
    renderQuestionBoard(question);
  }

  // ---------- 渲染循环 ----------
  const clock = new THREE.Clock();
  let rafId = 0;
  let disposed = false;

  let prevT = 0;

  function animate() {
    if (disposed) return;
    const t = clock.getElapsedTime();
    const dt = Math.min(0.05, Math.max(0, t - prevT));
    prevT = t;
    mateAvatar.position.y = Math.sin(t * 1.6) * 0.012;
    mateAvatar.userData.update?.(t, dt);
    mateAvatar.userData.halo.material.opacity = 0.28 + Math.sin(t * 2.2) * 0.1;
    drawLight.intensity = 17 + Math.sin(t * 2.8) * 1.2;
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);
  }
  animate();

  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / h;
    updateCameraFov();
  }
  resize();
  window.addEventListener('resize', resize);

  function dispose() {
    disposed = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    drawTexture.dispose();
    questionTexture.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
  }

  return {
    drawCanvas,
    drawCtx,
    clearDrawCanvas,
    setRole,
    setQuestion,
    setMateBubble,
    setFocusMate,
    refreshBoard,
    resize,
    dispose
  };
}
