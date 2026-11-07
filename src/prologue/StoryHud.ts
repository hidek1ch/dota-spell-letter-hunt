import { audio } from '../systems/Audio';
import { ITEMS, LESSON_REQUIREMENTS, type PrologueState } from './state';
import type { StoryMap } from './maps';
import './style.css';

export type StoryOverlay = 'inventory' | 'journal' | 'map' | 'pause' | 'settings';
export interface StoryHudCallbacks {
  onNewGame: () => void;
  onContinue: () => void;
  onExitToMenu: () => void;
  onResume: () => void;
  onEquipArmor: () => void;
  onTests?: () => void;
  onOverlay?: (overlay: StoryOverlay) => void;
}
export interface StoryCombatInfo {
  message?: string;
  lesson?: { hits: number; blocks: number; dodges: number };
  dodgeCooldown?: number;
}
interface Preferences { version: 1; volume: number; muted: boolean }
const PREFERENCES_KEY = 'np:preferences:v1';
const TITLES: Record<string, string> = {
  PrologueCourtyard: 'Тренировочный двор', PrologueArmory: 'Оружейная',
  PrologueGuardroom: 'Караульная', PrologueHall: 'Главный зал', PrologueRoad: 'Торговая дорога',
};
const LABELS: Record<StoryOverlay, string> = { inventory: 'Снаряжение', journal: 'Журнал', map: 'Карта', pause: 'Пауза', settings: 'Настройки' };
const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** DOM UI owns modal focus; the scene owns world state and pauses while modalOpen. */
export class StoryHud {
  private readonly root: HTMLDivElement;
  private readonly game: HTMLDivElement;
  private readonly menu: HTMLDivElement;
  private readonly modal: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private menuVisible = false;
  private currentOverlay: StoryOverlay | null = null;
  private dialogue: { speaker: string; lines: string[]; index: number; done: () => void; finalLabel?: string } | null = null;
  private action: (() => void) | null = null;
  private state?: PrologueState;
  private map?: StoryMap;
  private position = { x: 0, y: 0 };
  private toastTimeout?: number;
  private preferences: Preferences;
  private settingsBack: StoryOverlay | null = null;
  private readonly keydown = (event: KeyboardEvent) => this.onKey(event);

  constructor(private readonly callbacks: StoryHudCallbacks) {
    this.preferences = this.loadPreferences();
    audio.setMuted(this.preferences.muted);
    audio.setVolume(this.preferences.volume);
    document.getElementById('story-ui')?.remove();
    this.root = document.createElement('div');
    this.root.id = 'story-ui';
    this.root.className = 'story-ui';
    this.root.innerHTML = '<div class="story-game" hidden></div><div class="story-menu" hidden></div><div class="story-modal-layer" hidden></div><div class="story-toast" role="status" aria-live="polite"></div>';
    (document.getElementById('interface') ?? document.body).append(this.root);
    this.game = this.root.querySelector('.story-game')!;
    this.menu = this.root.querySelector('.story-menu')!;
    this.modal = this.root.querySelector('.story-modal-layer')!;
    this.toast = this.root.querySelector('.story-toast')!;
    window.addEventListener('keydown', this.keydown);
  }

  get modalOpen(): boolean { return this.menuVisible || !!this.currentOverlay || !!this.dialogue || !!this.action; }
  get dialogueOpen(): boolean { return !!this.dialogue || !!this.action; }
  get overlay(): StoryOverlay | null { return this.currentOverlay; }

