/**
 * 纯 Node 自检（不需要浏览器）：
 *   node scripts/check.mjs  或  npm run check
 *
 * 检查：
 *   1. 点阵 / 网格数据全部有限、法线是单位向量
 *   2. 写实解剖清单：牙列 16+16、肋骨 12 对、肋软骨 10 对、腰椎 5、腕骨 8×2、
 *      掌骨 5×2、指骨 14×2、胸骨 3 部分、髂骨 / 骶骨 / 尾骨……
 *   3. 所有正面骨骼点都落在皮肤网格里（光标放在骨架上一定能找到三角面）
 *   4. 三角面没有退化、七个部位齐全
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { buildSkeleton } from '../src/skeleton/index.js';
import { buildSkinMesh } from '../src/skin/mesh.js';
import { buildTattooMap, buildTattooNeighbors, TATTOOS } from '../src/content/tattoos.js';
import { pointInTri } from '../src/core/math.js';
import { facetLch, oklchToRgb, relativeLuma } from '../src/core/color.js';
import { WORKS } from '../src/content/works.js';

let failed = false;
const fail = (msg) => {
  failed = true;
  console.error('FAIL  ' + msg);
};
const ok = (msg) => console.log('ok    ' + msg);

/* ---------- 1. 骷髅点阵 ---------- */
const { dots, bounds, anatomy } = buildSkeleton(CONFIG);
let bad = 0;
for (const d of dots) {
  const vals = [d.x, d.y, d.z, d.nx, d.ny, d.nz, d.r, d.a, d.delay];
  if (vals.some((v) => !Number.isFinite(v))) bad++;
  if (Math.abs(Math.hypot(d.nx, d.ny, d.nz) - 1) > 1e-6) bad++;
  if (d.delay < 0) bad++;
}
if (bad) fail(`点阵里有 ${bad} 个非法点`);
else ok(`骷髅 ${dots.length} 颗点，全部有限、法线归一化`);

const cam = CONFIG.camera;
const h = bounds.maxY - bounds.minY;
const w = bounds.maxX - bounds.minX;
const pivotY = (bounds.minY + bounds.maxY) / 2;
if (h < 1.5 || h > 2.6 || w < 1.0 || w > 3.6) {
  fail(`模型包围盒异常：高 ${h.toFixed(3)} · 宽 ${w.toFixed(3)}`);
} else {
  ok(
    `模型包围盒 高 ${h.toFixed(3)} · 宽 ${w.toFixed(3)}（手臂张开 ${CONFIG.pose.spreadDeg}°，中心 y=${pivotY.toFixed(3)}）`,
  );
}

/* ---------- 2. 写实解剖数量 ---------- */
const tags = new Set(dots.map((d) => d.tag));
const hasTag = (t) => tags.has(t);
const countTags = (re) => [...tags].filter((t) => re.test(t)).length;

