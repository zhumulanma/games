import * as THREE from 'three';
import { clamp } from '../config';
import { canvasToTexture } from '../platform/texture';

export type CatAnimState =
  | 'PATROL'
  | 'INVESTIGATE'
  | 'CHASE'
  | 'POUNCE'
  | 'PLAY'
  | 'RETREAT'
  | 'DODGE'
  | 'GO_SLEEP'
  | 'SLEEP'
  | 'STUNNED';

export interface CatAnimInput {
  state: CatAnimState;
  /** 扑击子阶段：蓄力下蹲 / 冲刺伸展 */
  pouncePhase?: 'windup' | 'dash';
  /** 水平移动速度（m/s），用于驱动步态 */
  speed: number;
  /** 当前状态持续时间（秒） */
  t: number;
  /** 是否处于跳跃/攀爬的腾空阶段 */
  airborne?: boolean;
  /** 世界坐标中想要注视的点（追击目标） */
  lookAt?: THREE.Vector3 | null;
}

/** 站立姿态下各关节的基础角度（弧度，绕 X 轴，正值向后摆） */
const FRONT_KNEE = 0.16;
/** 后腿：大腿前倾、小腿后收、跗骨近乎直立，形成猫科特有的“Z”形 */
const HIND_HIP = -0.6;
const HIND_KNEE = 1.35;
const HIND_HOCK = -0.85;

/** 程序化生成的橘猫：分区骨架 + 行走、扑击、玩耍、警戒动画 */
export class CatModel {
  readonly group = new THREE.Group();

  /** 整体（含腿部），用于动画时的轻微起伏 */
  private readonly root = new THREE.Group();
  /** 身体（含头、尾），独立于腿，方便下蹲 */
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly ears: [THREE.Group, THREE.Group];
  /** 顺序：左前、右前、左后、右后 */
  private readonly legs: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  /** 每条腿的小腿关节 */
  private readonly knees: THREE.Group[] = [];
  /** 后腿的跗关节（趾行动物后腿为 大腿-小腿-跗骨-爪 四段） */
  private readonly hocks: THREE.Group[] = [];
  private readonly tail: THREE.Group[] = [];
  private readonly eyes: [THREE.Group, THREE.Group];
  private readonly pupils: [THREE.Mesh, THREE.Mesh];
  private readonly irisMat: THREE.MeshStandardMaterial;
  private readonly mouth: THREE.Mesh;
  private readonly chin: THREE.Mesh;
  private readonly chinY: number;
  /** 睡眠时头顶漂浮的 Zzz */
  private readonly sleepFx: THREE.Sprite;
  /** 眩晕时头顶旋转的星星 */
  private readonly stunFx: THREE.Group;

  private time = 0;
  private gait = 0;
  private blinkT = 0;
  private nextBlink = 2.2;
  private twitchT = 0;
  private nextTwitch = 2.8;
  private lookYaw = 0;
  private lookPitch = 0;
  private focus = 0;
  private voiceT = 0;
  private voiceDur = 0.32;
  private voiceAmp = 0.34;
  private shakeT = 0;
  private nextShake = 6 + Math.random() * 7;

