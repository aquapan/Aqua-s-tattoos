import { clamp, normalize3, smoothstep, TAU } from '../core/math.js';
import { addLineDots } from './primitives.js';

/**
 * 写实骨盆（正位）：
 *   · 髋骨 2（髂骨 + 坐骨 + 耻骨融合）：髂嵴 S 形、髂前上棘 / 髂前下棘、
 *     髂窝（凹面）、弓状线 + 耻骨梳（骨盆入口界线）、髋臼（髋臼缘 + 髋臼窝）、
 *     闭孔（大椭圆孔）、坐骨体 / 坐骨结节 / 坐骨支、耻骨体 / 耻骨上下支 / 耻骨联合
 *   · 骶骨 1（5 块融合）：岬、4 对骶前孔、中央骶嵴、骶翼
 *   · 尾骨 1（3–5 块融合）：分节的小三角形
 *
 * 比例基准：颅高 22cm ≈ 0.46 模型单位（1cm ≈ 0.0209）；髂嵴最高点约 y=-0.28，
 * 髋臼中心 y≈-0.555，坐骨结节最低 y≈-0.80，耻骨联合 y≈-0.545~-0.61。
 */


// 右侧半骨盆轮廓（x>=0；左侧镜像）
const HEMI = [
  [0.062, -0.392], // 骶髂关节内侧上角
  [0.1, -0.342],
  [0.158, -0.3],
  [0.212, -0.282], // 髂嵴最高点附近
  [0.252, -0.312],
  [0.268, -0.348], // 髂前上棘
  [0.256, -0.378], // 棘下切迹
  [0.243, -0.4], // 髂前下棘
  [0.25, -0.455],
  [0.258, -0.5],
  [0.264, -0.552], // 髋臼外侧缘（骨盆最宽处之一）
  [0.253, -0.605],
  [0.228, -0.66],
  [0.208, -0.71],
  [0.195, -0.748],
  [0.188, -0.775],
  [0.17, -0.795],
  [0.145, -0.803], // 坐骨结节底（圆钝）
  [0.118, -0.797],
  [0.095, -0.775],
  [0.078, -0.745],
  [0.055, -0.71], // 坐骨耻骨支下缘
  [0.028, -0.662],
  [0.008, -0.61], // 耻骨联合下角
  [0.008, -0.545], // 耻骨联合上角
  [0.036, -0.515], // 耻骨结节
  [0.075, -0.5], // 耻骨上支
  [0.092, -0.465], // 弓状线
  [0.075, -0.44],
  [0.064, -0.415],
];

const ILIUM_HOLE = { cx: 0.206, cy: -0.555, rx: 0.043, ry: 0.046 }; // 髋臼窝（内部）
const ACETABULUM = { cx: 0.206, cy: -0.555, rx: 0.051, ry: 0.06 }; // 髋臼缘
const OBTURATOR = { cx: 0.112, cy: -0.665, rx: 0.044, ry: 0.057, rot: -0.26 };

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inEllipse(x, y, e, rot = 0, scale = 1) {
  const dx = x - e.cx;
  const dy = y - e.cy;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const u = dx * c + dy * s;
  const v = -dx * s + dy * c;
  return (u * u) / (e.rx * scale * e.rx * scale) + (v * v) / (e.ry * scale * e.ry * scale) < 1;
}

/** 髂骨翼 + 下骨盆的 z（u=|x|；正面朝观众凸凹变化） */
function pelvisZ(u, y) {
  // 髂窝：中间凹下去；髂嵴：边缘抬起
  const fossa = Math.exp(-(((u - 0.155) / 0.115) ** 2 + ((y + 0.405) / 0.125) ** 2));
  const crest = Math.exp(-(((u - 0.19) / 0.15) ** 2 + ((y + 0.292) / 0.07) ** 2));
  const wing = 0.042 + 0.032 * crest - 0.068 * fossa;
  // 下骨盆：耻骨体向前鼓、坐骨略向前
  const pubis = Math.exp(-(((u - 0.035) / 0.05) ** 2 + ((y + 0.575) / 0.04) ** 2));
  const ischium = Math.exp(-(((u - 0.16) / 0.05) ** 2 + ((y + 0.7) / 0.06) ** 2));
  const lower = 0.032 + 0.028 * pubis + 0.014 * ischium;
  const t = smoothstep(-0.53, -0.46, y);
  return lower * (1 - t) + wing * t;
}

