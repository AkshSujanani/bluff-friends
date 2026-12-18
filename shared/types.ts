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
/** Each rank appears 4 times per deck, so one throw can hold at most 4 cards per deck in play. */
export const CARDS_PER_RANK = 4;
export const maxThrowFor = (deckCount: number): number => CARDS_PER_RANK * deckCount;

/** Deck compositions the host can pick: full 52, or short decks that keep the Ace and the top ranks. */
export const DECK_SIZES = [52, 36, 32, 24] as const;
export type DeckSize = (typeof DECK_SIZES)[number];
const LOWEST_RANK: Record<DeckSize, Rank> = { 52: '2', 36: '6', 32: '7', 24: '9' };
/** The ranks in a deck of this size, in RANKS order. */
export function ranksForDeck(size: DeckSize): Rank[] {
  const from = RANKS.indexOf(LOWEST_RANK[size]);
  return RANKS.filter((r, i) => r === 'A' || i >= from);
}
export const deckSizeLabel = (size: DeckSize): string =>
  size === 52 ? '52 cards (full)' : `${size} cards (${LOWEST_RANK[size]}–A)`;

/** 1 deck for 3–6 players, 2 decks for 7+. */
export const decksFor = (players: number): number => (players <= 6 ? 1 : 2);

/** How long the server blocks game actions while clients play an animation. */
export const DEAL_LOCK_MS = 5200;
export const REVEAL_LOCK_MS = 3800;
export const DISCARD_LOCK_MS = 1000;

// ---------- room settings ----------

/** Seconds a player gets per turn before the server moves for them; 0 = no limit. */
export const TURN_LIMITS = [0, 30, 45, 60, 90] as const;
export type TurnLimit = (typeof TURN_LIMITS)[number];

/** Passes each player gets per game; 0 = unlimited. */
export const PASS_LIMITS = [0, 1, 2, 3, 5, 8, 10, 15, 20] as const;
export type PassLimit = (typeof PASS_LIMITS)[number];

export interface RoomSettings {
  turnSeconds: TurnLimit;
  /** 'auto' = 1 deck for 3–6 players, 2 for 7+. */
  decks: 'auto' | 1 | 2;
  /** On: a player who throws their last cards can still be caught bluffing. Off: they finish at once. */
  challengeLastCards: boolean;
  /** Passes each player gets per game; 0 = unlimited. Out of passes: throw or call bluff. */
  passLimit: PassLimit;
  /** Cards per deck: 52, or a short deck. */
  deckSize: DeckSize;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  turnSeconds: 60, decks: 'auto', challengeLastCards: true, passLimit: 0, deckSize: 52,
};

/** How long players have to opt into the next game after one ends. */
export const REMATCH_MS = 60_000;

export const REACTIONS = ['😂', '🤥', '👀', '😱', '👏', '🔥'] as const;
export type Reaction = (typeof REACTIONS)[number];

/** Running totals for everyone who has played in this room. */
export interface ScoreRow {
  playerId: string;
  name: string;
  games: number;
  wins: number;
  /** Each game: (number of players − place), so 1st scores most and last scores 0. */
  points: number;
}

export interface ReactionEvent {
  id: string;
  playerId: string;
  name: string;
  emoji: Reaction;
}

export interface RematchView {
  /** Milliseconds until the next game deals with whoever is in. */
  msLeft: number;
  /** Everyone connected to the room, and whether they tapped Play again. */
  players: { id: string; name: string; ready: boolean }[];
}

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
  /** Passes left this game; null when unlimited or not playing. */
  passesLeft: number | null;
  /** The prank target's cards; sent only to players who are in on the prank. */
  hand?: Card[];
}

/** Sent only to players who opened a prank link. */
export interface PrankView {
  targetId: string | null;
  /** Everyone in on it. */
  insiderIds: string[];
}

export interface GameView {
  turnId: string;
  pileCount: number;
  /** Rank set by the first throw of the current round; null at the start of a round. */
  claimedRank: Rank | null;
  /** The throw that started the current round. */
  roundStart: { playerId: string; count: number } | null;
  lastThrow: { playerId: string; count: number } | null;
  passesInRow: number;
  /** Only the viewing player's own cards. */
  hand: Card[];
  over: boolean;
  standings: Standing[] | null;
  /** Milliseconds until the server accepts game actions again. */
  lockMs: number;
  /** Milliseconds left in the current turn; null when there is no turn limit. */
  turnMsLeft: number | null;
  deckCount: number;
  /** The ranks in this game's deck. */
  ranks: Rank[];
  /** Ranks with every copy out of the game. */
  outRanks: Rank[];
  /** Passes per player this game; 0 = unlimited. */
  passLimit: number;
}

export interface RoomView {
  code: string;
  youId: string;
  hostId: string;
  phase: 'lobby' | 'playing' | 'over';
  players: PublicPlayer[];
  game: GameView | null;
  settings: RoomSettings;
  scores: ScoreRow[];
  /** Set while a finished game waits for players to opt into the next one. */
  rematch: RematchView | null;
  /** True when you are in the room but not dealt into the current game. */
  spectating: boolean;
  /** Set only for players who are in on the prank. */
  prank?: PrankView;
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

/** Every player has held a full set of this rank at once: it leaves the game from this player's hand. */
export interface SetRemovedEvent {
  playerId: string;
  rank: Rank;
  /** Cards removed (4 per set). */
  count: number;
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
  'game:rematch': (p: { ready: boolean }, ack: (r: Ack) => void) => void;
  'game:rematchNow': (ack: (r: Ack) => void) => void;
  'room:settings': (p: Partial<RoomSettings>, ack: (r: Ack) => void) => void;
  'room:kick': (p: { playerId: string }, ack: (r: Ack) => void) => void;
  'prank:redeem': (pass: string, ack: (r: Ack) => void) => void;
  'prank:target': (p: { playerId: string | null }, ack: (r: Ack) => void) => void;
  'room:react': (emoji: string) => void;
  'chat:send': (text: string, ack?: (r: Ack) => void) => void;
}

export interface ServerToClientEvents {
  'room:state': (s: RoomView) => void;
  'chat:history': (m: ChatMessage[]) => void;
  'chat:message': (m: ChatMessage) => void;
  'game:dealt': (e: DealtEvent) => void;
  'game:thrown': (e: ThrownEvent) => void;
  'game:reveal': (e: RevealEvent) => void;
  'game:discarded': (e: DiscardedEvent) => void;
  'game:setRemoved': (e: SetRemovedEvent) => void;
  'game:over': (e: { standings: Standing[] }) => void;
  'room:reaction': (e: ReactionEvent) => void;
  'room:kicked': (e: { reason: string }) => void;
}
