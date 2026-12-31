import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useDecks, useOnboarded } from './db/hooks';
import { ensureDeck } from './db/actions';
import { useSyncConfig } from './sync/engine';
import { useDeckQueue } from './features/review/useDeckQueue';
import { usePrefs, setPrefs } from './ui/prefs';
import { useHotkeys, useNarrow, useNow } from './ui/hooks';
import { Toaster } from './ui/toast';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { AutoSync, SyncBadge } from './sync/SyncBadge';
import { UpdateBadge } from './ui/UpdateBadge';
import { Logo } from './ui/Logo';
import { ReviewPage } from './features/review/ReviewPage';
import { Onboarding } from './features/Onboarding';
import { LocalHint } from './features/LocalHint';
import { dailySnapshot } from './db/snapshots';
import { FrProvider } from './features/FrText';

// 复习页在主包里；其他页面第一次打开时才加载（首屏少下载、少解析一半以上的代码）
const LibraryPage = lazy(() => import('./features/library/LibraryPage').then((m) => ({ default: m.LibraryPage })));
const AddPage = lazy(() => import('./features/add/AddPage').then((m) => ({ default: m.AddPage })));
const JournalPage = lazy(() => import('./features/journal/JournalPage').then((m) => ({ default: m.JournalPage })));
const FramesPage = lazy(() => import('./features/frames/FramesPage').then((m) => ({ default: m.FramesPage })));
const StatsPage = lazy(() => import('./features/stats/StatsPage').then((m) => ({ default: m.StatsPage })));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const Help = lazy(() => import('./features/Help').then((m) => ({ default: m.Help })));

const NAV = [
  { key: 'review', label: '复习' },
  { key: 'library', label: '词库' },
  { key: 'frames', label: '语块' },
  { key: 'journal', label: '日记' },
  { key: 'add', label: '添加' },
  { key: 'stats', label: '统计' },
  { key: 'settings', label: '设置' },
] as const;
type RouteKey = (typeof NAV)[number]['key'];

