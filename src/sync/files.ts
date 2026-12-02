// 本地数据 ⇄ 仓库文件（结构沿用 TimeEncre）。
// 序列化是确定性的（固定键顺序、固定排序、2 空格缩进）：同样的数据永远得到同样的文本，
// 所以能用 git blob SHA 判断"本地改了没有""远端改了没有"，GitHub 上的 diff 也可读。
//
// 仓库布局（路径相对于数据目录）：
//   profile.json              牌组、设置
//   notes/2026-09.json        笔记，按创建月份
//   cards/2026-09.json        卡片调度状态，按所属笔记的创建月份
//   logs/2026-10/02.json      复习日志，按学习日。每次同步只会改当天这一个日志文件
//   clips/2026-11.json        摘句篮，按摘下的月份
//   texts/2026-11.json        阅读页的文章，按添加的月份
//   encounters/2026-11.json   遇见记录，按月份
//   known.json                手动标为认识的词
import { db } from '../db/db';
import { getSettings, putSettingsRaw } from '../db/actions';
import { CURRENT_SCHEMA_VERSION, parseCardsFile, parseClipsFile, parseEncountersFile, parseKnownFile, parseLogsFile, parseTextsFile, parseNotesFile, parseProfileFile, type Card, type Clip, type Deck, type Encounter, type Known, type Text, type Note, type ReviewLog, type Settings } from '../schema';
import { mergeLww } from '../io/merge';
import { fromIso, monthOf } from '../lib/time';
import { sha1Hex } from '../lib/sha1';

const KEY_ORDER = [
  'schemaVersion', 'kind', 'month', 'day', 'id', 'name', 'order',
  'deckId', 'noteId', 'cardId', 'type', 'createdAt',
  'lemma', 'sentence', 'clozeSentence', 'meaningZh', 'meaningEn', 'sense', 'mine', 'contexts', 'etymology', 'cueFamily', 'promptFr', 'promptKind', 'alts', 'altNo', 'intentZh', 'hint', 'clozeHint', 'answerFr', 'extra', 'fixme', 'qcAllow', 'source', 'origin', 'altSentences', 'altIntents', 'paraphrase', 'question', 'answer', 'bridge', 'wrong', 'trap', 'root',
  'layer', 'cardTypes', 'tags', 'usedCount', 'rot',
  'state', 'due', 'interval', 'ease', 'reps', 'lapses', 'step', 'lastReviewedAt', 'isLeech', 'suspended',
  'kind', 'title', 'key', 'form', 'text', 'context', 'translation', 'gloss', 'status', 'body', 'cues', 'summary', 'textId',
  'ts', 'rating', 'prevState', 'newState', 'prevInterval', 'newInterval', 'prevEase', 'newEase', 'prevDue', 'newDue', 'elapsedMs',
  'updatedAt', 'deleted', 'legacy', 'decks', 'settings', 'notes', 'cards', 'logs', 'clips', 'texts', 'encounters', 'known',
];
const rank = (k: string) => {
  const i = KEY_ORDER.indexOf(k);
  return i < 0 ? KEY_ORDER.length : i;
};

