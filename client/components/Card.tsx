import { motion } from 'framer-motion';
import { SUIT_SYMBOLS, type Card } from '../../shared/types';

const isRed = (c: Card) => c.suit === 'H' || c.suit === 'D';

function Face({ card }: { card: Card }) {
  const sym = SUIT_SYMBOLS[card.suit];
  const court = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K';
  return (
    <div className={`pcard-faceart ${isRed(card) ? 'red' : 'black'}`}>
      <div className="corner tl"><span>{card.rank}</span><span>{sym}</span></div>
      <div className={`center ${court ? 'court' : ''}`}>
        {court ? <><span className="court-letter">{card.rank}</span><span className="court-suit">{sym}</span></> : sym}
      </div>
      <div className="corner br"><span>{card.rank}</span><span>{sym}</span></div>
    </div>
  );
}

interface Props {
  card?: Card | null;
  faceUp: boolean;
  /** Side shown on mount; defaults to faceUp (no flip). */
  initialFaceUp?: boolean;
  w: number;
  flipDelay?: number;
  className?: string;
}

/** A playing card with a real 3D flip between face and back. */
export function PlayingCard({ card, faceUp, initialFaceUp, w, flipDelay = 0, className = '' }: Props) {
  const h = Math.round(w * 1.4);
  const start = initialFaceUp ?? faceUp;
  return (
    <div className={`pcard ${className}`} style={{ width: w, height: h, fontSize: w / 5 }}>
      <motion.div
        className="pcard-inner"
        initial={{ rotateY: start ? 0 : 180 }}
        animate={{ rotateY: faceUp ? 0 : 180 }}
        transition={{ duration: 0.5, delay: flipDelay, ease: [0.4, 0, 0.2, 1] }}
      >
        <div className="pcard-side pcard-front">{card && <Face card={card} />}</div>
        <div className="pcard-side pcard-back" />
      </motion.div>
    </div>
  );
}
