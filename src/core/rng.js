/** 带种子的随机：同一 seed → 同一套骨头点阵 / 三角网格 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed) {
  const next = mulberry32(seed);
  return {
    next,
    /** [a, b) 区间 */
    range: (a, b) => a + (b - a) * next(),
    /** 中心对称抖动：[-amp, amp] */
    jitter: (amp) => (next() * 2 - 1) * amp,
  };
}
