// 直接改同步数据仓库里的词库（给 vcita-data skill 用）：不经过 App 的导入，把一份改动清单写进数据目录，
// 推到数据仓库后，App 下次同步按「较新者胜出」拉下来，和在 App 里手改一样。
//   env VCITA_DATA=<数据目录，如 MesDonnees 的 VCita/> VCITA_EDIT=<改动清单 .json> [VCITA_WRITE=1] [VCITA_OUT=<改动包 .json>] npm run data-edit
// 不带 VCITA_WRITE 只检查、列出会改哪些文件；带上才写回（只写内容真变了的文件）。
// 改动清单：
//   {
//     "notes":    [{ "id": "<已有笔记>", ...要改的字段 }],          // updateNote：字段写 null 清空，"fixme": null 清掉 ⚑ 待修
//     "newNotes": [{ ...新笔记（vcita-cards 的字段）, "deckId"?: "d_default", "clipId"?: "<摘句>" }],  // addNotes；带 clipId 的摘句标成已做
//     "clips":    [{ "id": "<摘句>", "status": "dropped" | "done" | "todo", "noteId"?: "<并进的已有笔记>" }]
//     "forget":   ["<笔记>"]                                             // 又犯了同一个错：这条笔记所有在复习中的卡各记一次「忘了」
//   }
// 检查和导入关卡同一套规则（src/quality/rules.ts）：改过的笔记 block 为 0，新笔记 block、warn 都为 0；不过就不写。
// VCITA_OUT 另存一份只含改动记录的备份包（设置 → 数据 → 导入备份 可导入），方便回看或在别的地方重放。
import 'fake-indexeddb/auto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { db } from '../src/db/db';
import { addNotes, answerCard, clearAllLocalData, getSettings, updateClip, updateNote, type NewNoteInput } from '../src/db/actions';
import { buildLocalFiles, clearFileCache } from '../src/sync/files';
import { CURRENT_SCHEMA_VERSION } from '../src/schema';
import { toIso } from '../src/lib/time';
import { importExport, loadJson, printReport, report } from './qualityReport';

const { VCITA_DATA, VCITA_EDIT, VCITA_WRITE, VCITA_OUT } = process.env;

interface Edit {
  notes?: Array<{ id: string } & Record<string, unknown>>;
  newNotes?: Array<Partial<NewNoteInput> & { clipId?: string }>;
  clips?: Array<{ id: string; status: 'todo' | 'done' | 'dropped'; noteId?: string }>;
  forget?: string[];
}

