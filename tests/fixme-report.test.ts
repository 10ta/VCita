// ⚑ 待修清单（给 vcita-cards skill 修待修用）：一次读完词库，把每条待修笔记和修它要看的上下文都列出来，
// 不用再一条条去库里翻。
//   env VCITA_EXPORT=<导出的 .json / .json.gz，或同步数据仓库的数据目录，如 MesDonnees/VCita> [VCITA_OUT=<清单 .json>] npm run fixme
// 每条待修：意见、意见针对哪种卡（「…（产出）」）、笔记全文（去掉默认值和旧版 legacy）、每张卡的状态，
// 以及关联：意见里提到的词（「和 lésé 合并」「加 démonter」）、同词根、同表达群、同易混组、同概念的其他笔记。
// 改好后：VCITA_PACK=<修正包> VCITA_EXPORT=<同上> npm run check-pack
import 'fake-indexeddb/auto';
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { db } from '../src/db/db';
import { clearAllLocalData } from '../src/db/actions';
import type { Card, Note } from '../src/schema';
import { importExport } from './qualityReport';

const { VCITA_EXPORT, VCITA_OUT } = process.env;

/** 卡型的中文名（待修意见末尾括号里写的） → 卡型 */
const TYPE_ZH: Record<string, string> = { 认读: 'recognition', 听认: 'recognition（听力）', 产出: 'production', 挖空: 'cloze', 辨析: 'contrast', 句框: 'frame', 套用: 'apply', 改写: 'paraphrase' };
/** 词条里不算实词的 */
const STOP = new Set(['qqch', 'qqn', 'une', 'les', 'des', 'avec', 'dans', 'pour', 'sur', 'entre', 'avoir', 'être', 'faire', 'mettre', 'que', 'qui', 'nom', 'adj', 'prép', 'subj', 'inf', 'ind', 'plus', 'pas']);
const words = (s: string) => (s.toLowerCase().match(/[a-zàâäçéèêëîïôöùûüœæ]+/g) ?? []).filter((w) => w.length >= 4 && !STOP.has(w));
/** 粗略的词根：前 5 个字母（lésion / lésé、démonter / se démonter） */
const stem = (w: string) => w.slice(0, Math.min(5, w.length));

/** 去掉默认值（null、false、空串、空列表）和旧版迁移留下的 legacy */
function compact(n: Note): Record<string, unknown> {
  return Object.fromEntries(Object.entries(n).filter(([k, v]) => k !== 'legacy' && v != null && v !== false && v !== '' && !(Array.isArray(v) && !v.length)));
}

it.skipIf(!VCITA_EXPORT)('待修清单', async () => {
  await clearAllLocalData();
  await importExport(VCITA_EXPORT!);
  const notes = (await db.notes.toArray()).filter((n) => !n.deleted);
  const cards = (await db.cards.toArray()).filter((c) => !c.deleted);
  const cardsOf = new Map<string, Card[]>();
  for (const c of cards) (cardsOf.get(c.noteId) ?? cardsOf.set(c.noteId, []).get(c.noteId)!).push(c);
  const line = (n: Note) => `${n.id} | ${n.lemma} | ${n.meaningZh ?? ''}`;
  // 词根 → 笔记，查「意见里提到的词」和「同词根」用
  const byStem = new Map<string, Note[]>();
  for (const n of notes) for (const s of new Set(words(n.lemma).map(stem))) (byStem.get(s) ?? byStem.set(s, []).get(s)!).push(n);
  const others = (n: Note, xs: Iterable<Note>) => [...new Map([...xs].filter((x) => x.id !== n.id).map((x) => [x.id, x])).values()];

  const flagged = notes.filter((n) => n.fixme?.trim());
  const items = flagged.map((n) => {
    const fixme = n.fixme!.trim();
    const about = [...fixme.matchAll(/[（(]([^）)]+)[）)]/g)].map((m) => TYPE_ZH[m[1].trim()]).filter(Boolean);
    const own = new Set(words(n.lemma).map(stem));
    const mentioned = others(n, words(fixme).map(stem).filter((s) => !own.has(s)).flatMap((s) => byStem.get(s) ?? []));
    const sameRoot = others(n, [...own].flatMap((s) => byStem.get(s) ?? []));
    const topics = Object.fromEntries((n.topics ?? []).map((t) => [t, others(n, notes.filter((x) => x.topics?.includes(t))).slice(0, 10).map(line)]));
    return {
      id: n.id,
      lemma: n.lemma,
      fixme,
      about: [...new Set(about)],
      cards: (cardsOf.get(n.id) ?? []).map((c) => `${c.type}: ${c.state}${c.suspended ? '（暂停）' : ''} · 间隔 ${c.interval} 天 · 复习 ${c.reps} 次 · 遗忘 ${c.lapses} 次`),
      note: compact(n),
      related: {
        mentioned: mentioned.map(line),
        sameRoot: sameRoot.map(line),
        cluster: n.cluster ? others(n, notes.filter((x) => x.cluster === n.cluster)).map(line) : [],
        contrast: n.contrastGroup ? others(n, notes.filter((x) => x.contrastGroup === n.contrastGroup)).map(line) : [],
        topics,
      },
    };
  });
  const report = {
    flagged: items.length,
    // 已有的表达群名：能归进去就照抄原名
    clusters: [...new Set(notes.map((n) => n.cluster).filter(Boolean))].sort(),
    items,
  };
  if (VCITA_OUT) writeFileSync(VCITA_OUT, JSON.stringify(report, null, 1));
  console.log(`⚑ 待修 ${items.length} 条${VCITA_OUT ? `，清单写到 ${VCITA_OUT}` : ''}`);
  for (const it of items) {
    console.log(`\n— ${it.lemma}（${it.id}）\n  意见：${it.fixme}${it.about.length ? `\n  针对：${it.about.join('、')}` : ''}\n  卡：${it.cards.join('；') || '无'}`);
    const r = it.related;
    if (r.mentioned.length) console.log(`  意见里提到：${r.mentioned.join('；')}`);
    if (r.sameRoot.length) console.log(`  同词根：${r.sameRoot.join('；')}`);
    if (r.cluster.length) console.log(`  同表达群（${it.note.cluster}）：${r.cluster.join('；')}`);
    if (r.contrast.length) console.log(`  同易混组：${r.contrast.join('；')}`);
  }
  expect(items.length).toBe(flagged.length);
}, 300_000);
