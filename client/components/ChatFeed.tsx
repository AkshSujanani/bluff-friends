import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { ChatMessage } from '../../shared/types';
import { colorFor } from '../layout';

export interface RoundLog {
  /** e.g. "Aksh started: 2 × Kings" */
  start: string;
  /** e.g. "Bea put 3 × Kings"; null until someone follows the opener */
  last: string | null;
}

export function ChatFeed({ messages, youId, onSend, round }: {
  messages: ChatMessage[]; youId: string; onSend: (t: string) => Promise<boolean>; round?: RoundLog | null;
}) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  return (
    <div className="chat">
      <div className="chat-title">Table talk</div>
      <AnimatePresence initial={false}>
        {round && (
          <motion.div className="round-log" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
            <div className="round-log-line"><span className="round-log-label">Round start</span>{round.start}</div>
            <AnimatePresence mode="wait" initial={false}>
              {round.last && (
                <motion.div key={round.last} className="round-log-line last" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}>
                  <span className="round-log-label">Last throw</span>{round.last}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="chat-list" ref={listRef}>
        {messages.map((m) => (
          <motion.div
            key={m.id}
            className={`msg msg-${m.kind} ${m.playerId === youId ? 'mine' : ''}`}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
          >
            {m.kind === 'user' ? (
              <><b style={{ color: colorFor(m.playerId ?? '') }}>{m.name}</b> {m.text}</>
            ) : m.kind === 'claim' ? (
              <>🂠 {m.text}</>
            ) : (
              m.text
            )}
          </motion.div>
        ))}
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          setText('');
          // Put the message back if it wasn't sent (e.g. the rate limit), so it isn't lost.
          if (t) void onSend(t).then((ok) => { if (!ok) setText((cur) => cur || t); });
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Say something…" maxLength={300} />
        <button className="btn btn-small" type="submit">Send</button>
      </form>
    </div>
  );
}
