// 设置 → 数据 → 自动快照：列出本机的快照，点「恢复」回到那个时间点（两次点击确认）
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { listSnapshots, restoreSnapshot } from '../../db/snapshots';
import { toast } from '../../ui/toast';
import { SetRow } from './fields';

const fmtSize = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const when = (ms: number) => new Date(ms).toLocaleString([], { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });

export function SnapshotList() {
  const list = useLiveQuery(listSnapshots, []);
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!list) return null;
  const restore = async (id: string) => {
    setBusy(true);
    try {
      const r = await restoreSnapshot(id);
      toast(`已恢复：改回 ${r.changed} 条、撤掉之后新增的 ${r.removed} 条。恢复前的状态也存了一份快照`);
    } catch (e) { toast((e as Error).message, true); }
    finally { setBusy(false); setArmed(null); }
  };
  return (
    <SetRow stack label="自动快照" hint={list.length
      ? `每天第一次打开时自动存一份；导入、合并、批量删除之类的操作前也会先存一份。只存在这台设备上（${fmtSize(list.reduce((a, s) => a + s.size, 0))}）`
      : '有了笔记以后，每天第一次打开时自动存一份；批量操作之前也会先存一份。只存在这台设备上'}>
      {list.length > 0 && (
        <>
          <button type="button" className="btn" onClick={() => setOpen(!open)}>{open ? '收起' : `查看 ${list.length} 份`}</button>
          {open && (
            <ul className="snap-list">
              {list.map((s) => (
                <li key={s.id}>
                  <span className="snap-when">{when(s.at)}</span>
                  <span className="muted small">{s.kind === 'daily' ? '每日' : `${s.label}之前`} · {s.notes} 条笔记 · {s.logs} 条复习记录 · {fmtSize(s.size)}</span>
                  <span className="grow" />
                  {armed === s.id
                    ? <button type="button" className="btn is-danger is-small" disabled={busy} onClick={() => void restore(s.id)}>{busy ? '恢复中…' : '确认恢复'}</button>
                    : <button type="button" className="btn is-small" onClick={() => setArmed(s.id)}>恢复到这里</button>}
                </li>
              ))}
            </ul>
          )}
          {armed && <p className="muted small">恢复会把词库、卡片、复习记录和设置都改回这个时间点；之后新加的会被撤掉（同步后其他设备也一样）。恢复前的状态会先存一份快照，恢复错了可以再恢复回来。</p>}
        </>
      )}
    </SetRow>
  );
}
