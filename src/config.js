/**
 * 全局可调参数 —— 想改观感先来这里，不要散落到各模块里。
 *
 * 本文件只被 import，不 import 任何东西（避免循环依赖）。
 * 单位约定：
 *   · 模型单位：按真实颅骨尺寸标定 —— 颅顶–颏下 22cm ≈ 0.46 单位（1cm ≈ 0.0209）
 *     整具写实上半身骷髅（颅顶 1.058 → 中指尖 −1.111）约 2.17 单位（≈ 104cm）
 *   · 像素：CSS 像素（画布已按 DPR 缩放，不用自己乘 dpr）
 *   · 颜色： [r,g,b] 数组或 CSS 字符串
 */
export const CONFIG = {
  // 固定种子：同一套 dot 分布 / 三角剖分，刷新不变
  seed: 20251219,

  colors: {
    bg: '#040404',
    bone: [240, 236, 227],
    // 彩色分面皮肤的 OKLCH 色板（ToBeRevised 第 5 条）：
    //   明度 L 只由面色调 tone 决定（5 段明度色标，灰度结构与旧的 5 级肉色完全一致）；
    //   色相 H 在蓝紫 ↔ 粉 / 肉粉之间变化；彩度 C 逐面轻微抖动。
    //   去掉色相看灰度，仍然是一具立体 poly 人体。
    skin: {
      edge: [255, 240, 228], // 三角面内缘高光（不参与色相变化）
      lightnessStops: [0.34, 0.52, 0.7, 0.865, 0.955], // tone 0 / .25 / .5 / .75 / 1 对应的 OKLCH L
      hueCool: 258, // 冷端色相（OKLCH，度）：蓝紫 / 长春花蓝
      hueWarm: 382, // 暖端色相（>360 自动绕回 22°）：玫瑰粉 / 暖粉
      chroma: 0.118, // 基础彩度（OKLCH C）
    },
  },

  // 姿态：手臂与身体张开的角度（度）
  // 宽屏 / 桌面 / 横屏用 spreadDeg（45° A-pose）；
  // 窄竖屏（aspect < aspectLow）自动收拢到 minSpreadDeg，
  // 否则横向很宽的 A-pose 在手机竖屏上会被缩得很小（见 scene.js computeSpreadDeg）。
  pose: {
    spreadDeg: 45, // 大臂与身体中轴的夹角（桌面 / 横屏）
    minSpreadDeg: 8, // 竖屏最窄时的收拢角
    aspectLow: 0.58, // view.w/view.h <= 此值 → 用 minSpreadDeg
    aspectHigh: 1.18, // >= 此值 → 用 spreadDeg
    shoulderX: 0.35, // 肩关节（旋转支点）在模型里的位置
    shoulderY: 0.408,
    // 肘部（ToBeRevised 第 4 条）：大臂 / 小臂之间有一点自然弯折，不再是一根直棍
    elbowBendDeg: 32, // 前臂向观众方向（+z）屈肘的角度 → 透视缩短 + 前后层次
    elbowInsetDeg: 22, // 前视平面里前臂再向身体内侧收的角度 → 正面轮廓能看出肘弯
    elbowAsymDeg: 3, // 左右轻微不对称（前屈角：左臂 32+3°，右臂 32−3°）
    elbowX: 0.399, // 自然下垂姿态下肘关节的位置（前臂绕它旋转）
    elbowY: -0.252,
    elbowZ: 0.024,
  },

  // 相机：把模型（x 右 / y 上 / z 朝观众）透视投影到屏幕
  // 模型的竖直中心（由点阵包围盒自动算出）映射到屏幕上的 centerY 处
  camera: {
    heightFill: 0.87, // 可见高度占视口比例（上限）
    widthFill: 0.95, // 可见宽度占视口比例
    centerY: 0.475, // 模型视觉中心在屏幕上的 y 比例
    // 横屏手机等“矮窗口”：缩小一点、抬高一点，别让提示文字压到骨盆
    shortCutoff: 560,
    shortHeightFill: 0.72,
    shortCenterY: 0.45,
    camDist: 5.0, // 透视强度：越小越夸张
  },

  // 光照方向（相机空间，x 左→右、y 下→上、z 指向观众）。左上偏前
  light: {
    dir: [-0.42, 0.58, 0.70],
  },

  // 骨骼的白色点阵
  dots: {
    spacing: 0.0145, // 躯干 / 四肢的采样间距（模型单位）
    skullSpacing: 0.0112, // 头骨 / 下颌用更细的点（面部结构多）
    toothSpacing: 0.006, // 牙齿：极细的小点
    handSpacing: 0.0105, // 手腕 / 手掌 / 手指
    radius: 0.0052, // 基准点半径（模型单位）→ 桌面端约 1.7px
    radiusByShade: [0.70, 1.16], // 暗处 / 亮处半径倍率
    alphaByShade: [0.34, 0.96], // 暗处 / 亮处透明度
    alphaBuckets: 10, // 按透明度分桶批量绘制（性能）
    edgeFade: [0.02, 0.26], // 侧面朝向阈值：越靠轮廓越淡
    faceCull: 0.02, // 法线背对相机多少就剔除
  },

  // 点阵的流动感（ToBeRevised 第 2 条）：缓慢行波推动每个点 + 斜向流光让大小 / 亮度起伏。
  // 由 scene.drawDots() 在每帧投影后叠加；?static / prefers-reduced-motion 时自动关闭。
  flow: {
    amp: 0.0068, // 位移幅度（模型单位）：桌面 s≈420 时 RMS ≈ 1.9px、峰值 ≈ 3.5px（轻微流动，不扭动）
    speed: 0.9, // 整体流速倍率（时间 × speed）；越大波纹推进越快，越小越舒缓
    wavelength: 1.12, // 空间波长倍率（越大，波纹越舒展；1.12 时主波波长 ≈ 1 单位 ≈ 420px）
    shimmer: 0.14, // 流光幅度：alpha ±14%，半径约 ±8%；0 则只有位移
    primary: 0.72, // 主行波权重（向右上流动）
    secondary: 0.32, // 副行波权重（反向，制造交错 / 涡旋感）
    ripple: 0.16, // 小尺度涟漪权重
  },

  // 被光标“翻出来”的皮肤三角面
  skin: {
    activationRadius: 0.058, // 光标离最近骨骼点多近才触发（模型单位）
    fadeIn: 0.15, // 三角面出现时长（秒）
    fadeOut: 1.0, // 消失时长（秒）：鼠标离开后旧面片 / 纹身组在约 1 秒内逐渐淡出（ToBeRevised 5.1）
    maxFadeGroups: 32, // 最多同时保留多少组正在淡出的旧面（快速划过时的残影拖尾上限；原 24 提高 1/3）
    popScale: 0.84, // 出现时从 0.84 倍弹到 1
    glow: 28, // 肉粉色柔光半径（px）
    grain: 0.62, // 皮肤细颗粒叠加强度
    edgeAlpha: 0.34, // 三角面内缘高光
    facetJitter: 0.09, // 每个面固定的色调扰动（±0.09）→ 相邻三角面明暗有差异，强化多面体感
    // 每个面固定的色相 / 彩度分布（ToBeRevised 5）
    hueSpatial: 0.56, // 空间波权重：身体不同区域偏向暖粉或蓝紫
    hueNormal: 0.34, // 法线权重：朝左偏暖粉、朝右偏蓝紫（左上主光的暖 / 冷对比）
    hueRandom: 0.62, // 每面随机权重：相邻面也有明显色相差异
    chromaJitter: 0.22, // 每面彩度倍率 ±22%
  },

  // 骷髅小动画（ToBeRevised 第 7 条）：每隔约 10 秒，身体右臂（观众左边，没有纹身的那只）抬起前臂招手，
  // 手腕跟着轻轻甩动，头也歪向招手的一侧；其余时间保持待机。?static / reduced-motion 下不播放。
  gesture: {
    enabled: true,
    firstDelay: 4.5, // 开场后第一次招手的时间（秒）：等白点凝结完 + 观众看清骷髅
    period: 10.0, // 每隔约 10 秒一次
    duration: 2.8, // 一次招手的总时长（秒）：抬起 → 摆 3~4 下 → 放下
    raiseDeg: 124, // 前臂绕肘关节在画面平面内抬起角度（度）→ 手举到肩膀 / 耳朵附近
    waveDeg: 15, // 手掌左右摆动幅度（度）
    waveHz: 2.0, // 摆动频率（每秒来回次数）
    wristDeg: 8, // 手腕跟随甩动的额外角度（度）
    headTiltDeg: 7, // 头歪向招手一侧的角度（度）
    waveArm: 'armR', // 'armR' = 身体右臂（观众左边，干净的那只）；也可改 'armL'（有纹身的那只）
    minWaveSpreadDeg: 22, // 张开角小于此值（手机竖屏等窄屏）时不做手势（避免手挥出屏幕），改为左右歪头
    // 每 10 秒循环的姿势序列：单臂招手 → 双手比耶 → 双手比🤘
    sequence: ['wave', 'peace', 'rock'],
    // 双手姿势（✌️ / 🤘）
    doubleRaiseDeg: 138, // 双臂前臂绕肘抬起角度（对称）→ 双手举到头部两侧
    doubleBobDeg: 3, // 双手上下轻晃幅度（度）
    doubleWristDeg: 4, // 手腕跟着左右轻摆（度）
    doubleHeadTiltDeg: 4.5, // 头部左右轻歪（度）
    // 每根手指绕掌指关节在掌面内旋转的角度（度，朝拇指侧为正；1 拇指 … 5 小指）
    fingerPoses: {
      peace: [-118, 14, -14, 154, 158], // 拇指向掌内折、食指 / 中指张开成 V、无名指 + 小指折回掌心
      rock: [-116, 8, 152, 154, -10], // 拇指折回、中指 + 无名指折回掌心、食指 + 小指伸出
    },
  },

  // 待机动态（全部很轻，只为让 3D 体积“活着”）
  motion: {
    idleYawAmp: 0.075, // 缓慢左右转 ±4.3°
    idleYawSpeed: 0.21,
    idlePitchAmp: 0.016,
    idlePitchSpeed: 0.17,
    followYaw: 0.10, // 光标左右移动带来的最大转角
    followPitch: 0.042,
    followSmooth: 5.2, // 跟随平滑系数（越大越紧）
    bobAmp: 0.006, // 上下漂浮（模型单位）
    bobSpeed: 0.52,
    breatheAmp: 0.0032, // 呼吸纵向伸缩
    breatheSpeed: 0.40,
  },

  // 开场：白点从上往下“凝结”成骷髅
  intro: {
    fade: 0.75, // 每个点淡入时长（秒）
    wave: 0.75, // 从上到下整条波的时间跨度（秒）
    jitter: 0.16, // 每个点延迟的随机抖动（秒）
    start: 0.10, // 开场延迟
    hintDelay: 1.75, // 提示出现时间（秒）
  },

  // 背景里极淡的浮尘
  dust: {
    count: 44,
    alpha: 0.15,
    speed: 0.014, // 每秒上浮的屏高比例
    size: [0.7, 1.5],
  },
};