function pelvisNormal(u, y, s) {
  const e = 0.004;
  const dzdu = (pelvisZ(u + e, y) - pelvisZ(u - e, y)) / (2 * e);
  const dzdy = (pelvisZ(u, y + e) - pelvisZ(u, y - e)) / (2 * e);
  return normalize3(-s * dzdu, -dzdy, 1);
}

const P3 = (s, u, y, dz = 0) => [s * u, y, pelvisZ(Math.abs(u), y) + dz];

/* ============================================================
   骶骨（5 块融合）+ 尾骨（3–5 块融合）
   ============================================================ */
const SACRUM_ROWS = [
  // [y, 半宽]
  [-0.392, 0.078],
  [-0.43, 0.072],
  [-0.47, 0.062],
  [-0.51, 0.052],
  [-0.55, 0.042],
  [-0.585, 0.032],
  [-0.618, 0.023],
];

function sacrumZ(x, y) {
  const t = clamp((y + 0.618) / (0.618 - 0.392), 0, 1); // 0 尾端 → 1 骶骨底
  const zc = -0.058 + 0.064 * smoothstep(0, 1, t); // 骶岬向前凸
  const w = 0.062 + 0.014 * t;
  const u = clamp(x / w, -1, 1);
  return zc + 0.018 * Math.cos((u * Math.PI) / 2) + 0.006 * Math.sin((t - 0.3) * 2.4);
}

function sacrumNormal(x, y) {
  const e = 0.004;
  const dzdx = (sacrumZ(x + e, y) - sacrumZ(x - e, y)) / (2 * e);
  const dzdy = (sacrumZ(x, y + e) - sacrumZ(x, y - e)) / (2 * e);
  return normalize3(-dzdx, -dzdy, 1);
}

