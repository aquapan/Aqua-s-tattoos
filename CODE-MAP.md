# 代码地图 · 每段代码在哪、负责什么

> 行号会随修改漂移，用函数名 / 字段名搜索更稳。
> 全部源码约 10875 行（不含 README），纯 Canvas 2D + 原生 ES Module，**零运行时依赖**。
>
> **当前版本：写实骷髅（含背面）+ 45° A-pose 肘部弯折 + 轻微流动感 + 彩色分面皮肤 + 秘密花园背景（第 9 条）+ 三个纹身详情（新排版浮动双卡 + 作品影像回忆相册）+ 手势动画**
> （`ToBeRevised.md` 第 1、1.1、2、3、4、5（含 5.1 淡出拖尾）、6（真实纹身还原）、7（每 10 秒招手 / 双手比耶 / 双手比🤘动画）、9（第一层级秘密花园背景装饰）条均已完成；第 8 条暂跳过；
> Task 第二步、第三步「第二层级」第 1.2 条与第 2 条、第四步（GitHub Pages 部署配置）均已完成；About me 文案待提供。）

---

## 0. 三分钟看懂

### 0.1 三类坐标系（读代码前必须先分清）

| 坐标 | 谁活在这里 | 怎么得到 |
|---|---|---|
| **模型坐标** | 点阵 `dots`、网格顶点 `vertices` | x 向右（观众右侧）/ y 向上 / z 朝观众。按真实颅骨标定：**颅顶–颏下 22cm ≈ 0.46 单位**（1cm ≈ 0.0209）。颅顶 y=1.058，颏下 y=0.600，肩峰 0.447，肋笼 +0.48 ~ −0.20，髂嵴 −0.28，坐骨结节 −0.80。**手臂 45° 张开 + 肘部弯折后**：整个模型 x ∈ [−1.195, 1.175]，y ∈ [−0.805, 1.058]，z ∈ [−0.182, 0.606]（手向观众弯出）；竖屏收拢角度 / 肘弯时包围盒会自动变化 |
| **相机空间** | 投影缓存 `wx / wy / wz`、`faceFront / faceZ` | 先把 y 绕 `pivotY`（= 点阵包围盒竖直中心，45° A-pose 时 ≈ +0.127）平移 → 乘呼吸缩放 → 绕 y 轴 yaw → 绕 x 轴 pitch；相机在 `(0, 0, camDist=5.0)` 看向 −z |
| **屏幕坐标** | `scrX / scrY`、`dotScrX / dotScrY`、指针事件 | `k = focal / (camDist − z2)`，`sx = cx + x1·k`，`sy = cy + bobPx − y2·k`，`focal = s·camDist`（`s` = 每模型单位的 px 数；1440×900、45° A-pose 下 `s ≈ 420`） |

### 0.2 每帧发生什么

```
main.tick(dt)
 ├─ scene.update(dt)
 │    ├─ time += dt
 │    ├─ 待机 yaw / pitch + 用户拖动 baseYaw/basePitch + 光标跟随（指数平滑）
│    ├─ updateGesture()     每 10s 一次的手势循环：按 sequence 轮换 wave / peace / rock，算出双臂抬起、手腕、五指角度与歪头（窄屏统一歪头）
 │    ├─ 呼吸缩放 breathe、上下漂浮 bobPx
 │    └─ 预计算 cosY/sinY/cosP/sinP
 └─ scene.draw(ctx)
      ├─ projectMesh()          先 buildGestureTransforms() → 顶点 / 面法线做头、双臂、腕、手指关节旋转 → 投影；填 faceFront / faceZ / faceShade
      ├─ 画背景（resize 时预渲染的 backdrop）
      ├─ drawDust()             屏幕层浮尘（约 44 颗）
      ├─ drawDots()             16861 颗点（背面点法线朝 -z，正面自动剔除）→ 小动画旋转（头 / 双臂 / 腕 / 手指）→ 朝向剔除 + 光照 → 流动位移 / 流光（非 calm）→ 按透明度分 10 桶批量 arc；记录流动后可见点屏幕坐标
      ├─ updateSelection(dt)    ① 骨骼门限 / 纹身面免门限 → 命中正面三角面（防抖）② 目标组：普通面=单片；纹身=该纹身全部三角面 ③ 淡入淡出 / 标签回调
      ├─ drawGroup(fading…)     正在淡出的旧组（约 1s 线性淡出；withGlow=false 省性能）
      └─ drawGroup(active)      当前组：多面时一次组合路径柔光 → 每面分面底色 / 颗粒 / 内缘高光 → 纹身组再按 UV 仿射贴墨稿
```

### 0.3 两个核心数据结构

**点**（`DotBag.add` 生成，`buildSkeleton` 补 `delay`）：

```js
{ x, y, z, nx, ny, nz, r, a, delay, tag, part, flowGain }
// r / a    大小 / 透明度倍率（默认 1）
// delay    开场自上而下浮现的延迟（秒）
// tag      解剖标签（'rib3' / 'toothU1' / 'carpalL1' / 'phalanxL2' / 'lumbar4' / 'hipBoneL' …）
// part     部位（'skull' | 'teeth' | 'spine' | 'ribs' | 'cartilage' | 'sternum' | 'shoulder' | 'armL' | 'armR' | 'handL' | 'handR' | 'pelvis'）
// flowGain 流动位移倍率（头骨 / 牙齿 0.62、手 0.78、肩带 0.9、其余 1.0）
```

**三角面**（`buildSkinMesh` 生成，固定顺序 → 稳定 `id`）：

```js
{ id, a, b, c,            // 顶点索引（指向 vertices Float32Array）
  part,                   // 'head' | 'neck' | 'torso' | 'armL' | 'armR' | 'handL' | 'handR'
  nx, ny, nz,             // 模型空间外法线（已翻到朝外）
  cx, cy, cz }            // 模型空间重心
```

**纹身映射**（`src/content/tattoos.js buildTattooMap(mesh)`，挂在 `scene.tattooMap`）：

```js
{
  faceToTattoo: Int16Array(F),      // -1 或纹身下标 0/1/2
  faceUV: Array<[u0,v0,u1,v1,u2,v2] | null>, // 每个面 a/b/c 在墨稿 canvas 里的像素坐标
  tattooFaces: [[faceId...], ...],  // 蝶 10 面 / 荆棘 13 面 / 鱼群 20 面
}
```

**部位命名约定**：按**身体自己的左右**。`armL` / `handL` = 身体左臂 / 左手 = 观众右边（x>0）；
`armR` / `handR` = 身体右臂 / 右手 = 观众左边（x<0）。`torso` 网格包含胸、腰、骨盆和肩部软组织。

### 0.4 写实解剖 → 代码位置速查

| 解剖结构 | 生成位置 | 关键实现 |
|---|---|---|
| 颅骨主体（正面额 / 顶 / 颞 / 颧 / 上颌 + 背面枕骨鳞部、枕外隆凸、枕骨大孔） | `skull.js` `buildSkull` | `SKULL_ROWS` 超椭圆截面 + `addFrontGridLoft`（正面 `side=1`，背面 `side=-1` 且法线翻 -z）；背面 tag `skullBack` |
| 眼眶（眶内壁 / 眶上裂 / 视神经管） | `skull.js` 眼窝段 | `orbitLocal/orbitQ` 超椭圆挖洞；深部凹面点 + 裂隙 / 视神经管挖洞 |
| 梨状孔 / 犁骨 / 下鼻甲 / 前鼻棘 | `skull.js` 鼻腔段 | `pyrHalf(y)` 倒梨形半宽；`septum`、`concha`、深部暗点 |
| 眶上切迹 / 眶下孔 / 颧面孔 | `skull.js` `skullBaseMask` | 规则圆孔挖洞 |
| 上 / 下颌牙列（16 + 16） | `skull.js` `addDentalArch` | `TEETH` 8 类牙位 / 半侧；切牙 / 尖牙 / 前磨牙 / 磨牙轮廓；`toothU1..16`、`toothL1..16` |
| 下颌骨（体 / 角 / 支 / 冠突 / 髁突 / 颏隆凸 / 颏孔） | `skull.js` `buildMandible` | `MANDIBLE` 轮廓多边形 + `mandZ(u,y)` 曲面；`mental` 颏隆凸凸起；`condyle` 小骨球 |
| 颈椎 7（正面 C4–C7；背面 C1–C7 后弓 / 椎板 / 棘突） | `spine.js` `CERVICAL` + `buildSpineBack` | 正面 `addBodyPatch` + 横突管；`buildSpineBack` 用 `normalFilter: nz<0.06` 只保留背向点：C1 后弓、C2 粗棘、C7 长棘突 |
| 胸椎 12（正面 T1；背面 T1–T12 叠瓦状棘突 + 椎板 + 横突） | `spine.js` T1 段 + `buildSpineBack` | 背面向下叠瓦的棘突 `addTube`、左右椎板、T1–T12 横突（T11/T12 较短）；胸椎前面仍不生成，避免穿过胸骨 |
| 腰椎 5 + 横突（正面 + 背面粗棘突 / 关节突） | `spine.js` `LUMBAR` + `buildSpineBack` | 正面 `addBodyPatch` + 横突 `addTube`；背面水平棘突、椎板、纵向关节突管 |
| 肋骨 12 对（真 7 / 假 3 / 浮 2） | `ribs.js` `addRib` | `RIB_W/D/BCX/BCY`、`THORACIC_Y`；`addTube` 3D 曲线；`rib1..12` |
| 肋软骨 10 对 + 肋弓 | `ribs.js` `addCartilage` | `SC_X/SC_Y`（1–7 接胸骨）、`JOIN`（8–10 汇入上一根）；更暗更细 |
| 胸骨（柄 / 体 / 剑突） | `ribs.js` `buildSternum` | `manW/bodyW/xipW`、`manTop` 颈静脉切迹、`sternZ`；`manubrium` / `sternumBody` / `xiphoid` |
| 锁骨 / 肩胛骨（肩峰 / 喙突 / 盂缘 / 外侧缘 / 肩胛冈 / **背面肩胛骨板**） | `arms.js` `buildShoulderGirdle` | 锁骨 S 曲线 `addTube`；`SCAP_POLY` 三角形骨板 + `scapZ(u,y)` 臀面凸起与外侧收前 + 肩胛冈 / 内侧缘亮线；tag `scapulaBack` `scapulaSpine`；`part='shoulder'` |
| 肱骨 / 肘（上髁 / 滑车） | `arms.js` `buildHumerus` | 头 + 大结节 + 骨体管 + 内 / 外上髁 + 滑车 |
| 尺骨 / 桡骨 | `arms.js` `buildForearm` | 鹰嘴 / 冠突 / 尺骨体 / 尺骨头 / 茎突；桡骨头 / 颈 / 骨体 / 远端 / 茎突（中间留暗缝） |
| 腕骨 8 / 掌骨 5 / 指骨 14 ×2 | `arms.js` `buildHand` | `carpals` 8 团、`meta` 5 根、`fingers` 14 节；`carpalL1..8`、`metaL1..5`、`phalanxL1..14` |
| 髋骨 2（正面髂窝 / 髋臼 / 闭孔；背面臀面 / 髂后上棘 / 髂嵴 / 坐骨结节） | `pelvis.js` `buildHipBone` + `buildPelvisBack` | 正面 `HEMI` + `pelvisZ`；背面 `pelvisZBack` 网格（仅保留闭孔，不切髋臼）、`iliacCrestBack` / `psis` / `ischiumBack` 亮线；tag `hipBoneBackL/R` 等 |
| 骶骨（5 融合）/ 尾骨（3–5 融合）前后两面 | `pelvis.js` `buildSacrumCoccyx` + `buildPelvisBack` | 正面：`sacrumHalfW` / `sacrumZ` / 4 对骶前孔 / 骶岬亮线；背面：`sacrumZBack` 凸向后、4 对骶后孔、`sacralCrest` 骶正中嵴、尾骨背面 |
| 皮肤三角网格 | `skin/mesh.js` `buildSkinMesh` | 头 / 颈 / 躯干旋转体 + 手臂 / 手掌 / 手指柱状环；`TORSO_ROWS`、`HEAD_ROWS`、`ARM_ROWS`、`PALM_ROWS`、`FINGER_SKIN` |

---

## 1. 文件总表

| 文件 | 行数 | 一句话职责 | 关键导出 |
|---|---|---|---|
| `index.html` | 131 | 画布 + 顶部导航（About Me / Aqua / Work）+ About 占位层 + 详情层 + 读屏说明 + debug 节点 | — |
| `src/main.js` | 992 | 启动、DPR、指针（悬停 / 拖动转身 / 点击）、提示、纹身标签、详情层与作品影像回忆相册、主循环 | —（入口） |
| `src/assets/fonts/` | Space Grotesk Light / Regular / Medium / Bold（OTF，约 250KB），`style.css` 以 `@font-face` 引入，`--sans` 首选 `"Space Grotesk"`，中文回退系统黑体 | — |
| `src/style.css` | 1332 | 黑底舞台、字标、提示、转身提示、纹身标签、详情层、debug 样式 | — |
| `src/config.js` | 171 | **所有可调参数** | `CONFIG` |
| `src/core/color.js` | 87 | **OKLCH → sRGB 色板工具**（色域裁剪、明度色标、分面 OKLCH、相对亮度） | `oklchToRgb` `facetLch` `lightnessFromStops` `relativeLuma` |
| `src/core/math.js` | 77 | 夹取 / 插值 / 缓动 / 向量 / 颜色 / 点在三角形内 | 见下 |
| `src/core/armpose.js` | 137 | **手臂两段姿态**：肩张 + 肘前屈 / 内收 / 不对称 + 肘部皮肤混合权重 | `getArmPose` `poseUpperPoint/Vec` `poseForePoint/Vec` `forearmWeight` |
| `src/core/rng.js` | 23 | 带种子的随机 | `makeRng` |
| `src/skeleton/primitives.js` | 482 | 点阵基元（支持 `normalFilter`、`addFrontGridLoft` 的 `side=-1` 背面） | 同上 |
| `src/skeleton/skull.js` | 546 | 写实头骨正面 + 背面颅骨 | `buildSkull` |
| `src/skeleton/spine.js` | 418 | 颈椎 7 / 胸椎 12（T1 正面可见）/ 腰椎 5 + 背面椎板 / 棘突 / 横突 / 关节突 | `buildSpine` |
| `src/skeleton/ribs.js` | 312 | 肋骨 12 对 + 肋软骨 10 对 + 胸骨 3 部分 | `buildRibs` |
| `src/skeleton/arms.js` | 535 | 锁骨 / 肩胛骨（含背面骨板）/ 肱骨 / 尺骨 / 桡骨 / 手 + 手指骨局部坐标导出 | `buildArms` `FINGER_BONES` `HAND_ORIGIN` |
| `src/skeleton/pelvis.js` | 600 | 髋骨 2 + 骶骨 + 尾骨（正面 + 背面臀面 / 骶后孔 / 骶正中嵴） | `buildPelvis` |
| `src/skeleton/index.js` | 137 | 用独立种子组装全身；分配开场延迟；包围盒 + `anatomy` 解剖数量表 | `buildSkeleton` |
| `src/skin/mesh.js` | 539 | 3D 皮肤网格（7 个部位 / 2216 面）+ 姿态前顶点 / 部位 / 肘部权重 / 手指归属元数据 | `buildSkinMesh` `armCenterAt` |
| `src/scene/graphics.js` | 118 | 背景 / 秘密花园合成 / 颗粒 / 皮肤颗粒 pattern / 浮尘的预渲染 | `makeBackdrop` `makeSkinGrainPattern` `makeDust` |
| `src/scene/secretGarden.js` | 1184 | **秘密花园背景**：隐形椭圆计算 + 椭圆外手绘线稿花叶 / 藤蔓 / 金花 / 蝴蝶 | `computeGardenEllipse` `drawSecretGarden` |
| `src/scene/detailReveal.js` | 257 | **第六步第 2 条转场**：皮肤色三角面铺满三个模块 → 收边统一底色 → canvas 淡出 + 文字渐显 | `DetailReveal` |
| `src/scene/eyes.js` | 290 | **第五步眼眶幽灵眼睛**：按相机 / 歪头 / 呼吸投影眼眶位置 + 程序化绘制青色花瓣虹膜 / 瞳孔 / 高光气泡 / 星芒 / 光晕 | `computeEyeLayout` `eyeAtPoint` `drawEyes` |
| `src/scene/scene.js` | 1592 | **总调度**：相机 / 转身、投影、点阵 / 纹身局部皮肤岛、命中分组、皮肤与纹身墨稿绘制、过渡、每 10 秒手势动画 | `TattooScene` |
| `.github/workflows/deploy.yml` | — | push `main` 自动 `npm ci → check → build` 并发布 `dist/` 到 GitHub Pages（`configure-pages enablement: true` 自动启用 Pages） | `deploy` |
| `vite.config.js` | 12 | Vite 配置：`base: './'` 相对资源路径（GitHub Pages 仓库子路径 / Vercel 根路径通用） | — |
| `scripts/check.mjs` | 385 | 纯 Node 自检（数值 / 解剖清单 / 退化 / 覆盖率 / 纹身映射与资源 / 彩色皮肤灰度一致性 / 作品影像配置与资源文件存在性） | — |
| `src/content/tattoos.js` | 214 | 三个纹身数据 + 三角面归属 / UV 映射 + 共边邻接两圈皮肤岛 + 对应作品 workKey | `TATTOOS` `buildTattooMap` `buildTattooNeighbors` |
| `src/content/works.js` | 199 | 作品介绍文案 + `media` 相册 + Flutter 专属 `caseStudy` 过程型介绍（subtitle / lead / hero / sections） | `WORKS` `getWork` |
| `src/content/tattooArt.js` | 106 | 三个纹身墨稿加载与缓存（PNG `?inline` 内联进 bundle → 离屏 canvas，启动预加载；onTattooArtReady 回调 + 最多 3 次重试 / 失败缓存再次取用自动重试） |
| `src/content/art/*.png` | — | 从 `ref-tattoo/MyTattoos` 提取的透明墨稿：`butterfly.png` 692×435 / `thorns.png` 263×560 / `fish.png` 320×420 | — |
| `public/media/flutter/` | — | Flutter 作品压缩影像：`postcard.jpg` / `scene-01.jpg` / `scene-02.jpg` / `character.jpg` / `promo.jpg` + `flutter-pv.mp4`（1280×800，约 5.8MB，封面 `flutter-pv.jpg`）+ `flutter-live.mp4`（1024×600 24fps，约 11MB，封面 `flutter-live.jpg`） | — |

