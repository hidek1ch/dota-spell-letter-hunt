import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState, armorDamageReduction, CLUE_IDS, type PrologueState } from '../src/prologue/state';
import { applyAction, canEnterLocation, currentObjective } from '../src/prologue/progression';
import { SaveManager, SAVE_KEY, serializeSave, deserializeSave, validateState, type StorageLike } from '../src/prologue/SaveManager';

function castleReady(): PrologueState {
  const state = createInitialState();
  applyAction(state, { type: 'startTraining' });
  applyAction(state, { type: 'recordLesson', hits: 3, blocks: 2, dodges: 2 });
  applyAction(state, { type: 'finishTraining' }); applyAction(state, { type: 'rise' });
  return state;
}
function questReady(): PrologueState {
  const state = castleReady();
  for (const type of ['talkFather', 'talkHeir', 'obtainMap', 'acceptWagonQuest'] as const) assert.equal(applyAction(state, { type }).allowed, true);
  applyAction(state, { type: 'visit', location: 'PrologueRoad', position: { x: 600, y: 900 } });
  return state;
}
class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

test('new prologue begins human, before awakening, keeper ceremony and annual deadline', () => {
  const state = createInitialState();
  assert.equal(state.location, 'PrologueCourtyard');
  assert.deepEqual(state.inventory, ['sword']);
  for (const key of ['firstAwakeningSeen', 'keeperRingReceived', 'heroKnowsDragon', 'playerExperiencedDragon', 'heroRemembersDragon', 'keeperYearStarted'] as const) assert.equal(state.flags[key], false);
  assert.equal(canEnterLocation(state, 'PrologueArmory'), false);
  assert.equal(canEnterLocation(state, 'PrologueRoad'), false);
  assert.equal(validateState(state).valid, true);
});

test('lesson cannot finish through dialogue alone and castle opens only after rise', () => {
  const state = createInitialState();
  assert.equal(applyAction(state, { type: 'finishTraining' }).allowed, false);
  applyAction(state, { type: 'startTraining' });
  applyAction(state, { type: 'recordLesson', hits: 3, blocks: 1, dodges: 2 });
  assert.equal(applyAction(state, { type: 'finishTraining' }).allowed, false);
  applyAction(state, { type: 'recordLesson', hits: 3, blocks: 2, dodges: 2 });
  assert.equal(applyAction(state, { type: 'finishTraining' }).allowed, true);
  assert.equal(canEnterLocation(state, 'PrologueHall'), false);
  assert.equal(applyAction(state, { type: 'talkFather' }).allowed, false);
  applyAction(state, { type: 'rise' });
  assert.equal(canEnterLocation(state, 'PrologueHall'), true);
  assert.ok(state.dialogueEvents.includes('childhood-memory'));
});

test('official road quest has real prerequisites and cannot expose unobserved clues', () => {
  const state = castleReady();
  assert.equal(applyAction(state, { type: 'acceptWagonQuest' }).allowed, false);
  assert.equal(applyAction(state, { type: 'inspectClue', id: 'wheel-ruts' }).allowed, false);
  assert.equal(applyAction(state, { type: 'defeatBandits' }).allowed, false);
  assert.equal(state.journal.filter(entry => entry.kind === 'clue').length, 0);
  assert.equal(state.flags.wagonCluesSeen.length, 0);
});

test('clues can be inspected in either order; repeated interactions never duplicate items or journal entries', () => {
  for (const order of [CLUE_IDS, [...CLUE_IDS].reverse()]) {
    const state = questReady();
    applyAction(state, { type: 'inspectClue', id: order[0] });
    assert.equal(state.journal.filter(entry => entry.kind === 'clue').length, 1);
    applyAction(state, { type: 'inspectClue', id: order[0] });
    assert.equal(state.flags.wagonCluesSeen.length, 1);
    assert.equal(applyAction(state, { type: 'resolveWagon' }).allowed, false);
    applyAction(state, { type: 'inspectClue', id: order[1] });
    assert.equal(applyAction(state, { type: 'resolveWagon' }).allowed, false, 'a real battle is also required');
    applyAction(state, { type: 'defeatBandits' });
    assert.equal(state.flags.wagonResolved, false, 'battle victory does not automatically complete the investigation');
    applyAction(state, { type: 'resolveWagon' });
    const count = state.journal.length;
    applyAction(state, { type: 'acceptWagonQuest' }); applyAction(state, { type: 'resolveWagon' });
    assert.equal(state.journal.length, count);
    assert.deepEqual(state.inventory, ['sword', 'dispatch']);
    assert.equal(state.flags.wagonResolved, true);
    assert.equal(validateState(state).valid, true);
  }
});

test('ordinary armour is a real, reversible equipment choice and cannot duplicate its reward', () => {
  const state = castleReady();
  assert.equal(armorDamageReduction(state), 0);
  applyAction(state, { type: 'equipArmor' }); applyAction(state, { type: 'equipArmor' });
  assert.equal(state.inventory.filter(item => item === 'training-armor').length, 1);
  assert.equal(armorDamageReduction(state), 4);
  applyAction(state, { type: 'unequipArmor' });
  assert.equal(armorDamageReduction(state), 0);
  assert.equal(state.inventory.includes('training-armor'), true);
});

