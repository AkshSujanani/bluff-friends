// Pure Bluff game engine: no sockets, no timers. Every action returns the events it caused.
import {
  RANKS, SUITS, MIN_PLAYERS, CARDS_PER_RANK, decksFor, maxThrowFor, ranksForDeck,
  type Card, type DeckSize, type Rank, type Standing,
} from '../shared/types.js';

export class GameError extends Error {}

export interface EnginePlayer {
  id: string;
  name: string;
  hand: Card[];
  finished: boolean;
  passesUsed: number;
}

export interface Round {
  /** Set by the first throw of the round and kept until the round ends. */
  claimedRank: Rank | null;
  /** The exact cards of the most recent throw: the only cards a bluff call checks. */
  lastThrow: { playerId: string; cards: Card[] } | null;
  passesInRow: number;
  /** Who started the round, and with how many cards. */
  opener: { playerId: string; count: number } | null;
}

export type GameEvent =
  | { type: 'thrown'; playerId: string; count: number; rank: Rank }
  | { type: 'passed'; playerId: string }
  | { type: 'discarded'; count: number; leaderId: string }
  | {
      type: 'reveal'; callerId: string; throwerId: string; cards: Card[]; results: boolean[];
      claimedRank: Rank; liar: boolean; loserId: string; pickedCount: number;
    }
  | { type: 'setRemoved'; playerId: string; rank: Rank; count: number }
  | { type: 'finished'; playerId: string; place: number }
  | { type: 'over'; standings: Standing[] };

export function buildDeck(deckCount: number, ranks: readonly Rank[] = RANKS): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < deckCount; d++)
    for (const suit of SUITS)
      for (const rank of ranks) cards.push({ id: `${d}-${rank}${suit}`, rank, suit });
  return cards;
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const rankOrder = (r: Rank) => RANKS.indexOf(r);
export function sortHand(hand: Card[]): void {
  hand.sort((a, b) => rankOrder(a.rank) - rankOrder(b.rank) || a.suit.localeCompare(b.suit) || a.id.localeCompare(b.id));
}

export interface GameOptions {
  rng?: () => number;
  /** Tests only: fixed hands instead of a shuffled deal. */
  presetHands?: Card[][];
  startingPlayerId?: string;
  /** Decks to deal from; defaults to decksFor(players). */
  deckCount?: 1 | 2;
  /** Whether a player's last throw can still be challenged (default true). Off: they finish at once. */
  challengeLastCards?: boolean;
  /** Passes each player gets per game; 0 or unset = unlimited. */
  passLimit?: number;
  /** Cards per deck (default 52). */
  deckSize?: DeckSize;
}

export class BluffGame {
  readonly players: EnginePlayer[];
  readonly deckCount: number;
  turnId: string;
  pile: Card[] = [];
  round: Round = { claimedRank: null, lastThrow: null, passesInRow: 0, opener: null };
  finishOrder: string[] = [];
  /** A player who threw their last cards; they finish once that throw survives. */
  pendingFinishId: string | null = null;
  over = false;
  standings: Standing[] | null = null;
  readonly challengeLastCards: boolean;
  readonly passLimit: number;
  /** The ranks in this game's deck. */
  readonly ranks: Rank[];
  /** Per rank: players who have held a full set (one of each suit) in hand at the same moment. */
  readonly fullSetHolders = new Map<Rank, Set<string>>();
  /** Cards that have left the game: discarded piles and removed sets. */
  removedCards: Card[] = [];

  constructor(players: { id: string; name: string }[], opts: GameOptions = {}) {
    if (players.length < MIN_PLAYERS) throw new GameError(`Need at least ${MIN_PLAYERS} players`);
    const rng = opts.rng ?? Math.random;
    this.deckCount = opts.deckCount ?? decksFor(players.length);
    this.challengeLastCards = opts.challengeLastCards ?? true;
    this.passLimit = Math.max(0, opts.passLimit ?? 0);
    this.ranks = ranksForDeck(opts.deckSize ?? 52);
    this.players = players.map((p) => ({ id: p.id, name: p.name, hand: [], finished: false, passesUsed: 0 }));
    if (opts.presetHands) {
      this.players.forEach((p, i) => (p.hand = [...(opts.presetHands![i] ?? [])]));
    } else {
      const deck = shuffle(buildDeck(this.deckCount, this.ranks), rng);
      deck.forEach((c, i) => this.players[i % this.players.length]!.hand.push(c));
    }
    this.players.forEach((p) => sortHand(p.hand));
    // Record who was dealt full sets; a set can't leave yet, since nobody else has held it.
    this.players.forEach((p) => this.recordFullSets(p));
    this.turnId = opts.startingPlayerId ?? this.players[Math.floor(rng() * this.players.length)]!.id;
  }

  // ---------- helpers ----------

  player(id: string): EnginePlayer {
    const p = this.players.find((q) => q.id === id);
    if (!p) throw new GameError('You are not in this game');
    return p;
  }

  activePlayers(): EnginePlayer[] {
    return this.players.filter((p) => !p.finished);
  }

