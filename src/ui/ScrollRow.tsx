import { useEffect, useRef, type ReactNode } from 'react';

/** 单行、放不下时左右拖动的一行；还有内容没露出来的那一侧渐隐（data-more），提示可以拖 */
export function ScrollRow({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const mark = () => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    el.dataset.more = left && right ? 'both' : left ? 'left' : right ? 'right' : '';
  };
  // 按钮的数量和文字会变（待修 2、听力卡：全部），每次渲染后重新量一遍
  useEffect(mark);
  useEffect(() => {
    window.addEventListener('resize', mark);
    return () => window.removeEventListener('resize', mark);
  }, []);
  return <div ref={ref} className={`scroll-row${className ? ` ${className}` : ''}`} onScroll={mark}>{children}</div>;
}