依赖方向（无环）：

```
main.js → scene/scene.js → { skeleton/index.js, skin/mesh.js, core/color.js, scene/graphics.js, scene/secretGarden.js, scene/eyes.js, content/tattoos.js, content/tattooArt.js, config.js }
main.js → content/tattoos.js / content/tattooArt.js（详情层预览）
skeleton/* → skeleton/primitives.js → core/*
skin/mesh.js → core/*（math / rng / armpose）+ skeleton/primitives.js（只用 makeProfile）
skeleton/index.js → core/armpose.js（手臂姿态）
scripts/check.mjs → config.js + skeleton/index.js + skin/mesh.js + core/math.js + core/color.js + content/tattoos.js
```

---

## 2. 逐文件

### 2.1 `src/config.js` — 参数总表

| 组 | 字段 | 管什么 |
|---|---|---|
| 种子 | `seed` | 点阵分布、三角网格抖动的随机种子（20251219） |
| 颜色 | `colors.bg` `colors.bone` `colors.skin.*` | 背景黑、骨头 RGB；**彩色分面皮肤色板（OKLCH）**：`lightnessStops`（5 段明度 0.34→0.955）、`hueCool`（258° 蓝紫）、`hueWarm`（382° 粉）、`chroma`（0.118）、`edge`（内缘高光）；三角面按朝向 tone 取 L、按面固定 hueMix 取 H、乘 chromaMul 得 C |
| 姿态 | `pose.*` | `spreadDeg`（45，宽屏 / 横屏大臂张开角）、`minSpreadDeg`（8，窄竖屏收拢角）、`aspectLow/aspectHigh`（0.58 / 1.18）、`shoulderX/shoulderY`（0.35 / 0.408，肩支点）；**肘部**：`elbowBendDeg`（32，向观众前屈）、`elbowInsetDeg`（22，前视向内收）、`elbowAsymDeg`（3，左右不对称）、`elbowX/Y/Z`（0.399 / −0.252 / 0.024，肘支点） |
| 相机 | `camera.*` | `heightFill`（0.87）、`widthFill`（0.95）、`centerY`（0.475）、`shortCutoff/shortHeightFill/shortCenterY`（矮窗口 0.72 / 0.45）、`camDist`（5.0）。模型尺寸与竖直中心由包围盒自动算出，不再写死 |
| 光 | `light.dir` | 相机空间光照方向（左上偏前 `[-0.42, 0.58, 0.70]`） |
| 点阵 | `dots.spacing`（0.0145）、`dots.skullSpacing`（0.0112）、`dots.toothSpacing`（0.006）、`dots.handSpacing`（0.0105）、`dots.radius`（0.0052）等 | 采样间距、基准点半径、大小 / 透明度随明暗区间、透明度分桶数、轮廓淡出区间、背面剔除阈值 |
| 皮肤 | `skin.*` | 触发半径 `activationRadius`（0.058）、淡入 `fadeIn`（0.15s）、**淡出 `fadeOut`（1.0s，5.1）**、`maxFadeGroups`（32，拖尾上限；24 × 4/3）、弹出倍率 `popScale`、柔光 `glow`、颗粒 `grain`、内缘高光 `edgeAlpha`、每面色调扰动 `facetJitter`（0.09）；**色相 / 彩度分布（ToBeRevised 5）**：`hueSpatial`（0.56）、`hueNormal`（0.34）、`hueRandom`（0.62）、`chromaJitter`（0.22） |
| 小动画（7） | `gesture.*` | `enabled`、`firstDelay`（4.5s）、`period`（10s）、`duration`（2.8s）、`sequence`（['wave','peace','rock']）、单臂招手 `raiseDeg`（124）/`waveDeg`（15）/`waveHz`（2.0）/`wristDeg`（8）/`headTiltDeg`（7）、`waveArm`、`minWaveSpreadDeg`（22°）；双手姿势 `doubleRaiseDeg`（138）/`doubleBobDeg`（3）/`doubleWristDeg`（4）/`doubleHeadTiltDeg`（4.5）/`fingerPoses.peace`（[-118,14,-14,154,158]）/`fingerPoses.rock`（[-116,8,152,154,-10]） |
| 流动 | `flow.*` | `amp`（0.0068 模型单位，桌面 RMS≈1.9px / 峰值≈3.5px）、`speed`（0.9）、`wavelength`（1.12）、`shimmer`（0.14，alpha ±14% / 半径约 ±8%）、`primary/secondary/ripple`（0.72 / 0.32 / 0.16，三组行波权重）；`?static` / reduced-motion 下自动关闭 |
| 动态 | `motion.*` | 待机 yaw / pitch、光标跟随、平滑、漂浮、呼吸 |
| 开场 | `intro.*` | 单点淡入、自上而下总波程、抖动、起始延迟、提示时间 |
| 浮尘 | `dust.*` | 数量、透明度、上浮速度、大小 |

### 2.2 `src/core/math.js` / `src/core/rng.js`

- `clamp` `lerp` `smoothstep(e0,e1,x)` `easeOutCubic` `easeInCubic` `dist3` `normalize3` `cross3` `dot3` `mixRgb` `rgba(rgb, a)` `pointInTri(px,py, ax,ay,bx,by,cx,cy)`、`rotateZ(x,y,px,py,angle)`（绕 z 轴转点）、`rotateVecZ(x,y,angle)`（只转方向向量）。
- `pointInTri` 用三边叉积同号判断，带 ±0.01px 容差；边界抖动由 `updateSelection` 的粘滞逻辑处理。
- `makeRng(seed)`：`mulberry32` + `next / range / jitter(amp)`。所有形状只依赖种子，刷新不变。
- `color.js`（彩色分面皮肤，ToBeRevised 5）：`oklchToRgb(L,C,H)` 做 OKLab→线性 sRGB→gamma，超出色域时二分降低 C、保持 L/H；`lightnessFromStops(stops,tone)` 5 段明度插值；`facetLch(tone,hueMix,chromaMul,pal)` → `{ L=lightnessFromStops, H=hueCool+hueMix·(hueWarm−hueCool), C=chroma·chromaMul }`；`relativeLuma(rgb)` 给自检用。
- `armpose.js`（手臂两段姿态，ToBeRevised 4）：
  - `getArmPose(pose, side, spreadDeg)` → `{ side, spreadRad, flexRad, insetRad, shoulder, elbow, hinge }`；
    `k = clamp(spreadDeg / maxSpreadDeg, 0, 1)`；`flexDeg = elbowBendDeg·(0.3+0.7k) + side·elbowAsymDeg·k`；
    `insetDeg = elbowInsetDeg·k`；肘关节点先随肩旋转 `E = Rz(side·spreadRad; S)·E0`；
    铰链轴 `hinge = (cos spread, side·sin spread, 0)`（肩转后的原 x 轴）。
  - `poseUpperPoint/Vec`：绕肩关节做 xy 旋转（z 不动）。
  - `poseForePoint/Vec`：先绕肩转，再绕肘 `hinge` 轴转 `−flexRad`（向 +z 前屈），最后绕 z 轴（过 E）转 `−insetRad`（前视内收）。
  - `forearmWeight(yOrig) = 1 − smoothstep(−0.34, −0.20, yOrig)`：手臂皮肤在肘部两排顶点之间的混合权重。

### 2.3 `src/skeleton/primitives.js` — 点阵基元（纯计算）

| 函数 | 做什么 |
|---|---|
| `DotBag` | `dots[]` + `tag` / `part` 当前标签；`set(tag, part)`；`add(x,y,z,nx,ny,nz,r,a)` 归一化法线并推入 |
| `ellipsePerimeter(a,b)` | Ramanujan 近似 |
| `makeProfile(rows)` | 轮廓表 `[y, w, d, zc]`（y 递增）按 smoothstep 段内插值；`at(y)` → `{w,d,zc}` |
| `curveAt(pts, t)` / `curveClosedAt(pts, t)` | 开放 / 闭合 Catmull-Rom 曲线取点 |
| `addTube({pts, radius, spacing, rng, r, a, mask})` | 曲线密采 180 点累积弧长 → 等弧长站点 → 平行输运法向 → 每站一圈 `round(2π·radius/spacing)` 颗点（角度 / 半径抖动）；法线 = 径向；`radius` 可为 `t => number` |
| `addLoft(...)` | 普通旋转体（给 `addEllipsoid` 用）；支持超椭圆 `exponent`、`xc` 偏移、`mask`、y/θ 抖动 |
| `addEllipsoid({center, radii, spacing, rng, ...})` | 以 `sqrt(1−t²)` 为轮廓的 `addLoft` + 两极补点（**注意 `xc = cx` 偏移**） |
| `addLineDots({pts, closed, spacing, rng, r, a, normal, normalFn, mask, jitterXY})` | 沿曲线铺单排点：骨性轮廓线 / 骨缝 / 软骨 / 关节缘 |
| `addFrontGridLoft({profile, y0, y1, spacing, rng, exponent, mask, weight, jitter, edge})` | **正面投影方格点阵**：在 (x,y) 平面按方格取点，贴到超椭圆前表面 `z = zc + d·(1−|x/w|^n)^(1/n)`；法线由数值差分求得；`weight(x,y,z,n)` 返回 `[rScale, aScale]` 做面部明暗（颞窝 / 尖牙窝 / 眉弓 / 额结节 / 颧突） |

### 2.4 各部位骨骼

**`skull.js` — 写实头骨（546 行）**

- 关键常量：
  - `SKULL_ROWS`（15 行轮廓）：上颌牙槽缘 `y=0.700 w=0.088` → 颧骨 `y≈0.795–0.822 w=0.147–0.150`（**最宽**）→ 颞部 `0.852 w=0.148` → 顶骨 `0.92 w=0.156` → 颅顶 `1.058`；z 中心从 +0.026 摆到 −0.012（脸微朝前）；`SKULL_EXP = 2.3`（超椭圆截面，让脸和颅骨更“平”）。
  - `ORBIT = { cx: 0.067, cy: 0.826, rx: 0.0435, ry: 0.036, exp: 2.25, tilt: 0.09 }`：眼眶 0.087×0.072（≈41×34mm），眶间距 0.047（≈半个眶宽），外眼角略高。
  - `PYR = { top: 0.815, wide: 0.772, bottom: 0.742, max: 0.031 }`：梨状孔倒梨形（上窄、下 1/3 最宽 0.062、底端收成前鼻棘）。
  - `MANDIBLE`（21 点右半轮廓）：颏下部 `(0,0.600)→(0.03,0.6005)→(0.052,0.606)` → 下颌体 → 下颌角 `(0.121,0.666)` → 下颌支后缘 → 髁突 `(0.129,0.748)` / `(0.123,0.758)` → 下颌切迹 `(0.100,0.743)` → 冠突 `(0.096,0.762)` → 前缘 → 牙槽缘 `(0,0.661)`。
- **背面（ToBeRevised 第二步）**：`addFrontGridLoft` 加 `side:-1` 再画一遍枕骨背面（y 0.708–1.055，`backWeight` 给枕外隆凸附近提亮、两侧偏暗；y 0.714–0.742 中央挖枕骨大孔；tag `skullBack`）。
- `skullBaseMask(x,y,z)`（只对正面 `z>0.02` 挖洞）：
  - 眼眶（`orbitQ < 1`）、眶上切迹（`(|x|−0.05, y−0.8615)` 半径 0.0062）、梨状孔（`|x| < pyrHalf(y)`）、眶下孔（`(0.057, 0.770)` 半径 0.0068）、颧面孔（`(0.113, 0.795)` 半径 0.0042）、上颌牙槽缘（`y<0.708 && z>0.03`）。
