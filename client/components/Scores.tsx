import type { ScoreRow } from '../../shared/types';

/** Running totals across every game played in this room. */
export function Scores({ scores, youId }: { scores: ScoreRow[]; youId: string }) {
  if (scores.length === 0) return null;
  return (
    <div className="scores">
      <h3>Scoreboard</h3>
      <table>
        <thead>
          <tr><th>Player</th><th title="Games played">Games</th><th title="First places">Wins</th><th title="Players beaten, added up">Points</th></tr>
        </thead>
        <tbody>
          {scores.map((s) => (
            <tr key={s.playerId} className={s.playerId === youId ? 'me' : ''}>
              <td>{s.name}{s.playerId === youId && ' (you)'}</td>
              <td>{s.games}</td>
              <td>{s.wins}</td>
              <td><b>{s.points}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
