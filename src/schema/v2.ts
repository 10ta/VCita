// schemaVersion 2：笔记（内容）→ 卡片（调度状态）→ 复习日志。
// 规则（沿用 TimeEncre）：
//  - looseObject：未知字段原样保留，旧客户端不会删掉新版本加的字段
//  - 每个对象都有 updatedAt 和 deleted：删除是一次"更新"（墓碑），多设备合并时不会被旧数据复活
//  - 复习日志只增不改，撤销时打墓碑
import { z } from 'zod';

const IsoTime = z.string().refine((s) => !Number.isNaN(Date.parse(s)), '无效的 ISO 时间');
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const base = {
  id: z.string().min(1),
  updatedAt: IsoTime,
  deleted: z.boolean().default(false),
};

export const THEMES = ['TRAVAIL', 'SOCIÉTÉ', 'TECHNOLOGIE', 'ENVIRONNEMENT', 'MÉDIAS', 'ÉDUCATION', 'SANTÉ', 'GÉNÉRAL'] as const;
export const ThemeV2 = z.enum(THEMES);
/** contrast = 辨析卡：易混组里的几个词放在一起，看句子选哪一个（由易混组自动生成，不在编辑器里勾选） */
/** frame = 句框卡：正面是功能（"反事实：禁令只会转移问题"），写出句框；apply = 套用卡：功能 + 一个随机主题，用句框写一整句，自评 */
/** paraphrase = 改写对卡：TCF 错题里「原文句子 ↔ 正确选项」的一对。正面原文句 + 题干，先说出作者断言什么；背面正确选项、桥、当时的错选 */
export const CARD_TYPES = ['recognition', 'production', 'cloze', 'contrast', 'frame', 'apply', 'paraphrase'] as const;
/** 错题的陷阱类型：原词复现 / 极性反了 / 常识替换 / 排除错了选生词 / 假朋友或单一释义 */
export const TRAPS = ['verbatim', 'polarity', 'common-sense', 'unknown-pick', 'false-friend'] as const;
/** 错题的根因层：骨架 / 义项 / 固定表达 / 情境替换 */
export const ROOTS = ['skeleton', 'sense', 'chunk', 'situation'] as const;
export const CARD_STATES = ['new', 'learning', 'review', 'relearning'] as const;

export const DeckV2 = z.looseObject({
  ...base,
  name: z.string(),
  order: z.number(),
  /** 这个牌组的学习语言、翻译 1、翻译 2；没有（或 null）= 跟设置里的默认语言。
   *  不给默认值：没设过语言的牌组序列化出来和以前一字不差，同步时不会多出提交 */
  sourceLang: z.string().nullable().optional(),
  targetLang1: z.string().nullable().optional(),
  targetLang2: z.string().nullable().optional(),
});

