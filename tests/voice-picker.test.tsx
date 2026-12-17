import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { VoicePicker } from '../src/features/VoicePicker';

it('声音下拉框：默认、这门语言按地区分组的全部声音、Google 旧引擎', () => {
  const html = renderToStaticMarkup(<VoicePicker lang="fr" />);
  expect(html).toContain('默认（Yves）');
  expect(html).toContain('value="fr-FR-YvetteNeural">Yvette · 女');
  expect(html).toContain('value="fr-CA-AntoineNeural">Antoine · 男');
  expect((html.match(/<optgroup/g) ?? []).length).toBe(4); // 法国、比利时、加拿大、瑞士
  expect(html).not.toContain('en-US-');
  expect(html).not.toContain('Henri'); // 别名（读出来是 Yves）不列出
  expect(html).toContain('value="google"');
  expect(html).toContain('试听');
  // 复习页的紧凑版不带试听按钮
  expect(renderToStaticMarkup(<VoicePicker lang="zh-CN" compact />)).not.toContain('试听');
});
