import { useLayoutEffect, useState, type RefObject } from 'react';
import type { PublicPlayer } from '../shared/types';

export interface Pt { x: number; y: number }

export interface TableGeo {
  w: number;
  h: number;
  feltH: number;
  pile: Pt;
  /** Center of each player's seat; for you, the center of your hand. */
  seats: Record<string, Pt>;
}

export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** You sit at the bottom; everyone else goes clockwise around the top of an ellipse. */
export function computeLayout(players: PublicPlayer[], youId: string, w: number, h: number, handH: number): TableGeo {
  const feltH = Math.max(200, h - handH);
  const cy = feltH * 0.56;
  const pile = { x: w / 2, y: cy };
  const seats: Record<string, Pt> = { [youId]: { x: w / 2, y: h - handH / 2 } };
  const meIdx = players.findIndex((p) => p.id === youId);
  const others = meIdx < 0 ? players : [...players.slice(meIdx + 1), ...players.slice(0, meIdx)];
  const rx = w * 0.4;
  const ry = feltH * 0.44;
  others.forEach((p, i) => {
    const a = Math.PI * (1 - (i + 1) / (others.length + 1));
    seats[p.id] = { x: w / 2 + Math.cos(a) * rx, y: Math.max(56, cy - Math.sin(a) * ry) };
  });
  return { w, h, feltH, pile, seats };
}

/** Stable pseudo-random number in [-1, 1] for a given integer seed. */
export const jitter = (seed: number) => {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};

const COLORS = ['#e76f51', '#2a9d8f', '#e9c46a', '#8ab17d', '#f4a261', '#6d597a', '#457b9d', '#d62828', '#06d6a0', '#ef476f', '#118ab2', '#b5838d'];
export const colorFor = (id: string) => COLORS[[...id].reduce((s, ch) => s + ch.charCodeAt(0), 0) % COLORS.length]!;
