// 自动快照：整库（和导出备份同样的内容）gzip 后存在本机 IndexedDB，不同步、不占仓库。
//  - 每天第一次打开（以及开着的时候每小时检查一次）拍一份「每日」快照
//  - 导入备份、合并笔记、批量删除 / 重置、清空、恢复之前各拍一份「操作前」快照
// 保留：最近 7 天每天一份 + 再往前 4 周每周一份 + 最近 5 份操作前快照。
// 恢复 = 回到那个时间点：和快照不同的记录改回快照里的样子，快照之后新建的记录打墓碑；
// 这些改动都带上"现在"的修改时间，所以同步时会胜出，别的设备也会跟着回退。
import { db, type SnapshotRow } from './db';
import { exportBundle } from '../io/bundle';
import { canGzip } from '../io/pack';
import { parseBundle, type BundleFile } from '../schema';
import { bumpIso, toIso } from '../lib/time';
import { newId } from '../lib/id';
import { getSettings, putSettingsRaw } from './actions';

const KEEP_DAILY = 7;
const KEEP_WEEKLY = 4;
const KEEP_BEFORE = 5;
const DAY = 86_400_000;

async function pack(text: string): Promise<{ data: Uint8Array | string; gz: boolean; size: number }> {
  if (!canGzip()) return { data: text, gz: false, size: text.length };
  const buf = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  return { data: buf, gz: true, size: buf.byteLength };
}
async function unpack(row: SnapshotRow): Promise<string> {
  if (!row.gz) return row.data as string;
  return new Response(new Blob([row.data as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

const localDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const weekKey = (ms: number) => Math.floor((ms - 4 * DAY) / (7 * DAY)); // 1970-01-05 是周一

/** 拍一份快照。库里还没有笔记时不拍（没东西可丢） */
export async function takeSnapshot(kind: SnapshotRow['kind'], label = '', now = Date.now()): Promise<SnapshotRow | null> {
  const b = await exportBundle();
  const notes = b.notes.filter((n) => !n.deleted).length;
  if (!notes) return null;
  const row: SnapshotRow = { id: newId(), at: now, kind, label, notes, logs: b.logs.filter((l) => !l.deleted).length, ...(await pack(JSON.stringify(b))) };
  await db.snapshots.put(row);
  await prune();
  return row;
}

/** 今天还没有每日快照就拍一份 */
export async function dailySnapshot(now = Date.now()): Promise<boolean> {
  const last = await db.snapshots.where('kind').equals('daily').reverse().sortBy('at');
  if (last[0] && localDay(last[0].at) === localDay(now)) return false;
  return !!(await takeSnapshot('daily', '', now));
}

/** 先拍一份「操作前」快照再执行。快照失败（存储满了等）不拦操作，只在控制台提示 */
export async function withSnapshot<T>(label: string, fn: () => Promise<T>): Promise<T> {
  try { await takeSnapshot('before', label); } catch (e) { console.warn('VCita：操作前快照失败', e); }
  return fn();
}

/** 按保留规则删掉多余的快照 */
export async function prune() {
  const all = await db.snapshots.orderBy('at').reverse().toArray();
  const keep = new Set<string>();
  const before = all.filter((s) => s.kind === 'before');
  before.slice(0, KEEP_BEFORE).forEach((s) => keep.add(s.id));
  // 每日快照：最近 7 个不同的日子各留最新的一份；再往前每周留最新的一份，最多 4 周
  const daily = all.filter((s) => s.kind === 'daily');
  const days = new Set<string>();
  const weeks = new Set<number>();
  let weekly = 0;
  for (const s of daily) {
    const d = localDay(s.at);
    const w = weekKey(s.at);
    if (days.size < KEEP_DAILY) {
      if (!days.has(d)) { days.add(d); weeks.add(w); keep.add(s.id); }
    } else if (!days.has(d) && !weeks.has(w) && weekly < KEEP_WEEKLY) {
      weeks.add(w); weekly++; keep.add(s.id);
    }
  }
  const drop = all.filter((s) => !keep.has(s.id)).map((s) => s.id);
  if (drop.length) await db.snapshots.bulkDelete(drop);
}

/** 快照列表（新的在前，不含数据本体） */
export async function listSnapshots(): Promise<Array<Omit<SnapshotRow, 'data'>>> {
  const all = await db.snapshots.orderBy('at').reverse().toArray();
  return all.map(({ data: _d, ...rest }) => rest);
}

export async function readSnapshot(id: string): Promise<BundleFile> {
  const row = await db.snapshots.get(id);
  if (!row) throw new Error('快照不存在');
  return parseBundle(JSON.parse(await unpack(row)));
}

type Row = { id: string; updatedAt: string; deleted?: boolean };
const TABLES = ['decks', 'notes', 'cards', 'logs', 'clips', 'texts', 'encounters', 'known'] as const;
/** 比较两条记录（不看修改时间） */
function sameRow(a: Row, b: Row): boolean {
  const strip = (r: Row) => { const { updatedAt: _u, ...rest } = r; return stable(rest); };
  return strip(a) === strip(b);
}
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

export interface RestoreResult { changed: number; removed: number }

/** 回到某份快照的状态（先给现在拍一份操作前快照，恢复错了还能再回来） */
export async function restoreSnapshot(id: string, now = Date.now()): Promise<RestoreResult> {
  const snap = await readSnapshot(id);
  await takeSnapshot('before', '恢复快照之前');
  return db.transaction('rw', [db.decks, db.notes, db.cards, db.logs, db.clips, db.texts, db.encounters, db.known, db.meta], async () => {
    let changed = 0, removed = 0;
    for (const t of TABLES) {
      const table = db[t] as unknown as { toArray(): Promise<Row[]>; bulkPut(rows: Row[]): Promise<unknown> };
      const cur = new Map((await table.toArray()).map((r) => [r.id, r]));
      const want = new Map((snap[t] as unknown as Row[]).map((r) => [r.id, r]));
      const puts: Row[] = [];
      for (const [rid, r] of want) {
        const c = cur.get(rid);
        if (c && sameRow(c, r)) continue;
        puts.push({ ...r, updatedAt: bumpIso(c?.updatedAt, now) });
        changed++;
      }
      for (const [rid, c] of cur) {
        if (want.has(rid) || c.deleted) continue;
        puts.push({ ...c, deleted: true, updatedAt: bumpIso(c.updatedAt, now) });
        removed++;
      }
      if (puts.length) await table.bulkPut(puts);
    }
    const s = await getSettings();
    await putSettingsRaw({ ...snap.settings, updatedAt: bumpIso(s.updatedAt, now) });
    return { changed, removed };
  });
}

export const snapshotStamp = (ms: number) => toIso(ms).slice(0, 16).replace('T', ' ');
