import './style.css';
import { CONFIG } from './config.js';
import { TattooScene } from './scene/scene.js';
import { makeSkinGrainPattern } from './scene/graphics.js';
import { TATTOOS } from './content/tattoos.js';
import { getTattooArt, preloadTattooArt } from './content/tattooArt.js';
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
const hintEl = document.getElementById('hint');
const hintCn = hintEl.querySelector('.hint__cn');
const hintEn = hintEl.querySelector('.hint__en');
const debugEl = document.getElementById('debug');
const tattooTag = document.getElementById('tattooTag');
const tattooTagNo = tattooTag.querySelector('.tattooTag__no');
const tattooTagName = tattooTag.querySelector('.tattooTag__name');
const tattooTagCta = tattooTag.querySelector('.tattooTag__cta');
const detailEl = document.getElementById('detail');
const detailArt = document.getElementById('detailArt');
const mediaCard = document.getElementById('detailMediaCard');
const mediaViewport = document.getElementById('detailMediaViewport');
const mediaSlidesEl = document.getElementById('detailMediaSlides');
const mediaCaptionEl = document.getElementById('detailMediaCaption');
const mediaIndexEl = document.getElementById('detailMediaIndex');
const mediaTotalEl = document.getElementById('detailMediaTotal');
const mediaDotsEl = document.getElementById('detailMediaDots');
const mediaSoundBtn = mediaCard?.querySelector('[data-media-sound]');

const params = new URLSearchParams(location.search);
const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const touchQuery = window.matchMedia('(hover: none)');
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
    if (on) hideHint();
    if (on && tattooId !== null && tattooId !== undefined) {
      const t = TATTOOS[tattooId];
      if (t) {
        tattooTagNo.textContent = `纹身 ${t.no}`;
        tattooTagName.textContent = t.name;
        tattooTagCta.textContent = touchQuery.matches ? '轻点查看作品 →' : '点击查看作品 →';
        tattooTag.classList.add('is-on');
        return;
      }
    }
    tattooTag.classList.remove('is-on');
  },
});
scene.setCalm(calmFromPrefs());
scene.grainPattern = makeSkinGrainPattern(ctx, CONFIG);
preloadTattooArt(); // 预加载三张纹身墨稿（PNG → 离屏 canvas）