const checks = [];
const need = (cond, msg) => checks.push([cond, msg]);
need(anatomy.ribs === 12 && anatomy.trueRibs === 7 && anatomy.falseRibs === 3 && anatomy.floatingRibs === 2, '肋骨 12 对 = 真肋 7 + 假肋 3 + 浮肋 2');
need([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].every((i) => hasTag(`rib${i}`)) && countTags(/^rib\d+$/) === 12, '12 对肋骨每对都有独立 tag');
need(countTags(/^cartilage\d+$/) === 10, '肋软骨 10 对（1–7 接胸骨，8–10 汇入肋弓）');
need(['manubrium', 'sternumBody', 'xiphoid'].every(hasTag), '胸骨：胸骨柄 / 胸骨体 / 剑突');
need(['cervical4', 'cervical5', 'cervical6', 'cervical7'].every(hasTag) && anatomy.cervical === 7, '颈椎 7（C1–C3 隐藏于下颌后，C4–C7 可见）');
need(hasTag('thoracic1') && anatomy.thoracic === 12, '胸椎 12（T1 可见，T2–T12 隐藏于胸骨 / 肋骨后）');
need(countTags(/^lumbar[1-5]$/) === 5, '腰椎 5（L1–L5）');
need(anatomy.sacrumFused === 5 && hasTag('sacrum') && hasTag('coccyx'), '骶骨 5 块融合 + 尾骨');
need(countTags(/^toothU\d+$/) === 16 && countTags(/^toothL\d+$/) === 16, '牙列：上颌 16 颗 + 下颌 16 颗');
need(hasTag('clavicle') && hasTag('scapula'), '锁骨 + 肩胛骨');
need(['humerus', 'ulna', 'radius'].every(hasTag), '肱骨 / 尺骨 / 桡骨');
need(countTags(/^carpalL\d+$/) === 8 && countTags(/^carpalR\d+$/) === 8, '腕骨 8 × 2');
need(countTags(/^metaL\d+$/) === 5 && countTags(/^metaR\d+$/) === 5, '掌骨 5 × 2');
need(countTags(/^phalanxL\d+$/) === 14 && countTags(/^phalanxR\d+$/) === 14, '指骨 14 × 2（拇指 2 节 + 四指各 3 节）');
need(hasTag('hipBoneL') && hasTag('hipBoneR') && hasTag('acetabulumRimL') && hasTag('obturatorRimR'), '髋骨 2（髋臼 / 闭孔 / 髂嵴）');
for (const [cond, msg] of checks) {
  if (cond) ok('解剖：' + msg);
  else fail('解剖：' + msg);
}

/* ---------- 3. 皮肤网格 ---------- */
const mesh = buildSkinMesh(CONFIG);
const partCount = {};
let tiny = 0;
let badN = 0;
for (const f of mesh.faces) {
  partCount[f.part] = (partCount[f.part] || 0) + 1;
  if (Math.abs(Math.hypot(f.nx, f.ny, f.nz) - 1) > 1e-4) badN++;
  const P = mesh.vertices;
  const ax = P[f.a * 3], ay = P[f.a * 3 + 1], az = P[f.a * 3 + 2];
  const bx = P[f.b * 3], by = P[f.b * 3 + 1], bz = P[f.b * 3 + 2];
  const cx = P[f.c * 3], cy = P[f.c * 3 + 1], cz = P[f.c * 3 + 2];
  const e1 = [bx - ax, by - ay, bz - az];
  const e2 = [cx - ax, cy - ay, cz - az];
  const area =
    0.5 *
    Math.hypot(
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    );
  if (area < 1e-5) tiny++;
}
if (badN) fail(`有 ${badN} 个面法线不是单位向量`);
if (tiny) fail(`有 ${tiny} 个退化三角面`);
for (const p of ['head', 'neck', 'torso', 'armL', 'armR', 'handL', 'handR']) {
  if (!partCount[p]) fail(`缺少部位 ${p}`);
}
if (!badN && !tiny) {
  ok(
    `皮肤网格 ${mesh.faces.length} 个三角面 / ${mesh.vertexCount} 个顶点（${Object.entries(partCount)
      .map(([k, v]) => `${k}:${v}`)
      .join(' ')}）`,
  );
}

/* ---------- 3b. 纹身三角面映射 ---------- */
const tattooMap = buildTattooMap(mesh);
const expectedTattooFaces = [10, 13, 20]; // 蝶 / 荆棘 / 鱼群
let tattooBad = 0;
const seenTattooFaces = new Set();
for (let ti = 0; ti < TATTOOS.length; ti++) {
  const faces = tattooMap.tattooFaces[ti];
  if (faces.length !== expectedTattooFaces[ti]) {
    fail(`纹身 ${TATTOOS[ti].key} 三角面数 ${faces.length} ≠ 预期 ${expectedTattooFaces[ti]}`);
    tattooBad++;
  }
  for (const id of faces) {
    if (seenTattooFaces.has(id)) {
      fail(`三角面 ${id} 被分配给了多个纹身`);
      tattooBad++;
    }
    seenTattooFaces.add(id);
    if (tattooMap.faceToTattoo[id] !== ti) tattooBad++;
    const uv = tattooMap.faceUV[id];
    if (!uv || uv.length !== 6 || uv.some((v) => !Number.isFinite(v))) tattooBad++;
  }
}
if (tattooBad) fail(`纹身映射有 ${tattooBad} 处问题`);
else {
  ok(
    `纹身映射 ${TATTOOS.map((tt, ti) => `${tt.key}:${tattooMap.tattooFaces[ti].length}面`).join(' / ')}，` +
      'UV 全部有限、无重复分配',
  );
}

