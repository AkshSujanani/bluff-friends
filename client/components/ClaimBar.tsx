import { motion, AnimatePresence } from 'framer-motion';
import { RANKS, RANK_NAMES, rankPlural, type Rank } from '../../shared/types';

interface Props {
  myTurn: boolean;
  finished: boolean;
  spectating: boolean;
  /** Seconds left in the current turn, or null with no turn limit. */
  secondsLeft: number | null;
  turnName: string;
  claimedRank: Rank | null;
  chosenRank: Rank | null;
  onChooseRank: (r: Rank) => void;
  selectedCount: number;
  canPass: boolean;
  bluffTarget: { name: string; count: number } | null;
  locked: boolean;
  onThrow: () => void;
  onPass: () => void;
  onBluff: () => void;
}

export function ClaimBar(p: Props) {
  const rank = p.claimedRank ?? p.chosenRank;
  const canThrow = p.myTurn && !p.locked && p.selectedCount > 0 && rank !== null;
  const clock = p.secondsLeft !== null && (
    <span className={`turn-clock ${p.secondsLeft <= 10 ? 'low' : ''}`}>⏱ {p.secondsLeft}s</span>
  );

  return (
    <div className="claim-bar">
      <div className="claim-row">
        {p.spectating ? (
          <span className="status">You're watching this game. You can join the next one. {clock}</span>
        ) : p.finished ? (
          <span className="status">You're out of cards. Watching the rest of the game.</span>
        ) : p.myTurn ? (
          <>
            <motion.span className="status your-turn" animate={{ opacity: [0.7, 1, 0.7] }} transition={{ repeat: Infinity, duration: 1.6 }}>
              Your turn{p.claimedRank ? `: throw ${RANK_NAMES[p.claimedRank]}s or pass` : ': you start this round, so pick a rank'}
            </motion.span>
            {clock}
          </>
        ) : (
          <span className="status">Waiting for {p.turnName}… {clock}</span>
        )}

        <AnimatePresence>
          {p.bluffTarget && (
            <motion.button
              key="bluff"
              className="btn btn-bluff"
              disabled={p.locked}
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              onClick={p.onBluff}
            >
              BLUFF! <small>({p.bluffTarget.name}'s {p.bluffTarget.count})</small>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {p.myTurn && !p.finished && (
        <div className="claim-row">
          {p.claimedRank === null ? (
            <div className="rank-picker">
              {RANKS.map((r) => (
                <motion.button
                  key={r}
                  className={`rank-chip ${p.chosenRank === r ? 'on' : ''}`}
                  whileTap={{ scale: 0.9 }}
                  onClick={() => p.onChooseRank(r)}
                >
                  {r}
                </motion.button>
              ))}
            </div>
          ) : (
            <span className="locked-rank">Claim locked: <b>{RANK_NAMES[p.claimedRank]}</b></span>
          )}
          <motion.button className="btn btn-throw" disabled={!canThrow} whileTap={{ scale: 0.95 }} onClick={p.onThrow}>
            {p.selectedCount === 0
              ? 'Select cards'
              : rank
                ? `Throw ${p.selectedCount} × ${rankPlural(rank, p.selectedCount)}`
                : 'Pick a rank'}
          </motion.button>
          {p.canPass && (
            <button className="btn btn-pass" disabled={p.locked} onClick={p.onPass}>Pass</button>
          )}
        </div>
      )}
    </div>
  );
}