  constructor() {
    this.group.add(this.root);
    this.root.add(this.torso);

    const furTex = makeFurTexture();
    const torsoTex = makeTorsoTexture();
    const limbTex = makeLimbTexture();
    const legTex = limbTex.clone();
    legTex.repeat.set(1, 0.5);
    legTex.needsUpdate = true;
    const tailTex = limbTex.clone();
    tailTex.repeat.set(1, 0.5);
    tailTex.needsUpdate = true;
    const fur = new THREE.MeshStandardMaterial({ map: furTex, roughness: 0.93 });
    const torsoFur = new THREE.MeshStandardMaterial({ map: torsoTex, roughness: 0.93 });
    const limbFur = new THREE.MeshStandardMaterial({ map: legTex, roughness: 0.93 });
    const tailFur = new THREE.MeshStandardMaterial({ map: tailTex, roughness: 0.93 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xf2e4cc, roughness: 0.95 });
    const pink = new THREE.MeshStandardMaterial({ color: 0xd98c8c, roughness: 0.6 });
    const earPink = new THREE.MeshStandardMaterial({ color: 0xe3aaa2, roughness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.25 });
    const mouthMat = new THREE.MeshStandardMaterial({ color: 0x4f1d22, roughness: 0.85 });
    const whisker = new THREE.MeshBasicMaterial({ color: 0xf6f0e4, transparent: true, opacity: 0.8 });
    this.irisMat = new THREE.MeshStandardMaterial({
      color: 0xcfa22a,
      emissive: 0xffa028,
      emissiveIntensity: 0.18,
      roughness: 0.25,
    });

    // ---------- 躯干 ----------
    // 面向 +Z：z 为身长方向，x 为宽度。胸腔深、腰腹收窄、臀部圆润
    const trunk = new THREE.Mesh(makeTorsoGeometry(), torsoFur);
    trunk.castShadow = true;
    this.torso.add(trunk);
    for (const d of [-1, 1]) {
      // 肩部肌肉与肩胛隆起
      const shoulder = this.sphere(torsoFur, 0.09, d * 0.06, 0.325, 0.16, [0.7, 1.2, 1.2]);
      const withers = this.sphere(torsoFur, 0.055, d * 0.04, 0.438, 0.12, [0.9, 0.55, 1.4]);
      // 后臀与大腿
      const haunch = this.sphere(torsoFur, 0.118, d * 0.068, 0.3, -0.21, [0.66, 1.15, 1.18]);
      for (const m of [shoulder, withers, haunch]) {
        projectTorsoUV(m);
        m.castShadow = true;
        this.torso.add(m);
      }
    }
    // 胸前奶白毛
    this.torso.add(this.sphere(cream, 0.066, 0, 0.3, 0.268, [0.9, 1.1, 0.45]));
    // 颈部：自肩前向上前方收窄，连接头部
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.082, 0.16, 14), fur);
    neck.position.set(0, 0.435, 0.2325);
    neck.rotation.x = 0.88;
    neck.castShadow = true;
    this.torso.add(neck);

    // ---------- 头部 ----------
    this.head.position.set(0, 0.475, 0.285);
    this.head.scale.setScalar(0.9);
    this.torso.add(this.head);

    const skull = this.sphere(fur, 0.1, 0, 0.01, 0.02, [1.05, 0.92, 1.0], 24);
    skull.castShadow = true;
    this.head.add(skull);
    for (const d of [-1, 1]) {
      // 腮帮
      this.head.add(this.sphere(fur, 0.05, d * 0.05, -0.02, 0.04, [1.0, 0.85, 1.0]));
      // 须垫
      this.head.add(this.sphere(cream, 0.027, d * 0.02, -0.03, 0.106, [1.0, 0.8, 0.9]));
    }
    // 下巴（叫声时随嘴部张开下移）
    this.chin = this.sphere(cream, 0.022, 0, -0.058, 0.092, [1.1, 0.7, 0.9]);
    this.chinY = this.chin.position.y;
    this.head.add(this.chin);
    // 鼻头与人中
    this.head.add(this.sphere(pink, 0.012, 0, -0.014, 0.132, [1.25, 0.8, 0.7]));
    const philtrum = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.016, 0.004), mouthMat);
    philtrum.position.set(0, -0.028, 0.129);
    this.head.add(philtrum);

    // 嘴：用缩放的开合模拟，避免下颌与吻部穿插
    this.mouth = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 8), mouthMat);
    this.mouth.position.set(0, -0.046, 0.108);
    this.mouth.scale.set(1.35, 0.14, 0.5);
    this.head.add(this.mouth);

    // 眼睛（深色眼线 + 琥珀色虹膜 + 竖瞳 + 高光）
    const eyeL = new THREE.Group();
    const eyeR = new THREE.Group();
    eyeL.position.set(-0.048, 0.028, 0.098);
    eyeR.position.set(0.048, 0.028, 0.098);
    eyeL.rotation.z = -0.2;
    eyeR.rotation.z = 0.2;
    const pupilGeo = new THREE.SphereGeometry(0.015, 10, 8);
    pupilGeo.scale(0.45, 1.05, 0.5);
    const pupilL = new THREE.Mesh(pupilGeo, dark);
    const pupilR = new THREE.Mesh(pupilGeo, dark);
    for (const [eye, pupil] of [
      [eyeL, pupilL],
      [eyeR, pupilR],
    ] as const) {
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0225, 14, 10), dark);
      lid.scale.set(1.08, 0.98, 0.4);
      eye.add(lid);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 10), this.irisMat);
      iris.scale.set(1.0, 0.95, 0.56);
      eye.add(iris);
      pupil.position.z = 0.006;
      eye.add(pupil);
      const shine = new THREE.Mesh(
        new THREE.SphereGeometry(0.0042, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      shine.position.set(0.007, 0.008, 0.0125);
      eye.add(shine);
      this.head.add(eye);
    }
    this.eyes = [eyeL, eyeR];
    this.pupils = [pupilL, pupilR];

    // 耳朵（可抖动）：圆角三角形薄片，外侧被毛，内侧粉色
    const earL = new THREE.Group();
    const earR = new THREE.Group();
    earL.position.set(-0.062, 0.07, -0.012);
    earR.position.set(0.062, 0.07, -0.012);
    const earGeo = makeEarGeometry(0.078, 0.092, 0.008);
    const earInnerGeo = makeEarGeometry(0.052, 0.066, 0.004);
    for (const [ear, side] of [
      [earL, -1],
      [earR, 1],
    ] as const) {
      ear.rotation.y = side * 0.38;
      const outer = new THREE.Mesh(earGeo, fur);
      outer.castShadow = true;
      ear.add(outer);
      const inner = new THREE.Mesh(earInnerGeo, earPink);
      inner.position.set(0, 0.008, 0.0075);
      ear.add(inner);
      this.head.add(ear);
    }
    this.ears = [earL, earR];

    // 胡须：自须垫向外侧扇形散开并略微下垂，眉骨上方另有两根短须
    const addWhisker = (x: number, y: number, z: number, len: number, droop: number, sweep: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      pivot.rotation.z = -Math.sign(x) * (Math.PI / 2 + droop);
      pivot.rotation.y = -Math.sign(x) * sweep;
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0005, len, 4), whisker);
      w.position.y = len / 2;
      pivot.add(w);
      this.head.add(pivot);
    };
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        addWhisker(
          side * 0.04,
          -0.022 - i * 0.006,
          0.118 - i * 0.004,
          0.12 + (i === 1 || i === 2 ? 0.02 : 0),
          -0.1 + i * 0.1,
          0.12 + i * 0.08,
        );
      }
      addWhisker(side * 0.04, 0.055, 0.098, 0.05, -1.15, -0.3);
      addWhisker(side * 0.046, 0.055, 0.094, 0.045, -1.0, 0.05);
    }

    // ---------- 腿 ----------
    // 猫为趾行动物：前腿两段，后腿三段（大腿、小腿、跗骨）再接爪
    const legPos: [number, number, number][] = [
      [-0.06, 0.24, 0.17],
      [0.06, 0.24, 0.17],
      [-0.075, 0.25, -0.2],
      [0.075, 0.25, -0.2],
    ];
    const ball = (radius: number, mat: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), mat);
      m.castShadow = true;
      return m;
    };
    /**
     * 一节肢体：上细下粗的锥台 + 末端球面收口。
     * over：向关节上方多延伸一段，藏进躯干，避免露出平切的端面
     */
    const limb = (top: number, bottom: number, len: number, over = 0): THREE.Group => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, len + over, 10), limbFur);
      m.position.y = (over - len) / 2;
      m.castShadow = true;
      g.add(m);
      // 末端球面与下一节形成圆润的关节；根部球面在腿大幅摆动时遮住平切端面
      const cap = ball(bottom, limbFur);
      cap.position.y = -len;
      g.add(cap);
      if (over > 0) {
        const root = ball(top, limbFur);
        root.position.y = over;
        g.add(root);
      }
      return g;
    };
    const makePaw = (z: number, r: number): THREE.Group => {
      const paw = new THREE.Group();
      const pad = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), cream);
      pad.scale.set(1, 0.7, 1.25);
      pad.castShadow = true;
      paw.add(pad);
      for (let t = 0; t < 4; t++) {
        const toe = new THREE.Mesh(new THREE.SphereGeometry(r * 0.36, 8, 6), cream);
        toe.position.set((t - 1.5) * r * 0.46, -r * 0.18, r * 0.95 - Math.abs(t - 1.5) * r * 0.12);
        toe.scale.set(1, 0.85, 1.2);
        paw.add(toe);
      }
      paw.position.set(0, 0, z);
      return paw;
    };
    this.legs = legPos.map(([x, y, z], i) => {
      const hip = new THREE.Group();
      hip.position.set(x, y, z);
      if (i < 2) {
        // 上臂大半埋在胸廓与肩部肌肉中，露出的前臂略细
        const upperLen = 0.11;
        const lowerLen = 0.105;
        hip.add(limb(0.034, 0.029, upperLen, 0.05));
        const knee = new THREE.Group();
        knee.position.y = -upperLen;
        knee.add(limb(0.029, 0.024, lowerLen));
        const paw = makePaw(0.02, 0.036);
        paw.position.y = -lowerLen;
        knee.add(paw);
        hip.add(knee);
        this.knees.push(knee);
      } else {
        const thighLen = 0.09;
        const shankLen = 0.09;
        const metaLen = 0.085;
        hip.add(limb(0.056, 0.04, thighLen, 0.03));
        const knee = new THREE.Group();
        knee.position.y = -thighLen;
        knee.add(limb(0.04, 0.025, shankLen));
        // 小腿后侧的腓肠肌隆起
        const calf = ball(0.03, limbFur);
        calf.scale.set(0.85, 1.7, 1.0);
        calf.position.set(0, -0.032, -0.01);
        knee.add(calf);
        const hock = new THREE.Group();
        hock.position.y = -shankLen;
        hock.add(limb(0.025, 0.022, metaLen));
        const paw = makePaw(0.014, 0.034);
        paw.position.y = -metaLen;
        hock.add(paw);
        knee.add(hock);
        hip.add(knee);
        this.knees.push(knee);
        this.hocks.push(hock);
      }
      this.root.add(hip);
      return hip;
    }) as [THREE.Group, THREE.Group, THREE.Group, THREE.Group];

    // ---------- 尾巴（多节链，逐节变细） ----------
    const segCount = 8;
    let parent: THREE.Object3D = this.torso;
    for (let i = 0; i < segCount; i++) {
      const u = i / (segCount - 1);
      const len = 0.06 - u * 0.012;
      const r0 = 0.031 - u * 0.013;
      const r1 = 0.031 - Math.min(1, (i + 1) / (segCount - 1)) * 0.013;
      const pivot = new THREE.Group();
      if (i === 0) pivot.position.set(0, 0.39, -0.335);
      else pivot.position.y = 0.06 - ((i - 1) / (segCount - 1)) * 0.012;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 10), tailFur);
      seg.position.y = len / 2;
      seg.castShadow = true;
      pivot.add(seg);
      if (i > 0) pivot.add(ball(r0, tailFur));
      parent.add(pivot);
      this.tail.push(pivot);
      parent = pivot;
    }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), cream);
    tip.position.y = 0.048;
    tip.castShadow = true;
    parent.add(tip);

    // ---------- 睡眠 / 眩晕指示 ----------
    this.sleepFx = makeTextSprite('Zzz', '#eaf4ff', 0.7, 0.44);
    this.sleepFx.position.set(0.24, 0.9, 0);
    this.group.add(this.sleepFx);

    this.stunFx = new THREE.Group();
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    for (let i = 0; i < 3; i++) {
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), starMat);
      const a = (i / 3) * Math.PI * 2;
      star.position.set(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2);
      star.scale.set(1, 1.35, 1);
      this.stunFx.add(star);
    }
    this.stunFx.position.set(0, 0.95, 0);
    this.stunFx.visible = false;
    this.group.add(this.stunFx);
  }

  private sphere(
    mat: THREE.Material,
    radius: number,
    x: number,
    y: number,
    z: number,
    scale?: [number, number, number],
    segments = 18,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, segments, Math.round(segments * 0.75)), mat);
    mesh.position.set(x, y, z);
    if (scale) mesh.scale.set(...scale);
    return mesh;
  }

  /** 设置单条腿的髋、膝角度（按旧版两段腿的数值传入，内部换算到三段后腿） */
  private setLeg(i: number, hip: number, knee: number) {
    const hind = i >= 2;
    this.legs[i].rotation.x = hind ? HIND_HIP + hip : hip;
    const flex = knee - FRONT_KNEE;
    this.knees[i].rotation.x = hind ? HIND_KNEE + flex : knee;
    if (hind) this.hocks[i - 2].rotation.x = HIND_HOCK - flex * 0.6;
  }

  /** 与叫声同步的嘴部动作：喵叫/哈气/低吼/颤叫 */
  voice(kind: 'meow' | 'hiss' | 'growl' | 'chatter' | 'chirp' = 'meow') {
    this.voiceDur = kind === 'hiss' ? 0.5 : kind === 'chatter' ? 0.36 : 0.32;
    this.voiceT = this.voiceDur;
    this.voiceAmp = kind === 'hiss' ? 0.55 : kind === 'growl' ? 0.4 : kind === 'chatter' ? 0.24 : 0.34;
  }

  update(dt: number, s: CatAnimInput) {
    this.time += dt;
    const speed = clamp(s.speed, 0, 8);
    const move = clamp(speed / 4.5, 0, 1);
    if (speed > 0.08) this.gait += dt * (5.5 + move * 8.5);
    else this.gait += dt * 1.2;

    const sleeping = s.state === 'SLEEP';
    const stunned = s.state === 'STUNNED';
    let bodyY = Math.sin(this.time * 2.4) * 0.004;
    let pitch = 0;
    let roll = 0;
    let headBiasX = 0.02;
    let headBiasZ = 0;

    // 默认步态（对角腿同相）
    const amp = 0.14 + move * 0.42;
    const swingA = Math.sin(this.gait) * amp;
    const swingB = Math.sin(this.gait + Math.PI) * amp;
    const liftA = Math.max(0, Math.sin(this.gait)) * 0.38 * move;
    const liftB = Math.max(0, Math.sin(this.gait + Math.PI)) * 0.38 * move;
    this.setLeg(0, swingA, FRONT_KNEE + liftA);
    this.setLeg(3, swingA * 0.85, FRONT_KNEE + liftA * 0.85);
    this.setLeg(1, swingB, FRONT_KNEE + liftB);
    this.setLeg(2, swingB * 0.85, FRONT_KNEE + liftB * 0.85);
    bodyY += Math.abs(Math.sin(this.gait * 2)) * 0.016 * move;
    roll += Math.sin(this.gait) * 0.02 * move;

    if (s.state === 'POUNCE') {
      if (s.pouncePhase === 'windup') {
        const k = Math.min(1, s.t / 0.6);
        bodyY -= 0.085 * k;
        pitch += 0.05 * k;
        // 扑击前标志性的“扭屁股”蓄力
        roll += Math.sin(this.time * 15) * 0.05 * k;
        const wiggle = Math.sin(this.time * 20) * 0.12 * k;
        this.setLeg(0, 0.45 * k, 0.2 + 0.8 * k);
        this.setLeg(1, 0.45 * k, 0.2 + 0.8 * k);
        this.setLeg(2, -0.4 * k + wiggle, 0.2 + 0.5 * k);
        this.setLeg(3, -0.4 * k - wiggle, 0.2 + 0.5 * k);
        headBiasX = -0.06 * k;
      } else {
        bodyY += 0.045;
        pitch -= 0.16;
        this.setLeg(0, -1.05, 0.1);
        this.setLeg(1, -1.05, 0.1);
        this.setLeg(2, 0.95, 0.1);
        this.setLeg(3, 0.95, 0.1);
      }
    } else if (s.state === 'PLAY') {
      // 前爪交替拍打 + 身体起伏
      const beat = Math.sin(this.time * 14);
      this.setLeg(0, -0.6 - Math.max(0, beat) * 0.95, 0.55 + Math.max(0, beat) * 0.35);
      this.setLeg(1, -0.6 - Math.max(0, -beat) * 0.95, 0.55 + Math.max(0, -beat) * 0.35);
      this.setLeg(2, 0.18, 0.3);
      this.setLeg(3, 0.18, 0.3);
      bodyY += Math.abs(Math.sin(this.time * 9)) * 0.028;
      pitch += Math.sin(this.time * 7) * 0.035;
      roll += Math.sin(this.time * 11) * 0.05;
      headBiasZ = Math.sin(this.time * 5.5) * 0.16;
      headBiasX = 0.12;
    } else if (s.state === 'RETREAT') {
      // 玩腻了：低着头、不耐烦地左右甩头走开
      bodyY -= 0.025;
      headBiasX = -0.1;
      headBiasZ = Math.sin(this.time * 8.5) * 0.2 * Math.min(1, 0.45 + move);
      roll += Math.sin(this.time * 5.5) * 0.025;
      pitch += 0.02;
    } else if (s.state === 'DODGE') {
      // 受惊闪避：压低身体、惊慌甩头，贴着地面快速横移
      bodyY -= 0.06;
      pitch += 0.05;
      headBiasX = -0.06;
      headBiasZ = Math.sin(this.time * 9) * 0.12;
    } else if (s.state === 'CHASE') {
      headBiasX = -0.04;
      // 高速奔跑时身体前后起伏
      pitch += Math.sin(this.gait * 2) * 0.03 * move;
    } else if (s.state === 'SLEEP') {
      // 蜷缩趴卧：四肢收在身下，缓慢呼吸
      const breath = Math.sin(this.time * 1.6);
      bodyY -= 0.082 - breath * 0.006;
      pitch += 0.05;
      roll += breath * 0.012;
      headBiasX = 0.16;
      headBiasZ = 0.16;
      this.setLeg(0, 0.58, 1.5);
      this.setLeg(1, 0.58, 1.5);
      this.setLeg(2, 0.16, 0.32);
      this.setLeg(3, 0.16, 0.32);
    } else if (s.state === 'STUNNED') {
      // 侧倒晕厥，四肢松开
      bodyY -= 0.15;
      roll += 1.12;
      headBiasX = 0.08;
      headBiasZ = 0.25 + Math.sin(this.time * 7) * 0.06;
      this.setLeg(0, 0.32, 0.55);
      this.setLeg(1, 0.42, 0.65);
      this.setLeg(2, 0.12, 0.4);
      this.setLeg(3, 0.2, 0.5);
    }

    // 跳跃/攀爬腾空：四肢伸展
    if (s.airborne) {
      bodyY += 0.02;
      pitch -= 0.12;
      this.setLeg(0, -0.9, 0.35);
      this.setLeg(1, -0.9, 0.35);
      this.setLeg(2, 0.8, 0.35);
      this.setLeg(3, 0.8, 0.35);
    }

    this.torso.position.y = bodyY;
    this.torso.rotation.x = pitch;
    this.torso.rotation.z = roll;

    // ---------- 头部注视 ----------
    let targetYaw = Math.sin(this.time * 0.55) * 0.12;
    let targetPitch = 0;
    if (s.lookAt) {
      const dx = s.lookAt.x - this.group.position.x;
      const dz = s.lookAt.z - this.group.position.z;
      const dy = s.lookAt.y - (this.group.position.y + 0.62);
      let rel = Math.atan2(dx, dz) - this.group.rotation.y;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      targetYaw = clamp(rel, -0.95, 0.95);
      targetPitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz)) * 0.7, -0.38, 0.42);
    }
    const k = 1 - Math.exp(-dt * 9);
    this.lookYaw += (targetYaw - this.lookYaw) * k;
    this.lookPitch += (targetPitch - this.lookPitch) * k;

    // 偶发的甩头抖毛，让待机更生动
    this.nextShake -= dt;
    if (this.nextShake <= 0 && (s.state === 'PATROL' || s.state === 'RETREAT')) {
      this.shakeT = 0.45;
      this.nextShake = 7 + Math.random() * 9;
    }
    this.shakeT = Math.max(0, this.shakeT - dt);
    const shake = this.shakeT > 0 ? Math.sin((0.45 - this.shakeT) * 36) * 0.2 * (this.shakeT / 0.45) : 0;

    this.head.rotation.y = this.lookYaw;
    this.head.rotation.x = this.lookPitch + headBiasX;
    this.head.rotation.z = headBiasZ + shake;

    // 与叫声同步的嘴部开合
    this.voiceT = Math.max(0, this.voiceT - dt);
    const voiceU = this.voiceT > 0 ? Math.sin((1 - this.voiceT / this.voiceDur) * Math.PI) : 0;
    const open = Math.min(1, voiceU * (this.voiceAmp / 0.34));
    this.mouth.scale.set(1.35 + open * 0.15, 0.14 + open * 0.4, 0.5);
    this.chin.position.y = this.chinY - open * 0.012;

    // ---------- 耳朵与眨眼 ----------
    const alert = s.state === 'CHASE' || s.state === 'POUNCE';
    this.nextTwitch -= dt;
    if (this.nextTwitch <= 0) {
      this.twitchT = 0.24;
      this.nextTwitch = 2 + Math.random() * 4.5;
    }
    this.twitchT = Math.max(0, this.twitchT - dt);
    const tw = this.twitchT > 0 ? Math.sin((0.24 - this.twitchT) * 42) * 0.18 * (sleeping ? 0.25 : 1) : 0;
    const annoyed = s.state === 'RETREAT';
    const dodging = s.state === 'DODGE';
    const back = sleeping ? 0.02 : stunned ? 0.22 : dodging ? 0.36 : alert ? 0.32 : annoyed ? 0.26 : 0;
    this.ears[0].rotation.z = 0.18 + tw + shake * 0.7;
    this.ears[1].rotation.z = -0.18 - tw - shake * 0.7;
    this.ears[0].rotation.x = back;
    this.ears[1].rotation.x = back;

    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blinkT = 0.14;
      this.nextBlink = 2.4 + Math.random() * 4.5;
    }
    this.blinkT = Math.max(0, this.blinkT - dt);
    const blinkU = this.blinkT > 0 ? this.blinkT / 0.14 : 0;
    let eyeScale = 1 - Math.sin(blinkU * Math.PI) * 0.92;
    if (sleeping) eyeScale = 0.06;
    else if (stunned) eyeScale = 0.24;
    this.eyes[0].scale.y = eyeScale;
    this.eyes[1].scale.y = eyeScale;

    const focusTarget = alert ? 1 : s.state === 'PLAY' ? 0.45 : s.state === 'INVESTIGATE' ? 0.55 : 0;
    this.focus += (focusTarget - this.focus) * Math.min(1, dt * 4);
    for (const p of this.pupils) p.scale.x = 0.62 + this.focus * 0.7;
    this.irisMat.emissiveIntensity = 0.16 + this.focus * 0.55;

    // ---------- 尾巴：根部抬起，其余各节逐节上卷并带相位差地摆动 ----------
    const lashing = s.state === 'POUNCE' && s.pouncePhase === 'windup';
    let tailUp = s.state === 'CHASE' ? -1.38 : s.state === 'RETREAT' ? -1.68 : -1.15;
    let swayAmp = lashing ? 0.34 : s.state === 'PLAY' ? 0.42 : alert ? 0.12 : 0.2;
    let speedFreq = lashing ? 13 : s.state === 'PLAY' ? 7.5 : 1.7;
    if (sleeping) {
      tailUp = -2.15;
      swayAmp = 0.035;
      speedFreq = 0.8;
    } else if (stunned) {
      tailUp = -0.35;
      swayAmp = 0.05;
      speedFreq = 1.1;
    } else if (s.state === 'RETREAT') {
      // 厌烦时尾巴不耐烦地快速甩动
      tailUp = -1.5;
      swayAmp = 0.34;
      speedFreq = 5.2;
    } else if (s.state === 'DODGE') {
      // 受惊时夹紧尾巴小幅快速摆动
      tailUp = -1.95;
      swayAmp = 0.18;
      speedFreq = 8.5;
    }
    const last = this.tail.length - 1;
    this.tail[0].rotation.x = tailUp + (s.state === 'PLAY' ? -0.08 : 0);
    this.tail[0].rotation.z = Math.sin(this.time * speedFreq) * swayAmp;
    for (let i = 1; i <= last; i++) {
      const u = i / last;
      const curl = sleeping ? 0.2 : stunned ? 0.06 : 0.07;
      this.tail[i].rotation.x = curl + u * 0.12 + Math.sin(this.time * (2.3 + i * 0.3)) * 0.02;
      this.tail[i].rotation.z = Math.sin(this.time * speedFreq - i * 0.6) * swayAmp * (1 + u * 0.9);
    }

    // ---------- 睡眠 / 眩晕指示动画 ----------
    this.sleepFx.visible = sleeping;
    if (sleeping) {
      const cycle = (this.time % 2.6) / 2.6;
      this.sleepFx.position.set(0.24 + cycle * 0.08, 0.86 + cycle * 0.22, 0.02);
      const mat = this.sleepFx.material as THREE.SpriteMaterial;
      mat.opacity = Math.sin(Math.min(1, cycle * 2.2) * Math.PI * 0.5) * (1 - cycle * 0.8);
    }
    this.stunFx.visible = stunned;
    if (stunned) {
      this.stunFx.rotation.y = this.time * 3.4;
      this.stunFx.position.y = 0.82 + Math.sin(this.time * 5) * 0.035;
      const s = 0.9 + Math.sin(this.time * 8) * 0.08;
      this.stunFx.scale.setScalar(s);
    }
  }
}

