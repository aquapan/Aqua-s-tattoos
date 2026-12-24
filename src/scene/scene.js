/**
 * 舞台总调度：
 *   1. 相机：缓慢左右摆动 + 呼吸 + 漂浮；光标移动时身体微微偏向光标
 *   2. 画背景 / 浮尘 / 白色点阵骷髅（半透明分桶批量画）
 *   3. 光标命中：先判断离骨骼点够不够近，再在 3D 皮肤三角网格里挑最靠前的那个面
 *   4. 画肉粉色三角面（渐变 + 细颗粒 + 柔光 + 内缘高光），带出现/消失过渡
 *
 * 所有“什么颜色 / 多大 / 多快”都在 config.js。
 */

import { CONFIG } from '../config.js';
import {
  TAU,
  clamp,
  easeOutCubic,
  lerp,
  pointInTri,
  rgba,
  smoothstep,
} from '../core/math.js';
import { buildSkeleton } from '../skeleton/index.js';
import { buildSkinMesh } from '../skin/mesh.js';
import { facetLch, oklchToRgb } from '../core/color.js';
import { getArmPose, poseForePoint, poseForeVec } from '../core/armpose.js';
import { FINGER_BONES, HAND_ORIGIN } from '../skeleton/arms.js';
import { TATTOOS, buildTattooMap, buildTattooNeighbors } from '../content/tattoos.js';
import { getTattooArt } from '../content/tattooArt.js';
import { computeGardenEllipse } from './secretGarden.js';
import { computeEyeLayout, drawEyes, eyeAtPoint } from './eyes.js';
import {
  makeBackdrop,
  makeDust,
  makeSkinGrainPattern,
} from './graphics.js';


/** 手臂张开角度：宽屏 45°，窄竖屏自动收拢（避免宽 A-pose 在手机竖屏上缩得很小） */
/** 0..1 的确定性哈希（颜色分布用） */
function hash01(n) {
  const v = Math.sin(n) * 43758.5453123;
  return v - Math.floor(v);
}

/** 绕任意轴（过 J）旋转点：ToBeRevised 7 的手指姿势用（轴为手掌法线在模型空间的方向） */
function rotAxisPoint(x, y, z, fr) {
  const vx = x - fr.Jx;
  const vy = y - fr.Jy;
  const vz = z - fr.Jz;
  const dot = vx * fr.ax + vy * fr.ay + vz * fr.az;
  const cx = fr.ay * vz - fr.az * vy;
  const cy = fr.az * vx - fr.ax * vz;
  const cz = fr.ax * vy - fr.ay * vx;
  const k = 1 - fr.c;
  return [
    fr.Jx + vx * fr.c + cx * fr.s + fr.ax * dot * k,
    fr.Jy + vy * fr.c + cy * fr.s + fr.ay * dot * k,
    fr.Jz + vz * fr.c + cz * fr.s + fr.az * dot * k,
  ];
}

function rotAxisVec(nx, ny, nz, fr) {
  const dot = nx * fr.ax + ny * fr.ay + nz * fr.az;
  const cx = fr.ay * nz - fr.az * ny;
  const cy = fr.az * nx - fr.ax * nz;
  const cz = fr.ax * ny - fr.ay * nx;
  const k = 1 - fr.c;
  return [
    nx * fr.c + cx * fr.s + fr.ax * dot * k,
    ny * fr.c + cy * fr.s + fr.ay * dot * k,
    nz * fr.c + cz * fr.s + fr.az * dot * k,
  ];
}



function computeSpreadDeg(aspect, pose) {
  const t = smoothstep(pose.aspectLow, pose.aspectHigh, aspect);
  return pose.minSpreadDeg + (pose.spreadDeg - pose.minSpreadDeg) * t;
}

export class TattooScene {
  constructor(options = {}) {
    this.cfg = options.config || CONFIG;
    this.calm = false; // reduced-motion / ?static：停掉待机动画与开场波
    this.onSkinChange = options.onSkinChange || null; // (skinOn, tattooId|null)
    this.onEyeChange = options.onEyeChange || null; // (eyesVisible:boolean)

    // 状态（与几何无关的先初始化）
    this.time = 0;
    this.dt = 0.016;
    this.view = { w: 1, h: 1, dpr: 1 };
    this.s = 400;
    this.cx = 0;
    this.cy = 0;
    this.focal = 1;
    this.bobPx = 0;
    this.pointer = { x: -1e5, y: -1e5, inside: false };

    this.gesture = {
      active: false,
      mode: 'none',
      headTilt: 0,
      raiseL: 0,
      wristL: 0,
      raiseR: 0,
      wristR: 0,
      fingersL: [0, 0, 0, 0, 0],
      fingersR: [0, 0, 0, 0, 0],
    }; // ToBeRevised 7 小动画（招手 / 双手比耶 / 双手比🤘）
    this.waveSide = -1;
    this.armRigs = null;
    this.headPivot = [0, 0.605, 0];
    this.gxf = null;
    this.baseYaw = 0; // 用户拖动的转身角（绕 y 轴）
    this.basePitch = 0; // 用户拖动的俯仰角
    this.followYaw = 0;
    this.followPitch = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.breathe = 1;
    this.cosY = 1;
    this.sinY = 0;
    this.cosP = 1;
    this.sinP = 0;

    this.active = null; // { kind:'face'|'tattoo', id, faces:[...], age }
    this.activeAlpha = 0;
    this.activePop = 1;
    this.fading = []; // 正在淡出的旧组：[{ kind, id, faces, alpha }]
    this.hoverFaceId = -1;
    this.lastSkinOn = false;
    this.lastTattooId = null;

    // 第五步：眼眶幽灵眼睛（悬停淡入 / 眼睛区域不显示皮肤 / 点击进入 About Me）
    this.eyeLayout = [];
    this.eyeHover = false;
    this.eyeAlpha = 0;
    this.lastEyeHover = false;
    this.detailOpen = false; // 第二层级：背景从骷髅点阵切到纹身局部皮肤层
    this.detailMix = 0; // 0 = 骷髅点阵，1 = 该纹身 + 相邻一圈三角面（带过渡）
    this.detailTattooId = null; // 当前详情对应的纹身下标

    this.grainPattern = null;
    this.backdrop = null;
    this.dust = makeDust(this.cfg);

    const L = this.cfg.light.dir;
    const ll = Math.hypot(L[0], L[1], L[2]) || 1;
    this.L = [L[0] / ll, L[1] / ll, L[2] / ll];

    this.stats = { drawn: 0, front: 0, gate: false, minDotDist: 0 };

    // 几何：先按桌面姿态（45°）建一次；resize 时若视口需要别的姿态会重建
    this.buildGeometry(this.cfg.pose.spreadDeg);
  }

