// 新格式单文件备份（schemaVersion 2）。导入按 LWW 逐条合并。
import { db } from '../db/db';
import { getSettings, putSettingsRaw } from '../db/actions';
import { CURRENT_SCHEMA_VERSION, parseBundle, type BundleFile } from '../schema';
import { fromIso, toIso } from '../lib/time';
import { mergeLww, type MergeCount } from './merge';
import { reconcileCards } from '../db/safety';
import { gateNotes, type GateResult } from '../quality/gate';

export async function exportBundle(): Promise<BundleFile> {
  const [decks, notes, cards, logs, settings, clips, texts, encounters, known] = await Promise.all([
    db.decks.toArray(), db.notes.toArray(), db.cards.toArray(), db.logs.toArray(), getSettings(), db.clips.toArray(),
    db.texts.toArray(), db.encounters.toArray(), db.known.toArray(),
  ]);
  // 墓碑也导出，合并时才能正确传播删除
  return { schemaVersion: CURRENT_SCHEMA_VERSION as 2, kind: 'bundle', app: 'VCita', exportedAt: toIso(Date.now()), decks, settings, notes, cards, logs, clips, texts, encounters, known };
}

type ImportResult = Record<'decks' | 'notes' | 'cards' | 'logs' | 'clips' | 'texts' | 'encounters' | 'known', MergeCount> & { gate?: GateResult };

/**
 * 导入备份 / 卡包。gate = true（界面上的导入）时，导入写进来的笔记再过一遍质量规则表，有问题的标 ⚑ 待修（见 quality/gate.ts）。
 * 恢复快照、测试、全量体检不走关卡
 */
export async function importBundle(raw: unknown, opts: { gate?: boolean } = {}): Promise<ImportResult> {
  const b = parseBundle(raw);
  // 哪些笔记会被这次导入写进来（新增，或比本地新）：只有它们过关卡
  const cur = await db.notes.bulkGet(b.notes.map((n) => n.id));
  const written = b.notes.filter((n, i) => !n.deleted && (!cur[i] || fromIso(n.updatedAt) > fromIso(cur[i]!.updatedAt))).map((n) => n.id);
  const r: ImportResult = await db.transaction('rw', [db.decks, db.notes, db.cards, db.logs, db.clips, db.texts, db.encounters, db.known, db.meta], async () => {
    const r = {
      decks: await mergeLww(db.decks, b.decks),
      notes: await mergeLww(db.notes, b.notes),
      cards: await mergeLww(db.cards, b.cards),
      logs: await mergeLww(db.logs, b.logs),
      clips: await mergeLww(db.clips, b.clips),
      texts: await mergeLww(db.texts, b.texts),
      encounters: await mergeLww(db.encounters, b.encounters),
      known: await mergeLww(db.known, b.known),
    };
    // 备份里的复习记录比本地卡片状态新（另一台设备的备份）：按记录补回卡片状态
    const touched = [...b.cards.map((c) => c.id), ...b.logs.map((l) => l.cardId)];
    if (touched.length) await reconcileCards(touched);
    const cur = await getSettings();
    if (fromIso(b.settings.updatedAt) > fromIso(cur.updatedAt)) await putSettingsRaw(b.settings);
    return r;
  });
  if (opts.gate && written.length) r.gate = await gateNotes(written, { strict: true });
  return r;
}

const IMPORT_LABELS = { notes: '笔记', cards: '卡片', logs: '复习记录', decks: '牌组', clips: '摘句', texts: '短文', encounters: '遇见', known: '认识' } as const;
/** 导入结果的提示：列出每个有变化的表。只改卡片的包（如批量暂停）也看得到「卡片更新 N」；全都没变时说明原因 */
export function describeImport(r: Record<keyof typeof IMPORT_LABELS, MergeCount> & { gate?: GateResult }): string {
  const parts = (Object.keys(IMPORT_LABELS) as Array<keyof typeof IMPORT_LABELS>)
    .filter((k) => r[k] && (r[k].added || r[k].updated))
    .map((k) => `${IMPORT_LABELS[k]}新增 ${r[k].added}、更新 ${r[k].updated}`);
  const gate = r.gate?.flagged ? `。${r.gate.flagged} 条没过质量规则，已标 ⚑ 待修（不进复习，词库 → 待修）` : '';
  return parts.length ? `导入完成：${parts.join(' · ')}${gate}` : '导入完成：没有变化（本地的记录一样新或更新）';
}
