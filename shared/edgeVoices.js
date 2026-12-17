// Edge 朗读的全部声音（客户端的设置、复习页的声音下拉框，和发音代理的校验、默认声音共用）。
// 数据在 edgeVoiceData.js，由 scripts/probe-voices.py 生成：官方列表加上实测能合成的未列出名字，
// 按解码后的波形去掉别名（微软会把一些名字映射到同一个声音，如 fr-FR 的 Henri / Rémy 都是 Yves）
import { VOICE_DATA, ALIASES } from './edgeVoiceData.js';

export const VOICE_LIST = VOICE_DATA.trim().split('\n').map((l) => { const [name, g] = l.split(' '); return { name, female: g === 'F' }; });

/** 别名换成实际的声音：'fr-FR-HenriNeural' → 'fr-FR-YvesNeural'；不是别名的原样返回 */
export const canonicalVoice = (name) => ALIASES[name] ?? name;

/** 语言代码取主语言：'zh-CN' → 'zh'，'fr' → 'fr' */
export const langBase = (lang) => String(lang || '').toLowerCase().split(/[-_]/)[0];

/** 特殊值：不用 Edge，用 Google TTS（旧引擎） */
export const GOOGLE = 'google';

/** 默认声音：法语 Yves（以前的 Henri 就是它）、中文晓晓、英文 Ava；其他语言取本国地区的第一个（de → de-DE），没有就取这门语言的第一个 */
const PREFERRED = { fr: 'fr-FR-YvesNeural', zh: 'zh-CN-XiaoxiaoNeural', en: 'en-US-AvaNeural' };

/** 这门语言的全部声音（按地区、名字排序） */
export function voicesFor(lang) {
  const b = langBase(lang);
  return b ? VOICE_LIST.filter((v) => v.name.split('-')[0] === b) : [];
}

/** 这门语言的默认声音；Edge 没有这门语言时返回 null（只能用 Google） */
export function defaultVoice(lang) {
  const b = langBase(lang);
  if (PREFERRED[b]) return PREFERRED[b];
  const all = voicesFor(b);
  return (all.find((v) => v.name.startsWith(`${b}-${b.toUpperCase()}-`)) ?? all[0])?.name ?? null;
}

/** 名字像 Edge 声音、并且是这门语言的（不在列表里的也放行：微软的列表不全） */
export function isVoiceFor(voice, lang) {
  return typeof voice === 'string' && /^[a-z]{2,3}-[A-Z]{2,3}(-[a-z]+)?-[A-Za-z]+Neural$/.test(voice) && voice.split('-')[0] === langBase(lang);
}

/** 实际要用的声音：选了的（合法，别名换成实际的声音）→ 默认；选了 Google 或 Edge 没有这门语言时是 'google' */
export function resolveVoice(lang, chosen) {
  if (chosen === GOOGLE) return GOOGLE;
  if (chosen && isVoiceFor(chosen, lang)) return canonicalVoice(chosen);
  return defaultVoice(lang) ?? GOOGLE;
}

/** 下拉框里显示的名字：'fr-CA-SylvieNeural' → 'Sylvie'，'fr-FR-VivienneMultilingualNeural' → 'Vivienne（多语）' */
export function voiceLabel(name) {
  const short = name.split('-').pop().replace(/Neural$/, '');
  return short.endsWith('Multilingual') ? `${short.replace(/Multilingual$/, '')}（多语）` : short;
}
