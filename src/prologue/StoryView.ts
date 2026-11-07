import Phaser from 'phaser';
import type { StoryMap } from './maps';

/** Coordinates always denote the footpoint/collision centre. All actor pixels use 2×. */
export interface StoryPlayerPose {
  x: number; y: number; facing: number; stateTime: number; state: string;
  attackIndex?: number; invulnerable?: number;
}

/** Structural render contracts keep the view independent of combat/story progression. */
interface RenderActor extends StoryPlayerPose {
  id: string; hp: number; maxHp: number; kind?: string; name?: string;
}
interface RenderEffect {
  id: number | string; kind: string; x: number; y: number; t: number; duration: number;
  angle?: number; radius?: number; arc?: number; width?: number; length?: number;
  color?: number; ownerId?: string;
}
interface ActorView { sprite: Phaser.GameObjects.Sprite; hp: number; flash: number }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; t: number }

const TILE = 48;
const ACTOR_SCALE = 2;
const TEXTURES = ['p-floor-stone', 'p-floor-castle', 'p-floor-grass', 'p-floor-dirt', 'p-floor-gravel'];
const PROP_TEXTURE: Record<string, string> = {
  dummy: 'p-dummy', weaponrack: 'p-rack', rack: 'p-rack', crate: 'p-crate',
  barrel: 'p-barrel', chest: 'p-chest', bench: 'p-bench', bed: 'p-bench',
  tree: 'p-tree', bush: 'p-bush', rock: 'p-rock', cart: 'p-cart', sign: 'p-sign',
  torch: 'p-torch', banner: 'p-banner', bookshelf: 'p-bookshelf',
  desk: 'p-desk', table: 'p-desk', maptable: 'p-desk', anvil: 'p-anvil',
  campfire: 'p-campfire', door: 'p-door',
};
// These source concepts use a frontal/perspective silhouette. The collision plan is flat.
const PLANAR_PLACEHOLDERS = new Set(['weaponrack', 'rack', 'table', 'desk', 'maptable', 'bench', 'bed', 'bookshelf']);

/** Flat, tile-built extension of LocationView: world geometry is the collision plan. */
export class StoryView {
  public readonly hero: Phaser.GameObjects.Sprite;
  private objects: Phaser.GameObjects.GameObject[] = [];
  private tilemap?: Phaser.Tilemaps.Tilemap;
  private doors: Phaser.GameObjects.Graphics;
  private shadows: Phaser.GameObjects.Graphics;
  private ground: Phaser.GameObjects.Graphics;
  private weapons: Phaser.GameObjects.Graphics;
  private health: Phaser.GameObjects.Graphics;
  private focus: Phaser.GameObjects.Graphics;
  private npcs = new Map<string, Phaser.GameObjects.Sprite>();
  private npcLabels = new Map<string, Phaser.GameObjects.Text>();
  private actors = new Map<string, ActorView>();
  private highlighted: string | null = null;
  private clock = 0;
  private sparks: Spark[] = [];
  private seenEffects = new Set<number | string>();

  constructor(private scene: Phaser.Scene, private def: StoryMap) {
    this.drawFloor();
    this.drawWalls();
    this.doors = this.graphics(55);
    this.drawDoors();
    for (const prop of def.props) this.drawProp(prop);
    this.drawClues();
    this.drawObjects();
    for (const npc of def.npcs) {
      const texture = npc.role === 'heir' ? 'p-heir' : npc.role === 'father' || npc.role === 'mentor' ? 'p-knight' : 'p-recruit';
      const sprite = this.actorSprite(npc.x, npc.y, texture);
      this.npcs.set(npc.id, sprite);
      if (npc.role === 'armorer') sprite.setTint(0xcab9a0);
      if (npc.role === 'scribe') sprite.setTint(0xacaeaf);
      this.npcLabels.set(npc.id, this.label(npc.x, npc.y - 94, npc.name, '#d2c3a4', 12));
    }
    this.shadows = this.graphics(900);
    this.ground = this.graphics(910);
    this.weapons = this.graphics(6000);
    this.health = this.graphics(6100);
    this.focus = this.graphics(6200);
    this.hero = this.actorSprite(def.spawn.x, def.spawn.y, 'p-hero');
  }