  /** Next player after `id` who can take a turn: not finished and holding cards. */
  nextActiveAfter(id: string): string {
    const n = this.players.length;
    const i = this.players.findIndex((p) => p.id === id);
    for (let k = 1; k <= n; k++) {
      const p = this.players[(i + k) % n]!;
      if (!p.finished && p.hand.length > 0) return p.id;
    }
    return id;
  }

  /** Passes the player has left this game; null when unlimited. */
  passesLeft(id: string): number | null {
    if (!this.passLimit) return null;
    return Math.max(0, this.passLimit - this.player(id).passesUsed);
  }

  /** Ranks with every copy out of the game. */
  outRanks(): Rank[] {
    const out = new Map<Rank, number>();
    for (const c of this.removedCards) out.set(c.rank, (out.get(c.rank) ?? 0) + 1);
    return this.ranks.filter((r) => (out.get(r) ?? 0) >= CARDS_PER_RANK * this.deckCount);
  }

  /** Whether autoMove would pass (rather than throw a card) for this player now. */
  autoMoveWillPass(id: string): boolean {
    return !!this.round.lastThrow && this.passesLeft(id) !== 0;
  }

  /** Complete sets of a rank in a hand: one card of each suit per set. */
  private fullSets(hand: Card[], rank: Rank): number {
    return Math.min(...SUITS.map((s) => hand.filter((c) => c.rank === rank && c.suit === s).length));
  }

  /** Note every rank the player now holds a full set of. Returns those ranks. */
  private recordFullSets(p: EnginePlayer): Rank[] {
    const ranks = this.ranks.filter((r) => this.fullSets(p.hand, r) > 0);
    for (const r of ranks) {
      const set = this.fullSetHolders.get(r) ?? new Set<string>();
      set.add(p.id);
      this.fullSetHolders.set(r, set);
    }
    return ranks;
  }

  /**
   * After a player gains cards: record their full sets, and once every player still in the game
   * has held a full set of a rank, remove the full sets of that rank from this player's hand.
   */
  private checkFullSets(p: EnginePlayer, events: GameEvent[]): void {
    for (const rank of this.recordFullSets(p)) {
      const holders = this.fullSetHolders.get(rank)!;
      if (!this.activePlayers().every((q) => holders.has(q.id))) continue;
      const sets = this.fullSets(p.hand, rank);
      const removed: Card[] = [];
      for (const suit of SUITS) {
        let n = 0;
        p.hand = p.hand.filter((c) => {
          if (n < sets && c.rank === rank && c.suit === suit) {
            n++;
            removed.push(c);
            return false;
          }
          return true;
        });
      }
      this.removedCards.push(...removed);
      events.push({ type: 'setRemoved', playerId: p.id, rank, count: removed.length });
    }
  }

  private assertPlaying(): void {
    if (this.over) throw new GameError('The game is over');
  }

  private assertTurn(playerId: string): EnginePlayer {
    this.assertPlaying();
    const p = this.player(playerId);
    if (p.finished) throw new GameError('You have already finished');
    if (this.turnId !== playerId) throw new GameError("It's not your turn");
    return p;
  }

  private resetRound(): void {
    this.round = { claimedRank: null, lastThrow: null, passesInRow: 0, opener: null };
  }

  /** The pending player's last throw survived: they finish in the next place. */
  private finalizePending(events: GameEvent[]): void {
    if (!this.pendingFinishId) return;
    const p = this.player(this.pendingFinishId);
    this.pendingFinishId = null;
    if (p.hand.length > 0 || p.finished) return;
    p.finished = true;
    this.finishOrder.push(p.id);
    events.push({ type: 'finished', playerId: p.id, place: this.finishOrder.length });
    this.checkOver(events);
  }

  /** The game ends when only 2 players with cards remain. */
  private checkOver(events: GameEvent[]): void {
    if (this.activePlayers().length > 2) return;
    this.over = true;
    this.standings = this.computeStandings();
    events.push({ type: 'over', standings: this.standings });
  }

  private computeStandings(): Standing[] {
    const out: Standing[] = this.finishOrder.map((id, i) => {
      const p = this.player(id);
      return { playerId: id, name: p.name, place: i + 1, cardsLeft: 0 };
    });
    const rest = this.activePlayers().sort((a, b) => a.hand.length - b.hand.length);
    let place = out.length;
    rest.forEach((p, i) => {
      const tiedWithPrev = i > 0 && p.hand.length === rest[i - 1]!.hand.length;
      if (!tiedWithPrev) place = out.length + 1;
      out.push({ playerId: p.id, name: p.name, place, cardsLeft: p.hand.length });
    });
    return out;
  }

  /** Any action by someone other than the pending player means their last throw survived. */
  private settlePendingBefore(actorId: string, events: GameEvent[]): void {
    if (this.pendingFinishId && this.pendingFinishId !== actorId) this.finalizePending(events);
  }

  // ---------- actions ----------

