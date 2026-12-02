// 性能基准：按指定规模造一份词库，量作答后要重算的几样东西。平时跳过。
//   env VCITA_BENCH=1 [VCITA_NOTES=3000] [VCITA_LOGS=60000] npm run bench
// 手机大约比电脑慢 3–5 倍；改性能相关的代码前后各跑一次对比。
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { memoryMap, memoryMapCached, newMemoryCache, validWeights } from '../src/srs/fsrs';
import { buildQueue } from '../src/srs/queue';
import { clearFileCache, localFiles } from '../src/sync/files';
import { defaultSettings } from '../src/db/actions';
import { parseChunked, parseSync, type LineParser } from '../src/lib/chunked';
import { parseDict } from '../src/lib/gender/dict';
import { toIso } from '../src/lib/time';
import type { Card, Note, ReviewLog } from '../src/schema';

const { VCITA_BENCH, VCITA_NOTES, VCITA_LOGS } = process.env;

it.skipIf(!VCITA_BENCH)('性能基准', async () => {
  const N = Number(VCITA_NOTES ?? 3000);
  const L = Number(VCITA_LOGS ?? 60000);
  const s = defaultSettings();
  const t0 = Date.parse('2025-06-01T00:00:00Z');
  const notes: Note[] = [], cards: Card[] = [], logs: ReviewLog[] = [];
  for (let i = 0; i < N; i++) {
    const createdAt = toIso(t0 + i * 3_600_000);
    notes.push({ id: `n${i}`, deckId: 'd', createdAt, lemma: `mot${i}`, sentence: `Le {{mot${i}}} est là.`, meaningZh: '词', meaningEn: 'w', layer: i % 3 ? 'mid' : 'core', cardTypes: i % 3 ? ['recognition'] : ['recognition', 'production'], tags: [], updatedAt: createdAt, deleted: false } as unknown as Note);
    for (const type of i % 3 ? ['recognition'] : ['recognition', 'production'])
      cards.push({ id: `c${i}${type[0]}`, noteId: `n${i}`, deckId: 'd', createdAt, type, state: i % 5 ? 'review' : 'new', due: toIso(Date.now() + (i % 30 - 10) * 86_400_000), interval: 10, ease: 2.5, reps: i % 5 ? 6 : 0, lapses: 0, step: 0, lastReviewedAt: createdAt, isLeech: false, suspended: false, updatedAt: createdAt, deleted: false } as Card);
  }
  for (let j = 0; j < L; j++) {
    const c = cards[j % cards.length];
    const ts = toIso(t0 + j * 600_000);
    logs.push({ id: `l${j}`, cardId: c.id, noteId: c.noteId, ts, day: ts.slice(0, 10), rating: 1 + (j % 4), prevState: 'review', newState: 'review', prevInterval: 5, newInterval: 10, prevEase: 2.5, newEase: 2.5, prevDue: ts, newDue: ts, elapsedMs: 3000, source: 'app', implicit: false, updatedAt: ts, deleted: false });
  }
  const w = validWeights(s.fsrsWeights);
  const r: Record<string, string> = {};
  const time = async (k: string, f: () => unknown) => { const a = performance.now(); await f(); r[k] = `${(performance.now() - a).toFixed(0)} ms`; };

  await time('全部卡重放记忆（旧：每次作答）', () => memoryMap(w, cards, logs, s.dayStartHour));
  const cache = newMemoryCache();
  memoryMapCached(cache, w, cards, logs, s.dayStartHour);
  cards[0] = { ...cards[0], updatedAt: toIso(Date.now()) };
  await time('缓存版：只重放变了的一张', () => memoryMapCached(cache, w, cards, logs, s.dayStartHour));
  const noteMap = new Map(notes.map((n) => [n.id, n]));
  await time('出题队列', () => buildQueue({ cards, todayLogs: [], deckId: 'd', now: Date.now(), settings: s, notes: noteMap }));
  const data = { decks: [{ id: 'd', name: 'B1', order: 0, updatedAt: toIso(t0), deleted: false }], notes, cards, logs, settings: s };
  await time('同步文件序列化（第一次）', () => localFiles(data as never));
  await time('同步文件序列化（改一张卡后）', () => localFiles({ ...data, cards: [...cards] } as never));
  await new Promise((res) => setTimeout(res, 50)); // 等缓存写进 IndexedDB
  clearFileCache();
  await time('同步文件序列化（下次打开 App）', () => localFiles(data as never));

  const text = readFileSync('src/lib/gender/fr-dict.txt', 'utf8');
  await time('词典解析（一次性）', () => parseDict(text));
  // 分段解析：量最长一次不让出主线程的时间
  let longest = 0, last = performance.now();
  const timer = setInterval(() => { const n = performance.now(); longest = Math.max(longest, n - last); last = n; }, 0);
  let fields = 0;
  const counting: LineParser<number> = { line(l) { fields += l.split('\t').length; }, done: () => fields };
  await time('词典分段解析（同样的切分工作）', () => parseChunked(text, counting));
  clearInterval(timer);
  r['分段解析时最长一次占用主线程'] = `${longest.toFixed(0)} ms`;
  parseSync('', counting);

  console.table(r);
  expect(Object.keys(r).length).toBeGreaterThan(0);
}, 300_000);