/* ---------- 3c. 彩色分面皮肤：去掉色相后的灰度仍由 tone 决定 ---------- */
const pal = CONFIG.colors.skin;
const skinCfg = CONFIG.skin;
let palBad = 0;
let prevMaxLuma = -1;
const toneSteps = [0, 0.25, 0.5, 0.75, 1];
for (const tone of toneSteps) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let m = 0; m <= 1.0001; m += 0.05) {
    for (const cm of [1 - skinCfg.chromaJitter, 1, 1 + skinCfg.chromaJitter]) {
      const lch = facetLch(tone, m, cm, pal);
      const y = relativeLuma(oklchToRgb(lch.L, lch.C, lch.H));
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  }
  // 同一 tone 下不同色相 / 彩度的灰度差要小（保持 poly 明暗结构）
  if (hi - lo > 0.05) {
    fail(`tone=${tone} 不同色相的亮度差过大：${(hi - lo).toFixed(3)}`);
    palBad++;
  }
  if (lo <= prevMaxLuma) {
    fail(`tone=${tone} 灰度没有随 tone 递增（${lo.toFixed(3)} <= ${prevMaxLuma.toFixed(3)}）`);
    palBad++;
  }
  prevMaxLuma = hi;
}
const coolRgb = oklchToRgb(...Object.values(facetLch(0.5, 0, 1, pal)).slice(0, 3));
const warmRgb = oklchToRgb(...Object.values(facetLch(0.5, 1, 1, pal)).slice(0, 3));
if (!(coolRgb[2] > coolRgb[0] && warmRgb[0] > warmRgb[2])) {
  fail('皮肤色板冷 / 暖端色谱异常（应为蓝紫 ↔ 粉）');
  palBad++;
}
if (!palBad) {
  ok(
    `彩色分面皮肤：同一 tone 下色相 / 彩度引起的亮度差 ≤ 0.05，灰度随 tone 严格递增；` +
      `蓝紫 ${JSON.stringify(coolRgb)} ↔ 粉 ${JSON.stringify(warmRgb)}`,
  );
}

/* ---------- 3d. 纹身墨稿 PNG 资源 ---------- */
const artDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/content/art');
let artBad = 0;
for (const tt of TATTOOS) {
  const file = path.join(artDir, `${tt.key}.png`);
  if (!fs.existsSync(file) || fs.statSync(file).size < 2000) {
    fail(`缺少纹身墨稿资源：${file}`);
    artBad++;
  }
}
if (!artBad) ok(`纹身墨稿资源齐全：${TATTOOS.map((tt) => `${tt.key}.png`).join(' / ')}`);

// 第二层级皮肤岛：带该纹身的三角面 + 共边相邻两圈三角面
const neighbors = buildTattooNeighbors(mesh, tattooMap);
let nbBad = 0;
for (let ti = 0; ti < neighbors.length; ti++) {
  const nb = neighbors[ti];
  const core = new Set(nb.core);
  const r1 = new Set(nb.ring1);
  const r2 = new Set(nb.ring2);
  const all = new Set(nb.all);
  if (nb.core.length !== tattooMap.tattooFaces[ti].length) nbBad++;
  if (nb.ring1.length < 1 || nb.ring2.length < 1) nbBad++;
  if ([...r1].some((id) => core.has(id))) nbBad++;
  if ([...r2].some((id) => core.has(id) || r1.has(id))) nbBad++;
  if (all.size !== nb.core.length + nb.ring1.length + nb.ring2.length) nbBad++;
  if (nb.ring.length !== nb.ring1.length + nb.ring2.length) nbBad++;
  if (nb.all.some((id) => !mesh.faces[id])) nbBad++;
}
if (nbBad) fail(`纹身邻接皮肤岛有 ${nbBad} 处问题`);
else ok(`第二层级皮肤岛（核心+两圈）：${TATTOOS.map((tt, ti) => `${tt.key}:${neighbors[ti].core.length}+${neighbors[ti].ring1.length}+${neighbors[ti].ring2.length}`).join(' / ')}`);