export function canonicalize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicalize);
  if (v && typeof v === 'object') {
    const keys = Object.keys(v as object).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
    const out: Record<string, unknown> = {};
    for (const k of keys) out[k] = canonicalize((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}

export const serialize = (obj: unknown): string => JSON.stringify(canonicalize(obj), null, 2) + '\n';

/** 与 `git hash-object` 相同的 blob SHA-1 */
export const gitBlobSha = (text: string): Promise<string> => gitBlobShaBytes(new TextEncoder().encode(text));

/** 同上，二进制内容（仓库里的 .json.gz） */
export async function gitBlobShaBytes(body: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const buf = new Uint8Array(head.length + body.length);
  buf.set(head);
  buf.set(body, head.length);
  // http://局域网IP 这类非安全上下文没有 crypto.subtle，退回纯 JS 实现
  if (!globalThis.crypto?.subtle) return sha1Hex(buf);
  const digest = await crypto.subtle.digest('SHA-1', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- 仓库里存 gzip ----
// 文件在仓库里是 <路径>.json.gz（体积约为原来的 1/10，经本站转发时也远低于 Vercel 4.5 MB 的单次上限）。
// "本地改了没有 / 远端改了没有"仍按 JSON 文本的 SHA 判断：不同浏览器压缩出的字节可能不同，比文本才稳定
export const GZ = '.gz';
export async function gzipBytes(text: string): Promise<Uint8Array> {
  const blob = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return new Uint8Array(await blob.arrayBuffer());
}
export async function gunzipText(bytes: Uint8Array): Promise<string> {
  return new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

export const PROFILE_PATH = 'profile.json';
const NOTES_RE = /^notes\/(\d{4}-\d{2})\.json$/;
const CARDS_RE = /^cards\/(\d{4}-\d{2})\.json$/;
const LOGS_RE = /^logs\/(\d{4}-\d{2})\/(\d{2})\.json$/;
const CLIPS_RE = /^clips\/(\d{4}-\d{2})\.json$/;
const TEXTS_RE = /^texts\/(\d{4}-\d{2})\.json$/;
const ENC_RE = /^encounters\/(\d{4}-\d{2})\.json$/;
const KNOWN_PATH = 'known.json';
export const isOurFile = (rel: string) => rel === PROFILE_PATH || rel === KNOWN_PATH || NOTES_RE.test(rel) || CARDS_RE.test(rel) || LOGS_RE.test(rel) || CLIPS_RE.test(rel) || TEXTS_RE.test(rel) || ENC_RE.test(rel);

const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sorted = <T extends { createdAt?: string; ts?: string; id: string }>(list: T[], key: 'createdAt' | 'ts') =>
  list.sort((a, b) => ((a[key] ?? '') < (b[key] ?? '') ? -1 : (a[key] ?? '') > (b[key] ?? '') ? 1 : byId(a, b)));

function group<T>(list: T[], keyOf: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const k = keyOf(x);
    const arr = m.get(k);
    if (arr) arr.push(x);
    else m.set(k, [x]);
  }
  return m;
}

export interface LocalFile { text: string; sha: string }
export interface LocalData {
  decks: Deck[]; notes: Note[]; cards: Card[]; logs: ReviewLog[]; settings: Settings;
  /** 旧测试里构造的 LocalData 没有它 */
  clips?: Clip[];
  texts?: Text[];
  encounters?: Encounter[];
  known?: Known[];
}

/**
 * 每个文件上次序列化的结果。签名 = 文件里所有对象的 id + updatedAt：任何修改都会更新 updatedAt
 * （合并只接受更新的 updatedAt），签名没变内容就没变，可以跳过序列化和哈希。
 * 一次作答通常只改一个卡片月份文件和当天的日志文件，其余几十个文件直接用缓存。
 */
const fileCache = new Map<string, { sig: string } & LocalFile>();
/** 测试用：清空缓存，下次全部重新序列化 */
export const clearFileCache = () => { fileCache.clear(); persisted = null; };

// 跨会话的签名 → SHA 缓存（本机 cache 表，不同步）：打开 App 时算「待同步文件数」不用把几百个文件全部序列化一遍
// （6 万条复习记录时电脑上约 0.7 秒，手机上要几秒）。只存签名的哈希和文件的 SHA；要推送时才按需序列化。
// 序列化格式（键顺序、schema 版本）变了，盐跟着变，旧缓存自动作废
const PERSIST_KEY = 'fileShas';
const SALT = `${CURRENT_SCHEMA_VERSION}|${KEY_ORDER.join(',')}`;
type Persisted = Record<string, { h: string; sha: string }>;
let persisted: Persisted | null = null;
let persistDirty = false;
/** 53 位 FNV-1a 变体，够区分同一文件的不同签名 */
function hash53(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
async function loadPersisted(): Promise<Persisted> {
  if (persisted) return persisted;
  try {
    const row = await db.cache.get(PERSIST_KEY);
    const v = row?.value as { salt: string; files: Persisted } | undefined;
    persisted = v && v.salt === SALT ? { ...v.files } : {};
  } catch { persisted = {}; }
  return persisted;
}
async function savePersisted() {
  if (!persistDirty || !persisted) return;
  persistDirty = false;
  try { await db.cache.put({ key: PERSIST_KEY, value: { salt: SALT, files: persisted }, at: Date.now() }); } catch { /* 只是缓存 */ }
}
const sigOf = (list: Array<{ id: string; updatedAt: string }>) => {
  let s = '';
  for (const x of list) s += x.id + x.updatedAt + '|';
  return s;
};

export const readLocalData = async (): Promise<LocalData> => {
  const [decks, notes, cards, logs, settings, clips, texts, encounters, known] = await Promise.all([
    db.decks.toArray(), db.notes.toArray(), db.cards.toArray(), db.logs.toArray(), getSettings(), db.clips.toArray(),
    db.texts.toArray(), db.encounters.toArray(), db.known.toArray(),
  ]);
  return { decks, notes, cards, logs, settings, clips, texts, encounters, known };
};

/** 把本地数据序列化成仓库文件（路径相对于数据目录），带 blob SHA */
export async function localFiles(data?: LocalData): Promise<Map<string, LocalFile>> {
  const { decks, notes, cards, logs, settings, clips = [], texts = [], encounters = [], known = [] } = data ?? (await readLocalData());
  const v = CURRENT_SCHEMA_VERSION;
  const out = new Map<string, LocalFile>();
  const saved = await loadPersisted();
  const put = async (rel: string, sig: string, make: () => unknown) => {
    let e = fileCache.get(rel);
    if (!e || e.sig !== sig) {
      const h = hash53(`${SALT}|${sig}`);
      const p = saved[rel];
      if (p && p.h === h) {
        // 上次会话算过同样的内容：先只拿 SHA，文本等真要推送时再序列化
        let text: string | null = null;
        e = { sig, sha: p.sha, get text() { return (text ??= serialize(make())); } };
      } else {
        const text = serialize(make());
        e = { sig, text, sha: await gitBlobSha(text) };
        saved[rel] = { h, sha: e.sha };
        persistDirty = true;
      }
      fileCache.set(rel, e);
    }
    const f = e;
    out.set(rel, { sha: f.sha, get text() { return f.text; } });
  };
  // profile 很小，直接用内容当签名
  const profile = serialize({ schemaVersion: v, kind: 'profile', decks: [...decks].sort((a, b) => a.order - b.order || byId(a, b)), settings });
  await put(PROFILE_PATH, profile, () => JSON.parse(profile));
  for (const [month, list] of [...group(notes, (n) => monthOf(n.createdAt))].sort())
    await put(`notes/${month}.json`, sigOf(list), () => ({ schemaVersion: v, kind: 'notes', month, notes: sorted(list, 'createdAt') }));
  for (const [month, list] of [...group(cards, (c) => monthOf(c.createdAt))].sort())
    await put(`cards/${month}.json`, sigOf(list), () => ({ schemaVersion: v, kind: 'cards', month, cards: sorted(list, 'createdAt') }));
  for (const [day, list] of [...group(logs, (l) => l.day)].sort())
    await put(`logs/${day.slice(0, 7)}/${day.slice(8)}.json`, sigOf(list), () => ({ schemaVersion: v, kind: 'logs', day, logs: sorted(list, 'ts') }));
  for (const [month, list] of [...group(clips, (c) => monthOf(c.createdAt))].sort())
    await put(`clips/${month}.json`, sigOf(list), () => ({ schemaVersion: v, kind: 'clips', month, clips: sorted(list, 'createdAt') }));
  for (const [month, list] of [...group(texts, (t) => monthOf(t.createdAt))].sort())
    await put(`texts/${month}.json`, sigOf(list), () => ({ schemaVersion: v, kind: 'texts', month, texts: sorted(list, 'createdAt') }));
  for (const [month, list] of [...group(encounters, (e) => monthOf(e.createdAt))].sort())
    await put(`encounters/${month}.json`, sigOf(list), () => ({ schemaVersion: v, kind: 'encounters', month, encounters: sorted(list, 'createdAt') }));
  if (known.length) {
    const list = [...known].sort(byId);
    await put(KNOWN_PATH, sigOf(list), () => ({ schemaVersion: v, kind: 'known', known: list }));
  }
  for (const rel of fileCache.keys()) if (!out.has(rel)) fileCache.delete(rel);
  for (const rel of Object.keys(saved)) if (!out.has(rel)) { delete saved[rel]; persistDirty = true; }
  void savePersisted();
  return out;
}

/** 只要文本（测试和导出用） */
export async function buildLocalFiles(): Promise<Map<string, string>> {
  return new Map([...(await localFiles())].map(([rel, f]) => [rel, f.text]));
}

/** 把远端文件按"较新者胜出"合并进本地 */
/** 合并一个远端文件；返回涉及到的卡片 id（卡片文件、日志文件），供合并后修正卡片状态 */
export async function applyRemoteFile(rel: string, text: string): Promise<string[]> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`远端文件 ${rel} 不是有效的 JSON，同步已中止。`);
  }
  if (rel === PROFILE_PATH) {
    const p = parseProfileFile(raw);
    await db.transaction('rw', [db.decks, db.meta], async () => {
      await mergeLww(db.decks, p.decks);
      const cur = await getSettings();
      if (fromIso(p.settings.updatedAt) > fromIso(cur.updatedAt)) await putSettingsRaw(p.settings);
    });
  } else if (NOTES_RE.test(rel)) {
    const f = parseNotesFile(raw);
    await db.transaction('rw', db.notes, () => mergeLww(db.notes, f.notes));
  } else if (CARDS_RE.test(rel)) {
    const f = parseCardsFile(raw);
    await db.transaction('rw', db.cards, () => mergeLww(db.cards, f.cards));
    return f.cards.map((c) => c.id);
  } else if (LOGS_RE.test(rel)) {
    const f = parseLogsFile(raw);
    await db.transaction('rw', db.logs, () => mergeLww(db.logs, f.logs));
    return f.logs.map((l) => l.cardId);
  } else if (CLIPS_RE.test(rel)) {
    const f = parseClipsFile(raw);
    await db.transaction('rw', db.clips, () => mergeLww(db.clips, f.clips));
  } else if (TEXTS_RE.test(rel)) {
    const f = parseTextsFile(raw);
    await db.transaction('rw', db.texts, () => mergeLww(db.texts, f.texts));
  } else if (ENC_RE.test(rel)) {
    const f = parseEncountersFile(raw);
    await db.transaction('rw', db.encounters, () => mergeLww(db.encounters, f.encounters));
  } else if (rel === KNOWN_PATH) {
    const f = parseKnownFile(raw);
    await db.transaction('rw', db.known, () => mergeLww(db.known, f.known));
  }
  return [];
}