  /** 重建骨骼 + 皮肤网格（只在新姿态需要重算时调用） */
  buildGeometry(spreadDeg) {
    const cfg = this.cfg;
    this.spreadDeg = spreadDeg;
    this.poseCfg = { ...cfg, pose: { ...cfg.pose, spreadDeg, maxSpreadDeg: cfg.pose.spreadDeg } };

    this.skeleton = buildSkeleton(this.poseCfg);
    this.dots = this.skeleton.dots;
    this.mesh = buildSkinMesh(this.poseCfg);
    this.faces = this.mesh.faces;
    this.tattooMap = buildTattooMap(this.mesh);
    // 第二层级皮肤层：每个纹身的三角面 + 共边相邻一圈三角面
    this.tattooNeighborhoods = buildTattooNeighbors(this.mesh, this.tattooMap);

    const N = this.mesh.vertexCount;
    const F = this.faces.length;
    this.wx = new Float32Array(N);
    this.wy = new Float32Array(N);
    this.wz = new Float32Array(N);
    this.scrX = new Float32Array(N);
    this.scrY = new Float32Array(N);
    this.faceFront = new Uint8Array(F);
    this.faceZ = new Float32Array(F);
    this.faceShade = new Float32Array(F);
    // 每个面固定的色相 / 彩度（ToBeRevised 5）：颜色跟着面走，不随光影变化
    this.faceHueMix = new Float32Array(F);
    this.faceChromaMul = new Float32Array(F);
    // 分面色缓存：相机的轻微摆动 / 呼吸会让 tone 每帧变化很小，按 1/160 量化后缓存 OKLCH→sRGB 结果
    this.faceColorTone = new Uint8Array(F).fill(255);
    this.faceColorCache = new Float32Array(F * 9);
    const skinCfg = cfg.skin;
    for (let i = 0; i < F; i++) {
      const f = this.faces[i];
      const h1 = hash01((i + 1) * 12.9898 + 4.1414);
      const h2 = hash01((i + 1) * 78.233 + 1.37);
      const wave = 0.5 + 0.5 * Math.sin(f.cx * 4.4 + f.cy * 3.1 - f.cz * 2.6);
      // 朝左（nx<0）偏暖粉、朝右偏蓝紫 —— 与左上主光冷暖呼应
      const coolWarm = clamp(0.5 - 0.42 * f.nx + 0.12 * f.ny, 0, 1);
      this.faceHueMix[i] = clamp(
        0.5 +
          (wave - 0.5) * skinCfg.hueSpatial +
          (coolWarm - 0.5) * skinCfg.hueNormal +
          (h1 - 0.5) * skinCfg.hueRandom,
        0,
        1,
      );
      this.faceChromaMul[i] = 1 + (h2 - 0.5) * 2 * skinCfg.chromaJitter;
    }

    // ---------- ToBeRevised 7：小动画的骨架绑定（运行时旋转，不改静态几何） ----------
    const gCfg = cfg.gesture || {};
    this.waveSide = gCfg.waveArm === 'armL' ? 1 : -1;
    const nDots = this.dots.length;
    this.dotHeadFlag = new Uint8Array(nDots);
    this.dotArmSide = new Int8Array(nDots); // +1 armL / -1 armR（小臂骨 + 手部点）
    this.dotHandFlag = new Uint8Array(nDots); // 手部点
    this.dotFinger = new Int8Array(nDots); // 1 拇指 … 5 小指
    // phalanx 编号顺序：拇指 1-2，食指 3-5，中指 6-8，无名指 9-11，小指 12-14
    const PHALANX_DIGIT = [0, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];
    for (let i = 0; i < nDots; i++) {
      const d = this.dots[i];
      if (d.part === 'skull' || d.part === 'teeth') {
        this.dotHeadFlag[i] = 1;
        continue;
      }
      if (d.part === 'handL' || d.part === 'handR') {
        this.dotArmSide[i] = d.part === 'handL' ? 1 : -1;
        this.dotHandFlag[i] = 1;
        const m = /^phalanx[LR](\d+)$/.exec(d.tag);
        if (m) this.dotFinger[i] = PHALANX_DIGIT[+m[1]] || 0;
      } else if (d.part === 'armL' || d.part === 'armR') {
        if (d.tag === 'ulna' || d.tag === 'radius') {
          this.dotArmSide[i] = d.part === 'armL' ? 1 : -1;
        }
      }
    }
    // 两侧手臂的肘 / 腕支点 + 五根手指的掌指关节与手掌法线轴（都在“静态姿势”模型空间）
    const armRigs = {};
    for (const side of [-1, 1]) {
      const ap = getArmPose(this.poseCfg.pose, side, spreadDeg);
      const wrist = poseForePoint([side * HAND_ORIGIN.WX, -0.765, HAND_ORIGIN.WZ], ap);
      const fingers = [null];
      for (const bone of FINGER_BONES) {
        const s0 = bone.segs[0].from;
        const local = [side * (HAND_ORIGIN.WX + s0[0]), s0[1], HAND_ORIGIN.WZ + s0[2]];
        const J = poseForePoint(local, ap);
        const ax = poseForeVec([0, 0, 1], ap);
        const al = Math.hypot(ax[0], ax[1], ax[2]) || 1;
        fingers.push({
          Jx: J[0],
          Jy: J[1],
          Jz: J[2],
          ax: ax[0] / al,
          ay: ax[1] / al,
          az: ax[2] / al,
        });
      }
      armRigs[side] = {
        elbow: [ap.elbow[0], ap.elbow[1], ap.elbow[2]],
        wrist,
        fingers,
      };
    }
    this.armRigs = armRigs;


    this.buckets = Array.from({ length: cfg.dots.alphaBuckets }, () => []);
    this.dotScrX = new Float32Array(this.dots.length);
    this.dotScrY = new Float32Array(this.dots.length);
    this.dotDrawn = 0;

    // 用点阵包围盒自动算竖直中心与拟合尺寸
    const b = this.skeleton.bounds;
    this.bounds = b;
    this.figW = Math.max(0.001, b.maxX - b.minX);
    this.figH = Math.max(0.001, b.maxY - b.minY);
    this.pivotX = (b.minX + b.maxX) / 2;
    this.pivotY = (b.minY + b.maxY) / 2;

    const wasSkin = this.lastSkinOn;
    this.active = null;
    this.activeAlpha = 0;
    this.activePop = 1;
    this.fading = [];
    this.hoverFaceId = -1;
    this.lastSkinOn = false;
    this.lastTattooId = null;

    // 第五步：眼眶幽灵眼睛（悬停淡入 / 眼睛区域不显示皮肤 / 点击进入 About Me）
    this.eyeLayout = [];
    this.eyeHover = false;
    this.eyeAlpha = 0;
    this.lastEyeHover = false;
    this.stats = { drawn: 0, front: 0, gate: false, minDotDist: 0 };
    if (wasSkin && this.onSkinChange) this.onSkinChange(false, null);
  }

  setCalm(flag) {
    this.calm = flag;
    this.followYaw = 0;
    this.followPitch = 0;
  }

  setPointer(x, y, inside) {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.inside = inside;
  }

  /** Task 第三步 / ToBeRevised 第三步 1.2：打开详情时骷髅保持原样，在其身上显示该纹身 + 相邻两圈三角面 */
  setDetailOpen(open, tattooId = null) {
    if (open) {
      this.pointer.inside = false;
      this.active = null;
      this.activeAlpha = 0;
      this.activePop = 1;
      this.fading.length = 0;
      this.hoverFaceId = -1;
      this.detailTattooId = tattooId === undefined ? null : tattooId;
      if (this.lastSkinOn || this.lastTattooId !== null) {
        this.lastSkinOn = false;
        this.lastTattooId = null;
        if (this.onSkinChange) this.onSkinChange(false, null);
      }
    }
    this.detailOpen = !!open;
  }

  /** 拖动转身：dx/dy 为屏幕像素位移（水平 → 绕 y 轴转，垂直 → 轻微俯仰） */
  rotateBy(dx, dy) {
    this.baseYaw += dx * 0.008;
    this.basePitch = clamp(this.basePitch + dy * 0.0035, -0.34, 0.34);
  }

  resize(view) {
    this.view = view;
    const cfg = this.cfg;
    const cam = cfg.camera;

    // 视口比例决定手臂张开角度（桌面 / 横屏 45°；窄竖屏收拢）
    const aspect = view.w / Math.max(1, view.h);
    const spread = computeSpreadDeg(aspect, cfg.pose);
    if (Math.abs(spread - this.spreadDeg) > 0.5) {
      this.buildGeometry(spread);
    }

    const short = view.h < cam.shortCutoff;
    const hFill = short ? cam.shortHeightFill : cam.heightFill;
    const cyFrac = short ? cam.shortCenterY : cam.centerY;
    const s = Math.min((view.h * hFill) / this.figH, (view.w * cam.widthFill) / this.figW);
    this.s = s;
    this.cx = view.w * 0.5 - this.pivotX * s;
    // 桌面 / 横屏：骷髅略向下平移一点，给顶部 About Me / Aqua / Work 导航留出呼吸间距；
    // 竖屏顶部空间本来就充足，不再下移（同时让隐形椭圆顶保持在上边缘之上，导航留在暗区里）
    const navDrop = aspect >= 0.9 ? view.h * 0.02 : 0;
    this.cy = view.h * cyFrac + navDrop;
    this.focal = s * cam.camDist;
    this.gateRadius = cfg.skin.activationRadius * s;
    // 第一层级 · 秘密花园：隐形椭圆完整包住全状态骷髅，花只画在椭圆外
    this.gardenEllipse = computeGardenEllipse(view.w, view.h, s, this.cx, this.cy, spread);
    try {
      this.backdrop = makeBackdrop(view.w, view.h, view.dpr, cfg, this.gardenEllipse);
    } catch (err) {
      // 背景生成失败时退回纯色背景，保证骷髅与交互仍能工作
      console.error('backdrop build failed:', err);
      this.backdrop = null;
    }
  }

