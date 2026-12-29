import { describe, expect, it } from 'vitest';
import { cardView, pickIntent, pickSentence, recognitionFront } from '../src/features/CardFace';
import { SettingsSchema } from '../src/schema';
import { NoteV2 } from '../src/schema/v2';
import { toIso } from '../src/lib/time';

const S = SettingsSchema.parse({ updatedAt: toIso(0) });
const L: [string, string, string] = ['Français', '中文', 'English'];
const note = (over = {}) => NoteV2.parse({
  id: 'n', updatedAt: toIso(0), deckId: 'd', createdAt: toIso(0), sentence: 'A {{x}}.', meaningZh: '义',
  cardTypes: ['recognition', 'cloze', 'production'], intentZh: '意图1', answerFr: 'R1', hint: 'h1', ...over,
});

describe('例句 / 产出场景轮换', () => {
  it('没有备用时始终是主句、主意图（旧数据不受影响）', () => {
    const n = note();
    expect([0, 1, 5].map((v) => pickSentence(n, 'recognition', v))).toEqual(['A {{x}}.', 'A {{x}}.', 'A {{x}}.']);
    expect(pickIntent(n, 3).intentZh).toBe('意图1');
  });
  it('按复习次数轮换；没标 {{…}} 的备用句被忽略；挖空优先用挖空例句', () => {
    const n = note({ altSentences: ['B {{x}}.', 'sans marque', 'C {{x}}.'], clozeSentence: 'Z {{x}}.' });
    expect([0, 1, 2, 3].map((v) => pickSentence(n, 'recognition', v))).toEqual(['A {{x}}.', 'B {{x}}.', 'C {{x}}.', 'A {{x}}.']);
    expect([0, 1].map((v) => pickSentence(n, 'cloze', v))).toEqual(['Z {{x}}.', 'B {{x}}.']);
  });
  it('产出卡：意图、答案、提示成套轮换', () => {
    const n = note({ altIntents: [{ intentZh: '意图2', answerFr: 'R2' }] });
    const v1 = cardView('production', n, S, L, 1);
    expect([v1.question.text, v1.answers[0].text, v1.hint]).toEqual(['意图2', 'R2', null]);
    const v2 = cardView('production', n, S, L, 2);
    expect([v2.question.text, v2.answers[0].text, v2.hint]).toEqual(['意图1', 'R1', 'h1']);
  });
});

describe('内联提示与听力认读', () => {
  it('{{答案::提示}}：认读只显示答案，挖空横线显示提示，朗读只读答案', async () => {
    const { plainSentence } = await import('../src/features/CardFace');
    const { clozeTarget } = await import('../src/schema/validate');
    expect(plainSentence('Les prix ont {{dégringolé::dégringoler · 复合过去时}}.')).toBe('Les prix ont dégringolé.');
    expect(clozeTarget('Les prix ont {{dégringolé::dégringoler}}.')).toBe('dégringolé');
    const n = note({ altSentences: ['Les prix ont {{dégringolé::暴跌（复合过去时）}}.'] });
    const v = cardView('cloze', n, S, L, 1);
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { createElement, Fragment } = await import('react');
    const html = renderToStaticMarkup(createElement(Fragment, null, v.question.text));
    expect(/<span class="blank has-hint">([^<]*)<\/span>/.exec(html)?.[1]).toBe('[暴跌（复合过去时）]');
    // 句末标点和横线粘在一起
    expect(html).toContain('<span class="nowrap"><span class="blank has-hint">[暴跌（复合过去时）]</span>.</span>');
    expect(v.hint).toBeNull();
  });
  it('听力认读：题面没有文字，有朗读内容；答案是句子和两个翻译', () => {
    const v = cardView('recognition', note(), S, L, 0, 'listen');
    expect([v.listen, v.question.text, v.question.speakText, v.answers.length]).toEqual([true, '', 'A x.', 3]);
    expect(cardView('production', note(), S, L, 0, 'listen').listen).toBeUndefined();
  });
  it('认读遮字：正反面和听力卡一样，但不算听力卡；只作用于认读卡', () => {
    const { listen, ...asListen } = cardView('recognition', note(), S, L, 0, 'listen');
    const m = cardView('recognition', note(), S, L, 0, 'mask');
    expect(listen).toBe(true);
    expect(m).toEqual(asListen);
    expect(m.masked).toBe(true);
    expect(m.listen).toBeUndefined();
    expect(cardView('recognition', note(), S, L).masked).toBeUndefined();
    for (const t of ['production', 'cloze', 'contrast', 'paraphrase'] as const) expect(cardView(t, note(), S, L, 0, 'mask').masked).toBeUndefined();
  });
  it('认读卡用哪种正面：听力卡优先，范围以外才看认读遮字', () => {
    const f = (layer: 'core' | 'mid', listenCards: 'off' | 'core' | 'all', maskRecognition: boolean) => recognitionFront({ layer }, { listenCards, maskRecognition });
    expect([f('core', 'core', false), f('mid', 'core', false)]).toEqual(['listen', 'text']);
    expect([f('core', 'core', true), f('mid', 'core', true)]).toEqual(['listen', 'mask']);
    expect([f('core', 'off', true), f('mid', 'off', true)]).toEqual(['mask', 'mask']);
    expect([f('mid', 'all', true), f('mid', 'all', false), f('core', 'off', false)]).toEqual(['listen', 'listen', 'text']);
  });
  it('只挖词条里一个小词的备用例句（faire l\'impasse {{sur}}）只给挖空卡：认读 / 听力 / 辨析卡不轮到它', () => {
    const n = note({
      lemma: "faire l'impasse sur qqch", sentence: "J'ai {{fait l'impasse sur}} le dernier chapitre.",
      altSentences: ["Faute de temps, j'ai décidé de faire l'impasse {{sur}} la grammaire avant le test.", "On ne peut pas {{faire l'impasse sur}} la sécurité."],
    });
    expect([0, 1, 2].map((v) => pickSentence(n, 'recognition', v))).toEqual([n.sentence, n.altSentences[1], n.sentence]);
    expect([0, 1, 2].map((v) => pickSentence(n, 'cloze', v))).toEqual([n.sentence, n.altSentences[0], n.altSentences[1]]);
    const listen = cardView('recognition', n, S, L, 1, 'listen');
    expect(listen.answers[0].speakText).toBe("On ne peut pas faire l'impasse sur la sécurité.");
  });
});
