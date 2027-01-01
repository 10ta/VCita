// 卡片质量规则表：编辑器、单个添加、批量导入、导入卡包、词库筛选、全量体检、卡包检查脚本都用这一份。
// 每条规则有固定编号和级别：
//   block：编辑器里不能保存；导入时整条笔记标 ⚑ 待修（不进复习）
//   warn ：编辑器里提醒、可以保存；导入的新笔记标 ⚑ 待修（卡包应该一次做对）
//   hint ：只是提醒（词库「缺内容」筛选）
// 成熟卡（所有卡间隔 ≥ 21 天）导入时不因规则被标待修：已经背熟的卡不值得再花力气。
import type { Note } from '../schema';
import {
  contentGaps, contrastLeaks, GAP_LABEL, hasCloze, hintFallsShort, clozeTargets, lemmaOutsideMark, markErrors, markOffLemma, noteErrors, productionErrors,
} from '../schema/validate';
import { pickSentence, variantCount } from '../features/CardFace';

export type Level = 'block' | 'warn' | 'hint';
export type RuleId =
  | 'structure' | 'mark' | 'face' | 'prompt' | 'contrast-leak'
  | 'cloze-hint' | 'etymology' | 'prompt-level' | 'prompt-dup'
  | 'gap-thin' | 'gap-usage' | 'gap-zh' | 'gap-prompt' | 'gap-concept';

export const RULES: Record<RuleId, { level: Level; label: string }> = {
  structure: { level: 'block', label: '结构或提示有误' },
  mark: { level: 'block', label: '例句标的不是整个词条' },
  face: { level: 'block', label: '卡面高亮 / 挖空不是整个词条' },
  prompt: { level: 'block', label: '产出题面有误' },
  'contrast-leak': { level: 'block', label: '辨析卡露出答案' },
  'cloze-hint': { level: 'warn', label: '挖空提示没盖住整块' },
  etymology: { level: 'warn', label: '认读卡缺词源' },
  'prompt-level': { level: 'warn', label: '产出题面用了 B1 以上的词' },
  'prompt-dup': { level: 'warn', label: '产出题面和别的笔记一样' },
  'gap-thin': { level: 'hint', label: GAP_LABEL.thin },
  'gap-usage': { level: 'hint', label: GAP_LABEL.usage },
  'gap-zh': { level: 'hint', label: GAP_LABEL.zh },
  'gap-prompt': { level: 'hint', label: GAP_LABEL.prompt },
  'gap-concept': { level: 'hint', label: GAP_LABEL.concept },
};

/** 可以逐条放行的规则（启发式判断，可能误报）；structure / prompt 是硬错误，不能放行 */
export const ALLOWABLE = new Set<RuleId>(['mark', 'face', 'contrast-leak', 'cloze-hint', 'etymology', 'prompt-level', 'prompt-dup']);

export interface Issue { rule: RuleId; level: Level; msg: string }

export interface QualityCtx {
  /** 同一易混组的其他笔记（辨析卡破绽） */
  mates?: Array<Pick<Note, 'lemma'>>;
  /** 概念表判断（缺概念提醒） */
  isConcept?: (c: string) => boolean;
  /** 词的 CEFR 级别（FLELex，按原形）；没加载时不查题面难度 */
  level?: (word: string) => string | null | undefined;
  /** 变位 / 变形 → 可能的原形（法语词典）；没有时只按原词查级别 */
  lemmas?: (form: string) => string[];
  /** 同牌组其他笔记的产出题面高亮（规范化后）→ 答案；查题面重复 */
  promptIndex?: Map<string, Array<{ id: string; answer: string }>>;
  /** 这条笔记实际有的卡型（默认按笔记的 cardTypes） */
  cardTypes?: Note['cardTypes'];
}

type N = Note;
const ABOVE_B1 = new Set(['B2', 'C1', 'C2']);
const FUNC = new Set('le la les un une des de du à au aux et ou en y ne pas se que qui ce il elle on je tu nous vous ils elles son sa ses leur leurs mon ma mes ton ta tes est sont être avoir a ont'.split(' '));

/** 产出题面里要换掉的说法（主题 + 备用题的 {{…}}，不含情境题的 … / ___） */
export function promptHighlights(n: Pick<Note, 'cardTypes' | 'promptFr' | 'altIntents'>): string[] {
  if (!n.cardTypes.includes('production')) return [];
  return [n.promptFr, ...(n.altIntents ?? []).map((x) => x.promptFr)]
    .filter((p): p is string => !!p && hasCloze(p))
    .flatMap((p) => clozeTargets(p))
    .filter((t) => !/^(…|\.{3}|_{2,})$/.test(t.trim()));
}
export const normPrompt = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]+/g, ' ').trim();

/** 同牌组产出题面索引（查重复用） */
export function buildPromptIndex(notes: Array<Pick<Note, 'id' | 'cardTypes' | 'promptFr' | 'altIntents' | 'answerFr' | 'deleted'>>) {
  const idx = new Map<string, Array<{ id: string; answer: string }>>();
  for (const n of notes) {
    if (n.deleted) continue;
    for (const h of promptHighlights(n)) {
      const k = normPrompt(h);
      if (k) (idx.get(k) ?? idx.set(k, []).get(k)!).push({ id: n.id, answer: normPrompt(clozeTargets(n.answerFr ?? '').join(' ') || (n.answerFr ?? '')) });
    }
  }
  return idx;
}

