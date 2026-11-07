import { CLUE_IDS, ITEMS, STORY_LOCATIONS, cloneState, type PrologueState } from './state';
import { lessonsReady } from './progression';

export const SAVE_KEY = 'np.prologue.save.v1';
export interface StorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
export type SaveLoadResult = { status: 'ok'; state: PrologueState; recovered?: boolean; message?: string } |
  { status: 'empty' | 'corrupt' | 'incompatible' | 'unavailable'; message?: string };
export interface SaveWriteResult { status: 'saved' | 'invalid' | 'unavailable' | 'failed'; message?: string }
export type ValidationResult = { valid: true; state: PrologueState } | { valid: false; error: string };
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const strings = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(x => typeof x === 'string' && x.length <= 200);
const unique = (v: unknown[]): boolean => new Set(v).size === v.length;
const point = (v: unknown): boolean => record(v) && finite(v.x, 0, 10000) && finite(v.y, 0, 10000);
const location = (v: unknown): boolean => typeof v === 'string' && (STORY_LOCATIONS as string[]).includes(v);
const bad = (error: string): ValidationResult => ({ valid: false, error });

/** Validate structure AND the prologue chronology before a save can affect the game. */
export function validateState(value: unknown): ValidationResult {
  if (!record(value) || value.version !== 1 || value.chapter !== 'prologue') return bad('Неподдерживаемая глава или версия состояния.');
  if (!location(value.location) || !point(value.position) || !finite(value.maxHealth, 1, 1000) || !finite(value.health, 0, value.maxHealth)) return bad('Некорректная позиция или здоровье.');
  if (!finite(value.playtimeSeconds, 0, 1e8)) return bad('Некорректное игровое время.');
  if (!strings(value.inventory, 3) || !unique(value.inventory) || !value.inventory.every(id => Object.hasOwn(ITEMS, id)) || !value.inventory.includes('sword')) return bad('Некорректный инвентарь.');
  if (!record(value.equipped) || value.equipped.weapon !== 'sword' || ![null, 'training-armor'].includes(value.equipped.armor as null | string)) return bad('Некорректное снаряжение.');
  if (value.equipped.armor && !value.inventory.includes('training-armor')) return bad('Нельзя надеть отсутствующий доспех.');
  if (!record(value.flags) || !record(value.training)) return bad('Отсутствуют сюжетные флаги.');
  const flags = value.flags, training = value.training;
  const flagNames = ['trainingComplete', 'fatherIntroSeen', 'rivalMet', 'castleMapUnlocked', 'wagonQuestActive', 'banditsDefeated', 'wagonResolved',
    'firstAwakeningSeen', 'keeperRingReceived', 'heroKnowsDragon', 'playerExperiencedDragon', 'heroRemembersDragon', 'keeperYearStarted'];
  if (!flagNames.every(name => typeof flags[name] === 'boolean')) return bad('Повреждены сюжетные флаги.');
  if (!strings(flags.wagonCluesSeen, 2) || !unique(flags.wagonCluesSeen) || !flags.wagonCluesSeen.every(id => (CLUE_IDS as string[]).includes(id))) return bad('Неизвестная или повторная улика.');
  if (typeof training.started !== 'boolean' || typeof training.risen !== 'boolean' || !['hits', 'blocks', 'dodges'].every(key => finite(training[key], 0, 1e6) && Number.isInteger(training[key]))) return bad('Повреждены результаты обучения.');
  if (!strings(value.dialogueEvents, 100) || !unique(value.dialogueEvents) || !strings(value.visited, 5) || !unique(value.visited) || !value.visited.every(location)) return bad('Повреждены посещённые события.');
  if (!record(value.checkpoint) || !location(value.checkpoint.location) || !point(value.checkpoint.position)) return bad('Повреждена контрольная точка.');
  if (!Array.isArray(value.journal) || value.journal.length > 100 || !value.journal.every(entry => record(entry) && typeof entry.id === 'string' && entry.id.length <= 100 && typeof entry.title === 'string' && entry.title.length <= 300 && typeof entry.text === 'string' && entry.text.length <= 3000 && ['lesson', 'event', 'quest', 'clue'].includes(entry.kind as string) && finite(entry.order, 0, 100) && Number.isInteger(entry.order))) return bad('Повреждён журнал.');
  if (!unique(value.journal.map(entry => (entry as Record<string, unknown>).id))) return bad('Журнал содержит дубликаты.');
  const state = value as unknown as PrologueState;
  if (state.flags.trainingComplete && (!state.training.started || !lessonsReady(state))) return bad('Урок не может закончиться без игровых результатов.');
  if (state.training.risen && !state.flags.trainingComplete) return bad('Нарушен порядок тренировки.');
  if ((flags.fatherIntroSeen || flags.rivalMet || flags.castleMapUnlocked || flags.wagonQuestActive || flags.wagonResolved) && !training.risen) return bad('Замок ещё не открыт после тренировки.');
  if ((flags.wagonQuestActive || flags.wagonResolved) && (!flags.fatherIntroSeen || !flags.rivalMet || !flags.castleMapUnlocked || !state.inventory.includes('dispatch'))) return bad('Поручение выдано до знакомства с замком.');
  if ((state.flags.wagonCluesSeen.length > 0 || flags.banditsDefeated) && !flags.wagonQuestActive && !flags.wagonResolved) return bad('Следы не могли появиться до поручения.');
  if (flags.wagonResolved && (flags.wagonQuestActive || !flags.banditsDefeated || state.flags.wagonCluesSeen.length !== 2)) return bad('Поручение не может завершиться без улик и боевого контакта.');
  if (['firstAwakeningSeen', 'keeperRingReceived', 'heroKnowsDragon', 'playerExperiencedDragon', 'heroRemembersDragon', 'keeperYearStarted'].some(name => flags[name])) return bad('Событие будущей главы недопустимо в сохранении пролога.');
  if (state.location !== 'PrologueCourtyard' && !state.training.risen) return bad('Недоступная локация до завершения урока.');
  if (state.location === 'PrologueRoad' && !flags.wagonQuestActive && !flags.wagonResolved) return bad('Дорога открыта без поручения.');
  if (state.checkpoint.location !== 'PrologueCourtyard' && !state.training.risen) return bad('Контрольная точка находится в закрытом замке.');
  if (state.checkpoint.location === 'PrologueRoad' && !flags.wagonQuestActive && !flags.wagonResolved) return bad('Контрольная точка на дороге установлена до поручения.');
  if (flags.banditsDefeated && state.flags.wagonCluesSeen.length !== 2) return bad('Боевой контакт завершён до исследования улик.');
  return { valid: true, state: cloneState(state) };
}

