import { describe, it, expect } from 'vitest';
import { BluffGame, GameError } from './game.js';
import type { Card, Rank } from '../shared/types.js';

let uid = 0;
const c = (rank: Rank): Card => ({ id: `t${uid++}-${rank}`, rank, suit: 'S' });
const hand = (...ranks: Rank[]) => ranks.map(c);
const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
const ids = (cards: Card[]) => cards.map((x) => x.id);

function game(hands: Card[][], start = 'p0') {
  return new BluffGame(players(hands.length), { presetHands: hands, startingPlayerId: start });
}

describe('dealing', () => {
  it('deals one deck to 3 players', () => {
    const g = new BluffGame(players(3));
    expect(g.deckCount).toBe(1);
    expect(g.players.map((p) => p.hand.length)).toEqual([18, 17, 17]);
    expect(new Set(g.players.flatMap((p) => ids(p.hand))).size).toBe(52);
  });
  it('deals two decks to 7 players', () => {
    const g = new BluffGame(players(7));
    expect(g.deckCount).toBe(2);
    expect(g.players.reduce((s, p) => s + p.hand.length, 0)).toBe(104);
  });
  it('needs at least 3 players', () => {
    expect(() => new BluffGame(players(2))).toThrow(GameError);
  });
});

describe('claims', () => {
  it('locks the rank from the first claim of the round', () => {
    const g = game([hand('K', '2'), hand('3', '4'), hand('5', '6')]);
    g.throwCards('p0', [g.players[0]!.hand[1]!.id], 'K');
    expect(g.round.claimedRank).toBe('K');
    // A different rank later in the round is ignored.
    const ev = g.throwCards('p1', [g.players[1]!.hand[0]!.id], 'A');
    expect(ev).toContainEqual(expect.objectContaining({ type: 'thrown', rank: 'K' }));
    expect(g.round.claimedRank).toBe('K');
  });
  it('requires a rank for the first claim', () => {
    const g = game([hand('K'), hand('3'), hand('5')]);
    expect(() => g.throwCards('p0', ids(g.players[0]!.hand))).toThrow(/rank/);
  });
  it('rejects out-of-turn throws and unowned cards', () => {
    const g = game([hand('K', 'K'), hand('3', '3'), hand('5', '5')]);
    expect(() => g.throwCards('p1', [g.players[1]!.hand[0]!.id], 'K')).toThrow(/turn/);
    expect(() => g.throwCards('p0', [g.players[1]!.hand[0]!.id], 'K')).toThrow(/have/);
    expect(() => g.throwCards('p0', [], 'K')).toThrow();
  });
  it('does not let the round leader pass', () => {
    const g = game([hand('K'), hand('3'), hand('5')]);
    expect(() => g.pass('p0')).toThrow();
  });
});

describe('bluff check uses only the last throw', () => {
  const cases: { name: string; thrown: Rank[]; liar: boolean }[] = [
    { name: '1 card, honest', thrown: ['K'], liar: false },
    { name: '1 card, lie', thrown: ['2'], liar: true },
    { name: '2 cards, honest', thrown: ['K', 'K'], liar: false },
    { name: '2 cards, one mismatched', thrown: ['K', '7'], liar: true },
    { name: '4 cards, honest', thrown: ['K', 'K', 'K', 'K'], liar: false },
    { name: '4 cards, one mismatched', thrown: ['K', 'K', 'K', '9'], liar: true },
    { name: '4 cards, all mismatched', thrown: ['2', '3', '4', '5'], liar: true },
  ];
  for (const tc of cases) {
    it(tc.name, () => {
      // p0 opens with an honest King, p1 throws tc.thrown, p2 calls bluff on p1.
      const p1Hand = [...hand(...tc.thrown), c('A')];
      const g = game([hand('K', 'Q'), p1Hand, hand('5', '6')]);
      g.throwCards('p0', [g.players[0]!.hand.find((x) => x.rank === 'K')!.id], 'K');
      const thrownIds = p1Hand.filter((x) => x.rank !== 'A').map((x) => x.id);
      g.throwCards('p1', thrownIds, 'K');
      const [reveal] = g.callBluff('p2');
      if (reveal?.type !== 'reveal') throw new Error('expected reveal');
      expect(ids(reveal.cards)).toEqual(thrownIds); // exactly the n cards of the last throw
      expect(reveal.results).toEqual(tc.thrown.map((r) => r === 'K'));
      expect(reveal.liar).toBe(tc.liar);
      expect(reveal.pickedCount).toBe(1 + tc.thrown.length);
      const loser = tc.liar ? 'p1' : 'p2';
      expect(reveal.loserId).toBe(loser);
      expect(g.player(loser).hand.length).toBe((tc.liar ? 1 : 2) + 1 + tc.thrown.length);
      expect(g.pile).toEqual([]);
      expect(g.round.claimedRank).toBeNull();
      expect(g.turnId).toBe(tc.liar ? 'p2' : 'p1'); // the challenge winner leads
    });
  }
  it('ignores a lie buried earlier in the pile', () => {
    const g = game([hand('2', 'Q'), hand('K', 'A'), hand('5', '6')]);
    g.throwCards('p0', [g.players[0]!.hand[0]!.id], 'K'); // p0 lies
    g.throwCards('p1', [g.players[1]!.hand.find((x) => x.rank === 'K')!.id], 'K'); // p1 honest
    const [reveal] = g.callBluff('p2');
    expect(reveal).toMatchObject({ type: 'reveal', liar: false, loserId: 'p2' });
  });
  it('cannot call bluff on yourself or with nothing thrown', () => {
    const g = game([hand('K', 'Q'), hand('3'), hand('5')]);
    expect(() => g.callBluff('p1')).toThrow();
    g.throwCards('p0', [g.players[0]!.hand[0]!.id], 'K');
    expect(() => g.callBluff('p0')).toThrow(/yourself/);
  });
  it('only the player whose turn it is can call bluff', () => {
    const g = game([hand('K', 'Q'), hand('3'), hand('5')]);
    g.throwCards('p0', [g.players[0]!.hand[0]!.id], 'K');
    expect(g.turnId).toBe('p1');
    expect(() => g.callBluff('p2')).toThrow(/your turn/);
    expect(g.callBluff('p1')[0]).toMatchObject({ type: 'reveal', callerId: 'p1' });
  });
});