/** 一条笔记的全部问题 */
export function checkNote(n: N, ctx: QualityCtx = {}): Issue[] {
  const out: Issue[] = [];
  const add = (rule: RuleId, msg: string) => out.push({ rule, level: RULES[rule].level, msg });
  const types = ctx.cardTypes ?? n.cardTypes;
  if (n.frame) {
    for (const e of noteErrors({ ...n, cardTypes: types })) add('structure', e);
    return out;
  }
  // 产出题面的错误另算一条规则，其余结构 / 提示错误归 structure
  const prodErrs = productionErrors({ ...n, cardTypes: types });
  for (const e of noteErrors({ ...n, cardTypes: types })) if (!prodErrs.includes(e)) add('structure', e);
  for (const e of prodErrs) add('prompt', e);
  for (const e of markErrors(n)) add('mark', e);
  // 每种卡、每个轮换版本实际显示的句子
  if (!n.paraphrase) {
    const seen = new Set<string>();
    for (const t of ['recognition', 'contrast', 'cloze'] as const) {
      if (!types.includes(t) && !(t === 'contrast' && n.contrastGroup)) continue;
      for (let v = 0; v < variantCount(n).sentences; v++) {
        const s = pickSentence(n, t === 'cloze' ? 'cloze' : 'recognition', v);
        if (!s || !hasCloze(s) || seen.has(`${t}|${s}`)) continue;
        seen.add(`${t}|${s}`);
        if (markOffLemma(s, n.lemma) || (t !== 'cloze' && lemmaOutsideMark(s, n.lemma).length)) add('face', `${t === 'recognition' ? '认读' : t === 'cloze' ? '挖空' : '辨析'}卡第 ${v + 1} 版：「${clozeTargets(s).join(' … ')}」不是整个词条`);
      }
    }
  }
  if (n.contrastGroup && ctx.mates?.length) for (const e of contrastLeaks(n, ctx.mates)) add('contrast-leak', e);
  // 挖空卡每个轮换版本：没写自己的提示时，词条的中文意思要够推出整个空
  if (types.includes('cloze') && !n.paraphrase) {
    for (let v = 0; v < variantCount(n).sentences; v++) {
      const s = pickSentence(n, 'cloze', v);
      const short = s ? hintFallsShort(s, n.lemma, v === 0 ? n.clozeHint : null) : [];
      if (short.length) add('cloze-hint', `${v === 0 ? '主挖空句' : `备用例句「${clozeTargets(s).join(' … ')}」`}没写挖空提示，只显示词条的意思「${n.meaningZh}」，推不出整个空（${short.join('、')}）：写上整块的中文意思`);
    }
  }
  if (types.includes('recognition') && !n.paraphrase && !n.etymology?.trim()) add('etymology', '认读卡背面必有词源：写一行（词根 → 意思）');
  // 题面难度：换说法里的实词要在 B1 以内（按原形查 FLELex；查不到的词不管）
  if (ctx.level) {
    const hard = new Set<string>();
    // 答案里也有的搭档词不查：题面上照抄它，不是拿它当换说法
    const given = new Set([n.answerFr, ...(n.altIntents ?? []).map((x) => x.answerFr)].flatMap((a) => normPrompt(a ?? '').split(' ')));
    for (const h of promptHighlights({ ...n, cardTypes: types })) {
      for (const w of h.toLowerCase().split(/[^a-zà-ÿœæ'-]+/).map((x) => x.replace(/^[a-z]+'/, '')).filter((x) => x.length > 2 && !FUNC.has(x) && !given.has(normPrompt(x)))) {
        const lv = [w, ...(ctx.lemmas?.(w) ?? [])].map((x) => ctx.level!(x)).find(Boolean);
        if (lv && ABOVE_B1.has(lv)) hard.add(`${w}（${lv}）`);
      }
    }
    if (hard.size) add('prompt-level', `产出题面的换说法要在 B1 以内，这些词太难：${[...hard].join('、')}（换成更朴素的说法）`);
  }
  if (ctx.promptIndex) {
    const mine = normPrompt(clozeTargets(n.answerFr ?? '').join(' ') || (n.answerFr ?? ''));
    for (const h of promptHighlights({ ...n, cardTypes: types })) {
      const others = (ctx.promptIndex.get(normPrompt(h)) ?? []).filter((x) => x.id !== n.id && x.answer !== mine);
      if (others.length) add('prompt-dup', `产出题面「${h}」也是另外 ${others.length} 条笔记的题面，答案不唯一（换一个只指向这个词的说法）`);
    }
  }
  if (ctx.isConcept) for (const g of contentGaps(n, ctx.isConcept)) add(`gap-${g}` as RuleId, GAP_LABEL[g]);
  const allow = new Set(n.qcAllow ?? []);
  return allow.size ? out.filter((x) => !(ALLOWABLE.has(x.rule) && allow.has(x.rule))) : out;
}

export const quarantinable = (xs: Issue[], isNew: boolean) => xs.filter((x) => x.level === 'block' || (isNew && x.level === 'warn'));

/** ⚑ 待修里由规则写进去的那一项（以「规则：」开头），编辑后没问题了自动去掉 */
export const RULE_FIX_PREFIX = '规则：';
export const ruleFixItem = (xs: Issue[]) => `${RULE_FIX_PREFIX}${[...new Set(xs.map((x) => RULES[x.rule].label))].join('、')}`;
export const fixItems = (fixme: string | null | undefined) => (fixme ?? '').split('；').map((x) => x.trim()).filter(Boolean);
/** 换掉 / 去掉 fixme 里规则写的那一项，保留复习时手动标的 */
export function withRuleFix(fixme: string | null | undefined, xs: Issue[]): string | undefined {
  const keep = fixItems(fixme).filter((x) => !x.startsWith(RULE_FIX_PREFIX));
  const next = xs.length ? [...keep, ruleFixItem(xs)] : keep;
  return next.length ? next.join('；') : undefined;
}
