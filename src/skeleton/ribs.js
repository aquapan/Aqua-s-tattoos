import { clamp, normalize3, smoothstep } from '../core/math.js';
import { addLineDots, addTube } from './primitives.js';

/**
 * 写实胸廓（真实根数）：
 *   · 肋骨 12 对（24 根）：第 1–7 真肋 → 肋软骨直接接胸骨；
 *                           第 8–10 假肋 → 肋软骨依次连到上一根肋软骨，形成肋弓；
 *                           第 11–12 浮肋 → 短、前端游离在体侧后方。
 *   · 胸骨 1 块 3 部分：胸骨柄（颈静脉切迹 + 锁骨切迹）、胸骨体（胸骨角 + 3 条融合横嵴）、剑突（带剑突孔）。
 *   · 肋软骨用更细、更暗的点表示（区别于骨性肋骨）。
 *   · 胸椎 T2–T12 在胸骨后面（正位不可见），所以胸口中央是胸骨而不是脊柱。
 *
 * 比例基准：颅高 22cm ≈ 0.46 模型单位（1cm ≈ 0.0209）。
 */

const Z_RIB = 0.012;

// 肋骨：半宽 / 半深（最外侧）/ 骨性前端（肋软骨结合处）
const RIB_W = [0.15, 0.185, 0.215, 0.24, 0.26, 0.275, 0.285, 0.282, 0.27, 0.25, 0.225, 0.175];
const RIB_D = [0.13, 0.15, 0.165, 0.175, 0.182, 0.187, 0.188, 0.184, 0.176, 0.165, 0.15, 0.125];
const RIB_BCX = [0.05, 0.058, 0.066, 0.075, 0.084, 0.093, 0.102, 0.165, 0.198, 0.222, 0.232, 0.185];
const RIB_BCY = [0.404, 0.34, 0.286, 0.234, 0.184, 0.136, 0.09, 0.05, 0.01, -0.03, -0.075, -0.118];

// 真肋 / 假肋与胸骨的连接点（肋软骨止点）：[x, y]
const SC_X = [0.061, 0.046, 0.046, 0.049, 0.051, 0.051, 0.036];
const SC_Y = [0.41, 0.322, 0.28, 0.24, 0.2, 0.16, 0.112];

// 假肋（8–10）肋软骨汇入上一根肋软骨的位置（模型坐标 x,y,z）
const JOIN = {
  8: [0.076, 0.102, 0.179],
  9: [0.126, 0.075, 0.168],
  10: [0.17, 0.038, 0.154],
};

// 胸椎中心高度（T1..T12）
const THORACIC_Y = Array.from({ length: 12 }, (_, i) => 0.485 - i * 0.052);

function ribEnd(i) {
  const yBack = THORACIC_Y[i - 1];
  const yEnd = RIB_BCY[i - 1];
  const W = RIB_W[i - 1];
  const D = RIB_D[i - 1];
  let thetaEnd;
  if (i <= 10) thetaEnd = Math.asin(clamp(RIB_BCX[i - 1] / W, -0.98, 0.98));
  else thetaEnd = i === 11 ? 2.06 : 2.14; // 浮肋：止于体侧后方
  const zEnd = Z_RIB + D * Math.cos(thetaEnd);
  return { yBack, yEnd, W, D, thetaEnd, zEnd };
}

function addRib(bag, cfg, rng, i, side) {
  const { yBack, yEnd, W, D, thetaEnd } = ribEnd(i);
  const th0 = 2.94;
  const pts = [];
  const M = 11;
  for (let m = 0; m <= M; m++) {
    const t = m / M;
    const th = th0 + (thetaEnd - th0) * t;
    const y = yBack + (yEnd - yBack) * Math.pow(t, 1.04);
    pts.push([side * W * Math.sin(th), y, Z_RIB + D * Math.cos(th)]);
  }
  // 骨性肋骨：上中段略宽、下段略细；浮肋向末端收尖
  const baseR = i <= 3 ? 0.0122 : i <= 7 ? 0.0116 : i <= 10 ? 0.0106 : 0.0098;
  const radius = (t) => {
    if (i >= 11) return baseR * (1 - 0.4 * t * t);
    return baseR * (0.92 + 0.12 * Math.sin(Math.PI * clamp(t, 0, 1)));
  };
  addTube(bag, {
    pts,
    radius,
    spacing: cfg.dots.spacing * (i >= 11 ? 0.96 : 0.93),
    rng,
    r: 0.96,
    a: 1,
  });
}

