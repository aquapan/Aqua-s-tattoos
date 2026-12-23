/**
 * 第六步第 2 条：进入第二层级时的三角面转场。
 *
 * 时间线（秒）：
 *   0.00 – ~1.12  三个模块（纹身介绍 / 作品影像 / 作品介绍）位置上陆续冒出三角形，
 *                 颜色取自骷髅皮肤同源 OKLCH 色板，按斜向 + 随机错峰铺满整个模块矩形
 *   1.18 – 1.58   三角形边缘淡出，填充色统一过渡到各模块本身的底色（作品卡 / 影像卡 → 纸色；纹身卡 → 粉紫透明底）
 *                 同时 DOM 模块在 canvas 下方显现
 *   1.58 – 1.90   canvas 整体淡出，露出真实模块；文字 / 图片在 1.62s 起依次渐显
 *   2.10          清理结束
 *
 * 所有三角形严格裁剪在模块矩形内（形成完整模块轮廓），不会溢出到别的位置。
 */
import { CONFIG } from '../config.js';
import { facetLch, oklchToRgb } from '../core/color.js';
import { clamp, smoothstep } from '../core/math.js';

const POP_DUR = 0.3; // 单个三角形弹出时长
const POP_SPREAD = 0.62; // 同一模块内三角形出现时间的错峰范围
const MODULE_START = { tattoo: 0.02, media: 0.12, work: 0.22 };
const T_UNIFY_START = 1.18; // 开始收边 / 统一颜色
const T_UNIFY_END = 1.6;
const T_TEXT = 1.64; // DOM 文字 / 图片开始渐显
const T_CANVAS_FADE = 0.32; // canvas 淡出时长（从 T_UNIFY_END 开始）
const T_DONE = 2.3;

const TATTOO_TARGET_STOPS = [
  [0, [143, 118, 117]], // 粉紫透明底叠在暗背景上的近似合成色
  [0.52, [112, 89, 114]],
  [1, [99, 93, 138]],
];
const PAPER_TARGET = [213, 212, 208];

function buildSkinPalette() {
  const pal = CONFIG.colors.skin;
  const combos = [
    [0.88, 0.14, 1.0],
    [0.8, 0.3, 1.05],
    [0.9, 0.46, 0.94],
    [0.76, 0.58, 1.08],
    [0.86, 0.72, 0.96],
    [0.72, 0.42, 1.12],
    [0.92, 0.2, 0.9],
    [0.82, 0.82, 1.02],
  ];
  return combos.map(([tone, hue, cm]) => {
    const lch = facetLch(tone, hue, cm, pal);
    return oklchToRgb(lch.L, lch.C, lch.H);
  });
}

function mixRgb(a, b, t) {
  const k = clamp(t, 0, 1);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function tattooTargetAt(nx, ny) {
  const t = clamp(nx * 0.5 + ny * 0.5, 0, 1);
  if (t <= 0.52) return mixRgb(TATTOO_TARGET_STOPS[0][1], TATTOO_TARGET_STOPS[1][1], t / 0.52);
  return mixRgb(TATTOO_TARGET_STOPS[1][1], TATTOO_TARGET_STOPS[2][1], (t - 0.52) / 0.48);
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildModuleTriangles(module, palette, seed) {
  const { rect, target, key } = module;
  const rnd = makeRng(seed);
  const start = MODULE_START[key] ?? 0;
  const step = clamp(Math.min(rect.w, rect.h) * 0.17, 30, 52);
  const pad = step;
  const x0 = rect.x - pad;
  const y0 = rect.y - pad;
  const cols = Math.ceil((rect.w + pad * 2) / step) + 1;
  const rows = Math.ceil((rect.h + pad * 2) / step) + 1;
  // 共享抖动顶点：三角形之间无缝隙铺满整个矩形，外层由 clip 裁成模块轮廓
  const verts = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const jx = (rnd() - 0.5) * step * 0.42;
      const jy = (rnd() - 0.5) * step * 0.42;
      row.push([x0 + c * step + jx, y0 + r * step + jy]);
    }
    verts.push(row);
  }
  const tris = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = verts[r][c];
      const b = verts[r][c + 1];
      const d = verts[r + 1][c];
      const e = verts[r + 1][c + 1];
      const parts = rnd() < 0.5 ? [[a, b, e], [a, e, d]] : [[a, b, d], [b, e, d]];
      for (const [p1, p2, p3] of parts) {
        const cx = (p1[0] + p2[0] + p3[0]) / 3;
        const cy = (p1[1] + p2[1] + p3[1]) / 3;
        // 只保留与模块矩形有交集的三角形
        const minX = Math.min(p1[0], p2[0], p3[0]);
        const maxX = Math.max(p1[0], p2[0], p3[0]);
        const minY = Math.min(p1[1], p2[1], p3[1]);
        const maxY = Math.max(p1[1], p2[1], p3[1]);
        if (maxX < rect.x - 2 || minX > rect.x + rect.w + 2 || maxY < rect.y - 2 || minY > rect.y + rect.h + 2) {
          continue;
        }
        const nx = clamp((cx - rect.x) / Math.max(1, rect.w), 0, 1);
        const ny = clamp((cy - rect.y) / Math.max(1, rect.h), 0, 1);
        const sweep = clamp(nx * 0.45 + ny * 0.55, 0, 1);
        const delay = start + (sweep * 0.56 + rnd() * 0.44) * POP_SPREAD;
        const fill = palette[Math.floor(rnd() * palette.length)];
        const tgt = target === 'tattoo' ? tattooTargetAt(nx, ny) : PAPER_TARGET;
        const edge = 0.62 + rnd() * 0.32; // 边缘透明度略有变化，更像皮肤分面
        tris.push({
          x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], x3: p3[0], y3: p3[1],
          cx, cy,
          delay,
          fill,
          target: tgt,
          edge,
        });
      }
    }
  }
  return { ...module, tris };
}

