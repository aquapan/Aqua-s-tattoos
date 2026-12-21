/**
 * 颜色工具：OKLCH → sRGB（带色域裁剪）。
 *
 * ToBeRevised 第 5 条：皮肤分面颜色在 OKLCH 空间里生成 ——
 *   · 明度 L 只由面朝向色调 tone 决定（去掉色相后就是原来的 poly 明暗结构）
 *   · 色相 H 在蓝紫 ↔ 粉 / 肉粉之间变化
 *   · 彩度 C 逐面轻微抖动
 * 这样白点 / 黑底不变，三角面既有彩色色相变化，纯灰度下仍然是一具立体多面体。
 */

import { clamp } from './math.js';

function inGamut(lin) {
  return (
    lin[0] >= -1e-5 && lin[0] <= 1 + 1e-5 &&
    lin[1] >= -1e-5 && lin[1] <= 1 + 1e-5 &&
    lin[2] >= -1e-5 && lin[2] <= 1 + 1e-5
  );
}

function oklchToLinear(L, C, H) {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** OKLCH → sRGB [r,g,b]（0..255）；超出色域时只降低彩度、保持 L 与 H 不变 */
export function oklchToRgb(L, C, H) {
  const l = clamp(L, 0, 1);
  let c = Math.max(0, C);
  if (!inGamut(oklchToLinear(l, c, H))) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5;
      if (inGamut(oklchToLinear(l, mid, H))) lo = mid;
      else hi = mid;
    }
    c = lo;
  }
  const lin = oklchToLinear(l, c, H);
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const v = clamp(lin[i], 0, 1);
    const s = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    out[i] = Math.round(s * 255);
  }
  return out;
}

/** 5 段明度色标按 tone∈[0,1] 线性插值（OKLCH 的 L） */
export function lightnessFromStops(stops, tone) {
  const t = clamp(tone, 0, 1) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  return stops[i] + (stops[i + 1] - stops[i]) * (t - i);
}

/**
 * 某个三角面的 OKLCH：明度只取决于 tone；色相由 hueMix（0=蓝紫，1=粉 / 肉粉）决定；
 * 彩度 = 基础 chroma × chromaMul。
 */
export function facetLch(tone, hueMix, chromaMul, pal) {
  const L = lightnessFromStops(pal.lightnessStops, tone);
  const H = pal.hueCool + clamp(hueMix, 0, 1) * (pal.hueWarm - pal.hueCool);
  const C = Math.max(0, pal.chroma * chromaMul);
  return { L, C, H };
}

/** sRGB [0..255] → 相对亮度（Rec.709 线性亮度）；用于自检「去掉色相灰度不变」 */
export function relativeLuma(rgb) {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}
