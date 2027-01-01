// @vitest-environment happy-dom
// 产出卡写得一字不差：直接评「容易」、出下一张；有错、或看过提示，照常翻面自己评分
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/db/db';
import { addNotes, clearAllLocalData } from '../src/db/actions';
import { ReviewPage } from '../src/features/review/ReviewPage';
import { toIso } from '../src/lib/time';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('fetch', () => Promise.reject(new Error('offline'))); // 发音、翻译、词典都不联网
const DAY = 86_400_000;
const until = async (f: () => unknown) => { for (let i = 0; i < 100 && !f(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); expect(f()).toBeTruthy(); };
let host: HTMLElement, root: Root;
const input = () => host.querySelector<HTMLInputElement>('#prod-in');
const key = (el: EventTarget, k: string) => act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
const write = (t: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), t);
  input()!.dispatchEvent(new Event('input', { bubbles: true }));
});

describe('产出卡全对', () => {
  beforeEach(async () => {
    await clearAllLocalData();
    await db.decks.put({ id: 'd', name: 'd', order: 1, updatedAt: toIso(0), deleted: false });
    const mk = (lemma: string) => ({ deckId: 'd', lemma, sentence: `Il répond {{${lemma}}}.`, cardTypes: ['production' as const], promptFr: "Il m'a répondu {{avec dédain}}.", intentZh: '用轻蔑的语气', answerFr: `Il {{m'a répondu ${lemma}}}.` });
    const now = Date.now();
    for (const { noteId } of await addNotes([mk("d'un ton méprisant"), mk("d'un ton méprisant")])) {
      const c = (await db.cards.where('noteId').equals(noteId).first())!;
      await db.cards.put({ ...c, state: 'review', interval: 10, reps: 3, due: toIso(now - DAY), lastReviewedAt: toIso(now - 11 * DAY) });
    }
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root.render(<ReviewPage deckId="d" />));
    await until(input);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

  it('全对 → 评 4，下一张，撤销回到背面', async () => {
    await write("d'un ton méprisant"); await key(input()!, 'Enter');
    await until(() => input()?.value === '');
    const logs = await db.logs.toArray();
    expect(logs.map((l) => l.rating)).toEqual([4]);
    expect(host.querySelector('.grades')).toBeNull();
    await key(window, 'u');
    await until(() => host.querySelector('.grades'));
    expect((await db.logs.toArray()).filter((l) => !l.deleted)).toHaveLength(0);
  });
  it('差一个重音 → 翻面，不评分', async () => {
    await write("d'un ton meprisant"); await key(input()!, 'Enter');
    await until(() => host.querySelector('.grades'));
    expect(await db.logs.count()).toBe(0);
  });
  it('看过提示 → 翻面，显示和答案一样', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('.hint-btn')!.click());
    await write("d'un ton méprisant"); await key(input()!, 'Enter');
    await until(() => host.querySelector('.grades'));
    expect(host.textContent).toContain('✓ 和答案一样');
    expect(await db.logs.count()).toBe(0);
  });
});
