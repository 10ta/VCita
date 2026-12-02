// 不连接 GitHub 也能用：数据只在这台设备的浏览器（IndexedDB）里。
// 这里管本机模式下的提醒：持久存储状态、上次导出备份的时间、计时页提示条的“暂不提醒”。
// 这几项只是本机状态，存在 localStorage，不随同步走。
import { useEffect, useState } from 'react';

const EXPORT_KEY = 'vcita.lastExportAt';
const SNOOZE_KEY = 'vcita.localHintSnoozedAt';
/** 没导出过、或导出 / 暂不提醒已超过这么久，计时页就再提醒一次 */
export const LOCAL_REMIND_MS = 14 * 86_400_000;

const readNum = (key: string) => {
  try {
    const v = Number(globalThis.localStorage?.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
};
const writeNum = (key: string, v: number) => {
  try {
    localStorage.setItem(key, String(v));
  } catch {
    /* 存不下就算了，只是少一次提醒 */
  }
};

export const lastExportAt = () => readNum(EXPORT_KEY);
export const markExported = () => writeNum(EXPORT_KEY, Date.now());
export const snoozeLocalHint = () => writeNum(SNOOZE_KEY, Date.now());

/** 计时页该不该提醒：最近导出过或刚点过“暂不提醒”就不提醒 */
export function localHintDue(now: number): boolean {
  const last = Math.max(lastExportAt() ?? 0, readNum(SNOOZE_KEY) ?? 0);
  return now - last > LOCAL_REMIND_MS;
}

/** 浏览器是否已授予持久存储；null = 不支持或查不到。request() 再申请一次（部分浏览器要用户点击才会弹窗） */
export function usePersisted() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
  }, []);
  const request = async () => {
    try {
      setPersisted((await navigator.storage?.persist?.()) ?? null);
    } catch {
      setPersisted(null);
    }
  };
  return { persisted, request };
}
