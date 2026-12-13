import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 假的 Audio：记下播放的地址，play 立即成功
const played: string[] = [];
class FakeAudio {
  src: string; onended: (() => void) | null = null; onerror: (() => void) | null = null;
  constructor(src: string) { this.src = src; }
  play() { played.push(this.src); return Promise.resolve(); }
  pause() {} load() {} removeAttribute() {}
}

describe('发音缓存', () => {
  beforeEach(async () => {
    vi.resetModules();
    played.length = 0;
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    const { db } = await import('../src/db/db');
    await db.audio.clear();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('经同站代理下载一次，存进本机；之后播放不再请求', async () => {
    const fetchMock = vi.fn(async () => new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }), { headers: { 'content-type': 'audio/mpeg' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { preloadSpeech, speak } = await import('../src/lib/speech');
    const { db } = await import('../src/db/db');
    preloadSpeech('Bonjour tout le monde.', 'fr');
    await vi.waitFor(async () => expect(await db.audio.count()).toBe(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('./api/tts?q=');
    await speak('Bonjour tout le monde.', 'fr');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(played).toEqual(['blob:x']);
  });

  it('代理不可用（本地开发 404）：不再试代理，退回直连 Google 播放', async () => {
    const fetchMock = vi.fn(async () => new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { preloadSpeech, speak } = await import('../src/lib/speech');
    await speak('Salut.', 'fr');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // 直接播放：先试代理地址（Audio 直接播），成功就记住
    expect(played[0]).toContain('api/tts');
    preloadSpeech('Encore une phrase.', 'fr');
    await speak('Encore une phrase.', 'fr');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('预加载被限流（429）时隔一会儿再试一次', async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => (++calls === 1
      ? new Response('slow down', { status: 429, headers: { 'content-type': 'text/plain' } })
      : new Response(new Blob([new Uint8Array([1])], { type: 'audio/mpeg' }), { headers: { 'content-type': 'audio/mpeg' } })));
    vi.stubGlobal('fetch', fetchMock);
    const { preloadSpeech } = await import('../src/lib/speech');
    const { db } = await import('../src/db/db');
    preloadSpeech('Une phrase limitée.', 'fr');
    await vi.waitFor(async () => expect(await db.audio.count()).toBe(1), { timeout: 4000 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('一次预加载很多句：同时最多 3 个网络请求', async () => {
    let live = 0, peak = 0;
    const fetchMock = vi.fn(async () => {
      live++; peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 20));
      live--;
      return new Response(new Blob([new Uint8Array([1])], { type: 'audio/mpeg' }), { headers: { 'content-type': 'audio/mpeg' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { preloadSpeech } = await import('../src/lib/speech');
    const { db } = await import('../src/db/db');
    for (let i = 0; i < 8; i++) preloadSpeech(`Phrase numéro ${i}.`, 'fr');
    await vi.waitFor(async () => expect(await db.audio.count()).toBe(8), { timeout: 4000 });
    expect(peak).toBeLessThanOrEqual(3);
  });

  it('换卡后的新名单排在旧预加载前面：旧的不取消，挪到最后', async () => {
    const order: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      order.push(decodeURIComponent(String(url).split('q=')[1].split('&')[0]));
      await new Promise((r) => setTimeout(r, 80));
      return new Response(new Blob([new Uint8Array([1])], { type: 'audio/mpeg' }), { headers: { 'content-type': 'audio/mpeg' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { planSpeech } = await import('../src/lib/speech');
    const { db } = await import('../src/db/db');
    planSpeech(Array.from({ length: 6 }, (_, i) => ({ text: `Ancienne ${i}.`, lang: 'fr' })));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    planSpeech([{ text: 'Nouvelle carte.', lang: 'fr' }]);
    await vi.waitFor(async () => expect(await db.audio.count()).toBe(7), { timeout: 4000 });
    expect(order[3]).toBe('Nouvelle carte.');
    expect(order.slice(4).sort()).toEqual(['Ancienne 3.', 'Ancienne 4.', 'Ancienne 5.']);
  });

  it('后台预热：本机已有的跳过，同时只占一个下载位', async () => {
    let live = 0, peak = 0;
    const fetchMock = vi.fn(async () => {
      live++; peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 20));
      live--;
      return new Response(new Blob([new Uint8Array([1])], { type: 'audio/mpeg' }), { headers: { 'content-type': 'audio/mpeg' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { warmSpeech } = await import('../src/lib/speech');
    const { db } = await import('../src/db/db');
    await db.audio.put({ key: 'fr-FR-HenriNeural|fr|Déjà là.', blob: new Blob([new Uint8Array([9])]), at: 1 });
    await warmSpeech(['Déjà là.', 'Un.', 'Deux.', 'Trois.'].map((text) => ({ text, lang: 'fr' })));
    await vi.waitFor(async () => expect(await db.audio.count()).toBe(4), { timeout: 4000 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(peak).toBe(1);
    // 再来一次：都处理过了，不再请求
    await warmSpeech([{ text: 'Un.', lang: 'fr' }]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('代理这次退到 Google（X-TTS-Engine: google）：照样播放，但不存进本机，下次打开再试 Edge', async () => {
    const fetchMock = vi.fn(async () => new Response(new Blob([new Uint8Array([1])], { type: 'audio/mpeg' }), { headers: { 'content-type': 'audio/mpeg', 'x-tts-engine': 'google' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { speak } = await import('../src/lib/speech');
    const { db } = await import('../src/db/db');
    await speak('Repli sur Google.', 'fr');
    expect(played).toEqual(['blob:x']);
    expect(await db.audio.count()).toBe(0);
    // 同一次打开页面内重听：用内存里的，不再请求
    await speak('Repli sur Google.', 'fr');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('旧版（Google）缓存的键不再命中', async () => {
    const fetchMock = vi.fn(async () => new Response(new Blob([new Uint8Array([1])], { type: 'audio/mpeg' }), { headers: { 'content-type': 'audio/mpeg', 'x-tts-engine': 'edge' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { speak } = await import('../src/lib/speech');
    const { db } = await import('../src/db/db');
    await db.audio.put({ key: 'fr|Ancien.', blob: new Blob([new Uint8Array([9])]), at: 1 });
    await speak('Ancien.', 'fr');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await db.audio.get('fr-FR-HenriNeural|fr|Ancien.')).toBeTruthy();
  });

  it('选了别的声音：请求带 v=，缓存键带声音名；代理退回别的声音时不存本机', async () => {
    const fetchMock = vi.fn(async (url: string) => new Response(new Blob([new Uint8Array([1])], { type: 'audio/mpeg' }), {
      headers: { 'content-type': 'audio/mpeg', 'x-tts-engine': 'edge', 'x-tts-voice': url.includes('Plus%20tard') ? 'fr-FR-HenriNeural' : 'fr-CA-SylvieNeural' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const { setPrefs } = await import('../src/ui/prefs');
    setPrefs({ voices: { fr: 'fr-CA-SylvieNeural' } });
    const { speak, voiceOf } = await import('../src/lib/speech');
    const { db } = await import('../src/db/db');
    expect(voiceOf('fr')).toBe('fr-CA-SylvieNeural');
    expect(voiceOf('zh-CN')).toBe('zh-CN-XiaoxiaoNeural');
    await speak('Salut Sylvie.', 'fr');
    expect(String(fetchMock.mock.calls[0][0])).toContain('&v=fr-CA-SylvieNeural');
    expect(await db.audio.get('fr-CA-SylvieNeural|fr|Salut Sylvie.')).toBeTruthy();
    // 这次 Sylvie 用不了，代理读成了 Henri：照样播放，不存
    await speak('Plus tard.', 'fr');
    expect(await db.audio.count()).toBe(1);
    setPrefs({ voices: {} });
  });
});
