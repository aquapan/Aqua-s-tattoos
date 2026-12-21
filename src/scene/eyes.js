/**
 * 第五步 · About Me 入口：眼眶里的一双幽灵眼睛（参考 ref/眼睛 的青色星芒 / 花瓣瞳孔）。
 * 只在鼠标停到骷髅眼眶（正面朝向镜头）时淡入；点击进入 About Me。
 * 眼睛用程序化 Canvas 2D 绘制（青色径向虹膜 + 瞳孔 + 白色高光气泡 + 星芒 + 柔光），
 * 跟随骷髅的转身 / 俯仰 / 呼吸 / 歪头手势一起投影。
 */
import { TAU, clamp } from '../core/math.js';

// 与 skeleton/skull.js 的 ORBIT 对应：眼眶中心、前表面深度与眼球尺寸（模型单位）
const EYE = {
  x: 0.067,
  y: 0.826,
  z: 0.146,
  rx: 0.0405,
  ry: 0.0335,
};

// 确定性星芒分布（角度、半径比、大小、相位）
const SPARKS = [];
{
  let seed = 9173;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 18; i++) {
    SPARKS.push({
      a: rnd() * TAU,
      r: 0.3 + 0.62 * rnd(),
      s: 0.026 + 0.052 * rnd(),
      ph: rnd() * TAU,
      sp: 1.4 + rnd() * 1.8,
    });
  }
}

/** 按当前相机 / 歪头 / 呼吸投影两只眼睛的屏幕位置与椭圆尺寸 */
export function computeEyeLayout(scene) {
  const { cx, cy, focal, bobPx, cosY, sinY, cosP, sinP, breathe, pivotY, cfg } = scene;
  const camDist = cfg.camera.camDist;
  const gxf = scene.gxf;
  const cH = gxf ? gxf.cH : 1;
  const sH = gxf ? gxf.sH : 0;
  const headY = scene.headPivot ? scene.headPivot[1] : 0.605;
  const cosAbsY = Math.abs(cosY);
  const cosAbsP = Math.abs(cosP);
  const frontness = cosY * cosP;
  const frontal = frontness > 0.18;
  const rot = -Math.atan2(sH, cH);
  const layout = [];
  for (const side of [-1, 1]) {
    let x = side * EYE.x;
    let yv = EYE.y;
    const z = EYE.z;
    if (gxf) {
      const dx = x;
      const dy = yv - headY;
      x = dx * cH - dy * sH;
      yv = headY + dx * sH + dy * cH;
    }
    const yS = (yv - pivotY) * breathe;
    const x1 = x * cosY + z * sinY;
    const z1 = -x * sinY + z * cosY;
    const y2 = yS * cosP - z1 * sinP;
    const z2 = yS * sinP + z1 * cosP;
    const k = focal / (camDist - z2);
    const rx = EYE.rx * k * Math.max(0.34, cosAbsY);
    const ry = EYE.ry * k * Math.max(0.58, cosAbsP);
    layout.push({
      side,
      x: cx + x1 * k,
      y: cy + bobPx - y2 * k,
      rx,
      ry,
      k,
      rot,
      frontal,
      hitRx: rx * 1.18,
      hitRy: ry * 1.18,
    });
  }
  return layout;
}

/** 点是否落在某个眼眶命中椭圆内（返回眼睛对象或 null） */
export function eyeAtPoint(scene, px, py) {
  if (!scene.eyeLayout || !scene.eyeLayout.length) return null;
  if (scene.detailOpen || scene.detailMix > 0.05) return null;
  for (const e of scene.eyeLayout) {
    if (!e.frontal) continue;
    const dx = px - e.x;
    const dy = py - e.y;
    const c = Math.cos(e.rot);
    const s = Math.sin(e.rot);
    const u = dx * c + dy * s;
    const v = -dx * s + dy * c;
    if ((u * u) / (e.hitRx * e.hitRx) + (v * v) / (e.hitRy * e.hitRy) <= 1) return e;
  }
  return null;
}

function drawSparkle(ctx, x, y, r, alpha) {
  ctx.save();
  ctx.strokeStyle = `rgba(226,255,252,${alpha.toFixed(3)})`;
  ctx.lineWidth = Math.max(0.65, r * 0.24);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r, y);
  ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r);
  ctx.lineTo(x, y + r);
  ctx.stroke();
  ctx.restore();
}

