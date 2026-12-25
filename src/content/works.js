/**
 * 作品介绍内容（Task 第三步第二层级右栏）。
 * 文案来自 ref-tattoo/作品介绍.md；每个纹身通过 workKey 对应一个作品。
 * 目前 作品介绍.md 提供两件作品（Flutter / Ocean's breath）；第三个纹身先给一个优雅的占位，
 * 后续只需在 WORKS 中补上对应条目并改 tattoos.js 的 workKey 即可。
 * media：左下「作品照片」回忆相册的图片/视频列表（Flutter 使用 ref-tattoo/蜉蝣照片&视频 压缩后的资源：
 *   public/media/flutter/；type: 'image' | 'video'，视频可带 poster、startAt。
 *   src / poster 用相对路径（不带开头 /），配合 vite base './' 同时适配 GitHub Pages 子路径与 Vercel 根路径）。
 * caseStudy：Flutter 专属的过程型作品介绍（副标题 / 主图 / 分节标题 / 摘要 / 配图 / 步骤 / 引用 / 列表 / 数据 / 标签）；
 *   其它作品没有 caseStudy 时仍渲染原来的 paragraphs，确认效果后再逐步补充。
 */

export const WORKS = {
  flutter: {
    id: 'flutter',
    category: 'Controller-based game',
    title: '《Flutter》',
    year: 'Spring 2026',
    type: 'Joy-Con motion-controlled game',
    roles: 'Level Building, Animation & VFX, Sound Design, External Hardware Integration & Debugging',
    media: [
      { type: 'image', src: 'media/flutter/postcard.jpg', caption: 'Key visual · Postcard' },
      { type: 'video', src: 'media/flutter/flutter-pv.mp4', poster: 'media/flutter/flutter-pv.jpg', caption: 'PV trailer', startAt: 18 },
      { type: 'image', src: 'media/flutter/scene-01.jpg', caption: 'Scene · Vines & footbridge' },
      { type: 'image', src: 'media/flutter/scene-02.jpg', caption: 'Scene · Broken bridge & charge' },
      { type: 'video', src: 'media/flutter/flutter-live.mp4', poster: 'media/flutter/flutter-live.jpg', caption: 'Live gameplay' },
      { type: 'image', src: 'media/flutter/character.jpg', caption: 'Character · Plankton' },
      { type: 'image', src: 'media/flutter/promo.jpg', caption: 'Promo · Fitness game' },
    ],
    paragraphs: [
      'Mayflies live for a single day, yet spend every fleeting hour beating their wings. Named after this ephemeral creature, Flutter turns you into a tiny pink spirit relearning flight in a dreamlike, hand-drawn 2D world.',
      'Built in Unity, the game uses two Joy-Cons strapped to your forearms to track arm pitch via gyroscopes—letting you fly by flapping your arms like wings. Flap both to glide forward; flap one to bank and turn. Gentle, heavy, and charged flaps each trigger different moves: a charged dash smashes through walls, while a single-wing charge whips up gusts to power contraptions.',
      'Bypassing traditional keyboard-and-mouse habits, Flutter mirrors the organic motion of butterflies and jellyfish. By turning wingbeats into a new physical language, it gets you on your feet—loosening stiff shoulders and arms as you fly with your whole body.',
      'Beneath the hand-painted foliage and brambles, mischievous creatures roam amid human ruins—silent relics of a vanished civilization. Master your new form, solve environmental puzzles, and uncover the secrets of this world.',
      'Created in their spare time by three university students—former middle school classmates majoring in game design, finance, and law—Flutter is a labor of love crafted to bring you a joyful, immersive journey.',
    ],
    caseStudy: {
      lead: 'Named after the mayfly — an insect that lives for a single day yet spends every fleeting hour beating its wings — Flutter turns you into a tiny pink spirit relearning flight in a dreamlike, hand-painted world. The project was as much about designing a physical interface as it was about making a game: how can one player learn to move as a single pair of wings?',
      hero: {
        src: 'media/flutter/postcard.jpg',
        w: 1600,
        h: 900,
        alt: 'Flutter key art: a small pink spirit in a bright, hand-painted forest',
        caption: 'Flutter — key art. A tiny pink spirit wakes in a hand-painted forest of vines, ruins and forgotten paths.',
      },
      sections: [
        {
          no: '01',
          eyebrow: 'Concept',
          title: 'One day to live. Two wings, one rhythm.',
          deck: 'Flutter turns a mayfly’s single day into a solo ritual of coordination — two hands, one pair of wings.',
          paragraphs: [
            'You hold a controller in each hand and flap your arms like wings: flap both together to glide forward, flap one side to bank and turn. Gentle, heavy and charged beats each trigger a different move, so every gesture becomes part of a physical language.',
            'The goal was never simply to reach the end. Every room asks you to read your own timing, build muscle memory and find balance inside a fragile dreamscape — a landscape where mischievous creatures roam through the silent ruins of a vanished human civilisation, slowly overtaken by foliage and brambles.',
          ],
          quote: '“Not only about reaching the end — about learning to move as one.”',
          steps: [
            { no: '01', title: 'Flap', text: 'Both arms rise and fall together to lift the spirit and glide forward.' },
            { no: '02', title: 'Listen', text: 'One wing banks and turns; a held beat stores a heavier charge.' },
            { no: '03', title: 'Resonate', text: 'Release at the right moment to dash through walls or whip wind into contraptions.' },
          ],
        },
        {
          no: '02',
          eyebrow: 'Hardware iteration',
          title: 'From a rope rig to something you wear.',
          deck: 'Before the game could feel natural, its physical interface went through three distinct prototypes.',
          paragraphs: [
            'The first proposal — called “Resonant Wings” — was a tabletop box. Two wooden ring handles were tied with cotton rope, running over 3D-printed pulleys and two linear slide potentiometers; extension springs pulled the sliders back, while an Arduino Micro read both analog channels and sent the movement to Unity. It made the idea of two linked wings immediately tangible, and exposed its limits just as quickly.',
            'A rope rig did not return cleanly on its own and stepper motors grew hot during repeated play. Next came camera-based arm tracking and early Joy-Con tests: lighting broke the camera’s reading, and Joy-Con parameters drifted unless the setup was perfect. We gradually moved from installing a machine in the room to wearing the interface on the body.',
            'The final direction strapped a Joy-Con to each forearm with custom wraps and read arm pitch through the gyroscope. Splitting input reading from character action in code let us filter tiny involuntary movements, tune sensitivity and test each gesture independently.',
          ],
          media: [
            {
              src: 'media/flutter/process-hardware.jpg',
              w: 1200,
              h: 655,
              alt: 'Concept proposal for Resonant Wings: rope handles, wooden box, pulleys, sliders and Arduino',
              caption: 'Proposal 01 — “Resonant Wings”: cotton ropes, pulleys, linear slide potentiometers, extension springs and an Arduino Micro inside a laser-cut plywood box.',
            },
          ],
          steps: [
            { no: '01', title: 'Tabletop rope rig', text: 'Two ring handles and cotton ropes over pulleys and sliders. Tangible, but rope return and stepper heat were unreliable.' },
            { no: '02', title: 'Camera & Joy-Con trials', text: 'Camera arm tracking reacted badly to light; Joy-Cons drifted and demanded careful calibration. Neither felt like play.' },
            { no: '03', title: 'Wearable Joy-Cons', text: 'Forearm straps and gyroscope pitch made input part of the body. Movement filtering and a separate input layer kept it stable.' },
          ],
          mediaAfter: [
            {
              src: 'media/flutter/process-joycon.jpg',
              w: 1200,
              h: 675,
              alt: 'Nintendo Switch Joy-Con controllers with black fabric wrist straps on a wooden table',
              caption: 'Final input direction — two Joy-Cons wrapped to the forearms; gyroscope pitch replaced the rope rig.',
            },
          ],
        },
        {
          no: '03',
          eyebrow: 'Character & world',
          title: 'A tiny spirit you can read at a glance.',
          deck: 'The character had to feel soft and dreamlike, yet communicate direction and effort instantly.',
          paragraphs: [
            'The playable spirit blends a butterfly’s wings with a jellyfish-like bell: a soft pink body, mint-to-coral wings and feathery antennae. Early tests showed the character’s facing direction was not always clear. Adding antennae, a wing-flap animation and visible arm-angle feedback made heading and intention legible from above.',
            'The same iteration shaped the world around it. Charge became a sparkling particle build-up, the title screen gained an egg-shell hatching animation, and wind and bird effects were built with Blender curves so they could be reshaped for each room. Sound was layered from code experiments, self-recorded voices, water and wind, then synthesised to follow the player’s rhythm.',
          ],
          media: [
            {
              src: 'media/flutter/process-character.jpg',
              w: 1200,
              h: 580,
              alt: 'Character exploration artwork of the Flutter spirit with feathery antennae and butterfly wings',
              caption: 'Character exploration — butterfly wings and a jellyfish bell, with feathery antennae added so heading reads at a glance.',
            },
          ],
          bullets: [
            'Wing-flap animation and antennae make the direction of travel readable from above.',
            'Arm-angle feedback and a charge-dash particle burst make effort and release visible.',
            'Wind and bird effects use Blender curves that can be reshaped for each chapter.',
            'Sound layers recorded water and wind, voice recordings and synthesised textures.',
          ],
        },
        {
          no: '04',
          eyebrow: 'Levels & playtesting',
          title: 'Building chapters around resonance.',
          deck: 'Four short chapters each layer one idea, tested on paper before a single tile was painted.',
          paragraphs: [
            'The game grew as four chapters: steering and travel distance; charge and its combinations; wind; and a final chapter that folds all three together. Every room began as paper cards and hand-drawn whiteboxes, spread across a table to test routes and hazards before being rebuilt in Unity.',
            'Playtests were blunt and useful: “too hard”, “are the thorns safe to touch?”, “left and right arms do not match”, “mechanisms move too slowly” — and, encouragingly, “waving my arms is genuinely fun — is this a fitness game?”. We slowed moving mechanisms, enlarged clearances, made hazards and foreground layers clearer and reduced the difficulty curve.',
          ],
          media: [
            {
              src: 'media/flutter/process-prototype.jpg',
              w: 800,
              h: 800,
              alt: 'Paper whitebox cards with hand-drawn level layouts, arrows, hazards and sketches on a wooden table',
              caption: 'Paper whitebox — chapter rooms, hazards and wind lanes mapped by hand before building.',
            },
          ],
          quote: '“Waving my arms is genuinely fun — is this a fitness game? The world is beautiful.” — playtest note',
          bullets: [
            'Filtered small involuntary movements and separated input reading from character control.',
            'Added a manual re-centring gesture and a setting for left/right turn direction.',
            'Slowed moving mechanisms and made hazards, thorns and foreground layers easier to read.',
            'Added a charged dash and clearer tutorial rooms to break up one-note movement.',
          ],
        },
        {
          no: '05',
          eyebrow: 'Outcome',
          title: 'Twelve weeks, three students, one pair of wings.',
          paragraphs: [
            'Flutter was made in spare time across twelve weeks by three university students — former middle-school classmates studying game design, finance and law. We moved from a tabletop proposal and paper whiteboxes to a playable four-chapter build with wearable controls, hand-painted levels and a layered soundscape.',
            'It is still a game about the first day of a mayfly’s life — and about the small, joyful effort of learning to fly on your own rhythm.',
          ],
          stats: [
            { value: '12', label: 'weeks · Spring 2026' },
            { value: '4', label: 'chapters' },
            { value: '1', label: 'player' },
            { value: '3', label: 'students' },
          ],
          tags: ['Unity', 'Arduino', 'Joy-Con', 'Blender', 'Procreate'],
        },
      ],
    },
    pending: false,
  },
  ocean: {
    id: 'ocean',
    category: 'Interactive sound installation',
    title: "《Ocean's breath》",
    year: 'Autumn 2026',
    type: 'Cross-media interactive sound installation',
    roles: 'Concept Development, Installation Structural Design, Circuit & Control Design, Mapping Design, Exhibition & Presentation Design',
    media: [],
    paragraphs: [
      'Breathing is the rhythm of the human body; waves are the rhythm of the earth. They unfold at vastly different scales, yet share a single frequency band: both a resting breath and a breaking wave cycle at roughly 0.1–0.35 Hz. My work gives this resonance a physical form.',
      'You breathe into a conch shell—the vessel we usually raise to our ear to hear the sea. Now, it listens instead. Inside its sealed cavity, a pressure sensor reads the rise and fall of your breath (its rate, depth, and cadence of inhale and exhale) rather than its sound, driving a two-axis differential gimbal that tilts an ocean drum. As the beads roll across the drumhead, the surf swells and recedes with every breath. What returns is not a recording of the sea, but the sea’s own breathing, generated in real time with yours.',
      'Both breath and surf are broadband noise sculpted by a slow, quasi-periodic envelope. Two rhythms, one drum: you breathe, and the ocean breathes back.',
    ],
    pending: false,
  },
  pending: {
    id: 'pending',
    category: 'Project archive',
    title: '《Project notes coming soon》',
    year: '—',
    type: '—',
    roles: '—',
    media: [],
    paragraphs: ['The project notes for this tattoo are still being prepared. More details will be added soon.'],
    pending: true,
  },
};

export function getWork(key) {
  return WORKS[key] || WORKS.pending;
}