  update(player: StoryPlayerPose, enemies: RenderActor[], effects: RenderEffect[], dt: number): void {
    this.clock += Math.min(dt, 0.1);
    this.shadows.clear(); this.ground.clear(); this.weapons.clear(); this.health.clear(); this.focus.clear();
    this.pose(this.hero, player);
    this.shadow(player.x, player.y, true);
    this.drawWeapon(player, false);
    const ids = new Set(enemies.map(actor => actor.id));
    for (const [id, view] of this.actors) {
      if (!ids.has(id)) { view.sprite.destroy(); this.actors.delete(id); }
    }
    for (const npc of this.def.npcs) {
      const sprite = this.npcs.get(npc.id)!;
      // Training uses the real mentor actor at the same location; never draw a duplicate.
      sprite.setVisible(!ids.has(npc.id));
      this.npcLabels.get(npc.id)?.setVisible(sprite.visible);
      if (sprite.visible) {
        sprite.setFrame(1 + (Math.floor(this.clock * 0.7) % 5 === 4 ? 1 : 0));
        this.shadow(npc.x, npc.y);
      }
    }
    for (const actor of enemies) {
      let view = this.actors.get(actor.id);
      if (!view) {
        const texture = actor.id.includes('mentor') || actor.kind === 'mentor' ? 'p-knight' : this.scene.textures.exists('p-bandit') ? 'p-bandit' : 'p-recruit';
        view = { sprite: this.actorSprite(actor.x, actor.y, texture), hp: actor.hp, flash: 0 };
        this.actors.set(actor.id, view);
      }
      if (actor.hp < view.hp) { view.flash = 0.14; this.hitSparks(actor.x, actor.y - 25); }
      view.hp = actor.hp;
      view.flash = Math.max(0, view.flash - dt);
      this.pose(view.sprite, actor);
      if (view.flash > 0) view.sprite.setTintFill(0xf4dfb4);
      else if (actor.kind !== 'mentor' && !actor.id.includes('mentor')) view.sprite.setTint(0xb8a58f);
      this.shadow(actor.x, actor.y);
      if (actor.hp > 0) {
        this.drawWeapon(actor, true);
        if (actor.hp < actor.maxHp || actor.state.toLowerCase() === 'telegraph') this.healthBar(actor);
      }
    }
    const livingEffects = new Set<number | string>();
    for (const effect of effects) {
      livingEffects.add(effect.id);
      const owner = effect.ownerId === 'hero' || effect.ownerId === 'player' ? player : enemies.find(a => a.id === effect.ownerId);
      this.drawEffect(effect, owner);
      if ((effect.kind === 'hit' || effect.kind === 'impact' || effect.kind === 'parry') && !this.seenEffects.has(effect.id)) this.hitSparks(effect.x, effect.y - 15);
    }
    this.seenEffects = livingEffects;
    this.drawSparks(Math.min(dt, 0.1));
    this.drawHighlight();
  }

  highlight(id: string | null): void {
    if (id === this.highlighted) return;
    this.highlighted = id;
    this.drawDoors();
  }

  destroy(): void {
    for (const object of this.objects) if (object.scene) object.destroy();
    this.objects = [];
    this.tilemap?.destroy(); this.tilemap = undefined;
    this.npcs.clear(); this.npcLabels.clear(); this.actors.clear(); this.sparks = []; this.seenEffects.clear();
  }

