import Phaser from 'phaser';
import { movePlayer, canOccupy } from '../exploration/movement';
import type { LocationGeometry, Rect } from '../exploration/types';
import { audio } from '../systems/Audio';
import { queuePrologueAssets } from './AssetLoader';
import { DIALOGUES, CLUE_CONTENT, WAGON_RESOLUTION } from './content';
import { PrologueCombat, type PrologueActor, type PrologueCombatOptions } from './combat';
import { STORY_MAPS, storyGeometry, type StoryMap, type StoryNpc, type StoryDoor, type StoryObject, type StoryClue } from './maps';
import { MemorySequence } from './MemorySequence';
import { Navigator } from './Navigator';
import { applyAction, canEnterLocation, currentObjective, type ProgressAction } from './progression';
import { run, saves, storyTransitions } from './RunSession';
import { StoryHud, type StoryOverlay } from './StoryHud';
import { StoryInput, type StoryGameInput } from './StoryInput';
import { StoryView, type StoryPlayerPose } from './StoryView';
import { createInitialState, type Point, type PrologueState, type StoryLocationId } from './state';

type Mode = 'exploration' | 'training' | 'combat' | 'memory' | 'defeat' | 'transition';
type Interaction = { id: string; distance: number; prompt: string; act: () => void };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const rectDistance = (p: Point, r: Rect) => distance(p, { x: Phaser.Math.Clamp(p.x, r.x, r.x + r.width), y: Phaser.Math.Clamp(p.y, r.y, r.y + r.height) });

/** Main menu never instantiates the legacy final-boss simulation. */
export class PrologueMenu extends Phaser.Scene {
  private hud!: StoryHud;
  private view!: StoryView;
  constructor() { super('PrologueMenu'); }
  preload(): void { queuePrologueAssets(this); }
  create(): void {
    storyTransitions.complete();
    document.getElementById('interface')!.innerHTML = '';
    this.view = new StoryView(this, STORY_MAPS.PrologueCourtyard);
    this.view.update({ x: 1140, y: 680, facing: -Math.PI / 2, state: 'Idle', stateTime: 0 }, [], [], 0);
    this.cameras.main.setBounds(0, 0, 1920, 1280).centerOn(1040, 640);
    this.hud = new StoryHud({
      onNewGame: () => {
        void audio.unlock();
        // The HUD has already confirmed replacement. Settings use a different key.
        saves.clearSlot();
        run.state = createInitialState(STORY_MAPS.PrologueCourtyard.spawn);
        const saved = saves.save(run.state);
        this.scene.start('PrologueCourtyard', { notice: saved.status === 'saved' ? undefined : 'Сохранение недоступно. Прогресс пока хранится только до закрытия страницы.' });
      },
      onContinue: () => {
        void audio.unlock();
        const loaded = saves.load();
        if (loaded.status !== 'ok') { this.hud.message(loaded.message ?? 'Сохранение не найдено. Начните новую игру.'); return; }
        run.state = loaded.state;
        this.scene.start(loaded.state.location, { restore: true, notice: loaded.message });
      },
      onExitToMenu: () => {}, onResume: () => {}, onEquipArmor: () => {},
      onTests: () => this.scene.start('Game'),
    });
    const loaded = saves.load();
    this.hud.showMenu(loaded.status === 'ok');
    if (!['ok', 'empty'].includes(loaded.status)) this.hud.message(loaded.message ?? 'Сохранение повреждено. Можно начать новую игру.');
    this.events.once('shutdown', () => { this.hud.destroy(); this.view.destroy(); });
  }
  update(_time: number, delta: number): void { audio.update(Math.min(delta / 1000, 0.05), 'menu'); }
}

/** One independent Phaser scene per region; state and transitions have no scene ownership. */
export class StoryLocationScene extends Phaser.Scene {
  private map!: StoryMap;
  private geometry!: LocationGeometry;
  private state!: PrologueState;
  private view!: StoryView;
  private controls!: StoryInput;
  private hud!: StoryHud;
  private world: PrologueCombat | null = null;
  private pose!: StoryPlayerPose;
  private memory: MemorySequence | null = null;
  private mode: Mode = 'transition';
  private saveClock = 0;
  private hudClock = 0;
  private lastLesson = '';
  private motion = { attack: 0, dodge: 0, cooldown: 0, combo: 0, comboTime: 0, dx: 0, dy: 0 };
  private startData: { spawn?: string; restore?: boolean; notice?: string } = {};
  private saveStatus = 'saved';
  private readonly visibility = () => { if (document.hidden) this.pauseForBlur(); };
  private readonly blur = () => this.pauseForBlur();
  private readonly unload = () => this.persist();