/* ---------- 4. 正面骨骼点必须被某个正面三角面盖住 ---------- */
function coverage(yaw, pitch) {
  const s = 330;
  const cx = 720;
  const cy = 432;
  const camDist = cam.camDist;
  const focal = s * camDist;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const P = mesh.vertices;
  const sx = new Float32Array(mesh.vertexCount);
  const sy = new Float32Array(mesh.vertexCount);
  const wx = new Float32Array(mesh.vertexCount);
  const wy = new Float32Array(mesh.vertexCount);
  const wz = new Float32Array(mesh.vertexCount);
  for (let i = 0; i < mesh.vertexCount; i++) {
    const x = P[i * 3];
    const y = P[i * 3 + 1] - pivotY;
    const z = P[i * 3 + 2];
    const x1 = x * cosY + z * sinY;
    const z1 = -x * sinY + z * cosY;
    const y2 = y * cosP - z1 * sinP;
    const z2 = y * sinP + z1 * cosP;
    const k = focal / (camDist - z2);
    wx[i] = x1; wy[i] = y2; wz[i] = z2;
    sx[i] = cx + x1 * k;
    sy[i] = cy - y2 * k;
  }
  const front = [];
  for (const f of mesh.faces) {
    const nx1 = f.nx * cosY + f.nz * sinY;
    const nz1 = -f.nx * sinY + f.nz * cosY;
    const ny2 = f.ny * cosP - nz1 * sinP;
    const nz2 = f.ny * sinP + nz1 * cosP;
    const mx = (wx[f.a] + wx[f.b] + wx[f.c]) / 3;
    const my = (wy[f.a] + wy[f.b] + wy[f.c]) / 3;
    const mz = (wz[f.a] + wz[f.b] + wz[f.c]) / 3;
    const vx = -mx, vy = -my, vz = camDist - mz;
    const vl = Math.hypot(vx, vy, vz) || 1;
    if ((nx1 * vx + ny2 * vy + nz2 * vz) / vl > 0.004) front.push(f);
  }
  let total = 0;
  let miss = 0;
  const missedParts = {};
  for (const d of dots) {
    const yy = d.y - pivotY;
    const x1 = d.x * cosY + d.z * sinY;
    const z1 = -d.x * sinY + d.z * cosY;
    const y2 = yy * cosP - z1 * sinP;
    const z2 = yy * sinP + z1 * cosP;
    const nx1 = d.nx * cosY + d.nz * sinY;
    const nz1 = -d.nx * sinY + d.nz * cosY;
    const ny2 = d.ny * cosP - nz1 * sinP;
    const nz2 = d.ny * sinP + nz1 * cosP;
    const vx = -x1, vy = -y2, vz = camDist - z2;
    const vl = Math.hypot(vx, vy, vz) || 1;
    if ((nx1 * vx + ny2 * vy + nz2 * vz) / vl < 0.02) continue;
    total++;
    const k = focal / (camDist - z2);
    const px = cx + x1 * k;
    const py = cy - y2 * k;
    let hit = false;
    for (const f of front) {
      const ax = sx[f.a], ay = sy[f.a];
      const bx = sx[f.b], by = sy[f.b];
      const ccx = sx[f.c], ccy = sy[f.c];
      if (px < Math.min(ax, bx, ccx) - 1 || px > Math.max(ax, bx, ccx) + 1) continue;
      if (py < Math.min(ay, by, ccy) - 1 || py > Math.max(ay, by, ccy) + 1) continue;
      if (pointInTri(px, py, ax, ay, bx, by, ccx, ccy)) {
        hit = true;
        break;
      }
    }
    if (!hit) {
      miss++;
      missedParts[d.part] = (missedParts[d.part] || 0) + 1;
    }
  }
  return { total, miss, missedParts };
}

