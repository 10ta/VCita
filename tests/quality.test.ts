// 质量规则表 + 导入关卡
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/db';
import { clearAllLocalData, ensureDeck } from '../src/db/actions';
import { exportBundle, importBundle, describeImport } from '../src/io/bundle';
import { buildPromptIndex, checkNote, withRuleFix } from '../src/quality/rules';
import { formErrors } from '../src/features/noteform/NoteForm';
import { fromNote } from '../src/features/noteform/model';
import { parseNote, parseCard } from '../src/schema';
import { nodeDicts } from './qualityReport';
import type { Note } from '../src/schema';

const STAMP = '2026-11-01T10:00:00.000Z';
const note = (o: Partial<Note>): Note => parseNote({
  id: 'n1', deckId: 'd1', createdAt: STAMP, updatedAt: STAMP, lemma: "faire l'impasse sur", sentence: "J'ai {{fait l'impasse sur}} ce chapitre.",
  meaningZh: '跳过不学', meaningEn: 'skip', cardTypes: ['recognition'], layer: 'mid', tags: [], etymology: 'impasse 死胡同 → 走不通就绕过',
  ...o,
});
const rules = (n: Note, ctx = {}) => checkNote(n, ctx).map((x) => x.rule);

describe('规则表', () => {
  it('好笔记没有 block / warn', () => {
    expect(checkNote(note({})).filter((x) => x.level !== 'hint')).toEqual([]);
  });
  it('只标了表达的一部分（faire l’impasse {{sur}}）：mark + face，block', () => {
    const xs = checkNote(note({ sentence: "J'ai fait l'impasse {{sur}} ce chapitre." }));
    expect(xs.some((x) => x.rule === 'mark' && x.level === 'block')).toBe(true);
    expect(xs.some((x) => x.rule === 'face')).toBe(true);
  });
  it('备用例句只在挖空卡上可以只挖小词，认读卡不轮到它', () => {
    const n = note({ altSentences: ["Il a fait l'impasse {{sur}} la grammaire."], cardTypes: ['recognition'] });
    expect(rules(n)).not.toContain('face');
  });
  it('认读卡缺词源：warn；放行后不再报', () => {
    expect(checkNote(note({ etymology: null })).find((x) => x.rule === 'etymology')?.level).toBe('warn');
    expect(rules(note({ etymology: null, qcAllow: ['etymology'] }))).not.toContain('etymology');
  });
  it('挖空句挖了整块却没写提示：warn；写了提示、只挖词条本身、只挖小词、没有挖空卡时不报', () => {
    const base = { lemma: 'mettre qqch à la disposition de qqn', meaningZh: '提供给某人使用', sentence: 'On {{met une équipe à la disposition des clients}}.', clozeHint: '把一个团队提供给客户', cardTypes: ['recognition', 'cloze'] as Note['cardTypes'] };
    const alt = 'Le studio {{met un micro à la disposition de chaque artiste}}.';
    const bad = checkNote(note({ ...base, altSentences: [alt] })).filter((x) => x.rule === 'cloze-hint');
    expect(bad).toHaveLength(1);
    expect(bad[0].level).toBe('warn');
    expect(bad[0].msg).toContain('micro');
    // 主挖空句的提示不管备用句，反过来主句没写也报
    expect(rules(note({ ...base, clozeHint: null }))).toContain('cloze-hint');
    expect(rules(note({ ...base, altSentences: [alt.replace('}}', '::把一支麦克风提供给每位艺人}}')] }))).not.toContain('cloze-hint');
    expect(rules(note({ ...base, altSentences: [alt], cardTypes: ['recognition'] }))).not.toContain('cloze-hint');
    expect(rules(note({ ...base, altSentences: [alt], qcAllow: ['cloze-hint'] }))).not.toContain('cloze-hint');
    expect(rules(note({ lemma: 'repartir de zéro', meaningZh: '从头再来', sentence: 'Il {{repart de zéro}}.', altSentences: ['Je dois {{repartir de zéro}}.'], cardTypes: ['cloze'] }))).not.toContain('cloze-hint');
    expect(rules(note({ cardTypes: ['cloze'], altSentences: ["Il a fait l'impasse {{sur}} la grammaire."] }))).not.toContain('cloze-hint');
  });
  it('structure / prompt 不能放行', () => {
    const n = note({ cardTypes: ['recognition', 'production'], answerFr: "J'ai {{fait l'impasse sur}} ça.", promptFr: "J'ai {{fait l'impasse sur}} ça.", qcAllow: ['prompt'] });
    expect(rules(n)).toContain('prompt');
  });
  it('产出题面的换说法用了 B1 以上的词：warn', () => {
    const n = note({ cardTypes: ['recognition', 'production'], answerFr: "Il faut {{faire l'impasse sur}} ce point.", promptFr: "Il faut {{abolir l'étude de}} ce point." });
    const x = checkNote(n, nodeDicts()).find((i) => i.rule === 'prompt-level');
    expect(x?.msg).toContain('abolir');
    const ok = note({ cardTypes: ['recognition', 'production'], answerFr: "Il faut {{faire l'impasse sur}} ce point.", promptFr: "Il faut {{ne pas étudier}} ce point." });
    expect(rules(ok, nodeDicts())).not.toContain('prompt-level');
  });
  it('同牌组两条笔记的产出题面一样、答案不同：warn', () => {
    const a = note({ id: 'a', cardTypes: ['recognition', 'production'], answerFr: "Il faut {{faire l'impasse sur}} ça.", promptFr: 'Il faut {{ne pas étudier}} ça.' });
    const b = note({ id: 'b', lemma: 'sauter', sentence: 'Je {{saute}} ce chapitre.', cardTypes: ['recognition', 'production'], answerFr: 'Je {{saute}} ça.', promptFr: 'Je {{ne pas étudier}} ça.' });
    const idx = buildPromptIndex([a, b]);
    expect(rules(a, { promptIndex: idx })).toContain('prompt-dup');
  });
  it('待修：规则那一项可以换掉 / 去掉，手动标的留着', () => {
    const xs = checkNote(note({ etymology: null }));
    const f = withRuleFix('题面推不出', xs);
    expect(f).toBe('题面推不出；规则：认读卡缺词源');
    expect(withRuleFix(f, [])).toBe('题面推不出');
    expect(withRuleFix('规则：认读卡缺词源', [])).toBeUndefined();
  });
});