- `skullFaceWeight(x,y)`：颞窝 `(±0.132, 0.895)`、尖牙窝 `(±0.076, 0.766)` 压暗；眉弓 `y≈0.864`、额结节 `(±0.07, 0.945)`、颧突 `(±0.125, 0.789)` 提亮 → 让平面网格有面部起伏。
- 组装顺序（`buildSkull`）：
  1. **颅面主体** `addFrontGridLoft`：y 0.708→1.055，spacing `skullSpacing`，`r 0.64`，`a 0.95`，`jitter 0.13`，`mask=skullBaseMask`，`weight=skullFaceWeight`；颅顶极点 1 颗。
  2. **眼眶深部**（每侧）：网格步长 `SK*0.95`，`orbitQ(u,v,0.9)<1`；深度 `depth = 0.088·(1−q^0.42)`，`z = frontZ − 0.004 − depth`；挖掉眶上裂（中心 `(s·cx+s·0.006, cy+0.008)`、旋转 `s·0.62`、rx 0.0165、ry 0.0046 的椭圆）与视神经管（`(s·(cx−0.011), cy+0.003)` 半径 0.0058）；点 `r 0.48+0.12q, a 0.26+0.34q`。
  3. **鼻腔内部**：犁骨 / 筛骨垂直板竖线（y 0.752→0.808, z≈0.108）；两侧下鼻甲两条卷曲细线；深部暗点（z≈0.072, `a 0.2`）；前鼻棘 4 颗。
  4. **鼻骨嵴**：两侧鼻骨表面各 1 条亮线。
  5. **牙列** `addDentalArch(upper=true/false)`：
     - `TEETH` 8 项（半侧）：中切牙 / 侧切牙 / 尖牙 / 前磨牙×2 / 磨牙×3（含智齿），弧长区间 + 冠高 0.0205…0.013。
     - 牙弓：`arch(φ) = [a·sinφ, z0 − b(1−cosφ)]`；上 `a=0.084, b=0.105, z0=0.171`，下 `a=0.0735, b=0.0935, z0=0.160`；`scaleArc` 上 1 / 下 0.85。
     - 上牙龈 y=0.707、下牙龈 y=0.662；上牙向下长、下牙向上长（高度 × 0.78，留咬合暗缝）。
     - 每颗牙：半宽 = 弧长一半 × 0.72；按 `toothSpacing` 取行；宽度外形：切牙略收、尖牙下 1/3 收尖（0.46）、前磨牙 / 磨牙底缘中央小沟；`nDots` 1 列（2 颗点）或 2 列（3 颗点）；上下 alpha 0.82 / 0.56，r 0.38 / 0.31；tag `toothU1..16`、`toothL1..16`。
  6. **下颌骨** `buildMandible`：
     - 网格 `u∈[0,0.134], y∈[0.594,0.778]`，步长 `SK*0.94`，抖动 ±0.24 步；`inPoly(u,y,MANDIBLE)` 过滤；颏孔 `(0.053,0.633)` 半径 0.007 挖洞；左右镜像。
     - `mandZ(u,y) = 0.168 − 0.40u − 4u² − 20u³`（下巴最靠前，向两侧 / 后方收）；`ramus = smoothstep(0.68,0.755,y)` 让下颌支后退 −0.045；`mental` 高斯凸起 +0.008（颏隆凸）；法线由 u/y 数值差分。
     - 明暗：`y>0.735`（隐藏在下颌支后的部分）×0.72；颏隆凸区 +5%；下颌角区 −14%。
     - 下颌下缘 → 下颌角 → 下颌支后缘 → 髁突：一条 11 点单排亮线（`rimR`），`y≥0.735` 只在 `|x|>0.1` 处保留。
     - 髁突头：`addEllipsoid` 在 `(±0.121, 0.754, mandZ(0.121,0.752)−0.03)`，r 0.014/0.012/0.013，`a 0.82`（藏在颧弓后）。

**`spine.js` — 脊柱（240 行）**

- `CERVICAL` 7 节：`y = 0.676, 0.648, 0.620, 0.592, 0.564, 0.536, 0.508`（C1 宽扁 hw 0.034、C2 高 hh 0.018、C7 隆椎 hw 0.029 / hh 0.017）；**`y > 0.603` 的 C1–C3 不生成点**（被下颌挡住），C4–C7 可见；每节：椎体 patch + 两侧横突小管（`radius 0.0072`）+ 钩椎关节小点。
- `T1`（y 0.485）：椎体 patch hw 0.031 / hh 0.018 + 横突管；**T2–T12 不生成点**（被胸骨 / 肋骨挡住），数量记录在返回值 `{ thoracic: 12, thoracicHidden: 11 }` → `anatomy`。
- `LUMBAR` 5 节：`y = −0.125, −0.185, −0.245, −0.305, −0.365`，hw 0.047→0.057，hh 0.021→0.025，横突长度 0.038→0.042；每节：`addBodyPatch`（exp 2.7，前凸 0.036，`r 1.06`）+ 两侧横突管（4 控制点，`radius 0.0082`）+ 上关节突 2 颗点。
- `spineZ(y)`：`Z_TABLE` 平滑插值（颈 −0.045、胸 −0.10、腰 −0.034、骶 −0.036）。
- `addBodyPatch`：圆角矩形（超椭圆 exp）里撒点，`z = zFront − bulge·(1−√(1−q))`，法线由数值差分 → 椎体前面鼓起。

**`ribs.js` — 胸廓（312 行）**

- 常量：
  - `RIB_W = [0.15,0.185,0.215,0.24,0.26,0.275,0.285,0.282,0.27,0.25,0.225,0.175]`（半宽，第 7 肋最宽 0.285 ≈ 27cm 全宽）
  - `RIB_D = [0.13,0.15,0.165,0.175,0.182,0.187,0.188,0.184,0.176,0.165,0.15,0.125]`
  - `RIB_BCX / RIB_BCY`：骨性肋骨前端（肋软骨结合处）的 x/y；`THORACIC_Y[i] = 0.485 − i·0.052`（T1–T12）。
  - `SC_X / SC_Y`：真肋肋软骨在胸骨侧的止点（1–7）；`JOIN[8..10]`：假肋软骨汇入上一根软骨的位置（形成肋弓）。
- `ribEnd(i)`：`yBack = T_i`，`yEnd = RIB_BCY[i−1]`，`θEnd = asin(BCX/W)`（i≤10）；浮肋 11/12 `θEnd = 2.06 / 2.14`（止于体侧后方）；`zEnd = 0.012 + D·cos θEnd`。
- `addRib(i, side)`：11 个控制点，`θ = 2.94 → θEnd`，`y = yBack + (yEnd−yBack)·t^1.04`，`x = side·W·sinθ`，`z = 0.012 + D·cosθ`；`addTube`，`spacing = SP·0.93`，半径：肋 1–3 0.0122、4–7 0.0116、8–10 0.0106、11–12 0.0098（向末端收尖）；`r 0.96, a 1`；tag `rib1..12`，part `ribs`。
- `addCartilage(side, i, BC, END)`：4 控制点弧线，`radius 0.0076`，`spacing = SP·0.9`，`r 0.94, a 0.8`（比骨更暗更细）；tag `cartilage1..10`，part `cartilage`。
- `buildSternum`：
  - `sternZ(x,y) = 0.182 − 0.5x² + 0.005·sin((y−0.05)/0.39·π)`，`sternNormal` 差分。
  - 胸骨柄：`manTop(x)=0.434−0.018·max(0,1−(x/0.038)²)` 颈静脉切迹；`manW(y)=0.044+0.02·smoothstep(0.1,0.85,t)`；y 0.32→0.434；挖掉锁骨切迹；亮边 `sternEdge`（r 0.95, spacing SP·0.8）。
  - 胸骨体：`bodyW(y)=0.040+0.011·sin(π(0.18+0.72t))−0.004t`；y 0.114→0.316；胸骨角 / 剑胸结合 / 肋切迹凹口；内部 `r 0.76, a 0.72`；三条融合横嵴（`r 0.54, a 0.38`）。
  - 剑突：`xipW(y)=0.006+0.02·t^0.8`；y 0.052→0.112；圆尖 + 剑突孔 `(0,0.078)` 半径 0.0046。
- 返回 `{ ribs: 12, cartilagePairs: 10, floatingPairs: 2, sternumParts: 3 }`。

**`arms.js` — 肩带 + 上肢 + 手（447 行）**

- 肩带（`buildShoulderGirdle`，part `shoulder`）：
  - 锁骨 `clav` 6 点（胸锁端 `(±0.038,0.421,0.158)` → 肩锁端 `(±0.37,0.447,0.006)`），S 形；`radius = 0.0158 + 0.0042(1−t)³`，`spacing SP·0.88`，tag `clavicle`。
  - 肩胛骨：肩峰 `addEllipsoid((±0.378,0.447,0.004), [0.028,0.014,0.022])`；喙突 3 点弯管（`0.342,0.428,0.026 → 0.316,0.41,0.084`，半径 0.0125）；盂缘 13 点弧线；肩胛骨外侧缘 / 下角 / 肩胛冈 两条淡线（`a 0.46–0.5`）；tag `scapula`。
- 肱骨（`buildHumerus`，part `armL` / `armR`）：
  - 肱骨头 `addEllipsoid((±0.35,0.408,0.012), [0.042,0.044,0.042], spacing SP·0.84)`；大结节 `addEllipsoid((±0.384,0.409,0.014), [0.026,0.033,0.026])`。
  - 骨体 6 控制点（`0.368,0.37` → `0.400,−0.208`），半径 `0.020 + 0.009(1−t)^2.4 + 0.014·max(0,(t−0.68)/0.32)^1.5`（中细两端粗），`spacing SP·0.86`。
  - 内 / 外上髁 `addEllipsoid((±0.43,−0.226,0.03), [0.016,0.024,0.018])`、`((±0.366,−0.231,0.03), [0.018,0.026,0.02])`；滑车 / 小头 `((±0.398,−0.247,0.038), [0.032,0.017,0.021])`；tag `humerus` / `humerusCondyles`。
- 前臂（`buildForearm`）：
  - 尺骨（内）：鹰嘴 `((±0.383,−0.253,0.012), [0.024,0.03,0.024])`、冠突 `((±0.388,−0.262,0.034), [0.022,0.017,0.018])`；骨体 pts x 0.383→0.394（y −0.277→−0.744），半径 `0.013 + 0.0075(1−t)^2.2 + 0.0035t³`；尺骨头 `((±0.394,−0.754,0.1), [0.016,0.016,0.015])` + 茎突单点 `(±0.383,−0.77)`；tag `ulna`。
  - 桡骨（外）：桡骨头 `((±0.418,−0.258,0.038), [0.023,0.015,0.023])`；骨体 pts x 0.418→0.454，半径 `0.012 + 0.004t^4 + 0.003·max(0,(t−0.72)/0.28)^1.5`（上细下粗）；远端 `((±0.454,−0.741,0.106), [0.026,0.02,0.022])` + 茎突 `(±0.479,−0.754)`；tag `radius`。
  - 两骨中心距在中段 / 远端约 0.049 / 0.06，减去半径后留 ~0.02 单位（≈6px）的暗缝。
- 手（`buildHand`，part `handL` / `handR`）：
  - 基准 `WX=0.426, WY=−0.762, WZ=0.1`；局部 `u`（+ = 拇指 / 外侧）、全局 `x = s·(WX+u)`，`z = WZ + localZ`。
  - **腕骨 8**（`carpals`）：近排 scaphoid/lunate/triquetrum/pisiform，远排 trapezium/trapezoid/capitate/hamate；每颗 `addEllipsoid`（spacing `handSpacing·0.9`，`r 0.82, a 0.9`）；tag `carpalL1..8` / `carpalR1..8`。
  - **掌骨 5**（`meta`）：I 拇指 → V 小指；每根 3 点管（半径 `0.0068 + (rEnd−0.0068)|2t−1|^1.7`，rEnd 0.009–0.0105）+ 掌骨头 `addEllipsoid`；tag `metaL1..5` / `metaR1..5`。
  - **指骨 14**（`fingers`）：拇指 2 节（`digit 1`），其余四指各 3 节（近节 / 中节 / 远节）；每节 3 点管，半径 `0.0056 + (rEnd−0.0056)|2t−1|^1.6`，`spacing handSpacing·0.9`；关节之间起点 / 终点留 0.006–0.008 的暗缝；tag `phalanxL1..14` / `phalanxR1..14`。
- 返回 `{ clavicles:2, scapulae:2, humerus:2, ulna:2, radius:2, carpals:16, metacarpals:10, phalanges:28 }`。

**`pelvis.js` — 骨盆 + 骶骨 + 尾骨（600 行）**

- `HEMI`（28 点右半轮廓）：骶髂内侧上角 `(0.062,−0.392)` → 髂嵴顶 `(0.212,−0.282)` → 髂前上棘 `(0.268,−0.348)` → 棘下切迹 → 髂前下棘 `(0.243,−0.40)` → 髋臼外侧 `(0.264,−0.552)` → 坐骨 `(0.208,−0.71)→(0.188,−0.775)→(0.17,−0.795)→(0.145,−0.803)`（圆钝坐骨结节）→ `(0.118,−0.797)→(0.095,−0.775)` → 坐骨耻骨支 → 耻骨联合 `(0.008,−0.61)` / `(0.008,−0.545)` → 耻骨结节 / 耻骨上支 → 弓状线 → 内缘回到骶髂。
- 三个孔：`ILIUM_HOLE` 髋臼窝中心 `(0.206,−0.555)` rx 0.043 ry 0.046（后续单独画深部）；`ACETABULUM` 髋臼缘 rx 0.051 ry 0.06；`OBTURATOR` 闭孔 `(0.112,−0.665)` rx 0.044 ry 0.057 旋转 −0.26。
- `pelvisZ(u,y)`：上部（髂骨翼）`0.042 + 0.032·crest − 0.068·fossa`（髂窝凹、髂嵴抬）；下部（耻骨 / 坐骨）`0.032 + 0.028·pubis + 0.014·ischium`；以 `smoothstep(−0.53,−0.46,y)` 过渡。法线 `pelvisNormal` 差分（x 分量按 side 镜像）。
- `buildHipBone`：网格 u 0.004→0.27、y −0.268→−0.806，步长 `SP·0.95`，抖 ±0.15 步；`inPoly` 过滤、闭孔 / 髋臼窝挖洞；按 fossa / crest / lower 调制 `r,a`；再叠加 8 条亮线：
  - `iliacCrest`（9 点髂嵴，z +0.006，`r 0.98`）、`pelvicBrim`（7 点弓状线 + 耻骨梳）、`obturatorRim`（22 点闭合）、`acetabulumRim`（26 点闭合，z 随朝外角度前移）、`acetabulumCup`（网格 `q<0.9`，中心 `q<0.06` 留黑，深度 0.042，`a 0.4+0.4q`）、`ischiumRim`（10 点坐骨耻骨支下缘）、`symphysis`（4 点耻骨联合缘）、`aiis`（4 颗髂前下棘）。
- 骶骨：`SACRUM_ROWS` 7 行半宽 0.078→0.023；`sacrumZ(x,y)` 从尾端 −0.058 到骶岬 −0.058+0.064（前凸）+ 横向鼓包；4 对 `FORAMINA`（y −0.447/−0.494/−0.54/−0.583，x 0.037→0.019）挖洞 + 小亮环；骶岬亮线（顶部弧线）；尾骨 4 节（y −0.628→−0.69，半宽 0.021→0.008）。
- **背面层 `buildPelvisBack`（第二步补全）**：
  - 髋骨臀面：`pelvisZBack(u,y)`（臀肌区向后鼓 −0.028−0.085·glute，下部 −0.02−0.045·lower）；同 `HEMI` 网格、只挖闭孔（不切髋臼，后柱覆盖）；法线 = 对 (u,y) 差分后取 `(s·dzdu, dzdy, -1)`，tag `hipBoneBackL/R`。
  - 背面亮线：`iliacCrestBack`（髂嵴后部）、`psis`（髂后上棘 5 颗小突起）、`ischiumBack`（坐骨结节后缘）。
  - 骶骨背面：`sacrumZBack` 中央骶正中嵴向后凸、两侧向前收；4 对骶后孔（半径 ×0.92）；`sacralCrest` 中线 11 点亮线、骶岬背侧上缘弧线；尾骨背面 4 排 `coccyxBack`。
- 返回 `{ hipBones: 2, sacrum: 1, coccyx: 1, sacralForaminaPairs: 4, fusedSacral: 5 }`。

**`spine.js` 背面 `buildSpineBack`（第二步补全，418 行文件）**

