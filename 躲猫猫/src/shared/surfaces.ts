/** 可站立表面（平台）元数据，单机与服务端共用 */

export type Tier = 'low' | 'mid' | 'high';

export interface StaticPlatform {
  id: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  top: number;
  bottom: number;
  tier: Tier;
  /** 是否允许刷新毛线（窄桥面等不希望堆资源的平台设为 false） */
  yarnAllowed: boolean;
}

export function tierForTop(top: number): Tier {
  if (top < 1.0) return 'low';
  if (top < 1.6) return 'mid';
  return 'high';
}

export function weightedPickPlatform(
  platforms: readonly StaticPlatform[],
  weights: Record<Tier, number>,
  random = Math.random,
): StaticPlatform | null {
  let total = 0;
  for (const p of platforms) total += weights[p.tier] ?? 1;
  if (total <= 0) return platforms.length > 0 ? platforms[0] : null;
  let r = random() * total;
  for (const p of platforms) {
    r -= weights[p.tier] ?? 1;
    if (r <= 0) return p;
  }
  return platforms[platforms.length - 1] ?? null;
}
