import assert from 'node:assert/strict';
import test from 'node:test';
import { StoryTransitions } from '../src/prologue/RunSession';

test('story transitions validate named spawns and keep their lock through both scene fades', () => {
  const manager = new StoryTransitions();
  assert.equal(manager.request('PrologueArmory', 'missing'), false);
  assert.equal(manager.busy, false);
  assert.equal(manager.request('PrologueArmory', 'courtyard'), true);
  assert.equal(manager.request('PrologueHall', 'courtyard'), false);
  assert.deepEqual(manager.consume(), { scene: 'PrologueArmory', spawn: 'courtyard' });
  assert.equal(manager.consume(), null);
  assert.equal(manager.busy, true);
  assert.equal(manager.request('PrologueCourtyard', 'armory-return'), false);
  manager.complete();
  assert.equal(manager.request('PrologueCourtyard', 'armory-return'), true);
});
