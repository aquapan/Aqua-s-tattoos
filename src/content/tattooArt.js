/**
 * 三个纹身墨稿（ToBeRevised 第 6 条：以 MyTattoos 里的参考图为准）。
 *
 * 墨稿 PNG 取自参考图 / 稿子的真实墨迹（透明底 + 墨色），不是重新画的简化图案：
 *   · butterfly ← 蝴蝶 上身.jpg：直接提取真实纹身（左翅海浪 + 右翅蛛网 + 点刺质感）
 *   · thorns    ← 荆棘 稿子.jpg：炭笔手稿（交缠的刺藤、尖刺与擦笔阴影）
 *   · fish      ← 鱼群 稿子.jpg：三扇竖窗（左线描 / 中石墨实心鱼 / 右蓝墨密点留白鱼）
 *
 * 资源放在 src/content/art/ 下，Vite 作为静态资源打包（离线可用）。
 * 运行时只加载一次并缓存到离屏 canvas；getTattooArt(key) 始终同步返回同一块 canvas，
 * 图片加载完成后自动把墨稿画进去（main.js 启动时调用 preloadTattooArt 预加载）。
 */

export const TATTOO_ART_SIZE = {
  butterfly: { w: 692, h: 435 },
  thorns: { w: 263, h: 560 },
  fish: { w: 320, h: 420 },
};

// 墨稿体量很小（三张合计约 210KB），用 ?inline 让 Vite 直接以 data URL 内联进 JS bundle：
// 页面脚本加载完成后纹身图案就在本地，不再有独立的图片网络请求 / 404 / 缓存不同步，
// 避免弱网或 GitHub Pages 切换时偶发「纹身有时有、有时没有」。
const ASSET_URLS = {
  butterfly: new URL('./art/butterfly.png?inline', import.meta.url).href,
  thorns: new URL('./art/thorns.png?inline', import.meta.url).href,
  fish: new URL('./art/fish.png?inline', import.meta.url).href,
};

const cache = new Map(); // key -> { canvas, ready, error, attempt, listeners }
const MAX_ART_RETRIES = 3;

export function getTattooArt(key) {
  const cached = cache.get(key);
  if (cached) {
    // 极端情况下（如移动端内存不足导致解码失败）再次被场景取用时自动重试
    if (cached.error && !cached.loading && cached.retry) {
      cached.error = false;
      cached.attempt = 0;
      cached.retry();
    }
    return cached.canvas;
  }
  const size = TATTOO_ART_SIZE[key];
  if (!size || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  const entry = { canvas, ready: false, error: false, loading: false, attempt: 0, listeners: [], retry: null };
  cache.set(key, entry);

  const load = () => {
    entry.loading = true;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const c = canvas.getContext('2d');
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      entry.ready = true;
      entry.error = false;
      entry.loading = false;
      const listeners = entry.listeners;
      entry.listeners = [];
      for (const cb of listeners) {
        try {
          cb(canvas);
        } catch {
          /* 单个回调失败不影响其它监听方 */
        }
      }
    };
    img.onerror = () => {
      entry.loading = false;
      // 解码 / 加载失败时自动重试；data URL 本身不带查询参数
      if (entry.attempt < MAX_ART_RETRIES) {
        entry.attempt += 1;
        setTimeout(load, 400 * entry.attempt);
      } else {
        entry.error = true;
      }
    };
    const base = ASSET_URLS[key];
    img.src =
      entry.attempt && !base.startsWith('data:')
        ? `${base}${base.includes('?') ? '&' : '?'}retry=${entry.attempt}`
        : base;
  };

  entry.retry = load;
  load();
  return canvas;
}

/**
 * 墨稿异步加载完成时回调（若已加载则同步执行）。
 * main.js 的详情卡用它兜底：即使详情在图片还没加载完时就被打开，
 * 墨稿 onload 后也会自动重绘到 #detailArt，不会停在空白透明画布。
 */
export function onTattooArtReady(key, cb) {
  let entry = cache.get(key);
  if (!entry) {
    getTattooArt(key);
    entry = cache.get(key);
  }
  if (!entry) return;
  if (entry.ready) {
    cb(entry.canvas);
    return;
  }
  entry.listeners.push(cb);
}

export function preloadTattooArt() {
  for (const key of Object.keys(TATTOO_ART_SIZE)) getTattooArt(key);
}