  /** 每帧第一步：推进时间与相机（不做绘制） */
  update(dt) {
    this.dt = dt;

    // 第二层级叠加皮肤岛的淡入 / 淡出（第一层级骷髅本身照常更新）
    const mixTarget = this.detailOpen ? 1 : 0;
    const mixStep = dt / 0.34;
    if (this.detailMix < mixTarget) this.detailMix = Math.min(mixTarget, this.detailMix + mixStep);
    else if (this.detailMix > mixTarget) this.detailMix = Math.max(mixTarget, this.detailMix - mixStep);

    this.time += dt;

    const m = this.cfg.motion;
    const t = this.time;
    const calm = this.calm;

    const yawIdle = calm ? 0 : Math.sin(t * m.idleYawSpeed) * m.idleYawAmp;
    const pitchIdle = calm ? 0 : Math.sin(t * m.idlePitchSpeed) * m.idlePitchAmp;

    let targetYaw = 0;
    let targetPitch = 0;
    if (!calm && this.pointer.inside) {
      const nx = clamp((this.pointer.x - this.cx) / (this.view.w * 0.5), -1, 1);
      const ny = clamp((this.pointer.y - this.cy) / (this.view.h * 0.5), -1, 1);
      targetYaw = nx * m.followYaw;
      targetPitch = ny * m.followPitch;
    }
    const k = 1 - Math.exp(-m.followSmooth * dt);
    this.followYaw += (targetYaw - this.followYaw) * k;
    this.followPitch += (targetPitch - this.followPitch) * k;

    this.yaw = this.baseYaw + yawIdle + this.followYaw;
    this.pitch = clamp(this.basePitch + pitchIdle + this.followPitch, -0.45, 0.45);
    this.cosY = Math.cos(this.yaw);
    this.sinY = Math.sin(this.yaw);
    this.cosP = Math.cos(this.pitch);
    this.sinP = Math.sin(this.pitch);

    this.breathe = calm ? 1 : 1 + Math.sin(t * m.breatheSpeed) * m.breatheAmp;
    this.bobPx = calm ? 0 : Math.sin(t * m.bobSpeed) * m.bobAmp * this.s;
    this.updateGesture();
  }

  /**
   * ToBeRevised 7：每 10 秒一次的小动画 —— 抬起一只前臂招手 + 手腕轻甩 + 头歪向招手侧。
   * 只算出这一帧的三个旋转角（弧度）；真正作用在点阵 / 皮肤顶点 / 面法线在 projectMesh 与 drawDots 里。
   * ?static / reduced-motion（calm）下直接归零，不播放。
   */
  updateGesture() {
    const g = this.cfg.gesture;
    const st = this.gesture;
    st.active = false;
    st.mode = 'none';
    st.headTilt = 0;
    st.raiseL = 0;
    st.wristL = 0;
    st.raiseR = 0;
    st.wristR = 0;
    for (let i = 0; i < 5; i++) {
      st.fingersL[i] = 0;
      st.fingersR[i] = 0;
    }
    if (!g || !g.enabled || this.calm) return;
    const t = this.time - g.firstDelay;
    if (t < 0) return;
    const u = t % g.period;
    if (u >= g.duration) return;
    const p = u / g.duration;
    const lift = smoothstep(0, 0.2, p) * (1 - smoothstep(0.82, 1, p));
    const side = this.waveSide;
    const DEG = Math.PI / 180;
    const canArm = this.spreadDeg >= (g.minWaveSpreadDeg === undefined ? 22 : g.minWaveSpreadDeg);
    st.active = true;
    if (!canArm) {
      // 窄竖屏（手臂几乎贴在身体两侧）：挥手 / 比手势会出画，改成左右歪头
      const hold = clamp((p - 0.2) / 0.62, 0, 1);
      st.mode = 'tilt';
      st.headTilt = Math.sin(hold * Math.PI * 2) * (g.headTiltDeg + 1.5) * lift * DEG;
      return;
    }
    const seq = g.sequence && g.sequence.length ? g.sequence : ['wave'];
    const cycle = Math.floor(t / g.period);
    const mode = seq[cycle % seq.length];
    if (mode === 'peace' || mode === 'rock') {
      // 双手比耶 / 比🤘：双臂对称抬起 + 双手手指姿势 + 轻微上下晃 / 手腕摆动 / 歪头
      st.mode = mode;
      const phase = (p - 0.15) * g.duration * Math.PI * 2 * 1.5;
      const gate = smoothstep(0.06, 0.26, p) * (1 - smoothstep(0.78, 0.95, p));
      const bob = Math.sin(phase) * (g.doubleBobDeg === undefined ? 3 : g.doubleBobDeg) * gate * DEG;
      const wig = Math.sin(phase + 1.2) * (g.doubleWristDeg === undefined ? 4 : g.doubleWristDeg) * gate * DEG;
      const r = ((g.doubleRaiseDeg === undefined ? 112 : g.doubleRaiseDeg) * lift * DEG);
      st.raiseL = r + bob;
      st.raiseR = -(r + bob);
      st.wristL = wig;
      st.wristR = -wig;
      const hold = clamp((p - 0.2) / 0.62, 0, 1);
      st.headTilt =
        Math.sin(hold * Math.PI * 2 + (mode === 'rock' ? Math.PI : 0)) *
        (g.doubleHeadTiltDeg === undefined ? 4.5 : g.doubleHeadTiltDeg) *
        lift *
        DEG;
      const angles = g.fingerPoses && g.fingerPoses[mode];
      if (angles) {
        const env = smoothstep(0.04, 0.2, p) * (1 - smoothstep(0.8, 0.96, p));
        for (let d = 0; d < 5; d++) {
          st.fingersL[d] = angles[d] * env;
          st.fingersR[d] = angles[d] * env;
        }
      }
      return;
    }
    // 单臂招手 + 歪头
    st.mode = 'wave';
    const phase = (p - 0.18) * g.duration * Math.PI * 2 * g.waveHz;
    const oscGate = smoothstep(0.08, 0.3, p) * (1 - smoothstep(0.8, 0.96, p));
    const osc = Math.sin(phase) * oscGate;
    const wristOsc = Math.sin(phase - 0.9) * oscGate;
    const raise = side * (g.raiseDeg * lift + g.waveDeg * osc) * DEG;
    const wrist = side * g.wristDeg * wristOsc * DEG;
    if (side > 0) {
      st.raiseL = raise;
      st.wristL = wrist;
    } else {
      st.raiseR = raise;
      st.wristR = wrist;
    }
    st.headTilt = -side * g.headTiltDeg * lift * DEG;
  }

  /** 把 updateGesture 算出的角度变成每帧可复用的旋转参数（projectMesh 开头调用一次） */
  buildGestureTransforms() {
    const g = this.gesture;
    if (!g.active || !this.armRigs) {
      this.gxf = null;
      return;
    }
    const DEG = Math.PI / 180;
    const gxf = {
      cH: Math.cos(g.headTilt),
      sH: Math.sin(g.headTilt),
      sides: {},
    };
    for (const side of [1, -1]) {
      const rig = this.armRigs[side];
      const raise = side > 0 ? g.raiseL : g.raiseR;
      const wrist = side > 0 ? g.wristL : g.wristR;
      const fdeg = side > 0 ? g.fingersL : g.fingersR;
      const cG = Math.cos(raise);
      const sG = Math.sin(raise);
      const cWr = Math.cos(wrist);
      const sWr = Math.sin(wrist);
      const cHand = Math.cos(raise + wrist);
      const sHand = Math.sin(raise + wrist);
      const elbowX = rig.elbow[0];
      const elbowY = rig.elbow[1];
      const wdx = rig.wrist[0] - elbowX;
      const wdy = rig.wrist[1] - elbowY;
      const wristRX = elbowX + wdx * cG - wdy * sG;
      const wristRY = elbowY + wdx * sG + wdy * cG;
      let moving = Math.abs(raise) > 1e-5 || Math.abs(wrist) > 1e-5;
      const fingers = [null, null, null, null, null, null];
      for (let d = 1; d <= 5; d++) {
        const deg = fdeg[d - 1] || 0;
        if (Math.abs(deg) < 1e-4) continue;
        // 角度约定：正值 = 指尖朝拇指侧（+u）旋转；世界旋转方向按 side 镜像
        const ang = side * deg * DEG;
        const fr = rig.fingers[d];
        fingers[d] = {
          c: Math.cos(ang),
          s: Math.sin(ang),
          Jx: fr.Jx,
          Jy: fr.Jy,
          Jz: fr.Jz,
          ax: fr.ax,
          ay: fr.ay,
          az: fr.az,
        };
        moving = true;
      }
      gxf.sides[side] = {
        raise,
        wrist,
        cG,
        sG,
        cHand,
        sHand,
        cWr,
        sWr,
        elbowX,
        elbowY,
        wristRX,
        wristRY,
        fingers,
        moving,
      };
    }
    this.gxf = gxf;
  }

