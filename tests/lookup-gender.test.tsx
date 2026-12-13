import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { genderInfo, parseDict } from '../src/lib/gender/dict';
import { GenderNote } from '../src/features/Lookup';

const dict = parseDict(readFileSync(new URL('../src/lib/gender/fr-dict.txt', import.meta.url), 'utf8'));

it('划词气泡里照样有词尾规则：符合规则的词也显示规则、统计、例句和常见例外（以前只在悬停迷你条里）', () => {
  const info = genderInfo(dict, 'connecteurs')!;
  expect(info.rule).toMatchObject({ isException: false, gender: 'm' });
  const html = renderToStaticMarkup(<GenderNote info={info} />);
  expect(html).toContain('规则：');
  expect(html).toContain(`-${info.rule!.suffix}`);
  expect(html).toContain(`${info.rule!.pct}% 符合`);
  if (info.rule!.exceptions.length) expect(html).toContain('常见例外：');
});

it('例外照旧标出来；形容词不加名词的词尾规则', () => {
  expect(renderToStaticMarkup(<GenderNote info={genderInfo(dict, 'image')!} />)).toContain('⚠ 例外');
  const adj = genderInfo(dict, 'belle')!;
  expect(renderToStaticMarkup(<GenderNote info={adj} />)).not.toContain('规则：');
});
