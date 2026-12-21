import { normalize3, smoothstep } from '../core/math.js';
import { addEllipsoid, addFrontGridLoft, addLineDots, makeProfile } from './primitives.js';

/**
 * 写实头骨（正位，Norma frontalis）。
 *
 * 参考真实颅骨比例（成人，单位换算：22cm ≈ 0.46 模型单位）：
 *   · 颅顶–颏下 0.46；颅最大宽 0.304；颧弓宽 0.289；下颌角宽 0.25
 *   · 眼眶 宽 0.085 × 高 0.071，两眶中心距 0.133，眶间宽 ≈ 半个眶宽
 *   · 梨状孔 宽 0.054 × 高 0.074，下宽上窄的倒梨形，内见犁骨与下鼻甲
 *   · 上颌牙列 16 颗、下颌牙列 16 颗（中切牙 / 侧切牙 / 尖牙 / 前磨牙×2 / 磨牙×3）
 *   · 眶上切迹、眶下孔、颏孔在同一条竖线上（约瞳孔线 / 第二前磨牙）
 *   · 下颌骨：下颌体、下颌角、下颌支、髁突（颞下颌关节）、冠突、颏隆凸
 *
 * 正位看不到冠状缝（额骨一直盖到颅顶），所以不画假骨缝；
 * 只画真正能从正面看到的孔、裂、牙列与骨性轮廓。
 */

const SKULL_EXP = 2.3; // 超椭圆截面指数：让面部比椭圆更平、更有骨架感

// 颅骨主体轮廓（不含下颌）：[y, 半宽, 半深, z 中心]
const SKULL_ROWS = [
  [0.700, 0.088, 0.15, 0.026],
  [0.722, 0.094, 0.155, 0.023],
  [0.746, 0.106, 0.16, 0.018],
  [0.77, 0.126, 0.167, 0.012],
  [0.795, 0.147, 0.172, 0.007],
  [0.822, 0.15, 0.176, 0.003],
  [0.852, 0.148, 0.181, 0.0],
  [0.884, 0.153, 0.186, -0.004],
  [0.92, 0.156, 0.189, -0.006],
  [0.955, 0.152, 0.184, -0.008],
  [0.985, 0.14, 0.17, -0.01],
  [1.012, 0.116, 0.145, -0.011],
  [1.036, 0.082, 0.108, -0.012],
  [1.05, 0.05, 0.068, -0.012],
  [1.058, 0.016, 0.022, -0.012],
];

const ORBIT = {
  cx: 0.067,
  cy: 0.826,
  rx: 0.0435,
  ry: 0.036,
  exp: 2.25,
  tilt: 0.09,
};

const PYR = { top: 0.815, wide: 0.772, bottom: 0.742, max: 0.031 };

// 右侧半下颌（x>=0，正面投影轮廓；左侧镜像）
const MANDIBLE = [
  [0.0, 0.6],
  [0.03, 0.6005],
  [0.052, 0.606],
  [0.074, 0.6185],
  [0.094, 0.634],
  [0.112, 0.652],
  [0.121, 0.666], // 下颌角
  [0.125, 0.688],
  [0.125, 0.71],
  [0.124, 0.735],
  [0.129, 0.748],
  [0.123, 0.758],
  [0.109, 0.757],
  [0.1, 0.743],
  [0.096, 0.762], // 冠突
  [0.086, 0.744],
  [0.081, 0.705],
  [0.07, 0.676],
  [0.045, 0.664],
  [0.022, 0.6615],
  [0.0, 0.661],
];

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

/** 头骨表面（正面）在 (x,y) 处的 z；用于把眼眶/牙列/下颌等贴回骨面 */
function frontZ(profile, x, y, exp = SKULL_EXP) {
  const p = profile.at(y);
  const t = Math.min(1, Math.abs(x) / p.w);
  return p.zc + p.d * Math.pow(Math.max(0, 1 - Math.pow(t, exp)), 1 / exp);
}

