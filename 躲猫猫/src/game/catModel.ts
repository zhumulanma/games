import * as THREE from 'three';
import { clamp } from '../config';

export type CatAnimState = 'PATROL' | 'CHASE' | 'POUNCE' | 'PLAY' | 'RETREAT';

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
  private readonly tail: THREE.Group[] = [];
  private readonly eyes: [THREE.Group, THREE.Group];
  private readonly pupils: [THREE.Mesh, THREE.Mesh];
  private readonly irisMat: THREE.MeshStandardMaterial;
  private readonly mouth: THREE.Mesh;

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
    const fur = new THREE.MeshStandardMaterial({ map: furTex, roughness: 0.94 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xf1e2ca, roughness: 0.95 });
    const pink = new THREE.MeshStandardMaterial({ color: 0xdd8f8f, roughness: 0.65 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.25 });
    const whisker = new THREE.MeshBasicMaterial({ color: 0xf6f0e4, transparent: true, opacity: 0.75 });
    this.irisMat = new THREE.MeshStandardMaterial({
      color: 0xd7a62b,
      emissive: 0xffa028,
      emissiveIntensity: 0.18,
      roughness: 0.3,
    });

    // ---------- 躯干 ----------
    // 面向 +Z：z 为身长方向，x 为宽度
    const body = this.sphere(fur, 0.24, 0, 0.41, -0.02, [0.93, 0.88, 1.4]);
    body.castShadow = true;
    this.torso.add(body);

    // 后臀与前肩
    for (const d of [-1, 1]) {
      const haunch = this.sphere(fur, 0.145, d * 0.105, 0.385, -0.2, [0.82, 1.02, 1.08]);
      haunch.castShadow = true;
      this.torso.add(haunch);
      const shoulder = this.sphere(fur, 0.115, d * 0.095, 0.41, 0.16, [0.85, 0.95, 1.0]);
      shoulder.castShadow = true;
      this.torso.add(shoulder);
    }

    // 腹部与胸前奶白毛
    this.torso.add(this.sphere(cream, 0.155, 0, 0.27, 0.02, [1.16, 0.52, 1.55]));
    this.torso.add(this.sphere(cream, 0.13, 0, 0.36, 0.23, [0.92, 1.0, 0.95]));
    // 颈部绒毛
    this.torso.add(this.sphere(fur, 0.118, 0, 0.5, 0.27, [1.0, 0.85, 0.95]));

    // ---------- 头部 ----------
    this.head.position.set(0, 0.53, 0.26);
    this.torso.add(this.head);

    const skull = this.sphere(fur, 0.15, 0, 0.02, 0.055, [0.98, 0.94, 0.96]);
    skull.castShadow = true;
    this.head.add(skull);
    // 腮帮
    for (const d of [-1, 1]) {
      this.head.add(this.sphere(fur, 0.072, d * 0.075, -0.015, 0.115, [1.0, 0.9, 0.9]));
    }
    // 口鼻
    this.head.add(this.sphere(cream, 0.062, 0, -0.03, 0.158, [1.2, 0.78, 0.95]));
    this.head.add(this.sphere(pink, 0.016, 0, -0.004, 0.2, [1.1, 0.85, 0.7]));

    // 嘴：用缩放的开合模拟，避免下颌与吻部穿插
    this.mouth = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0x4f1d22, roughness: 0.85 }),
    );
    this.mouth.position.set(0, -0.064, 0.2);
    this.mouth.scale.set(1.35, 0.14, 0.5);
    this.head.add(this.mouth);

    // 眼睛（含竖瞳与高光）
    const eyeL = new THREE.Group();
    const eyeR = new THREE.Group();
    eyeL.position.set(-0.064, 0.048, 0.158);
    eyeR.position.set(0.064, 0.048, 0.158);
    const pupilL = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.032, 0.008), dark);
    const pupilR = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.032, 0.008), dark);
    for (const [eye, pupil] of [
      [eyeL, pupilL],
      [eyeR, pupilR],
    ] as const) {
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), this.irisMat);
      iris.scale.set(1.0, 1.0, 0.55);
      eye.add(iris);
      pupil.position.z = 0.017;
      eye.add(pupil);
      const shine = new THREE.Mesh(
        new THREE.SphereGeometry(0.0062, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      shine.position.set(0.009, 0.01, 0.022);
      eye.add(shine);
      this.head.add(eye);
    }
    this.eyes = [eyeL, eyeR];
    this.pupils = [pupilL, pupilR];

    // 耳朵（可抖动）
    const earL = new THREE.Group();
    const earR = new THREE.Group();
    earL.position.set(-0.083, 0.115, 0.025);
    earR.position.set(0.083, 0.115, 0.025);
    for (const [ear, side] of [
      [earL, -1],
      [earR, 1],
    ] as const) {
      const outer = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.115, 5), fur);
      outer.position.y = 0.052;
      outer.rotation.z = side * -0.16;
      outer.castShadow = true;
      ear.add(outer);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.068, 5), pink);
      inner.position.set(0, 0.046, 0.04);
      inner.rotation.z = side * -0.16;
      ear.add(inner);
      this.head.add(ear);
    }
    this.ears = [earL, earR];

    // 胡须
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0016, 0.19, 4), whisker);
        w.position.set(side * 0.082, -0.018 + i * 0.012, 0.178);
        w.rotation.z = side * (Math.PI / 2 - 0.12 - i * 0.09);
        w.rotation.y = side * 0.22;
        this.head.add(w);
      }
    }

    // ---------- 腿 ----------
    const legPos: [number, number, number][] = [
      [-0.112, 0.27, 0.185],
      [0.112, 0.27, 0.185],
      [-0.112, 0.27, -0.19],
      [0.112, 0.27, -0.19],
    ];
    this.legs = legPos.map(([x, y, z], i) => {
      const hip = new THREE.Group();
      hip.position.set(x, y, z);
      const hind = i >= 2;
      const upperLen = hind ? 0.105 : 0.11;
      const lowerLen = hind ? 0.085 : 0.09;
      const upper = new THREE.Mesh(
        new THREE.CylinderGeometry(hind ? 0.05 : 0.042, 0.031, upperLen, 8),
        fur,
      );
      upper.position.y = -upperLen / 2;
      upper.castShadow = true;
      hip.add(upper);

      const knee = new THREE.Group();
      knee.position.y = -upperLen;
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.023, lowerLen, 8), cream);
      lower.position.y = -lowerLen / 2;
      lower.castShadow = true;
      knee.add(lower);
      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.043, 10, 8), cream);
      paw.position.set(0, -lowerLen, 0.022);
      paw.scale.set(1.0, 0.78, 1.28);
      paw.castShadow = true;
      knee.add(paw);
      hip.add(knee);
      this.knees.push(knee);

      this.root.add(hip);
      return hip;
    }) as [THREE.Group, THREE.Group, THREE.Group, THREE.Group];

    // ---------- 尾巴（三节链） ----------
    const lens = [0.16, 0.15, 0.13];
    const radii: [number, number][] = [
      [0.034, 0.03],
      [0.03, 0.026],
      [0.026, 0.016],
    ];
    let parent: THREE.Object3D = this.torso;
    for (let i = 0; i < 3; i++) {
      const pivot = new THREE.Group();
      if (i === 0) {
        pivot.position.set(0, 0.44, -0.29);
      } else {
        pivot.position.y = lens[i - 1];
      }
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(radii[i][0], radii[i][1], lens[i], 8),
        fur,
      );
      seg.position.y = lens[i] / 2;
      seg.castShadow = true;
      pivot.add(seg);
      parent.add(pivot);
      this.tail.push(pivot);
      parent = pivot;
    }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), cream);
    tip.position.y = 0.13;
    parent.add(tip);
  }

  private sphere(
    mat: THREE.Material,
    radius: number,
    x: number,
    y: number,
    z: number,
    scale?: [number, number, number],
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 14), mat);
    mesh.position.set(x, y, z);
    if (scale) mesh.scale.set(...scale);
    return mesh;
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

    let bodyY = Math.sin(this.time * 2.4) * 0.004;
    let pitch = 0;
    let roll = 0;
    let headBiasX = 0.02;
    let headBiasZ = 0;

    // 默认步态（对角腿同相）
    const amp = 0.14 + move * 0.42;
    const swingA = Math.sin(this.gait) * amp;
    const swingB = Math.sin(this.gait + Math.PI) * amp;
    this.legs[0].rotation.x = swingA;
    this.legs[3].rotation.x = swingA * 0.85;
    this.legs[1].rotation.x = swingB;
    this.legs[2].rotation.x = swingB * 0.85;
    const liftA = Math.max(0, Math.sin(this.gait)) * 0.38 * move;
    const liftB = Math.max(0, Math.sin(this.gait + Math.PI)) * 0.38 * move;
    this.knees[0].rotation.x = 0.16 + liftA;
    this.knees[3].rotation.x = 0.16 + liftA * 0.85;
    this.knees[1].rotation.x = 0.16 + liftB;
    this.knees[2].rotation.x = 0.16 + liftB * 0.85;
    bodyY += Math.abs(Math.sin(this.gait * 2)) * 0.016 * move;
    roll += Math.sin(this.gait) * 0.02 * move;

    if (s.state === 'POUNCE') {
      if (s.pouncePhase === 'windup') {
        const k = Math.min(1, s.t / 0.6);
        bodyY -= 0.085 * k;
        pitch += 0.05 * k;
        // 扑击前标志性的“扭屁股”蓄力
        roll += Math.sin(this.time * 15) * 0.05 * k;
        this.legs[0].rotation.x = 0.45 * k;
        this.legs[1].rotation.x = 0.45 * k;
        this.legs[2].rotation.x = -0.4 * k + Math.sin(this.time * 20) * 0.12 * k;
        this.legs[3].rotation.x = -0.4 * k - Math.sin(this.time * 20) * 0.12 * k;
        this.knees[0].rotation.x = 0.2 + 0.8 * k;
        this.knees[1].rotation.x = 0.2 + 0.8 * k;
        this.knees[2].rotation.x = 0.2 + 0.5 * k;
        this.knees[3].rotation.x = 0.2 + 0.5 * k;
        headBiasX = -0.06 * k;
      } else {
        bodyY += 0.045;
        pitch -= 0.16;
        this.legs[0].rotation.x = -1.05;
        this.legs[1].rotation.x = -1.05;
        this.legs[2].rotation.x = 0.95;
        this.legs[3].rotation.x = 0.95;
        for (const knee of this.knees) knee.rotation.x = 0.1;
      }
    } else if (s.state === 'PLAY') {
      // 前爪交替拍打 + 身体起伏
      const beat = Math.sin(this.time * 14);
      this.legs[0].rotation.x = -0.6 - Math.max(0, beat) * 0.95;
      this.legs[1].rotation.x = -0.6 - Math.max(0, -beat) * 0.95;
      this.legs[2].rotation.x = 0.18;
      this.legs[3].rotation.x = 0.18;
      this.knees[0].rotation.x = 0.55 + Math.max(0, beat) * 0.35;
      this.knees[1].rotation.x = 0.55 + Math.max(0, -beat) * 0.35;
      this.knees[2].rotation.x = 0.3;
      this.knees[3].rotation.x = 0.3;
      bodyY += Math.abs(Math.sin(this.time * 9)) * 0.028;
      pitch += Math.sin(this.time * 7) * 0.035;
      roll += Math.sin(this.time * 11) * 0.05;
      headBiasZ = Math.sin(this.time * 5.5) * 0.16;
      headBiasX = 0.12;
    } else if (s.state === 'RETREAT') {
      bodyY -= 0.02;
      headBiasX = -0.05;
    } else if (s.state === 'CHASE') {
      headBiasX = -0.04;
      // 高速奔跑时身体前后起伏
      pitch += Math.sin(this.gait * 2) * 0.03 * move;
    }

    // 跳跃/攀爬腾空：四肢伸展
    if (s.airborne) {
      bodyY += 0.02;
      pitch -= 0.12;
      this.legs[0].rotation.x = -0.9;
      this.legs[1].rotation.x = -0.9;
      this.legs[2].rotation.x = 0.8;
      this.legs[3].rotation.x = 0.8;
      for (const knee of this.knees) knee.rotation.x = 0.35;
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

    // ---------- 耳朵与眨眼 ----------
    const alert = s.state === 'CHASE' || s.state === 'POUNCE';
    this.nextTwitch -= dt;
    if (this.nextTwitch <= 0) {
      this.twitchT = 0.24;
      this.nextTwitch = 2 + Math.random() * 4.5;
    }
    this.twitchT = Math.max(0, this.twitchT - dt);
    const tw = this.twitchT > 0 ? Math.sin((0.24 - this.twitchT) * 42) * 0.18 : 0;
    const back = alert ? 0.32 : 0;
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
    const eyeScale = 1 - Math.sin(blinkU * Math.PI) * 0.92;
    this.eyes[0].scale.y = eyeScale;
    this.eyes[1].scale.y = eyeScale;

    const focusTarget = alert ? 1 : s.state === 'PLAY' ? 0.45 : 0;
    this.focus += (focusTarget - this.focus) * Math.min(1, dt * 4);
    for (const p of this.pupils) p.scale.x = 0.62 + this.focus * 0.7;
    this.irisMat.emissiveIntensity = 0.16 + this.focus * 0.55;

    // ---------- 尾巴 ----------
    const lashing = s.state === 'POUNCE' && s.pouncePhase === 'windup';
    const tailUp = s.state === 'CHASE' ? -1.38 : s.state === 'RETREAT' ? -1.68 : -1.15;
    const swayAmp = lashing ? 0.34 : s.state === 'PLAY' ? 0.42 : alert ? 0.12 : 0.2;
    const speedFreq = lashing ? 13 : s.state === 'PLAY' ? 7.5 : 1.7;
    this.tail[0].rotation.x = tailUp + (s.state === 'PLAY' ? -0.08 : 0);
    this.tail[0].rotation.z = Math.sin(this.time * speedFreq) * swayAmp;
    this.tail[1].rotation.x = 0.38 + Math.sin(this.time * 2.3) * 0.06;
    this.tail[1].rotation.z = Math.sin(this.time * speedFreq - 0.7) * swayAmp * 1.1;
    this.tail[2].rotation.x = 0.45 + Math.sin(this.time * 2.6) * 0.07;
    this.tail[2].rotation.z = Math.sin(this.time * speedFreq - 1.5) * swayAmp * 1.3;
  }
}

/** 生成带毛流与虎斑的程序化贴图 */
function makeFurTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#cf9350';
  g.fillRect(0, 0, size, size);

  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 3 + Math.random() * 7;
    const a = 0.04 + Math.random() * 0.14;
    g.strokeStyle = Math.random() < 0.5 ? `rgba(120, 74, 34, ${a})` : `rgba(246, 216, 172, ${a})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 2, y + len);
    g.stroke();
  }

  // 竖条纹：映射到球面后形成环状虎斑
  for (let i = 0; i < 7; i++) {
    const x = (i + 0.5) * (size / 7) + Math.sin(i * 2.3) * 3;
    g.strokeStyle = 'rgba(116, 68, 30, 0.26)';
    g.lineWidth = 3 + (i % 3);
    g.beginPath();
    g.moveTo(x, -4);
    for (let y = 0; y <= size + 4; y += 8) {
      g.lineTo(x + Math.sin(y * 0.09 + i) * 4, y);
    }
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