export class DetailReveal {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.palette = buildSkinPalette();
    this.active = false;
    this.raf = 0;
    this.modules = [];
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.t0 = 0;
  }

  start({ width, height, modules, onForming, onText, onDone }) {
    if (!this.canvas || !this.ctx || !modules || !modules.length) return false;
    this.cancel();
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.modules = modules.map((m, i) => buildModuleTriangles(m, this.palette, 9173 + i * 131 + Math.round(m.rect.w * 3)));
    this.onForming = onForming || null;
    this.onText = onText || null;
    this.onDone = onDone || null;
    this.firedForming = false;
    this.firedText = false;
    this.active = true;
    this.t0 = performance.now();
    const draw = (now) => {
      if (!this.active) return;
      const t = (now - this.t0) / 1000;
      this.render(t);
      if (t >= T_UNIFY_START && !this.firedForming) {
        this.firedForming = true;
        if (this.onForming) this.onForming();
      }
      if (t >= T_TEXT && !this.firedText) {
        this.firedText = true;
        if (this.onText) this.onText();
      }
      if (t >= T_DONE) {
        const done = this.onDone;
        this.active = false;
        this.raf = 0;
        if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        if (done) done();
        return;
      }
      this.raf = requestAnimationFrame(draw);
    };
    this.raf = requestAnimationFrame(draw);
    return true;
  }

  render(t) {
    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    let canvasAlpha = 1;
    if (t > T_UNIFY_END) {
      canvasAlpha = 1 - clamp((t - T_UNIFY_END) / T_CANVAS_FADE, 0, 1);
    }
    if (canvasAlpha <= 0.001) return;
    const unify = smoothstep(0, 1, clamp((t - T_UNIFY_START) / (T_UNIFY_END - T_UNIFY_START), 0, 1));

    for (const mod of this.modules) {
      const { rect } = mod;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w, rect.h);
      ctx.clip();

      for (const tri of mod.tris) {
        const p = clamp((t - tri.delay) / POP_DUR, 0, 1);
        if (p <= 0) continue;
        const pop = 1 - Math.pow(1 - p, 3);
        const scale = 0.54 + 0.46 * pop;
        const alpha = Math.min(1, p * 1.18) * canvasAlpha;
        const c = unify > 0 ? mixRgb(tri.fill, tri.target, unify) : tri.fill;
        const fillAlpha = (0.9 + 0.1 * pop) * (unify > 0 ? 1 : 1);
        ctx.fillStyle = `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${(fillAlpha * alpha).toFixed(3)})`;
        ctx.beginPath();
        const x1 = tri.cx + (tri.x1 - tri.cx) * scale;
        const y1 = tri.cy + (tri.y1 - tri.cy) * scale;
        const x2 = tri.cx + (tri.x2 - tri.cx) * scale;
        const y2 = tri.cy + (tri.y2 - tri.cy) * scale;
        const x3 = tri.cx + (tri.x3 - tri.cx) * scale;
        const y3 = tri.cy + (tri.y3 - tri.cy) * scale;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x3, y3);
        ctx.closePath();
        ctx.fill();
        const edgeAlpha = (1 - unify) * tri.edge * p * canvasAlpha;
        if (edgeAlpha > 0.01) {
          ctx.strokeStyle = `rgba(70, 36, 82, ${(edgeAlpha * 0.62).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  cancel() {
    this.active = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.firedForming = false;
    this.firedText = false;
    if (this.ctx) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }
}