function sacrumHalfW(y) {
  if (y >= SACRUM_ROWS[0][0]) return SACRUM_ROWS[0][1];
  const last = SACRUM_ROWS[SACRUM_ROWS.length - 1];
  if (y <= last[0]) return last[1];
  for (let i = 0; i < SACRUM_ROWS.length - 1; i++) {
    const a = SACRUM_ROWS[i];
    const b = SACRUM_ROWS[i + 1];
    if (y <= a[0] && y >= b[0]) {
      const t = smoothstep(0, 1, (a[0] - y) / (a[0] - b[0]));
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return last[1];
}

// 4 对骶前孔
const FORAMINA = [
  { y: -0.447, x: 0.037, rx: 0.009, ry: 0.008 },
  { y: -0.494, x: 0.032, rx: 0.0085, ry: 0.0075 },
  { y: -0.54, x: 0.026, rx: 0.0078, ry: 0.007 },
  { y: -0.583, x: 0.019, rx: 0.0068, ry: 0.006 },
];

function buildSacrumCoccyx(bag, rng, cfg) {
  const SP = cfg.dots.spacing;
  bag.part = 'pelvis';
  bag.set('sacrum', 'pelvis');

  const step = SP * 0.88;
  for (let gy = -0.39; gy >= -0.622; gy -= step) {
    for (let gx = -0.082; gx <= 0.082; gx += step) {
      const x = gx + rng.jitter(0.16 * step);
      const y = gy + rng.jitter(0.16 * step);
      const w = sacrumHalfW(y);
      if (Math.abs(x) > w) continue;
      // 骶前孔
      let hole = false;
      for (const f of FORAMINA) {
        if (Math.hypot(Math.abs(x) - f.x, y - f.y) < f.rx * 1.08) {
          hole = true;
          break;
        }
      }
      if (hole) continue;
      const n = sacrumNormal(x, y);
      bag.add(x, y, sacrumZ(x, y), n[0], n[1], n[2], 0.88, 0.9);
    }
  }
  // 骶岬（骶骨底前缘）亮线
  bag.set('sacralPromontory', 'pelvis');
  const prom = [];
  for (let i = 0; i <= 10; i++) {
    const x = -0.07 + (0.14 * i) / 10;
    prom.push([x, -0.394 + 0.006 * Math.pow(Math.abs(x) / 0.07, 2), sacrumZ(x, -0.394) + 0.003]);
  }
  addLineDots(bag, {
    pts: prom,
    spacing: SP * 0.88,
    rng,
    r: 0.8,
    a: 0.98,
    normalFn: (p) => sacrumNormal(p[0], -0.394),
  });
  // 骶前孔边缘的小亮环（让孔更像孔）
  bag.set('sacralForaminaRims', 'pelvis');
  for (const f of FORAMINA) {
    for (const s of [-1, 1]) {
      const pts = [];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        const x = s * (f.x + Math.cos(a) * f.rx * 1.25);
        const y = f.y + Math.sin(a) * f.ry * 1.3;
        pts.push([x, y, sacrumZ(x, y) + 0.002]);
      }
      addLineDots(bag, {
        pts,
        closed: true,
        spacing: SP * 0.95,
        rng,
        r: 0.66,
        a: 0.7,
        normalFn: (p) => sacrumNormal(p[0], p[1]),
      });
    }
  }

  // 尾骨：3–4 节小三角形，向下收窄并略向前弯
  bag.set('coccyx', 'pelvis');
  const cocRows = [
    [-0.628, 0.021, -0.049],
    [-0.65, 0.017, -0.045],
    [-0.671, 0.013, -0.04],
    [-0.69, 0.008, -0.036],
  ];
  for (const [y, hw, z] of cocRows) {
    for (let gx = -hw; gx <= hw + 0.001; gx += step * 0.9) {
      const x = gx + rng.jitter(0.0015);
      bag.add(x, y + rng.jitter(0.002), z + 0.008 * Math.cos((x / hw) * 1.4), x * 3, 0.25, 1, 0.84, 0.94);
    }
  }
}

/* ============================================================
   髋骨（髂骨 + 坐骨 + 耻骨）
   ============================================================ */
function buildHipBone(bag, rng, cfg, s) {
  const SP = cfg.dots.spacing;
  const side = s > 0 ? 'L' : 'R';
  bag.part = 'pelvis';

  // ---------- 髂骨翼 + 下骨盆主体 ----------
  bag.set(`hipBone${side}`, 'pelvis');
  const step = SP * 0.95;
  for (let gy = -0.268; gy >= -0.806; gy -= step) {
    for (let gu = 0.004; gu <= 0.27; gu += step) {
      const u = gu + rng.jitter(0.15 * step);
      const y = gy + rng.jitter(0.15 * step);
      if (!inPoly(u, y, HEMI)) continue;
      // 闭孔
      if (inEllipse(u, y, OBTURATOR, OBTURATOR.rot)) continue;
      // 髋臼窝（内部稍后单独画深部阴影点）
      if (inEllipse(u, y, ILIUM_HOLE)) continue;
      const n = pelvisNormal(u, y, s);
      // 髂窝暗一点、髂嵴亮一点 —— 让两片髂骨翼看起来是凹进去的骨板
      const fossa = Math.exp(-(((u - 0.155) / 0.115) ** 2 + ((y + 0.405) / 0.125) ** 2));
      const crest = Math.exp(-(((u - 0.19) / 0.15) ** 2 + ((y + 0.292) / 0.07) ** 2));
      const lower = smoothstep(-0.46, -0.52, y);
      bag.add(
        s * u,
        y,
        pelvisZ(u, y),
        n[0],
        n[1],
        n[2],
        0.98 - 0.1 * fossa - 0.05 * lower,
        (0.96 - 0.2 * fossa + 0.08 * crest) * (1 - 0.06 * lower),
      );
    }
  }

  // ---------- 髂嵴亮线 ----------
  bag.set(`iliacCrest${side}`, 'pelvis');
  const crestPts = [
    [0.066, -0.386],
    [0.085, -0.357],
    [0.115, -0.328],
    [0.155, -0.299],
    [0.195, -0.282],
    [0.225, -0.285],
    [0.25, -0.31],
    [0.265, -0.336],
    [0.268, -0.35],
  ].map(([u, y]) => P3(s, u, y, 0.006));
  addLineDots(bag, {
    pts: crestPts,
    spacing: SP * 0.84,
    rng,
    r: 0.98,
    a: 1.0,
    normalFn: (p) => pelvisNormal(Math.abs(p[0]), p[1], s),
  });

  // ---------- 弓状线 + 耻骨梳（骨盆入口界线） ----------
  bag.set(`pelvicBrim${side}`, 'pelvis');
  const brimPts = [
    [0.066, -0.395],
    [0.067, -0.415],
    [0.076, -0.44],
    [0.092, -0.465],
    [0.075, -0.497],
    [0.042, -0.513],
    [0.022, -0.53],
  ].map(([u, y]) => P3(s, u, y, 0.0035));
  addLineDots(bag, {
    pts: brimPts,
    spacing: SP * 0.88,
    rng,
    r: 0.76,
    a: 0.96,
    normalFn: (p) => pelvisNormal(Math.abs(p[0]), p[1], s),
  });

  // ---------- 闭孔缘 ----------
  bag.set(`obturatorRim${side}`, 'pelvis');
  const obPts = [];
  for (let k = 0; k < 22; k++) {
    const a = (k / 22) * TAU;
    let du = Math.cos(a) * OBTURATOR.rx;
    let dy = Math.sin(a) * OBTURATOR.ry;
    const rot = OBTURATOR.rot;
    // 椭圆逆旋转（局部 → 全局）
    let u = OBTURATOR.cx + du * Math.cos(rot) - dy * Math.sin(rot);
    let y = OBTURATOR.cy + du * Math.sin(rot) + dy * Math.cos(rot);
    obPts.push(P3(s, u, y, 0.0035));
  }
  addLineDots(bag, {
    pts: obPts,
    closed: true,
    spacing: SP * 0.86,
    rng,
    r: 0.76,
    a: 0.95,
    normalFn: (p) => pelvisNormal(Math.abs(p[0]), p[1], s),
  });

  // ---------- 髋臼：髋臼缘（C 形亮环）+ 髋臼窝内部暗点 ----------
  bag.set(`acetabulumRim${side}`, 'pelvis');
  const rimPts = [];
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * TAU;
    const u = ACETABULUM.cx + Math.cos(a) * ACETABULUM.rx;
    const y = ACETABULUM.cy + Math.sin(a) * ACETABULUM.ry;
    // 髋臼朝外前方 → 外缘更靠前
    const dz = 0.004 + 0.012 * Math.max(0, Math.cos(a));
    rimPts.push(P3(s, u, y, dz));
  }
  addLineDots(bag, {
    pts: rimPts,
    closed: true,
    spacing: SP * 0.84,
    rng,
    r: 0.82,
    a: 1.0,
    normalFn: (p) => normalize3(s * 0.35, 0.1, 1),
  });
  // 髋臼窝内部：越靠中心越深越暗，中心留一小块黑色髋臼窝
  bag.set(`acetabulumCup${side}`, 'pelvis');
  const cupStep = SP * 0.84;
  for (let gy = ACETABULUM.cy - ACETABULUM.ry; gy <= ACETABULUM.cy + ACETABULUM.ry; gy += cupStep) {
    for (let gx = -ACETABULUM.rx; gx <= ACETABULUM.rx; gx += cupStep) {
      const u = ACETABULUM.cx + gx + rng.jitter(0.15 * cupStep);
      const y = gy + rng.jitter(0.15 * cupStep);
      const dx = (u - ACETABULUM.cx) / ACETABULUM.rx;
      const dy = (y - ACETABULUM.cy) / ACETABULUM.ry;
      const q = dx * dx + dy * dy;
      if (q >= 0.9) continue;
      if (q < 0.06) continue; // 中央髋臼窝（小暗点）
      const depth = 0.042 * (1 - q);
      bag.add(
        s * u,
        y,
        pelvisZ(u, y) - 0.004 - depth,
        s * -dx * 0.5,
        -dy * 0.5,
        1,
        0.68 + 0.1 * q,
        0.4 + 0.4 * q,
      );
    }
  }

  // ---------- 坐骨耻骨支下缘 + 耻骨联合缘 ----------
  bag.set(`ischiumRim${side}`, 'pelvis');
  const lowerPts = [
    [0.188, -0.778],
    [0.17, -0.797],
    [0.145, -0.805],
    [0.118, -0.799],
    [0.095, -0.777],
    [0.078, -0.747],
    [0.055, -0.71],
    [0.028, -0.662],
    [0.014, -0.632],
    [0.009, -0.61],
  ].map(([u, y]) => P3(s, u, y, 0.0035));
  addLineDots(bag, {
    pts: lowerPts,
    spacing: SP * 0.88,
    rng,
    r: 0.78,
    a: 0.97,
    normalFn: (p) => pelvisNormal(Math.abs(p[0]), p[1], s),
  });

  bag.set(`symphysis${side}`, 'pelvis');
  const symPts = [
    [0.01, -0.607],
    [0.01, -0.585],
    [0.01, -0.562],
    [0.011, -0.545],
  ].map(([u, y]) => P3(s, u, y, 0.004));
  addLineDots(bag, {
    pts: symPts,
    spacing: SP * 0.86,
    rng,
    r: 0.8,
    a: 0.96,
    normalFn: () => [s * 0.15, 0, 1],
  });

  // 髋臼上方的髂前下棘小突起（略亮）
  bag.set(`aiis${side}`, 'pelvis');
  for (let k = 0; k < 4; k++) {
    const y = -0.394 - k * 0.009;
    bag.add(s * (0.24 - k * 0.003), y, pelvisZ(0.24, y) + 0.005, s * 0.25, 0.1, 1, 0.86, 0.98);
  }
}

