import { motion } from 'framer-motion';
import { RANKS, SUIT_SYMBOLS, type Card, type PublicPlayer } from '../../shared/types';
import { colorFor, type Pt } from '../layout';

const MEDALS = ['🥇', '🥈', '🥉'];

/** The prank target's cards, grouped by rank; hover a rank for its suits. */
function ShownHand({ cards }: { cards: Card[] }) {
  return (
    <div className="seat-hand">
      {RANKS.map((rank) => ({ rank, held: cards.filter((c) => c.rank === rank) }))
        .filter(({ held }) => held.length > 0)
        .map(({ rank, held }) => (
          <span key={rank} title={held.map((c) => `${c.rank}${SUIT_SYMBOLS[c.suit]}`).join(' ')}>
            {rank}{held.length > 1 && <small>×{held.length}</small>}
          </span>
        ))}
    </div>
  );
}

export function Seat({ player, pos, active, compact, secondsLeft, hand }: {
  player: PublicPlayer; pos: Pt; active: boolean; compact: boolean; secondsLeft: number | null;
  /** Set only on the prank target, and only if you are in on it. */
  hand?: Card[];
}) {
  const backs = Math.min(player.cardCount, 6);
  return (
    <div
      className={`seat ${active ? 'active' : ''} ${player.connected ? '' : 'offline'} ${player.finished ? 'done' : ''} ${compact ? 'compact' : ''}`}
      style={{ left: pos.x, top: pos.y }}
    >
      {active && (
        <motion.div className="seat-ring" animate={{ scale: [1, 1.15, 1], opacity: [0.8, 0.3, 0.8] }} transition={{ repeat: Infinity, duration: 1.4 }} />
      )}
      <div className="avatar" style={{ background: colorFor(player.id) }}>{player.name.slice(0, 1).toUpperCase()}</div>
      <div className="seat-name">{player.isHost && '👑 '}{player.name}</div>
      {player.finished ? (
        <div className="seat-place">{MEDALS[(player.place ?? 1) - 1] ?? '🏁'} {player.place}{['st', 'nd', 'rd'][(player.place ?? 4) - 1] ?? 'th'}</div>
      ) : (
        <div className="seat-cards">
          <div className="mini-fan">
            {Array.from({ length: backs }, (_, i) => (
              <span key={i} className="mini-back" style={{ transform: `rotate(${(i - (backs - 1) / 2) * 9}deg)` }} />
            ))}
          </div>
          <motion.span key={player.cardCount} className="count" initial={{ scale: 1.5 }} animate={{ scale: 1 }}>
            {player.cardCount}
          </motion.span>
        </div>
      )}
      {hand && hand.length > 0 && <ShownHand cards={hand} />}
      {!player.finished && player.passesLeft !== null && (
        <div className={`seat-passes ${player.passesLeft === 0 ? 'none' : ''}`}>
          {player.passesLeft} pass{player.passesLeft === 1 ? '' : 'es'}
        </div>
      )}
      {!player.connected && <div className="seat-offline">offline</div>}
      {active && secondsLeft !== null && <div className={`seat-timer ${secondsLeft <= 10 ? 'low' : ''}`}>⏱ {secondsLeft}s</div>}
    </div>
  );
}
