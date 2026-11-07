import { LESSON_REQUIREMENTS, type Point } from './state';

/** Provisional, ordinary sword combat only. No dragon/ring mechanics exist in the prologue. */
export const PROLOGUE_COMBAT_BALANCE = {
  player: { hp: 100, speed: 190, radius: 12, hurtTime: 0.18, invulnerability: 0.65, armorReduction: 4, comboWindow: 0.52,
    strikes: [
      { damage: 22, range: 70, arc: 1.65, windup: 0.12, active: 0.13, recovery: 0.20 },
      { damage: 26, range: 76, arc: 1.9, windup: 0.13, active: 0.13, recovery: 0.21 },
      { damage: 34, range: 83, arc: 2.1, windup: 0.17, active: 0.15, recovery: 0.26 },
    ],
    dodge: { duration: 0.29, invulnerability: 0.28, cooldown: 0.8, speed: 440 },
    block: { arc: 2.9, parryWindow: 0.3, damageMultiplier: 0.15, movementMultiplier: 0.45, immunity: 0.16, parryStun: 0.55 },
  },
  training: { requirements: LESSON_REQUIREMENTS, mentorHp: 200, speed: 125, damage: 8, floorHealth: 35,
    range: 88, arc: 1.85, windup: 0.9, active: 0.18, recovery: 0.7, cooldown: 0.65, aggro: 420, leash: 480, hurtTime: 0.16, finalWindup: 0.85 },
  bandit: { hp: 95, speed: 110, damage: 17, radius: 13, range: 74, arc: 1.75, windup: 0.78, active: 0.18,
    recovery: 0.65, cooldown: 0.6, aggro: 330, leash: 490, hurtTime: 0.22, hitImmunity: 0.13 },
} as const;
export type PrologueActorState = 'Idle' | 'Walk' | 'Telegraph' | 'Attack' | 'Recovery' | 'Dodge' | 'Block' | 'Hurt' | 'Dead' | 'Knockdown';
export interface PrologueActor extends Point {
  id: string; kind: 'hero' | 'mentor' | 'bandit'; hp: number; maxHp: number; facing: number;
  state: PrologueActorState; stateTime: number; invulnerable: number; attackIndex: number;
  radius: number; attackWindup: number; attackDuration: number; attackActive: number; dodgeCooldown: number;
  home: Point; attackCooldown: number; hitIds: Set<string>; queuedAttack: boolean; comboNext: number;
  comboTimer: number; attackTriggered: boolean; dodgeX: number; dodgeY: number; alerted: boolean;
}
export interface PrologueEffect extends Point {
  id: number; kind: 'slash' | 'telegraph' | 'dash' | 'impact' | 'parry'; angle: number; radius: number;
  arc: number; t: number; duration: number; color: number; ownerId: string;
}
export interface PrologueCombatEvent extends Point { type: string; actorId?: string; sourceId?: string; amount?: number; detail?: string }
export interface PrologueCombatInput extends Point { aimX?: number; aimY?: number; attack: boolean; block: boolean; dodge: boolean }
export interface PrologueCombatOptions {
  player: Point; health?: number; maxHealth?: number; armored?: boolean; mentor?: Point;
  bandits?: Array<Point & { id: string }>;
  move?: (position: Point, input: Point, dt: number, radius: number, speed: number) => Point;
}
const B = PROLOGUE_COMBAT_BALANCE;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const difference = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
function inArc(from: Point, target: Point & { radius: number }, facing: number, radius: number, arc: number): boolean {
  const d = distance(from, target);
  return d <= radius + target.radius && Math.abs(difference(Math.atan2(target.y - from.y, target.x - from.x), facing)) <= arc / 2 + Math.asin(Math.min(1, target.radius / Math.max(d, 1)));
}
function actor(id: string, kind: PrologueActor['kind'], position: Point, hp: number): PrologueActor {
  return { id, kind, ...position, hp, maxHp: hp, facing: kind === 'hero' ? -Math.PI / 2 : Math.PI / 2,
    state: 'Idle', stateTime: 0, invulnerable: 0, attackIndex: 0, radius: kind === 'hero' ? B.player.radius : B.bandit.radius,
    attackWindup: 0, attackDuration: 0, attackActive: 0, dodgeCooldown: 0, home: { ...position }, attackCooldown: 0,
    hitIds: new Set(), queuedAttack: false, comboNext: 0, comboTimer: 0, attackTriggered: false, dodgeX: 0, dodgeY: 0, alerted: false };
}

