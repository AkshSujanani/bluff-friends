import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MIN_PLAYERS, decksFor, type RoomView } from '../../shared/types';
import { colorFor } from '../layout';

export function Lobby({ view, onStart, onLeave }: { view: RoomView; onStart: () => void; onLeave: () => void }) {
  const [copied, setCopied] = useState(false);
  const isHost = view.hostId === view.youId;
  const present = view.players.filter((p) => p.connected).length;
  const need = Math.max(0, MIN_PLAYERS - present);
  const link = `${location.origin}/?room=${view.code}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt('Copy this invite link', link);
    }
  };

  return (
    <div className="lobby">
      <div className="panel">
        <div className="muted">Room code</div>
        <div className="room-code">{view.code.split('').map((ch, i) => <motion.span key={i} initial={{ rotateX: 90 }} animate={{ rotateX: 0 }} transition={{ delay: i * 0.06 }}>{ch}</motion.span>)}</div>
        <button className="btn btn-small" onClick={copy}>{copied ? 'Copied!' : 'Copy invite link'}</button>

        <h3>Players ({view.players.length})</h3>
        <ul className="lobby-players">
          <AnimatePresence>
            {view.players.map((p) => (
              <motion.li key={p.id} layout initial={{ opacity: 0, x: -20 }} animate={{ opacity: p.connected ? 1 : 0.45, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                <span className="avatar small" style={{ background: colorFor(p.id) }}>{p.name[0]?.toUpperCase()}</span>
                {p.name}
                {p.id === view.youId && <span className="muted"> (you)</span>}
                {p.isHost && <span className="tag">host</span>}
                {!p.connected && <span className="tag">offline</span>}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>

        {need > 0 ? (
          <p className="muted">Waiting for {need} more player{need > 1 ? 's' : ''} (minimum {MIN_PLAYERS}).</p>
        ) : (
          <p className="muted">{present} players means {decksFor(present) === 1 ? '1 deck' : '2 decks'}.</p>
        )}
        <div className="row">
          {isHost ? (
            <button className="btn btn-big" disabled={need > 0} onClick={onStart}>Shuffle &amp; deal</button>
          ) : (
            <span className="muted">The host will start the game.</span>
          )}
          <button className="btn btn-pass" onClick={onLeave}>Leave</button>
        </div>
      </div>
    </div>
  );
}
