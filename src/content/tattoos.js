/**
 * 纹身数据 & 三角面映射。
 *
 * 三个纹身对应 ref-tattoo/Task-tattoo.md 与 MyTattoos 里的参考：
 *   01 butterfly 后背 + 颈根中间：蝴蝶（左翅海浪，右翅蛛网）
 *   02 thorns    左上臂最上边、面向身体左侧：荆棘
 *   03 fish      左上臂上侧、荆棘下方、面向身体前侧：三扇窗里的鱼群
 *
 * 每个纹身占据皮肤网格上一组连续的三角面；鼠标落在其中任意一个三角面时，
 * 这一组三角面全部亮起，并把墨稿按三角面纹理坐标贴上去（见 scene.js）。
 */

import { TATTOO_ART_SIZE } from './tattooArt.js';
import { armCenterAt } from '../skin/mesh.js';

export const TATTOOS = [
  {
    id: 0,
    key: 'butterfly',
    no: '01',
    name: 'Butterfly',
    en: 'BUTTERFLY',
    location: 'Center of the upper back & neck',
    pattern: 'Curling ocean waves · spider web',
    line: 'Sea on the left wing, web on the right.',
    workKey: 'flutter',
    w: TATTOO_ART_SIZE.butterfly.w,
    h: TATTOO_ART_SIZE.butterfly.h,
    // 模型坐标 → 墨稿像素坐标（背面平面 x/y）
    bounds: { x0: -0.135, x1: 0.135, y0: 0.32, y1: 0.49 },
    margin: 0.15,
    accept(f, orig) {
      if (f.part !== 'torso') return false;
      return centroidZ(f, orig) < -0.04;
    },
    toUV(x, y) {
      // 从背面看模型 x 轴在屏幕上是镜像的：把墨稿左右翻转，让海浪翅在观众左侧、蛛网翅在右侧
      return [((0.135 - x) / 0.27) * this.w, ((0.49 - y) / 0.17) * this.h];
    },
  },
  {
    id: 1,
    key: 'thorns',
    no: '02',
    name: 'Thorns',
    en: 'THORNS',
    location: 'Top of the left upper arm · outer side',
    pattern: 'Intertwined thorny branches & sharp spikes',
    line: 'Twisting around, yet growing outward.',
    workKey: 'pending',
    w: TATTOO_ART_SIZE.thorns.w,
    h: TATTOO_ART_SIZE.thorns.h,
    // 自然下垂的臂部局部坐标：y 沿手臂，u = z - 中心 z（0 = 正外侧，+ 偏前侧）
    // 区域放在上臂最上边的外侧偏前：正面能看到整条，转到身体左侧看更完整
    bounds: { u0: 0.018, u1: 0.112, y0: 0.16, y1: 0.36 },
    margin: 0.12,
    accept(f, orig) {
      if (f.part !== 'armL') return false;
      const c = origCentroid(f, orig);
      const at = armCenterAt(c.y);
      if (c.y < 0.13 || c.y > 0.39) return false;
      return c.x - at.cx > 0.02 && f.nz > -0.05; // 外侧（面向身体左方），偏前朝外的一圈
    },
    toUV(x, y, z) {
      const at = armCenterAt(y);
      const u = z - at.cz;
      return [((u - 0.018) / 0.094) * this.w, ((0.36 - y) / 0.2) * this.h];
    },
  },
  {
    id: 2,
    key: 'fish',
    no: '03',
    name: 'School of Fish',
    en: 'FISH',
    location: 'Left upper arm · below the thorns · front side',
    pattern: 'Three vertical windows — line, solid & dotted fish',
    line: 'Three windows, one swimming room.',
    workKey: 'ocean',
    w: TATTOO_ART_SIZE.fish.w,
    h: TATTOO_ART_SIZE.fish.h,
    bounds: { u0: -0.08, u1: 0.08, y0: -0.09, y1: 0.12 },
    margin: 0.1,
    accept(f, orig) {
      if (f.part !== 'armL') return false;
      const c = origCentroid(f, orig);
      const at = armCenterAt(c.y);
      if (c.y < -0.12 || c.y > 0.15) return false;
      return c.z - at.cz > 0.025; // 前侧
    },
    toUV(x, y, z) {
      const at = armCenterAt(y);
      const u = x - at.cx;
      return [((u + 0.08) / 0.16) * this.w, ((0.12 - y) / 0.21) * this.h];
    },
  },
];

function origCentroid(f, orig) {
  return {
    x: (orig[f.a * 3] + orig[f.b * 3] + orig[f.c * 3]) / 3,
    y: (orig[f.a * 3 + 1] + orig[f.b * 3 + 1] + orig[f.c * 3 + 1]) / 3,
    z: (orig[f.a * 3 + 2] + orig[f.b * 3 + 2] + orig[f.c * 3 + 2]) / 3,
  };
}

