export interface ExpAction {
  id: string;
  label: string;
  primary?: boolean;
  disabled?: boolean;
}

export interface ExpState {
  title: string;
  status: string;
  progress: number;
  actions: ExpAction[];
  done: boolean;
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void;
}

export interface ExperienceRuntime {
  id: string;
  title: string;
  state: ExpState;
  onAction(id: string): void;
  update(dt: number): void;
}

export const EXP_BY_HOTSPOT: Record<string, string> = {
  'core.node': 'node',
  'core.arm': 'arm',
  'core.kitchen': 'kitchen',
  'core.treadmill': 'treadmill',
  'core.bike': 'bike',
  'wentian.ecology': 'plant',
  'wentian.variableg': 'gravity',
  'mengtian.combustion': 'combustion',
  'mengtian.cargo': 'cargo'
};

export const EXP_TITLES: Record<string, string> = {
  node: '舱门开关演示',
  arm: '机械臂操控演示',
  kitchen: '太空厨房体验',
  treadmill: '跑台体验',
  bike: '自行车体验',
  plant: '太空种植体验',
  gravity: '变重力调节演示',
  combustion: '燃烧实验演示',
  cargo: '载荷出舱演示'
};

const W = 600;
const H = 240;

function bg(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#08152b');
  g.addColorStop(1, '#040a16');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(90, 150, 210, 0.1)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 60) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }
}

function label(ctx: CanvasRenderingContext2D, str: string, x: number, y: number, size = 13, color = '#9fc4e6', align: CanvasTextAlign = 'center'): void {
  ctx.fillStyle = color;
  ctx.font = `${size}px sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = 'rgba(120, 170, 220, 0.16)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function stars(ctx: CanvasRenderingContext2D, t: number): void {
  for (let i = 0; i < 40; i++) {
    const x = (i * 97 + 31) % W;
    const y = (i * 53 + 17) % H;
    const a = 0.3 + 0.4 * Math.abs(Math.sin(t * 0.8 + i));
    ctx.fillStyle = `rgba(220, 235, 255, ${a.toFixed(2)})`;
    ctx.fillRect(x, y, 1.6, 1.6);
  }
}

function base(id: string): { s: ExpState; rt: ExperienceRuntime } {
  const s: ExpState = {
    title: EXP_TITLES[id] || '',
    status: '',
    progress: 0,
    actions: [],
    done: false,
    draw: () => undefined
  };
  const rt: ExperienceRuntime = {
    id,
    title: s.title,
    state: s,
    onAction: () => undefined,
    update: () => undefined
  };
  return { s, rt };
}

/* ------------------------------ 太空厨房 ------------------------------ */

function kitchen(): ExperienceRuntime {
  const { s, rt } = base('kitchen');
  const st = { step: 0, t: 0 };
  const sync = (): void => {
    if (st.step === 0) {
      s.status = '把航天食品包放入加热装置';
      s.progress = 0;
      s.actions = [{ id: 'put', label: '放入食品包', primary: true }];
    } else if (st.step === 1) {
      s.status = '加热中，请稍候…';
      s.progress = Math.min(1, st.t / 2.2);
      s.actions = [{ id: 'wait', label: '加热中…', disabled: true }];
    } else {
      s.status = '热餐已就绪，取出享用吧';
      s.progress = 1;
      s.done = true;
      s.actions = [];
    }
  };
  s.draw = (ctx, _w, _h, t) => {
    bg(ctx);
    // 加热装置
    ctx.fillStyle = '#122b47';
    ctx.fillRect(200, 60, 200, 140);
    ctx.strokeStyle = '#3f6f9c';
    ctx.lineWidth = 2;
    ctx.strokeRect(200, 60, 200, 140);
    ctx.fillStyle = '#0a1a2e';
    ctx.fillRect(222, 88, 156, 78);
    ctx.strokeStyle = '#2f5a84';
    ctx.strokeRect(222, 88, 156, 78);
    label(ctx, '加热装置', 300, 78, 12, '#7fb4de');
    // 控制灯
    for (let i = 0; i < 3; i++) {
      circle(ctx, 232 + i * 16, 182, 4, st.step === 1 ? (i === 1 ? '#ffb45c' : '#3f6f9c') : '#6fe3b0');
    }
    if (st.step === 0) {
      ctx.fillStyle = '#e8d9b8';
      ctx.fillRect(90, 104, 80, 52);
      ctx.strokeStyle = '#c9a04a';
      ctx.lineWidth = 2;
      ctx.strokeRect(90, 104, 80, 52);
      label(ctx, '食品包', 130, 130, 12, '#5a4318');
      ctx.strokeStyle = 'rgba(120, 210, 255, 0.7)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(178, 130);
      ctx.lineTo(216, 130);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, '→', 198, 128, 16, '#7fd6ff');
    } else {
      ctx.fillStyle = '#e8d9b8';
      ctx.fillRect(258, 108, 84, 48);
      label(ctx, '航天食品', 300, 132, 12, '#5a4318');
      if (st.step === 1) {
        const pulse = 0.35 + 0.25 * Math.sin(t * 7);
        ctx.fillStyle = `rgba(255, 170, 80, ${pulse.toFixed(2)})`;
        ctx.fillRect(224, 90, 152, 74);
        for (let i = 0; i < 3; i++) {
          ctx.strokeStyle = 'rgba(255, 200, 120, 0.6)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(270 + i * 30, 190 + Math.sin(t * 5 + i) * 3, 6, 0, Math.PI);
          ctx.stroke();
        }
      } else {
        for (let i = 0; i < 3; i++) {
          const off = (t * 30 + i * 20) % 60;
          ctx.strokeStyle = `rgba(220, 245, 255, ${(0.7 - off / 90).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(270 + i * 30, 100 - off * 0.4);
          ctx.quadraticCurveTo(278 + i * 30, 92 - off * 0.4, 270 + i * 30, 84 - off * 0.4);
          ctx.stroke();
        }
        label(ctx, '热餐完成', 300, 222, 12, '#6fe3b0');
      }
    }
  };
  rt.onAction = (id) => {
    if (id === 'put' && st.step === 0) {
      st.step = 1;
      st.t = 0;
      sync();
    }
  };
  rt.update = (dt) => {
    if (st.step === 1) {
      st.t += dt;
      if (st.t >= 2.2) st.step = 2;
      sync();
    }
  };
  sync();
  return rt;
}