describe('编辑器', () => {
  it('标错部分拦保存；放行后能保存', () => {
    const bad = note({ sentence: "J'ai fait l'impasse {{sur}} ce chapitre." });
    expect(formErrors(fromNote(bad, 'list'), null).count).toBeGreaterThan(0);
    const d = { ...fromNote(bad, 'list'), qcAllow: ['mark', 'face'] };
    expect(formErrors(d, null).count).toBe(0);
  });
});

describe('导入关卡', () => {
  beforeEach(async () => { await clearAllLocalData(); await ensureDeck(); });

  async function pack(notes: Note[], reps = 0, interval = 0) {
    const b = await exportBundle();
    const deckId = b.decks[0].id;
    b.notes = notes.map((n) => ({ ...n, deckId }));
    b.cards = notes.map((n) => parseCard({ id: `c_${n.id}`, noteId: n.id, deckId, createdAt: STAMP, type: 'recognition', state: reps ? 'review' : 'new', due: STAMP, interval, ease: 2.5, reps, lapses: 0, updatedAt: STAMP }));
    return b;
  }

  it('新笔记：block 和 warn 都标待修，好的不动；提示里说明', async () => {
    const r = await importBundle(await pack([
      note({ id: 'good' }),
      note({ id: 'mark', sentence: "J'ai fait l'impasse {{sur}} ce chapitre." }),
      note({ id: 'etym', etymology: null }),
    ]), { gate: true });
    expect(r.gate?.flagged).toBe(2);
    expect((await db.notes.get('good'))!.fixme ?? null).toBeNull();
    expect((await db.notes.get('mark'))!.fixme).toContain('规则：');
    expect((await db.notes.get('etym'))!.fixme).toBe('规则：认读卡缺词源');
    expect(describeImport(r)).toContain('2 条没过质量规则');
  });

  it('复习过的笔记只看 block；成熟卡不查', async () => {
    await importBundle(await pack([note({ id: 'etym', etymology: null })], 3, 5), { gate: true });
    expect((await db.notes.get('etym'))!.fixme ?? null).toBeNull();
    await importBundle(await pack([note({ id: 'm', sentence: "J'ai fait l'impasse {{sur}} ce chapitre." })], 6, 30), { gate: true });
    expect((await db.notes.get('m'))!.fixme ?? null).toBeNull();
  });

  it('再导入修正后的版本：规则那一项自动去掉', async () => {
    await importBundle(await pack([note({ id: 'etym', etymology: null })]), { gate: true });
    // 修正包的修改时间比关卡标待修的时间晚（Claude 在导出之后做的包）
    const fixed = note({ id: 'etym', updatedAt: new Date(Date.now() + 60_000).toISOString() });
    await importBundle(await pack([fixed]), { gate: true });
    expect((await db.notes.get('etym'))!.fixme ?? null).toBeNull();
  });

  it('不带 gate 的导入（同步、恢复、体检）不动待修', async () => {
    await importBundle(await pack([note({ id: 'etym', etymology: null })]));
    expect((await db.notes.get('etym'))!.fixme ?? null).toBeNull();
  });
});
