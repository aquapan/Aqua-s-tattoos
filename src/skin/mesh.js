/**
 * 皮肤三角网格（纯数据，不碰 DOM）。
 *
 * 为什么不是平面的三角形贴图：
 *   我们按“人体模型”来拆——头、颈、躯干、左右手臂、手掌、手指都是绕轴线的 3D 曲面，
 *   曲面先被经纬网格切成四边形，再沿对角线（交替方向）+ 顶点抖动切成
 *   大小形状不一的三角面。每个面有自己的 3D 法线、深度和部位名。
 *   所以光标落到哪里、哪个面朝前、它的明暗和透视，都由真实曲面决定。
 *
 * 第二层（纹身）只需要在 faces 上按 part / 位置标记“哪些面属于同一个纹身”。
 *
 * 部位命名按身体自己的左右：armL / handL = 观众右侧；armR / handR = 观众左侧。
 *
 * 返回：
 *   { vertices: Float32Array(x,y,z...), faces: [{ id, a, b, c, part, nx,ny,nz, cx,cy,cz }], vertexCount }
 */

import { TAU, cross3, dot3, normalize3, smoothstep } from '../core/math.js';
import {
  forearmWeight,
  getArmPose,
  poseForePoint,
  poseForeVec,
  poseUpperPoint,
  poseUpperVec,
} from '../core/armpose.js';
import { makeRng } from '../core/rng.js';
import { makeProfile } from '../skeleton/primitives.js';

// 躯干轮廓（y 从下往上）：[y, 半宽, 半深, z 中心]
const TORSO_ROWS = [
  [-0.88, 0.05, 0.045, 0.0],
  [-0.85, 0.18, 0.13, 0.0],
  [-0.8, 0.27, 0.18, 0.0],
  [-0.72, 0.315, 0.2, 0.0],
  [-0.62, 0.335, 0.206, 0.004],
  [-0.52, 0.336, 0.202, 0.004],
  [-0.42, 0.32, 0.188, 0.002],
  [-0.33, 0.296, 0.173, 0.0],
  [-0.24, 0.28, 0.162, -0.004],
  [-0.16, 0.278, 0.162, -0.006],
  [-0.08, 0.292, 0.174, -0.002],
  [0.0, 0.316, 0.19, 0.004],
  [0.1, 0.342, 0.207, 0.01],
  [0.2, 0.356, 0.218, 0.012],
  [0.3, 0.358, 0.21, 0.008],
  [0.36, 0.38, 0.212, 0.008],
  [0.41, 0.405, 0.208, 0.006],
  [0.445, 0.408, 0.208, 0.004],
  [0.47, 0.412, 0.2, 0.004],
  [0.49, 0.385, 0.19, 0.002],
  [0.512, 0.23, 0.145, 0.0],
];

// 头部轮廓（包住头骨 + 下颌 + 软组织）
const HEAD_ROWS = [
  [0.572, 0.03, 0.035, 0.04],
  [0.592, 0.075, 0.083, 0.042],
  [0.622, 0.108, 0.115, 0.036],
  [0.662, 0.128, 0.136, 0.028],
  [0.708, 0.143, 0.151, 0.021],
  [0.754, 0.156, 0.168, 0.014],
  [0.795, 0.164, 0.178, 0.009],
  [0.835, 0.17, 0.19, 0.004],
  [0.88, 0.172, 0.196, -0.002],
  [0.925, 0.17, 0.198, -0.006],
  [0.97, 0.163, 0.19, -0.009],
  [1.012, 0.134, 0.16, -0.011],
  [1.046, 0.1, 0.122, -0.012],
  [1.074, 0.045, 0.058, -0.012],
];

// 颈部
const NECK_ROWS = [
  [0.415, 0.128, 0.118, 0.006],
  [0.49, 0.113, 0.106, 0.0],
  [0.56, 0.106, 0.1, -0.004],
  [0.66, 0.115, 0.108, 0.01],
];

