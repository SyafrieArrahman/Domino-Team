import type { CSSProperties } from 'react';

export interface ImpactBurstEvent {
  id: number;
  x: number;
  y: number;
  kind: 'normal' | 'balak' | 'banting' | 'finish';
}

export interface ComicCalloutEvent {
  id: number;
  text: string;
  sub?: string;
  tone: 'gold' | 'slam' | 'pass' | 'win' | 'danger';
}

const STAR_ANGLES = [0, 62, 128, 194, 256, 314];
const DUST_ANGLES = [18, 78, 145, 210, 275, 332];

export function ImpactBurst({ burst }: { burst: ImpactBurstEvent }) {
  const isHeavy = burst.kind === 'banting' || burst.kind === 'finish';
  const showStars = burst.kind !== 'normal';

  return (
    <div
      key={burst.id}
      className={`impact-burst kind-${burst.kind}`}
      style={{
        left: `${burst.x}px`,
        top: `${burst.y}px`,
      }}
      aria-hidden="true"
    >
      {/* Expanding swoosh shockwave ring */}
      <span className="burst-ring" />
      {isHeavy && <span className="burst-ring burst-ring-2" />}

      {/* Comic dust cloud puffs */}
      {DUST_ANGLES.map((deg, i) => {
        const rad = (deg * Math.PI) / 180;
        const dist = isHeavy ? 54 + (i % 2) * 18 : 34 + (i % 2) * 10;
        const style: CSSProperties = {
          ['--dx' as string]: `${(Math.cos(rad) * dist).toFixed(1)}px`,
          ['--dy' as string]: `${(Math.sin(rad) * dist * 0.82).toFixed(1)}px`,
          ['--d-size' as string]: `${isHeavy ? 22 + (i % 3) * 7 : 14 + (i % 2) * 5}px`,
          animationDelay: `${i * 18}ms`,
        };
        return <span key={`d-${i}`} className="burst-dust" style={style} />;
      })}

      {/* Spinning golden comic stars */}
      {showStars &&
        STAR_ANGLES.map((deg, i) => {
          const rad = (deg * Math.PI) / 180;
          const dist = isHeavy ? 72 + (i % 2) * 18 : 50 + (i % 2) * 12;
          const style: CSSProperties = {
            ['--sx' as string]: `${(Math.cos(rad) * dist).toFixed(1)}px`,
            ['--sy' as string]: `${(Math.sin(rad) * dist * 0.86).toFixed(1)}px`,
            ['--s-rot' as string]: `${deg + 140}deg`,
            animationDelay: `${i * 22}ms`,
          };
          return (
            <svg
              key={`s-${i}`}
              className="burst-star"
              style={style}
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path d="M12 1.5l2.8 6.9 7.2.6-5.5 4.8 1.7 7.1L12 17.1 5.8 20.9l1.7-7.1L2 9l7.2-.6L12 1.5z" />
            </svg>
          );
        })}
    </div>
  );
}

export function ComicCallout({ callout }: { callout: ComicCalloutEvent }) {
  return (
    <div key={callout.id} className={`comic-callout tone-${callout.tone}`} aria-live="polite">
      <span className="comic-callout-text" data-text={callout.text}>
        {callout.text}
      </span>
      {callout.sub && <small className="comic-callout-sub">{callout.sub}</small>}
    </div>
  );
}

export function AmbientMotes() {
  const motes = [
    { left: '12%', top: '24%', size: 4, delay: '0s', dur: '7.2s' },
    { left: '28%', top: '16%', size: 3, delay: '-2.1s', dur: '8.5s' },
    { left: '72%', top: '20%', size: 4, delay: '-1.3s', dur: '6.8s' },
    { left: '86%', top: '34%', size: 3, delay: '-4.2s', dur: '9.1s' },
    { left: '18%', top: '52%', size: 3, delay: '-3.0s', dur: '7.8s' },
    { left: '82%', top: '58%', size: 4, delay: '-5.1s', dur: '8.2s' },
  ];
  return (
    <div className="ambient-motes" aria-hidden="true">
      {motes.map((m, i) => (
        <span
          key={i}
          className="ambient-mote"
          style={{
            left: m.left,
            top: m.top,
            width: `${m.size}px`,
            height: `${m.size}px`,
            animationDelay: m.delay,
            animationDuration: m.dur,
          }}
        />
      ))}
    </div>
  );
}
