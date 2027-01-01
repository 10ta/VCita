// 产出卡：把自己写的和标准答案逐词对照（不自动判对错，只把不同的地方标出来）。
// 差别分三类：重音（只差重音符号）、阴阳性（le / la、un / une、grand / grande 这种同一个词的另一性）、其他。
import { fold, norm } from './gender/rules';

export type DiffKind = 'accent' | 'gender' | 'small' | 'word';
export type DiffOp =
  | { op: 'same'; text: string }
  | { op: 'sub'; typed: string; expected: string; kind: DiffKind }
  | { op: 'missing'; expected: string }
  | { op: 'extra'; typed: string };

/** 词和标点；省音的 d' / l' / qu' 单独成一个词 */
export function tokens(s: string): string[] {
  return s.replace(/’/g, "'").match(/\p{L}+'|\p{L}+(?:-\p{L}+)*|\d+|[^\s\p{L}\d]/gu) ?? [];
}

const GENDER_PAIRS: Array<[string, string]> = [
  ['le', 'la'], ['un', 'une'], ['du', 'de la'], ['au', 'à la'], ['ce', 'cette'], ['cet', 'cette'], ['mon', 'ma'], ['ton', 'ta'], ['son', 'sa'],
  ['il', 'elle'], ['ils', 'elles'], ['celui', 'celle'], ['ceux', 'celles'], ['lequel', 'laquelle'], ['auquel', 'à laquelle'], ['duquel', 'de laquelle'],
  ['quel', 'quelle'], ['aucun', 'aucune'], ['tout', 'toute'], ['tous', 'toutes'], ['certain', 'certaine'], ['nul', 'nulle'],
];
const pairKey = (a: string, b: string) => [norm(a), norm(b)].sort().join('|');
const GENDER_SET = new Set(GENDER_PAIRS.map(([a, b]) => pairKey(a, b)));

/** 同一个词的阳性 / 阴性形式（不靠词典的粗判：去掉阴性词尾后相同） */
const FEM_ENDINGS: Array<[string, string]> = [['e', ''], ['ne', ''], ['le', ''], ['te', ''], ['se', 'x'], ['ve', 'f'], ['euse', 'eur'], ['trice', 'teur'], ['ère', 'er'], ['ière', 'ier'], ['elle', 'eau'], ['ienne', 'ien'], ['enne', 'en'], ['onne', 'on'], ['ette', 'et'], ['es', 's'], ['es', '']];
function isGenderVariant(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  if (GENDER_SET.has(pairKey(x, y))) return true;
  for (const [f, m] of FEM_ENDINGS) {
    if (x.endsWith(f) && x.slice(0, -f.length) + m === y) return true;
    if (y.endsWith(f) && y.slice(0, -f.length) + m === x) return true;
  }
  return false;
}

/** 小词：介词、连接词、关系词、冠词、代词。核心词对了、小词错了的情况单独标出 */
const SMALL = new Set("à au aux de du des d' en dans sur sous par pour avec sans contre vers envers chez entre que qu' qui dont où quand comme lorsque puisque le la les l' un une et ou mais donc car ni si s' y me m' te t' se nous vous lui leur eux moi toi soi ce c' ça".split(' '));
export const isSmallWord = (w: string) => SMALL.has(norm(w).replace(/’/g, "'"));

function classify(typed: string, expected: string): DiffKind {
  if (fold(typed) === fold(expected)) return 'accent';
  if (isGenderVariant(typed, expected)) return 'gender';
  if (isSmallWord(typed) && isSmallWord(expected)) return 'small';
  return 'word';
}

/** 逐词对照；大小写不算差别 */
export function diffWords(typed: string, expected: string): DiffOp[] {
  const a = tokens(typed), b = tokens(expected);
  const eq = (x: string, y: string) => norm(x) === norm(y);
  // LCS
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = eq(a[i], b[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const raw: DiffOp[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && eq(a[i], b[j])) { raw.push({ op: 'same', text: b[j] }); i++; j++; }
    else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) { raw.push({ op: 'missing', expected: b[j++] }); }
    else raw.push({ op: 'extra', typed: a[i++] });
  }
  // 相邻的"多写 / 漏写"配成替换：一段连续的差异里按顺序一一配对
  const out: DiffOp[] = [];
  for (let k = 0; k < raw.length;) {
    if (raw[k].op === 'same') { out.push(raw[k++]); continue; }
    const extras: string[] = [], missing: string[] = [];
    while (k < raw.length && raw[k].op !== 'same') {
      const r = raw[k++];
      if (r.op === 'extra') extras.push(r.typed); else if (r.op === 'missing') missing.push(r.expected);
    }
    // 词和词配、标点和标点配（不把 un 配成 .）
    const isP = (t: string) => /^[^\p{L}\d]+$/u.test(t);
    for (const punct of [false, true]) {
      const ex = extras.filter((t) => isP(t) === punct), mi = missing.filter((t) => isP(t) === punct);
      const p = Math.min(ex.length, mi.length);
      for (let x = 0; x < p; x++) out.push({ op: 'sub', typed: ex[x], expected: mi[x], kind: classify(ex[x], mi[x]) });
      for (const t of ex.slice(p)) out.push({ op: 'extra', typed: t });
      for (const e of mi.slice(p)) out.push({ op: 'missing', expected: e });
    }
  }
  return out;
}

const unmark = (s: string) => s.replace(/\{\{(.*?)\}\}/g, (_, x: string) => x.split('::')[0]);
const isPunct = (t: string) => /^[^\p{L}\d]+$/u.test(t);

/** 两串词开头、结尾各有几个词一样（不重叠） */
function sharedEnds(a: { head: string[]; tail: string[] }, b: string[]): [number, number] {
  const eq = (x: string | undefined, y: string) => x !== undefined && norm(x) === norm(y);
  let p = 0;
  while (p < b.length && eq(a.head[p], b[p])) p++;
  let s = 0;
  while (s < b.length - p && eq(a.tail[a.tail.length - 1 - s], b[b.length - 1 - s])) s++;
  return [p, s];
}
/** 去掉前 p 个、后 s 个词后剩下的那段在原文里的位置；什么都不剩返回 null */
function sliceOf(plain: string, p: number, s: number): { start: number; end: number } | null {
  const text = plain.replace(/’/g, "'");
  const pos: Array<[number, number]> = [];
  let at = 0;
  for (const t of tokens(text)) { const i = text.indexOf(t, at); pos.push([i, i + t.length]); at = i + t.length; }
  const last = pos.length - s - 1;
  return p <= last ? { start: pos[p][0], end: pos[last][1] } : null;
}

/**
 * 产出卡真正要写的部分：答案句里题面高亮外已经给出的词（il m'a répondu {{d'un air supérieur}} 的 m'a répondu）不用再写，
 * 哪怕答案的高亮为了记整块把它们也包了进去（{{m'a répondu d'un ton méprisant}}）。返回它在答案句（去掉 {{}}）里的位置
 */
export function expectedRange(promptFr: string | null | undefined, answerFr: string): { start: number; end: number } | null {
  const first = promptFr?.indexOf('{{') ?? -1, last = promptFr?.lastIndexOf('}}') ?? -1;
  if (!promptFr || first < 0 || last < first) return null;
  const plain = unmark(answerFr);
  const [p, s] = sharedEnds({ head: tokens(promptFr.slice(0, first)), tail: tokens(promptFr.slice(last + 2)) }, tokens(plain));
  return sliceOf(plain, p, s);
}

/** 可以拿来对照的几种写法：要写的部分、答案的整个高亮、整句；minimal 是题面高亮里和答案重复的词也省掉（grâce aux réseaux sociaux → 只写 par le biais des） */
function references(answerFr: string, promptFr?: string | null) {
  const plain = unmark(answerFr);
  const marked = [...answerFr.matchAll(/\{\{(.*?)\}\}/g)].map((m) => m[1].split('::')[0]).join(' ');
  const core = expectedRange(promptFr, answerFr);
  let minimal: string | null = null;
  if (core && promptFr) {
    const t = tokens(unmark(promptFr));
    const r = sliceOf(plain, ...sharedEnds({ head: t, tail: t }, tokens(plain)));
    minimal = r && plain.slice(r.start, r.end);
  }
  return { plain, marked: marked || null, core: core && plain.slice(core.start, core.end), minimal };
}
/** 标点不算，逐词一样（重音也要对，大小写不管） */
const sameWords = (a: string, b: string) => {
  const w = (s: string) => tokens(s).filter((t) => !isPunct(t)).map(norm).join(' ');
  return !!w(a) && w(a) === w(b);
};

/** 和哪种写法比：差别最少的那种。只写了最短替换时，完全一样才和它比（否则看不出漏了什么） */
export function pickReference(typed: string, answerFr: string, promptFr?: string | null): { ref: string; whole: boolean } {
  const { plain, marked, core, minimal } = references(answerFr, promptFr);
  if (minimal && sameWords(typed, minimal)) return { ref: minimal, whole: false };
  const cands = [core, marked].filter((x): x is string => !!x).map((ref) => ({ ref, whole: false }));
  let best = { ref: plain, whole: true }, min = Infinity;
  for (const c of [...cands, { ref: plain, whole: true }]) {
    const n = summarize(diffWords(typed, c.ref)).total;
    if (n < min) { min = n; best = c; }
  }
  return best;
}

/** 写得完全正确：要写的部分、答案的整个高亮或整句，一字不差。只给中文意图的题（没有法语题面）要写出整句 */
export function isPerfect(typed: string, answerFr: string, promptFr?: string | null): boolean {
  const { plain, marked, core } = references(answerFr, promptFr);
  return (promptFr ? [core, marked, plain] : [plain]).some((x) => !!x && sameWords(typed, x));
}

export function summarize(ops: DiffOp[]): { total: number; accent: number; gender: number; small: number; smallPairs: string[] } {
  let total = 0, accent = 0, gender = 0, small = 0;
  const smallPairs: string[] = [];
  for (const o of ops) {
    if (o.op === 'same' || (o.op !== 'sub' && /^[^\p{L}\d]$/u.test(o.op === 'missing' ? o.expected : o.typed))) continue;
    total++;
    if (o.op === 'sub' && o.kind === 'accent') accent++;
    if (o.op === 'sub' && o.kind === 'gender') gender++;
    // 小词：写错的、漏写的、多写的介词 / 连接词 / 代词
    const pair = o.op === 'sub' ? (o.kind === 'small' ? `${o.typed} → ${o.expected}` : '') : o.op === 'missing' ? (isSmallWord(o.expected) ? `漏了 ${o.expected}` : '') : (isSmallWord(o.typed) ? `多了 ${o.typed}` : '');
    if (pair) { small++; smallPairs.push(pair); }
  }
  return { total, accent, gender, small, smallPairs };
}
