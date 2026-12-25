import './style.css';
import { CONFIG } from './config.js';
import { TattooScene } from './scene/scene.js';
import { makeSkinGrainPattern } from './scene/graphics.js';
import { TATTOOS } from './content/tattoos.js';
import { getTattooArt, onTattooArtReady, preloadTattooArt } from './content/tattooArt.js';
import { DetailReveal } from './scene/detailReveal.js';
import { getWork } from './content/works.js';

/**
 * 启动入口。只做四件事：
 *   1. 拿 canvas / DOM，建场景
 *   2. 尺寸 / DPR（resize 时重建背景）
 *   3. 指针与提示
 *   4. requestAnimationFrame 主循环
 * 具体怎么画、怎么命中，全在 scene/scene.js 和它的子模块里。
 */

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d', { alpha: false });
const debugEl = document.getElementById('debug');
const siteNav = document.getElementById('siteNav');
const navAbout = document.getElementById('navAbout');
const navWork = document.getElementById('navWork');
const aboutEl = document.getElementById('about');
const detailEl = document.getElementById('detail');
const detailArt = document.getElementById('detailArt');
const mediaCard = document.getElementById('detailMediaCard');
const mediaViewport = document.getElementById('detailMediaViewport');
const mediaSlidesEl = document.getElementById('detailMediaSlides');
const mediaDotsEl = document.getElementById('detailMediaDots');
const detailStage = detailEl.querySelector('.detail__stage');
const detailRevealCanvas = document.getElementById('detailReveal');
const detailReveal = detailRevealCanvas ? new DetailReveal(detailRevealCanvas) : null;

const params = new URLSearchParams(location.search);
const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const calmFromPrefs = () => reduceQuery.matches || params.has('static');
const showDebug = params.has('debug');

const view = { w: window.innerWidth, h: window.innerHeight, dpr: 1 };

const scene = new TattooScene({
  config: CONFIG,
  onSkinChange: (on, tattooId) => {
    canvas.classList.toggle('is-skin', on);
    const onTattoo = on && tattooId !== null && tattooId !== undefined;
    canvas.classList.toggle('is-tattoo', onTattoo);
    document.body.classList.toggle('is-tattoo', onTattoo);
  },
  onEyeChange: (on) => {
    canvas.classList.toggle('is-eye', on);
  },
});
scene.setCalm(calmFromPrefs());
scene.grainPattern = makeSkinGrainPattern(ctx, CONFIG);
preloadTattooArt(); // 预加载三张纹身墨稿（PNG → 离屏 canvas）

