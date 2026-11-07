import { CLUE_IDS, LESSON_REQUIREMENTS, STORY_LOCATIONS, type ClueId, type JournalEntry, type Point, type PrologueState, type StoryLocationId } from './state';

export type ProgressAction =
  | { type: 'startTraining' | 'finishTraining' | 'rise' | 'talkFather' | 'talkHeir' | 'obtainMap' | 'equipArmor' | 'unequipArmor' | 'acceptWagonQuest' | 'defeatBandits' | 'resolveWagon' | 'respawn' }
  | { type: 'recordLesson'; hits: number; blocks: number; dodges: number }
  | { type: 'inspectClue'; id: ClueId }
  | { type: 'visit' | 'setCheckpoint'; location: StoryLocationId; position: Point };
export interface ProgressResult { allowed: boolean; changed: boolean; message?: string }
const validPoint = (p: Point) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x <= 10000 && p.y <= 10000;
const denied = (message: string): ProgressResult => ({ allowed: false, changed: false, message });
function note(state: PrologueState, entry: Omit<JournalEntry, 'order'>): void {
  if (!state.journal.some(old => old.id === entry.id)) state.journal.push({ ...entry, order: state.journal.length });
}
function saw(state: PrologueState, id: string): void { if (!state.dialogueEvents.includes(id)) state.dialogueEvents.push(id); }
function give(state: PrologueState, id: PrologueState['inventory'][number]): void { if (!state.inventory.includes(id)) state.inventory.push(id); }
export function canEnterLocation(state: PrologueState, location: StoryLocationId): boolean {
  if (location === 'PrologueCourtyard') return true;
  if (!state.training.risen) return false;
  return location !== 'PrologueRoad' || state.flags.wagonQuestActive || state.flags.wagonResolved;
}
export function lessonsReady(state: PrologueState): boolean {
  return state.training.hits >= LESSON_REQUIREMENTS.hits && state.training.blocks >= LESSON_REQUIREMENTS.blocks && state.training.dodges >= LESSON_REQUIREMENTS.dodges;
}