  private drawFloor(): void {
    const key = 'prologue-terrain-atlas';
    if (!this.scene.textures.exists(key)) {
      const atlas = this.scene.textures.createCanvas(key, TILE * TEXTURES.length, TILE)!;
      const context = atlas.getContext();
      context.imageSmoothingEnabled = false;
      TEXTURES.forEach((texture, index) => context.drawImage(this.scene.textures.get(texture).getSourceImage() as HTMLImageElement, index * TILE, 0));
      atlas.refresh(); atlas.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    const grass = this.def.background === 'grass';
    const data = Array.from({ length: Math.ceil(this.def.height / TILE) }, (_, y) =>
      Array.from({ length: Math.ceil(this.def.width / TILE) }, (_, x) => {
        if (grass) {
          const px = x * TILE + TILE / 2, py = y * TILE + TILE / 2;
          const road = this.def.roads?.some(r => r.points.some((point, i) => i > 0 && this.segmentDistance(px, py, r.points[i - 1], point) <= r.width / 2));
          return road ? ((x + y) % 7 === 0 ? 4 : 3) : 2;
        }
        return this.def.id === 'PrologueCourtyard' || ((x * 17 + y * 31) % 9 === 0) ? 0 : 1;
      }));
    this.tilemap = this.scene.make.tilemap({ data, tileWidth: TILE, tileHeight: TILE });
    const tiles = this.tilemap.addTilesetImage(key, key, TILE, TILE, 0, 0)!;
    this.own(this.tilemap.createLayer(0, tiles, 0, 0)!.setDepth(0));
  }

  private drawWalls(): void {
    const g = this.graphics(50);
    for (const r of this.def.walls) {
      // The visible outer edge exactly matches the solid rectangle: no perspective extrusion.
      g.fillStyle(0x172026, 1); g.fillRect(r.x, r.y, r.width, r.height);
      g.lineStyle(2, 0x69716b, 0.7); g.strokeRect(r.x + 1, r.y + 1, r.width - 2, r.height - 2);
      for (let y = r.y + 4; y < r.y + r.height - 4; y += 24) for (let x = r.x + 4; x < r.x + r.width - 4; x += 44) {
        const width = Math.min(40, r.x + r.width - 4 - x), height = Math.min(20, r.y + r.height - 4 - y);
        g.fillStyle(0x374247, 1); g.fillRect(x, y, width, height);
        g.fillStyle(0x555e5b, 0.6); g.fillRect(x, y, width, Math.min(2, height));
      }
    }
  }

  private drawDoors(): void {
    const g = this.doors; g.clear();
    for (const door of this.def.doors) {
      const hot = door.id === this.highlighted;
      g.fillStyle(hot ? 0x76613d : 0x49493e, 1); g.fillRect(door.x, door.y, door.width, door.height);
      g.lineStyle(hot ? 3 : 2, hot ? 0xf1d291 : 0xa49b75, hot ? 1 : 0.8);
      g.strokeRect(door.x + 2, door.y + 2, door.width - 4, door.height - 4);
      const cx = door.x + door.width / 2, cy = door.y + door.height / 2;
      const horizontal = door.width > door.height;
      const angle = horizontal ? (cy < this.def.height / 2 ? -Math.PI / 2 : Math.PI / 2) : (cx < this.def.width / 2 ? Math.PI : 0);
      const ux = Math.cos(angle), uy = Math.sin(angle);
      g.lineStyle(2, hot ? 0xffe2a1 : 0xbab292, 0.9);
      g.lineBetween(cx - ux * 9, cy - uy * 9, cx + ux * 9, cy + uy * 9);
      g.lineBetween(cx + ux * 9, cy + uy * 9, cx + ux * 2 - uy * 5, cy + uy * 2 + ux * 5);
      g.lineBetween(cx + ux * 9, cy + uy * 9, cx + ux * 2 + uy * 5, cy + uy * 2 - ux * 5);
    }
  }

  private drawProp(prop: StoryMap['props'][number]): void {
    const { x, y, width, height, kind, solid } = prop;
    const texture = PROP_TEXTURE[kind];
    if (texture && !PLANAR_PLACEHOLDERS.has(kind) && this.scene.textures.exists(texture)) {
      const source = this.scene.textures.get(texture).getSourceImage() as HTMLImageElement;
      // Integer-only pixels: never stretch a prop to a different aspect ratio.
      const scale = Math.max(1, Math.min(2, Math.floor(Math.min(width / source.width, height / source.height))));
      this.own(this.scene.add.image(x + width / 2, y + height / 2, texture).setScale(scale).setDepth(2000 + y + height));
      if (solid) {
        const g = this.graphics(45);
        g.fillStyle(0x10191b, 0.3); g.fillRect(x, y, width, height);
        g.lineStyle(1, 0x6f7762, 0.3); g.strokeRect(x, y, width, height);
      }
      return;
    }
    // ART_PLACEHOLDER: simple planar footprint for unapproved/unavailable prop artwork.
    const g = this.graphics(2000 + y + height);
    const cx = x + width / 2, cy = y + height / 2;
    g.fillStyle(0x253135, 1); g.fillRect(x, y, width, height);
    g.lineStyle(2, 0x7d8477, 0.8); g.strokeRect(x + 2, y + 2, width - 4, height - 4);
    if (kind === 'well' || kind === 'column') {
      g.fillStyle(kind === 'well' ? 0x18323b : 0x5c6b67); g.fillCircle(cx, cy, Math.min(width, height) * 0.34);
      g.lineStyle(4, 0x8a9486); g.strokeCircle(cx, cy, Math.min(width, height) * 0.39);
    } else if (kind === 'armor') {
      g.fillStyle(0x849392); g.fillRect(cx - width * 0.22, cy - height * 0.22, width * 0.44, height * 0.48);
      g.fillStyle(0xb0b6a4); g.fillRect(cx - width * 0.14, y + height * 0.08, width * 0.28, height * 0.22);
      g.fillStyle(0x19292c); g.fillRect(cx - width * 0.1, y + height * 0.18, width * 0.2, 3);
    } else if (kind === 'weaponrack' || kind === 'rack') {
      g.fillStyle(0x614c38); g.fillRect(x + 5, y + 5, width - 10, height - 10);
      g.fillStyle(0x243035); g.fillRect(x + 10, y + 9, width - 20, height - 18);
      for (let i = 0; i < Math.max(3, Math.floor(width / 40)); i++) {
        const sx = x + 23 + i * 38;
        g.lineStyle(3, 0xb4bcb3); g.lineBetween(sx, y + 8, sx, y + height - 15);
        g.lineStyle(2, 0xc3a674); g.lineBetween(sx - 6, y + height - 15, sx + 6, y + height - 15);
        g.lineStyle(3, 0x92704b); g.lineBetween(sx, y + height - 14, sx, y + height - 5);
      }
    } else if (kind === 'bookshelf') {
      g.fillStyle(0x735639); g.fillRect(x + 4, y + 4, width - 8, height - 8);
      for (let sx = x + 10; sx < x + width - 12; sx += 14) {
        g.fillStyle(Math.floor(sx / 14) % 2 ? 0x7c7453 : 0x6f4440); g.fillRect(sx, y + 9, 10, height - 18);
        g.fillStyle(0xc0a274, 0.7); g.fillRect(sx + 2, y + 13, 6, 2);
      }
    } else {
      g.fillStyle(0x786147); g.fillRect(x + 5, y + 5, width - 10, height - 10);
      g.lineStyle(1, 0xa88a62); g.lineBetween(x + 6, cy, x + width - 6, cy);
      if (['table', 'desk', 'maptable'].includes(kind)) {
        g.fillStyle(0xb9b18c); g.fillRect(x + width * 0.14, y + height * 0.2, width * 0.27, height * 0.48);
        g.lineStyle(1, 0x6f735f); g.lineBetween(x + width * 0.17, y + height * 0.3, x + width * 0.36, y + height * 0.52);
        g.fillStyle(0x4b5857); g.fillCircle(x + width * 0.72, cy, 9);
      }
    }
  }

  private drawClues(): void {
    const g = this.graphics(35);
    for (const clue of this.def.clues) {
      if (clue.id === 'wheel-ruts') {
        g.lineStyle(4, 0x41392b, 0.85);
        for (const side of [-15, 15]) for (let i = -2; i <= 2; i++) g.lineBetween(clue.x + side + i * 3, clue.y + i * 13, clue.x + side + (i + 1) * 3, clue.y + (i + 1) * 13 - 3);
      } else {
        g.fillStyle(0x814e45, 1);
        g.fillTriangle(clue.x - 18, clue.y - 10, clue.x + 20, clue.y - 5, clue.x - 6, clue.y + 13);
        g.lineStyle(2, 0xb38c76, 0.8); g.lineBetween(clue.x - 14, clue.y - 7, clue.x + 9, clue.y - 3);
      }
    }
  }

  private drawObjects(): void {
    const g = this.graphics(4800);
    for (const object of this.def.objects) {
      if (object.kind === 'document' || object.kind === 'map') {
        g.fillStyle(0xccc19b); g.fillRect(object.x - 11, object.y - 10, 22, 20);
        g.lineStyle(1, 0x72664c);
        for (let y = -5; y <= 5; y += 5) g.lineBetween(object.x - 7, object.y + y, object.x + 6, object.y + y);
      }
    }
  }

  private pose(sprite: Phaser.GameObjects.Sprite, actor: StoryPlayerPose): void {
    const state = actor.state.toLowerCase();
    const c = Math.cos(actor.facing), s = Math.sin(actor.facing);
    const direction = Math.abs(c) > Math.abs(s) ? (c > 0 ? 9 : 6) : (s > 0 ? 0 : 3);
    const moving = state === 'walk' || state === 'chase';
    let frame = moving ? Math.floor(actor.stateTime * 9) % 3 : 1;
    if (state === 'attack' || state === 'dodge') frame = Math.floor(actor.stateTime * 14) % 3;
    sprite.setPosition(Math.round(actor.x), Math.round(actor.y));
    sprite.setFrame(direction + frame).setDepth(2000 + actor.y).setRotation(0).setAlpha(1).clearTint();
    // ART_PLACEHOLDER animation extensions: original atlas supplies walk; action poses are procedural.
    if (state === 'attack') sprite.setRotation(Math.sin(actor.stateTime * 22) * 0.11);
    else if (state === 'hit' || state === 'hurt' || state === 'stagger') sprite.setRotation(Math.sin(actor.stateTime * 35) * 0.1).setTintFill(0xe4bba6);
    else if (state === 'dodge') sprite.setRotation(c * 0.25).setAlpha(0.7);
    else if (state === 'interact') sprite.setRotation(-0.06 * Math.sin(actor.stateTime * 8));
    else if (state === 'dead' || state === 'defeated' || state === 'fallen' || state === 'knockdown') sprite.setRotation(Math.PI / 2).setAlpha(0.45);
    else if (state === 'guard' || state === 'block') sprite.setTint(0xb7c9c5);
    if ((actor.invulnerable ?? 0) > 0 && state !== 'dodge') sprite.setAlpha(Math.sin(this.clock * 35) > 0 ? 0.7 : 1);
  }

  private drawWeapon(actor: StoryPlayerPose, hostile: boolean): void {
    const state = actor.state.toLowerCase();
    if (['dead', 'defeated', 'fallen', 'knockdown'].includes(state)) return;
    const g = this.weapons;
    const guard = state === 'guard' || state === 'block' || state === 'parry';
    if (guard) {
      g.lineStyle(4, 0xb4c8c7, 0.9);
      g.beginPath(); g.arc(actor.x, actor.y - 14, 31, actor.facing - 0.75, actor.facing + 0.75); g.strokePath();
    }
    if (state !== 'attack' && state !== 'telegraph' && !guard) return;
    const phase = state === 'attack' ? Math.sin(Math.min(1, actor.stateTime / 0.3) * Math.PI) : 0;
    const angle = actor.facing + (state === 'telegraph' ? -0.7 : -0.65 + phase * 1.4);
    const handX = actor.x + Math.cos(angle) * 17, handY = actor.y - 18 + Math.sin(angle) * 17;
    const tipX = handX + Math.cos(angle) * 37, tipY = handY + Math.sin(angle) * 37;
    g.lineStyle(5, 0x263237, 0.9); g.lineBetween(handX, handY, tipX, tipY);
    g.lineStyle(3, hostile ? 0xd3b397 : 0xd3d9ce, 1); g.lineBetween(handX, handY, tipX, tipY);
    g.lineStyle(2, 0xbea377); g.lineBetween(handX - Math.sin(angle) * 6, handY + Math.cos(angle) * 6, handX + Math.sin(angle) * 6, handY - Math.cos(angle) * 6);
  }

  private drawEffect(effect: RenderEffect, owner?: StoryPlayerPose): void {
    const progress = Phaser.Math.Clamp(effect.t / Math.max(0.001, effect.duration), 0, 1);
    const warning = effect.kind.startsWith('telegraph') || effect.kind === 'warning';
    const g = warning ? this.ground : this.weapons;
    const color = effect.color ?? (warning ? 0xcf765a : 0xe5cd93);
    const x = effect.kind === 'slash' && owner ? owner.x : effect.x;
    const y = effect.kind === 'slash' && owner ? owner.y : effect.y;
    const angle = effect.angle ?? owner?.facing ?? 0;
    const radius = effect.radius ?? 78, arc = effect.arc ?? 1.5;
    if (effect.kind === 'telegraph' || effect.kind === 'telegraph-cone' || effect.kind === 'warning') {
      g.fillStyle(color, 0.12 + progress * 0.13);
      g.beginPath(); g.moveTo(x, y); g.arc(x, y, radius, angle - arc / 2, angle + arc / 2); g.closePath(); g.fillPath();
      g.lineStyle(2, color, 0.75); g.strokePath();
      g.lineStyle(2, 0xf3c89b, progress); g.beginPath(); g.arc(x, y, radius * progress, angle - arc / 2, angle + arc / 2); g.strokePath();
    } else if (effect.kind === 'telegraph-circle') {
      g.fillStyle(color, 0.15); g.fillCircle(x, y, radius);
      g.lineStyle(2, color, 0.8); g.strokeCircle(x, y, radius);
      g.lineStyle(2, 0xf3c89b, progress); g.strokeCircle(x, y, radius * progress);
    } else if (effect.kind === 'telegraph-line') {
      const length = effect.length ?? 130, width = effect.width ?? 32;
      const ux = Math.cos(angle), uy = Math.sin(angle), sx = -uy * width / 2, sy = ux * width / 2;
      g.fillStyle(color, 0.2); g.lineStyle(2, color, 0.8);
      g.beginPath(); g.moveTo(x + sx, y + sy); g.lineTo(x + ux * length + sx, y + uy * length + sy);
      g.lineTo(x + ux * length - sx, y + uy * length - sy); g.lineTo(x - sx, y - sy); g.closePath(); g.fillPath(); g.strokePath();
    } else if (effect.kind === 'slash') {
      const sweep = angle - arc / 2 + progress * arc;
      g.lineStyle(7, color, (1 - progress) * 0.6); g.beginPath(); g.arc(x, y - 12, radius * 0.75, sweep - 0.4, sweep + 0.12); g.strokePath();
      g.lineStyle(2, 0xf8e7c6, 1 - progress); g.beginPath(); g.arc(x, y - 12, radius * 0.78, sweep - 0.25, sweep + 0.12); g.strokePath();
    } else if (effect.kind === 'dash') {
      g.lineStyle(2, 0xa5bab6, (1 - progress) * 0.6);
      for (const side of [-9, 0, 9]) g.lineBetween(x - Math.cos(angle) * 28 - Math.sin(angle) * side, y - Math.sin(angle) * 28 + Math.cos(angle) * side, x - Math.sin(angle) * side, y + Math.cos(angle) * side);
    } else if (effect.kind === 'parry' || effect.kind === 'block' || effect.kind === 'impact' || effect.kind === 'hit') {
      g.lineStyle(3, color, 1 - progress); g.strokeCircle(x, y - 14, 6 + progress * Math.min(radius, 32));
    }
  }

  private drawHighlight(): void {
    const g = this.focus;
    const npc = this.def.npcs.find(item => item.id === this.highlighted);
    const clue = this.def.clues.find(item => item.id === this.highlighted);
    const object = this.def.objects.find(item => item.id === this.highlighted);
    const target = npc ?? clue ?? object;
    if (!target) return;
    const pulse = 0.68 + Math.sin(this.clock * 4) * 0.18;
    g.lineStyle(2, 0xf0d69c, pulse); g.strokeEllipse(target.x, target.y + 2, npc ? 49 : 50, npc ? 17 : 29);
    g.fillStyle(0xe6cf94, pulse); g.fillCircle(target.x, target.y - (npc ? 104 : 24), 3);
  }

  private shadow(x: number, y: number, hero = false): void {
    this.shadows.fillStyle(0x081013, 0.4); this.shadows.fillEllipse(x, y - 2, 36, 12);
    if (hero) { this.shadows.lineStyle(1, 0x9bbeb5, 0.4); this.shadows.strokeEllipse(x, y - 1, 35, 13); }
  }

  private healthBar(actor: RenderActor): void {
    const g = this.health, y = actor.y - 94;
    g.fillStyle(0x101519, 0.95); g.fillRect(actor.x - 24, y, 48, 6);
    g.fillStyle(0xc38a70, 1); g.fillRect(actor.x - 23, y + 1, 46 * Math.max(0, actor.hp / actor.maxHp), 4);
  }

  private hitSparks(x: number, y: number): void {
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4 + this.clock, speed = 30 + i * 9;
      this.sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 0.2 + i * 0.025, t: 0 });
    }
    if (this.sparks.length > 180) this.sparks.splice(0, this.sparks.length - 180);
  }

  private drawSparks(dt: number): void {
    for (const spark of this.sparks) {
      spark.t += dt; spark.x += spark.vx * dt; spark.y += spark.vy * dt;
      this.weapons.fillStyle(0xf0d59a, Math.max(0, 1 - spark.t / spark.life));
      this.weapons.fillRect(Math.round(spark.x), Math.round(spark.y), 2, 2);
    }
    this.sparks = this.sparks.filter(spark => spark.t < spark.life);
  }

  private actorSprite(x: number, y: number, texture: string): Phaser.GameObjects.Sprite {
    return this.own(this.scene.add.sprite(x, y, texture, 1).setScale(ACTOR_SCALE).setOrigin(0.5, 1).setDepth(2000 + y));
  }
  private label(x: number, y: number, text: string, color: string, size: number): Phaser.GameObjects.Text {
    return this.own(this.scene.add.text(x, y, text, { fontFamily: 'Georgia, serif', fontSize: `${size}px`, color, stroke: '#142026', strokeThickness: 3 }).setOrigin(0.5).setDepth(5900));
  }
  private segmentDistance(x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Phaser.Math.Clamp(((x - a.x) * dx + (y - a.y) * dy) / Math.max(1, dx * dx + dy * dy), 0, 1);
    return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
  }
  private graphics(depth: number): Phaser.GameObjects.Graphics { return this.own(this.scene.add.graphics().setDepth(depth)); }
  private own<T extends Phaser.GameObjects.GameObject>(object: T): T { this.objects.push(object); return object; }
}
