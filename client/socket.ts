import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '../shared/types';

export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io();

// Per-tab session, so several tabs in one browser can be different players.
export interface Session { code: string; token: string; name: string }
const KEY = 'bluff:session';
export const loadSession = (): Session | null => {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null; } catch { return null; }
};
export const saveSession = (s: Session) => {
  sessionStorage.setItem(KEY, JSON.stringify(s));
  localStorage.setItem('bluff:name', s.name);
};
export const clearSession = () => sessionStorage.removeItem(KEY);

// A prank pass arrives as ?prank=... and is kept in this browser until the server says it has run out.
const PRANK_KEY = 'bluff:prank';
const prankParam = new URLSearchParams(location.search).get('prank');
if (prankParam) {
  localStorage.setItem(PRANK_KEY, prankParam);
  const url = new URL(location.href);
  url.searchParams.delete('prank');
  history.replaceState(null, '', url);
}
export const loadPrankPass = () => localStorage.getItem(PRANK_KEY);
export const clearPrankPass = () => localStorage.removeItem(PRANK_KEY);

export const savedName = () => localStorage.getItem('bluff:name') ?? '';
