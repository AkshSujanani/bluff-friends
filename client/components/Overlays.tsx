import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MIN_PLAYERS, rankPlural,
  type Card, type DealtEvent, type PublicPlayer, type RematchView, type RevealEvent, type RoomSettings, type ScoreRow, type Standing,
} from '../../shared/types';
import { PlayingCard } from './Card';
import { Settings } from './Lobby';
import { Scores } from './Scores';
import { jitter, type Pt, type TableGeo } from '../layout';
import { useSecondsLeft } from '../hooks';

/** Calls fn once after ms, even if the parent re-renders with a new fn. */
function useTimeout(fn: () => void, ms: number) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const t = setTimeout(() => ref.current(), ms);
    return () => clearTimeout(t);
  }, [ms]);
}

// ---------------------------------------------------------------- flying cards

export interface Flight {
  id: string;
  card?: Card;
  from: Pt & { rot: number };
  to: Pt & { rot: number };
  delay: number;
  duration: number;
  /** Starts face up (your own cards) and flips face down mid-air. */
  flipToBack?: boolean;
  fadeOut?: boolean;
  scaleTo?: number;
  countsForPile?: boolean;
}

export function FlyingCard({ f, cw, onDone }: { f: Flight; cw: number; onDone: (f: Flight) => void }) {
  const ch = cw * 1.4;
  const lift = Math.min(90, Math.hypot(f.to.x - f.from.x, f.to.y - f.from.y) * 0.25);
  const midX = (f.from.x + f.to.x) / 2;
  const midY = Math.min(f.from.y, f.to.y) - lift;
  return (
    <motion.div
      className="flying"
      initial={{ x: f.from.x - cw / 2, y: f.from.y - ch / 2, rotate: f.from.rot, scale: 1, opacity: 1 }}
      animate={{
        x: [f.from.x - cw / 2, midX - cw / 2, f.to.x - cw / 2],
        y: [f.from.y - ch / 2, midY - ch / 2, f.to.y - ch / 2],
        rotate: [f.from.rot, (f.from.rot + f.to.rot) / 2 + 180, f.to.rot + 360],
        scale: [1, 1.08, f.scaleTo ?? 1],
        opacity: f.fadeOut ? [1, 1, 0] : 1,
      }}
      transition={{ duration: f.duration, delay: f.delay, ease: [0.3, 0, 0.25, 1] }}
      onAnimationComplete={() => onDone(f)}
    >
      <PlayingCard
        card={f.card}
        w={cw}
        initialFaceUp={!!f.card && !!f.flipToBack}
        faceUp={false}
        flipDelay={f.delay + f.duration * 0.15}
      />
    </motion.div>
  );
}

// ---------------------------------------------------------------- pile

