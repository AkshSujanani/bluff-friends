import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MIN_PLAYERS, TURN_LIMITS, PASS_LIMITS, DECK_SIZES, decksFor, deckSizeLabel,
  type Ack, type DeckSize, type PassLimit, type RoomSettings, type RoomView, type TurnLimit,
} from '../../shared/types';
import { colorFor } from '../layout';
import { socket } from '../socket';
import { Scores } from './Scores';
import { PrankPanel } from './Prank';

export function Lobby({ view, onStart, onLeave, onToast }: {
  view: RoomView; onStart: () => void; onLeave: () => void; onToast: (msg: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const isHost = view.hostId === view.youId;
  const present = view.players.filter((p) => p.connected).length;
  const need = Math.max(0, MIN_PLAYERS - present);
  const link = `${location.origin}/?room=${view.code}`;
  const ack = (r: Ack) => { if (!r.ok) onToast(r.error); };
  const kick = (id: string, name: string) => {
    if (confirm(`Remove ${name} from the room?`)) socket.emit('room:kick', { playerId: id }, ack);
  };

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
                {isHost && p.id !== view.youId && (
                  <button className="kick" title={`Remove ${p.name}`} onClick={() => kick(p.id, p.name)}>✕</button>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>

        <Settings settings={view.settings} present={present} editable={isHost} onChange={(p) => socket.emit('room:settings', p, ack)} />

        {view.prank && <PrankPanel view={view} onPick={(playerId) => socket.emit('prank:target', { playerId }, ack)} />}

        {need > 0 && <p className="muted">Waiting for {need} more player{need > 1 ? 's' : ''} (minimum {MIN_PLAYERS}).</p>}
        <div className="row">
          {isHost ? (
            <button className="btn btn-big" disabled={need > 0} onClick={onStart}>Shuffle &amp; deal</button>
          ) : (
            <span className="muted">The host will start the game.</span>
          )}
          <button className="btn btn-pass" onClick={onLeave}>Leave</button>
        </div>

        <Scores scores={view.scores} youId={view.youId} />
      </div>
    </div>
  );
}

const turnLabel = (t: number) => (t === 0 ? 'No limit' : `${t} seconds`);

/** Room settings: the host can change them; everyone else sees them read-only. */
export function Settings({ settings, present, editable, onChange }: {
  settings: RoomSettings; present: number; editable: boolean; onChange: (p: Partial<RoomSettings>) => void;
}) {
  const autoDecks = decksFor(Math.max(present, 1));
  const deckLabel = settings.decks === 'auto' ? `Auto (${autoDecks} for ${present} players)` : settings.decks === 1 ? '1 deck' : '2 decks';
  return (
    <div className="settings">
      <h3>Settings</h3>
      <label>
        <span>Time per turn</span>
        {editable ? (
          <select value={settings.turnSeconds} onChange={(e) => onChange({ turnSeconds: Number(e.target.value) as TurnLimit })}>
            {TURN_LIMITS.map((t) => <option key={t} value={t}>{turnLabel(t)}</option>)}
          </select>
        ) : <b>{turnLabel(settings.turnSeconds)}</b>}
      </label>
      <label>
        <span>Decks</span>
        {editable ? (
          <select
            value={String(settings.decks)}
            onChange={(e) => onChange({ decks: e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | 2) })}
          >
            <option value="auto">Auto ({autoDecks} for {present} players)</option>
            <option value="1">1 deck</option>
            <option value="2">2 decks</option>
          </select>
        ) : <b>{deckLabel}</b>}
      </label>
      <label>
        <span>Deck size</span>
        {editable ? (
          <select value={settings.deckSize} onChange={(e) => onChange({ deckSize: Number(e.target.value) as DeckSize })}>
            {DECK_SIZES.map((d) => <option key={d} value={d}>{deckSizeLabel(d)}</option>)}
          </select>
        ) : <b>{deckSizeLabel(settings.deckSize)}</b>}
      </label>
      <label>
        <span>Passes per player</span>
        {editable ? (
          <select value={settings.passLimit} onChange={(e) => onChange({ passLimit: Number(e.target.value) as PassLimit })}>
            {PASS_LIMITS.map((n) => <option key={n} value={n}>{passLabel(n)}</option>)}
          </select>
        ) : <b>{passLabel(settings.passLimit)}</b>}
      </label>
      <label>
        <span>Last cards can be challenged</span>
        {editable ? (
          <input type="checkbox" checked={settings.challengeLastCards} onChange={(e) => onChange({ challengeLastCards: e.target.checked })} />
        ) : <b>{settings.challengeLastCards ? 'Yes' : 'No'}</b>}
      </label>
      <p className="muted settings-note">
        {settings.challengeLastCards
          ? 'A player who throws their last cards finishes only if nobody catches them bluffing.'
          : 'A player who throws their last cards finishes straight away.'}
        {settings.passLimit > 0 && ` Each player can pass ${settings.passLimit} time${settings.passLimit === 1 ? '' : 's'} per game; after that you must throw or call bluff.`}
        {settings.turnSeconds > 0 && ' When time runs out, the game passes for you (or throws your lowest card if you start the round or have no passes left).'}
      </p>
    </div>
  );
}

const passLabel = (n: number) => (n === 0 ? 'Unlimited' : `${n} per game`);