function centroidZ(f, orig) {
  return (orig[f.a * 3 + 2] + orig[f.b * 3 + 2] + orig[f.c * 3 + 2]) / 3;
}

/**
 * 为皮肤网格建立纹身映射：
 *   faceToTattoo[i] = 纹身下标（-1 表示没有纹身）
 *   faceUV[i] = [u0,v0,u1,v1,u2,v2]（对应 face.a/b/c 在墨稿画布上的像素坐标）
 *   tattooFaces[t] = 属于纹身 t 的三角面下标列表
 */
export function buildTattooMap(mesh) {
  const F = mesh.faces.length;
  const orig = mesh.origVertices;
  const faceToTattoo = new Int16Array(F).fill(-1);
  const faceUV = new Array(F).fill(null);
  const tattooFaces = TATTOOS.map(() => []);

  for (let ti = 0; ti < TATTOOS.length; ti++) {
    const tt = TATTOOS[ti];
    for (let i = 0; i < F; i++) {
      const f = mesh.faces[i];
      if (faceToTattoo[i] >= 0) continue;
      if (!tt.accept(f, orig)) continue;
      const va = [orig[f.a * 3], orig[f.a * 3 + 1], orig[f.a * 3 + 2]];
      const vb = [orig[f.b * 3], orig[f.b * 3 + 1], orig[f.b * 3 + 2]];
      const vc = [orig[f.c * 3], orig[f.c * 3 + 1], orig[f.c * 3 + 2]];
      const ua = tt.toUV(va[0], va[1], va[2]);
      const ub = tt.toUV(vb[0], vb[1], vb[2]);
      const uc = tt.toUV(vc[0], vc[1], vc[2]);
      const cu = (ua[0] + ub[0] + uc[0]) / 3;
      const cv = (ua[1] + ub[1] + uc[1]) / 3;
      const mx = tt.w * (tt.margin || 0.1);
      const my = tt.h * (tt.margin || 0.1);
      if (cu < -mx || cu > tt.w + mx || cv < -my || cv > tt.h + my) continue;
      faceToTattoo[i] = ti;
      faceUV[i] = [ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]];
      tattooFaces[ti].push(i);
    }
  }

  return { faceToTattoo, faceUV, tattooFaces };
}


/**
 * 第二层级皮肤层（ToBeRevised 第三步 1.2）：为每个纹身计算
 * = 带该纹身的三角面 + 与之共边相连的邻近两圈三角面。
 * 返回 [{ core, ring1, ring2, ring: ring1+ring2, all: core+ring }, ...]，下标与 TATTOOS 一致。
 */
export function buildTattooNeighbors(mesh, tattooMap) {
  const faces = mesh.faces;
  const F = faces.length;
  const edgeKey = (a, b) => (a < b ? a * 1000003 + b : b * 1000003 + a);
  const edgeMap = new Map();
  for (let i = 0; i < F; i++) {
    const f = faces[i];
    for (const [a, b] of [
      [f.a, f.b],
      [f.b, f.c],
      [f.c, f.a],
    ]) {
      const k = edgeKey(a, b);
      let arr = edgeMap.get(k);
      if (!arr) {
        arr = [];
        edgeMap.set(k, arr);
      }
      arr.push(i);
    }
  }
  const edgeNeighbors = (id) => {
    const f = faces[id];
    const out = [];
    for (const [a, b] of [
      [f.a, f.b],
      [f.b, f.c],
      [f.c, f.a],
    ]) {
      const arr = edgeMap.get(edgeKey(a, b));
      if (!arr) continue;
      for (const nb of arr) if (nb !== id) out.push(nb);
    }
    return out;
  };
  const sets = [];
  for (let ti = 0; ti < tattooMap.tattooFaces.length; ti++) {
    const core = tattooMap.tattooFaces[ti];
    const coreSet = new Set(core);
    const ring1Set = new Set();
    for (const id of core) {
      for (const nb of edgeNeighbors(id)) {
        if (!coreSet.has(nb)) ring1Set.add(nb);
      }
    }
    const ring2Set = new Set();
    for (const id of ring1Set) {
      for (const nb of edgeNeighbors(id)) {
        if (!coreSet.has(nb) && !ring1Set.has(nb)) ring2Set.add(nb);
      }
    }
    const ring1 = [...ring1Set].sort((a, b) => a - b);
    const ring2 = [...ring2Set].sort((a, b) => a - b);
    const ring = [...ring1, ...ring2];
    const all = [...core, ...ring];
    sets.push({ core: [...core], ring1, ring2, ring, all });
  }
  return sets;
}