- 全部后部结构用 `addTube` + `normalFilter: (nx,ny,nz)=>nz<0.06`，只存背向点，正面自动被朝向剔除。
- 颈椎：C1 后弓横弧；C2 粗棘突；C3–C6 短棘突 + 椎板；C7 长隆起棘突（y≈0.51，z 到约 −0.10）。
- 胸椎 T1–T12：每个椎体左右椎板汇向中线 + 向下叠瓦的棘突（中胸段下垂最长，`shingle = sin(πt)`）+ 横突（T11/T12 较短 0.045，其余 0.064）。
- 腰椎 L1–L5：水平厚棘突（伸到 z≈−0.12）、椎板、纵向关节突管。

**`arms.js` 肩胛骨背面（第二步补全，532 行文件）**

- `SCAP_POLY`（12 点右半轮廓：上角 0.10,0.405 → 外侧角 0.333,0.36 → 下角 0.192,0.186 → 内侧缘回到上角）。
- `scapZ(u,y) = -0.155 - 0.022·bulge - 0.014·ridge + 0.08·smoothstep(0.235,0.333,u)`：中央鼓、肩胛冈位置隆起、外侧缘向腋窝收前。
- u 0.095–0.34、y 0.178–0.412 步长 `SP·1.12` 撒点，`inPoly2` 过滤，法线由差分取 `(s·dzdu, dzdy, -1)`；`ridge` 处更亮，`fossa` 略暗；tag `scapulaBack`。
- 肩胛冈 `scapulaSpine`（内侧 → 肩峰，`scapZ - 0.016`，7+1 点）、内侧缘亮线；旧的正位肩胛冈淡线已移除。

**`arms.js` 手指导出（ToBeRevised 7 扩展，535 行文件）**

- `HAND_ORIGIN = { WX: 0.426, WY: -0.762, WZ: 0.1 }`：手部局部坐标原点。
- `FINGER_BONES`（5 根手指 × 2–3 节指骨的 `{ digit, segs:[{from,to,rEnd}] }`，局部 u/y/z 坐标）；
  `buildHand` 生成指骨点阵用它，`scene.buildGeometry()` 也用它算出每指掌指关节（MCP）的静态姿势位置。

**`index.js` — 组装（137 行）**

- 独立种子：`seed+11` 头骨、`+23` 脊柱、`+37` 胸廓、`+53` 手臂、`+71` 骨盆。
- **手臂姿态（ToBeRevised 4）**：骨骼按“手臂自然下垂”生成后，用 `getArmPose` 对两侧分别做两段变换：`armL/armR` 中 tag 为 `humerus / humerusCondyles` 的点只做肩转（`poseUpperPoint/Vec`）；tag 为 `ulna / radius` 的点与全部 `handL/handR`（腕骨 / 掌骨 / 指骨）做肩转 + 肘前屈 + 肘内收（`poseForePoint/Vec`）。`shoulder`（锁骨 / 肩胛骨）不转。
- 开场延迟：`delay = intro.start + ((1.06 − y)/2.18)·intro.wave + hash(i)·intro.jitter`（用旋转后的最终 y → 颅顶 → 指尖 / 骨盆）。
- **流动增益**：组装后给每颗点写 `flowGain`（头骨 / 牙齿 0.62、手 0.78、肩带 0.9、其余 1.0），供 `drawDots` 按部位缩放位移。
- 返回 `{ dots, bounds, anatomy }`；当前 16861 颗点（含背面骨骼）；45° + 肘弯下包围盒 x −1.195~1.175 / y −0.805~1.058 / z −0.182~0.606；`anatomy` 字段：
  `skullBones:22, cervical:7, thoracic:12, thoracicVisible:1, lumbar:5, sacrumFused:5, coccyxFused:'3-5', ribs:12, trueRibs:7, falseRibs:3, floatingRibs:2, sternumParts:3, clavicles:2, scapulae:2, humerus:2, ulna:2, radius:2, carpals:16, metacarpals:10, phalanges:28, hipBones:2, sacrum:1, coccyx:1, sacralForaminaPairs:4, fusedSacral:5`。

### 2.5 `src/skin/mesh.js` — 皮肤三角网格（539 行）

- 轮廓表：
  - `TORSO_ROWS`（19 行）：y −0.88（骨盆底）→ 0.512（颈根）；腰最细 `w=0.278`（y −0.16），胸 / 肋笼最宽 `w=0.356`（y 0.2），肩部加宽到 `w≈0.41`（y 0.41–0.47，A-pose 下仍盖住锁骨外侧 / 肩峰 / 斜方肌区），骨盆 `w=0.336`（−0.52…−0.62）。
  - `HEAD_ROWS`（14 行）：y 0.572→1.074，最宽 0.172（y 0.88），完整包住头骨 + 下颌（底 0.572）与颧骨。
  - `NECK_ROWS`（4 行）：y 0.415→0.66，半径 ~0.11。
  - `ARM_ROWS`（15 行）：从腕 −0.78（cx .426, rx .06）→ 肘 −0.27（cx .403, rx .075）→ 肩 0.445（cx .335, rx .124）→ 0.478（cx .275, rx .10）；`makeColumnTable(rows)` 做 smoothstep 插值。
  - `PALM_ROWS`（6 行）：knuckle −0.972 → 腕 −0.765；宽 0.056–0.072、厚 0.027–0.044（超椭圆截面 exp 2.6）。
  - `FINGER_SKIN`（5 组，31 行）：拇指（5 行）、食指 / 中指 / 无名指（各 6–7 行）、小指（6 行）；每行 `[y, u, zLocal, radius]`，基半径 0.017–0.018 → 指尖 0.010–0.011。
- `buildSkinMesh(cfg)`：
  - `addV / addF`：叉积法线 → 与 `重心 − axisFn(重心)` 比较翻到朝外；退化面丢弃；写入 `faces[]`。
  - `stitchGrid`：每个四边形按 `(i+j)&1` 交替对角线（a–d 或 b–c）拆两个三角面 → 三角形形状 / 大小不一；顶点带 θ / y / 径向抖动。
  - `addLoftPart`：头 / 颈 / 躯干；支持超椭圆 `exponent`（躯干 2.15、头 2.15、颈 2.05）；`axisFn(c) = [0, c[1], profile.at(c[1]).zc]`。
  - `addColumnPart`：手臂（part armL/armR，cols 10）、手掌（handL/handR，cols 12，exp 2.6）、五指（handL/handR，cols 6）；`axisFn = [side·cx(y), y, cz(y)]`。
  - **手臂两段姿态（ToBeRevised 4）**：构建时记录手臂（`kind:'arm'`）/ 手掌与五指（`kind:'hand'`）的顶点区间 `rotRanges`；全部面与法线先按“自然下垂”算完，然后：
    - 手部顶点 → `poseForePoint`（肩 + 肘）；
    - 手臂顶点 → 按自然下垂 y 的 `forearmWeight(y)` 在 `poseUpperPoint`（大臂）与 `poseForePoint`（小臂）之间线性混合（肘部 y −0.34 → −0.20 过渡，带 `W[i]` 记录权重）；
    - 手臂 / 手部的三角面：用变形后的顶点重算几何法线（叉积），再与“原法线经 `poseUpperVec / poseForeVec` 混合后的参考方向”比较，保持朝外符号，并更新重心 `(cx,cy,cz)`；面顺序 / id 不变。
  - **姿态前顶点**：`origVertices` 保存手臂姿态变换前的 P（手臂纹身 UV 用自然下垂局部坐标映射）；
- 结果：**2216 面 / 1250 顶点** —— torso 512（17 行 → 16 段 ×16 列 ×2，272 顶点）、head 240（10×12×2，132 顶点）、neck 40（2×10×2，30 顶点）、armL/R 各 280（14×10×2，150 顶点）、handL/R 各 432（手掌 5×12×2=120 + 五指 26 段 ×6×2=312，共 258 顶点）；A-pose 静止时正面约 1083 面。
- 说明：手臂与躯干在肩 / 腋下、手指与手掌有重叠；拾取按 `faceZ` 取最近的面；网格是覆盖整个人体表面的“皮肤壳”，是否显形由 `isOverSkeleton()` 决定。

### 2.6 `src/scene/graphics.js`（118 行）

| 函数 | 说明 |
|---|---|
| `makeNoiseTile(size, seed, mode)` | 私有。`'grain'`：逐像素透明噪点；`'skin'`：150 颗深色小孔 + 90 颗浅色小点 |
| `makeBackdrop(w,h,dpr,cfg,ellipse)` | 设备像素画布：黑底 → 径向暖黑 `#181614` 到 `#010101` → 颗粒叠加（alpha 0.6）→ 若传入 `ellipse`，`setTransform(dpr…)` 后调用 `drawSecretGarden(g,w,h,ellipse,cfg.seed,cfg.colors.skin)` 画椭圆外秘密花园（含皮肤同源色花）；只在 resize 重建 |
| `makeSkinGrainPattern(ctx,cfg)` | `'skin'` tile 的 CanvasPattern |
| `makeDust(cfg)` | 44 颗浮尘 |

> 不在每帧使用 `ctx.filter='blur()'`；普通单面皮肤用一次 `shadowBlur`，纹身多面组先用一次组合路径做整体柔光，再逐面无阴影绘制。

### 2.6b `src/scene/secretGarden.js`（1184 行）— 第一层级秘密花园（ToBeRevised 9）

| 函数 | 说明 |
|---|---|
| `computeGardenEllipse(w,h,s,cx,cy,spreadDeg)` | 隐形椭圆（**不画线**）：`t=smoothstep(8,45,spreadDeg)`，`ru=lerp(1.08,1.83,t)*1.018`、`rv=lerp(1.45,1.47,t)*1.018`、`vc=lerp(0.08,0.10,t)`，返回 `{cx, cy: cy+vc·s, rx: ru·s, ry: rv·s}`；实测全状态最大归一化半径 0.940–0.984 < 1，完整包住所有动作 / 转动 / 俯仰且不缩小骷髅 |
| `distToEllipse` / `ellipseClearance` | 私有。点到椭圆边界近似距离（负值在内部）；用于所有花叶校验 |
| `drawSecretGarden(g,w,h,ellipse,seed,skinPal)` | 只在椭圆外做圆填充密铺：① 四角布主花圆（牡丹 / 雏菊，避开字标 / 提示区）；② 椭圆外抖动网格候选点按半径 `[28,23,18.5,14.5,11.2,8.8,7.0,5.6,4.6]·pf` 由大到小贪心布圆，空间哈希保证圆间 `R1+R2+0.35fs` 不相交，最多 48–210 圆；③ 按圆大小分配牡丹 / 雏菊 / 星花 / 五瓣花 / 风车叶团 / 浆果 / 卷叶 / 小花 / 蝴蝶；赭金约 12%，另有约 15% 花头填皮肤同源色 `TINTS`（暖粉 / 兰紫 / 长春花蓝紫，各取一种整朵单色；四角主花一朵金、对角一朵皮肤色）；`TINTS` 由 `cfg.colors.skin` 经 `facetLch` + `oklchToRgb` 生成；④ 每个图案严格限制在自身圆内（花环风车叶、深色花瓣遮罩叶根），互不堆叠；⑤ 圆外缝隙只补小星 / 小花 / 点彩（不与圆内图案重叠）；⑥ `uiPads = []`（角落提示文字均已移除，不再压暗任何区域）；无藤蔓花边线、无画出的椭圆轮廓 |

### 2.7 `src/scene/scene.js` — 总调度（1592 行）

**成员状态**

| 字段 | 含义 |
|---|---|
| `dots` / `faces` / `mesh` | 点阵、面、顶点数据 |
| `wx,wy,wz` `scrX,scrY` | 顶点相机空间坐标与屏幕坐标（每帧写） |
| `faceFront` `faceZ` `faceShade` | 每个面是否朝前、相机空间深度（越大越近）、面朝向色调（0 暗 → 1 亮，用于分面着色 = 决定 OKLCH 明度 L） |
| `faceHueMix` `faceChromaMul` | 每个面固定的色相位置（0 蓝紫 → 1 粉）与彩度倍率（`buildGeometry` 用模型坐标波 + 法线冷暖 + 哈希一次算好） |
| `buckets` | 10 个透明度桶（数组里平铺存 `x,y,r`） |
| `dotScrX/Y` `dotDrawn` | 当前可见骨骼点的屏幕坐标（给触发门限用） |
| `view` `s` `cx` `cy` `focal` `bobPx` | 视口与投影 |
| `pointer` | `{x, y, inside}`，由 `main.js` 写入 |
| `resize(view)` 相机 | `aspect≥0.9`（桌面 / 横屏）在 `cy` 上额外加 `navDrop = view.h * 0.02`（让骷髅与顶部导航留出间距）；竖屏不加，保持隐形椭圆顶在屏幕上沿之上；`gardenEllipse` 随新 `cy` 生成 |
| `baseYaw/basePitch` `followYaw/followPitch` `yaw/pitch` `breathe` `bobPx` | 相机姿态：`yaw = baseYaw + 待机 + 跟随`，`pitch = clamp(basePitch + 待机 + 跟随, ±0.45)` |
| `tattooMap` | `{ faceToTattoo, faceUV, tattooFaces }`（`buildTattooMap`） |
| `active` `activeAlpha` `activePop` `fading[]` `hoverFaceId` | 当前组 `{kind:'face'|'tattoo', id, faces, age, resumeAlpha?}`、淡入进度、弹出缩放、正在淡出的旧组、上一帧光标下的面 |
| `gesture` `waveSide` `armRigs` `headPivot` `gxf` | 小动画状态 `{active, mode, headTilt, raiseL/R, wristL/R, fingersL/R[5]}`；单手招手侧；两侧手臂的肘 / 腕 / 五指 MCP 关节与手掌轴；`gxf` 是 `buildGestureTransforms()` 每帧算出的旋转参数（头、两侧 raise / wrist、五指 c/s/轴 / J） |
| `dotArmSide` `dotHandFlag` `dotFinger` `dotHeadFlag` | 点阵的小动画分类：哪一侧手臂（±1）、是否手部、哪根手指（`phalanxL/R1..14` → 1..5）、是否头骨 / 牙齿 |
| `grainPattern` `backdrop` `dust` `gardenEllipse` | 资源；`gardenEllipse` 为第一层级隐形椭圆（`computeGardenEllipse` 结果，调试 / 验证用） |
| `detailOpen` `detailMix` `detailTattooId` | 第二层级叠加状态：`setDetailOpen(open, tattooId)` 清理指针命中 / 当前组并记录纹身下标；`update(dt)` 只以 `dt/0.34` 推进 `detailMix` 0→1（皮肤岛淡入）或 1→0（淡出），其余时间 / 视角 / 呼吸 / 手势全部照第一层级原逻辑运行 |
| `calm` | reduced-motion / `?static`：关掉待机、开场波、浮尘、跟随 |

**方法**

