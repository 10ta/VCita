// 同步引擎：拉取远端有变化的文件 → 按 LWW 合并进本地 → 把与远端不同的本地文件打成一个提交推上去。
// 只读写数据目录（默认 VCita/）下的文件；其他 app 在同一仓库里的文件原样保留。
// 推送时如果远端被别人抢先更新（非快进，422），重新拉取合并后重试。
import { useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import Dexie from 'dexie';
import { db } from '../db/db';
import { GitHub, GitHubError, parseRepo } from './github';
import { gunzipText, gzipBytes } from '../io/pack';
import { applyRemoteFile, GZ, gitBlobSha, gitBlobShaBytes, isOurFile, localFiles, type LocalData } from './files';
import { toIso } from '../lib/time';
import { reconcileCards } from '../db/safety';

export interface SyncConfig {
  /** "owner/repo" */
  repo: string;
  branch: string;
  /** 仓库内的数据目录，默认 VCita */
  dir: string;
  token: string;
  autoSync: boolean;
}

export interface SyncState {
  /** 上次同步时双方一致的各文件 JSON 文本的 SHA（路径相对于数据目录，如 notes/2026-09.json） */
  fileShas: Record<string, string>;
  /** 上次同步时远端各文件的 blob SHA（键是仓库里的实际路径，.json.gz 带后缀）。没有时按旧版：.json 的 blob SHA 就是文本 SHA */
  remoteShas?: Record<string, string>;
  lastSyncAt?: string;
  lastCommit?: string;
}

const CONFIG_KEY = 'syncConfig';
const STATE_KEY = 'syncState';
export const DEFAULT_DIR = 'VCita';
/** 拉取时同时下载的文件数 */
const PULL_CONCURRENCY = 8;

async function mapPool<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function getSyncConfig(): Promise<SyncConfig | null> {
  return ((await db.meta.get(CONFIG_KEY))?.value as SyncConfig | undefined) ?? null;
}

export async function saveSyncConfig(cfg: SyncConfig) {
  const prev = await getSyncConfig();
  const target = (c: SyncConfig | null) => (c ? `${c.repo.toLowerCase()}#${c.branch}:${normDir(c.dir)}` : '');
  await db.transaction('rw', db.meta, async () => {
    // 换了仓库、分支或目录，旧的同步状态就不再适用
    if (target(prev) !== target(cfg)) await db.meta.delete(STATE_KEY);
    await db.meta.put({ key: CONFIG_KEY, value: cfg });
  });
}

export async function disconnectSync() {
  await db.meta.bulkDelete([CONFIG_KEY, STATE_KEY]);
}

async function getSyncState(): Promise<SyncState> {
  return ((await db.meta.get(STATE_KEY))?.value as SyncState | undefined) ?? { fileShas: {} };
}

const setSyncState = (s: SyncState) => db.meta.put({ key: STATE_KEY, value: s });

const normDir = (d: string) => d.trim().replace(/^\/+|\/+$/g, '') || DEFAULT_DIR;

export function githubFor(cfg: Pick<SyncConfig, 'repo' | 'token'>): GitHub {
  const r = parseRepo(cfg.repo);
  if (!r) throw new Error('仓库格式应为 owner/repo');
  return new GitHub(r.owner, r.repo, cfg.token);
}

// ---------- 状态（供界面订阅） ----------

export type SyncPhase = 'idle' | 'syncing' | 'ok' | 'error';
export interface SyncStatus {
  phase: SyncPhase;
  message?: string;
}

let status: SyncStatus = { phase: 'idle' };
const listeners = new Set<() => void>();
function setStatus(s: SyncStatus) {
  status = s;
  listeners.forEach((l) => l());
}
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );
}

// ---------- 同步 ----------

export interface SyncResult {
  pulled: number;
  pushed: number;
  commit: string | null;
}

const MAX_ATTEMPTS = 4;
let inflight: Promise<SyncResult> | null = null;

/** 同一时间只跑一个同步；重复调用拿到同一个结果 */
export function syncNow(): Promise<SyncResult> {
  inflight ??= runSync().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function runSync(): Promise<SyncResult> {
  const cfg = await getSyncConfig();
  if (!cfg) throw new Error('还没有配置同步');
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined')
    throw new Error('这个浏览器不支持压缩，无法同步（需要 Chrome 80+ / Safari 16.4+ / Firefox 113+）');
  setStatus({ phase: 'syncing' });
  try {
    const gh = githubFor(cfg);
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const r = await attempt(gh, cfg);
      if (r !== 'retry') {
        setStatus({
          phase: 'ok',
          message: r.pushed || r.pulled ? `拉取 ${r.pulled} 个文件，推送 ${r.pushed} 个文件` : '已是最新',
        });
        return r;
      }
    }
    throw new Error('同步期间仓库被反复更新，请稍后再试');
  } catch (e) {
    setStatus({ phase: 'error', message: (e as Error).message });
    throw e;
  }
}

