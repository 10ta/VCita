import 'fake-indexeddb/auto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/db';
import { clearAllLocalData } from '../src/db/actions';
import { SCAN_ABOVE, whereIn } from '../src/db/query';
import { localFiles } from '../src/sync/files';
import { seedData } from './seedData';
import { importExport } from './qualityReport';

describe('按索引批量取（whereIn）', () => {
  beforeEach(async () => { await clearAllLocalData(); await seedData(60); });

  it('键少走 anyOf、键多整表过滤：结果一样，重复的键只算一次', async () => {
    const logs = await db.logs.toArray();
    const ids = [...new Set(logs.map((l) => l.cardId))];
    const few = ids.slice(0, 5);
    const expectFor = (keys: string[]) => logs.filter((l) => keys.includes(l.cardId)).map((l) => l.id).sort();
    expect((await whereIn(db.logs, 'cardId', [...few, ...few])).map((l) => l.id).sort()).toEqual(expectFor(few));
    // 键超过 SCAN_ABOVE：加上一堆不存在的键，走整表过滤那条路
    const many = [...ids, ...Array.from({ length: SCAN_ABOVE }, (_, i) => `nope${i}`)];
    expect((await whereIn(db.logs, 'cardId', many)).map((l) => l.id).sort()).toEqual(expectFor(ids));
    expect(await whereIn(db.logs, 'cardId', [])).toEqual([]);
  });
});

it('词库可以直接从同步数据仓库的目录读（和同步拉取同一条路径）', async () => {
  await clearAllLocalData();
  await seedData(30);
  const before = { notes: await db.notes.count(), cards: await db.cards.count(), logs: await db.logs.count() };
  // 用同步引擎生成的文件写一个「数据仓库目录」，一半压缩、一半不压缩
  const dir = mkdtempSync(join(tmpdir(), 'vcita-data-'));
  let k = 0;
  for (const [rel, f] of await localFiles()) {
    const gz = k++ % 2 === 0;
    const path = join(dir, gz ? `${rel}.gz` : rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, gz ? gzipSync(f.text) : f.text);
  }
  await clearAllLocalData();
  await importExport(dir);
  expect({ notes: await db.notes.count(), cards: await db.cards.count(), logs: await db.logs.count() }).toEqual(before);
});
