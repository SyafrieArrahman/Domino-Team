import { useState } from 'react';
import { Rules } from '../game/core';
import type { ArenaId, CameraViewMode, GameState } from '../game/types';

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
  arena,
  muted,
  bubbles,
  bannerText,
  ends,
  onToggleSlam,
  onSetCamera,
  onSetArena,
  onToggleMute,
  onPass,
  onSwitchPartner,
  onSortHand,
  onQuickChat,
  onRestart,
}: {
  state: GameState;
  mySeat: number;
  canPass: boolean;
  canSwitchPartner: boolean;
  slamMode: boolean;
  cameraMode: CameraViewMode;
  arena: ArenaId;
  muted: boolean;
  bubbles: Record<number, string>;
  bannerText: string;
  ends: { left: number; right: number } | null;
  onToggleSlam: () => void;
  onSetCamera: (mode: CameraViewMode) => void;
  onSetArena: (arena: ArenaId) => void;
  onToggleMute: () => void;
  onPass: () => void;
  onSwitchPartner: () => void;
  onSortHand: () => void;
  onQuickChat: (text: string) => void;
  onRestart: () => void;
}) {
  const [chatOpen, setChatOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const isPlaying = state.round.phase === 'playing';
  const balak = Rules.getMandatoryBalak(state.setNumber);
  const isMyTurn = isPlaying && state.round.currentTurn === mySeat;

  const sideSeats = [
    { seat: 1, name: state.teams.b.players[0], portrait: '/sprites/nisa_avatar.webp', cls: 'side-card-left' },
    { seat: 3, name: state.teams.b.players[1], portrait: '/sprites/rudi_avatar.webp', cls: 'side-card-right' },
  ];

  const partnerName = state.teams.a.players[1];
  const partnerCount = state.round.hands[2]?.length ?? 0;
  const partnerTurn = isPlaying && state.round.currentTurn === 2;

  return (
    <div className="hud-layer">
      {/* ===== 1. Warm Carved-Wood Top Header Bar ===== */}
      <header className="wood-topbar">
        <div className="wood-pill balak-badge" title="Balak wajib pembuka set">
          {balak}/{balak}
        </div>

        <div className="wood-pill score-plaque">
          <span className="score-side">
            <i className="team-emo">{state.teams.a.avatar}</i>
            <b>{state.teams.a.score}</b>
          </span>
          <span className="score-center">
            <strong>{state.teams.a.matches} – {state.teams.b.matches}</strong>
            <small>S{state.setNumber} · R{state.roundNumber}</small>
          </span>
          <span className="score-side">
            <b>{state.teams.b.score}</b>
            <i className="team-emo">{state.teams.b.avatar}</i>
          </span>
        </div>

        <div className="top-btn-pair">
          <button
            className="wood-sq-btn"
            onClick={onToggleMute}
            aria-label="Audio"
            title={muted ? 'Aktifkan suara' : 'Bisukan suara'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            className={`wood-sq-btn ${menuOpen ? 'active' : ''}`}
            onClick={() => {
              setMenuOpen((v) => !v);
              setChatOpen(false);
            }}
            aria-label="Pengaturan"
            title="Menu & Pengaturan"
          >
            ⚙
          </button>
        </div>

        {/* Clean Settings Popover with Arena Switcher */}
        {menuOpen && (
          <div className="wood-popover menu-popover">
            <div className="menu-group">
              <small>Pilih Arena</small>
              <div className="menu-cam-row two-col">
                <button
                  className={arena === 'teras_siang' ? 'active' : ''}
                  onClick={() => {
                    onSetArena('teras_siang');
                    setMenuOpen(false);
                  }}
                >
                  ☀️ Teras Siang
                </button>
                <button
                  className={arena === 'teras' ? 'active' : ''}
                  onClick={() => {
                    onSetArena('teras');
                    setMenuOpen(false);
                  }}
                >
                  🌙 Teras Malam
                </button>
                <button
                  className={arena === 'warkop' ? 'active' : ''}
                  onClick={() => {
                    onSetArena('warkop');
                    setMenuOpen(false);
                  }}
                >
                  ☕ Warkop
                </button>
                <button
                  className={arena === 'magenta' ? 'active' : ''}
                  onClick={() => {
                    onSetArena('magenta');
                    setMenuOpen(false);
                  }}
                >
                  🟪 Polos
                </button>
              </div>
            </div>
            <div className="menu-group">
              <small>Tampilan Meja</small>
              <div className="menu-cam-row two-col">
                <button
                  className={cameraMode !== 'top' ? 'active' : ''}
                  onClick={() => {
                    onSetCamera('pov');
                    setMenuOpen(false);
                  }}
                >
                  2.5D POV
                </button>
                <button
                  className={cameraMode === 'top' ? 'active' : ''}
                  onClick={() => {
                    onSetCamera('top');
                    setMenuOpen(false);
                  }}
                >
                  Zoom Atas
                </button>
              </div>
            </div>
            <button
              className={`menu-item ${slamMode ? 'active' : ''}`}
              onClick={() => {
                onToggleSlam();
                setMenuOpen(false);
              }}
            >
              ✊ Mode Banting: <b>{slamMode ? 'ON' : 'OFF'}</b>
            </button>
            <button
              className="menu-item danger"
              onClick={() => {
                onRestart();
                setMenuOpen(false);
              }}
            >
              ↻ Mulai Ulang Set
            </button>
          </div>
        )}
      </header>

      {/* ===== 2. Compact Side Opponent Cards (Real Character Portraits!) ===== */}
      {sideSeats.map((s) => {
        const count = state.round.hands[s.seat]?.length ?? 0;
        const active = isPlaying && state.round.currentTurn === s.seat;
        const bubble = bubbles[s.seat];
        return (
          <div key={s.seat} className={`side-player-card ${s.cls} ${active ? 'is-turn' : ''}`}>
            <span className="side-count-chip">{count}</span>
            <span className="side-portrait-wrap">
              <img src={s.portrait} alt={s.name} className="portrait-img" draggable={false} />
            </span>
            <strong className="side-name">{s.name}</strong>
            <span className="side-stars">★★★</span>
            {bubble && (
              <div className="speech-bubble bubble-below">
                <span>{bubble}</span>
              </div>
            )}
          </div>
        );
      })}

      {/* ===== 3. Partner Pill (Top-Center above Kakek Darmo) ===== */}
      <div className={`partner-pill ${partnerTurn ? 'is-turn' : ''}`}>
        <span className="partner-portrait-wrap">
          <img src="/sprites/kakek_darmo.webp" alt={partnerName} className="portrait-img" draggable={false} />
        </span>
        <div className="partner-meta">
          <strong>{partnerName}</strong>
          <span className="side-stars">★★★</span>
        </div>
        <span className="partner-count">
          <i className="mini-tile-icon" aria-hidden="true" />
          {partnerCount}
        </span>
        {bubbles[2] && (
          <div className="speech-bubble bubble-below">
            <span>{bubbles[2]}</span>
          </div>
        )}
      </div>

      {/* Player's own speech bubble */}
      {bubbles[0] && (
        <div className="player-bubble-anchor">
          <div className="speech-bubble">
            <small>{state.teams.a.players[0]}</small>
            <span>{bubbles[0]}</span>
          </div>
        </div>
      )}

      {/* ===== 4. Clean Bottom-Table Control Cluster (above Wooden Rack) ===== */}
      <div className="bottom-controls-cluster">
        <div className={`turn-pill ${isMyTurn ? 'my-turn' : ''}`}>{bannerText}</div>

        <div className="controls-row">
          <div className="ujung-pill">
            <span className="ujung-label">UJUNG</span>
            <span className="ujung-box">{ends ? ends.left : '–'}</span>
            <span className="ujung-box">{ends ? ends.right : '–'}</span>
          </div>

          <button className="ctrl-pill" onClick={onSortHand} title="Urutkan kartu di tangan">
            ⇅ Urut
          </button>

          <button
            className={`ctrl-pill ${cameraMode === 'top' ? 'active' : ''}`}
            onClick={() => onSetCamera(cameraMode === 'top' ? 'pov' : 'top')}
            title="Zoom atas / POV"
          >
            {cameraMode === 'top' ? '🎥 POV' : '🔍 Zoom'}
          </button>

          <button
            className={`ctrl-icon-pill slam-btn ${slamMode ? 'slam-on' : ''}`}
            onClick={onToggleSlam}
            aria-label="Mode Banting"
            title={slamMode ? 'Banting x1 AKTIF — tap kartu!' : 'Aktifkan Banting x1'}
          >
            ✊
          </button>

          <button
            className={`ctrl-icon-pill ${chatOpen ? 'active' : ''}`}
            onClick={() => {
              setChatOpen((o) => !o);
              setMenuOpen(false);
            }}
            aria-label="Sapa & Chat"
            title="Sapa / Chat"
          >
            💬
          </button>

          {canSwitchPartner && (
            <button className="ctrl-pill oper-btn" onClick={onSwitchPartner}>
              Oper
            </button>
          )}
          {canPass && (
            <button className="ctrl-pill pass-btn" onClick={onPass}>
              Lewat
            </button>
          )}
        </div>

        {chatOpen && (
          <div className="wood-popover chat-popover">
            <div className="chat-chips-grid">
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
            <button
              className={`slam-toggle-chip ${slamMode ? 'active' : ''}`}
              onClick={() => {
                onToggleSlam();
                setChatOpen(false);
              }}
            >
              ✊ {slamMode ? 'Banting x1 AKTIF' : 'Aktifkan Banting x1'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