  showMenu(hasSave: boolean, onNew = this.callbacks.onNewGame, onContinue = this.callbacks.onContinue, onSettings?: () => void, onTests = this.callbacks.onTests): void {
    this.resetModal();
    this.menuVisible = true;
    this.game.hidden = true;
    this.menu.hidden = false;
    this.menu.innerHTML = `<div class="story-menu-copy"><p class="story-eyebrow">Играбельная версия 0.1 · Пролог</p>
      <h1>Наследие<br><span>печати</span></h1><p class="story-menu-chapter">Под одним гербом</p>
      <p class="story-menu-lede">Утренний двор королевского замка.<br>Сегодня наставник ждёт тебя на тренировке.</p>
      <div class="story-menu-buttons"><button type="button" class="story-button story-primary" data-ui="new">Новая игра</button>
      <button type="button" class="story-button" data-ui="continue" ${hasSave ? '' : 'disabled'}>Продолжить</button>
      <button type="button" class="story-button" data-ui="settings">Настройки</button>
      ${onTests ? '<button type="button" class="story-button story-subtle" data-ui="tests">Тестовые режимы</button>' : ''}</div>
      <p class="story-menu-note">${hasSave ? 'Продолжить с последнего сохранения.' : 'Сохранений пока нет. Начните новую игру.'}<br>Прогресс сохраняется автоматически в этом браузере.</p></div>
      <p class="story-menu-controls">WASD / стрелки — движение · E — действие · Esc — пауза</p>`;
    this.bind(this.menu, 'new', () => {
      if (hasSave) this.confirmNewGame(onNew);
      else onNew();
    });
    this.bind(this.menu, 'continue', onContinue);
    this.bind(this.menu, 'settings', () => onSettings ? onSettings() : this.showOverlay('settings'));
    if (onTests) this.bind(this.menu, 'tests', onTests);
  }

  showGame(state: PrologueState, map: StoryMap, objective: string): void {
    this.resetModal();
    this.menuVisible = false;
    this.menu.hidden = true;
    this.game.hidden = false;
    this.state = state;
    this.map = map;
    this.game.innerHTML = `<div class="story-hud-top"><div class="story-vitals"><span class="story-hero-name">Юный рыцарь</span>
      <span class="story-hp-number"></span><div class="story-health" role="meter" aria-label="Здоровье" aria-valuemin="0"><i></i></div><span class="story-armor-state"></span></div>
      <div class="story-location"><small>Под одним гербом</small><strong>${escape(map.title)}</strong></div>
      <nav class="story-hud-tools" aria-label="Игровое меню"><button type="button" data-ui="inventory" aria-label="Инвентарь">I<span>Снаряжение</span></button>
      <button type="button" data-ui="journal" aria-label="Журнал">Tab<span>Журнал</span></button><button type="button" data-ui="map" aria-label="Карта">M<span>Карта</span></button>
      <button type="button" data-ui="pause" aria-label="Пауза">Ⅱ<span>Пауза</span></button><button type="button" data-ui="settings" aria-label="Управление и настройки">?<span>Помощь</span></button></nav></div>
      <div class="story-objective"><small>Текущая цель</small><p>${escape(objective)}</p></div>
      <div class="story-combat-status" aria-live="polite"></div><div class="story-interact-prompt" hidden></div>
      <div class="story-key-hints">WASD — движение · ЛКМ / J — удар · Shift / K — защита · Пробел — уклонение · E — действие</div>`;
    for (const overlay of ['inventory', 'journal', 'map', 'pause', 'settings'] as StoryOverlay[]) {
      this.bind(this.game, overlay, () => this.openFromTool(overlay));
    }
    this.update(state, state.position);
  }

  setObjective(text: string): void { const element = this.game.querySelector('.story-objective p'); if (element) element.textContent = text; }

  update(state: PrologueState, player: { x: number; y: number; hp?: number; maxHp?: number }, combatInfo?: StoryCombatInfo | string | null, prompt = ''): void {
    this.state = state;
    this.position = { x: player.x, y: player.y };
    const hp = Math.max(0, player.hp ?? state.health), maxHp = player.maxHp ?? state.maxHealth;
    const health = this.game.querySelector<HTMLElement>('.story-health');
    if (health) {
      health.setAttribute('aria-valuenow', String(Math.round(hp)));
      health.setAttribute('aria-valuemax', String(maxHp));
      health.querySelector<HTMLElement>('i')!.style.width = `${Math.min(100, hp / maxHp * 100)}%`;
    }
    const hpText = this.game.querySelector('.story-hp-number');
    if (hpText) hpText.textContent = `${Math.ceil(hp)} / ${maxHp}`;
    const armor = this.game.querySelector('.story-armor-state');
    if (armor) armor.textContent = state.equipped.armor ? 'Тренировочная броня надета' : 'Без тренировочной брони';
    const status = this.game.querySelector('.story-combat-status');
    if (status) {
      let text = typeof combatInfo === 'string' ? combatInfo : combatInfo?.message ?? '';
      if (typeof combatInfo === 'object' && combatInfo?.lesson) {
        const lesson = combatInfo.lesson;
        text += `${text ? ' · ' : ''}Попадания ${Math.min(lesson.hits, LESSON_REQUIREMENTS.hits)}/${LESSON_REQUIREMENTS.hits} · Защита ${Math.min(lesson.blocks, LESSON_REQUIREMENTS.blocks)}/${LESSON_REQUIREMENTS.blocks} · Уклонения ${Math.min(lesson.dodges, LESSON_REQUIREMENTS.dodges)}/${LESSON_REQUIREMENTS.dodges}`;
      }
      status.textContent = text;
    }
    const interaction = this.game.querySelector<HTMLElement>('.story-interact-prompt');
    if (interaction) { interaction.hidden = !prompt; interaction.textContent = prompt; }
    if (this.currentOverlay === 'map') this.moveMapMarker();
  }

