export type StoryLocationId = 'PrologueCourtyard' | 'PrologueArmory' | 'PrologueGuardroom' | 'PrologueHall' | 'PrologueRoad';
export interface Point { x: number; y: number }
export type ItemId = 'sword' | 'training-armor' | 'dispatch';
export type ClueId = 'wheel-ruts' | 'torn-cloth';
export interface JournalEntry { id: string; title: string; text: string; kind: 'lesson' | 'event' | 'quest' | 'clue'; order: number }
export interface LessonProgress { hits: number; blocks: number; dodges: number }
export interface StoryFlags {
  trainingComplete: boolean; fatherIntroSeen: boolean; rivalMet: boolean; castleMapUnlocked: boolean;
  wagonQuestActive: boolean; wagonCluesSeen: ClueId[]; banditsDefeated: boolean; wagonResolved: boolean;
  firstAwakeningSeen: boolean; keeperRingReceived: boolean; heroKnowsDragon: boolean;
  playerExperiencedDragon: boolean; heroRemembersDragon: boolean; keeperYearStarted: boolean;
}
export interface PrologueState {
  version: 1; chapter: 'prologue'; location: StoryLocationId; position: Point;
  health: number; maxHealth: number; inventory: ItemId[];
  equipped: { weapon: 'sword'; armor: 'training-armor' | null };
  flags: StoryFlags; training: LessonProgress & { started: boolean; risen: boolean };
  journal: JournalEntry[]; dialogueEvents: string[]; visited: StoryLocationId[];
  checkpoint: { location: StoryLocationId; position: Point }; playtimeSeconds: number;
}
export const STORY_LOCATIONS: StoryLocationId[] = ['PrologueCourtyard', 'PrologueArmory', 'PrologueGuardroom', 'PrologueHall', 'PrologueRoad'];
export const CLUE_IDS: ClueId[] = ['wheel-ruts', 'torn-cloth'];
export const LESSON_REQUIREMENTS: LessonProgress = { hits: 3, blocks: 2, dodges: 2 };
export const ITEMS: Record<ItemId, { id: ItemId; name: string; description: string; kind: 'weapon' | 'armor' | 'quest' }> = {
  sword: { id: 'sword', name: 'Учебный меч', description: 'Обычный стальной клинок. ЛКМ / J — один взмах.', kind: 'weapon' },
  'training-armor': { id: 'training-armor', name: 'Тренировочный доспех', description: 'Обычная броня: уменьшает урон попадания на 4. Магических свойств нет.', kind: 'armor' },
  dispatch: { id: 'dispatch', name: 'Поручение об обозе', description: 'Письменное распоряжение проверить торговую дорогу у столицы.', kind: 'quest' },
};

export function createInitialState(position: Point = { x: 960, y: 640 }): PrologueState {
  return {
    version: 1, chapter: 'prologue', location: 'PrologueCourtyard', position: { ...position }, health: 100, maxHealth: 100,
    inventory: ['sword'], equipped: { weapon: 'sword', armor: null },
    flags: { trainingComplete: false, fatherIntroSeen: false, rivalMet: false, castleMapUnlocked: false,
      wagonQuestActive: false, wagonCluesSeen: [], banditsDefeated: false, wagonResolved: false,
      firstAwakeningSeen: false, keeperRingReceived: false, heroKnowsDragon: false,
      playerExperiencedDragon: false, heroRemembersDragon: false, keeperYearStarted: false },
    training: { started: false, hits: 0, blocks: 0, dodges: 0, risen: false },
    journal: [{ id: 'prologue-arrival', title: 'Утренний двор', text: 'Наставник ждёт во дворе. Нужно подойти к нему и начать тренировку.', kind: 'lesson', order: 0 }],
    dialogueEvents: [], visited: ['PrologueCourtyard'], checkpoint: { location: 'PrologueCourtyard', position: { ...position } }, playtimeSeconds: 0,
  };
}

/** Ordinary armour changes collision damage, never grants magical abilities. */
export function armorDamageReduction(state: PrologueState): number { return state.equipped.armor === 'training-armor' ? 4 : 0; }
export function cloneState(state: PrologueState): PrologueState { return JSON.parse(JSON.stringify(state)) as PrologueState; }
