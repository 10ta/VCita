// 卡片的展示：认读卡正面是句子（{{…}} 加粗）或旧卡的单词；背面是意思 + 线索。
// 题面 = (卡片旋转 + 当前题面设置) 对应的那个字段，另外两个字段作为答案。
import type { ReactNode } from 'react';
import { ROOT_LABEL, TRAP_LABEL, type Card, type Note, type Settings } from '../schema';
import { dayStartMs, daysBetween, fmtDays, fromIso, studyDay } from '../lib/time';
import { speak } from '../lib/speech';
import { frameMeta, pickTopic } from '../lib/frames';
import type { Prefs } from '../ui/prefs';
import { currentR, validWeights, type Memory } from '../srs/fsrs';
import { Fr } from './FrText';
import { autoClozeHint, choiceLabel, clozeTargets, contrastLeaks, hasCloze, hasInlineHint, lemmaOutsideMark } from '../schema/validate';
import { expectedRange } from '../lib/diff';
import { partnerEdges } from '../lib/markTarget';

/** "survoler la Sibérie" → "s _ _ _ _ _ _ _   l _" ：每个词的首字母 + 其余字母数，标点和省音号原样 */
export function letterPattern(t: string): string {
  return t.split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? '   ' : w.replace(/\p{L}/gu, (ch, i) => (i === 0 || !/\p{L}/u.test(w.slice(0, i)) ? ch : ' _')).replace(/^ /, ''))).join('');
}

/** "a {{b}} c" → a <b>b</b> c；挖空模式下横线处显示提示 / 首字母。{{答案::提示}} 的提示只在挖空时显示，优先于笔记的挖空提示。
 *  可以有多处 {{…}}（分开的表达：{{avoir}} ces idées {{en tête}}）：笔记的挖空提示只显示在第一处，其余只有横线 / 首字母。
 *  横线后紧跟的标点和横线粘在一起，不会单独折到下一行 */
