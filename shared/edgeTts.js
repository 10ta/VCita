// 微软 Edge「大声朗读」神经语音的协议（移植自 Python 包 edge-tts 7.4.2：constants.py、drm.py、protocol.py、communicate.py）。
// 只给发音代理用：functions/api/tts.js（CF Pages）和 api/tts.js（Vercel）各自注入 WebSocket 连接，这里不碰网络。
import { GOOGLE, defaultVoice, resolveVoice } from './edgeVoices.js';

// 微软会不时改接口：先比对最新版 edge-tts 的常量和 drm.py，再改这里；tests/edge-tts.test.ts 里的令牌样例来自 Python 版。

export const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const CHROMIUM_FULL_VERSION = '143.0.3650.75';
const CHROMIUM_MAJOR = CHROMIUM_FULL_VERSION.split('.')[0];
export const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const BASE = 'speech.platform.bing.com/consumer/speech/synthesize/readaloud';

/** 连 WebSocket 时要带的请求头（浏览器里的 WebSocket 设不了 Origin，所以只能在服务端连） */
export function wsHeaders() {
  return {
    Pragma: 'no-cache',
    'Cache-Control': 'no-cache',
    Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR}.0.0.0`,
    'Accept-Language': 'en-US,en;q=0.9',
    Cookie: `muid=${hex(randomBytes(16))};`,
  };
}

/** 这门语言默认的 Edge 声音；Edge 没有这门语言时返回 null（代理改走 Google）。声音列表在 shared/edgeVoices.js */
export const voiceFor = defaultVoice;

// ---- Sec-MS-GEC 令牌（v2）----
// 本质是 SHA-256(57 字节密钥 + 时间戳 + 令牌)，密钥以「处理到一半的状态」写死在常量里；再加一段 CS64 校验。
// 逐行照搬 drm.py，只把 Python 的大整数运算换成 32 位：乘法用 Math.imul，取模用 >>> 0
const WIN_EPOCH = 11644473600;
const SHA_INITIAL = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19];
const SHA_STATE = [0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2];
const SHA_SCHEDULE = [0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6, 0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564];
const K = [
  0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5, 0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
  0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA, 0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
  0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85, 0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
  0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3, 0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
];
const SHA_ADJUSTMENT = 0xC9DC06A7;
const K_BLOCK = [...K.slice(0, 14), SHA_ADJUSTMENT, ...K.slice(15)];
const SIGMA0_ADJ = 0x059C0B80;
const SIGMA1_ADJ = 0x000B92C0;
const CS64_COEFFICIENTS = [
  [0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038], [0xC89C5933, 0xB328CBDF], [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C], [0xE92491B1, 0x607801C6],
  [0xF0A5B9D5, 0x82B2C1FB], [0x06064CF3, 0xFA51A3DA], [0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61], [0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167],
];
const CS64_FACTOR = 0x82893933;
const CS64_ADJ0 = 0xF2F90B1A;
const CS64_ADJ1 = 0x0B1A0000;

const u32 = (x) => x >>> 0;
const mul = (a, b) => Math.imul(a, b) >>> 0;
const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
const rol16 = (x) => ((x << 16) | (x >>> 16)) >>> 0;
const sigma0 = (x) => (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
const sigma1 = (x) => (rotr(x, 17) ^ rotr(x, 19) ^ (x >>> 10)) >>> 0;

function rounds(state, w, first = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const k = first === 14 ? K_BLOCK : K;
  for (let i = first; i < 64; i++) {
    const t1 = h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((g ^ (e & (f ^ g))) >>> 0) + k[i] + w[i];
    const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + (((a & b) | (c & (a | b))) >>> 0);
    h = g; g = f; f = e; e = u32(d + t1); d = c; c = b; b = a; a = u32(t1 + t2);
  }
  return [a, b, c, d, e, f, g, h];
}
function expand(w, from = 16) {
  for (let i = from; i < 64; i++) w.push(u32(sigma1(w[i - 2]) + w[i - 7] + sigma0(w[i - 15]) + w[i - 16]));
}
const be32 = (b, o) => u32((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);

function shaInit(d7) {
  const w = [...new Array(14).fill(0), u32((d7[0] << 16) | (d7[1] << 8) | d7[2]), be32(d7, 3)];
  for (let i = 16; i < 30; i++) {
    let v = SHA_SCHEDULE[i - 16];
    if (i - 2 >= 14) v += i === 16 ? u32(sigma1(w[i - 2]) ^ SIGMA1_ADJ) : sigma1(w[i - 2]);
    if (i - 7 >= 14) v += w[i - 7];
    if (i - 15 >= 14) v += i === 29 ? u32(sigma0(w[i - 15]) ^ SIGMA0_ADJ) : sigma0(w[i - 15]);
    w.push(u32(v));
  }
  w.push(u32(sigma1(w[28]) + w[23] + sigma0(w[15]) + w[14] + SHA_ADJUSTMENT - K[14]));
  expand(w, 31);
  const r = rounds(SHA_STATE, w, 14);
  return SHA_INITIAL.map((x, i) => u32(x + r[i]));
}

function shaDigest(data) {
  const length = 57 + data.length;
  const pad = (((55 - length) % 64) + 64) % 64;
  const tail = new Uint8Array(data.length - 7 + 1 + pad + 8);
  tail.set(data.subarray(7));
  tail[data.length - 7] = 0x80;
  const bits = length * 8;
  const dv = new DataView(tail.buffer);
  dv.setUint32(tail.length - 8, Math.floor(bits / 2 ** 32));
  dv.setUint32(tail.length - 4, bits >>> 0);
  let state = shaInit(data.subarray(0, 7));
  for (let o = 0; o < tail.length; o += 64) {
    const w = [];
    for (let j = 0; j < 16; j++) w.push(be32(tail, o + 4 * j));
    expand(w);
    const r = rounds(state, w);
    state = state.map((x, i) => u32(x + r[i]));
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  state.forEach((x, i) => ov.setUint32(4 * i, x));
  return out;
}

function cs64(data, digest) {
  const dv = new DataView(digest.buffer, digest.byteOffset);
  const keyA = u32(dv.getUint32(0, true) | 1);
  const keyB = u32(dv.getUint32(4, true) | 1);
  const factors = [mul(keyA, CS64_FACTOR), mul(keyB, CS64_FACTOR)];
  const terms = CS64_COEFFICIENTS.map(([c], i) => mul(c, factors[i % 2]));
  const offsets = CS64_COEFFICIENTS.map(([, o]) => o);
  // b"\x00" + data，补到 4 的倍数，按小端切成 32 位字，个数补成偶数
  const src = new Uint8Array(Math.ceil((data.length + 1) / 4) * 4);
  src.set(data, 1);
  const sv = new DataView(src.buffer);
  const words = [];
  for (let o = 0; o < src.length; o += 4) words.push(sv.getUint32(o, true));
  if (words.length % 2) words.push(0);
  words.forEach((word, i) => {
    let term = mul(word, i % 2 === 0 ? keyA : keyB);
    let off = mul(rol16(word), i % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
    if (i === 0) { term = u32(term + mul(CS64_ADJ0, factors[0])); off = u32(off + CS64_ADJ1); }
    terms.push(term);
    offsets.push(off);
  });
  let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i], y = terms[i + 1];
    let t = rol16(u32(offsets[i] + x));
    let q = mul(t, 0x76F50F34);
    swapAcc += u32(mul(rol16(q), 0xC3EFEA97) + q);
    t = rol16(u32(offsets[i + 1] + y));
    q = mul(t, 0x1881CE3C);
    swapLast = u32(mul(rol16(q), 0x35BD1EC9) + q);
    swapAcc = u32(swapAcc + swapLast);

    state = u32(mul(state, keyA) + x);
    state = mul(rol16(state), 0xCF98B111);
    state = mul(rol16(state), 0x87085B9F);
    state = mul(rol16(state), 0x12CEB96D);
    state = mul(rol16(state), 0x257E1D83);
    acc += state;
    t = u32(mul(state, keyB) + y);
    t = mul(rol16(t), 0xA27416F5);
    t = mul(rol16(t), 0xD38396FF);
    state = mul(rol16(mul(rol16(t), 0x7C932B89)), 0xBFA49F69);
    acc = u32(acc + state);
  }
  return [u32(swapLast ^ state), u32(swapAcc ^ acc)];
}

/** Sec-MS-GEC 令牌：时间按 5 分钟取整，格式 "<16 位 hex>-<64 位 hex>"，大写 */
export function secMsGec(unixSeconds = Date.now() / 1000) {
  let ticks = unixSeconds + WIN_EPOCH;
  ticks -= ticks % 300;
  ticks *= 1e7;
  const data = new TextEncoder().encode(`${ticks.toFixed(0)}${TRUSTED_CLIENT_TOKEN}`);
  const digest = shaDigest(data);
  const [c0, c1] = cs64(data, digest);
  const cs = new Uint8Array(8);
  const cv = new DataView(cs.buffer);
  cv.setUint32(0, c0, true);
  cv.setUint32(4, c1, true);
  return `${hex(cs)}-${hex(digest)}`;
}

function hex(bytes) {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s.toUpperCase();
}
function randomBytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}
const connectId = () => hex(randomBytes(16)).toLowerCase();

// ---- 消息 ----
/** WebSocket 地址（https://，CF 用 fetch + Upgrade 连；Node 的 WebSocket 换成 wss://） */
export function wsUrl(nowSeconds) {
  return `https://${BASE}/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&ConnectionId=${connectId()}&Sec-MS-GEC=${secMsGec(nowSeconds)}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;
}