export const NoteV2 = z.looseObject({
  ...base,
  deckId: z.string(),
  createdAt: IsoTime,
  lemma: z.string().default(''),
  /** 真实句子，{{…}} 标出考查部分；旧卡为空 */
  sentence: z.string().default(''),
  meaningZh: z.string().default(''),
  meaningEn: z.string().default(''),
  cueFamily: z.string().nullable().default(null),
  /** 产出卡正面：法语句子，{{…}} 高亮一个更简单的说法，要换成目标表达（answerFr）。没有时正面退回中文意图 */
  promptFr: z.string().nullable().default(null),
  /** 产出卡的中文意图：有法语题面时作为背面的中文注释；也可用 {{…}} 高亮考点 */
  intentZh: z.string().nullable().default(null),
  hint: z.string().nullable().default(null),
  /** 挖空卡横线处显示的提示（同 Anki 的 {{c1::答案::提示}}），例如"飞越" */
  clozeHint: z.string().nullable().default(null),
  /** 挖空卡专用的例句（同样用 {{…}} 标出）；不填就用 sentence。和认读卡用不同的句子，避免背的是整句而不是词 */
  clozeSentence: z.string().nullable().default(null),
  /** 词源 / 词根的极简讲解，认读卡和挖空卡背面显示，例如：tentacule 触手 + -aire → 像触手一样四处伸展的 */
  etymology: z.string().nullable().default(null),
  /** 用法：这张卡考的结构 + 意思，有同义的其他结构也写上（s'occuper de + 名词 / + inf.：负责、照料；⚠ 不用 à）。背面显示。
   *  optional：没写过的笔记不带这个键，同步文件不变 */
  usage: z.string().nullable().optional(),
  /** 表达群：同一个功能的几种说法（「说"很多"」：nombre de / une écrasante majorité de…），值就是群名。
   *  复习时背面列出同群的其他成员（遮住答案），顺带回忆。optional：同步文件不变 */
  cluster: z.string().nullable().optional(),
  /** 话题：意思相关、但不能互相替换的说法放在同一个话题下（「能力」：être capable de、j'ai beau faire、inné）。
   *  一条笔记可以属于几个话题；背面「关联」里列出同话题的其他卡，只展示、不考。optional：同步文件不变 */
  topics: z.array(z.string()).optional(),
  /** 关联里点了「不相关」的笔记 id：引擎不再把它们推荐为「可能相关」。optional：同步文件不变 */
  relNo: z.array(z.string()).optional(),
  /** 产出题面的换说法和答案的关系：下位 = 更朴素 / 更弱 / 更泛的说法；平替 = 意思等价、更简单。背面「朴素说法」标出来。optional */
  promptKind: z.enum(['下位', '平替']).nullable().optional(),
  /** 替代说法：相对这张卡的谜底，学习者应当掌握的其他说法。下位 = 更朴素、更泛、更弱（想不起谜底时的退路，B1 以内）；
   *  平替 = 同义同语域；上位 = 更精确、更正式或更强（写作升级用）。背面「替代说法」区和静态来源（RL-fr、表达群、题面）合并显示。optional */
  alts: z.array(z.object({ fr: z.string(), kind: z.enum(['下位', '平替', '上位']) })).optional(),
  /** 替代说法里点了 ✗ 的说法（小写、去冠词后的形式）：以后不再显示。optional */
  altNo: z.array(z.string()).optional(),
  /** 义项：这张卡考的是这个词的哪一个意思（raison：理性，≠ 原因）。认读卡背面最先显示。optional：同步文件不变 */
  sense: z.string().nullable().optional(),
  /** 其他语境：这个词在别的搭配里的意思，一条一行「搭配 → 意思」（établissement scolaire → 学校）。只作参考、不考，
   *  认读 / 挖空卡背面显示。查单个词的词典分不清的多义词才写，最多三条。optional：同步文件不变 */
  contexts: z.array(z.string()).optional(),
  /** 我的句子：用户自己造的、和自己生活有关的一句（自我参照 + 生成效应，忘过的卡最需要）。背面最先显示。optional：同步文件不变 */
  mine: z.string().nullable().optional(),
  /** 待修：复习时一键标出的卡片问题（题面不唯一、题面看不懂、关联不对…），词库「待修」里列出，改好后清空。optional：同步文件不变 */
  fixme: z.string().nullable().optional(),
  /** 在表达群里被顺带回忆、却没想起来的日期（最近 10 次），只做标记，不影响排期 */
  recallMisses: z.array(z.string()).optional(),
  /** 质量规则误报时逐条放行：这些规则编号对这条笔记不适用（见 src/quality/rules.ts） */
  qcAllow: z.array(z.string()).optional(),
  answerFr: z.string().nullable().default(null),
  extra: z.string().nullable().default(null),
  source: z.string().nullable().default(null),
  /** 来源类型：mined = 挖矿卡（从自己的输入里摘的，越新越该先学）；list = 词表卡（批量导入，按核心度慢慢消化）；
   *  error = 错题卡（TCF 错题里导致选错的那个点：义项、骨架、改写对），新卡最先出。
   *  null = 没标过，按"出处"推断：填了出处算挖矿，没填算词表（见 noteOrigin） */
  origin: z.enum(['mined', 'list', 'error']).nullable().default(null),
  /** 备用例句（同样用 {{…}} 标出）：认读卡和挖空卡每次复习轮换，避免记住的是句子而不是词 */
  altSentences: z.array(z.string()).default([]),
  /** 备用产出题：同一个表达换一个场景，产出卡每次复习轮换 */
  altIntents: z.array(z.looseObject({ promptFr: z.string().nullable().default(null), intentZh: z.string().default(''), answerFr: z.string(), hint: z.string().nullable().default(null) })).default([]),
  layer: z.enum(['core', 'mid']).default('mid'),
  cardTypes: z.array(z.enum(CARD_TYPES)).default(['recognition']),
  tags: z.array(ThemeV2).default([]),
  usedCount: z.number().int().min(0).default(0),
  /** 每次"用上了"的时间，用于统计最近两周的使用次数 */
  usedAt: z.array(IsoTime).default([]),
  /** 卡片旋转：题面在 法语 / 翻译1 / 翻译2 之间轮换 */
  rot: z.number().int().min(0).max(2).default(0),
  /** 易混组：同一个组号的笔记互相辨析（teinter / colorer），每条笔记生成一张辨析卡 */
  contrastGroup: z.string().nullable().default(null),
  /** 辨析说明：这个词和组里其他词的区别（辨析卡背面显示），如"抽象地给…染上色彩（经历、情绪）" */
  contrastNote: z.string().nullable().default(null),
  /** 改写对（只有改写对卡的笔记有）：sentence = 原文句（{{…}} 标出决定答案的骨架或词），lemma = 那个骨架或词。optional：同步文件不变 */
  paraphrase: z.looseObject({
    /** 题干：Quel constat est dressé ? */
    question: z.string(),
    /** 正确选项（换了词的说法） */
    answer: z.string(),
    /** 桥：原文哪个词 / 骨架和选项的哪部分等价（reconnu 官方承认 = officialiser） */
    bridge: z.string().default(''),
    /** 当时的错选 */
    wrong: z.string().nullable().default(null),
    trap: z.enum(TRAPS).nullable().default(null),
    root: z.enum(ROOTS).nullable().default(null),
  }).nullable().optional(),
  /** 迁移时原样保存的旧卡对象 */
  legacy: z.unknown().nullable().default(null),
  /** 写作句框（语块库）：有它的笔记是句框，lemma = 句框（⬚ 是要填的位置），meaningZh = 功能，sentence = 填好的例句，extra = 语法锁 */
  frame: z.looseObject({
    /** T1 / T2 / T3 / 口语 */
    task: z.string(),
    /** 槽位：T3 的 ①–⑨，T1-04 这类小节号 */
    slot: z.string().nullable().default(null),
    /** 论证透镜 ①–⑧ */
    lens: z.string().nullable().default(null),
    /** 保 / 高 / 口语 */
    register: z.string().nullable().default(null),
  }).nullable().default(null),
});

