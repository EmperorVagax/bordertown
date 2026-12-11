import Phaser from 'phaser';
import { onTransaction, type Economy } from '../economy/economy';
import { floaterFor, floaterPose, type Floater } from '../economy/floaters';

const TEXT_SCALE = 3; // text is rendered 3x and scaled down, so it stays crisp when zoomed in

/** Draws the floating "+$2" / "-$5" numbers for every transaction that happened somewhere in the world. */
export class MoneyLayer {
  private items: { f: Floater; text: Phaser.GameObjects.Text }[] = [];
  readonly stop: () => void;

  constructor(scene: Phaser.Scene, eco: Economy) {
    this.stop = onTransaction(eco, tx => {
      const f = floaterFor(tx, this.items.map(i => i.f));
      if (!f) return;
      const text = scene.add.text(f.x, f.y, f.text, {
        fontFamily: 'system-ui,sans-serif', fontStyle: 'bold', fontSize: `${11 * TEXT_SCALE}px`,
        color: f.color, stroke: '#10140f', strokeThickness: 2.2 * TEXT_SCALE,
      }).setOrigin(0.5, 1).setScale(1 / TEXT_SCALE).setDepth(102);
      text.setShadow(0, 1.5 * TEXT_SCALE, 'rgba(0,0,0,.45)', 0, true, true);
      this.items.push({ f, text });
    });
  }

  get count() { return this.items.length; }

  update(dt: number) {
    for (const it of this.items) {
      it.f.t += dt;
      const p = floaterPose(it.f);
      it.text.setPosition(p.x, p.y).setAlpha(p.alpha).setScale(p.scale / TEXT_SCALE);
      if (p.done) it.text.destroy();
    }
    this.items = this.items.filter(it => it.text.active);
  }
}
