import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { socket, loadSession, saveSession, clearSession } from './socket';
import type { ChatMessage, DealtEvent, JoinResult, RoomView } from '../shared/types';
import { Home } from './components/Home';
import { Lobby } from './components/Lobby';
import { Table } from './components/Table';
import { ChatFeed } from './components/ChatFeed';

const urlCode = () => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
const setUrlCode = (code: string | null) => history.replaceState(null, '', code ? `/?room=${code}` : '/');

export default function App() {
  const [view, setView] = useState<RoomView | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [deal, setDeal] = useState<DealtEvent | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [busy, setBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const handleJoin = useCallback((name: string) => (r: JoinResult) => {
    setBusy(false);
    if (!r.ok) {
      clearSession();
      return showToast(r.error);
    }
    saveSession({ code: r.code, token: r.token, name });
    setUrlCode(r.code);
  }, [showToast]);

  useEffect(() => {
    const rejoin = () => {
      const s = loadSession();
      const code = urlCode();
      if (s && (!code || code === s.code)) socket.emit('room:join', { code: s.code, name: s.name, token: s.token }, handleJoin(s.name));
    };
    const onConnect = () => { setConnected(true); rejoin(); };
    const onDisconnect = () => setConnected(false);
    const onState = (s: RoomView) => setView(s);
    const onHistory = (m: ChatMessage[]) => setChat(m);
    const onMessage = (m: ChatMessage) => {
      setChat((c) => [...c.slice(-149), m]);
      if (!chatOpenRef.current) setUnread((n) => n + 1);
    };
    const onDealt = (e: DealtEvent) => setDeal(e);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:state', onState);
    socket.on('chat:history', onHistory);
    socket.on('chat:message', onMessage);
    socket.on('game:dealt', onDealt);
    if (socket.connected) onConnect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:state', onState);
      socket.off('chat:history', onHistory);
      socket.off('chat:message', onMessage);
      socket.off('game:dealt', onDealt);
    };
  }, [handleJoin]);

  const create = (name: string) => {
    setBusy(true);
    socket.emit('room:create', { name }, handleJoin(name));
  };
  const join = (code: string, name: string) => {
    setBusy(true);
    socket.emit('room:join', { code, name }, handleJoin(name));
  };
  const leave = () => {
    socket.emit('room:leave');
    clearSession();
    setUrlCode(null);
    setView(null);
    setChat([]);
    setDeal(null);
  };

  const inGame = view && view.phase !== 'lobby';

  return (
    <div className={`app ${view ? 'with-chat' : ''} ${chatOpen ? 'chat-open' : ''}`}>
      <main className="main">
        {!view && <Home initialCode={urlCode()} busy={busy || !connected} onCreate={create} onJoin={join} />}
        {view?.phase === 'lobby' && (
          <Lobby
            view={view}
            onLeave={leave}
            onStart={() => socket.emit('game:start', (r) => { if (!r.ok) showToast(r.error); })}
          />
        )}
        {inGame && view.game && (
          <Table key={view.code} view={view} deal={deal} onDealDone={() => setDeal(null)} onToast={showToast} onLeave={leave} />
        )}
      </main>

      {view && (
        <>
          <aside className="side">
            <ChatFeed messages={chat} youId={view.youId} onSend={(t) => socket.emit('chat:send', t)} />
          </aside>
          <button className="chat-toggle" onClick={() => { setChatOpen((o) => !o); setUnread(0); }}>
            {chatOpen ? '✕' : '💬'}
            {!chatOpen && unread > 0 && <span className="badge">{unread}</span>}
          </button>
        </>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div className="toast" initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -40, opacity: 0 }}>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
      {!connected && <div className="conn">Reconnecting…</div>}
    </div>
  );
}
