import * as THREE from 'three';
import { clamp } from '../config';
import { canvasToTexture } from '../platform/texture';
import { CAT_PARTS } from '../assets/catMeshData';
import { HEAD_TEX_H, HEAD_TEX_LZ4_B64, HEAD_TEX_W } from '../assets/headTextureData';
import { getModelGeometry } from '../platform/meshData';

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
  private readonly chin: THREE.Group;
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
    const headTex = makeHeadTexture();
    const torsoTex = makeTorsoTexture();
    const limbTex = makeLimbTexture(false);
    const pawTex = makeLimbTexture(true);
    const tailTex = makeTailTexture();
    const fur = new THREE.MeshStandardMaterial({ map: furTex, roughness: 0.93 });
    const headFur = new THREE.MeshStandardMaterial({ map: headTex, roughness: 0.93 });
    const torsoFur = new THREE.MeshStandardMaterial({ map: torsoTex, roughness: 0.93 });
    const limbFur = new THREE.MeshStandardMaterial({ map: limbTex, roughness: 0.93 });
    const pawFur = new THREE.MeshStandardMaterial({ map: pawTex, roughness: 0.93 });
    const tailFur = new THREE.MeshStandardMaterial({ map: tailTex, roughness: 0.93 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xf2ecdf, roughness: 0.95 });
    const pink = new THREE.MeshStandardMaterial({ color: 0xc4806e, roughness: 0.62 });
    const earPink = new THREE.MeshStandardMaterial({ color: 0xd2b2a8, roughness: 0.82, side: THREE.DoubleSide });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.25 });
    const mouthMat = new THREE.MeshStandardMaterial({ color: 0x3a181b, roughness: 0.85 });
    const whisker = new THREE.MeshBasicMaterial({ color: 0xf4eee2, transparent: true, opacity: 0.8 });
    this.irisMat = new THREE.MeshStandardMaterial({
      color: 0xc2b84a,
      emissive: 0xd0c040,
      emissiveIntensity: 0.16,
      roughness: 0.25,
    });

    // ---------- 关节层级（与 Blender 模型导出脚本中的关节一一对应） ----------
    const joints: Record<string, THREE.Object3D> = {
      root: this.root,
      torso: this.torso,
    };

    this.head.position.set(0, 0.475, 0.285);
    this.head.scale.setScalar(0.9);
    this.torso.add(this.head);
    joints.head = this.head;

    const earL = new THREE.Group();
    const earR = new THREE.Group();
    earL.position.set(-0.062, 0.07, -0.012);
    earR.position.set(0.062, 0.07, -0.012);
    earL.rotation.set(0, -0.5, 0.18);
    earR.rotation.set(0, 0.5, -0.18);
    this.head.add(earL, earR);
    this.ears = [earL, earR];
    joints.earL = earL;
    joints.earR = earR;

    // 下巴单独成组，叫声时随嘴部开合下移
    const chin = new THREE.Group();
    chin.position.set(0, -0.052, 0.09);
    this.head.add(chin);
    this.chin = chin;
    this.chinY = chin.position.y;
    joints.chin = chin;

    // ---------- 腿 ----------
    const legPos: [number, number, number][] = [
      [-0.06, 0.24, 0.17],
      [0.06, 0.24, 0.17],
      [-0.075, 0.25, -0.2],
      [0.075, 0.25, -0.2],
    ];
    const frontUpper = 0.11;
    const hindThigh = 0.09;
    const hindShank = 0.09;
    this.legs = legPos.map(([x, y, z], i) => {
      const hip = new THREE.Group();
      hip.position.set(x, y, z);
      this.root.add(hip);
      joints[`leg${i}`] = hip;
      const knee = new THREE.Group();
      knee.position.set(0, i < 2 ? -frontUpper : -hindThigh, 0);
      hip.add(knee);
      this.knees.push(knee);
      joints[`knee${i}`] = knee;
      if (i >= 2) {
        const hock = new THREE.Group();
        hock.position.set(0, -hindShank, 0);
        knee.add(hock);
        this.hocks.push(hock);
        joints[`hock${i}`] = hock;
      }
      return hip;
    }) as [THREE.Group, THREE.Group, THREE.Group, THREE.Group];

    // ---------- 尾巴（多节链，逐节变细） ----------
    const segCount = 8;
    let parent: THREE.Object3D = this.torso;
    for (let i = 0; i < segCount; i++) {
      const pivot = new THREE.Group();
      if (i === 0) pivot.position.set(0, 0.39, -0.335);
      else pivot.position.y = 0.06 - ((i - 1) / (segCount - 1)) * 0.012;
      parent.add(pivot);
      this.tail.push(pivot);
      joints[`tail${i}`] = pivot;
      parent = pivot;
    }

    // ---------- Blender 精修网格（按关节与材质挂载） ----------
    const materials: Record<string, THREE.Material> = {
      fur,
      head: headFur,
      torso: torsoFur,
      limb: limbFur,
      limbPaw: pawFur,
      tail: tailFur,
      cream,
      pink,
      earPink,
      dark,
      mouth: mouthMat,
      whisker,
    };
    for (const part of CAT_PARTS) {
      const target = joints[part.joint];
      const material = materials[part.material];
      if (!target || !material) continue;
      const mesh = new THREE.Mesh(getModelGeometry(part), material);
      mesh.castShadow = true;
      target.add(mesh);
    }

    // ---------- 眼睛（深色眼线 + 琥珀色虹膜 + 竖瞳 + 高光） ----------
    const eyeL = new THREE.Group();
    const eyeR = new THREE.Group();
    eyeL.position.set(-0.039, 0.031, 0.077);
    eyeR.position.set(0.039, 0.031, 0.077);
    eyeL.rotation.set(0, -0.2, -0.12);
    eyeR.rotation.set(0, 0.2, 0.12);
    const pupilGeo = new THREE.SphereGeometry(0.0118, 10, 8);
    pupilGeo.scale(0.42, 0.95, 0.3);
    const pupilL = new THREE.Mesh(pupilGeo, dark);
    const pupilR = new THREE.Mesh(pupilGeo, dark);
    for (const [eye, pupil] of [
      [eyeL, pupilL],
      [eyeR, pupilR],
    ] as const) {
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.019, 16, 12), dark);
      lid.scale.set(1.06, 0.88, 0.42);
      eye.add(lid);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0158, 16, 12), this.irisMat);
      iris.scale.set(1.04, 0.84, 0.42);
      iris.position.z = 0.0024;
      eye.add(iris);
      pupil.position.z = 0.005;
      eye.add(pupil);
      const shine = new THREE.Mesh(
        new THREE.SphereGeometry(0.0032, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      shine.position.set(0.005, 0.006, 0.0085);
      eye.add(shine);
      this.head.add(eye);
    }
    this.eyes = [eyeL, eyeR];
    this.pupils = [pupilL, pupilR];

    // 嘴部：用缩放的开合模拟，避免下颌与吻部穿插
    this.mouth = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 8), mouthMat);
    this.mouth.position.set(0, -0.048, 0.108);
    this.mouth.scale.set(1.15, 0.12, 0.5);
    this.head.add(this.mouth);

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
          side * 0.030,
          -0.036 - i * 0.005,
          0.106 - i * 0.002,
          0.115 + (i === 1 || i === 2 ? 0.02 : 0),
          -0.1 + i * 0.1,
          0.12 + i * 0.08,
        );
      }
      addWhisker(side * 0.036, 0.05, 0.08, 0.05, -1.15, -0.3);
      addWhisker(side * 0.042, 0.05, 0.076, 0.045, -1.0, 0.05);
    }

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
    this.mouth.scale.set(1.2 + open * 0.15, 0.12 + open * 0.4, 0.5);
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

