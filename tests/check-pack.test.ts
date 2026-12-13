// 卡包检查（给 vcita-cards skill 用）：交付导入包之前，按 App 的质量规则表查一遍，和导入关卡的判断完全一致。
//   env VCITA_PACK=<卡包 .json> [VCITA_EXPORT=<词库导出，查辨析破绽和题面重复时用>] npm run check-pack
// 卡包里的新笔记（还没复习过）block 和 warn 都要是 0；改已有笔记的修正包只要求 block 是 0。
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { db } from '../src/db/db';
import { clearAllLocalData } from '../src/db/actions';
import { importBundle } from '../src/io/bundle';
import { parseBundle } from '../src/schema';
import { importExport, loadJson, printReport, report } from './qualityReport';

const { VCITA_PACK, VCITA_EXPORT } = process.env;

it.skipIf(!VCITA_PACK)('卡包检查', async () => {
  await clearAllLocalData();
  if (VCITA_EXPORT) await importExport(VCITA_EXPORT);
  const pack = parseBundle(loadJson(VCITA_PACK!));
  await importBundle(pack);
  const ids = new Set(pack.notes.filter((n) => !n.deleted).map((n) => n.id));
  const reviewed = new Set((await db.cards.toArray()).filter((c) => !c.deleted && c.reps > 0).map((c) => c.noteId));
  const r = await report(ids);
  printReport(r, ['block', 'warn']);
  const bad = [...r.issues].filter(([id, xs]) => xs.some((x) => x.level === 'block' || (x.level === 'warn' && !reviewed.has(id))));
  if (bad.length) console.log(`没过的笔记：${bad.length} 条`);
  expect(bad.length, '卡包里有会被导入关卡标待修的笔记').toBe(0);
}, 120_000);
