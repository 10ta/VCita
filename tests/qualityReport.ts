// 全量体检、卡包检查共用：在 Node 里加载规则表要的词典（直接读仓库里的数据文件），按规则汇总问题
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { db } from '../src/db/db';
import { importBundle } from '../src/io/bundle';
import { applyRemoteFile } from '../src/sync/files';
import { reconcileCards } from '../src/db/safety';
import type { Card, Note } from '../src/schema';
import { isConcept } from '../src/lib/concepts';
import { parseLevels } from '../src/lib/alts';
import { lemmaCandidates, parseDict, parseVerbs } from '../src/lib/gender/dict';
import { buildPromptIndex, checkNote, RULES, type Issue, type QualityCtx, type RuleId } from '../src/quality/rules';

export const loadJson = (p: string) => JSON.parse((p.endsWith('.gz') ? gunzipSync(readFileSync(p)) : readFileSync(p)).toString('utf8'));

/** 把词库读进（测试用的）本地库：p 是导出文件（.json / .json.gz），或者同步数据仓库里的数据目录
 *  （如 MesDonnees/VCita：profile.json.gz、notes/、cards/、logs/…）。目录按同步拉取的同一条路径读（applyRemoteFile，含旧格式迁移），
 *  不用先在 App 里导出 */
export async function importExport(p: string): Promise<void> {
  if (!statSync(p).isDirectory()) { await importBundle(loadJson(p)); return; }
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const files = walk(p).filter((f) => /\.json(\.gz)?$/.test(f));
  const touched: string[] = [];
  for (const f of files) {
    const rel = relative(p, f).replace(/\\/g, '/').replace(/\.gz$/, '');
    const text = (f.endsWith('.gz') ? gunzipSync(readFileSync(f)) : readFileSync(f)).toString('utf8');
    touched.push(...await applyRemoteFile(rel, text));
  }
  if (touched.length) await reconcileCards(touched);
}

let dicts: Pick<QualityCtx, 'level' | 'lemmas'> | null = null;
export function nodeDicts(): Pick<QualityCtx, 'level' | 'lemmas'> {
  if (dicts) return dicts;
  const levels = parseLevels(readFileSync('src/lib/alts/flelex.txt', 'utf8'));
  const dict = parseDict(readFileSync('src/lib/gender/fr-dict.txt', 'utf8'));
  const verbs = parseVerbs(readFileSync('src/lib/gender/fr-verbs.txt', 'utf8'));
  dicts = { level: (w) => levels.get(w), lemmas: (w) => lemmaCandidates(dict, verbs, w) };
  return dicts;
}

/** 查一批笔记（默认库里全部），按规则汇总。only：只看这些笔记 */
export async function report(only?: Set<string>): Promise<{ checked: number; byRule: Map<RuleId, string[]>; issues: Map<string, Issue[]> }> {
  const notes = (await db.notes.toArray()).filter((n) => !n.deleted);
  const cards = (await db.cards.toArray()).filter((c) => !c.deleted);
  const typesOf = new Map<string, Card['type'][]>();
  for (const c of cards) (typesOf.get(c.noteId) ?? typesOf.set(c.noteId, []).get(c.noteId)!).push(c.type);
  const idx = new Map<string, ReturnType<typeof buildPromptIndex>>();
  const indexFor = (deckId: string) => idx.get(deckId) ?? idx.set(deckId, buildPromptIndex(notes.filter((n) => n.deckId === deckId))).get(deckId)!;
  const byRule = new Map<RuleId, string[]>();
  const issues = new Map<string, Issue[]>();
  let checked = 0;
  for (const n of notes as Note[]) {
    if (only && !only.has(n.id)) continue;
    checked++;
    const mates = n.contrastGroup ? notes.filter((x) => x.contrastGroup === n.contrastGroup && x.id !== n.id) : undefined;
    const xs = checkNote(n, { ...nodeDicts(), mates, isConcept, promptIndex: indexFor(n.deckId), cardTypes: typesOf.get(n.id) ?? n.cardTypes });
    issues.set(n.id, xs);
    for (const x of xs) (byRule.get(x.rule) ?? byRule.set(x.rule, []).get(x.rule)!).push(`${n.lemma}：${x.msg}`);
  }
  return { checked, byRule, issues };
}

export function printReport(r: Awaited<ReturnType<typeof report>>, levels: Array<'block' | 'warn' | 'hint'>) {
  console.log(`查了 ${r.checked} 条笔记`);
  for (const [rule, meta] of Object.entries(RULES) as Array<[RuleId, (typeof RULES)[RuleId]]>) {
    if (!levels.includes(meta.level)) continue;
    const xs = r.byRule.get(rule) ?? [];
    console.log(`[${meta.level}] ${rule} ${meta.label}：${xs.length}${xs.length ? `\n  ${xs.join('\n  ')}` : ''}`);
  }
}
