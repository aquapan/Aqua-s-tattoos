/**
 * 第一层级背景装饰 · 秘密花园（ToBeRevised 前两步第 9 条）
 *
 * · 给骷髅圈定一个「隐形椭圆」：不含任何可见线条，但完整包住骷髅在所有状态
 *   （待机 / 跟随 / 招手 / 比耶 / 比🤘 / 任意 yaw 与俯仰）下的全部点与皮肤顶点；
 *   椭圆的尺寸按骷髅相机比例 s 与姿态归一化包络算出，不缩小骷髅占比。
 * · 花朵装饰只画在椭圆之外：以象牙白细线稿为主，穿插实心浅色叶片、鼠尾草绿淡填、
 *   赭金色花朵点缀，以及卷曲藤蔓、叶脉排线、小浆果、星点、蝴蝶——参考
 *   ref/秘密花园 背景参考.jpg 的手绘线稿质感；不画椭圆边线、不做硬裁切，
 *   由一朵朵花与叶自然围出中央黑色安全区。
 * · 只在 resize 时画一次（进入预渲染 backdrop 层），不进入每帧热路径。
 */

import { clamp, lerp, smoothstep, TAU } from '../core/math.js';
import { makeRng } from '../core/rng.js';
import { facetLch, oklchToRgb } from '../core/color.js';

/** 隐形椭圆：归一化包络（相对 scene.s / scene.cx / scene.cy）经全状态抽检后加约 4% 余量 */
export function computeGardenEllipse(w, h, s, cx, cy, spreadDeg) {
  const t = smoothstep(8, 45, spreadDeg);
  const ru = lerp(1.08, 1.83, t) * 1.018;
  const rv = lerp(1.45, 1.47, t) * 1.018;
  const vc = lerp(0.08, 0.10, t);
  return { cx, cy: cy + vc * s, rx: ru * s, ry: rv * s };
}

/** 点到轴对齐椭圆边界的近似距离（内部返回负数） */
function distToEllipse(px, py, rx, ry) {
  const ax = Math.abs(px);
  const ay = Math.abs(py);
  const q = (ax / rx) * (ax / rx) + (ay / ry) * (ay / ry);
  if (q <= 1) return -1;
  let a = Math.atan2(ay / ry, ax / rx);
  for (let i = 0; i < 5; i++) {
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const f = (ry * ry - rx * rx) * sn * c + ax * rx * sn - ay * ry * c;
    const df = (ry * ry - rx * rx) * (c * c - sn * sn) + ax * rx * c + ay * ry * sn;
    if (Math.abs(df) > 1e-6) a -= f / df;
    if (a < 0) a = 0;
    if (a > Math.PI / 2) a = Math.PI / 2;
  }
  return Math.hypot(ax - rx * Math.cos(a), ay - ry * Math.sin(a));
}

function ellipseClearance(e, x, y) {
  return distToEllipse(x - e.cx, y - e.cy, e.rx, e.ry);
}