// 手臂：[y, 中心 x, 中心 z, 半宽, 半深]（右侧；左侧镜像）
const ARM_ROWS = [
  [-0.78, 0.426, 0.103, 0.06, 0.05],
  [-0.72, 0.425, 0.098, 0.06, 0.052],
  [-0.62, 0.42, 0.087, 0.055, 0.049],
  [-0.5, 0.414, 0.07, 0.062, 0.056],
  [-0.38, 0.407, 0.052, 0.07, 0.064],
  [-0.27, 0.403, 0.034, 0.075, 0.07],
  [-0.16, 0.404, 0.026, 0.072, 0.068],
  [-0.06, 0.405, 0.022, 0.074, 0.07],
  [0.06, 0.405, 0.018, 0.082, 0.078],
  [0.16, 0.4, 0.014, 0.094, 0.089],
  [0.26, 0.392, 0.01, 0.106, 0.101],
  [0.34, 0.382, 0.007, 0.116, 0.11],
  [0.4, 0.365, 0.005, 0.125, 0.119],
  [0.445, 0.335, 0.002, 0.124, 0.117],
  [0.478, 0.275, 0.0, 0.1, 0.095],
];

// 手掌（腕 → 掌骨 → 掌指关节）：[y, 中心 x, 中心 z, 半宽, 半深]
const PALM_ROWS = [
  [-0.972, 0.438, 0.118, 0.056, 0.027],
  [-0.94, 0.437, 0.117, 0.065, 0.033],
  [-0.89, 0.434, 0.115, 0.072, 0.044],
  [-0.84, 0.431, 0.111, 0.068, 0.042],
  [-0.8, 0.429, 0.107, 0.06, 0.042],
  [-0.765, 0.426, 0.102, 0.054, 0.043],
];

// 手指皮肤：[y, u（相对腕中心的横向偏移）, z（相对腕中心）, 半径]（从指尖 → 手掌，y 递增）
const FINGER_SKIN = [
  // 拇指
  [
    [-1.016, 0.084, 0.036, 0.011],
    [-0.995, 0.0815, 0.0335, 0.013],
    [-0.965, 0.078, 0.0305, 0.0145],
    [-0.925, 0.071, 0.026, 0.016],
    [-0.895, 0.063, 0.0225, 0.0175],
  ],
  // 食指
  [
    [-1.096, 0.0398, 0.0305, 0.0105],
    [-1.07, 0.039, 0.027, 0.012],
    [-1.05, 0.038, 0.0235, 0.0128],
    [-1.02, 0.0368, 0.0205, 0.0138],
    [-0.99, 0.036, 0.018, 0.0146],
    [-0.955, 0.035, 0.0145, 0.0156],
    [-0.922, 0.0338, 0.012, 0.0168],
  ],
  // 中指
  [
    [-1.118, 0.0105, 0.0305, 0.011],
    [-1.09, 0.0105, 0.027, 0.0125],
    [-1.066, 0.0105, 0.0235, 0.0133],
    [-1.03, 0.0105, 0.0195, 0.0145],
    [-0.99, 0.0105, 0.0155, 0.0155],
    [-0.955, 0.0105, 0.0125, 0.0166],
    [-0.922, 0.0105, 0.0105, 0.0176],
  ],
  // 无名指
  [
    [-1.088, -0.0197, 0.029, 0.0102],
    [-1.06, -0.018, 0.0255, 0.012],
    [-1.03, -0.0165, 0.021, 0.0132],
    [-1.0, -0.0147, 0.0175, 0.0142],
    [-0.96, -0.0132, 0.013, 0.0155],
    [-0.922, -0.0125, 0.0105, 0.0168],
  ],
  // 小指
  [
    [-1.043, -0.0452, 0.032, 0.0098],
    [-1.02, -0.043, 0.028, 0.0112],
    [-0.99, -0.0395, 0.024, 0.0125],
    [-0.96, -0.0372, 0.0205, 0.0135],
    [-0.93, -0.034, 0.016, 0.0145],
    [-0.902, -0.032, 0.014, 0.0158],
  ],
];

const HAND_W = { x: 0.426, y: -0.762, z: 0.1 };

/** 行表随 y 插值（rows 按 y 递增：[y, cx, cz, rx, rz]） */
function makeColumnTable(rows) {
  return function at(y) {
    if (y <= rows[0][0]) {
      const r = rows[0];
      return { y: r[0], cx: r[1], cz: r[2], rx: r[3], rz: r[4] };
    }
    const last = rows[rows.length - 1];
    if (y >= last[0]) {
      return { y: last[0], cx: last[1], cz: last[2], rx: last[3], rz: last[4] };
    }
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i];
      const b = rows[i + 1];
      if (y >= a[0] && y <= b[0]) {
        const t = smoothstep(0, 1, (y - a[0]) / (b[0] - a[0]));
        return {
          y,
          cx: a[1] + (b[1] - a[1]) * t,
          cz: a[2] + (b[2] - a[2]) * t,
          rx: a[3] + (b[3] - a[3]) * t,
          rz: a[4] + (b[4] - a[4]) * t,
        };
      }
    }
    return { y, cx: last[1], cz: last[2], rx: last[3], rz: last[4] };
  };
}

