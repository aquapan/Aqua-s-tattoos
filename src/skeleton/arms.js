import { normalize3, smoothstep } from '../core/math.js';
import { addEllipsoid, addLineDots, addTube } from './primitives.js';

/**
 * 写实肩带 + 上肢 + 手（按真实骨数与形状）：
 *   · 锁骨 1 对：S 形，内侧 2/3 凸向前、外侧 1/3 凹向前，胸锁关节 → 肩锁关节
 *   · 肩胛骨：正面只露出肩峰、喙突、盂缘与外侧缘（其余被胸廓挡住）
 *   · 肱骨：半球形肱骨头 + 大结节 + 长骨体（中间细两端粗）+ 内/外上髁 + 肱骨滑车 / 小头
 *   · 尺骨（内侧）：鹰嘴 + 冠突 + 上粗下细的骨体 + 尺骨头 / 茎突
 *   · 桡骨（外侧）：桡骨头（圆盘）+ 桡骨颈 + 上细下粗的骨体 + 远端宽大关节面 / 茎突
 *   · 手：腕骨 8（近排 4 + 远排 4）、掌骨 5、指骨 14（拇指 2 节 + 其余 4 指各 3 节）
 *
 * 身体坐标：肩关节 y≈0.405，肘 y≈-0.255，腕 y≈-0.762，指尖 y≈-1.11。
 * s=+1 为身体左臂（观众右侧），s=-1 为身体右臂（观众左侧）。
 */

function thoraxZ(y) {
  return y > 0.3 ? -0.03 : -0.05;
}

/** 右侧肩胛骨后表面的轮廓（x>=0；左侧镜像） */
const SCAP_POLY = [
  [0.102, 0.405],
  [0.16, 0.4],
  [0.25, 0.392],
  [0.318, 0.386],
  [0.333, 0.36],
  [0.302, 0.312],
  [0.264, 0.256],
  [0.223, 0.211],
  [0.192, 0.186],
  [0.157, 0.226],
  [0.127, 0.296],
  [0.108, 0.365],
];

