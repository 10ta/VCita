// shared/edgeVoices.js 的类型（发音代理在 CF / Vercel 上直接跑 JS，客户端从 TS 引用）
export interface EdgeVoice { name: string; female: boolean }
export const VOICE_LIST: EdgeVoice[];
export const GOOGLE: 'google';
export function canonicalVoice(name: string): string;
export function langBase(lang: string | null | undefined): string;
export function voicesFor(lang: string | null | undefined): EdgeVoice[];
export function defaultVoice(lang: string | null | undefined): string | null;
export function isVoiceFor(voice: unknown, lang: string | null | undefined): boolean;
export function resolveVoice(lang: string | null | undefined, chosen: string | null | undefined): string;
export function voiceLabel(name: string): string;
