// 加卡时的概念候选（静态，不调接口）：从库里已经挂了概念的笔记推过来。
//  ① 同义（Wiktionnaire 同义词、RL-fr 的替代说法、同一表达群）：那条笔记的概念 +3
//  ② 同词族：+1
//  ③ 中文意思里出现了概念名里的词（「愤怒」「批评」…）：+2
//  ④ 和库里笔记的中文意思有共同的双字词：那条笔记的概念 +1
// 取得分最高的 3 个。只给候选，点一下才加。
import type { Note } from '../schema';
import { CONCEPT_LIST, isConcept } from './concepts';
import { head } from './headword';
import type { WiktIndex } from './wikt';
import type { RlIndex } from './alts';

type N = Pick<Note, 'id' | 'lemma' | 'meaningZh' | 'topics' | 'cluster' | 'deleted'>;

/** 概念名拆成双字词：「惊讶震惊」→ 惊讶、震惊；「在…之时」这种只取汉字 */
const conceptWords = new Map(CONCEPT_LIST.map((c) => {
  const han = c.replace(/[^一-鿿]/g, '');
  const ws = new Set<string>();
  for (let i = 0; i + 2 <= han.length; i += 2) ws.add(han.slice(i, i + 2));
  return [c, [...ws]] as const;
}));
/** 中文意思里的双字词（相邻两个汉字） */
const bigrams = (zh: string) => {
  const out = new Set<string>();
  for (const seg of zh.split(/[^一-鿿]+/)) for (let i = 0; i + 2 <= seg.length; i++) out.add(seg.slice(i, i + 2));
  return out;
};
/** 太常见、不说明意思的双字词 */
const STOP = new Set(['一个', '某人', '某事', '东西', '事情', '自己', '进行', '可以', '没有', '不是', '这个', '那个', '什么', '使得', '对于', '关于', '通过', '一种', '一下']);

export interface ConceptHint { concept: string; score: number; why: string }

export function suggestConcepts(
  draft: Pick<Note, 'lemma' | 'meaningZh' | 'cluster'> & { id?: string },
  notes: readonly N[],
  data: { wikt?: WiktIndex | null; rl?: RlIndex | null } = {},
  limit = 3,
): ConceptHint[] {
  const h = head(draft.lemma);
  if (!h && !draft.meaningZh.trim()) return [];
  const score = new Map<string, { s: number; why: Set<string> }>();
  const add = (c: string, s: number, why: string) => {
    if (!isConcept(c)) return;
    const e = score.get(c) ?? { s: 0, why: new Set<string>() };
    e.s += s; e.why.add(why);
    score.set(c, e);
  };
  const tagged = notes.filter((n) => !n.deleted && n.id !== draft.id && n.topics?.some(isConcept));
  // ① ② 词汇关系
  const links = h && data.wikt ? data.wikt.get(h) : undefined;
  const syn = new Set((links?.synonyms ?? []).map((w) => head(w)));
  const fam = new Set((links?.family ?? []).map((w) => head(w)));
  for (const sense of (h && data.rl?.get(h)) || []) for (const k of ['平替', '近义', '上位', '下位'] as const) for (const w of sense.alts[k]) syn.add(head(w));
  for (const n of tagged) {
    const nh = head(n.lemma);
    const sameCluster = !!draft.cluster?.trim() && n.cluster?.trim() === draft.cluster.trim();
    const viaSyn = sameCluster || (nh && syn.has(nh)) || (h && data.wikt?.get(nh)?.synonyms.some((w) => head(w) === h));
    if (viaSyn) for (const c of n.topics!) add(c, 3, `近义：${n.lemma}`);
    else if (nh && nh !== h && fam.has(nh)) for (const c of n.topics!) add(c, 1, `同词族：${n.lemma}`);
  }
  // ③ 中文意思里直接出现了概念名里的词
  const mine = bigrams(draft.meaningZh);
  for (const [c, ws] of conceptWords) {
    const hit = ws.filter((w) => mine.has(w) && !STOP.has(w));
    if (hit.length) add(c, 2, `意思里有「${hit.join('、')}」`);
  }
  // ④ 和库里笔记的中文意思有共同的双字词
  if (mine.size) {
    for (const n of tagged) {
      const common = [...bigrams(n.meaningZh)].filter((w) => mine.has(w) && !STOP.has(w));
      if (common.length) for (const c of n.topics!) add(c, 1, `意思相近：${n.lemma}`);
    }
  }
  return [...score].map(([concept, e]) => ({ concept, score: e.s, why: [...e.why].slice(0, 2).join('；') }))
    .sort((a, b) => b.score - a.score || a.concept.localeCompare(b.concept, 'zh'))
    .slice(0, limit);
}