/** 确定性伪随机：所有猫实例生成一致的毛色贴图 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 在贴图上叠加短细的杂色毛流（棕虎斑的刺纹底色） */
function paintTicking(
  g: CanvasRenderingContext2D,
  size: number,
  rng: () => number,
  count: number,
  length: number,
  flowX: number,
  flowY: number,
) {
  const colors: [number, number, number][] = [
    [58, 48, 36],
    [160, 144, 120],
    [104, 96, 82],
    [222, 212, 192],
  ];
  g.lineWidth = 1;
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = length * (0.55 + rng() * 0.9);
    const a = 0.07 + rng() * 0.15;
    const c = colors[(rng() * colors.length) | 0];
    const jx = (rng() - 0.5) * 0.5;
    const jy = (rng() - 0.5) * 0.5;
    g.strokeStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a.toFixed(3)})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (flowX + jx) * len, y + (flowY + jy) * len);
    g.stroke();
  }
}

/** 竖向条纹（沿画布 y 延伸，横向软边渐变）：躯干/额头的虎斑 */
function paintVerticalStripe(
  g: CanvasRenderingContext2D,
  xcAt: (y: number) => number,
  wAt: (y: number) => number,
  y0: number,
  y1: number,
  rgb: [number, number, number],
  alpha: number,
) {
  const c = `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`;
  const ya = Math.min(y0, y1);
  const yb = Math.max(y0, y1);
  for (let y = Math.floor(ya); y <= yb; y++) {
    const w = wAt(y);
    if (w <= 0.25) continue;
    const xc = xcAt(y);
    const grad = g.createLinearGradient(xc - w, 0, xc + w, 0);
    grad.addColorStop(0, `rgba(${c}, 0)`);
    grad.addColorStop(0.28, `rgba(${c}, ${(alpha * 0.55).toFixed(3)})`);
    grad.addColorStop(0.5, `rgba(${c}, ${alpha.toFixed(3)})`);
    grad.addColorStop(0.72, `rgba(${c}, ${(alpha * 0.55).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${c}, 0)`);
    g.fillStyle = grad;
    g.fillRect(xc - w, y, w * 2, 1.25);
  }
}

