import { motion } from 'framer-motion';
import type { PublicPlayer } from '../../shared/types';
import { colorFor, type Pt } from '../layout';

const MEDALS = ['🥇', '🥈', '🥉'];

export function Seat({ player, pos, active, compact, secondsLeft }: {
  player: PublicPlayer; pos: Pt; active: boolean; compact: boolean; secondsLeft: number | null;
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
