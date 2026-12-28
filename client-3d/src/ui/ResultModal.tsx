import type { GameState } from '../game/types';

export function ResultModal({
  state,
  onNextRound,
  onNewSet,
}: {
  state: GameState;
  onNextRound: (starterSeat: number) => void;
  onNewSet: () => void;
}) {
  const phase = state.round.phase;
  if (phase !== 'round_over' && phase !== 'set_over') return null;
  const res = state.round.lastResult;
  if (!res) return null;

  const isSetOver = phase === 'set_over';
  const winnerTeam = res.winnerTeam;
  const winnerName = winnerTeam ? state.teams[winnerTeam].name : 'Seri';
  const badge = `+${res.points || 0} ${(res.type || 'biasa').toUpperCase()}`;

  const starterCandidates =
    state.round.pendingStarterTeam === 'a'
      ? [
          { seat: 0, label: state.teams.a.players[0] },
          { seat: 2, label: state.teams.a.players[1] },
        ]
      : [
          { seat: 1, label: state.teams.b.players[0] },
          { seat: 3, label: state.teams.b.players[1] },
        ];

  return (
    <div className="modal-backdrop">
      <div className="result-card">
        <span className="result-badge">{badge}</span>
        <h2>{isSetOver ? `${winnerName} Menang Set!` : `${winnerName} Menang Ronde!`}</h2>

        <div className="result-scores">
          <div>
            <small>{state.teams.a.name}</small>
            <strong>{state.teams.a.score}</strong>
          </div>
          <span>VS</span>
          <div>
            <small>{state.teams.b.name}</small>
            <strong>{state.teams.b.score}</strong>
          </div>
        </div>

        {!isSetOver && state.round.pendingStarterTeam === 'a' ? (
          <div className="starter-pick">
            <p>Pilih pembuka ronde berikutnya (wajib balak):</p>
            <div className="starter-row">
              {starterCandidates.map((c) => (
                <button key={c.seat} className="btn-gold" onClick={() => onNextRound(c.seat)}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <button
            className="btn-gold"
            onClick={() => (isSetOver ? onNewSet() : onNextRound(starterCandidates[0].seat))}
          >
            {isSetOver ? 'Mulai Set Berikutnya' : 'Ronde Berikutnya'}
          </button>
        )}
      </div>
    </div>
  );
}