/** 肋软骨（更细更暗）：真肋接胸骨；假肋汇入上一根软骨 */
function addCartilage(bag, cfg, rng, side, i, BC, END) {
  const [bx, by, bz] = BC;
  const [ex, ey, ez] = END;
  const mx = (bx + ex) / 2;
  const my = (by + ey) / 2;
  const mz = Math.max(bz, ez) + 0.004;
  const pts = [
    [side * bx, by, bz],
    [side * (bx * 0.68 + ex * 0.32), by * 0.68 + ey * 0.32 - 0.002, mz],
    [side * (bx * 0.32 + ex * 0.68), by * 0.32 + ey * 0.68 - 0.003, mz],
    [side * ex, ey, ez],
  ];
  addTube(bag, {
    pts,
    radius: (t) => 0.0076 * (0.92 + 0.14 * Math.sin(Math.PI * t)),
    spacing: cfg.dots.spacing * 0.9,
    rng,
    r: 0.94,
    a: 0.8,
  });
}

/* ============================================================
   胸骨
   ============================================================ */
function sternZ(x, y) {
  return 0.182 - 0.5 * x * x + 0.005 * Math.sin(((y - 0.05) / 0.39) * Math.PI);
}

function sternNormal(x, y) {
  const e = 0.004;
  const dzdx = (sternZ(x + e, y) - sternZ(x - e, y)) / (2 * e);
  const dzdy = (sternZ(x, y + e) - sternZ(x, y - e)) / (2 * e);
  return normalize3(-dzdx, -dzdy, 1);
}

function addSternumDots(bag, cfg, rng, { y0, y1, halfW, mask, r = 0.88, a = 0.98, stepMul = 0.9 }) {
  const step = cfg.dots.spacing * stepMul;
  const wMax =
    typeof halfW === 'function'
      ? Math.max(
          Math.abs(halfW(y0)),
          Math.abs(halfW(y1)),
          Math.abs(halfW((y0 + y1) / 2)),
        ) + 0.008
      : halfW;
  for (let gy = y0; gy <= y1; gy += step) {
    for (let gx = -wMax; gx <= wMax; gx += step) {
      const x = gx + rng.jitter(0.16 * step);
      const y = gy + rng.jitter(0.16 * step);
      const w = typeof halfW === 'function' ? halfW(y) : halfW;
      if (Math.abs(x) > w) continue;
      if (mask && !mask(x, y, w)) continue;
      const n = sternNormal(x, y);
      bag.add(x, y, sternZ(x, y), n[0], n[1], n[2], r, a);
    }
  }
}

/** 胸骨轮廓亮线 */
function sternEdge(bag, cfg, rng, pts, r = 0.78, a = 1) {
  addLineDots(bag, {
    pts: pts.map(([x, y]) => [x, y, sternZ(x, y) + 0.002]),
    spacing: cfg.dots.spacing * 0.8,
    rng,
    r,
    a,
    normalFn: (p) => sternNormal(p[0], p[1]),
  });
}