export const CardV2 = z.looseObject({
  ...base,
  noteId: z.string(),
  /** 冗余自笔记，用于按牌组出题、按月份分文件 */
  deckId: z.string(),
  createdAt: IsoTime,
  type: z.enum(CARD_TYPES),
  state: z.enum(CARD_STATES),
  due: IsoTime,
  /** 天；重学中时是重学结束后要用的间隔 */
  interval: z.number().int().min(0),
  ease: z.number(),
  reps: z.number().int().min(0),
  lapses: z.number().int().min(0),
  /** 学习 / 重学步骤的序号 */
  step: z.number().int().min(0).default(0),
  lastReviewedAt: IsoTime.nullable().default(null),
  isLeech: z.boolean().default(false),
  suspended: z.boolean().default(false),
});

export const ReviewLogV2 = z.looseObject({
  ...base,
  cardId: z.string(),
  noteId: z.string(),
  ts: IsoTime,
  /** 学习日（按切换时间计） */
  day: Day,
  rating: z.number().int().min(1).max(4),
  prevState: z.enum(CARD_STATES),
  newState: z.enum(CARD_STATES),
  prevInterval: z.number().nullable(),
  newInterval: z.number().nullable(),
  prevEase: z.number().nullable(),
  newEase: z.number().nullable(),
  prevDue: IsoTime.nullable(),
  newDue: IsoTime.nullable(),
  elapsedMs: z.number().nullable().default(null),
  source: z.enum(['app', 'legacy']).default('app'),
  /** 隐性复习：产出卡答对时顺带给同一条笔记的认读卡记的一次「良好」。参与记忆状态重放，不算进复习数、保持率 */
  implicit: z.boolean().default(false),
});