  constructor(key: StoryLocationId) { super(key); }
  init(data: { spawn?: string; restore?: boolean; notice?: string }): void { this.startData = data ?? {}; }
  preload(): void { queuePrologueAssets(this); }
  create(): void {
    this.map = STORY_MAPS[this.scene.key as StoryLocationId];
    if (!run.state) run.state = createInitialState();
    this.state = run.state;
    if (!canEnterLocation(this.state, this.map.id)) { this.scene.start('PrologueCourtyard'); return; }
    this.world = null; this.memory = null; this.mode = 'transition'; this.saveClock = 0; this.hudClock = 0; this.lastLesson = '';
    this.motion = { attack: 0, dodge: 0, cooldown: 0, combo: 0, comboTime: 0, dx: 0, dy: 0 };
    this.geometry = storyGeometry(this.map);
    let spawn = this.startData.spawn ? this.map.spawns[this.startData.spawn] : this.state.location === this.map.id ? this.state.position : this.map.spawn;
    if (!spawn || !canOccupy(spawn, this.geometry)) spawn = this.map.spawn;
    applyAction(this.state, { type: 'visit', location: this.map.id, position: spawn });
    if (!this.startData.restore) applyAction(this.state, { type: 'setCheckpoint', location: this.map.id, position: spawn });
    this.pose = { ...spawn, facing: -Math.PI / 2, state: 'Idle', stateTime: 0 };
    document.getElementById('interface')!.innerHTML = '';
    this.view = new StoryView(this, this.map);
    this.controls = new StoryInput(this);
    this.controls.enabled = false;
    this.hud = new StoryHud({
      onNewGame: () => this.scene.start('PrologueMenu'), onContinue: () => {},
      onExitToMenu: () => { this.persist(); this.scene.start('PrologueMenu'); },
      onResume: () => {
        this.controls.clear();
        this.controls.enabled = !this.memory && this.mode !== 'defeat' && this.mode !== 'transition' && !this.hud.modalOpen;
      },
      onEquipArmor: () => {
        if (!this.state.inventory.includes('training-armor')) return;
        this.action({ type: this.state.equipped.armor ? 'unequipArmor' : 'equipArmor' });
        if (this.world) this.world.options.armored = this.state.equipped.armor !== null;
        this.hud.showOverlay('inventory', this.state, this.map);
      },
      onOverlay: () => { this.controls.enabled = false; this.persist(); },
    });
    this.hud.showGame(this.state, this.map, currentObjective(this.state));
    this.draw(0);
    const camera = this.cameras.main;
    camera.setBounds(0, 0, this.map.width, this.map.height);
    camera.startFollow(this.view.hero, true, 0.12, 0.12).centerOn(spawn.x, spawn.y);
    camera.fadeIn(280, 0, 0, 0);
    camera.once('camerafadeincomplete', () => {
      storyTransitions.complete(); this.mode = 'exploration';
      if (this.state.flags.trainingComplete && !this.state.training.risen) this.beginMemory();
      else if (this.map.id === 'PrologueCourtyard' && this.state.training.started && !this.state.flags.trainingComplete) this.startLesson();
      else this.ensureRoadCombat();
      this.controls.enabled = !this.hud.modalOpen && !this.memory;
    });
    if (this.startData.notice) this.hud.message(this.startData.notice);
    this.persist();
    document.addEventListener('visibilitychange', this.visibility);
    window.addEventListener('blur', this.blur);
    window.addEventListener('pagehide', this.unload);
    this.installHarness();
    this.events.once('shutdown', () => {
      this.persist(); this.memory?.destroy(); this.memory = null;
      this.controls.destroy(); this.hud.destroy(); this.view.destroy();
      document.removeEventListener('visibilitychange', this.visibility);
      window.removeEventListener('blur', this.blur); window.removeEventListener('pagehide', this.unload);
      if (new URLSearchParams(location.search).get('test') === '1') delete (window as TestWindow).__prologue;
    });
  }