  throwCards(playerId: string, cardIds: string[], rank?: Rank): GameEvent[] {
    const p = this.assertTurn(playerId);
    if (cardIds.length === 0) throw new GameError('Select at least one card');
    const max = maxThrowFor(this.deckCount);
    if (cardIds.length > max) throw new GameError(`You can put at most ${max} cards at a time`);
    if (new Set(cardIds).size !== cardIds.length) throw new GameError('Duplicate cards');
    const cards = cardIds.map((id) => {
      const c = p.hand.find((h) => h.id === id);
      if (!c) throw new GameError("You don't have that card");
      return c;
    });
    if (this.round.claimedRank === null && (!rank || !this.ranks.includes(rank)))
      throw new GameError('Choose which rank you are claiming');

    const events: GameEvent[] = [];
    this.settlePendingBefore(playerId, events);
    if (this.over) return events;

    // The first claim of the round fixes the rank; later throws must claim the same rank.
    if (this.round.claimedRank === null) {
      this.round.claimedRank = rank!;
      this.round.opener = { playerId, count: cards.length };
    }
    const ids = new Set(cardIds);
    p.hand = p.hand.filter((c) => !ids.has(c.id));
    this.pile.push(...cards);
    this.round.lastThrow = { playerId, cards };
    this.round.passesInRow = 0;
    events.push({ type: 'thrown', playerId, count: cards.length, rank: this.round.claimedRank });

    if (p.hand.length === 0) {
      this.pendingFinishId = p.id;
      // Without challenges on last cards, the player is out as soon as their hand is empty.
      if (!this.challengeLastCards) {
        this.finalizePending(events);
        if (this.over) return events;
      }
    }
    this.turnId = this.nextActiveAfter(p.id);
    return events;
  }

  pass(playerId: string): GameEvent[] {
    const me = this.assertTurn(playerId);
    const last = this.round.lastThrow;
    if (!last) throw new GameError('You start this round, so throw at least one card');
    if (this.passesLeft(playerId) === 0) throw new GameError('You have no passes left: throw cards or call bluff');

    const events: GameEvent[] = [];
    this.settlePendingBefore(playerId, events);
    if (this.over) return events;

    me.passesUsed++;
    this.round.passesInRow++;
    events.push({ type: 'passed', playerId });

    const thrower = this.player(last.playerId);
    const others = this.players.filter((q) => !q.finished && q.id !== thrower.id).length;
    if (this.round.passesInRow >= others) {
      const count = this.pile.length;
      this.removedCards.push(...this.pile);
      this.pile = [];
      this.resetRound();
      const leaderId = thrower.finished ? this.nextActiveAfter(thrower.id) : thrower.id;
      this.turnId = leaderId;
      events.push({ type: 'discarded', count, leaderId });
    } else {
      this.turnId = this.nextActiveAfter(playerId);
    }
    return events;
  }

  /** Reveal only the last throw's n cards and check each one against the round's claimed rank. */
  callBluff(callerId: string): GameEvent[] {
    this.assertPlaying();
    const caller = this.player(callerId);
    if (caller.finished) throw new GameError('You have already finished');
    const last = this.round.lastThrow;
    const claimedRank = this.round.claimedRank;
    if (!last || !claimedRank) throw new GameError('There is no throw to call');
    if (last.playerId === callerId) throw new GameError("You can't call bluff on yourself");
    // Their last throw already stood (someone acted after it, or last cards can't be challenged).
    if (this.player(last.playerId).finished) throw new GameError(`${this.player(last.playerId).name} has already finished`);
    if (this.turnId !== callerId) throw new GameError('You can only call bluff on your turn');

    const results = last.cards.map((c) => c.rank === claimedRank);
    const liar = results.some((ok) => !ok);
    const loserId = liar ? last.playerId : callerId;
    const loser = this.player(loserId);
    const pickedCount = this.pile.length;
    loser.hand.push(...this.pile);
    sortHand(loser.hand);
    this.pile = [];
    this.resetRound();

    const events: GameEvent[] = [{
      type: 'reveal', callerId, throwerId: last.playerId, cards: last.cards, results,
      claimedRank, liar, loserId, pickedCount,
    }];

    // A player who emptied their hand finishes only if their last throw was honest.
    if (this.pendingFinishId === last.playerId && liar) this.pendingFinishId = null;
    else this.finalizePending(events);
    if (this.over) return events;

    // The pickup may complete a full set that every player has now held.
    this.checkFullSets(loser, events);
    if (loser.hand.length === 0 && !loser.finished) {
      // Everything they picked up left the game: they are out of cards and finish.
      loser.finished = true;
      this.finishOrder.push(loser.id);
      events.push({ type: 'finished', playerId: loser.id, place: this.finishOrder.length });
      this.checkOver(events);
      if (this.over) return events;
    }

    const winnerId = liar ? callerId : last.playerId;
    this.turnId = this.player(winnerId).finished ? this.nextActiveAfter(winnerId) : winnerId;
    return events;
  }

  /** Used for a disconnected player whose turn it is. */
  autoMove(playerId: string): GameEvent[] {
    if (this.autoMoveWillPass(playerId)) return this.pass(playerId);
    const card = this.player(playerId).hand[0]!;
    return this.throwCards(playerId, [card.id], this.round.claimedRank ? undefined : card.rank);
  }
}
