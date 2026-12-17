// 发音声音选择：一门语言的全部 Edge 声音（按地区分组）+ Google 旧引擎。设置页和复习页共用。
// 选择存在本机偏好 prefs.voices（按主语言），改了立刻用新声音试读一句
import { GOOGLE, canonicalVoice, defaultVoice, langBase, voiceLabel, voicesFor } from '../../shared/edgeVoices.js';
import { setPrefs, usePrefs } from '../ui/prefs';
import { speak } from '../lib/speech';

/** 试读用的句子（没有的语言不试读，除非调用方给了 sample） */
const SAMPLES: Record<string, string> = {
  fr: 'Bonjour ! Je lirai vos cartes avec cette voix.',
  zh: '你好，我会用这个声音读你的卡片。',
  en: 'Hello! I will read your cards with this voice.',
};

const regionName = (() => {
  let dn: Intl.DisplayNames | null = null;
  try { dn = new Intl.DisplayNames(['zh-CN'], { type: 'region' }); } catch { /* 老浏览器 */ }
  return (code: string) => { try { return dn?.of(code) ?? code; } catch { return code; } };
})();

/** 'zh-CN-liaoning' → '中国 · liaoning'；'fr-CA' → '加拿大' */
function groupLabel(locale: string) {
  const [, region, ...rest] = locale.split('-');
  return [regionName(region), ...rest].join(' · ');
}

export function VoicePicker({ lang, sample, compact }: { lang: string; sample?: string; compact?: boolean }) {
  const prefs = usePrefs();
  const base = langBase(lang);
  const voices = voicesFor(lang);
  const def = defaultVoice(lang);
  // 以前选的如果是别名（如 Henri），显示成实际的声音（Yves）
  const stored = prefs.voices?.[base];
  const chosen = stored ? canonicalVoice(stored) : '';
  const text = sample?.trim() || SAMPLES[base];

  const groups = new Map<string, typeof voices>();
  for (const v of voices) {
    const loc = v.name.split('-').slice(0, -1).join('-');
    groups.set(loc, [...(groups.get(loc) ?? []), v]);
  }
  const pick = (value: string) => {
    const next = { ...prefs.voices };
    if (value) next[base] = value; else delete next[base];
    setPrefs({ voices: next });
    if (text) void speak(text, lang);
  };

  return (
    <span className={`voice-pick${compact ? ' is-compact' : ''}`}>
      <select aria-label="发音声音" title={`${lang} 的发音声音（只存在这台设备）`} value={chosen} onChange={(e) => pick(e.target.value)}>
        <option value="">{def ? `默认（${voiceLabel(def)}）` : '默认（Google）'}</option>
        {[...groups].map(([loc, vs]) => (
          <optgroup key={loc} label={groupLabel(loc)}>
            {vs.map((v) => <option key={v.name} value={v.name}>{voiceLabel(v.name)} · {v.female ? '女' : '男'}</option>)}
          </optgroup>
        ))}
        <option value={GOOGLE}>Google（旧引擎）</option>
      </select>
      {text && !compact && <button type="button" className="btn" onClick={() => void speak(text, lang)}>试听</button>}
    </span>
  );
}
