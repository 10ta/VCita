// 复习页的小部件：评分按钮、作答对照、词频、我写过、待修、任务条、新卡说明（从 ReviewPage 拆出来）
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { fixItems } from '../../quality/rules';
import { updateNote } from '../../db/actions';
import type { Rating } from '../../srs/scheduler';
import { toast } from '../../ui/toast';
import { useNarrow } from '../../ui/hooks';
import { TYPE_LABEL } from '../CardFace';
import { Fr } from '../FrText';
import { diffWords, pickReference, summarize, type DiffOp } from '../../lib/diff';
import type { Card, Note } from '../../schema';

export const GRADE_GENERIC: Record<Rating, string> = { 1: '没想起来', 2: '想起来但很吃力', 3: '正常想起', 4: '毫不费力' };

/**
 * 评分按钮：鼠标停 0.35 秒才显示评分标准，离开或按下立即消失。提示不接收鼠标事件，不会挡住第一次点击；
 * 手指点按不显示（标准在 ? 说明 → 复习 → 评分里）
 */
export function GradeButton({ cls, label, r, when, tip, onPick }: { cls: string; label: string; r: Rating; when: string; tip: string; onPick: () => void }) {
  const [show, setShow] = useState(false);
  const timer = useRef(0);
  const hide = () => { window.clearTimeout(timer.current); setShow(false); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button type="button" className={`grade ${cls}`} onClick={onPick}
      onPointerEnter={(e) => { if (e.pointerType !== 'mouse' || !tip) return; window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setShow(true), 350); }}
      onPointerLeave={hide} onPointerDown={hide}>
      <b>{label}</b>
      {when && <small>{when}</small>}
      <kbd>{r}</kbd>
      {show && <span className="grade-tip" role="tooltip">{tip}</span>}
    </button>
  );
}

/** 评分按钮上的标准：哪种情况按哪个键。听力卡看了上下文 / 文字以后标准跟着变 */
export function gradeCriterion(kind: Card['type'] | 'listen', r: Rating, peek: 0 | 1 | 2 = 0): string {
  const T: Partial<Record<Card['type'] | 'listen', Partial<Record<Rating, string>>>> = {
    listen: { 1: peek === 2 ? '看了文字才懂' : '听不出来', 2: peek === 1 ? '看了上下文才懂' : '2–3 秒才听懂' },
    production: { 1: '看了答案觉得陌生', 2: '形式错、靠逐词翻译中文才拼出来，或答了别的对说法（再点 ⚑ 题面不唯一）' },
    contrast: { 1: '选错', 2: '选对但靠猜', 3: '选对、说得出为什么' },
    frame: { 1: '想不起句框', 2: '只错小词或配合' },
    apply: { 1: '写不出来', 2: '语法锁有错', 3: '句框和语法锁都对' },
    paraphrase: { 1: '说反或说不出', 2: '漏了否定 / 情态', 3: '和正确选项一致' },
  };
  return T[kind]?.[r] ?? '';
}

const opText = (o: DiffOp) => (o.op === 'same' ? o.text : o.op === 'extra' ? o.typed : o.expected);

