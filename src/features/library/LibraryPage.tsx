import { useEffect, useMemo, useState } from 'react';
import { useCards, useDeckSettings, useDecks, useLogsSince, useMemories, useNotes } from '../../db/hooks';
import type { Memory } from '../../srs/fsrs';
import { findConfusables } from '../../srs/confusable';
import { suggestClusters } from '../../srs/clusterSuggest';
import { useWiktLinks } from '../../lib/wikt';
import { withSnapshot } from '../../db/snapshots';
import { Fr, useNoteFreqs } from '../FrText';
import { deleteNotes, groupContrast, mergeNotes, resetNotes, setSuspended, updateNotes } from '../../db/actions';
import { THEMES, noteOrigin, type Card, type Note, type NoteOrigin, type Theme } from '../../schema';
import { contentGaps, GAP_LABEL } from '../../schema/validate';
import { checkNote } from '../../quality/rules';
import { CONCEPT_LIST, isConcept } from '../../lib/concepts';
import { addDaysToDay, fromIso, noonIso, studyDay } from '../../lib/time';
import { isDue } from '../../srs/scheduler';
import { findDuplicates } from '../../srs/dups';
import { startCustom } from '../../srs/custom';
import { NoteDetail } from './NoteDetail';
import { usePrefs, setPrefs } from '../../ui/prefs';
import { Modal } from '../../ui/Modal';
import { toast } from '../../ui/toast';
import { isFrench, langLabel } from '../../ui/langs';
import { CardStats, Cues, renderSentence, SpeakBtn, TYPE_LABEL } from '../CardFace';
import { NoteEditor, ThemePicker } from '../NoteEditor';

const ORIGIN_SHORT: Record<NoteOrigin, string> = { mined: '挖矿', list: '词表', error: '错题' };
type Status = 'all' | 'new' | 'learning' | 'due' | 'leech' | 'suspended' | 'nosentence' | 'stable' | 'core' | 'needprod' | 'forgot' | 'lowease' | 'dup' | 'badprompt' | 'contrast' | 'confusable' | 'cluster' | 'missed' | 'fixme' | 'gaps';
// 后半部分是"分拣"用的筛选（改造方案 §6）：已稳定的保留；同源词选中后批量暂停；顽固卡补句子、加线索；核心词补产出卡
const STATUS: Array<[Status, string, string?]> = [
  ['all', '全部'], ['fixme', '⚑ 待修', '复习时点了 ⚑ 待修的卡（题面不唯一、看不懂、关联不对…）：改好后在编辑里点「已改好」；也可以导出交给 Claude 批量改'], ['gaps', '缺内容', '没有讲解（只有词源）、带介词却缺用法、中文意思不是中文开头、产出题面太长、还没有概念：每条后面列出缺什么'], ['due', '到期'], ['new', '新卡'], ['learning', '学习中'], ['suspended', '已暂停'],
  ['stable', '已稳定', '间隔超过 30 天且遗忘不超过 1 次'], ['leech', '待改造', '遗忘达到阈值，已自动暂停'],
  ['nosentence', '待补句子', '迁移来的旧卡，还没有例句'], ['core', '核心'], ['needprod', '待补产出', '核心词还没有产出卡'],
  // 弱项：在变成顽固卡之前先改句子、加线索
  ['forgot', '近 7 天忘过', '最近 7 个学习日里至少有一次评"忘了"'], ['lowease', '难记', '经常答困难或忘了的卡：FSRS 下难度 ≥ 7，SM-2 下倍率 < 2'],
  ['dup', '疑似重复', '单词、考查部分或整句相同，或例句高度相似；同组排在一起'],
  ['badprompt', '题面有误', '例句或卡面（每个轮换版本）的考查部分不是词条、或没把整个表达标进去；产出题的高亮没包住词条（词条的词露在高亮外）、高亮直接给出了答案；或辨析卡例句的空外面露出了答案线索（me suis、la / le、紧跟的介词）'],
  ['confusable', '可能易混', '意思相近（中文意思里有同一个不常见的词）、拼写只差一个字母，或 Wiktionnaire 里互为近音词 / 同音词；两两排在一起。选中后"设为易混组"，就会生成辨析卡'],
  ['contrast', '易混组', '已经设成易混组的笔记，同组排在一起'],
  ['cluster', '表达群', '填了表达群的笔记，同群排在一起；上面列出 Wiktionnaire 里互为同义词、还不在同一个群里的笔记，点一下并成一群'],
  ['missed', '群里没想起', '复习时在表达群里顺带回想、点了"没想起来"的笔记，最近的排前面'],
];
type Sort = 'created' | 'lapses' | 'ease' | 'due' | 'reviewed' | 'freq';
const SORTS: Array<[Sort, string]> = [['created', '最新添加'], ['lapses', '遗忘最多'], ['ease', '最难记'], ['due', '最早到期'], ['reviewed', '最近复习'], ['freq', '最常用']];
/** 一条笔记用于排序的值：取它最"差"的那张卡。FSRS 下"最难记"按难度，SM-2 下按倍率 */
function sortValue(cs: Card[], by: Sort, mem?: Map<string, Memory>): number {
  const live = cs.filter((c) => c.state !== 'new');
  if (by === 'lapses') return -Math.max(0, ...cs.map((c) => c.lapses));
  if (by === 'ease' && mem?.size) return live.length ? -Math.max(0, ...live.map((c) => mem.get(c.id)?.d ?? 0)) : Infinity;
  if (by === 'ease') return live.length ? Math.min(...live.map((c) => c.ease)) : Infinity;
  if (by === 'due') return live.length ? Math.min(...live.map((c) => fromIso(c.due))) : Infinity;
  if (by === 'reviewed') return -Math.max(0, ...cs.map((c) => (c.lastReviewedAt ? fromIso(c.lastReviewedAt) : 0)));
  return 0;
}
const PAGE_SIZES = [10, 30, 50, 100];
/** 词频显示：≥ 10 取整，否则一位小数 */
const fmtFreq = (f: number) => (f >= 10 ? String(Math.round(f)) : f.toFixed(1));