  showDialogue(speaker: string, lines: string[], onComplete: () => void, finalLabel?: string): void {
    this.resetModal();
    this.dialogue = { speaker, lines: lines.length ? lines : ['…'], index: 0, done: onComplete, finalLabel };
    this.renderDialogue();
  }

  advanceDialogue(): void {
    if (this.action) { const action = this.action; this.resetModal(); action(); return; }
    if (!this.dialogue) return;
    this.dialogue.index++;
    if (this.dialogue.index >= this.dialogue.lines.length) {
      const done = this.dialogue.done;
      this.resetModal();
      done();
    } else this.renderDialogue();
  }

  /** For a deliberate rise after a memory, or checkpoint recovery after defeat. */
  showAction(title: string, text: string, label: string, onAction: () => void): void {
    this.resetModal();
    this.action = onAction;
    this.modal.hidden = false;
    this.modal.innerHTML = `<section class="story-panel story-action-panel" role="dialog" aria-modal="true" aria-label="${escape(title)}"><p class="story-eyebrow">${escape(title)}</p><p>${escape(text)}</p><button type="button" data-ui="act" class="story-button story-primary">${escape(label)}</button><small>E / Enter</small></section>`;
    this.bind(this.modal, 'act', () => this.advanceDialogue());
    this.modal.querySelector<HTMLButtonElement>('[data-ui="act"]')?.focus({ preventScroll: true });
  }

  showOverlay(type: StoryOverlay, state = this.state, map = this.map): void {
    if (this.dialogueOpen) return;
    if (type === 'settings' && this.currentOverlay !== 'settings') this.settingsBack = this.currentOverlay;
    this.currentOverlay = type;
    this.state = state;
    this.map = map;
    this.modal.hidden = false;
    this.modal.innerHTML = `<section class="story-panel story-panel-${type}" role="dialog" aria-modal="true" aria-label="${LABELS[type]}"><header><div><p class="story-eyebrow">${this.menuVisible ? 'Наследие печати' : escape(map?.title ?? 'Пролог')}</p><h2>${LABELS[type]}</h2></div><button type="button" class="story-close" data-ui="close" aria-label="Закрыть">×</button></header><div class="story-panel-content"></div></section>`;
    this.bind(this.modal, 'close', () => this.closeOverlay());
    const content = this.modal.querySelector<HTMLElement>('.story-panel-content')!;
    if (type === 'settings') this.renderSettings(content);
    else if (type === 'pause') this.renderPause(content);
    else if (state && type === 'inventory') this.renderInventory(content, state);
    else if (state && type === 'journal') this.renderJournal(content, state);
    else if (state && map && type === 'map') this.renderMap(content, state, map);
    this.modal.querySelector<HTMLButtonElement>('[data-ui="close"]')?.focus({ preventScroll: true });
  }

  closeOverlay(): void {
    if (this.currentOverlay === 'settings' && this.settingsBack) {
      const back = this.settingsBack;
      this.settingsBack = null;
      this.showOverlay(back);
      return;
    }
    this.resetModal();
    this.callbacks.onResume();
  }