describe('passing', () => {
  it('discards the pile when everyone else passes; the last thrower leads', () => {
    const g = game([hand('K', 'Q'), hand('3', '4'), hand('5', '6')]);
    g.throwCards('p0', [g.players[0]!.hand[0]!.id], 'K');
    g.pass('p1');
    const ev = g.pass('p2');
    expect(ev).toContainEqual({ type: 'discarded', count: 1, leaderId: 'p0' });
    expect(g.pile).toEqual([]);
    expect(g.turnId).toBe('p0');
    expect(g.round.claimedRank).toBeNull();
  });
});

describe('finishing and game end', () => {
  it('finishes a player whose last throw is not challenged', () => {
    const g = game([hand('K'), hand('3', '4'), hand('5', '6'), hand('7', '8')]);
    g.throwCards('p0', ids(g.players[0]!.hand), 'K');
    expect(g.player('p0').finished).toBe(false); // still challengeable
    const ev = g.pass('p1');
    expect(ev).toContainEqual({ type: 'finished', playerId: 'p0', place: 1 });
    expect(g.over).toBe(false);
  });
  it('does not finish a player caught lying with their last cards', () => {
    const g = game([hand('2'), hand('3', '4'), hand('5', '6'), hand('7', '8')]);
    g.throwCards('p0', ids(g.players[0]!.hand), 'K');
    const ev = g.callBluff('p1');
    expect(ev.some((e) => e.type === 'finished')).toBe(false);
    expect(g.player('p0').hand.length).toBe(1);
    expect(g.turnId).toBe('p1');
  });
  it('finishes a player whose last throw was honestly challenged, and skips them', () => {
    const g = game([hand('K'), hand('3', '4'), hand('5', '6'), hand('7', '8')]);
    g.throwCards('p0', ids(g.players[0]!.hand), 'K');
    const ev = g.callBluff('p1');
    expect(ev).toContainEqual({ type: 'finished', playerId: 'p0', place: 1 });
    expect(g.turnId).toBe('p1'); // winner p0 is out, so the next active player leads
    g.throwCards('p1', [g.player('p1').hand[0]!.id], '3');
    expect(g.turnId).toBe('p2');
  });
  it('ends with 3 players as soon as one finishes', () => {
    const g = game([hand('K'), hand('3', '4'), hand('5', '6')]);
    g.throwCards('p0', ids(g.players[0]!.hand), 'K');
    const ev = g.pass('p1');
    expect(g.over).toBe(true);
    const over = ev.find((e) => e.type === 'over');
    expect(over).toMatchObject({ standings: [
      { playerId: 'p0', place: 1 }, { place: 2, cardsLeft: 2 }, { place: 2, cardsLeft: 2 },
    ] });
    expect(() => g.pass('p1')).toThrow(/over/);
  });
  it('ends with 5 players when only 2 remain', () => {
    const g = game([hand('K'), hand('K'), hand('K'), hand('5', '6'), hand('7', '8', '9')]);
    g.throwCards('p0', ids(g.player('p0').hand), 'K');
    g.throwCards('p1', ids(g.player('p1').hand), 'K'); // p0 finishes 1st
    g.throwCards('p2', ids(g.player('p2').hand), 'K'); // p1 finishes 2nd
    expect(g.over).toBe(false);
    const ev = g.pass('p3'); // p2 finishes 3rd -> only p3, p4 left
    expect(g.over).toBe(true);
    expect(g.standings).toEqual([
      { playerId: 'p0', name: 'P0', place: 1, cardsLeft: 0 },
      { playerId: 'p1', name: 'P1', place: 2, cardsLeft: 0 },
      { playerId: 'p2', name: 'P2', place: 3, cardsLeft: 0 },
      { playerId: 'p3', name: 'P3', place: 4, cardsLeft: 2 },
      { playerId: 'p4', name: 'P4', place: 5, cardsLeft: 3 },
    ]);
    expect(ev.at(-1)?.type).toBe('over');
  });
});