const dateString = () => new Date().toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) ([\d:]+) GMT$/, '$1 $3 $2 $4 $5') + ' GMT+0000 (Coordinated Universal Time)';

export function configMsg() {
  return `X-Timestamp:${dateString()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n`
    + '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n';
}

/** 服务不接受的控制字符换成空格，再做 XML 转义 */
export function escapeText(text) {
  return String(text)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function ssmlMsg(text, voice) {
  const ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>"
    + `<voice name='${voice}'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>${escapeText(text)}</prosody></voice></speak>`;
  // 时间后面多一个 Z 不是笔误：Edge 自己就这么发
  return `X-RequestId:${connectId()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${dateString()}Z\r\nPath:ssml\r\n\r\n${ssml}`;
}

/** 二进制帧：前 2 字节（大端）是头长度，头里 Path:audio 的，头后面就是 mp3 数据。不是音频帧返回 null */
export function audioOf(frame) {
  const b = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
  if (b.length < 2) return null;
  const hl = (b[0] << 8) | b[1];
  if (hl + 2 > b.length) return null;
  const head = new TextDecoder().decode(b.subarray(2, 2 + hl));
  if (!/(^|\r\n)Path:audio(\r\n|$)/.test(head)) return null;
  return b.subarray(2 + hl);
}

/**
 * 合成一段文字，返回 mp3 字节。
 * socket 是已连上的 WebSocket 风格对象（send、close、addEventListener('message' | 'close' | 'error')）。
 * 收到的二进制在 Node 里是 ArrayBuffer，在 CF Workers 里是 Blob（要异步读）：按收到的顺序排好再拼。
 * 收到 turn.end 时结束；超时、连接提前断开、一点音频都没收到都抛错
 */
export function synthesize(socket, text, voice, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    /** 每个二进制帧的音频数据（Blob 的还在读），保持收到的顺序 */
    const frames = [];
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { socket.close(); } catch { /* 已经断了 */ }
      if (err) return reject(err);
      Promise.all(frames).then((parts) => {
        const chunks = parts.filter((a) => a && a.length);
        const size = chunks.reduce((n, c) => n + c.length, 0);
        if (!size) return reject(new Error('edge-tts: no audio received'));
        const out = new Uint8Array(size);
        let o = 0;
        for (const c of chunks) { out.set(c, o); o += c.length; }
        resolve(out);
      }, reject);
    };
    const timer = setTimeout(() => finish(new Error('edge-tts: timeout')), timeoutMs);
    socket.addEventListener('message', (ev) => {
      const d = ev.data;
      if (typeof d === 'string') {
        if (/(^|\r\n)Path:turn\.end(\r\n|$)/.test(d)) finish();
        return;
      }
      frames.push(typeof d?.arrayBuffer === 'function' && !(d instanceof ArrayBuffer) ? d.arrayBuffer().then(audioOf) : Promise.resolve(audioOf(d)));
    });
    socket.addEventListener('close', () => finish(new Error('edge-tts: closed before turn.end')));
    socket.addEventListener('error', () => finish(new Error('edge-tts: socket error')));
    socket.send(configMsg());
    socket.send(ssmlMsg(text, voice));
  });
}

