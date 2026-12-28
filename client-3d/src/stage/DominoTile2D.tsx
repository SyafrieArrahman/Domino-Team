import type { CSSProperties } from 'react';

const PIP_COLORS: Record<number, string> = {
  0: '#ffffff',
  1: '#ffd94a', // kuning emas
  2: '#ff8e47', // oranye hangat
  3: '#5de2ee', // biru cyan
  4: '#d984ff', // ungu lavender
  5: '#94f261', // hijau limau
  6: '#a5f584', // mint cerah
};

const PIP_PATTERNS_V: Record<number, number[]> = {
  0: [],
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

const PIP_PATTERNS_H: Record<number, number[]> = {
  0: [],
  1: [5],
  2: [3, 7],
  3: [3, 5, 7],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 2, 3, 7, 8, 9],
};

function PipHalf({ value, orient }: { value: number; orient: 'vertical' | 'horizontal' }) {
  const active = orient === 'horizontal' ? PIP_PATTERNS_H[value] || [] : PIP_PATTERNS_V[value] || [];
  const color = PIP_COLORS[value] || '#fff';

  return (
    <div className={`tile2d-half ${orient}`}>
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) => {
        const on = active.includes(slot);
        return (
          <span
            key={slot}
            className={`tile2d-pip ${on ? 'is-on' : ''}`}
            style={
              on
                ? ({
                    '--pip-color': color,
                  } as CSSProperties)
                : undefined
            }
          />
        );
      })}
    </div>
  );
}

export function DominoTile2D({
  a,
  b,
  orient = 'vertical',
  className = '',
  style,
  playable,
  selected,
  dimmed,
  isLast,
  onClick,
  ariaLabel,
}: {
  a: number;
  b: number;
  orient?: 'vertical' | 'horizontal';
  className?: string;
  style?: CSSProperties;
  playable?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  isLast?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
}) {
  const interactive = Boolean(onClick);
  const Tag = interactive ? 'button' : 'div';
  return (
    <Tag
      type={interactive ? 'button' : undefined}
      className={[
        'tile2d',
        `orient-${orient}`,
        playable ? 'is-playable' : '',
        selected ? 'is-selected' : '',
        dimmed ? 'is-dimmed' : '',
        isLast ? 'is-last' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
      onClick={onClick}
      aria-label={ariaLabel ?? `Domino ${a} ${b}`}
      disabled={interactive ? Boolean(dimmed && !playable) : undefined}
    >
      <div className="tile2d-face">
        <PipHalf value={a} orient={orient} />
        <span className="tile2d-divider" aria-hidden="true" />
        <PipHalf value={b} orient={orient} />
      </div>
    </Tag>
  );
}

export function DominoBack2D({
  className = '',
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={`tile2d-back ${className}`} style={style} aria-hidden="true">
      <span className="tile2d-back-line" />
    </div>
  );
}