async function attempt(gh: GitHub, cfg: SyncConfig): Promise<SyncResult | 'retry'> {
  const dir = normDir(cfg.dir);
  const prefix = `${dir}/`;
  const state = await getSyncState();

  // 1. 读远端：当前分支头、数据目录下各文件的 blob SHA（键是实际路径：新格式 xxx.json.gz，旧版 xxx.json）
  const head = await gh.getHead(cfg.branch);
  const remote = new Map<string, string>();
  let rootTree: string | null = null;
  if (head) {
    rootTree = await gh.getCommitTree(head);
    const tree = await gh.getTreeRecursive(rootTree);
    if (tree.truncated) throw new Error('仓库文件太多，GitHub 返回的目录列表被截断，暂不支持');
    for (const e of tree.tree) {
      if (e.type !== 'blob' || !e.path.startsWith(prefix)) continue;
      const rel = e.path.slice(prefix.length);
      if (isOurFile(rel.endsWith(GZ) ? rel.slice(0, -GZ.length) : rel)) remote.set(rel, e.sha);
    }
  }
  const lastSeen = (path: string) => state.remoteShas?.[path] ?? (path.endsWith(GZ) ? undefined : state.fileShas[path]);

  // 2. 拉取：自上次同步以来远端变过的文件（.json.gz 解压；还没升级的设备推上来的旧 .json 也照样拉）。
  //    并发下载（每个请求约 0.5–1 秒，逐个下载时 50 个文件要将近一分钟），全部下载完再按顺序合并进本地
  const toPull = [...remote].filter(([path, sha]) => lastSeen(path) !== sha);
  const texts = await mapPool(toPull, PULL_CONCURRENCY, async ([path, sha]) =>
    path.endsWith(GZ) ? gunzipText(await gh.getBlobBytes(sha)) : gh.getBlobText(sha));
  // 全部放在一个事务里合并：界面只刷新一次，而不是每个文件刷新一次
  if (toPull.length)
    await db.transaction('rw', [db.decks, db.notes, db.cards, db.logs, db.clips, db.texts, db.encounters, db.known, db.meta], async () => {
      const touched: string[] = [];
      for (let i = 0; i < toPull.length; i++) {
        const [path] = toPull[i];
        touched.push(...await applyRemoteFile(path.endsWith(GZ) ? path.slice(0, -GZ.length) : path, texts[i]));
      }
      // 两台设备在两次同步之间复习了同一张卡：按最新的复习记录补回卡片状态（无感，修正后的卡随这次推送上去）
      if (touched.length) await reconcileCards(touched);
    });
  const pulled = toPull.length;
  // 远端 .json.gz 现在的文本 SHA：这次拉了的现算，没拉的（没变）就是上次同步时一致的那个
  const pulledText = new Map<string, string>();
  for (let i = 0; i < toPull.length; i++) {
    const [path] = toPull[i];
    if (path.endsWith(GZ)) pulledText.set(path.slice(0, -GZ.length), await gitBlobSha(texts[i]));
  }

  // 3. 对比：合并后的本地文件 vs 远端。要推的：远端没有 .gz、远端还留着旧 .json（迁移），或文本不同
  const files = await localFiles();
  const localShas = new Map([...files].map(([rel, f]) => [rel, f.sha]));
  const changed = [...files].filter(([rel, f]) => {
    if (!remote.has(rel + GZ) || remote.has(rel)) return true;
    return f.sha !== (pulledText.get(rel) ?? state.fileShas[rel]);
  });

  const finish = async (commit: string | null, pushed: number, nextRemote: Map<string, string>): Promise<SyncResult> => {
    await setSyncState({
      fileShas: { ...state.fileShas, ...Object.fromEntries(pulledText), ...Object.fromEntries(localShas) },
      remoteShas: Object.fromEntries(nextRemote),
      lastSyncAt: toIso(Date.now()),
      lastCommit: commit ?? state.lastCommit,
    });
    return { pulled, pushed, commit };
  };

  if (changed.length === 0) return finish(head, 0, remote);

  // 4. 推送：每个文件压缩成 .json.gz 单独上传（每个请求都很小），再一次提交；同名旧 .json 一并删掉
  if (!head || !rootTree) {
    // 空仓库 / 分支不存在：先用 Contents API 建第一个文件，下一轮再走正常流程
    const first = changed.find(([rel]) => rel === 'profile.json') ?? changed[0];
    const bytes = await gzipBytes(first[1].text);
    await gh.putFile(prefix + first[0] + GZ, bytes, `${dir}: 初始化`, cfg.branch);
    // 记下刚推上去的版本，下一轮不会把它当成“远端变化”再拉一次
    await setSyncState({
      ...state,
      fileShas: { ...state.fileShas, [first[0]]: first[1].sha },
      remoteShas: { ...state.remoteShas, [first[0] + GZ]: await gitBlobShaBytes(bytes) },
    });
    return 'retry';
  }
  const blobs = await mapPool(changed, PULL_CONCURRENCY, async ([, f]) => gh.createBlob(await gzipBytes(f.text)));
  const nextRemote = new Map(remote);
  const entries: Array<{ path: string; sha: string | null }> = [];
  changed.forEach(([rel], i) => {
    entries.push({ path: prefix + rel + GZ, sha: blobs[i] });
    nextRemote.set(rel + GZ, blobs[i]);
    if (remote.has(rel)) { entries.push({ path: prefix + rel, sha: null }); nextRemote.delete(rel); }
  });
  const tree = await gh.createTree(rootTree, entries);
  const names = [...new Set(changed.map(([rel]) => rel.replace(/\.json$/, '').replace(/^logs\/(\d{4}-\d{2})\/(\d{2})$/, 'logs/$1-$2')))];
  const commit = await gh.createCommit(`${dir}: 更新 ${names.length > 6 ? `${names.slice(0, 6).join(', ')} 等 ${names.length} 个文件` : names.join(', ')}`, tree.sha, [head]);
  try {
    await gh.updateRef(cfg.branch, commit.sha);
  } catch (e) {
    if (e instanceof GitHubError && e.status === 422) return 'retry';
    throw e;
  }
  return finish(commit.sha, changed.length, nextRemote);
}

