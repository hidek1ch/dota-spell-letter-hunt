import type { LocationGeometry, LocationProp, Point, Rect } from '../exploration/types';
import { CLUE_CONTENT } from './content';
import type { StoryLocationId } from './state';

export type NpcRole = 'mentor' | 'helper' | 'armorer' | 'scribe' | 'heir' | 'father';
export interface StoryNpc extends Point { id: string; role: NpcRole; name: string; dialogueId: string; width?: number; height?: number }
export interface StoryDoor extends Rect { id: string; target: StoryLocationId; targetSpawn: string; prompt: string; gate?: 'training' | 'quest' }
export interface StoryClue extends Point { id: 'wheel-ruts' | 'torn-cloth'; title: string; description: string; inference: string }
export interface StoryObject extends Point {
  id: string; kind: 'armor' | 'document' | 'map' | 'cart' | 'examine'; title: string; description: string;
  action?: 'equipArmor' | 'obtainMap' | 'resolveWagon' | 'inspect';
}
export interface StoryRoad { points: Point[]; width: number }
export interface StoryEncounter extends Point { id: string; radius: number; enemies: (Point & { id: string })[] }
export interface StoryMap extends LocationGeometry {
  id: StoryLocationId; title: string; subtitle: string; background: 'stone' | 'grass';
  spawns: Record<string, Point>; doors: StoryDoor[]; npcs: StoryNpc[]; clues: StoryClue[];
  objects: StoryObject[]; roads: StoryRoad[]; encounter?: StoryEncounter;
}

const prop = (id: string, kind: string, x: number, y: number, width: number, height: number, solid = true): LocationProp => ({ id, kind, x, y, width, height, solid });
const npc = (role: NpcRole, name: string, x: number, y: number): StoryNpc => ({ id: role, role, name, x, y, dialogueId: role, width: 30, height: 28 });

