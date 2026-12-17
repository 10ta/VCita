import { describe, it, expect } from 'vitest';
import { journalExport, journalTargets, lemmaKeys, usesLemma } from '../src/lib/journal';

describe('journal', () => {
  it('lemmaKeys keeps content words only', () => {
    expect(lemmaKeys('soutenir qqn / qqch (≠ supporter)')).toEqual(['soutenir']);
    expect(lemmaKeys('vanter les mérites de qqch')).toEqual(['vanter', 'merites']);
    expect(lemmaKeys('être favorable à qqch')).toEqual(['favorable']);
    expect(lemmaKeys('au lieu de + inf. (≠ à la place de + nom)')).toEqual(['lieu']);
  });
  it('usesLemma matches conjugated and inflected forms', () => {
    expect(usesLemma('Mes parents m\'ont soutenu pendant mes études.', 'soutenir qqn / qqch (≠ supporter)')).toBe(true);
    expect(usesLemma('Elle vante toujours les mérites du vélo.', 'vanter les mérites de qqch')).toBe(true);
    expect(usesLemma('Elle vante toujours son vélo.', 'vanter les mérites de qqch')).toBe(false);
    expect(usesLemma('Je suis plutôt favorable aux animaux au bureau.', 'être favorable à qqch')).toBe(true);
    expect(usesLemma('Je suis contre.', 'être favorable à qqch')).toBe(false);
    expect(usesLemma('On a instauré une taxe.', 'instaurer')).toBe(true);
  });
  it('journalTargets puts the hardest first and skips implicit logs', () => {
    const t = journalTargets([
      { noteId: 'a', rating: 3 }, { noteId: 'b', rating: 1 }, { noteId: 'a', rating: 2 }, { noteId: 'c', rating: 1, implicit: true },
    ]);
    expect(t).toEqual(['b', 'a']);
  });
  it('journalExport lists the target and used expressions', () => {
    const s = journalExport('2026-12-17', ' Bonjour. ', ['x', 'y'], ['x']);
    expect(s).toContain('Journal du 2026-12-17\n\nBonjour.\n');
    expect(s).toContain('Expressions visées : x ; y');
    expect(s).toContain('Utilisées : x');
  });
});