/** 横向条纹（沿画布 x 延伸，纵向软边渐变）：腿部环纹/尾环/脸颊纹 */
function paintHorizontalStripe(
  g: CanvasRenderingContext2D,
  ycAt: (x: number) => number,
  wAt: (x: number) => number,
  x0: number,
  x1: number,
  rgb: [number, number, number],
  alpha: number,
) {
  const c = `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`;
  const xa = Math.min(x0, x1);
  const xb = Math.max(x0, x1);
  for (let x = Math.floor(xa); x <= xb; x++) {
    const w = wAt(x);
    if (w <= 0.25) continue;
    const yc = ycAt(x);
    const grad = g.createLinearGradient(0, yc - w, 0, yc + w);
    grad.addColorStop(0, `rgba(${c}, 0)`);
    grad.addColorStop(0.28, `rgba(${c}, ${(alpha * 0.55).toFixed(3)})`);
    grad.addColorStop(0.5, `rgba(${c}, ${alpha.toFixed(3)})`);
    grad.addColorStop(0.72, `rgba(${c}, ${(alpha * 0.55).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${c}, 0)`);
    g.fillStyle = grad;
    g.fillRect(x, yc - w, 1.25, w * 2);
  }
}

/**
 * 从头部贴图提取的毛色底色：画布顶（头顶/脊背侧）→ 画布底（下颌/腹部侧）
 * 额头底色 #928778，其余身体部位底色统一取自该色阶
 */
const FUR_BASE_RAMP: [number, string][] = [
  [0, '#857b6d'],
  [0.25, '#9d9282'],
  [0.5, '#b5a38c'],
  [0.75, '#cbbeab'],
  [1, '#dad1c0'],
];

/** 腿与爪用的环纹贴图：统一底色 + 粗重深色环带，毛流顺着肢体方向；withSock 时爪端为奶白“袜子” */
function makeLimbTexture(withSock: boolean): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const rng = mulberry32(withSock ? 0x9b2d : 0x4c77);

  const base = g.createLinearGradient(0, 0, 0, size);
  base.addColorStop(0, '#928778');
  base.addColorStop(0.45, '#ada08a');
  base.addColorStop(1, '#c5b7a3');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  // 毛流：沿肢体方向
  paintTicking(g, size, rng, 2200, 9, 0.1, 1);

  // 虎斑环纹：横跨肢体的粗重深色带，带轻微起伏，局部收细但不产生生硬断口
  const bands = 4;
  for (let i = 0; i < bands; i++) {
    const y0 = (i + 0.5) * (size / bands) + (rng() - 0.5) * 7;
    const w0 = 11.0 + (i % 2) * 3.0;
    const thinX = (0.1 + rng() * 0.6) * size;
    const thinW = 26 + rng() * 20;
    paintHorizontalStripe(
      g,
      (x) => y0 + Math.sin(x * 0.055 + i * 1.7) * 4.0,
      (x) => {
        const dx = Math.abs(x - thinX);
        const thin = dx < thinW ? 0.6 + 0.4 * (dx / thinW) : 1;
        return w0 * thin * (0.85 + 0.15 * Math.sin(x * 0.045 + i));
      },
      0,
      size,
      [30, 23, 16],
      0.88,
    );
  }

  if (withSock) {
    // v = 0 对应画布底部（爪端），爪部为奶白色“袜子”
    const sock = g.createLinearGradient(0, size, 0, size * 0.66);
    sock.addColorStop(0, 'rgba(240, 233, 217, 0.96)');
    sock.addColorStop(0.55, 'rgba(238, 229, 211, 0.85)');
    sock.addColorStop(1, 'rgba(232, 222, 202, 0)');
    g.fillStyle = sock;
    g.fillRect(0, size * 0.64, size, size * 0.36);
  }

  const tex = canvasToTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** 尾巴贴图：沿整条尾巴连续的环纹，尾尖加深（v=0 尾根，v=1 尾尖） */
function makeTailTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const rng = mulberry32(0x7a17);

  const base = g.createLinearGradient(0, 0, 0, size);
  base.addColorStop(0, '#8a7f70');
  base.addColorStop(0.35, '#9d9282');
  base.addColorStop(0.7, '#a89b86');
  base.addColorStop(1, '#b5a38c');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  paintTicking(g, size, rng, 2400, 9, 0.08, 1);

  const rings = 9;
  for (let i = 0; i < rings; i++) {
    const v = 0.07 + (i / (rings - 1)) * 0.85;
    const y0 = (1 - v) * size;
    const w0 = 7.4 + (i % 2) * 1.6;
    paintHorizontalStripe(
      g,
      (x) => y0 + Math.sin(x * 0.05 + i * 1.3) * 2.6,
      (x) => w0 * (0.85 + 0.15 * Math.sin(x * 0.04 + i * 0.9)),
      0,
      size,
      [30, 23, 16],
      0.84,
    );
  }

  const tip = g.createLinearGradient(0, 0, 0, size * 0.16);
  tip.addColorStop(0, 'rgba(28, 22, 16, 0.98)');
  tip.addColorStop(0.5, 'rgba(28, 22, 16, 0.92)');
  tip.addColorStop(1, 'rgba(28, 22, 16, 0)');
  g.fillStyle = tip;
  g.fillRect(0, 0, size, size * 0.16);

  const tex = canvasToTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** 耳朵贴图：棕灰虎斑毛色，耳尖略深 */
function makeFurTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const rng = mulberry32(0x3e41);

  // 底色：与头部贴图提取的底色色阶一致
  const base = g.createLinearGradient(0, 0, 0, size);
  for (const [t, color] of FUR_BASE_RAMP) base.addColorStop(t, color);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  // 耳朵外侧：UV 固定在 u=0.5，只需纵向毛色，耳尖略深
  paintTicking(g, size, rng, 2000, 9, 0.12, 1);
  const tip = g.createLinearGradient(0, 0, 0, size * 0.45);
  tip.addColorStop(0, 'rgba(48, 38, 28, 0.62)');
  tip.addColorStop(1, 'rgba(48, 38, 28, 0)');
  g.fillStyle = tip;
  g.fillRect(0, 0, size, size * 0.45);

  const tex = canvasToTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** 解 base64 为字节数组（不依赖 atob） */
function decodeBase64(b64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Int16Array(128).fill(-1);
  for (let i = 0; i < chars.length; i++) lookup[chars.charCodeAt(i)] = i;
  const out = new Uint8Array(Math.floor((b64.length * 3) / 4));
  let op = 0;
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < b64.length; i++) {
    const code = b64.charCodeAt(i);
    const v = code < 128 ? lookup[code] : -1;
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[op++] = (buf >> bits) & 0xff;
    }
  }
  return out.subarray(0, op);
}

/** 解 LZ4 块（[token][literalLen][literals][offset u16][matchLen] 序列） */
function lz4Decode(src: Uint8Array, outLen: number): Uint8Array {
  const dst = new Uint8Array(outLen);
  let ip = 0;
  let op = 0;
  while (ip < src.length) {
    const token = src[ip++];
    let litLen = token >> 4;
    if (litLen === 15) {
      let b = 0;
      do {
        b = src[ip++];
        litLen += b;
      } while (b === 255);
    }
    for (let k = 0; k < litLen; k++) dst[op++] = src[ip++];
    if (ip >= src.length) break;
    const offset = src[ip] | (src[ip + 1] << 8);
    ip += 2;
    let matchLen = (token & 15) + 4;
    if ((token & 15) === 15) {
      let b = 0;
      do {
        b = src[ip++];
        matchLen += b;
      } while (b === 255);
    }
    for (let k = 0; k < matchLen; k++) {
      dst[op] = dst[op - offset];
      op++;
    }
  }
  return dst;
}