/** Accidental corruption check, not a security/cryptographic signature. */
function checksum(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
export function serializeSave(state: PrologueState, now = Date.now()): string {
  const validated = validateState(state);
  if (!validated.valid) throw new Error(validated.error);
  return JSON.stringify({ format: 'legacy-seal-prologue', version: 1, savedAt: now,
    checksum: checksum(JSON.stringify(validated.state)), state: validated.state });
}
export function deserializeSave(raw: string | null): SaveLoadResult {
  if (raw === null) return { status: 'empty' };
  if (raw.length > 2_000_000) return { status: 'corrupt', message: 'Сохранение превышает допустимый размер.' };
  try {
    const envelope: unknown = JSON.parse(raw);
    if (!record(envelope)) return { status: 'corrupt', message: 'Сохранение не является объектом.' };
    if (envelope.format !== 'legacy-seal-prologue' || envelope.version !== 1) return { status: 'incompatible', message: 'Этот слот принадлежит другой версии игры.' };
    if (typeof envelope.checksum !== 'string' || envelope.checksum !== checksum(JSON.stringify(envelope.state))) return { status: 'corrupt', message: 'Контрольная сумма сохранения не совпадает.' };
    const validated = validateState(envelope.state);
    return validated.valid ? { status: 'ok', state: validated.state } : { status: 'corrupt', message: validated.error };
  } catch { return { status: 'corrupt', message: 'Не удалось прочитать сохранение.' }; }
}

function browserStorage(): StorageLike | undefined { try { return globalThis.localStorage; } catch { return undefined; } }
export class SaveManager {
  constructor(private readonly storage: StorageLike | undefined = browserStorage(), readonly key = SAVE_KEY) {}
  hasSave(): boolean { return this.load().status === 'ok'; }
  save(state: PrologueState): SaveWriteResult {
    let serialized: string;
    try { serialized = serializeSave(state); } catch (error) { return { status: 'invalid', message: error instanceof Error ? error.message : 'Некорректное состояние.' }; }
    if (!this.storage) return { status: 'unavailable', message: 'Хранилище браузера недоступно. Можно играть без сохранения.' };
    try {
      const previous = this.storage.getItem(this.key);
      if (previous) {
        if (deserializeSave(previous).status === 'ok') this.storage.setItem(this.key + '.backup', previous);
        else this.storage.setItem(this.key + '.corrupt', previous);
      }
      this.storage.setItem(this.key, serialized);
      return { status: 'saved' };
    } catch { return { status: 'failed', message: 'Браузер не разрешил записать сохранение. Предыдущий слот сохранён, если запись не началась.' }; }
  }
  load(): SaveLoadResult {
    if (!this.storage) return { status: 'unavailable', message: 'Хранилище браузера недоступно.' };
    try {
      const main = deserializeSave(this.storage.getItem(this.key));
      if (main.status === 'ok' || main.status === 'empty') return main;
      const backup = deserializeSave(this.storage.getItem(this.key + '.backup'));
      if (backup.status === 'ok') return { ...backup, recovered: true, message: 'Основной слот повреждён. Загружена предыдущая исправная копия.' };
      return main;
    } catch { return { status: 'unavailable', message: 'Браузер запретил чтение сохранения.' }; }
  }
  /** Never touches volume, controls, or any settings keys. */
  clearSlot(): SaveWriteResult {
    if (!this.storage) return { status: 'unavailable', message: 'Хранилище браузера недоступно.' };
    try { for (const suffix of ['', '.backup', '.corrupt']) this.storage.removeItem(this.key + suffix); return { status: 'saved' }; }
    catch { return { status: 'failed', message: 'Не удалось очистить игровой слот.' }; }
  }
}
