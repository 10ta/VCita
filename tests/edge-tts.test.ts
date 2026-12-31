import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error 纯 JS 模块（发音代理在 CF / Vercel 上直接用），没有类型声明
import * as edge from '../shared/edgeTts.js';
import * as voices from '../shared/edgeVoices.js';

// 假的 WebSocket：记下发出的消息，send 完 ssml 后按 script 依次推送服务端的帧
class FakeSocket {
  sent: string[] = [];
  closed = false;
  private handlers: Record<string, Array<(ev: { data?: unknown }) => void>> = {};
  constructor(private script: Array<string | Uint8Array | 'close'>) {}
  addEventListener(type: string, fn: (ev: { data?: unknown }) => void) { (this.handlers[type] ??= []).push(fn); }
  emit(type: string, data?: unknown) { for (const fn of this.handlers[type] ?? []) fn({ data }); }
  send(msg: string) {
    this.sent.push(msg);
    if (this.sent.length === 2) queueMicrotask(() => {
      for (const f of this.script) {
        if (f === 'close') this.emit('close');
        else this.emit('message', typeof f === 'string' ? f : f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength));
      }
    });
  }
  close() { this.closed = true; }
}

/** 服务端的二进制帧：2 字节头长度 + 头 + 数据 */
function frame(head: string, data: number[]) {
  const h = new TextEncoder().encode(head);
  const b = new Uint8Array(2 + h.length + data.length);
  b[0] = h.length >> 8; b[1] = h.length & 0xff;
  b.set(h, 2); b.set(data, 2 + h.length);
  return b;
}
const audioHead = 'X-RequestId:abc\r\nContent-Type:audio/mpeg\r\nX-StreamId:1\r\nPath:audio';
const turnEnd = 'X-RequestId:abc\r\nContent-Type:application/json; charset=utf-8\r\nPath:turn.end\r\n\r\n{}';