function inPoly2(x, y, poly) {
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

/** 肩胛骨后表面：中央略鼓、外侧缘向腋窝收前、肩胛冈位置隆起 */
function scapZ(u, y) {
  const bulge = Math.exp(-(((u - 0.2) / 0.12) ** 2 + ((y - 0.3) / 0.11) ** 2));
  const ridgeY = 0.345 + (u - 0.11) * 0.42;
  const ridge = Math.exp(-(((y - ridgeY) / 0.022) ** 2));
  const lat = smoothstep(0.235, 0.333, u);
  return -0.155 - 0.022 * bulge - 0.014 * ridge + 0.08 * lat;
}

/* ============================================================
   肩带：锁骨 + 肩胛骨露出的部分
   ============================================================ */
function buildShoulderGirdle(bag, rng, cfg, s) {
  const SP = cfg.dots.spacing;
  bag.part = 'shoulder';

  // 锁骨：S 形
  bag.set('clavicle', 'shoulder');
  const clav = [
    [s * 0.038, 0.421, 0.158],
    [s * 0.1, 0.428, 0.172],
    [s * 0.18, 0.438, 0.162],
    [s * 0.262, 0.447, 0.108],
    [s * 0.33, 0.451, 0.042],
    [s * 0.37, 0.447, 0.006],
  ];
  addTube(bag, {
    pts: clav,
    radius: (t) => 0.0158 + 0.0042 * Math.pow(1 - t, 3),
    spacing: SP * 0.88,
    rng,
    r: 0.97,
    a: 1,
  });

  // 肩胛骨（正面可见的骨性标志）
  bag.set('scapula', 'shoulder');
  // 肩峰：肩胛冈外侧端向前外侧压到肩锁关节
  addEllipsoid(bag, {
    center: [s * 0.378, 0.447, 0.004],
    radii: [0.028, 0.014, 0.022],
    spacing: SP * 0.86,
    rng,
    r: 0.95,
    a: 0.98,
  });
  // 喙突：锁骨外 1/3 下方、向前外伸出的钩状突
  addTube(bag, {
    pts: [
      [s * 0.342, 0.428, 0.026],
      [s * 0.33, 0.418, 0.058],
      [s * 0.316, 0.41, 0.084],
    ],
    radius: (t) => 0.0125 * (1 - 0.22 * t),
    spacing: SP * 0.88,
    rng,
    r: 0.92,
    a: 0.96,
  });
  // 盂缘（肩关节盂）：朝向外的椭圆环，正面只看到一条竖向弧线
  const glenoid = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const y = 0.372 + 0.06 * t;
    const z = 0.028 - 0.03 * Math.pow(Math.sin((t - 0.5) * Math.PI), 2);
    glenoid.push([s * (0.358 + 0.012 * Math.sin(t * Math.PI)), y, z]);
  }
  addLineDots(bag, {
    pts: glenoid,
    spacing: SP * 0.86,
    rng,
    r: 0.78,
    a: 0.86,
    normalFn: () => normalize3(s * 0.75, 0.15, 0.65),
  });
  // 肩胛骨后面（转到背面时可见的三角形骨板 + 肩胛冈）
  bag.set('scapulaBack', 'shoulder');
  const scapStep = SP * 1.12;
  for (let gu = 0.095; gu <= 0.34; gu += scapStep) {
    for (let gy = 0.178; gy <= 0.412; gy += scapStep) {
      const u = gu + rng.jitter(0.2 * scapStep);
      const y = gy + rng.jitter(0.2 * scapStep);
      if (!inPoly2(u, y, SCAP_POLY)) continue;
      const z = scapZ(u, y);
      const e = 0.004;
      const dzdu = (scapZ(u + e, y) - scapZ(u - e, y)) / (2 * e);
      const dzdy = (scapZ(u, y + e) - scapZ(u, y - e)) / (2 * e);
      const n = normalize3(s * dzdu, dzdy, -1);
      const ridgeY = 0.345 + (u - 0.11) * 0.42;
      const ridge = Math.exp(-(((y - ridgeY) / 0.024) ** 2));
      const fossa = Math.exp(-(((u - 0.2) / 0.1) ** 2 + ((y - 0.27) / 0.08) ** 2));
      bag.add(
        s * u,
        y,
        z,
        n[0],
        n[1],
        n[2],
        0.94 + 0.08 * ridge,
        0.86 + 0.12 * ridge - 0.1 * fossa,
      );
    }
  }
  // 肩胛冈：从内侧缘斜向外上直到肩峰
  bag.set('scapulaSpine', 'shoulder');
  const spinePts = [];
  for (let i = 0; i <= 6; i++) {
    const u = 0.112 + ((0.332 - 0.112) * i) / 6;
    const y = 0.345 + (u - 0.11) * 0.42;
    spinePts.push([s * u, y, scapZ(u, y) - 0.016]);
  }
  spinePts.push([s * 0.365, 0.446, -0.012]);
  addLineDots(bag, {
    pts: spinePts,
    spacing: SP * 0.88,
    rng,
    r: 0.86,
    a: 0.95,
    normalFn: () => normalize3(s * 0.3, 0.28, -1),
  });
  // 肩胛骨内侧缘（靠近脊柱的竖边）
  const medial = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const y = 0.4 - (0.4 - 0.195) * t;
    const u = 0.104 + 0.026 * t * t;
    medial.push([s * u, y, scapZ(u, y) - 0.004]);
  }
  addLineDots(bag, {
    pts: medial,
    spacing: SP * 0.95,
    rng,
    r: 0.78,
    a: 0.86,
    normalFn: () => normalize3(s * 0.15, 0.1, -1),
  });

  // 肩胛骨外侧缘 + 下角（在肋骨后面，画得淡一点、小一点）
  const latBorder = [
    [s * 0.348, 0.388, -0.1],
    [s * 0.318, 0.32, -0.12],
    [s * 0.283, 0.245, -0.135],
    [s * 0.252, 0.19, -0.13],
    [s * 0.235, 0.176, -0.118],
  ];
  addLineDots(bag, {
    pts: latBorder,
    spacing: SP * 1.0,
    rng,
    r: 0.7,
    a: 0.5,
    normal: [s * 0.3, 0.1, -1],
  });
}

/* ============================================================
   肱骨
   ============================================================ */