  /** 把 3D 顶点 / 面法线转到相机空间并投影到屏幕 */
  projectMesh() {
    this.buildGestureTransforms();
    const { vertices } = this.mesh;
    const N = this.mesh.vertexCount;
    const F = this.faces.length;
    const { cosY, sinY, cosP, sinP, focal, cx, cy, bobPx, cfg } = this;
    const camDist = cfg.camera.camDist;
    const pivotY = this.pivotY;
    const L = this.L;
    const gxf = this.gxf;
    const gOn = !!gxf;
    const cH = gOn ? gxf.cH : 1;
    const sH = gOn ? gxf.sH : 0;
    const headY = this.headPivot[1];
    const vPart = this.mesh.vertexPart;
    const armW = this.mesh.armForearmWeight;
    const vFinger = this.mesh.vertexFinger;
    const fFinger = this.mesh.faceFinger;

    for (let i = 0; i < N; i++) {
      let x = vertices[i * 3];
      let yv = vertices[i * 3 + 1];
      let z = vertices[i * 3 + 2];
      if (gOn) {
        const vp = vPart ? vPart[i] : 0;
        if (vp === 1) {
          // 头：绕颈根歪头
          const dx = x;
          const dy = yv - headY;
          x = dx * cH - dy * sH;
          yv = headY + dx * sH + dy * cH;
        } else if (vp === 6 || vp === 7) {
          // 手：先做手指姿势旋转，再随前臂绕肘、绕腕
          const side = vp === 6 ? 1 : -1;
          const sd = gxf.sides[side];
          if (sd && sd.moving) {
            const fdig = vFinger ? vFinger[i] : 0;
            if (fdig && sd.fingers[fdig]) {
              const pt = rotAxisPoint(x, yv, z, sd.fingers[fdig]);
              x = pt[0];
              yv = pt[1];
              z = pt[2];
            }
            let dx = x - sd.elbowX;
            let dy = yv - sd.elbowY;
            const xe = sd.elbowX + dx * sd.cG - dy * sd.sG;
            const ye = sd.elbowY + dx * sd.sG + dy * sd.cG;
            dx = xe - sd.wristRX;
            dy = ye - sd.wristRY;
            x = sd.wristRX + dx * sd.cWr - dy * sd.sWr;
            yv = sd.wristRY + dx * sd.sWr + dy * sd.cWr;
          }
        } else if (vp === 4 || vp === 5) {
          // 手臂皮肤：肘部过渡带按权重混合（上臂不动，小臂随肘抬起）
          const side = vp === 4 ? 1 : -1;
          const sd = gxf.sides[side];
          if (sd && sd.moving) {
            const w = armW ? armW[i] : 0;
            if (w > 0.0001) {
              let cw = sd.cG;
              let sw = sd.sG;
              if (w < 0.9999) {
                const ang = sd.raise * w;
                cw = Math.cos(ang);
                sw = Math.sin(ang);
              }
              const dx = x - sd.elbowX;
              const dy = yv - sd.elbowY;
              x = sd.elbowX + dx * cw - dy * sw;
              yv = sd.elbowY + dx * sw + dy * cw;
            }
          }
        }
      }
      const y = (yv - pivotY) * this.breathe;
      const x1 = x * cosY + z * sinY;
      const z1 = -x * sinY + z * cosY;
      const y2 = y * cosP - z1 * sinP;
      const z2 = y * sinP + z1 * cosP;
      const k = focal / (camDist - z2);
      this.wx[i] = x1;
      this.wy[i] = y2;
      this.wz[i] = z2;
      this.scrX[i] = cx + x1 * k;
      this.scrY[i] = cy + bobPx - y2 * k;
    }

    let frontCount = 0;
    for (let i = 0; i < F; i++) {
      const f = this.faces[i];
      // 法线先按小动画旋转（头 / 手 / 手臂），再转到相机空间
      let fnx = f.nx;
      let fny = f.ny;
      let fnz = f.nz;
      if (gOn) {
        if (f.part === 'head') {
          const tx = fnx;
          fnx = tx * cH - fny * sH;
          fny = tx * sH + fny * cH;
        } else if (f.part === 'handL' || f.part === 'handR') {
          const side = f.part === 'handL' ? 1 : -1;
          const sd = gxf.sides[side];
          if (sd && sd.moving) {
            const fdig = fFinger ? fFinger[i] : 0;
            if (fdig && sd.fingers[fdig]) {
              const nv = rotAxisVec(fnx, fny, fnz, sd.fingers[fdig]);
              fnx = nv[0];
              fny = nv[1];
              fnz = nv[2];
            }
            const tx = fnx;
            fnx = tx * sd.cHand - fny * sd.sHand;
            fny = tx * sd.sHand + fny * sd.cHand;
          }
        } else if (f.part === 'armL' || f.part === 'armR') {
          const side = f.part === 'armL' ? 1 : -1;
          const sd = gxf.sides[side];
          if (sd && sd.moving) {
            const w = armW ? (armW[f.a] + armW[f.b] + armW[f.c]) / 3 : 0;
            if (w > 0.0001) {
              let cw = sd.cG;
              let sw = sd.sG;
              if (w < 0.9999) {
                const ang = sd.raise * w;
                cw = Math.cos(ang);
                sw = Math.sin(ang);
              }
              const tx = fnx;
              fnx = tx * cw - fny * sw;
              fny = tx * sw + fny * cw;
            }
          }
        }
      }
      const nx1 = fnx * cosY + fnz * sinY;
      const nz1 = -fnx * sinY + fnz * cosY;
      const ny2 = fny * cosP - nz1 * sinP;
      const nz2 = fny * sinP + nz1 * cosP;
      // 面重心（相机空间）
      const mx = (this.wx[f.a] + this.wx[f.b] + this.wx[f.c]) / 3;
      const my = (this.wy[f.a] + this.wy[f.b] + this.wy[f.c]) / 3;
      const mz = (this.wz[f.a] + this.wz[f.b] + this.wz[f.c]) / 3;
      const vx = -mx;
      const vy = -my;
      const vz = camDist - mz;
      const vl = Math.hypot(vx, vy, vz) || 1;
      const facing = (nx1 * vx + ny2 * vy + nz2 * vz) / vl;
      const front = facing > 0.004;
      this.faceFront[i] = front ? 1 : 0;
      this.faceZ[i] = mz;
      // 面朝向的受光色调（0=最暗 → 1=最亮）：
      //   主光 lambert + 朝前程度 + 顶面朝上 + 环境底光 + 每面固定小扰动
      const lambert = clamp(nx1 * L[0] + ny2 * L[1] + nz2 * L[2], 0, 1);
      // 把主光对比拉开一点：迎光面更亮、背光/侧面更暗
      const lambertC = clamp((lambert - 0.5) * 1.3 + 0.5, 0, 1);
      const frontness = clamp(nz2, 0, 1);
      const up = ny2 * 0.5 + 0.5;
      const hash = Math.sin((i + 1) * 12.9898) * 43758.5453;
      const jitter = ((hash - Math.floor(hash)) - 0.5) * 2 * cfg.skin.facetJitter;
      this.faceShade[i] = clamp(
        0.05 + 0.76 * lambertC + 0.12 * frontness + 0.07 * up + jitter,
        0,
        1,
      );
      if (front) frontCount++;
    }
    this.stats.front = frontCount;
  }

