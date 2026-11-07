import Phaser from 'phaser';
import { MEMORY_LINES } from './content';

const DURATION = 16;
const DEPTH = 90000;

/** A personal childhood memory, advanced only by the owning scene's unpaused update. */
export class MemorySequence {
  public elapsed = 0;
  private readonly objects: Phaser.GameObjects.GameObject[] = [];
  private readonly background: Phaser.GameObjects.TileSprite;
  private readonly shade: Phaser.GameObjects.Graphics;
  private readonly figures: Phaser.GameObjects.Graphics;
  private readonly veil: Phaser.GameObjects.Graphics;
  private readonly child: Phaser.GameObjects.Sprite;
  private readonly father: Phaser.GameObjects.Sprite;
  private readonly root: HTMLDivElement;
  private readonly caption: HTMLParagraphElement;
  private readonly speaker: HTMLElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly previousFocus: HTMLElement | null;
  private readonly hud: HTMLElement | null;
  private readonly previousHudVisibility: string;
  private readonly resize = () => this.layout();
  private readonly shutdown = () => this.destroy();
  private readonly keydown = (event: KeyboardEvent) => {
    if (event.code !== 'Escape' || this.destroyed) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) this.togglePause();
  };
  private finished = false;
  private destroyed = false;
  private isPaused = false;
  private currentLine = -1;

  get paused(): boolean { return this.isPaused; }

  constructor(private readonly scene: Phaser.Scene, private readonly onComplete: () => void) {
    this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.hud = document.getElementById('story-ui');
    this.previousHudVisibility = this.hud?.style.visibility ?? '';
    if (this.hud) this.hud.style.visibility = 'hidden';

    this.background = this.own(scene.add.tileSprite(0, 0, scene.scale.width, scene.scale.height, 'p-floor-stone')
      .setOrigin(0).setScrollFactor(0).setDepth(DEPTH).setTint(0x777268));
    this.shade = this.own(scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1));
    this.figures = this.own(scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 2));
    // Different integer scales distinguish a six-year-old child from the adult father.
    this.child = this.own(scene.add.sprite(0, 0, 'p-hero', 10).setOrigin(0.5, 1).setScale(1).setScrollFactor(0).setDepth(DEPTH + 3));
    this.father = this.own(scene.add.sprite(0, 0, 'p-knight', 7).setOrigin(0.5, 1).setScale(2).setScrollFactor(0).setDepth(DEPTH + 3));
    this.veil = this.own(scene.add.graphics().setScrollFactor(0).setDepth(DEPTH + 4));

    this.root = document.createElement('div');
    this.root.className = 'np-memory-sequence';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Личное воспоминание героя');
    this.root.style.cssText = 'position:fixed;inset:0;z-index:20000;display:flex;flex-direction:column;align-items:center;justify-content:space-between;pointer-events:auto;color:#ddd1b5;font-family:Georgia,serif;padding:clamp(22px,5vh,64px) 20px;box-sizing:border-box;background:linear-gradient(180deg,rgba(4,8,12,.92),transparent 27%,transparent 60%,rgba(4,8,12,.96) 84%);';
    const title = document.createElement('p');
    title.textContent = 'ВОСПОМИНАНИЕ · МНЕ БЫЛО ШЕСТЬ';
    title.style.cssText = 'margin:0;text-align:center;letter-spacing:.22em;font-size:clamp(10px,1.2vw,14px);color:#b6ad95;';
    this.root.append(title);

    const copy = document.createElement('div');
    copy.style.cssText = 'width:min(700px,90vw);text-align:center;margin-top:auto;';
    this.speaker = document.createElement('strong');
    this.speaker.style.cssText = 'display:block;font-size:13px;letter-spacing:.13em;color:#c9b582;margin:0 0 12px;';
    this.caption = document.createElement('p');
    this.caption.setAttribute('aria-live', 'polite');
    this.caption.style.cssText = 'font-size:clamp(16px,2vw,23px);line-height:1.6;margin:0;min-height:4.8em;text-shadow:0 2px 8px #000;';
    copy.append(this.speaker, this.caption);
    this.root.append(copy);
    const controls = document.createElement('div');
    controls.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:18px;';
    const buttonStyle = 'min-height:44px;min-width:110px;border:1px solid #6e6656;background:#161d22;color:#ddd1b5;border-radius:3px;padding:10px 18px;font:14px Georgia,serif;cursor:pointer;touch-action:manipulation;';
    this.pauseButton = document.createElement('button');
    this.pauseButton.type = 'button';
    this.pauseButton.textContent = 'Пауза';
    this.pauseButton.setAttribute('aria-pressed', 'false');
    this.pauseButton.style.cssText = buttonStyle;
    this.pauseButton.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); this.togglePause(); });
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.textContent = 'Пропустить воспоминание';
    skip.style.cssText = buttonStyle;
    skip.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); this.complete(); });
    controls.append(this.pauseButton, skip);
    this.root.append(controls);
    document.body.append(this.root);
    skip.focus({ preventScroll: true });
    scene.scale.on('resize', this.resize);
    scene.events.once('shutdown', this.shutdown);
    window.addEventListener('keydown', this.keydown, true);
    this.layout();
    this.render();
  }

  update(dt: number): void {
    if (this.finished || this.destroyed || this.isPaused) return;
    this.elapsed = Math.min(DURATION, this.elapsed + Math.max(0, dt));
    this.render();
    if (this.elapsed >= DURATION) this.complete();
  }

  /** Teardown is silent; leaving a scene must never accidentally finish its story event. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.scene.scale.off('resize', this.resize);
    this.scene.events.off('shutdown', this.shutdown);
    window.removeEventListener('keydown', this.keydown, true);
    for (const object of this.objects) if (object.scene) object.destroy();
    this.objects.length = 0;
    this.root.remove();
    if (this.hud?.style.visibility === 'hidden') this.hud.style.visibility = this.previousHudVisibility;
    if (this.previousFocus?.isConnected) this.previousFocus.focus({ preventScroll: true });
  }

  private complete(): void {
    if (this.finished || this.destroyed) return;
    this.finished = true;
    this.destroy();
    this.onComplete();
  }

  private togglePause(): void {
    if (this.finished || this.destroyed) return;
    this.isPaused = !this.isPaused;
    this.pauseButton.textContent = this.isPaused ? 'Продолжить' : 'Пауза';
    this.pauseButton.setAttribute('aria-pressed', String(this.isPaused));
  }

  private layout(): void {
    this.background.setSize(this.scene.scale.width, this.scene.scale.height);
    this.render();
  }

  private render(): void {
    if (this.destroyed) return;
    const width = this.scene.scale.width, height = this.scene.scale.height;
    const childX = width * 0.43, childY = height * 0.57;
    const fatherX = width * 0.59;
    const leave = Phaser.Math.Clamp((this.elapsed - 8) / 5, 0, 1);
    const fatherY = height * 0.52 - leave * height * 0.14;
    const drop = Phaser.Math.Clamp((this.elapsed - 2.4) / 0.6, 0, 1);
    const reach = this.elapsed > 6 && this.elapsed < 10;
    this.child.setPosition(Math.round(childX), Math.round(childY)).setFrame(reach ? 11 : 10).setRotation(reach ? 0.12 : 0).setTint(0xb6b4a4);
    this.father.setPosition(Math.round(fatherX), Math.round(fatherY))
      .setFrame(leave > 0 ? 3 + Math.floor(this.elapsed * 7) % 3 : 7).setTint(0xabb3af);

    this.shade.clear();
    this.shade.fillStyle(0x081019, 0.7); this.shade.fillRect(0, 0, width, height);
    // A plain stone recess is composed in-engine, with no concept illustration or video.
    this.shade.fillStyle(0x30393a, 0.8); this.shade.fillRect(width * 0.26, height * 0.24, width * 0.48, 10);
    this.shade.lineStyle(2, 0x7e8072, 0.35); this.shade.lineBetween(width * 0.27, height * 0.24, width * 0.73, height * 0.24);
    this.figures.clear();
    this.figures.fillStyle(0x03070a, 0.75);
    this.figures.fillEllipse(childX, childY, 25, 8); this.figures.fillEllipse(fatherX, fatherY, 40, 13);
    // The wooden sword falls out of the child's hand before the father turns away.
    const swordX = childX + 14 + drop * 16, swordY = childY - 15 + drop * 23;
    const swordAngle = -0.7 + drop * 1.1;
    const ux = Math.cos(swordAngle), uy = Math.sin(swordAngle);
    this.figures.lineStyle(4, 0x8b6b43, 1);
    this.figures.lineBetween(swordX - ux * 11, swordY - uy * 11, swordX + ux * 12, swordY + uy * 12);
    this.figures.lineStyle(3, 0xbaa06d, 1);
    this.figures.lineBetween(swordX - ux * 6 - uy * 5, swordY - uy * 6 + ux * 5, swordX - ux * 6 + uy * 5, swordY - uy * 6 - ux * 5);
    if (reach) {
      this.figures.lineStyle(3, 0xbbac87, 0.8); this.figures.lineBetween(childX + 8, childY - 18, childX + 23, childY - 14);
    }

    const lineIndex = this.elapsed < 4.8 ? 0 : this.elapsed < 8.8 ? 1 : 2;
    if (lineIndex !== this.currentLine) {
      this.currentLine = lineIndex;
      this.speaker.textContent = MEMORY_LINES[lineIndex].speaker;
      this.caption.textContent = MEMORY_LINES[lineIndex].text;
    }
    this.veil.clear();
    this.veil.fillStyle(0x05090d, 0.65); this.veil.fillRect(0, 0, width, height * 0.18); this.veil.fillRect(0, height * 0.76, width, height * 0.24);
    const fade = this.elapsed < 1 ? 1 - this.elapsed : this.elapsed > 14.5 ? (this.elapsed - 14.5) / 1.5 : 0;
    this.veil.fillStyle(0x05090d, Phaser.Math.Clamp(fade, 0, 1)); this.veil.fillRect(0, 0, width, height);
  }

  private own<T extends Phaser.GameObjects.GameObject>(object: T): T { this.objects.push(object); return object; }
}