// ---- 代理：/api/tts?q=&tl=&v= ----
const MAX_LEN = 200;
const google = (q, tl) => `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(q)}`;

/**
 * 发音代理的整个处理。v 是选的声音（不给 = 这门语言的默认，'google' = 直接用 Google）：
 * 先用选的声音，失败（微软临时没这个声音、拒绝、改了接口、超时）换默认声音，再不行、或 Edge 没有这门语言时退到 Google。
 * open(url, headers) 由各平台提供，返回已连上的 WebSocket。响应头 X-TTS-Engine / X-TTS-Voice 说明实际用了哪个：
 * 客户端只把用了所选声音的存进本机，退下来的下次再试
 */
export async function ttsResponse(request, open) {
  const u = new URL(request.url);
  const q = (u.searchParams.get('q') || '').trim();
  const tl = u.searchParams.get('tl') || 'en';
  if (!q || q.length > MAX_LEN) return new Response('bad request', { status: 400 });
  const chosen = resolveVoice(tl, u.searchParams.get('v'));
  const tries = chosen === GOOGLE ? [] : [...new Set([chosen, defaultVoice(tl)])].filter(Boolean);
  for (const voice of tries) {
    try {
      const mp3 = await synthesize(await open(wsUrl(), wsHeaders()), q, voice);
      return new Response(mp3, {
        headers: {
          'Content-Type': 'audio/mpeg', 'X-TTS-Engine': 'edge', 'X-TTS-Voice': voice,
          // 退到默认声音的别让浏览器 / CDN 记住：下次还要试选的那个
          'Cache-Control': voice === chosen ? 'public, max-age=31536000, immutable' : 'no-store',
        },
      });
    } catch (e) {
      console.warn(`edge-tts ${voice} failed: ${e?.message ?? e}`);
    }
  }
  const voice = tries.length ? tries[0] : null;
  const r = await fetch(google(q, tl), { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://translate.google.com/' } });
  return new Response(r.body, {
    status: r.status,
    headers: {
      'Content-Type': r.headers.get('content-type') || 'audio/mpeg',
      'X-TTS-Engine': 'google',
      'X-TTS-Voice': GOOGLE,
      // Edge 只是这一次没成：别让浏览器 / CDN 把 Google 的音频记一天
      'Cache-Control': r.ok && !voice ? 'public, max-age=86400' : 'no-store',
    },
  });
}
