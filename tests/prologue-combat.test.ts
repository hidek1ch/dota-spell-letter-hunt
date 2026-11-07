import assert from 'node:assert/strict';
import test from 'node:test';
import { PrologueCombat, PROLOGUE_COMBAT_BALANCE as B, type PrologueCombatInput } from '../src/prologue/combat';

const input = (patch: Partial<PrologueCombatInput> = {}): PrologueCombatInput => ({ x: 0, y: 0, attack: false, dodge: false, block: false, ...patch });
function run(world: PrologueCombat, seconds: number, command: Partial<PrologueCombatInput> = {}) {
  for (let t = 0; t < seconds && !world.outcome; t += 1 / 120) world.update(Math.min(1 / 120, seconds - t), input(command));
}
const singleBandit = (armored = false) => new PrologueCombat('bandits', { player: { x: 300, y: 300 }, bandits: [{ id: 'bandit1', x: 355, y: 300 }], armored });

test('one attack edge means one physical strike even on a slow frame', () => {
  const world = singleBandit(); world.enemies[0].attackCooldown = 100;
  world.update(0.25, input({ attack: true, aimX: 355, aimY: 300 })); run(world, 0.8);
  assert.equal(world.events.filter(event => event.type === 'attack').length, 1);
  assert.equal(world.telemetry.acceptedSwordInputs, 1);
  assert.equal(world.enemies[0].hp, B.bandit.hp - B.player.strikes[0].damage);
});

test('sword only damages targets in its active hitbox, never during windup or behind the hero', () => {
  const world = new PrologueCombat('bandits', { player: { x: 300, y: 300 }, bandits: [{ id: 'front', x: 355, y: 300 }, { id: 'back', x: 245, y: 300 }] });
  world.enemies.forEach(enemy => { enemy.attackCooldown = 100; });
  world.update(0.05, input({ attack: true, aimX: 355, aimY: 300 }));
  assert.equal(world.enemies[0].hp, B.bandit.hp);
  run(world, 0.25);
  assert.equal(world.enemies[0].hp, B.bandit.hp - 22);
  assert.equal(world.enemies[1].hp, B.bandit.hp);
});

test('front guard blocks actual damage and a fresh guard produces a forgiving parry', () => {
  const world = singleBandit(), enemy = world.enemies[0]; enemy.attackCooldown = 100;
  world.update(0.01, input({ block: true, aimX: enemy.x, aimY: enemy.y }));
  world.damagePlayer(17, enemy);
  assert.equal(world.player.hp, 100); assert.equal(world.lesson.blocks, 1); assert.equal(world.lesson.parries, 1);
  run(world, 0.4, { block: true, aimX: enemy.x, aimY: enemy.y });
  world.damagePlayer(17, enemy);
  assert.equal(world.player.hp, 97); assert.equal(world.lesson.blocks, 2); assert.equal(world.lesson.parries, 1);
});

test('guard is directional and cannot protect the back', () => {
  const world = singleBandit(), enemy = world.enemies[0]; enemy.attackCooldown = 100;
  world.update(0.01, input({ block: true, aimX: 400, aimY: 300 }));
  enemy.x = 245;
  world.damagePlayer(17, enemy);
  assert.equal(world.player.hp, 83); assert.equal(world.lesson.blocks, 0);
});

test('dodge i-frames and damage immunity work; cooldown prevents repeated dodges', () => {
  const world = singleBandit(), enemy = world.enemies[0]; enemy.attackCooldown = 100;
  world.update(1 / 120, input({ dodge: true, x: -1 }));
  assert.equal(world.damagePlayer(17, enemy), false);
  run(world, 0.32);
  world.update(1 / 120, input({ dodge: true }));
  assert.equal(world.lesson.dodges, 1);
  assert.equal(world.damagePlayer(17, enemy), true);
  assert.equal(world.damagePlayer(17, enemy), false);
  assert.equal(world.player.hp, 83);
});

test('equipping ordinary armour changes actual incoming damage by its advertised amount', () => {
  const unarmored = singleBandit(), armored = singleBandit(true);
  unarmored.damagePlayer(17, unarmored.enemies[0]); armored.damagePlayer(17, armored.enemies[0]);
  assert.equal(unarmored.player.hp, 83); assert.equal(armored.player.hp, 87);
});