/** 梨状孔在高度 y 处的半宽 */
function pyrHalf(y) {
  if (y >= PYR.top || y <= PYR.bottom) return 0;
  if (y >= PYR.wide) {
    const t = (PYR.top - y) / (PYR.top - PYR.wide);
    return PYR.max * Math.pow(t, 0.5);
  }
  const t = (y - PYR.bottom) / (PYR.wide - PYR.bottom);
  return PYR.max * Math.pow(t, 0.4);
}

function orbitLocal(x, y, s) {
  const dx = x - s * ORBIT.cx;
  const dy = y - ORBIT.cy;
  const tilt = s * ORBIT.tilt;
  const u = dx * Math.cos(tilt) + dy * Math.sin(tilt);
  const v = -dx * Math.sin(tilt) + dy * Math.cos(tilt);
  return { u, v, dx, dy };
}

function orbitQ(u, v, scale = 1) {
  return (
    Math.pow(Math.abs(u) / (ORBIT.rx * scale), ORBIT.exp) +
    Math.pow(Math.abs(v) / (ORBIT.ry * scale), ORBIT.exp)
  );
}

function notchDist(x, y) {
  // 眶上切迹：眶上缘内 1/3 与中 1/3 交界（瞳孔线上方）
  const dx = Math.abs(x) - 0.05;
  const dy = y - 0.8615;
  return Math.hypot(dx, dy);
}

function inOrbitHole(x, y, s) {
  const { u, v } = orbitLocal(x, y, s);
  if (orbitQ(u, v) < 1) return true;
  return false;
}

function skullBaseMask(x, y, z) {
  if (z <= 0.02) return true; // 背面与侧面不挖洞
  const ax = Math.abs(x);
  const s = x >= 0 ? 1 : -1;

  // 眼窝
  if (inOrbitHole(x, y, s)) return false;

  // 眶上切迹
  if (notchDist(x, y) < 0.0062) return false;

  // 梨状孔
  if (y > PYR.bottom && y < PYR.top && ax < pyrHalf(y)) return false;

  // 眶下孔（眶下缘下方约 5–8mm，瞳孔线）
  if (Math.hypot(ax - 0.057, y - 0.77) < 0.0068) return false;

  // 颧面孔
  if (Math.hypot(ax - 0.113, y - 0.795) < 0.0042) return false;

  // 上颌牙槽缘：正面下缘收干净，留出牙冠
  if (y < 0.708 && z > 0.03 && ax < 0.09) return false;

  return true;
}

/* ============================================================
   牙列：每侧 8 颗（中切牙、侧切牙、尖牙、前磨牙×2、磨牙×3）
   ============================================================ */
const TEETH = [
  // [弧长起, 弧长止, 类型, 冠高]
  [0.0005, 0.0165, 'incisor', 0.0205], // 中切牙
  [0.0175, 0.0305, 'incisor', 0.0175], // 侧切牙
  [0.0315, 0.0445, 'canine', 0.0205], // 尖牙
  [0.0455, 0.0595, 'premolar', 0.017], // 第一前磨牙
  [0.0605, 0.0745, 'premolar', 0.016], // 第二前磨牙
  [0.076, 0.095, 'molar', 0.015], // 第一磨牙
  [0.096, 0.114, 'molar', 0.014], // 第二磨牙
  [0.115, 0.131, 'molar', 0.013], // 第三磨牙（智齿）
];

