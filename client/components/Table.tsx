import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { socket } from '../socket';
import {
  maxThrowFor, rankPlural, RANK_NAMES,
  type Card, type DealtEvent, type Rank, type ReactionEvent, type RevealEvent, type RoomView, type SetRemovedEvent,
} from '../../shared/types';
import { computeLayout, jitter, useSize, type TableGeo } from '../layout';
import { cue } from '../feedback';
import { useSecondsLeft } from '../hooks';
import { Seat } from './Seat';
import { Hand } from './Hand';
import { ClaimBar } from './ClaimBar';
import { Confetti, DealOverlay, FlyingCard, GameOver, Pile, RevealOverlay, type Flight } from './Overlays';

interface Props {
  view: RoomView;
  /** Set by App when the server deals; the shuffle/deal overlay plays while it is non-null. */
  deal: DealtEvent | null;
  onDealDone: () => void;
  onToast: (msg: string) => void;
  onLeave: () => void;
}

let flightSeq = 0;

export function Table({ view, deal, onDealDone, onToast, onLeave }: Props) {
  const g = view.game!;
  const me = view.players.find((p) => p.id === view.youId);
  const ref = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(ref);
  const cw = w < 640 ? 50 : w < 1000 ? 64 : 74;
  const handH = cw * 1.4 + (w < 640 ? 150 : 130);
  const geo = useMemo(() => computeLayout(view.players, view.youId, w, h, handH), [view.players, view.youId, w, h, handH]);
  const geoRef = useRef<TableGeo>(geo);
  geoRef.current = geo;
  const cwRef = useRef(cw);
  cwRef.current = cw;

  const [flights, setFlights] = useState<Flight[]>([]);
  const [inFlight, setInFlight] = useState(0);
  const [introId, setIntroId] = useState(0);
  const [reveal, setReveal] = useState<RevealEvent | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [chosenRank, setChosenRank] = useState<Rank | null>(null);
  const [confetti, setConfetti] = useState(0);
  const [lockUntil, setLockUntil] = useState(0);
  const [, forceTick] = useState(0);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const secondsLeft = useSecondsLeft(g.over ? null : g.turnMsLeft);

  const cardEls = useRef(new Map<string, HTMLDivElement>());
  const pendingThrow = useRef<{ rects: Map<string, DOMRect>; cards: Card[] } | null>(null);

  // ---- server lock (animations in progress)
  useEffect(() => {
    const until = Date.now() + g.lockMs;
    setLockUntil(until);
    if (g.lockMs > 0) {
      const t = setTimeout(() => forceTick((n) => n + 1), g.lockMs + 30);
      return () => clearTimeout(t);
    }
  }, [g.lockMs, g.turnId, g.pileCount]);
  const locked = Date.now() < lockUntil || !!deal || !!reveal;

  // Drop selections for cards no longer in hand.
  useEffect(() => {
    const ids = new Set(g.hand.map((c) => c.id));
    setSelected((s) => (s.every((id) => ids.has(id)) ? s : s.filter((id) => ids.has(id))));
  }, [g.hand]);

  // Clear the rank choice when it is no longer needed.
  useEffect(() => {
    if (g.claimedRank || g.turnId !== view.youId) setChosenRank(null);
  }, [g.claimedRank, g.turnId, view.youId]);

  // Confetti when the game ends or when you finish.
  const wasFinished = useRef(me?.finished ?? false);
  useEffect(() => {
    if (me?.finished && !wasFinished.current) {
      setConfetti((n) => n + 1);
      cue('finish');
    }
    wasFinished.current = me?.finished ?? false;
  }, [me?.finished]);

  const addFlights = useCallback((fs: Flight[]) => {
    setFlights((cur) => [...cur, ...fs]);
    const piled = fs.filter((f) => f.countsForPile).length;
    if (piled) setInFlight((n) => n + piled);
  }, []);

  const onFlightDone = useCallback((f: Flight) => {
    setFlights((cur) => cur.filter((x) => x.id !== f.id));
    if (f.countsForPile) setInFlight((n) => Math.max(0, n - 1));
  }, []);

  // ---- socket-driven animations
  useEffect(() => {
    const onThrown = (e: { playerId: string; count: number }) => {
      const geo = geoRef.current;
      const box = ref.current?.getBoundingClientRect();
      const mineThrow = e.playerId === view.youId ? pendingThrow.current : null;
      pendingThrow.current = null;
      const seat = geo.seats[e.playerId] ?? geo.pile;
      const fs: Flight[] = Array.from({ length: e.count }, (_, i) => {
        const seed = ++flightSeq;
        const card = mineThrow?.cards[i];
        const rect = card && mineThrow?.rects.get(card.id);
        const from = rect && box
          ? { x: rect.left - box.left + rect.width / 2, y: rect.top - box.top + rect.height / 2, rot: 0 }
          : { x: seat.x + jitter(seed) * 12, y: seat.y, rot: jitter(seed + 1) * 30 };
        return {
          id: `t${seed}`,
          card: rect ? card : undefined,
          from,
          to: { x: geo.pile.x + jitter(seed + 2) * 14, y: geo.pile.y + jitter(seed + 3) * 10, rot: jitter(seed + 4) * 24 },
          delay: i * 0.07,
          duration: 0.6,
          flipToBack: !!rect,
          countsForPile: true,
        };
      });
      addFlights(fs);
    };

    const onReveal = (e: RevealEvent) => {
      cue(e.loserId === view.youId ? 'lose' : 'reveal');
      setFlights([]);
      setInFlight(0);
      setReveal(e);
    };

    const onDiscarded = (e: { count: number }) => {
      const geo = geoRef.current;
      const n = Math.min(e.count, 12);
      addFlights(Array.from({ length: n }, (_, i) => {
        const seed = ++flightSeq;
        return {
          id: `x${seed}`,
          from: { x: geo.pile.x + jitter(i) * 10, y: geo.pile.y, rot: jitter(i + 7) * 24 },
          to: { x: geo.w + 80, y: geo.pile.y - 40 + jitter(seed) * 60, rot: 90 },
          delay: i * 0.03,
          duration: 0.7,
          fadeOut: true,
        };
      }));
    };

    // A full set leaves the game from a player's hand: its cards fly off the table from their seat.
    const onSetRemoved = (e: SetRemovedEvent) => {
      const geo = geoRef.current;
      const seat = geo.seats[e.playerId] ?? geo.pile;
      cue('reveal');
      addFlights(Array.from({ length: Math.min(e.count, 8) }, (_, i) => {
        const seed = ++flightSeq;
        return {
          id: `s${seed}`,
          from: { x: seat.x + jitter(seed) * 12, y: seat.y, rot: jitter(seed + 1) * 30 },
          to: { x: geo.w + 80, y: seat.y - 40 + jitter(seed + 2) * 60, rot: 90 },
          delay: i * 0.08,
          duration: 0.8,
          fadeOut: true,
        };
      }));
    };

    const onOver = () => setConfetti((n) => n + 1);

    const onReaction = (r: ReactionEvent) => {
      if (r.playerId !== view.youId) cue('pop');
      setReactions((cur) => [...cur.slice(-11), r]);
      setTimeout(() => setReactions((cur) => cur.filter((x) => x.id !== r.id)), 2400);
    };

    socket.on('room:reaction', onReaction);
    socket.on('game:thrown', onThrown);
    socket.on('game:reveal', onReveal);
    socket.on('game:discarded', onDiscarded);
    socket.on('game:setRemoved', onSetRemoved);
    socket.on('game:over', onOver);
    return () => {
      socket.off('game:thrown', onThrown);
      socket.off('game:reveal', onReveal);
      socket.off('game:discarded', onDiscarded);
      socket.off('game:setRemoved', onSetRemoved);
      socket.off('game:over', onOver);
      socket.off('room:reaction', onReaction);
    };
  }, [view.youId, addFlights]);

  // ---- actions
  const ack = (r: { ok: boolean; error?: string }) => { if (!r.ok && r.error) onToast(r.error); };

  const doThrow = () => {
    const rank = g.claimedRank ?? chosenRank;
    if (!selected.length || !rank) return;
    const rects = new Map<string, DOMRect>();
    for (const id of selected) {
      const el = cardEls.current.get(id);
      if (el) rects.set(id, el.getBoundingClientRect());
    }
    const order = new Map(g.hand.map((c, i) => [c.id, i]));
    const cards = g.hand.filter((c) => selected.includes(c.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    pendingThrow.current = { rects, cards };
    socket.emit('game:throw', { cardIds: cards.map((c) => c.id), rank: g.claimedRank ? undefined : rank }, (r) => {
      if (!r.ok) {
        pendingThrow.current = null;
        onToast(r.error);
      } else {
        setSelected([]);
        setChosenRank(null);
      }
    });
  };

  const maxThrow = maxThrowFor(g.deckCount);
  const toggle = (id: string) => {
    if (selected.includes(id)) return setSelected(selected.filter((x) => x !== id));
    if (selected.length >= maxThrow) return onToast(`You can put at most ${maxThrow} cards at a time`);
    setSelected([...selected, id]);
  };
  const selectRank = (id: string) => {
    const rank = g.hand.find((c) => c.id === id)?.rank;
    const same = g.hand.filter((c) => c.rank === rank && !selected.includes(c.id)).map((c) => c.id);
    setSelected([...selected, ...same].slice(0, Math.max(selected.length, maxThrow)));
  };
  const registerEl = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) cardEls.current.set(id, el);
    else cardEls.current.delete(id);
  }, []);

  // ---- derived
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? '?';
  const myTurn = g.turnId === view.youId && !g.over;
  const last = g.lastThrow;
  const lastThrower = last && view.players.find((p) => p.id === last.playerId);
  // A finished player's last throw already stood, so it can't be challenged.
  const canBluff = myTurn && !!last && last.playerId !== view.youId && !me?.finished && !lastThrower?.finished;
  const displayPile = Math.max(0, g.pileCount - inFlight);

  // Sound/vibration when your turn starts, and ticks as your time runs out.
  const wasMyTurn = useRef(myTurn);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current) cue('turn');
    wasMyTurn.current = myTurn;
  }, [myTurn]);
  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (!myTurn || secondsLeft === null || locked) return void (lastTick.current = null);
    if (secondsLeft !== lastTick.current && (secondsLeft === 10 || (secondsLeft <= 5 && secondsLeft > 0))) cue('tick');
    lastTick.current = secondsLeft;
  }, [myTurn, secondsLeft, locked]);
  const ready = w > 0;

  return (
    <div className="table" ref={ref}>
      <div className="felt" style={{ height: geo.feltH }} />

      {ready && (
        <>
          {view.players.filter((p) => p.id !== view.youId).map((p) => (
            <Seat
              key={p.id}
              player={p}
              pos={geo.seats[p.id]!}
              active={p.id === g.turnId && !g.over}
              compact={w < 640}
              secondsLeft={p.id === g.turnId && !locked ? secondsLeft : null}
              hand={deal ? undefined : p.hand}
            />
          ))}

          <div className="round-info" style={{ left: geo.pile.x, top: geo.pile.y - cw * 1.4 * 0.5 - 56 }}>
            <AnimatePresence mode="wait">
              {g.claimedRank ? (
                <motion.div key={g.claimedRank} className="claim-chip" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.5, opacity: 0 }}>
                  Round: <b>{rankPlural(g.claimedRank, 2)}</b>
                </motion.div>
              ) : (
                <motion.div key="new" className="claim-chip new" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  New round: {g.turnId === view.youId ? 'you pick' : `${nameOf(g.turnId)} picks`} the rank
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <Pile count={displayPile} pos={geo.pile} cw={cw} />

          <div className="pile-caption" style={{ left: geo.pile.x, top: geo.pile.y + cw * 0.7 + 14 }}>
            {g.pileCount > 0 && <span>{g.pileCount} in pile</span>}
            {last && g.claimedRank && (
              <span className="last-throw">
                {last.playerId === view.youId ? 'You' : nameOf(last.playerId)} claimed {last.count} × {RANK_NAMES[g.claimedRank]}
              </span>
            )}
            {g.outRanks.length > 0 && <span className="out-ranks">Out of play: {g.outRanks.join(', ')}</span>}
          </div>

          <div className="bottom" style={{ height: handH }}>
            <ClaimBar
              myTurn={myTurn}
              finished={!!me?.finished}
              spectating={view.spectating}
              secondsLeft={g.over || locked ? null : secondsLeft}
              turnName={nameOf(g.turnId)}
              claimedRank={g.claimedRank}
              ranks={g.ranks}
              outRanks={g.outRanks}
              chosenRank={chosenRank}
              onChooseRank={setChosenRank}
              selectedCount={selected.length}
              canPass={!!last}
              passesLeft={me?.passesLeft ?? null}
              bluffTarget={canBluff ? { name: nameOf(last!.playerId), count: last!.count } : null}
              locked={locked}
              onThrow={doThrow}
              onPass={() => socket.emit('game:pass', ack)}
              onBluff={() => socket.emit('game:bluff', ack)}
            />
            {!deal && (
              <Hand
                cards={g.hand}
                selected={selected}
                maxSelect={maxThrow}
                onToggle={toggle}
                onSelectRank={selectRank}
                width={w}
                cw={cw}
                introId={introId}
                disabled={!!me?.finished || g.over}
                registerEl={registerEl}
              />
            )}
          </div>

          {flights.map((f) => <FlyingCard key={f.id} f={f} cw={cw} onDone={onFlightDone} />)}

          {deal && (
            <DealOverlay
              deal={deal}
              geo={geo}
              cw={cw}
              youId={view.youId}
              onDone={() => {
                onDealDone();
                setSelected([]);
                setIntroId((n) => n + 1);
              }}
            />
          )}
          {reveal && (
            <RevealOverlay e={reveal} geo={geo} cw={cw} players={view.players} youId={view.youId} onDone={() => setReveal(null)} />
          )}
          {confetti > 0 && <Confetti key={confetti} w={w} h={h} />}

          <AnimatePresence>
            {reactions.map((r) => {
              const seat = geo.seats[r.playerId];
              // Your own reactions rise from above your hand; anyone without a seat (watching) shows at the top.
              const pos = r.playerId === view.youId ? { x: w / 2, y: h - handH - 10 } : seat ?? { x: w / 2, y: 60 };
              return (
                <motion.div
                  key={r.id}
                  className="reaction"
                  style={{ left: pos.x, top: pos.y }}
                  initial={{ opacity: 0, scale: 0.4, y: 0 }}
                  animate={{ opacity: [0, 1, 1, 0], scale: [0.4, 1.4, 1.2, 1], y: -70 }}
                  transition={{ duration: 2.2, times: [0, 0.15, 0.7, 1] }}
                >
                  {r.emoji}
                  {!seat && r.playerId !== view.youId && <small>{r.name}</small>}
                </motion.div>
              );
            })}
          </AnimatePresence>
          {g.over && g.standings && !reveal && (
            <GameOver
              standings={g.standings}
              youId={view.youId}
              isHost={view.hostId === view.youId}
              rematch={view.rematch}
              scores={view.scores}
              settings={view.settings}
              onReady={(ready) => socket.emit('game:rematch', { ready }, ack)}
              onStartNow={() => socket.emit('game:rematchNow', ack)}
              onLobby={() => socket.emit('game:restart', ack)}
              onSettings={(p) => socket.emit('room:settings', p, ack)}
              onLeave={onLeave}
            />
          )}
        </>
      )}
    </div>
  );
}