function drawOneEye(ctx, eye, scene, alpha) {
  const { rx, ry, side, rot } = eye;
  const base = Math.min(rx, ry);
  const W = rx;
  const H = ry;
  const t = scene.time;
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + (side > 0 ? 0.6 : 1.8));

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(eye.x, eye.y);
  ctx.rotate(rot);

  // 1) 眼眶外的青色柔光光晕
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const aura = ctx.createRadialGradient(0, 0, base * 0.2, 0, 0, base * 2.05);
  aura.addColorStop(0, `rgba(92,242,233,${(0.28 + 0.07 * pulse).toFixed(3)})`);
  aura.addColorStop(0.42, 'rgba(42,188,184,0.13)');
  aura.addColorStop(1, 'rgba(8,54,58,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.ellipse(0, 0, W * 1.95, H * 2.08, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // 2) 眼球内部（裁剪到眼眶椭圆）
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, W, H, 0, 0, TAU);
  ctx.clip();

  const baseGrad = ctx.createRadialGradient(0, -H * 0.03, base * 0.08, 0, 0, base * 1.12);
  baseGrad.addColorStop(0, 'rgba(2,18,20,0.98)');
  baseGrad.addColorStop(0.25, 'rgba(4,36,38,0.98)');
  baseGrad.addColorStop(0.5, 'rgba(8,88,88,0.97)');
  baseGrad.addColorStop(0.7, 'rgba(24,158,154,0.96)');
  baseGrad.addColorStop(0.86, 'rgba(92,236,228,0.93)');
  baseGrad.addColorStop(0.955, 'rgba(196,255,250,0.88)');
  baseGrad.addColorStop(1, 'rgba(12,70,72,0.92)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(-W * 1.2, -H * 1.2, W * 2.4, H * 2.4);

  // 3) 虹膜花瓣（参考 眼睛3.jpg 的放射状花瓣，随时间极缓慢旋转 + 呼吸明暗）
  const petalCount = 10;
  const petalRot = t * 0.045 * (side > 0 ? 1 : -1);
  const rawLine = Math.max(0.75, base * 0.036);
  for (let i = 0; i < petalCount; i++) {
    const ang = (i / petalCount) * TAU + petalRot + (side < 0 ? Math.PI / petalCount : 0);
    const len = i % 2 === 0 ? 0.88 : 0.75;
    const span = 0.15;
    const pt = (a, r) => [Math.cos(a) * W * r, Math.sin(a) * H * r];
    const p0 = pt(ang, 0.24);
    const c1 = pt(ang - span, 0.33);
    const c2 = pt(ang - span * 1.06, len * 0.82);
    const p1 = pt(ang, len);
    const c3 = pt(ang + span * 1.06, len * 0.82);
    const c4 = pt(ang + span, 0.33);
    const shimmer = 0.5 + 0.5 * Math.sin(t * 1.6 + i * 0.85 + (side > 0 ? 0 : 1.2));
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p1[0], p1[1]);
    ctx.bezierCurveTo(c3[0], c3[1], c4[0], c4[1], p0[0], p0[1]);
    ctx.fillStyle = `rgba(126,247,239,${(0.09 + 0.07 * shimmer).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(196,255,250,${(0.28 + 0.24 * shimmer).toFixed(3)})`;
    ctx.lineWidth = rawLine;
    ctx.stroke();
  }

  // 4) 中心黑色瞳孔（轻微跟随光标视线）
  let gx = 0;
  let gy = 0;
  if (scene.pointer && scene.pointer.inside) {
    const spread = Math.max(base * 1.5, 1);
    gx = clamp((scene.pointer.x - eye.x) / spread, -1, 1) * W * 0.08;
    gy = clamp((scene.pointer.y - eye.y) / spread, -1, 1) * H * 0.08;
  }
  const pupil = ctx.createRadialGradient(gx, gy, base * 0.03, gx, gy, base * 0.46);
  pupil.addColorStop(0, 'rgba(0,0,0,0.99)');
  pupil.addColorStop(0.55, 'rgba(0,7,9,0.96)');
  pupil.addColorStop(1, 'rgba(0,12,14,0)');
  ctx.fillStyle = pupil;
  ctx.beginPath();
  ctx.ellipse(gx, gy, W * 0.35, H * 0.39, 0, 0, TAU);
  ctx.fill();

  // 5) 下半圈高亮光环（参考 眼睛1.jpg 的白色发光弧）+ 柔和内环
  ctx.save();
  ctx.shadowColor = 'rgba(112,248,239,0.92)';
  ctx.shadowBlur = base * 0.6;
  ctx.strokeStyle = 'rgba(228,255,252,0.84)';
  ctx.lineWidth = Math.max(1.15, base * 0.115);
  ctx.beginPath();
  ctx.ellipse(0, H * 0.03, W * 0.6, H * 0.62, 0, Math.PI * 0.12, Math.PI * 0.88);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(168,255,248,0.22)';
  ctx.lineWidth = Math.max(0.8, base * 0.04);
  ctx.beginPath();
  ctx.ellipse(0, 0, W * 0.78, H * 0.8, 0, 0, TAU);
  ctx.stroke();

  // 6) 白色高光气泡（参考 眼睛1.jpg 的漂浮圆泡）
  const bubbles = [
    [-0.25, -0.3, 0.16, 0.86],
    [-0.12, -0.41, 0.064, 0.58],
    [0.3, -0.22, 0.084, 0.5],
    [-0.4, 0.3, 0.115, 0.5],
    [0.23, 0.17, 0.06, 0.42],
    [-0.31, -0.14, 0.036, 0.5],
  ];
  for (let i = 0; i < bubbles.length; i++) {
    const [bx, by, br, ba] = bubbles[i];
    const x = bx * W;
    const y = by * H;
    const rad = br * base;
    const tw = 0.82 + 0.14 * Math.sin(t * 1.7 + i * 1.3 + (side > 0 ? 0 : 0.9));
    ctx.fillStyle = `rgba(237,255,254,${(ba * tw).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rad * 0.8, rad, 0, 0, TAU);
    ctx.fill();
  }
  // 气泡小尾巴
  ctx.fillStyle = 'rgba(225,255,251,0.55)';
  ctx.beginPath();
  ctx.arc(-W * 0.39, -H * 0.11, base * 0.026, 0, TAU);
  ctx.arc(-W * 0.18, H * 0.02, base * 0.022, 0, TAU);
  ctx.fill();

  // 7) 星芒（闪烁）
  for (let i = 0; i < SPARKS.length; i++) {
    const sp = SPARKS[i];
    const ang = sp.a + side * 0.6;
    const sx = Math.cos(ang) * W * sp.r;
    const sy = Math.sin(ang) * H * sp.r;
    const tw = 0.5 + 0.5 * Math.sin(t * sp.sp + sp.ph + (side > 0 ? 0 : 1.4));
    const a = 0.24 + 0.58 * tw;
    drawSparkle(ctx, sx, sy, base * sp.s * (0.78 + 0.34 * tw), a);
  }

  // 8) 边缘暗角，让眼球边缘融进眼窝深处
  const rim = ctx.createRadialGradient(0, 0, base * 0.62, 0, 0, base * 1.16);
  rim.addColorStop(0, 'rgba(0,8,10,0)');
  rim.addColorStop(0.8, 'rgba(0,8,10,0.12)');
  rim.addColorStop(1, 'rgba(0,6,8,0.52)');
  ctx.fillStyle = rim;
  ctx.fillRect(-W * 1.2, -H * 1.2, W * 2.4, H * 2.4);

  ctx.restore(); // clip

  // 9) 眼球外缘柔光描边
  ctx.save();
  ctx.shadowColor = 'rgba(96,244,235,0.85)';
  ctx.shadowBlur = base * 0.5;
  ctx.strokeStyle = `rgba(190,255,249,${(0.36 + 0.1 * pulse).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.9, base * 0.055);
  ctx.beginPath();
  ctx.ellipse(0, 0, W, H, 0, 0, TAU);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

/** 画出一双幽灵眼睛（调用方保证在第一层级、位于点阵骷髅与皮肤之上） */
export function drawEyes(ctx, scene) {
  if (!scene.eyeLayout || !scene.eyeLayout.length) return;
  if (scene.eyeAlpha <= 0.004) return;
  const alpha = clamp(scene.eyeAlpha, 0, 1);
  for (const eye of scene.eyeLayout) {
    if (!eye.frontal) continue;
    drawOneEye(ctx, eye, scene, alpha);
  }
}