/** 自然下垂时手臂中心线（供纹身 UV 定位使用） */
const ARM_CENTER_TABLE = makeColumnTable(ARM_ROWS);
export function armCenterAt(y) {
  return ARM_CENTER_TABLE(y);
}

export function buildSkinMesh(cfg) {
  const rng = makeRng(cfg.seed + 131);
  const P = [];
  const faces = [];

  const addV = (x, y, z) => {
    P.push(x, y, z);
    return P.length / 3 - 1;
  };

  const addF = (ia, ib, ic, part, axisFn) => {
    const ax = P[ia * 3];
    const ay = P[ia * 3 + 1];
    const az = P[ia * 3 + 2];
    const bx = P[ib * 3];
    const by = P[ib * 3 + 1];
    const bz = P[ib * 3 + 2];
    const cx = P[ic * 3];
    const cy = P[ic * 3 + 1];
    const cz = P[ic * 3 + 2];

    const e1 = [bx - ax, by - ay, bz - az];
    const e2 = [cx - ax, cy - ay, cz - az];
    const n0 = cross3(e1, e2);
    if (Math.hypot(n0[0], n0[1], n0[2]) < 1e-9) return;

    const cen = [(ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3];
    const axis = axisFn(cen);
    const outward = [cen[0] - axis[0], cen[1] - axis[1], cen[2] - axis[2]];
    const n = normalize3(n0[0], n0[1], n0[2]);
    if (dot3(n, outward) < 0) {
      n[0] = -n[0];
      n[1] = -n[1];
      n[2] = -n[2];
    }

    faces.push({
      id: faces.length,
      a: ia,
      b: ib,
      c: ic,
      part,
      nx: n[0],
      ny: n[1],
      nz: n[2],
      cx: cen[0],
      cy: cen[1],
      cz: cen[2],
    });
  };

  function stitchGrid(grid, part, axisFn) {
    const rows = grid.length;
    const cols = grid[0].length;
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < cols; j++) {
        const a = grid[i][j];
        const b = grid[i][(j + 1) % cols];
        const c = grid[i + 1][j];
        const d = grid[i + 1][(j + 1) % cols];
        if ((i + j) & 1) {
          addF(a, b, d, part, axisFn);
          addF(a, d, c, part, axisFn);
        } else {
          addF(a, b, c, part, axisFn);
          addF(b, d, c, part, axisFn);
        }
      }
    }
  }

  /** 旋转体（头 / 颈 / 躯干）的三角网格；支持超椭圆截面 */
  function addLoftPart({ part, profile, y0, y1, rows, cols, thetaJitter, yJitter, radialJitter, exponent = 2 }) {
    const grid = [];
    const gap = (y1 - y0) / (rows - 1);
    const e = 2 / exponent;
    for (let i = 0; i < rows; i++) {
      const row = [];
      for (let j = 0; j < cols; j++) {
        const y = y0 + gap * i + (i > 0 && i < rows - 1 ? rng.jitter(yJitter * gap) : 0);
        const th = (TAU * (j + rng.jitter(thetaJitter))) / cols;
        const p = profile.at(y);
        const k = 1 + rng.jitter(radialJitter);
        const st = Math.sin(th);
        const ct = Math.cos(th);
        const sx = Math.sign(st) * Math.pow(Math.abs(st), e);
        const cz = Math.sign(ct) * Math.pow(Math.abs(ct), e);
        const x = p.w * k * sx;
        const z = p.zc + p.d * k * cz;
        row.push(addV(x, y, z));
      }
      grid.push(row);
    }
    const axisFn = (c) => [0, c[1], profile.at(c[1]).zc];
    stitchGrid(grid, part, axisFn);
  }

  /** 沿竖直轴线的柱状网格（手臂 / 手掌 / 手指）：rows 是 [y,cx,cz,rx,rz] 递增表 */
  function addColumnPart(part, rows, side, opts = {}) {
    const {
      cols = 10,
      yJitter = 0.012,
      thetaJitter = 0.28,
      radialJitter = 0.022,
      interpolate = true,
      exponent = 2,
    } = opts;
    const ex = 2 / exponent;
    const at = makeColumnTable(rows);
    const grid = [];
    for (let i = 0; i < rows.length; i++) {
      const base = interpolate ? at(rows[i][0]) : { cx: rows[i][1], cz: rows[i][2], rx: rows[i][3], rz: rows[i][4] };
      const row = [];
      for (let j = 0; j < cols; j++) {
        const y = rows[i][0] + (i > 0 && i < rows.length - 1 ? rng.jitter(yJitter) : 0);
        const th = (TAU * (j + rng.jitter(thetaJitter))) / cols;
        const q = interpolate ? at(y) : base;
        const k = 1 + rng.jitter(radialJitter);
        const st = Math.sin(th);
        const ct = Math.cos(th);
        const sx = Math.sign(st) * Math.pow(Math.abs(st), ex);
        const czv = Math.sign(ct) * Math.pow(Math.abs(ct), ex);
        const x = side * (q.cx + q.rx * k * sx);
        const z = q.cz + q.rz * k * czv;
        row.push(addV(x, y, z));
      }
      grid.push(row);
    }
    const axisFn = (c) => {
      const q = interpolate ? at(c[1]) : { cx: rows[0][1], cz: rows[0][2] };
      return [side * q.cx, c[1], q.cz];
    };
    stitchGrid(grid, part, axisFn);
  }

  /* ---------- 躯干 / 头 / 颈 ---------- */
  addLoftPart({
    part: 'torso',
    profile: makeProfile(TORSO_ROWS),
    y0: -0.855,
    y1: 0.505,
    rows: 17,
    cols: 16,
    thetaJitter: 0.28,
    yJitter: 0.24,
    radialJitter: 0.02,
    exponent: 2.15,
  });

  addLoftPart({
    part: 'head',
    profile: makeProfile(HEAD_ROWS),
    y0: 0.58,
    y1: 1.07,
    rows: 11,
    cols: 12,
    thetaJitter: 0.28,
    yJitter: 0.22,
    radialJitter: 0.02,
    exponent: 2.15,
  });

  addLoftPart({
    part: 'neck',
    profile: makeProfile(NECK_ROWS),
    y0: 0.44,
    y1: 0.635,
    rows: 3,
    cols: 10,
    thetaJitter: 0.26,
    yJitter: 0.2,
    radialJitter: 0.02,
    exponent: 2.05,
  });

  /* ---------- 手臂（含肩、上臂、前臂到腕） ---------- */
  const rotRanges = []; // 需要随手臂姿态旋转的顶点区间
  for (const side of [-1, 1]) {
    const start = P.length / 3;
    addColumnPart(side > 0 ? 'armL' : 'armR', ARM_ROWS, side, {
      cols: 10,
      yJitter: 0.014,
      thetaJitter: 0.28,
      radialJitter: 0.022,
    });
    rotRanges.push({ side, start, end: P.length / 3, kind: 'arm' });
  }

  /* ---------- 手掌 ---------- */
  for (const side of [-1, 1]) {
    const start = P.length / 3;
    addColumnPart(side > 0 ? 'handL' : 'handR', PALM_ROWS, side, {
      cols: 12,
      yJitter: 0.008,
      thetaJitter: 0.26,
      radialJitter: 0.022,
      exponent: 2.6,
    });
    rotRanges.push({ side, start, end: P.length / 3, kind: 'hand' });
  }

  /* ---------- 手指 ---------- */
  const fingerRanges = []; // 每根手指的顶点区间（数字键：1 拇指 … 5 小指）
  for (const side of [-1, 1]) {
    const fingerParts = side > 0 ? 'handL' : 'handR';
    const start = P.length / 3;
    for (let fi = 0; fi < FINGER_SKIN.length; fi++) {
      const finger = FINGER_SKIN[fi];
      const fstart = P.length / 3;
      const rows = finger.map(([y, u, z, r]) => [y, HAND_W.x + u, HAND_W.z + z, r, r * 0.86]);
      addColumnPart(fingerParts, rows, side, {
        cols: 6,
        yJitter: 0.004,
        thetaJitter: 0.24,
        radialJitter: 0.025,
      });
      fingerRanges.push({ side, digit: fi + 1, start: fstart, end: P.length / 3 });
    }
    rotRanges.push({ side, start, end: P.length / 3, kind: 'hand' });
  }

  // 保存姿态变换前的顶点（手臂纹身的 UV 用自然下垂的局部坐标来定位）
  const origP = P.slice();

  /* ---------- 手臂姿态：大臂绕肩转 + 小臂 / 手在肘部弯折（ToBeRevised 4） ---------- */
  const pose = cfg.pose;
  const apL = getArmPose(pose, 1, pose.spreadDeg);
  const apR = getArmPose(pose, -1, pose.spreadDeg);
  const W = new Float32Array(P.length / 3); // 每个手臂顶点的“小臂权重”

  for (const r of rotRanges) {
    const ap = r.side > 0 ? apL : apR;
    for (let i = r.start; i < r.end; i++) {
      const yOrig = P[i * 3 + 1];
      const w = r.kind === 'hand' ? 1 : forearmWeight(yOrig);
      W[i] = w;
      const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
      let q;
      if (w <= 0.0001) {
        q = poseUpperPoint(p, ap);
      } else if (w >= 0.9999) {
        q = poseForePoint(p, ap);
      } else {
        const qu = poseUpperPoint(p, ap);
        const qf = poseForePoint(p, ap);
        q = [qu[0] + (qf[0] - qu[0]) * w, qu[1] + (qf[1] - qu[1]) * w, qu[2] + (qf[2] - qu[2]) * w];
      }
      P[i * 3] = q[0];
      P[i * 3 + 1] = q[1];
      P[i * 3 + 2] = q[2];
    }
  }

  // 手臂 / 手部的面：由变形后的顶点重算法线（与变形前法线方向对齐），并更新重心
  for (const f of faces) {
    const isArm = f.part === 'armL' || f.part === 'armR';
    const isHand = f.part === 'handL' || f.part === 'handR';
    if (!isArm && !isHand) continue;
    const side = f.part === 'armL' || f.part === 'handL' ? 1 : -1;
    const ap = side > 0 ? apL : apR;

    const ax = P[f.a * 3];
    const ay = P[f.a * 3 + 1];
    const az = P[f.a * 3 + 2];
    const bx = P[f.b * 3];
    const by = P[f.b * 3 + 1];
    const bz = P[f.b * 3 + 2];
    const cx = P[f.c * 3];
    const cy = P[f.c * 3 + 1];
    const cz = P[f.c * 3 + 2];
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;

    const w = isHand ? 1 : (W[f.a] + W[f.b] + W[f.c]) / 3;
    const nu = poseUpperVec([f.nx, f.ny, f.nz], ap);
    let rx = nu[0];
    let ry = nu[1];
    let rz = nu[2];
    if (w > 0.0001) {
      const nf = poseForeVec([f.nx, f.ny, f.nz], ap);
      rx = nu[0] * (1 - w) + nf[0] * w;
      ry = nu[1] * (1 - w) + nf[1] * w;
      rz = nu[2] * (1 - w) + nf[2] * w;
    }
    if (nx * rx + ny * ry + nz * rz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    f.nx = nx;
    f.ny = ny;
    f.nz = nz;
    f.cx = (ax + bx + cx) / 3;
    f.cy = (ay + by + cy) / 3;
    f.cz = (az + bz + cz) / 3;
  }

  // 每个顶点所属部位（0 其他 / 1 head / 2 neck / 3 torso / 4 armL / 5 armR / 6 handL / 7 handR）
  // 供骨架小动画（ToBeRevised 7）按部位做运行时关节旋转
  const partCode = { head: 1, neck: 2, torso: 3, armL: 4, armR: 5, handL: 6, handR: 7 };
  const vertexPart = new Int8Array(P.length / 3);
  for (const f of faces) {
    const code = partCode[f.part] || 0;
    vertexPart[f.a] = code;
    vertexPart[f.b] = code;
    vertexPart[f.c] = code;
  }
  // 每根手指皮肤顶点的 digit（1 拇指 … 5 小指；0 = 手掌 / 其他），以及手指面的 digit
  // 供 ToBeRevised 7 的比耶 / 🤘 手指姿势旋转使用
  const vertexFinger = new Int8Array(P.length / 3);
  for (const r of fingerRanges) {
    for (let i = r.start; i < r.end; i++) vertexFinger[i] = r.digit;
  }
  const faceFinger = new Int8Array(faces.length);
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    if (f.part !== 'handL' && f.part !== 'handR') continue;
    const fa = vertexFinger[f.a];
    if (fa && fa === vertexFinger[f.b] && fa === vertexFinger[f.c]) faceFinger[i] = fa;
  }

  return {
    vertices: new Float32Array(P),
    origVertices: new Float32Array(origP),
    faces,
    vertexCount: P.length / 3,
    vertexPart,
    armForearmWeight: W,
    vertexFinger,
    faceFinger,
  };
}