/** Pure, deterministic simulation. The supplied movement callback enforces the scene geometry. */
export class PrologueCombat {
  readonly player: PrologueActor;
  readonly enemies: PrologueActor[];
  readonly effects: PrologueEffect[] = [];
  readonly events: PrologueCombatEvent[] = [];
  readonly lesson = { hits: 0, blocks: 0, dodges: 0, parries: 0 };
  readonly telemetry = { swordInputs: 0, acceptedSwordInputs: 0, damageDealt: 0, damageTaken: 0, avoidedHits: 0, enemyAttacks: 0 };
  outcome: null | 'knockdown' | 'victory' | 'death' = null;
  elapsed = 0;
  private effectId = 1;
  private blockTime = 0;
  private finale = false;

  constructor(readonly mode: 'training' | 'bandits', readonly options: PrologueCombatOptions) {
    this.player = actor('hero', 'hero', options.player, options.maxHealth ?? B.player.hp);
    this.player.hp = Math.max(0, Math.min(this.player.maxHp, options.health ?? this.player.maxHp));
    this.enemies = mode === 'training' ? [actor('mentor', 'mentor', options.mentor ?? { x: 1120, y: 640 }, B.training.mentorHp)] :
      (options.bandits ?? [{ id: 'bandit-1', x: 1890, y: 1430 }, { id: 'bandit-2', x: 2070, y: 1390 }, { id: 'bandit-3', x: 2030, y: 1560 }]).map(p => actor(p.id, 'bandit', p, B.bandit.hp));
    this.enemies.forEach((enemy, index) => { enemy.attackCooldown = index * 0.45; });
  }
  get actors(): PrologueActor[] { return [this.player, ...this.enemies]; }
  get lessonReady(): boolean { return this.lesson.hits >= LESSON_REQUIREMENTS.hits && this.lesson.blocks >= LESSON_REQUIREMENTS.blocks && this.lesson.dodges >= LESSON_REQUIREMENTS.dodges; }

