import assert from 'node:assert/strict';
import test from 'node:test';
import { STORY_MAPS, storyGeometry, type StoryMap } from '../src/prologue/maps';
import { DIALOGUES, CLUE_CONTENT } from '../src/prologue/content';
import { canOccupy, getSolidRects, movePlayer } from '../src/exploration/movement';
import { STORY_LOCATIONS } from '../src/prologue/state';
import type { Point, Rect } from '../src/exploration/types';

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const rectDistance = (point: Point, rect: Rect) => Math.hypot(Math.max(rect.x - point.x, 0, point.x - rect.x - rect.width), Math.max(rect.y - point.y, 0, point.y - rect.y - rect.height));

/** Flood the authored world using the same circle occupancy as runtime movement.
 * The grid is narrower than all solid footprints. It checks approach routes,
 * rather than merely asserting that a target's own coordinate is unblocked.
 */
function reachable(map: StoryMap): Point[] {
  const step = 24, geometry = storyGeometry(map);
  const width = Math.floor((map.width - 24) / step) + 1;
  const height = Math.floor((map.height - 24) / step) + 1;
  const walkable = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    walkable[y * width + x] = Number(canOccupy({ x: 12 + x * step, y: 12 + y * step }, geometry));
  let start = -1, best = Infinity;
  for (let i = 0; i < walkable.length; i++) if (walkable[i]) {
    const d = distance(map.spawn, { x: 12 + i % width * step, y: 12 + Math.floor(i / width) * step });
    if (d < best) { best = d; start = i; }
  }
  assert.ok(best < step * 1.5, map.id + ' starts in reachable open space');
  const seen = new Uint8Array(walkable.length), queue = [start]; seen[start] = 1;
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head], x = index % width, y = Math.floor(index / width);
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (seen[next] || !walkable[next]) continue;
      seen[next] = 1; queue.push(next);
    }
  }
  return queue.map(index => ({ x: 12 + index % width * step, y: 12 + Math.floor(index / width) * step }));
}

test('five authored locations have collision-free spawns and reciprocal stable doors', () => {
  assert.deepEqual(Object.keys(STORY_MAPS).sort(), [...STORY_LOCATIONS].sort());
  const globalIds = new Set<string>();
  for (const map of Object.values(STORY_MAPS)) {
    const geometry = storyGeometry(map);
    for (const [id, point] of Object.entries(map.spawns)) assert.ok(canOccupy(point, geometry), `${map.id}/${id} spawn blocked`);
    assert.ok(canOccupy(map.spawn, geometry), map.id);
    for (const item of [...map.props, ...map.doors, ...map.npcs, ...map.clues, ...map.objects]) {
      assert.ok(!globalIds.has(item.id), `duplicate stable object id: ${item.id}`);
      globalIds.add(item.id);
    }
    for (const door of map.doors) {
      const target = STORY_MAPS[door.target];
      assert.ok(target.spawns[door.targetSpawn], `${map.id}/${door.id} target spawn missing`);
      assert.ok(target.doors.some(back => back.target === map.id), `${map.id}/${door.id} is one-way`);
    }
    assert.ok(map.props.every(item => item.width > 0 && item.height > 0));
  }
});

test('all doors, NPCs, clues, interactable objects and return spawns are reachable on foot', () => {
  for (const map of Object.values(STORY_MAPS)) {
    const positions = reachable(map);
    for (const door of map.doors) assert.ok(positions.some(point => rectDistance(point, door) <= 60), `${map.id}/${door.id} door unreachable`);
    for (const target of [...map.npcs, ...map.clues, ...map.objects])
      assert.ok(positions.some(point => distance(point, target) <= 66), `${map.id}/${target.id} interaction unreachable`);
    for (const [id, spawn] of Object.entries(map.spawns))
      assert.ok(positions.some(point => distance(point, spawn) <= 30), `${map.id}/${id} return spawn disconnected`);
    for (const enemy of map.encounter?.enemies ?? [])
      assert.ok(positions.some(point => distance(point, enemy) <= 30), `${enemy.id} starts in inaccessible terrain`);
  }
});

test('the road offers two distinct clue locations in either order and a human encounter', () => {
  const road = STORY_MAPS.PrologueRoad;
  assert.deepEqual(road.clues.map(clue => clue.id).sort(), ['torn-cloth', 'wheel-ruts']);
  assert.ok(distance(road.clues[0], road.clues[1]) > 1000);
  assert.equal(road.encounter?.enemies.length, 3);
  assert.ok(road.encounter!.enemies.every(enemy => enemy.id.startsWith('bandit-')));
  assert.equal(road.objects.filter(object => object.action === 'resolveWagon').length, 1);
  assert.ok(road.roads.length >= 2, 'loop routes should offer a choice');
  assert.equal(STORY_MAPS.PrologueCourtyard.doors.find(door => door.target === road.id)?.gate, 'quest');
});

test('every NPC points to actual short dialogue without late-story exposition', () => {
  const roles = new Set<string>();
  for (const map of Object.values(STORY_MAPS)) for (const resident of map.npcs) {
    roles.add(resident.role);
    const dialogue = DIALOGUES[resident.dialogueId];
    assert.ok(dialogue && dialogue.lines.length > 0, resident.id);
    assert.ok(dialogue.lines.every(line => line.length < 260), resident.id);
  }
  assert.deepEqual([...roles].sort(), ['armorer', 'father', 'heir', 'helper', 'mentor', 'scribe']);
  for (const dialogue of Object.values(DIALOGUES)) assert.doesNotMatch(dialogue.lines.join(' '), /демон|Кровавый Завет|кольцо хранителя|отец погиб/i);
  assert.equal(Object.keys(CLUE_CONTENT).length, 2);
});

test('NPCs and furniture share collision geometry while door openings remain usable', () => {
  const map = STORY_MAPS.PrologueCourtyard, geometry = storyGeometry(map);
  const mentor = map.npcs.find(resident => resident.role === 'mentor')!;
  const stopped = movePlayer({ x: mentor.x - 80, y: mentor.y }, { x: 1, y: 0 }, 2, geometry);
  assert.ok(Math.abs(stopped.x - (mentor.x - mentor.width! / 2 - 12)) < 1e-5);
  assert.ok(getSolidRects(geometry).length > map.props.filter(prop => prop.solid).length);
  const openGate = movePlayer({ x: 960, y: 170 }, { x: 0, y: -1 }, 2, geometry);
  assert.equal(openGate.y, 12);
  const wall = movePlayer({ x: 850, y: 170 }, { x: 0, y: -1 }, 2, geometry);
  assert.equal(wall.y, 108);
});
