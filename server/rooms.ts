import { randomUUID, randomInt } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { BluffGame, GameError, type GameEvent } from './game.js';
import { checkPrankPass } from './prank.js';
import {
  MAX_PLAYERS, MIN_PLAYERS, DEAL_LOCK_MS, REVEAL_LOCK_MS, DISCARD_LOCK_MS, REMATCH_MS,
  DEFAULT_SETTINGS, TURN_LIMITS, REACTIONS, PASS_LIMITS, DECK_SIZES, rankPlural,
  type ChatMessage, type ClientToServerEvents, type ServerToClientEvents, type RoomView, type Ack,
  type RoomSettings, type ScoreRow, type Standing, type Reaction, type TurnLimit,
  type PassLimit, type DeckSize,
} from '../shared/types.js';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
type Sock = Socket<ClientToServerEvents, ServerToClientEvents>;

interface Member {
  id: string;
  token: string;
  name: string;
  socketId: string | null;
  disconnectedAt: number | null;
  /** Send times of recent chat messages, for the rate limit. */
  chatTimes: number[];
  lastReactionAt: number;
  /** When this member's prank pass runs out; null without one. */
  insiderUntil: number | null;
}

/** Lasts one game. */
interface Prank {
  targetId: string;
  /** False until the game is dealt. */
  active: boolean;
}

interface Room {
  code: string;
  hostId: string;
  members: Member[];
  game: BluffGame | null;
  chat: ChatMessage[];
  lockedUntil: number;
  lastActivity: number;
  settings: RoomSettings;
  scores: Map<string, ScoreRow>;
  /** When the current turn runs out; null with no turn limit. */
  turnDeadline: number | null;
  /** The one pending timer: the turn limit while playing, the rematch countdown after a game. */
  timer: ReturnType<typeof setTimeout> | null;
  rematch: { deadline: number; ready: Set<string> } | null;
  prank: Prank | null;
  /** The current game is (or was) a prank, so it doesn't count towards the scores. */
  unscored: boolean;
}

const rooms = new Map<string, Room>();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_DROP_MS = 30_000;
/** With no turn limit set, a disconnected player still gets moved for after this long. */
const AUTO_MOVE_MS = 45_000;
const ROOM_IDLE_MS = 30 * 60_000;
const CHAT_LIMIT = 5;
const CHAT_WINDOW_MS = 5_000;
const REACTION_GAP_MS = 1_000;

function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

function newCode(): string {
  let code = '';
  do code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
  while (rooms.has(code));
  return code;
}

const cleanName = (n: unknown) => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 16);

const newMember = (name: string): Member => ({
  id: randomUUID(), token: randomUUID(), name, socketId: null, disconnectedAt: null, chatTimes: [], lastReactionAt: 0,
  insiderUntil: null,
});

const isInsider = (m: Member, now = Date.now()) => m.insiderUntil !== null && m.insiderUntil > now;

const names = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