| 方法 | 说明 |
|---|---|
| `setPointer(x,y,inside)` / `setCalm(flag)` | 写入指针 / 静态模式 |
| `rotateBy(dx,dy)` | 拖动转身：`baseYaw += dx·0.008`；`basePitch = clamp(basePitch + dy·0.0035, ±0.34)` |
| `computeSpreadDeg(aspect, pose)`（模块函数） | `t = smoothstep(0.58, 1.18, aspect)`；返回 `8 + (45−8)·t` → 桌面 / 横屏 45°，窄竖屏收拢到 8° |
| `buildGeometry(spreadDeg)` | 用 `poseCfg = {...cfg, pose:{...pose, spreadDeg, maxSpreadDeg: cfg.pose.spreadDeg}}` 重建 `skeleton` / `mesh` / `tattooMap` / 投影缓存 / 点桶 / `dotScr`；重置 `active/fading` 并回调 `onSkinChange(false, null)`；从 `skeleton.bounds` 算 `figW/figH/pivotX/pivotY` |
| `resize(view)` | 先按 `aspect = w/h` 算 `spread = computeSpreadDeg(...)`；若与当前 `spreadDeg` 差 >0.5° → `buildGeometry(spread)`；`s = min(h·hFill/figH, w·widthFill/figW)`（矮窗口 `h<560` 用 `hFill=0.72`、`centerY=0.45`）；`cx = w/2 − pivotX·s`、`cy = h·cyFrac`、`focal = s·camDist`、`gateRadius = activationRadius·s`；`gardenEllipse = computeGardenEllipse(w,h,s,cx,cy,spread)`；重建 backdrop（含秘密花园） |
| `updateGesture()` | 小动画状态机（ToBeRevised 7）：`t=time−firstDelay`，`u=t%period`，`u<duration` 才 active；`p=u/duration`，`lift = smoothstep(0,.2,p)·(1−smoothstep(.82,1,p))`；窄屏（`spreadDeg < minWaveSpreadDeg`）统一 `mode='tilt'`，`headTilt = sin(hold·2π)·(headTiltDeg+1.5)·lift`；宽屏按 `cycle=floor(t/period)` 取 `sequence[cycle % len]`：`wave` 只抬 `waveArm` 侧（`raise = side·(raiseDeg·lift + waveDeg·sin(phase)·oscGate)`、`wrist = side·wristDeg·sin(phase−.9)·oscGate`、`headTilt = −side·headTiltDeg·lift`）；`peace/rock` 双臂 `raiseL = +(doubleRaiseDeg·lift + bob)`、`raiseR = −(…)`，`wristL = wig / wristR = −wig`，`fingersL/R = fingerPoses[mode] × env`，`headTilt` 左右轻歪；`calm` / `!enabled` 全部归零 |
| `buildGestureTransforms()` | 把 `gesture` 角度转成每帧旋转参数 `gxf = { cH, sH, sides: { 1, -1 } }`：每侧 `cG/sG/cHand/sHand/cWr/sWr`、`elbowX/Y`、旋转后的腕点 `wristRX/RY`、`fingers[1..5] = { c,s,Jx,Jy,Jz, ax,ay,az }`（角度 `side·deg`，绕 MCP 与手掌法线轴）；`projectMesh` 开头调用，`drawDots` 复用 |
| `update(dt)` | 时间；`yaw = baseYaw + sin(t·0.21)·0.075 + followYaw`、`pitch = clamp(basePitch + sin(t·0.17)·0.016 + followPitch, ±0.45)`；结尾 `updateGesture()`；目标跟随 `clamp((ptr.x−cx)/(w/2),−1,1)·0.10` / `clamp((ptr.y−cy)/(h/2),−1,1)·0.042`，平滑 `1−exp(−5.2·dt)`；`breathe = 1 + sin(t·0.40)·0.0032`；`bobPx = sin(t·0.52)·0.006·s` |
| `projectMesh()` | 见 0.1 / 0.2；开头 `buildGestureTransforms()`；对 `head` 顶点/法线绕颈根歪头；对两侧 `handL/handR` 顶点与法线：先按 `vertexFinger/faceFinger` 绕对应手指 MCP 的掌面法线轴旋转（`rotAxisPoint / rotAxisVec`），再绕肘、绕腕旋转；对 `armL/armR` 顶点/法线按 `armForearmWeight` 绕肘混合旋转；再 `facing = n·(camera−centroid)/|…|`；`front = facing > 0.004`；`faceZ = mz`；`faceShade` = 面朝向色调：`0.05 + 0.76·clamp((lambert−0.5)·1.3+0.5) + 0.12·frontness + 0.07·up + jitter(±facetJitter)` |
| `drawDots(ctx)` | 见下 |
| `drawDust(ctx)` | 极淡白点，上浮 + 摆动 + 闪烁；开场 2s 淡入；`calm` 跳过 |
| `isOverSkeleton()` | 遍历 `dotScrX/Y`，阈值 `R = gateRadius + dots.radius·s·0.9` ≈ 桌面 23px（A-pose 下 s≈420） |
| `pickFace(px,py)` | 遍历 `faceFront`，AABB 预筛 → `pointInTri` → 取 `faceZ` 最大者 |
| `updateSelection(dt)` | 见下 |
| `skinColor(tone,hueMix,chromaMul)` | `facetLch` → `oklchToRgb`：明度只由 tone 决定，色相由 hueMix、彩度由 chromaMul 决定 |
| `paintFaceBase(ctx,id,withGlow)` | 单面底色：分面着色 + 很轻渐变 + 颗粒 + 内缘高光；`withGlow=false` 时不加 `shadowBlur`（多面组已统一柔光） |
| `paintFaceInk(ctx,id,design)` | 把纹身墨稿按 `faceUV[id]`（源像素三角形 → 屏幕三角形）求仿射矩阵，`clip()` 到三角面后 `transform()` + `drawImage()` |
| `drawGroup(ctx,group,alpha,scale,withGlow)` | 过滤正面 → 绕组重心弹出缩放 → 单面 `paintFaceBase(...,withGlow)`；多面且 `withGlow` 时一次组合路径柔光 + 逐面 `paintFaceBase(false)`；淡出组 `withGlow=false` 直接逐面底色；纹身组再逐面 `paintFaceInk` |
| `getActiveTattoo()` / `tattooUnderPointer()` | 当前激活的纹身定义 / 无门限的极快点击兜底（`pickFace` → `faceToTattoo`） |
| `drawDetailSkin(ctx)` | **第二层级叠加皮肤**（ToBeRevised 第三步 1.2）：取 `tattooNeighborhoods[detailTattooId].all`（核心 + 相邻两圈：蝶 24 / 荆棘 34 / 鱼群 46 面），只保留 `faceFront` 并按 `faceZ` 由远到近排序；在当前投影坐标原位画一次组合柔光 + 平均肤色垫底，再逐面 `paintFaceBase`（分面 / 渐变 / 颗粒 / 内缘高光），最后先铺完所有面再给核心纹身面 `paintFaceInk` 贴墨稿；不做居中 / 缩放 / 旋转 / 平移，跟随第一层级骷髅一起动 |
| `eyeLayout` / `eyeHover` / `eyeAlpha` | 第五步眼眶眼睛状态：`draw()` 在 `projectMesh()` 后 `computeEyeLayout(this)`；`updateSelection` 里 `eyeAtPoint(ptr)` 判断悬停并让 `eyeAlpha` 约 0.18s 淡入 / 0.2s 淡出；悬停眼睛时跳过皮肤命中（`hoverFaceId=-1`、`nextGroup=null`）；`eyeUnderPointer()` 供点击判断；`setEyeHover(on)` 通过 `onEyeChange` 切指针 |
| `draw(ctx)` | `projectMesh` → `computeEyeLayout` → backdrop → dust → 始终按原逻辑 `drawDots`（第一层级骷髅不消失、不改动）→ 若 `detailMix>0.001` 以 alpha=mix 在骷髅身上原位叠加 `drawDetailSkin` → 第一层级（`!detailOpen && detailMix<=0.001`）才 `updateSelection` → 淡出组（`this.drawGroup`）→ 当前组 → `drawEyes(ctx, this)`（眼睛画在点阵与皮肤之上）；第二层级打开时 `setEyeHover(false)` 并让 `eyeAlpha` 淡出；按 `activeAlpha>0.3` 与 `active.kind` 触发 `onSkinChange(skinOn, tattooId)` |
| `getDebug()` | 给 `?debug` 面板（含 `spread`、`yawDeg`、`tattoo`） |

**`drawDots` 的流程（每颗点）**

1. 开场：`p = (time − delay)/intro.fade`，`appear = smoothstep(0,1,p)`；`calm` 恒为 1。
1b. **小动画（仅 `gxf` 非空）**：`dotHeadFlag` 的点 / 法线绕颈根 rotateZ(`headTilt`)；`dotArmSide` 为 ±1 的点：手部点先按 `dotFinger` 绕对应 MCP 轴做 `rotAxisPoint/rotAxisVec` 手指旋转 → 绕肘 → 绕腕（法线按 `raise+wrist`）；`ulna/radius` 小臂点只绕肘。与皮肤顶点 / 法线完全同一套变换，保证悬停对齐。
2. 位置与法线：绕 y yaw → 绕 x pitch（位置先乘呼吸）。
3. 朝向：`facing = n_view · (camera − p)/|…|`；小于 `dots.faceCull` 剔除；`edge = smoothstep(0.02, 0.26, facing)`。
4. `shade = clamp(n_view · L, 0, 1)`。
5. `alpha = lerp(0.34, 0.96, 0.24 + 0.76·shade) · edge · appear · d.a`，压到 ≤1；小于 0.02 跳过。
6. `r = 0.0052 · (0.70 + 0.46·shade) · d.r · (0.55 + 0.45·appear) · k`（`k = focal/(camDist−z2)`）。
7. **流动（仅 `!calm`）**：用视图坐标 `(x1, y2)` 计算三组行波
   `p1=(0.8x1+0.6y2)·k`, `p2=(−0.34x1+0.94y2)·1.23k`, `p3=(0.93x1−0.37y2)·1.62k`（`k = 7.4 / wavelength`），
   取 `s1=sin(p1+t·1.02)`, `c1=cos(p1−t·0.84)`, `s2=sin(p2+t·0.76)`, `s3=sin(p3−t·1.46)`, `c3=cos(p3+t·1.18)`；
   位移 `fx = 0.72s2+0.32s3+0.16c1`, `fy = 0.72c1+0.32s1+0.16c3`，
   `sx += fx·amp·flowGain·k`, `sy −= fy·amp·flowGain·k`；
   流光 `wave = 0.5+0.34c1+0.16s2`，`waveN = 2·wave−1`，`alpha *= 1+shimmer·waveN`，`rad *= 1+shimmer·0.55·waveN`。
8. 按 `floor(alpha·10)` 放进桶；可见点（`appear>0.5 && alpha>0.12`）记录**流动后**屏幕坐标 `sx,sy`。
9. 每个非空桶一次 `beginPath` + 每颗点 `moveTo/arc` → 一次 `fill`。

**`updateSelection(dt)`**（第二步更新）
1. 若光标在画布内：先看 `hoverFaceId` 是否仍在它的投影三角形内（粘滞防抖）；`isOverSkeleton()` 门限内 → `pickFace()`。
   门限外时仍允许 `pickFace()` 命中带纹身的面（纹身整片免门限）；普通面在门限外会被清掉。
2. 目标组：`faceToTattoo[hoverFace] >= 0` → `{kind:'tattoo', id, faces: tattooFaces[id]}`；否则 `{kind:'face', id, faces:[id]}`。
   同一纹身内换三角面时 `kind/id` 不变 → 不会重新淡入。
3. 切换时旧组（带 `faces`）推入 `fading`（最多 `maxFadeGroups=32` 组，超出丢最旧的）；旧组按 `dt / fadeOut`（1.0s）线性淡出到 `alpha≤0.006` 移除（ToBeRevised 5.1）。新组 `age=0`，0.15s 淡入 + `popScale→1` 弹出（按组重心整体缩放）；若目标组正在 `fading` 里，则从当前 `alpha` 接着亮起（`resumeAlpha`，不再弹）。
4. 淡出阶段 `drawGroup(..., withGlow=false)`：残影不画 `shadowBlur`，只有当前激活面 / 纹身组保留外发光。
5. `active.kind==='tattoo'` 且 `activeAlpha>0.3` 时 `onSkinChange(true, tattooId)`，否则 `(true, null)` / `(false, null)`；`main.js` 据此切换光标、底部纹身标签与隐藏提示。

**`drawTriangle` 已拆成 `paintFaceBase` / `paintFaceInk` / `drawGroup`**：分面着色（ToBeRevised 3）——
1. `lch = facetLch(tone, faceHueMix[id], faceChromaMul[id], S)`；`facet = shadeC(oklchToRgb(lch.L,lch.C,lch.H))`；深度提示 `depthMul = 0.88 + 0.12·clamp((faceZ+0.16)/0.32,0,1)`（每面取色，低多边形分面感）。
2. 面内只留很轻的渐变（同色相）：`loC = oklch(L−0.055, C×1.06, H)`、`hiC = oklch(min(1,L+0.05), C×0.8, H)`，
   沿屏幕光照方向 `loC → facet(0.55) → hiC`；立体感来自面与面之间的色调差（低多边形着色），色相来自 faceHueMix。
3. 单面柔光 `shadowColor = rgba(facet, 0.34+0.22·tone)`、`shadowBlur = glow·(0.78+0.30·tone)`；多面组用平均肉色做一次组合路径 `shadowBlur = glow·0.95`，随后每面 `withGlow=false`。
4. 剪裁叠皮肤颗粒（`alpha·grain·(0.7+0.3·tone)`）；内缘高光 `edge·(0.45+0.8·tone)`、`lineWidth 1.45+0.3·tone`。
5. 纹身组再对可见面调用 `paintFaceInk()`（先铺完全部肉色底，再逐面裁剪贴墨稿 → 墨稿跨面连续）。

### 2.8 `src/main.js`（874 行）

- 启动：取 `#stage` `#navAbout` `#navWork` `#about` `#detail` `#debug` 等；建 `TattooScene`（`onSkinChange` 只同步 `.is-skin/.is-tattoo` 与 `body.is-tattoo`；`onEyeChange` 同步 `#stage.is-eye` 光标）；`setCalm`；建皮肤颗粒 pattern；`preloadTattooArt()` 预加载三张墨稿 PNG；`resize()` 里额外写 CSS 变量：`--skull-center-x = scene.gardenEllipse.cx`（Aqua 对齐骷髅中轴）、`--nav-about-x` / `--nav-work-x`（用椭圆与屏幕上边缘交点求中点：`half = rx·√(1−(cy/ry)²)`，`sideOffset = max(half/2, 76) × 1.12`；椭圆顶在屏幕内时改用导航高度处的椭圆半宽）；
- `resize()`：`dpr = min(2, devicePixelRatio)`；canvas 物理尺寸 ×dpr；`ctx.setTransform`；`scene.resize(view)`。
- 指针（重写）：`pointerdown` 记录起点并 capture、显示皮肤；`pointermove` 移动超过 6px 进入 `dragging` → 暂停悬停显形并 `scene.rotateBy(dx,dy)`；否则继续悬停；`pointerup` 若没拖动 → `clickHandler()`（取 `getActiveTattoo() || tattooUnderPointer()` 打开详情），触屏抬手清指针、鼠标恢复悬停；`pointercancel/pointerleave/blur` 清理；鼠标只响应左键。
- 键盘：← / → / ↑ / ↓ 调 `scene.rotateBy`；Esc 关闭详情；详情层打开时忽略方向键。
- 主页导航 / About 层（ToBeRevised 微调）：底部 `#hint` / `#turnHint` / `#tattooTag` 提示与点击 CTA 全部移除；`openAbout()` 显示 `#about`（`body.is-about` + rAF `is-open`，焦点到关闭按钮、清指针、`navAbout` 设 `aria-expanded=true` / `aria-current=page`），`closeAbout()` 380ms 后 hidden；`navAbout` 点击切换，`navWork` 点击关闭 About 回主页面并移除指针悬停，`#about [data-about-close]` / Esc 关闭；`openTattooDetail` 若 About 开着先关；About 打开时方向键不再转动骷髅；导航按钮为真 `<button>`，中间 Aqua 为不可点击 `<span>`。
- 详情层（Task 第三步）：`clickHandler` 先判断 `scene.eyeUnderPointer()` 命中则 `openAbout()`，否则再走纹身点击；`drawDetailArt(tattoo)` 清空 `#detailArt` 透明画布后只画墨稿（不再填渐变 / 颗粒，背景直接透出纹身卡的粉紫渐变）；`openTattooDetail(tattoo)` 从 `getWork(tattoo.workKey)` 取作品，填左上纹身卡（编号 / 英文名顶部行已移除，只填名称 / 一句话 / 位置 / 图案）与右栏作品介绍（DOM 逐段 `textContent` 防注入），切 `is-pending`、重置右栏滚动、`buildMediaShow(work)` 重建左下影像相册、加 `is-open` / `body.is-detail`、`scene.setDetailOpen(true, tattoo.id)`、在 rAF 里 `startMediaShow()` 启动首张；打开时会按需启动 `startDetailReveal()`（`DetailReveal`，非 `?static` / 非 reduced-motion）：测量三个模块矩形 → 三角面 canvas 动画 → `onForming` 加 `is-reveal-forming`、`onText` 加 `is-reveal-text` 并启动媒体 / 聚焦关闭按钮、`onDone` 清理 classes；`finishDetailRevealNow()` 在 resize 时直接完成；`closeTattooDetail()` 先 `detailReveal.cancel()` 清理转场、再 `stopMediaShow()` 清计时器并暂停视频，再移除 `is-open` / `body.is-detail`、`scene.setDetailOpen(false)`，500ms 后 `hidden`；点 `[data-close]`（桌面背景 / 右栏 × / 返回）或 Esc 关闭。
- 作品影像回忆相册（Task 第三步第 2 条）：`IMAGE_SLIDE_MS=4800`；`buildMediaShow(work)` 按 `work.media` 生成 `.mediaSlide`（image 或 video+poster）与圆点；`startMediaShow()` 激活第 1 张并 `activateMediaSlide(0)`；`activateMediaSlide(i)` 图片 `scheduleAuto(4800)`，视频懒加载 `video.src`、静音播放（`muted/playsinline`）、按 `item.startAt` 先 seek 再播（PV 跳过片头黑场 18s）、监听 `ended → goToMedia(+1)`、`error` 跳过、`loadedmetadata` 设 `duration+3.2s` 安全超时、播放被拒后退回 6s 自动翻页；`goToMedia(target, dir)` 旧页加 `.is-leaving-left/right`、新页用无过渡先放外侧再 `.is-active`（CSS 过渡 0.58s 左/右滑），600ms 后解锁；`onMediaVideoEnded/Error`、`updateMediaUI()`（只更新左下进度圆点 active / aria-selected 与 `has-video` / `is-single`）；手动翻页：`mediaCard` 上 `wheel`（passive:false，累计 ≥16、560ms 防抖、preventDefault）、圆点 `[data-media-dot]`、`mediaViewport` 聚焦时 ←/→、触屏 pointer 左右滑（38px）；空 media 时 `mediaCard.is-empty` 显示无文字图片图标占位。调试可看 `window.__mediaState`。
- 主循环：`dt = clamp(…, 0.001, 0.05)`；`scene.update` + `scene.draw`；`?debug` 每 12 帧更新；暴露 `window.__scene` / `__CONFIG` / `__TATTOOS` / `__openTattooDetail`。

