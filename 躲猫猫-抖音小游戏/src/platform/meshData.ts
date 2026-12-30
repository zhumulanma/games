import * as THREE from 'three';

/** 由 Blender 导出脚本生成的压缩网格部件元数据 */
export interface ModelPartData {
  joint: string;
  material: string;
  vertices: number;
  triangles: number;
  data: string;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < B64_CHARS.length; i++) B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;

function b64Value(code: number): number {
  if (code >= 128) return 0;
  const v = B64_LOOKUP[code];
  return v < 0 ? 0 : v;
}

/** 手动解码 base64，避免依赖小游戏环境里不一定存在的 atob */
function decodeBase64(str: string): Uint8Array {
  const len = str.length;
  let pad = 0;
  if (len > 0 && str.charCodeAt(len - 1) === 61) pad++;
  if (len > 1 && str.charCodeAt(len - 2) === 61) pad++;
  const out = new Uint8Array(((len * 3) >> 2) - pad);
  let o = 0;
  for (let i = 0; i < len; i += 4) {
    const c0 = b64Value(str.charCodeAt(i));
    const c1 = b64Value(str.charCodeAt(i + 1));
    const c2 = b64Value(str.charCodeAt(i + 2));
    const c3 = b64Value(str.charCodeAt(i + 3));
    const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

const geometryCache = new Map<string, THREE.BufferGeometry>();

/**
 * 解码一个部件为 BufferGeometry。
 * 二进制布局：u32 顶点数, u32 索引数, float32 位置, int8 法线, u16 归一化 UV, u16 索引。
 * 同一份数据在多个实例间共享几何体，避免重复解码与显存占用。
 */
export function getModelGeometry(part: ModelPartData): THREE.BufferGeometry {
  const cached = geometryCache.get(part.data);
  if (cached) return cached;

  const bytes = decodeBase64(part.data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vertexCount = view.getUint32(0, true);
  const indexCount = view.getUint32(4, true);
  let off = 8;

  const positions = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount * 3; i++) positions[i] = view.getFloat32(off + i * 4, true);
  off += vertexCount * 12;

  const normals = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    normals[i * 3] = view.getInt8(off + i * 4) / 127;
    normals[i * 3 + 1] = view.getInt8(off + i * 4 + 1) / 127;
    normals[i * 3 + 2] = view.getInt8(off + i * 4 + 2) / 127;
  }
  off += vertexCount * 4;

  const uvs = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount * 2; i++) uvs[i] = view.getUint16(off + i * 2, true) / 65535;
  off += vertexCount * 4;

  const indices = new Uint16Array(indexCount);
  for (let i = 0; i < indexCount; i++) indices[i] = view.getUint16(off + i * 2, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  geometryCache.set(part.data, geo);
  return geo;
}
