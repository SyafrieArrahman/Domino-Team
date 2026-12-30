import { useEffect, useState } from 'react';
import { CHARACTER_ROSTER, buildTableLineup } from '../game/roster';
import { IconCheck, IconClose } from './Icons';

interface CharacterModalProps {
  open: boolean;
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function CharacterModal({ open, selectedId, onSelect, onClose }: CharacterModalProps) {
  const [draftId, setDraftId] = useState(selectedId);

  useEffect(() => {
    if (open) setDraftId(selectedId);
  }, [open, selectedId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const lineup = buildTableLineup(draftId);
  const active = lineup.player;

  return (
    <div className="char-modal-backdrop" role="dialog" aria-modal="true" aria-label="Pilih Karakter" onClick={onClose}>
      <div className="char-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="char-modal-head">
          <div>
            <h2>Pilih Karakter</h2>
            <p>Ketuk karakter favoritmu — avatar & nama langsung dipakai</p>
          </div>
          <button type="button" className="char-modal-close" onClick={onClose} aria-label="Tutup">
            <IconClose size={18} />
          </button>
        </div>

        {/* Selected Character Hero Preview */}
        <div className="char-preview-stage" style={{ ['--char-accent' as string]: active.accent }}>
          <div className="char-preview-figure">
            <img src={active.previewAnimUrl || active.spriteUrl} alt={active.name} draggable={false} />
          </div>
          <div className="char-preview-info">
            <span className="char-preview-tag">{active.tag}</span>
            <h3>{active.name}</h3>
            <small className="char-slot-note">Slot 3D: <code>{active.id}.glb</code></small>
            <div className="char-lineup-mini" title="Susunan otomatis 3 karakter lain di meja saat mode 3D aktif">
              <span className="char-lineup-label">Meja lainnya:</span>
              <div className="char-lineup-avatars">
                <img src={lineup.left.avatarUrl} alt={lineup.left.name} title={`Kiri: ${lineup.left.name}`} />
                <img src={lineup.across.avatarUrl} alt={lineup.across.name} title={`Depan: ${lineup.across.name}`} />
                <img src={lineup.right.avatarUrl} alt={lineup.right.name} title={`Kanan: ${lineup.right.name}`} />
              </div>
            </div>
          </div>
        </div>

        {/* 3x2 Character Picker Grid */}
        <div className="char-grid">
          {CHARACTER_ROSTER.map((char) => {
            const isPicked = char.id === draftId;
            return (
              <button
                key={char.id}
                type="button"
                className={`char-card ${isPicked ? 'is-selected' : ''}`}
                style={{ ['--char-accent' as string]: char.accent }}
                onClick={() => setDraftId(char.id)}
              >
                <div className="char-card-img-wrap">
                  <img src={char.avatarUrl} alt={char.name} draggable={false} />
                  {isPicked && (
                    <span className="char-card-check" aria-hidden="true">
                      <IconCheck size={12} />
                    </span>
                  )}
                </div>
                <strong>{char.name}</strong>
                <span>{char.tag}</span>
              </button>
            );
          })}
        </div>

        <div className="char-modal-actions">
          <button type="button" className="char-btn-ghost" onClick={onClose}>
            Batal
          </button>
          <button
            type="button"
            className="char-btn-primary"
            onClick={() => {
              onSelect(draftId);
              onClose();
            }}
          >
            Pakai {active.name}
          </button>
        </div>
      </div>
    </div>
  );
}
