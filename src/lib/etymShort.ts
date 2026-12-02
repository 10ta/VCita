// 把 Wiktionnaire 的法语词源原文压成一行卡片用的词源（静态规则，不调接口）：
//   「Dérivé de ménage, avec le suffixe -er.」          → ménage + -er
//   「Composé de arrière et de pensée.」                → arrière + pensée
//   「Du latin albus (« blanc »), à cause de …」          → 拉丁语 albus「blanc」
//   「Emprunté au latin persecutio, dérivé de persequi …」→ 借自拉丁语 persecutio
//   「Participe présent adjectivé de appauvrir.」        → appauvrir 的现在分词转形容词
// 只给候选：编辑器里点一下才填进「词源」，用户再补中文意思（例如「blanc 白」）。认不出的句式返回 null。

const LANG: Array<[string, string]> = [
  ['latin ecclésiastique', '教会拉丁语'], ['latin populaire', '通俗拉丁语'], ['latin médiéval', '中世纪拉丁语'], ['latin scientifique', '科学拉丁语'], ['bas latin', '晚期拉丁语'],
  ['latin classique', '拉丁语'], ['latin', '拉丁语'], ['grec ancien', '古希腊语'], ['grec', '希腊语'],
  ['ancien français', '古法语'], ['moyen français', '中古法语'], ['ancien occitan', '古奥克语'], ['ancien haut allemand', '古高地德语'],
  ['anglais', '英语'], ['allemand', '德语'], ['italien', '意大利语'], ['espagnol', '西班牙语'], ['portugais', '葡萄牙语'], ['néerlandais', '荷兰语'],
  ['arabe', '阿拉伯语'], ['russe', '俄语'], ['francique', '法兰克语'], ['occitan', '奥克语'], ['provençal', '普罗旺斯语'], ['gaulois', '高卢语'],
  ['japonais', '日语'], ['chinois', '汉语'], ['turc', '土耳其语'], ['persan', '波斯语'], ['hébreu', '希伯来语'], ['picard', '皮卡第语'], ['normand', '诺曼语'],
];
const DERIV: Array<[RegExp, string]> = [
  [/^Participe présent adjectivé de /, '{0} 的现在分词转形容词'],
  [/^Participe passé adjectivé de /, '{0} 的过去分词转形容词'],
  [/^Participe présent (?:substantivé )?de /, '{0} 的现在分词'],
  [/^Participe passé (?:substantivé )?de /, '{0} 的过去分词'],
  [/^Déverbal (?:sans suffixe )?de /, '由动词 {0} 变来'],
  [/^(?:Abréviation|Apocope|Troncation) de /, '{0} 的缩略'],
  [/^Diminutif de /, '{0} 的指小词'],
  [/^Féminin de /, '{0} 的阴性'],
  [/^Substantivation de /, '{0} 转作名词'],
  [/^Nominalisation de /, '{0} 转作名词'],
  [/^Antonomase de /, '由专名 {0} 转来'],
  [/^Calque de /, '仿译 {0}'],
];

/** 第一句（不拆开 « » 里的句号） */
function firstSentence(raw: string): string {
  let s = raw.replace(/^(\s*\([^)]*\)\s*)+/, '').replace(/^Mot\s*dérivé/, 'Dérivé').replace(/\s+/g, ' ').trim();
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '«') depth++;
    else if (c === '»') depth = Math.max(0, depth - 1);
    else if ((c === '.' || c === ';') && depth === 0 && (i === s.length - 1 || s[i + 1] === ' ')) { s = s.slice(0, i); break; }
  }
  return s.trim();
}
/** 紧跟在词后面的释义（« … »）；隔了别的话的不算（那多半是更早一层词源的意思） */
const glossAfter = (rest: string) => { const m = /^\s*,?\s*\(?\s*«\s*([^»]+?)\s*»/.exec(rest); return m ? `「${m[1].replace(/\s*\(.*?\)\s*/g, ' ').trim()}」` : ''; };
/** 开头的词（到逗号、括号、« 为止） */
const headOf = (s: string) => s.split(/\s*[,(«→]|\s(?:et|ou|issu|lui-même|dérivé|avec)\s/)[0].trim();
const affixes = (s: string) => [...s.matchAll(/(?:^|\s)((?:\p{L}+-)|(?:-\p{L}+))(?=[\s,.]|$)/gu)].map((m) => m[1]);

export function condenseEtym(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const s = firstSentence(raw);
  if (!s || /^→\s*voir/i.test(s)) return null;
  if (/^(Origine|Étymologie) (inconnue|obscure|incertaine)/i.test(s)) return '来源不明';
  // 派生：Dérivé de X, avec le préfixe a- et le suffixe -b
  let m = /^Dérivé de (.+?),? avec (.+)$/i.exec(s);
  if (m) {
    const base = headOf(m[1]);
    const xs = affixes(m[2]);
    if (!base || !xs.length) return null;
    const pre = xs.filter((x) => x.endsWith('-'));
    const suf = xs.filter((x) => x.startsWith('-'));
    return [...pre, base, ...suf].join(' + ');
  }
  // 复合：Composé de A et de B / Composé de A, B et C
  m = /^Composé de (.+)$/i.exec(s);
  if (m) {
    const parts = m[1].split(/\s*,\s*|\s+et\s+(?:de\s+|d['’])?/).map((x) => x.replace(/^(de|d['’])\s*/, '').split(/\s*[(«]/)[0].trim()).filter(Boolean);
    return parts.length >= 2 && parts.every((p) => p.split(' ').length <= 3) ? parts.join(' + ') : null;
  }
  for (const [re, tpl] of DERIV) {
    if (re.test(s)) {
      const w = headOf(s.replace(re, ''));
      return w ? tpl.replace('{0}', w) : null;
    }
  }
  // 来源语言：Du latin X / De l’anglais X / Emprunté au latin X
  {
    let t = s;
    const borrowed = /^Emprunt[ée]/i.test(t);
    t = t.replace(/^Emprunt[ée]\S*\s+/i, '').replace(/^(?:à l['’]|à la |aux |au |à |du |de l['’]|de la |des |de |d['’])/i, '');
    for (const [fr, zh] of LANG) {
      if (t.toLowerCase().startsWith(`${fr} `)) {
        const after = t.slice(fr.length + 1);
        const word = headOf(after);
        if (!word || word.split(' ').length > 4) return null;
        return `${borrowed ? '借自' : ''}${zh} ${word}${glossAfter(after.slice(word.length))}`;
      }
    }
  }
  // De X (« … ») ：同语言里的来源
  // De X et du suffixe -Y
  m = /^De (.+?),? et (?:du|le|avec le) (?:préfixe|suffixe) (\S+)$/.exec(s);
  if (m) { const w = headOf(m[1]); if (w) return m[2].endsWith('-') ? `${m[2]} + ${w}` : `${w} + ${m[2]}`; }
  m = /^De (.+)$/.exec(s);
  if (m) {
    const word = headOf(m[1]);
    if (word && word.split(' ').length <= 3) return `来自 ${word}${glossAfter(m[1].slice(word.length))}`;
  }
  return null;
}
