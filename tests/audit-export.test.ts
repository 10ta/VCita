// 全量体检：对一份导出里的每条笔记过一遍质量规则表（src/quality/rules.ts，和 App 里的编辑器、导入关卡同一份）。
// 平时跳过；要查时：env VCITA_EXPORT=<导出的 .json / .json.gz，或同步数据仓库的数据目录> npx vitest run tests/audit-export.test.ts --reporter=verbose
// 第二个文件（VCITA_FIX，可选）是准备导入的修正包：先并进去再查，用来确认修完后各项归零。
// 成熟卡（所有卡间隔 ≥ 21 天）不算进必须归零的项。
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { db } from '../src/db/db';
import { clearAllLocalData } from '../src/db/actions';
import { importBundle } from '../src/io/bundle';
import { importExport, loadJson, printReport, report } from './qualityReport';

const { VCITA_EXPORT, VCITA_FIX } = process.env;

it.skipIf(!VCITA_EXPORT)('导出全量体检', async () => {
  await clearAllLocalData();
  await importExport(VCITA_EXPORT!);
  if (VCITA_FIX) console.log('修正包：', JSON.stringify(await importBundle(loadJson(VCITA_FIX))));
  const mature = new Set<string>();
  const cards = (await db.cards.toArray()).filter((c) => !c.deleted);
  for (const n of await db.notes.toArray()) {
    const cs = cards.filter((c) => c.noteId === n.id);
    if (cs.length && cs.every((c) => c.state === 'review' && c.interval >= 21)) mature.add(n.id);
  }
  const r = await report();
  printReport(r, ['block', 'warn']);
  const bad = [...r.issues].filter(([id, xs]) => !mature.has(id) && xs.some((x) => x.level === 'block' || x.rule === 'etymology'));
  expect(bad.length, '不成熟的笔记里还有 block 级问题或缺词源').toBe(0);
}, 120_000);
