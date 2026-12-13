import { randomUUID, randomInt } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { BluffGame, GameError, type GameEvent } from './game.js';
import {
  MAX_PLAYERS, MIN_PLAYERS, DEAL_LOCK_MS, REVEAL_LOCK_MS, DISCARD_LOCK_MS, rankPlural,
  type ChatMessage, type ClientToServerEvents, type ServerToClientEvents, type RoomView, type Ack,
} from '../shared/types.js';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
type Sock = Socket<ClientToServerEvents, ServerToClientEvents>;

interface Member {
  id: string;
  token: string;
  name: string;
  socketId: string | null;
  disconnectedAt: number | null;
}

interface Room {
  code: string;
  hostId: string;
  members: Member[];
  game: BluffGame | null;
  chat: ChatMessage[];
  lockedUntil: number;
  lastActivity: number;
}

const rooms = new Map<string, Room>();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_DROP_MS = 30_000;
const AUTO_MOVE_MS = 45_000;
const ROOM_IDLE_MS = 30 * 60_000;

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

export function registerRooms(io: IO): void {
  const nameOf = (room: Room, id: string) => room.members.find((m) => m.id === id)?.name ?? '?';

  function viewFor(room: Room, member: Member): RoomView {
    const g = room.game;
    return {
      code: room.code,
      youId: member.id,
      hostId: room.hostId,
      phase: !g ? 'lobby' : g.over ? 'over' : 'playing',
      players: (g ? g.players.map((p) => room.members.find((m) => m.id === p.id)!) : room.members).map((m) => {
        const gp = g?.players.find((p) => p.id === m.id);
        const place = g ? g.finishOrder.indexOf(m.id) : -1;
        return {
          id: m.id, name: m.name, connected: m.socketId !== null, isHost: m.id === room.hostId,
          cardCount: gp?.hand.length ?? 0, finished: gp?.finished ?? false, place: place >= 0 ? place + 1 : null,
        };
      }),
      game: g && {
        turnId: g.turnId,
        pileCount: g.pile.length,
        claimedRank: g.round.claimedRank,
        lastThrow: g.round.lastThrow && { playerId: g.round.lastThrow.playerId, count: g.round.lastThrow.cards.length },
        passesInRow: g.round.passesInRow,
        hand: g.players.find((p) => p.id === member.id)?.hand ?? [],
        over: g.over,
        standings: g.standings,
        lockMs: Math.max(0, room.lockedUntil - Date.now()),
        deckCount: g.deckCount,
      },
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

  function applyEvents(room: Room, events: GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'thrown':
          io.to(room.code).emit('game:thrown', e);
          chat(room, 'claim', `${nameOf(room, e.playerId)} threw ${e.count} × ${rankPlural(e.rank, e.count)}`);
          break;
        case 'passed':
          chat(room, 'system', `${nameOf(room, e.playerId)} passed`);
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
        case 'finished':
          chat(room, 'alert', `🎉 ${nameOf(room, e.playerId)} finished ${ordinal(e.place)}!`);
          break;
        case 'over':
          io.to(room.code).emit('game:over', { standings: e.standings });
          chat(room, 'alert', 'Game over! Only two players are left.');
          break;
      }
    }
    broadcast(room);
  }

  function leaveRoom(room: Room, member: Member): void {
    room.members = room.members.filter((m) => m.id !== member.id);
    if (room.members.length === 0) return void rooms.delete(room.code);
    if (room.hostId === member.id) room.hostId = room.members[0]!.id;
    chat(room, 'system', `${member.name} left`);
    broadcast(room);
  }

  // Housekeeping: drop lobby ghosts, auto-move for disconnected players, delete idle rooms.
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.members.every((m) => !m.socketId) && now - room.lastActivity > ROOM_IDLE_MS) {
        rooms.delete(room.code);
        continue;
      }
      if (!room.game) {
        for (const m of [...room.members])
          if (m.disconnectedAt && now - m.disconnectedAt > LOBBY_DROP_MS) leaveRoom(room, m);
        continue;
      }
      const g = room.game;
      if (g.over || now < room.lockedUntil) continue;
      const turn = room.members.find((m) => m.id === g.turnId);
      if (turn?.disconnectedAt && now - turn.disconnectedAt > AUTO_MOVE_MS) {
        try {
          chat(room, 'system', `${turn.name} is disconnected, so they move automatically`);
          applyEvents(room, g.autoMove(turn.id));
          turn.disconnectedAt = now; // give them another window before the next auto move
        } catch { /* ignore */ }
      }
    }
  }, 5000).unref();

  io.on('connection', (socket: Sock) => {
    let room: Room | null = null;
    let me: Member | null = null;

    const fail = (ack: ((r: Ack) => void) | undefined, err: unknown) => {
      const error = err instanceof GameError ? err.message : err instanceof Error ? err.message : 'Something went wrong';
      if (!(err instanceof GameError)) console.error(err);
      if (typeof ack === 'function') ack({ ok: false, error });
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
      const m: Member = { id: randomUUID(), token: randomUUID(), name, socketId: null, disconnectedAt: null };
      const r: Room = { code: newCode(), hostId: m.id, members: [m], game: null, chat: [], lockedUntil: 0, lastActivity: Date.now() };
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
      if (r.game && !r.game.over) return ack({ ok: false, error: 'A game is in progress in this room' });
      if (r.members.length >= MAX_PLAYERS) return ack({ ok: false, error: 'Room is full' });
      if (r.members.some((m) => m.name.toLowerCase() === name.toLowerCase()))
        return ack({ ok: false, error: 'That name is taken in this room' });
      const m: Member = { id: randomUUID(), token: randomUUID(), name, socketId: null, disconnectedAt: null };
      r.members.push(m);
      if (r.game?.over) r.game = null; // joining after a finished game returns the room to the lobby
      attach(r, m);
      chat(r, 'system', `${name} joined`);
      ack({ ok: true, code, token: m.token, playerId: m.id });
      broadcast(r);
    });

    socket.on('room:leave', () => {
      if (!room || !me) return;
      const [r, m] = [room, me];
      void socket.leave(r.code);
      room = me = null;
      if (r.game && !r.game.over) {
        m.socketId = null;
        m.disconnectedAt = Date.now();
        broadcast(r);
      } else leaveRoom(r, m);
    });

    const withGame = (ack: (r: Ack) => void, fn: (r: Room, m: Member, g: BluffGame) => GameEvent[]) => {
      try {
        if (!room || !me) throw new GameError('You are not in a room');
        if (!room.game) throw new GameError('The game has not started');
        if (Date.now() < room.lockedUntil) throw new GameError('Hold on, the cards are still moving');
        const events = fn(room, me, room.game);
        ack({ ok: true });
        applyEvents(room, events);
      } catch (err) {
        fail(ack, err);
      }
    };

    socket.on('game:start', (ack) => {
      try {
        if (!room || !me) throw new GameError('You are not in a room');
        if (room.hostId !== me.id) throw new GameError('Only the host can start');
        if (room.game && !room.game.over) throw new GameError('Already playing');
        const present = room.members.filter((m) => m.socketId);
        if (present.length < MIN_PLAYERS) throw new GameError(`Need at least ${MIN_PLAYERS} players`);
        room.members = present; // players who left the lobby do not get dealt in
        room.game = new BluffGame(present.map((m) => ({ id: m.id, name: m.name })));
        room.lockedUntil = Date.now() + DEAL_LOCK_MS;
        ack({ ok: true });
        const g = room.game;
        io.to(room.code).emit('game:dealt', { order: g.players.map((p) => p.id), total: 52 * g.deckCount, deckCount: g.deckCount });
        chat(room, 'system', `Shuffling ${g.deckCount === 2 ? 'two decks' : 'the deck'}… ${nameOf(room, g.turnId)} goes first.`);
        broadcast(room);
      } catch (err) {
        fail(ack, err);
      }
    });

    socket.on('game:restart', (ack) => {
      if (!room || !me || room.hostId !== me.id) return fail(ack, new GameError('Only the host can do that'));
      if (room.game && !room.game.over) return fail(ack, new GameError('The game is still going'));
      room.game = null;
      room.members = room.members.filter((m) => m.socketId);
      ack({ ok: true });
      chat(room, 'system', 'Back to the lobby');
      broadcast(room);
    });

    socket.on('game:throw', (p, ack) =>
      withGame(ack, (_r, m, g) => g.throwCards(m.id, Array.isArray(p?.cardIds) ? p.cardIds.map(String) : [], p?.rank)));
    socket.on('game:pass', (ack) => withGame(ack, (_r, m, g) => g.pass(m.id)));
    socket.on('game:bluff', (ack) => withGame(ack, (_r, m, g) => g.callBluff(m.id)));

    socket.on('chat:send', (text) => {
      const t = String(text ?? '').trim().slice(0, 300);
      if (room && me && t) chat(room, 'user', t, me);
    });

    socket.on('disconnect', () => {
      if (!room || !me || me.socketId !== socket.id) return;
      me.socketId = null;
      me.disconnectedAt = Date.now();
      broadcast(room);
    });
  });
}
