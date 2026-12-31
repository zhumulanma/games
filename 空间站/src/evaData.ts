export interface EvaTaskDef {
  id: string;
  name: string;
  pos: [number, number, number];
  desc: string;
  fact: string;
  action: string;
  duration: number;
}

export const EVA_TASKS: EvaTaskDef[] = [
  {
    id: 'wing',
    name: '太阳翼检修',
    pos: [18.2, 1.3, 14.6],
    desc: '问天实验舱一侧太阳翼出现供电波动，需要出舱检查电池板表面并重新紧固连接器。',
    fact: '问天实验舱配置了两副大型柔性太阳翼，单翼展开长度超过 20 米。',
    action: '检查太阳翼面板并紧固连接器',
    duration: 2.4
  },
  {
    id: 'box',
    name: '舱外设备箱更换',
    pos: [-2.7, 0.5, -1.2],
    desc: '核心舱舱外设备箱指示灯异常，需要拆下旧设备箱并换上备用设备箱恢复供电。',
    fact: '舱外设备要承受零下 100 多摄氏度到零上 100 多摄氏度的剧烈温差。',
    action: '拆下旧设备箱并安装备用设备箱',
    duration: 2.6
  },
  {
    id: 'arm',
    name: '机械臂末端检查',
    pos: [4.2, 3.1, 5.7],
    desc: '核心舱机械臂末端执行器需要检查并复位，确保后续舱外搬运任务顺利进行。',
    fact: '核心舱机械臂展开长度约 10 米，能搬运 25 吨级的舱外载荷。',
    action: '检查机械臂末端执行器并复位',
    duration: 2.2
  },
  {
    id: 'payload',
    name: '实验载荷安装',
    pos: [-13.4, 2.8, 6.7],
    desc: '梦天实验舱载荷舱外的实验载荷尚未固定，需要完成锁紧并连接电缆。',
    fact: '梦天实验舱配置了多个舱外载荷接口，可开展舱外科学实验。',
    action: '锁紧载荷并连接电缆',
    duration: 2.6
  }
];

export const EVA_TASK_MAP: Record<string, EvaTaskDef> = {};
for (const item of EVA_TASKS) {
  EVA_TASK_MAP[item.id] = item;
}