  /** 白色点阵骷髅：投影 + 朝向剔除 + 光照 → 分桶批量画圆点 */
  drawDots(ctx) {
    const cfg = this.cfg;
    const dc = cfg.dots;
    const dots = this.dots;
    const B = dc.alphaBuckets;
    const buckets = this.buckets;
    for (let b = 0; b < B; b++) buckets[b].length = 0;

    const { cosY, sinY, cosP, sinP, focal, cx, cy, bobPx, time } = this;
    const camDist = cfg.camera.camDist;
    const pivotY = this.pivotY;
    const L = this.L;
    // ToBeRevised 7：小动画对点阵的运行时变换（头 / 手臂 / 手指，全部读取 projectMesh 预算好的 gxf）
    const gxf = this.gxf;
    const gOn = !!gxf;
    const cH = gOn ? gxf.cH : 1;
    const sH = gOn ? gxf.sH : 0;
    const headY = this.headPivot[1];
    const dotHead = this.dotHeadFlag;
    const dotArmSide = this.dotArmSide;
    const dotHand = this.dotHandFlag;
    const dotFinger = this.dotFinger;

    const [br, bg, bb] = cfg.colors.bone;
    const [aMin, aMax] = dc.alphaByShade;
    const [rMin, rMax] = dc.radiusByShade;
    const [e0, e1] = dc.edgeFade;
    const cull = dc.faceCull;
    const intro = cfg.intro;
    const calm = this.calm;
    const baseRadius = dc.radius;

    // 点阵流场（ToBeRevised 第 2 条）：三组不同方向 / 速度的行波叠出缓慢流动的位移场，
    // 再叠一层斜向扫过的流光让点的大小和亮度轻轻起伏。
    const flow = cfg.flow;
    const flowOn = !calm && flow && flow.amp > 0;
    const ft = time * (flow ? flow.speed : 1);
    const kWave = 7.4 / (flow && flow.wavelength ? flow.wavelength : 1);
    const wPrim = flow ? flow.primary : 0;
    const wSec = flow ? flow.secondary : 0;
    const wRip = flow ? flow.ripple : 0;
    const flowAmp = flow ? flow.amp : 0;
    const shimmer = flow ? flow.shimmer : 0;

    let drawn = 0;
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];

      // 开场：按 delay 从上往下浮现
      let appear = 1;
      if (!calm) {
        const p = (time - d.delay) / intro.fade;
        if (p <= 0) continue;
        appear = p >= 1 ? 1 : smoothstep(0, 1, p);
      }

      // 小动画：先把点 / 法线绕肘、腕、手指或颈根转一下
      let px = d.x;
      let py = d.y;
      let pz = d.z;
      let pnx = d.nx;
      let pny = d.ny;
      let pnz = d.nz;
      if (gOn) {
        if (dotHead[i]) {
          const dx = px;
          const dy = py - headY;
          px = dx * cH - dy * sH;
          py = headY + dx * sH + dy * cH;
          const tx = pnx;
          pnx = tx * cH - pny * sH;
          pny = tx * sH + pny * cH;
        } else {
          const side = dotArmSide[i];
          if (side) {
            const sd = gxf.sides[side];
            if (sd && sd.moving) {
              if (dotHand[i]) {
                const fdig = dotFinger[i];
                if (fdig && sd.fingers[fdig]) {
                  const pt = rotAxisPoint(px, py, pz, sd.fingers[fdig]);
                  px = pt[0];
                  py = pt[1];
                  pz = pt[2];
                  const nv = rotAxisVec(pnx, pny, pnz, sd.fingers[fdig]);
                  pnx = nv[0];
                  pny = nv[1];
                  pnz = nv[2];
                }
                let dx = px - sd.elbowX;
                let dy = py - sd.elbowY;
                const xe = sd.elbowX + dx * sd.cG - dy * sd.sG;
                const ye = sd.elbowY + dx * sd.sG + dy * sd.cG;
                dx = xe - sd.wristRX;
                dy = ye - sd.wristRY;
                px = sd.wristRX + dx * sd.cWr - dy * sd.sWr;
                py = sd.wristRY + dx * sd.sWr + dy * sd.cWr;
                const tx = pnx;
                pnx = tx * sd.cHand - pny * sd.sHand;
                pny = tx * sd.sHand + pny * sd.cHand;
              } else {
                const dx = px - sd.elbowX;
                const dy = py - sd.elbowY;
                px = sd.elbowX + dx * sd.cG - dy * sd.sG;
                py = sd.elbowY + dx * sd.sG + dy * sd.cG;
                const tx = pnx;
                pnx = tx * sd.cG - pny * sd.sG;
                pny = tx * sd.sG + pny * sd.cG;
              }
            }
          }
        }
      }

      // 位置
      const ySrc = (py - pivotY) * this.breathe;
      const x1 = px * cosY + pz * sinY;
      const z1 = -px * sinY + pz * cosY;
      const y2 = ySrc * cosP - z1 * sinP;
      const z2 = ySrc * sinP + z1 * cosP;

      // 法线
      const nx1 = pnx * cosY + pnz * sinY;
      const nz1 = -pnx * sinY + pnz * cosY;
      const ny2 = pny * cosP - nz1 * sinP;
      const nz2 = pny * sinP + nz1 * cosP;

      // 朝向相机程度
      const vx = -x1;
      const vy = -y2;
      const vz = camDist - z2;
      const invLen = 1 / (Math.hypot(vx, vy, vz) || 1);
      const facing = (nx1 * vx + ny2 * vy + nz2 * vz) * invLen;
      if (facing < cull) continue;
      const edge = smoothstep(e0, e1, facing);

      const shade = clamp(nx1 * L[0] + ny2 * L[1] + nz2 * L[2], 0, 1);
      let alpha = lerp(aMin, aMax, 0.24 + 0.76 * shade) * edge * appear * d.a;
      if (alpha < 0.02) continue;

      const k = focal / (camDist - z2);
      let rad =
        baseRadius * (rMin + (rMax - rMin) * shade) * d.r * (0.55 + 0.45 * appear) * k;
      let sx = cx + x1 * k;
      let sy = cy + bobPx - y2 * k;

      // ---------- 流动感：位移 + 流光 ----------
      if (flowOn) {
        const p1 = (x1 * 0.8 + y2 * 0.6) * kWave;
        const p2 = (-x1 * 0.34 + y2 * 0.94) * (kWave * 1.23);
        const p3 = (x1 * 0.93 - y2 * 0.37) * (kWave * 1.62);
        const s1 = Math.sin(p1 + ft * 1.02);
        const c1 = Math.cos(p1 - ft * 0.84);
        const s2 = Math.sin(p2 + ft * 0.76);
        const s3 = Math.sin(p3 - ft * 1.46);
        const c3 = Math.cos(p3 + ft * 1.18);

        // 三组行波叠出的位移向量（桌面 RMS ≈ 1.5px、峰值 ≈ 2.5px；头骨 / 手按 flowGain 衰减）
        const gain = d.flowGain === undefined ? 1 : d.flowGain;
        const fx = wPrim * s2 + wSec * s3 + wRip * c1;
        const fy = wPrim * c1 + wSec * s1 + wRip * c3;
        const dispK = flowAmp * gain * k;
        sx += fx * dispK;
        sy -= fy * dispK;

        // 斜向扫过的流光：很轻的明暗 / 大小起伏，像呼吸一样
        const wave = 0.5 + 0.34 * c1 + 0.16 * s2; // 0..1
        const waveN = wave * 2 - 1; // -1..1
        alpha *= 1 + shimmer * waveN;
        rad *= 1 + shimmer * 0.55 * waveN;
      }

      if (alpha > 1) alpha = 1;
      let b = Math.floor(alpha * B);
      if (b >= B) b = B - 1;
      const arr = buckets[b];
      arr.push(sx, sy, rad);

