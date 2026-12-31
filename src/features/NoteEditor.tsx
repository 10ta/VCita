import { useState, type ReactNode } from 'react';
import { Modal } from '../ui/Modal';
import { ROOTS, ROOT_LABEL, THEMES, TRAPS, TRAP_LABEL, noteOrigin, type Note, type NoteOrigin, type Paraphrase, type Settings, type Theme } from '../schema';
import { noteErrors } from '../schema/validate';
import { bumpUsed, deleteNotes, leaveContrast, updateNote } from '../db/actions';
import { useDeckSettings, useDecks, useNotes } from '../db/hooks';
import { langLabel } from '../ui/langs';
import { noonIso } from '../lib/time';
import { CardPreviews, CARD_TYPES, FRAME_TYPES } from './NoteParts';
import { NoteForm, formErrors } from './noteform/NoteForm';
import { fromNote, otherFields, rowFields, type Draft } from './noteform/model';
import { LENSES } from '../lib/frames';
import { toast } from '../ui/toast';

export function ThemePicker({ value, onChange }: { value: Theme[]; onChange: (v: Theme[]) => void }) {
  return (
    <div className="chips">
      {THEMES.map((t) => (
        <button key={t} type="button" className={`chip${value.includes(t) ? ' is-on' : ''}`} aria-pressed={value.includes(t)}
          onClick={() => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t])}>{t}</button>
      ))}
    </div>
  );
}

/** 来源类型：挖矿卡 = 从自己的输入（视频、阅读、对话、写作）里摘的；词表卡 = 批量导入的词表 */
export const ORIGINS: [NoteOrigin, string, string][] = [
  ['mined', '挖矿', '从自己的输入里摘的（视频、阅读、对话、写作）：语境越新越好记，新卡额度按来源拆分时最新的先出'],
  ['list', '词表', '批量导入的词表（B1 / B2 等）：哪天学都一样，按核心 → 中频慢慢消化'],
  ['error', '错题', 'TCF 错题里抽出来的点（以为认识的义项、骨架、改写对）：新卡最先出'],
];

export function OriginPicker({ value, onChange }: { value: NoteOrigin; onChange: (v: NoteOrigin) => void }) {
  return (
    <div className="chips" role="radiogroup" aria-label="来源">
      {ORIGINS.map(([o, label, tip]) => (
        <button key={o} type="button" role="radio" title={tip} className={`chip${value === o ? ' is-on' : ''}`} aria-checked={value === o} onClick={() => onChange(o)}>{label}</button>
      ))}
    </div>
  );
}


export function NoteEditor({ note, onClose }: { note: Note; onClose: () => void }) {
  return note.frame ? <FrameEditor note={note} onClose={onClose} /> : note.paraphrase ? <ParaphraseEditor note={note} onClose={onClose} /> : <WordEditor note={note} onClose={onClose} />;
}

/** 三种编辑表单共用的外壳：删除（点两次确认）、取消、保存 */
function EditorModal({ note, title, onClose, onSave, disabled, status, children }: {
  note: Note; title: string; onClose: () => void; onSave: () => void; disabled?: boolean; status?: ReactNode; children: ReactNode;
}) {
  const [confirmDel, setConfirmDel] = useState(false);
  const remove = async () => {
    if (!confirmDel) return setConfirmDel(true);
    await deleteNotes([note.id]);
    toast('已删除这条笔记');
    onClose();
  };
  return (
    <Modal title={title} onClose={onClose}
      footer={<>
        <button type="button" className={`btn footer-left${confirmDel ? ' is-danger' : ' is-danger-ghost'}`} title="删除这条笔记和它的所有卡片" onClick={() => void remove()} onBlur={() => setConfirmDel(false)}>{confirmDel ? '再点一次确认删除' : '删除'}</button>
        {status}
        <button type="button" className="btn" onClick={onClose}>取消</button>
        <button type="button" className="btn is-primary" disabled={disabled} onClick={onSave}>保存</button>
      </>}>
      {children}
    </Modal>
  );
}

