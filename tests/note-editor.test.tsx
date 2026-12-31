// @vitest-environment happy-dom
// 编辑笔记：打开编辑器、改一个字段、保存，看写进库里的笔记和卡片
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import { NoteEditor } from '../src/features/NoteEditor';
import { addNotes, clearAllLocalData, type NewNoteInput } from '../src/db/actions';
import { db } from '../src/db/db';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('fetch', () => Promise.reject(new Error('测试里不联网')));
beforeEach(async () => { await clearAllLocalData(); });

const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
const field = (label: string) =>
  [...document.querySelectorAll('label.field')].find((l) => l.querySelector('.field-label')?.textContent?.startsWith(label))!.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!;
function change(label: string, value: string) {
  const el = field(label);
  const select = el instanceof HTMLSelectElement;
  Object.getOwnPropertyDescriptor(select ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }));
}
/** 建一条笔记、打开编辑器、改、点按钮，返回保存后的笔记和还在的卡片类型 */
async function edit(input: Omit<NewNoteInput, 'deckId'>, changes: Array<[string, string]>, click: string[] = ['保存']) {
  const [{ noteId }] = await addNotes([{ deckId: 'd', ...input } as NewNoteInput]);
  const note = (await db.notes.get(noteId))!;
  document.body.innerHTML = '<div id="host"></div>';
  const root = createRoot(document.getElementById('host')!);
  await act(async () => root.render(<NoteEditor note={note} onClose={() => {}} />));
  await wait();
  for (const [label, value] of changes) { await act(async () => change(label, value)); }
  for (const text of click) {
    await act(async () => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!.click());
    await wait();
  }
  await act(async () => root.unmount());
  const cards = await db.cards.where('noteId').equals(noteId).toArray();
  return { note: (await db.notes.get(noteId))!, live: cards.filter((c) => !c.deleted).map((c) => c.type).sort() };
}

const FRAME = {
  lemma: 'Loin de ⬚, ⬚ les accentue.', meaningZh: '反事实', sentence: 'Loin de réduire, cela les accentue.', layer: 'core' as const,
  source: 'LENTILLES', cardTypes: ['frame' as const, 'apply' as const], frame: { task: 'T3', slot: '⑤', lens: null, register: '高' },
};

it('句框：改层级不动卡片类型，句框卡、套用卡都还在', async () => {
  const { note, live } = await edit(FRAME, [['层级', 'mid']]);
  expect(note.layer).toBe('mid');
  expect(note.cardTypes).toEqual(['frame', 'apply']);
  expect(live).toEqual(['apply', 'frame']);
});

it('句框：改槽位、出处，其他字段不变', async () => {
  const { note, live } = await edit(FRAME, [['槽位', ''], ['出处', ' TCF ']]);
  expect(note).toMatchObject({ lemma: FRAME.lemma, meaningZh: '反事实', source: 'TCF', frame: { task: 'T3', slot: null, lens: null, register: '高' } });
  expect(live).toEqual(['apply', 'frame']);
});

it('改写对：改题干；题干空着不能保存', async () => {
  const para = {
    lemma: 'pas reconnu', sentence: "il n'est {{pas encore reconnu}}.", meaningZh: '未承认', cardTypes: ['paraphrase' as const],
    paraphrase: { question: 'Q ?', answer: 'A.', bridge: 'b', wrong: 'w', trap: null, root: null },
  };
  const ok = await edit(para, [['题干', 'Q2 ?']]);
  expect(ok.note.paraphrase).toMatchObject({ question: 'Q2 ?', answer: 'A.', wrong: 'w' });
  expect(ok.live).toEqual(['paraphrase']);
  expect((await edit(para, [['题干', '']])).note.paraphrase?.question).toBe('Q ?');
});

it('单词：改层级；删除要点两次', async () => {
  const word = { lemma: 'repère', sentence: 'perdre ses {{repères}}', meaningZh: '参照', cardTypes: ['recognition' as const] };
  const saved = await edit(word, [['层级', 'core']]);
  expect(saved.note).toMatchObject({ layer: 'core', cardTypes: ['recognition'], deleted: false });
  expect((await edit(word, [], ['删除'])).note.deleted).toBe(false);
  expect((await edit(word, [], ['删除', '再点一次确认删除'])).note.deleted).toBe(true);
});