function buildSternum(bag, cfg, rng) {
  bag.part = 'sternum';

  // ---------- 胸骨柄 ----------
  bag.set('manubrium', 'sternum');
  const manTop = (x) => 0.434 - 0.018 * Math.max(0, 1 - (x / 0.038) ** 2); // 颈静脉切迹
  const manW = (y) => {
    const t = clamp((y - 0.318) / (0.433 - 0.318), 0, 1);
    return 0.044 + 0.02 * smoothstep(0.1, 0.85, t);
  };
  addSternumDots(bag, cfg, rng, {
    y0: 0.32,
    y1: 0.434,
    halfW: manW,
    mask: (x, y, w) => {
      if (y > manTop(x)) return false;
      if (y < 0.323) return false; // 胸骨角处的暗缝
      // 上角锁骨切迹（左右上角各挖一个小凹）
      if (y > 0.425 && Math.abs(Math.abs(x) - w) < 0.006) return false;
      return true;
    },
    r: 0.76,
    a: 0.74,
    stepMul: 0.95,
  });
  // 颈静脉切迹 + 两侧缘的亮线
  const manTopPts = [];
  for (let i = 0; i <= 8; i++) {
    const x = -0.061 + (0.122 * i) / 8;
    manTopPts.push([x, manTop(x)]);
  }
  sternEdge(bag, cfg, rng, manTopPts, 0.95, 1);
  for (const s of [-1, 1]) {
    sternEdge(
      bag,
      cfg,
      rng,
      [
        [s * 0.063, 0.428],
        [s * 0.064, 0.4],
        [s * 0.056, 0.365],
        [s * 0.044, 0.323],
      ],
      0.95,
      1,
    );
  }

  // ---------- 胸骨体 ----------
  bag.set('sternumBody', 'sternum');
  const bodyW = (y) => {
    const t = clamp((y - 0.112) / (0.318 - 0.112), 0, 1);
    return 0.04 + 0.011 * Math.sin(Math.PI * (0.18 + 0.72 * t)) - 0.004 * t;
  };
  addSternumDots(bag, cfg, rng, {
    y0: 0.114,
    y1: 0.316,
    halfW: bodyW,
    mask: (x, y, w) => {
      // 胸骨角的暗缝
      if (y > 0.313) return false;
      // 剑胸结合处的暗缝
      if (y < 0.118) return false;
      // 侧缘的肋切迹（肋软骨接入的小凹）
      for (const ny of [0.28, 0.24, 0.2, 0.16]) {
        if (Math.abs(y - ny) < 0.006 && Math.abs(x) > w - 0.005) return false;
      }
      return true;
    },
    r: 0.76,
    a: 0.72,
    stepMul: 0.96,
  });
  // 三条胸骨体融合横嵴（很淡）
  bag.set('sternumRidges', 'sternum');
  for (const ry of [0.262, 0.212, 0.162]) {
    const w = bodyW(ry) * 0.82;
    addLineDots(bag, {
      pts: [
        [-w, ry, sternZ(-w, ry) + 0.002],
        [0, ry - 0.003, sternZ(0, ry) + 0.002],
        [w, ry, sternZ(w, ry) + 0.002],
      ],
      spacing: cfg.dots.spacing * 0.95,
      rng,
      r: 0.54,
      a: 0.38,
      normal: [0, 0, 1],
    });
  }
  // 胸骨体两侧缘亮线
  for (const s of [-1, 1]) {
    const edge = [];
    for (let i = 0; i <= 10; i++) {
      const y = 0.118 + ((0.314 - 0.118) * i) / 10;
      edge.push([s * bodyW(y), y]);
    }
    sternEdge(bag, cfg, rng, edge, 0.95, 1);
  }

  // ---------- 剑突 ----------
  bag.set('xiphoid', 'sternum');
  const xipW = (y) => {
    const t = clamp((y - 0.05) / (0.116 - 0.05), 0, 1);
    return 0.006 + 0.02 * Math.pow(t, 0.8);
  };
  addSternumDots(bag, cfg, rng, {
    y0: 0.052,
    y1: 0.112,
    halfW: xipW,
    mask: (x, y, w) => {
      if (y > 0.109) return false;
      if (y < 0.054 + 0.02 * (x / Math.max(0.0001, w)) ** 2) return false; // 圆尖
      if (Math.hypot(x, y - 0.078) < 0.0046) return false; // 剑突孔
      return true;
    },
    r: 0.72,
    a: 0.68,
    stepMul: 0.9,
  });
  for (const s of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 5; i++) {
      const y = 0.112 - (0.05 * i) / 5;
      pts.push([s * xipW(y), y]);
    }
    sternEdge(bag, cfg, rng, pts, 0.92, 1);
  }
}

/* ============================================================
   组装胸廓
   ============================================================ */
export function buildRibs(bag, rng, cfg) {
  // ---------- 肋骨 12 对 ----------
  for (let i = 1; i <= 12; i++) {
    for (const side of [-1, 1]) {
      bag.set(`rib${i}`, 'ribs');
      addRib(bag, cfg, rng, i, side);
    }
  }

  // ---------- 肋软骨 ----------
  for (const side of [-1, 1]) {
    for (let i = 1; i <= 7; i++) {
      bag.set(`cartilage${i}`, 'cartilage');
      const { zEnd } = ribEnd(i);
      const BC = [RIB_BCX[i - 1], RIB_BCY[i - 1], zEnd];
      const SC = [SC_X[i - 1], SC_Y[i - 1], sternZ(SC_X[i - 1], SC_Y[i - 1])];
      addCartilage(bag, cfg, rng, side, i, BC, SC);
    }
    for (let i = 8; i <= 10; i++) {
      bag.set(`cartilage${i}`, 'cartilage');
      const { zEnd } = ribEnd(i);
      const BC = [RIB_BCX[i - 1], RIB_BCY[i - 1], zEnd];
      addCartilage(bag, cfg, rng, side, i, BC, JOIN[i]);
    }
  }

  // ---------- 胸骨 ----------
  buildSternum(bag, cfg, rng);

  return { ribs: 12, cartilagePairs: 10, floatingPairs: 2, sternumParts: 3 };
}
