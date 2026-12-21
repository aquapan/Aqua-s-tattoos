import { makeRng } from '../core/rng.js';
import {
  getArmPose,
  poseForePoint,
  poseForeVec,
  poseUpperPoint,
  poseUpperVec,
} from '../core/armpose.js';
import { DotBag } from './primitives.js';
import { buildSkull } from './skull.js';
import { buildSpine } from './spine.js';
import { buildRibs } from './ribs.js';
import { buildArms } from './arms.js';
import { buildPelvis } from './pelvis.js';

/**
 * 组装整副写实上半身骷髅（纯数据）。
 *
 * 解剖清单（成人，按真实根数）：
 *   颅骨 22 块（8 脑颅 + 14 面颅，本模型把脑颅/面颅做成连续骨面 + 下颌骨独立）
 *   脊柱：颈椎 7 + 胸椎 12 + 腰椎 5 + 骶骨（5 融合）+ 尾骨（3–5 融合）
 *   胸廓：肋骨 12 对（真肋 7 对 + 假肋 3 对 + 浮肋 2 对）+ 胸骨（柄 / 体 / 剑突）+ 肋软骨 10 对
 *   肩带：锁骨 2 + 肩胛骨 2
 *   自由上肢：肱骨 2 + 尺骨 2 + 桡骨 2 + 腕骨 16（8×2）+ 掌骨 10（5×2）+ 指骨 28（14×2）
 *   骨盆：髋骨 2（髂骨 / 坐骨 / 耻骨融合）+ 骶骨 1 + 尾骨 1
 *
 * 返回 { dots, bounds, anatomy }：
 *   dots    —— 每颗白点（位置 / 法线 / 大小与透明度倍率 / 开场延迟 / tag / part）
 *   bounds  —— 模型包围盒（用来核对自适应缩放）
 *   anatomy —— 解剖数量清单（给自检与文档用）
 */
export function buildSkeleton(cfg) {
  const bag = new DotBag();
  buildSkull(bag, makeRng(cfg.seed + 11), cfg);
  const spine = buildSpine(bag, makeRng(cfg.seed + 23), cfg);
  const thorax = buildRibs(bag, makeRng(cfg.seed + 37), cfg);
  const arms = buildArms(bag, makeRng(cfg.seed + 53), cfg);
  const pelvis = buildPelvis(bag, makeRng(cfg.seed + 71), cfg);

  const dots = bag.dots;

  // 手臂姿态（ToBeRevised 4）：大臂绕肩关节张开 ±spreadDeg；小臂 + 手在肘部再前屈 + 内收
  const pose = cfg.pose;
  const apL = getArmPose(pose, 1, pose.spreadDeg);
  const apR = getArmPose(pose, -1, pose.spreadDeg);
  const FOREARM_TAGS = new Set(['ulna', 'radius']);
  for (const d of dots) {
    let ap = null;
    let fore = false;
    if (d.part === 'armL') {
      ap = apL;
      fore = FOREARM_TAGS.has(d.tag);
    } else if (d.part === 'armR') {
      ap = apR;
      fore = FOREARM_TAGS.has(d.tag);
    } else if (d.part === 'handL') {
      ap = apL;
      fore = true;
    } else if (d.part === 'handR') {
      ap = apR;
      fore = true;
    } else {
      continue;
    }
    const p = fore
      ? poseForePoint([d.x, d.y, d.z], ap)
      : poseUpperPoint([d.x, d.y, d.z], ap);
    const n = fore
      ? poseForeVec([d.nx, d.ny, d.nz], ap)
      : poseUpperVec([d.nx, d.ny, d.nz], ap);
    d.x = p[0];
    d.y = p[1];
    d.z = p[2];
    d.nx = n[0];
    d.ny = n[1];
    d.nz = n[2];
  }

  // 流动感增益：头骨 / 牙齿 / 手这些细密结构流幅小一点（保持解剖清晰），
  // 躯干 / 肋骨 / 骨盆 / 手臂更舒展。scene.drawDots() 里乘到位移上。
  for (const d of dots) {
    if (d.part === 'skull' || d.part === 'teeth') d.flowGain = 0.62;
    else if (d.part === 'handL' || d.part === 'handR') d.flowGain = 0.78;
    else if (d.part === 'shoulder') d.flowGain = 0.9;
    else d.flowGain = 1.0;
  }

  const intro = cfg.intro;
  const topY = 1.06;
  const spanY = 2.18; // 颅顶 → 中指尖

  // 开场：白点从头顶开始，自上而下依次“凝结”
  for (let i = 0; i < dots.length; i++) {
    const d = dots[i];
    const wave = Math.max(0, Math.min(1, (topY - d.y) / spanY));
    d.delay =
      intro.start +
      wave * intro.wave +
      ((((i * 2654435761) >>> 0) % 1000) / 1000) * intro.jitter;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const d of dots) {
    if (d.x < minX) minX = d.x;
    if (d.x > maxX) maxX = d.x;
    if (d.y < minY) minY = d.y;
    if (d.y > maxY) maxY = d.y;
    if (d.z < minZ) minZ = d.z;
    if (d.z > maxZ) maxZ = d.z;
  }

  return {
    dots,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ },
    anatomy: {
      skullBones: 22,
      cervical: spine.cervical,
      thoracic: spine.thoracic,
      thoracicVisible: 1,
      lumbar: spine.lumbar,
      sacrumFused: 5,
      coccyxFused: '3-5',
      ribs: thorax.ribs,
      trueRibs: 7,
      falseRibs: 3,
      floatingRibs: 2,
      sternumParts: thorax.sternumParts,
      ...arms,
      ...pelvis,
    },
  };
}
