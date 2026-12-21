import { clamp, normalize3, smoothstep } from '../core/math.js';
import { addTube } from './primitives.js';

/**
 * 写实脊柱（按真实根数）：
 *   · 颈椎 7（C1 寰椎、C2 枢椎、C3–C6 典型颈椎、C7 隆椎）
 *   · 胸椎 12（T1–T12）
 *   · 腰椎 5（L1–L5）
 * 骶骨（5 块融合）与尾骨（3–5 块融合）在 pelvis.js 里。
 *
 * 正位观说明：
 *   · C1–C3 在真实人体里被下颌骨挡住 → 只生成 C4–C7（C1–C3 位置标记保留在数据里）
 *   · 胸椎 T2–T12 被胸骨、肋骨、心脏挡住；只露出 T1（颈胸交界）
 *   · 腰椎在肋弓与骨盆之间完整可见：大的肾形椎体 + 两侧水平伸出的横突
 *   · 椎体之间留黑（椎间盘位置），比上一版更像一节一节的骨头而不是一串珠子
 */

const CERVICAL = [
  { i: 1, y: 0.676, hw: 0.034, hh: 0.012 }, // 寰椎（宽而扁）
  { i: 2, y: 0.648, hw: 0.026, hh: 0.018 }, // 枢椎（带齿突，椎体高）
  { i: 3, y: 0.62, hw: 0.023, hh: 0.014 },
  { i: 4, y: 0.592, hw: 0.024, hh: 0.014 },
  { i: 5, y: 0.564, hw: 0.025, hh: 0.014 },
  { i: 6, y: 0.536, hw: 0.026, hh: 0.015 },
  { i: 7, y: 0.508, hw: 0.029, hh: 0.017 }, // 隆椎
];

const LUMBAR = [
  { i: 1, y: -0.125, hw: 0.047, hh: 0.021, tp: 0.038 },
  { i: 2, y: -0.185, hw: 0.05, hh: 0.022, tp: 0.04 },
  { i: 3, y: -0.245, hw: 0.053, hh: 0.023, tp: 0.042 },
  { i: 4, y: -0.305, hw: 0.055, hh: 0.024, tp: 0.043 },
  { i: 5, y: -0.365, hw: 0.057, hh: 0.025, tp: 0.042 },
];

// 脊柱中心线的 z（颈前凸 → 胸后凸 → 腰前凸）
const Z_TABLE = [
  [0.7, -0.045],
  [0.52, -0.045],
  [0.42, -0.085],
  [0.15, -0.1],
  [-0.08, -0.082],
  [-0.16, -0.05],
  [-0.3, -0.034],
  [-0.42, -0.036],
];