export function renderSentence(s: string, mode: 'bold' | 'blank' = 'bold', blank?: { hint?: string | null; letters?: boolean }): ReactNode[] {
  const parts = s.split(/(\{\{.*?\}\})/g);
  const out: ReactNode[] = [];
  let n = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const m = /^\{\{(.*)\}\}$/.exec(part);
    if (!m) { if (part) out.push(part); continue; }
    const [ans, inline] = m[1].split('::');
    if (mode === 'bold') { out.push(<b key={i} className="cloze">{ans}</b>); continue; }
    const hint = inline?.trim() || (n === 0 ? blank?.hint?.trim() : '') || '';
    n++;
    const label = [hint ? `[${hint}]` : '', blank?.letters ? letterPattern(ans) : ''].filter(Boolean).join(' ');
    const el = label ? <span key={i} className="blank has-hint">{label}</span> : <span key={i} className="blank">___</span>;
    // 下一段以标点开头（含法语标点前的空格）：把标点并进来，一起不换行
    const punct = /^[\s\u00a0\u202f]?[.,;:!?…»)]+/.exec(parts[i + 1] ?? '')?.[0];
    if (punct) { out.push(<span key={`${i}p`} className="nowrap">{el}{punct}</span>); parts[i + 1] = parts[i + 1].slice(punct.length); }
    else out.push(el);
  }
  return out;
}
/** 一个词的首字母提示：teinte → t…，l'arbre → l'a…；省音的小词（d'、qu'）和纯标点原样 */
const initialOf = (w: string) => {
  if (/^\p{L}+['’]$/u.test(w) || !/\p{L}/u.test(w)) return w;
  const m = /^((?:\p{L}{1,2}['’])?)([^\p{L}]*)(\p{L})[\p{L}'’-]*(.*)$/u.exec(w);
  return m ? `${m[1]}${m[2]}${m[3]}…${m[4]}` : w;
};
/** 产出卡的首字母提示：答案句里高亮外的部分题面上本来就有，照常显示；只有要产出的部分给首字母。
 *  "L'enfance {{teinte}} toute notre vie." → "L'enfance t… toute notre vie."
 *  给了题面时，只遮题面上没有的部分（答案高亮的整块里可能有题面已经写出来的词） */
export function productionHint(answerFr: string, promptFr?: string | null): string {
  const initials = (x: string) => x.split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? w : initialOf(w))).join('');
  const r = expectedRange(promptFr, answerFr);
  if (!r) return answerFr.replace(/\{\{(.*?)\}\}/g, (_, x: string) => initials(x.split('::')[0]));
  const plain = plainSentence(answerFr);
  return plain.slice(0, r.start) + initials(plain.slice(r.start, r.end)) + plain.slice(r.end);
}
export const plainSentence = (s: string) => s.replace(/\{\{(.*?)\}\}/g, (_, x: string) => x.split('::')[0]);

/** 产出卡的答案句：高亮还是整块，但题面上已经给出的那几个词淡一些，要写的部分和题面的高亮对得上 */
function renderAnswer(answerFr: string, promptFr: string | null): ReactNode[] {
  const r = expectedRange(promptFr, answerFr);
  if (!r) return renderSentence(answerFr);
  let at = 0;
  return answerFr.split(/(\{\{.*?\}\})/g).filter(Boolean).map((part, i) => {
    const m = /^\{\{(.*)\}\}$/.exec(part);
    const text = m ? m[1].split('::')[0] : part;
    const from = at, to = (at += text.length);
    if (!m) return text;
    const a = Math.min(Math.max(r.start, from), to) - from, b = Math.min(Math.max(r.end, from), to) - from;
    const given = (x: string) => (x ? <span className="given">{x}</span> : null);
    return b > a ? <b key={i} className="cloze">{given(text.slice(0, a))}{text.slice(a, b)}{given(text.slice(b))}</b> : <b key={i} className="cloze">{text}</b>;
  });
}

export interface Face {
  text: ReactNode; speakText: string; lang: string; label: string;
  /** 带 {{…}} 标注的原句（例句类的面才有）：复习页用它提前查目标表达的划词结果 */
  raw?: string;
}

/** 第 variant 个版本（按复习次数轮换）：主句 / 主挖空句之后接备用例句 */
export function pickSentence(note: Note, kind: 'recognition' | 'cloze', variant = 0): string {
  const main = kind === 'cloze' && note.clozeSentence?.trim() && hasCloze(note.clozeSentence) ? note.clozeSentence : note.sentence;
  if (!main) return main;
  // 备用例句可以只挖词条里的一个小词（faire l'impasse {{sur}}）：那是给挖空卡练介词用的。认读 / 听力 / 辨析卡高亮（或挖掉）的
  // 必须是整个表达，所以这些卡不轮到词条的实词还露在标注外面的句子
  const pool = [main, ...(note.altSentences ?? []).filter((x) => hasCloze(x) && (kind === 'cloze' || !lemmaOutsideMark(x, note.lemma).length))];
  return pool[variant % pool.length];
}
/** 这次轮到的是不是主挖空句（笔记的挖空提示只为它写，备用例句挖的部分不同，用各自的 {{答案::提示}}） */
const isMainCloze = (note: Note, variant: number) => variant % variantCount(note).sentences === 0;
/** 情境题面：高亮里只有 … / ___（固定表达、习语没有能唯一指过去的朴素说法时用：句子铺情境 + 中文意图指路） */
export const isScenePrompt = (promptFr: string | null | undefined) => {
  const ts = clozeTargets(promptFr ?? '');
  return ts.length > 0 && ts.every((t) => /^(…|\.{3}|_{2,})$/.test(t.trim()));
};

export interface Intent { promptFr: string | null; intentZh: string; answerFr: string; hint: string | null }
const usable = (x: { promptFr?: string | null; intentZh?: string | null; answerFr?: string | null }) => !!(x.answerFr?.trim() && (x.promptFr?.trim() || x.intentZh?.trim()));
/** 主题 + 备用题；和主题（或前面的备用题）一模一样的备用题只算一次，免得同一道题轮到两次 */
function intentPool(note: Note): Intent[] {
  const main: Intent = { promptFr: note.promptFr?.trim() || null, intentZh: note.intentZh ?? '', answerFr: note.answerFr ?? '', hint: note.hint };
  const key = (x: Intent) => `${x.promptFr ?? ''}|${x.promptFr ? '' : x.intentZh.trim()}|${x.answerFr.trim()}`;
  const seen = new Set([key(main)]);
  const alts = (note.altIntents ?? []).filter(usable).map((x) => ({ promptFr: x.promptFr?.trim() || null, intentZh: x.intentZh ?? '', answerFr: x.answerFr, hint: x.hint ?? null }))
    .filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; });
  return [main, ...alts];
}
export function pickIntent(note: Note, variant = 0): Intent {
  const pool = intentPool(note);
  return pool[variant % pool.length];
}
/** 这条笔记有几个轮换版本（认读 / 挖空 / 产出） */
export const variantCount = (note: Note) => ({
  sentences: 1 + (note.altSentences ?? []).filter((x) => hasCloze(x)).length,
  intents: intentPool(note).length,
});

