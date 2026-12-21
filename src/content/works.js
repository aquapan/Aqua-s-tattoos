/**
 * 作品介绍内容（Task 第三步第二层级右栏）。
 * 文案来自 ref-tattoo/作品介绍.md；每个纹身通过 workKey 对应一个作品。
 * 目前 作品介绍.md 提供两件作品（Flutter / Ocean's breath）；第三个纹身先给一个优雅的占位，
 * 后续只需在 WORKS 中补上对应条目并改 tattoos.js 的 workKey 即可。
 */

export const WORKS = {
  flutter: {
    id: 'flutter',
    category: 'Controller-based game',
    title: '《Flutter(蜉蝣)》',
    year: 'Spring 2026',
    type: 'Joy-Con motion-controlled game',
    roles: 'Level Building, Animation & VFX, Sound Design, External Hardware Integration & Debugging',
    paragraphs: [
      'Mayflies live for a single day, yet spend every fleeting hour beating their wings. Named after this ephemeral creature, Flutter turns you into a tiny pink spirit relearning flight in a dreamlike, hand-drawn 2D world.',
      'Built in Unity, the game uses two Joy-Cons strapped to your forearms to track arm pitch via gyroscopes—letting you fly by flapping your arms like wings. Flap both to glide forward; flap one to bank and turn. Gentle, heavy, and charged flaps each trigger different moves: a charged dash smashes through walls, while a single-wing charge whips up gusts to power contraptions.',
      'Bypassing traditional keyboard-and-mouse habits, Flutter mirrors the organic motion of butterflies and jellyfish. By turning wingbeats into a new physical language, it gets desk-bound players on their feet—loosening stiff shoulders and arms as you fly with your whole body.',
      'Beneath the hand-painted foliage and brambles, mischievous creatures roam amid human ruins—silent relics of a vanished civilization. Master your new form, solve environmental puzzles, and uncover the secrets of this world.',
      'Created in their spare time by three university students—former middle school classmates majoring in game design, finance, and law—Flutter is a labor of love crafted to bring you a joyful, immersive journey.',
    ],
    pending: false,
  },
  ocean: {
    id: 'ocean',
    category: 'Interactive sound installation',
    title: "《Ocean's breath》",
    year: 'Autumn 2026',
    type: 'Cross-media interactive sound installation',
    roles: 'Concept Development, Installation Structural Design, Circuit & Control Design, Mapping Design, Exhibition & Presentation Design',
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
    title: '《作品资料待补充》',
    year: '—',
    type: '—',
    roles: '—',
    paragraphs: ['这幅纹身对应的作品介绍正在整理中，稍后补上。'],
    pending: true,
  },
};

export function getWork(key) {
  return WORKS[key] || WORKS.pending;
}