### 2.9 `src/style.css`（952 行）

- 原有：舞台全屏、`touch-action:none`；`.is-skin` 隐藏系统光标；`#debug`；560px 以下缩小；`prefers-reduced-motion` 关动画。
- 新增：`.is-skin.is-tattoo` 显示 pointer；`#stage.is-eye` 显示 pointer（悬停眼眶眼睛）；顶部 `#siteNav`（fixed 顶部，三个绝对定位元素各自 `left` + `translateX(-50%)`：Aqua 用 `--skull-center-x` 对齐骷髅中轴，About Me / Work 用 `--nav-about-x` / `--nav-work-x` 放在 Aqua 与椭圆-屏幕上边缘交点的中点；按钮常驻下划线 `text-decoration:underline`（offset 4px，hover/当前页下划线变亮），hover/focus 变色，`body.is-detail` 隐藏，`pointer-events:none` 容器 + 按钮 `auto`；≤560px 时 `top: clamp(14px, 4.4vh, 42px)` 落入椭圆暗区）；`.about` 层（`z-index:15` 在导航下方，backdrop 模糊压暗、浅灰直角面板、淡入上浮、关闭按钮）；**第二层级 `.detail`**（按 `排版参考3.png`）：`--paper #d5d4d0` / `--ink #141414`；中心保留主页面背景（`detail__backdrop` 极淡、点击关闭）；左侧 `.detail__left`（宽 31vw，min 330 / max 640，`pointer-events:none`，上下 `space-between`，整体左滑入）内两张直角浮动卡，底色统一为墨稿画布同款粉紫渐变加透明 + `backdrop-blur`：上方 `.tattooCard` 右对齐（宽度 `calc(100% * 2 / 3)`、左边缘右收 1/3，整体 `margin-top: calc(100vh / 15)` 下移约 1/15 屏幕高度；高度同步紧凑至约 2/3，1440×900 约 255×240；去掉顶部 `.tattooCard__head`，墨稿区无边框 / 背景 / 阴影，透明 canvas 只画墨迹透出卡片粉紫透明渐变（alpha 0.52–0.62 + 墨稿区柔和径向提亮 + `backdrop-filter: blur(12px) saturate(1.22)`；`paintDetailArt` 先用 Canvas shadowBlur 沿墨迹 alpha 铺浅色柔光再叠两次黑墨，无矩形边界且保证黑墨在透明底上始终清晰）；`tattooArt.js` 暴露 `onTattooArtReady(key, cb)`，墨稿异步加载完成后回调重绘 `#detailArt`，防止快速打开详情时停在空白画布，`tattooCard__art` 放大到 `clamp(108px,14.5vh,138px)`、标题/行/元信息收紧）与下方 `.mediaCard`（保持 383/293 比例大小位置，底色与右栏统一 `var(--paper)`，padding 0 + `.mediaCard__viewport` `inset:4px` 窄纸色边框、`.mediaSlide` 绝对叠放，`.is-active` / `.is-leaving-left/right` 滑出过渡 0.58s，媒体 `object-fit:contain` 不裁剪可留黑边；只保留左下角 `.mediaCard__dots` 白色进度圆点，无任何文字 / 箭头 / 声音按钮；`.is-empty` 显示无文字图标）；右侧 `.workPanel` 整栏贴右满高浅灰（31vw，min330/max640，内部滚动）；`body.is-detail` 隐藏首页提示 / 标签等 UI（主页左上 `#brand` 已移除）；`≤1180px` 左栏 32vw；`≤900px` 变为整页浅色上下堆叠滚动（`.detail__left` static 纵向、双卡满宽、`.tattooCard` 恢复 `width:auto`、`margin-top:0` 与舒展字号、关闭按钮 fixed 右上）。

### 2.10 `scripts/check.mjs`（359 行）

1. 点阵：有限值、法线归一、`delay ≥ 0`；包围盒在高 1.5–2.6 / 宽 1.0–3.6 范围内（45° + 肘弯为高 1.86 × 宽 2.37）；`pivotY = (minY+maxY)/2` 供覆盖率投影用。
2. **解剖清单**：基于 `anatomy` 与点 `tag` 检查：肋骨 12 对（`rib1..12`）且真 / 假 / 浮计数正确、肋软骨 10 对、胸骨三部分、颈椎 7（可见 `cervical4..7`）、胸椎 12（`thoracic1` 可见）、腰椎 5、骶骨 / 尾骨、牙列上 16 + 下 16、锁骨 / 肩胛骨、肱骨 / 尺 / 桡、腕骨 8×2、掌骨 5×2、指骨 14×2、髋骨 2（髋臼 / 闭孔 / 髂嵴）。
3. 网格：法线单位化、面积 > 1e-5、七个 part 齐全；打印面数。
4. **纹身映射与资源**：`buildTattooMap(mesh)`；断言蝶 10 面 / 荆棘 13 面 / 鱼群 20 面、`faceUV` 长度 6 且有限、一个面不会分给两个纹身；`src/content/art/{butterfly,thorns,fish}.png` 存在且大小正常。
5. **彩色分面皮肤**（ToBeRevised 5）：对 tone 0 / .25 / .5 / .75 / 1 × hueMix 0..1 × chromaMul 0.78/1/1.22 计算色板颜色的相对亮度：同一 tone 下亮度差 ≤ 0.05、灰度随 tone 严格递增、冷端蓝紫（B>R）/ 暖端粉（R>B）。
6. 覆盖率：姿态 `[0,0]`、`[±0.17, ±0.05]`、`[π,0]`、`[π,0.05]` 严格 0.4%；`[±π/2, 0.03]` 正侧面轮廓极窄，阈值 1%（实测约 0.6% 漏点）。


### 2.11 `src/content/tattoos.js`（214 行）— 纹身数据与映射

- `TATTOOS[3]`：`key / no / name / en / location / pattern / line / work / workNote / w / h / bounds / margin / accept(f, orig) / toUV(x,y,z)`。
  - 蝶：`part==='torso'` 且面在背面（`centroid z < -0.04`）；UV 取模型 `x,y`（x 轴翻转：转身 180° 后屏幕镜像，让海浪翅在观众左、蛛网翅在右）；bounds x ±0.135、y 0.32–0.49、margin 0.15。
  - 荆棘：`part==='armL'`、自然下垂坐标 `y 0.16–0.36`、外侧偏前（`x - cx > 0.02 && f.nz > -0.05`）；UV `u = z - armCenterAt(y).cz` ∈ [0.018, 0.112]；margin 0.12。
  - 鱼群：`part==='armL'`、`y -0.09–0.12`、前侧（`z - cz > 0.025`）；UV `u = x - armCenterAt(y).cx` ∈ [−0.08, 0.08]；margin 0.1。
- `buildTattooMap(mesh)`：遍历每个面 × 三个纹身，`accept` 通过后把 a/b/c 三个顶点经 `origVertices` → `toUV()` 变成墨稿像素三角形；质心落在 `[−m, W+m] × [−m, H+m]`（`m = margin`）才归入；写入 `faceToTattoo[id] / faceUV[id] / tattooFaces[ti]`。


### 2.11b `src/content/works.js`（66 行）— 作品介绍文案 + 影像配置（Task 第三步）

- `WORKS.flutter`：《Flutter(蜉蝣)》Controller-based game · Spring 2026 · Joy-Con motion-controlled game · 5 段英文介绍（照录 `ref-tattoo/作品介绍.md`）。
- `WORKS.ocean`：《Ocean's breath》Interactive sound installation · Autumn 2026 · Cross-media interactive sound installation · 3 段介绍。
- `WORKS.pending`：第三件作品占位（`pending: true`），`getWork(key)` 返回对应作品或占位。
- `buildTattooNeighbors(mesh, tattooMap)`：按网格共边拓扑 BFS 两轮，返回每个纹身的 `core / ring1 / ring2 / ring(合并) / all`；蝶 10+6+8、荆棘 13+9+12、鱼群 20+12+14。
- 纹身 → 作品映射在 `tattoos.js` 的 `workKey`：`butterfly → flutter`、`fish → ocean`、`thorns → pending`。

### 2.12 `src/content/tattooArt.js`（51 行）+ `src/content/art/*.png` — 真实纹身墨稿

ToBeRevised 6 起，墨稿不再是程序化简化图案，而是从 `ref-tattoo/MyTattoos` 参考图 / 手稿提取的透明墨迹 PNG：

| 文件 | 尺寸 | 来源 | 提取要点 |
|---|---|---|---|
| `art/butterfly.png` | 692×435 | `蝴蝶 上身.jpg`（真实纹身近照） | 局部背景高斯模糊归一化算墨迹比例；`alpha = clamp((ratio−0.18)/0.48)`；3×3 中值压掉 1px 发丝；连通域去小噪点 / 细长杂线（`maxDist<2.2 && elong>6` 删除）；裁到包围盒后 alpha `(A−0.04)×1.34` 加强墨色（近黑 [21,15,15]）。 |
| `art/thorns.png` | 263×560 | `荆棘 稿子.jpg`（炭笔手稿） | 白纸亮度归一化；按 `R−G` 压掉粉红辅助线（深色笔画保留）；连通域去底部手写 / 顶部杂点 / 淡辅助线；alpha `(A−0.06)×1.4`；炭墨 [25,21,22]。 |
| `art/fish.png` | 320×420 | `鱼群 稿子.jpg`（三窗彩稿） | 行投影找到窗框底边并裁掉手写；`alpha` 基于最小通道亮度（同时抓石墨与淡蓝铅笔）；连通域去噪；按源图 `(B−R)/55` 给墨迹染色：石墨 [21,18,20] ↔ 深蓝 [25,37,74]，整体再 ×0.85；alpha `power(A,0.72)×1.16` 提亮左窗细线。 |

- `TATTOO_ART_SIZE`：`butterfly {692,435}`、`thorns {263,560}`、`fish {320,420}`。
  画布长宽比与模型 `bounds` 不同时，提取时按 **contain 居中 + 透明留白** 放入画布（`fit_pad` 0.01 / 0.025 / 0.025），
  所以纹身不会被拉伸；`content/tattoos.js` 的模型 bounds 与 UV 映射完全不需要改。
- `ASSET_URLS`：`new URL('./art/xxx.png', import.meta.url).href` —— Vite dev / build 都会把 PNG 当静态资源处理并输出到 `dist/assets/`。
- `getTattooArt(key)`：首次调用创建离屏 canvas（= 墨稿尺寸）、发起 `Image` 加载，onload 后 `clearRect` + `drawImage` 画入；
  返回同一 canvas，scene 的 `paintFaceInk` / 详情层 `drawDetailArt` 始终同步读取。`preloadTattooArt()` 遍历三个 key 提前触发加载。
- 不在 Node 自检里真正解码 PNG（`scripts/check.mjs` 只检查文件存在与大小），`getTattooArt` 在无 `document` 的 Node 里返回 null。

---

## 3. 关键公式与不变量

**① 自适应缩放（按当前姿态的包围盒自动拟合）**

```
aspect = h / w?  （代码里是 view.w / view.h）
spreadDeg = lerp(8°, 45°, smoothstep(0.58, 1.18, w/h))       // 桌面/横屏 45°，窄竖屏收拢
buildGeometry(spreadDeg) → dots 包围盒 (minX..maxX, minY..maxY)
figW = maxX − minX ; figH = maxY − minY ; pivotX = (minX+maxX)/2 ; pivotY = (minY+maxY)/2
矮窗口判断：h < 560 → hFill=0.72, cyFrac=0.45；否则 hFill=0.87, cyFrac=0.475
s = min(h·hFill / figH, w·widthFill(0.95) / figW)             // 模型单位 → CSS px
cx = w/2 − pivotX·s ; cy = h·cyFrac ; focal = s·camDist (5.0)
```

45° + 肘弯 @ 1440×900：`figW ≈ 2.37, figH ≈ 1.86, pivotY ≈ +0.127` → `s ≈ 420`，骨架约 783px 高 × 996px 宽（手向观众弯出，z 最深 0.61）；
竖屏 390×844（8°，肘弯同步收拢）：`figW ≈ 1.32, figH ≈ 2.11, pivotY ≈ +0.005` → `s ≈ 282`，骨架约 593px 高 × 370px 宽。

**② 旋转 + 透视**

```
yy = (y − pivotY) · breathe            // pivotY = 点阵包围盒中心
x1 = x·cosY + z·sinY ; z1 = −x·sinY + z·cosY
y2 = yy·cosP − z1·sinP ; z2 = yy·sinP + z1·cosP
k  = focal / (camDist − z2)
sx = cx + x1·k ; sy = cy + bobPx − y2·k
```

**③ 朝向与明暗**

```
facing = n_view · (camera − p) / |camera − p|      // < faceCull 剔除；edgeFade 用 smoothstep
shade  = clamp(n_view · L, 0, 1)                  // L = normalize(−0.42, 0.58, 0.70)
```

**④ 触发门限**：`R = activationRadius·s + dots.radius·s·0.9`；仅当 `min|pointer − visibleDotScreen| ≤ R` 才选面。光标还必须在某块正面皮肤三角面的投影内。