/* ============================================================
   骨盆背面（转到背面才可见）：髂骨臀面 / 坐骨 / 骶骨背面 + 骶正中嵴 + 尾骨
   ============================================================ */
function pelvisZBack(u, y) {
  const glute = Math.exp(-(((u - 0.16) / 0.13) ** 2 + ((y + 0.43) / 0.15) ** 2));
  const lower = Math.exp(-(((u - 0.16) / 0.1) ** 2 + ((y + 0.66) / 0.11) ** 2));
  const t = smoothstep(-0.53, -0.46, y);
  const wing = -0.028 - 0.085 * glute;
  const lowerZ = -0.02 - 0.045 * lower;
  return lowerZ * (1 - t) + wing * t;
}

function sacrumZBack(x, y) {
  const w = sacrumHalfW(y);
  const u = clamp(Math.abs(x) / Math.max(0.01, w), 0, 1);
  const t = clamp((y + 0.618) / (0.618 - 0.392), 0, 1);
  // 背面骶骨：中央骶正中嵴向后凸、两侧骶翼向前收
  return -0.032 - 0.055 * Math.exp(-((u / 0.55) ** 2)) + 0.028 * u + 0.005 * t;
}

function buildPelvisBack(bag, rng, cfg) {
  const SP = cfg.dots.spacing;
  bag.part = 'pelvis';

  for (const s of [-1, 1]) {
    const side = s > 0 ? 'L' : 'R';
    bag.set(`hipBoneBack${side}`, 'pelvis');
    const step = SP * 0.98;
    for (let gy = -0.268; gy >= -0.806; gy -= step) {
      for (let gu = 0.004; gu <= 0.27; gu += step) {
        const u = gu + rng.jitter(0.2 * step);
        const y = gy + rng.jitter(0.2 * step);
        if (!inPoly(u, y, HEMI)) continue;
        if (inEllipse(u, y, OBTURATOR, OBTURATOR.rot)) continue;
        const z = pelvisZBack(u, y);
        const e = 0.004;
        const dzdu = (pelvisZBack(u + e, y) - pelvisZBack(u - e, y)) / (2 * e);
        const dzdy = (pelvisZBack(u, y + e) - pelvisZBack(u, y - e)) / (2 * e);
        const n = normalize3(s * dzdu, dzdy, -1);
        const glute = Math.exp(-(((u - 0.16) / 0.13) ** 2 + ((y + 0.43) / 0.15) ** 2));
        bag.add(
          s * u,
          y,
          z,
          n[0],
          n[1],
          n[2],
          0.98 - 0.06 * glute,
          0.95 - 0.1 * glute,
        );
      }
    }
    // 髂嵴背面亮线
    bag.set(`iliacCrestBack${side}`, 'pelvis');
    const crestB = [
      [0.07, -0.386],
      [0.11, -0.338],
      [0.17, -0.292],
      [0.216, -0.284],
      [0.253, -0.315],
      [0.266, -0.347],
    ].map(([u, y]) => [s * u, y, pelvisZBack(u, y) - 0.004]);
    addLineDots(bag, {
      pts: crestB,
      spacing: SP * 0.86,
      rng,
      r: 0.92,
      a: 0.98,
      normalFn: () => normalize3(s * 0.15, 0.2, -1),
    });
    // 髂后上棘（PSIS）：靠近骶骨的两颗小突起
    bag.set(`psis${side}`, 'pelvis');
    for (let k = 0; k < 5; k++) {
      const u = 0.068 + k * 0.008;
      const y = -0.39 - k * 0.003;
      bag.add(s * u, y, pelvisZBack(u, y) - 0.008, s * 0.15, 0.15, -1, 0.9, 0.96);
    }
    // 坐骨结节后缘亮线
    bag.set(`ischiumBack${side}`, 'pelvis');
    const ischB = [
      [0.188, -0.778],
      [0.17, -0.797],
      [0.145, -0.805],
      [0.118, -0.799],
      [0.095, -0.777],
    ].map(([u, y]) => [s * u, y, pelvisZBack(u, y) - 0.003]);
    addLineDots(bag, {
      pts: ischB,
      spacing: SP * 0.9,
      rng,
      r: 0.82,
      a: 0.94,
      normalFn: () => normalize3(s * 0.1, -0.25, -1),
    });
  }

  // 骶骨背面：凸向后、4 对骶后孔、骶正中嵴
  bag.set('sacrumBack', 'pelvis');
  const step = SP * 0.92;
  for (let gy = -0.39; gy >= -0.622; gy -= step) {
    for (let gx = -0.082; gx <= 0.082; gx += step) {
      const x = gx + rng.jitter(0.16 * step);
      const y = gy + rng.jitter(0.16 * step);
      if (Math.abs(x) > sacrumHalfW(y)) continue;
      let hole = false;
      for (const f of FORAMINA) {
        if (Math.hypot(Math.abs(x) - f.x, y - f.y) < f.rx * 0.92) {
          hole = true;
          break;
        }
      }
      if (hole) continue;
      const z = sacrumZBack(x, y);
      const e = 0.004;
      const dzdx = (sacrumZBack(x + e, y) - sacrumZBack(x - e, y)) / (2 * e);
      const dzdy = (sacrumZBack(x, y + e) - sacrumZBack(x, y - e)) / (2 * e);
      const n = normalize3(dzdx, dzdy, -1);
      bag.add(x, y, z, n[0], n[1], n[2], 0.92, 0.92);
    }
  }
  // 骶正中嵴（中线一排向后凸起的结节）
  bag.set('sacralCrest', 'pelvis');
  const crestPts = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const y = -0.405 - (0.615 - 0.405) * t;
    crestPts.push([0, y, sacrumZBack(0, y) - 0.012]);
  }
  addLineDots(bag, {
    pts: crestPts,
    spacing: SP * 0.9,
    rng,
    r: 0.94,
    a: 1.0,
    normal: [0, 0.05, -1],
  });
  // 骶岬背侧上缘亮线
  addLineDots(bag, {
    pts: [-0.07, -0.05, -0.02, 0.02, 0.05, 0.07].map((x) => [
      x,
      -0.394 + 0.006 * (Math.abs(x) / 0.07) ** 2,
      sacrumZBack(x, -0.394) - 0.004,
    ]),
    spacing: SP * 0.9,
    rng,
    r: 0.8,
    a: 0.94,
    normal: [0, 0.25, -1],
  });

  // 尾骨背面
  bag.set('coccyxBack', 'pelvis');
  const cocRows = [
    [-0.628, 0.021, -0.05],
    [-0.65, 0.017, -0.046],
    [-0.671, 0.013, -0.041],
    [-0.69, 0.008, -0.037],
  ];
  for (const [y, hw, z] of cocRows) {
    for (let gx = -hw; gx <= hw + 0.001; gx += step * 0.9) {
      const x = gx + rng.jitter(0.0015);
      bag.add(x, y + rng.jitter(0.002), z - 0.006, x * 3, 0.05, -1, 0.84, 0.92);
    }
  }
}

export function buildPelvis(bag, rng, cfg) {
  buildSacrumCoccyx(bag, rng, cfg);
  buildHipBone(bag, rng, cfg, 1);
  buildHipBone(bag, rng, cfg, -1);
  buildPelvisBack(bag, rng, cfg);
  return { hipBones: 2, sacrum: 1, coccyx: 1, sacralForaminaPairs: 4, fusedSacral: 5 };
}