describe('throw size limit (4 of each rank per deck)', () => {
  it('rejects more than 4 cards with one deck', () => {
    const g = game([hand('K', 'K', 'K', 'K', '2'), hand('3'), hand('5')]);
    expect(() => g.throwCards('p0', ids(g.player('p0').hand), 'K')).toThrow(/at most 4/);
    expect(g.player('p0').hand.length).toBe(5); // nothing was taken
    const ev = g.throwCards('p0', ids(g.player('p0').hand.slice(0, 4)), 'K');
    expect(ev).toContainEqual(expect.objectContaining({ type: 'thrown', count: 4 }));
  });
  it('allows up to 8 cards with two decks (7+ players)', () => {
    const nine = hand('K', 'K', 'K', 'K', 'K', 'K', 'K', 'K', '2');
    const g = game([nine, ...Array.from({ length: 6 }, () => hand('3'))]);
    expect(g.deckCount).toBe(2);
    expect(() => g.throwCards('p0', ids(nine), 'K')).toThrow(/at most 8/);
    g.throwCards('p0', ids(nine.slice(0, 8)), 'K');
    expect(g.player('p0').hand.length).toBe(1);
  });
});

describe('room options', () => {
  it('deals from the requested number of decks', () => {
    const g = new BluffGame(players(3), { deckCount: 2 });
    expect(g.deckCount).toBe(2);
    expect(g.players.reduce((n, p) => n + p.hand.length, 0)).toBe(104);
  });
  it('finishes a player at once when last cards cannot be challenged', () => {
    const g = new BluffGame(players(4), { presetHands: [hand('2'), hand('3', '4'), hand('5', '6'), hand('7', '8')], startingPlayerId: 'p0', challengeLastCards: false });
    const ev = g.throwCards('p0', ids(g.players[0]!.hand), 'K');
    expect(ev).toContainEqual({ type: 'finished', playerId: 'p0', place: 1 });
    expect(g.turnId).toBe('p1');
    expect(() => g.callBluff('p1')).toThrow(/already finished/);
  });
  it('cannot challenge a last throw after someone has passed on it', () => {
    const g = game([hand('2'), hand('3', '4'), hand('5', '6'), hand('7', '8')]);
    g.throwCards('p0', ids(g.players[0]!.hand), 'K');
    g.pass('p1');
    expect(g.player('p0').finished).toBe(true);
    expect(() => g.callBluff('p2')).toThrow(/already finished/);
  });
});

describe('deck size', () => {
  it('deals a 32-card deck without 2–6', () => {
    const g = new BluffGame(players(3), { deckSize: 32 });
    const all = g.players.flatMap((p) => p.hand);
    expect(all.length).toBe(32);
    expect(new Set(ids(all)).size).toBe(32);
    expect(all.some((x) => ['2', '3', '4', '5', '6'].includes(x.rank))).toBe(false);
    expect(g.ranks).toEqual(['A', '7', '8', '9', '10', 'J', 'Q', 'K']);
  });
  it('deals each short size with two decks', () => {
    for (const size of [52, 36, 32, 24] as const) {
      const g = new BluffGame(players(7), { deckSize: size });
      expect(g.players.reduce((n, p) => n + p.hand.length, 0)).toBe(size * 2);
    }
  });
  it('rejects claiming a rank that is not in the deck', () => {
    const g = new BluffGame(players(3), { presetHands: [hand('K'), hand('Q'), hand('J')], startingPlayerId: 'p0', deckSize: 24 });
    expect(() => g.throwCards('p0', ids(g.player('p0').hand), '5')).toThrow(/rank/);
    g.throwCards('p0', ids(g.player('p0').hand), 'K');
  });
});

