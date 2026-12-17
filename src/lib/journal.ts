// 晚间日记：用今天复习过的表达写几句自己的事。这里是纯函数：选目标表达、判断哪些表达在文字里用上了
import { choiceLabel } from '../schema/validate';

const strip = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** 不算「用上了」依据的词：虚词、助动词、占位符（qqch / inf. / adj.…） */
const SKIP = new Set(strip(
  'a à au aux de des du d le la les l un une en et ou y ne n pas se s me m te t sa son ses ma mon mes ta ton tes leur leurs '
  + 'que qu qui ce c ça cela il ils elle elles on je j nous vous tu lui eux pour par sur dans avec sans plus très '
  + 'être etre avoir est sont ai as a ont faire fait qqch qqn qch inf adj nom subj ind etc quelque chose',
).split(/\s+/));

const wordsOf = (x: string) => strip(x).split(/[^a-z]+/).filter(Boolean);
/** 词干：去掉词尾变化（soutenir / soutiens / soutenu 都落到 sout…） */
const stem = (w: string) => w.slice(0, Math.min(w.length, Math.max(4, w.length - 3)));

/** 词条里决定「用上了没有」的实词（括号里的说明、斜杠后的其他写法不算） */
export function lemmaKeys(lemma: string): string[] {
  const first = choiceLabel(lemma).split(/\s\/\s|\s=\s|\s≠\s|\svs\.?\s/)[0];
  return [...new Set(wordsOf(first).filter((w) => w.length >= 3 && !SKIP.has(w)))];
}

/** 文字里用上了这个词条：词条的每个实词都在文字里出现（按词干比，动词变位、阴阳性、单复数都算） */
export function usesLemma(text: string, lemma: string): boolean {
  const keys = lemmaKeys(lemma);
  if (!keys.length) return false;
  const stems = new Set(wordsOf(text).map(stem));
  const prefixes = wordsOf(text);
  return keys.every((k) => stems.has(stem(k)) || prefixes.some((w) => w.length >= 4 && w.startsWith(stem(k))));
}

export interface JournalLog { noteId: string; rating: number; implicit?: boolean }
/** 今天的目标表达：今天复习过的笔记，答得最吃力的在前（忘了 → 困难 → …），同一条只算一次 */
export function journalTargets(logs: JournalLog[], max = 15): string[] {
  const worst = new Map<string, number>();
  for (const l of logs) {
    if (l.implicit) continue;
    worst.set(l.noteId, Math.min(worst.get(l.noteId) ?? 9, l.rating));
  }
  return [...worst.entries()].sort((a, b) => a[1] - b[1]).slice(0, max).map(([id]) => id);
}

/** 复制给 Claude 批改的文字：日记 + 想用的表达（批改时对照用） */
export function journalExport(day: string, text: string, lemmas: string[], used: string[]): string {
  return [
    `Journal du ${day}`,
    '',
    text.trim(),
    '',
    `Expressions visées : ${lemmas.join(' ; ')}`,
    `Utilisées : ${used.length ? used.join(' ; ') : '—'}`,
  ].join('\n');
}