export const SettingsV2 = z.looseObject({
  updatedAt: IsoTime,
  sourceLang: z.string().default('fr'),
  targetLang1: z.string().default('zh-CN'),
  targetLang2: z.string().default('en'),
  newPerDay: z.number().int().min(0).default(20),
  /** 0 = 不限 */
  reviewsPerDay: z.number().int().min(0).default(0),
  /** 分钟 */
  learningSteps: z.array(z.number().positive()).default([10, 1440]),
  relearnSteps: z.array(z.number().positive()).default([10]),
  graduatingInterval: z.number().int().min(1).default(3),
  easyInterval: z.number().int().min(1).default(4),
  startingEase: z.number().min(1.3).default(2.5),
  minEase: z.number().min(1).default(1.3),
  hardFactor: z.number().positive().default(1.2),
  easyBonus: z.number().positive().default(1.3),
  lapseFactor: z.number().min(0).max(1).default(0.5),
  maxInterval: z.number().int().positive().default(36500),
  /** 0 = 不自动暂停 */
  leechThreshold: z.number().int().min(0).default(8),
  dayStartHour: z.number().int().min(0).max(23).default(4),
  /** 学习日按哪个时区切换（IANA 名，如 Asia/Shanghai）；null = 跟随设备 */
  timeZone: z.string().nullable().default(null),
  fuzz: z.boolean().default(true),
  /** 间隔随机扰动的幅度：± 这么多百分比（fuzz 开着时生效） */
  fuzzPercent: z.number().min(0).max(50).default(5),
  /** 新卡出现时机：mix = 均匀穿插在复习中；after = 复习完才出新卡 */
  newReviewOrder: z.enum(['mix', 'after']).default('mix'),
  /** 复习卡顺序：overdue = 相对逾期（逾期天数 ÷ 间隔）最大的先出；due = 按到期时间 */
  reviewSort: z.enum(['overdue', 'due']).default('overdue'),
  /** 新卡顺序：layer = 重点主题 → 核心 → 中频，同一层里常用词先出；freq = 重点主题 → 常用词先出（不分层）；created = 只按添加时间 */
  newSort: z.enum(['layer', 'freq', 'created']).default('layer'),
  /** 新卡额度怎么拆：source = 按来源（挖矿卡 / 词表卡）；recent = 按添加时间（最近 N 天 / 更早）；off = 不拆 */
  newSplit: z.enum(['source', 'recent', 'off']).default('source'),
  /** 每日新卡上限里留给"新鲜"那一份（挖矿卡 / 最近添加）的百分比；一份用不完的额度让给另一份 */
  freshShare: z.number().int().min(0).max(100).default(60),
  /** recent 模式下"最近"的天数 */
  freshDays: z.number().int().min(1).default(7),
  /** 重点主题：这些主题的新卡最先出 */
  focusTags: z.array(ThemeV2).default([]),
  /** 逾期答对时，因逾期多给的天数上限；0 = 不加成 */
  overdueBonusMaxDays: z.number().int().min(0).default(30),
  /** 添加页的"更多字段"（例句、词族线索、出处、补充）默认是否展开 */
  addShowMore: z.boolean().default(true),
  /** 挖空卡横线处显示首字母和字母数：s _ _ _ _ _ _ _ */
  clozeLetters: z.boolean().default(false),
  /** 调度算法：fsrs = FSRS-6（按目标保持率排期，参数可以用自己的复习记录优化）；sm2 = 旧的 SM-2 */
  scheduler: z.enum(['fsrs', 'sm2']).default('fsrs'),
  /** FSRS 的目标保持率：到期时记住的概率。越高复习越多 */
  desiredRetention: z.number().min(0.7).max(0.99).default(0.9),
  /** FSRS-6 的 21 个参数；null = 默认参数 */
  fsrsWeights: z.array(z.number()).length(21).nullable().default(null),
  /** 旧开关（被 genderDisplay 取代）：false 时 genderDisplay 默认为 off */
  genderColors: z.boolean().optional(),
  /** 名词阴阳性下划线（阳性蓝、阴性红）：focus = 只标考查部分里的名词；always = 所有名词；hover = 鼠标移上去才显示；off = 不显示。
   *  四种都能悬停（手机上点一下）看性别和规则。没设过时按旧开关推断 */
  genderDisplay: z.enum(['focus', 'always', 'hover', 'off']).optional(),
  /** 卡片背面分区标题：text = 只有文字；icon = 线性图标 + 文字；tint = 图标带区色。没设过 = icon。
   *  optional：没改过的设置序列化出来不变 */
  zoneHeads: z.enum(['text', 'icon', 'tint']).optional(),
  /** 评分按钮上显示下次间隔（「良好 · 16天后」）。默认不显示：只凭回想的感觉评分，间隔放在悬停提示里。optional：没改过的设置序列化不变 */
  gradeIntervals: z.boolean().optional(),
  /** 阅读页：词频最高的前 N 个原形算「认识」（不标色、算进覆盖率）。0 = 只按自己的卡和手动标记 */
  knownTop: z.number().int().min(0).default(2000),
  /** 每日新卡里留给句框（语块库）的张数；没用完的让给单词 */
  frameNewPerDay: z.number().int().min(0).default(3),
  /** FSRS 目标保持率 · 认读类（认读、听力、辨析）；desiredRetention 管产出类（产出、挖空、句框、套用） */
  retentionRecognition: z.number().min(0.7).max(0.99).default(0.85),
  /** 新的产出卡等同一条笔记的认读卡进入复习后才出 */
  productionAfterRecognition: z.boolean().default(true),
  /** 产出卡答对（良好 / 容易）时，给同一条笔记已在复习中的认读卡记一次隐性「良好」 */
  implicitRecognitionCredit: z.boolean().default(true),
});

