// 无感的边界处理：卡片状态按复习记录补回、未来时间截断、自动快照与恢复
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/db';
import { addNote, answerCard, clearAllLocalData, ensureDeck, resetNotes, undoAnswer, updateNote } from '../src/db/actions';
import { reconcileCards, clampFuture, FUTURE_SLACK_MS } from '../src/db/safety';
import { mergeLww } from '../src/io/merge';
import { exportBundle, importBundle } from '../src/io/bundle';
import { dailySnapshot, listSnapshots, prune, restoreSnapshot, takeSnapshot, withSnapshot } from '../src/db/snapshots';
import { toIso } from '../src/lib/time';
import type { ReviewLog } from '../src/schema';

beforeEach(async () => {
  await clearAllLocalData();
  await db.snapshots.clear();
});

async function reviewedCard() {
  const deckId = await ensureDeck();
  const { cardId, noteId } = await addNote({ deckId, lemma: 'tenir à', meaningZh: '珍视', sentence: 'Je {{tiens à}} toi.' });
  const t0 = Date.now() - 3 * 86_400_000;
  await answerCard(cardId, 3, { now: t0 });
  return { cardId, noteId, t0 };
}

/** 另一台设备在之后复习了这张卡：只有复习记录过来了，卡片状态还是本机这一版 */
function remoteLog(cardId: string, noteId: string, ts: number, over: Partial<ReviewLog> = {}): ReviewLog {
  return {
    id: `remote_${ts}`, cardId, noteId, ts: toIso(ts), day: toIso(ts).slice(0, 10), rating: 3,
    prevState: 'learning', newState: 'review', prevInterval: 0, newInterval: 4, prevEase: 2.5, newEase: 2.5,
    prevDue: toIso(ts), newDue: toIso(ts + 4 * 86_400_000), elapsedMs: null, source: 'app', implicit: false,
    updatedAt: toIso(ts), deleted: false, ...over,
  };
}

describe('卡片状态按复习记录补回', () => {
  it('漏掉的复习：状态、到期、次数按最新记录补上', async () => {
    const { cardId, noteId, t0 } = await reviewedCard();
    const before = (await db.cards.get(cardId))!;
    const ts = t0 + 86_400_000;
    await db.logs.put(remoteLog(cardId, noteId, ts));
    expect(await reconcileCards([cardId])).toBe(1);
    const after = (await db.cards.get(cardId))!;
    expect(after.state).toBe('review');
    expect(after.due).toBe(toIso(ts + 4 * 86_400_000));
    expect(after.interval).toBe(4);
    expect(after.reps).toBe(before.reps + 1);
    expect(after.lastReviewedAt).toBe(toIso(ts));
    expect(after.updatedAt > before.updatedAt).toBe(true);
    expect(await reconcileCards([cardId])).toBe(0); // 再跑一次不再改
  });

  it('撤销过的作答（记录打了墓碑）不算', async () => {
    const { cardId } = await reviewedCard();
    const res = await answerCard(cardId, 4);
    await undoAnswer(res);
    expect(await reconcileCards([cardId])).toBe(0);
  });

  it('重置为新卡后不会被旧记录改回去', async () => {
    const { cardId, noteId } = await reviewedCard();
    await resetNotes([noteId]);
    expect(await reconcileCards([cardId])).toBe(0);
    expect((await db.cards.get(cardId))!.state).toBe('new');
  });

  it('迁移来的老卡（没有 lastReviewedAt）和旧记录不动', async () => {
    const { cardId, noteId, t0 } = await reviewedCard();
    const c = (await db.cards.get(cardId))!;
    await db.cards.put({ ...c, lastReviewedAt: null });
    await db.logs.put(remoteLog(cardId, noteId, t0 + 86_400_000));
    expect(await reconcileCards([cardId])).toBe(0);
  });

  it('导入另一台设备的备份时自动补回', async () => {
    const { cardId, noteId, t0 } = await reviewedCard();
    const b = await exportBundle();
    b.logs.push(remoteLog(cardId, noteId, t0 + 86_400_000));
    await importBundle(b);
    expect((await db.cards.get(cardId))!.interval).toBe(4);
  });
});