  update(_time: number, delta: number): void { this.step(Math.min(Math.max(delta / 1000, 0), 0.05)); }

  private step(dt: number): void {
    if (!this.controls || !dt || this.mode === 'transition') return;
    if (this.memory) {
      // A memory uses the same pause overlay as normal play.
      if (!document.hidden && document.hasFocus() && !this.hud.modalOpen) this.memory.update(dt);
      return;
    }
    if (this.hud.modalOpen || this.mode === 'defeat') { this.controls.enabled = false; return; }
    if (!this.controls.enabled) { this.controls.clear(); this.controls.enabled = true; }
    if (this.controls.consumePause()) { this.openOverlay('pause'); return; }
    if (this.controls.consumeInventory()) { this.openOverlay('inventory'); return; }
    if (this.controls.consumeJournal()) { this.openOverlay('journal'); return; }
    if (this.controls.consumeMap()) { this.openOverlay('map'); return; }
    this.state.playtimeSeconds += dt;
    const input = this.controls.sample();
    if (this.world && !this.world.outcome) {
      this.world.options.armored = !!this.state.equipped.armor;
      this.world.update(dt, input);
      this.state.position = { x: this.world.player.x, y: this.world.player.y };
      this.state.health = this.world.player.hp;
      this.pose = this.world.player;
      for (const event of this.world.events.splice(0)) {
        if (event.type === 'attack') audio.play('sword');
        else if (event.type === 'hit') audio.play(event.actorId === 'hero' ? 'hurt' : 'hit');
        else if (event.type === 'parry' || event.type === 'block') audio.play('hit');
        else if (event.type === 'dodge') audio.play('dodge');
      }
      if (this.mode === 'training') {
        const lesson = this.world.lesson, key = `${lesson.hits},${lesson.blocks},${lesson.dodges}`;
        if (key !== this.lastLesson) { this.lastLesson = key; this.action({ type: 'recordLesson', ...lesson }); }
      }
      if (this.world.outcome === 'knockdown') {
        this.action({ type: 'finishTraining' }); this.controls.enabled = false;
        this.draw(dt); this.beginMemory(); return;
      }
      if (this.world.outcome === 'death') { this.defeated(); this.draw(dt); return; }
      if (this.world.outcome === 'victory') {
        this.world.effects.length = 0;
        this.action({ type: 'defeatBandits' }); this.mode = 'exploration';
        this.hud.message('Стоянка свободна. Осмотрите повозку: E.');
      }
    } else this.moveFreely(dt, input);
    this.ensureRoadCombat();
    const checkpoint = this.map.spawns.checkpoint;
    if (checkpoint && distance(this.pose, checkpoint) < 70 && (this.state.checkpoint.location !== this.map.id || distance(this.state.checkpoint.position, checkpoint) > 1) &&
      !this.world?.enemies.some(enemy => enemy.hp > 0 && distance(this.pose, enemy) < 350)) {
      this.action({ type: 'setCheckpoint', location: this.map.id, position: checkpoint });
      this.hud.message('Безопасная точка у дороги сохранена.');
    }
    const interaction = this.nearestInteraction();
    if (this.controls.consumeInteract() && interaction) {
      if (this.world && !this.world.outcome && (this.mode === 'training' || this.world.enemies.some(enemy => enemy.hp > 0 && distance(this.pose, enemy) < 350))) this.hud.message(this.mode === 'training' ? 'Сначала завершите упражнение.' : 'Сначала защититесь от нападающих.');
      else { this.pose.state = 'Interact'; this.pose.stateTime = 0; interaction.act(); }
    }
    if (Math.hypot(input.x, input.y) > 0.1) audio.play('step');
    audio.update(dt, this.mode === 'combat' ? 'boss' : 'training');
    this.saveClock += dt;
    if (this.saveClock >= 5) { this.saveClock = 0; this.persist(); }
    this.draw(dt, interaction);
  }

