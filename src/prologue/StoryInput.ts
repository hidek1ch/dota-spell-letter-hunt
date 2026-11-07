import type Phaser from 'phaser';
import type { GameInput } from '../systems/Input';
import './style.css';

export interface StoryGameInput extends GameInput { block: boolean }
type Action = 'dodge' | 'interact' | 'inventory' | 'journal' | 'map' | 'pause';
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

/** The prologue has its own adapter: K is defence, and no dragon input exists. */
export class StoryInput {
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<Action>();
  private readonly listeners: (() => void)[] = [];
  private readonly root: HTMLDivElement;
  private attackQueue = 0;
  private mouseHeld = false;
  private mouseAim?: { x: number; y: number };
  private stick = { x: 0, y: 0 };
  private stickPointer: number | null = null;
  private blockPointers = new Set<number>();
  private active = true;

  constructor(private readonly scene: Phaser.Scene) {
    document.getElementById('story-touch-controls')?.remove();
    this.root = document.createElement('div');
    this.root.id = 'story-touch-controls';
    this.root.setAttribute('aria-label', 'Сенсорное управление');
    this.root.innerHTML = `<div class="story-stick" aria-label="Движение"><span>✥</span><i></i></div>
      <div class="story-touch-actions">
        <button type="button" data-action="block" class="story-touch-block" aria-label="Удерживать защиту">▱<small>ЗАЩИТА</small></button>
        <button type="button" data-action="dodge" class="story-touch-dodge" aria-label="Уклонение">»<small>РЫВОК</small></button>
        <button type="button" data-action="attack" class="story-touch-attack" aria-label="Удар мечом">†<small>УДАР</small></button>
        <button type="button" data-action="interact" class="story-touch-interact" aria-label="Взаимодействовать">E<small>ДЕЙСТВИЕ</small></button>
      </div>`;
    document.body.append(this.root);
    this.listen(window, 'keydown', (raw) => {
      const event = raw as KeyboardEvent;
      if (!this.active || this.isTextEntry(event.target)) return;
      if (['Space', 'Tab', ...MOVE_KEYS].includes(event.code)) event.preventDefault();
      if (MOVE_KEYS.includes(event.code) && !this.mouseHeld) this.mouseAim = undefined;
      if (!this.keys.has(event.code) && !event.repeat) {
        if (event.code === 'KeyJ') this.attackQueue++;
        const action = this.keyAction(event.code);
        if (action) this.pressed.add(action);
      }
      this.keys.add(event.code);
    });
    this.listen(window, 'keyup', (event) => this.keys.delete((event as KeyboardEvent).code));
    this.listen(window, 'blur', () => this.clear());
    this.listen(document, 'visibilitychange', () => { if (document.hidden) this.clear(); });
    const canvas = scene.game.canvas;
    this.listen(canvas, 'pointermove', (raw) => {
      const event = raw as PointerEvent;
      if (this.active && event.pointerType === 'mouse') this.mouseAim = { x: event.clientX, y: event.clientY };
    });
    this.listen(canvas, 'pointerdown', (raw) => {
      const event = raw as PointerEvent;
      if (!this.active || event.pointerType !== 'mouse' || event.button !== 0) return;
      event.preventDefault();
      this.mouseAim = { x: event.clientX, y: event.clientY };
      if (!this.mouseHeld) this.attackQueue++;
      this.mouseHeld = true;
    });
    this.listen(window, 'pointerup', (raw) => {
      const event = raw as PointerEvent;
      if (event.pointerType === 'mouse' && event.button === 0) this.mouseHeld = false;
    });
    this.listen(window, 'pointercancel', () => { this.mouseHeld = false; });
    this.listen(canvas, 'contextmenu', (event) => event.preventDefault());
    this.installStick();
    this.installButtons();
  }

  get enabled(): boolean { return this.active; }
  set enabled(value: boolean) {
    this.active = value;
    this.root.hidden = !value;
    if (!value) this.clear();
  }

