// Wiktionnaire 离线数据（见 scripts/build-fr-wikt.mjs）：近音词、同音词、同义词、词族，和词源原文。
// 两个文件都是第一次用到时才下载（带哈希的文件名，浏览器长期缓存）：
//   fr-links.txt：词库的「可能易混」「表达群」筛选、笔记表单的词族候选
//   fr-etym.txt：只有笔记表单展开「背面补充」时
// 只读：给已有的字段（易混组、表达群、词族线索、词源）提供候选，不写任何新字段。
import linksUrl from './fr-links.txt?url';
import etymUrl from './fr-etym.txt?url';
import { headWord } from '../headword';
import { lazy, parseChunked, parseSync, type LineParser } from '../chunked';

export interface WiktLinks { paronyms: string[]; homophones: string[]; synonyms: string[]; family: string[] }
export type WiktIndex = Map<string, WiktLinks>;
export type WiktEtym = Map<string, string>;

const list = (s: string | undefined) => (s ? s.split(',').filter(Boolean) : []);

function linksParser(): LineParser<WiktIndex> {
  const m: WiktIndex = new Map();
  return {
    line(line) {
      const [w, p, h, s, f] = line.split('\t');
      if (w) m.set(w, { paronyms: list(p), homophones: list(h), synonyms: list(s), family: list(f) });
    },
    done: () => m,
  };
}
function etymParser(): LineParser<WiktEtym> {
  const m: WiktEtym = new Map();
  return {
    line(line) { const i = line.indexOf('\t'); if (i > 0) m.set(line.slice(0, i), line.slice(i + 1)); },
    done: () => m,
  };
}
export const parseLinks = (text: string) => parseSync(text, linksParser());
export const parseEtym = (text: string) => parseSync(text, etymParser());

/** 一个词条的近音 / 同音 / 同义 / 词族；多词表达取第一个实词。索引没加载或查不到返回 null */
export const linksOf = (idx: WiktIndex | null | undefined, lemma: string): WiktLinks | null => idx?.get(headWord(lemma)) ?? null;
/** 一个词条的词源原文（法语）；多词表达取第一个实词 */
export const etymOf = (etym: WiktEtym | null | undefined, lemma: string): string | null => etym?.get(headWord(lemma)) ?? null;

const links = lazy(linksUrl, (t) => parseChunked(t, linksParser()), 'Wiktionnaire 索引');
const etym = lazy(etymUrl, (t) => parseChunked(t, etymParser()), 'Wiktionnaire 词源');
export const useWiktLinks = links.use;
export const useWiktEtym = etym.use;