// ---------- 待同步计数 ----------

/** 自上次同步以来本地改动过的文件数；未配置同步时为 null */
export async function pendingFiles(data?: LocalData): Promise<number | null> {
  const [cfg, state] = await Promise.all([getSyncConfig(), getSyncState()]);
  if (!cfg) return null;
  let n = 0;
  for (const [rel, f] of await localFiles(data)) if (f.sha !== state.fileShas[rel]) n++;
  return n;
}

/**
 * 待同步文件数（全局只算一份，所有组件共用）。
 * 本地数据一变就要重算；连续作答时合并成一次：最后一次改动后 400ms 再算，算的时候只重新序列化变了的文件。
 */
const PENDING_DEBOUNCE_MS = 400;
let pending: number | null | undefined;
const pendingListeners = new Set<() => void>();
let pendingTimer: number | undefined;
let pendingRun = 0;
function schedulePending() {
  if (!pendingListeners.size) return;
  window.clearTimeout(pendingTimer);
  pendingTimer = window.setTimeout(async () => {
    const run = ++pendingRun;
    try {
      const v = await pendingFiles();
      if (run !== pendingRun) return; // 算的过程中又有新改动，以后面那次为准
      if (v !== pending) { pending = v; pendingListeners.forEach((l) => l()); }
    } catch { /* 下次改动再算 */ }
  }, pending === undefined ? 0 : PENDING_DEBOUNCE_MS);
}
function subscribePending(l: () => void) {
  pendingListeners.add(l);
  if (pendingListeners.size === 1) schedulePending();
  return () => { pendingListeners.delete(l); };
}
export const usePendingFiles = () => useSyncExternalStore(subscribePending, () => pending);

/** 本地数据每变一次就加一（用于"停手一段时间后再同步"）。不读数据，只听 Dexie 的变更通知 */
let dataVersion = 0;
const versionListeners = new Set<() => void>();
// Dexie 在本标签页和其他标签页写入后都会发这个事件，键形如 idb://vcita/cards/索引名
Dexie.on('storagemutated', (parts) => {
  const keys = Object.keys(parts).filter((k) => k.startsWith(`idb://${db.name}/`));
  if (!keys.length) return;
  schedulePending(); // 同步状态、设置（meta 表）变了也要重算
  if (keys.some((k) => /\/(decks|notes|cards|logs|clips|texts|encounters|known)\//.test(k))) {
    dataVersion++;
    versionListeners.forEach((l) => l());
  }
});
export const useChangeTick = () =>
  useSyncExternalStore((l) => { versionListeners.add(l); return () => versionListeners.delete(l); }, () => dataVersion);

/** 自动同步打开时立即同步一次（复习一轮结束时调用） */
export async function syncIfAuto() {
  if ((await getSyncConfig())?.autoSync) await syncNow().catch(() => undefined);
}
export const useSyncConfig = () => useLiveQuery(getSyncConfig, []);
export const useSyncState = () => useLiveQuery(getSyncState, []);
