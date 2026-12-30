import { useState } from 'react';
import { Rules } from '../game/core';
import type { ArenaId, CameraViewMode, GameState } from '../game/types';
import type { CharacterDef } from '../game/roster';
import {
  IconChat,
  IconCup,
  IconEye,
  IconGear,
  IconLeaf,
  IconMoon,
  IconRefresh,
  IconSlam,
  IconSort,
  IconStar,
  IconSun,
  IconSwatch,
  IconTeamRival,
  IconTeamShield,
  IconUser,
  IconVolumeOff,
  IconVolumeOn,
  IconZoomIn,
} from './Icons';

const QUICK_CHATS = [
  'Lewat dulu deh, saya.',
  'Santai dulu bos!',
  'Panas nih meja!',
  'Awas kandang ya!',
  'Mantap kakek!',
  'Gaskeun!',
];

function RatingStars() {
  return (
    <span className="side-stars" aria-hidden="true">
      <IconStar size={10} />
      <IconStar size={10} />
      <IconStar size={10} />
    </span>
  );
}

export function GameHud({
  state,
  mySeat,
  playerChar,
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
  onOpenCharacters,
  onRestart,
}: {
  state: GameState;
  mySeat: number;
  playerChar: CharacterDef;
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
  onOpenCharacters: () => void;
  onRestart: () => void;
}) {
  const [chatOpen, setChatOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const isPlaying = state.round.phase === 'playing';
  const balak = Rules.getMandatoryBalak(state.setNumber);
  const isMyTurn = isPlaying && state.round.currentTurn === mySeat;

  const sideSeats = [
    { seat: 1, name: state.teams.b.players[0], portrait: '/sprites/roster/char_topi_avatar.webp', cls: 'side-card-left' },
    { seat: 3, name: state.teams.b.players[1], portrait: '/sprites/roster/char_singlet_avatar.webp', cls: 'side-card-right' },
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
            <span className="team-badge team-a" aria-label={state.teams.a.name}>
              <IconTeamShield size={15} />
            </span>
            <b>{state.teams.a.score}</b>
          </span>
          <span className="score-center">
            <strong>{state.teams.a.matches} – {state.teams.b.matches}</strong>
            <small>S{state.setNumber} · R{state.roundNumber}</small>
          </span>
          <span className="score-side">
            <b>{state.teams.b.score}</b>
            <span className="team-badge team-b" aria-label={state.teams.b.name}>
              <IconTeamRival size={15} />
            </span>
          </span>
        </div>

        <div className="top-btn-pair">
          <button
            className="wood-sq-btn"
            onClick={onToggleMute}
            aria-label="Audio"
            title={muted ? 'Aktifkan suara' : 'Bisukan suara'}
          >
            {muted ? <IconVolumeOff size={18} /> : <IconVolumeOn size={18} />}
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
            <IconGear size={18} />
          </button>
        </div>

        {/* Clean Settings Popover with Character Picker & Arena Switcher */}
        {menuOpen && (
          <div className="wood-popover menu-popover">
            <button
              className="menu-char-row"
              onClick={() => {
                setMenuOpen(false);
                onOpenCharacters();
              }}
            >
              <img src={playerChar.avatarUrl} alt={playerChar.name} className="menu-char-avatar" draggable={false} />
              <div className="menu-char-meta">
                <strong>{playerChar.name}</strong>
                <span>{playerChar.tag}</span>
              </div>
              <span className="menu-char-cta">
                <IconUser size={13} />
                <span>Ganti</span>
              </span>
            </button>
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
                  <IconSun size={14} />
                  <span>Teras Siang</span>
                </button>
                <button
                  className={arena === 'saung_sawah' ? 'active' : ''}
                  onClick={() => {
                    onSetArena('saung_sawah');
                    setMenuOpen(false);
                  }}
                >
                  <IconLeaf size={14} />
                  <span>Saung Sawah</span>
                </button>
                <button
                  className={arena === 'teras' ? 'active' : ''}
                  onClick={() => {
                    onSetArena('teras');
                    setMenuOpen(false);
                  }}
                >
                  <IconMoon size={14} />
                  <span>Teras Malam</span>
                </button>
                <button
                  className={arena === 'warkop' ? 'active' : ''}
                  onClick={() => {
                    onSetArena('warkop');
                    setMenuOpen(false);
                  }}
                >
                  <IconCup size={14} />
                  <span>Warkop</span>
                </button>
                <button
                  className={`full-span ${arena === 'magenta' ? 'active' : ''}`}
                  onClick={() => {
                    onSetArena('magenta');
                    setMenuOpen(false);
                  }}
                >
                  <IconSwatch size={14} />
                  <span>Polos (Panduan Magenta)</span>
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
                  <IconEye size={14} />
                  <span>2.5D POV</span>
                </button>
                <button
                  className={cameraMode === 'top' ? 'active' : ''}
                  onClick={() => {
                    onSetCamera('top');
                    setMenuOpen(false);
                  }}
                >
                  <IconZoomIn size={14} />
                  <span>Zoom Atas</span>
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
              <IconSlam size={15} />
              <span>Mode Banting: <b>{slamMode ? 'ON' : 'OFF'}</b></span>
            </button>
            <button
              className="menu-item danger"
              onClick={() => {
                onRestart();
                setMenuOpen(false);
              }}
            >
              <IconRefresh size={15} />
              <span>Mulai Ulang Set</span>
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
            <RatingStars />
            {bubble && (
              <div className="speech-bubble bubble-below">
                <span>{bubble}</span>
              </div>
            )}
          </div>
        );
      })}

      {/* ===== 3. Partner Pill (Top-Center above Bima) ===== */}
      <div className={`partner-pill ${partnerTurn ? 'is-turn' : ''}`}>
        <span className="partner-portrait-wrap">
          <img src="/sprites/roster/char_kacamata_avatar.webp" alt={partnerName} className="portrait-img" draggable={false} />
        </span>
        <div className="partner-meta">
          <strong>{partnerName}</strong>
          <RatingStars />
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

      {/* ===== 4. Clean Bottom-Table Control Cluster (above Hand Row) ===== */}
      <div className="bottom-controls-cluster">
        <div className="turn-pill-row">
          <button
            type="button"
            className="player-char-chip"
            onClick={() => {
              setMenuOpen(false);
              setChatOpen(false);
              onOpenCharacters();
            }}
            title={`Karakter: ${playerChar.name} — ketuk untuk ganti`}
            aria-label={`Ganti karakter (${playerChar.name})`}
          >
            <img src={playerChar.avatarUrl} alt={playerChar.name} draggable={false} />
            <span>{playerChar.name}</span>
          </button>
          <div className={`turn-pill ${isMyTurn ? 'my-turn' : ''}`}>{bannerText}</div>
        </div>

        <div className="controls-row">
          <div className="ujung-pill">
            <span className="ujung-label">UJUNG</span>
            <span className="ujung-box">{ends ? ends.left : '–'}</span>
            <span className="ujung-box">{ends ? ends.right : '–'}</span>
          </div>

          <button className="ctrl-pill" onClick={onSortHand} title="Urutkan kartu di tangan">
            <IconSort size={14} />
            <span>Urut</span>
          </button>

          <button
            className={`ctrl-pill ${cameraMode === 'top' ? 'active' : ''}`}
            onClick={() => onSetCamera(cameraMode === 'top' ? 'pov' : 'top')}
            title="Zoom atas / POV"
          >
            {cameraMode === 'top' ? <IconEye size={14} /> : <IconZoomIn size={14} />}
            <span>{cameraMode === 'top' ? 'POV' : 'Zoom'}</span>
          </button>

          <button
            className={`ctrl-icon-pill slam-btn ${slamMode ? 'slam-on' : ''}`}
            onClick={onToggleSlam}
            aria-label="Mode Banting"
            title={slamMode ? 'Banting x1 AKTIF — tap kartu!' : 'Aktifkan Banting x1'}
          >
            <IconSlam size={16} />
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
            <IconChat size={16} />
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
              <IconSlam size={14} />
              <span>{slamMode ? 'Banting x1 AKTIF' : 'Aktifkan Banting x1'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