/** 摘句篮里的一条：划词时摘下的词 / 表达 / 整句，晚上统一做卡。做成卡后记下笔记 id */
export const ClipV2 = z.looseObject({
  ...base,
  createdAt: IsoTime,
  /** expr = 词或表达（在 context 里用 {{…}} 标出）；sentence = 整句 */
  kind: z.enum(['expr', 'sentence']).default('expr'),
  /** 摘下的词、表达或整句，原样 */
  text: z.string(),
  /** 所在的句子；kind = expr 时 text 在其中用 {{…}} 标出 */
  context: z.string().default(''),
  /** 句子的机翻 */
  translation: z.string().default(''),
  /** 词典释义的一行摘要（法法释义 + 机翻） */
  gloss: z.string().default(''),
  /** 在哪里摘的：笔记的词条、页面名 */
  source: z.string().nullable().default(null),
  status: z.enum(['todo', 'done', 'dropped']).default('todo'),
  noteId: z.string().nullable().default(null),
  /** 在阅读页哪篇文章里摘的 */
  textId: z.string().nullable().default(null),
});

/** 阅读页的一篇文章（正文同步）。字幕导入时保留每句的时间 */
export const TextV2 = z.looseObject({
  ...base,
  createdAt: IsoTime,
  title: z.string(),
  /** 出处：链接、集数 */
  source: z.string().nullable().default(null),
  body: z.string(),
  /** 字幕：每条字幕的开始时间（00:01:23）和文字；不是字幕时为空，正文按段落显示 */
  cues: z.array(z.looseObject({ t: z.string(), text: z.string() })).default([]),
  /** 读完后的复述 */
  summary: z.string().default(''),
});

/** 遇见记录：划词查过一次就记一条（同一个词在同一句里只记一次）。手册：第一次遇见先不做卡，第二次再做 */
export const EncounterV2 = z.looseObject({
  ...base,
  createdAt: IsoTime,
  /** 原形（单词）或小写的表达 */
  key: z.string(),
  /** 遇见时的样子 */
  form: z.string(),
  sentence: z.string().default(''),
  textId: z.string().nullable().default(null),
  source: z.string().nullable().default(null),
});

/** 手动标为「认识」的词（id = 原形）。常用词前 N 个不存，按设置里的数字现算 */
export const KnownV2 = z.looseObject({ ...base });

const file = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.looseObject({ schemaVersion: z.literal(2), kind: z.literal(kind), ...shape });

export const ProfileFileV2 = file('profile', { decks: z.array(DeckV2), settings: SettingsV2 });
export const NotesFileV2 = file('notes', { month: z.string(), notes: z.array(NoteV2) });
export const CardsFileV2 = file('cards', { month: z.string(), cards: z.array(CardV2) });
export const LogsFileV2 = file('logs', { day: Day, logs: z.array(ReviewLogV2) });
export const ClipsFileV2 = file('clips', { month: z.string(), clips: z.array(ClipV2) });
export const TextsFileV2 = file('texts', { month: z.string(), texts: z.array(TextV2) });
export const EncountersFileV2 = file('encounters', { month: z.string(), encounters: z.array(EncounterV2) });
export const KnownFileV2 = file('known', { known: z.array(KnownV2) });
export const BundleFileV2 = file('bundle', {
  app: z.enum(['VCita', 'VocabForge']),
  exportedAt: IsoTime,
  decks: z.array(DeckV2),
  settings: SettingsV2,
  notes: z.array(NoteV2),
  cards: z.array(CardV2),
  logs: z.array(ReviewLogV2),
  /** 摘句篮（旧版本导出没有） */
  clips: z.array(ClipV2).default([]),
  texts: z.array(TextV2).default([]),
  encounters: z.array(EncounterV2).default([]),
  known: z.array(KnownV2).default([]),
});