function addDentalArch(bag, cfg, rng, upper) {
  const step = cfg.dots.toothSpacing;
  const a = upper ? 0.084 : 0.0735;
  const b = upper ? 0.105 : 0.0935;
  const z0 = upper ? 0.171 : 0.16;
  const yGum = upper ? 0.707 : 0.662;
  const scaleArc = upper ? 1 : 0.85;
  const alphaBase = upper ? 0.82 : 0.56;
  const rBase = upper ? 0.38 : 0.31;
  const heightScale = upper ? 1 : 0.78;

  const L = (Math.PI / 2) * Math.sqrt((a * a + b * b) / 2); // 半牙弓弧长
  const arch = (phi) => [a * Math.sin(phi), z0 - b * (1 - Math.cos(phi))];

  let count = 1;
  for (const sign of [-1, 1]) {
    for (const [s0, s1, style, height] of TEETH) {
      bag.set(`${upper ? 'toothU' : 'toothL'}${count++}`, 'teeth');
      const phiC = (((s0 + s1) / 2) * scaleArc * (Math.PI / 2)) / L;
      const [ax, az] = arch(phiC);
      const cx = sign * ax;
      const cz = az;
      // 切向（沿牙弓）与朝外法线
      const tx = sign * a * Math.cos(phiC);
      const tz = b * Math.sin(phiC);
      const tl = Math.hypot(tx, tz) || 1;
      const tangent = [tx / tl, 0, tz / tl];
      const n0 = normalize3((sign * Math.sin(phiC)) / a, 0.1, Math.cos(phiC) / b);

      // 半宽用弧长近似（模型单位）；×0.84 留出清晰的牙间隙
      const toothHalfW = Math.max(0.004, (((s1 - s0) * scaleArc) / 2) * 0.72);
      const h = height * heightScale;

      const yEdge = upper ? yGum - 0.002 : yGum + 0.002;
      const yTop = upper ? yEdge : yEdge + h;
      const yBot = upper ? yEdge - h : yEdge;

      const rows = Math.max(2, Math.round((yTop - yBot) / step));
      for (let ri = 0; ri <= rows; ri++) {
        const v = ri / rows; // 0 牙龈侧 → 1 咬合缘
        const y = yTop + (yBot - yTop) * v;
        // 牙冠外形：切牙近似方、尖牙收尖、前磨牙两尖、磨牙方
        let widthK = 1;
        if (style === 'incisor') widthK = 1 - 0.06 * v;
        else if (style === 'canine') widthK = 1 - 0.46 * smoothstep(0.3, 1, v);
        else if (style === 'premolar') widthK = 1 - 0.1 * v * v;
        else widthK = 1 - 0.04 * v;

        const rowHalf = toothHalfW * widthK;
        const cols = Math.max(1, Math.floor((2 * rowHalf) / (step * 1.32)));
        const nDots = cols + 1;
        for (let ci = 0; ci < nDots; ci++) {
          const uNorm = nDots === 2 ? (ci === 0 ? -0.55 : 0.55) : (ci / (nDots - 1)) * 2 - 1;
          const u = uNorm * rowHalf;
          // 圆角
          if (Math.abs(uNorm) > 0.82 && Math.abs(v * 2 - 1) > 0.82) continue;
          // 前磨牙 / 磨牙咬合缘的中央小沟
          if (v > 0.82) {
            if (style === 'premolar' && Math.abs(uNorm) < 0.3) continue;
            if (style === 'molar' && Math.abs(uNorm) < 0.18) continue;
          }
          const bulge = 0.0025 * (1 - uNorm * uNorm);
          const x = cx + tangent[0] * u + n0[0] * bulge + rng.jitter(0.0004);
          const z = cz + tangent[2] * u + n0[2] * bulge + rng.jitter(0.0004);
          bag.add(
            x,
            y + rng.jitter(0.0004),
            z,
            n0[0],
            n0[1],
            n0[2],
            rBase,
            alphaBase * (0.9 + 0.1 * (1 - v)),
          );
        }
      }
    }
  }
}

/* ============================================================
   下颌骨
   ============================================================ */
function mandZ(u, y) {
  const base = 0.168 - 0.4 * u - 4.0 * u * u - 20 * u * u * u;
  const ramus = smoothstep(0.68, 0.755, y);
  // 颏隆凸（下巴中央的小凸起）
  const mental = 0.008 * Math.exp(-((u / 0.03) ** 2 + ((y - 0.612) / 0.02) ** 2));
  return base - 0.045 * ramus - 0.02 * ramus * Math.max(0, (u - 0.09) / 0.04) + mental;
}

