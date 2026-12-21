/**
 * 预渲染贴图：背景、皮肤细颗粒、浮尘。只在 resize / 启动时做一次，不进每帧热路径。
 */

import { makeRng } from '../core/rng.js';
import { drawSecretGarden } from './secretGarden.js';

/** 细噪点方块（给背景做胶片颗粒，也给皮肤做颗粒纹理） */
function makeNoiseTile(size, seed, mode) {
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const g = tile.getContext('2d');
  const rng = makeRng(seed);

  if (mode === 'grain') {
    // 背景颗粒：单像素级别的明暗噪点
    const img = g.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = rng.next();
      const bright = v > 0.5 ? 235 : 0;
      img.data[i * 4] = bright;
      img.data[i * 4 + 1] = bright;
      img.data[i * 4 + 2] = bright;
      img.data[i * 4 + 3] = Math.floor(rng.next() * 11);
    }
    g.putImageData(img, 0, 0);
    return tile;
  }

  // 皮肤颗粒：深色小孔 + 浅色小点
  for (let i = 0; i < 150; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const r = 0.35 + rng.next() * 0.85;
    g.fillStyle = `rgba(74,36,28,${(0.08 + rng.next() * 0.2).toFixed(3)})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 90; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const r = 0.3 + rng.next() * 0.6;
    g.fillStyle = `rgba(255,240,226,${(0.06 + rng.next() * 0.14).toFixed(3)})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  return tile;
}

/** 背景：暖黑渐变 + 四角压暗 + 细颗粒（按设备像素创建，保证颗粒清晰） */
export function makeBackdrop(w, h, dpr, cfg, ellipse = null) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const g = c.getContext('2d');
  const W = c.width;
  const H = c.height;

  g.fillStyle = cfg.colors.bg;
  g.fillRect(0, 0, W, H);

  const cx = W * 0.5;
  const cy = H * 0.46;
  const R = Math.max(W, H) * 0.74;
  const grad = g.createRadialGradient(cx, cy, 0, cx, cy, R);
  grad.addColorStop(0, 'rgba(24,22,20,1)');
  grad.addColorStop(0.42, 'rgba(11,11,10,1)');
  grad.addColorStop(0.78, 'rgba(5,5,5,1)');
  grad.addColorStop(1, 'rgba(1,1,1,1)');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  // 背景颗粒
  const tile = makeNoiseTile(180, (cfg.seed % 9973) + 5, 'grain');
  const pat = g.createPattern(tile, 'repeat');
  if (pat) {
    g.globalAlpha = 0.6;
    g.fillStyle = pat;
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
  }

  // 第一层级背景装饰：秘密花园（只在隐形椭圆之外，象牙白线稿 + 少量赭金/鼠尾草绿）
  if (ellipse) {
    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSecretGarden(g, w, h, ellipse, cfg.seed, cfg.colors.skin);
    g.restore();
  }
  return c;
}

/** 皮肤颗粒 pattern（用当前 ctx 创建，重复平铺） */
export function makeSkinGrainPattern(ctx, cfg) {
  const tile = makeNoiseTile(128, (cfg.seed % 8009) + 17, 'skin');
  return ctx.createPattern(tile, 'repeat');
}

/** 浮尘：屏幕空间里的极淡小点 */
export function makeDust(cfg) {
  const rng = makeRng(cfg.seed + 401);
  const list = [];
  for (let i = 0; i < cfg.dust.count; i++) {
    list.push({
      x: rng.next(),
      y: rng.next(),
      size: cfg.dust.size[0] + rng.next() * (cfg.dust.size[1] - cfg.dust.size[0]),
      alpha: cfg.dust.alpha * (0.45 + rng.next() * 0.75),
      speedMul: 0.4 + rng.next() * 1.1,
      phase: rng.next() * Math.PI * 2,
      wobble: 0.4 + rng.next() * 0.8,
    });
  }
  return list;
}