function buildHumerus(bag, rng, cfg, s) {
  const SP = cfg.dots.spacing;
  bag.part = s > 0 ? 'armL' : 'armR';
  bag.set('humerus', bag.part);

  // 肱骨头（半球，朝内上方）+ 大结节（外侧）
  addEllipsoid(bag, {
    center: [s * 0.35, 0.408, 0.012],
    radii: [0.042, 0.044, 0.042],
    spacing: SP * 0.84,
    rng,
    r: 0.96,
    a: 1,
  });
  addEllipsoid(bag, {
    center: [s * 0.384, 0.409, 0.014],
    radii: [0.026, 0.033, 0.026],
    spacing: SP * 0.86,
    rng,
    r: 0.94,
    a: 0.98,
  });

  // 肱骨体：中间细、两端粗，微微向外弓
  const shaft = [
    [s * 0.368, 0.37, 0.013],
    [s * 0.378, 0.27, 0.016],
    [s * 0.386, 0.14, 0.02],
    [s * 0.392, 0.0, 0.024],
    [s * 0.397, -0.12, 0.028],
    [s * 0.4, -0.208, 0.03],
  ];
  addTube(bag, {
    pts: shaft,
    radius: (t) =>
      0.02 +
      0.009 * Math.pow(1 - t, 2.4) +
      0.014 * Math.pow(Math.max(0, (t - 0.68) / 0.32), 1.5),
    spacing: SP * 0.86,
    rng,
    r: 0.96,
    a: 1,
  });

  // 内外上髁（肘部两侧的骨突）+ 肱骨小头 / 滑车
  bag.set('humerusCondyles', bag.part);
  addEllipsoid(bag, {
    center: [s * 0.43, -0.226, 0.03],
    radii: [0.016, 0.024, 0.018],
    spacing: SP * 0.88,
    rng,
    r: 0.86,
    a: 0.9,
  });
  addEllipsoid(bag, {
    center: [s * 0.366, -0.231, 0.03],
    radii: [0.018, 0.026, 0.02],
    spacing: SP * 0.88,
    rng,
    r: 0.88,
    a: 0.92,
  });
  addEllipsoid(bag, {
    center: [s * 0.398, -0.247, 0.038],
    radii: [0.032, 0.017, 0.021],
    spacing: SP * 0.9,
    rng,
    r: 0.84,
    a: 0.88,
  });
}

/* ============================================================
   尺骨 + 桡骨
   ============================================================ */
function buildForearm(bag, rng, cfg, s) {
  const SP = cfg.dots.spacing;
  const part = s > 0 ? 'armL' : 'armR';
  bag.part = part;

  // ---------- 尺骨（内侧，上粗下细） ----------
  bag.set('ulna', part);
  // 鹰嘴 + 冠突（近端）
  addEllipsoid(bag, {
    center: [s * 0.383, -0.253, 0.012],
    radii: [0.024, 0.03, 0.024],
    spacing: SP * 0.86,
    rng,
    r: 0.88,
    a: 0.92,
  });
  addEllipsoid(bag, {
    center: [s * 0.388, -0.262, 0.034],
    radii: [0.022, 0.017, 0.018],
    spacing: SP * 0.9,
    rng,
    r: 0.84,
    a: 0.88,
  });
  // 尺骨体：近端粗（0.022）→ 中段细（0.0135）→ 远端略粗（0.016）
  addTube(bag, {
    pts: [
      [s * 0.383, -0.277, 0.028],
      [s * 0.386, -0.37, 0.044],
      [s * 0.389, -0.51, 0.068],
      [s * 0.392, -0.65, 0.092],
      [s * 0.394, -0.744, 0.104],
    ],
    radius: (t) => 0.013 + 0.0075 * Math.pow(1 - t, 2.2) + 0.0035 * Math.pow(t, 3),
    spacing: SP * 0.92,
    rng,
    r: 0.92,
    a: 1,
  });
  // 尺骨头 + 尺骨茎突
  addEllipsoid(bag, {
    center: [s * 0.394, -0.754, 0.1],
    radii: [0.016, 0.016, 0.015],
    spacing: SP * 0.88,
    rng,
    r: 0.86,
    a: 0.92,
  });
  bag.add(s * 0.383, -0.77, 0.099, s * 0.2, -0.3, 1, 0.82, 0.9);

  // ---------- 桡骨（外侧，上细下粗） ----------
  bag.set('radius', part);
  // 桡骨头（圆盘）+ 桡骨颈
  addEllipsoid(bag, {
    center: [s * 0.418, -0.258, 0.038],
    radii: [0.023, 0.015, 0.023],
    spacing: SP * 0.86,
    rng,
    r: 0.86,
    a: 0.92,
  });
  addTube(bag, {
    pts: [
      [s * 0.418, -0.273, 0.038],
      [s * 0.425, -0.36, 0.05],
      [s * 0.438, -0.5, 0.073],
      [s * 0.449, -0.64, 0.096],
      [s * 0.454, -0.732, 0.108],
    ],
    radius: (t) =>
      0.012 + 0.004 * Math.pow(t, 4) + 0.003 * Math.pow(Math.max(0, (t - 0.72) / 0.28), 1.5),
    spacing: SP * 0.92,
    rng,
    r: 0.92,
    a: 1,
  });
  // 桡骨远端宽大关节面 + 外侧茎突
  addEllipsoid(bag, {
    center: [s * 0.454, -0.741, 0.106],
    radii: [0.026, 0.02, 0.022],
    spacing: SP * 0.88,
    rng,
    r: 0.88,
    a: 0.94,
  });
  bag.add(s * 0.479, -0.754, 0.104, s * 0.6, -0.2, 0.8, 0.8, 0.9);
}