**⑤ 确定性**：所有形状来自 `seed = 20251219` + 各部位固定偏移；`faces[i].id` 与 `dots[i]` 顺序永远固定。

**⑥ 选中粘滞**：边界处两候选面同时包含光标时保留当前面；只在 `nextId !== curId` 时切换 → 不会抖动。

**⑦ 覆盖不变量**：任何正面骨骼点都被至少一个正面皮肤三角面盖住（`npm run check`，0 漏）。

**⑧ 正位遮挡约定**：无 z-buffer；被遮挡部位不生成可见点（C1–C3、T2–T12、肩胛骨大部），但数量保留在 `anatomy`。

**⑨ 点阵流动**（`!calm` 时每颗点每帧）

```
t = time·speed ; k = 7.4 / wavelength
3 组行波 → fx, fy（约 -1.2..1.2）
sx += fx·amp·flowGain·k ; sy -= fy·amp·flowGain·k（y 分量取负）
wave = 0.5 + 0.34·cos(p1 - t·0.84) + 0.16·sin(p2 + t·0.76) ; waveN = 2·wave - 1
alpha *= 1 + shimmer·waveN ; rad *= 1 + shimmer·0.55·waveN
```

桌面 s≈420、amp 0.0068 时：位移 RMS ≈ 1.9px、峰值 ≈ 3.5px；头骨 / 牙齿（×0.62）RMS ≈ 1.2px、手（×0.78）≈ 1.5px。
第一轮曾用 amp 0.017 / shimmer 0.4（RMS ≈ 6px、alpha ±40%），观感像“扭动”过度，现已回调为轻微流动。

**⑩ 皮肤分面着色**（每个三角面一个色调，ToBeRevised 3）

```
lambert   = clamp(n_view · L, 0, 1)
lambertC  = clamp((lambert − 0.5) × 1.3 + 0.5, 0, 1)      // 拉开主光对比
frontness = clamp(nz_view, 0, 1) ; up = ny_view/2 + 0.5
tone      = clamp(0.05 + 0.76·lambertC + 0.12·frontness + 0.07·up + hash(i)·2·facetJitter, 0, 1)
depthMul  = 0.88 + 0.12·clamp((faceZ + 0.16)/0.32, 0, 1)
（颜色在 ToBeRevised 5 中改为 OKLCH 多色相生成，见 ⑭；tone → 明度 L 的单调关系不变）
```

正面胸口 tone≈0.81、侧胸≈0.57、手臂外侧面≈0.49、侧缘暗面≈0.15。

**⑭ 彩色分面皮肤（OKLCH，ToBeRevised 5）**

```
每个面固定（buildGeometry）：
  h1,h2  = hash01(…) ；wave = 0.5 + 0.5·sin(4.4·cx + 3.1·cy − 2.6·cz)
  coolWarm = clamp(0.5 − 0.42·nx + 0.12·ny, 0, 1)
  hueMix   = clamp(0.5 + (wave−0.5)·hueSpatial + (coolWarm−0.5)·hueNormal + (h1−0.5)·hueRandom, 0, 1)
  chromaMul = 1 + (h2−0.5)·2·chromaJitter
每帧每面：
  L = 5 段明度色标 lightnessStops 在 tone 处插值   // 0.34 / 0.52 / 0.70 / 0.865 / 0.955
  H = hueCool + hueMix·(hueWarm − hueCool)          // 258° 蓝紫 → 382°(22°) 粉
  C = chroma·chromaMul                               // 0.118 × (0.78..1.22)
  facet = oklchToRgb(L,C,H)（超色域只降 C，保持 L/H） × depthMul
  loC   = oklchToRgb(L−0.055, C×1.06, H) × depthMul
  hiC   = oklchToRgb(min(1,L+0.05), C×0.8, H) × depthMul
```

不变量：同一 tone 下，不同色相 / 彩度生成的 sRGB 颜色相对亮度差 ≤ 0.05；灰度随 tone 严格递增 →
去掉色相后仍是原来的 poly 明暗；色相只在蓝紫 ↔ 粉之间变化（不出现绿 / 黄）。

**⑮ 每 10 秒小动画（ToBeRevised 7：招手 / 双手比耶 / 双手比🤘）**

```
t = time − firstDelay ; u = t mod period ; p = u / duration （u < duration 才 active）
lift = smoothstep(0, .2, p) · (1 − smoothstep(.82, 1, p))
mode = sequence[ floor(t / period) % sequence.length ]       // ['wave','peace','rock']
窄屏（spreadDeg < minWaveSpreadDeg）：mode='tilt'，双臂 / 手指归零，
  headTilt = sin(clamp((p−.2)/.62,0,1)·2π) · (headTiltDeg + 1.5) · lift
wave：side = waveArm==='armL' ? +1 : −1
  phase = (p−.18)·duration·TAU·waveHz ; oscGate = smoothstep(.08,.3,p)·(1−smoothstep(.8,.96,p))
  raise_side = side·(raiseDeg·lift + waveDeg·sin(phase)·oscGate)
  wrist_side = side·wristDeg·sin(phase−.9)·oscGate ; headTilt = −side·headTiltDeg·lift
peace / rock：
  phase = (p−.15)·duration·TAU·1.5 ; gate = smoothstep(.06,.26,p)·(1−smoothstep(.78,.95,p))
  bob = doubleBobDeg·sin(phase)·gate ; wig = doubleWristDeg·sin(phase+1.2)·gate
  raiseL = +(doubleRaiseDeg·lift + bob) ; raiseR = −(raiseL)
  wristL = wig ; wristR = −wig ; fingersL/R[1..5] = fingerPoses[mode][1..5] · env
  env = smoothstep(.04,.2,p)·(1−smoothstep(.8,.96,p))
  headTilt = sin(clamp((p−.2)/.62,0,1)·2π + (mode==='rock'?π:0)) · doubleHeadTiltDeg · lift
	fingerPoses.peace = [-118, 14, -14, 154, 158]   // 拇指折、食/中 V、无名/小指折
	fingerPoses.rock  = [-116,  8, 152, 154, -10]   // 拇指折、中/无名折、食/小指伸
```

运行时旋转（模型空间）：
- 头：`p' = Rz(p; headPivot, headTilt)`（点阵 skull/teeth + 网格 head）。
- 手指：每指绕自己的 MCP 关节 `J` 与手掌法线轴 `a = normalize(poseForeVec([0,0,1], ap))` 旋转 `side·fingerDeg`：
  `p' = J + R(a, ang)(p − J)`（点、手指皮肤顶点、面法线同步；手指轴用 Rodrigues）。
- 手臂：两侧分别绕肘抬 `raise`（小臂点 / 皮肤按 `armForearmWeight` 混合；手部随肘）；
  手再绕旋转后的腕点 `wristPivot'` 转 `wrist`；手部法线按 `raise+wrist` 绕 z 转。
- 顺序：**手指旋转 → 绕肘 → 绕腕**，之后照常走 yaw/pitch 相机投影；`dotScrX/Y` 记录变换后的屏幕坐标。

---

## 4. “我想改 X” → 去哪

| 想要的效果 | 改哪里 |
|---|---|
| 骷髅占比更大 / 更小 | `config.camera.heightFill`（0.87）`widthFill`（0.95）；矮窗口 `shortHeightFill/shortCenterY`；模型尺寸与中心由包围盒自动算 |
| 骷髅居中偏上 / 下 | `config.camera.centerY`（0.475） |
| 手臂张开角度 | `config.pose.spreadDeg`（45，宽屏）；`minSpreadDeg`（8，窄竖屏）；`aspectLow/aspectHigh`（切换区间）；想所有屏幕统一 45° → 把 `minSpreadDeg` 也改成 45 |
| 肩部旋转支点 | `config.pose.shoulderX/shoulderY`（0.35 / 0.408） |
| 肘部前屈 / 内收 / 不对称 | `config.pose.elbowBendDeg`（32）`/ elbowInsetDeg`（22）`/ elbowAsymDeg`（3） |
| 肘关节位置 / 肘部皮肤过渡 | `config.pose.elbowX/Y/Z`；`core/armpose.js` 的 `ELBOW_BLEND_TOP/BOTTOM`（−0.20 / −0.34） |
| 透视夸张程度 | `config.camera.camDist`（5.0，越小越夸张） |
| 头骨点阵疏密 / 粗细 | `config.dots.skullSpacing`（0.0112）、`skull.js` 里 `addFrontGridLoft` 的 `r/a/jitter` |
| 牙齿疏密 / 明暗 | `config.dots.toothSpacing`（0.006）；`skull.js` `addDentalArch` 的 `rBase/alphaBase/heightScale/toothHalfW` |
| 眼眶大小 / 形状 / 眶内亮度 | `ORBIT`（rx/ry/exp/tilt）；`orbitInner` 的 `r/a` 与深度公式 |
| 梨状孔大小 / 形状 | `PYR` 与 `pyrHalf(y)` |
| 下颌形状 / 下巴 / 下颌角 | `MANDIBLE` 轮廓、`mandZ`、`rimR` |
| 肋骨对数 / 形状 / 倾斜 | `ribs.js` 的 `RIB_W/D/BCX/BCY`、`THORACIC_Y`、`ribEnd` 的 `θEnd` |
| 肋软骨 / 肋弓 | `SC_X/SC_Y`、`JOIN`、`addCartilage` 的 `radius/r/a` |
| 胸骨形状 / 明暗 | `manTop/manW/bodyW/xipW`、`addSternumDots` 的 `r/a`、`sternEdge` |
| 脊柱节数 / 隐藏哪些 | `spine.js` 的 `CERVICAL/LUMBAR`、`if (c.y > 0.603) continue`、T1 段 |
| 头骨 / 躯干整体点间距 | `config.dots.spacing`（0.0145）、`handSpacing`（0.0105） |
| 头骨 / 身体大小比例 | `config.dots.radius`（0.0052）；各部位传入的 `r` 倍率 |
| 手臂粗细 / 两骨间距 / 手 | `arms.js` 的 `shaft`、尺 / 桡控制点与 `radius`、`HAND` 局部坐标（`WX/WY/WZ`）、`carpals/meta/fingers` |
| 骨盆形状 / 缺口 / 骶骨孔 | `pelvis.js` 的 `HEMI`、`ACETABULUM/OBTURATOR/ILIUM_HOLE`、`FORAMINA`、`pelvisZ/sacrumZ` |
| 皮肤三角面大小 | `skin/mesh.js` 里 `addLoftPart` 的 `rows/cols`（躯干 16/16、头 11/12、颈 3/10）、`ARM_ROWS` 行数 / `cols=10`、`PALM_ROWS` / `FINGER_SKIN`/`cols` |
| 身材宽窄（皮肤） | `TORSO_ROWS / HEAD_ROWS / ARM_ROWS / PALM_ROWS / FINGER_SKIN`（改完跑 `npm run check`） |
| 皮肤触发范围 | `config.skin.activationRadius` |
| 皮肤淡入 / 淡出 / 拖尾 | `config.skin.fadeIn`（0.15s）、`fadeOut`（1.0s）、`popScale`、`maxFadeGroups`（32）；`scene.updateSelection` |
| 点阵流动幅度 / 流速 / 波长 | `config.flow.amp / speed / wavelength` |
| 流光强弱 / 行波配比 | `config.flow.shimmer / primary / secondary / ripple` |
| 不同部位的流动倍率 | `skeleton/index.js` 里 `flowGain` 规则 |
| 皮肤明度阶梯（灰度 poly 结构） | `config.colors.skin.lightnessStops`（5 段 OKLCH L：0.34 → 0.955） |
| 皮肤色相范围（蓝紫 ↔ 粉） | `config.colors.skin.hueCool`（258°）/ `hueWarm`（382°）；转换在 `core/color.js` |
| 皮肤彩度 / 每面彩度差 | `config.colors.skin.chroma`（0.118）、`config.skin.chromaJitter`（0.22） |
| 色相在面上的分布 | `config.skin.hueSpatial / hueNormal / hueRandom`；预计算在 `scene.buildGeometry()` |
| 面与面之间的明暗差异 | `config.skin.facetJitter`（0.09）；面色调公式在 `scene.projectMesh()`；面内渐变 / 光晕 / 边缘在 `scene.paintFaceBase()` |
| 皮肤颗粒 / 柔光 / 内缘高光 | `config.skin.grain / glow / edgeAlpha`、`config.colors.skin.edge`；`scene.paintFaceBase()` |
| 背景明暗 / 颗粒 | `scene/graphics.js` `makeBackdrop`；`config.colors.bg` |
| 秘密花园椭圆 / 花叶密度 / 纹样 | `src/scene/secretGarden.js`：`computeGardenEllipse`（`ru/rv/vc/1.018` 余量）与 `drawSecretGarden`（花簇数量、花型、配色常量、`fs` 缩放、reserved 区）；改完只需刷新 / resize 重建 `backdrop`；调试看 `__scene.gardenEllipse` |
| 浮尘 | `config.dust`；`scene.drawDust` |
| 小动画顺序 / 间隔 / 时长 | `config.gesture.sequence`（['wave','peace','rock']）、`period`、`firstDelay`、`duration`、`minWaveSpreadDeg` |
| 单臂招手幅度 / 频率 | `config.gesture.raiseDeg / waveDeg / waveHz / wristDeg / headTiltDeg / waveArm` |
| 双手比耶 / 比🤘 幅度 / 手指姿势 | `config.gesture.doubleRaiseDeg / doubleBobDeg / doubleWristDeg / doubleHeadTiltDeg / fingerPoses.peace / fingerPoses.rock`（每指角度，朝拇指侧为正） |
| 拖动转身灵敏度 / 俯仰范围 | `scene.rotateBy(dx,dy)`（`dx·0.008`、`dy·0.0035`、±0.34）、`update()` 的 `pitch` 钳制 ±0.45 |
| 纹身位置 / 大小 / 占哪些三角面 | `src/content/tattoos.js` 各纹身的 `bounds / margin / accept / toUV`（手臂用 `origVertices` + `armCenterAt` 局部坐标） |
| 纹身图案（墨稿） | 直接替换 `src/content/art/{butterfly,thorns,fish}.png`（透明底，尺寸需与 `tattooArt.js` 的 `TATTOO_ART_SIZE` 一致；推荐按参考图重新提取） |
| 纹身墨稿加载 / 预加载 | `src/content/tattooArt.js`：`TATTOO_ART_SIZE`、`ASSET_URLS`、`getTattooArt`、`preloadTattooArt`（main.js 启动时调用） |
| 纹身详情文字（左卡） | `src/content/tattoos.js` 各纹身 `no / name / en / location / pattern / line`；DOM 在 `index.html #detail .tattooCard`，填充在 `main.js openTattooDetail` |
| 作品介绍（右栏） | `src/content/works.js` 的 `WORKS`（category / title / year / type / roles / paragraphs）与 `works` 映射 `tattoos.js workKey`；DOM 在 `#detail .workPanel` |
| 左下影像回忆相册 | `works.js` 各作品 `media` 数组（type / src / poster / caption / startAt）；素材在 `public/media/flutter/`；自动间隔 `main.js IMAGE_SLIDE_MS`；样式 `style.css` `.mediaCard*` / `.mediaSlide*`；调试 `window.__mediaState` |
| 第二层级布局 / 配色 | `style.css` `.detail` / `.detail__left` / `.tattooCard*` / `.mediaCard*` / `.workPanel*`（`--paper` / `--ink`、浮动双卡位置尺寸、影像框 16/10、900px 断点堆叠）、`index.html #detail` |
| 第二层级转场（第六步 2） | `src/scene/detailReveal.js` `DetailReveal`；`main.js` `startDetailReveal / finishDetailRevealNow / clearDetailRevealClasses`；`style.css` 末尾 `.detail__reveal` + `.is-reveal-*` 规则；`index.html #detailReveal` |
| 眼眶幽灵眼睛（第五步） | `src/scene/eyes.js`（`EYE` 模型位置、`computeEyeLayout`、`eyeAtPoint`、`drawEyes`）；`scene.js` 的 `eyeLayout / eyeAlpha / eyeHover / eyeUnderPointer`；`main.js` `onEyeChange` 与 `clickHandler` 优先眼睛；`style.css` `#stage.is-eye` |
| 顶部导航 / About 层 | `index.html` `#siteNav` / `#about`；`style.css` `#siteNav` / `.siteNav__*` / `.about*`；`main.js` `openAbout / closeAbout`、`--skull-center-x`；`--skull-center-x` 由 `resize()` 从 `scene.cx` 写入 |
| 底部 / 角落提示（已全部移除） | `#brand` / `#hint` / `#turnHint` / `#tattooTag` 的 DOM、JS 与 CSS 均已删除；主页仅保留顶部导航 |

