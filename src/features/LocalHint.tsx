import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { useSyncConfig } from '../sync/engine';
import { localHintDue, snoozeLocalHint } from '../sync/local';

/** 本机模式的提醒：已经有词、没连同步、两周内没导出过备份时出现；“两周内不再提醒”后两周内不再出现 */
export function LocalHint() {
  const cfg = useSyncConfig();
  const notes = useLiveQuery(() => db.notes.count(), []);
  const [due, setDue] = useState(() => localHintDue(Date.now()));
  if (cfg !== null || !notes || !due) return null;
  return (
    <p className="local-note local-hint" role="status">
      词库目前只保存在这个浏览器里，清理浏览器数据或换设备就会丢失。{' '}
      <a href="#/settings?s=sync">连接同步或导出备份 ›</a>{' '}
      <button type="button" className="btn is-small" onClick={() => { snoozeLocalHint(); setDue(false); }}>两周内不再提醒</button>
    </p>
  );
}
