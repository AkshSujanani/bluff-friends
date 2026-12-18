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
export const savedName = () => localStorage.getItem('bluff:name') ?? '';
