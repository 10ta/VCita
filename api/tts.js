// Vercel Function（Node 运行时）：/api/tts?q=&tl= → 微软 Edge 神经语音，失败时退到 Google TTS（与 functions/api/tts.js 相同）。
// 用 Node 运行时而不是 Edge 运行时：要连外部 WebSocket 并带 Edge 的 Origin，Node 22 自带的 WebSocket 能设请求头
import { ttsResponse } from '../shared/edgeTts.js';

function open(url, headers) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url.replace(/^https:/, 'wss:'), { headers });
    ws.binaryType = 'arraybuffer';
    const timer = setTimeout(() => { try { ws.close(); } catch { /* 忽略 */ } reject(new Error('edge-tts: connect timeout')); }, 8000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(ws); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('edge-tts: connect failed')); }, { once: true });
  });
}

export function GET(request) {
  return ttsResponse(request, open);
}
