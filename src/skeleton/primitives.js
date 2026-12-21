/**
 * 骨骼点阵的几何基元（纯计算，不碰 DOM）。
 *
 * 所有骨头最终都变成一堆白点：{ x,y,z, nx,ny,nz, r, a, delay, tag, part }
 *   · x,y,z      模型坐标（x 右 / y 上 / z 朝观众）
 *   · nx,ny,nz   表面法线，用来做朝向剔除 + 光照
 *   · r, a       该点的大小 / 透明度倍率（默认 1）
 *   · delay      开场时这个点开始出现的延迟（由 index.js 统一分配）
 *   · tag / part 解剖标签（如 'rib3' / 'toothU1' / 'carpal'），自检与后续纹身定位用
 *
 * 光滑曲线不好画 → 用点模拟：每条骨头都在 3D 表面上采样，
 * 点的疏密、大小、明暗随曲面和法线变化，而不是画一条实线。
 */

import { TAU, clamp, cross3, dist3, dot3, normalize3 } from '../core/math.js';

export class DotBag {
  constructor() {
    this.dots = [];
    this.tag = '';
    this.part = '';
  }

  set(tag, part = this.part) {
    this.tag = tag;
    this.part = part;
  }

  add(x, y, z, nx, ny, nz, r = 1, a = 1) {
    const n = normalize3(nx, ny, nz);
    this.dots.push({
      x,
      y,
      z,
      nx: n[0],
      ny: n[1],
      nz: n[2],
      r,
      a,
      delay: 0,
      tag: this.tag,
      part: this.part,
    });
  }
}

/** 椭圆周长（Ramanujan 近似），用来决定每一圈点有多少个 */
export function ellipsePerimeter(a, b) {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

/**
 * 轮廓表插值：rows = [[y, halfWidth, halfDepth, zCenter], ...]（y 递增）
 * 段内用 smoothstep 过渡，保证轮廓和导数都平滑。
 */
export function makeProfile(rows) {
  return {
    rows,
    at(y) {
      if (y <= rows[0][0]) {
        const r = rows[0];
        return { w: r[1], d: r[2], zc: r[3] };
      }
      const last = rows[rows.length - 1];
      if (y >= last[0]) {
        return { w: last[1], d: last[2], zc: last[3] };
      }
      let lo = 0;
      let hi = rows.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (rows[mid][0] <= y) lo = mid;
        else hi = mid;
      }
      const a = rows[lo];
      const b = rows[hi];
      let t = (y - a[0]) / (b[0] - a[0]);
      t = t * t * (3 - 2 * t);
      return {
        w: a[1] + (b[1] - a[1]) * t,
        d: a[2] + (b[2] - a[2]) * t,
        zc: a[3] + (b[3] - a[3]) * t,
      };
    },
  };
}

/** Catmull-Rom 曲线取点（pts 是 [[x,y,z], ...]，t ∈ [0,1]） */
export function curveAt(pts, t) {
  const n = pts.length - 1;
  const u = clamp(t, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(u));
  const f = u - i;
  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[i + 1];
  const p3 = pts[Math.min(n, i + 2)];
  const f2 = f * f;
  const f3 = f2 * f;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] =
      0.5 *
      (2 * p1[k] +
        (-p0[k] + p2[k]) * f +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * f2 +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * f3);
  }
  return out;
}

/** 闭合 Catmull-Rom 曲线取点（t ∈ [0,1)） */
export function curveClosedAt(pts, t) {
  const n = pts.length;
  const u = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(u) % n;
  const f = u - Math.floor(u);
  const p0 = pts[(i - 1 + n) % n];
  const p1 = pts[i];
  const p2 = pts[(i + 1) % n];
  const p3 = pts[(i + 2) % n];
  const f2 = f * f;
  const f3 = f2 * f;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] =
      0.5 *
      (2 * p1[k] +
        (-p0[k] + p2[k]) * f +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * f2 +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * f3);
  }
  return out;
}

function rotateAround(v, axis, angle) {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = v[0] * x + v[1] * y + v[2] * z;
  const cx = y * v[2] - z * v[1];
  const cy = z * v[0] - x * v[2];
  const cz = x * v[1] - y * v[0];
  return [
    v[0] * c + cx * s + x * d * (1 - c),
    v[1] * c + cy * s + y * d * (1 - c),
    v[2] * c + cz * s + z * d * (1 - c),
  ];
}