export function faces(note: Note, s: Settings, labels: [string, string, string], variant = 0): Face[] {
  const sentence = pickSentence(note, 'recognition', variant);
  const front: Face = sentence
    ? { text: renderSentence(sentence), speakText: plainSentence(sentence), lang: s.sourceLang, label: labels[0], raw: sentence }
    : { text: note.lemma, speakText: note.lemma, lang: s.sourceLang, label: labels[0] };
  return [
    front,
    { text: note.meaningZh, speakText: note.meaningZh, lang: s.targetLang1, label: labels[1] },
    { text: note.meaningEn, speakText: note.meaningEn, lang: s.targetLang2, label: labels[2] },
  ];
}

/** 认读卡：正面固定是学习语言的句子，背面是两个翻译（以前的「题面切换」和笔记旋转已去掉，中文正面的练法交给产出卡） */
export function quizSplit(note: Note, s: Settings, labels: [string, string, string], variant = 0) {
  const f = faces(note, s, labels, variant);
  return { question: f[0], answers: f.slice(1) };
}

export const TYPE_LABEL: Record<Card['type'], string> = { recognition: '认读', production: '产出', cloze: '挖空', contrast: '辨析', frame: '句框', apply: '套用', paraphrase: '改写' };

export interface CardView {
  question: Face;
  hint: string | null;
  answers: Face[];
  /** 背面的线索：认读、挖空显示词族 / 出处 / 补充；产出只显示补充 */
  cues: 'all' | 'extra';
  /** 题面遮住文字、只放声音（听力卡和「认读遮字」的卡都是） */
  masked?: boolean;
  /** 听力卡：遮住文字，而且按听没听出来评分 */
  listen?: boolean;
  /** 产出卡这次用的法语答案（带 {{…}}），对照自己写的用 */
  answerFr?: string;
  /** 产出卡：第一级提示（中文意思），看不懂题面的换说法时用；第二级才是首字母 */
  meaningHint?: string | null;
  /** 产出卡：题面里被换掉的那个说法和题面整句（背面「也学这个」放进摘句篮用） */
  promptPhrase?: string | null;
  /** 情境题：题面高亮写 {{…}}（不给换说法），中文意图直接显示在题面下面指路 */
  sceneIntent?: string | null;
  promptFr?: string | null;
  /** 辨析卡的选项（易混组里几个词的词条，顺序每次复习换一次） */
  choices?: string[];
}

/** 辨析卡正面的句子：空只盖词条，搭档留在外面（La température est descendue ___ zéro）；留出来会露答案（阴阳性、代动词、介词）的那一边照旧盖住 */
export function contrastSentence(sent: string, note: Pick<Note, 'lemma'>, group: Array<Pick<Note, 'lemma'>>): string {
  const ts = [...sent.matchAll(/\{\{(.*?)\}\}/g)];
  if (ts.length !== 1) return sent;
  const target = ts[0][1].split('::')[0];
  const { head, tail } = partnerEdges(target, note.lemma);
  const cut = (h: string, t: string) => sent.replace(ts[0][0], () => `${h}{{${target.slice(h.length, target.length - t.length)}}}${t}`);
  const leaks = (s: string) => contrastLeaks({ lemma: note.lemma, sentence: s }, group).length;
  const base = leaks(sent);
  return [cut(head, tail), cut('', tail), cut(head, '')].find((s) => leaks(s) <= base) ?? sent;
}

/** 辨析卡：这条笔记的例句挖掉考查部分，下面列出易混组里的几个词，选哪一个；背面是答案句 + 每个词的意思和区别 */
function contrastView(note: Note, group: Note[], s: Settings, labels: [string, string, string], variant: number): CardView {
  const sent = pickSentence(note, 'recognition', variant);
  const members = [note, ...group.filter((g) => g.id !== note.id)];
  // 选项顺序每次复习换一次，免得记住位置
  const seed = [...`${note.id}:${variant}`].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const options = members.map((m, i) => ({ m, k: (seed * (i + 3) * 2654435761) >>> 0 })).sort((a, b) => a.k - b.k).map((x) => x.m);
  return {
    question: {
      text: renderSentence(contrastSentence(sent, note, members.slice(1)), 'blank'),
      speakText: '', lang: s.sourceLang, label: '辨析',
    },
    hint: null, cues: 'extra', choices: options.map((m) => choiceLabel(m.lemma)),
    answers: [
      { text: renderSentence(sent), speakText: plainSentence(sent), lang: s.sourceLang, label: labels[0], raw: sent },
      {
        text: (
          <span className="contrast-table">
            {members.map((m) => (
              <span key={m.id} className={`cmp${m.id === note.id ? ' is-answer' : ''}`}>
                <b>{m.id === note.id ? '✓ ' : ''}{m.lemma}</b>
                <span>{m.meaningZh}</span>
                {m.contrastNote && <span className="muted">{m.contrastNote}</span>}
              </span>
            ))}
          </span>
        ),
        speakText: '', lang: s.targetLang1, label: '辨析',
      },
    ],
  };
}

