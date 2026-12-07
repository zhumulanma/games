import * as THREE from 'three';
import { ROOM, ROUND } from '../config';
import type { LidRuntime, TableRuntime, WinchRuntime } from '../types';
import { clamp, damp, ringPosition } from '../utils';
import { makeTextSprite } from './labels';

interface LidVisual {
  lid: THREE.Mesh;
  lidMat: THREE.MeshStandardMaterial;
  status: THREE.Mesh;
  statusMat: THREE.MeshBasicMaterial;
  glint: THREE.PointLight;
}

interface TableVisual {
  group: THREE.Group;
  top: THREE.Group;
  foods: THREE.Mesh[];
  ruin: THREE.Mesh;
  light: THREE.MeshBasicMaterial;
}

interface WinchVisual {
  group: THREE.Group;
  drum: THREE.Group;
  glow: THREE.MeshBasicMaterial;
  crank: THREE.Group;
}

export interface Obstacle {
  x: number;
  z: number;
  r: number;
  /** 冲撞时小型障碍可被撞开，大型障碍会阻挡 */
  kind: 'small' | 'large';
}

const TAU = Math.PI * 2;

export class DungeonRoom {
  readonly group = new THREE.Group();
  readonly lids: LidRuntime[] = [];
  readonly tables: TableRuntime[] = [];
  readonly winches: WinchRuntime[] = [];
  readonly obstacles: Obstacle[] = [];

  readonly holeAngles: number[] = [];
  readonly tableAngles: number[] = [];
  extractCenter = { x: 0, z: 0 };
  extractAngle = Math.PI / 2;
  gateOpen = false;
  gateProgress = 0;

  private lidVisuals: LidVisual[] = [];
  private tableVisuals: TableVisual[] = [];
  private winchVisuals: WinchVisual[] = [];
  private gateBars: THREE.Mesh[] = [];
  private gateLightMat!: THREE.MeshBasicMaterial;
  private gateZoneMat!: THREE.MeshBasicMaterial;
  private gateZoneRingMat!: THREE.MeshBasicMaterial;
  private waterSurface!: THREE.Mesh;
  private bubbles!: THREE.Points;
  private bubbleVel: number[] = [];
  private chains: THREE.Group[] = [];
  private switchVisuals: THREE.Mesh[] = [];
  private time = 0;

  constructor() {
    this.buildBase();
    this.buildFloor();
    this.buildWater();
    this.buildLids();
    this.buildTables();
    this.buildPillars();
    this.buildCover();
    this.buildWinches();
    this.buildExtraction();
    this.buildDecor();
  }

