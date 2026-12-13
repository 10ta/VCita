import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';

it('数据库 v7：v6 存的 edge1|语言|文字 改名成默认声音的键，不用重新下载', async () => {
  // 先按 v6 的结构建库、存两条旧键
  const old = new Dexie('vcita');
  old.version(6).stores({
    decks: 'id', notes: 'id, deckId, createdAt', cards: 'id, noteId, deckId, due, state', logs: 'id, cardId, noteId, day', meta: 'key',
    clips: 'id, createdAt, status', cache: 'key', texts: 'id, createdAt', encounters: 'id, key, textId, createdAt', known: 'id',
    audio: 'key, at', snapshots: 'id, at, kind',
  });
  await old.table('audio').bulkPut([
    { key: 'edge1|fr|Bonjour | à tous.', blob: new Blob([new Uint8Array([1])]), at: 5 },
    { key: 'edge1|zh-CN|你好', blob: new Blob([new Uint8Array([2])]), at: 6 },
  ]);
  old.close();
  const { db } = await import('../src/db/db');
  const keys = (await db.audio.toCollection().primaryKeys()).sort();
  expect(keys).toEqual(['fr-FR-HenriNeural|fr|Bonjour | à tous.', 'zh-CN-XiaoxiaoNeural|zh-CN|你好']);
  expect((await db.audio.get('fr-FR-HenriNeural|fr|Bonjour | à tous.'))?.at).toBe(5);
});
