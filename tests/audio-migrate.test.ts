import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';

it('数据库 v7 / v8：edge1| 旧键改名成默认声音，别名声音（Henri、Denise）的键改挂到实际的声音，不用重新下载', async () => {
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
    { key: 'fr-FR-HenriNeural|fr|Salut.', blob: new Blob([new Uint8Array([3])]), at: 7 },
    { key: 'fr-FR-DeniseNeural|fr|Oui.', blob: new Blob([new Uint8Array([4])]), at: 8 },
    { key: 'fr-FR-YvetteNeural|fr|Oui.', blob: new Blob([new Uint8Array([5])]), at: 9 },
  ]);
  old.close();
  const { db } = await import('../src/db/db');
  const keys = (await db.audio.toCollection().primaryKeys()).sort();
  expect(keys).toEqual(['fr-FR-YvesNeural|fr|Bonjour | à tous.', 'fr-FR-YvesNeural|fr|Salut.', 'fr-FR-YvetteNeural|fr|Oui.', 'zh-CN-XiaoxiaoNeural|zh-CN|你好']);
  expect((await db.audio.get('fr-FR-YvesNeural|fr|Bonjour | à tous.'))?.at).toBe(5);
  expect((await db.audio.get('fr-FR-YvesNeural|fr|Salut.'))?.at).toBe(7);
  // 实际声音下已有的那条保留
  expect((await db.audio.get('fr-FR-YvetteNeural|fr|Oui.'))?.at).toBe(9);
});