  private moveFreely(dt: number, input: StoryGameInput): void {
    const p = this.pose, m = this.motion;
    p.stateTime += dt; m.cooldown = Math.max(0, m.cooldown - dt); m.comboTime = Math.max(0, m.comboTime - dt);
    if (m.dodge > 0) {
      m.dodge -= dt; Object.assign(p, movePlayer(p, { x: m.dx, y: m.dy }, dt, this.geometry, 12, 440)); p.state = 'Dodge';
    } else {
      const length = Math.hypot(input.x, input.y);
      if (input.aimX !== undefined && input.aimY !== undefined) p.facing = Math.atan2(input.aimY - p.y, input.aimX - p.x);
      else if (length > 0.1) p.facing = Math.atan2(input.y, input.x);
      if (input.dodge && m.cooldown <= 0) {
        m.dodge = 0.29; m.cooldown = 0.8; m.attack = 0; p.state = 'Dodge'; p.stateTime = 0;
        m.dx = length > 0.1 ? input.x / length : Math.cos(p.facing); m.dy = length > 0.1 ? input.y / length : Math.sin(p.facing); audio.play('dodge');
      } else if (m.attack > 0) { m.attack -= dt; p.state = 'Attack'; }
      else if (input.attack) {
        p.attackIndex = m.comboTime > 0 ? m.combo : 0; m.combo = ((p.attackIndex ?? 0) + 1) % 3; m.comboTime = 1; m.attack = 0.46; p.state = 'Attack'; p.stateTime = 0; audio.play('sword');
      } else {
        const next = input.block ? 'Block' : length > 0.1 ? 'Walk' : 'Idle';
        if (p.state !== next) { p.state = next; p.stateTime = 0; }
      }
      if (p.state !== 'Dodge') Object.assign(p, movePlayer(p, input, dt, this.geometry, 12, input.block ? 85 : m.attack > 0 ? 44 : 190));
    }
    this.state.position = { x: p.x, y: p.y };
    // A victorious combat simulation must not keep control of a free-roaming actor.
    if (this.world?.outcome === 'victory') { this.world.player.x = p.x; this.world.player.y = p.y; }
  }

  private draw(dt: number, interaction = this.nearestInteraction()): void {
    this.view.update(this.pose, this.world?.enemies ?? [], this.world?.effects ?? [], dt);
    this.view.highlight(interaction?.id ?? null);
    this.hudClock += dt;
    if (this.hudClock < 0.08 && dt > 0) return;
    this.hudClock = 0;
    const info = this.mode === 'training' ? { lesson: this.world?.lesson, message: 'Наставник: бейте, затем встречайте удар защитой.' } :
      this.mode === 'combat' ? { message: 'Нападающие у стоянки. Shift / K — защита · Пробел — уклонение.' } : null;
    this.hud.setObjective(currentObjective(this.state));
    this.hud.update(this.state, { ...this.pose, hp: this.state.health }, info, interaction?.prompt ?? '');
  }

  private nearestInteraction(): Interaction | undefined {
    if (this.mode === 'memory' || this.mode === 'transition' || this.mode === 'defeat') return;
    const choices: Interaction[] = [];
    for (const door of this.map.doors) choices.push({ id: door.id, distance: rectDistance(this.pose, door), prompt: `E — ${door.prompt}`, act: () => this.useDoor(door) });
    for (const npc of this.map.npcs) choices.push({ id: npc.id, distance: distance(this.pose, npc), prompt: `E — ${npc.name}: поговорить`, act: () => this.talk(npc) });
    for (const object of this.map.objects) choices.push({ id: object.id, distance: distance(this.pose, object), prompt: `E — ${object.title}`, act: () => this.useObject(object) });
    for (const clue of this.map.clues) choices.push({ id: clue.id, distance: distance(this.pose, clue), prompt: `E — ${this.state.flags.wagonCluesSeen.includes(clue.id) ? 'Снова осмотреть' : 'Осмотреть'}: ${clue.title}`, act: () => this.inspectClue(clue) });
    return choices.filter(choice => choice.distance <= 84).sort((a, b) => a.distance - b.distance)[0];
  }