export function registerRooms(io: IO): void {
  const nameOf = (room: Room, id: string) =>
    room.members.find((m) => m.id === id)?.name ?? room.game?.players.find((p) => p.id === id)?.name ?? '?';
  const connected = (room: Room) => room.members.filter((m) => m.socketId);

  function viewFor(room: Room, member: Member): RoomView {
    const g = room.game;
    const now = Date.now();
    const insider = isInsider(member, now) && room.prank?.targetId !== member.id;
    const shownId = insider && room.prank?.active ? room.prank.targetId : null;
    const players = g
      ? g.players.map((gp) => {
          const m = room.members.find((x) => x.id === gp.id);
          const place = g.finishOrder.indexOf(gp.id);
          return {
            id: gp.id, name: gp.name, connected: !!m?.socketId, isHost: gp.id === room.hostId,
            cardCount: gp.hand.length, finished: gp.finished, place: place >= 0 ? place + 1 : null,
            passesLeft: g.passesLeft(gp.id),
            ...(gp.id === shownId ? { hand: gp.hand } : {}),
          };
        })
      : room.members.map((m) => ({
          id: m.id, name: m.name, connected: m.socketId !== null, isHost: m.id === room.hostId,
          cardCount: 0, finished: false, place: null, passesLeft: null,
        }));
    return {
      code: room.code,
      youId: member.id,
      hostId: room.hostId,
      phase: !g ? 'lobby' : g.over ? 'over' : 'playing',
      players,
      game: g && {
        turnId: g.turnId,
        pileCount: g.pile.length,
        claimedRank: g.round.claimedRank,
        roundStart: g.round.opener,
        lastThrow: g.round.lastThrow && { playerId: g.round.lastThrow.playerId, count: g.round.lastThrow.cards.length },
        passesInRow: g.round.passesInRow,
        hand: g.players.find((p) => p.id === member.id)?.hand ?? [],
        over: g.over,
        standings: g.standings,
        lockMs: Math.max(0, room.lockedUntil - now),
        turnMsLeft: room.turnDeadline && !g.over ? Math.max(0, room.turnDeadline - now) : null,
        deckCount: g.deckCount,
        ranks: g.ranks,
        outRanks: g.outRanks(),
        passLimit: g.passLimit,
      },
      settings: room.settings,
      scores: [...room.scores.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name)),
      rematch: room.rematch && {
        msLeft: Math.max(0, room.rematch.deadline - now),
        players: connected(room).map((m) => ({ id: m.id, name: m.name, ready: room.rematch!.ready.has(m.id) })),
      },
      spectating: !!g && !g.players.some((p) => p.id === member.id),
      ...(insider && {
        prank: { targetId: room.prank?.targetId ?? null, insiderIds: room.members.filter((m) => isInsider(m, now)).map((m) => m.id) },
      }),
    };
  }

  function broadcast(room: Room): void {
    room.lastActivity = Date.now();
    for (const m of room.members) if (m.socketId) io.to(m.socketId).emit('room:state', viewFor(room, m));
  }

  function chat(room: Room, kind: ChatMessage['kind'], text: string, from?: Member): void {
    const msg: ChatMessage = { id: randomUUID(), kind, text, ts: Date.now(), playerId: from?.id, name: from?.name };
    room.chat.push(msg);
    if (room.chat.length > 150) room.chat.shift();
    io.to(room.code).emit('chat:message', msg);
  }

  // ---------- timers: turn limit and rematch countdown ----------

  function clearTimer(room: Room): void {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    room.turnDeadline = null;
  }

  function deleteRoom(room: Room): void {
    clearTimer(room);
    rooms.delete(room.code);
  }

  /** Call whenever the game state moves on: restarts the turn clock, or starts the rematch countdown. */
  function schedule(room: Room): void {
    clearTimer(room);
    const g = room.game;
    if (!g) return;
    const now = Date.now();
    if (g.over) {
      room.rematch ??= { deadline: Math.max(now, room.lockedUntil) + REMATCH_MS, ready: new Set() };
      room.timer = setTimeout(() => onRematchDeadline(room), room.rematch.deadline - now);
      room.timer.unref?.();
      return;
    }
    const limit = room.settings.turnSeconds;
    if (!limit) return;
    room.turnDeadline = Math.max(now, room.lockedUntil) + limit * 1000;
    const turnId = g.turnId;
    room.timer = setTimeout(() => onTurnTimeout(room, turnId), room.turnDeadline - now);
    room.timer.unref?.();
  }

  function onTurnTimeout(room: Room, turnId: string): void {
    const g = room.game;
    if (rooms.get(room.code) !== room || !g || g.over || g.turnId !== turnId) return;
    const wait = room.lockedUntil - Date.now();
    if (wait > 0) {
      room.timer = setTimeout(() => onTurnTimeout(room, turnId), wait + 50);
      return;
    }
    try {
      const pass = g.autoMoveWillPass(turnId);
      chat(room, 'system', `${nameOf(room, turnId)} ran out of time, so they ${pass ? 'pass' : 'throw their lowest card'}`);
      applyEvents(room, g.autoMove(turnId));
    } catch (err) {
      console.error(err);
    }
  }

  function onRematchDeadline(room: Room): void {
    if (rooms.get(room.code) !== room || !room.game?.over || !room.rematch) return;
    const ready = connected(room).filter((m) => room.rematch!.ready.has(m.id));
    if (ready.length >= MIN_PLAYERS) return startRematch(room);
    backToLobby(room, `Not enough players for another game (need ${MIN_PLAYERS}), so everyone is back in the lobby.`);
  }

  // ---------- starting, ending and scoring games ----------

  function startGame(room: Room, players: Member[]): void {
    const { decks, challengeLastCards, passLimit, deckSize } = room.settings;
    room.game = new BluffGame(players.map((m) => ({ id: m.id, name: m.name })), {
      deckCount: decks === 'auto' ? undefined : decks,
      challengeLastCards,
      passLimit,
      deckSize,
    });
    room.rematch = null;
    room.lockedUntil = Date.now() + DEAL_LOCK_MS;
    if (room.prank) {
      const { targetId } = room.prank;
      const enabled = room.members.some((m) => m.id !== targetId && isInsider(m));
      room.prank = enabled && players.some((m) => m.id === targetId) ? { targetId, active: true } : null;
    }
    room.unscored = !!room.prank;
    const g = room.game;
    const total = g.players.reduce((n, p) => n + p.hand.length, 0);
    io.to(room.code).emit('game:dealt', { order: g.players.map((p) => p.id), total, deckCount: g.deckCount });
    const deckWord = deckSize === 52 ? '' : ` ${deckSize}-card`;
    const decksText = g.deckCount === 2 ? `two${deckWord} decks` : `the${deckWord} deck`;
    const passText = passLimit ? ` Everyone gets ${passLimit} pass${passLimit === 1 ? '' : 'es'} this game.` : '';
    chat(room, 'system', `Shuffling ${decksText}… ${nameOf(room, g.turnId)} goes first.${passText}`);
    schedule(room);
    broadcast(room);
  }

  function startRematch(room: Room): void {
    const ready = room.rematch!.ready;
    room.members = connected(room); // offline players drop out of the room
    const players = room.members.filter((m) => ready.has(m.id));
    const watching = room.members.filter((m) => !ready.has(m.id)).map((m) => m.name);
    if (watching.length) chat(room, 'system', `${names(watching)} ${watching.length > 1 ? 'are' : 'is'} watching this game.`);
    startGame(room, players);
  }

  function backToLobby(room: Room, message: string): void {
    clearTimer(room);
    room.game = null;
    room.rematch = null;
    room.members = connected(room);
    if (room.members.length === 0) return deleteRoom(room);
    if (!room.members.some((m) => m.id === room.hostId)) room.hostId = room.members[0]!.id;
    chat(room, 'system', message);
    broadcast(room);
  }

  function recordScores(room: Room, standings: Standing[]): void {
    const n = standings.length;
    for (const s of standings) {
      const row = room.scores.get(s.playerId) ?? { playerId: s.playerId, name: s.name, games: 0, wins: 0, points: 0 };
      row.name = s.name;
      row.games++;
      if (s.place === 1) row.wins++;
      row.points += n - s.place;
      room.scores.set(s.playerId, row);
    }
  }

  function applyEvents(room: Room, events: GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'thrown':
          io.to(room.code).emit('game:thrown', e);
          break;
        case 'discarded':
          room.lockedUntil = Date.now() + DISCARD_LOCK_MS;
          io.to(room.code).emit('game:discarded', e);
          chat(room, 'system', `Everyone passed: ${e.count} cards discarded. ${nameOf(room, e.leaderId)} starts a new round.`);
          break;
        case 'reveal': {
          room.lockedUntil = Date.now() + REVEAL_LOCK_MS;
          const { type: _t, ...payload } = e;
          io.to(room.code).emit('game:reveal', payload);
          const caller = nameOf(room, e.callerId);
          const thrower = nameOf(room, e.throwerId);
          chat(room, 'alert', e.liar
            ? `${caller} caught ${thrower} bluffing! ${thrower} picks up ${e.pickedCount} cards.`
            : `${thrower} told the truth! ${caller} picks up ${e.pickedCount} cards.`);
          break;
        }
        case 'setRemoved':
          room.lockedUntil = Math.max(room.lockedUntil, Date.now() + DISCARD_LOCK_MS);
          io.to(room.code).emit('game:setRemoved', { playerId: e.playerId, rank: e.rank, count: e.count });
          chat(room, 'alert', `Every player has held all four ${rankPlural(e.rank, 4)}: ${nameOf(room, e.playerId)}'s ${e.count} ${rankPlural(e.rank, e.count)} leave the game.`);
          break;
        case 'finished':
          chat(room, 'alert', `🎉 ${nameOf(room, e.playerId)} finished ${ordinal(e.place)}!`);
          break;
        case 'over':
          if (!room.unscored) recordScores(room, e.standings);
          io.to(room.code).emit('game:over', { standings: e.standings });
          chat(room, 'alert', `Game over! Only two players are left. Tap Play again within ${REMATCH_MS / 1000} seconds for another game.`);
          room.prank = null;
          break;
      }
    }
    schedule(room);
    broadcast(room);
  }

  function leaveRoom(room: Room, member: Member, message = `${member.name} left`): void {
    room.members = room.members.filter((m) => m.id !== member.id);
    room.rematch?.ready.delete(member.id);
    if (room.prank && !room.prank.active && room.prank.targetId === member.id) room.prank = null;
    if (room.members.length === 0) return deleteRoom(room);
    if (room.hostId === member.id) room.hostId = (room.members.find((m) => m.socketId) ?? room.members[0]!).id;
    chat(room, 'system', message);
    broadcast(room);
  }

  // Housekeeping: drop lobby ghosts, move for disconnected players when there is no turn limit, delete idle rooms.
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.members.every((m) => !m.socketId) && now - room.lastActivity > ROOM_IDLE_MS) {
        deleteRoom(room);
        continue;
      }
      const expired = room.members.filter((m) => m.insiderUntil !== null && m.insiderUntil <= now);
      if (expired.length) {
        for (const m of expired) m.insiderUntil = null;
        broadcast(room);
      }
      if (!room.game) {
        for (const m of [...room.members])
          if (m.disconnectedAt && now - m.disconnectedAt > LOBBY_DROP_MS) leaveRoom(room, m);
        continue;
      }
      const g = room.game;
      if (g.over || now < room.lockedUntil || room.settings.turnSeconds) continue;
      const turn = room.members.find((m) => m.id === g.turnId);
      if (turn?.disconnectedAt && now - turn.disconnectedAt > AUTO_MOVE_MS) {
        try {
          chat(room, 'system', `${turn.name} is disconnected, so they ${g.autoMoveWillPass(turn.id) ? 'pass' : 'throw their lowest card'}`);
          applyEvents(room, g.autoMove(turn.id));
          turn.disconnectedAt = now; // give them another window before the next auto move
        } catch { /* ignore */ }
      }
    }
  }, 5000).unref();

  io.on('connection', (socket: Sock) => {
    let room: Room | null = null;
    let me: Member | null = null;

    /** This socket's room and member, or null if it was removed, kicked or replaced by a newer tab. */
    const here = (): { r: Room; m: Member } | null =>
      room && me && me.socketId === socket.id && room.members.includes(me) && rooms.get(room.code) === room
        ? { r: room, m: me }
        : null;

    const fail = (ack: ((r: Ack) => void) | undefined, err: unknown) => {
      const error = err instanceof GameError ? err.message : err instanceof Error ? err.message : 'Something went wrong';
      if (!(err instanceof GameError)) console.error(err);
      if (typeof ack === 'function') ack({ ok: false, error });
    };

    /** Runs fn for the host only; fn throws GameError to refuse. */
    const asHost = (ack: (r: Ack) => void, fn: (r: Room, m: Member) => void) => {
      try {
        const h = here();
        if (!h) throw new GameError('You are not in a room');
        if (h.r.hostId !== h.m.id) throw new GameError('Only the host can do that');
        fn(h.r, h.m);
      } catch (err) {
        fail(ack, err);
      }
    };

    function attach(r: Room, m: Member): void {
      if (m.socketId && m.socketId !== socket.id) io.sockets.sockets.get(m.socketId)?.disconnect(true);
      room = r;
      me = m;
      m.socketId = socket.id;
      m.disconnectedAt = null;
      void socket.join(r.code);
      socket.emit('chat:history', r.chat);
    }

    socket.on('room:create', (p, ack) => {
      const name = cleanName(p?.name);
      if (!name) return ack({ ok: false, error: 'Enter your name' });
      const m = newMember(name);
      const r: Room = {
        code: newCode(), hostId: m.id, members: [m], game: null, chat: [], lockedUntil: 0, lastActivity: Date.now(),
        settings: { ...DEFAULT_SETTINGS }, scores: new Map(), turnDeadline: null, timer: null, rematch: null,
        prank: null, unscored: false,
      };
      rooms.set(r.code, r);
      attach(r, m);
      chat(r, 'system', `${name} created the room`);
      ack({ ok: true, code: r.code, token: m.token, playerId: m.id });
      broadcast(r);
    });

    socket.on('room:join', (p, ack) => {
      const code = String(p?.code ?? '').trim().toUpperCase();
      const r = rooms.get(code);
      if (!r) return ack({ ok: false, error: 'Room not found' });
      const existing = p?.token ? r.members.find((m) => m.token === p.token) : undefined;
      if (existing) {
        attach(r, existing);
        chat(r, 'system', `${existing.name} reconnected`);
        ack({ ok: true, code, token: existing.token, playerId: existing.id });
        return broadcast(r);
      }
      const name = cleanName(p?.name);
      if (!name) return ack({ ok: false, error: 'Enter your name' });
      if (r.members.length >= MAX_PLAYERS) return ack({ ok: false, error: 'Room is full' });
      const taken = [...r.members.map((m) => m.name), ...(r.game?.players.map((gp) => gp.name) ?? [])];
      if (taken.some((n) => n.toLowerCase() === name.toLowerCase()))
        return ack({ ok: false, error: 'That name is taken in this room' });
      const m = newMember(name);
      r.members.push(m);
      attach(r, m);
      // During a game, newcomers watch and can join the next one.
      chat(r, 'system', r.game && !r.game.over ? `${name} joined and is watching until the next game` : `${name} joined`);
      ack({ ok: true, code, token: m.token, playerId: m.id });
      broadcast(r);
    });

    socket.on('room:leave', () => {
      const h = here();
      if (!h) return;
      const { r, m } = h;
      if (r.prank?.active && r.prank.targetId === m.id) r.prank = null;
      void socket.leave(r.code);
      room = me = null;
      const inGame = r.game && !r.game.over && r.game.players.some((gp) => gp.id === m.id);
      if (inGame) {
        // Keep their seat so the game can go on; their turns get moved for them.
        m.socketId = null;
        m.disconnectedAt = Date.now();
        broadcast(r);
      } else leaveRoom(r, m);
    });

    socket.on('room:kick', (p, ack) =>
      asHost(ack, (r, host) => {
        if (r.game) throw new GameError('You can only remove players in the lobby');
        const target = r.members.find((m) => m.id === p?.playerId);
        if (!target) throw new GameError('That player is not in the room');
        if (target.id === host.id) throw new GameError("You can't remove yourself");
        if (target.socketId) {
          const s = io.sockets.sockets.get(target.socketId);
          s?.emit('room:kicked', { reason: 'The host removed you from the room' });
          void s?.leave(r.code);
        }
        ack({ ok: true });
        leaveRoom(r, target, `${host.name} removed ${target.name}`);
      }));

    socket.on('room:settings', (p, ack) =>
      asHost(ack, (r) => {
        if (r.game && !r.game.over) throw new GameError('Change the settings between games');
        const next = { ...r.settings };
        if (p?.turnSeconds !== undefined) {
          if (!TURN_LIMITS.includes(p.turnSeconds as TurnLimit)) throw new GameError('Invalid turn limit');
          next.turnSeconds = p.turnSeconds;
        }
        if (p?.decks !== undefined) {
          if (p.decks !== 'auto' && p.decks !== 1 && p.decks !== 2) throw new GameError('Invalid deck count');
          next.decks = p.decks;
        }
        if (p?.challengeLastCards !== undefined) next.challengeLastCards = !!p.challengeLastCards;
        if (p?.passLimit !== undefined) {
          if (!PASS_LIMITS.includes(p.passLimit as PassLimit)) throw new GameError('Invalid pass limit');
          next.passLimit = p.passLimit;
        }
        if (p?.deckSize !== undefined) {
          if (!DECK_SIZES.includes(p.deckSize as DeckSize)) throw new GameError('Invalid deck size');
          next.deckSize = p.deckSize;
        }
        r.settings = next;
        ack({ ok: true });
        broadcast(r);
      }));

    const withGame = (ack: (r: Ack) => void, fn: (r: Room, m: Member, g: BluffGame) => GameEvent[]) => {
      try {
        const h = here();
        if (!h) throw new GameError('You are not in a room');
        if (!h.r.game) throw new GameError('The game has not started');
        if (Date.now() < h.r.lockedUntil) throw new GameError('Hold on, the cards are still moving');
        const events = fn(h.r, h.m, h.r.game);
        ack({ ok: true });
        applyEvents(h.r, events);
      } catch (err) {
        fail(ack, err);
      }
    };

    socket.on('game:start', (ack) =>
      asHost(ack, (r) => {
        if (r.game && !r.game.over) throw new GameError('Already playing');
        const present = connected(r);
        if (present.length < MIN_PLAYERS) throw new GameError(`Need at least ${MIN_PLAYERS} players`);
        r.members = present; // players who left the lobby do not get dealt in
        ack({ ok: true });
        startGame(r, present);
      }));

    socket.on('game:restart', (ack) =>
      asHost(ack, (r) => {
        if (r.game && !r.game.over) throw new GameError('The game is still going');
        ack({ ok: true });
        backToLobby(r, 'Back to the lobby');
      }));

    socket.on('game:rematch', (p, ack) => {
      try {
        const h = here();
        if (!h) throw new GameError('You are not in a room');
        const { r, m } = h;
        if (!r.game?.over || !r.rematch) throw new GameError('There is no game to join right now');
        if (p?.ready) r.rematch.ready.add(m.id);
        else r.rematch.ready.delete(m.id);
        ack({ ok: true });
        const present = connected(r);
        const allIn = present.length >= MIN_PLAYERS && present.every((x) => r.rematch!.ready.has(x.id));
        if (allIn) startRematch(r);
        else broadcast(r);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('game:rematchNow', (ack) =>
      asHost(ack, (r) => {
        if (!r.game?.over || !r.rematch) throw new GameError('There is no game to start right now');
        const ready = connected(r).filter((m) => r.rematch!.ready.has(m.id)).length;
        if (ready < MIN_PLAYERS) throw new GameError(`Need at least ${MIN_PLAYERS} players in`);
        ack({ ok: true });
        startRematch(r);
      }));

    socket.on('game:throw', (p, ack) =>
      withGame(ack, (_r, m, g) => g.throwCards(m.id, Array.isArray(p?.cardIds) ? p.cardIds.map(String) : [], p?.rank)));
    socket.on('game:pass', (ack) => withGame(ack, (_r, m, g) => g.pass(m.id)));
    socket.on('game:bluff', (ack) => withGame(ack, (_r, m, g) => g.callBluff(m.id)));

    socket.on('chat:send', (text, ack) => {
      const reply = (r: Ack) => { if (typeof ack === 'function') ack(r); };
      const h = here();
      const t = String(text ?? '').trim().slice(0, 300);
      if (!h || !t) return reply({ ok: false, error: 'Message not sent' });
      const now = Date.now();
      h.m.chatTimes = h.m.chatTimes.filter((at) => now - at < CHAT_WINDOW_MS);
      if (h.m.chatTimes.length >= CHAT_LIMIT)
        return reply({ ok: false, error: `Slow down: up to ${CHAT_LIMIT} messages every ${CHAT_WINDOW_MS / 1000} seconds` });
      h.m.chatTimes.push(now);
      chat(h.r, 'user', t, h.m);
      reply({ ok: true });
    });

    socket.on('prank:redeem', (pass, ack) => {
      try {
        const h = here();
        if (!h) throw new GameError('You are not in a room');
        const until = checkPrankPass(pass, process.env.PRANK_SECRET);
        if (!until) throw new GameError('That prank link is not valid or has run out');
        const { r, m } = h;
        m.insiderUntil = until;
        ack({ ok: true });
        if (r.prank?.targetId === m.id) r.prank = null;
        broadcast(r);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('prank:target', (p, ack) =>
      asHost(ack, (r, host) => {
        if (!isInsider(host)) throw new GameError('You need a prank link for that');
        if (r.game) throw new GameError('Pick someone in the lobby');
        const target = p?.playerId ? r.members.find((m) => m.id === p.playerId) : null;
        if (target === undefined) throw new GameError('That player is not in the room');
        if (target && isInsider(target)) throw new GameError(`${target.name} is in on the prank`);
        r.prank = target && { targetId: target.id, active: false };
        ack({ ok: true });
        broadcast(r);
      }));

    socket.on('room:react', (emoji) => {
      const h = here();
      if (!h || !REACTIONS.includes(emoji as Reaction)) return;
      const now = Date.now();
      if (now - h.m.lastReactionAt < REACTION_GAP_MS) return;
      h.m.lastReactionAt = now;
      io.to(h.r.code).emit('room:reaction', { id: randomUUID(), playerId: h.m.id, name: h.m.name, emoji: emoji as Reaction });
    });

    socket.on('disconnect', () => {
      if (!room || !me || me.socketId !== socket.id) return;
      me.socketId = null;
      me.disconnectedAt = Date.now();
      room.rematch?.ready.delete(me.id);
      broadcast(room);
    });
  });
}