/** 自己写的和标准答案逐词对照：绿 = 一样；删除线 = 你写的；下划线 = 答案；重音、阴阳性单独标出 */
export function TypedDiff({ typed, answerFr, promptFr, note }: { typed: string; answerFr: string; promptFr?: string | null; note?: Note | null }) {
  const { ref, whole } = pickReference(typed, answerFr, promptFr);
  const ops = diffWords(typed, ref);
  const sum = summarize(ops);
  const KIND = { accent: '重音', gender: '阴阳性', small: '小词', word: '' } as const;
  const smallLine = sum.small ? `介词错（产出：${sum.smallPairs.join('，')}）` : '';
  const flagged = !!note && fixItems(note.fixme).includes(smallLine);
  return (
    <div className="typed">
      <div className="typed-line">
        <span className="muted small">你写的{whole ? '' : '（对照高亮部分）'}：</span>
        {ops.map((o, i) => {
          // 句号、逗号前和 d' / l' 后不空格
          const sp = i === 0 || /^[.,)…]$/.test(opText(o)) || /['(]$/.test(opText(ops[i - 1])) ? '' : ' ';
          if (o.op === 'same') return <span key={i}>{sp}<span className="d-same">{o.text}</span></span>;
          if (o.op === 'extra') return <span key={i}>{sp}<del className="d-del" title="多写的">{o.typed}</del></span>;
          if (o.op === 'missing') return <span key={i}>{sp}<ins className="d-ins" title="漏写的">{o.expected}</ins></span>;
          return (
            <span key={i}>{sp}<span className={`d-sub is-${o.kind}`}><del>{o.typed}</del><ins>{o.expected}</ins>{KIND[o.kind] && <sup>{KIND[o.kind]}</sup>}</span></span>
          );
        })}
      </div>
      <div className={`small ${sum.total ? 'muted' : 'green'}`}>
        {sum.total === 0 ? '✓ 和答案一样' : `${sum.total} 处不同${sum.accent ? ` · 重音 ${sum.accent}` : ''}${sum.gender ? ` · 阴阳性 ${sum.gender}` : ''}${sum.small ? ` · 介词 / 小词 ${sum.small}` : ''}${sum.total === sum.accent ? '（只差重音 → 一般评"困难"）' : ''}`}
        {note && sum.small > 0 && (
          <button type="button" className={`pill d-flag${flagged ? ' is-on' : ''}`} title="记进 ⚑ 待修：这条的用法 / 注意区要把这个介词讲清楚（不另做卡）"
            onClick={() => void updateNote(note.id, { fixme: (flagged ? fixItems(note.fixme).filter((x) => x !== smallLine) : [...fixItems(note.fixme), smallLine]).join('；') || undefined }).then(() => toast(flagged ? '已取消' : '已记下：介词错（词库 → 待修）'))}>
            {flagged ? '✓ 已记下介词错' : '⚑ 记下介词错'}
          </button>
        )}
      </div>
    </div>
  );
}