/** 生成一张始终面向相机的文字贴图精灵 */
function makeTextSprite(text: string, color: string, width: number, height: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = '800 108px "Arial Rounded MT Bold", "Arial", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4);
  const tex = canvasToTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.95,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(width, height, 1);
  sprite.visible = false;
  return sprite;
}

/** 圆角三角形的薄耳片，正面朝 +Z */
function makeEarGeometry(width: number, height: number, depth: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.quadraticCurveTo(-width * 0.42, height * 0.55, -width * 0.08, height * 0.95);
  shape.quadraticCurveTo(0, height * 1.03, width * 0.08, height * 0.95);
  shape.quadraticCurveTo(width * 0.42, height * 0.55, width / 2, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.35,
    bevelSize: depth * 0.3,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -depth / 2);
  // 挤出体的 UV 以模型单位计，放大后让毛发贴图有足够的采样范围
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5 + 0.5, uv.getY(i) * 5 + 0.1);
  uv.needsUpdate = true;
  return geo;
}

/** 腿与尾巴用的环纹贴图：虎斑环绕肢体，毛流顺着肢体方向 */
function makeLimbTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const base = g.createLinearGradient(0, 0, 0, size);
  base.addColorStop(0, '#c88640');
  base.addColorStop(1, '#dba15f');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  // 环纹：每条分成几段并留出断口，避免看起来像一圈圈铁箍
  const bands = 3;
  for (let i = 0; i < bands; i++) {
    const y0 = (i + 0.5) * (size / bands) + (Math.random() - 0.5) * 8;
    g.fillStyle = 'rgba(104, 58, 22, 0.3)';
    for (let s = 0; s < 4; s++) {
      const xa = (s + 0.1) * (size / 4);
      const xb = (s + 0.9) * (size / 4);
      const half = 1.8 + (s % 2) * 1.2;
      const yAt = (x: number) => y0 + Math.sin(x * 0.07 + i * 1.9) * 4;
      const hAt = (x: number) => half * Math.sin(((x - xa) / (xb - xa)) * Math.PI);
      g.beginPath();
      for (let x = xa; x <= xb; x += 6) {
        if (x === xa) g.moveTo(x, yAt(x) - hAt(x));
        else g.lineTo(x, yAt(x) - hAt(x));
      }
      for (let x = xb; x >= xa; x -= 6) g.lineTo(x, yAt(x) + hAt(x));
      g.closePath();
      g.fill();
    }
  }

  for (let i = 0; i < 700; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 4 + Math.random() * 8;
    const a = 0.05 + Math.random() * 0.13;
    g.strokeStyle = Math.random() < 0.5 ? `rgba(112, 66, 28, ${a})` : `rgba(250, 224, 184, ${a})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 2, y + len);
    g.stroke();
  }

  const tex = canvasToTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** 生成带毛流与虎斑的程序化贴图：背深腹浅，条纹自脊背向下渐隐 */
function makeFurTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const base = g.createLinearGradient(0, 0, 0, size);
  base.addColorStop(0, '#b8742f');
  base.addColorStop(0.45, '#cf9150');
  base.addColorStop(1, '#e6b274');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  // 毛流：大量沿身体方向的短细线
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 5 + Math.random() * 11;
    const a = 0.05 + Math.random() * 0.14;
    g.strokeStyle = Math.random() < 0.5 ? `rgba(112, 66, 28, ${a})` : `rgba(250, 224, 184, ${a})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 3, y + len);
    g.stroke();
  }

  // 虎斑：自脊背向下逐渐变细、变淡的波浪纹（映射到球面后形成环状条纹）
  const stripes = 8;
  const top = size * 0.02;
  const bottom = size * 0.78;
  for (let i = 0; i < stripes; i++) {
    const x0 = (i + 0.5) * (size / stripes) + Math.sin(i * 2.3) * 5;
    const w = 5 + (i % 3) * 2.5;
    const halfAt = (y: number) => {
      const k = (y - top) / (bottom - top);
      return w * (1 - k * 0.75) * (0.75 + 0.25 * Math.sin(y * 0.11 + i));
    };
    const cxAt = (y: number) => x0 + Math.sin(y * 0.045 + i * 1.7) * 6;
    g.fillStyle = 'rgba(104, 58, 22, 0.42)';
    g.beginPath();
    for (let y = top; y <= bottom; y += 8) {
      if (y === top) g.moveTo(cxAt(y) - halfAt(y), y);
      else g.lineTo(cxAt(y) - halfAt(y), y);
    }
    for (let y = bottom; y >= top; y -= 8) g.lineTo(cxAt(y) + halfAt(y), y);
    g.closePath();
    g.fill();
  }

  // 脊背深色带
  g.fillStyle = 'rgba(96, 52, 20, 0.45)';
  g.fillRect(0, 0, size, size * 0.045);

  const tex = canvasToTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 躯干：绕身长轴旋转成型的连续曲面（胸深、腰收、臀圆），
 * UV 沿身长方向展开，让虎斑呈环绕身体的环纹
 */