interface Meta { origin: NoteOrigin; tags: Theme[]; deckId: string; day: string }
/** 主题、牌组、创建日期 */
function MetaFields({ value, onChange }: { value: Meta; onChange: (p: Partial<Meta>) => void }) {
  const decks = useDecks();
  return (
    <>
      <div className="field"><span className="field-label">主题</span><ThemePicker value={value.tags} onChange={(tags) => onChange({ tags })} /></div>
      <div className="row">
        <label className="field"><span className="field-label">牌组</span>
          <select value={value.deckId} onChange={(e) => onChange({ deckId: e.target.value })}>{decks?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        </label>
        <label className="field"><span className="field-label">创建日期</span>
          <input type="date" value={value.day} onChange={(e) => e.target.value && onChange({ day: e.target.value })} />
        </label>
      </div>
    </>
  );
}
const metaOf = (note: Note): Meta => ({ origin: noteOrigin(note), tags: note.tags, deckId: note.deckId, day: note.createdAt.slice(0, 10) });
const metaPatch = (note: Note, m: Meta) => ({
  tags: m.tags, deckId: m.deckId,
  // 没标过、也没改的保持"按出处推断"
  origin: note.origin == null && m.origin === noteOrigin(note) ? null : m.origin,
  ...(m.day !== note.createdAt.slice(0, 10) ? { createdAt: noonIso(m.day) } : {}),
});
const labelsOf = (s: Settings): [string, string, string] => [langLabel(s.sourceLang), langLabel(s.targetLang1), langLabel(s.targetLang2)];
const nul = (x: string) => x.trim() || null;

/** 一行文字输入，回车保存 */
function TextField({ label, value, ph = '', onChange, onEnter }: { label: string; value: string; ph?: string; onChange: (v: string) => void; onEnter: () => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input value={value} placeholder={ph} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) onEnter(); }} />
    </label>
  );
}

/** 单词 / 表达笔记的编辑：一个表达、一张例句表（见 noteform/NoteForm） */
function WordEditor({ note, onClose }: { note: Note; onClose: () => void }) {
  const s = useDeckSettings(note.deckId);
  const allNotes = useNotes();
  const [d, setDraft] = useState<Draft>(() => fromNote(note, noteOrigin(note)));
  const setD = (fn: (d: Draft) => Draft) => setDraft(fn);
  const [tried, setTried] = useState(false);
  const groupMates = note.contrastGroup ? (allNotes ?? []).filter((n) => n.contrastGroup === note.contrastGroup && n.id !== note.id) : [];
  if (!s) return null;
  const labels = labelsOf(s);
  const errs = formErrors(d, note.contrastGroup, groupMates);
  const save = async () => {
    setTried(true);
    if (errs.count) return;
    await updateNote(note.id, {
      ...otherFields(d), ...rowFields(d),
      // 辨析卡跟着易混组走，不在这里勾选：保留
      cardTypes: [...CARD_TYPES.map(([t]) => t).filter((t) => d.cardTypes.includes(t)), ...(note.contrastGroup ? ['contrast' as const] : [])],
      ...metaPatch(note, d),
    });
    toast('已保存');
    onClose();
  };
  const meta = (
    <>
      <div className="row">
        <label className="field"><span className="field-label">层级</span>
          <select value={d.layer} onChange={(e) => { const layer = e.target.value as Note['layer']; setD((x) => ({ ...x, layer })); }}>
            <option value="mid">中频（认得就行）</option>
            <option value="core">核心（要用出来）</option>
          </select>
        </label>
        <div className="field"><span className="field-label">来源</span><OriginPicker value={d.origin} onChange={(v) => setD((x) => ({ ...x, origin: v }))} /></div>
      </div>
      <MetaFields value={d} onChange={(p) => setD((x) => ({ ...x, ...p }))} />
      {d.cardTypes.includes('production') && (
        <div className="row">
          <span className="muted small">写作、口语里用上 {note.usedCount} 次</span>
          <button type="button" className="pill" onClick={() => void bumpUsed(note.id).then(() => toast('已记录'))}>用上了 +1</button>
        </div>
      )}
    </>
  );
  const contrastExtra = note.contrastGroup ? (
    <button type="button" className="pill" onClick={() => void leaveContrast(note.id).then(() => { toast('已移出易混组，辨析卡已删除（复习记录保留）'); onClose(); })}>移出易混组</button>
  ) : null;
  return (
    <EditorModal note={note} title="编辑笔记" onClose={onClose} onSave={() => void save()}
      status={tried && errs.count > 0 && <span className="red small">还有 {errs.count} 处要改</span>}>
      <NoteForm d={d} setD={setD} s={s} labels={labels} mode="edit" note={note} groupMates={groupMates} onSubmit={() => void save()} meta={meta} contrastExtra={contrastExtra} showErrors={tried} />
    </EditorModal>
  );
}

