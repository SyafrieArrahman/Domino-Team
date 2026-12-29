import type { AssetManifest, AssetStatusMap, CameraViewMode, CharacterAnimState } from '../game/types';
import { IconRefresh } from './Icons';

export function AssetDebugPanel({
  open,
  manifest,
  statuses,
  foundAnims,
  cameraMode,
  onClose,
  onReload,
  onSetCamera,
  onTriggerAnim,
}: {
  open: boolean;
  manifest: AssetManifest | null;
  statuses: AssetStatusMap;
  foundAnims: Record<string, string[]>;
  cameraMode: CameraViewMode;
  onClose: () => void;
  onReload: () => void;
  onSetCamera: (mode: CameraViewMode) => void;
  onTriggerAnim: (seat: number, anim: CharacterAnimState) => void;
}) {
  if (!open) return null;

  const entries = manifest ? Object.entries(manifest.slots) : [];
  const loadedCount = entries.filter(([k]) => statuses[k] === 'loaded').length;

  return (
    <aside className="debug-panel">
      <div className="debug-head">
        <div>
          <h3>Inspector Aset .glb</h3>
          <small>{loadedCount} / {entries.length} model asli terpasang</small>
        </div>
        <button className="hud-circle-btn sm" onClick={onClose}>×</button>
      </div>

      <div className="debug-row">
        <button className={cameraMode === 'pov' ? 'active' : ''} onClick={() => onSetCamera('pov')}>POV</button>
        <button className={cameraMode === 'top' ? 'active' : ''} onClick={() => onSetCamera('top')}>Atas</button>
        <button className={cameraMode === 'orbit' ? 'active' : ''} onClick={() => onSetCamera('orbit')}>Orbit</button>
        <button className="reload-btn" onClick={onReload}>
          <IconRefresh size={13} />
          <span>Scan Ulang</span>
        </button>
      </div>

      <div className="debug-anim-bar">
        <span>Test Animasi:</span>
        {(['idle', 'play', 'banting', 'pass', 'celebrate'] as CharacterAnimState[]).map((anim) => (
          <button key={anim} onClick={() => {
            onTriggerAnim(1, anim);
            onTriggerAnim(2, anim);
            onTriggerAnim(3, anim);
          }}>
            {anim}
          </button>
        ))}
      </div>

      <ul className="debug-slot-list">
        {entries.map(([key, slot]) => {
          const st = statuses[key] || 'checking';
          const anims = foundAnims[key];
          return (
            <li key={key} className={`slot-item ${st}`}>
              <div>
                <strong>{slot.label}</strong>
                <code>{slot.url}</code>
                {anims && anims.length > 0 && (
                  <small className="anim-tags">Clips: {anims.join(', ')}</small>
                )}
              </div>
              <span className={`slot-badge ${st}`}>
                {st === 'loaded' ? 'LOADED' : st === 'checking' ? '...' : 'STAND-IN'}
              </span>
            </li>
          );
        })}
      </ul>

      <p className="debug-hint">
        Drop file ke <code>client-3d/public/models/...</code> lalu klik <strong>Scan Ulang</strong>. Lihat <code>ASSETS_GUIDE.md</code> untuk prompt AI & spesifikasi Blender.
      </p>
    </aside>
  );
}
