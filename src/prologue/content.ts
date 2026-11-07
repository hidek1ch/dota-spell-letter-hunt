/** TEMP: local wagon robbery, castle layout, anonymous roles and dialogue wording.
 * These details belong to the playable slice; they do not establish a larger conspiracy.
 */
export interface DialogueLine { speaker: string; text: string }
interface AuthoredDialogue {
  id: string;
  title: string;
  lines: DialogueLine[];
  action?: 'startTraining' | 'talkFather' | 'talkHeir' | 'obtainMap' | 'equipArmor' | 'acceptWagonQuest';
}

const AUTHORED_DIALOGUES: Record<string, AuthoredDialogue> = {
  mentor: {
    id: 'mentor', title: 'Сначала стойка', action: 'startTraining',
    lines: [
      { speaker: 'Наставник', text: 'Подними учебный клинок. Имя рода не удержит удар за тебя.' },
      { speaker: 'Наставник', text: 'J или щелчок — один удар. Shift или K — защита. Пробел — уклонение. Следи за моим плечом, а не за остриём.' },
      { speaker: 'Юный рыцарь', text: 'Я готов.' },
    ],
  },
  'mentor-after': {
    id: 'mentor-after', title: 'На ногах',
    lines: [
      { speaker: 'Наставник', text: 'Падение — часть урока. Хороший рыцарь замечает ошибку и поднимается.' },
      { speaker: 'Наставник', text: 'Оружейник проверит твоё снаряжение. Писарь в караульной выдаёт королевские поручения.' },
    ],
  },
  helper: {
    id: 'helper', title: 'Жизнь двора',
    lines: [
      { speaker: 'Рекрут', text: 'С утра караульные ждут обоз со снабжением. Обычно его слышно ещё за воротами.' },
      { speaker: 'Рекрут', text: 'Оружейная к северу. Через неё попадёшь в караульную. Зал — за западной дверью. Ворота на юге.' },
    ],
  },
  armorer: {
    id: 'armorer', title: 'Обычная сталь', action: 'equipArmor',
    lines: [
      { speaker: 'Оружейник', text: 'Клинок затуплен для учений, но руку держи как в настоящем бою.' },
      { speaker: 'Оружейник', text: 'Возьми тренировочную броню со стойки. Подтяну ремни: теперь защита сидит как надо.' },
      { speaker: 'Юный рыцарь', text: 'Благодарю. Верну снаряжение в порядке.' },
    ],
  },
  scribe: {
    id: 'scribe', title: 'Караульная карта', action: 'obtainMap',
    lines: [
      { speaker: 'Писарь', text: 'Вот схема замка и местная дорога. M открывает карту; I — снаряжение; Tab — журнал.' },
      { speaker: 'Писарь', text: 'Поговори с отцом и другим наследником в главном зале. Для поручения важно знать, кто идёт на дорогу.' },
    ],
  },
  'scribe-assignment': {
    id: 'scribe-assignment', title: 'Пропавший обоз', action: 'acceptWagonQuest',
    lines: [
      { speaker: 'Писарь', text: 'Обоз не прибыл к столице в срок. По приказу караула осмотри торговую дорогу за южными воротами.' },
      { speaker: 'Писарь', text: 'Записывай только то, что увидишь сам. Следы колёс и оставленные вещи могут показать, куда свернули люди.' },
      { speaker: 'Писарь', text: 'Возьми письменное поручение. Не ищи большой тайны там, где пока есть лишь пропавшая повозка.' },
    ],
  },
  'scribe-active': {
    id: 'scribe-active', title: 'По следам обоза',
    lines: [{ speaker: 'Писарь', text: 'Торговая дорога начинается за южными воротами. Ищи следы у развилки и осмотри обочину дальше на восток.' }],
  },
  heir: {
    id: 'heir', title: 'Под одним гербом', action: 'talkHeir',
    lines: [
      { speaker: 'Второй наследник', text: 'Слышал удар из двора. Наставник и мне не давал поблажек.' },
      { speaker: 'Юный рыцарь', text: 'Твой отец, наверное, всё равно остался доволен.' },
      { speaker: 'Второй наследник', text: 'Мы знакомы с детства. Не обязательно каждый разговор превращать в состязание наших отцов.' },
      { speaker: 'Второй наследник', text: 'На дороге смотри по сторонам. Удачи с поручением.' },
    ],
  },
  father: {
    id: 'father', title: 'Имя семьи', action: 'talkFather',
    lines: [
      { speaker: 'Отец', text: 'Я видел окончание урока. Нашу фамилию должны вспоминать с уважением, а не с жалостью.' },
      { speaker: 'Юный рыцарь', text: 'Я исправлю ошибки.' },
      { speaker: 'Отец', text: 'Не обещай. Докажи делом. За успехами сына судят и о всём роде.' },
    ],
  },
};

export interface StoryDialogue {
  id: string; title: string; speaker: string; lines: string[];
  action?: AuthoredDialogue['action'];
}

/** Small presentation contract: one heading speaker; replies identify themselves. */
export const DIALOGUES: Record<string, StoryDialogue> = Object.fromEntries(
  Object.entries(AUTHORED_DIALOGUES).map(([id, dialogue]) => {
    const speaker = dialogue.lines[0]?.speaker ?? dialogue.title;
    return [id, { id, title: dialogue.title, speaker, action: dialogue.action,
      lines: dialogue.lines.map(line => line.speaker === speaker ? line.text : `${line.speaker}: ${line.text}`) }];
  }),
);
DIALOGUES['mentor-intro'] = DIALOGUES.mentor;
DIALOGUES['scribe-quest'] = DIALOGUES['scribe-assignment'];

export const CLUE_CONTENT = {
  'wheel-ruts': {
    title: 'Колеи у развилки',
    description: 'Свежие глубокие колеи уходят с торговой дороги на восточную тропу. У поворота видна борозда от тяжёлого колеса.',
    inference: 'Гружёную повозку увели с обычного пути. Пока неизвестно, кто и по какой причине.',
  },
  'torn-cloth': {
    title: 'Обрывок мешковины',
    description: 'На ветке у восточной обочины зацепилась грубая мешковина. На ткани простая грузовая метка, похожая на знак из поручения.',
    inference: 'Часть поклажи прошла по восточной тропе. Дальше следы ведут к стоянке между деревьями.',
  },
} as const;

export const WAGON_RESOLUTION = {
  title: 'Первая нить найдена',
  description: 'Вооружённые люди охраняли отведённую с дороги повозку. Ближняя часть груза найдена; её местоположение записано для караула. Судьба остального обоза ещё не выяснена.',
  next: 'Продолжение следует: Пробуждение',
  epilogue: 'Это конец первого этапа расследования. Можно осмотреть дорогу или вернуться в замок. События у склада и дальнейшая судьба обоза остаются впереди.',
} as const;

export const MEMORY_LINES: DialogueLine[] = [
  { speaker: 'Воспоминание', text: 'Мне было шесть. Деревянный меч выскользнул из рук и упал на камни.' },
  { speaker: 'Отец', text: 'Подними. На тебя смотрят.' },
  { speaker: 'Воспоминание', text: 'Я потянулся к нему. Отец уже отвернулся. Я запомнил только спину и звук его шагов.' },
];