/* ------------------------------ 跑台 ------------------------------ */

function treadmill(): ExperienceRuntime {
  const { s, rt } = base('treadmill');
  const st = { steps: 0, bump: 0, belt: 0 };
  const sync = (): void => {
    s.status = `已跑 ${st.steps} 步 / 目标 20 步（束缚带已固定）`;
    s.progress = st.steps / 20;
    s.done = st.steps >= 20;
    s.actions = st.steps >= 20 ? [] : [{ id: 'step', label: '迈出一步', primary: true }];
  };
  s.draw = (ctx, _w, _h, _t) => {
    bg(ctx);
    // 跑台
    ctx.fillStyle = '#1b2c40';
    ctx.fillRect(110, 168, 380, 40);
    ctx.fillStyle = '#0c1626';
    ctx.fillRect(130, 172, 340, 26);
    // 跑带条纹
    ctx.strokeStyle = 'rgba(110, 190, 255, 0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const x = 130 + ((i * 34 + st.belt) % 340);
      ctx.beginPath();
      ctx.moveTo(x, 174);
      ctx.lineTo(x - 8, 196);
      ctx.stroke();
    }
    circle(ctx, 120, 188, 16, '#3f6f9c');
    circle(ctx, 480, 188, 16, '#3f6f9c');
    // 束缚带拱架
    ctx.strokeStyle = '#e8b93f';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(230, 168);
    ctx.lineTo(230, 80);
    ctx.lineTo(370, 80);
    ctx.lineTo(370, 168);
    ctx.stroke();
    // 航天员
    const bounce = -st.bump * 10;
    const sw = Math.sin(st.belt * 0.12) * 10;
    ctx.strokeStyle = '#e8edf2';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(300, 120 + bounce);
    ctx.lineTo(300, 156 + bounce);
    ctx.stroke();
    circle(ctx, 300, 100 + bounce, 14, '#f1f3f5');
    ctx.fillStyle = '#d9a43a';
    ctx.fillRect(294, 97 + bounce, 12, 7);
    ctx.strokeStyle = '#e8edf2';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(300, 132 + bounce);
    ctx.lineTo(282, 152 + bounce + sw * 0.4);
    ctx.lineTo(270, 170);
    ctx.moveTo(300, 132 + bounce);
    ctx.lineTo(318, 152 + bounce - sw * 0.4);
    ctx.lineTo(330, 170);
    ctx.stroke();
    ctx.lineCap = 'butt';
    label(ctx, '太空跑台', 300, 34, 14, '#9fd8ff');
    label(ctx, '束缚带', 300, 68, 11, '#e8b93f');
    label(ctx, '速度 8 公里/小时', 300, 222, 12, '#9fc4e6');
  };
  rt.onAction = (id) => {
    if (id !== 'step' || st.steps >= 20) return;
    st.steps += 1;
    st.bump = 1;
    sync();
  };
  rt.update = (dt) => {
    st.bump = Math.max(0, st.bump - dt * 3.2);
    st.belt += dt * (st.steps >= 20 ? 20 : 70);
  };
  sync();
  return rt;
}

/* ------------------------------ 自行车 ------------------------------ */