  // ------------------------------------------------------------------ 基础结构
  private buildBase(): void {
    const metalDark = new THREE.MeshStandardMaterial({ color: 0x1d2329, roughness: 0.82, metalness: 0.45 });
    const metalMid = new THREE.MeshStandardMaterial({ color: 0x333c44, roughness: 0.7, metalness: 0.55 });
    const rustMat = new THREE.MeshStandardMaterial({ color: 0x5d4a36, roughness: 0.9, metalness: 0.35 });

    // 外墙（从内部可见）
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(ROOM.radius, ROOM.radius, ROOM.ceilingY - ROOM.bottomY, 64, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x232b31, roughness: 0.85, metalness: 0.5, side: THREE.BackSide })
    );
    wall.position.y = (ROOM.ceilingY + ROOM.bottomY) / 2;
    this.group.add(wall);

    // 顶部
    const ceiling = new THREE.Mesh(new THREE.CircleGeometry(ROOM.radius, 64), metalDark);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = ROOM.ceilingY;
    this.group.add(ceiling);

    // 池底
    const bottom = new THREE.Mesh(
      new THREE.CircleGeometry(ROOM.radius, 64),
      new THREE.MeshStandardMaterial({ color: 0x2b3a38, roughness: 0.95, metalness: 0.1 })
    );
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = ROOM.bottomY;
    this.group.add(bottom);

    // 墙体环箍与立柱
    for (let i = 0; i < 4; i++) {
      const y = -6 + i * 3.9;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(ROOM.radius - 0.06, 0.16, 8, 72), metalMid);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      this.group.add(ring);
    }
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      const p = ringPosition(ROOM.radius - 0.16, a);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.18, ROOM.ceilingY - ROOM.bottomY, 0.18), metalMid);
      strut.position.set(p.x, (ROOM.ceilingY + ROOM.bottomY) / 2, p.z);
      strut.rotation.y = -a;
      this.group.add(strut);
    }

    // 水下管道
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x4a5a52, roughness: 0.75, metalness: 0.5 });
    for (let i = 0; i < 5; i++) {
      const a = 0.3 + i * 1.25;
      const p = ringPosition(ROOM.radius - 1.6, a);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 4.6, 10), pipeMat);
      pipe.position.set(p.x, -4.5, p.z);
      pipe.rotation.z = Math.PI / 2;
      pipe.rotation.y = -a;
      this.group.add(pipe);
    }

    // 底部锈蚀杂物
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * TAU;
      const p = ringPosition(3 + Math.random() * 7.5, a);
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.4 + Math.random() * 0.7, 0),
        rustMat
      );
      rock.position.set(p.x, ROOM.bottomY + 0.25, p.z);
      rock.rotation.set(Math.random(), Math.random(), Math.random());
      this.group.add(rock);
    }

    // 环境光
    const hemi = new THREE.HemisphereLight(0x9fc9d8, 0x1c2622, 0.85);
    this.group.add(hemi);
    const dir = new THREE.DirectionalLight(0xd8eaff, 2.1);
    dir.position.set(4, 12, 6);
    dir.castShadow = false;
    this.group.add(dir);
    const fill = new THREE.PointLight(0x4f9aab, 42, 24, 2);
    fill.position.set(0, 1.2, 0);
    this.group.add(fill);
    const deepGlow = new THREE.PointLight(0x2b6c7a, 26, 18, 2);
    deepGlow.position.set(0, -4.5, 0);
    this.group.add(deepGlow);

    // 顶部工业吊灯：照亮地板与鼠王
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.PI / 5;
      const p = ringPosition(5.6, a);
      const lampMat = new THREE.MeshStandardMaterial({
        color: 0x2b3338,
        emissive: 0xffd9a0,
        emissiveIntensity: 1.4,
        roughness: 0.4,
        metalness: 0.6,
      });
      const lamp = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.5, 12, 1, true), lampMat);
      lamp.position.set(p.x, ROOM.ceilingY - 0.55, p.z);
      this.group.add(lamp);
      const light = new THREE.PointLight(0xffd7a0, 260, 20, 2);
      light.position.set(p.x, ROOM.ceilingY - 0.9, p.z);
      this.group.add(light);
      const cable = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 1.2, 5),
        new THREE.MeshStandardMaterial({ color: 0x171c20, roughness: 0.9, metalness: 0.6 })
      );
      cable.position.set(p.x, ROOM.ceilingY - 0.35, p.z);
      this.group.add(cable);
    }

    // 吊链剪影
    const chainMat = new THREE.MeshStandardMaterial({ color: 0x171c20, roughness: 0.9, metalness: 0.6 });
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * TAU;
      const r = 5 + Math.random() * 6;
      const p = ringPosition(r, a);
      const g = new THREE.Group();
      const len = 1.2 + Math.random() * 2.6;
      for (let j = 0; j < Math.floor(len * 3); j++) {
        const link = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 5, 9), chainMat);
        link.position.y = -j * 0.22;
        link.rotation.y = j % 2 === 0 ? 0 : Math.PI / 2;
        g.add(link);
      }
      g.position.set(p.x, ROOM.ceilingY - 0.2, p.z);
      this.chains.push(g);
      this.group.add(g);
    }
  }

  // ------------------------------------------------------------------ 金属地板
  private buildFloor(): void {
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x4b565e, roughness: 0.58, metalness: 0.45 });
    const shape = new THREE.Shape();
    shape.absarc(0, 0, ROOM.floorRadius, 0, TAU, false);

    for (let i = 0; i < ROOM.holeCount; i++) {
      const a = (i / ROOM.holeCount) * TAU;
      this.holeAngles.push(a);
      const p = ringPosition(ROOM.holeRing, a);
      const hole = new THREE.Path();
      // 形状坐标 y 映射为世界 -z
      hole.absarc(p.x, -p.z, ROOM.holeRadius, 0, TAU, true);
      shape.holes.push(hole);
    }

    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false, curveSegments: 48 });
    geo.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(geo, floorMat);
    floor.position.y = -0.3;
    this.group.add(floor);

    // 地板纹路：环形分割线
    for (let i = 1; i <= 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(ROOM.holeRing - 2.2 + i * 2.2, 0.028, 4, 96),
        new THREE.MeshBasicMaterial({ color: 0x5d707c })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.012;
      this.group.add(ring);
    }

    // 中央积水与警告条
    const center = new THREE.Mesh(
      new THREE.CircleGeometry(1.5, 32),
      new THREE.MeshStandardMaterial({ color: 0x1c2a2e, roughness: 0.35, metalness: 0.6 })
    );
    center.rotation.x = -Math.PI / 2;
    center.position.y = 0.015;
    this.group.add(center);
  }

  private buildWater(): void {
    const surfaceGeo = new THREE.CircleGeometry(ROOM.radius - 0.08, 96);
    const surfaceMat = new THREE.MeshStandardMaterial({
      color: 0x2f8496,
      transparent: true,
      opacity: 0.5,
      roughness: 0.2,
      metalness: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.waterSurface = new THREE.Mesh(surfaceGeo, surfaceMat);
    this.waterSurface.rotation.x = -Math.PI / 2;
    this.waterSurface.position.y = ROOM.waterY;
    this.group.add(this.waterSurface);

    const volume = new THREE.Mesh(
      new THREE.CylinderGeometry(ROOM.radius - 0.1, ROOM.radius - 0.1, ROOM.waterY - ROOM.bottomY, 48, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x1b5c6e,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    volume.position.y = (ROOM.waterY + ROOM.bottomY) / 2;
    this.group.add(volume);

    // 水下悬浮微粒
    const count = 520;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const r = Math.sqrt(Math.random()) * (ROOM.radius - 1.2);
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = ROOM.bottomY + Math.random() * (ROOM.waterY - ROOM.bottomY);
      positions[i * 3 + 2] = Math.sin(a) * r;
      this.bubbleVel.push(0.12 + Math.random() * 0.4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x9fe3ff,
      size: 0.07,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.bubbles = new THREE.Points(geo, mat);
    this.group.add(this.bubbles);

    // 水面光斑
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.6;
      const p = ringPosition(5.4, a);
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(0.9, 7.4, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x8fe6ff, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false })
      );
      beam.position.set(p.x, -3.6, p.z);
      this.group.add(beam);
    }
  }

  // ------------------------------------------------------------------ 洞盖与开关
  private buildLids(): void {
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x6d7f88, roughness: 0.5, metalness: 0.7 });
    const lidMat = new THREE.MeshStandardMaterial({ color: 0x56646c, roughness: 0.55, metalness: 0.6 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x2c353b, roughness: 0.7, metalness: 0.6 });

    for (let i = 0; i < ROOM.holeCount; i++) {
      const angle = this.holeAngles[i];
      const center = ringPosition(ROOM.holeRing, angle);
      const tangent = { x: -Math.sin(angle), z: Math.cos(angle) };

      const rim = new THREE.Mesh(new THREE.TorusGeometry(ROOM.holeRadius + 0.06, 0.1, 8, 40), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(center.x, 0.02, center.z);
      this.group.add(rim);

      const lid = new THREE.Mesh(new THREE.CylinderGeometry(ROOM.holeRadius + 0.02, ROOM.holeRadius + 0.02, 0.12, 40), lidMat);
      lid.position.set(center.x, 0.08, center.z);
      this.group.add(lid);

      const statusMat = new THREE.MeshBasicMaterial({ color: 0xff4a3d });
      const status = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), statusMat);
      status.position.set(
        center.x - Math.cos(angle) * (ROOM.holeRadius + 0.28),
        0.14,
        center.z - Math.sin(angle) * (ROOM.holeRadius + 0.28)
      );
      this.group.add(status);

      const glint = new THREE.PointLight(0xff5a44, 2.2, 3.4, 2);
      glint.position.set(status.position.x, 0.3, status.position.z);
      this.group.add(glint);

      const numberLabel = makeTextSprite(`${(i + 1).toString().padStart(2, '0')}`, {
        color: '#cfe6ef',
        fontSize: 38,
        scale: 0.008,
        bold: true,
      });
      const lp = ringPosition(ROOM.holeRing + 1.65, angle);
      numberLabel.position.set(lp.x, 0.32, lp.z);
      this.group.add(numberLabel);

      // 水下支撑柱 + 开关
      const switchPos = ringPosition(ROOM.holeRing - 1.9, angle);
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 6.6, 12), railMat);
      column.position.set(switchPos.x, -3.45, switchPos.z);
      this.group.add(column);

      const panel = new THREE.Group();
      panel.position.set(switchPos.x, ROOM.switchY, switchPos.z);
      panel.rotation.y = -angle + Math.PI / 2;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.78, 0.18),
        new THREE.MeshStandardMaterial({ color: 0x4b585e, roughness: 0.5, metalness: 0.65 })
      );
      panel.add(box);
      const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 8), rimMat);
      lever.rotation.z = Math.PI / 2.6;
      lever.position.set(0, 0.02, 0.14);
      panel.add(lever);
      const handle = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshStandardMaterial({ color: 0xc9563a, roughness: 0.5 }));
      handle.position.set(0.2, 0.16, 0.16);
      panel.add(handle);
      const switchLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff4a3d })
      );
      switchLight.position.set(0, 0.44, 0.1);
      panel.add(switchLight);
      const switchLabel = makeTextSprite('E', { color: '#ffe1a6', fontSize: 34, scale: 0.007 });
      switchLabel.position.set(0, -0.5, 0.2);
      panel.add(switchLabel);
      this.group.add(panel);

      const lidRuntime: LidRuntime = {
        index: i,
        center,
        open: false,
        openProgress: 0,
        switching: 0,
        switchingTarget: false,
      };
      this.lids.push(lidRuntime);
      this.lidVisuals.push({
        lid,
        lidMat,
        status,
        statusMat,
        glint,
      });
      // 记录切向滑动方向（用于视觉）
      lid.userData.slide = tangent;
      panel.userData.switchLight = switchLight;
      panel.userData.switchIndex = i;
      this.switchVisuals.push(switchLight);
    }
  }

  // ------------------------------------------------------------------ 食物桌
  private buildTables(): void {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4a31, roughness: 0.85, metalness: 0.05 });
    const woodDark = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.9 });
    const breadMat = new THREE.MeshStandardMaterial({ color: 0xc99a54, roughness: 0.8 });
    const meatMat = new THREE.MeshStandardMaterial({ color: 0x8c3f34, roughness: 0.7 });

    for (let i = 0; i < ROOM.tableCount; i++) {
      const angle = (i / ROOM.tableCount) * TAU + Math.PI / 12;
      this.tableAngles.push(angle);
      const center = ringPosition(ROOM.tableRing, angle);
      const group = new THREE.Group();
      group.position.set(center.x, 0, center.z);
      group.rotation.y = -angle;

      const legGeo = new THREE.BoxGeometry(0.18, 1.0, 0.18);
      [
        [-0.72, -0.4],
        [0.72, -0.4],
        [-0.72, 0.4],
        [0.72, 0.4],
      ].forEach(([x, z]) => {
        const leg = new THREE.Mesh(legGeo, woodDark);
        leg.position.set(x, 0.5, z);
        group.add(leg);
      });

      const top = new THREE.Group();
      top.position.y = 1.0;
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 1.24), woodMat);
      top.add(board);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 1.34), woodDark);
      rim.position.y = -0.09;
      top.add(rim);

      const foods: THREE.Mesh[] = [];
      for (let f = 0; f < ROUND.foodPerTable; f++) {
        const isMeat = f % 2 === 1;
        const food = new THREE.Mesh(
          isMeat ? new THREE.BoxGeometry(0.34, 0.16, 0.24) : new THREE.SphereGeometry(0.19, 10, 8),
          isMeat ? meatMat : breadMat
        );
        food.position.set(-0.55 + f * 0.55, 0.18, (f % 2 === 0 ? 1 : -1) * 0.16);
        food.scale.set(1, isMeat ? 1 : 0.72, 1);
        top.add(food);
        foods.push(food);
      }
      group.add(top);

      const lightMat = new THREE.MeshBasicMaterial({ color: 0xffd08a });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), lightMat);
      lamp.position.set(0, 1.18, 0);
      group.add(lamp);
      const lampLight = new THREE.PointLight(0xffc26b, 4.5, 5.5, 2);
      lampLight.position.set(0, 1.35, 0);
      group.add(lampLight);

      const ruin = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 1.24), woodDark);
      ruin.position.set(0.2, 0.35, 0.1);
      ruin.rotation.set(0.28, 0.3, 0.5);
      ruin.visible = false;
      group.add(ruin);

      this.group.add(group);
      this.tableVisuals.push({ group, top, foods, ruin, light: lightMat });
      this.tables.push({
        index: i,
        center,
        food: ROUND.foodPerTable,
        durability: ROUND.tableDurability,
        destroyed: false,
        recoverTimer: 0,
        eatCooldown: 0,
      });
      this.obstacles.push({ x: center.x, z: center.z, r: 0.95, kind: 'small' });
    }
  }

  // ------------------------------------------------------------------ 柱子与掩体
  private buildPillars(): void {
    const mat = new THREE.MeshStandardMaterial({ color: 0x39434a, roughness: 0.7, metalness: 0.5 });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x2b343a, roughness: 0.85, metalness: 0.4 });
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i / 4) * TAU;
      const p = ringPosition(4.35, a);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, ROOM.ceilingY, 14), mat);
      pillar.position.set(p.x, ROOM.ceilingY / 2, p.z);
      this.group.add(pillar);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.0, 0.35, 14), baseMat);
      base.position.set(p.x, 0.17, p.z);
      this.group.add(base);
      this.obstacles.push({ x: p.x, z: p.z, r: 0.95, kind: 'large' });
    }
  }

  private buildCover(): void {
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x5a4630, roughness: 0.9, metalness: 0.08 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x424c52, roughness: 0.72, metalness: 0.55 });
    // 掩体整体内移，给鼠王和玩家留出靠墙通道
    const coverData: { a: number; r: number; w: number; h: number; d: number }[] = [
      { a: Math.PI * 0.28, r: 8.3, w: 2.4, h: 1.5, d: 0.5 },
      { a: Math.PI * 0.72, r: 8.15, w: 0.5, h: 1.8, d: 2.6 },
      { a: Math.PI * 1.25, r: 8.25, w: 2.0, h: 1.3, d: 0.55 },
      { a: Math.PI * 1.7, r: 8.0, w: 0.55, h: 1.6, d: 2.2 },
    ];
    coverData.forEach((d) => {
      const p = ringPosition(d.r, d.a);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h, d.d), metalMat);
      wall.position.set(p.x, d.h / 2, p.z);
      wall.rotation.y = -d.a;
      this.group.add(wall);
      this.obstacles.push({ x: p.x, z: p.z, r: Math.max(d.w, d.d) * 0.5, kind: 'large' });
    });

    for (let i = 0; i < 5; i++) {
      const a = 0.5 + i * 1.15;
      const p = ringPosition(5.8, a);
      const size = 0.6 + Math.random() * 0.3;
      const crate = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), crateMat);
      crate.position.set(p.x, size / 2, p.z);
      crate.rotation.y = Math.random();
      this.group.add(crate);
      this.obstacles.push({ x: p.x, z: p.z, r: size * 0.7, kind: 'small' });
    }
  }

  // ------------------------------------------------------------------ 绞盘
  private buildWinches(): void {
    const mat = new THREE.MeshStandardMaterial({ color: 0x4b4033, roughness: 0.7, metalness: 0.55 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0x9c7b42, roughness: 0.45, metalness: 0.75 });
    for (let i = 0; i < ROUND.winchCount; i++) {
      const a = Math.PI * 0.08 + (i / ROUND.winchCount) * TAU;
      const p = ringPosition(ROOM.floorRadius - 2.5, a);
      const group = new THREE.Group();
      group.position.set(p.x, 0, p.z);
      group.rotation.y = -a;

      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.66, 0.4, 12), mat);
      base.position.y = 0.2;
      group.add(base);

      const drum = new THREE.Group();
      drum.position.y = 0.95;
      const drumMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.7, 14), brassMat);
      drumMesh.rotation.z = Math.PI / 2;
      drum.add(drumMesh);
      for (let s = 0; s < 4; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.25, 0.08), mat);
        spoke.rotation.x = (s / 4) * Math.PI;
        drum.add(spoke);
      }
      group.add(drum);

      const crank = new THREE.Group();
      crank.position.set(0, 1.0, 0.5);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.1), mat);
      arm.position.y = 0.25;
      crank.add(arm);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), brassMat);
      knob.position.set(0, 0.55, 0);
      crank.add(knob);
      group.add(crank);

      const glowMat = new THREE.MeshBasicMaterial({ color: 0x3a4a3f, transparent: true, opacity: 0.8 });
      const glow = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 24), glowMat);
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.02;
      group.add(glow);

      this.group.add(group);
      this.winchVisuals.push({ group, drum, glow: glowMat, crank });
      this.winches.push({ index: i, center: p, progress: 0, active: false });
      this.obstacles.push({ x: p.x, z: p.z, r: 0.6, kind: 'large' });
    }
  }

  // ------------------------------------------------------------------ 撤离闸门
  private buildExtraction(): void {
    this.extractCenter = ringPosition(ROOM.extractRing, this.extractAngle);
    const gateGroup = new THREE.Group();
    const gatePos = ringPosition(ROOM.radius - 0.35, this.extractAngle);
    gateGroup.position.set(gatePos.x, 0, gatePos.z);
    // 局部 +z 轴朝向圆心
    gateGroup.rotation.y = -this.extractAngle - Math.PI / 2;
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x4c5a62, roughness: 0.55, metalness: 0.7 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(4.8, 5.2, 0.4), frameMat);
    frame.position.y = 2.6;
    gateGroup.add(frame);

    const inner = new THREE.Mesh(
      new THREE.BoxGeometry(4.0, 4.4, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x0c1416, roughness: 1, metalness: 0 })
    );
    inner.position.set(0, 2.3, 0.06);
    gateGroup.add(inner);

    for (let i = 0; i < 6; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.4, 8), frameMat);
      bar.position.set(-1.6 + i * 0.64, 2.3, 0.28);
      gateGroup.add(bar);
      this.gateBars.push(bar);
    }

    this.gateLightMat = new THREE.MeshBasicMaterial({ color: 0xff4a3d });
    const gateLamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), this.gateLightMat);
    gateLamp.position.set(0, 5.1, 0.32);
    gateGroup.add(gateLamp);

    const sign = makeTextSprite('撤离闸门', { color: '#ffd9a0', fontSize: 36, scale: 0.011 });
    sign.position.set(0, 4.0, 0.35);
    gateGroup.add(sign);

    this.group.add(gateGroup);

    // 撤离区
    this.gateZoneMat = new THREE.MeshBasicMaterial({
      color: 0x2e6f5a,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const zone = new THREE.Mesh(new THREE.CircleGeometry(ROOM.extractRadius, 40), this.gateZoneMat);
    zone.rotation.x = -Math.PI / 2;
    zone.position.set(this.extractCenter.x, 0.02, this.extractCenter.z);
    this.group.add(zone);

    this.gateZoneRingMat = new THREE.MeshBasicMaterial({ color: 0x4fd6a8, transparent: true, opacity: 0.5, depthWrite: false });
    const zoneRing = new THREE.Mesh(new THREE.RingGeometry(ROOM.extractRadius - 0.16, ROOM.extractRadius, 48), this.gateZoneRingMat);
    zoneRing.rotation.x = -Math.PI / 2;
    zoneRing.position.set(this.extractCenter.x, 0.03, this.extractCenter.z);
    this.group.add(zoneRing);
  }

  // ------------------------------------------------------------------ 场景装饰
  private buildDecor(): void {
    // 水下铁笼
    const cageMat = new THREE.MeshStandardMaterial({ color: 0x3c474b, roughness: 0.8, metalness: 0.6 });
    const cage = new THREE.Group();
    const cagePos = ringPosition(8.7, 2.4);
    cage.position.set(cagePos.x, -3.4, cagePos.z);
    for (let i = 0; i < 8; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), cageMat);
      const a = (i / 8) * TAU;
      bar.position.set(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9);
      cage.add(bar);
    }
    const cageTop = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.07, 6, 20), cageMat);
    cageTop.rotation.x = Math.PI / 2;
    cageTop.position.y = 1.2;
    cage.add(cageTop);
    this.group.add(cage);

    // 断墙残骸（水下）
    for (let i = 0; i < 3; i++) {
      const a = 1.1 + i * 2.1;
      const p = ringPosition(6.4, a);
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 1.6, 0.4),
        new THREE.MeshStandardMaterial({ color: 0x39423f, roughness: 0.95, metalness: 0.1 })
      );
      wall.position.set(p.x, -5.2 + i * 0.3, p.z);
      wall.rotation.set(0.15, -a, 0.22);
      this.group.add(wall);
    }

    // 顶部鼠群警示灯
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const p = ringPosition(8.2, a);
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xd9673f })
      );
      lamp.position.set(p.x, ROOM.ceilingY - 0.5, p.z);
      this.group.add(lamp);
    }
  }

  // ------------------------------------------------------------------ 查询
  lidAt(x: number, z: number, margin = 0.1): number {
    for (const lid of this.lids) {
      const dx = x - lid.center.x;
      const dz = z - lid.center.z;
      if (dx * dx + dz * dz <= (ROOM.holeRadius + margin) ** 2) return lid.index;
    }
    return -1;
  }

  nearestLid(x: number, z: number): LidRuntime {
    let best = this.lids[0];
    let bestDist = Infinity;
    for (const lid of this.lids) {
      const d = (x - lid.center.x) ** 2 + (z - lid.center.z) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = lid;
      }
    }
    return best;
  }

  nearestOpenLid(x: number, z: number, maxDist = Infinity): LidRuntime | null {
    let best: LidRuntime | null = null;
    let bestDist = maxDist * maxDist;
    for (const lid of this.lids) {
      if (!lid.open) continue;
      const d = (x - lid.center.x) ** 2 + (z - lid.center.z) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = lid;
      }
    }
    return best;
  }

  switchPosition(index: number): { x: number; y: number; z: number } {
    const angle = this.holeAngles[index];
    const p = ringPosition(ROOM.holeRing - 1.9, angle);
    return { x: p.x, y: ROOM.switchY, z: p.z };
  }

  lidCenter(index: number): { x: number; z: number } {
    return this.lids[index].center;
  }

  /** 是否处于某个开盖洞口的正下方（用于限制水下上浮） */
  isUnderOpenHole(x: number, z: number, inset = 0.35): boolean {
    const limit = ROOM.holeRadius - inset;
    const limitSq = limit * limit;
    for (const lid of this.lids) {
      if (!lid.open) continue;
      const dx = x - lid.center.x;
      const dz = z - lid.center.z;
      if (dx * dx + dz * dz <= limitSq) return true;
    }
    return false;
  }

  /** 水下当前位置允许的最大 y：开盖洞口下方可露头，其余位置压在地板以下 */
  waterCeilingY(x: number, z: number): number {
    return this.isUnderOpenHole(x, z) ? ROOM.surfaceSwimCapY : ROOM.underFloorSwimCapY;
  }

  /** 阻挡检测：返回是否被障碍物阻挡（用于简单滑动碰撞） */
  resolveObstacles(pos: { x: number; z: number }, radius: number, ignoreSmall = false): void {
    for (const o of this.obstacles) {
      if (ignoreSmall && o.kind === 'small') continue;
      const dx = pos.x - o.x;
      const dz = pos.z - o.z;
      const minDist = o.r + radius;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < minDist && d > 0.0001) {
        const push = (minDist - d) / d;
        pos.x += dx * push;
        pos.z += dz * push;
      }
    }
    const distFromCenter = Math.sqrt(pos.x * pos.x + pos.z * pos.z);
    const maxR = ROOM.radius - radius - 0.15;
    if (distFromCenter > maxR) {
      pos.x = (pos.x / distFromCenter) * maxR;
      pos.z = (pos.z / distFromCenter) * maxR;
    }
  }

  /** 线段是否被大型障碍阻挡（用于野蛮冲撞选路） */
  hasLargeObstacleOnSegment(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    radius: number
  ): boolean {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    for (const o of this.obstacles) {
      if (o.kind !== 'large') continue;
      const t = lenSq > 1e-6 ? clamp(((o.x - x1) * dx + (o.z - z1) * dz) / lenSq, 0, 1) : 0;
      const px = x1 + dx * t;
      const pz = z1 + dz * t;
      const rr = o.r + radius;
      if ((o.x - px) ** 2 + (o.z - pz) ** 2 <= rr * rr) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ 状态操作
  damageTable(index: number): boolean {
    const t = this.tables[index];
    if (t.destroyed) return false;
    t.durability -= 1;
    if (t.durability <= 0) {
      t.destroyed = true;
      t.recoverTimer = ROUND.tableRecover;
      t.food = 0;
      return true;
    }
    return false;
  }

  consumeFood(index: number): boolean {
    const t = this.tables[index];
    if (t.destroyed || t.food <= 0) return false;
    t.food -= 1;
    return true;
  }

  setGateOpen(open: boolean): void {
    this.gateOpen = open;
  }

  /** 重开一局时复位所有可交互物件 */
  reset(): void {
    for (const lid of this.lids) {
      lid.open = false;
      lid.openProgress = 0;
      lid.switching = 0;
      lid.switchingTarget = false;
    }
    for (const table of this.tables) {
      table.food = ROUND.foodPerTable;
      table.durability = ROUND.tableDurability;
      table.destroyed = false;
      table.recoverTimer = 0;
      table.eatCooldown = 0;
    }
    for (const winch of this.winches) {
      winch.progress = 0;
      winch.active = false;
    }
    this.gateOpen = false;
    this.gateProgress = 0;
  }

  tableName(index: number): string {
    return ['东', '南', '西', '北'][index] ?? `${index + 1}号`;
  }

  // ------------------------------------------------------------------ 每帧更新
  update(dt: number, gateOpened: boolean): void {
    this.time += dt;
    const t = this.time;

    // 洞盖
    for (const lid of this.lids) {
      if (lid.switching > 0) lid.switching = Math.max(0, lid.switching - dt);
      lid.openProgress = damp(lid.openProgress, lid.open ? 1 : 0, 6, dt);
      const visual = this.lidVisuals[lid.index];
      const tangent = visual.lid.userData.slide as { x: number; z: number };
      const offset = lid.openProgress * (ROOM.holeRadius * 2 + 0.35);
      visual.lid.position.x = lid.center.x + tangent.x * offset;
      visual.lid.position.z = lid.center.z + tangent.z * offset;

      const switching = lid.switching > 0;
      const color = switching ? 0xffc93c : lid.open ? 0x47e08a : 0xff4a3d;
      visual.statusMat.color.setHex(color);
      visual.glint.color.setHex(color);
      visual.glint.intensity = switching ? 4.2 : lid.open ? 3.2 : 2.0;
      const switchLight = this.switchVisuals[lid.index];
      (switchLight.material as THREE.MeshBasicMaterial).color.setHex(color);
      visual.lidMat.emissive.setHex(lid.open ? 0x113322 : 0x000000);
    }

    // 桌子恢复
    this.tables.forEach((table, i) => {
      const v = this.tableVisuals[i];
      if (table.destroyed) {
        table.recoverTimer -= dt;
        v.top.visible = false;
        v.ruin.visible = true;
        v.light.color.setHex(0x392f26);
        if (table.recoverTimer <= 0) {
          table.destroyed = false;
          table.durability = ROUND.tableDurability;
          table.food = ROUND.foodPerTable;
          v.top.visible = true;
          v.top.rotation.set(0, 0, 0);
          v.ruin.visible = false;
          v.light.color.setHex(0xffd08a);
        }
      } else {
        v.foods.forEach((food, fi) => {
          food.visible = fi < table.food;
        });
        if (table.food === 0) {
          table.recoverTimer -= dt;
          if (table.recoverTimer <= 0) {
            table.food = ROUND.foodPerTable;
            table.recoverTimer = 0;
          }
        } else {
          table.recoverTimer = 12;
        }
        v.light.color.setHex(table.food > 0 ? 0xffd08a : 0x6b5b3c);
      }
      table.eatCooldown = Math.max(0, table.eatCooldown - dt);
    });

    // 绞盘
    this.winches.forEach((winch, i) => {
      const v = this.winchVisuals[i];
      if (winch.active) {
        v.glow.color.setHex(0x4fd6a8);
        v.drum.rotation.x += dt * 2.2;
        v.crank.rotation.x += dt * 2.2;
      } else {
        const p = clamp(winch.progress, 0, 1);
        v.glow.color.setRGB(0.2 + p * 0.25, 0.28 + p * 0.45, 0.24 + p * 0.3);
        v.crank.rotation.x = -p * Math.PI * 4;
      }
    });

    // 闸门
    this.gateProgress = damp(this.gateProgress, gateOpened ? 1 : 0, 3, dt);
    this.gateBars.forEach((bar, i) => {
      bar.position.y = 2.3 + this.gateProgress * (4.6 + i * 0.05);
    });
    this.gateLightMat.color.setHex(gateOpened ? 0x47e08a : 0xff4a3d);
    const pulse = gateOpened ? 0.45 + Math.sin(t * 4) * 0.2 : 0.1;
    this.gateZoneMat.opacity = pulse;
    this.gateZoneRingMat.opacity = gateOpened ? 0.55 + Math.sin(t * 4) * 0.2 : 0.2;

    // 水面
    this.waterSurface.position.y = ROOM.waterY + Math.sin(t * 0.8) * 0.035;
    (this.waterSurface.material as THREE.MeshStandardMaterial).opacity = 0.46 + Math.sin(t * 0.6) * 0.04;

    // 气泡上浮
    const posAttr = this.bubbles.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < arr.length / 3; i++) {
      arr[i * 3 + 1] += this.bubbleVel[i] * dt;
      if (arr[i * 3 + 1] > ROOM.waterY) {
        const a = Math.random() * TAU;
        const r = Math.sqrt(Math.random()) * (ROOM.radius - 1.4);
        arr[i * 3] = Math.cos(a) * r;
        arr[i * 3 + 1] = ROOM.bottomY + 0.2;
        arr[i * 3 + 2] = Math.sin(a) * r;
      }
    }
    posAttr.needsUpdate = true;

    // 吊链轻微摆动
    this.chains.forEach((chain, i) => {
      chain.rotation.z = Math.sin(t * 0.7 + i) * 0.03;
      chain.rotation.x = Math.cos(t * 0.5 + i) * 0.025;
    });
  }
}
