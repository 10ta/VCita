// 本地数据库（IndexedDB）。它是唯一的数据源；GitHub 数据仓库是它的同步副本。
import { defaultVoice } from '../../shared/edgeVoices.js';
import { ALIASES } from '../../shared/edgeVoiceData.js';
import Dexie, { type EntityTable, type Table } from 'dexie';
import type { Card, Clip, Deck, Encounter, Known, Note, ReviewLog, Text } from '../schema';

export interface MetaRow {
  key: string;
  value: unknown;
}

/** 发音音频的本机缓存：重听、离线都不用再请求（不同步，按最近使用淘汰） */
export interface AudioRow {
  key: string;
  blob: Blob;
  /** 最近一次用到的时间（毫秒） */
  at: number;
}

/** 自动快照：整库备份（gzip 后的 JSON），只存在本机、不同步。见 snapshots.ts */
export interface SnapshotRow {
  id: string;
  /** 拍下的时间（毫秒） */
  at: number;
  /** daily：每天自动；before：批量操作之前 */
  kind: 'daily' | 'before';
  /** 批量操作的名字（导入备份、合并笔记……）；每日快照为空 */
  label: string;
  notes: number;
  logs: number;
  /** 压缩后的字节数 */
  size: number;
  gz: boolean;
  data: Uint8Array | string;
}

export interface CacheRow {
  key: string;
  value: unknown;
  /** 写入时间（毫秒） */
  at: number;
}

class VocabDb extends Dexie {
  decks!: EntityTable<Deck, 'id'>;
  notes!: EntityTable<Note, 'id'>;
  cards!: EntityTable<Card, 'id'>;
  logs!: EntityTable<ReviewLog, 'id'>;
  meta!: Table<MetaRow, string>;
  clips!: EntityTable<Clip, 'id'>;
  texts!: EntityTable<Text, 'id'>;
  encounters!: EntityTable<Encounter, 'id'>;
  known!: EntityTable<Known, 'id'>;
  /** 查词 / 翻译结果的本机缓存（不同步） */
  cache!: Table<CacheRow, string>;
  audio!: Table<AudioRow, string>;
  snapshots!: Table<SnapshotRow, string>;

  constructor() {
    super('vcita');
    // 本地索引结构的版本，和数据文件的 schemaVersion 是两回事
    this.version(1).stores({
      decks: 'id',
      notes: 'id, deckId, createdAt',
      cards: 'id, noteId, deckId, due, state',
      logs: 'id, cardId, noteId, day',
      meta: 'key',
    });
    // v2：摘句篮、查词缓存
    this.version(2).stores({ clips: 'id, createdAt, status', cache: 'key' });
    // v3：阅读页的文章、遇见记录、手动标记的认识词
    this.version(3).stores({ texts: 'id, createdAt', encounters: 'id, key, textId, createdAt', known: 'id' });
    // v4：发音音频缓存
    this.version(4).stores({ audio: 'key, at' });
    // v5：自动快照
    this.version(5).stores({ snapshots: 'id, at, kind' });
    // v6：发音改用 Edge 神经语音，清掉旧的 Google 音频缓存（只在本机、不同步），之后会重新预热
    this.version(6).stores({}).upgrade((tx) => tx.table('audio').clear());
    // v7：发音的声音可以选，缓存键带声音名。v6 之后存的 edge1|语言|文字 都是默认声音读的，改名留用，不用重新下载
    this.version(7).stores({}).upgrade(async (tx) => {
      const t = tx.table('audio');
      const old = await t.where('key').startsWith('edge1|').toArray();
      const moved = old.flatMap((r) => {
        const [, lang, ...text] = r.key.split('|');
        const voice = defaultVoice(lang);
        return voice ? [{ ...r, key: `${voice}|${lang}|${text.join('|')}` }] : [];
      });
      await t.bulkPut(moved);
      await t.bulkDelete(old.map((r) => r.key));
    });
    // v8：微软把一些声音名字映射到同一个声音（fr-FR Henri / Rémy = Yves 等）。别名下存的音频改挂到实际的声音下，
    // 实际声音下已经有同一句时保留那条
    this.version(8).stores({}).upgrade(async (tx) => {
      const t = tx.table('audio');
      for (const [alias, voice] of Object.entries(ALIASES)) {
        const old = await t.where('key').startsWith(`${alias}|`).toArray();
        if (!old.length) continue;
        const moved = old.map((r) => ({ ...r, key: voice + r.key.slice(alias.length) }));
        const have = new Set((await t.bulkGet(moved.map((r) => r.key))).filter(Boolean).map((r) => r.key));
        await t.bulkPut(moved.filter((r) => !have.has(r.key)));
        await t.bulkDelete(old.map((r) => r.key));
      }
    });
  }
}

export const db = new VocabDb();