function spineZ(y) {
  if (y >= Z_TABLE[0][0]) return Z_TABLE[0][1];
  const last = Z_TABLE[Z_TABLE.length - 1];
  if (y <= last[0]) return last[1];
  for (let i = 0; i < Z_TABLE.length - 1; i++) {
    const a = Z_TABLE[i];
    const b = Z_TABLE[i + 1];
    if (y <= a[0] && y >= b[0]) {
      const t = smoothstep(0, 1, (a[0] - y) / (a[0] - b[0]));
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return last[1];
}

/**
 * 一块凸起的骨面（椎体前面）：在 [−hw,hw]×[−hh,hh] 的圆角矩形里撒点，
 * 中心朝前鼓起、边缘收回，法线由 z 的数值差分求得。
 */
function addBodyPatch(bag, { yc, hw, hh, zFront, bulge = 0.03, spacing, rng, r = 1, a = 1, exp = 2.5 }) {
  const step = spacing * 0.92;
  for (let gy = yc - hh; gy <= yc + hh; gy += step) {
    for (let gx = -hw; gx <= hw; gx += step) {
      const x = gx + rng.jitter(0.16 * step);
      const y = gy + rng.jitter(0.16 * step);
      const u = x / hw;
      const v = (y - yc) / hh;
      const q = Math.pow(Math.abs(u), exp) + Math.pow(Math.abs(v), exp);
      if (q > 1) continue;
      const zAt = (xx, yy) => {
        const uu = clamp(xx / hw, -1, 1);
        const vv = clamp((yy - yc) / hh, -1, 1);
        const qq = Math.pow(Math.abs(uu), exp) + Math.pow(Math.abs(vv), exp);
        return zFront - bulge * (1 - Math.sqrt(Math.max(0, 1 - qq)));
      };
      const e = 0.004;
      const dzdx = (zAt(x + e, y) - zAt(x - e, y)) / (2 * e);
      const dzdy = (zAt(x, y + e) - zAt(x, y - e)) / (2 * e);
      const n = normalize3(-dzdx, -dzdy, 1);
      bag.add(x, y, zAt(x, y), n[0], n[1], n[2], r, a);
    }
  }
}

/** 只保留背向（-z）一侧的点：背面结构在正面视图会自动被法线剔除，不会穿到胸口前面 */
const BACK_ONLY = (nx, ny, nz) => nz < 0.06;

/** 椎弓 / 棘突 / 横突等后部结构（正位看不到，转到背面才出现） */
function buildSpineBack(bag, rng, cfg) {
  const SP = cfg.dots.spacing;
  bag.part = 'spine';
  const tube = (pts, radius, tag, r = 0.94, a = 0.95, spMul = 0.92) => {
    bag.set(tag, 'spine');
    addTube(bag, {
      pts,
      radius,
      spacing: SP * spMul,
      rng,
      r,
      a,
      normalFilter: BACK_ONLY,
    });
  };

  /* ---------- 颈椎后部：椎板 + 棘突（C1 后弓、C2 粗棘、C7 隆椎） ---------- */
  for (const c of CERVICAL) {
    const zc = spineZ(c.y);
    const tag = `cervical${c.i}`;
    if (c.i === 1) {
      // 寰椎后弓：横向的一道弧
      tube(
        [
          [-0.036, c.y, zc - 0.018],
          [-0.018, c.y - 0.002, zc - 0.042],
          [0, c.y - 0.003, zc - 0.048],
          [0.018, c.y - 0.002, zc - 0.042],
          [0.036, c.y, zc - 0.018],
        ],
        0.0085,
        tag,
      );
      continue;
    }
    // 椎板
    for (const s of [-1, 1]) {
      tube(
        [
          [s * c.hw * 0.88, c.y + 0.003, zc - 0.004],
          [s * c.hw * 0.45, c.y - 0.002, zc - 0.024],
          [0, c.y - 0.006, zc - 0.034],
        ],
        0.0064,
        tag,
      );
    }
    // 棘突：C2 粗大，C7 长而突出，其余短小
    let len = 0.052;
    let drop = 0.012;
    let rad = 0.0078;
    if (c.i === 2) {
      len = 0.06;
      drop = 0.016;
      rad = 0.011;
    } else if (c.i === 7) {
      len = 0.095;
      drop = 0.026;
      rad = 0.0105;
    }
    tube(
      [
        [0, c.y - 0.002, zc - 0.016],
        [0, c.y - drop * 0.5, zc - 0.016 - len * 0.55],
        [0, c.y - drop, zc - 0.016 - len],
      ],
      (t) => rad * (1 - 0.32 * Math.pow(t, 1.6)),
      tag,
      c.i === 7 ? 1.0 : 0.94,
      0.95,
      0.9,
    );
  }

  /* ---------- 胸椎后部（T1–T12）：叠瓦状棘突 + 椎板 + 横突 ---------- */
  for (let i = 1; i <= 12; i++) {
    const y = 0.485 - (i - 1) * 0.052;
    const zc = spineZ(y);
    const tag = `thoracic${i}`;
    // 椎板：左右两条汇向中线棘突
    for (const s of [-1, 1]) {
      tube(
        [
          [s * 0.028, y + 0.004, zc - 0.002],
          [s * 0.014, y, zc - 0.024],
          [0, y - 0.004, zc - 0.036],
        ],
        0.0064,
        tag,
      );
    }
    // 棘突：上胸段近水平、中胸段明显向下叠瓦、下胸段又变短变平
    const t = (i - 1) / 11;
    const shingle = Math.sin(Math.PI * Math.min(1, Math.max(0, (t + 0.03) / 0.97)));
    const drop = 0.02 + 0.038 * shingle;
    const backLen = 0.045 + 0.018 * shingle;
    tube(
      [
        [0, y - 0.002, zc - 0.026],
        [0, y - drop * 0.45, zc - 0.026 - backLen * 0.55],
        [0, y - drop, zc - 0.026 - backLen],
      ],
      (tt) => 0.0088 * (1 - 0.36 * Math.pow(tt, 1.5)),
      tag,
      0.97,
      0.96,
      0.9,
    );
    // 横突（T11 / T12 较短）
    const tp = i >= 11 ? 0.045 : 0.064;
    for (const s of [-1, 1]) {
      tube(
        [
          [s * 0.025, y + 0.006, zc - 0.004],
          [s * (tp * 0.62), y + 0.009, zc - 0.026],
          [s * tp, y + 0.012, zc - 0.044],
        ],
        (tt) => 0.0072 * (1 - 0.22 * tt),
        tag,
        0.92,
        0.93,
      );
    }
  }

  /* ---------- 腰椎后部（L1–L5）：粗棘突 + 椎板 + 关节突 ---------- */
  for (const l of LUMBAR) {
    const zc = spineZ(l.y);
    const tag = `lumbar${l.i}`;
    for (const s of [-1, 1]) {
      // 椎板
      tube(
        [
          [s * l.hw * 0.62, l.y + 0.006, zc - 0.002],
          [s * 0.02, l.y, zc - 0.024],
          [0, l.y - 0.004, zc - 0.038],
        ],
        0.0082,
        tag,
        0.97,
        0.96,
      );
      // 上下关节突（后外侧的纵向小柱）
      tube(
        [
          [s * 0.03, l.y + 0.026, zc + 0.002],
          [s * 0.034, l.y + 0.01, zc - 0.026],
          [s * 0.031, l.y - 0.012, zc - 0.038],
          [s * 0.024, l.y - 0.028, zc - 0.02],
        ],
        (tt) => 0.0082 * (1 - 0.18 * Math.sin(Math.PI * tt)),
        tag,
        0.92,
        0.92,
      );
    }
    // 棘突：水平向后的厚骨板
    tube(
      [
        [0, l.y + 0.002, zc - 0.022],
        [0, l.y - 0.006, zc - 0.062],
        [0, l.y - 0.014, zc - 0.094],
      ],
      (tt) => 0.0125 * (1 - 0.28 * Math.pow(tt, 1.6)),
      tag,
      1.0,
      0.96,
      0.9,
    );
  }
}

export function buildSpine(bag, rng, cfg) {
  const SP = cfg.dots.spacing;
  bag.part = 'spine';

  /* ---------- 颈椎 C1–C7：C1–C3 被下颌挡住，只露 C4–C7 ---------- */
  for (const c of CERVICAL) {
    bag.set(`cervical${c.i}`, 'spine');
    // 下颌骨遮挡：真实正位看不到 C1–C3；C4 上缘也略被下巴挡住
    if (c.y > 0.603) continue;
    const zFront = spineZ(c.y) + 0.024;
    addBodyPatch(bag, {
      yc: c.y,
      hw: c.hw,
      hh: c.hh,
      zFront,
      bulge: 0.022,
      spacing: SP * 0.9,
      rng,
      r: 1.0,
      a: 0.98,
      exp: 2.3,
    });
    // 横突 + 侧块：每节两侧的小突起（让颈椎比腰椎“碎”一点）
    for (const s of [-1, 1]) {
      const pts = [
        [s * (c.hw * 0.85), c.y + 0.001, spineZ(c.y) - 0.006],
        [s * (c.hw + 0.016), c.y - 0.002, spineZ(c.y) - 0.008],
        [s * (c.hw + 0.024), c.y - 0.004, spineZ(c.y) - 0.012],
      ];
      addTube(bag, {
        pts,
        radius: 0.0072,
        spacing: SP * 0.92,
        rng,
        r: 0.9,
        a: 0.94,
      });
      // 钩椎关节（椎体上缘两侧的小唇）
      bag.add(
        s * (c.hw * 0.82),
        c.y + c.hh * 0.55,
        zFront + 0.004,
        s * 0.35,
        0.35,
        1,
        0.85,
        0.95,
      );
    }
  }

  /* ---------- 胸椎 T1–T12：只画露在胸骨上方的 T1 ---------- */
  bag.set('thoracic1', 'spine');
  {
    const y = 0.485;
    const zFront = spineZ(y) + 0.022;
    addBodyPatch(bag, {
      yc: y,
      hw: 0.031,
      hh: 0.018,
      zFront,
      bulge: 0.024,
      spacing: SP * 0.9,
      rng,
      r: 1.0,
      a: 0.98,
      exp: 2.4,
    });
    for (const s of [-1, 1]) {
      addTube(bag, {
        pts: [
          [s * 0.026, y + 0.003, spineZ(y) - 0.004],
          [s * 0.045, y + 0.006, spineZ(y) - 0.012],
          [s * 0.058, y + 0.011, spineZ(y) - 0.024],
        ],
        radius: 0.0076,
        spacing: SP * 0.92,
        rng,
        r: 0.9,
        a: 0.94,
      });
    }
  }
  // T2–T12：位置与数量保留在元数据里，正位被胸骨 / 肋骨遮住（不生成可见点）
  const thoracicHidden = 11;

  /* ---------- 腰椎 L1–L5：大的肾形椎体 + 水平横突 ---------- */
  for (const l of LUMBAR) {
    bag.set(`lumbar${l.i}`, 'spine');
    const zc = spineZ(l.y);
    addBodyPatch(bag, {
      yc: l.y,
      hw: l.hw,
      hh: l.hh,
      zFront: zc + 0.036,
      bulge: 0.036,
      spacing: SP * 0.92,
      rng,
      r: 1.06,
      a: 1.0,
      exp: 2.7,
    });
    // 横突：细长、向外略向后上方伸出
    for (const s of [-1, 1]) {
      const pts = [
        [s * (l.hw * 0.8), l.y + 0.006, zc + 0.006],
        [s * (l.hw + l.tp * 0.45), l.y + 0.01, zc - 0.004],
        [s * (l.hw + l.tp * 0.85), l.y + 0.014, zc - 0.016],
        [s * (l.hw + l.tp), l.y + 0.017, zc - 0.026],
      ];
      addTube(bag, {
        pts,
        radius: 0.0082,
        spacing: SP * 0.9,
        rng,
        r: 0.94,
        a: 0.98,
      });
      // 上关节突（椎体上缘外侧的小圆突）
      bag.add(
        s * (l.hw * 0.82),
        l.y + l.hh * 0.82,
        zc + 0.006,
        s * 0.35,
        0.5,
        0.9,
        0.95,
        0.95,
      );
      bag.add(
        s * (l.hw * 0.9),
        l.y + l.hh * 0.62,
        zc - 0.002,
        s * 0.5,
        0.4,
        0.85,
        0.88,
        0.92,
      );
    }
  }

  buildSpineBack(bag, rng, cfg);

  return {
    cervical: 7,
    thoracic: 12,
    lumbar: 5,
    thoracicHidden,
  };
}