function bike(): ExperienceRuntime {
  const { s, rt } = base('bike');
  const st = { count: 0, next: 0, angle: 0, msgT: 0, msg: '' };
  const sync = (): void => {
    s.status = st.msgT > 0 ? st.msg : `已踩踏 ${st.count} / 16 次，请左右交替踩踏`;
    s.progress = st.count / 16;
    s.done = st.count >= 16;
    s.actions = st.count >= 16 ? [] : [
      { id: 'left', label: '踩左踏板' },
      { id: 'right', label: '踩右踏板' }
    ];
  };
  s.draw = (ctx, _w, _h, t) => {
    bg(ctx);
    // 飞轮
    circle(ctx, 210, 140, 50, '#122a44');
    ctx.strokeStyle = '#5fd4ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(210, 140, 50, 0, Math.PI * 2);
    ctx.stroke();
    ctx.save();
    ctx.translate(210, 140);
    ctx.rotate(st.angle);
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.strokeStyle = 'rgba(150, 215, 255, 0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -44);
      ctx.stroke();
    }
    ctx.restore();
    circle(ctx, 210, 140, 10, '#db8b2c');
    // 车架
    ctx.strokeStyle = '#e8edf2';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(210, 140);
    ctx.lineTo(320, 140);
    ctx.lineTo(360, 96);
    ctx.moveTo(320, 140);
    ctx.lineTo(300, 90);
    ctx.stroke();
    // 座垫与把手
    ctx.fillStyle = '#2f4660';
    ctx.fillRect(276, 78, 46, 12);
    ctx.strokeStyle = '#e8b93f';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(350, 92);
    ctx.lineTo(384, 92);
    ctx.stroke();
    // 航天员
    const bounce = Math.sin(st.angle * 2) * 3;
    circle(ctx, 320, 54 + bounce, 14, '#f1f3f5');
    ctx.fillStyle = '#d9a43a';
    ctx.fillRect(314, 51 + bounce, 12, 7);
    ctx.strokeStyle = '#e8edf2';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(320, 70 + bounce);
    ctx.lineTo(310, 120 + bounce);
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(320, 80 + bounce);
    ctx.lineTo(352, 92);
    ctx.moveTo(310, 120 + bounce);
    ctx.lineTo(286, 150 + bounce);
    ctx.lineTo(250, 170 - Math.sin(st.angle * 2) * 14);
    ctx.moveTo(310, 120 + bounce);
    ctx.lineTo(330, 156 + bounce);
    ctx.lineTo(290, 178 + Math.sin(st.angle * 2) * 14);
    ctx.stroke();
    ctx.lineCap = 'butt';
    // 下一步提示
    const isLeft = st.next === 0;
    label(ctx, isLeft ? '下一步：左脚' : '下一步：右脚', 450, 60, 14, isLeft ? '#6fe3b0' : '#ffb45c');
    label(ctx, '太空自行车', 300, 30, 14, '#9fd8ff');
    label(ctx, '转速 ' + Math.round(20 + st.count * 3 + Math.sin(t * 2)) + ' 转/分', 300, 222, 12, '#9fc4e6');
  };
  rt.onAction = (id) => {
    if (st.count >= 16) return;
    const want = id === 'left' ? 0 : id === 'right' ? 1 : -1;
    if (want === -1) return;
    if (want === st.next) {
      st.count += 1;
      st.next = 1 - st.next;
      st.msgT = 0;
    } else {
      st.msg = '顺序不对，请左右交替踩踏';
      st.msgT = 1.4;
    }
    sync();
  };
  rt.update = (dt) => {
    st.angle += dt * (2 + st.count * 0.4);
    if (st.msgT > 0) {
      st.msgT = Math.max(0, st.msgT - dt);
      if (st.msgT === 0) sync();
    }
  };
  sync();
  return rt;
}

/* ------------------------------ 太空种植 ------------------------------ */