/** 句框里的 ⬚ 加个样式 */
export function renderFrame(frame: string): ReactNode[] {
  return frame.split(/(⬚)/).map((x, i) => (x === '⬚' ? <span key={i} className="slot">⬚</span> : x));
}

/**
 * 句框卡：正面只写功能（手册：「正面写功能，不写中文句子」），写出句框；背面句框、填好的例句、语法锁（补充）。
 * 套用卡：功能 + 一个主题（每次复习换一个），用句框写一整句，自己对照评分。
 */
function frameView(type: 'frame' | 'apply', note: Note, s: Settings, labels: [string, string, string], variant: number): CardView {
  const meta = frameMeta(note);
  const topic = type === 'apply' ? pickTopic(note, variant) : null;
  const ex = plainSentence(note.sentence);
  return {
    question: {
      text: (
        <span className="frame-q">
          <span>{note.meaningZh || '（功能为空）'}</span>
          {meta && <span className="frame-meta">{meta}</span>}
          {topic && <span className="frame-topic">主题：<b>{topic.fr}</b>（{topic.zh}）</span>}
        </span>
      ),
      speakText: '', lang: s.targetLang1, label: type === 'frame' ? '功能' : '套用',
    },
    hint: topic ? '用这个句框写一整句（脑中或纸上），翻面对照' : null,
    cues: 'extra',
    answerFr: type === 'frame' ? note.lemma : undefined,
    answers: [
      { text: <span className="frame-a">{renderFrame(note.lemma)}</span>, speakText: note.lemma.replace(/⬚/g, ''), lang: s.sourceLang, label: '句框' },
      ...(ex ? [{ text: ex, speakText: ex, lang: s.sourceLang, label: labels[0] }] : []),
    ],
  };
}

/**
 * 改写对卡（TCF 错题）：正面是原文句（决定答案的骨架或词加粗）+ 题干，先说出作者断言什么、肯定还是否定；
 * 背面是正确选项、桥（原文哪部分和选项等价）、当时的错选和陷阱类型。认得就行，自评
 */
function paraphraseView(note: Note, s: Settings, labels: [string, string, string]): CardView {
  const p = note.paraphrase;
  const sent = note.sentence;
  const trap = [p?.trap ? TRAP_LABEL[p.trap] : '', p?.root ? `根因：${ROOT_LABEL[p.root]}` : ''].filter(Boolean).join(' · ');
  return {
    question: {
      text: (
        <span className="para-q">
          <span>{renderSentence(sent)}</span>
          {p?.question && <span className="para-stem">❓ {p.question}</span>}
        </span>
      ),
      speakText: plainSentence(sent), lang: s.sourceLang, label: '原文', raw: sent,
    },
    hint: '先用一句话说出作者断言什么（肯定还是否定），再翻面',
    cues: 'extra',
    answers: [
      { text: p?.answer ?? '', speakText: p?.answer ?? '', lang: s.sourceLang, label: '正确选项' },
      ...(p?.bridge ? [{ text: <span className="para-bridge">桥：{p.bridge}</span>, speakText: '', lang: s.targetLang1, label: '桥' }] : []),
      ...(p?.wrong ? [{ text: <span className="para-wrong">当时错选：<span lang={s.sourceLang}>{p.wrong}</span>{trap && <span className="muted"> · {trap}</span>}</span>, speakText: '', lang: s.targetLang1, label: '错选' }] : []),
      ...(note.meaningZh ? [{ text: note.meaningZh, speakText: note.meaningZh, lang: s.targetLang1, label: labels[1] }] : []),
    ],
  };
}

