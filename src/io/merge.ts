// "较新者胜出"（LWW）合并，与 TimeEncre 相同。同步和备份导入共用。
import { fromIso } from '../lib/time';
import { clampFuture } from '../db/safety';

export interface MergeCount { added: number; updated: number; kept: number }
export interface BulkTable<Row> {
  bulkGet(ids: string[]): Promise<(Row | undefined)[]>;
  bulkPut(items: Row[]): Promise<unknown>;
}

export async function mergeLww<T extends { id: string; updatedAt: string }>(table: BulkTable<T>, items: T[]): Promise<MergeCount> {
  const count: MergeCount = { added: 0, updated: 0, kept: 0 };
  const existing = await table.bulkGet(items.map((x) => x.id));
  const puts: T[] = [];
  const now = Date.now();
  items.forEach((raw, i) => {
    // 别的设备时钟快了：修改时间截到现在，免得它以后永远"最新"
    const item = clampFuture(raw, now);
    const cur = existing[i];
    if (!cur) { count.added++; puts.push(item); }
    else if (fromIso(item.updatedAt) > fromIso(cur.updatedAt)) { count.updated++; puts.push(item); }
    else count.kept++;
  });
  await table.bulkPut(puts);
  return count;
}
