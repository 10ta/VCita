// 加卡时查 Wiktionnaire：列出各义项的法语释义（机翻成中文）和词典里的例句。
// 点「用这个意思」填进意思和义项，点「用作例句」加一句例句（表达自动标出）。要联网；结果缓存在本机。
import { useState } from 'react';
import { lookupWiktionnaire, translateSenses, type DictResult } from '../../lib/dictionary';
import { headWord } from '../../lib/headword';

interface Props {
  lemma: string;
  sl: string;
  tl: string;
  onMeaning: (zh: string, def: string) => void;
  onExample: (fr: string) => void;
}

export function SenseLookup({ lemma, sl, tl, onMeaning, onExample }: Props) {
  const [state, setState] = useState<{ key: string; r: DictResult | null; zh: string[] | null } | 'loading' | null>(null);
  const key = lemma.trim();
  if (!key) return null;
  const run = async () => {
    setState('loading');
    try {
      const r = await lookupWiktionnaire([key, headWord(key)].filter(Boolean));
      const senses = r?.entries.flatMap((e) => e.senses).slice(0, 8) ?? [];
      const t = senses.length ? await translateSenses(senses.map((x) => x.def), sl, tl) : { lines: null };
      setState({ key, r, zh: t.lines });
    } catch {
      setState({ key, r: null, zh: null });
    }
  };
  const res = state && state !== 'loading' && state.key === key ? state : null;
  const senses = res?.r?.entries.flatMap((e) => e.senses.map((x) => ({ ...x, pos: e.pos }))).slice(0, 8) ?? [];
  return (
    <div className="nf-senses">
      {!res && (
        <button type="button" className="pill" disabled={state === 'loading'} onClick={() => void run()}
          title="查法语维基词典：各个义项的释义和例句，点一下填进来">{state === 'loading' ? '查询中…' : '查义项和例句（Wiktionnaire）'}</button>
      )}
      {res && !senses.length && <p className="muted small">Wiktionnaire 里没查到「{key}」。多词表达可以试试只写核心词。</p>}
      {res && senses.length > 0 && (
        <ol className="nf-sense-list">
          <li className="muted small">Wiktionnaire · {res.r!.title}</li>
          {senses.map((x, i) => (
            <li key={i}>
              <span className="muted small">{x.pos}</span>{' '}
              <span lang="fr">{x.def}</span>
              {res.zh?.[i] && <span className="nf-sense-zh"> → {res.zh[i]}</span>}
              <span className="row">
                {res.zh?.[i] && <button type="button" className="pill nf-cand" onClick={() => onMeaning(res.zh![i], x.def)}>用这个意思</button>}
                {x.example && <button type="button" className="pill nf-cand" lang="fr" title={x.example} onClick={() => onExample(x.example!)}>用作例句：{x.example.length > 50 ? `${x.example.slice(0, 50)}…` : x.example}</button>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