  private talk(npc: StoryNpc): void {
    let id = npc.dialogueId;
    if (npc.role === 'mentor') id = this.state.training.risen ? 'mentor-after' : 'mentor';
    if (npc.role === 'scribe' && this.state.flags.castleMapUnlocked) {
      id = this.state.flags.wagonQuestActive ? 'scribe-active' : this.state.flags.wagonResolved ? 'scribe-active' :
        this.state.flags.fatherIntroSeen && this.state.flags.rivalMet ? 'scribe-assignment' : 'scribe';
    }
    const dialogue = DIALOGUES[id];
    if (!dialogue) return;
    this.controls.enabled = false;
    this.hud.showDialogue(dialogue.speaker, dialogue.lines, () => {
      if (dialogue.action) {
        const result = this.action({ type: dialogue.action });
        if (result.allowed && dialogue.action === 'startTraining') this.startLesson();
      }
    }, dialogue.action === 'startTraining' ? 'Начать урок' : undefined);
  }

  private useObject(object: StoryObject): void {
    this.controls.enabled = false;
    if (object.action === 'resolveWagon') {
      if (!this.state.flags.banditsDefeated || this.state.flags.wagonCluesSeen.length < 2) {
        this.hud.showDialogue(object.title, ['Чтобы составить донесение, изучите обе улики на дороге и обеспечьте безопасный доступ к повозке.'], () => {}); return;
      }
      if (this.state.flags.wagonResolved) {
        this.hud.showDialogue(WAGON_RESOLUTION.title, [WAGON_RESOLUTION.description, WAGON_RESOLUTION.epilogue], () => {}); return;
      }
      this.hud.showDialogue(object.title, [object.description, WAGON_RESOLUTION.description], () => {
        this.action({ type: 'resolveWagon' });
        this.hud.showAction(WAGON_RESOLUTION.next, WAGON_RESOLUTION.epilogue, 'Продолжить исследование', () => {});
      }); return;
    }
    this.hud.showDialogue(object.title, [object.description], () => {
      if (object.action === 'equipArmor' || object.action === 'obtainMap') this.action({ type: object.action });
      else {
        const id = `examine-${object.id}`;
        if (!this.state.journal.some(entry => entry.id === id)) this.state.journal.push({ id, title: object.title, text: object.description, kind: 'event', order: this.state.journal.length });
        this.persist();
      }
    });
  }

  private inspectClue(clue: StoryClue): void {
    const content = CLUE_CONTENT[clue.id];
    this.controls.enabled = false;
    this.hud.showDialogue(content.title, [content.description, content.inference], () => {
      this.action({ type: 'inspectClue', id: clue.id }); this.ensureRoadCombat();
    });
  }

  private startLesson(): void {
    if (this.state.flags.trainingComplete) return;
    this.mode = 'training';
    const mentor = this.map.npcs.find(npc => npc.role === 'mentor')!;
    const geometry = { ...this.geometry, props: this.geometry.props.filter(prop => prop.id !== 'npc-collider-mentor') };
    this.world = new PrologueCombat('training', {
      player: this.state.position, health: this.state.health, maxHealth: this.state.maxHealth, mentor,
      move: this.combatMovement(geometry),
    });
    Object.assign(this.world.lesson, this.state.training);
    this.pose = this.world.player;
    this.hud.message('3 попадания · 2 защиты · 2 уклонения. Сектор перед наставником предупреждает об ударе.');
  }

  private ensureRoadCombat(): void {
    if (this.map.id !== 'PrologueRoad' || !this.state.flags.wagonQuestActive || this.state.flags.wagonCluesSeen.length < 2 || this.state.flags.banditsDefeated || this.world) return;
    this.mode = 'combat';
    this.world = new PrologueCombat('bandits', {
      player: this.state.position, health: this.state.health, maxHealth: this.state.maxHealth, armored: !!this.state.equipped.armor,
      bandits: this.map.encounter!.enemies,
      move: this.combatMovement(this.geometry),
    });
    this.pose = this.world.player;
  }

  private combatMovement(geometry: LocationGeometry): NonNullable<PrologueCombatOptions['move']> {
    const navigation = new Navigator(geometry);
    return (position, input, dt, radius, speed) => {
      const actor = position as PrologueActor;
      if (actor.id !== 'hero' && this.world) {
        const chase = this.world.mode === 'training' && this.world.lessonReady || actor.alerted;
        return navigation.move(actor, chase ? this.world.player : actor.home, dt, radius, speed);
      }
      return movePlayer(position, input, dt, geometry, radius, speed);
    };
  }