test('enemies visibly telegraph, hit an idle player and stop chasing beyond their leash', () => {
  const world = singleBandit(); run(world, 2);
  assert.ok(world.events.some(event => event.type === 'telegraph'));
  assert.ok(world.telemetry.enemyAttacks > 0); assert.ok(world.player.hp < 100);
  world.player.x = 2000; world.player.y = 2000;
  run(world, 5);
  const enemy = world.enemies[0];
  assert.ok(Math.hypot(enemy.x - enemy.home.x, enemy.y - enemy.home.y) <= 8.1);
  assert.equal(enemy.alerted, false);
});

test('the geometry callback governs dodges and enemy movement as well as normal walking', () => {
  let calls = 0;
  const world = new PrologueCombat('bandits', { player: { x: 100, y: 100 }, bandits: [{ id: 'bandit1', x: 250, y: 100 }],
    move: (position, direction, dt, _radius, speed) => { calls++; return { x: Math.min(180, Math.max(80, position.x + direction.x * dt * speed)), y: position.y + direction.y * dt * speed }; } });
  world.update(0.25, input({ dodge: true, x: 1 })); run(world, 0.2);
  assert.ok(calls > 1); assert.ok(world.player.x <= 180);
  assert.ok(world.enemies[0].x <= 180);
});

test('training exchanges real hits/blocks/dodges and ends in a scripted fall without killing either knight', () => {
  const world = new PrologueCombat('training', { player: { x: 960, y: 640 }, mentor: { x: 1120, y: 640 } });
  for (let frame = 0; frame < 120 * 35 && !world.outcome; frame++) {
    const p = world.player, mentor = world.enemies[0];
    const dx = mentor.x - p.x, dy = mentor.y - p.y, d = Math.max(1, Math.hypot(dx, dy));
    const needHits = world.lesson.hits < 3, needBlocks = !needHits && world.lesson.blocks < 2;
    world.update(1 / 120, input({ x: needHits && d > 55 ? dx / d : 0, y: needHits && d > 55 ? dy / d : 0,
      aimX: mentor.x, aimY: mentor.y, attack: needHits && d < 90 && frame % 60 === 0,
      block: needBlocks, dodge: !needHits && !needBlocks && world.lesson.dodges < 2 && p.dodgeCooldown <= 0 }));
  }
  assert.equal(world.outcome, 'knockdown', JSON.stringify(world.serialize()));
  assert.ok(world.lesson.hits >= 3 && world.lesson.blocks >= 2 && world.lesson.dodges >= 2);
  assert.ok(world.player.hp > 0 && world.enemies[0].hp > 0);
  assert.equal(world.player.state, 'Knockdown');
});

test('the roadside encounter is beatable through real repeated clicks and ordinary defence', () => {
  const world = new PrologueCombat('bandits', { player: { x: 1850, y: 1500 }, armored: true });
  for (let frame = 0; frame < 120 * 60 && !world.outcome; frame++) {
    const p = world.player;
    const enemy = world.enemies.filter(e => e.hp > 0).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    const dx = enemy.x - p.x, dy = enemy.y - p.y, d = Math.max(1, Math.hypot(dx, dy));
    const threat = world.enemies.some(e => e.hp > 0 && e.state === 'Telegraph' && e.stateTime > e.attackWindup - 0.2 && Math.hypot(e.x - p.x, e.y - p.y) < 100);
    world.update(1 / 120, input({ x: threat ? -dy / d : d > 55 ? dx / d : 0, y: threat ? dx / d : d > 55 ? dy / d : 0,
      aimX: enemy.x, aimY: enemy.y, attack: !threat && d < 90 && frame % 30 === 0, dodge: threat && p.dodgeCooldown <= 0, block: threat }));
  }
  assert.equal(world.outcome, 'victory', JSON.stringify(world.serialize()));
  assert.ok(world.enemies.every(enemy => enemy.hp === 0));
  assert.ok(world.telemetry.damageDealt >= B.bandit.hp * 3);
});

test('an idle roadside player can genuinely lose; the combat stops at zero without repeated damage', () => {
  const world = singleBandit(); run(world, 30);
  assert.equal(world.outcome, 'death'); assert.equal(world.player.hp, 0); assert.equal(world.player.state, 'Dead');
  const snapshot = world.serialize(); run(world, 5);
  assert.deepEqual(world.serialize(), snapshot);
});
