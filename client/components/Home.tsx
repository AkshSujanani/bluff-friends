import { useState } from 'react';
import { motion } from 'framer-motion';
import type { Card } from '../../shared/types';
import { PlayingCard } from './Card';
import { savedName } from '../socket';

const HERO: Card[] = [
  { id: 'h1', rank: 'A', suit: 'S' },
  { id: 'h2', rank: 'K', suit: 'H' },
  { id: 'h3', rank: 'Q', suit: 'D' },
  { id: 'h4', rank: 'J', suit: 'C' },
  { id: 'h5', rank: '10', suit: 'H' },
];

export function Home({ initialCode, busy, onCreate, onJoin }: {
  initialCode: string; busy: boolean; onCreate: (name: string) => void; onJoin: (code: string, name: string) => void;
}) {
  const [name, setName] = useState(savedName());
  const [code, setCode] = useState(initialCode);
  const n = name.trim();

  return (
    <div className="home">
      <div className="hero-fan">
        {HERO.map((c, i) => (
          <motion.div
            key={c.id}
            className="hero-card"
            initial={{ y: 120, rotate: 0, opacity: 0 }}
            animate={{ y: Math.abs(i - 2) * 10, rotate: (i - 2) * 12, x: (i - 2) * 46, opacity: 1 }}
            transition={{ delay: 0.1 + i * 0.08, type: 'spring', stiffness: 180, damping: 16 }}
            whileHover={{ y: -20 }}
          >
            <PlayingCard card={c} w={86} initialFaceUp={false} faceUp flipDelay={0.5 + i * 0.1} />
          </motion.div>
        ))}
      </div>
      <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>Bluff</motion.h1>
      <p className="tagline">Lie with a straight face. Call out your friends.</p>

      <div className="panel">
        <label>
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} placeholder="e.g. Aksh" autoFocus />
        </label>
        <button className="btn btn-big" disabled={!n || busy} onClick={() => onCreate(n)}>Create private room</button>
        <div className="or">or join a friend</div>
        <form
          className="join-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (n && code.trim()) onJoin(code.trim().toUpperCase(), n);
          }}
        >
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} placeholder="ROOM CODE" className="code-input" />
          <button className="btn" type="submit" disabled={!n || !code.trim() || busy}>Join</button>
        </form>
      </div>
      <details className="rules">
        <summary>How to play</summary>
        <ul>
          <li>Everyone gets an equal share of the deck: 1 deck for 3–6 players, 2 decks for 7 or more (the host can change this). The host can also pick a short deck: 36 (6–A), 32 (7–A) or 24 (9–A) cards.</li>
          <li>The first player in a round throws 1 to 4 cards face down and claims a rank, e.g. "3 Kings". With 2 decks (7+ players) you can throw up to 8.</li>
          <li>Everyone after must claim that same rank (truthfully or not) or pass.</li>
          <li>On your turn you can call <b>Bluff</b> on the last throw. Only the last player's cards are turned over. If even one isn't the claimed rank, the thrower takes the whole pile. Otherwise the caller does.</li>
          <li>If everyone passes, the pile is discarded and the last thrower starts a new round.</li>
          <li>The host can limit how many times each player may pass in a game. Once yours are used up, you must throw or call bluff.</li>
          <li>Full sets: once every player still in the game has held all four cards of a rank (one of each suit) in their hand at the same time, that set leaves the game: the moment the last of them gets all four, those cards are removed from their hand. Removed sets come back in the next game.</li>
          <li>Empty your hand to finish. The game ends when only two players are left.</li>
          <li>Each turn has a time limit (the host picks it, 60 seconds by default). If yours runs out, the game passes for you, or throws your lowest card if you start the round.</li>
          <li>After a game, tap <b>Play again</b> within a minute to play another round in the same room.</li>
        </ul>
      </details>
    </div>
  );
}