/** TEMP authored castle geometry and local robbery layout, not a canonical world map. */
export const STORY_MAPS: Record<StoryLocationId, StoryMap> = {
  PrologueCourtyard: {
    id: 'PrologueCourtyard', title: 'Тренировочный двор', subtitle: 'Под одним гербом', background: 'stone', width: 1920, height: 1280,
    spawn: { x: 960, y: 640 },
    spawns: { default: { x: 960, y: 640 }, 'armory-return': { x: 960, y: 170 }, 'hall-return': { x: 160, y: 640 }, 'road-return': { x: 960, y: 1110 } },
    walls: [
      { x: 0, y: 0, width: 896, height: 96 }, { x: 1024, y: 0, width: 896, height: 96 },
      { x: 0, y: 96, width: 72, height: 480 }, { x: 0, y: 704, width: 72, height: 576 },
      { x: 1848, y: 96, width: 72, height: 1184 },
      { x: 72, y: 1208, width: 824, height: 72 }, { x: 1024, y: 1208, width: 824, height: 72 },
    ],
    props: [
      prop('court-well', 'well', 590, 590, 160, 144),
      prop('court-dummy', 'dummy', 1390, 390, 64, 80), prop('court-rack', 'weaponrack', 350, 320, 240, 48),
      prop('court-west-bench', 'bench', 475, 940, 176, 48), prop('court-east-bench', 'bench', 1260, 980, 176, 48),
      prop('court-nw-column', 'column', 240, 205, 72, 72), prop('court-ne-column', 'column', 1608, 205, 72, 72),
      prop('court-sw-column', 'column', 240, 1030, 72, 72), prop('court-se-column', 'column', 1608, 1030, 72, 72),
      prop('court-supply', 'chest', 1525, 680, 112, 72),
      prop('court-banner-west', 'banner', 835, 108, 40, 80, false), prop('court-banner-east', 'banner', 1045, 108, 40, 80, false),
      prop('court-gate-post-west', 'column', 820, 1100, 64, 80), prop('court-gate-post-east', 'column', 1038, 1100, 64, 80),
    ],
    doors: [
      { id: 'court-armory', x: 904, y: 40, width: 112, height: 80, target: 'PrologueArmory', targetSpawn: 'courtyard', prompt: 'Войти в оружейную', gate: 'training' },
      { id: 'court-hall', x: 24, y: 584, width: 88, height: 112, target: 'PrologueHall', targetSpawn: 'courtyard', prompt: 'Войти в главный зал', gate: 'training' },
      { id: 'court-road', x: 904, y: 1184, width: 112, height: 80, target: 'PrologueRoad', targetSpawn: 'castle', prompt: 'Выйти на торговую дорогу', gate: 'quest' },
    ],
    npcs: [npc('mentor', 'Наставник', 1120, 640), npc('helper', 'Рекрут', 1450, 825)], clues: [],
    objects: [
      { id: 'court-duty-board', kind: 'examine', x: 403, y: 382, title: 'Расписание караулов', description: 'Смены стоят у ворот и в караульной. На полях приписано: «Проверить прибытие обоза».', action: 'inspect' },
      { id: 'court-well-note', kind: 'examine', x: 670, y: 758, title: 'Старый колодец', description: 'Камень отполирован верёвкой. Ведро недавно подняли: замок просыпается раньше двора.', action: 'inspect' },
    ], roads: [],
  },
  PrologueArmory: {
    id: 'PrologueArmory', title: 'Оружейная', subtitle: 'Сталь и ремни', background: 'stone', width: 1280, height: 960,
    spawn: { x: 640, y: 820 }, spawns: { default: { x: 640, y: 820 }, courtyard: { x: 640, y: 820 }, guardroom: { x: 1120, y: 400 } },
    walls: [
      { x: 0, y: 0, width: 1280, height: 80 }, { x: 0, y: 80, width: 64, height: 880 },
      { x: 1216, y: 80, width: 64, height: 256 }, { x: 1216, y: 464, width: 64, height: 496 },
      { x: 64, y: 880, width: 520, height: 80 }, { x: 696, y: 880, width: 520, height: 80 },
    ],
    props: [
      prop('armory-west-rack', 'weaponrack', 130, 145, 270, 48), prop('armory-east-rack', 'weaponrack', 865, 145, 270, 48),
      prop('armory-west-armor', 'armor', 120, 365, 64, 88), prop('armory-south-armor', 'armor', 225, 610, 64, 88),
      prop('armory-workbench', 'table', 420, 245, 300, 90), prop('armory-east-workbench', 'table', 870, 495, 250, 80),
      prop('armory-bench', 'bench', 450, 530, 250, 64), prop('armory-gear-stand', 'armor', 900, 660, 64, 88),
      prop('armory-chest', 'chest', 1020, 710, 112, 72), prop('armory-banner', 'banner', 765, 92, 40, 80, false),
    ],
    doors: [
      { id: 'armory-court', x: 584, y: 864, width: 112, height: 72, target: 'PrologueCourtyard', targetSpawn: 'armory-return', prompt: 'Вернуться во двор' },
      { id: 'armory-guardroom', x: 1184, y: 344, width: 80, height: 112, target: 'PrologueGuardroom', targetSpawn: 'armory', prompt: 'Войти в караульную' },
    ],
    npcs: [npc('armorer', 'Оружейник', 820, 700)], clues: [],
    objects: [
      { id: 'training-armor', kind: 'armor', x: 932, y: 704, title: 'Тренировочная броня', description: 'Простой поддоспешник и пластины для учений. Ремни подогнаны по росту.', action: 'equipArmor' },
      { id: 'armory-ledger', kind: 'examine', x: 570, y: 359, title: 'Книга выдачи', description: 'Учебный клинок числится за юным рыцарем. Снаряжение здесь записывают, а не раздают без счёта.', action: 'inspect' },
    ], roads: [],
  },
  PrologueGuardroom: {
    id: 'PrologueGuardroom', title: 'Караульная', subtitle: 'Дороги королевства', background: 'stone', width: 1280, height: 960,
    spawn: { x: 160, y: 400 }, spawns: { default: { x: 160, y: 400 }, armory: { x: 160, y: 400 }, hall: { x: 640, y: 170 } },
    walls: [
      { x: 0, y: 0, width: 576, height: 80 }, { x: 704, y: 0, width: 576, height: 80 },
      { x: 0, y: 80, width: 64, height: 256 }, { x: 0, y: 464, width: 64, height: 496 },
      { x: 1216, y: 80, width: 64, height: 880 }, { x: 64, y: 880, width: 1152, height: 80 },
    ],
    props: [
      prop('guard-map-table', 'table', 410, 280, 330, 100), prop('guard-scribe-desk', 'desk', 865, 510, 220, 72),
      prop('guard-west-bench', 'bench', 130, 580, 170, 64), prop('guard-east-bench', 'bench', 880, 740, 176, 48),
      prop('guard-shelf-west', 'bookshelf', 150, 120, 230, 64), prop('guard-shelf-east', 'bookshelf', 860, 120, 230, 64),
      prop('guard-barrel', 'barrel', 230, 744, 52, 52), prop('guard-crate', 'crate', 1070, 710, 64, 64),
      prop('guard-banner', 'banner', 800, 100, 40, 80, false),
    ],
    doors: [
      { id: 'guardroom-armory', x: 24, y: 344, width: 80, height: 112, target: 'PrologueArmory', targetSpawn: 'guardroom', prompt: 'Войти в оружейную' },
      { id: 'guardroom-hall', x: 584, y: 40, width: 112, height: 80, target: 'PrologueHall', targetSpawn: 'guardroom', prompt: 'Войти в главный зал' },
    ],
    npcs: [npc('scribe', 'Писарь', 850, 650)], clues: [],
    objects: [
      { id: 'castle-map', kind: 'map', x: 575, y: 350, title: 'Карта замка и дороги', description: 'Двор связан с оружейной и залом. За оружейной — караульная. Торговая дорога выходит из южных ворот.', action: 'obtainMap' },
      { id: 'guard-watch-record', kind: 'examine', x: 975, y: 612, title: 'Журнал дозора', description: 'Вчерашняя смена видела повозки на торговой дороге. Сегодняшняя запись о прибытии обоза ещё пуста.', action: 'inspect' },
    ], roads: [],
  },
  PrologueHall: {
    id: 'PrologueHall', title: 'Главный зал', subtitle: 'Два рода, один король', background: 'stone', width: 1600, height: 1120,
    spawn: { x: 1430, y: 600 }, spawns: { default: { x: 1430, y: 600 }, courtyard: { x: 1430, y: 600 }, guardroom: { x: 800, y: 950 } },
    walls: [
      { x: 0, y: 0, width: 1600, height: 80 }, { x: 0, y: 80, width: 72, height: 1040 },
      { x: 1528, y: 80, width: 72, height: 456 }, { x: 1528, y: 664, width: 72, height: 456 },
      { x: 72, y: 1040, width: 664, height: 80 }, { x: 864, y: 1040, width: 664, height: 80 },
    ],
    props: [
      prop('hall-nw-column', 'column', 320, 220, 72, 72), prop('hall-ne-column', 'column', 1200, 220, 72, 72),
      prop('hall-sw-column', 'column', 320, 820, 72, 72), prop('hall-se-column', 'column', 1200, 820, 72, 72),
      prop('hall-west-bench', 'bench', 175, 500, 176, 48), prop('hall-east-bench', 'bench', 1235, 740, 176, 48),
      prop('hall-table', 'table', 625, 180, 350, 96),
      prop('hall-banner-left', 'banner', 470, 120, 40, 80, false), prop('hall-banner-right', 'banner', 1090, 120, 40, 80, false),
      prop('hall-chest', 'chest', 140, 820, 120, 70),
    ],
    doors: [
      { id: 'hall-court', x: 1496, y: 544, width: 80, height: 112, target: 'PrologueCourtyard', targetSpawn: 'hall-return', prompt: 'Выйти во двор' },
      { id: 'hall-guardroom', x: 744, y: 1024, width: 112, height: 80, target: 'PrologueGuardroom', targetSpawn: 'hall', prompt: 'Войти в караульную' },
    ],
    npcs: [npc('father', 'Отец', 620, 450), npc('heir', 'Второй наследник', 1050, 650)], clues: [],
    objects: [
      { id: 'hall-service-oath', kind: 'examine', x: 800, y: 306, title: 'Слова над столом', description: '«Долг перед короной выше спора родов». За этим столом собирают рыцарей перед королевскими поручениями.', action: 'inspect' },
    ], roads: [],
  },
  PrologueRoad: {
    id: 'PrologueRoad', title: 'Торговая дорога', subtitle: 'Первое поручение', background: 'grass', width: 3200, height: 2200,
    spawn: { x: 480, y: 180 }, spawns: { default: { x: 480, y: 180 }, castle: { x: 480, y: 180 }, checkpoint: { x: 1600, y: 1130 } },
    walls: [
      { x: 0, y: 0, width: 416, height: 64 }, { x: 544, y: 0, width: 2656, height: 64 },
      { x: 0, y: 64, width: 64, height: 2136 }, { x: 3136, y: 64, width: 64, height: 2136 },
      { x: 64, y: 2136, width: 3072, height: 64 },
    ],
    props: [
      prop('road-wagon', 'cart', 2310, 1550, 160, 110), prop('road-cargo-west', 'crate', 2220, 1660, 64, 64),
      prop('road-cargo-east', 'barrel', 2490, 1480, 52, 52), prop('road-campfire', 'campfire', 2110, 1660, 48, 48, false),
      prop('road-fork-sign', 'sign', 690, 770, 42, 44, false), prop('road-east-sign', 'sign', 2340, 950, 42, 44, false),
      prop('road-wagon-rut-art', 'tracks', 746, 860, 128, 80, false), prop('road-cloth-bush', 'bush', 2240, 1050, 68, 52),
      prop('road-milestone', 'rock', 390, 450, 52, 48), prop('road-old-stump', 'rock', 1460, 510, 68, 60),
      ...Array.from({ length: 16 }, (_, i) => prop(`road-tree-west-${i}`, 'tree', 130 + (i % 2) * 115, 240 + Math.floor(i / 2) * 223, 76, 88)),
      ...Array.from({ length: 15 }, (_, i) => prop(`road-tree-east-${i}`, 'tree', 2920 + (i % 2) * 105, 140 + Math.floor(i / 2) * 245, 76, 88)),
      ...Array.from({ length: 8 }, (_, i) => prop(`road-tree-north-${i}`, 'tree', 980 + i * 222, 160 + i % 2 * 120, 76, 88)),
      ...Array.from({ length: 7 }, (_, i) => prop(`road-tree-island-${i}`, 'tree', 1100 + i % 3 * 136, 1130 + Math.floor(i / 3) * 123, 76, 88)),
      ...Array.from({ length: 7 }, (_, i) => prop(`road-tree-south-${i}`, 'tree', 450 + i * 189, 1900 + i % 2 * 98, 76, 88)),
      prop('road-rock-west', 'rock', 560, 1130, 92, 70), prop('road-rock-south', 'rock', 1120, 1760, 100, 70),
      prop('road-rock-east', 'rock', 2610, 1150, 92, 70), prop('road-log-seat', 'bench', 1770, 1900, 176, 48),
    ],
    doors: [{ id: 'road-court', x: 424, y: 24, width: 112, height: 96, target: 'PrologueCourtyard', targetSpawn: 'road-return', prompt: 'Вернуться к замковым воротам' }],
    npcs: [],
    clues: [
      { id: 'wheel-ruts', x: 800, y: 900, ...CLUE_CONTENT['wheel-ruts'] },
      { id: 'torn-cloth', x: 2200, y: 1100, ...CLUE_CONTENT['torn-cloth'] },
    ],
    objects: [
      { id: 'wagon-found', kind: 'cart', x: 2390, y: 1690, title: 'Отведённая с дороги повозка', description: 'Повозка стоит у стоянки. Прежде чем отмечать найденный груз, нужно осмотреть обе улики и обезопасить место.', action: 'resolveWagon' },
      { id: 'road-mile-mark', kind: 'examine', x: 420, y: 520, title: 'Дорожный камень', description: 'Стёртая отметка считает расстояние до столицы. Замок остался за северной дорогой.', action: 'inspect' },
      { id: 'road-scratched-sign', kind: 'examine', x: 720, y: 790, title: 'Старый указатель', description: 'Широкая дорога идёт на восток. Узкая тропа обходит лес с севера; обе снова сходятся у стоянки.', action: 'inspect' },
      { id: 'road-unused-camp', kind: 'examine', x: 1840, y: 1880, title: 'Остывшая стоянка', description: 'Старая зола остыла задолго до исчезновения обоза. Она не подтверждает ничьей вины.', action: 'inspect' },
    ],
    roads: [
      { points: [{ x: 480, y: 80 }, { x: 480, y: 560 }, { x: 820, y: 900 }, { x: 1400, y: 920 }, { x: 1880, y: 1130 }, { x: 2350, y: 1600 }, { x: 2800, y: 1740 }], width: 160 },
      { points: [{ x: 820, y: 900 }, { x: 1000, y: 500 }, { x: 1660, y: 480 }, { x: 2200, y: 760 }, { x: 2200, y: 1100 }, { x: 1880, y: 1130 }], width: 112 },
      { points: [{ x: 820, y: 900 }, { x: 850, y: 1400 }, { x: 1300, y: 1670 }, { x: 1850, y: 1660 }, { x: 2350, y: 1600 }], width: 120 },
    ],
    encounter: { id: 'wagon-bandits', x: 2000, y: 1450, radius: 340, enemies: [{ id: 'bandit-1', x: 1890, y: 1430 }, { id: 'bandit-2', x: 2070, y: 1390 }, { id: 'bandit-3', x: 2030, y: 1560 }] },
  },
};

/** Use the same collision solver for every map, including all living residents. */
export function storyGeometry(map: StoryMap): LocationGeometry {
  return { width: map.width, height: map.height, spawn: map.spawn, walls: map.walls,
    props: [...map.props, ...map.npcs.map(resident => prop(`npc-collider-${resident.id}`, 'npc-collider', resident.x - (resident.width ?? 30) / 2, resident.y - (resident.height ?? 28) / 2, resident.width ?? 30, resident.height ?? 28))] };
}
