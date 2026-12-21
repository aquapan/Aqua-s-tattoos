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
  const workScroll = document.getElementById('detailWorkScroll');
  if (workScroll) workScroll.scrollTop = 0;
  detailEl.hidden = false;
  document.body.classList.add('is-detail');
  scene.setDetailOpen(true, tattoo.id);
  requestAnimationFrame(() => detailEl.classList.add('is-open'));
  scene.setPointer(-1e5, -1e5, false);
  detailEl.querySelector('.workPanel__close')?.focus({ preventScroll: true });
}

function closeTattooDetail() {
  if (detailEl.hidden) return;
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
