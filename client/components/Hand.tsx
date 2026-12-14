import { AnimatePresence, motion } from 'framer-motion';
import type { Card } from '../../shared/types';
import { PlayingCard } from './Card';

interface Props {
  cards: Card[];
  selected: string[];
  /** Most cards that can be thrown at once (4 per deck). */
  maxSelect: number;
  onToggle: (id: string) => void;
  onSelectRank: (id: string) => void;
  width: number;
  cw: number;
  /** Changes after each deal, so the cards remount and flip in one by one. */
  introId: number;
  disabled: boolean;
  registerEl: (id: string, el: HTMLDivElement | null) => void;
}

/** Your fanned hand. Click to select any number of cards; double-click selects every card of that rank. */
export function Hand({ cards, selected, maxSelect, onToggle, onSelectRank, width, cw, introId, disabled, registerEl }: Props) {
  const n = cards.length;
  const mid = (n - 1) / 2;
  // Narrow screens get a flatter fan, so the outer cards don't swing as far sideways.
  const fan = Math.min(3, (width < 640 ? 24 : 36) / Math.max(n, 1));
  // Each card rotates about a point below it (transformOrigin 50% 120%), which pushes the
  // outer cards' top corners outward. Reserve that much space on each side, plus room for the
  // 1.08 selected scale, so they stay on screen.
  const tilt = (mid * fan * Math.PI) / 180;
  const swing = Math.max(0, (cw / 2) * (Math.cos(tilt) - 1) + cw * 1.4 * 1.2 * Math.sin(tilt));
  const pad = 10 + swing + cw * 0.04;
  const usable = Math.max(cw, width - pad * 2);
  const step = n > 1 ? Math.min(cw * 0.62, (usable - cw) / (n - 1)) : 0;
  const total = cw + step * (n - 1);
  const start = (width - total) / 2;
  const sel = new Set(selected);
  const full = selected.length >= maxSelect;

  return (
    <div className="hand" style={{ height: cw * 1.4 + 40 }}>
      <AnimatePresence>
        {selected.length > 0 && (
          <motion.div
            className="sel-count"
            initial={{ opacity: 0, y: 10, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.8 }}
          >
            {selected.length} / {maxSelect} selected
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {cards.map((card, i) => {
          const isSel = sel.has(card.id);
          const off = i - mid;
          const arc = (off / Math.max(mid, 1)) ** 2 * 14; // outer cards sit a little lower
          return (
            <motion.div
              key={`${introId}-${card.id}`}
              ref={(el) => registerEl(card.id, el)}
              className={`hand-card ${isSel ? 'selected' : ''} ${disabled ? 'disabled' : ''} ${full && !isSel ? 'maxed' : ''}`}
              style={{ zIndex: i, transformOrigin: '50% 120%' }}
              initial={{ x: start + i * step, y: 60, opacity: 0, rotate: off * fan }}
              animate={{
                x: start + i * step,
                y: (isSel ? -30 : 0) + arc,
                rotate: off * fan,
                scale: isSel ? 1.08 : 1,
                opacity: 1,
              }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              whileHover={disabled ? undefined : { y: (isSel ? -36 : -14) + arc }}
              transition={{ type: 'spring', stiffness: 420, damping: 28, opacity: { duration: 0.2, delay: introId ? i * 0.03 : 0 } }}
              onClick={() => !disabled && onToggle(card.id)}
              onDoubleClick={() => !disabled && onSelectRank(card.id)}
            >
              <PlayingCard card={card} w={cw} faceUp initialFaceUp={!introId} flipDelay={introId ? 0.15 + i * 0.035 : 0} />
              {isSel && <motion.div className="sel-glow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} />}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