// [yaw, pitch, 允许的漏点比例] —— 正面 / 背面严格 0.4%；正侧面（±90°）轮廓极窄，允许 1%
const poses = [
  [0, 0, 0.004],
  [0.17, 0.05, 0.004],
  [-0.17, 0.05, 0.004],
  [0.17, -0.05, 0.004],
  [-0.17, -0.05, 0.004],
  [Math.PI, 0, 0.004],
  [Math.PI, 0.05, 0.004],
  [Math.PI / 2, 0.03, 0.01],
  [-Math.PI / 2, 0.03, 0.01],
];
for (const [yaw, pitch, tol] of poses) {
  const { total, miss, missedParts } = coverage(yaw, pitch);
  if (miss / total > tol) {
    fail(
      `yaw=${yaw} pitch=${pitch}：${miss}/${total} 颗正面骨骼点落在皮肤网格外（${JSON.stringify(missedParts)}）`,
    );
  } else {
    ok(`覆盖检查 yaw=${yaw.toFixed(2)} pitch=${pitch.toFixed(2)}：正面点 ${total}，漏 ${miss}`);
  }
}

/* ---------- 作品影像（第二层级左下回忆相册） ---------- */
{
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let mediaCount = 0;
  let mediaBad = 0;
  const kinds = { image: 0, video: 0 };
  for (const work of Object.values(WORKS)) {
    const list = Array.isArray(work.media) ? work.media : [];
    for (const m of list) {
      mediaCount++;
      const kindOk = m.type === 'image' || m.type === 'video';
      if (kindOk) kinds[m.type]++;
      const checkFile = (rel) => {
        if (typeof rel !== 'string' || !rel.length) return false;
        const fp = path.join(root, 'public', rel.replace(/^\//, ''));
        return fs.existsSync(fp) && fs.statSync(fp).size > 1000;
      };
      if (!kindOk || !checkFile(m.src)) {
        mediaBad++;
        fail(`作品影像配置异常：${work.id} ${m.type} ${m.src}`);
      }
      if (m.type === 'video' && !checkFile(m.poster)) {
        mediaBad++;
        fail(`视频封面缺失：${work.id} ${m.poster}`);
      }
    }
  }
  if (!mediaBad) {
    ok(`作品影像：${Object.keys(WORKS).length} 件作品，共 ${mediaCount} 项（图片 ${kinds.image} / 视频 ${kinds.video}），资源文件均存在`);
  }

  // 第二层级完善：作品介绍 caseStudy 的配图 / 主图资源检查
  let caseCount = 0;
  let caseBad = 0;
  for (const work of Object.values(WORKS)) {
    const cs = work.caseStudy;
    if (!cs) continue;
    const items = [];
    if (cs.hero) items.push(cs.hero);
    for (const sec of cs.sections || []) {
      for (const m of sec.media || []) items.push(m);
      for (const m of sec.mediaAfter || []) items.push(m);
    }
    for (const m of items) {
      caseCount++;
      const rel = m && m.src;
      const fp = typeof rel === 'string' ? path.join(root, 'public', rel.replace(/^\//, '')) : '';
      if (!fp || !fs.existsSync(fp) || fs.statSync(fp).size < 1000) {
        caseBad++;
        fail(`作品介绍配图缺失：${work.id} ${rel}`);
      }
    }
  }
  if (!caseBad) {
    ok(`作品介绍 caseStudy 配图：${caseCount} 张，资源文件均存在`);
  }
}

if (failed) process.exit(1);
console.log('\n全部通过。');