  message(text: string): void {
    if (this.toastTimeout) window.clearTimeout(this.toastTimeout);
    this.toast.textContent = text;
    this.toast.classList.add('story-toast-visible');
    this.toastTimeout = window.setTimeout(() => this.toast.classList.remove('story-toast-visible'), 4200);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.keydown);
    if (this.toastTimeout) window.clearTimeout(this.toastTimeout);
    this.root.remove();
  }

  private renderDialogue(): void {
    const dialogue = this.dialogue!;
    this.modal.hidden = false;
    this.modal.innerHTML = `<section class="story-panel story-dialogue" role="dialog" aria-modal="true" aria-label="Диалог"><p class="story-eyebrow">${escape(dialogue.speaker)}</p><p class="story-dialogue-line">${escape(dialogue.lines[dialogue.index])}</p><footer><small>${dialogue.index + 1} / ${dialogue.lines.length} · E / Enter</small><button type="button" data-ui="next" class="story-button story-primary">${dialogue.index + 1 < dialogue.lines.length ? 'Далее' : escape(dialogue.finalLabel ?? 'Завершить разговор')}</button></footer></section>`;
    this.bind(this.modal, 'next', () => this.advanceDialogue());
    this.modal.querySelector<HTMLButtonElement>('[data-ui="next"]')?.focus({ preventScroll: true });
  }

  private renderInventory(content: HTMLElement, state: PrologueState): void {
    content.innerHTML = `<p class="story-panel-intro">Снаряжение юного рыцаря</p><div class="story-items">${state.inventory.map((id) => {
      const item = ITEMS[id];
      const equipped = id === 'sword' || id === state.equipped.armor;
      return `<article class="story-item"><span class="story-item-icon">${item.kind === 'weapon' ? '†' : item.kind === 'armor' ? '▱' : '▤'}</span><div><h3>${escape(item.name)}</h3><p>${escape(item.description)}</p>${item.kind !== 'quest' ? `<small>${equipped ? 'Экипировано' : 'В сумке'}</small>` : '<small>Квестовый документ</small>'}</div>${id === 'training-armor' ? `<button type="button" class="story-button" data-ui="equip">${equipped ? 'Снять' : 'Надеть'}</button>` : ''}</article>`;
    }).join('')}</div><p class="story-panel-tip">I / Esc — закрыть. Игра приостановлена.</p>`;
    this.bind(content, 'equip', () => { this.callbacks.onEquipArmor(); this.renderInventory(content, state); });
  }

  private renderJournal(content: HTMLElement, state: PrologueState): void {
    const entries = [...state.journal].sort((a, b) => b.order - a.order);
    content.innerHTML = `<p class="story-panel-intro">Только события и следы, замеченные героем.</p><div class="story-journal">${entries.map((entry) => `<article class="story-journal-entry"><small>${({ lesson: 'Обучение', event: 'Событие', quest: 'Поручение', clue: 'Улика' })[entry.kind]}</small><h3>${escape(entry.title)}</h3><p>${escape(entry.text)}</p></article>`).join('')}</div><p class="story-panel-tip">Tab / Esc — закрыть. Игра приостановлена.</p>`;
  }

  private renderMap(content: HTMLElement, state: PrologueState, map: StoryMap): void {
    const rect = (item: { x: number; y: number; width: number; height: number }, color: string) => `<rect x="${item.x}" y="${item.y}" width="${item.width}" height="${item.height}" fill="${color}"/>`;
    content.innerHTML = `<div class="story-map-columns"><div><h3>Местная карта</h3><svg class="story-local-map" viewBox="0 0 ${map.width} ${map.height}" role="img" aria-label="Карта ${escape(map.title)}: герой и двери"><rect width="${map.width}" height="${map.height}" fill="#293531"/>${map.roads.map((road) => `<polyline points="${road.points.map((point) => `${point.x},${point.y}`).join(' ')}" fill="none" stroke="#797452" stroke-width="${road.width}" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}${map.walls.map((wall) => rect(wall, '#768077')).join('')}${map.props.filter((prop) => prop.solid).map((prop) => rect(prop, '#566050')).join('')}${map.doors.map((door, i) => `${rect(door, '#d7b773')}<text x="${door.x + door.width / 2}" y="${door.y + door.height / 2 + 14}" text-anchor="middle" font-size="44" fill="#171d19">${i + 1}</text>`).join('')}${map.npcs.map((npc) => `<circle cx="${npc.x}" cy="${npc.y}" r="17" fill="#93b8b0"/>`).join('')}${map.clues.filter((clue) => state.flags.wagonCluesSeen.includes(clue.id)).map((clue) => `<path d="M${clue.x},${clue.y - 22}l22,22l-22,22l-22,-22z" fill="#cba47b"/>`).join('')}<circle class="story-map-hero-ring" r="34" fill="none" stroke="#f6e7b6" stroke-width="6"/><circle class="story-map-hero" r="18" fill="#f6e7b6"/></svg>
      <p class="story-map-legend"><span>● Вы</span><span>▰ Дверь</span><span>● Собеседник</span><span>◆ Изученная улика</span></p><ol class="story-door-list">${map.doors.map((door) => `<li>${escape(TITLES[door.target] ?? door.target)}${door.gate === 'training' && !state.flags.trainingComplete ? ' · после тренировки' : door.gate === 'quest' && !state.flags.wagonQuestActive && !state.flags.wagonResolved ? ' · требуется поручение' : ''}</li>`).join('')}</ol></div>
      <div><h3>Схема замка</h3>${state.flags.castleMapUnlocked ? this.castleDiagram(state) : '<p>Писарь в караульной выдаёт схему замка.</p>'}<p class="story-panel-tip">Переходы через двери. Быстрого перемещения нет.</p></div></div><p class="story-panel-tip">M / Esc — закрыть. Игра приостановлена.</p>`;
    this.moveMapMarker();
  }

  private castleDiagram(state: PrologueState): string {
    const node = (id: string, text: string, x: number, y: number) => `<g class="${state.location === id ? 'story-map-current' : ''}"><rect x="${x}" y="${y}" width="140" height="45"/><text x="${x + 70}" y="${y + 27}" text-anchor="middle">${text}${state.location === id ? ' ●' : ''}</text></g>`;
    return `<svg class="story-castle-svg" viewBox="0 0 380 310" role="img" aria-label="Двор — оружейная — караульная — главный зал — двор; из двора дорога"><path d="M150,42H210 M80,65V120 M150,142H210 M280,65V120 M350,42H365V247H280V260"/><text class="story-map-gate-label" x="347" y="218" text-anchor="end">Ворота</text>${node('PrologueHall', 'Главный зал', 10, 20)}${node('PrologueCourtyard', 'Двор', 210, 20)}${node('PrologueGuardroom', 'Караульная', 10, 120)}${node('PrologueArmory', 'Оружейная', 210, 120)}${node('PrologueRoad', 'Торговая дорога', 210, 260)}</svg>`;
  }

  private moveMapMarker(): void {
    for (const marker of this.modal.querySelectorAll('.story-map-hero, .story-map-hero-ring')) {
      marker.setAttribute('cx', String(this.position.x));
      marker.setAttribute('cy', String(this.position.y));
    }
  }

  private renderPause(content: HTMLElement): void {
    content.innerHTML = '<p class="story-panel-intro">Игра приостановлена. Прогресс сохраняется автоматически.</p><div class="story-pause-buttons"><button type="button" class="story-button story-primary" data-ui="resume">Продолжить игру</button><button type="button" class="story-button" data-ui="settings">Настройки</button><button type="button" class="story-button" data-ui="exit">Выход в меню</button></div>';
    this.bind(content, 'resume', () => this.closeOverlay());
    this.bind(content, 'settings', () => this.showOverlay('settings'));
    this.bind(content, 'exit', () => { this.resetModal(); this.callbacks.onExitToMenu(); });
  }

  private renderSettings(content: HTMLElement): void {
    content.innerHTML = `<label class="story-setting">Громкость <input data-pref="volume" aria-label="Громкость" type="range" min="0" max="100" value="${Math.round(this.preferences.volume * 100)}"><output>${Math.round(this.preferences.volume * 100)}%</output></label><label class="story-setting story-mute">Без звука <input data-pref="muted" type="checkbox" ${this.preferences.muted ? 'checked' : ''}></label>
      <h3>Управление</h3><dl class="story-controls"><div><dt>Движение</dt><dd>WASD / стрелки</dd></div><div><dt>Удар</dt><dd>ЛКМ / J — один взмах</dd></div><div><dt>Защита</dt><dd>Удерживать Shift / K</dd></div><div><dt>Уклонение</dt><dd>Пробел</dd></div><div><dt>Взаимодействие / диалог</dt><dd>E / Enter</dd></div><div><dt>Снаряжение</dt><dd>I</dd></div><div><dt>Местная карта</dt><dd>M</dd></div><div><dt>Журнал</dt><dd>Tab</dd></div><div><dt>Пауза</dt><dd>Esc</dd></div></dl><p class="story-panel-tip">На сенсорном экране доступны джойстик, удар, удержание защиты, уклонение и действие; меню — в верхней панели.</p><button type="button" class="story-button" data-ui="back">Готово</button>`;
    const volume = content.querySelector<HTMLInputElement>('[data-pref="volume"]')!;
    volume.addEventListener('input', () => {
      this.preferences.volume = Number(volume.value) / 100;
      content.querySelector('output')!.textContent = `${volume.value}%`;
      audio.setVolume(this.preferences.volume);
      void audio.unlock();
      this.savePreferences();
    });
    content.querySelector<HTMLInputElement>('[data-pref="muted"]')!.addEventListener('change', (event) => {
      this.preferences.muted = (event.target as HTMLInputElement).checked;
      audio.setMuted(this.preferences.muted);
      void audio.unlock();
      this.savePreferences();
    });
    this.bind(content, 'back', () => this.closeOverlay());
  }

  private confirmNewGame(onNew: () => void): void {
    this.modal.hidden = false;
    this.action = () => {};
    this.modal.innerHTML = '<section class="story-panel" role="dialog" aria-modal="true" aria-label="Начать новую игру"><h2>Начать заново?</h2><p>Текущее сюжетное сохранение будет заменено. Настройки звука сохранятся.</p><div class="story-confirm-buttons"><button type="button" class="story-button story-primary" data-ui="yes">Да, новая игра</button><button type="button" class="story-button" data-ui="no">Нет, вернуться</button></div></section>';
    this.bind(this.modal, 'yes', () => { this.resetModal(); onNew(); });
    this.bind(this.modal, 'no', () => this.resetModal());
    this.modal.querySelector<HTMLButtonElement>('[data-ui="no"]')?.focus({ preventScroll: true });
  }

  private openFromTool(overlay: StoryOverlay): void {
    if (this.modalOpen) return;
    this.showOverlay(overlay);
    this.callbacks.onOverlay?.(overlay);
  }

  private resetModal(): void {
    this.currentOverlay = null;
    this.dialogue = null;
    this.action = null;
    this.settingsBack = null;
    this.modal.hidden = true;
    this.modal.innerHTML = '';
  }

  private onKey(event: KeyboardEvent): void {
    if (event.repeat) return;
    if (event.code === 'Tab' && !this.modal.hidden && this.currentOverlay !== 'journal') {
      const focusable = [...this.modal.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href]')];
      const index = focusable.indexOf(document.activeElement as HTMLElement);
      if (focusable.length && (index < 0 || event.shiftKey && index === 0 || !event.shiftKey && index === focusable.length - 1)) {
        event.preventDefault(); event.stopImmediatePropagation();
        focusable[event.shiftKey ? focusable.length - 1 : 0].focus({ preventScroll: true });
      }
      return;
    }
    if (event.code !== 'Escape' && event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) return;
    if (this.dialogueOpen && ['KeyE', 'Enter'].includes(event.code)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (this.modal.querySelector('[data-ui="yes"]')) return; // Destructive new game requires an explicit button.
      this.advanceDialogue();
      return;
    }
    const closeKey = this.currentOverlay && ({ inventory: 'KeyI', journal: 'Tab', map: 'KeyM', pause: 'Escape', settings: 'Escape' })[this.currentOverlay];
    if (this.currentOverlay && (event.code === 'Escape' || event.code === closeKey)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.closeOverlay();
    } else if (event.code === 'Escape' && this.modal.querySelector('[data-ui="no"]')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.resetModal();
    }
  }

  private bind(root: HTMLElement, id: string, callback: () => void): void {
    root.querySelector<HTMLButtonElement>(`[data-ui="${id}"]`)?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void audio.unlock();
      audio.play('click');
      callback();
    });
  }

  private loadPreferences(): Preferences {
    try {
      const parsed = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? 'null') as Partial<Preferences> | null;
      if (parsed?.version === 1 && typeof parsed.volume === 'number' && Number.isFinite(parsed.volume) && typeof parsed.muted === 'boolean') return { version: 1, volume: Math.max(0, Math.min(1, parsed.volume)), muted: parsed.muted };
    } catch { /* An unavailable or corrupt preference slot uses safe defaults. */ }
    return { version: 1, volume: 0.55, muted: false };
  }

  private savePreferences(): void {
    try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(this.preferences)); }
    catch { this.message('Настройки действуют до закрытия страницы: браузер запретил сохранение.'); }
  }
}
