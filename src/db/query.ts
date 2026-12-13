// 按索引取一批键对应的记录。
// Dexie 的 anyOf 对每个键跳一次游标：键少时最快，键多时（导入、同步后核对几千张卡的复习记录）跳游标的开销
// 比整表读一遍还大——fake-indexeddb 里是平方级（14,000 条记录 + 4,000 个键要 10 秒），手机上也明显慢。
// 所以键超过 SCAN_ABOVE 个时改成整表读一遍、在内存里按 Set 过滤，线性时间。
import type { Table } from 'dexie';

export const SCAN_ABOVE = 200;

// 键类型、插入类型都不关心（EntityTable 的插入类型各表不同）
export async function whereIn<T>(table: Table<T, any, any>, index: string, keys: Iterable<string>): Promise<T[]> {
  const uniq = [...new Set(keys)];
  if (!uniq.length) return [];
  if (uniq.length <= SCAN_ABOVE) return table.where(index).anyOf(uniq).toArray();
  const want = new Set(uniq);
  return (await table.toArray()).filter((r) => want.has((r as Record<string, unknown>)[index] as string));
}
