import assert from 'node:assert/strict';
import test from 'node:test';
import { canOccupy, movePlayer } from '../src/exploration/movement';
import type { LocationGeometry } from '../src/exploration/types';
import { PrologueCombat, PROLOGUE_COMBAT_BALANCE as B, type PrologueActor } from '../src/prologue/combat';
import { STORY_MAPS, storyGeometry } from '../src/prologue/maps';
import { Navigator } from '../src/prologue/Navigator';

const courtyard = () => {
  const geometry = storyGeometry(STORY_MAPS.PrologueCourtyard);
  return { ...geometry, props: geometry.props.filter(prop => prop.id !== 'npc-collider-mentor') };
};
const idle = { x: 0, y: 0, attack: false, dodge: false, block: false };

test('the mentor physically routes around the actual courtyard well and completes the earned finale', () => {
  const geometry = courtyard(), navigation = new Navigator(geometry);
  let world: PrologueCombat;
  world = new PrologueCombat('training', {
    player: { x: 560, y: 660 }, mentor: { x: 790, y: 660 },
    move: (position, direction, dt, radius, speed) => {
      const actor = position as PrologueActor;
      return actor.kind === 'hero' ? movePlayer(position, direction, dt, geometry, radius, speed) :
        navigation.move(actor, world.lessonReady || actor.alerted ? world.player : actor.home, dt, radius, speed);
    },
  });
  // The manoeuvres have already been earned; this regression targets the final
  // approach after the last dodge left the well between the two characters.
  Object.assign(world.lesson, B.training.requirements);
  const mentor = world.enemies[0], frozenPlayer = { x: world.player.x, y: world.player.y };
  assert.equal(navigation.lineClear(mentor, world.player, mentor.radius), false);
  let wentAroundWell = false;
  for (let frame = 0; frame < 120 * 15 && !world.outcome; frame++) {
    const previous = { x: mentor.x, y: mentor.y };
    world.update(1 / 120, idle);
    assert.ok(canOccupy(mentor, geometry, mentor.radius), 'the mentor must never enter the well or another solid');
    assert.ok(Math.hypot(mentor.x - previous.x, mentor.y - previous.y) <= B.training.speed / 120 + 1e-5, 'no teleport');
    if (mentor.y < 590 - mentor.radius || mentor.y > 734 + mentor.radius) wentAroundWell = true;
  }
  assert.equal(world.outcome, 'knockdown', JSON.stringify(world.serialize()));
  assert.ok(wentAroundWell, 'the final approach must pass a real corner of the well');
  assert.deepEqual({ x: world.player.x, y: world.player.y }, frozenPlayer);
  assert.ok(navigation.telemetry.searches > 0 && navigation.telemetry.searches < 5, 'route is cached across fixed substeps');
});

test('navigation rejects a shortcut that clips a rectangle corner and keeps circle clearance', () => {
  const geometry = courtyard(), navigation = new Navigator(geometry);
  const actor = { id: 'knight', x: 560, y: 580 }, target = { x: 790, y: 580 };
  assert.equal(navigation.lineClear(actor, target, 13), false, 'ten pixels over the well is too close for a radius of thirteen');
  for (let frame = 0; frame < 120 * 6; frame++) {
    Object.assign(actor, navigation.move(actor, target, 1 / 120, 13, 125));
    assert.ok(canOccupy(actor, geometry, 13));
  }
  assert.ok(Math.hypot(actor.x - target.x, actor.y - target.y) < 1);
});

test('a moved target invalidates the old cached route without mixing different NPC routes', () => {
  const geometry = courtyard(), navigation = new Navigator(geometry);
  const a = { id: 'a', x: 560, y: 660 }, b = { id: 'b', x: 790, y: 660 };
  for (let frame = 0; frame < 120; frame++) {
    Object.assign(a, navigation.move(a, { x: 790, y: 660 }, 1 / 120));
    Object.assign(b, navigation.move(b, { x: 560, y: 660 }, 1 / 120));
  }
  const newTarget = { x: 900, y: 500 };
  for (let frame = 0; frame < 120 * 6; frame++) {
    Object.assign(a, navigation.move(a, newTarget, 1 / 120));
    assert.ok(canOccupy(a, geometry, 13));
  }
  assert.ok(Math.hypot(a.x - newTarget.x, a.y - newTarget.y) < 1);
  assert.ok(navigation.telemetry.searches <= 4);
});

test('an unreachable destination stays blocked and retries only at a bounded frequency', () => {
  const geometry: LocationGeometry = { width: 320, height: 240, spawn: { x: 50, y: 120 }, props: [],
    walls: [{ x: 150, y: 0, width: 20, height: 240 }] };
  const navigation = new Navigator(geometry), actor = { id: 'blocked', x: 60, y: 120 };
  for (let frame = 0; frame < 120 * 2; frame++) {
    Object.assign(actor, navigation.move(actor, { x: 260, y: 120 }, 1 / 120));
    assert.ok(canOccupy(actor, geometry, 13));
  }
  assert.deepEqual(actor, { id: 'blocked', x: 60, y: 120 });
  assert.ok(navigation.telemetry.searches <= 5);
});