/**
 * 沿一条 3D 曲线铺一圈一圈的点 → 管状骨头（肋骨、锁骨、四肢骨…）
 */
export function addTube(bag, opts) {
  const {
    pts,
    radius,
    spacing,
    rng,
    r = 1,
    a = 1,
    mask,
    normalFilter = null,
    phaseOffset = 0,
  } = opts;
  const N = 180;
  const samples = [];
  let prev = curveAt(pts, 0);
  let total = 0;
  samples.push({ t: 0, p: prev, l: 0 });
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const p = curveAt(pts, t);
    total += dist3(prev, p);
    samples.push({ t, p, l: total });
    prev = p;
  }

  const stations = Math.max(2, Math.round(total / spacing));
  let seg = 0;
  let prevT = null;
  let prevN = null;

  for (let s = 0; s <= stations; s++) {
    const target = (s / stations) * total;
    while (seg < samples.length - 2 && samples[seg + 1].l < target) seg++;
    const a0 = samples[seg];
    const a1 = samples[seg + 1];
    const f = a1.l > a0.l ? clamp((target - a0.l) / (a1.l - a0.l), 0, 1) : 0;
    const t = a0.t + (a1.t - a0.t) * f;
    const p = [
      a0.p[0] + (a1.p[0] - a0.p[0]) * f,
      a0.p[1] + (a1.p[1] - a0.p[1]) * f,
      a0.p[2] + (a1.p[2] - a0.p[2]) * f,
    ];

    const ta = curveAt(pts, Math.max(0, t - 0.004));
    const tb = curveAt(pts, Math.min(1, t + 0.004));
    const tangent = normalize3(tb[0] - ta[0], tb[1] - ta[1], tb[2] - ta[2]);

    let normal;
    if (!prevT) {
      const ref = Math.abs(tangent[0]) < 0.82 ? [1, 0, 0] : [0, 0, 1];
      normal = normalize3(...cross3(tangent, ref));
    } else {
      const axis = cross3(prevT, tangent);
      const sinA = Math.hypot(axis[0], axis[1], axis[2]);
      const cosA = clamp(dot3(prevT, tangent), -1, 1);
      if (sinA > 1e-6) {
        normal = rotateAround(
          prevN,
          [axis[0] / sinA, axis[1] / sinA, axis[2] / sinA],
          Math.atan2(sinA, cosA),
        );
      } else {
        normal = prevN;
      }
    }
    const dn = dot3(normal, tangent);
    normal = normalize3(
      normal[0] - tangent[0] * dn,
      normal[1] - tangent[1] * dn,
      normal[2] - tangent[2] * dn,
    );
    const binormal = cross3(tangent, normal);
    prevT = tangent;
    prevN = normal;

    const rr = typeof radius === 'function' ? radius(t) : radius;
    const ring = Math.max(3, Math.round((TAU * rr) / spacing));
    const phase = (s % 2) * 0.5 + phaseOffset;
    const step = TAU / ring;
    for (let k = 0; k < ring; k++) {
      const phi = step * (k + phase) + rng.jitter(0.32 * step);
      const c = Math.cos(phi);
      const sn = Math.sin(phi);
      const ox = normal[0] * c + binormal[0] * sn;
      const oy = normal[1] * c + binormal[1] * sn;
      const oz = normal[2] * c + binormal[2] * sn;
      const rad = rr * (0.94 + 0.12 * rng.next());
      if (normalFilter && !normalFilter(ox, oy, oz)) continue;
      const x = p[0] + ox * rad;
      const y = p[1] + oy * rad;
      const z = p[2] + oz * rad;
      if (mask && !mask(x, y, z)) continue;
      bag.add(x, y, z, ox, oy, oz, r, a);
    }
  }
}

/**
 * 旋转体 / 超椭圆截面表面采样：
 *   profile 给出每个高度 y 的半宽 w、半深 d、中心 zc
 *   exponent = 2 → 椭圆截面；>2 → 更方、更平（例如正面较平的头骨 / 躯干）
 */