/** 认读卡的正面：text 显示文字；listen 听力卡（遮字，按听力评分）；mask 认读遮字（遮字，仍按认读评分） */
export type RecognitionFront = 'text' | 'listen' | 'mask';
/** 这条笔记的认读卡用哪种正面：听力卡优先，范围以外的再看「认读遮字」 */
export function recognitionFront(note: Pick<Note, 'layer'>, p: Pick<Prefs, 'listenCards' | 'maskRecognition'>): RecognitionFront {
  if (p.listenCards === 'all' || (p.listenCards === 'core' && note.layer === 'core')) return 'listen';
  return p.maskRecognition ? 'mask' : 'text';
}

/** 三种卡的正反面。旋转和题面切换只作用于认读卡 */
/** variant：第几个版本，复习时传卡片的复习次数，每次复习轮换一个句子 / 场景 */
export function cardView(type: Card['type'], note: Note, s: Settings, labels: [string, string, string], variant = 0, front: RecognitionFront = 'text', group: Note[] = []): CardView {
  if (type === 'contrast') return contrastView(note, group, s, labels, variant);
  if (type === 'frame' || type === 'apply') return frameView(type, note, s, labels, variant);
  if (type === 'paraphrase') return paraphraseView(note, s, labels);
  // 听力卡、认读遮字：正面只有声音，翻面显示句子和两个翻译
  if (front !== 'text' && type === 'recognition' && note.sentence) {
    const f = faces(note, s, labels, variant);
    return { question: { ...f[0], text: '', label: '听' }, hint: null, cues: 'all', answers: f, masked: true, ...(front === 'listen' ? { listen: true } : {}) };
  }
  if (type === 'production') {
    // 正面：法语题面（高亮的是要换掉的简单说法）；没有法语题面的旧题退回中文意图（也可以 {{…}} 高亮考点）
    // 背面：法语答案（{{…}} 高亮目标表达），有法语题面时中文意图作为注释
    const it = pickIntent(note, variant);
    const a = it.answerFr;
    const answer: Face = { text: hasCloze(a) ? renderAnswer(a, it.promptFr) : a, speakText: plainSentence(a), lang: s.sourceLang, label: labels[0], raw: hasCloze(a) ? a : undefined };
    if (it.promptFr) {
      const scene = isScenePrompt(it.promptFr);
      return {
        question: { text: renderSentence(it.promptFr), speakText: plainSentence(it.promptFr), lang: s.sourceLang, label: `${labels[0]}题面`, raw: it.promptFr },
        // 有法语题面时提示由答案句自动生成（笔记里手写的整句首字母提示会把题面上已有的词也遮住）
        hint: hasCloze(a) ? productionHint(a, it.promptFr) : it.hint, cues: 'extra', answerFr: a,
        meaningHint: scene ? null : plainSentence(it.intentZh).trim() || null,
        sceneIntent: scene ? plainSentence(it.intentZh).trim() || null : null,
        promptPhrase: scene ? null : clozeTargets(it.promptFr).join(' … ') || null, promptFr: it.promptFr,
        answers: it.intentZh.trim() ? [answer, { text: plainSentence(it.intentZh), speakText: plainSentence(it.intentZh), lang: s.targetLang1, label: labels[1] }] : [answer],
      };
    }
    const q = it.intentZh;
    return {
      question: { text: hasCloze(q) ? renderSentence(q) : q, speakText: plainSentence(q), lang: s.targetLang1, label: '中文意图' },
      hint: it.hint, cues: 'extra', answerFr: a,
      answers: [answer],
    };
  }
  if (type === 'cloze') {
    // 有挖空专用例句就用它（和认读卡的句子不同），否则用主例句
    const sent = pickSentence(note, 'cloze', variant);
    const plain = plainSentence(sent);
    // 笔记的挖空提示只用于主挖空句；备用例句挖的部分、时态、人称都可能不同，只用句中的 {{答案::提示}}
    const noteHint = isMainCloze(note, variant) ? note.clozeHint?.trim() || null : null;
    // 横线处有专门的挖空提示时就不再另给。没有时用中文意思当提示，避免横线处有多种填法——
    // 但只挖了虚词（{{de}}）时答案由上下文决定，不给提示；中文意思里写着答案（意识到（se rendre compte de））时也不给
    const hint = noteHint || hasInlineHint(sent) ? null : autoClozeHint(note.meaningZh, sent);
    return {
      question: { text: renderSentence(sent, 'blank', { hint: noteHint, letters: s.clozeLetters }), speakText: '', lang: s.sourceLang, label: labels[0] },
      hint, cues: 'all',
      answers: [
        { text: renderSentence(sent), speakText: plain, lang: s.sourceLang, label: labels[0], raw: sent },
        { text: note.meaningZh, speakText: note.meaningZh, lang: s.targetLang1, label: labels[1] },
      ],
    };
  }
  return { ...quizSplit(note, s, labels, variant), hint: null, cues: 'all' };
}

