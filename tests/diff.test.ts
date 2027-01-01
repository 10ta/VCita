import { describe, expect, it } from 'vitest';
import { diffWords, expectedRange, isPerfect, pickReference, summarize, tokens } from '../src/lib/diff';

describe('产出卡逐词对照', () => {
  it('分词：省音单独成词，弯撇号统一', () => {
    expect(tokens("J’ai écopé d'une amende.")).toEqual(["J'", 'ai', 'écopé', "d'", 'une', 'amende', '.']);
  });
  it('全对（大小写不算）', () => {
    const ops = diffWords('écopé d’une amende', "Écopé d'une amende");
    expect(ops.every((o) => o.op === 'same')).toBe(true);
    expect(summarize(ops).total).toBe(0);
  });
  it('重音、阴阳性、其他错误分开标', () => {
    const ops = diffWords('ecope d un amende', "écopé d'une amende");
    expect(ops).toContainEqual({ op: 'sub', typed: 'ecope', expected: 'écopé', kind: 'accent' });
    const g = diffWords('un amende', 'une amende');
    expect(g).toContainEqual({ op: 'sub', typed: 'un', expected: 'une', kind: 'gender' });
    expect(diffWords('une belle voiture', 'une beau voiture')[1]).toMatchObject({ op: 'sub', kind: 'gender' });
    expect(diffWords('reçu une amende', 'écopé une amende')[0]).toMatchObject({ op: 'sub', kind: 'word' });
    expect(summarize(diffWords('ecope un amende', "écopé d'une amende"))).toMatchObject({ accent: 1 });
  });
  it('漏写、多写', () => {
    expect(diffWords('une amende', "d'une amende")).toEqual([{ op: 'missing', expected: "d'" }, { op: 'same', text: 'une' }, { op: 'same', text: 'amende' }]);
    expect(diffWords('une grosse amende', 'une amende')).toContainEqual({ op: 'extra', typed: 'grosse' });
  });
  it('只写了要换的部分就只和高亮比，写了整句就和整句比', () => {
    const ans = "J'ai {{écopé d'une amende}} pour stationnement.";
    expect(pickReference("écopé d'une amende", ans)).toEqual({ ref: "écopé d'une amende", whole: false });
    expect(pickReference("J'ai écopé d'une amende pour stationnement", ans).whole).toBe(true);
  });
  it('词不和标点配对', () => {
    const ops = diffWords('mecontente un client', 'déplaire.');
    expect(ops).toContainEqual({ op: 'sub', typed: 'mecontente', expected: 'déplaire', kind: 'word' });
    expect(ops).toContainEqual({ op: 'missing', expected: '.' });
    expect(ops.some((o) => o.op === 'sub' && o.expected === '.')).toBe(false);
  });
});

describe('只考题面高亮要换的部分', () => {
  const p = "Quand j'ai posé ma question, il m'a répondu {{d'un air supérieur}}.";
  const a = "Quand j'ai posé ma question, il {{m'a répondu d'un ton méprisant}}.";
  const core = (q: string, x: string) => { const r = expectedRange(q, x)!; return x.replace(/[{}]/g, '').slice(r.start, r.end); };
  it('答案高亮里题面已经写出来的词不用再写', () => {
    expect(core(p, a)).toBe("d'un ton méprisant");
    expect(summarize(diffWords("d'un ton méprisant", pickReference("d'un ton méprisant", a, p).ref)).total).toBe(0);
    expect(core('Je dois {{partir}}.', 'Je dois {{m’en aller}}.')).toBe('m’en aller');
    expect(expectedRange(null, a)).toBeNull();
  });
  it('要写的部分、整个高亮、整句都算全对；错一个重音、漏一个介词不算', () => {
    for (const t of ["d'un ton méprisant", "m'a répondu d'un ton méprisant", "Quand j'ai posé ma question, il m'a répondu d'un ton méprisant", "D’un ton méprisant."]) expect(isPerfect(t, a, p), t).toBe(true);
    for (const t of ["d'un ton meprisant", 'un ton méprisant', 'ton méprisant', '', '.']) expect(isPerfect(t, a, p), t).toBe(false);
  });
  it('搭档词两边一样时，只写要换的那几个词：对照算对，但不算全对', () => {
    const q = "Ils suivent l'actualité {{grâce aux réseaux sociaux}}.", x = "Ils suivent l'actualité {{par le biais des réseaux sociaux}}.";
    expect(pickReference('par le biais des', x, q).ref).toBe('par le biais des');
    expect(isPerfect('par le biais des', x, q)).toBe(false);
    expect(isPerfect('par le biais des réseaux sociaux', x, q)).toBe(true);
  });
  it('只有中文意图的题要写整句', () => {
    expect(isPerfect('ma lettre', 'Voici {{ma lettre}}.', null)).toBe(false);
    expect(isPerfect('voici ma lettre', 'Voici {{ma lettre}}.', null)).toBe(true);
  });
});