  /** Action edges are consumed once per outer update; block is a genuinely held guard. */
  update(dt: number, input: PrologueCombatInput): void {
    if (!Number.isFinite(dt) || dt <= 0 || this.outcome) return;
    if (input.attack) this.telemetry.swordInputs++;
    let remaining = Math.min(dt, 0.25), first = true;
    const continued = { ...input, attack: false, dodge: false };
    while (remaining > 0 && !this.outcome) {
      const step = Math.min(remaining, 1 / 120);
      this.tick(step, first ? input : continued); first = false; remaining -= step;
    }
  }
  private tick(dt: number, input: PrologueCombatInput): void {
    this.elapsed += dt;
    for (const a of this.actors) {
      a.stateTime += dt; a.invulnerable = Math.max(0, a.invulnerable - dt);
      a.attackCooldown = Math.max(0, a.attackCooldown - dt); a.dodgeCooldown = Math.max(0, a.dodgeCooldown - dt); a.comboTimer = Math.max(0, a.comboTimer - dt);
    }
    if (this.mode === 'training' && this.lessonReady && !this.finale) {
      this.finale = true; this.state(this.player, 'Idle'); this.player.queuedAttack = false;
      const mentor = this.enemies[0]; this.state(mentor, 'Walk');
      this.clearWarnings(mentor.id); this.event('lesson-ready', this.player);
    }
    if (!this.finale) this.updatePlayer(dt, input);
    for (const enemy of this.enemies) if (enemy.hp > 0) this.updateEnemy(enemy, dt);
    for (const effect of this.effects) effect.t += dt;
    for (let i = this.effects.length - 1; i >= 0; i--) if (this.effects[i].t >= this.effects[i].duration) this.effects.splice(i, 1);
    if (this.player.hp <= 0) { this.state(this.player, 'Dead'); this.outcome = 'death'; this.event('death', this.player); }
    else if (this.mode === 'bandits' && this.enemies.every(enemy => enemy.hp <= 0)) { this.outcome = 'victory'; this.event('victory', this.player); }
  }
  private updatePlayer(dt: number, input: PrologueCombatInput): void {
    const p = this.player;
    const magnitude = Math.hypot(input.x, input.y), scale = Math.max(1, magnitude);
    const x = input.x / scale, y = input.y / scale;
    const aimed = input.aimX !== undefined && input.aimY !== undefined && Math.hypot(input.aimX - p.x, input.aimY - p.y) > 4;
    const facing = aimed ? Math.atan2(input.aimY! - p.y, input.aimX! - p.x) : magnitude > 0.12 ? Math.atan2(y, x) : p.facing;
    if (p.state === 'Dodge') {
      this.move(p, { x: p.dodgeX, y: p.dodgeY }, dt, B.player.dodge.speed);
      if (p.stateTime >= B.player.dodge.duration) this.state(p, 'Idle');
      return;
    }
    if (p.state === 'Hurt') { if (p.stateTime >= B.player.hurtTime) this.state(p, 'Idle'); return; }
    if (input.dodge && p.dodgeCooldown <= 0) {
      p.facing = facing; p.dodgeX = magnitude > 0.12 ? x / Math.hypot(x, y) : Math.cos(facing); p.dodgeY = magnitude > 0.12 ? y / Math.hypot(x, y) : Math.sin(facing);
      p.invulnerable = Math.max(p.invulnerable, B.player.dodge.invulnerability); p.dodgeCooldown = B.player.dodge.cooldown; p.queuedAttack = false;
      this.state(p, 'Dodge'); this.lesson.dodges++; this.event('dodge', p); this.effect('dash', p, facing, 24, 0, B.player.dodge.duration, 0xa1bbc5); return;
    }
    if (p.state === 'Attack') {
      if (input.attack && !p.queuedAttack) { p.queuedAttack = true; this.telemetry.acceptedSwordInputs++; }
      const strike = B.player.strikes[p.attackIndex];
      if (!p.attackTriggered && p.stateTime >= strike.windup) {
        p.attackTriggered = true; this.effect('slash', p, p.facing, strike.range, strike.arc, strike.active + 0.1, 0xd4d5bf); this.event('attack', p);
      }
      if (p.stateTime >= strike.windup && p.stateTime <= strike.windup + strike.active) for (const enemy of this.enemies) {
        if (enemy.hp > 0 && !p.hitIds.has(enemy.id) && inArc(p, enemy, p.facing, strike.range, strike.arc)) {
          p.hitIds.add(enemy.id); if (this.damageEnemy(enemy, strike.damage, p)) this.lesson.hits++;
        }
      }
      this.move(p, { x, y }, dt, B.player.speed * 0.23);
      if (p.stateTime >= p.attackDuration) {
        p.comboNext = (p.attackIndex + 1) % 3; p.comboTimer = B.player.comboWindow;
        if (p.queuedAttack) this.startSword(p.comboNext, facing); else this.state(p, 'Idle');
      }
      return;
    }
    p.facing = facing;
    if (input.attack) { this.telemetry.acceptedSwordInputs++; this.startSword(p.comboTimer > 0 ? p.comboNext : 0, facing); return; }
    if (input.block) {
      if (p.state !== 'Block') { this.state(p, 'Block'); this.blockTime = 0; }
      this.blockTime += dt;
      this.move(p, { x, y }, dt, B.player.speed * B.player.block.movementMultiplier);
      return;
    }
    this.blockTime = 0;
    if (p.state === 'Block') this.state(p, 'Idle');
    this.move(p, { x, y }, dt, B.player.speed);
    const next = magnitude > 0.12 ? 'Walk' : 'Idle'; if (p.state !== next) this.state(p, next);
  }
  private startSword(index: number, facing: number): void {
    const p = this.player, s = B.player.strikes[index];
    p.attackIndex = index; p.facing = facing; p.attackWindup = s.windup; p.attackActive = s.active; p.attackDuration = s.windup + s.active + s.recovery;
    p.attackTriggered = false; p.hitIds.clear(); p.queuedAttack = false; this.state(p, 'Attack');
  }
  private updateEnemy(enemy: PrologueActor, dt: number): void {
    const c = enemy.kind === 'mentor' ? B.training : B.bandit;
    if (this.finale && enemy.kind === 'mentor') {
      enemy.facing = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
      if (enemy.state === 'Telegraph' && enemy.attackIndex === 3) {
        if (enemy.stateTime >= B.training.finalWindup) {
          this.effect('slash', enemy, enemy.facing, c.range, c.arc, 0.3, 0xd7bb7f);
          this.state(this.player, 'Knockdown'); this.state(enemy, 'Recovery'); this.outcome = 'knockdown'; this.event('knockdown', this.player);
        }
      } else if (distance(enemy, this.player) > c.range - 15) this.move(enemy, this.direction(enemy, this.player), dt, c.speed);
      else {
        enemy.attackIndex = 3; enemy.attackWindup = B.training.finalWindup; this.state(enemy, 'Telegraph');
        this.effect('telegraph', enemy, enemy.facing, c.range, c.arc, B.training.finalWindup, 0xd7bb7f);
      }
      return;
    }
    if (enemy.state === 'Hurt') { if (enemy.stateTime >= c.hurtTime) this.state(enemy, 'Idle'); return; }
    if (enemy.state === 'Telegraph') {
      if (enemy.stateTime >= c.windup) {
        enemy.hitIds.clear(); this.state(enemy, 'Attack'); this.telemetry.enemyAttacks++;
        this.effect('slash', enemy, enemy.facing, c.range, c.arc, c.active + 0.1, 0xd6876b); this.event('enemy-attack', enemy);
      }
      return;
    }
    if (enemy.state === 'Attack') {
      if (!enemy.hitIds.has(this.player.id) && inArc(enemy, this.player, enemy.facing, c.range, c.arc)) {
        enemy.hitIds.add(this.player.id); this.damagePlayer(c.damage, enemy);
      }
      if (enemy.state === 'Attack' && enemy.stateTime >= c.active) { enemy.attackCooldown = c.cooldown; this.state(enemy, 'Recovery'); }
      return;
    }
    if (enemy.state === 'Recovery') { if (enemy.stateTime >= c.recovery) this.state(enemy, 'Idle'); return; }
    const awayFromHome = distance(this.player, enemy.home);
    if (awayFromHome > c.leash || (!enemy.alerted && distance(enemy, this.player) > c.aggro)) {
      enemy.alerted = false;
      if (distance(enemy, enemy.home) > 8) { enemy.facing = Math.atan2(enemy.home.y - enemy.y, enemy.home.x - enemy.x); if (enemy.state !== 'Walk') this.state(enemy, 'Walk'); this.move(enemy, this.direction(enemy, enemy.home), dt, c.speed); }
      else if (enemy.state !== 'Idle') this.state(enemy, 'Idle');
      return;
    }
    enemy.alerted = true; enemy.facing = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    if (distance(enemy, this.player) <= c.range - 9 && enemy.attackCooldown <= 0) {
      enemy.attackIndex = (enemy.attackIndex + 1) % 3; enemy.attackWindup = c.windup; enemy.attackActive = c.active; enemy.attackDuration = c.windup + c.active + c.recovery;
      this.state(enemy, 'Telegraph'); this.effect('telegraph', enemy, enemy.facing, c.range, c.arc, c.windup, 0xca7d60); this.event('telegraph', enemy);
    } else if (distance(enemy, this.player) > 42) {
      if (enemy.state !== 'Walk') this.state(enemy, 'Walk'); this.move(enemy, this.direction(enemy, this.player), dt, c.speed);
    } else if (enemy.state !== 'Idle') this.state(enemy, 'Idle');
  }
  damagePlayer(raw: number, source: PrologueActor): boolean {
    const p = this.player;
    if (this.outcome || p.hp <= 0) return false;
    if (p.invulnerable > 0) { this.telemetry.avoidedHits++; this.event('evade', p); return false; }
    let amount = Math.max(1, raw - (this.options.armored ? B.player.armorReduction : 0));
    const facingSource = Math.atan2(source.y - p.y, source.x - p.x);
    if (p.state === 'Block' && Math.abs(difference(facingSource, p.facing)) <= B.player.block.arc / 2) {
      this.lesson.blocks++; const parry = this.blockTime <= B.player.block.parryWindow;
      if (parry) {
        this.lesson.parries++; amount = 0; this.state(source, 'Hurt'); source.attackCooldown = B.player.block.parryStun; this.clearWarnings(source.id);
        this.effect('parry', p, p.facing, 38, 1.2, 0.3, 0xead9a7);
      } else amount = this.mode === 'training' ? 0 : Math.round(amount * B.player.block.damageMultiplier);
      p.invulnerable = B.player.block.immunity; this.event(parry ? 'parry' : 'block', p, amount, source.id);
      p.hp = Math.max(0, p.hp - amount); this.telemetry.damageTaken += amount; return true;
    }
    if (this.mode === 'training') amount = Math.min(amount, Math.max(0, p.hp - B.training.floorHealth));
    amount = Math.min(p.hp, amount); p.hp -= amount; p.invulnerable = B.player.invulnerability; p.queuedAttack = false;
    this.state(p, p.hp > 0 ? 'Hurt' : 'Dead'); this.telemetry.damageTaken += amount; this.event('hit', p, amount, source.id); return true;
  }
  damageEnemy(target: PrologueActor, amount: number, source = this.player): boolean {
    if (target.hp <= 0 || target.invulnerable > 0 || this.outcome || this.finale) return false;
    const actual = Math.min(amount, this.mode === 'training' ? Math.max(0, target.hp - 1) : target.hp);
    target.hp -= actual; this.telemetry.damageDealt += actual; this.event('hit', target, actual, source.id);
    if (target.hp <= 0) { this.state(target, 'Dead'); this.event('defeated', target); }
    else { target.invulnerable = B.bandit.hitImmunity; this.state(target, 'Hurt'); this.clearWarnings(target.id); }
    return true;
  }
  private direction(from: Point, to: Point): Point { const d = Math.max(1, distance(from, to)); return { x: (to.x - from.x) / d, y: (to.y - from.y) / d }; }
  private move(a: PrologueActor, input: Point, dt: number, speed: number): void {
    const point = this.options.move ? this.options.move(a, input, dt, a.radius, speed) : { x: a.x + input.x * speed * dt, y: a.y + input.y * speed * dt };
    a.x = point.x; a.y = point.y;
  }
  private state(a: PrologueActor, state: PrologueActorState): void { a.state = state; a.stateTime = 0; }
  private clearWarnings(ownerId: string): void { for (let i = this.effects.length - 1; i >= 0; i--) if (this.effects[i].ownerId === ownerId && this.effects[i].kind === 'telegraph') this.effects.splice(i, 1); }
  private effect(kind: PrologueEffect['kind'], owner: PrologueActor, angle: number, radius: number, arc: number, duration: number, color: number): void { this.effects.push({ id: this.effectId++, kind, x: owner.x, y: owner.y, angle, radius, arc, t: 0, duration, color, ownerId: owner.id }); }
  private event(type: string, a: PrologueActor, amount?: number, sourceId?: string): void { this.events.push({ type, x: a.x, y: a.y, actorId: a.id, amount, sourceId }); }
  serialize() { return { mode: this.mode, outcome: this.outcome, elapsed: this.elapsed, player: { ...this.player, hitIds: undefined }, enemies: this.enemies.map(a => ({ ...a, hitIds: undefined })), lesson: { ...this.lesson }, telemetry: { ...this.telemetry } }; }
}