export function SpeakBtn({ text, lang, size = 14 }: { text: string; lang: string; size?: number }) {
  if (!text) return null;
  return (
    <button type="button" className="spk" title="发音" onClick={(e) => { e.stopPropagation(); void speak(text, lang); }}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M19.07 4.93a10 10 0 010 14.14" /><path d="M15.54 8.46a5 5 0 010 7.07" /></svg>
    </button>
  );
}

/** 线索行：词族 · 出处 / 补充 */
export function Cues({ note, only }: { note: Note; only?: 'extra' }) {
  const line1 = only ? '' : [note.cueFamily, note.source].filter(Boolean).join(' · ');
  return (
    <Fr>
      {note.sense && <div className="cue sense" title="义项：这张卡考的是这个词的哪一个意思">义项 · {note.sense}</div>}
      {note.usage && <div className="cue usage" title="用法：这张卡考的结构">用法 · {note.usage}</div>}
      {!only && !!note.contexts?.length && (
        <div className="cue contexts" title="其他语境：这个词在别的搭配里的意思，只作参考，不考">
          其他语境{note.contexts.map((c) => <div key={c}>↳ {c}</div>)}
        </div>
      )}
      {note.etymology && <div className="cue etym" title="词源">⌁ {note.etymology}</div>}
      {line1 && <div className="cue">{line1}</div>}
      {note.extra && <div className="cue">{note.extra}</div>}
    </Fr>
  );
}

const STATE_LABEL: Record<Card['state'], string> = { new: '新卡', learning: '学习中', relearning: '重学', review: '' };

/** 调度状态的小标签：到期、间隔、倍率、遗忘次数 */
export function CardStats({ card, s, center, mem }: { card: Card; s: Settings; center?: boolean; mem?: Memory | null }) {
  const chips: Array<[string, string, string?]> = [];
  if (card.state !== 'review') chips.push([STATE_LABEL[card.state], 'is-blue']);
  else {
    const today = studyDay(Date.now(), s.dayStartHour);
    const dueDay = studyDay(fromIso(card.due), s.dayStartHour);
    const d = daysBetween(today, dueDay);
    chips.push([d < 0 ? `逾期${-d}天` : d === 0 ? '今天到期' : `${d}天后`, d <= 0 ? 'is-accent' : '', `下次复习 ${new Date(dayStartMs(dueDay, 0)).toLocaleDateString()}`]);
    chips.push([`间隔 ${fmtDays(card.interval)}`, '', '上次复习到下次复习之间隔多久']);
  }
  if (s.scheduler === 'fsrs') {
    if (mem) {
      const w = validWeights(s.fsrsWeights);
      const r = currentR(w, mem, studyDay(Date.now(), s.dayStartHour));
      chips.push([`记住 ${Math.round(r * 100)}%`, r < s.desiredRetention - 0.1 ? 'is-warn' : '', `FSRS 估计现在还记得的概率；稳定性 ${fmtDays(Math.max(1, Math.round(mem.s)))}（过这么久记住的概率降到 90%）`]);
      chips.push([`难度 ${mem.d.toFixed(1)}`, mem.d >= 7 ? 'is-warn' : '', 'FSRS 难度 1–10：经常答忘了、困难会升高，越高间隔涨得越慢']);
    }
  } else chips.push([`倍率 ×${card.ease.toFixed(2)}`, card.ease < 2 ? 'is-warn' : '', '答"良好"时：新间隔 = 当前间隔 × 倍率。越低说明越难记']);
  if (card.lapses > 0) chips.push([`遗忘${card.lapses}次`, 'is-red', '复习时点"忘了"的次数']);
  if (card.isLeech) chips.push(['待改造', 'is-red', `遗忘达到 ${s.leechThreshold} 次：补句子、加线索后解除暂停`]);
  if (card.suspended) chips.push(['已暂停', 'is-warn']);
  return (
    <div className={`stats${center ? ' is-center' : ''}`}>
      {chips.map(([t, cls, title]) => <span key={t} className={`stat ${cls}`} title={title}>{t}</span>)}
    </div>
  );
}
