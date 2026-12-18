import type { RoomView } from '../../shared/types';

/** Lobby box shown only to players who opened a prank link. The host picks who gets pranked. */
export function PrankPanel({ view, onPick }: { view: RoomView; onPick: (playerId: string | null) => void }) {
  const { targetId, insiderIds } = view.prank!;
  const isHost = view.hostId === view.youId;
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? '?';
  return (
    <div className="prank-panel">
      <b>😈 Prank</b> <small className="muted">only people with the link see this</small>
      <label>
        <span>Target for the next game</span>
        {isHost ? (
          <select value={targetId ?? ''} onChange={(e) => onPick(e.target.value || null)}>
            <option value="">Nobody</option>
            {view.players.filter((p) => !insiderIds.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : <b>{targetId ? nameOf(targetId) : 'The host picks'}</b>}
      </label>
      <p className="muted">
        In on it: {insiderIds.map(nameOf).join(', ')}. You'll see the target's cards for one game. The game won’t count toward scores,
        and there’s no announcement when it ends.
      </p>
    </div>
  );
}