      // 记下可见骨骼点的屏幕位置（流动后的位置），用来判断“光标是不是放在骨架上”
      if (appear > 0.5 && alpha > 0.12) {
        this.dotScrX[drawn] = sx;
        this.dotScrY[drawn] = sy;
        drawn++;
      }
    }
    this.dotDrawn = drawn;
    this.stats.drawn = drawn;

    // 逐桶画：每桶一次 beginPath / fill
    for (let b = 0; b < B; b++) {
      const arr = buckets[b];
      if (!arr.length) continue;
      ctx.fillStyle = `rgba(${br},${bg},${bb},${((b + 1) / B).toFixed(3)})`;
      ctx.beginPath();
      for (let j = 0; j < arr.length; j += 3) {
        const x = arr[j];
        const y = arr[j + 1];
        const r = arr[j + 2];
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, TAU);
      }
      ctx.fill();
    }
  }

  drawDust(ctx) {
    if (this.calm) return;
    const cfg = this.cfg;
    const { w, h } = this.view;
    const t = this.time;
    const fade = smoothstep(0, 2, t);
    if (fade <= 0) return;
    ctx.save();
    ctx.fillStyle = rgba(cfg.colors.bone, 1);
    for (const p of this.dust) {
      let yy = (p.y - t * cfg.dust.speed * p.speedMul) % 1;
      if (yy < 0) yy += 1;
      const xx = p.x + Math.sin(t * 0.24 * p.wobble + p.phase) * 0.014;
      const twinkle = 0.62 + 0.38 * Math.sin(t * 0.45 + p.phase);
      ctx.globalAlpha = p.alpha * twinkle * fade;
      ctx.beginPath();
      ctx.arc(xx * w, yy * h, p.size, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 在屏幕投影里找光标下面最靠前的正面三角面 */
  pickFace(px, py) {
    const { scrX, scrY, faces, faceFront, faceZ } = this;
    let best = -1;
    let bestZ = -Infinity;
    for (let i = 0; i < faces.length; i++) {
      if (!faceFront[i]) continue;
      const f = faces[i];
      const ax = scrX[f.a];
      const ay = scrY[f.a];
      const bx = scrX[f.b];
      const by = scrY[f.b];
      const cx = scrX[f.c];
      const cy = scrY[f.c];
      if (
        px < Math.min(ax, bx, cx) - 0.75 ||
        px > Math.max(ax, bx, cx) + 0.75 ||
        py < Math.min(ay, by, cy) - 0.75 ||
        py > Math.max(ay, by, cy) + 0.75
      ) {
        continue;
      }
      if (pointInTri(px, py, ax, ay, bx, by, cx, cy)) {
        if (faceZ[i] > bestZ) {
          bestZ = faceZ[i];
          best = i;
        }
      }
    }
    return best;
  }

  /** 鼠标是否离某颗可见的骨骼点够近（= 放在骷髅上） */
  isOverSkeleton() {
    const ptr = this.pointer;
    if (!ptr.inside) return { ok: false, dist: 0 };
    const R = this.gateRadius + this.cfg.dots.radius * this.s * 0.9;
    const R2 = R * R;
    let min2 = Infinity;
    const n = this.dotDrawn;
    const xs = this.dotScrX;
    const ys = this.dotScrY;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - ptr.x;
      const dy = ys[i] - ptr.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < min2) min2 = d2;
    }
    return { ok: min2 <= R2, dist: Math.sqrt(min2) };
  }

  /** 命中 + 过渡状态（在画完点阵之后调用） */
  updateSelection(dt) {
    const cfg = this.cfg;
    const ptr = this.pointer;
    const { scrX, scrY, faces } = this;
    const map = this.tattooMap;

    let gate = false;
    let minDist = 0;
    let hitFace = -1;

    // 眼眶眼睛：悬停淡入；指针落在眼睛命中区时不再显示皮肤
    const eyeHit = ptr.inside ? eyeAtPoint(this, ptr.x, ptr.y) : null;
    this.setEyeHover(!!eyeHit);
    const eyeTarget = eyeHit ? 1 : 0;
    this.eyeAlpha += (eyeTarget - this.eyeAlpha) * (1 - Math.exp(-dt / 0.1));
    if (Math.abs(eyeTarget - this.eyeAlpha) < 0.002) this.eyeAlpha = eyeTarget;

    if (ptr.inside) {
      if (eyeHit) {
        this.hoverFaceId = -1;
        gate = false;
        minDist = 0;
      } else {
        const g = this.isOverSkeleton();
        gate = g.ok;
        minDist = g.dist;

        // 先看上一帧悬停的面是否还在鼠标下（防抖）
        if (this.hoverFaceId >= 0) {
          const f = faces[this.hoverFaceId];
          if (
            this.faceFront[f.id] &&
            pointInTri(ptr.x, ptr.y, scrX[f.a], scrY[f.a], scrX[f.b], scrY[f.b], scrX[f.c], scrY[f.c])
          ) {
            hitFace = f.id;
          }
        }
        if (gate) {
          if (hitFace < 0) hitFace = this.pickFace(ptr.x, ptr.y);
        } else {
          // 骨骼门限之外：带纹身的皮肤面仍然可以被直接指到（纹身区域整片可见）
          if (hitFace >= 0 && map.faceToTattoo[hitFace] < 0) hitFace = -1;
          if (hitFace < 0) {
            const cand = this.pickFace(ptr.x, ptr.y);
            if (cand >= 0 && map.faceToTattoo[cand] >= 0) hitFace = cand;
          }
        }
        this.hoverFaceId = hitFace;
      }
    } else {
      this.hoverFaceId = -1;
    }
    this.stats.gate = gate;
    this.stats.minDotDist = minDist;

    // 目标组：普通面 = 单片；纹身 = 同一纹身的所有三角面
    let nextGroup = null;
    if (this.hoverFaceId >= 0) {
      const tid = map.faceToTattoo[this.hoverFaceId];
      if (tid >= 0) {
        nextGroup = {
          kind: 'tattoo',
          id: tid,
          faces: map.tattooFaces[tid],
          age: 0,
        };
      } else {
        nextGroup = { kind: 'face', id: this.hoverFaceId, faces: [this.hoverFaceId], age: 0 };
      }
    }

    // 推进正在淡出的旧组（约 1 秒线性淡出，鼠标离开后不会立刻消失）
    if (this.fading.length) {
      for (const gr of this.fading) gr.alpha -= dt / cfg.skin.fadeOut;
      this.fading = this.fading.filter((gr) => gr.alpha > 0.006);
    }

    const same =
      this.active && nextGroup && this.active.kind === nextGroup.kind && this.active.id === nextGroup.id;
    if (!same) {
      if (this.active && this.activeAlpha > 0.012) {
        this.fading.push({
          kind: this.active.kind,
          id: this.active.id,
          faces: this.active.faces,
          alpha: this.activeAlpha,
        });
        // 快速扫过很多面时，最多保留 maxFadeGroups 组正在淡出的旧皮肤（丢掉最旧的）
        const maxFade = cfg.skin.maxFadeGroups || 32;
        while (this.fading.length > maxFade) this.fading.shift();
      }
      this.active = nextGroup;
      this.activeAlpha = 0;
      this.activePop = cfg.skin.popScale;
      if (this.active) {
        const k = this.active.kind;
        const id = this.active.id;
        const idx = this.fading.findIndex((gr) => gr.kind === k && gr.id === id);
        if (idx >= 0) {
          // 光标在淡出过程中又回到同一面 / 纹身：从当前透明度接着亮起，不重新弹一下
          const prev = this.fading[idx].alpha;
          this.fading.splice(idx, 1);
          this.active.resumeAlpha = prev;
          this.activeAlpha = prev;
          this.activePop = 1;
        }
      }
    }

    if (this.active) {
      this.active.age += dt;
      if (this.calm) {
        this.activeAlpha = 1;
        this.activePop = 1;
      } else {
        const p = clamp(this.active.age / cfg.skin.fadeIn, 0, 1);
        const from = this.active.resumeAlpha || 0;
        this.activeAlpha = lerp(from, 1, smoothstep(0, 1, p));
        const popFrom = this.active.resumeAlpha !== undefined ? 1 : cfg.skin.popScale;
        this.activePop = lerp(popFrom, 1, easeOutCubic(p));
      }
    }

    const skinOn = !!(this.active && this.activeAlpha > 0.3);
    const tattooId = skinOn && this.active.kind === 'tattoo' ? this.active.id : null;
    if (skinOn !== this.lastSkinOn || tattooId !== this.lastTattooId) {
      this.lastSkinOn = skinOn;
      this.lastTattooId = tattooId;
      if (this.onSkinChange) this.onSkinChange(skinOn, tattooId);
    }
  }

  /** 面色调 + 本面色相 / 彩度 → sRGB（OKLCH：明度只由 tone 决定，色相/彩度另加） */
  skinColor(tone, hueMix = 0.5, chromaMul = 1) {
    const pal = this.cfg.colors.skin;
    const lch = facetLch(tone, hueMix, chromaMul, pal);
    return oklchToRgb(lch.L, lch.C, lch.H);
  }

  /** 单个三角面的肉色底：分面着色 + 很轻的面内渐变 + 颗粒 + 内缘高光（外层的 globalAlpha 由调用方控制） */
  paintFaceBase(ctx, id, withGlow = true, withTexture = true) {
    const f = this.faces[id];
    if (!f) return;
    const cfg = this.cfg;
    const { scrX, scrY } = this;
    const ax = scrX[f.a];
    const ay = scrY[f.a];
    const bx = scrX[f.b];
    const by = scrY[f.b];
    const cx = scrX[f.c];
    const cy = scrY[f.c];
    const mx = (ax + bx + cx) / 3;
    const my = (ay + by + cy) / 3;

    const tone = this.faceShade[id];
    const S = cfg.colors.skin;
    // ToBeRevised 5：每个面一个 OKLCH 平面色 —— L 只由 tone 决定（灰度仍是 poly 明暗），
    // H 在本面的蓝紫 ↔ 粉之间变化，C 逐面轻微抖动。
    const hueMix = this.faceHueMix ? this.faceHueMix[id] : 0.5;
    const chromaMul = this.faceChromaMul ? this.faceChromaMul[id] : 1;
    // 量化 tone 后缓存三个基色（facet / lo / hi），避免每帧重复做 3 次 OKLCH→sRGB + 色域裁剪
    const qTone = Math.round(clamp(tone, 0, 1) * 160);
    const cacheBase = id * 9;
    const cache = this.faceColorCache;
    const toneCache = this.faceColorTone;
    if (cache && toneCache && toneCache[id] !== qTone) {
      const lch = facetLch(tone, hueMix, chromaMul, S);
      const fCol = oklchToRgb(lch.L, lch.C, lch.H);
      const lCol = oklchToRgb(clamp(lch.L - 0.055, 0, 1), lch.C * 1.06, lch.H);
      const hCol = oklchToRgb(clamp(lch.L + 0.05, 0, 1), lch.C * 0.8, lch.H);
      cache[cacheBase] = fCol[0];
      cache[cacheBase + 1] = fCol[1];
      cache[cacheBase + 2] = fCol[2];
      cache[cacheBase + 3] = lCol[0];
      cache[cacheBase + 4] = lCol[1];
      cache[cacheBase + 5] = lCol[2];
      cache[cacheBase + 6] = hCol[0];
      cache[cacheBase + 7] = hCol[1];
      cache[cacheBase + 8] = hCol[2];
      toneCache[id] = qTone;
    }
    // 深度提示：越靠后（相机空间 z 越小）整体再暗一点
    const depthCue = clamp((this.faceZ[id] + 0.16) / 0.32, 0, 1);
    const depthMul = 0.88 + 0.12 * depthCue;
    const shadeAt = (i0) => [
      Math.round(cache[cacheBase + i0] * depthMul),
      Math.round(cache[cacheBase + i0 + 1] * depthMul),
      Math.round(cache[cacheBase + i0 + 2] * depthMul),
    ];
    const facet = shadeAt(0);
    // 面内只留很轻的明暗变化：同色相上抬 / 降 L（并略收彩度），不破坏灰度结构
    const loC = shadeAt(3);
    const hiC = shadeAt(6);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(cx, cy);
    ctx.closePath();

    // 屏幕空间的光照方向（相机空间 L 的 x / -y）
    let ldx = this.L[0];
    let ldy = -this.L[1];
    const ll = Math.hypot(ldx, ldy) || 1;
    ldx /= ll;
    ldy /= ll;
    const pa = ax * ldx + ay * ldy;
    const pb = bx * ldx + by * ldy;
    const pc = cx * ldx + cy * ldy;
    let gx0 = ax;
    let gy0 = ay;
    let gx1 = ax;
    let gy1 = ay;
    let lo = pa;
    let hi = pa;
    if (pb < lo) {
      lo = pb;
      gx0 = bx;
      gy0 = by;
    }
    if (pc < lo) {
      lo = pc;
      gx0 = cx;
      gy0 = cy;
    }
    if (pb > hi) {
      hi = pb;
      gx1 = bx;
      gy1 = by;
    }
    if (pc > hi) {
      hi = pc;
      gx1 = cx;
      gy1 = cy;
    }
    if (Math.hypot(gx1 - gx0, gy1 - gy0) < 2) {
      gx0 = mx - 20;
      gy0 = my - 20;
      gx1 = mx + 20;
      gy1 = my + 20;
    }

    const grad = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    grad.addColorStop(0, rgba(loC, 1));
    grad.addColorStop(0.55, rgba(facet, 1));
    grad.addColorStop(1, rgba(hiC, 1));

    // 肉粉色主体（按面朝向取色）+ 一圈柔光（亮面暖一点、暗面弱一点）
    if (withGlow) {
      ctx.save();
      ctx.shadowColor = rgba(facet, 0.34 + 0.22 * tone);
      ctx.shadowBlur = cfg.skin.glow * (0.78 + 0.3 * tone);
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // 皮肤颗粒（裁在三角面里；正在淡出的残影跳过，节省快速划动时的绘制开销）
    if (withTexture && this.grainPattern && cfg.skin.grain > 0) {
      const minX = Math.min(ax, bx, cx) - 6;
      const minY = Math.min(ay, by, cy) - 6;
      const maxX = Math.max(ax, bx, cx) + 6;
      const maxY = Math.max(ay, by, cy) + 6;
      ctx.save();
      ctx.clip();
      // 外层 globalAlpha 已经是 alpha；颗粒在这个基础上再乘 grain
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * cfg.skin.grain * (0.7 + 0.3 * tone);
      ctx.fillStyle = this.grainPattern;
      ctx.fillRect(minX, minY, maxX - minX, maxY - minY);
      ctx.restore();
    }

    // 内缘高光：让这块皮肤像一片有厚度的壳（残影同样跳过）
    if (withTexture) {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = rgba(S.edge, cfg.skin.edgeAlpha * (0.45 + 0.8 * tone));
      ctx.lineWidth = 1.45 + 0.3 * tone;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  /** 把纹身墨稿按当前三角面的屏幕投影做仿射贴图（裁在三角面里） */
  paintFaceInk(ctx, id, designCanvas) {
    const uv = this.tattooMap.faceUV[id];
    if (!uv) return;
    const f = this.faces[id];
    const { scrX, scrY } = this;
    const dx0 = scrX[f.a];
    const dy0 = scrY[f.a];
    const dx1 = scrX[f.b];
    const dy1 = scrY[f.b];
    const dx2 = scrX[f.c];
    const dy2 = scrY[f.c];
    const x0 = uv[0];
    const y0 = uv[1];
    const x1 = uv[2];
    const y1 = uv[3];
    const x2 = uv[4];
    const y2 = uv[5];
    const denom = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(denom) < 1e-6) return;
    // 求 source(墨稿像素坐标) → destination(屏幕坐标) 的仿射矩阵
    const a = ((dx1 - dx0) * (y2 - y0) - (dx2 - dx0) * (y1 - y0)) / denom;
    const c = ((dx2 - dx0) * (x1 - x0) - (dx1 - dx0) * (x2 - x0)) / denom;
    const e = dx0 - a * x0 - c * y0;
    const b = ((dy1 - dy0) * (y2 - y0) - (dy2 - dy0) * (y1 - y0)) / denom;
    const d = ((dy2 - dy0) * (x1 - x0) - (dy1 - dy0) * (x2 - x0)) / denom;
    const ff = dy0 - b * x0 - d * y0;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(dx0, dy0);
    ctx.lineTo(dx1, dy1);
    ctx.lineTo(dx2, dy2);
    ctx.closePath();
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.transform(a, b, c, d, e, ff);
    ctx.drawImage(designCanvas, 0, 0);
    ctx.restore();
  }

  /** 画一组皮肤面（单个普通面，或同一纹身的所有三角面） */
  drawGroup(ctx, group, alpha, scale, withGlow = true, withTexture = true) {
    if (alpha <= 0.004 || !group) return;
    const cfg = this.cfg;
    const { scrX, scrY } = this;
    const visible = [];
    let gx = 0;
    let gy = 0;
    for (const id of group.faces) {
      if (!this.faceFront[id]) continue;
      visible.push(id);
      const f = this.faces[id];
      gx += (scrX[f.a] + scrX[f.b] + scrX[f.c]) / 3;
      gy += (scrY[f.a] + scrY[f.b] + scrY[f.c]) / 3;
    }
    if (!visible.length) return;
    gx /= visible.length;
    gy /= visible.length;

    ctx.save();
    ctx.globalAlpha = alpha;
    if (scale !== 1) {
      ctx.translate(gx, gy);
      ctx.scale(scale, scale);
      ctx.translate(-gx, -gy);
    }
    // 1) 肉色底：单面时直接画；多面（纹身）用一次组合路径做整体柔光，避免每面一次 shadowBlur
    if (visible.length === 1) {
      this.paintFaceBase(ctx, visible[0], withGlow, withTexture);
    } else if (!withGlow) {
      // 正在淡出的旧组不再做柔光，省性能（拖尾里通常有好几片）
      for (const id of visible) this.paintFaceBase(ctx, id, false, withTexture);
    } else {
      let cr = 0;
      let cg = 0;
      let cb = 0;
      for (const id of visible) {
        const c = this.skinColor(this.faceShade[id], this.faceHueMix[id], this.faceChromaMul[id]);
        cr += c[0];
        cg += c[1];
        cb += c[2];
      }
      const avg = [Math.round(cr / visible.length), Math.round(cg / visible.length), Math.round(cb / visible.length)];
      ctx.save();
      ctx.beginPath();
      for (const id of visible) {
        const f = this.faces[id];
        ctx.moveTo(scrX[f.a], scrY[f.a]);
        ctx.lineTo(scrX[f.b], scrY[f.b]);
        ctx.lineTo(scrX[f.c], scrY[f.c]);
        ctx.closePath();
      }
      ctx.shadowColor = rgba(avg, 0.32);
      ctx.shadowBlur = cfg.skin.glow * 0.95;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = rgba(avg, 1);
      ctx.fill();
      ctx.restore();
      for (const id of visible) this.paintFaceBase(ctx, id, false, withTexture);
    }
    // 2) 纹身墨稿（盖在肉色底上，按每个面的 UV 仿射贴图）
    if (group.kind === 'tattoo') {
      const def = TATTOOS[group.id];
      const design = def ? getTattooArt(def.key) : null;
      if (design) {
        for (const id of visible) this.paintFaceInk(ctx, id, design);
      }
    }
    ctx.restore();
  }

  /** 眼睛悬停状态变化（供 main.js 切光标） */
  setEyeHover(on) {
    if (this.lastEyeHover === on) return;
    this.lastEyeHover = on;
    this.eyeHover = on;
    if (this.onEyeChange) this.onEyeChange(on);
  }

  /** 当前指针是否停在眼眶眼睛上（点击进入 About Me 用） */
  eyeUnderPointer() {
    if (!this.pointer.inside) return false;
    return !!eyeAtPoint(this, this.pointer.x, this.pointer.y);
  }

  /** 当前激活的纹身（供点击进入详情用） */
  getActiveTattoo() {
    if (this.active && this.active.kind === 'tattoo' && this.activeAlpha > 0.3) {
      return TATTOOS[this.active.id];
    }
    return null;
  }

  /** 光标正下方是否是带纹身的三角面（用于极快的“按下即松开”点击兜底） */
  tattooUnderPointer() {
    if (!this.pointer.inside) return null;
    const id = this.pickFace(this.pointer.x, this.pointer.y);
    if (id >= 0) {
      const tid = this.tattooMap.faceToTattoo[id];
      if (tid >= 0) return TATTOOS[tid];
    }
    return null;
  }

  /** 第二层级：在骷髅身上原位叠加带该纹身的三角面 + 与之相邻的两圈三角面（不改变第一层级骷髅） */
  drawDetailSkin(ctx) {
    const ti = this.detailTattooId;
    if (ti === null || ti === undefined) return;
    const nb = this.tattooNeighborhoods && this.tattooNeighborhoods[ti];
    if (!nb) return;
    const { scrX, scrY } = this;
    const ids = [];
    for (const id of nb.all) {
      if (!this.faceFront[id]) continue;
      ids.push(id);
    }
    if (!ids.length) return;
    // 由远到近排序，让局部皮肤正确贴合当前骷髅朝向
    ids.sort((a, b) => this.faceZ[a] - this.faceZ[b]);

    // 1) 一层整体柔光 + 平均肤色垫底（与第一层级纹身组显形效果一致）
    const cfg = this.cfg;
    let cr = 0;
    let cg = 0;
    let cb = 0;
    for (const id of ids) {
      const c = this.skinColor(this.faceShade[id], this.faceHueMix[id], this.faceChromaMul[id]);
      cr += c[0];
      cg += c[1];
      cb += c[2];
    }
    const avg = [Math.round(cr / ids.length), Math.round(cg / ids.length), Math.round(cb / ids.length)];
    ctx.save();
    ctx.beginPath();
    for (const id of ids) {
      const f = this.faces[id];
      ctx.moveTo(scrX[f.a], scrY[f.a]);
      ctx.lineTo(scrX[f.b], scrY[f.b]);
      ctx.lineTo(scrX[f.c], scrY[f.c]);
      ctx.closePath();
    }
    ctx.shadowColor = rgba(avg, 0.34);
    ctx.shadowBlur = cfg.skin.glow * 0.95;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = rgba(avg, 1);
    ctx.fill();
    ctx.restore();

    // 2) 逐面皮肤：分面着色 + 面内渐变 + 细颗粒 + 内缘高光
    for (const id of ids) this.paintFaceBase(ctx, id, false);

    // 3) 纹身核心面贴墨稿（先铺完所有面再贴，避免邻近面盖住纹身）
    const def = TATTOOS[ti];
    const design = def ? getTattooArt(def.key) : null;
    if (design) {
      for (const id of ids) {
        if (this.tattooMap.faceToTattoo[id] === ti) this.paintFaceInk(ctx, id, design);
      }
    }
  }

  draw(ctx) {
    const cfg = this.cfg;
    const { w, h } = this.view;
    // 每帧强制回到干净状态并清屏：即使某一帧出现异常或状态泄漏，也不会把旧动画留在画布上形成重影
    const dpr = this.view.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.shadowColor = 'rgba(0, 0, 0, 0)';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    if ('filter' in ctx) ctx.filter = 'none';
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    try {
      this.projectMesh();
    this.eyeLayout = computeEyeLayout(this);

    // 背景
    if (this.backdrop && this.backdrop.width > 0) {
      ctx.drawImage(this.backdrop, 0, 0, w, h);
    } else {
      ctx.fillStyle = cfg.colors.bg;
      ctx.fillRect(0, 0, w, h);
    }

    this.drawDust(ctx);

    const mix = clamp(this.detailMix, 0, 1);

    // 第一层级骷髅：始终按原逻辑绘制（不因第二层级消失 / 冻结 / 平移）
    ctx.save();
    this.drawDots(ctx);
    ctx.restore();

    // 第二层级：在骷髅身上原位叠加「该纹身 + 相邻两圈」皮肤与墨稿
    if (mix > 0.001) {
      ctx.save();
      ctx.globalAlpha = mix;
      this.drawDetailSkin(ctx);
      ctx.restore();
    }

    // 第一层级：命中 + 单面 / 纹身组的皮肤显形（第二层级打开与过渡期间不参与）
    if (!this.detailOpen && mix <= 0.001) {
      this.updateSelection(this.dt);
      for (const gr of this.fading) {
        this.drawGroup(ctx, gr, clamp(gr.alpha, 0, 1), 1, false, false);
      }
      if (this.active && this.activeAlpha > 0.004) {
        this.drawGroup(ctx, this.active, this.activeAlpha, this.activePop);
      }
      // 眼眶里的幽灵眼睛画在点阵与皮肤之上（悬停淡入）
      drawEyes(ctx, this);
    } else {
      // 第二层级打开：眼睛不再显示、悬停状态复位
      this.setEyeHover(false);
      if (this.eyeAlpha > 0) this.eyeAlpha = Math.max(0, this.eyeAlpha - this.dt / 0.18);
    }
    } finally {
      ctx.restore();
    }
  }

  /** 供 ?debug 面板读取 */
  getDebug() {
    return {
      s: this.s,
      dots: this.dots.length,
      drawn: this.stats.drawn,
      faces: this.faces.length,
      front: this.stats.front,
      gate: this.stats.gate,
      active: !this.active ? -1 : this.active.kind === 'face' ? this.active.id : this.active.faces[0],
      part: !this.active ? '-' : this.active.kind === 'face' ? this.faces[this.active.id].part : 'tattoo',
      tattoo: this.active && this.active.kind === 'tattoo' ? TATTOOS[this.active.id].key : null,
      alpha: this.activeAlpha,
      spread: this.spreadDeg,
      yawDeg: (this.baseYaw * 180) / Math.PI,
      gesture: this.gesture.active ? this.gesture.mode : null,
    };
  }
}