  sample(): StoryGameInput {
    if (!this.active) return { x: 0, y: 0, attack: false, block: false, dodge: false, dragon: false, seal: false };
    const has = (...keys: string[]) => keys.some((key) => this.keys.has(key));
    let x = Number(has('KeyD', 'ArrowRight')) - Number(has('KeyA', 'ArrowLeft')) + this.stick.x;
    let y = Number(has('KeyS', 'ArrowDown')) - Number(has('KeyW', 'ArrowUp')) + this.stick.y;
    const length = Math.hypot(x, y);
    if (length > 1) { x /= length; y /= length; }
    if (length < 0.12) { x = 0; y = 0; }
    const input: StoryGameInput = {
      x, y, attack: this.attackQueue > 0,
      block: has('ShiftLeft', 'ShiftRight', 'KeyK') || this.blockPointers.size > 0,
      dodge: this.consume('dodge'), dragon: false, seal: false,
    };
    if (this.attackQueue > 0) this.attackQueue--;
    if (this.mouseAim) {
      const rect = this.scene.game.canvas.getBoundingClientRect();
      if (rect.width && rect.height) {
        const point = this.scene.cameras.main.getWorldPoint(
          (this.mouseAim.x - rect.left) * this.scene.scale.width / rect.width,
          (this.mouseAim.y - rect.top) * this.scene.scale.height / rect.height,
        );
        input.aimX = point.x;
        input.aimY = point.y;
      }
    }
    return input;
  }

  consumeInteract(): boolean { return this.consume('interact'); }
  consumeInventory(): boolean { return this.consume('inventory'); }
  consumeJournal(): boolean { return this.consume('journal'); }
  consumeMap(): boolean { return this.consume('map'); }
  consumePause(): boolean { return this.consume('pause'); }

  clear(): void {
    this.keys.clear();
    this.pressed.clear();
    this.attackQueue = 0;
    this.mouseHeld = false;
    this.mouseAim = undefined;
    this.stick = { x: 0, y: 0 };
    this.stickPointer = null;
    this.blockPointers.clear();
    this.root.querySelector<HTMLElement>('.story-stick i')?.style.removeProperty('transform');
    this.root.querySelectorAll('.active').forEach((button) => button.classList.remove('active'));
  }

  destroy(): void {
    this.clear();
    this.listeners.forEach((remove) => remove());
    this.listeners.length = 0;
    this.root.remove();
  }

  private consume(action: Action): boolean {
    const value = this.pressed.has(action);
    this.pressed.delete(action);
    return value;
  }

  private keyAction(code: string): Action | undefined {
    return ({ Space: 'dodge', KeyE: 'interact', Enter: 'interact', KeyI: 'inventory', Tab: 'journal', KeyM: 'map', Escape: 'pause' } as Record<string, Action>)[code];
  }

  private installStick(): void {
    const stick = this.root.querySelector<HTMLElement>('.story-stick')!;
    const knob = stick.querySelector<HTMLElement>('i')!;
    const move = (event: PointerEvent) => {
      const rect = stick.getBoundingClientRect();
      const radius = rect.width * 0.32;
      let x = event.clientX - rect.left - rect.width / 2;
      let y = event.clientY - rect.top - rect.height / 2;
      const length = Math.hypot(x, y);
      if (length > radius) { x *= radius / length; y *= radius / length; }
      this.stick = { x: x / radius, y: y / radius };
      this.mouseAim = undefined;
      knob.style.transform = `translate(${x}px, ${y}px)`;
    };
    this.listen(stick, 'pointerdown', (raw) => {
      const event = raw as PointerEvent;
      if (!this.active || this.stickPointer !== null) return;
      event.preventDefault();
      this.stickPointer = event.pointerId;
      stick.setPointerCapture(event.pointerId);
      move(event);
    });
    this.listen(stick, 'pointermove', (raw) => {
      const event = raw as PointerEvent;
      if (!this.active || event.pointerId !== this.stickPointer) return;
      event.preventDefault();
      move(event);
    });
    const release = (raw: Event) => {
      if ((raw as PointerEvent).pointerId !== this.stickPointer) return;
      this.stickPointer = null;
      this.stick = { x: 0, y: 0 };
      knob.style.transform = '';
    };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) this.listen(stick, event, release);
  }

  private installButtons(): void {
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action]')) {
      this.listen(button, 'pointerdown', (raw) => {
        const event = raw as PointerEvent;
        if (!this.active) return;
        event.preventDefault();
        event.stopPropagation();
        this.mouseAim = undefined;
        button.setPointerCapture(event.pointerId);
        button.classList.add('active');
        const action = button.dataset.action!;
        if (action === 'attack') this.attackQueue++;
        else if (action === 'block') this.blockPointers.add(event.pointerId);
        else this.pressed.add(action as Action);
      });
      const release = (raw: Event) => {
        button.classList.remove('active');
        this.blockPointers.delete((raw as PointerEvent).pointerId);
      };
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) this.listen(button, event, release);
    }
  }

  private isTextEntry(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable);
  }

  private listen(target: EventTarget, event: string, listener: (event: Event) => void): void {
    target.addEventListener(event, listener, { passive: false });
    this.listeners.push(() => target.removeEventListener(event, listener));
  }
}