/* ---------------- 尺寸 / DPR ---------------- */
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1); // 手机 DPR 3，封顶 2
  view.w = window.innerWidth;
  view.h = window.innerHeight;
  view.dpr = dpr;

  canvas.width = Math.round(view.w * dpr);
  canvas.height = Math.round(view.h * dpr);
  canvas.style.width = `${view.w}px`;
  canvas.style.height = `${view.h}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  scene.resize(view);

}
window.addEventListener('resize', resize);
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
  if (!detailEl.hidden) return;
  if (e.key === 'ArrowLeft') scene.rotateBy(-36, 0);
  else if (e.key === 'ArrowRight') scene.rotateBy(36, 0);
  else if (e.key === 'ArrowUp') scene.rotateBy(0, -24);
  else if (e.key === 'ArrowDown') scene.rotateBy(0, 24);
});

/* ---------------- 第二层级：纹身介绍卡 + 作品介绍栏（Task 第三步） ---------------- */
let detailCloseTimer = 0;

function drawDetailArt(tattoo) {
  const design = getTattooArt(tattoo.key);
  if (!design) return;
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
  // 肉色皮肤底
  const g = c.createLinearGradient(0, 0, cssW, cssH);
  // 与新的彩色分面皮肤呼应：暖粉 → 紫粉 → 蓝紫
  g.addColorStop(0, '#f1c6c2');
  g.addColorStop(0.52, '#cfa4d2');
  g.addColorStop(1, '#9b91d8');
  c.fillStyle = g;
  c.fillRect(0, 0, cssW, cssH);
  // 轻微的皮肤颗粒
  const grain = makeSkinGrainPattern(c, CONFIG);
  if (grain) {
    c.save();
    c.globalAlpha = 0.5;
    c.fillStyle = grain;
    c.fillRect(0, 0, cssW, cssH);
    c.restore();
  }
  // 墨稿
  c.drawImage(design, 0, 0, cssW, cssH);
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
  mediaIndexEl.textContent = String(idx + 1).padStart(2, '0');
  mediaTotalEl.textContent = String(n).padStart(2, '0');
  mediaCaptionEl.textContent = item.caption || '';
  mediaDotsEl.querySelectorAll('.mediaCard__dot').forEach((dot, i) => {
    const on = i === idx;
    dot.classList.toggle('is-active', on);
    dot.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const isVideo = item.type === 'video';
  mediaCard.classList.toggle('has-video', isVideo);
  if (mediaSoundBtn) {
    mediaSoundBtn.hidden = !isVideo;
    mediaSoundBtn.textContent = mediaState.muted ? '声音 · 关' : '声音 · 开';
    mediaSoundBtn.setAttribute('aria-pressed', mediaState.muted ? 'false' : 'true');
  }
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
  mediaCaptionEl.textContent = '';
  mediaIndexEl.textContent = '00';
  mediaTotalEl.textContent = String(items.length).padStart(2, '0');
  if (mediaSoundBtn) mediaSoundBtn.hidden = true;
  if (!items.length) {
    mediaCard.classList.add('is-empty');
    mediaCard.classList.remove('has-video');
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
    dot.setAttribute('aria-label', `第 ${i + 1} 张：${item.caption || '作品影像'}`);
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
    if (dot) {
      const i = Number(dot.dataset.mediaDot);
      if (Number.isFinite(i)) goToMedia(i, i >= mediaState.index ? 1 : -1);
      return;
    }
    const sound = e.target.closest('[data-media-sound]');
    if (sound) {
      if (!mediaState.activeVideo) return;
      mediaState.muted = !mediaState.muted;
      mediaState.activeVideo.muted = mediaState.muted;
      updateMediaUI();
      return;
    }
    if (e.target.closest('[data-media-prev]')) {
      goToMedia(mediaState.index - 1, -1);
      return;
    }
    if (e.target.closest('[data-media-next]')) {
      goToMedia(mediaState.index + 1, 1);
    }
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

function openTattooDetail(tattoo) {
  clearTimeout(detailCloseTimer);
  const work = getWork(tattoo.workKey);
  // 左栏：纹身相关
  document.getElementById('detailNo').textContent = tattoo.no;
  document.getElementById('detailEn').textContent = tattoo.en;
  document.getElementById('detailTitle').textContent = tattoo.name;
  document.getElementById('detailLine').textContent = tattoo.line;
  document.getElementById('detailLocation').textContent = tattoo.location;
  document.getElementById('detailPattern').textContent = tattoo.pattern;
  // 右栏：对应作品
  document.getElementById('detailWorkCategory').textContent = work.category || '';
  document.getElementById('detailWorkTitle').textContent = work.title || '';
  document.getElementById('detailWorkYear').textContent = work.year || '—';
  document.getElementById('detailWorkType').textContent = work.type || '—';
  document.getElementById('detailWorkRoles').textContent = work.roles || '—';
  const desc = document.getElementById('detailWorkDesc');
  desc.textContent = '';
  for (const para of work.paragraphs || []) {
    const p = document.createElement('p');
    p.textContent = para;
    desc.appendChild(p);
  }
  // 作品栏占位状态（第三件作品资料尚未提供时）
  detailEl.classList.toggle('is-pending', !!work.pending);
  drawDetailArt(tattoo);
  buildMediaShow(work);
  const workScroll = document.getElementById('detailWorkScroll');
  if (workScroll) workScroll.scrollTop = 0;
  detailEl.hidden = false;
  document.body.classList.add('is-detail');
  scene.setDetailOpen(true, tattoo.id);
  requestAnimationFrame(() => {
    detailEl.classList.add('is-open');
    startMediaShow();
  });
  scene.setPointer(-1e5, -1e5, false);
  detailEl.querySelector('.workPanel__close')?.focus({ preventScroll: true });
}

function closeTattooDetail() {
  if (detailEl.hidden) return;
  stopMediaShow();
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

clickHandler = () => {
  const tattoo = scene.getActiveTattoo() || scene.tattooUnderPointer();
  if (tattoo) openTattooDetail(tattoo);
};

/* ---------------- 操作提示 ---------------- */
let hintTimer = 0;
let hintShown = false;
let hintDismissed = false;

function setupHintText() {
  const isTouch = touchQuery.matches;
  hintCn.textContent = isTouch ? '把手指放在骨架上 · 单指拖动可转身' : '把光标放在骨架上 · 左右拖动可转身';
  hintEn.textContent = isTouch ? 'TOUCH THE BONES · DRAG TO TURN' : 'HOVER THE BONES · DRAG TO TURN';
}
setupHintText();
touchQuery.addEventListener?.('change', setupHintText);

function showHint() {
  if (hintDismissed || hintShown) return;
  hintShown = true;
  hintEl.classList.add('is-on');
  hintTimer = setTimeout(hideHint, 16000);
}

function hideHint() {
  if (hintDismissed) return;
  hintDismissed = true;
  hintEl.classList.remove('is-on');
  clearTimeout(hintTimer);
}

if (calmFromPrefs()) {
  setTimeout(showHint, 350);
} else {
  setTimeout(showHint, CONFIG.intro.hintDelay * 1000);
}

reduceQuery.addEventListener?.('change', () => {
  scene.setCalm(calmFromPrefs());
});

/* ---------------- 主循环 ---------------- */
let last = performance.now();
let fps = 60;
let frame = 0;

function tick(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  fps = fps * 0.92 + (1 / dt) * 0.08;

  scene.update(dt);
  scene.draw(ctx);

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

  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// 控制台调试 / 调参
window.__scene = scene;
window.__CONFIG = CONFIG;
window.__TATTOOS = TATTOOS;
window.__openTattooDetail = openTattooDetail;
window.__mediaState = mediaState;