/** #/library?note=ID&edit=1 → 只显示这条笔记（从复习页跳过来） */
const readFocus = () => {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  return { note: q.get('note'), edit: q.get('edit') === '1' };
};

export function LibraryPage({ deckId }: { deckId: string }) {
  const s = useDeckSettings(deckId);
  const notes = useNotes();
  const cards = useCards();
  const decks = useDecks();
  const prefs = usePrefs();
  const [kw, setKw] = useState('');
  const [theme, setTheme] = useState<Theme | ''>('');
  const [origin, setOrigin] = useState<NoteOrigin | ''>('');
  const [status, setStatus] = useState<Status>('all');
  const [day, setDay] = useState('');
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Note | null>(null);
  const [batch, setBatch] = useState<null | 'theme' | 'deck' | 'date' | 'cluster' | 'topic' | 'delete'>(null);
  const [merging, setMerging] = useState(false);
  const [focus, setFocus] = useState(readFocus);
  const [sort, setSort] = useState<Sort>('created');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [study, setStudy] = useState(false);
  const since = s ? addDaysToDay(studyDay(Date.now(), s.dayStartHour), -6) : null;
  const recentLogs = useLogsSince(status === 'forgot' ? since : null);
  const forgotNotes = useMemo(() => new Set((recentLogs ?? []).filter((l) => l.rating === 1).map((l) => l.noteId)), [recentLogs]);
  const memories = useMemories(s);
  const freqs = useNoteFreqs();
  const fsrs = s?.scheduler === 'fsrs';
  // Wiktionnaire 索引（近音 / 同音 / 同义）：点到这两个筛选时才下载；没加载到时两处都和以前一样
  const wikt = useWiktLinks((status === 'confusable' || status === 'cluster') && !!s && isFrench(s.sourceLang));
  // 可能易混：笔记 → [排序号, 原因]，同一对排在一起
  const confusable = useMemo(() => {
    const m = new Map<string, [number, string]>();
    if (status !== 'confusable' || !notes) return m;
    findConfusables(notes.filter((n) => n.deckId === deckId), wikt).forEach((p, i) => {
      if (!m.has(p.a)) m.set(p.a, [i, p.reason]);
      if (!m.has(p.b)) m.set(p.b, [i + 0.5, p.reason]);
    });
    return m;
  }, [status, notes, deckId, wikt]);
  // 表达群建议：互为同义词、又不在同一个群里
  const clusterTips = useMemo(() => (status === 'cluster' && notes ? suggestClusters(notes.filter((n) => n.deckId === deckId), wikt) : []), [status, notes, deckId, wikt]);
  const dups = useMemo(() => (status === 'dup' && notes ? findDuplicates(notes.filter((n) => n.deckId === deckId)) : new Map<string, number>()), [status, notes, deckId]);
  useEffect(() => {
    const on = () => setFocus(readFocus());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  // 带 edit=1 进来时自动打开编辑；只打开一次，关掉后留在这条笔记上
  useEffect(() => {
    if (!focus.note || !focus.edit || !notes) return;
    const n = notes.find((x) => x.id === focus.note);
    if (n) setEditing(n);
    history.replaceState(null, '', `#/library?note=${encodeURIComponent(focus.note)}`);
    setFocus({ note: focus.note, edit: false });
  }, [focus, notes]);
  const clearFocus = () => {
    history.replaceState(null, '', '#/library');
    setFocus({ note: null, edit: false });
  };

  const cardsByNote = useMemo(() => {
    const m = new Map<string, Card[]>();
    for (const c of cards ?? []) { const arr = m.get(c.noteId); if (arr) arr.push(c); else m.set(c.noteId, [c]); }
    return m;
  }, [cards]);

  const list = useMemo(() => {
    if (!notes) return [];
    if (focus.note) return notes.filter((n) => n.id === focus.note);
    const now = Date.now();
    const k = kw.trim().toLowerCase();
    return notes
      .filter((n) => n.deckId === deckId)
      .filter((n) => !theme || n.tags.includes(theme))
      .filter((n) => !origin || noteOrigin(n) === origin)
      .filter((n) => !day || n.createdAt.slice(0, 10) === day)
      .filter((n) => !k || [n.lemma, n.sentence, n.meaningZh, n.meaningEn, n.source ?? '', n.cluster ?? '', ...(n.topics ?? []), ...(n.altSentences ?? [])].some((x) => x.toLowerCase().includes(k)))
      .filter((n) => {
        const cs = cardsByNote.get(n.id) ?? [];
        switch (status) {
          case 'all': return true;
          case 'new': return cs.some((c) => c.state === 'new');
          case 'learning': return cs.some((c) => c.state === 'learning' || c.state === 'relearning');
          case 'due': return cs.some((c) => !c.suspended && c.state !== 'new' && isDue(c, now, s?.dayStartHour ?? 4));
          case 'leech': return cs.some((c) => c.isLeech);
          case 'suspended': return cs.some((c) => c.suspended);
          case 'nosentence': return !n.sentence;
          case 'stable': return cs.length > 0 && cs.every((c) => c.state === 'review' && c.interval > 30 && c.lapses <= 1);
          case 'core': return n.layer === 'core';
          case 'needprod': return n.layer === 'core' && !cs.some((c) => c.type === 'production');
          case 'forgot': return forgotNotes.has(n.id);
          case 'lowease': return cs.some((c) => c.state !== 'new' && (fsrs && memories?.size ? (memories.get(c.id)?.d ?? 0) >= 7 : c.ease < 2));
          case 'contrast': return !!n.contrastGroup;
          case 'confusable': return confusable.has(n.id);
          case 'cluster': return !!n.cluster?.trim();
          case 'missed': return !!n.recallMisses?.length;
          case 'fixme': return !!n.fixme?.trim();
          case 'gaps': return contentGaps(n, isConcept).length > 0;
          case 'dup': return dups.has(n.id);
          case 'badprompt': return checkNote(n, { mates: n.contrastGroup ? notes.filter((x) => x.contrastGroup === n.contrastGroup && x.id !== n.id) : undefined }).some((x) => x.level === 'block' && x.rule !== 'structure');
        }
      })
      .sort((a, b) => {
        // 疑似重复：同组排在一起
        if (status === 'dup') { const d = dups.get(a.id)! - dups.get(b.id)!; if (d) return d; }
        if (status === 'confusable') { const d = confusable.get(a.id)![0] - confusable.get(b.id)![0]; if (d) return d; }
        if (status === 'cluster' && a.cluster !== b.cluster) return (a.cluster ?? '').localeCompare(b.cluster ?? '', 'zh');
        if (status === 'missed') { const x = a.recallMisses!.at(-1)!, y = b.recallMisses!.at(-1)!; if (x !== y) return x < y ? 1 : -1; }
        if (status === 'contrast' && a.contrastGroup !== b.contrastGroup) return (a.contrastGroup ?? '') < (b.contrastGroup ?? '') ? -1 : 1;
        if (sort === 'freq') { const d = (freqs?.get(b.id) ?? -1) - (freqs?.get(a.id) ?? -1); if (d) return d; }
        else if (sort !== 'created') {
          const d = sortValue(cardsByNote.get(a.id) ?? [], sort, memories) - sortValue(cardsByNote.get(b.id) ?? [], sort, memories);
          if (d) return d;
        }
        return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1;
      });
  }, [notes, deckId, theme, origin, day, kw, status, cardsByNote, focus.note, sort, forgotNotes, dups, confusable, memories, freqs, fsrs]);

  if (!s || !notes || !cards) return null;
  const pages = Math.max(1, Math.ceil(list.length / prefs.pageSize));
  const p = Math.min(page, pages - 1);
  const shown = list.slice(p * prefs.pageSize, (p + 1) * prefs.pageSize);
  const ids = [...sel];
  const toggle = (id: string) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const done = (msg: string) => { toast(msg); setSel(new Set()); setBatch(null); };
  const resetPage = () => setPage(0);

  return (
    <div className="page library">
      {focus.note && (
        <div className="focus-bar">
          <span className="muted small">只显示从复习页打开的这条笔记</span>
          <span className="grow" />
          <a className="pill" href="#/review">← 返回复习</a>
          <button type="button" className="pill" onClick={clearFocus}>显示全部</button>
        </div>
      )}
      <div className="filters">
        <input className="search" placeholder="搜索单词、句子、意思、出处…" value={kw} onChange={(e) => { setKw(e.target.value); resetPage(); }} />
        <select value={theme} onChange={(e) => { setTheme(e.target.value as Theme | ''); resetPage(); }}>
          <option value="">全部主题</option>
          {THEMES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={origin} title="挖矿卡：从自己输入里摘的；词表卡：批量导入的；错题卡：TCF 错题里抽出来的。没标过的按有没有填出处推断" onChange={(e) => { setOrigin(e.target.value as NoteOrigin | ''); resetPage(); }}>
          <option value="">全部来源</option>
          <option value="mined">挖矿卡</option>
          <option value="list">词表卡</option>
          <option value="error">错题卡</option>
        </select>
        <input type="date" value={day} onChange={(e) => { setDay(e.target.value); resetPage(); }} title="按创建日期筛选" />
        {day && <button type="button" className="pill" onClick={() => setDay('')}>✕</button>}
        <select value={sort} onChange={(e) => { setSort(e.target.value as Sort); resetPage(); }} title="排序（按这条笔记里最差的那张卡）">
          {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>
      <div className="toolbar">
        {STATUS.map(([k, label, tip]) => (
          <button key={k} type="button" title={tip} className={`pill${status === k ? ' is-on' : ''}`} onClick={() => { setStatus(k); resetPage(); }}>{label}</button>
        ))}
        <span className="grow" />
        <span className="muted small">{list.length} 条</span>
        <button type="button" className="pill is-on" disabled={!list.length} title="用当前筛选结果（或选中的笔记）开一轮自定义学习" onClick={() => setStudy(true)}>
          学这 {sel.size || list.length} 条
        </button>
      </div>
      <div className="toolbar">
        <button type="button" className={`pill${sel.size && sel.size === list.length ? ' is-on' : ''}`}
          onClick={() => setSel(sel.size === list.length ? new Set() : new Set(list.map((n) => n.id)))}>
          {sel.size ? `已选 ${sel.size}` : '全选'}
        </button>
        {sel.size > 0 && <button type="button" className="pill" onClick={() => setSel(new Set())}>✕</button>}
        <span className="muted small">显示</span>
        <button type="button" className={`pill${prefs.showT1 ? ' is-on' : ''}`} onClick={() => setPrefs({ showT1: !prefs.showT1 })}>{langLabel(s.targetLang1)}</button>
        <button type="button" className={`pill${prefs.showT2 ? ' is-on' : ''}`} onClick={() => setPrefs({ showT2: !prefs.showT2 })}>{langLabel(s.targetLang2)}</button>
      </div>
      {sel.size > 0 && (
        <div className="toolbar batch">
          <button type="button" className="pill" onClick={() => setBatch('theme')}>设主题</button>
          <button type="button" className="pill" onClick={() => setBatch('deck')}>移到牌组</button>
          <button type="button" className="pill" onClick={() => setBatch('date')}>改日期</button>
          <button type="button" className="pill" onClick={() => void setSuspended(ids, true).then(() => done(`已暂停 ${ids.length} 条`))}>暂停</button>
          <button type="button" className="pill" onClick={() => void setSuspended(ids, false).then(() => done(`已恢复 ${ids.length} 条`))}>恢复</button>
          <button type="button" className="pill" title="只改层级；产出卡要在编辑里补上中文意图和答案后勾选" onClick={() => void updateNotes(ids, () => ({ layer: 'core' })).then(() => done(`已设为核心 ${ids.length} 条`))}>设为核心</button>
          <button type="button" className="pill" onClick={() => void updateNotes(ids, () => ({ layer: 'mid' })).then(() => done(`已设为中频 ${ids.length} 条`))}>设为中频</button>
          <button type="button" className="pill" title="从自己输入里摘的：新卡额度按来源拆分时最新的先出" onClick={() => void updateNotes(ids, () => ({ origin: 'mined' })).then(() => done(`已设为挖矿 ${ids.length} 条`))}>设为挖矿</button>
          <button type="button" className="pill" title="批量导入的词表：按核心 → 中频慢慢消化" onClick={() => void updateNotes(ids, () => ({ origin: 'list' })).then(() => done(`已设为词表 ${ids.length} 条`))}>设为词表</button>
          <button type="button" className="pill" title="TCF 错题里抽出来的：新卡最先出" onClick={() => void updateNotes(ids, () => ({ origin: 'error' })).then(() => done(`已设为错题 ${ids.length} 条`))}>设为错题</button>
          {sel.size >= 2 && sel.size <= 5 && (
            <button type="button" className="pill" title="这几个词容易混：每条笔记生成一张辨析卡（看句子选用哪个词）。已经在别的易混组里的会整组并进来；没有带 {{…}} 例句的笔记跳过"
              onClick={() => void groupContrast(ids).then((k) => done(k ? `已设为易混组：${k} 条，各生成一张辨析卡` : '至少要两条带 {{…}} 例句的笔记'))}>设为易混组</button>
          )}
          <button type="button" className="pill" title="同一个意思的几种说法：复习其中一条时，背面顺带回想其他几条（答案遮住）" onClick={() => setBatch('cluster')}>设表达群</button>
          <button type="button" className="pill" title="给选中的笔记加一个概念（从概念表里选）：同概念的卡在背面「关联」里自动互相列出，只展示不考" onClick={() => setBatch('topic')}>加概念</button>
          {sel.size >= 2 && sel.size <= 6 && (
            <button type="button" className="pill" title="同一个词的同一个义项：合成一条笔记，其他搭配变成轮换例句、轮换题面和用法" onClick={() => setMerging(true)}>合并</button>
          )}
          <button type="button" className="pill" onClick={() => void withSnapshot('批量重置为新卡', () => resetNotes(ids)).then(() => done(`已重置 ${ids.length} 条为新卡`))}>重置为新卡</button>
          <button type="button" className="pill is-danger" onClick={() => setBatch('delete')}>删除</button>
        </div>
      )}

      {clusterTips.length > 0 && !focus.note && (
        <div className="cluster-tips">
          <span className="muted small" title="Wiktionnaire 里互为同义词、还不在同一个群里的笔记。只是建议：点一下才加入，之后可以在「设表达群」里改群名或移出">可以并成一群（{clusterTips.length}）</span>
          {clusterTips.slice(0, 12).map((t) => {
            const a = notes.find((n) => n.id === t.a)!, b = notes.find((n) => n.id === t.b)!;
            return (
              <button key={`${t.a}|${t.b}`} type="button" className="pill is-suggest" title={`${a.lemma}：${a.meaningZh}\n${b.lemma}：${b.meaningZh}`}
                onClick={() => void updateNotes(t.join, () => ({ cluster: t.cluster })).then(() => toast(`已放进表达群「${t.cluster}」：${t.join.map((id) => notes.find((n) => n.id === id)?.lemma).join(' / ')}`))}>
                <span lang="fr">{a.lemma} ≈ {b.lemma}</span> → {t.fresh ? '新群' : '群'}「{t.cluster}」
              </button>
            );
          })}
          {clusterTips.length > 12 && <span className="muted small">还有 {clusterTips.length - 12} 组，处理完上面的会接着出</span>}
        </div>
      )}

      <ul className="note-list">
        {shown.map((n) => {
          const cs = cardsByNote.get(n.id) ?? [];
          const card = cs.find((c) => c.type === 'recognition') ?? cs[0];
          const isSel = sel.has(n.id);
          const due = card && !card.suspended && card.state !== 'new' && isDue(card, Date.now(), s?.dayStartHour ?? 4);
          return (
            <li key={n.id} className={`note${isSel ? ' is-sel' : ''}${due ? ' is-due' : ''}`} data-lookup-source={n.lemma || undefined}
              onClick={(e) => { if (!(e.target as HTMLElement).closest('button,input,select,a,label') && !window.getSelection()?.toString()) toggle(n.id); }}>
              <input type="checkbox" checked={isSel} onChange={() => toggle(n.id)} aria-label="选择" />
              <div className="note-main">
                <div className="note-front">
                  <span><Fr>{n.sentence ? renderSentence(n.sentence) : n.lemma}</Fr></span>
                  <SpeakBtn text={n.sentence ? n.sentence.replace(/\{\{|\}\}/g, '') : n.lemma} lang={s.sourceLang} />
                </div>
                {(prefs.showT1 || prefs.showT2) && (
                  <div className="note-mean">
                    {prefs.showT1 && <span>{n.meaningZh}</span>}
                    {prefs.showT1 && prefs.showT2 && <span className="sep">/</span>}
                    {prefs.showT2 && <span className="t2">{n.meaningEn}</span>}
                  </div>
                )}
                {(prefs.showT1 || prefs.showT2) && <Cues note={n} />}
                <div className="note-meta">
                  {card && <CardStats card={card} s={s} mem={memories?.get(card.id) ?? null} />}
                  {n.fixme?.trim() && <span className="badge t-contrast" title="复习时标的待修问题">⚑ {n.fixme}</span>}
                  {freqs?.get(n.id) != null && <span className="badge" title="Lexique 词频：每百万词出现次数（短语取最不常用的词）">频 {fmtFreq(freqs.get(n.id)!)}</span>}
                  {n.contrastGroup && <span className="badge t-contrast" title="易混组">易混：{notes.filter((x) => x.contrastGroup === n.contrastGroup && x.id !== n.id).map((x) => x.lemma).join(' / ')}</span>}
                  {n.cluster?.trim() && <span className="badge" title="表达群：同一个意思的几种说法">群：{n.cluster}</span>}
                  {(n.topics ?? []).map((t) => <span key={t} className={`badge${isConcept(t) ? '' : ' t-contrast'}`} title={isConcept(t) ? '概念：同概念的卡自动互相关联' : '旧话题：不在概念表里，换成概念表里的概念'}>{isConcept(t) ? '概念' : '话题'}：{t}</span>)}
                  {status === 'gaps' && contentGaps(n, isConcept).map((g) => <span key={g} className="badge t-contrast">{GAP_LABEL[g]}</span>)}
                  {!!n.recallMisses?.length && <span className="badge t-contrast" title={`在表达群里没想起来：${n.recallMisses.join('、')}`}>没想起 ×{n.recallMisses.length}</span>}
                  {status === 'confusable' && confusable.get(n.id) && <span className="badge t-contrast">{confusable.get(n.id)![1]}</span>}
                  {n.tags.map((t) => <span key={t} className="badge is-theme">{t}</span>)}
                  {!n.sentence && <span className="badge">待补句子</span>}
                  {n.layer === 'core' && <span className="badge is-core">核心</span>}
                  <span className="badge" title={n.origin ? undefined : '没标过，按有没有填出处推断'}>{ORIGIN_SHORT[noteOrigin(n)]}{n.origin ? '' : '?'}</span>
                  {cs.filter((c) => c.type !== 'recognition').map((c) => <span key={c.id} className={`badge is-type t-${c.type}`}>{TYPE_LABEL[c.type]}</span>)}
                  {n.usedCount > 0 && <span className="badge" title="写作、口语里用上的次数">用上 {n.usedCount}</span>}
                  {dups.has(n.id) && <span className="badge is-dup" title="同组的笔记疑似重复，可以删掉或暂停其中一条">重复组 {dups.get(n.id)}</span>}
                </div>
                {open.has(n.id) && <NoteDetail noteId={n.id} cards={cs} s={s} />}
              </div>
              <div className="note-actions">
                <button type="button" className="icon" title={open.has(n.id) ? '收起' : '展开：每张卡的状态和复习历史'}
                  onClick={() => setOpen((x) => { const y = new Set(x); if (y.has(n.id)) y.delete(n.id); else y.add(n.id); return y; })}>{open.has(n.id) ? '▴' : '▾'}</button>
                <button type="button" className="icon" title="编辑" onClick={() => setEditing(n)}>✎</button>
                {card?.suspended
                  ? <button type="button" className="icon" title="恢复" onClick={() => void setSuspended([n.id], false)}>▶</button>
                  : <button type="button" className="icon" title="暂停" onClick={() => void setSuspended([n.id], true)}>⏸</button>}
                <button type="button" className="icon is-danger" title="删除" onClick={() => void deleteNotes([n.id]).then(() => toast('已删除'))}>🗑</button>
              </div>
            </li>
          );
        })}
      </ul>
      {list.length === 0 && <div className="empty"><p>{notes.some((n) => n.deckId === deckId) ? '没有符合条件的笔记' : '这个牌组还没有笔记'}</p></div>}

      <div className="pager">
        {PAGE_SIZES.map((n) => <button key={n} type="button" className={`pill${prefs.pageSize === n ? ' is-on' : ''}`} onClick={() => { setPrefs({ pageSize: n }); resetPage(); }}>{n}</button>)}
        {pages > 1 && (
          <span className="pages">
            <button type="button" className="pill" disabled={p === 0} onClick={() => setPage(p - 1)}>‹</button>
            <span className="muted small">{p + 1} / {pages}</span>
            <button type="button" className="pill" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>›</button>
          </span>
        )}
      </div>

      {editing && <NoteEditor note={editing} onClose={() => setEditing(null)} />}
      {study && <StudyDialog notes={sel.size ? list.filter((n) => sel.has(n.id)) : list} cardsByNote={cardsByNote} label={studyLabel(status, theme, kw, sel.size)} onClose={() => setStudy(false)} />}
      {merging && <MergeDialog notes={list.filter((n) => sel.has(n.id))} cardsByNote={cardsByNote} onClose={() => setMerging(false)} onMerge={async (keep, rest) => {
        const r = await withSnapshot('合并笔记', () => mergeNotes(keep, rest));
        setMerging(false); done(`已合并成一条${r.moved ? `，挪过来 ${r.moved} 张卡（复习记录保留）` : ''}`);
      }} />}
      {batch && <BatchDialog kind={batch} count={ids.length} decks={decks ?? []} clusters={batch === 'topic' ? CONCEPT_LIST : [...new Set(notes.map((n) => n.cluster?.trim()).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'zh'))} onClose={() => setBatch(null)} onApply={async (v) => {
        if (batch === 'theme') { await updateNotes(ids, () => ({ tags: v as Theme[] })); done(`已设置 ${ids.length} 条的主题`); }
        if (batch === 'deck') { await withSnapshot('批量移动牌组', () => updateNotes(ids, () => ({ deckId: v as string }))); done(`已移动 ${ids.length} 条`); }
        if (batch === 'date') { await updateNotes(ids, () => ({ createdAt: noonIso(v as string) })); done(`已修改 ${ids.length} 条的日期`); }
        if (batch === 'cluster') { const c = (v as string).trim(); await updateNotes(ids, () => ({ cluster: c || null })); done(c ? `已把 ${ids.length} 条放进表达群「${c}」` : `已把 ${ids.length} 条移出表达群`); }
        if (batch === 'topic') { const t = (v as string).trim(); if (t) { await updateNotes(ids, (n) => ({ topics: [...new Set([...(n.topics ?? []), t])] })); done(`已给 ${ids.length} 条加上概念「${t}」`); } }
        if (batch === 'delete') { await withSnapshot('批量删除', () => deleteNotes(ids)); done(`已删除 ${ids.length} 条`); }
      }} />}
    </div>
  );
}

function BatchDialog({ kind, count, decks, clusters = [], onClose, onApply }: {
  kind: 'theme' | 'deck' | 'date' | 'cluster' | 'topic' | 'delete'; count: number; decks: Array<{ id: string; name: string }>; clusters?: string[];
  onClose: () => void; onApply: (v: unknown) => Promise<void>;
}) {
  const [cluster, setCluster] = useState('');
  const [themes, setThemes] = useState<Theme[]>([]);
  const [deck, setDeck] = useState(decks[0]?.id ?? '');
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const title = { theme: '设置主题', deck: '移到牌组', date: '修改创建日期', cluster: '设为表达群', topic: '加概念', delete: '确认删除' }[kind];
  const value = { theme: themes, deck, date: day, cluster, topic: cluster, delete: null }[kind];
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button type="button" className="btn" onClick={onClose}>取消</button>
      <button type="button" className={`btn ${kind === 'delete' ? 'is-danger' : 'is-primary'}`} onClick={() => void onApply(value)}>确定</button>
    </>}>
      <p className="hint">对选中的 {count} 条笔记{kind === 'delete' ? '执行删除（复习日志保留，用于统计）。' : '生效：'}</p>
      {kind === 'theme' && <ThemePicker value={themes} onChange={setThemes} />}
      {kind === 'deck' && <select value={deck} onChange={(e) => setDeck(e.target.value)}>{decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
      {kind === 'cluster' && <>
        <input value={cluster} list="lib-clusters" autoFocus placeholder="群名，例如：说「很多」（留空 = 移出表达群）" onChange={(e) => setCluster(e.target.value)} />
        <datalist id="lib-clusters">{clusters.map((c) => <option key={c} value={c} />)}</datalist>
      </>}
      {kind === 'topic' && <>
        <input value={cluster} list="lib-topics" autoFocus placeholder="概念名，从概念表里选（已有的保留，这个加上去）" onChange={(e) => setCluster(e.target.value)} />
        <datalist id="lib-topics">{clusters.map((c) => <option key={c} value={c} />)}</datalist>
      </>}
      {kind === 'date' && <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />}
    </Modal>
  );
}

/** 合并：选保留哪一条（默认复习次数最多的），其余并进来 */
function MergeDialog({ notes, cardsByNote, onClose, onMerge }: {
  notes: Note[]; cardsByNote: Map<string, Card[]>; onClose: () => void; onMerge: (keep: string, rest: string[]) => Promise<void>;
}) {
  const reps = (n: Note) => (cardsByNote.get(n.id) ?? []).reduce((a, c) => a + c.reps, 0);
  const [keep, setKeep] = useState(() => [...notes].sort((a, b) => reps(b) - reps(a))[0]?.id ?? '');
  return (
    <Modal title="合并笔记" onClose={onClose} footer={<>
      <button type="button" className="btn" onClick={onClose}>取消</button>
      <button type="button" className="btn is-primary" disabled={!keep} onClick={() => void onMerge(keep, notes.filter((n) => n.id !== keep).map((n) => n.id))}>合并</button>
    </>}>
      <p className="hint">同一个词的同一个义项只留一条。保留的那条不变；其余几条的例句、产出题变成它的轮换版本，用法列进背面的用法区。
        保留的那条没有的卡型（比如产出卡），连卡带复习记录挪过来；其余的卡删除。合并后可以在编辑里把词条改成通用的写法（reconnaître qqch）。</p>
      <div className="merge-list">
        {notes.map((n) => (
          <label key={n.id} className={`merge-item${keep === n.id ? ' is-on' : ''}`}>
            <input type="radio" name="merge-keep" checked={keep === n.id} onChange={() => setKeep(n.id)} />
            <span><b lang="fr">{n.lemma}</b> <span className="muted">{n.meaningZh}</span><br /><span className="muted small">{(cardsByNote.get(n.id) ?? []).filter((c) => !c.deleted).map((c) => TYPE_LABEL[c.type]).join(' · ')} · 复习 {reps(n)} 次{keep === n.id ? ' · 保留' : ''}</span></span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

function studyLabel(status: Status, theme: string, kw: string, selected: number): string {
  if (selected) return `选中的 ${selected} 条`;
  const parts = [status !== 'all' ? STATUS.find(([k]) => k === status)?.[1] : '', theme, kw.trim() ? `"${kw.trim()}"` : ''].filter(Boolean);
  return parts.join(' · ') || '全部';
}

/** 开一轮自定义学习：选卡型、张数、顺序 */
function StudyDialog({ notes, cardsByNote, label, onClose }: { notes: Note[]; cardsByNote: Map<string, Card[]>; label: string; onClose: () => void }) {
  const [types, setTypes] = useState<Card['type'][]>(['recognition', 'production', 'cloze', 'contrast', 'paraphrase']);
  const [limit, setLimit] = useState('50');
  const [shuffle, setShuffle] = useState(true);
  const pool = notes.flatMap((n) => (cardsByNote.get(n.id) ?? []).filter((c) => !c.suspended && types.includes(c.type)));
  const max = Math.max(0, Math.floor(Number(limit)) || 0);
  const start = () => {
    const ids = pool.map((c) => c.id);
    if (shuffle) for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    const picked = max ? ids.slice(0, max) : ids;
    startCustom(label, picked);
    location.hash = '#/review';
  };
  const n = max ? Math.min(max, pool.length) : pool.length;
  return (
    <Modal title="自定义学习" onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>取消</button><button type="button" className="btn is-primary" disabled={!n} onClick={start}>开始（{n} 张）</button></>}>
      <p className="hint">范围：{label}，{notes.length} 条笔记、{pool.length} 张卡（不含已暂停）。</p>
      <div className="field"><span className="field-label">卡型</span>
        <div className="chips">
          {(['recognition', 'production', 'cloze', 'contrast', 'paraphrase'] as const).map((t) => (
            <button key={t} type="button" className={`chip${types.includes(t) ? ' is-on' : ''}`} aria-pressed={types.includes(t)}
              onClick={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])}>{TYPE_LABEL[t]}</button>
          ))}
        </div>
      </div>
      <div className="row">
        <label className="field" style={{ maxWidth: '10rem' }}><span className="field-label">最多几张（0 = 全部）</span>
          <input type="number" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} /></label>
        <label className="toggle"><input type="checkbox" checked={shuffle} onChange={(e) => setShuffle(e.target.checked)} /><span>打乱顺序</span></label>
      </div>
      <p className="muted small">本来就到期的卡照常调度并记入复习；没到期的卡和新卡只练习，不改变复习安排。忘了 → 隔 3 张再出，困难 → 本轮最后，良好 / 容易 → 本轮完成。</p>
    </Modal>
  );
}
