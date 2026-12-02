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
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf0c8a4, roughness: 0.75, metalness: 0.02 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.62, metalness: 0.05 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.8 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x241a14, roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.30, 0.62, 8, 20), shirtMat);
  body.position.y = 1.02;
  body.castShadow = true;
  group.add(body);

  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.2, 0.03, 10, 30),
    new THREE.MeshStandardMaterial({ color: 0xf4f1e9, roughness: 0.7 })
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.56;
  group.add(collar);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.05, 24), darkMat);
  belt.position.y = 0.73;
  group.add(belt);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.245, 28, 22), skinMat);
  head.position.y = 1.72;
  head.castShadow = true;
  group.add(head);

  // 头发：顶部发盖 + 后脑发片，露出正脸
  const topHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.258, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.4),
    hairMat
  );
  topHair.position.y = 1.72;
  group.add(topHair);

  const backHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.258, 28, 18, Math.PI, Math.PI, 0, Math.PI * 0.82),
    hairMat
  );
  backHair.position.y = 1.72;
  group.add(backHair);

  // 两侧鬓角，让发型更完整
  [-1, 1].forEach((side) => {
    const sideHair = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), hairMat);
    sideHair.position.set(side * 0.205, 1.73, -0.03);
    sideHair.scale.set(0.55, 1.15, 0.95);
    group.add(sideHair);
  });

  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf7f7f2, roughness: 0.35 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x1b232c, roughness: 0.3 });

  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), skinMat);
    ear.position.set(side * 0.238, 1.715, 0.005);
    ear.scale.set(0.55, 1, 0.8);
    group.add(ear);

    const white = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 12), eyeWhiteMat);
    white.position.set(side * 0.088, 1.748, 0.233);
    white.scale.set(1, 1, 0.55);
    group.add(white);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), pupilMat);
    pupil.position.set(side * 0.088, 1.746, 0.262);
    pupil.scale.set(1, 1.05, 0.6);
    group.add(pupil);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.013, 0.014), hairMat);
    brow.position.set(side * 0.088, 1.804, 0.236);
    brow.rotation.z = side * 0.12;
    group.add(brow);
  });

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), skinMat);
  nose.position.set(0, 1.704, 0.238);
  nose.scale.set(1, 0.85, 0.75);
  group.add(nose);

  const mouth = new THREE.Mesh(
    new THREE.TorusGeometry(0.042, 0.008, 8, 18, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x7a3a32, roughness: 0.6 })
  );
  mouth.position.set(0, 1.672, 0.24);
  mouth.rotation.z = Math.PI;
  group.add(mouth);

  const armGeo = new THREE.CapsuleGeometry(0.085, 0.44, 6, 12);
  [-1, 1].forEach((side) => {
    const arm = new THREE.Mesh(armGeo, shirtMat);
    arm.position.set(side * 0.40, 1.16, 0);
    arm.rotation.z = side * 0.16;
    arm.castShadow = true;
    group.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), skinMat);
    hand.position.set(side * 0.47, 0.86, 0.02);
    group.add(hand);
  });

  const legGeo = new THREE.CapsuleGeometry(0.105, 0.42, 6, 12);
  [-1, 1].forEach((side) => {
    const leg = new THREE.Mesh(legGeo, darkMat);
    leg.position.set(side * 0.15, 0.36, 0);
    leg.castShadow = true;
    group.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.36), darkMat);
    shoe.position.set(side * 0.15, 0.08, 0.05);
    group.add(shoe);
  });

  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.5, 0.56, 48),
    new THREE.MeshBasicMaterial({ color: 0xf2c879, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.02;
  group.add(halo);

  const label = makeNameLabel('队友');
  label.position.y = 2.16;
  group.add(label);

  group.userData = { label, halo };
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
  bubbleSprite.position.y = 2.78;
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

  function animate() {
    if (disposed) return;
    const t = clock.getElapsedTime();
    mateAvatar.position.y = Math.sin(t * 1.6) * 0.012;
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
