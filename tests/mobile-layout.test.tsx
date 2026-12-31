// @vitest-environment happy-dom
// 手机版式里靠 useNarrow 切换的部分：待修菜单搬到 body（操作行会裁掉它）、任务条用短句、同一套组件在桌面不变
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FixButton, TaskBand, TASKS } from '../src/features/review/ReviewParts';
import type { Note } from '../src/schema';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const mount = (narrow: boolean, el: React.ReactNode) => {
  vi.stubGlobal('matchMedia', () => ({ matches: narrow, addEventListener() {}, removeEventListener() {} }));
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
};
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const note = { id: 'n1', fixme: undefined } as unknown as Note;
const down = (el: Element) => act(() => { el.dispatchEvent(new Event('pointerdown', { bubbles: true })); });

describe('待修菜单', () => {
  it('手机：渲染到 body，点菜单里面不关，点外面关掉', () => {
    const host = mount(true, <FixButton note={note} cardType="cloze" />);
    act(() => host.querySelector('button')!.click());
    const sheet = document.querySelector('.fix-menu.is-sheet')!;
    expect(sheet.parentElement).toBe(document.body);
    down(sheet.querySelector('button')!);
    expect(document.querySelector('.fix-menu')).not.toBeNull();
    down(document.body);
    expect(document.querySelector('.fix-menu')).toBeNull();
  });
  it('桌面：仍在按钮旁边', () => {
    const host = mount(false, <FixButton note={note} cardType="cloze" />);
    act(() => host.querySelector('button')!.click());
    expect(host.querySelector('.fix-wrap > .fix-menu:not(.is-sheet)')).not.toBeNull();
  });
});

it('任务条：手机用短句，桌面用完整说明', () => {
  expect(mount(true, <TaskBand t={TASKS.production} />).textContent).toBe('说出来 · 换掉高亮部分');
  expect(mount(false, <TaskBand t={TASKS.production} />).textContent).toBe('说出来 · 用更地道的说法换掉高亮部分');
});
