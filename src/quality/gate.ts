// 导入关卡：导入卡包、批量导入、句框导入写进来的笔记逐条过规则表。
// 不拒收：有问题的照样导入，但在 ⚑ 待修里写上「规则：…」，待修的笔记不进复习；改好（编辑保存或再导入修正包）后自动去掉。
//  - block 级问题：标待修（成熟卡除外）
//  - warn 级问题：只对还没复习过的新笔记标待修（strict = true 时；批量导入的行格式带不了词源等，不查 warn）
import { db } from '../db/db';
import { whereIn } from '../db/query';
import type { Card, Note } from '../schema';
import { bumpIso } from '../lib/time';
import { isConcept } from '../lib/concepts';
import { loadLevels } from '../lib/alts';
import { lemmaCandidates, loadDict, loadVerbs } from '../lib/gender/dict';
import { buildPromptIndex, checkNote, quarantinable, withRuleFix, type QualityCtx } from './rules';

const MATURE_DAYS = 21;
const isMature = (cards: Card[]) => cards.length > 0 && cards.every((c) => c.state === 'review' && c.interval >= MATURE_DAYS);

/** 规则表需要的词典（CEFR 级别、词形还原）；下载失败就不查题面难度 */
export async function loadQualityCtx(): Promise<Pick<QualityCtx, 'level' | 'lemmas'>> {
  try {
    const [levels, dict, verbs] = await Promise.all([loadLevels(), loadDict().catch(() => null), loadVerbs().catch(() => null)]);
    return {
      level: (w) => levels.get(w),
      lemmas: dict ? (w) => lemmaCandidates(dict, verbs, w) : undefined,
    };
  } catch {
    return {};
  }
}

export interface GateResult { checked: number; flagged: number; cleared: number }

export async function gateNotes(noteIds: string[], opts: { strict: boolean }): Promise<GateResult> {
  const ids = [...new Set(noteIds)];
  const res: GateResult = { checked: 0, flagged: 0, cleared: 0 };
  if (!ids.length) return res;
  const dicts = opts.strict ? await loadQualityCtx() : {};
  const all = (await db.notes.toArray()).filter((n) => !n.deleted);
  const byId = new Map(all.map((n) => [n.id, n]));
  const cards = await whereIn(db.cards, 'noteId', ids);
  const cardsOf = new Map<string, Card[]>();
  for (const c of cards) if (!c.deleted) (cardsOf.get(c.noteId) ?? cardsOf.set(c.noteId, []).get(c.noteId)!).push(c);
  const promptIdx = new Map<string, ReturnType<typeof buildPromptIndex>>();
  const indexFor = (deckId: string) => promptIdx.get(deckId) ?? promptIdx.set(deckId, buildPromptIndex(all.filter((n) => n.deckId === deckId))).get(deckId)!;
  const puts: Note[] = [];
  for (const id of ids) {
    const n = byId.get(id);
    if (!n) continue;
    const cs = cardsOf.get(id) ?? [];
    if (isMature(cs)) continue;
    res.checked++;
    const isNew = cs.every((c) => c.reps === 0);
    const mates = n.contrastGroup ? all.filter((x) => x.contrastGroup === n.contrastGroup && x.id !== n.id) : undefined;
    const issues = quarantinable(checkNote(n, { ...(opts.strict ? dicts : {}), mates, isConcept, promptIndex: opts.strict ? indexFor(n.deckId) : undefined }), isNew && opts.strict);
    const fixme = withRuleFix(n.fixme, issues);
    if ((fixme ?? '') === (n.fixme ?? '')) continue;
    if (issues.length) res.flagged++; else res.cleared++;
    puts.push({ ...n, fixme: fixme ?? null, updatedAt: bumpIso(n.updatedAt) });
  }
  if (puts.length) await db.notes.bulkPut(puts);
  return res;
}