test('repeating rise cannot heal the player later or replay its unique story reward', () => {
  const state = castleReady(); state.health = 40;
  assert.equal(applyAction(state, { type: 'rise' }).changed, false);
  assert.equal(state.health, 40);
  state.checkpoint = { location: 'PrologueRoad', position: { x: 1600, y: 1130 } };
  assert.equal(validateState(state).valid, false, 'a checkpoint must respect the same road gate as normal movement');
});

test('active and completed quest objectives take priority over optional equipment', () => {
  const state = questReady();
  assert.match(currentObjective(state), /улики/);
  for (const id of CLUE_IDS) applyAction(state, { type: 'inspectClue', id });
  assert.match(currentObjective(state), /стоянку/);
  applyAction(state, { type: 'defeatBandits' }); applyAction(state, { type: 'resolveWagon' });
  assert.match(currentObjective(state), /завершён/);
});

test('checkpoint respawn preserves discoveries, equipment and quests instead of resetting the story', () => {
  const state = questReady(); applyAction(state, { type: 'equipArmor' });
  applyAction(state, { type: 'inspectClue', id: 'torn-cloth' });
  applyAction(state, { type: 'setCheckpoint', location: 'PrologueRoad', position: { x: 1600, y: 1130 } });
  state.health = 0; state.position = { x: 2000, y: 1450 };
  applyAction(state, { type: 'respawn' });
  assert.deepEqual(state.position, { x: 1600, y: 1130 });
  assert.equal(state.health, 100); assert.equal(state.flags.wagonQuestActive, true);
  assert.deepEqual(state.flags.wagonCluesSeen, ['torn-cloth']);
  assert.equal(state.equipped.armor, 'training-armor');
});

test('save round trip after one clue restores position, inventory, quest and observed journal only', () => {
  const state = questReady(); applyAction(state, { type: 'inspectClue', id: 'wheel-ruts' });
  state.position = { x: 800, y: 900 };
  const loaded = deserializeSave(serializeSave(state, 12345));
  assert.equal(loaded.status, 'ok');
  if (loaded.status === 'ok') { assert.deepEqual(loaded.state, state); loaded.state.inventory.push('training-armor'); }
  assert.equal(state.inventory.includes('training-armor'), false, 'loaded state is a detached object');
});

test('save validation rejects premature dragon knowledge, annual deadline and duplicate rewards', () => {
  for (const key of ['firstAwakeningSeen', 'keeperRingReceived', 'heroKnowsDragon', 'playerExperiencedDragon', 'heroRemembersDragon', 'keeperYearStarted'] as const) {
    const state = createInitialState(); state.flags[key] = true;
    assert.equal(validateState(state).valid, false, key);
    assert.throws(() => serializeSave(state));
  }
  const duplicate = createInitialState(); duplicate.inventory.push('sword');
  assert.equal(validateState(duplicate).valid, false);
  const invalid = createInitialState(); invalid.health = -1;
  assert.equal(validateState(invalid).valid, false);
});

test('corrupt and incompatible save files return a bounded error instead of throwing', () => {
  assert.equal(deserializeSave('{').status, 'corrupt');
  assert.equal(deserializeSave(null).status, 'empty');
  const raw = JSON.parse(serializeSave(createInitialState())); raw.state.health = 999;
  assert.equal(deserializeSave(JSON.stringify(raw)).status, 'corrupt');
  raw.version = 2;
  assert.equal(deserializeSave(JSON.stringify(raw)).status, 'incompatible');
});

test('last valid save is recoverable after slot corruption and settings survive clear/new game', () => {
  const storage = new MemoryStorage(), manager = new SaveManager(storage);
  storage.setItem('np.settings', '{"volume":0.4}');
  assert.equal(manager.hasSave(), false);
  const first = createInitialState(); assert.equal(manager.save(first).status, 'saved');
  const next = castleReady(); assert.equal(manager.save(next).status, 'saved');
  storage.setItem(SAVE_KEY, '{corrupted');
  const recovered = manager.load(); assert.equal(recovered.status, 'ok');
  if (recovered.status === 'ok') { assert.equal(recovered.recovered, true); assert.deepEqual(recovered.state, first); }
  assert.equal(manager.save(next).status, 'saved');
  assert.equal(storage.getItem(SAVE_KEY + '.corrupt'), '{corrupted');
  manager.clearSlot();
  assert.equal(manager.hasSave(), false);
  assert.equal(storage.getItem('np.settings'), '{"volume":0.4}');
  assert.equal(manager.save(createInitialState()).status, 'saved');
  const loaded = manager.load(); if (loaded.status === 'ok') assert.equal(loaded.state.flags.trainingComplete, false);
});

test('browser storage denial is reported without crashing or deleting the slot', () => {
  const blocked: StorageLike = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  const manager = new SaveManager(blocked);
  assert.equal(manager.load().status, 'unavailable');
  assert.equal(manager.save(createInitialState()).status, 'failed');
  assert.equal(manager.clearSlot().status, 'failed');
});