/** 在 backdrop 上画秘密花园装饰（只画椭圆之外） */
export function drawSecretGarden(g, w, h, ellipse, seed = 7, skinPal = null) {
  const e = ellipse;
  if (!e || e.rx <= 0 || e.ry <= 0) return;
  const rng = makeRng((seed % 9001) + 911);
  const minDim = Math.min(w, h);
  const fs = clamp(minDim / 900, 0.68, 1.08);

  const INK = 'rgba(240, 235, 219, 0.92)';
  const INK_SOFT = 'rgba(224, 219, 201, 0.68)';
  const INK_FAINT = 'rgba(208, 204, 187, 0.4)';
  const SOLID = 'rgba(233, 228, 212, 0.82)';
  const SAGE = 'rgba(165, 190, 166, 0.2)';
  const GOLD = 'rgba(213, 176, 92, 0.74)';
  const GOLD_SOFT = 'rgba(228, 193, 116, 0.44)';
  // 与皮肤同源的 OKLCH 色板：从 cfg.colors.skin 的 hueCool↔hueWarm / chroma / lightnessStops 里取 3 个代表色。
  // 每朵染色花只使用其中一种颜色，不做渐变 / 多色花瓣。
  const pal =
    skinPal && skinPal.lightnessStops
      ? skinPal
      : { lightnessStops: [0.34, 0.52, 0.7, 0.865, 0.955], hueCool: 258, hueWarm: 382, chroma: 0.118 };
  const makeTint = (mix, tone, chromaMul, alphaMain, alphaSoft) => {
    const { L, C, H } = facetLch(tone, mix, chromaMul, pal);
    const rgb = oklchToRgb(L, C, H);
    return {
      main: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alphaMain})`,
      soft: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alphaSoft})`,
      rgb,
    };
  };
  const TINTS = [
    makeTint(0.92, 0.68, 1.05, 0.78, 0.46), // 暖粉 / 玫瑰粉（皮肤暖端）
    makeTint(0.52, 0.66, 1.04, 0.76, 0.44), // 兰紫 / 藕紫（皮肤中间色相）
    makeTint(0.1, 0.66, 1.02, 0.76, 0.44), // 长春花蓝紫（皮肤冷端）
  ];
  const DARK = 'rgba(8, 8, 8, 0.58)';
  const PETAL_DARK = 'rgba(8, 8, 7, 0.94)';

  const clr = (x, y) => ellipseClearance(e, x, y);

  // 给左上字标 / 右下提示留一点呼吸空间，避免细线穿过文字
  // 字标 / 右下提示：先不阻挡花叶，等花园画完后再在文字区域下方轻轻压暗（避免挖空角落）
  const uiPads = [
    { x: 12, y: 14, w: Math.max(112, Math.min(174, w * 0.122)), h: 50 },
    { x: w - 120, y: h - 48, w: 110, h: 40 },
  ];
  const reserved = [];
  const blocked = () => false;
  const uiPadHit = (x, y, R) =>
    uiPads.some((r) => {
      const nx = clamp(x, r.x - 4, r.x + r.w + 4);
      const ny = clamp(y, r.y - 4, r.y + r.h + 4);
      return Math.hypot(x - nx, y - ny) < R + 2 * fs;
    });
  const inScreen = (x, y, pad = 0) => x > -pad && x < w + pad && y > -pad && y < h + pad;

  // 花位注册表：先规划花，再让所有背景枝叶避开这些花，保证花瓣干净不被线稿穿过
  const flowers = [];
  const sprays = [];
  const inFlowerZone = (x, y, pad = 0, skip = null) =>
    flowers.some((f) => f !== skip && Math.hypot(x - f.x, y - f.y) < f.R * 0.94 + pad);

  // 估算屏幕内、椭圆外的可用面积 → 决定花簇数量
  let outN = 0;
  const gxN = 28;
  const gyN = 18;
  for (let gy = 0; gy < gyN; gy++) {
    for (let gx = 0; gx < gxN; gx++) {
      const x = ((gx + 0.5) / gxN) * w;
      const y = ((gy + 0.5) / gyN) * h;
      if (clr(x, y) > 4) outN++;
    }
  }
  const areaOut = (outN / (gxN * gyN)) * w * h;
  const unit = fs * fs;
  const maxClusters = clamp(Math.round(areaOut / (2650 * unit)), 6, 26);
  const spacing = clamp(Math.sqrt(areaOut / Math.max(1, maxClusters)) * 0.56, 16 * fs, 52 * fs);

  /* ---------------- 基础笔触 ---------------- */
  const stroke = (color, width, alpha = 1) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.globalAlpha = alpha;
  };

  /* ---------------- 叶片 ---------------- */
  const leafFits = (x, y, ang, len, wid, pad = 2, skipFlower = null) => {
    const cs = Math.cos(ang);
    const sn = Math.sin(ang);
    const pts = [
      [0, 0, false],
      [len * 0.35, wid * 0.45, true],
      [len * 0.35, -wid * 0.45, true],
      [len * 0.7, wid * 0.38, true],
      [len * 0.7, -wid * 0.38, true],
      [len, 0, true],
    ];
    for (const [t, off, checkFlower] of pts) {
      const px = x + cs * t - sn * off;
      const py = y + sn * t + cs * off;
      if (!inScreen(px, py, 42 * fs)) return false;
      if (blocked(px, py, 4 * fs)) return false;
      if (clr(px, py) < pad * fs) return false;
      if (checkFlower && inFlowerZone(px, py, 1.5 * fs, skipFlower)) return false;
    }
    return true;
  };

  const drawLeaf = (x, y, len, wid, ang, style = 'line', alpha = 1) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.globalAlpha = alpha;
    const shape = () => {
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(len * 0.22, -wid * 0.7, len * 0.72, -wid * 0.56, len, 0);
      g.bezierCurveTo(len * 0.72, wid * 0.56, len * 0.22, wid * 0.7, 0, 0);
      g.closePath();
    };
    const lw = (0.95 + rng.next() * 0.3) * fs;
    if (style === 'solid') {
      shape();
      g.fillStyle = SOLID;
      g.fill();
      g.strokeStyle = INK_SOFT;
      g.lineWidth = lw * 0.75;
      g.stroke();
    } else if (style === 'sage') {
      shape();
      g.fillStyle = SAGE;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = lw;
      g.stroke();
    } else {
      shape();
      g.strokeStyle = style === 'soft' ? INK_SOFT : INK;
      g.lineWidth = lw * (style === 'soft' ? 0.8 : 1);
      g.stroke();
      if (style === 'hatch') {
        g.save();
        shape();
        g.clip();
        g.strokeStyle = INK_FAINT;
        g.lineWidth = 0.7 * fs;
        const step = Math.max(3, 4.4 * fs);
        for (let d = -wid; d < len + wid; d += step) {
          g.beginPath();
          g.moveTo(d, -wid);
          g.lineTo(d + wid * 0.9, wid);
          g.stroke();
        }
        g.restore();
      }
    }
    // 主叶脉
    g.strokeStyle = style === 'solid' ? DARK : style === 'soft' ? INK_FAINT : INK_SOFT;
    g.lineWidth = (0.8 + rng.next() * 0.25) * fs;
    g.beginPath();
    g.moveTo(len * 0.06, 0);
    g.quadraticCurveTo(len * 0.5, -wid * 0.05, len * 0.92, 0);
    g.stroke();
    // 侧脉
    const pairs = 4;
    g.lineWidth = 0.65 * fs;
    for (let i = 1; i <= pairs; i++) {
      const t = i / (pairs + 1);
      const bx = len * t;
      const span = len * (0.16 + 0.04 * (1 - t));
      const wy = wid * (0.6 - 0.28 * t);
      g.beginPath();
      g.moveTo(bx, 0);
      g.quadraticCurveTo(bx + span * 0.55, -wy * 0.45, bx + span, -wy);
      g.moveTo(bx, 0);
      g.quadraticCurveTo(bx + span * 0.55, wy * 0.45, bx + span, wy);
      g.stroke();
    }
    // 叶柄
    g.beginPath();
    g.moveTo(-len * 0.12, 0);
    g.lineTo(len * 0.05, 0);
    g.stroke();
    g.restore();
  };

  /* ---------------- 卷须 ---------------- */
  const tendrilFits = (x, y, ang, size, dir, skipFlower = null) => {
    const cs = Math.cos(ang);
    const sn = Math.sin(ang);
    const ex = x + cs * size;
    const ey = y + sn * size;
    const mx = x + Math.cos(ang + 0.45 * dir) * size * 0.62;
    const my = y + Math.sin(ang + 0.45 * dir) * size * 0.62;
    // 校验整条茎曲线（起点可藏在花头下，其余点避开其他花）
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const q = 1 - t;
      const px = q * q * x + 2 * q * t * mx + t * t * ex;
      const py = q * q * y + 2 * q * t * my + t * t * ey;
      if (!inScreen(px, py, 36 * fs) || blocked(px, py, 3 * fs) || clr(px, py) < 3 * fs) return false;
      if (i > 0 && inFlowerZone(px, py, 2 * fs, skipFlower)) return false;
    }
    // 校验末端小卷曲
    const cx0 = ex + Math.cos(ang + (Math.PI / 2) * dir) * size * 0.24;
    const cy0 = ey + Math.sin(ang + (Math.PI / 2) * dir) * size * 0.24;
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const rr = size * 0.34 * (1 - 0.86 * t);
      const th = ang - (Math.PI / 2) * dir + dir * t * 1.85 * TAU;
      const px = cx0 + Math.cos(th) * rr;
      const py = cy0 + Math.sin(th) * rr;
      if (!inScreen(px, py, 36 * fs) || blocked(px, py, 3 * fs) || clr(px, py) < 2.2 * fs) return false;
      if (inFlowerZone(px, py, 2 * fs, skipFlower)) return false;
    }
    return true;
  };

  const drawTendril = (x, y, ang, size, dir = 1, alpha = 0.72) => {
    g.save();
    g.globalAlpha = alpha;
    g.strokeStyle = INK;
    g.lineWidth = 1.05 * fs;
    const cs = Math.cos(ang);
    const sn = Math.sin(ang);
    const ex = x + cs * size;
    const ey = y + sn * size;
    const mx = x + Math.cos(ang + 0.45 * dir) * size * 0.62;
    const my = y + Math.sin(ang + 0.45 * dir) * size * 0.62;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(mx, my, ex, ey);
    g.stroke();
    // 末端小卷曲
    const cx0 = ex + Math.cos(ang + (Math.PI / 2) * dir) * size * 0.24;
    const cy0 = ey + Math.sin(ang + (Math.PI / 2) * dir) * size * 0.24;
    g.beginPath();
    const steps = 26;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const rr = size * 0.34 * (1 - 0.86 * t);
      const th = ang - (Math.PI / 2) * dir + dir * t * 1.85 * TAU;
      const px = cx0 + Math.cos(th) * rr;
      const py = cy0 + Math.sin(th) * rr;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.stroke();
    g.restore();
  };

  /* ---------------- 花：雏菊 ---------------- */
  const drawDaisy = (x, y, R, opts = {}) => {
    const gold = !!opts.gold;
    const tint = opts.tint || null;
    const colored = gold || !!tint;
    const mainFill = gold ? GOLD : tint ? tint.main : null;
    const softFill = gold ? GOLD_SOFT : tint ? tint.soft : null;
    const petals = opts.petals || (12 + Math.floor(rng.next() * 5));
    const rot = rng.next() * TAU;
    g.save();
    g.translate(x, y);
    const r0 = R * 0.17;
    // 后层短花瓣（错开半个花瓣，增加繁复层次）
    const backN = Math.max(6, Math.round(petals * 0.55));
    for (let i = 0; i < backN; i++) {
      const a = rot + ((i + 0.5) / backN) * TAU;
      const len = R * (0.72 + (i % 2 ? 0.06 : 0));
      const bw = R * 0.1;
      g.save();
      g.rotate(a);
      g.beginPath();
      g.moveTo(r0, -bw * 0.35);
      g.bezierCurveTo(r0 + len * 0.32, -bw * 1.1, len * 0.9, -bw * 0.95, len, 0);
      g.bezierCurveTo(len * 0.9, bw * 0.95, r0 + len * 0.32, bw * 1.1, r0, bw * 0.35);
      g.closePath();
      g.fillStyle = PETAL_DARK;
      g.fill();
      if (colored) {
        g.fillStyle = softFill;
        g.fill();
      }
      g.strokeStyle = INK_SOFT;
      g.lineWidth = 0.78 * fs;
      g.stroke();
      g.restore();
    }
    for (let i = 0; i < petals; i++) {
      const a = rot + (i / petals) * TAU;
      const len = R * (i % 2 ? 0.9 : 1) * (0.96 + rng.next() * 0.08);
      const pw = R * (0.105 + rng.next() * 0.025);
      g.save();
      g.rotate(a);
      g.beginPath();
      g.moveTo(r0, -pw * 0.42);
      g.bezierCurveTo(r0 + len * 0.3, -pw * 1.25, len * 0.85, -pw * 1.05, len, -pw * 0.15);
      g.quadraticCurveTo(len * 1.035, 0, len, pw * 0.15);
      g.bezierCurveTo(len * 0.85, pw * 1.05, r0 + len * 0.3, pw * 1.25, r0, pw * 0.42);
      g.closePath();
      g.fillStyle = PETAL_DARK;
      g.fill();
      if (colored) {
        g.fillStyle = i % 3 === 0 ? softFill : mainFill;
        g.fill();
      } else {
        g.fillStyle = 'rgba(236, 231, 214, 0.045)';
        g.fill();
      }
      g.strokeStyle = INK;
      g.lineWidth = (0.95 + (i % 2) * 0.15) * fs;
      g.stroke();
      // 花瓣中脉
      g.strokeStyle = colored ? DARK : INK_SOFT;
      g.lineWidth = 0.62 * fs;
      g.beginPath();
      g.moveTo(r0 + len * 0.16, 0);
      g.quadraticCurveTo(len * 0.55, -pw * 0.12, len * 0.82, 0);
      g.stroke();
      g.restore();
    }
    // 花心
    const cr = R * 0.22;
    g.beginPath();
    g.arc(0, 0, cr, 0, TAU);
    g.fillStyle = colored ? 'rgba(20, 15, 20, 0.55)' : 'rgba(12, 12, 11, 0.34)';
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 1.0 * fs;
    g.stroke();
    g.strokeStyle = INK_SOFT;
    g.lineWidth = 0.65 * fs;
    g.beginPath();
    g.arc(0, 0, cr * 0.62, 0, TAU);
    g.stroke();
    // 花蕊点阵
    const dots = 12;
    for (let i = 0; i < dots; i++) {
      const a = (i / dots) * TAU + rot;
      const rr = cr * (i % 2 ? 0.42 : 0.8);
      g.beginPath();
      g.arc(Math.cos(a) * rr, Math.sin(a) * rr, (0.65 + rng.next() * 0.35) * fs, 0, TAU);
      g.fillStyle = i % 2 ? (tint ? softFill : GOLD_SOFT) : INK;
      g.fill();
    }
    g.beginPath();
    g.arc(0, 0, Math.max(1, cr * 0.16), 0, TAU);
    g.fillStyle = INK;
    g.fill();
    g.restore();
  };

  /* ---------------- 花：重瓣牡丹 / 玫瑰 ---------------- */
  const drawPeony = (x, y, R, opts = {}) => {
    const gold = !!opts.gold;
    const tint = opts.tint || null;
    const colored = gold || !!tint;
    const mainFill = gold ? GOLD : tint ? tint.main : null;
    const softFill = gold ? GOLD_SOFT : tint ? tint.soft : null;
    const rot = rng.next() * TAU;
    g.save();
    g.translate(x, y);
    for (let layer = 3; layer >= 0; layer--) {
      const n = 5 + layer;
      const rr = R * (1 - layer * 0.205);
      const baseA = rot + layer * 0.52;
      for (let i = 0; i < n; i++) {
        const a = baseA + (i / n) * TAU;
        const pw = rr * (0.46 + rng.next() * 0.08);
        g.save();
        g.rotate(a);
        g.beginPath();
        g.moveTo(rr * 0.16, -pw * 0.32);
        g.bezierCurveTo(rr * 0.38, -pw * 1.0, rr * 0.92, -pw * 0.95, rr * 0.99, -pw * 0.22);
        g.quadraticCurveTo(rr * 1.06, -pw * 0.02, rr * 0.96, pw * 0.24);
        g.bezierCurveTo(rr * 0.84, pw * 0.92, rr * 0.36, pw * 1.05, rr * 0.16, pw * 0.32);
        g.closePath();
        g.fillStyle = PETAL_DARK;
        g.fill();
        if (colored) {
          g.fillStyle = layer === 2 || layer === 3 ? softFill : mainFill;
          g.fill();
        } else {
          g.fillStyle = layer === 0 ? 'rgba(236,231,214,0.07)' : 'rgba(236,231,214,0.03)';
          g.fill();
        }
        g.strokeStyle = INK;
        g.lineWidth = (1.0 + layer * 0.05) * fs;
        g.stroke();
        // 花瓣内折线
        g.strokeStyle = colored ? DARK : INK_SOFT;
        g.lineWidth = 0.65 * fs;
        g.beginPath();
        g.moveTo(rr * 0.35, -pw * 0.1);
        g.quadraticCurveTo(rr * 0.62, -pw * 0.38, rr * 0.85, -pw * 0.2);
        g.moveTo(rr * 0.35, pw * 0.12);
        g.quadraticCurveTo(rr * 0.58, pw * 0.38, rr * 0.8, pw * 0.22);
        g.stroke();
        // 花瓣内缘细线
        g.strokeStyle = colored ? 'rgba(250,242,230,0.42)' : INK_FAINT;
        g.lineWidth = 0.55 * fs;
        g.beginPath();
        g.moveTo(rr * 0.52, -pw * 0.52);
        g.quadraticCurveTo(rr * 0.82, -pw * 0.78, rr * 0.94, -pw * 0.26);
        g.moveTo(rr * 0.52, pw * 0.5);
        g.quadraticCurveTo(rr * 0.8, pw * 0.76, rr * 0.92, pw * 0.26);
        g.stroke();
        g.restore();
      }
    }
    // 花心卷瓣
    g.fillStyle = colored ? 'rgba(20, 15, 20, 0.5)' : 'rgba(12, 12, 11, 0.35)';
    g.strokeStyle = INK;
    g.lineWidth = 0.9 * fs;
    g.beginPath();
    g.arc(0, 0, R * 0.15, 0, TAU);
    g.fill();
    g.stroke();
    for (let k = 1; k <= 2; k++) {
      g.beginPath();
      g.arc(0, 0, R * 0.15 * (0.5 + k * 0.35), 0.4 + k, 2.8 + k);
      g.stroke();
    }
    // 花蕊：一圈细丝 + 小点
    g.strokeStyle = INK_SOFT;
    g.lineWidth = 0.55 * fs;
    const nSt = 12;
    for (let i = 0; i < nSt; i++) {
      const a = rot + (i / nSt) * TAU;
      const rA = R * 0.06;
      const rB = R * (i % 2 ? 0.13 : 0.11);
      g.beginPath();
      g.moveTo(Math.cos(a) * rA, Math.sin(a) * rA);
      g.lineTo(Math.cos(a) * rB, Math.sin(a) * rB);
      g.stroke();
      g.beginPath();
      g.arc(Math.cos(a) * rB, Math.sin(a) * rB, (0.6 + (i % 2) * 0.2) * fs, 0, TAU);
      g.fillStyle = gold ? INK : tint ? INK : GOLD_SOFT;
      g.fill();
    }
    g.restore();
  };

  /* ---------------- 花：星形花 ---------------- */
  const drawStar = (x, y, R, opts = {}) => {
    const gold = !!opts.gold;
    const tint = opts.tint || null;
    const colored = gold || !!tint;
    const mainFill = gold ? GOLD : tint ? tint.main : null;
    const n = opts.petals || (6 + Math.floor(rng.next() * 2));
    const rot = rng.next() * TAU;
    g.save();
    g.translate(x, y);
    const r0 = R * 0.13;
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * TAU;
      const len = R * (i % 2 ? 0.88 : 1);
      const pw = R * 0.26;
      g.save();
      g.rotate(a);
      g.beginPath();
      g.moveTo(r0, -pw * 0.3);
      g.quadraticCurveTo(len * 0.38, -pw * 0.75, len, 0);
      g.quadraticCurveTo(len * 0.38, pw * 0.75, r0, pw * 0.3);
      g.closePath();
      g.fillStyle = PETAL_DARK;
      g.fill();
      if (colored) {
        g.fillStyle = mainFill;
        g.fill();
      } else {
        g.fillStyle = 'rgba(236,231,214,0.04)';
        g.fill();
      }
      g.strokeStyle = INK;
      g.lineWidth = 0.95 * fs;
      g.stroke();
      g.strokeStyle = colored ? DARK : INK_SOFT;
      g.lineWidth = 0.6 * fs;
      g.beginPath();
      g.moveTo(r0 + len * 0.2, 0);
      g.lineTo(len * 0.82, 0);
      g.stroke();
      g.restore();
    }
    g.beginPath();
    g.arc(0, 0, R * 0.16, 0, TAU);
    g.fillStyle = colored ? 'rgba(20,15,20,0.5)' : 'rgba(14,13,12,0.4)';
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 0.9 * fs;
    g.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + rot;
      g.beginPath();
      g.arc(Math.cos(a) * R * 0.085, Math.sin(a) * R * 0.085, 0.65 * fs, 0, TAU);
      g.fillStyle = INK;
      g.fill();
    }
    g.restore();
  };

  /* ---------------- 花：小五瓣 / 小雏菊 ---------------- */
  const drawSmallBlossom = (x, y, R, opts = {}) => {
    const gold = !!opts.gold;
    const tint = opts.tint || null;
    const colored = gold || !!tint;
    const mainFill = gold ? GOLD : tint ? tint.main : null;
    const petals = 5;
    const rot = rng.next() * TAU;
    g.save();
    g.translate(x, y);
    for (let i = 0; i < petals; i++) {
      const a = rot + (i / petals) * TAU;
      g.save();
      g.rotate(a);
      g.beginPath();
      g.moveTo(R * 0.12, 0);
      g.bezierCurveTo(R * 0.35, -R * 0.48, R * 0.95, -R * 0.42, R, 0);
      g.bezierCurveTo(R * 0.95, R * 0.42, R * 0.35, R * 0.48, R * 0.12, 0);
      g.closePath();
      g.fillStyle = PETAL_DARK;
      g.fill();
      if (colored) {
        g.fillStyle = mainFill;
        g.fill();
      } else {
        g.fillStyle = 'rgba(236,231,214,0.05)';
        g.fill();
      }
      g.strokeStyle = INK;
      g.lineWidth = 0.88 * fs;
      g.stroke();
      g.restore();
    }
    g.beginPath();
    g.arc(0, 0, R * 0.18, 0, TAU);
    g.fillStyle = colored ? DARK : 'rgba(12,12,11,0.4)';
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 0.75 * fs;
    g.stroke();
    g.restore();
  };

  /* ---------------- 花：垂铃花 ---------------- */
  const drawBell = (x, y, R, ang) => {
    const gold = rng.next() < 0.4;
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    const L = R * 1.5;
    const W = R * 0.55;
    // 连接小茎
    g.strokeStyle = INK;
    g.lineWidth = 1.0 * fs;
    g.beginPath();
    g.moveTo(-L * 0.55, 0);
    g.quadraticCurveTo(-L * 0.25, W * 0.3, 0, 0);
    g.stroke();
    // 花托
    g.beginPath();
    g.moveTo(-L * 0.05, 0);
    g.lineTo(L * 0.08, -W * 0.55);
    g.lineTo(L * 0.18, 0);
    g.lineTo(L * 0.08, W * 0.55);
    g.closePath();
    g.fillStyle = SAGE;
    g.fill();
    g.strokeStyle = INK;
    g.stroke();
    // 钟形花冠
    g.beginPath();
    g.moveTo(L * 0.08, -W * 0.38);
    g.bezierCurveTo(L * 0.55, -W * 0.98, L * 0.86, -W * 0.95, L, -W * 0.72);
    g.quadraticCurveTo(L * 0.86, -W * 0.28, L * 0.94, 0);
    g.quadraticCurveTo(L * 0.86, W * 0.28, L, W * 0.72);
    g.bezierCurveTo(L * 0.86, W * 0.95, L * 0.55, W * 0.98, L * 0.08, W * 0.38);
    g.closePath();
    g.fillStyle = PETAL_DARK;
    g.fill();
    if (gold) {
      g.fillStyle = GOLD_SOFT;
      g.fill();
    }
    g.strokeStyle = INK;
    g.lineWidth = 1.0 * fs;
    g.stroke();
    // 花瓣分线
    g.strokeStyle = INK_SOFT;
    g.lineWidth = 0.65 * fs;
    g.beginPath();
    g.moveTo(L * 0.3, 0);
    g.quadraticCurveTo(L * 0.65, -W * 0.15, L * 0.9, -W * 0.3);
    g.moveTo(L * 0.3, 0);
    g.quadraticCurveTo(L * 0.65, W * 0.15, L * 0.9, W * 0.3);
    g.stroke();
    // 花蕊
    for (const dy of [-0.2, 0, 0.2]) {
      g.beginPath();
      g.moveTo(L * 0.88, dy * W);
      g.quadraticCurveTo(L * 1.12, dy * W * 1.3, L * 1.28, dy * W * 1.15);
      g.strokeStyle = INK_SOFT;
      g.lineWidth = 0.7 * fs;
      g.stroke();
      g.beginPath();
      g.arc(L * 1.3, dy * W * 1.15, 1.05 * fs, 0, TAU);
      g.fillStyle = gold ? INK : GOLD_SOFT;
      g.fill();
    }
    g.restore();
  };

  /* ---------------- 小浆果 / 点阵 ---------------- */
  const drawBerryCluster = (x, y, R) => {
    const n = 3 + Math.floor(rng.next() * 3);
    const rot = rng.next() * TAU;
    g.save();
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * TAU + (rng.next() - 0.5) * 0.5;
      const d = i === 0 ? 0 : R * (0.45 + rng.next() * 0.25);
      const bx = x + Math.cos(a) * d;
      const by = y + Math.sin(a) * d;
      const r = R * (0.26 + rng.next() * 0.12);
      g.beginPath();
      g.arc(bx, by, r, 0, TAU);
      g.fillStyle = PETAL_DARK;
      g.fill();
      g.fillStyle = i % 2 ? GOLD_SOFT : 'rgba(236,231,214,0.14)';
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 0.78 * fs;
      g.stroke();
      g.beginPath();
      g.arc(bx - r * 0.28, by - r * 0.28, r * 0.22, 0, TAU);
      g.fillStyle = INK;
      g.fill();
    }
    g.restore();
  };

  /* ---------------- 蝴蝶 ---------------- */
  const drawButterfly = (x, y, size, rot) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.strokeStyle = INK;
    g.lineWidth = 0.95 * fs;
    // 身体
    g.beginPath();
    g.moveTo(0, -size * 0.55);
    g.lineTo(0, size * 0.55);
    g.stroke();
    g.beginPath();
    g.arc(0, -size * 0.6, size * 0.055, 0, TAU);
    g.fillStyle = INK;
    g.fill();
    // 触角
    g.beginPath();
    g.moveTo(0, -size * 0.62);
    g.quadraticCurveTo(-size * 0.2, -size * 0.95, -size * 0.34, -size * 0.86);
    g.moveTo(0, -size * 0.62);
    g.quadraticCurveTo(size * 0.2, -size * 0.95, size * 0.34, -size * 0.86);
    g.stroke();
    // 四片翅膀
    for (const side of [-1, 1]) {
      g.save();
      g.scale(side, 1);
      // 上翅
      g.beginPath();
      g.moveTo(size * 0.04, -size * 0.25);
      g.bezierCurveTo(size * 0.5, -size * 1.0, size * 1.15, -size * 0.78, size * 0.92, -size * 0.18);
      g.bezierCurveTo(size * 0.76, size * 0.12, size * 0.28, size * 0.02, size * 0.04, -size * 0.04);
      g.closePath();
      g.fillStyle = GOLD_SOFT;
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(size * 0.16, -size * 0.26);
      g.quadraticCurveTo(size * 0.55, -size * 0.62, size * 0.82, -size * 0.42);
      g.moveTo(size * 0.26, -size * 0.2);
      g.quadraticCurveTo(size * 0.52, -size * 0.34, size * 0.62, -size * 0.56);
      g.strokeStyle = INK_SOFT;
      g.lineWidth = 0.6 * fs;
      g.stroke();
      g.strokeStyle = INK;
      g.lineWidth = 0.95 * fs;
      // 下翅
      g.beginPath();
      g.moveTo(size * 0.04, size * 0.02);
      g.bezierCurveTo(size * 0.62, size * 0.12, size * 0.92, size * 0.48, size * 0.72, size * 0.72);
      g.bezierCurveTo(size * 0.48, size * 0.9, size * 0.16, size * 0.5, size * 0.04, size * 0.26);
      g.closePath();
      g.fillStyle = 'rgba(236,231,214,0.07)';
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(size * 0.5, size * 0.42, size * 0.08, 0, TAU);
      g.fillStyle = GOLD;
      g.fill();
      g.restore();
    }
    g.restore();
  };

  /* ---------------- 秘密花园 · 椭圆外密铺花团（圆填充，避免图案堆叠） ---------------- */
  const pf = clamp(minDim / 900, 0.8, 1.08);
  const cells = [];
  const gap = 0.35 * fs;

  // 空间哈希：快速判定圆与圆不相交
  const bucketSize = 112 * pf;
  const buckets = new Map();
  const bkey = (gx, gy) => gx * 100003 + gy;
  const addCell = (cell) => {
    cells.push(cell);
    const gx = Math.floor(cell.x / bucketSize);
    const gy = Math.floor(cell.y / bucketSize);
    const k = bkey(gx, gy);
    let arr = buckets.get(k);
    if (!arr) {
      arr = [];
      buckets.set(k, arr);
    }
    arr.push(cell);
  };
  const collides = (x, y, R) => {
    const gx = Math.floor(x / bucketSize);
    const gy = Math.floor(y / bucketSize);
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const arr = buckets.get(bkey(gx + ox, gy + oy));
        if (!arr) continue;
        for (const c of arr) {
          if (Math.hypot(c.x - x, c.y - y) < R + c.R + gap) return true;
        }
      }
    }
    return false;
  };
  const cellFits = (x, y, R) => {
    if (x < 1 || x > w - 1 || y < 1 || y > h - 1) return false;
    if (clr(x, y) < R + 1.5 * fs) return false;
    if (R >= 18 * pf && uiPadHit(x, y, R * 0.5)) return false;
    if (collides(x, y, R)) return false;
    return true;
  };

  const maxCells = clamp(Math.round(areaOut / (170 * pf * pf)), 48, 210);
  const goldHeroIdx = Math.floor(rng.next() * 4);
  const tintHeroIdx = (goldHeroIdx + 2) % 4;
  const heroKinds = ['peony', 'daisy', 'daisy', 'peony'];
  const corners = [
    [0, 0],
    [w, 0],
    [0, h],
    [w, h],
  ];

  // 1) 四角主花（先用较大的圆锚定，避开字标 / 提示的圆心区域）
  for (let ci = 0; ci < 4; ci++) {
    const [cx0, cy0] = corners[ci];
    const sx = cx0 === 0 ? 1 : -1;
    const sy = cy0 === 0 ? 1 : -1;
    let placed = null;
    for (const tryR of [49, 43, 37, 31, 25, 20]) {
      const R = tryR * pf;
      const minIn = R * 0.62;
      const spanX = Math.min(w * 0.43, 300 * pf);
      const spanY = Math.min(h * 0.47, 300 * pf);
      const step = Math.max(5 * pf, 3.4);
      let best = null;
      let bestScore = -Infinity;
      for (let yy = minIn; yy <= spanY; yy += step) {
        for (let xx = minIn; xx <= spanX; xx += step) {
          const x = cx0 + sx * xx;
          const y = cy0 + sy * yy;
          if (!cellFits(x, y, R)) continue;
          const c = clr(x, y);
          const diag = Math.abs(xx - yy) / Math.max(1, xx + yy);
          const score = c - diag * 10 * pf - Math.hypot(xx, yy) * 0.06;
          if (score > bestScore) {
            bestScore = score;
            best = { x, y };
          }
        }
      }
      if (best) {
        placed = { x: best.x, y: best.y, R, hero: true, heroIdx: ci };
        break;
      }
    }
    if (!placed) continue;
    placed.kind = heroKinds[ci];
    if (placed.kind === 'peony' && placed.R < 27 * pf) placed.kind = 'daisy';
    placed.gold = ci === goldHeroIdx;
    placed.tint = ci === tintHeroIdx ? TINTS[Math.floor(rng.next() * TINTS.length)] : null;
    placed.rot = rng.next() * TAU;
    addCell(placed);
  }

  // 2) 椭圆外候选点网格（抖动） → 大→小逐级密铺
  const cand = [];
  const cstep = Math.max(3.1 * pf, 2.4);
  for (let gy = 1; gy < h; gy += cstep) {
    for (let gx = 1; gx < w; gx += cstep) {
      const x = gx + (rng.next() - 0.5) * cstep * 0.55;
      const y = gy + (rng.next() - 0.5) * cstep * 0.55;
      if (x < 1 || x > w - 1 || y < 1 || y > h - 1) continue;
      const c = clr(x, y);
      if (c < 5.0 * pf) continue;
      cand.push({ x, y, c });
    }
  }
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = cand[i];
    cand[i] = cand[j];
    cand[j] = tmp;
  }
  const radiusSchedule = [28, 23, 18.5, 14.5, 11.2, 8.8, 7.0, 5.6, 4.6].map((v) => v * pf);
  for (const R of radiusSchedule) {
    if (cells.length >= maxCells) break;
    for (const p of cand) {
      if (cells.length >= maxCells) break;
      if (p.c < R + 1.2 * fs) continue;
      if (R >= 18 * pf && uiPadHit(p.x, p.y, R * 0.5)) continue;
      if (collides(p.x, p.y, R)) continue;
      addCell({ x: p.x, y: p.y, R, rot: rng.next() * TAU, gold: false, kind: '' });
    }
  }

  // 3) 给每个圆分配纹样（花 / 叶团 / 浆果 / 小卷叶 / 蝴蝶），控制赭金比例
  let bflyUsed = 0;
  const flowerKinds = new Set(['peony', 'daisy', 'star', 'blossom', 'tinyFlower']);
  for (const c of cells) {
    if (c.hero) continue;
    const rn = c.R / pf;
    const roll = rng.next();
    if (rn >= 24) {
      c.kind = roll < 0.34 ? 'peony' : roll < 0.72 ? 'daisy' : roll < 0.86 ? 'blossom' : 'rosette';
    } else if (rn >= 15) {
      if (roll < 0.26) c.kind = 'daisy';
      else if (roll < 0.36) c.kind = 'peony';
      else if (roll < 0.54) c.kind = 'blossom';
      else if (roll < 0.66) c.kind = 'star';
      else if (roll < 0.82) c.kind = 'rosette';
      else if (roll < 0.92) c.kind = 'berries';
      else c.kind = 'sprig';
    } else if (rn >= 9) {
      if (roll < 0.28) c.kind = 'blossom';
      else if (roll < 0.44) c.kind = 'daisy';
      else if (roll < 0.56) c.kind = 'star';
      else if (roll < 0.72) c.kind = 'rosette';
      else if (roll < 0.84) c.kind = 'berries';
      else if (roll < 0.9 && bflyUsed < 2) {
        c.kind = 'butterfly';
        bflyUsed++;
      } else if (roll < 0.95) c.kind = 'sprig';
      else c.kind = 'blossom';
    } else if (rn >= 6) {
      c.kind = roll < 0.26 ? 'tinyFlower' : roll < 0.46 ? 'rosette' : roll < 0.68 ? 'sprig' : roll < 0.86 ? 'berries' : 'dots';
    } else {
      c.kind = roll < 0.3 ? 'tinyFlower' : roll < 0.55 ? 'berries' : roll < 0.8 ? 'sprig' : 'dots';
    }
    if (flowerKinds.has(c.kind)) {
      const roll2 = rng.next();
      if (roll2 < 0.12) c.gold = true;
      else if (roll2 < 0.27) c.tint = TINTS[Math.floor(rng.next() * TINTS.length)];
    }
    if (c.kind === 'peony' && c.R < 17 * pf) c.kind = 'daisy';
    if (c.kind === 'daisy' && c.R < 10 * pf) c.kind = 'blossom';
    c.gold = c.gold && flowerKinds.has(c.kind);
    if (c.gold) c.tint = null;
    if (c.tint && !flowerKinds.has(c.kind)) c.tint = null;
  }

  /* ---------------- 逐圆绘制（所有图案严格限制在自己的圆内，互不堆叠） ---------------- */
  const leafStyleCycle = ['line', 'sage', 'line', 'hatch', 'line', 'sage'];
  const drawFlowerCell = (c) => {
    const { x, y, R, rot, gold, tint } = c;
    const kind = c.kind;
    const Rh =
      kind === 'peony' ? R * 0.57 : kind === 'daisy' ? R * 0.55 : kind === 'star' ? R * 0.53 : kind === 'tinyFlower' ? R * 0.54 : R * 0.5;
    const nLeaves = R >= 24 * pf ? 9 : R >= 15 * pf ? 7 : R >= 9 * pf ? 5 : 3;
    const baseR = Math.min(Rh * 0.34, R * 0.2);
    // 环形叶：风车式错落放射，填满圆内又不交叉、不出圆
    for (let i = 0; i < nLeaves; i++) {
      const swirl = 0.22 + (i % 2 ? 0.06 : -0.04);
      const ang = rot + (i / nLeaves) * TAU + swirl + (i % 3 === 1 ? 0.08 : 0);
      const tipR = R * (i % 3 === 0 ? 0.92 : i % 3 === 1 ? 0.83 : 0.88);
      const len = Math.max(4 * fs, tipR - baseR);
      const wid = len * (0.29 + (i % 3) * 0.025);
      const bx = x + Math.cos(ang) * baseR;
      const by = y + Math.sin(ang) * baseR;
      const style = leafStyleCycle[(i + (c.heroIdx || 0) * 2 + (c.hero ? 0 : 1)) % leafStyleCycle.length];
      const useSolid = c.hero && i === Math.floor(nLeaves / 2) && kind === 'peony';
      drawLeaf(bx, by, len, wid, ang, useSolid ? 'solid' : style, useSolid ? 0.84 : 0.78);
    }
    // 小花头（深色花瓣底遮住叶根，线条干净）
    if (kind === 'peony') drawPeony(x, y, Rh, { gold, tint });
    else if (kind === 'daisy') drawDaisy(x, y, Rh, { gold, tint });
    else if (kind === 'star') drawStar(x, y, Rh, { gold, tint });
    else drawSmallBlossom(x, y, Rh, { gold, tint });
    // 叶隙里的小点 / 小浆果（仅在圆内，不另起线条）
    if (R >= 15 * pf) {
      const spots = R >= 24 * pf ? 2 : 1;
      for (let k = 0; k < spots; k++) {
        const a = rot + 0.6 + (k * TAU) / spots + (rng.next() - 0.5) * 0.4;
        const d = R * (0.66 + rng.next() * 0.08);
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d;
        const rr = (1.3 + rng.next() * 1.1) * fs;
        g.beginPath();
        g.arc(px, py, rr, 0, TAU);
        g.fillStyle = k === 0 ? (tint ? tint.soft : GOLD_SOFT) : INK;
        g.fill();
      }
    }
  };

  const drawRosetteCell = (c) => {
    const { x, y, R, rot } = c;
    const nOuter = R >= 17 * pf ? 6 : R >= 10 * pf ? 5 : 3;
    for (let i = 0; i < nOuter; i++) {
      const ang = rot + 0.32 + (i / nOuter) * TAU + (i % 2 ? 0.08 : -0.05);
      const len = R * (i % 3 === 0 ? 0.9 : i % 3 === 1 ? 0.8 : 0.86);
      const wid = len * (0.29 + (i % 3) * 0.022);
      const off = R * 0.07;
      const bx = x + Math.cos(ang - 1.1) * off;
      const by = y + Math.sin(ang - 1.1) * off;
      drawLeaf(bx, by, len, wid, ang, leafStyleCycle[(i + 1) % leafStyleCycle.length], 0.78);
    }
    const nInner = nOuter >= 5 ? 4 : 3;
    for (let i = 0; i < nInner; i++) {
      const ang = rot - 0.25 + ((i + 0.5) / nInner) * TAU;
      const len = R * 0.55;
      const wid = len * 0.32;
      const off = R * 0.05;
      const bx = x + Math.cos(ang + 1.2) * off;
      const by = y + Math.sin(ang + 1.2) * off;
      drawLeaf(bx, by, len, wid, ang, i % 2 ? 'sage' : 'line', 0.72);
    }
    // 中心小浆果 / 卷叶心
    const br = Math.max(1.8 * fs, R * 0.11);
    g.beginPath();
    g.arc(x, y, br * 1.4, 0, TAU);
    g.fillStyle = PETAL_DARK;
    g.fill();
    for (let k = 0; k < 3; k++) {
      const a = rot + (k / 3) * TAU;
      g.beginPath();
      g.arc(x + Math.cos(a) * br * 0.85, y + Math.sin(a) * br * 0.85, br * 0.8, 0, TAU);
      g.fillStyle = k === 0 ? GOLD_SOFT : 'rgba(236,231,214,0.16)';
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 0.72 * fs;
      g.stroke();
    }
  };

  const drawBerriesCell = (c) => {
    const { x, y, R, rot } = c;
    // 两片背叶
    for (const s of [-1, 1]) {
      const ang = rot + Math.PI + s * 0.95;
      const len = R * 0.76;
      drawLeaf(x, y, len, len * 0.3, ang, s < 0 ? 'line' : 'sage', 0.74);
    }
    // 浆果团（围绕中心不超过 0.84R）
    const n = R >= 12 * pf ? 6 : 4;
    const cr = R * 0.2;
    const ringD = R * 0.44;
    const pts = [{ bx: x, by: y, r: cr * 1.08 }];
    for (let i = 0; i < n - 1; i++) {
      const a = rot + (i / (n - 1)) * TAU;
      pts.push({ bx: x + Math.cos(a) * ringD, by: y + Math.sin(a) * ringD, r: cr * (i % 2 ? 0.82 : 0.96) });
    }
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      g.beginPath();
      g.arc(p.bx, p.by, p.r, 0, TAU);
      g.fillStyle = PETAL_DARK;
      g.fill();
      g.fillStyle = i % 3 === 0 ? GOLD_SOFT : i % 3 === 1 ? 'rgba(236,231,214,0.16)' : 'rgba(236,231,214,0.05)';
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 0.86 * fs;
      g.stroke();
      g.beginPath();
      g.arc(p.bx - p.r * 0.28, p.by - p.r * 0.28, Math.max(0.6 * fs, p.r * 0.2), 0, TAU);
      g.fillStyle = INK;
      g.fill();
    }
  };

  const drawSprigCell = (c) => {
    const { x, y, R, rot } = c;
    // 先画一根卷须（占一个扇区，避免与叶交叉）
    const curlAng = rot + Math.PI * 0.95;
    const curlSize = Math.max(4 * fs, R * 0.52);
    const cs = Math.cos(curlAng);
    const sn = Math.sin(curlAng);
    if (tendrilFits(x + cs * R * 0.08, y + sn * R * 0.08, curlAng, curlSize, 1, null)) {
      drawTendril(x + cs * R * 0.08, y + sn * R * 0.08, curlAng, curlSize, 1, 0.62);
    }
    // 3–4 片对称叶，从圆心放射
    const nL = R >= 12 * pf ? 4 : 3;
    const spread = 2.0;
    for (let i = 0; i < nL; i++) {
      const tt = nL === 1 ? 0 : i / (nL - 1);
      const ang = rot - spread * 0.5 + tt * spread + (i % 2 ? 0.06 : -0.06);
      const baseR = R * 0.07;
      const tipR = R * (i === Math.floor(nL / 2) ? 0.87 : 0.79);
      const len = tipR - baseR;
      const wid = len * (0.31 + (i % 2) * 0.02);
      drawLeaf(x + Math.cos(ang) * baseR, y + Math.sin(ang) * baseR, len, wid, ang, leafStyleCycle[i % leafStyleCycle.length], 0.78);
    }
  };

  const drawTinyFlowerCell = (c) => {
    const { x, y, R, rot, gold, tint } = c;
    for (let i = 0; i < 2; i++) {
      const ang = rot + Math.PI * 0.5 + i * Math.PI;
      const len = R * 0.72;
      drawLeaf(x, y, len, len * 0.32, ang, i === 0 ? 'line' : 'sage', 0.72);
    }
    drawSmallBlossom(x, y, R * 0.62, { gold, tint });
  };

  const drawDotsCell = (c) => {
    const { x, y, R, rot } = c;
    const pts = [
      { dx: 0, dy: 0, r: R * 0.22 },
      { dx: Math.cos(rot) * R * 0.44, dy: Math.sin(rot) * R * 0.44, r: R * 0.17 },
      { dx: Math.cos(rot + 2.3) * R * 0.42, dy: Math.sin(rot + 2.3) * R * 0.42, r: R * 0.16 },
      { dx: Math.cos(rot + 4.2) * R * 0.4, dy: Math.sin(rot + 4.2) * R * 0.4, r: R * 0.15 },
    ];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      g.beginPath();
      g.arc(x + p.dx, y + p.dy, p.r, 0, TAU);
      g.fillStyle = PETAL_DARK;
      g.fill();
      g.fillStyle = i % 2 ? GOLD_SOFT : 'rgba(236,231,214,0.12)';
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 0.85 * fs;
      g.stroke();
    }
  };

  for (const c of cells) {
    const kind = c.kind;
    if (kind === 'rosette') drawRosetteCell(c);
    else if (kind === 'berries') drawBerriesCell(c);
    else if (kind === 'sprig') drawSprigCell(c);
    else if (kind === 'dots') drawDotsCell(c);
    else if (kind === 'butterfly') drawButterfly(c.x, c.y, c.R * 0.4, c.rot);
    else if (kind === 'tinyFlower') drawTinyFlowerCell(c);
    else drawFlowerCell(c);
  }

  /* ---------------- 圆与圆之间的细小空隙：点彩小花星 ---------------- */
  const fillers = [];
  const fillStep = Math.max(5.2 * pf, 3.8);
  for (let gy = 2; gy < h; gy += fillStep) {
    for (let gx = 2; gx < w; gx += fillStep) {
      const x = gx + (rng.next() - 0.5) * fillStep * 0.7;
      const y = gy + (rng.next() - 0.5) * fillStep * 0.7;
      if (x < 2 || x > w - 2 || y < 2 || y > h - 2) continue;
      if (clr(x, y) < 4.2 * fs) continue;
      // 必须落在所有圆之外（真正填缝，不压任何图案）
      let inside = false;
      const gx0 = Math.floor(x / bucketSize);
      const gy0 = Math.floor(y / bucketSize);
      for (let oy = -1; oy <= 1 && !inside; oy++) {
        for (let ox = -1; ox <= 1 && !inside; ox++) {
          const arr = buckets.get(bkey(gx0 + ox, gy0 + oy));
          if (!arr) continue;
          for (const c of arr) {
            if (Math.hypot(c.x - x, c.y - y) < c.R * 0.94 + 4.0 * pf) {
              inside = true;
              break;
            }
          }
        }
      }
      if (inside) continue;
      if (fillers.some((f) => Math.hypot(f.x - x, f.y - y) < 7.0 * pf)) continue;
      fillers.push({ x, y, kind: rng.next() < 0.45 ? 'star' : rng.next() < 0.7 ? 'dots' : 'blossom' });
      if (fillers.length >= 110) break;
    }
    if (fillers.length >= 110) break;
  }
  for (const f of fillers) {
    if (f.kind === 'star') drawStar(f.x, f.y, 3.3 * pf, { gold: false, petals: 6 });
    else if (f.kind === 'blossom') drawSmallBlossom(f.x, f.y, 2.8 * pf, { gold: false });
    else {
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * TAU + 0.4;
        const px = f.x + Math.cos(a) * 1.7 * pf;
        const py = f.y + Math.sin(a) * 1.7 * pf;
        if (clr(px, py) < 2 * fs) continue;
        g.beginPath();
        g.arc(px, py, 0.72 * fs, 0, TAU);
        g.fillStyle = k === 0 ? GOLD_SOFT : INK;
        g.globalAlpha = 0.72;
        g.fill();
        g.globalAlpha = 1;
      }
    }
  }

  // 字标 / 右下提示下方小范围柔和压暗（只保证文字清晰，周围花团仍可见）
  g.globalAlpha = 1;
  for (const r of uiPads) {
    const cx = r.x + r.w * 0.42;
    const cy = r.y + r.h * 0.5;
    const rx = r.w * 0.68;
    const ry = r.h * 1.16;
    g.save();
    g.translate(cx, cy);
    g.scale(rx, ry);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, 'rgba(4, 4, 4, 0.86)');
    grad.addColorStop(0.58, 'rgba(4, 4, 4, 0.52)');
    grad.addColorStop(1, 'rgba(4, 4, 4, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.fill();
    g.restore();
  }

  g.globalAlpha = 1;
  g.restore();
}
