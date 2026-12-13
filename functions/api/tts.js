// Cloudflare Pages Function：/api/tts?q=&tl= → 微软 Edge 神经语音（WebSocket，服务端连才能带 Edge 的 Origin），失败时退到 Google TTS。
// 协议和处理都在 shared/edgeTts.js，与 api/tts.js（Vercel）共用；这里只提供 Workers 的 WebSocket 连接，再加一层边缘缓存
import { ttsResponse } from '../../shared/edgeTts.js';

/** Workers 连外部 WebSocket：fetch 带 Upgrade 头，拿到 webSocket 后 accept */
async function open(url, headers) {
  const r = await fetch(url, { headers: { ...headers, Upgrade: 'websocket' } });
  const ws = r.webSocket;
  if (!ws) throw new Error(`edge-tts: handshake ${r.status}`);
  ws.accept();
  return ws;
}

export async function onRequestGet(context) {
  const { request } = context;
  // 同一句、同一种语言、同一个声音只问微软一次：结果存进 CF 的边缘缓存（键是整个网址，含 v）
  const cache = globalThis.caches?.default;
  const hit = cache && (await cache.match(request));
  if (hit) return hit;
  const res = await ttsResponse(request, open);
  // 只存能长期缓存的（Edge 用了所选声音；没有 Edge 声音的语言的 Google）：退下来的是 no-store
  if (cache && res.ok && !/no-store/.test(res.headers.get('Cache-Control') || '')) context.waitUntil(cache.put(request, res.clone()));
  return res;
}
