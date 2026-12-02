// 加卡助手：词源压缩、概念候选
import { describe, expect, it } from 'vitest';
import { condenseEtym } from '../src/lib/etymShort';
import { suggestConcepts } from '../src/lib/conceptSuggest';
import type { WiktIndex } from '../src/lib/wikt';

describe('词源压缩', () => {
  it.each([
    ['Dérivé de ménage, avec le suffixe -er, en ancien français mainagier.', 'ménage + -er'],
    ['Motdérivé de lipide, avec le préfixe hyper- et le suffixe -émie.', 'hyper- + lipide + -émie'],
    ['Composé de arrière et de pensée.', 'arrière + pensée'],
    ['Du latin albus (« blanc »), à cause de la couleur argentée.', '拉丁语 albus「blanc」'],
    ['Emprunté au latin persecutio, dérivé de persequi « poursuivre ».', '借自拉丁语 persecutio'],
    ['Participe présent adjectivé de appauvrir.', 'appauvrir 的现在分词转形容词'],
    ['De l’ancien français buc , du latin médiéval buccus (attesté au VIᵉ) (« loi salique »).', '古法语 buc'],
    ['De célibat et du suffixe -aire.', 'célibat + -aire'],
    ['Origine inconnue.', '来源不明'],
  ])('%s', (raw, want) => expect(condenseEtym(raw)).toBe(want));
  it('认不出的不硬给', () => {
    expect(condenseEtym('→ voir stylo bille.')).toBeNull();
    expect(condenseEtym('Produit d’une actinobactérie baptisée Streptomyces aureofaciens, cet antibiotique a été nommé.')).toBeNull();
    expect(condenseEtym(null)).toBeNull();
  });
});

describe('概念候选', () => {
  const notes = [
    { id: 'a', lemma: 'furieux', meaningZh: '狂怒的', topics: ['愤怒'], cluster: null, deleted: false },
    { id: 'b', lemma: 'reprocher', meaningZh: '责备，指责', topics: ['批评指责'], cluster: null, deleted: false },
    { id: 'c', lemma: 'se réjouir', meaningZh: '感到高兴', topics: ['高兴庆幸'], cluster: null, deleted: false },
  ];
  const wikt: WiktIndex = new Map([['enragé', { paronyms: [], homophones: [], synonyms: ['furieux'], family: [] }]]);
  it('同义词带来概念', () => {
    expect(suggestConcepts({ lemma: 'enragé', meaningZh: '暴怒的', cluster: null }, notes, { wikt })[0].concept).toBe('愤怒');
  });
  it('中文意思里的词', () => {
    const xs = suggestConcepts({ lemma: 'blâmer', meaningZh: '批评、指责某人', cluster: null }, notes, {});
    expect(xs[0].concept).toBe('批评指责');
  });
  it('什么线索都没有时不硬给', () => {
    expect(suggestConcepts({ lemma: 'xyz', meaningZh: '', cluster: null }, notes, {})).toEqual([]);
  });
});