/** 句框笔记的编辑（句框、功能、例句、任务 / 槽位 / 透镜） */
function FrameEditor({ note, onClose }: { note: Note; onClose: () => void }) {
  const s = useDeckSettings(note.deckId);
  const [f, setF] = useState({
    ...metaOf(note), lemma: note.lemma, sentence: note.sentence, meaningZh: note.meaningZh, source: note.source ?? '', extra: note.extra ?? '',
    layer: note.layer, cardTypes: note.cardTypes,
    task: note.frame!.task, slot: note.frame!.slot ?? '', lens: note.frame!.lens ?? '', register: note.frame!.register ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const patch = {
    lemma: f.lemma.trim(), sentence: f.sentence.trim(), meaningZh: f.meaningZh.trim(), source: nul(f.source), extra: nul(f.extra), layer: f.layer,
    // 辨析卡跟着易混组走，不在这里勾选：保留
    cardTypes: [...FRAME_TYPES.map(([t]) => t).filter((t) => f.cardTypes.includes(t)), ...(note.contrastGroup ? ['contrast' as const] : [])],
    frame: { ...note.frame, task: f.task.trim() || 'T3', slot: nul(f.slot), lens: nul(f.lens), register: nul(f.register) },
  };
  const errors = noteErrors({ ...note, ...patch, cardTypes: f.cardTypes });
  const save = async () => {
    if (errors.length) return;
    await updateNote(note.id, { ...patch, ...metaPatch(note, f) });
    toast('已保存');
    onClose();
  };
  const text = (k: 'lemma' | 'sentence' | 'meaningZh' | 'source' | 'extra', label: string, ph?: string) =>
    <TextField label={label} value={f[k]} ph={ph} onChange={(v) => set(k, v)} onEnter={() => void save()} />;
  return (
    <EditorModal note={note} title="编辑笔记" onClose={onClose} onSave={() => void save()} disabled={errors.length > 0}>
      <div className="row">
        <label className="field"><span className="field-label">层级</span>
          <select value={f.layer} onChange={(e) => set('layer', e.target.value as Note['layer'])}>
            <option value="mid">中频（认得就行）</option>
            <option value="core">核心（要用出来）</option>
          </select>
        </label>
        <div className="field"><span className="field-label">来源</span><OriginPicker value={f.origin} onChange={(v) => set('origin', v)} /></div>
        <div className="field"><span className="field-label">生成哪些卡</span>
          <div className="chips">
            {FRAME_TYPES.map(([t, label, tip]) => (
              <button key={t} type="button" title={tip} className={`chip${f.cardTypes.includes(t) ? ' is-on' : ''}`} aria-pressed={f.cardTypes.includes(t)}
                onClick={() => set('cardTypes', f.cardTypes.includes(t) ? f.cardTypes.filter((x) => x !== t) : [...f.cardTypes, t])}>{label}</button>
            ))}
          </div>
        </div>
      </div>
      {text('lemma', '句框（⬚ = 要填的位置）', "例如：Interdire ⬚ ne ferait que déplacer le problème.")}
      {text('meaningZh', '功能（正面，写论证功能，不写中文句子）', '例如：反事实：禁止只会把问题挪到别处')}
      {text('sentence', '例句（填好的整句）', "例如：Interdire les téléphones au collège ne ferait que déplacer le problème.")}
      {text('extra', '语法锁 / 补充', '例如：条件式 ferait；ne faire que + 不定式')}
      <div className="row">
        <label className="field"><span className="field-label">任务</span><input value={f.task} placeholder="T3 / T1 / T2 / 口语" onChange={(e) => set('task', e.target.value)} /></label>
        <label className="field"><span className="field-label">槽位</span><input value={f.slot} placeholder="⑤ / T1-04" onChange={(e) => set('slot', e.target.value)} /></label>
        <label className="field"><span className="field-label">透镜</span>
          <select value={f.lens} onChange={(e) => set('lens', e.target.value)}>
            <option value="">（无）</option>
            {Object.entries(LENSES).map(([k, v]) => <option key={k} value={k}>{k} {v}</option>)}
          </select>
        </label>
        <label className="field"><span className="field-label">语域</span><input value={f.register} placeholder="保 / 高 / 口语" onChange={(e) => set('register', e.target.value)} /></label>
      </div>
      {text('source', '出处', '例如：LENTILLES · ① 反事实')}
      {errors.map((e) => <p key={e} className="form-error">{e}</p>)}
      {s && errors.length === 0 && <CardPreviews draft={{ ...note, ...patch }} s={s} labels={labelsOf(s)} />}
      <MetaFields value={f} onChange={(p) => setF((x) => ({ ...x, ...p }))} />
    </EditorModal>
  );
}

/** 改写对笔记（TCF 错题）的编辑：原文句、题干、正确选项、桥、当时的错选、陷阱类型、根因层 */
function ParaphraseEditor({ note, onClose }: { note: Note; onClose: () => void }) {
  const s = useDeckSettings(note.deckId);
  const p = note.paraphrase!;
  const [f, setF] = useState({
    ...metaOf(note), lemma: note.lemma, sentence: note.sentence, meaningZh: note.meaningZh, source: note.source ?? '', extra: note.extra ?? '',
    question: p.question, answer: p.answer, bridge: p.bridge ?? '', wrong: p.wrong ?? '', trap: p.trap ?? '', root: p.root ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const paraphrase = { ...p, question: f.question.trim(), answer: f.answer.trim(), bridge: f.bridge.trim(), wrong: nul(f.wrong), trap: (f.trap || null) as Paraphrase['trap'], root: (f.root || null) as Paraphrase['root'] };
  const patch = {
    lemma: f.lemma.trim(), sentence: f.sentence.trim(), meaningZh: f.meaningZh.trim(), source: nul(f.source), extra: nul(f.extra),
    paraphrase, cardTypes: ['paraphrase' as const],
  };
  const errors = noteErrors({ ...note, ...patch });
  const save = async () => {
    if (errors.length) return;
    await updateNote(note.id, { ...patch, ...metaPatch(note, f) });
    toast('已保存');
    onClose();
  };
  const text = (k: 'lemma' | 'sentence' | 'meaningZh' | 'source' | 'extra' | 'question' | 'answer' | 'bridge' | 'wrong', label: string, ph?: string) =>
    <TextField label={label} value={f[k]} ph={ph} onChange={(v) => set(k, v)} onEnter={() => void save()} />;
  return (
    <EditorModal note={note} title="编辑改写对" onClose={onClose} onSave={() => void save()} disabled={errors.length > 0}>
      {text('sentence', '原文句（{{…}} 标出决定答案的骨架或词）', "例如：c'est le mal du siècle et pourtant, il n'est {{pas encore reconnu}}.")}
      {text('lemma', '标出的部分', '例如：ne pas être reconnu')}
      {text('question', '题干', 'Quel constat est dressé à propos de ce syndrome ?')}
      {text('answer', '正确选项', "Son existence doit être officialisée.")}
      {text('bridge', '桥：原文哪部分和选项等价', 'reconnu 官方承认 = officialiser')}
      {text('wrong', '当时的错选', 'Son traitement est peu efficace')}
      <div className="row">
        <label className="field"><span className="field-label">陷阱类型</span>
          <select value={f.trap} onChange={(e) => set('trap', e.target.value)}>
            <option value="">（未填）</option>
            {TRAPS.map((t) => <option key={t} value={t}>{TRAP_LABEL[t]}</option>)}
          </select>
        </label>
        <label className="field"><span className="field-label">根因层</span>
          <select value={f.root} onChange={(e) => set('root', e.target.value)}>
            <option value="">（未填）</option>
            {ROOTS.map((r) => <option key={r} value={r}>{ROOT_LABEL[r]}</option>)}
          </select>
        </label>
        <div className="field"><span className="field-label">来源</span><OriginPicker value={f.origin} onChange={(v) => set('origin', v)} /></div>
      </div>
      {text('meaningZh', '中文（可选：原文句的意思）')}
      {text('extra', '补充（可选）')}
      {text('source', '出处', '例如：TCF CE 题库 · 第 12 套 · 第 31 题')}
      {errors.map((e) => <p key={e} className="form-error">{e}</p>)}
      {s && errors.length === 0 && <CardPreviews draft={{ ...note, ...patch }} s={s} labels={labelsOf(s)} />}
      <MetaFields value={f} onChange={(p) => setF((x) => ({ ...x, ...p }))} />
    </EditorModal>
  );
}
