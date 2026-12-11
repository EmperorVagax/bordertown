import Phaser from 'phaser';
import { GameScene, DPR } from './scenes/GameScene';

const size = () => ({ w: Math.round(window.innerWidth * DPR), h: Math.round(window.innerHeight * DPR) });
const { w, h } = size();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  width: w,
  height: h,
  backgroundColor: '#10140f',
  scale: { mode: Phaser.Scale.NONE },
  render: { antialias: true, roundPixels: false },
  input: { touch: { capture: true }, mouse: { preventDefaultDown: true } },
  scene: [GameScene],
});

// Render at device-pixel resolution (crisp on phones); CSS stretches the canvas to the viewport.
const fit = () => { const s = size(); game.scale.resize(s.w, s.h); };
window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => setTimeout(fit, 150));
