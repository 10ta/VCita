// 今晚写几句：用今天复习过的表达写自己今天的事。表达挂上自己的场景，比再刷一遍卡更容易在要说话时想起来
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { bumpUsed } from '../../db/actions';
import { useNotes, useSettings } from '../../db/hooks';
import { addDaysToDay, studyDay } from '../../lib/time';
import { journalExport, journalTargets, usesLemma } from '../../lib/journal';
import { choiceLabel } from '../../schema/validate';
import { useNow } from '../../ui/hooks';
import { toast } from '../../ui/toast';

const draftKey = (day: string) => `vcita.journal.${day}`;
const bumpedKey = (day: string) => `vcita.journal.bumped.${day}`;
const readSet = (k: string) => { try { return new Set<string>(JSON.parse(localStorage.getItem(k) ?? '[]')); } catch { return new Set<string>(); } };

export function JournalPage({ deckId }: { deckId: string }) {
  const s = useSettings();
  const notes = useNotes();
  const [now] = useNow(60_000);
  const day = s ? studyDay(now, s.dayStartHour) : null;
  // 今天还没复习时退回最近 3 天
  const logs = useLiveQuery(async () => (day ? db.logs.where('day').aboveOrEqual(addDaysToDay(day, -2)).toArray() : []), [day]);
  const [text, setText] = useState('');
  const [manual, setManual] = useState<Record<string, boolean>>({});
  const [bumped, setBumped] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!day) return;
    setText(localStorage.getItem(draftKey(day)) ?? '');
    setBumped(readSet(bumpedKey(day)));
    setManual({});
  }, [day]);
  useEffect(() => { if (day) localStorage.setItem(draftKey(day), text); }, [day, text]);

  const byId = useMemo(() => new Map((notes ?? []).filter((n) => n.deckId === deckId).map((n) => [n.id, n])), [notes, deckId]);
  const { targets, fromToday } = useMemo(() => {
    const live = (logs ?? []).filter((l) => !l.deleted && byId.has(l.noteId));
    const today = live.filter((l) => l.day === day);
    const ids = journalTargets(today.length ? today : live);
    return { targets: ids.map((id) => byId.get(id)!).filter(Boolean), fromToday: today.length > 0 };
  }, [logs, byId, day]);

  if (!s || !day || !notes || !logs) return null;
  const isUsed = (id: string, lemma: string) => manual[id] ?? usesLemma(text, lemma);
  const used = targets.filter((n) => isUsed(n.id, n.lemma));
  const toBump = used.filter((n) => !bumped.has(n.id));

  const record = async () => {
    for (const n of toBump) await bumpUsed(n.id);
    const next = new Set([...bumped, ...toBump.map((n) => n.id)]);
    localStorage.setItem(bumpedKey(day), JSON.stringify([...next]));
    setBumped(next);
    toast(`记下了：${toBump.length} 个表达各「用上 +1」`);
  };
  const copy = async () => {
    const out = journalExport(day, text, targets.map((n) => choiceLabel(n.lemma)), used.map((n) => choiceLabel(n.lemma)));
    try { await navigator.clipboard.writeText(out); toast('已复制，发给 Claude 批改'); } catch { toast('复制失败：浏览器不允许访问剪贴板'); }
  };

  return (
    <div className="page journal-page">
      <section>
        <h2>今晚写几句 <small className="muted">{day}</small></h2>
        <p className="hint">
          从下面挑 3 个表达，用法语写 5 句<b>今天自己发生的事</b>。先在脑子里看到那个画面，再写整句；想不出地道说法就用简单的，
          <b>不要逐词翻译中文</b>。写完点「复制给 Claude 批改」，粘贴发过去。
        </p>
        {!targets.length
          ? <p className="hint">最近 3 天没有复习记录：先去复习几张卡再来。</p>
          : (
            <>
              <p className="muted small">{fromToday ? '今天复习过的表达（答得最吃力的在前）' : '今天还没复习，先用最近 3 天的'} · 写到了会变亮，没认出来可以点一下手动标记</p>
              <div className="journal-targets">
                {targets.map((n) => {
                  const on = isUsed(n.id, n.lemma);
                  return (
                    <button key={n.id} type="button" className={`chip${on ? ' is-on' : ''}`} title={n.meaningZh}
                      onClick={() => setManual((m) => ({ ...m, [n.id]: !on }))}>
                      {choiceLabel(n.lemma)}{bumped.has(n.id) ? ' ✓' : ''}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        <textarea className="journal-text" rows={9} value={text} onChange={(e) => setText(e.target.value)}
          placeholder="Ce soir, ..." spellCheck lang="fr" />
        <div className="journal-actions">
          <button type="button" className="pill" disabled={!toBump.length} onClick={() => void record()}
            title="给写到的表达各记一次「用上了」（同一天同一个表达只记一次）">记录用上了（{toBump.length}）</button>
          <button type="button" className="pill" disabled={!text.trim()} onClick={() => void copy()}>复制给 Claude 批改</button>
          <span className="muted small">已用上 {used.length} / 目标 3</span>
        </div>
      </section>
    </div>
  );
}