function buildMandible(bag, rng, cfg) {
  bag.set('mandible', 'skull');
  const step = cfg.dots.skullSpacing * 0.94;

  for (const s of [-1, 1]) {
    for (let gy = 0.594; gy <= 0.778; gy += step) {
      for (let gu = 0.0; gu <= 0.134; gu += step) {
        const u = gu + rng.jitter(0.24 * step);
        const y = gy + rng.jitter(0.24 * step);
        if (!inPoly(u, y, MANDIBLE)) continue;
        // 颏孔（第二前磨牙下方）
        if (Math.hypot(u - 0.053, y - 0.633) < 0.007) continue;
        // 牙槽缘下方留一点：牙根区的骨面
        const z = mandZ(u, y);
        const e = 0.004;
        const dzdu = (mandZ(u + e, y) - mandZ(u - e, y)) / (2 * e);
        const dzdy = (mandZ(u, y + e) - mandZ(u, y - e)) / (2 * e);
        const n = normalize3(-s * dzdu, -dzdy, 1);
        const hidden = y > 0.735 ? 0.72 : 1;
        const mental = Math.exp(-((u / 0.032) ** 2 + ((y - 0.612) / 0.022) ** 2));
        const angle = Math.exp(-(((u - 0.118) / 0.03) ** 2 + ((y - 0.67) / 0.04) ** 2));
        bag.add(
          s * u,
          y,
          z,
          n[0],
          n[1],
          n[2],
          0.66 * (0.9 + 0.1 * hidden) * (1 + 0.05 * mental - 0.08 * angle),
          0.95 * hidden * (1 + 0.05 * mental - 0.14 * angle),
        );
      }
    }
  }

  // 下颌下缘 → 下颌角 → 下颌支后缘 → 髁突：一条更亮的骨性轮廓线
  bag.set('mandibleRim', 'skull');
  const rimR = [
    [0.0, 0.6005],
    [0.03, 0.601],
    [0.052, 0.6065],
    [0.074, 0.619],
    [0.094, 0.6345],
    [0.112, 0.6525],
    [0.121, 0.669],
    [0.1235, 0.71],
    [0.1225, 0.735],
    [0.127, 0.748],
    [0.122, 0.7575],
  ];
  for (const s of [-1, 1]) {
    const pts = rimR.map(([u, y]) => [s * u, y, mandZ(u, y) + 0.0025]);
    addLineDots(bag, {
      pts,
      spacing: cfg.dots.skullSpacing * 0.98,
      rng,
      r: 0.64,
      a: 0.94,
      normalFn: (p) => normalize3(p[0] * 0.8, 0.15, 1),
      mask: (p) => p[1] < 0.735 || Math.abs(p[0]) > 0.1,
    });
  }

  // 髁突头（颞下颌关节）：小骨球，藏在颧弓后面
  bag.set('condyle', 'skull');
  for (const s of [-1, 1]) {
    const zc = mandZ(0.121, 0.752) - 0.03;
    addEllipsoid(bag, {
      center: [s * 0.121, 0.754, zc],
      radii: [0.014, 0.012, 0.013],
      spacing: cfg.dots.skullSpacing * 1.1,
      rng,
      r: 0.62,
      a: 0.82,
    });
  }
}


/** 面部起伏的明暗权重：颞窝 / 尖牙窝略暗，眉弓 / 额结节略亮 */
function skullFaceWeight(x, y) {
  const ax = Math.abs(x);
  const temple = Math.exp(-(((ax - 0.132) / 0.032) ** 2 + ((y - 0.895) / 0.055) ** 2));
  const canine = Math.exp(-(((ax - 0.076) / 0.034) ** 2 + ((y - 0.766) / 0.032) ** 2));
  const brow = Math.exp(-(((y - 0.864) / 0.013) ** 2)) * Math.exp(-(((ax - 0.062) / 0.05) ** 4));
  const forehead = Math.exp(-(((ax - 0.07) / 0.06) ** 2 + ((y - 0.945) / 0.055) ** 2));
  const malar = Math.exp(-(((ax - 0.125) / 0.04) ** 2 + ((y - 0.789) / 0.02) ** 2));
  return [
    1 - 0.1 * temple - 0.08 * canine + 0.05 * brow + 0.05 * malar,
    0.95 - 0.34 * temple - 0.26 * canine + 0.06 * forehead + 0.08 * brow + 0.07 * malar,
  ];
}

/* ============================================================
   组装头骨
   ============================================================ */