function makeTorsoGeometry(): THREE.BufferGeometry {
  const halfLen = 0.33;
  const roundness = 2.3;
  const smooth = (x: number) => {
    const t = clamp(x, 0, 1);
    return t * t * (3 - 2 * t);
  };
  // 沿身长的半径轮廓：臀 0.125 → 腰 0.118 → 胸 0.14
  const profile = (a: number) => {
    const t = Math.abs(a / halfLen);
    const base = 0.125 - 0.007 * smooth((a + 0.3) / 0.2) + 0.022 * smooth((a + 0.02) / 0.25);
    return base * Math.pow(Math.max(0, 1 - Math.pow(t, roundness)), 1 / roundness);
  };
  const steps = 30;
  const pts: THREE.Vector2[] = [];
  for (let j = 0; j <= steps; j++) {
    const a = -halfLen + (2 * halfLen * j) / steps;
    pts.push(new THREE.Vector2(profile(a), a));
  }
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.rotateX(Math.PI / 2);
  geo.scale(0.86, 1, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getZ(i);
    // 腰部略微上提，形成收腹的腹线
    pos.setY(i, pos.getY(i) + 0.3375 - 0.0075 * smooth((a + 0.02) / 0.25));
    pos.setZ(i, a - 0.03);
    uv.setXY(i, uv.getY(i) * TORSO_REPEAT, 1 - uv.getX(i));
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  return geo;
}

/** 躯干贴图沿身长方向的重复次数（决定环纹的疏密） */
const TORSO_REPEAT = 0.85;

/** 把虎斑按躯干的环绕方式投影到贴在躯干表面的肌肉隆起上，保证条纹连续 */
function projectTorsoUV(mesh: THREE.Mesh): void {
  const pos = mesh.geometry.attributes.position;
  const uv = mesh.geometry.attributes.uv;
  const { x: mx, y: my, z: mz } = mesh.position;
  for (let i = 0; i < pos.count; i++) {
    const X = pos.getX(i) * mesh.scale.x + mx;
    const Y = pos.getY(i) * mesh.scale.y + my;
    const Z = pos.getZ(i) * mesh.scale.z + mz;
    // 绕身长轴的角度：0 为腹部，π 为脊背
    const phi = Math.atan2(X, -(Y - 0.335));
    const around = (phi / (Math.PI * 2) + 1) % 1;
    uv.setXY(i, ((Z + 0.03) / 0.66 + 0.5) * TORSO_REPEAT, 1 - around);
  }
  uv.needsUpdate = true;
}

/** 躯干贴图：画布上下两端对应腹部（浅），中间对应脊背（深），虎斑自脊背向两侧渐隐 */
function makeTorsoTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const base = g.createLinearGradient(0, 0, 0, size);
  base.addColorStop(0, '#ecc089');
  base.addColorStop(0.5, '#bd7a35');
  base.addColorStop(1, '#ecc089');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  // 毛流：自脊背向腹部方向
  const mid = size / 2;
  for (let i = 0; i < 3000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = (5 + Math.random() * 11) * (y < mid ? 1 : -1);
    const a = 0.05 + Math.random() * 0.14;
    g.strokeStyle = Math.random() < 0.5 ? `rgba(112, 66, 28, ${a})` : `rgba(250, 224, 184, ${a})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 3, y + len);
    g.stroke();
  }

  // 虎斑：自脊背向腹部逐渐变细、变淡的波浪纹
  const stripes = 14;
  for (let i = 0; i < stripes; i++) {
    const x0 = (i + 0.5) * (size / stripes) + Math.sin(i * 2.3) * 4;
    const w = 6 + (i % 3) * 2.6;
    const reach = size * (0.3 + 0.07 * Math.sin(i * 1.3));
    g.fillStyle = 'rgba(104, 58, 22, 0.4)';
    for (const dir of [-1, 1]) {
      const segments = 10;
      const edge = (s: number, sign: number) => {
        const k = s / segments;
        const half = w * (1 - k * 0.8) * (0.75 + 0.25 * Math.sin(k * 7 + i));
        return [x0 + Math.sin(k * 5 + i * 1.7) * 8 * k + sign * half, mid + dir * k * reach] as const;
      };
      g.beginPath();
      for (let s = 0; s <= segments; s++) {
        const [x, y] = edge(s, -1);
        if (s === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      for (let s = segments; s >= 0; s--) {
        const [x, y] = edge(s, 1);
        g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
    }
  }

  // 脊背深色带
  g.fillStyle = 'rgba(92, 50, 18, 0.5)';
  g.fillRect(0, mid - size * 0.022, size, size * 0.044);

  const tex = canvasToTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