export function addLoft(bag, opts) {
  const {
    profile,
    y0,
    y1,
    spacing,
    rng,
    mask,
    r = 1,
    a = 1,
    rowSpacing = 0.94,
    exponent = 2,
    yJitter = 0.24,
    thetaJitter = 0.3,
  } = opts;
  const e = 2 / exponent;
  const rows = Math.max(1, Math.round((y1 - y0) / (spacing * rowSpacing)));
  const rowGap = (y1 - y0) / rows;

  const surf = (y, th, p) => {
    const st = Math.sin(th);
    const ct = Math.cos(th);
    const sx = Math.sign(st) * Math.pow(Math.abs(st), e);
    const cz = Math.sign(ct) * Math.pow(Math.abs(ct), e);
    return [(p.xc || 0) + p.w * sx, y, p.zc + p.d * cz];
  };

  for (let i = 0; i <= rows; i++) {
    let y = y0 + rowGap * i;
    if (i > 0 && i < rows) y += rng.jitter(yJitter * rowGap);
    const p = profile.at(y);
    if (p.w < 0.004 || p.d < 0.004) continue;

    const per = ellipsePerimeter(p.w, p.d) * (exponent > 2.05 ? 1.07 : 1);
    const cols = Math.max(5, Math.round(per / spacing));
    const step = TAU / cols;
    const phase = (i % 2) * 0.5;

    const yA = Math.max(y0 - 0.03, y - 0.0015);
    const yB = Math.min(y1 + 0.03, y + 0.0015);
    const pA = profile.at(yA);
    const pB = profile.at(yB);
    const dth = 0.004;

    for (let k = 0; k < cols; k++) {
      const th = step * (k + phase) + rng.jitter(thetaJitter * step);
      const pt = surf(y, th, p);

      // 数值差分求法线：p_y × p_θ，再翻到朝外
      const ptT = surf(y, th + dth, p);
      const ptTm = surf(y, th - dth, p);
      const tth = [ptT[0] - ptTm[0], 0, ptT[2] - ptTm[2]];
      const ptY = surf(yB, th, pB);
      const ptYm = surf(yA, th, pA);
      const ty = [ptY[0] - ptYm[0], yB - yA, ptY[2] - ptYm[2]];
      let nx = ty[1] * tth[2] - ty[2] * tth[1];
      let ny = ty[2] * tth[0] - ty[0] * tth[2];
      let nz = ty[0] * tth[1] - ty[1] * tth[0];
      const xc = p.xc || 0;
      if (nx * (pt[0] - xc) + nz * (pt[2] - p.zc) < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const n = normalize3(nx, ny, nz);
      if (mask && !mask(pt[0], y, pt[2], n[0], n[1], n[2])) continue;
      bag.add(pt[0], y, pt[2], n[0], n[1], n[2], r, a);
    }
  }
}

/** 椭球表面撒点：关节头、骨髁、腕骨等 */
export function addEllipsoid(bag, opts) {
  const { center, radii, spacing, rng, mask, r = 1, a = 1 } = opts;
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radii;
  const profile = {
    at(y) {
      const t = (y - cy) / ry;
      const h = Math.sqrt(Math.max(0, 1 - t * t));
      return { w: rx * h, d: rz * h, xc: cx, zc: cz };
    },
  };
  addLoft(bag, {
    profile,
    y0: cy - ry * 0.93,
    y1: cy + ry * 0.93,
    spacing,
    rng,
    mask,
    r,
    a,
  });
  if (!mask || mask(cx, cy + ry, cz, 0, 1, 0)) bag.add(cx, cy + ry, cz, 0, 1, 0, r, a);
  if (!mask || mask(cx, cy - ry, cz, 0, -1, 0)) bag.add(cx, cy - ry, cz, 0, -1, 0, r, a);
}

/**
 * 沿一条 3D 曲线铺单排点（闭合或开放）：
 * 用来画眼眶边缘、骨缝、骨嵴、肋软骨、下颌下缘等“线状”的骨性标志。
 *
 * opts:
 *   pts      控制点 [[x,y,z], ...]
 *   closed   是否闭合
 *   spacing  点间距
 *   r, a     点的倍率
 *   normal   固定法线 [x,y,z]（默认为 +z）
 *   normalFn (p, t) => [x,y,z]，可选的动态法线
 *   mask     (p, t) => boolean
 *   jitterXY 垂直于曲线的微小抖动（模型单位）
 */
export function addLineDots(bag, opts) {
  const {
    pts,
    closed = false,
    spacing,
    rng,
    r = 1,
    a = 1,
    normal = [0, 0, 1],
    normalFn = null,
    mask = null,
    jitterXY = 0,
  } = opts;
  const at = closed ? (t) => curveClosedAt(pts, t) : (t) => curveAt(pts, t);
  const N = 160;
  const samples = [];
  let prev = at(0);
  let total = 0;
  samples.push({ t: 0, p: prev, l: 0 });
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const p = at(t);
    total += dist3(prev, p);
    samples.push({ t, p, l: total });
    prev = p;
  }
  const stations = Math.max(2, Math.round(total / spacing));
  const count = closed ? stations : stations + 1;
  let seg = 0;
  for (let s = 0; s < count; s++) {
    const target = ((s + (closed ? 0.5 : 0)) / stations) * total;
    while (seg < samples.length - 2 && samples[seg + 1].l < target) seg++;
    const a0 = samples[seg];
    const a1 = samples[seg + 1];
    const f = a1.l > a0.l ? clamp((target - a0.l) / (a1.l - a0.l), 0, 1) : 0;
    const t = a0.t + (a1.t - a0.t) * f;
    const p = [
      a0.p[0] + (a1.p[0] - a0.p[0]) * f,
      a0.p[1] + (a1.p[1] - a0.p[1]) * f,
      a0.p[2] + (a1.p[2] - a0.p[2]) * f,
    ];
    if (jitterXY > 0) {
      p[0] += rng.jitter(jitterXY);
      p[1] += rng.jitter(jitterXY);
    }
    if (mask && !mask(p, t)) continue;
    const n = normalFn ? normalFn(p, t) : normal;
    bag.add(p[0], p[1], p[2], n[0], n[1], n[2], r, a);
  }
}