export function Pile({ count, pos, cw }: { count: number; pos: Pt; cw: number }) {
  const shown = Math.min(count, 30);
  const ch = cw * 1.4;
  return (
    <div className="pile" style={{ left: pos.x, top: pos.y }}>
      {shown === 0 && <div className="pile-empty" style={{ width: cw, height: ch }} />}
      {Array.from({ length: shown }, (_, i) => (
        <motion.div
          key={i}
          className="pile-card"
          initial={false}
          style={{
            x: -cw / 2 + jitter(i) * 10,
            y: -ch / 2 + jitter(i + 99) * 8 - i * 0.6,
            rotate: jitter(i + 7) * 24,
          }}
        >
          <PlayingCard w={cw} faceUp={false} />
        </motion.div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- shuffle + deal

export const SHUFFLE_S = 1.7;
export const DEAL_S = 2.4;

export function DealOverlay({ deal, geo, cw, youId, onDone }: { deal: DealtEvent; geo: TableGeo; cw: number; youId: string; onDone: () => void }) {
  const [phase, setPhase] = useState<'shuffle' | 'deal'>('shuffle');
  const n = Math.min(deal.total, 64);
  const stagger = DEAL_S / n;
  useTimeout(() => setPhase('deal'), SHUFFLE_S * 1000);
  useTimeout(onDone, (SHUFFLE_S + DEAL_S + 0.45) * 1000);
  const { pile } = geo;
  const ch = cw * 1.4;
  const STACK = 16;

  return (
    <div className="overlay-layer">
      <motion.div className="deal-label" style={{ left: pile.x, top: pile.y - ch * 1.1 }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        {phase === 'shuffle' ? `Shuffling${deal.deckCount === 2 ? ' 2 decks' : ''}…` : 'Dealing…'}
      </motion.div>

      {phase === 'shuffle' &&
        Array.from({ length: STACK }, (_, i) => {
          const side = i % 2 === 0 ? -1 : 1;
          const baseY = pile.y - ch / 2 - i * 0.7;
          return (
            <motion.div
              key={i}
              className="flying"
              style={{ zIndex: i }}
              initial={{ x: pile.x - cw / 2, y: baseY, rotate: 0 }}
              animate={{
                // Riffle: split into two halves, then interleave back with a bridge arc.
                x: [pile.x - cw / 2, pile.x - cw / 2 + side * cw * 0.8, pile.x - cw / 2 + side * cw * 0.8, pile.x - cw / 2],
                y: [baseY, baseY - 4, baseY - 22 - i, baseY],
                rotate: [0, side * -12, side * 8, 0],
              }}
              transition={{ duration: 0.8, times: [0, 0.3, 0.65, 1], delay: (STACK - i) * 0.008, repeat: 1, ease: 'easeInOut' }}
            >
              <PlayingCard w={cw} faceUp={false} />
            </motion.div>
          );
        })}

      {phase === 'deal' && (
        <>
          <motion.div
            className="flying"
            initial={{ x: pile.x - cw / 2, y: pile.y - ch / 2, opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ delay: DEAL_S, duration: 0.3 }}
          >
            <PlayingCard w={cw} faceUp={false} className="deck-stack" />
          </motion.div>
          {Array.from({ length: n }, (_, k) => {
            const pid = deal.order[k % deal.order.length]!;
            const seat = geo.seats[pid] ?? pile;
            const mine = pid === youId;
            const target = mine ? { x: seat.x + jitter(k) * cw * 1.5, y: seat.y } : seat;
            return (
              <FlyingCard
                key={k}
                cw={cw}
                onDone={() => {}}
                f={{
                  id: `d${k}`,
                  from: { x: pile.x, y: pile.y, rot: 0 },
                  to: { x: target.x, y: target.y, rot: jitter(k + 3) * 25 - 360 },
                  delay: k * stagger,
                  duration: 0.42,
                  fadeOut: true,
                  scaleTo: mine ? 1 : 0.45,
                }}
              />
            );
          })}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- bluff reveal

export function RevealOverlay({ e, geo, cw, players, youId, onDone }: {
  e: RevealEvent; geo: TableGeo; cw: number; players: PublicPlayer[]; youId: string; onDone: () => void;
}) {
  const name = (id: string) => (id === youId ? 'You' : players.find((p) => p.id === id)?.name ?? '?');
  const n = e.cards.length;
  const per = Math.min(0.25, 1.0 / n);
  const FLIP_START = 0.55;
  const verdictAt = FLIP_START + n * per + 0.4;
  const sweepAt = Math.max(verdictAt + 0.9, 2.4);
  const [stage, setStage] = useState<'show' | 'verdict' | 'sweep'>('show');
  useTimeout(() => setStage('verdict'), verdictAt * 1000);
  useTimeout(() => setStage('sweep'), sweepAt * 1000);
  useTimeout(onDone, (sweepAt + 0.65) * 1000);

  const big = Math.round(cw * 1.15);
  const bigH = big * 1.4;
  const gap = Math.min(big * 1.12, (geo.w * 0.9) / n);
  const rowY = geo.pile.y;
  const loser = geo.seats[e.loserId] ?? geo.pile;
  const restCount = Math.min(Math.max(e.pickedCount - n, 0), 12);
  const sweeping = stage === 'sweep';

  return (
    <div className="overlay-layer">
      <motion.div className="reveal-dim" initial={{ opacity: 0 }} animate={{ opacity: sweeping ? 0 : 1 }} transition={{ duration: 0.4 }} />
      <motion.div
        className="reveal-title"
        style={{ left: geo.w / 2, top: Math.max(16, rowY - bigH * 1.25) }}
        initial={{ opacity: 0, y: -20, scale: 0.9 }}
        animate={{ opacity: sweeping ? 0 : 1, y: 0, scale: 1 }}
      >
        <div><b>{name(e.callerId)}</b> called bluff on <b>{name(e.throwerId)}</b>!</div>
        <div className="reveal-claim">Claimed: {n} × {rankPlural(e.claimedRank, n)}</div>
      </motion.div>

      {/* The rest of the pile, swept to the loser together with the revealed cards. */}
      {Array.from({ length: restCount }, (_, i) => (
        <motion.div
          key={`r${i}`}
          className="flying"
          initial={{ x: geo.pile.x - cw / 2 + jitter(i) * 10, y: geo.pile.y - cw * 0.7, rotate: jitter(i + 7) * 24 }}
          animate={sweeping ? { x: loser.x - cw / 2, y: loser.y - cw * 0.7, scale: 0.5, opacity: 0, rotate: 0 } : {}}
          transition={{ duration: 0.55, delay: i * 0.02, ease: 'easeIn' }}
        >
          <PlayingCard w={cw} faceUp={false} />
        </motion.div>
      ))}

      {e.cards.map((card, i) => {
        const x = geo.pile.x + (i - (n - 1) / 2) * gap - big / 2;
        const flipAt = FLIP_START + i * per;
        const ok = e.results[i];
        return (
          <motion.div
            key={card.id}
            className="flying reveal-card"
            style={{ zIndex: 60 + i }}
            initial={{ x: geo.pile.x - big / 2, y: geo.pile.y - bigH / 2, rotate: jitter(i) * 20 }}
            animate={
              sweeping
                ? { x: loser.x - big / 2, y: loser.y - bigH / 2, scale: 0.4, opacity: 0, rotate: 0 }
                : { x, y: rowY - bigH / 2 - 10, rotate: 0, scale: 1 }
            }
            transition={sweeping ? { duration: 0.55, delay: i * 0.03, ease: 'easeIn' } : { type: 'spring', stiffness: 260, damping: 22, delay: i * 0.04 }}
          >
            <PlayingCard card={card} w={big} initialFaceUp={false} faceUp flipDelay={flipAt} className={ok ? 'match' : 'miss'} />
            <motion.div
              className={`verdict-badge ${ok ? 'ok' : 'bad'}`}
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: flipAt + 0.35, type: 'spring', stiffness: 500, damping: 15 }}
            >
              {ok ? '✓' : '✗'}
            </motion.div>
          </motion.div>
        );
      })}

      <AnimatePresence>
        {stage === 'verdict' && (
          <motion.div
            className={`verdict ${e.liar ? 'liar' : 'truth'}`}
            style={{ left: geo.w / 2, top: rowY + bigH * 0.6 }}
            initial={{ scale: 2.4, opacity: 0, rotate: -8 }}
            animate={{ scale: 1, opacity: 1, rotate: -3 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ type: 'spring', stiffness: 300, damping: 14 }}
          >
            {e.liar ? 'BLUFF!' : 'TRUTH!'}
            <small>{name(e.loserId)} {e.loserId === youId ? 'pick' : 'picks'} up {e.pickedCount} cards</small>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------- confetti

const CONFETTI_COLORS = ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#f78c6b', '#ffffff'];

export function Confetti({ w, h }: { w: number; h: number }) {
  const [pieces] = useState(() =>
    Array.from({ length: 110 }, (_, i) => ({
      i,
      x: Math.random() * w,
      drift: (Math.random() - 0.5) * 160,
      delay: Math.random() * 0.8,
      dur: 2.2 + Math.random() * 1.6,
      rot: Math.random() * 720 - 360,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      size: 6 + Math.random() * 7,
    })),
  );
  return (
    <div className="overlay-layer confetti">
      {pieces.map((p) => (
        <motion.span
          key={p.i}
          style={{ background: p.color, width: p.size, height: p.size * 0.45 }}
          initial={{ x: p.x, y: -20, rotate: 0, opacity: 1 }}
          animate={{ x: p.x + p.drift, y: h + 30, rotate: p.rot, opacity: [1, 1, 0] }}
          transition={{ duration: p.dur, delay: p.delay, ease: 'easeIn' }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- game over

const MEDALS = ['🥇', '🥈', '🥉'];

export function GameOver({ standings, youId, isHost, rematch, scores, settings, onReady, onStartNow, onLobby, onSettings, onLeave }: {
  standings: Standing[]; youId: string; isHost: boolean; rematch: RematchView | null; scores: ScoreRow[]; settings: RoomSettings;
  onReady: (ready: boolean) => void; onStartNow: () => void; onLobby: () => void;
  onSettings: (p: Partial<RoomSettings>) => void; onLeave: () => void;
}) {
  const secs = useSecondsLeft(rematch?.msLeft);
  const players = rematch?.players ?? [];
  const inCount = players.filter((p) => p.ready).length;
  const imIn = players.some((p) => p.id === youId && p.ready);
  const enough = inCount >= MIN_PLAYERS;
  return (
    <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <motion.div className="modal" initial={{ scale: 0.8, y: 40 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }}>
        <h2>Game over</h2>
        <p className="muted">Only two players had cards left.</p>
        <ol className="standings">
          {standings.map((s, i) => (
            <motion.li
              key={s.playerId}
              className={s.playerId === youId ? 'me' : ''}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 + i * 0.12 }}
            >
              <span className="place">{MEDALS[s.place - 1] ?? `#${s.place}`}</span>
              <span className="who">{s.name}{s.playerId === youId && ' (you)'}</span>
              <span className="left">{s.cardsLeft > 0 ? `${s.cardsLeft} cards left` : 'finished'}</span>
            </motion.li>
          ))}
        </ol>

        {rematch && (
          <div className="rematch">
            <div className="rematch-head">
              <b>Next game</b>
              <span className={`rematch-clock ${secs !== null && secs <= 10 ? 'low' : ''}`}>
                {secs !== null && `0:${String(secs).padStart(2, '0')}`}
              </span>
            </div>
            <div className="rematch-players">
              {players.map((p) => (
                <span key={p.id} className={`rematch-chip ${p.ready ? 'in' : ''}`}>{p.ready ? '✓ ' : ''}{p.name}</span>
              ))}
            </div>
            <p className="muted rematch-note">
              {enough
                ? `Deals when everyone is in, or when the timer ends with ${inCount} players.`
                : `Needs ${MIN_PLAYERS - inCount} more to tap Play again, or everyone goes back to the lobby.`}
            </p>
            <div className="row">
              <motion.button className={`btn ${imIn ? 'btn-pass' : 'btn-big'}`} whileTap={{ scale: 0.95 }} onClick={() => onReady(!imIn)}>
                {imIn ? "I'm out" : 'Play again'}
              </motion.button>
              {isHost && <button className="btn" disabled={!enough} onClick={onStartNow}>Deal now ({inCount})</button>}
            </div>
          </div>
        )}

        {isHost && (
          <details className="next-settings">
            <summary>Settings for the next game</summary>
            <Settings settings={settings} present={inCount || players.length} editable onChange={onSettings} />
          </details>
        )}
        <Scores scores={scores} youId={youId} />

        <div className="row">
          {isHost && <button className="btn btn-pass" onClick={onLobby}>Back to lobby</button>}
          <button className="btn btn-pass" onClick={onLeave}>Leave room</button>
        </div>
      </motion.div>
    </motion.div>
  );
}