describe('未来的修改时间', () => {
  it('超过一小时的截到现在，正常误差不动', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    const ok = { updatedAt: toIso(now + FUTURE_SLACK_MS - 1000) };
    expect(clampFuture(ok, now)).toBe(ok);
    expect(clampFuture({ updatedAt: '2030-01-01T00:00:00.000Z' }, now).updatedAt).toBe(toIso(now));
  });

  it('合并时：时钟错的设备不会永远胜出', async () => {
    const deckId = await ensureDeck();
    const { noteId } = await addNote({ deckId, lemma: 'mot' });
    const n = (await db.notes.get(noteId))!;
    await mergeLww(db.notes, [{ ...n, meaningZh: '未来', updatedAt: '2030-01-01T00:00:00.000Z' }]);
    expect((await db.notes.get(noteId))!.updatedAt.startsWith('2030')).toBe(false);
    await updateNote(noteId, { meaningZh: '现在改的' });
    expect((await db.notes.get(noteId))!.meaningZh).toBe('现在改的');
  });
});

describe('自动快照', () => {
  it('没有笔记时不拍；每天只拍一份每日快照', async () => {
    expect(await takeSnapshot('daily')).toBeNull();
    await reviewedCard();
    expect(await dailySnapshot()).toBe(true);
    expect(await dailySnapshot()).toBe(false);
    expect((await listSnapshots()).length).toBe(1);
  });

  it('保留：7 个日子 + 4 周 + 5 份操作前', async () => {
    await reviewedCard();
    const day = 86_400_000;
    const base = Date.parse('2026-12-01T12:00:00Z');
    for (let i = 0; i < 40; i++) await takeSnapshot('daily', '', base - i * day);
    for (let i = 0; i < 8; i++) await takeSnapshot('before', `op${i}`, base + i);
    await prune();
    const all = await listSnapshots();
    expect(all.filter((s) => s.kind === 'before').length).toBe(5);
    expect(all.filter((s) => s.kind === 'daily').length).toBe(11);
  });

  it('恢复：改过的改回、之后新加的撤掉、删掉的回来，并且同步时会胜出', async () => {
    const { noteId, cardId } = await reviewedCard();
    const snap = (await takeSnapshot('daily'))!;
    const deckId = (await db.decks.toArray())[0].id;
    await updateNote(noteId, { meaningZh: '改坏了' });
    const { noteId: later } = await addNote({ deckId, lemma: '后来加的' });
    await answerCard(cardId, 1);
    const editedAt = (await db.notes.get(noteId))!.updatedAt;
    const r = await restoreSnapshot(snap.id);
    expect(r.changed).toBeGreaterThan(0);
    expect(r.removed).toBeGreaterThan(0);
    const n = (await db.notes.get(noteId))!;
    expect(n.meaningZh).toBe('珍视');
    expect(n.updatedAt > editedAt).toBe(true);
    expect((await db.notes.get(later))!.deleted).toBe(true);
    // 之后那次作答的记录打了墓碑，卡片回到快照时的状态
    expect((await db.logs.where('cardId').equals(cardId).toArray()).filter((l) => !l.deleted).length).toBe(1);
    // 恢复前也存了一份
    expect((await listSnapshots()).some((s) => s.label === '恢复快照之前')).toBe(true);
  });

  it('withSnapshot：先拍快照再执行', async () => {
    await reviewedCard();
    const v = await withSnapshot('批量删除', async () => 42);
    expect(v).toBe(42);
    expect((await listSnapshots())[0].label).toBe('批量删除');
  });
});

describe('同步文件 SHA 的跨会话缓存', () => {
  it('重新打开后不序列化也能拿到同样的 SHA；要推送时文本照样对', async () => {
    const { localFiles, clearFileCache, gitBlobSha } = await import('../src/sync/files');
    await reviewedCard();
    const a = await localFiles();
    await new Promise((r) => setTimeout(r, 20));
    clearFileCache();
    const b = await localFiles();
    expect([...b.keys()]).toEqual([...a.keys()]);
    for (const [rel, f] of b) {
      expect(f.sha).toBe(a.get(rel)!.sha);
      expect(f.text).toBe(a.get(rel)!.text);
      expect(await gitBlobSha(f.text)).toBe(f.sha);
    }
  });
});
