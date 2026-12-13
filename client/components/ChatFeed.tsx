import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ChatMessage } from '../../shared/types';
import { colorFor } from '../layout';

export function ChatFeed({ messages, youId, onSend }: { messages: ChatMessage[]; youId: string; onSend: (t: string) => void }) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  return (
    <div className="chat">
      <div className="chat-title">Table talk</div>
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
          if (text.trim()) onSend(text.trim());
          setText('');
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Say something…" maxLength={300} />
        <button className="btn btn-small" type="submit">Send</button>
      </form>
    </div>
  );
}