export function buildSkull(bag, rng, cfg) {
  const profile = makeProfile(SKULL_ROWS);
  const SK = cfg.dots.skullSpacing;

  // ---------- 1. 颅骨 + 上颌主体 ----------
  bag.set('skullBase', 'skull');
  addFrontGridLoft(bag, {
    profile,
    y0: 0.708,
    y1: 1.055,
    spacing: SK,
    rng,
    exponent: SKULL_EXP,
    r: 0.64,
    a: 0.95,
    jitter: 0.13,
    edge: 0.985,
    mask: skullBaseMask,
    weight: (x, y) => skullFaceWeight(x, y),
  });
  bag.add(0, 1.0585, -0.012, 0, 1, 0.05, 0.64, 0.94); // 颅顶极点

  // ---------- 1b. 颅骨背面（转到背面时可见） ----------
  bag.set('skullBack', 'skull');
  const backWeight = (x, y) => {
    // 枕外隆凸附近略亮，两侧颞骨 / 枕骨边缘略暗
    const ax = Math.abs(x);
    const occ = Math.exp(-(((ax - 0.0) / 0.06) ** 2 + ((y - 0.79) / 0.07) ** 2));
    const sideDark = Math.exp(-(((ax - 0.13) / 0.04) ** 2 + ((y - 0.84) / 0.1) ** 2));
    return [0.95 + 0.06 * occ, 0.9 + 0.1 * occ - 0.2 * sideDark];
  };
  addFrontGridLoft(bag, {
    profile,
    y0: 0.708,
    y1: 1.055,
    spacing: SK,
    rng,
    exponent: SKULL_EXP,
    r: 0.62,
    a: 0.9,
    jitter: 0.15,
    edge: 0.985,
    side: -1,
    mask: (x, y, z) => {
      // 枕骨大孔区域：颅底中央留一个暗孔（被颈椎挡住一半）
      if (Math.abs(x) < 0.036 && y < 0.742 && y > 0.714) return false;
      return true;
    },
    weight: backWeight,
  });
  bag.add(0, 1.0585, -0.012, 0, 1, -0.05, 0.62, 0.9); // 颅顶极点（背面）

  // ---------- 2. 眼眶：骨性眶缘 + 深部眶壁 ----------
  for (const s of [-1, 1]) {
    // 眶缘不另画亮环：由网格在眼窝边缘自然断开形成骨缘；
    // 另在上方补一条眉弓（眶上缘）亮线，颧骨处补颧突亮线。

    // 深部眶壁：一圈向内凹陷的暗点（越深越小越暗）
    bag.set(`orbitInner${s > 0 ? 'L' : 'R'}`, 'skull');
    const innerStep = SK * 0.95;
    const maxDepth = 0.088;
    // 眶上裂（外上→内下斜行黑缝）与视神经管（眶尖内侧小孔）
    const fissureCx = s * ORBIT.cx + s * 0.006;
    const fissureCy = ORBIT.cy + 0.008;
    const fissureRot = s * 0.62;
    const canalX = s * (ORBIT.cx - 0.011);
    const canalY = ORBIT.cy + 0.003;
    for (let gy = ORBIT.cy - ORBIT.ry; gy <= ORBIT.cy + ORBIT.ry; gy += innerStep) {
      for (let gx = ORBIT.cx - ORBIT.rx; gx <= ORBIT.cx + ORBIT.rx; gx += innerStep) {
        const x = s * gx + rng.jitter(0.16 * innerStep);
        const y = gy + rng.jitter(0.16 * innerStep);
        const { u, v } = orbitLocal(x, y, s);
        const q = orbitQ(u, v, 0.9);
        if (q >= 1) continue;
        // 眼窝内壁在眉弓深处向后退：越靠中心越深
        const depth = maxDepth * (1 - Math.pow(q, 0.42));
        const z = frontZ(profile, x, y) - 0.004 - depth;
        // 眶上裂
        const fdx = x - fissureCx;
        const fdy = y - fissureCy;
        const fu = fdx * Math.cos(fissureRot) + fdy * Math.sin(fissureRot);
        const fv = -fdx * Math.sin(fissureRot) + fdy * Math.cos(fissureRot);
        if ((fu * fu) / (0.0165 * 0.0165) + (fv * fv) / (0.0046 * 0.0046) < 1) continue;
        // 视神经管
        if (Math.hypot(x - canalX, y - canalY) < 0.0058) continue;
        const n = normalize3(-u * 0.9, -v * 0.9, 1);
        bag.add(x, y, z, n[0], n[1], n[2], 0.48 + 0.12 * q, 0.26 + 0.34 * q);
      }
    }
  }

  // ---------- 3. 鼻腔内部：犁骨（鼻中隔）+ 下鼻甲 + 深部暗点 ----------
  bag.set('nasalCavity', 'skull');
  // 犁骨 / 筛骨垂直板：中线竖板
  const septum = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const y = 0.752 + (0.808 - 0.752) * t;
    septum.push([rng.jitter(0.001), y, 0.108 + 0.006 * Math.sin(t * Math.PI)]);
  }
  addLineDots(bag, {
    pts: septum,
    spacing: 0.0076,
    rng,
    r: 0.56,
    a: 0.78,
    normal: [0.15, 0, 1],
  });
  // 下鼻甲：鼻腔下部两侧卷曲的骨片
  for (const s of [-1, 1]) {
    const concha = [
      [s * 0.0225, 0.771],
      [s * 0.0195, 0.762],
      [s * 0.013, 0.7555],
      [s * 0.006, 0.7525],
    ].map(([x, y]) => [x, y, 0.108 + (0.774 - y) * 0.06]);
    addLineDots(bag, {
      pts: concha,
      spacing: 0.0072,
      rng,
      r: 0.54,
      a: 0.72,
      normal: [s * 0.2, 0.1, 1],
    });
    const concha2 = [
      [s * 0.021, 0.767],
      [s * 0.018, 0.759],
      [s * 0.012, 0.7535],
    ].map(([x, y]) => [x, y, 0.11 + (0.774 - y) * 0.06]);
    addLineDots(bag, {
      pts: concha2,
      spacing: 0.0082,
      rng,
      r: 0.5,
      a: 0.56,
      normal: [s * 0.2, 0.1, 1],
    });
  }
  // 鼻腔深部：极淡的暗点
  for (let gy = 0.75; gy < PYR.top; gy += 0.013) {
    const half = pyrHalf(gy) * 0.86;
    if (half <= 0.001) continue;
    for (let gx = -half; gx <= half; gx += 0.013) {
      const x = gx + rng.jitter(0.004);
      const y = gy + rng.jitter(0.004);
      if (Math.abs(x) < 0.005) continue;
      if (Math.abs(x) > pyrHalf(y) * 0.9) continue;
      bag.add(x, y, 0.072 + rng.jitter(0.01), 0.15, 0.1, 1, 0.42, 0.2);
    }
  }
  // 前鼻棘（梨状孔下缘中点的小尖）
  for (const [dx, dy, r] of [
    [0, 0.742, 0.8],
    [-0.004, 0.7395, 0.74],
    [0.004, 0.7395, 0.74],
    [0, 0.736, 0.7],
  ]) {
    bag.add(dx, dy, frontZ(profile, dx, 0.744) + 0.004, dx * 3, 0.3, 1, r * 0.8, 0.95);
  }

  // ---------- 4. 鼻骨 / 额鼻缝 / 鼻骨间缝（细小的骨缝感） ----------
  bag.set('nasalBridge', 'skull');
  // 鼻骨间缝：中线竖向细缝（拿掉很窄一条点）
  // 这里通过在表面另加两列更亮的小点来强调鼻骨嵴
  for (const s of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const y = 0.844 - (0.844 - 0.818) * t;
      const x = s * (0.0045 + 0.008 * t);
      pts.push([x, y, frontZ(profile, x, y) + 0.0025]);
    }
    addLineDots(bag, { pts, spacing: 0.0095, rng, r: 0.56, a: 0.86, normal: [s * 0.25, 0.25, 1] });
  }

  // ---------- 5. 颧骨：由颅骨轮廓本身表现（最宽处 y≈0.81–0.82） ----------

  // ---------- 6. 牙列：上 16 + 下 16 ----------
  addDentalArch(bag, cfg, rng, true);
  addDentalArch(bag, cfg, rng, false);

  // ---------- 7. 下颌骨 ----------
  buildMandible(bag, rng, cfg);
}
