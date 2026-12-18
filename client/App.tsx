import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { socket, loadSession, saveSession, clearSession, loadPrankPass, clearPrankPass } from './socket';
import { REACTIONS, rankPlural, type ChatMessage, type DealtEvent, type JoinResult, type RoomView } from '../shared/types';
import { setSoundEnabled, soundEnabled, unlockAudio } from './feedback';
import { useWakeLock } from './hooks';
import { Home } from './components/Home';
import { Lobby } from './components/Lobby';
import { Table } from './components/Table';
import { ChatFeed, type RoundLog } from './components/ChatFeed';

/** Only the round's opening claim and the most recent throw, instead of a full log. */
function roundLog(view: RoomView | null): RoundLog | null {
  const g = view?.game;
  if (!view || !g || g.over || !g.claimedRank || !g.roundStart) return null;
  const who = (id: string) => (id === view.youId ? 'You' : view.players.find((p) => p.id === id)?.name ?? '?');
  const claim = (n: number) => `${n} × ${rankPlural(g.claimedRank!, n)}`;
  const start = `${who(g.roundStart.playerId)} claimed ${claim(g.roundStart.count)}`;
  const isOpener = g.lastThrow?.playerId === g.roundStart.playerId && g.lastThrow.count === g.roundStart.count && g.pileCount === g.roundStart.count;
  const last = g.lastThrow && !isOpener ? `${who(g.lastThrow.playerId)} put ${claim(g.lastThrow.count)}` : null;
  return { start, last };
}

const urlCode = () => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
const setUrlCode = (code: string | null) => history.replaceState(null, '', code ? `/?room=${code}` : '/');

export default function App() {
  const [view, setView] = useState<RoomView | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [deal, setDeal] = useState<DealtEvent | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [busy, setBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(() =>
    window.innerWidth > 900 && localStorage.getItem('bluff:chatOpen') !== '0');
  const [unread, setUnread] = useState(0);
  const [sound, setSound] = useState(soundEnabled);
  const [reactOpen, setReactOpen] = useState(false);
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
    const pass = loadPrankPass();
    if (pass) socket.emit('prank:redeem', pass, (p) => {
      if (p.ok) return;
      clearPrankPass();
      showToast(p.error);
    });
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
    const onKicked = ({ reason }: { reason: string }) => {
      clearSession();
      setUrlCode(null);
      setView(null);
      setChat([]);
      setDeal(null);
      showToast(reason);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:state', onState);
    socket.on('chat:history', onHistory);
    socket.on('chat:message', onMessage);
    socket.on('game:dealt', onDealt);
    socket.on('room:kicked', onKicked);
    if (socket.connected) onConnect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:state', onState);
      socket.off('chat:history', onHistory);
      socket.off('chat:message', onMessage);
      socket.off('game:dealt', onDealt);
      socket.off('room:kicked', onKicked);
    };
  }, [handleJoin, showToast]);

  // Phones only allow sound after a tap on the page.
  useEffect(() => {
    const unlock = () => { if (soundEnabled()) unlockAudio(); };
    document.addEventListener('pointerdown', unlock);
    return () => document.removeEventListener('pointerdown', unlock);
  }, []);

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
  useWakeLock(!!inGame);

  const sendChat = (text: string) =>
    new Promise<boolean>((resolve) =>
      socket.emit('chat:send', text, (r) => {
        if (!r.ok) showToast(r.error);
        resolve(r.ok);
      }));

  return (
    <div className={`app ${view ? 'with-chat' : ''} ${chatOpen ? 'chat-open' : ''}`}>
      <main className="main">
        {!view && <Home initialCode={urlCode()} busy={busy || !connected} onCreate={create} onJoin={join} />}
        {view?.phase === 'lobby' && (
          <Lobby
            view={view}
            onLeave={leave}
            onStart={() => socket.emit('game:start', (r) => { if (!r.ok) showToast(r.error); })}
            onToast={showToast}
          />
        )}
        {inGame && view.game && (
          <Table key={view.code} view={view} deal={deal} onDealDone={() => setDeal(null)} onToast={showToast} onLeave={leave} />
        )}
      </main>

      {view && (
        <>
          <aside className="side">
            <ChatFeed messages={chat} youId={view.youId} round={roundLog(view)} onSend={sendChat} />
          </aside>
          <button
            className="chat-toggle"
            title={chatOpen ? 'Hide chat' : 'Show chat'}
            onClick={() => {
              const next = !chatOpen;
              setChatOpen(next);
              setUnread(0);
              if (window.innerWidth > 900) localStorage.setItem('bluff:chatOpen', next ? '1' : '0');
            }}
          >
            {chatOpen ? <span className="chat-toggle-close">✕</span> : '💬'}
            {!chatOpen && unread > 0 && <span className="badge">{unread}</span>}
          </button>
        </>
      )}

      {view && (
        <div className="top-tools">
          <button
            className="tool-btn"
            title={sound ? 'Turn sound and vibration off' : 'Turn sound and vibration on'}
            onClick={() => { setSoundEnabled(!sound); setSound(!sound); }}
          >
            {sound ? '🔊' : '🔇'}
          </button>
          {inGame && (
            <button className={`tool-btn ${reactOpen ? 'on' : ''}`} title="React" onClick={() => setReactOpen(!reactOpen)}>😀</button>
          )}
          <AnimatePresence>
            {inGame && reactOpen && (
              <motion.div className="react-tray" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}>
                {REACTIONS.map((e) => (
                  <motion.button key={e} whileTap={{ scale: 0.8 }} onClick={() => { socket.emit('room:react', e); setReactOpen(false); }}>{e}</motion.button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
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