/**
 * 正面投影网格版旋转体：在模型的 (x, y) 平面按方格取点，再贴到朝观众的
 * 前表面上（z 由超椭圆截面方程求出）。
 * 效果接近参考图里的“halftone 印刷网格”：额头/脸颊上的点排成整齐的行列，
 * 但又确实位于 3D 曲面上（法线、深度、转动都跟着 3D 走）。
 *
 * opts.weight(x,y,z,nx,ny,nz) -> [rScale, aScale] 可按面部起伏做明暗
 */
export function addFrontGridLoft(bag, opts) {
  const {
    profile,
    y0,
    y1,
    spacing,
    rng,
    exponent = 2,
    mask,
    r = 1,
    a = 1,
    jitter = 0.12,
    edge = 0.985,
    weight = null,
    side = 1, // +1 贴正面 / -1 贴背面
  } = opts;
  const nExp = exponent;
  const zSurf = (x, y) => {
    const p = profile.at(y);
    const t = Math.min(0.995, Math.abs(x) / p.w);
    return p.zc + side * p.d * Math.pow(Math.max(0, 1 - Math.pow(t, nExp)), 1 / nExp);
  };
  const rows = Math.max(1, Math.round((y1 - y0) / (spacing * 0.95)));
  const gap = (y1 - y0) / rows;
  for (let i = 0; i <= rows; i++) {
    const yBase = y0 + gap * i;
    const p0 = profile.at(yBase);
    if (p0.w < 0.004) continue;
    const cols = Math.floor((p0.w * edge) / spacing);
    for (let k = -cols; k <= cols; k++) {
      const x = k * spacing + rng.jitter(jitter * spacing);
      const y = yBase + rng.jitter(jitter * gap);
      const p = profile.at(y);
      if (Math.abs(x) > p.w * edge) continue;
      const z = zSurf(x, y);
      const e = 0.004;
      const dzdx = (zSurf(x + e, y) - zSurf(x - e, y)) / (2 * e);
      const dzdy = (zSurf(x, y + e) - zSurf(x, y - e)) / (2 * e);
      const nn = normalize3(-dzdx, -dzdy, 1);
      // 按径向朝外修正法线方向（side=-1 时翻成 -z）
      if (nn[2] * (z - p.zc) < 0) {
        nn[0] = -nn[0];
        nn[1] = -nn[1];
        nn[2] = -nn[2];
      }
      if (mask && !mask(x, y, z, nn[0], nn[1], nn[2])) continue;
      let rr = r;
      let aa = a;
      if (weight) {
        const wgt = weight(x, y, z, nn[0], nn[1], nn[2]);
        rr *= wgt[0];
        aa *= wgt[1];
      }
      bag.add(x, y, z, nn[0], nn[1], nn[2], rr, Math.min(1, aa));
    }
  }
}