describe('Edge 朗读协议', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('Sec-MS-GEC 令牌和 Python 版 edge-tts 7.4.2 一致，按 5 分钟取整', () => {
    // 样例来自 edge_tts.drm.generate_sec_ms_gec_v2(t)
    expect(edge.secMsGec(0)).toBe('52BC7A17B50DFEC9-28C4394775C8751CD2F6859C030C06DB1489ACAB3B3A7651831FC26895177ED6');
    expect(edge.secMsGec(1700000000)).toBe('2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2');
    expect(edge.secMsGec(1800000123)).toBe('99E54519B490BE5C-E162DB0977FBDCB9B86DD8148BF1BCDC3C0303176CE39852A42B415935C20654');
    const same = '3602E803A418F297-09ABDEB7E72255B9108BEBF54B2D32E7D6AF0948FE79CF1E593DB5E44411E49E';
    expect(edge.secMsGec(1765612800.5)).toBe(same);
    expect(edge.secMsGec(1765613099)).toBe(same);
    expect(edge.secMsGec(1765613100)).not.toBe(same);
  });

  it('默认声音：法语 Yves、中文晓晓、英文 Ava，其他语言取本国地区的；Edge 没有的语言是 null', () => {
    expect(voices.defaultVoice('fr')).toBe('fr-FR-YvesNeural');
    expect(voices.defaultVoice('fr-CA')).toBe('fr-FR-YvesNeural');
    expect(voices.defaultVoice('zh-CN')).toBe('zh-CN-XiaoxiaoNeural');
    expect(voices.defaultVoice('en')).toBe('en-US-AvaNeural');
    expect(voices.defaultVoice('de')).toMatch(/^de-DE-/);
    expect(voices.defaultVoice('la')).toBeNull();
  });

  it('声音列表：一门语言的全部地区，含官方列表里没有、实测能用的', () => {
    const fr = voices.voicesFor('fr').map((v: { name: string }) => v.name);
    expect(fr).toEqual(expect.arrayContaining(['fr-FR-YvesNeural', 'fr-FR-YvetteNeural', 'fr-CA-SylvieNeural', 'fr-BE-GerardNeural', 'fr-CH-ArianeNeural']));
    // 别名（读出来是 Yves / Yvette）不列出
    expect(fr).not.toContain('fr-FR-HenriNeural');
    expect(fr).not.toContain('fr-FR-DeniseNeural');
    expect(fr.every((n: string) => n.startsWith('fr-'))).toBe(true);
    expect(voices.voicesFor('zh-CN').some((v: { name: string }) => v.name.startsWith('zh-TW-'))).toBe(true);
    // 选了别的语言的声音、乱写的：用默认；google 原样
    expect(voices.resolveVoice('fr', 'fr-CA-SylvieNeural')).toBe('fr-CA-SylvieNeural');
    expect(voices.resolveVoice('fr', 'zh-CN-XiaoxiaoNeural')).toBe('fr-FR-YvesNeural');
    expect(voices.resolveVoice('fr', '<script>')).toBe('fr-FR-YvesNeural');
    // 以前选的别名换成实际的声音（缓存键也跟着统一）
    expect(voices.resolveVoice('fr', 'fr-FR-HenriNeural')).toBe('fr-FR-YvesNeural');
    expect(voices.resolveVoice('fr', 'fr-FR-VivienneMultilingualNeural')).toBe('fr-FR-YvetteNeural');
    expect(voices.resolveVoice('fr', 'google')).toBe('google');
    expect(voices.resolveVoice('la', undefined)).toBe('google');
    expect(voices.voiceLabel('fr-FR-VivienneMultilingualNeural')).toBe('Vivienne（多语）');
    expect(voices.voiceLabel('zh-CN-liaoning-XiaobeiNeural')).toBe('Xiaobei');
  });

  it('SSML：转义 XML 特殊字符，去掉服务不接受的控制字符', () => {
    const m = edge.ssmlMsg('Tom & Jerry <3\u000b', 'fr-FR-HenriNeural');
    expect(m).toMatch(/^X-RequestId:[0-9a-f]{32}\r\nContent-Type:application\/ssml\+xml\r\nX-Timestamp:\w{3} \w{3} \d{2} \d{4} [\d:]{8} GMT\+0000 \(Coordinated Universal Time\)Z\r\nPath:ssml\r\n\r\n/);
    expect(m).toContain("<voice name='fr-FR-HenriNeural'>");
    expect(m).toContain('Tom &amp; Jerry &lt;3 </prosody>');
    expect(edge.configMsg()).toContain('"outputFormat":"audio-24khz-48kbitrate-mono-mp3"');
    expect(edge.wsUrl(0)).toContain('&Sec-MS-GEC=52BC7A17B50DFEC9-');
  });

  it('拼起每个 audio 帧的数据，turn.end 时结束；没有数据的结束帧、其他帧跳过', async () => {
    const ws = new FakeSocket([
      'X-RequestId:abc\r\nPath:turn.start\r\n\r\n{}',
      frame(audioHead, [0xff, 0xf3, 1]),
      frame('X-RequestId:abc\r\nPath:audio', []),
      frame(audioHead, [2, 3]),
      turnEnd,
    ]);
    const mp3 = await edge.synthesize(ws, 'Bonjour.', 'fr-FR-HenriNeural');
    expect([...mp3]).toEqual([0xff, 0xf3, 1, 2, 3]);
    expect(ws.sent[0]).toContain('Path:speech.config');
    expect(ws.sent[1]).toContain('Bonjour.');
    expect(ws.closed).toBe(true);
  });

  it('CF Workers 收到的二进制是 Blob：照样按顺序拼起来', async () => {
    class BlobSocket extends FakeSocket {
      override emit(type: string, data?: unknown) { super.emit(type, data instanceof ArrayBuffer ? new Blob([data]) : data); }
    }
    const ws = new BlobSocket([frame(audioHead, [1, 2]), frame(audioHead, [3]), turnEnd]);
    expect([...await edge.synthesize(ws, 'Bonjour.', 'v')]).toEqual([1, 2, 3]);
  });

  it('一点音频都没收到、或 turn.end 之前断开：报错', async () => {
    await expect(edge.synthesize(new FakeSocket([turnEnd]), 'x', 'v')).rejects.toThrow(/no audio/);
    await expect(edge.synthesize(new FakeSocket([frame(audioHead, [1]), 'close']), 'x', 'v')).rejects.toThrow(/closed/);
  });

  it('代理：Edge 成功返回 mp3 并标 edge；失败退到 Google 并标 google、不让缓存', async () => {
    const ok = () => Promise.resolve(new FakeSocket([frame(audioHead, [7, 8]), turnEnd]));
    const r1 = await edge.ttsResponse(new Request('https://x/api/tts?q=Salut&tl=fr'), ok);
    expect(r1.headers.get('X-TTS-Engine')).toBe('edge');
    expect([...new Uint8Array(await r1.arrayBuffer())]).toEqual([7, 8]);

    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/mpeg' } }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r2 = await edge.ttsResponse(new Request('https://x/api/tts?q=Salut&tl=fr'), () => Promise.reject(new Error('403')));
    expect(r2.headers.get('X-TTS-Engine')).toBe('google');
    expect(r2.headers.get('Cache-Control')).toBe('no-store');
    expect(String(fetchMock.mock.calls[0][0])).toContain('translate.google.com/translate_tts');

    // 没有 Edge 声音的语言直接走 Google，可以缓存
    const r3 = await edge.ttsResponse(new Request('https://x/api/tts?q=Salve&tl=la'), ok);
    expect(r3.headers.get('X-TTS-Engine')).toBe('google');
    expect(r3.headers.get('Cache-Control')).toContain('max-age=86400');

    expect((await edge.ttsResponse(new Request('https://x/api/tts?q=' + 'a'.repeat(201)), ok)).status).toBe(400);
  });

  it('代理：用选的声音；它用不了退到默认声音（不让缓存）；v=google 直接用 Google', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const used: string[] = [];
    const open = (failing: string | null) => () => {
      const ws = new FakeSocket([frame(audioHead, [1]), turnEnd]);
      const send = ws.send.bind(ws);
      ws.send = (m: string) => {
        const v = /<voice name='([^']+)'>/.exec(m)?.[1];
        if (v) { used.push(v); if (v === failing) { queueMicrotask(() => ws.emit('close')); ws.sent.push(m); return; } }
        send(m);
      };
      return Promise.resolve(ws);
    };
    const r1 = await edge.ttsResponse(new Request('https://x/api/tts?q=Salut&tl=fr&v=fr-CA-SylvieNeural'), open(null));
    expect(r1.headers.get('X-TTS-Voice')).toBe('fr-CA-SylvieNeural');
    expect(r1.headers.get('Cache-Control')).toContain('immutable');

    used.length = 0;
    const r2 = await edge.ttsResponse(new Request('https://x/api/tts?q=Salut&tl=fr&v=fr-CA-SylvieNeural'), open('fr-CA-SylvieNeural'));
    expect(used).toEqual(['fr-CA-SylvieNeural', 'fr-FR-YvesNeural']);
    expect(r2.headers.get('X-TTS-Voice')).toBe('fr-FR-YvesNeural');
    expect(r2.headers.get('Cache-Control')).toBe('no-store');

    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/mpeg' } }));
    vi.stubGlobal('fetch', fetchMock);
    used.length = 0;
    const r3 = await edge.ttsResponse(new Request('https://x/api/tts?q=Salut&tl=fr&v=google'), open(null));
    expect(used).toEqual([]);
    expect(r3.headers.get('X-TTS-Voice')).toBe('google');
  });
});
