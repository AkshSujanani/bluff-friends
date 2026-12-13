// Types and constants shared by the server and the client.

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export type Rank = (typeof RANKS)[number];

export const SUITS = ['S', 'H', 'D', 'C'] as const;
export type Suit = (typeof SUITS)[number];

export interface Card {
  id: string;
  rank: Rank;
  suit: Suit;
}

export const RANK_NAMES: Record<Rank, string> = {
  A: 'Ace', '2': 'Two', '3': 'Three', '4': 'Four', '5': 'Five', '6': 'Six', '7': 'Seven',
  '8': 'Eight', '9': 'Nine', '10': 'Ten', J: 'Jack', Q: 'Queen', K: 'King',
};

export const SUIT_SYMBOLS: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

export function rankPlural(rank: Rank, count: number): string {
  const name = RANK_NAMES[rank];
  if (count === 1) return name;
  return name === 'Six' ? 'Sixes' : `${name}s`;
}

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;
/** 1 deck for 3–6 players, 2 decks for 7+. */
export const decksFor = (players: number): number => (players <= 6 ? 1 : 2);

/** How long the server blocks game actions while clients play an animation. */
export const DEAL_LOCK_MS = 5200;
export const REVEAL_LOCK_MS = 3800;
export const DISCARD_LOCK_MS = 1000;

export interface Standing {
  playerId: string;
  name: string;
  place: number;
  cardsLeft: number;
}

export interface PublicPlayer {
  id: string;
  name: string;
  connected: boolean;
  isHost: boolean;
  cardCount: number;
  finished: boolean;
  place: number | null;
}

export interface GameView {
  turnId: string;
  pileCount: number;
  /** Rank set by the first throw of the current round; null at the start of a round. */
  claimedRank: Rank | null;
  lastThrow: { playerId: string; count: number } | null;
  passesInRow: number;
  /** Only the viewing player's own cards. */
  hand: Card[];
  over: boolean;
  standings: Standing[] | null;
  /** Milliseconds until the server accepts game actions again. */
  lockMs: number;
  deckCount: number;
}

export interface RoomView {
  code: string;
  youId: string;
  hostId: string;
  phase: 'lobby' | 'playing' | 'over';
  players: PublicPlayer[];
  game: GameView | null;
}

export interface ChatMessage {
  id: string;
  kind: 'user' | 'system' | 'claim' | 'alert';
  text: string;
  playerId?: string;
  name?: string;
  ts: number;
}

export interface DealtEvent {
  order: string[];
  total: number;
  deckCount: number;
}

export interface ThrownEvent {
  playerId: string;
  count: number;
  rank: Rank;
}

export interface RevealEvent {
  callerId: string;
  throwerId: string;
  /** Exactly the n cards of the last throw. */
  cards: Card[];
  /** true = matches the claimed rank. */
  results: boolean[];
  claimedRank: Rank;
  liar: boolean;
  loserId: string;
  pickedCount: number;
}

export interface DiscardedEvent {
  count: number;
  leaderId: string;
}

export type Ack = { ok: true } | { ok: false; error: string };
export type JoinResult = { ok: true; code: string; token: string; playerId: string } | { ok: false; error: string };

export interface ClientToServerEvents {
  'room:create': (p: { name: string }, ack: (r: JoinResult) => void) => void;
  'room:join': (p: { code: string; name: string; token?: string }, ack: (r: JoinResult) => void) => void;
  'room:leave': () => void;
  'game:start': (ack: (r: Ack) => void) => void;
  'game:throw': (p: { cardIds: string[]; rank?: Rank }, ack: (r: Ack) => void) => void;
  'game:pass': (ack: (r: Ack) => void) => void;
  'game:bluff': (ack: (r: Ack) => void) => void;
  'game:restart': (ack: (r: Ack) => void) => void;
  'chat:send': (text: string) => void;
}

export interface ServerToClientEvents {
  'room:state': (s: RoomView) => void;
  'chat:history': (m: ChatMessage[]) => void;
  'chat:message': (m: ChatMessage) => void;
  'game:dealt': (e: DealtEvent) => void;
  'game:thrown': (e: ThrownEvent) => void;
  'game:reveal': (e: RevealEvent) => void;
  'game:discarded': (e: DiscardedEvent) => void;
  'game:over': (e: { standings: Standing[] }) => void;
}
