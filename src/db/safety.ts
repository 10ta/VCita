// 无感的边界处理：同步、导入合并之后自动修正，不需要用户操作。
//  - reconcileCards：同一张卡在两台设备上都复习过（两次同步之间），两边的复习记录都保留了，
//    但卡片调度状态按"较新者胜出"只留下一边。这里按这张卡最新的那条复习记录把状态补回来。
//  - clampFuture：别的设备时钟快了很多时，它写的修改时间会一直"最新"，以后谁都改不动。合并时把明显在未来的时间截到现在。
import { db } from './db';
import { whereIn } from './query';
import type { Card, ReviewLog } from '../schema';
import { bumpIso, fromIso, toIso } from '../lib/time';

/** 修改时间比现在晚这么多才算时钟有问题（同步本身的延迟、两台设备之间几分钟的误差都不算） */
export const FUTURE_SLACK_MS = 60 * 60_000;

/** 修改时间明显在未来时截到现在；返回原对象或截过的新对象 */
export function clampFuture<T extends { updatedAt: string }>(item: T, now = Date.now()): T {
  const t = Date.parse(item.updatedAt);
  if (Number.isNaN(t) || t <= now + FUTURE_SLACK_MS) return item;
  console.warn(`VCita：一条记录的修改时间在未来（${item.updatedAt}），已按现在处理；多半是某台设备的时钟不准`);
  return { ...item, updatedAt: toIso(now) };
}

/**
 * 卡片状态落后于它自己的复习记录时（有比 lastReviewedAt 更晚、没被撤销的记录），按最新那条记录改回来：
 * 状态、到期、间隔、倍率取记录里的作答后值，复习次数 / 遗忘次数补上漏掉的那几次。暂停、待改造等标记不动。
 * 重置为新卡、撤销、表达群提前到明天这些操作不改 lastReviewedAt 或会把记录打墓碑，所以不会被误改。
 * 返回修正的张数。在调用方的事务里或单独调用都行
 */
export async function reconcileCards(cardIds?: Iterable<string>, now = Date.now()): Promise<number> {
  return db.transaction('rw', [db.cards, db.logs], async () => {
    const ids = cardIds ? [...new Set(cardIds)] : null;
    const cards = ids ? (await db.cards.bulkGet(ids)).filter((c): c is Card => !!c) : await db.cards.toArray();
    const live = cards.filter((c) => !c.deleted);
    if (!live.length) return 0;
    const logs = ids
      ? await whereIn(db.logs, 'cardId', live.map((c) => c.id))
      : await db.logs.toArray();
    const byCard = new Map<string, ReviewLog[]>();
    for (const l of logs) if (!l.deleted) (byCard.get(l.cardId) ?? byCard.set(l.cardId, []).get(l.cardId)!).push(l);
    const fixed: Card[] = [];
    for (const c of live) {
      // 没有 lastReviewedAt 的只可能是没复习过的新卡；服务器时代迁移来的老卡也没有，它们的旧记录不拿来改
      if (!c.lastReviewedAt && (c.state !== 'new' || c.reps > 0)) continue;
      const since = c.lastReviewedAt ? fromIso(c.lastReviewedAt) : -Infinity;
      const missed = (byCard.get(c.id) ?? []).filter((l) => l.source !== 'legacy' && fromIso(l.ts) > since).sort((a, b) => fromIso(a.ts) - fromIso(b.ts));
      if (!missed.length) continue;
      const last = missed[missed.length - 1];
      if (last.newState == null || last.newDue == null) continue;
      fixed.push({
        ...c,
        state: last.newState,
        due: last.newDue,
        interval: last.newInterval ?? c.interval,
        ease: last.newEase ?? c.ease,
        reps: c.reps + missed.length,
        lapses: c.lapses + missed.filter((l) => l.rating === 1 && l.prevState === 'review').length,
        step: last.newState === 'learning' || last.newState === 'relearning' ? 0 : c.step,
        lastReviewedAt: last.ts,
        updatedAt: bumpIso(c.updatedAt, now),
      });
    }
    if (fixed.length) await db.cards.bulkPut(fixed);
    return fixed.length;
  });
}
