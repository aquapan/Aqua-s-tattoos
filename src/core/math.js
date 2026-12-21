/** 纯数学工具：不碰 DOM、不读时间，可以直接用 node 跑断言 */

export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

/** 0→1 的 S 曲线，两端导数为 0 */
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

export function easeInCubic(t) {
  const u = clamp(t, 0, 1);
  return u * u * u;
}

export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function normalize3(x, y, z) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

export const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 颜色混合：a、b 都是 [r,g,b] */
export function mixRgb(a, b, t) {
  const u = clamp(t, 0, 1);
  return [
    Math.round(lerp(a[0], b[0], u)),
    Math.round(lerp(a[1], b[1], u)),
    Math.round(lerp(a[2], b[2], u)),
  ];
}

export const rgba = (rgb, a = 1) =>
  `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.toFixed(3)})`;

/** 点 p 是否在三角形 abc 内（含边界，允许 0.5px 误差） */
export function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < -0.01 || d2 < -0.01 || d3 < -0.01;
  const hasPos = d1 > 0.01 || d2 > 0.01 || d3 > 0.01;
  return !(hasNeg && hasPos);
}


/** 绕平行于 z 轴、过 (px,py) 的轴旋转（弧度，y 向上，逆时针为正） */
export function rotateZ(x, y, px, py, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = x - px;
  const dy = y - py;
  return [px + dx * c - dy * s, py + dx * s + dy * c];
}

/** 只旋转方向向量（不平移） */
export function rotateVecZ(x, y, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x * c - y * s, x * s + y * c];
}