---

## 5. 调试参数（URL 后面加）

| 参数 | 作用 | 实现位置 |
|---|---|---|
| `?debug` | 右上角：`fps / unit / dots 可见/总数 / faces 正面/总数 / spread 当前张开角 / gate / face id(part) alpha` | `main.js` + `scene.getDebug` |
| `?static` | 停掉待机动态与开场波（等同 reduced-motion） | `main.js` `calmFromPrefs` |

控制台：

```js
__scene.getDebug()
__scene.setCalm(true)
__scene.spreadDeg                        // 当前手臂张开角（桌面 45°）
__scene.baseYaw = Math.PI                // 直接转到背面看蝴蝶纹身
__scene.gesture                          // 当前小动画状态（active / mode / raiseL/R / wristL/R / fingersL/R / headTilt）
__CONFIG.gesture.doubleRaiseDeg = 130    // 运行时调高 / 调低双手抬起角度
__scene.time = 5.2                       // 拨到招手时刻（需实时运行，?static 下不播放）
__scene.tattooMap                        // { faceToTattoo, faceUV, tattooFaces }
__scene.getActiveTattoo()                // 当前激活的纹身定义（需悬停在纹身上）
__TATTOOS                                // 三个纹身的数据
__openTattooDetail(__TATTOOS[0])         // 直接打开某个纹身的详情层
__scene.setPointer(720, 320, true)       // 手动喂光标（A-pose 桌面：胸口约在 y≈320）
__scene.faces[448]                       // 看某个面：part / 法线 / 重心
__scene.faceHueMix[448]                  // 该面的色相位置（0 蓝紫 → 1 粉）
__CONFIG.colors.skin.chroma = 0.08       // 运行时调低彩度（更灰）
__CONFIG.dots.radius = 0.006             // 运行时调参
```

系统偏好：`prefers-reduced-motion: reduce` 自动等效 `?static`。

---

## 6. 给后续修改 / 第三步的接口

- **ToBeRevised 第 5.1 条（1 秒淡出拖尾）已完成**：`config.skin.fadeOut = 1.0`、`maxFadeGroups = 32`（由 24 提高 1/3）；
  `scene.updateSelection()` 负责线性淡出 / 上限 / `resumeAlpha` 续亮；`drawGroup(..., false)` 让淡出组跳过柔光。
  想更短 / 更长的拖尾只改 `fadeOut`（秒）与 `maxFadeGroups`。
- **ToBeRevised 第 5 条（多色相分面皮肤）已完成**：见 `core/color.js`、`config.colors.skin`（OKLCH 色板）、
  `config.skin.hue* / chromaJitter` 与 `scene.buildGeometry()` 的 `faceHueMix / faceChromaMul`；
  想更冷 / 更暖调 `hueCool / hueWarm`，想更灰调低 `chroma`，想色相更碎调高 `hueRandom` / 调低 `hueSpatial`。

- **修改清单第 4 条（手臂肘部弯折）已完成**：见 `core/armpose.js` 与 `config.pose.elbow*`；
  若想更弯 / 更直，改 `elbowBendDeg`（前后）与 `elbowInsetDeg`（正面弯折感）即可。
- **修改清单第 2 条（点纹理流动感）已完成**：实现集中在 `scene.drawDots()` 的 `flowOn` 段与 `config.flow`；
  `dots[].flowGain` 控制分区幅度；`?static` / reduced-motion 下自动关闭。若想继续加码，可以调大 `amp / speed / shimmer`，
  或在此基础上加拖动残影 / 指针扰动（例如在光标附近叠加径向扰动波）。
- **修改清单第 3 条（皮肤分面着色 / 多面体感）已完成**：见 §3 公式 ⑩ / ⑭ 与 `scene.paintFaceBase()`；
  想继续加强多面体感可以调高 `facetJitter` 或加大色标明暗落差；第二步同一纹身的多块三角面会自然按各自朝向拼成 poly 人体。
- **ToBeRevised 第 7 条（每 10 秒招手 / 双手比耶 / 双手比🤘 小动画）已完成**：
  `config.gesture`（`sequence`、双手幅度、`fingerPoses`）+ `scene.updateGesture()` + `scene.buildGestureTransforms()`；
  运行时变换在 `scene.projectMesh()`（皮肤顶点 / 面法线）与 `scene.drawDots()`（点 / 法线）；
  两侧手臂的肘 / 腕 / 五指 MCP 轴在 `armRigs`，手指位置来自 `arms.js` 的 `FINGER_BONES`，皮肤手指归属来自 `mesh.vertexFinger / faceFinger`；
  窄屏自动改为歪头。加别的动作（点头、耸肩、其他手势）可沿用同一套部位 + 手指蒙皮思路。
- **ToBeRevised 第 6 条（以参考图还原纹身）已完成**：三张墨稿改为从 `MyTattoos` 提取的真实墨迹 PNG（`src/content/art/`），
  `tattooArt.js` 只做加载 / 缓存 / 预加载；模型 bounds 与面分组不变。换图 / 重提取时注意保持透明底、墨色深度与 canvas 长宽比。
- **第二步（纹身展示 / 转身 / 作品入口）已完成**：
  - `src/content/tattoos.js`：`TATTOOS` + `buildTattooMap`（命中分组 / UV / 文字）。
  - `src/content/art/*.png` + `src/content/tattooArt.js`：真实参考图提取的墨稿资源与加载器；加新纹身时加 PNG、登记 `TATTOO_ART_SIZE / ASSET_URLS`。
  - `scene.updateSelection()`：纹身整组显形（同纹身内换面不重播）；`scene.paintFaceInk()`：UV 仿射贴墨稿；`scene.drawGroup()`：组绘制 / 整体弹出 / 单次柔光。
  - `main.js`：拖动转身（6px 阈值区分点击）、触屏单指拖动、纹身标签、`#detail` 第二层级；`getActiveTattoo()` / `tattooUnderPointer()` 供点击。
  - 背面骨骼：`skull.js` 颅骨背面、`spine.js buildSpineBack`、`arms.js` 肩胛骨背面、`pelvis.js buildPelvisBack`（都用 `normalFilter` / 朝 -z 法线，正面自动剔除）。
- **ToBeRevised 第 9 条（秘密花园背景装饰 · 第一层级）已完成**：
  `scene.resize` 里按当前 `s / cx / cy / spread` 用 `computeGardenEllipse` 算隐形椭圆（全状态抽检最大归一化半径 0.940–0.984 < 1，不缩小骷髅），
  `makeBackdrop(w,h,dpr,cfg,ellipse)` 一次预渲染秘密花园（`secretGarden.drawSecretGarden`，椭圆外圆填充密铺且互不重叠，椭圆内零装饰、像素抽检 0 亮斑；无沿椭圆花边线）；
  第一层级骷髅渲染 / 相机 / 交互 / 手势代码完全未改；单次 backdrop 生成约 60ms（桌面）/ 140ms（横屏）。
- **ToBeRevised 第三步第 1.2 条（骷髅不消失，在骷髅身上显示纹身三角面 + 相邻两圈三角面）已完成**：
  `main.js openTattooDetail` 调 `scene.setDetailOpen(true, tattoo.id)`；`tattoos.js buildTattooNeighbors()` 按共边拓扑 BFS 两轮生成皮肤岛
  （蝶 10+6+8 / 荆棘 13+9+12 / 鱼群 20+12+14 面）；第一层级骷髅的 update / draw / 动画全部保持原样；
  `draw()` 始终画 `drawDots`，仅在 `detailMix>0.001` 时于骷髅身上原位叠加 `drawDetailSkin()`（`paintFaceBase` 质感 + 墨稿），
  0.34s 淡入淡出；关闭后恢复第一层级悬停显形；`check.mjs` 校验核心 / 第一圈 / 第二圈无重叠、数量正确。第一层级改动须回归验证
  悬停皮肤、鼠标跟随、拖动转身、手势动画与详情关闭后的悬停。
- **微调第 1、2 条（去底部提示 + 顶部导航）已完成**：
  主页左上字标、右下「拖动 · 转身」、底部操作提示、纹身悬停标签与点击 CTA 全部删除（DOM / JS / CSS 清理，`secretGarden.uiPads=[]` 不再压暗角落）；
  主页中间上方椭圆区域内新增 `About Me · Aqua · Work` 导航：居中于骷髅中轴 `--skull-center-x`，Aqua 为不可点击 `<span>`，About Me / Work 为可点击 `<button>`；
  About Me 打开右栏同风格占位层（Esc / 背景 / × / 再点 About Me 关闭），Work 关闭 About 回主页面；打开纹身详情时导航隐藏。后续微调：桌面 / 横屏骷髅下移 `2vh` 与导航留距；About Me / Work 横向放到 Aqua 与椭圆-屏幕上边缘交点的中点（`sideOffset = max(half/2, 76px)`），Aqua 始终对齐 `scene.cx`；竖屏导航略下移到椭圆暗区内。
- **第五步（About Me 进入：眼眶幽灵眼睛）已完成**：新增 `src/scene/eyes.js` 程序化绘制参考 `ref/眼睛` 的青色幽灵眼睛（10 瓣虹膜、黑瞳孔、白色气泡、星芒、发光弧、柔光），按 `ORBIT` 位置跟随转身 / 俯仰 / 呼吸 / 歪头投影；仅在正面朝向且指针落入眼眶命中椭圆时淡入；悬停眼睛时不显示皮肤、光标变 pointer；点击 / 轻点眼睛调用 `openAbout()` 进入 About Me 层（优先于纹身点击）；纹身详情打开时眼睛隐藏。导航 About Me / Work 增加常驻下划线。
- **ToBeRevised 第三步第 2 条（第二层级新排版 + 作品影像回忆相册）已完成**：
  按 `第二层级排版参考/排版参考3.png`：左侧改为上下两张浮动浅灰卡（上纹身介绍、下作品影像），右侧整栏作品介绍，中间露出主页面背景；左下回忆相册每次只显示一张图/视频，自动或手动时旧页左滑出、新页右滑入并无缝循环；
  图片 4.8s 自动翻页，视频静音自动播放（`playsinline`）并在 `ended` 后左滑到下一张，PV `startAt:18` 跳过片头黑场，带 `duration+3.2s` 安全超时 / 播放失败回退；支持悬停滚轮翻页（`wheel` preventDefault + 防抖）、左下进度圆点、触屏左右滑与 ←/→ 键；视频默认静音；Flutter 的 5 图 + 2 视频由 `ref-tattoo/蜉蝣照片&视频` 压缩转码进 `public/media/flutter/`（约 18MB），其余作品显示占位；关闭详情时全部视频暂停；`check.mjs` 校验作品影像配置与文件存在。
- **Task 第三步（第二层级：左侧纹身介绍卡 + 右侧作品介绍栏）已完成**：
  1. DOM 结构：`index.html #detail` → `.detail__stage` 内 `.tattooCard`（左卡：墨稿 + 纹身信息）+ `.workPanel`（右栏：栏目 / 标题 / 年份 / 类型 / 落实 / 段落 / 返回）。
  2. 作品文案：`src/content/works.js`（`WORKS` + `getWork`）；`tattoos.js` 各纹身用 `workKey` 关联（蝶→Flutter、鱼群→Ocean's breath、荆棘→pending 占位）。
  3. 交互：`main.js openTattooDetail / closeTattooDetail`（500ms 关闭延迟）、Esc、`[data-close]`（桌面中心背景 / × / 返回）；窄屏 ≤900px 自动改为浅色整页上下滚动。
  4. 待补：`作品介绍.md` 目前只有两件作品，第三件作品文案补进 `WORKS` 后把 `TATTOOS[1].workKey` 从 `pending` 改过去即可；About me 入口与文案尚未开始（Task 结尾仅留标题，无内容）；如需作品配图 / 外链可在 `works.js` 增加字段并在 `openTattooDetail` 渲染。
  5. `?debug` 面板可继续用来检查 `tattoo` 与 `yawDeg`。

---

## 14. 第一次归理整合与稳定性优化（摘要）

- `scene.draw` 每帧复位 transform/composite/alpha/shadow/filter + `clearRect`，整帧 `try/finally` 保证 restore；`main.tick` 先排下一帧再 try/catch 绘制，避免偶发异常留残影或停更。
- `index.html` critical inline 样式兜底 `#stage` 全屏；`scene.resize` 对 `makeBackdrop` try/catch 退回纯黑背景；`tattooArt.js` PNG 加载 2 次带 `?retry=n` 重试。
- `paintFaceBase` 用量化 tone 缓存（`faceColorTone / faceColorCache`）保存 facet/lo/hi 基色；淡出残影 `drawGroup(..., false, false)` 跳过颗粒与内缘高光；`resize` rAF 合并并在 w/h/dpr 未变时跳过重建背景。
- 清理：`config.intro.hintDelay`、`has-video` class 切换、`detailReveal` 无效表达式等。

---

## 15. 第二层级完善（Flutter 右侧 case study，先只改蜉蝣）

- `works.js`：`WORKS.flutter.caseStudy`，含 subtitle / lead / hero / sections（deck / paragraphs / media / mediaAfter / steps / quote / bullets / stats / tags）；Ocean / pending 继续走原 `paragraphs`。
- `main.js`：`renderCaseStudy()` 仅用 DOM API 构建导语、主图、5 个编号章节、图注、步骤、引用、要点、2×2 统计与工具标签。
- `style.css`：`.workPanel__subtitle` + `.case*` 全套样式（图注、引用、步骤、统计、标签、移动端适配）。
- 资源：`public/media/flutter/process-hardware.jpg` / `process-joycon.jpg` / `process-character.jpg` / `process-prototype.jpg`，复用 `postcard.jpg` 主图；`check.mjs` 增加 caseStudy 配图存在性校验。

---

## 16. 第二层级完善第 2 条（英文化与单人设定）

- 右侧 workPanel 标签全部英文：`ABOUT THE WORK · <category>`、`YEAR / TYPE / ROLES`、`BACK TO SKELETON`、关闭按钮 `aria-label="Close"`；作品媒体 aria 与 caption 也改英文；pending 占位 → `《Project notes coming soon》` + 英文段落。
- Flutter 由 two-player 改为最终单人版本：作品名下方小标题已删除；lead / Concept / 引用 / 步骤 / Outcome 所有 two-player、two people、two bodies、together 等表述改为单人（you / one player / two wings one rhythm）；概念小标题 `One day to live. Two wings, one rhythm.`；Outcome 小标题 `Twelve weeks, three students, one pair of wings.`；标题简化为 `《Flutter》`。
- 统计表更新为：`12 WEEKS · SPRING 2026` / `4 CHAPTERS` / `1 PLAYER` / `3 STUDENTS`。
