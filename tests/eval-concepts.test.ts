// 概念候选的准确率：拿你自己词库里已经挂了概念的笔记，逐条假装没挂，看候选里有没有它的概念。平时跳过。
//   env VCITA_EXPORT=<导出的 .json 或 .json.gz> npx vitest run tests/eval-concepts.test.ts --reporter=verbose
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseBundle } from '../src/schema';
import { isConcept } from '../src/lib/concepts';
import { parseLinks } from '../src/lib/wikt';
import { parseRl } from '../src/lib/alts';
import { suggestConcepts } from '../src/lib/conceptSuggest';
import { loadJson } from './qualityReport';

it.skipIf(!process.env.VCITA_EXPORT)('概念候选准确率', () => {
  const b = parseBundle(loadJson(process.env.VCITA_EXPORT!));
  const notes = b.notes.filter((n) => !n.deleted);
  const wikt = parseLinks(readFileSync('src/lib/wikt/fr-links.txt', 'utf8'));
  const rl = parseRl(readFileSync('src/lib/alts/rl-alts.txt', 'utf8'));
  let n = 0, top1 = 0, top3 = 0, none = 0;
  for (const x of notes) {
    const truth = (x.topics ?? []).filter(isConcept);
    if (!truth.length) continue;
    n++;
    const got = suggestConcepts({ id: x.id, lemma: x.lemma, meaningZh: x.meaningZh, cluster: x.cluster }, notes, { wikt, rl }).map((h) => h.concept);
    if (!got.length) none++;
    if (got[0] && truth.includes(got[0])) top1++;
    if (got.some((c) => truth.includes(c))) top3++;
  }
  console.log(`挂了概念的笔记 ${n} 条：第一个候选就对 ${Math.round((top1 / n) * 100)}%，前三个里有对的 ${Math.round((top3 / n) * 100)}%，没有候选 ${Math.round((none / n) * 100)}%`);
  expect(n).toBeGreaterThan(0);
}, 120_000);
