// Vercel Edge Function：/api/gh?p=/repos/owner/repo/... → api.github.com，处理在 shared/ghProxy.js
import { ghResponse } from '../shared/ghProxy.js';

export const config = { runtime: 'edge' };
export default ghResponse;