function plant(): ExperienceRuntime {
  const { s, rt } = base('plant');
  const st = { stage: 0, water: 0 };
  const STAGE_ACTIONS = ['播种', '浇水', '打开生长灯', '人工授粉'];
  const STAGE_NAMES = ['等待播种', '种子已播下，等待浇水', '幼苗生长中，需要光照', '植株开花，等待授粉', '果实成熟，可以收获了'];
  const sync = (): void => {
    s.status = STAGE_NAMES[st.stage];
    s.progress = st.stage / 4;
    s.done = st.stage >= 4;
    s.actions = st.stage >= 4 ? [] : [{ id: 'next', label: STAGE_ACTIONS[st.stage], primary: true }];
  };
  s.draw = (ctx, _w, _h, t) => {
    bg(ctx);
    // 生长灯
    ctx.fillStyle = st.stage >= 2 ? '#2a4a6c' : '#172a40';
    ctx.fillRect(170, 26, 260, 14);
    if (st.stage >= 2) {
      const g = ctx.createLinearGradient(0, 40, 0, 190);
      g.addColorStop(0, 'rgba(255, 230, 170, 0.28)');
      g.addColorStop(1, 'rgba(255, 230, 170, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(190, 40);
      ctx.lineTo(410, 40);
      ctx.lineTo(460, 190);
      ctx.lineTo(140, 190);
      ctx.closePath();
      ctx.fill();
    }
    // 种植箱
    ctx.fillStyle = '#22384f';
    ctx.fillRect(210, 176, 180, 44);
    ctx.fillStyle = '#3b2c1c';
    ctx.fillRect(222, 172, 156, 14);
    ctx.fillStyle = '#5f4a30';
    ctx.fillRect(222, 172, 156, 6);
    label(ctx, '生命生态实验柜 · 培养单元', 300, 206, 11, '#7fb4de');
    const baseX = 300;
    const baseY = 172;
    const sway = Math.sin(t * 1.6) * 4;
    if (st.stage === 0) {
      ctx.fillStyle = '#c9a04a';
      ctx.beginPath();
      ctx.ellipse(baseX, baseY - 4, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (st.stage >= 1) {
      const topY = st.stage === 1 ? 146 : st.stage === 2 ? 112 : st.stage === 3 ? 86 : 72;
      ctx.strokeStyle = '#4fae6a';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.quadraticCurveTo(baseX + sway, (baseY + topY) / 2, baseX + sway, topY);
      ctx.stroke();
      ctx.lineCap = 'butt';
      const leafCount = st.stage === 1 ? 2 : st.stage === 2 ? 4 : 6;
      for (let i = 0; i < leafCount; i++) {
        const ly = baseY - 18 - i * ((baseY - topY - 18) / Math.max(1, leafCount));
        const dir = i % 2 === 0 ? -1 : 1;
        const lx = baseX + sway * ((baseY - ly) / (baseY - topY || 1));
        ctx.fillStyle = i % 2 === 0 ? '#57bd78' : '#3f9c60';
        ctx.beginPath();
        ctx.ellipse(lx + dir * 22, ly, 22, 9, dir * -0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      if (st.stage === 3) {
        const fy = topY - 6;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + t * 0.4;
          circle(ctx, baseX + sway + Math.cos(a) * 12, fy + Math.sin(a) * 12, 7, '#f2b8d0');
        }
        circle(ctx, baseX + sway, fy, 8, '#ffd678');
      }
      if (st.stage >= 4) {
        for (let i = 0; i < 7; i++) {
          const gy = topY + 4 + i * 10;
          const gx = baseX + sway + (i % 2 === 0 ? -14 : 14);
          ctx.fillStyle = '#ffd678';
          ctx.beginPath();
          ctx.ellipse(gx, gy, 8, 4.5, i % 2 === 0 ? -0.6 : 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(111, 227, 176, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(baseX + sway, topY + 30, 52 + Math.sin(t * 3) * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // 水滴
    if (st.water > 0) {
      for (let i = 0; i < 4; i++) {
        const y = 80 + ((t * 160 + i * 30) % 100);
        ctx.fillStyle = 'rgba(120, 205, 255, 0.8)';
        ctx.beginPath();
        ctx.ellipse(baseX - 30 + i * 20, y, 3, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    label(ctx, '阶段 ' + st.stage + ' / 4', 520, 34, 12, '#9fc4e6', 'right');
  };
  rt.onAction = (id) => {
    if (id !== 'next' || st.stage >= 4) return;
    if (st.stage === 1) st.water = 1.2;
    st.stage += 1;
    sync();
  };
  rt.update = (dt) => {
    if (st.water > 0) st.water = Math.max(0, st.water - dt);
  };
  sync();
  return rt;
}

/* ------------------------------ 变重力 ------------------------------ */

function gravity(): ExperienceRuntime {
  const { s, rt } = base('gravity');
  const OPTS = [
    { name: '微重力', g: 0 },
    { name: '月球重力', g: 1 / 6 },
    { name: '火星重力', g: 3 / 8 },
    { name: '地球重力', g: 1 }
  ];
  const st = { idx: 0, y: 90, vy: 0, tried: [true, false, false, false] };
  const sync = (): void => {
    const o = OPTS[st.idx];
    const triedCount = st.tried.filter((x) => x).length;
    s.status = `当前重力：${o.name}（约地面重力的 ${o.g === 0 ? '0' : o.g.toFixed(2)} 倍）· 已体验 ${triedCount} / 4 种`;
    s.progress = triedCount / 4;
    s.done = triedCount >= 3;
    s.actions = OPTS.map((opt, i) => ({
      id: 'g' + i,
      label: opt.name,
      primary: i === st.idx,
      disabled: i === st.idx
    }));
  };
  s.draw = (ctx, _w, _h, t) => {
    bg(ctx);
    // 实验腔
    ctx.strokeStyle = '#3f6f9c';
    ctx.lineWidth = 2;
    ctx.strokeRect(160, 34, 280, 164);
    ctx.fillStyle = 'rgba(20, 46, 74, 0.4)';
    ctx.fillRect(160, 34, 280, 164);
    for (let i = 1; i < 4; i++) {
      ctx.strokeStyle = 'rgba(110, 190, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(160, 34 + i * 41);
      ctx.lineTo(440, 34 + i * 41);
      ctx.stroke();
    }
    ctx.fillStyle = '#3f6f9c';
    ctx.fillRect(160, 194, 280, 4);
    const o = OPTS[st.idx];
    // 小球
    const ballY = 34 + 14 + st.y;
    circle(ctx, 300, ballY, 14, o.g === 0 ? '#5fd4ff' : '#ffb45c');
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(300, ballY, 14, 0, Math.PI * 2);
    ctx.stroke();
    // 轨迹
    ctx.strokeStyle = 'rgba(255, 180, 92, 0.3)';
    ctx.beginPath();
    ctx.moveTo(320, 34 + 14);
    ctx.lineTo(320, ballY);
    ctx.stroke();
    label(ctx, '实验腔', 300, 22, 12, '#7fb4de');
    label(ctx, o.name, 520, 80, 16, '#dcecff');
    label(ctx, o.g === 0 ? '小球缓慢漂浮' : o.g < 0.5 ? '下落较慢' : '快速落向底部', 520, 108, 12, '#9fc4e6');
    label(ctx, '倍率 ' + (o.g === 0 ? '0' : o.g.toFixed(2)) + ' 倍', 520, 134, 12, '#9fc4e6');
    if (o.g === 0) {
      circle(ctx, 300 + Math.sin(t * 1.1) * 18, ballY + Math.cos(t * 0.8) * 6, 2, 'rgba(160, 220, 255, 0.7)');
    }
  };
  rt.onAction = (id) => {
    const i = id.startsWith('g') ? Number(id.slice(1)) : -1;
    if (i < 0 || i >= OPTS.length) return;
    st.idx = i;
    st.tried[i] = true;
    st.y = 20;
    st.vy = 0;
    sync();
  };
  rt.update = (dt) => {
    const g = OPTS[st.idx].g;
    if (g === 0) {
      st.y = 80 + Math.sin(performance.now() / 900) * 26;
      st.vy = 0;
    } else {
      st.vy += g * 520 * dt;
      st.y += st.vy * dt;
      const floor = 164 - 14;
      if (st.y > floor) {
        st.y = floor;
        st.vy = -st.vy * 0.45;
        if (Math.abs(st.vy) < 14) st.vy = 0;
      }
    }
  };
  sync();
  return rt;
}

/* ------------------------------ 燃烧实验 ------------------------------ */

function combustion(): ExperienceRuntime {
  const { s, rt } = base('combustion');
  const st = { mode: 0, tried: [true, false] };
  const sync = (): void => {
    const triedCount = st.tried.filter((x) => x).length;
    s.status = st.mode === 0 ? '地面重力：火焰呈细长水滴形，受浮力影响向上升腾' : '微重力：没有浮力对流，火焰呈球形，颜色偏蓝';
    s.progress = triedCount / 2;
    s.done = triedCount >= 2;
    s.actions = [
      { id: 'm0', label: '地面重力', primary: st.mode === 0, disabled: st.mode === 0 },
      { id: 'm1', label: '微重力', primary: st.mode === 1, disabled: st.mode === 1 }
    ];
  };
  s.draw = (ctx, _w, _h, t) => {
    bg(ctx);
    ctx.strokeStyle = '#3f6f9c';
    ctx.lineWidth = 2;
    ctx.strokeRect(170, 28, 260, 186);
    ctx.fillStyle = 'rgba(20, 46, 74, 0.35)';
    ctx.fillRect(170, 28, 260, 186);
    // 蜡烛
    ctx.fillStyle = '#e8dcc0';
    ctx.fillRect(276, 132, 48, 66);
    ctx.fillStyle = '#c9b68f';
    ctx.fillRect(276, 132, 48, 8);
    ctx.strokeStyle = '#3a2f22';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(300, 132);
    ctx.lineTo(300, 120);
    ctx.stroke();
    if (st.mode === 0) {
      const fx = 300 + Math.sin(t * 9) * 3;
      const tip = 62 + Math.sin(t * 11) * 5;
      const g = ctx.createLinearGradient(0, 120, 0, tip);
      g.addColorStop(0, 'rgba(255, 120, 40, 0.95)');
      g.addColorStop(0.6, 'rgba(255, 180, 60, 0.95)');
      g.addColorStop(1, 'rgba(255, 230, 140, 0.2)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(300, 120);
      ctx.bezierCurveTo(280, 112, 284, 84, fx, tip);
      ctx.bezierCurveTo(316, 84, 320, 112, 300, 120);
      ctx.fill();
      ctx.fillStyle = 'rgba(120, 190, 255, 0.9)';
      ctx.beginPath();
      ctx.ellipse(300, 116, 7, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      label(ctx, '热气流上升', 410, 70, 12, '#ffb45c');
    } else {
      const r = 30 + Math.sin(t * 5) * 2.5;
      const g = ctx.createRadialGradient(300, 108, 2, 300, 108, r);
      g.addColorStop(0, 'rgba(190, 235, 255, 0.95)');
      g.addColorStop(0.35, 'rgba(90, 170, 255, 0.75)');
      g.addColorStop(1, 'rgba(40, 90, 200, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(300, 108, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(140, 205, 255, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(300, 108, r + 6, 0, Math.PI * 2);
      ctx.stroke();
      label(ctx, '球形火焰', 410, 70, 12, '#8fd0ff');
    }
    label(ctx, st.mode === 0 ? '地面重力' : '微重力', 300, 30, 14, '#dcecff');
    label(ctx, '燃烧科学实验柜', 300, 228, 11, '#7fb4de');
  };
  rt.onAction = (id) => {
    const m = id === 'm0' ? 0 : id === 'm1' ? 1 : -1;
    if (m === -1) return;
    st.mode = m;
    st.tried[m] = true;
    sync();
  };
  rt.update = () => undefined;
  sync();
  return rt;
}

/* ------------------------------ 机械臂 ------------------------------ */

function arm(): ExperienceRuntime {
  const { s, rt } = base('arm');
  const BX = 120;
  const BY = 182;
  const L1 = 120;
  const L2 = 100;
  const TX = 300;
  const TY = 90;
  const st = { a1: -0.5, a2: 0.6, done: false };
  const tip = (): [number, number] => {
    const x1 = BX + Math.cos(st.a1) * L1;
    const y1 = BY + Math.sin(st.a1) * L1;
    const x2 = x1 + Math.cos(st.a1 + st.a2) * L2;
    const y2 = y1 + Math.sin(st.a1 + st.a2) * L2;
    return [x2, y2];
  };
  const dist = (): number => {
    const [x, y] = tip();
    return Math.hypot(x - TX, y - TY);
  };
  const sync = (): void => {
    const d = dist();
    const inRange = d <= 28;
    s.status = st.done ? '已抓取舱外载荷，机械臂操控完成' : inRange ? '末端已对准载荷，点击“抓取载荷”' : '调整基座与关节角度，让末端对准载荷';
    s.progress = st.done ? 1 : Math.max(0, Math.min(0.95, 1 - d / 180));
    s.done = st.done;
    s.actions = [
      { id: 'a1-', label: '基座左转', disabled: st.done },
      { id: 'a1+', label: '基座右转', disabled: st.done },
      { id: 'a2-', label: '关节左转', disabled: st.done },
      { id: 'a2+', label: '关节右转', disabled: st.done },
      { id: 'grab', label: '抓取载荷', primary: true, disabled: st.done || !inRange }
    ];
  };
  s.draw = (ctx, _w, _h, t) => {
    bg(ctx);
    // 舱体基座
    ctx.fillStyle = '#1b2c40';
    ctx.fillRect(60, 196, 480, 26);
    ctx.fillStyle = '#e8edf2';
    ctx.fillRect(96, 170, 48, 30);
    ctx.strokeStyle = '#3f6f9c';
    ctx.lineWidth = 2;
    ctx.strokeRect(96, 170, 48, 30);
    const [x2, y2] = tip();
    const x1 = BX + Math.cos(st.a1) * L1;
    const y1 = BY + Math.sin(st.a1) * L1;
    // 臂杆
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#dfe6ee';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(BX, BY);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.strokeStyle = '#c7d1dc';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.lineCap = 'butt';
    // 关节
    circle(ctx, BX, BY, 13, '#c79a3f');
    circle(ctx, x1, y1, 11, '#c79a3f');
    circle(ctx, x2, y2, 8, '#5fd4ff');
    // 末端夹爪
    const ang = st.a1 + st.a2;
    ctx.strokeStyle = '#5fd4ff';
    ctx.lineWidth = 4;
    for (let i = -1; i <= 1; i += 2) {
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 + Math.cos(ang + i * 0.5) * 22, y2 + Math.sin(ang + i * 0.5) * 22);
      ctx.stroke();
    }
    // 目标载荷
    const px = st.done ? x2 : TX;
    const py = st.done ? y2 : TY;
    ctx.fillStyle = '#db8b2c';
    ctx.fillRect(px - 22, py - 18, 44, 36);
    ctx.strokeStyle = '#ffd9a0';
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 22, py - 18, 44, 36);
    ctx.fillStyle = 'rgba(255, 220, 160, 0.7)';
    ctx.fillRect(px - 12, py - 8, 24, 6);
    if (!st.done) {
      ctx.strokeStyle = dist() <= 28 ? '#6fe3b0' : 'rgba(255, 180, 92, 0.55)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(TX, TY, 32 + Math.sin(t * 4) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, '目标载荷', TX, TY - 46, 12, '#ffb45c');
    }
    label(ctx, '核心舱机械臂', 300, 26, 14, '#9fd8ff');
  };
  rt.onAction = (id) => {
    if (st.done) return;
    if (id === 'a1-') st.a1 = Math.max(-2.4, st.a1 - 0.11);
    else if (id === 'a1+') st.a1 = Math.min(0.4, st.a1 + 0.11);
    else if (id === 'a2-') st.a2 = Math.max(-2.2, st.a2 - 0.11);
    else if (id === 'a2+') st.a2 = Math.min(2.2, st.a2 + 0.11);
    else if (id === 'grab' && dist() <= 28) st.done = true;
    sync();
  };
  rt.update = () => undefined;
  sync();
  return rt;
}

/* ------------------------------ 载荷出舱 ------------------------------ */

function cargo(): ExperienceRuntime {
  const { s, rt } = base('cargo');
  const st = { phase: 0, t: 0, door: 0, slide: 0 };
  const sync = (): void => {
    const texts = ['先对货物气闸舱进行泄压', '正在泄压…', '泄压完成，可以打开舱门', '正在打开舱门…', '舱门已打开，推出实验载荷', '正在把载荷送出舱外…', '实验载荷已送达舱外，可由机械臂取走'];
    s.status = texts[st.phase];
    s.progress = st.phase === 6 ? 1 : Math.min(0.98, (st.phase + (st.phase % 2 === 1 ? st.t / 1.4 : 0)) / 6);
    s.done = st.phase >= 6;
    if (st.phase === 0) s.actions = [{ id: 'next', label: '舱内泄压', primary: true }];
    else if (st.phase === 2) s.actions = [{ id: 'next', label: '打开舱门', primary: true }];
    else if (st.phase === 4) s.actions = [{ id: 'next', label: '推出载荷', primary: true }];
    else if (st.phase === 6) s.actions = [];
    else s.actions = [{ id: 'wait', label: '进行中…', disabled: true }];
  };
  s.draw = (ctx, _w, _h, t) => {
    bg(ctx);
    stars(ctx, t);
    // 地球弧
    ctx.fillStyle = '#1550a0';
    ctx.beginPath();
    ctx.arc(470, 300, 130, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 205, 255, 0.7)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(470, 300, 132, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    // 气闸舱
    ctx.fillStyle = '#1b2c40';
    ctx.fillRect(80, 60, 230, 140);
    ctx.fillStyle = '#0a1626';
    ctx.fillRect(96, 78, 198, 104);
    ctx.strokeStyle = '#3f6f9c';
    ctx.lineWidth = 2;
    ctx.strokeRect(80, 60, 230, 140);
    label(ctx, '货物气闸舱', 195, 46, 13, '#7fb4de');
    // 舱门
    const doorH = 104 * (1 - st.door);
    if (doorH > 1) {
      ctx.fillStyle = '#c7d1dc';
      ctx.fillRect(296, 78 + (104 - doorH) / 2, 10, doorH);
    }
    // 载荷
    const px = 130 + st.slide * 250;
    ctx.fillStyle = '#e8edf2';
    ctx.fillRect(px, 104, 66, 54);
    ctx.fillStyle = '#c79a3f';
    ctx.fillRect(px + 8, 112, 50, 12);
    ctx.fillStyle = '#2f74bb';
    ctx.fillRect(px + 10, 134, 46, 14);
    label(ctx, '实验载荷', px + 33, 100, 11, '#9fc4e6');
    // 推出箭头
    if (st.phase === 4 || st.phase === 5) {
      ctx.strokeStyle = 'rgba(111, 227, 176, 0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px + 80, 131);
      ctx.lineTo(px + 110, 131);
      ctx.lineTo(px + 100, 121);
      ctx.moveTo(px + 110, 131);
      ctx.lineTo(px + 100, 141);
      ctx.stroke();
    }
    label(ctx, st.door > 0.5 ? '舱门已开启' : '舱门关闭', 380, 220, 12, st.door > 0.5 ? '#6fe3b0' : '#9fc4e6');
  };
  rt.onAction = (id) => {
    if (id !== 'next') return;
    if (st.phase === 0) {
      st.phase = 1;
      st.t = 0;
    } else if (st.phase === 2) {
      st.phase = 3;
      st.t = 0;
    } else if (st.phase === 4) {
      st.phase = 5;
      st.t = 0;
    }
    sync();
  };
  rt.update = (dt) => {
    if (st.phase === 1) {
      st.t += dt;
      if (st.t >= 1.4) {
        st.phase = 2;
        st.t = 0;
      }
    } else if (st.phase === 3) {
      st.t += dt;
      st.door = Math.min(1, st.t / 1.4);
      if (st.t >= 1.4) {
        st.phase = 4;
        st.t = 0;
      }
    } else if (st.phase === 5) {
      st.t += dt;
      st.slide = Math.min(1, st.t / 1.6);
      if (st.t >= 1.6) {
        st.phase = 6;
        st.t = 0;
      }
    }
    sync();
  };
  sync();
  return rt;
}

/* ------------------------------ 节点舱门 ------------------------------ */

function node(): ExperienceRuntime {
  const { s, rt } = base('node');
  const st = { phase: 0, t: 0, pressure: 1, door: 0, opened: false };
  const sync = (): void => {
    const texts = [
      '舱内气压正常，确认后开启舱门',
      '正在泄压，等待气压降至安全值…',
      '气压已平衡，正在打开舱门…',
      '舱门已打开，可以看到舱外的地球',
      '正在关闭舱门…',
      '正在恢复舱内气压…'
    ];
    s.status = texts[st.phase];
    if (st.phase === 0) s.progress = 0;
    else if (st.phase === 1) s.progress = 0.4 * (st.t / 2);
    else if (st.phase === 2) s.progress = 0.4 + 0.6 * (st.t / 1.3);
    else s.progress = 1;
    s.done = st.opened;
    if (st.phase === 0) s.actions = [{ id: 'next', label: '开启舱门', primary: true }];
    else if (st.phase === 3) s.actions = [{ id: 'next', label: '关闭舱门', primary: true }];
    else s.actions = [{ id: 'wait', label: '进行中…', disabled: true }];
  };
  s.draw = (ctx, _w, _h, t) => {
    bg(ctx);
    // 舱外景象
    ctx.save();
    ctx.beginPath();
    ctx.arc(300, 112, 66, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#020611';
    ctx.fillRect(230, 40, 140, 140);
    for (let i = 0; i < 26; i++) {
      const x = 240 + ((i * 53) % 120);
      const y = 48 + ((i * 37) % 110);
      ctx.fillStyle = `rgba(230,240,255,${0.4 + 0.4 * Math.abs(Math.sin(t + i))})`;
      ctx.fillRect(x, y, 1.6, 1.6);
    }
    ctx.fillStyle = '#1a63b8';
    ctx.beginPath();
    ctx.arc(300, 250, 118, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 205, 255, 0.85)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(300, 250, 120, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    ctx.restore();
    // 舱门
    const open = st.door;
    if (open < 0.98) {
      ctx.save();
      ctx.globalAlpha = 1 - open * 0.9;
      ctx.translate(300, 112);
      ctx.rotate(open * 1.1);
      circle(ctx, 0, 0, 66, '#c7d1dc');
      ctx.strokeStyle = '#566273';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, 66, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#566273';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 22, Math.sin(a) * 22);
        ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 门框
    ctx.strokeStyle = '#3f6f9c';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(300, 112, 72, 0, Math.PI * 2);
    ctx.stroke();
    // 气压表
    label(ctx, '舱内气压', 90, 196, 12, '#9fc4e6', 'left');
    ctx.fillStyle = 'rgba(120, 170, 220, 0.18)';
    ctx.fillRect(170, 190, 260, 12);
    ctx.fillStyle = st.pressure > 0.6 ? '#6fe3b0' : st.pressure > 0.2 ? '#ffb45c' : '#ff7a6b';
    ctx.fillRect(170, 190, 260 * st.pressure, 12);
    label(ctx, Math.round(st.pressure * 100) + '%', 446, 196, 12, '#dcecff', 'left');
    label(ctx, '节点舱出舱口', 300, 26, 14, '#9fd8ff');
  };
  rt.onAction = (id) => {
    if (id !== 'next') return;
    if (st.phase === 0) {
      st.phase = 1;
      st.t = 0;
    } else if (st.phase === 3) {
      st.phase = 4;
      st.t = 0;
    }
    sync();
  };
  rt.update = (dt) => {
    if (st.phase === 1) {
      st.t += dt;
      st.pressure = Math.max(0, 1 - st.t / 2);
      if (st.t >= 2) {
        st.phase = 2;
        st.t = 0;
      }
    } else if (st.phase === 2) {
      st.t += dt;
      st.door = Math.min(1, st.t / 1.3);
      if (st.t >= 1.3) {
        st.phase = 3;
        st.t = 0;
        st.opened = true;
      }
    } else if (st.phase === 4) {
      st.t += dt;
      st.door = Math.max(0, 1 - st.t / 1.3);
      if (st.t >= 1.3) {
        st.phase = 5;
        st.t = 0;
      }
    } else if (st.phase === 5) {
      st.t += dt;
      st.pressure = Math.min(1, st.t / 1.6);
      if (st.t >= 1.6) {
        st.phase = 0;
        st.t = 0;
      }
    }
    sync();
  };
  sync();
  return rt;
}

export function createExperience(id: string): ExperienceRuntime | null {
  switch (id) {
    case 'kitchen':
      return kitchen();
    case 'treadmill':
      return treadmill();
    case 'bike':
      return bike();
    case 'plant':
      return plant();
    case 'gravity':
      return gravity();
    case 'combustion':
      return combustion();
    case 'arm':
      return arm();
    case 'cargo':
      return cargo();
    case 'node':
      return node();
    default:
      return null;
  }
}
