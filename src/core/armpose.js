/**
 * 手臂姿态（纯数学，不碰 DOM）：
 *   · 大臂：绕肩关节在 xy 平面内张开 ±spreadDeg（A-pose）
 *   · 小臂 + 手：在肘关节处再弯折
 *       - 向前（+z）屈肘 elbowBendDeg（自然放松、有透视深度）
 *       - 在前视平面内再向身体内侧收 elbowInsetDeg（正面能看到肘弯，不再是直棍）
 *       - 左右轻微不对称 elbowAsymDeg（避免机械对称）
 *   · 窄竖屏收拢手臂时，肘部弯曲量按 spreadDeg / maxSpreadDeg 等比减小，避免手在身前交叉
 *
 * 所有变换都是刚体旋转（长度不变）。骨骼点与皮肤三角网格共用同一套变换。
 */

import { clamp, smoothstep } from './math.js';

/** 手臂网格在肘部的过渡区间（模型 y：自然下垂时的坐标） */
const ELBOW_BLEND_TOP = -0.2;
const ELBOW_BLEND_BOTTOM = -0.34;

function rotZ3(p, cx, cy, ang) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const dx = p[0] - cx;
  const dy = p[1] - cy;
  return [cx + dx * c - dy * s, cy + dx * s + dy * c, p[2]];
}

function rotVecZ3(v, ang) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}

/** Rodrigues：绕单位轴 axis（过 pivot）旋转 ang */
function rotAxis(p, pivot, axis, ang) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const vx = p[0] - pivot[0];
  const vy = p[1] - pivot[1];
  const vz = p[2] - pivot[2];
  const ax = axis[0];
  const ay = axis[1];
  const az = axis[2];
  const d = vx * ax + vy * ay + vz * az;
  const cx = ay * vz - az * vy;
  const cy = az * vx - ax * vz;
  const cz = ax * vy - ay * vx;
  return [
    pivot[0] + vx * c + cx * s + ax * d * (1 - c),
    pivot[1] + vy * c + cy * s + ay * d * (1 - c),
    pivot[2] + vz * c + cz * s + az * d * (1 - c),
  ];
}

function rotVecAxis(v, axis, ang) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const ax = axis[0];
  const ay = axis[1];
  const az = axis[2];
  const d = v[0] * ax + v[1] * ay + v[2] * az;
  const cx = ay * v[2] - az * v[1];
  const cy = az * v[0] - ax * v[2];
  const cz = ax * v[1] - ay * v[0];
  return [
    v[0] * c + cx * s + ax * d * (1 - c),
    v[1] * c + cy * s + ay * d * (1 - c),
    v[2] * c + cz * s + az * d * (1 - c),
  ];
}

/** 某个手臂网格顶点在“小臂段”里的权重：0=大臂，1=小臂；肘部两排之间平滑过渡 */
export function forearmWeight(yOrig) {
  return 1 - smoothstep(ELBOW_BLEND_BOTTOM, ELBOW_BLEND_TOP, yOrig);
}

/**
 * 计算一侧手臂的姿态参数
 * @param pose  config.pose（需含 spreadDeg=当前有效张开角；maxSpreadDeg=最大张开角）
 * @param side  +1 身体左臂（观众右）/ -1 身体右臂（观众左）
 */
export function getArmPose(pose, side, spreadDeg = pose.spreadDeg) {
  const maxSpread = pose.maxSpreadDeg || pose.spreadDeg || 45;
  const k = maxSpread > 0 ? clamp(spreadDeg / maxSpread, 0, 1) : 1;
  const spreadRad = (spreadDeg * Math.PI) / 180;

  const shoulder = [side * pose.shoulderX, pose.shoulderY];
  const elbow0 = [side * pose.elbowX, pose.elbowY, pose.elbowZ];
  // 肩关节旋转后的肘关节位置
  const c = Math.cos(side * spreadRad);
  const s = Math.sin(side * spreadRad);
  const dx = elbow0[0] - shoulder[0];
  const dy = elbow0[1] - shoulder[1];
  const elbow = [
    shoulder[0] + dx * c - dy * s,
    shoulder[1] + dx * s + dy * c,
    elbow0[2],
  ];

  // 小臂弯折角：竖屏收拢时弯得轻一些；左右略有不对称
  const flexDeg = pose.elbowBendDeg * (0.3 + 0.7 * k) + side * pose.elbowAsymDeg * k;
  const insetDeg = pose.elbowInsetDeg * k;

  return {
    side,
    spreadRad: side * spreadRad,
    flexRad: (flexDeg * Math.PI) / 180, // 绕 hinge 轴转 -flexRad → 向观众（+z）屈肘
    insetRad: side * ((insetDeg * Math.PI) / 180), // 绕 z 轴转 -insetRad → 小臂向身体内侧收
    shoulder,
    elbow,
    // 肩关节旋转后的肘铰链轴（原 x 轴方向）
    hinge: [Math.cos(spreadRad), side * Math.sin(spreadRad), 0],
  };
}

/** 大臂点变换：只绕肩关节转 */
export function poseUpperPoint(p, ap) {
  return rotZ3(p, ap.shoulder[0], ap.shoulder[1], ap.spreadRad);
}

/** 小臂 / 手点变换：肩转 + 肘前屈 + 肘内收 */
export function poseForePoint(p, ap) {
  let q = poseUpperPoint(p, ap);
  q = rotAxis(q, ap.elbow, ap.hinge, -ap.flexRad);
  q = rotZ3(q, ap.elbow[0], ap.elbow[1], -ap.insetRad);
  return q;
}

export function poseUpperVec(v, ap) {
  return rotVecZ3(v, ap.spreadRad);
}

export function poseForeVec(v, ap) {
  let q = rotVecZ3(v, ap.spreadRad);
  q = rotVecAxis(q, ap.hinge, -ap.flexRad);
  q = rotVecZ3(q, -ap.insetRad);
  return q;
}