/** 头部面部纹理：直接使用提供的头部图片（256×256），解码为 DataTexture，行序翻转与 canvasToTexture 保持一致 */
function makeHeadTexture(): THREE.Texture {
  const w = HEAD_TEX_W;
  const h = HEAD_TEX_H;
  const rgb = lz4Decode(decodeBase64(HEAD_TEX_LZ4_B64), w * h * 3);
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcRow = y * w * 3;
    const dstRow = (h - 1 - y) * w * 4;
    for (let x = 0; x < w; x++) {
      const s = srcRow + x * 3;
      const d = dstRow + x * 4;
      rgba[d] = rgb[s];
      rgba[d + 1] = rgb[s + 1];
      rgba[d + 2] = rgb[s + 2];
      rgba[d + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** 躯干贴图：画布上下两端对应腹部（奶白灰），中间对应脊背（深灰褐），粗重经典虎斑自脊背连续延伸至腹部并分叉 */
function makeTorsoTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const rng = mulberry32(0x7a11b1);
  const mid = size / 2;

  // 底色：腹部（画布上下两端）取底色色阶最浅端，脊背（中线）取额头底色 #928778
  const base = g.createLinearGradient(0, 0, 0, size);
  const torsoBase: [number, string][] = [
    [0, '#dad1c0'],
    [0.08, '#cbbfab'],
    [0.18, '#bfb09a'],
    [0.3, '#ada08a'],
    [0.42, '#9d9182'],
    [0.5, '#928778'],
    [0.58, '#9d9182'],
    [0.7, '#ada08a'],
    [0.82, '#bfb09a'],
    [0.92, '#cbbfab'],
    [1, '#dad1c0'],
  ];
  for (const [t, color] of torsoBase) base.addColorStop(t, color);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  // 肩部暖棕晕染
  for (const dir of [-1, 1]) {
    const warm = g.createRadialGradient(
      size * 0.8,
      mid + dir * size * 0.13,
      2,
      size * 0.8,
      mid + dir * size * 0.13,
      size * 0.24,
    );
    warm.addColorStop(0, 'rgba(180, 142, 98, 0.22)');
    warm.addColorStop(1, 'rgba(180, 142, 98, 0)');
    g.fillStyle = warm;
    g.fillRect(0, 0, size, size);
  }

  // 经典虎斑：自脊背连续延伸至腹部的粗重深色波浪带，带分叉，向腹部渐细但不中断
  const stripes = 9;
  const stripeColor: [number, number, number] = [28, 21, 15];
  for (let i = 0; i < stripes; i++) {
    const x0 = (0.045 + (i / (stripes - 1)) * 0.8 + (rng() - 0.5) * 0.022) * size;
    const w0 = 10.8 + rng() * 4.2;
    const wobAmp = 3.2 + rng() * 2.8;
    const wobPh = rng() * Math.PI * 2;
    const curve = (rng() - 0.5) * 20;
    const reach = 0.9 + rng() * 0.06;
    const branchSide = rng() < 0.5 ? -1 : 1;
    const branchOffset = (0.05 + rng() * 0.035) * size * branchSide;
    const branchOn = rng() < 0.72;
    const branchStart = 0.16 + rng() * 0.1;
    const branchEnd = 0.68 + rng() * 0.12;
    for (const dir of [-1, 1]) {
      const y0 = mid + dir * size * 0.015;
      const y1 = mid + dir * size * reach;
      const kAt = (y: number) => Math.abs(y - mid) / mid;
      paintVerticalStripe(
        g,
        (y) => {
          const k = kAt(y);
          const s = (dir * (y - mid)) / size;
          return (
            x0 +
            Math.sin(k * 4.4 + wobPh) * wobAmp * (0.25 + k) +
            curve * Math.pow(k, 1.5) * dir +
            Math.sin(s * 8 + wobPh) * 1.8
          );
        },
        (y) => {
          const k = kAt(y);
          const fade = Math.max(0, 1 - Math.pow(k / reach, 3.0));
          return w0 * (0.78 + 0.22 * fade) * fade;
        },
        y0,
        y1,
        stripeColor,
        0.9,
      );
      if (branchOn) {
        // 分叉出的副带：与主带平行错开，形成经典虎斑的层叠纹理
        paintVerticalStripe(
          g,
          (y) => {
            const k = kAt(y);
            const s = (dir * (y - mid)) / size;
            const u = Math.min(1, Math.max(0, (k - branchStart) / (branchEnd - branchStart)));
            return (
              x0 +
              branchOffset * Math.sin(Math.min(1, u * 1.25) * Math.PI * 0.5) +
              Math.sin(k * 4.4 + wobPh) * wobAmp * (0.25 + k) +
              curve * Math.pow(k, 1.5) * dir +
              Math.sin(s * 8 + wobPh) * 1.8
            );
          },
          (y) => {
            const k = kAt(y);
            const u = (k - branchStart) / (branchEnd - branchStart);
            if (u <= 0 || u >= 1) return 0;
            return w0 * 0.66 * Math.sin(u * Math.PI);
          },
          mid + dir * size * branchStart,
          mid + dir * size * branchEnd,
          stripeColor,
          0.78,
        );
      }
    }
  }

  // 脊背深色中线
  const dorsal = g.createLinearGradient(0, mid - size * 0.07, 0, mid + size * 0.07);
  dorsal.addColorStop(0, 'rgba(30, 23, 16, 0)');
  dorsal.addColorStop(0.5, 'rgba(30, 23, 16, 0.78)');
  dorsal.addColorStop(1, 'rgba(30, 23, 16, 0)');
  g.fillStyle = dorsal;
  g.fillRect(0, mid - size * 0.07, size, size * 0.14);

  // 腹部浅米渐变（画布上下两端）
  const bellyTop = g.createLinearGradient(0, 0, 0, size * 0.24);
  bellyTop.addColorStop(0, 'rgba(230, 222, 206, 0.4)');
  bellyTop.addColorStop(0.45, 'rgba(228, 219, 202, 0.28)');
  bellyTop.addColorStop(1, 'rgba(228, 219, 202, 0)');
  g.fillStyle = bellyTop;
  g.fillRect(0, 0, size, size * 0.24);
  const bellyBottom = g.createLinearGradient(0, size, 0, size * 0.76);
  bellyBottom.addColorStop(0, 'rgba(230, 222, 206, 0.4)');
  bellyBottom.addColorStop(0.45, 'rgba(228, 219, 202, 0.28)');
  bellyBottom.addColorStop(1, 'rgba(228, 219, 202, 0)');
  g.fillStyle = bellyBottom;
  g.fillRect(0, size * 0.76, size, size * 0.24);

  // 胸/颈前奶白围脖
  for (const dir of [-1, 1]) {
    const bib = g.createRadialGradient(
      size * 0.88,
      mid + dir * size * 0.32,
      2,
      size * 0.88,
      mid + dir * size * 0.32,
      size * 0.27,
    );
    bib.addColorStop(0, 'rgba(240, 233, 218, 0.9)');
    bib.addColorStop(0.55, 'rgba(240, 233, 218, 0.62)');
    bib.addColorStop(1, 'rgba(240, 233, 218, 0)');
    g.fillStyle = bib;
    g.fillRect(0, 0, size, size);
  }

  // 毛流刺纹：顺着身体方向，自脊背向腹部倾斜
  const flow = mulberry32(0x1c3d);
  const colors: [number, number, number][] = [
    [58, 48, 36],
    [168, 148, 118],
    [120, 110, 94],
    [222, 210, 188],
  ];
  g.lineWidth = 1;
  for (let i = 0; i < 5200; i++) {
    const x = flow() * size;
    const y = flow() * size;
    const len = 5 + flow() * 8;
    const a = 0.07 + flow() * 0.17;
    const c = colors[(flow() * colors.length) | 0];
    const dir = y < mid ? -1 : 1;
    g.strokeStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a.toFixed(3)})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + len * (0.75 + (flow() - 0.5) * 0.5), y + dir * len * 0.42);
    g.stroke();
  }

  const tex = canvasToTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