/** 一张卡所有能读出来的面（题面 + 背面每一个答案），提前下载用；去重 */
export function speakables(v: { question: { speakText: string; lang: string }; answers: Array<{ speakText: string; lang: string }> }): Array<{ text: string; lang: string }> {
  const seen = new Set<string>();
  return [v.question, ...v.answers].filter((f) => f.speakText?.trim()).map((f) => ({ text: f.speakText, lang: f.lang }))
    .filter((t) => { const k = `${t.lang}|${t.text}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export const plainOf = (raw: string) => raw.replace(/\{\{(.*?)\}\}/g, (_, x: string) => x.split('::')[0]);

/** 词频档：Lexique 每百万词出现次数 + 在所有原形里大约排第几。短语取最不常用的那个实词 */
export function FreqTag({ f, rank }: { f: number; rank: number }) {
  const band = rank <= 2000 ? '核心' : rank <= 5000 ? '常用' : rank <= 10000 ? '中频' : '低频';
  const r = rank >= 1000 ? `${Math.round(rank / 100) / 10}k` : String(rank);
  return (
    <span className={`freq-tag is-${band === '核心' ? 'a' : band === '常用' ? 'b' : band === '中频' ? 'c' : 'd'}`}
      title={`Lexique 词频：每百万词 ${f >= 10 ? Math.round(f) : f.toFixed(1)} 次，在所有原形里约排第 ${rank}（短语取最不常用的实词）`}>
      词频 · {band} · 前 {r}
    </span>
  );
}

/** 我写过：作文、回译里用上这个表达的句子（批改后由 Claude 填进来），背面显示，复习时看到自己用过它的样子 */
export function MineBox({ note }: { note: Note }) {
  if (!note.mine?.trim()) return null;
  return (
    <div className="mine-box" title="我写过（作文 / 回译里用上的句子）">
      {note.mine.split('\n').filter(Boolean).slice(-2).map((x, i) => <div key={i}><span className="muted small">我写过 · </span><Fr><span lang="fr">{x}</span></Fr></div>)}
    </div>
  );
}

/** 产出卡翻面后：题面推不出答案时一键记进 ⚑ 待修（和 ⚑ 菜单里的「题面推不出」是同一条） */
export function StuckButton({ note }: { note: Note }) {
  const line = `题面推不出（${TYPE_LABEL.production}）`;
  const on = fixItems(note.fixme).includes(line);
  return (
    <button type="button" className={`pill stuck-btn${on ? ' is-on' : ''}`} title="从题面推不出这个答案：记进 ⚑ 待修，下批改题面"
      onClick={() => void updateNote(note.id, { fixme: (on ? fixItems(note.fixme).filter((x) => x !== line) : [...fixItems(note.fixme), line]).join('；') || undefined }).then(() => toast(on ? '已取消' : '已记下：题面推不出（词库 → 待修）'))}>
      {on ? '✓ 已记下题面推不出' : '题面推不出？'}
    </button>
  );
}

const FIX_REASONS = ['补充替代说法', '题面推不出', '题面不唯一', '题面看不懂', '题面比答案难', '答案不值得考', '考错了部分', '介词错', '例句看不懂', '关联不对', '少了讲解'];
/** ⚑ 待修：一键记下这张卡的问题（不评分、不打断复习），词库「待修」里集中处理。打开时列出已经记下的，点 × 删一条，再点原因也能取消 */
export function FixButton({ note, cardType }: { note: Note; cardType: string }) {
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState('');
  useEffect(() => { setOpen(false); setOther(''); }, [note.id]);
  const narrow = useNarrow();
  // 点菜单外面关掉（手机上菜单在 body 里，不在 wrap 里，单独判断）
  const wrap = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', down);
    return () => window.removeEventListener('pointerdown', down);
  }, [open]);
  const items = fixItems(note.fixme);
  const typeLabel = TYPE_LABEL[cardType as Card['type']] ?? (cardType === 'listen' ? '听认' : cardType);
  const save = async (next: string[], msg: string) => {
    await updateNote(note.id, { fixme: next.length ? next.join('；') : undefined });
    toast(msg);
  };
  const lineOf = (r: string) => `${r}（${typeLabel}）`;
  const toggle = (reason: string) => {
    const r = reason.trim();
    if (!r) return;
    const line = lineOf(r);
    if (items.includes(line)) return void save(items.filter((x) => x !== line), `已取消：${r}`);
    void save([...items, line], `已标为待修：${r}（词库 → 待修）`);
    setOther('');
  };
  const sheet = (
    <div className={`fix-menu${narrow ? ' is-sheet' : ''}`} role="menu" ref={menu}>
      {items.length > 0 && (
        <ul className="fix-list">
          {items.map((x) => (
            <li key={x}>{x}<button type="button" className="icon" aria-label={`删除：${x}`} title="删掉这一条" onClick={() => void save(items.filter((y) => y !== x), '已删除一条')}>×</button></li>
          ))}
        </ul>
      )}
      {FIX_REASONS.map((r) => {
        const on = items.includes(lineOf(r));
        return <button key={r} type="button" className={`pill${on ? ' is-on' : ''}`} role="menuitemcheckbox" aria-checked={on} onClick={() => toggle(r)}>{on ? '✓ ' : ''}{r}</button>;
      })}
      <input value={other} placeholder="其他（写具体些），回车" onChange={(e) => setOther(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); toggle(other); } if (e.key === 'Escape') setOpen(false); }} />
    </div>
  );
  return (
    <span className="fix-wrap" ref={wrap}>
      <button type="button" className={`pill${items.length ? ' is-on' : ''}`} onClick={() => setOpen((o) => !o)}
        title={items.length ? `待修：${items.join('；')}` : '这张卡有问题：一键记下，词库「待修」里集中改'}>⚑ {items.length ? `待修 ${items.length}` : '待修'}</button>
      {/* 手机上操作行可以拖动，菜单放在里面会被裁掉：改成从底部弹出 */}
      {open && (narrow ? createPortal(sheet, document.body) : sheet)}
    </span>
  );
}

/** 卡片顶部的任务条：一眼看出这张卡要你做什么（颜色 + 图标 + 动词 + 一句问题），按钮文字也跟着变 */
interface Task { key: string; tone: 'blue' | 'orange' | 'green' | 'purple' | 'grey'; icon: keyof typeof TASK_ICON; verb: string; ask: string; /** 手机上任务条只有一行，说明长的用短句 */ askShort?: string; show: string }
export const TASKS: Record<string, Task> = {
  recognition: { key: 'recognition', tone: 'blue', icon: 'eye', verb: '看懂', ask: '高亮部分是什么意思？', show: '显示意思' },
  recognitionMasked: { key: 'recognition', tone: 'blue', icon: 'eye', verb: '看懂', ask: '先听，听不出再看文字', show: '显示意思' },
  listen: { key: 'listen', tone: 'blue', icon: 'ear', verb: '听懂', ask: '只听声音，听懂了再翻面', show: '显示原文' },
  production: { key: 'production', tone: 'orange', icon: 'pen', verb: '说出来', ask: '用更地道的说法换掉高亮部分', askShort: '换掉高亮部分', show: '对答案' },
  productionScene: { key: 'production', tone: 'orange', icon: 'pen', verb: '说出来', ask: '先在脑子里看到这个场景，再用法语说出整句', askShort: '想着场景说整句', show: '对答案' },
  cloze: { key: 'cloze', tone: 'green', icon: 'blank', verb: '填空', ask: '横线处填什么？', show: '显示答案' },
  contrast: { key: 'contrast', tone: 'purple', icon: 'split', verb: '选词', ask: '组里哪个词放进横线才对？', show: '显示答案' },
  frame: { key: 'frame', tone: 'grey', icon: 'pen', verb: '写句框', ask: '按功能写出整句骨架', show: '显示答案' },
  apply: { key: 'apply', tone: 'grey', icon: 'pen', verb: '套用', ask: '用这个句框在脑中写一句', show: '显示答案' },
  paraphrase: { key: 'paraphrase', tone: 'grey', icon: 'eye', verb: '改写', ask: '作者实际断言了什么？', show: '显示答案' },
};
const TASK_ICON = {
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  ear: <><path d="M3 14v-2a9 9 0 0 1 18 0v2" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /></>,
  pen: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  blank: <><path d="M4 17h16" /><path d="M8 13h8" strokeDasharray="2 2" /></>,
  split: <><path d="M12 3v6" /><path d="M12 9l-6 6v6" /><path d="M12 9l6 6v6" /></>,
};
/** 右侧放主题标签（GÉNÉRAL 等），不再单独占一行 */
export function TaskBand({ t, children }: { t: Task; children?: ReactNode }) {
  const narrow = useNarrow();
  return (
    <div className={`task-band tone-${t.tone}`}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{TASK_ICON[t.icon]}</svg>
      <span className="task-text"><b>{t.verb}</b><span className="ask"> · {(narrow && t.askShort) || t.ask}</span></span>
      <span className="task-tags">{children}</span>
    </div>
  );
}

/** 点蓝色新卡数弹出的说明：今天新卡为什么是这个数 */
export function NewWhy({ lines, onClose }: { lines: string[]; onClose: () => void }) {
  return (
    <div className="new-why" role="note">
      <button type="button" className="icon" aria-label="关闭" onClick={onClose}>×</button>
      {lines.map((l, i) => <p key={l} className={i ? 'muted small' : 'small'}>{l}</p>)}
      <p className="muted small">今天的新卡在第一次出题时就定好了，当天不会再冒出新的（之后新加 / 导入的笔记除外）；改新卡相关设置会重排。</p>
    </div>
  );
}