/** Only this module advances story flags. Repeating an interaction never duplicates a reward. */
export function applyAction(state: PrologueState, action: ProgressAction): ProgressResult {
  const before = JSON.stringify(state), f = state.flags;
  switch (action.type) {
    case 'startTraining':
      if (f.trainingComplete) break;
      state.training.started = true; saw(state, 'mentor-training');
      break;
    case 'recordLesson':
      if (!state.training.started || f.trainingComplete) return denied('Сначала начните урок у наставника.');
      for (const key of ['hits', 'blocks', 'dodges'] as const) {
        const value = action[key];
        if (!Number.isFinite(value) || value < 0) return denied('Некорректный результат тренировки.');
      }
      for (const key of ['hits', 'blocks', 'dodges'] as const) state.training[key] = Math.max(state.training[key], Math.floor(action[key]));
      break;
    case 'finishTraining':
      if (!state.training.started || !lessonsReady(state)) return denied('Нанесите три попадания, защититесь дважды и выполните два уклонения.');
      f.trainingComplete = true;
      note(state, { id: 'training-knockdown', title: 'Урок наставника', text: 'Я отработал удар, защиту и уклонение. Наставник сбил меня последним учебным приёмом.', kind: 'lesson' });
      break;
    case 'rise':
      if (!f.trainingComplete) return denied('Урок ещё не окончен.');
      if (state.training.risen) break;
      state.training.risen = true; state.health = state.maxHealth; saw(state, 'childhood-memory');
      note(state, { id: 'stood-up', title: 'Подняться', text: 'Вспомнилось лишь собственное детство: отец отвернулся после моей неудачи. Я поднялся и могу продолжить путь.', kind: 'event' });
      break;
    case 'talkFather':
      if (!state.training.risen) return denied('Сначала завершите тренировку.');
      f.fatherIntroSeen = true; saw(state, 'father-intro');
      note(state, { id: 'father-intro', title: 'Имя рода', text: 'Отец недоволен моей выучкой. Он напомнил, что по моим поступкам судят весь род.', kind: 'event' });
      break;
    case 'talkHeir':
      if (!state.training.risen) return denied('Сначала завершите тренировку.');
      f.rivalMet = true; saw(state, 'heir-intro');
      note(state, { id: 'heir-intro', title: 'Второй наследник', text: 'Мы знакомы с детства. Между нами ещё живёт семейное соперничество, но он держится достойно.', kind: 'event' });
      break;
    case 'obtainMap':
      if (!state.training.risen) return denied('Сначала завершите тренировку.');
      f.castleMapUnlocked = true; saw(state, 'scribe-map');
      note(state, { id: 'castle-map', title: 'Схема замка', text: 'Писарь показал расположение двора, оружейной, караульной и главного зала. Карта теперь доступна.', kind: 'event' });
      break;
    case 'equipArmor':
      if (!state.training.risen) return denied('Сначала завершите тренировку.');
      give(state, 'training-armor'); state.equipped.armor = 'training-armor'; saw(state, 'armorer-gear');
      note(state, { id: 'training-armor', title: 'Обычный доспех', text: 'Оружейник выдал тренировочную броню. Она смягчает удары и не обладает магическими свойствами.', kind: 'event' });
      break;
    case 'unequipArmor': state.equipped.armor = null; break;
    case 'acceptWagonQuest':
      if (!state.training.risen || !f.fatherIntroSeen || !f.rivalMet || !f.castleMapUnlocked) return denied('Перед поручением поговорите с отцом и вторым наследником и получите схему у писаря.');
      if (f.wagonResolved) break;
      f.wagonQuestActive = true; give(state, 'dispatch'); saw(state, 'wagon-dispatch');
      note(state, { id: 'wagon-dispatch', title: 'Пропавший обоз · поручение', text: 'Мне поручено осмотреть торговую дорогу у столицы. Сначала нужно найти настоящие следы и записать наблюдения.', kind: 'quest' });
      break;
    case 'inspectClue':
      if (f.wagonResolved && f.wagonCluesSeen.includes(action.id)) break;
      if (!f.wagonQuestActive || state.location !== 'PrologueRoad') return denied('Осмотреть эту улику можно на торговой дороге во время поручения.');
      if (!CLUE_IDS.includes(action.id)) return denied('Неизвестная улика.');
      if (!f.wagonCluesSeen.includes(action.id)) f.wagonCluesSeen.push(action.id);
      if (action.id === 'wheel-ruts') note(state, { id: 'clue-wheel-ruts', title: 'Улика: следы колёс', text: 'Глубокие колеи сворачивают с дороги к старой стоянке. Повозку увели в сторону.', kind: 'clue' });
      else note(state, { id: 'clue-torn-cloth', title: 'Улика: обрывок ткани', text: 'На ветке остался лоскут дорожного тента. Рядом примята трава: здесь кто-то прошёл с грузом.', kind: 'clue' });
      break;
    case 'defeatBandits':
      if (f.banditsDefeated) break;
      if (!f.wagonQuestActive || f.wagonCluesSeen.length < CLUE_IDS.length) return denied('Сначала изучите обе улики.');
      f.banditsDefeated = true;
      note(state, { id: 'road-skirmish', title: 'Люди у стоянки', text: 'Вооружённые люди пытались прогнать меня от повозки. После схватки стоянку можно осмотреть безопасно.', kind: 'event' });
      break;
    case 'resolveWagon':
      if (f.wagonResolved) break;
      if (!f.wagonQuestActive || f.wagonCluesSeen.length < CLUE_IDS.length || !f.banditsDefeated) return denied('Для вывода нужны обе улики и безопасный доступ к повозке.');
      f.wagonResolved = true; f.wagonQuestActive = false;
      note(state, { id: 'wagon-resolution', title: 'Пропавший обоз · первый этап завершён', text: 'Повозка найдена на старой стоянке. Дорожные следы и оставленный груз подтверждают местное нападение. Нужно передать донесение; дальнейший путь начнётся позже.', kind: 'quest' });
      break;
    case 'visit': case 'setCheckpoint':
      if (!STORY_LOCATIONS.includes(action.location) || !validPoint(action.position) || !canEnterLocation(state, action.location)) return denied('Этот путь пока закрыт.');
      if (action.type === 'visit') {
        state.location = action.location; state.position = { ...action.position };
        if (!state.visited.includes(action.location)) state.visited.push(action.location);
      } else state.checkpoint = { location: action.location, position: { ...action.position } };
      break;
    case 'respawn':
      state.health = state.maxHealth; state.location = state.checkpoint.location; state.position = { ...state.checkpoint.position };
      break;
  }
  return { allowed: true, changed: JSON.stringify(state) !== before };
}

export function currentObjective(state: PrologueState): string {
  const f = state.flags;
  if (!state.training.started) return 'Подойдите к наставнику во дворе: E — начать урок.';
  if (!f.trainingComplete) return 'Тренировка: 3 попадания мечом, 2 защиты и 2 уклонения.';
  if (!state.training.risen) return 'Поднимитесь после учебного поражения.';
  if (f.wagonResolved) return 'Первый этап завершён. Можно вернуться в замок и продолжить исследование.';
  if (f.wagonQuestActive) {
    if (f.wagonCluesSeen.length < 2) return 'Осмотрите две разные улики на торговой дороге. Порядок свободный.';
    if (!f.banditsDefeated) return 'Проверьте старую стоянку. Будьте готовы защититься.';
    return 'Подойдите к найденной повозке и составьте донесение: E.';
  }
  if (!f.fatherIntroSeen) return 'Поговорите с отцом в главном зале.';
  if (!state.inventory.includes('training-armor')) return 'Зайдите в оружейную и получите обычный доспех.';
  if (!f.castleMapUnlocked) return 'Получите схему замка у писаря в караульной.';
  if (!f.rivalMet) return 'Поговорите со вторым наследником в замке.';
  return 'Получите у писаря поручение о пропавшем обозе.';
}