describe('pass limit', () => {
  const limited = (limit: number) => new BluffGame(players(4), {
    presetHands: [hand('K', 'K', 'Q'), hand('3', '4'), hand('5', '6'), hand('7', '8')], startingPlayerId: 'p0', passLimit: limit,
  });
  it('is unlimited by default', () => {
    const g = game([hand('K', 'Q'), hand('3', '4'), hand('5', '6')]);
    expect(g.passesLeft('p1')).toBeNull();
  });
  it('blocks passing once a player has used their passes', () => {
    const g = limited(1);
    expect(g.passesLeft('p1')).toBe(1);
    g.throwCards('p0', [g.player('p0').hand[0]!.id], 'K');
    g.pass('p1');
    expect(g.passesLeft('p1')).toBe(0);
    g.pass('p2');
    g.pass('p3'); // pile discarded, p0 leads again
    g.throwCards('p0', [g.player('p0').hand[0]!.id], 'K');
    expect(() => g.pass('p1')).toThrow(/no passes left/);
    expect(g.autoMoveWillPass('p1')).toBe(false);
    // Calling bluff is still allowed.
    expect(g.callBluff('p1')[0]).toMatchObject({ type: 'reveal' });
  });
  it('auto-moves by throwing the lowest card when out of passes', () => {
    const g = limited(1);
    g.throwCards('p0', [g.player('p0').hand[0]!.id], 'K');
    g.pass('p1');
    g.pass('p2');
    g.pass('p3');
    g.throwCards('p0', [g.player('p0').hand[0]!.id], 'K');
    const ev = g.autoMove('p1');
    expect(ev).toContainEqual({ type: 'thrown', playerId: 'p1', count: 1, rank: 'K' });
    expect(g.player('p1').hand.length).toBe(1);
  });
});

describe('full sets', () => {
  const s = (rank: Rank, suit: Card['suit']): Card => ({ id: `t${uid++}-${rank}${suit}`, rank, suit });
  const eights = () => [s('8', 'S'), s('8', 'H'), s('8', 'D')];

  it('records a full set dealt to a player', () => {
    const g = game([[...eights(), s('8', 'C')], hand('3'), hand('5')]);
    expect([...g.fullSetHolders.get('8')!]).toEqual(['p0']);
  });

  it('does not count three of a rank plus another card', () => {
    // p0 honestly throws a 7; p1 calls and picks it up, holding 8,8,8,7.
    const g = game([[s('7', 'C'), s('Q', 'S')], [...eights(), s('A', 'S')], hand('5', '6')]);
    g.fullSetHolders.set('8', new Set(['p0', 'p2']));
    g.throwCards('p0', [g.player('p0').hand.find((x) => x.rank === '7')!.id], '7');
    const ev = g.callBluff('p1');
    expect(ev.some((e) => e.type === 'setRemoved')).toBe(false);
    expect(g.fullSetHolders.get('8')!.has('p1')).toBe(false);
    expect(g.player('p1').hand.length).toBe(5);
  });

  it('records but keeps a set while some player has not held it', () => {
    const g = game([[s('8', 'C'), s('Q', 'S')], [...eights(), s('A', 'S')], hand('5', '6')]);
    g.fullSetHolders.set('8', new Set(['p0']));
    g.throwCards('p0', [g.player('p0').hand.find((x) => x.rank === '8')!.id], '8');
    const ev = g.callBluff('p1'); // honest: p1 picks up 8♣ and holds the full set
    expect(ev.some((e) => e.type === 'setRemoved')).toBe(false);
    expect([...g.fullSetHolders.get('8')!].sort()).toEqual(['p0', 'p1']);
    expect(g.player('p1').hand.filter((x) => x.rank === '8').length).toBe(4);
    expect(g.outRanks()).toEqual([]);
  });

  it('removes the set once every player has held it', () => {
    const g = game([[s('8', 'C'), s('Q', 'S')], [...eights(), s('A', 'S')], hand('5', '6')]);
    g.fullSetHolders.set('8', new Set(['p0', 'p2']));
    g.throwCards('p0', [g.player('p0').hand.find((x) => x.rank === '8')!.id], '8');
    const ev = g.callBluff('p1');
    expect(ev).toContainEqual({ type: 'setRemoved', playerId: 'p1', rank: '8', count: 4 });
    expect(g.player('p1').hand.map((x) => x.rank)).toEqual(['A']);
    expect(g.removedCards.map((x) => x.rank)).toEqual(['8', '8', '8', '8']);
    expect(g.outRanks()).toEqual(['8']);
    expect(g.turnId).toBe('p0'); // the challenge winner still leads
  });

  it('counts an all-pass discard as out of the game', () => {
    const g = game([hand('K', 'K', 'K', 'K', 'Q'), hand('3', '4'), hand('5', '6')]);
    g.throwCards('p0', ids(g.player('p0').hand.filter((x) => x.rank === 'K')), 'K');
    g.pass('p1');
    g.pass('p2');
    expect(g.outRanks()).toEqual(['K']);
  });

  it('starts every new game with all sets back', () => {
    const g = new BluffGame(players(4));
    expect(g.removedCards).toEqual([]);
    expect(g.outRanks()).toEqual([]);
  });
});