/* ============================================================
   手：8 腕骨 + 5 掌骨 + 14 指骨
   ============================================================ */
// 手部局部坐标原点（腕中心）
export const HAND_ORIGIN = { WX: 0.426, WY: -0.762, WZ: 0.1 };

export const FINGER_BONES = [
    // 拇指：2 节（近节 + 远节）
    {
      digit: 1,
      segs: [
        { from: [0.063, -0.896, 0.022], to: [0.076, -0.95, 0.028], rEnd: 0.0086 },
        { from: [0.0775, -0.958, 0.03], to: [0.083, -1.004, 0.034], rEnd: 0.0076 },
      ],
    },
    // 食指：3 节
    {
      digit: 2,
      segs: [
        { from: [0.0335, -0.936, 0.012], to: [0.0355, -1.002, 0.018], rEnd: 0.0082 },
        { from: [0.036, -1.009, 0.019], to: [0.0375, -1.05, 0.023], rEnd: 0.0074 },
        { from: [0.038, -1.056, 0.024], to: [0.039, -1.088, 0.028], rEnd: 0.0066 },
      ],
    },
    // 中指：3 节（最长）
    {
      digit: 3,
      segs: [
        { from: [0.0105, -0.948, 0.01], to: [0.0105, -1.018, 0.016], rEnd: 0.0084 },
        { from: [0.0105, -1.025, 0.017], to: [0.0105, -1.07, 0.022], rEnd: 0.0076 },
        { from: [0.0105, -1.076, 0.023], to: [0.0105, -1.11, 0.028], rEnd: 0.0068 },
      ],
    },
    // 无名指：3 节
    {
      digit: 4,
      segs: [
        { from: [-0.0125, -0.935, 0.01], to: [-0.0145, -0.999, 0.016], rEnd: 0.0082 },
        { from: [-0.015, -1.006, 0.017], to: [-0.017, -1.045, 0.022], rEnd: 0.0074 },
        { from: [-0.0175, -1.051, 0.023], to: [-0.019, -1.08, 0.027], rEnd: 0.0066 },
      ],
    },
    // 小指：3 节（最短）
    {
      digit: 5,
      segs: [
        { from: [-0.032, -0.916, 0.014], to: [-0.036, -0.968, 0.02], rEnd: 0.0074 },
        { from: [-0.0365, -0.974, 0.021], to: [-0.04, -1.006, 0.025], rEnd: 0.0066 },
        { from: [-0.0405, -1.011, 0.026], to: [-0.044, -1.035, 0.03], rEnd: 0.006 },
      ],
    },
  ];