  private beginMemory(): void {
    this.mode = 'memory'; this.controls.enabled = false;
    this.memory = new MemorySequence(this, () => {
      this.memory = null;
      this.hud.showAction('Камни тренировочного двора', 'Снова двор. Наставник опустил клинок и ждёт. Нужно подняться самому.', 'Подняться', () => {
        this.action({ type: 'rise' }); this.mode = 'exploration'; this.world = null;
        this.pose = { ...this.state.position, facing: -Math.PI / 2, state: 'Idle', stateTime: 0 };
        this.hud.message('Урок окончен. Теперь доступны двери замка.'); this.draw(0);
      });
    });
  }

  private useDoor(door: StoryDoor): void {
    if (!canEnterLocation(this.state, door.target)) {
      this.hud.message(door.target === 'PrologueRoad' ? 'Писарь в караульной должен выдать официальное поручение.' : 'Сначала завершите урок у наставника и поднимитесь.'); return;
    }
    if (!storyTransitions.request(door.target, door.targetSpawn)) return;
    this.mode = 'transition'; this.controls.enabled = false; this.persist();
    this.cameras.main.fadeOut(240, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      const next = storyTransitions.consume();
      if (next) this.scene.start(next.scene, { spawn: next.spawn });
    });
  }

  private defeated(): void {
    this.mode = 'defeat'; this.controls.enabled = false; audio.play('death');
    this.hud.showAction('Поражение', 'Вы очнулись у последней безопасной точки. Поручение, улики и снаряжение сохранятся; нападающие снова охраняют стоянку.', 'К чекпоинту', () => {
      this.action({ type: 'respawn' });
      const destination = this.state.location;
      this.scene.start(destination, { restore: true, notice: 'Здоровье восстановлено. Прогресс поручения сохранён.' });
    });
  }

  private openOverlay(type: StoryOverlay): void {
    this.controls.enabled = false; this.persist(); this.hud.showOverlay(type, this.state, this.map);
  }
  private pauseForBlur(): void {
    // The memory owns a full-screen overlay. It freezes while unfocused and resumes on return.
    if (this.memory) { this.persist(); return; }
    if (!this.hud || this.mode === 'transition' || this.mode === 'defeat' || this.hud.modalOpen) return;
    this.openOverlay('pause');
  }
  private action(action: ProgressAction) {
    const result = applyAction(this.state, action);
    if (result.message) this.hud.message(result.message);
    if (result.allowed) this.persist();
    this.hud.setObjective(currentObjective(this.state));
    return result;
  }
  private persist(): void {
    if (!this.state || this.state.health <= 0) return;
    const result = saves.save(this.state);
    if (result.status !== 'saved' && this.saveStatus !== result.status) this.hud?.message(result.message ?? 'Не удалось сохранить прогресс в этом браузере.');
    this.saveStatus = result.status;
  }

  private installHarness(): void {
    if (new URLSearchParams(location.search).get('test') !== '1') return;
    (window as TestWindow).__prologue = {
      snapshot: () => JSON.parse(JSON.stringify({ state: this.state, map: this.map, player: { ...this.pose, hp: this.state.health },
        combat: this.world ? { actors: this.world.actors, lesson: this.world.lesson, outcome: this.world.outcome, telemetry: this.world.telemetry } : null,
        mode: this.mode, transition: storyTransitions.busy, memoryTime: this.memory?.elapsed, saveStatus: this.saveStatus,
        camera: { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY, width: this.cameras.main.width, height: this.cameras.main.height }, modal: this.hud.modalOpen,
      })),
      advance: (frames = 1, dt = 1 / 60) => {
        for (let frame = 0; frame < Math.min(3600, Math.max(0, frames)); frame++) {
          this.step(Math.min(Math.max(dt, 0), 0.05)); this.cameras.main.preRender();
        }
      },
    };
  }
}
interface TestWindow extends Window { __prologue?: { snapshot: () => unknown; advance: (frames?: number, dt?: number) => void } }
export class PrologueCourtyard extends StoryLocationScene { constructor() { super('PrologueCourtyard'); } }
export class PrologueArmory extends StoryLocationScene { constructor() { super('PrologueArmory'); } }
export class PrologueGuardroom extends StoryLocationScene { constructor() { super('PrologueGuardroom'); } }
export class PrologueHall extends StoryLocationScene { constructor() { super('PrologueHall'); } }
export class PrologueRoad extends StoryLocationScene { constructor() { super('PrologueRoad'); } }
