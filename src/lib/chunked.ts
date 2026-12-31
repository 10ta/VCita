// 大数据文件（词典、Wiktionnaire、替代说法，每个 1–3 MB 文本）逐行解析。
// 同步版给测试和脚本用；异步版给 App 用：每解析十来毫秒就把主线程让出来，
// 手机上解析不再是一整段 0.3–0.6 秒的卡顿（点击、翻卡照常响应），总耗时基本不变。
import { useEffect, useState } from 'react';

export interface LineParser<T> { line(l: string): void; done(): T }

export function parseSync<T>(text: string, p: LineParser<T>): T {
  let i = 0;
  while (i < text.length) {
    let j = text.indexOf('\n', i);
    if (j < 0) j = text.length;
    const l = text.slice(i, j);
    if (l && !l.startsWith('#')) p.line(l);
    i = j + 1;
  }
  return p.done();
}

const yieldToMain = (): Promise<void> => {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return s?.yield ? s.yield() : new Promise((r) => setTimeout(r, 0));
};

/** 每处理 512 行看一次表，超过 budget 毫秒就让出主线程 */
export async function parseChunked<T>(text: string, p: LineParser<T>, budgetMs = 12): Promise<T> {
  let i = 0, n = 0;
  let t0 = performance.now();
  while (i < text.length) {
    let j = text.indexOf('\n', i);
    if (j < 0) j = text.length;
    const l = text.slice(i, j);
    if (l && !l.startsWith('#')) p.line(l);
    i = j + 1;
    if (++n % 512 === 0 && performance.now() - t0 > budgetMs) { await yieldToMain(); t0 = performance.now(); }
  }
  return p.done();
}

/** 第一次用到时下载、分段解析（不卡主线程）；之后一直留在内存里 */
export function lazy<T>(url: string, parse: (t: string) => T | Promise<T>, what: string) {
  let loading: Promise<T> | null = null;
  let loaded: T | null = null;
  const load = () => (loading ??= fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${what}下载失败：${r.status}`);
    return r.text();
  }).then(async (t) => (loaded = await parse(t))).catch((e) => { loading = null; throw e; }));
  /** 加载完之前是 null；enabled = false 时不下载 */
  const use = (enabled = true): T | null => {
    const [v, setV] = useState<T | null>(loaded);
    useEffect(() => {
      if (!enabled || v) return;
      let alive = true;
      load().then((x) => alive && setV(x)).catch((e) => console.warn(e));
      return () => { alive = false; };
    }, [enabled, v]);
    return v;
  };
  return { load, use };
}