it.skipIf(!VCITA_DATA || !VCITA_EDIT)('改数据目录', async () => {
  await clearAllLocalData();
  clearFileCache();
  await importExport(VCITA_DATA!);
  const before = await buildLocalFiles();
  const stamp = (rows: Array<{ id: string; updatedAt: string }>) => new Map(rows.map((r) => [r.id, r.updatedAt]));
  const [notes0, cards0, clips0] = await Promise.all([db.notes.toArray(), db.cards.toArray(), db.clips.toArray()]);
  const was = { notes: stamp(notes0), cards: stamp(cards0), clips: stamp(clips0) };
  const edit = loadJson(VCITA_EDIT!) as Edit;

  // 1. 改已有笔记
  const changed = new Set<string>();
  for (const { id, ...patch } of edit.notes ?? []) {
    expect(await db.notes.get(id), `没有这条笔记：${id}`).toBeTruthy();
    await updateNote(id, patch as Parameters<typeof updateNote>[1]);
    changed.add(id);
  }
  // 2. 新笔记（摘句做的卡标成已做）
  const decks = new Set((await db.decks.toArray()).filter((d) => !d.deleted).map((d) => d.id));
  const inputs = (edit.newNotes ?? []).map(({ clipId: _c, ...n }) => ({ deckId: 'd_default', ...n }) as NewNoteInput);
  for (const n of inputs) expect(decks.has(n.deckId), `${n.lemma}：没有牌组 ${n.deckId}`).toBe(true);
  const made = await addNotes(inputs);
  const fresh = new Set(made.map((m) => m.noteId));
  for (const [i, n] of (edit.newNotes ?? []).entries()) {
    if (!n.clipId) continue;
    expect(await db.clips.get(n.clipId), `没有这条摘句：${n.clipId}`).toBeTruthy();
    await updateClip(n.clipId, { status: 'done', noteId: made[i].noteId });
  }
  // 3. 摘句状态
  for (const c of edit.clips ?? []) {
    expect(await db.clips.get(c.id), `没有这条摘句：${c.id}`).toBeTruthy();
    if (c.noteId) expect(await db.notes.get(c.noteId), `没有这条笔记：${c.noteId}`).toBeTruthy();
    await updateClip(c.id, { status: c.status, noteId: c.status === 'todo' ? null : (c.noteId ?? null) });
  }

  // 4. 又犯的错：和在复习页点「忘了」一样（写日志、进重学、遗忘 +1）；新卡、正在重学的、暂停的不动
  const logs0 = new Set((await db.logs.toArray()).map((l) => l.id));
  for (const id of new Set(edit.forget ?? [])) {
    expect(await db.notes.get(id), `没有这条笔记：${id}`).toBeTruthy();
    const due = (await db.cards.where('noteId').equals(id).toArray()).filter((c) => !c.deleted && !c.suspended && c.state === 'review');
    for (const c of due) {
      const a = await answerCard(c.id, 1);
      console.log(`忘了：${(await db.notes.get(id))!.lemma} · ${c.type}，间隔 ${c.interval} → ${a.after.interval} 天${a.leechNow ? '（遗忘次数到上限，已自动暂停）' : ''}`);
    }
    if (!due.length) console.log(`忘了：${(await db.notes.get(id))!.lemma}：没有在复习中的卡，不动`);
  }

  // 检查：和导入关卡同一套规则
  const r = await report(new Set([...changed, ...fresh]));
  printReport(r, ['block', 'warn']);
  const bad = [...r.issues].filter(([id, xs]) => xs.some((x) => x.level === 'block' || (fresh.has(id) && x.level === 'warn')));
  for (const [id, xs] of bad) console.log(`没过：${(await db.notes.get(id))?.lemma}：${xs.map((x) => x.msg).join('；')}`);
  expect(bad.length, '有笔记没过质量规则，没有写回').toBe(0);
  for (const id of changed) expect((await db.notes.get(id))?.fixme ?? null, `${id}：⚑ 待修还在（改好了要写 "fixme": null）`).toBeNull();

  // 写回：只写内容变了的文件
  const after = await buildLocalFiles();
  const diff = [...after].filter(([rel, text]) => before.get(rel) !== text);
  const gone = [...before.keys()].filter((rel) => !after.has(rel));
  expect(gone, '有文件会消失，不应该发生').toEqual([]);
  console.log(`改了 ${changed.size} 条笔记，新建 ${fresh.size} 条；要写的文件（${diff.length}）：\n  ${diff.map(([rel]) => rel + '.gz').join('\n  ')}`);
  if (VCITA_WRITE) {
    for (const [rel, text] of diff) {
      const p = join(VCITA_DATA!, rel + '.gz');
      if (!existsSync(dirname(p))) mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, gzipSync(text));
    }
    console.log('已写回', VCITA_DATA);
  } else console.log('只检查，没写（写回加 VCITA_WRITE=1）');

  if (VCITA_OUT) {
    const newer = <T extends { id: string; updatedAt: string }>(rows: T[], m: Map<string, string>) => rows.filter((x) => m.get(x.id) !== x.updatedAt);
    const [notes, cards, clips] = await Promise.all([db.notes.toArray(), db.cards.toArray(), db.clips.toArray()]);
    // 设置写成 1970，导入时不会覆盖
    const settings = { ...(await getSettings()), updatedAt: toIso(0) };
    writeFileSync(VCITA_OUT, JSON.stringify({
      schemaVersion: CURRENT_SCHEMA_VERSION, kind: 'bundle', app: 'VCita', exportedAt: toIso(Date.now()),
      decks: [], settings, notes: newer(notes, was.notes), cards: newer(cards, was.cards), logs: (await db.logs.toArray()).filter((l) => !logs0.has(l.id)), clips: newer(clips, was.clips),
      texts: [], encounters: [], known: [],
    }, null, 1));
    console.log('改动包：', VCITA_OUT);
  }
}, 300_000);