function buildHand(bag, rng, cfg, s) {
  const SP = cfg.dots.handSpacing;
  const part = s > 0 ? 'handL' : 'handR';
  const sideTag = s > 0 ? 'L' : 'R';
  const WX = HAND_ORIGIN.WX; // 腕中心 x（绝对）
  const WY = HAND_ORIGIN.WY;
  const WZ = HAND_ORIGIN.WZ;
  // 局部坐标：u 为横向（+u = 拇指侧 / 外侧），v 为向下，z 朝观众
  const P = (u, y, z = 0) => [s * (WX + u), y, WZ + z];
  bag.part = part;

  // ---------- 腕骨 8 颗：近排 4 + 远排 4 ----------
  const carpals = [
    // 近排（从桡侧到尺侧 / 拇指侧 → 小指侧）
    ['scaphoid', 0.03, WY - 0.014, 0.017, 0.013, 0.014],
    ['lunate', 0.005, WY - 0.016, 0.015, 0.012, 0.013],
    ['triquetrum', -0.018, WY - 0.015, 0.013, 0.011, 0.012],
    ['pisiform', -0.027, WY - 0.019, 0.009, 0.009, 0.01],
    // 远排
    ['trapezium', 0.036, WY - 0.036, 0.015, 0.012, 0.013],
    ['trapezoid', 0.019, WY - 0.038, 0.012, 0.011, 0.012],
    ['capitate', 0.0, WY - 0.039, 0.016, 0.014, 0.014],
    ['hamate', -0.019, WY - 0.038, 0.014, 0.013, 0.013],
  ];
  let ci = 1;
  for (const [, u, y, rx, ry, rz] of carpals) {
    bag.set(`carpal${sideTag}${ci++}`, part);
    addEllipsoid(bag, {
      center: P(u, y, 0.004),
      radii: [rx, ry, rz],
      spacing: SP * 0.9,
      rng,
      r: 0.82,
      a: 0.9,
    });
  }

  // ---------- 掌骨 5 根 ----------
  // 每根：[掌心侧起点 u,y,z] → [掌骨头 u,y,z]，中段细两端粗
  const meta = [
    // I 拇指（最外侧，斜向外下）
    { u0: 0.047, y0: WY - 0.048, z0: 0.012, u1: 0.062, y1: -0.888, z1: 0.022, rEnd: 0.01 },
    // II 食指
    { u0: 0.03, y0: WY - 0.05, z0: 0.008, u1: 0.033, y1: -0.928, z1: 0.012, rEnd: 0.0105 },
    // III 中指
    { u0: 0.01, y0: WY - 0.052, z0: 0.006, u1: 0.01, y1: -0.94, z1: 0.01, rEnd: 0.0105 },
    // IV 无名指
    { u0: -0.011, y0: WY - 0.051, z0: 0.006, u1: -0.013, y1: -0.927, z1: 0.01, rEnd: 0.01 },
    // V 小指
    { u0: -0.028, y0: WY - 0.048, z0: 0.006, u1: -0.032, y1: -0.908, z1: 0.014, rEnd: 0.009 },
  ];
  meta.forEach((m, idx) => {
    bag.set(`meta${sideTag}${idx + 1}`, part);
    const a = P(m.u0, m.y0, m.z0);
    const b = P(m.u1, m.y1, m.z1);
    addTube(bag, {
      pts: [a, [(a[0] + b[0]) / 2 + s * 0.002, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 + 0.003], b],
      radius: (t) => 0.0068 + (m.rEnd - 0.0068) * Math.pow(Math.abs(2 * t - 1), 1.7),
      spacing: SP * 0.9,
      rng,
      r: 0.84,
      a: 0.96,
    });
    // 掌骨头（MCP 关节的小圆头）
    addEllipsoid(bag, {
      center: [b[0], b[1] - 0.001, b[2] + 0.004],
      radii: [m.rEnd * 1.08, m.rEnd * 0.95, m.rEnd * 1.0],
      spacing: SP * 0.9,
      rng,
      r: 0.78,
      a: 0.9,
    });
  });

  // ---------- 指骨 14 根 ----------
  // 指尖略微向外散开、向前微屈；每根指骨两端粗中间细，关节间留暗缝
  let pi = 1;
  for (const finger of FINGER_BONES) {
    for (const seg of finger.segs) {
      bag.set(`phalanx${sideTag}${pi++}`, part);
      const a = P(seg.from[0], seg.from[1], seg.from[2]);
      const b = P(seg.to[0], seg.to[1], seg.to[2]);
      addTube(bag, {
        pts: [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b],
        radius: (t) => 0.0056 + (seg.rEnd - 0.0056) * Math.pow(Math.abs(2 * t - 1), 1.6),
        spacing: SP * 0.9,
        rng,
        r: 0.8,
        a: 0.96,
      });
    }
  }
}

export function buildArms(bag, rng, cfg) {
  for (const s of [-1, 1]) {
    buildShoulderGirdle(bag, rng, cfg, s);
    buildHumerus(bag, rng, cfg, s);
    buildForearm(bag, rng, cfg, s);
    buildHand(bag, rng, cfg, s);
  }
  return {
    clavicles: 2,
    scapulae: 2,
    humerus: 2,
    ulna: 2,
    radius: 2,
    carpals: 16,
    metacarpals: 10,
    phalanges: 28,
  };
}

