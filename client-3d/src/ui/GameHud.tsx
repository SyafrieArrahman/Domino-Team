import { useState } from 'react';
import type { CameraViewMode, GameState } from '../game/types';

const QUICK_CHATS = [
  'Lewat dulu deh, saya.',
  'Santai dulu bos!',
  'Panas nih meja!',
  'Awas kandang ya!',
  'Mantap kakek!',
  'Gaskeun!',
];

export function GameHud({
  state,
  mySeat,
  canPass,
  canSwitchPartner,
  slamMode,
  cameraMode,
  muted,
  bubbles,
  bannerText,
  ends,
  onToggleSlam,
  onToggleCamera,
  onToggleMute,
  onToggleDebug,
  onPass,
  onSwitchPartner,
  onQuickChat,
  onRestart,
}: {
  state: GameState;
  mySeat: number;
  canPass: boolean;
  canSwitchPartner: boolean;
  slamMode: boolean;
  cameraMode: CameraViewMode;
  muted: boolean;
  bubbles: Record<number, string>;
  bannerText: string;
  ends: { left: number; right: number } | null;
  onToggleSlam: () => void;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onToggleDebug: () => void;
  onPass: () => void;
  onSwitchPartner: () => void;
  onQuickChat: (text: string) => void;
  onRestart: () => void;
}) {
  const [chatOpen, setChatOpen] = useState(false);

  const seatsInfo = [
    { seat: 1, name: state.teams.b.players[0], avatar: '👩', pos: 'pill-left' },
    { seat: 2, name: state.teams.a.players[1], avatar: '👴', pos: 'pill-top' },
    { seat: 3, name: state.teams.b.players[1], avatar: '👦', pos: 'pill-right' },
    { seat: 0, name: state.teams.a.players[0], avatar: '🧔', pos: 'pill-bottom-left' },
  ];

  const isPlaying = state.round.phase === 'playing';

  return (
    <div className="hud-layer">
      {/* Top-left Pause/Reset + Score Bar */}
      <div className="hud-topbar">
        <button className="hud-circle-btn" onClick={onRestart} title="Mulai Ulang Set">
          ↻
        </button>

        <div className="hud-score-pill">
          <span className="team-tag team-a">
            <b>{state.teams.a.score}</b> {state.teams.a.name}
          </span>
          <span className="score-mid">
            S{state.setNumber}·R{state.roundNumber} · {state.teams.a.matches}-{state.teams.b.matches}
          </span>
          <span className="team-tag team-b">
            {state.teams.b.name} <b>{state.teams.b.score}</b>
          </span>
        </div>

        <div className="hud-top-actions">
          <button className="hud-chip-btn" onClick={onToggleCamera} title="Ganti Kamera">
            {cameraMode === 'pov' ? '🎥 POV' : cameraMode === 'top' ? '📐 Atas' : '🧭 Orbit'}
          </button>
          <button className="hud-chip-btn" onClick={onToggleDebug} title="Cek Slot Aset .glb">
            🧩 Aset
          </button>
          <button className="hud-circle-btn" onClick={onToggleMute} title="Audio">
            {muted ? '🔇' : '🔊'}
          </button>
        </div>
      </div>

      {/* Player Seat Pills */}
      {seatsInfo.map((s) => {
        const count = state.round.hands[s.seat]?.length ?? 0;
        const active = isPlaying && state.round.currentTurn === s.seat;
        const bubble = bubbles[s.seat];
        return (
          <div key={s.seat} className={`player-pill ${s.pos} ${active ? 'is-turn' : ''}`}>
            {bubble && (
              <div className="speech-bubble">
                <small>{s.name}</small>
                <span>{bubble}</span>
              </div>
            )}
            <span className="pill-avatar">{s.avatar}</span>
            <div className="pill-meta">
              <strong>{s.name}</strong>
              <span className="pill-stars">★★★</span>
            </div>
            <span className="pill-count">{count}</span>
          </div>
        );
      })}

      {/* Center Turn Banner & Open Ends */}
      <div className="hud-center-banner">
        <div className="turn-pill">{bannerText}</div>
        {ends && (
          <div className="ends-pill">
            <span>Kiri: <b>{ends.left}</b></span>
            <span>Kanan: <b>{ends.right}</b></span>
          </div>
        )}
      </div>

      {/* Bottom-left quick player action buttons */}
      {isPlaying && state.round.currentTurn === mySeat && (canPass || canSwitchPartner) && (
        <div className="hud-turn-actions">
          {canSwitchPartner && (
            <button className="action-btn secondary" onClick={onSwitchPartner}>
              🔄 Oper Partner
            </button>
          )}
          {canPass && (
            <button className="action-btn danger" onClick={onPass}>
              Lewat
            </button>
          )}
        </div>
      )}

      {/* Bottom-right Sapa + Mood/Banting controls */}
      <div className="hud-social-dock">
        {chatOpen && (
          <div className="quick-chat-popover">
            {QUICK_CHATS.map((text) => (
              <button
                key={text}
                className="chat-chip"
                onClick={() => {
                  onQuickChat(text);
                  setChatOpen(false);
                }}
              >
                {text}
              </button>
            ))}
          </div>
        )}
        <button className="sapa-btn" onClick={() => setChatOpen((o) => !o)}>
          Sapa
        </button>
        <div className="mood-row">
          <button
            className="mood-btn"
            onClick={() => onQuickChat('Santai dulu bos!')}
            title="Kalem"
          >
            <span>😌</span>
            <small>Kalem</small>
          </button>
          <button
            className="mood-btn"
            onClick={() => onQuickChat('Hati-hati kandang ya!')}
            title="Usil"
          >
            <span>😏</span>
            <small>Usil</small>
          </button>
          <button
            className={`mood-btn ${slamMode ? 'active' : ''}`}
            onClick={onToggleSlam}
            title="Banting kartu berikutnya!"
          >
            <span>✊</span>
            <small>Banting x1</small>
          </button>
        </div>
      </div>
    </div>
  );
}