function readRoute(): RouteKey {
  const key = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  // 牌组管理并进了设置：旧链接跳到设置里的牌组分类
  // 阅读页并进了 添加 → 短文挖词
  if (key === 'read') {
    history.replaceState(null, '', '#/add?tab=text');
    return 'add';
  }
  if (key === 'decks') {
    history.replaceState(null, '', '#/settings?s=decks');
    return 'settings';
  }
  return (NAV.find((n) => n.key === key)?.key ?? 'review') as RouteKey;
}
function useRoute(): RouteKey {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const on = () => setRoute(readRoute());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function App() {
  const route = useRoute();
  const onboarded = useOnboarded();
  const decks = useDecks();
  const prefs = usePrefs();
  const [now] = useNow(60_000);
  const [help, setHelp] = useState(false);
  const narrow = useNarrow();
  /** 手机：复习页把计数放进顶栏这一格（ReviewPage 用 portal 渲染进来） */
  const [topSlot, setTopSlot] = useState<HTMLElement | null>(null);
  /** 手机：复习页的「显示答案」/ 评分按钮放在滚动区下面的这一格 */
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
  const nav = useRef<HTMLElement>(null);

  const deckId = decks?.find((d) => d.id === prefs.deckId)?.id ?? decks?.[0]?.id ?? null;

  // 和复习页、统计页同一个队列（同一份新卡计划），数字一定一样
  const counts = useDeckQueue(deckId, { now })?.counts ?? null;

  useEffect(() => {
    document.title = `${NAV.find((n) => n.key === route)?.label ?? ''} · VCita`;
  }, [route]);

  // 手机上导航是可拖动的一行：当前页的标签没露全时拖到露出来
  useEffect(() => {
    const el = nav.current;
    const on = el?.querySelector<HTMLElement>('[aria-current]');
    if (!el || !on || el.scrollWidth <= el.clientWidth) return;
    const a = on.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (a.left < b.left || a.right > b.right) el.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  }, [route, narrow, onboarded]);

  // 鼠标点按钮时不让按钮拿到焦点，之后按空格就不会误触这个按钮
  useEffect(() => {
    const md = (e: MouseEvent) => { if (e.button === 0 && (e.target as HTMLElement).closest?.('button')) e.preventDefault(); };
    window.addEventListener('mousedown', md, true);
    return () => window.removeEventListener('mousedown', md, true);
  }, []);

  useHotkeys((k) => (k === '?' ? void setHelp(true) : false));

  // 每日自动快照：打开时检查一次，开着的时候每小时再检查（跨过午夜也会补上）
  useEffect(() => {
    if (!onboarded) return;
    const run = () => void dailySnapshot().catch((e) => console.warn('VCita：每日快照失败', e));
    const first = window.setTimeout(run, 5000);
    const t = window.setInterval(run, 3_600_000);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [onboarded]);

  if (onboarded === undefined) return null;
  if (!onboarded && route !== 'settings') return <><Onboarding /><Toaster /></>;

  const studyShell = narrow && route === 'review' && !!deckId;
  const todo = counts ? counts.learning + counts.review + counts.new : 0;
  return (
    // 手机复习页：整页不滚，只有 app-scroll 里滚，底部按钮是普通的一行。
    // 用 position: fixed 的话，整页滚动会让浏览器地址栏收起、展开，可视高度一直变，按钮跟着抖
    <div className={`app${studyShell ? ' is-shell' : ''}`}>
      <div className="app-scroll">
      <header className="top">
        <a className="brand" href="#/review"><Logo />VCita</a>
        {decks && decks.length > 1 && (
          <select className="deck-select" value={deckId ?? ''} onChange={(e) => setPrefs({ deckId: e.target.value })} aria-label="当前牌组">
            {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        {narrow ? <span className="top-slot" ref={setTopSlot} /> : <span className="grow" />}
        <UpdateBadge />
        <ErrorBoundary area="同步状态"><SyncBadge /></ErrorBoundary>
        {/* 手机复习页：说明放在操作行最后，这一行留给计数 */}
        {!studyShell && <button type="button" className="help-btn" onClick={() => setHelp(true)} title="说明 (?)">?</button>}
      </header>
      <nav className="nav" aria-label="主导航" ref={nav}>
        {NAV.map((n) => (
          <a key={n.key} href={`#/${n.key}`} aria-current={route === n.key ? 'page' : undefined}>
            {n.label}
            {n.key === 'review' && todo > 0 && !(narrow && route === 'review') && <span className="nav-count">{todo}</span>}
          </a>
        ))}
      </nav>
      <ErrorBoundary area="自动同步"><AutoSync /></ErrorBoundary>
      <FrProvider>
      <main>
        {route === 'review' && <ErrorBoundary area="提醒"><LocalHint /></ErrorBoundary>}
        <ErrorBoundary key={route} area="页面">
          <Suspense fallback={null}>
          {route === 'settings' ? <SettingsPage /> : !deckId ? <NoDeck />
            : route === 'review' ? <ReviewPage deckId={deckId} topSlot={topSlot} barSlot={barSlot} onHelp={() => setHelp(true)} />
            : route === 'library' ? <LibraryPage deckId={deckId} />
            : route === 'add' ? <AddPage deckId={deckId} />
            : route === 'frames' ? <FramesPage deckId={deckId} />
            : route === 'journal' ? <JournalPage deckId={deckId} />
            : <StatsPage deckId={deckId} />}
          </Suspense>
        </ErrorBoundary>
      </main>
      </FrProvider>
      </div>
      {studyShell && <div ref={setBarSlot} />}
      {help && <Suspense fallback={null}><Help onClose={() => setHelp(false)} /></Suspense>}
      <Toaster />
    </div>
  );
}

/** 还没有牌组：多半是刚连上 GitHub、第一次同步还没完成 */
function NoDeck() {
  const cfg = useSyncConfig();
  return (
    <div className="empty">
      <p>还没有牌组</p>
      {cfg ? <p className="muted small">已连接 GitHub：同步完成后牌组会出现在这里。也可以在设置里点"立即同步"。</p>
        : <p className="muted small">在设置里连接 GitHub 数据仓库并同步，或者新建一个牌组。</p>}
      <div className="row" style={{ justifyContent: 'center' }}>
        <a className="btn" href="#/settings">去设置</a>
        <button type="button" className="btn" onClick={() => void ensureDeck()}>新建牌组</button>
      </div>
    </div>
  );
}