/* ---------------- 尺寸 / DPR ---------------- */
let hasSized = false;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1); // 手机 DPR 3，封顶 2
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (hasSized && view.w === w && view.h === h && view.dpr === dpr) return;
  hasSized = true;
  view.w = w;
  view.h = h;
  view.dpr = dpr;

  canvas.width = Math.round(view.w * dpr);
  canvas.height = Math.round(view.h * dpr);
  canvas.style.width = `${view.w}px`;
  canvas.style.height = `${view.h}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  scene.resize(view);
  // 顶部导航定位：Aqua 对齐骷髅中轴；About Me / Work 分别在 Aqua 与椭圆-屏幕上边缘交点的中点
  const rootStyle = document.documentElement.style;
  const ellipse = scene.gardenEllipse;
  const navCx = ellipse ? ellipse.cx : scene.cx;
  rootStyle.setProperty('--skull-center-x', `${navCx}px`);
  let sideOffset = view.w * 0.18;
  if (ellipse && ellipse.rx > 0 && ellipse.ry > 0) {
    let half = 0;
    if (ellipse.cy - ellipse.ry < 0) {
      // 椭圆与屏幕上边缘相交：取交点相对中轴的半宽
      half = ellipse.rx * Math.sqrt(Math.max(0, 1 - (ellipse.cy / ellipse.ry) ** 2));
    } else {
      // 竖屏等椭圆顶部落在屏幕内的情形：退化为椭圆在导航高度处的半宽
      const navLine = Math.min(22, view.h * 0.028);
      const dy = (navLine - ellipse.cy) / ellipse.ry;
      half = ellipse.rx * Math.sqrt(Math.max(0, 1 - dy * dy));
    }
    sideOffset = Math.max(half / 2, 76) * 1.12;
  }
  rootStyle.setProperty('--nav-about-x', `${navCx - sideOffset}px`);
  rootStyle.setProperty('--nav-work-x', `${navCx + sideOffset}px`);
}
let resizeRaf = 0;
function scheduleResize() {
  // 合并连续 resize（拖拽窗口 / 手机地址栏收缩），避免每一帧都重建花园背景造成卡顿
  if (resizeRaf) return;
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    resize();
  });
}
window.addEventListener('resize', scheduleResize);
resize();

/* ---------------- 指针：悬停显形 / 拖动转身 / 点击进入 ---------------- */
let down = false;
let dragging = false;
let downX = 0;
let downY = 0;
let lastX = 0;
let lastY = 0;
let clickHandler = null;

function movePointer(e, inside) {
  const rect = canvas.getBoundingClientRect();
  scene.setPointer(e.clientX - rect.left, e.clientY - rect.top, inside);
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  down = true;
  dragging = false;
  downX = lastX = e.clientX;
  downY = lastY = e.clientY;
  canvas.setPointerCapture?.(e.pointerId);
  movePointer(e, true);
});

canvas.addEventListener('pointermove', (e) => {
  if (down) {
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    if (!dragging && Math.hypot(e.clientX - downX, e.clientY - downY) > 6) {
      dragging = true;
      // 开始转身时暂停悬停显形（避免拖动时三角面一直闪）
      scene.setPointer(-1e5, -1e5, false);
    }
    if (dragging) {
      scene.rotateBy(dx, dy);
      lastX = e.clientX;
      lastY = e.clientY;
      return;
    }
    lastX = e.clientX;
    lastY = e.clientY;
  }
  if (e.pointerType === 'touch' && !down) return;
  movePointer(e, true);
});

function endPointer(e, cancelled) {
  if (!down) return;
  const wasDragging = dragging;
  down = false;
  dragging = false;
  if (wasDragging) {
    if (cancelled || e.pointerType === 'touch') {
      scene.setPointer(-1e5, -1e5, false);
    } else {
      movePointer(e, true);
    }
    return;
  }
  // 没有拖动 = 点击
  if (!cancelled && clickHandler) clickHandler();
  if (e.pointerType === 'touch') {
    scene.setPointer(-1e5, -1e5, false);
  } else if (!cancelled) {
    movePointer(e, true);
  }
}
canvas.addEventListener('pointerup', (e) => endPointer(e, false));
canvas.addEventListener('pointercancel', (e) => endPointer(e, true));

canvas.addEventListener('pointerleave', (e) => {
  if (down) return;
  if (e.pointerType === 'touch') return;
  scene.setPointer(-1e5, -1e5, false);
});

window.addEventListener('blur', () => {
  down = false;
  dragging = false;
  scene.setPointer(-1e5, -1e5, false);
});

// 键盘也能转身（← → 转身，↑ ↓ 俯仰）；Esc 关闭详情
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !detailEl.hidden) {
    closeTattooDetail();
    return;
  }
  if (e.key === 'Escape' && aboutEl && !aboutEl.hidden) {
    closeAbout();
    return;
  }
  if (!detailEl.hidden) return;
  if (aboutEl && !aboutEl.hidden) return;
  if (e.key === 'ArrowLeft') scene.rotateBy(-36, 0);
  else if (e.key === 'ArrowRight') scene.rotateBy(36, 0);
  else if (e.key === 'ArrowUp') scene.rotateBy(0, -24);
  else if (e.key === 'ArrowDown') scene.rotateBy(0, 24);
});

/* ---------------- 第二层级：纹身介绍卡 + 作品介绍栏（Task 第三步） ---------------- */
let detailCloseTimer = 0;

function paintDetailArt(design) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = design.width;
  const cssH = design.height;
  detailArt.width = Math.round(cssW * dpr);
  detailArt.height = Math.round(cssH * dpr);
  // 显示尺寸交给 CSS（max-width / max-height + width:auto; height:auto 自动保持比例）
  detailArt.style.width = '';
  detailArt.style.height = '';
  const c = detailArt.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, cssW, cssH);
  // 墨迹周围先铺一层跟随笔画形状的浅色柔光（Canvas shadow，只沿墨迹 alpha 扩散，没有矩形边界），
  // 保证卡片底色再透明、不同浏览器合成有差异时，黑色墨稿也始终清晰可见；
  // 再叠一层干净的黑墨，保持墨稿原本质感。
  const glowBlur = Math.max(cssW, cssH) * 0.022;
  c.save();
  c.shadowColor = 'rgba(255, 244, 251, 0.96)';
  c.shadowBlur = glowBlur;
  c.shadowOffsetX = 0;
  c.shadowOffsetY = 0;
  c.drawImage(design, 0, 0, cssW, cssH);
  c.drawImage(design, 0, 0, cssW, cssH);
  c.restore();
  c.drawImage(design, 0, 0, cssW, cssH);
}

let detailArtKey = null;

function drawDetailArt(tattoo) {
  detailArtKey = tattoo.key;
  const design = getTattooArt(tattoo.key);
  if (!design) return;
  paintDetailArt(design);
  // 墨稿可能仍在异步加载：加载完成后若详情仍停在同一个纹身，自动补画（避免停在空白透明画布）
  onTattooArtReady(tattoo.key, (canvas) => {
    if (detailArtKey !== tattoo.key || detailEl.hidden) return;
    paintDetailArt(canvas);
  });
}

/* ---------------- 第二层级左下：作品影像回忆相册（图片 / 视频自动左滑 + 手动翻页） ---------------- */
const IMAGE_SLIDE_MS = 4800;
const mediaState = {
  workId: null,
  items: [],
  slides: [],
  index: 0,
  animating: false,
  timer: 0,
  maxTimer: 0,
  muted: true,
  activeVideo: null,
  wheelAcc: 0,
  lastWheelTs: 0,
};

function clearMediaTimers() {
  clearTimeout(mediaState.timer);
  clearTimeout(mediaState.maxTimer);
  mediaState.timer = 0;
  mediaState.maxTimer = 0;
}

function pauseActiveVideo() {
  const v = mediaState.activeVideo;
  if (!v) return;
  try {
    v.pause();
    v.currentTime = 0;
  } catch {
    /* ignore */
  }
  mediaState.activeVideo = null;
}

function scheduleAuto(ms) {
  clearTimeout(mediaState.timer);
  const workId = mediaState.workId;
  mediaState.timer = setTimeout(() => {
    if (detailEl.hidden || mediaState.workId !== workId) return;
    if (mediaState.animating) return;
    goToMedia(mediaState.index + 1, 1);
  }, ms);
}

function updateMediaUI() {
  const n = mediaState.items.length;
  const idx = Math.max(0, Math.min(n - 1, mediaState.index));
  const item = mediaState.items[idx];
  if (!item) return;
  mediaDotsEl.querySelectorAll('.mediaCard__dot').forEach((dot, i) => {
    const on = i === idx;
    dot.classList.toggle('is-active', on);
    dot.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  mediaCard.classList.toggle('is-single', n <= 1);
}

function onMediaVideoEnded(e) {
  const v = e.currentTarget;
  if (mediaState.activeVideo !== v || detailEl.hidden) return;
  clearMediaTimers();
  // 留一点点收尾时间再向左滑到下一张
  clearTimeout(mediaState.timer);
  mediaState.timer = setTimeout(() => {
    if (mediaState.activeVideo === v && !detailEl.hidden && !mediaState.animating) {
      goToMedia(mediaState.index + 1, 1);
    }
  }, 320);
}

function onMediaVideoError(e) {
  const v = e.currentTarget;
  if (mediaState.activeVideo !== v || detailEl.hidden) return;
  clearMediaTimers();
  mediaState.timer = setTimeout(() => {
    if (mediaState.activeVideo === v && !detailEl.hidden && !mediaState.animating) {
      goToMedia(mediaState.index + 1, 1);
    }
  }, 1800);
}

function activateMediaSlide(index) {
  clearMediaTimers();
  const item = mediaState.items[index];
  const slide = mediaState.slides[index];
  if (!item || !slide) return;
  pauseActiveVideo();
  mediaState.muted = true;
  if (item.type === 'video') {
    const video = slide.querySelector('video');
    if (!video) return;
    if (!video.src) {
      video.src = item.src;
      video.poster = item.poster || '';
      video.load();
    }
    video.muted = true;
    mediaState.activeVideo = video;
    const startAt = Number.isFinite(item.startAt) && item.startAt > 0 ? item.startAt : 0;
    let playFailed = false;
    const armMaxTimer = () => {
      if (mediaState.activeVideo !== video || playFailed) return;
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration - startAt : 0;
      if (dur > 0) {
        clearTimeout(mediaState.maxTimer);
        mediaState.maxTimer = setTimeout(() => {
          if (mediaState.activeVideo === video && !detailEl.hidden && !mediaState.animating) {
            goToMedia(mediaState.index + 1, 1);
          }
        }, Math.max(7000, dur * 1000 + 3200));
      } else if (!playFailed) {
        scheduleAuto(6500);
      }
    };
    const beginPlay = () => {
      if (mediaState.activeVideo !== video) return;
      video.muted = true;
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          playFailed = true;
          if (mediaState.activeVideo === video) {
            clearTimeout(mediaState.maxTimer);
            mediaState.maxTimer = 0;
            scheduleAuto(6000);
          }
        });
      }
      if (video.readyState >= 1) armMaxTimer();
      else {
        video.addEventListener('loadedmetadata', armMaxTimer, { once: true });
        mediaState.timer = setTimeout(() => {
          if (mediaState.activeVideo === video && !playFailed && !detailEl.hidden) {
            if (video.readyState < 1) scheduleAuto(6000);
          }
        }, 8500);
      }
    };
    const seekAndPlay = () => {
      if (mediaState.activeVideo !== video) return;
      if (startAt > 0) {
        try {
          video.currentTime = startAt;
        } catch {
          /* ignore */
        }
        let started = false;
        const once = () => {
          if (started) return;
          started = true;
          beginPlay();
        };
        video.addEventListener('seeked', once, { once: true });
        mediaState.timer = setTimeout(once, 1300);
        if (Math.abs(video.currentTime - startAt) < 0.05) once();
      } else {
        beginPlay();
      }
    };
    if (video.readyState >= 1) {
      seekAndPlay();
    } else {
      video.addEventListener('loadedmetadata', seekAndPlay, { once: true });
      mediaState.timer = setTimeout(() => {
        if (mediaState.activeVideo === video && !playFailed && !detailEl.hidden && video.readyState < 1) {
          scheduleAuto(7000);
        }
      }, 8500);
    }
  } else {
    scheduleAuto(IMAGE_SLIDE_MS);
  }
  updateMediaUI();
}

function goToMedia(target, dir = 1) {
  const n = mediaState.items.length;
  if (n <= 1 || detailEl.hidden) return;
  if (mediaState.animating) return;
  const next = ((target % n) + n) % n;
  if (next === mediaState.index) return;
  mediaState.animating = true;
  clearMediaTimers();
  pauseActiveVideo();
  const oldSlide = mediaState.slides[mediaState.index];
  const newSlide = mediaState.slides[next];
  if (!oldSlide || !newSlide) {
    mediaState.animating = false;
    return;
  }
  oldSlide.classList.remove('is-active', 'is-leaving-left', 'is-leaving-right');
  oldSlide.classList.add(dir >= 0 ? 'is-leaving-left' : 'is-leaving-right');
  newSlide.classList.remove('is-active', 'is-leaving-left', 'is-leaving-right');
  // 从右侧或左侧外侧开始，下一帧滑入
  newSlide.style.transition = 'none';
  newSlide.style.visibility = 'visible';
  newSlide.style.opacity = '0';
  newSlide.style.transform = dir >= 0 ? 'translate3d(103%, 0, 0)' : 'translate3d(-103%, 0, 0)';
  void newSlide.offsetWidth;
  newSlide.style.transition = '';
  newSlide.style.visibility = '';
  newSlide.style.opacity = '';
  newSlide.style.transform = '';
  newSlide.classList.add('is-active');
  mediaState.index = next;
  updateMediaUI();
  activateMediaSlide(next);
  // 等滑出动画结束后隐藏旧 slide、解除翻页锁
  setTimeout(() => {
    oldSlide.classList.remove('is-leaving-left', 'is-leaving-right');
    mediaState.animating = false;
  }, 600);
}

function buildMediaShow(work) {
  clearMediaTimers();
  pauseActiveVideo();
  mediaState.animating = false;
  mediaState.index = 0;
  mediaState.wheelAcc = 0;
  mediaState.workId = work?.id || null;
  const items = Array.isArray(work?.media) ? work.media : [];
  mediaState.items = items;
  mediaState.slides = [];
  mediaSlidesEl.innerHTML = '';
  mediaDotsEl.innerHTML = '';
  if (!items.length) {
    mediaCard.classList.add('is-empty');
    mediaCard.classList.remove('is-single');
    return;
  }
  mediaCard.classList.remove('is-empty');
  const frag = document.createDocumentFragment();
  items.forEach((item, i) => {
    const slide = document.createElement('div');
    slide.className = `mediaSlide mediaSlide--${item.type === 'video' ? 'video' : 'image'}`;
    slide.dataset.index = String(i);
    if (item.type === 'video') {
      const video = document.createElement('video');
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.preload = 'none';
      video.poster = item.poster || '';
      video.dataset.src = item.src;
      video.addEventListener('ended', onMediaVideoEnded);
      video.addEventListener('error', onMediaVideoError);
      slide.appendChild(video);
    } else {
      const img = document.createElement('img');
      img.src = item.src;
      img.alt = item.caption || '';
      img.draggable = false;
      img.decoding = 'async';
      img.loading = i < 2 ? 'eager' : 'lazy';
      slide.appendChild(img);
    }
    frag.appendChild(slide);
    mediaState.slides.push(slide);

    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'mediaCard__dot';
    dot.setAttribute('role', 'tab');
    dot.setAttribute('aria-label', `Slide ${i + 1}: ${item.caption || 'media'}`);
    dot.dataset.mediaDot = String(i);
    mediaDotsEl.appendChild(dot);
  });
  mediaSlidesEl.appendChild(frag);
  mediaCard.classList.toggle('is-single', items.length <= 1);
}

function startMediaShow() {
  const first = mediaState.slides[0];
  if (!first) return;
  mediaState.index = 0;
  first.classList.add('is-active');
  updateMediaUI();
  activateMediaSlide(0);
}

function stopMediaShow() {
  clearMediaTimers();
  pauseActiveVideo();
  mediaState.animating = false;
  mediaState.wheelAcc = 0;
}

// 视口滚轮：鼠标停留在作品影像板块时，中键 / 滚轮上下滑动翻页
if (mediaCard) {
  mediaCard.addEventListener(
    'wheel',
    (e) => {
      if (detailEl.hidden || mediaCard.classList.contains('is-empty')) return;
      e.preventDefault();
      const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(d) < 1) return;
      const now = performance.now();
      if (mediaState.animating || now - mediaState.lastWheelTs < 560) return;
      mediaState.wheelAcc += d;
      if (Math.abs(mediaState.wheelAcc) >= 16) {
        const dir = mediaState.wheelAcc > 0 ? 1 : -1;
        mediaState.wheelAcc = 0;
        mediaState.lastWheelTs = now;
        goToMedia(mediaState.index + dir, dir);
      }
    },
    { passive: false }
  );
  mediaCard.addEventListener('click', (e) => {
    const dot = e.target.closest('[data-media-dot]');
    if (!dot) return;
    const i = Number(dot.dataset.mediaDot);
    if (Number.isFinite(i)) goToMedia(i, i >= mediaState.index ? 1 : -1);
  });
}
if (mediaViewport) {
  mediaViewport.addEventListener('keydown', (e) => {
    if (detailEl.hidden || mediaCard.classList.contains('is-empty')) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      goToMedia(mediaState.index - 1, -1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      goToMedia(mediaState.index + 1, 1);
    }
  });
  let swipeStart = null;
  mediaViewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || mediaCard.classList.contains('is-empty')) return;
    swipeStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  mediaViewport.addEventListener('pointerup', (e) => {
    if (!swipeStart || e.pointerId !== swipeStart.id) return;
    const dx = e.clientX - swipeStart.x;
    const dy = e.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) > 38 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      const dir = dx < 0 ? 1 : -1;
      goToMedia(mediaState.index + dir, dir);
    }
  });
  mediaViewport.addEventListener('pointercancel', () => {
    swipeStart = null;
  });
}

let detailOpenToken = 0;
let detailMediaStarted = false;
let detailRevealRunning = false;

function clearDetailRevealClasses() {
  detailEl.classList.remove('is-reveal-pending', 'is-reveal-forming', 'is-reveal-text');
}

function finishDetailRevealNow() {
  if (!detailRevealRunning) return;
  detailReveal?.cancel();
  detailRevealRunning = false;
  clearDetailRevealClasses();
  detailEl.classList.add('is-open');
  if (!detailEl.hidden && !detailMediaStarted) {
    detailMediaStarted = true;
    startMediaShow();
  }
  detailEl.querySelector('.workPanel__close')?.focus({ preventScroll: true });
}

function startDetailReveal(token) {
  if (!detailReveal || !detailStage) return false;
  const stageRect = detailStage.getBoundingClientRect();
  if (stageRect.width < 10 || stageRect.height < 10) return false;
  const specs = [
    { key: 'tattoo', el: detailEl.querySelector('.tattooCard'), target: 'tattoo' },
    { key: 'media', el: detailEl.querySelector('.mediaCard'), target: 'paper' },
    { key: 'work', el: detailEl.querySelector('.workPanel'), target: 'paper' },
  ];
  const modules = [];
  for (const s of specs) {
    if (!s.el) continue;
    const r = s.el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    modules.push({
      key: s.key,
      target: s.target,
      rect: {
        x: r.left - stageRect.left,
        y: r.top - stageRect.top,
        w: r.width,
        h: r.height,
      },
    });
  }
  if (!modules.length) return false;
  detailRevealRunning = true;
  const ok = detailReveal.start({
    width: stageRect.width,
    height: stageRect.height,
    modules,
    onForming: () => {
      if (token !== detailOpenToken) return;
      detailEl.classList.add('is-reveal-forming');
    },
    onText: () => {
      if (token !== detailOpenToken) return;
      detailEl.classList.add('is-reveal-text');
      if (!detailMediaStarted) {
        detailMediaStarted = true;
        startMediaShow();
      }
      detailEl.querySelector('.workPanel__close')?.focus({ preventScroll: true });
    },
    onDone: () => {
      if (token !== detailOpenToken) return;
      detailRevealRunning = false;
      clearDetailRevealClasses();
      if (!detailMediaStarted) {
        detailMediaStarted = true;
        startMediaShow();
      }
    },
  });
  if (!ok) {
    detailRevealRunning = false;
    clearDetailRevealClasses();
  }
  return ok;
}

function caseEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function appendCaseFigure(parent, item, extraClass = '') {
  if (!item || !item.src) return;
  const fig = document.createElement('figure');
  fig.className = `caseFigure${extraClass ? ` ${extraClass}` : ''}`;
  const img = document.createElement('img');
  img.src = item.src;
  img.alt = item.alt || '';
  if (item.w) img.width = item.w;
  if (item.h) img.height = item.h;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.draggable = false;
  fig.appendChild(img);
  if (item.caption) fig.appendChild(caseEl('figcaption', '', item.caption));
  parent.appendChild(fig);
}

function appendCaseMedia(parent, list) {
  if (!Array.isArray(list) || !list.length) return;
  const wrap = document.createElement('div');
  wrap.className = 'caseMedia';
  for (const item of list) appendCaseFigure(wrap, item);
  parent.appendChild(wrap);
}

function renderCaseStudy(container, cs) {
  container.textContent = '';
  if (cs.lead) container.appendChild(caseEl('p', 'caseLead', cs.lead));
  if (cs.hero) appendCaseFigure(container, cs.hero, 'caseHero');

  for (const sec of cs.sections || []) {
    const section = document.createElement('section');
    section.className = 'caseSection';

    const head = document.createElement('div');
    head.className = 'caseSection__head';
    if (sec.no) head.appendChild(caseEl('span', 'caseSection__no', sec.no));
    if (sec.eyebrow) head.appendChild(caseEl('span', 'caseSection__eyebrow', sec.eyebrow));
    section.appendChild(head);

    if (sec.title) section.appendChild(caseEl('h3', 'caseSection__title', sec.title));
    if (sec.deck) section.appendChild(caseEl('p', 'caseDeck', sec.deck));
    for (const para of sec.paragraphs || []) section.appendChild(caseEl('p', 'caseP', para));
    if (sec.quote) section.appendChild(caseEl('blockquote', 'caseQuote', sec.quote));
    appendCaseMedia(section, sec.media);

    if (Array.isArray(sec.steps) && sec.steps.length) {
      const ol = document.createElement('ol');
      ol.className = 'caseSteps';
      for (const st of sec.steps) {
        const li = document.createElement('li');
        li.className = 'caseStep';
        li.appendChild(caseEl('span', 'caseStep__no', st.no || ''));
        const body = document.createElement('div');
        body.appendChild(caseEl('strong', 'caseStep__title', st.title || ''));
        if (st.text) body.appendChild(caseEl('p', 'caseStep__text', st.text));
        li.appendChild(body);
        ol.appendChild(li);
      }
      section.appendChild(ol);
    }

    appendCaseMedia(section, sec.mediaAfter);

    if (Array.isArray(sec.bullets) && sec.bullets.length) {
      const ul = document.createElement('ul');
      ul.className = 'caseList';
      for (const text of sec.bullets) ul.appendChild(caseEl('li', '', text));
      section.appendChild(ul);
    }

    if (Array.isArray(sec.stats) && sec.stats.length) {
      const stats = document.createElement('div');
      stats.className = 'caseStats';
      for (const st of sec.stats) {
        const item = document.createElement('div');
        item.className = 'caseStat';
        item.appendChild(caseEl('span', 'caseStat__value', st.value));
        item.appendChild(caseEl('span', 'caseStat__label', st.label));
        stats.appendChild(item);
      }
      section.appendChild(stats);
    }

    if (Array.isArray(sec.tags) && sec.tags.length) {
      const tags = document.createElement('div');
      tags.className = 'caseTags';
      for (const tag of sec.tags) tags.appendChild(caseEl('span', 'caseTag', tag));
      section.appendChild(tags);
    }

    container.appendChild(section);
  }
}

function openTattooDetail(tattoo) {
  if (aboutEl && !aboutEl.hidden) closeAbout();
  clearTimeout(detailCloseTimer);
  detailReveal?.cancel();
  detailRevealRunning = false;
  clearDetailRevealClasses();
  const token = ++detailOpenToken;
  detailMediaStarted = false;
  const work = getWork(tattoo.workKey);
  // 左栏：纹身相关
  document.getElementById('detailTitle').textContent = tattoo.name;
  document.getElementById('detailLine').textContent = tattoo.line;
  document.getElementById('detailLocation').textContent = tattoo.location;
  document.getElementById('detailPattern').textContent = tattoo.pattern;
  // 右栏：对应作品
  document.getElementById('detailWorkCategory').textContent = work.category || '';
  document.getElementById('detailWorkTitle').textContent = work.title || '';
  const hasCaseStudy = !!work.caseStudy;
  detailEl.classList.toggle('is-case-study', hasCaseStudy);
  document.getElementById('detailWorkYear').textContent = work.year || '—';
  document.getElementById('detailWorkType').textContent = work.type || '—';
  document.getElementById('detailWorkRoles').textContent = work.roles || '—';
  const desc = document.getElementById('detailWorkDesc');
  if (hasCaseStudy) {
    renderCaseStudy(desc, work.caseStudy);
  } else {
    desc.textContent = '';
    for (const para of work.paragraphs || []) {
      const p = document.createElement('p');
      p.textContent = para;
      desc.appendChild(p);
    }
  }
  // 作品栏占位状态（第三件作品资料尚未提供时）
  detailEl.classList.toggle('is-pending', !!work.pending);
  drawDetailArt(tattoo);
  buildMediaShow(work);
  const workScroll = document.getElementById('detailWorkScroll');
  if (workScroll) workScroll.scrollTop = 0;
  const wantsReveal = !calmFromPrefs() && !!detailReveal && !!detailStage;
  if (wantsReveal) detailEl.classList.add('is-reveal-pending');
  detailEl.hidden = false;
  document.body.classList.add('is-detail');
  scene.setDetailOpen(true, tattoo.id);
  scene.setPointer(-1e5, -1e5, false);
  requestAnimationFrame(() => {
    if (token !== detailOpenToken) return;
    detailEl.classList.add('is-open');
    if (wantsReveal && startDetailReveal(token)) return;
    clearDetailRevealClasses();
    if (!detailMediaStarted) {
      detailMediaStarted = true;
      startMediaShow();
    }
    detailEl.querySelector('.workPanel__close')?.focus({ preventScroll: true });
  });
}

function closeTattooDetail() {
  if (detailEl.hidden) return;
  detailOpenToken++;
  detailReveal?.cancel();
  detailRevealRunning = false;
  clearDetailRevealClasses();
  stopMediaShow();
  detailMediaStarted = false;
  detailEl.classList.remove('is-open');
  document.body.classList.remove('is-detail');
  scene.setDetailOpen(false);
  clearTimeout(detailCloseTimer);
  detailCloseTimer = setTimeout(() => {
    if (!detailEl.classList.contains('is-open')) detailEl.hidden = true;
  }, 500);
}

detailEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeTattooDetail();
});

window.addEventListener('resize', () => {
  if (detailRevealRunning) finishDetailRevealNow();
});

clickHandler = () => {
  // 第五步：点击眼眶里的幽灵眼睛 → 进入 About Me
  if (scene.eyeUnderPointer()) {
    openAbout();
    return;
  }
  const tattoo = scene.getActiveTattoo() || scene.tattooUnderPointer();
  if (tattoo) openTattooDetail(tattoo);
};

/* ---------------- 主页顶部导航 / About Me 层 ---------------- */
let aboutCloseTimer = 0;

function openAbout() {
  if (!aboutEl || !aboutEl.hidden) return;
  clearTimeout(aboutCloseTimer);
  aboutEl.hidden = false;
  document.body.classList.add('is-about');
  navAbout?.setAttribute('aria-expanded', 'true');
  navAbout?.setAttribute('aria-current', 'page');
  navWork?.removeAttribute('aria-current');
  scene.setPointer(-1e5, -1e5, false);
  requestAnimationFrame(() => aboutEl.classList.add('is-open'));
  aboutEl.querySelector('.about__close')?.focus({ preventScroll: true });
}

function closeAbout() {
  if (!aboutEl || aboutEl.hidden) return;
  aboutEl.classList.remove('is-open');
  document.body.classList.remove('is-about');
  navAbout?.setAttribute('aria-expanded', 'false');
  navAbout?.removeAttribute('aria-current');
  navWork?.setAttribute('aria-current', 'page');
  clearTimeout(aboutCloseTimer);
  aboutCloseTimer = setTimeout(() => {
    if (!aboutEl.classList.contains('is-open')) aboutEl.hidden = true;
  }, 380);
}

navAbout?.addEventListener('click', () => {
  if (!aboutEl) return;
  if (aboutEl.hidden) openAbout();
  else closeAbout();
});

navWork?.addEventListener('click', () => {
  if (aboutEl && !aboutEl.hidden) closeAbout();
  // Work = 当前的骷髅作品主页面；已在主页面时只复位指针悬停态
  scene.setPointer(-1e5, -1e5, false);
});

aboutEl?.addEventListener('click', (e) => {
  if (e.target.closest('[data-about-close]')) closeAbout();
});

reduceQuery.addEventListener?.('change', () => {
  scene.setCalm(calmFromPrefs());
});

/* ---------------- 主循环 ---------------- */
let last = performance.now();
let fps = 60;
let frame = 0;
let renderErrorLogged = false;

function tick(now) {
  // 先排下一帧：即使某一帧偶发异常，动画循环也能继续并在下一帧自动清屏复位
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  fps = fps * 0.92 + (1 / dt) * 0.08;

  try {
    scene.update(dt);
    scene.draw(ctx);
  } catch (err) {
    if (!renderErrorLogged) {
      renderErrorLogged = true;
      console.error('render frame failed:', err);
    }
    return;
  }

  if (showDebug) {
    if (frame % 12 === 0 || debugEl.hidden) {
      if (debugEl.hidden) debugEl.hidden = false;
      const d = scene.getDebug();
      debugEl.textContent =
        `fps   ${fps.toFixed(0)}\n` +
        `unit  ${d.s.toFixed(1)} px\n` +
        `dots  ${d.drawn} / ${d.dots}\n` +
        `faces ${d.front} / ${d.faces}\n` +
        `spread ${d.spread.toFixed(0)}°\n` +
        `gate  ${d.gate}\n` +
        `face  ${d.active} (${d.part}) a=${d.alpha.toFixed(2)}`;
    }
    frame++;
  }
}
requestAnimationFrame(tick);

// 控制台调试 / 调参
window.__scene = scene;
window.__CONFIG = CONFIG;
window.__TATTOOS = TATTOOS;
window.__openTattooDetail = openTattooDetail;
window.__openAbout = openAbout;
window.__closeAbout = closeAbout;
window.__mediaState = mediaState;
