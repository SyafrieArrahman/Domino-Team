import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 18, className = '', children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`ui-icon ${className}`.trim()}
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function IconVolumeOn(props: IconProps) {
  return (
    <Svg {...props}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" fillOpacity="0.18" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </Svg>
  );
}

export function IconVolumeOff(props: IconProps) {
  return (
    <Svg {...props}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" fillOpacity="0.14" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </Svg>
  );
}

export function IconGear(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3" fill="currentColor" fillOpacity="0.16" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 .99-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51.99H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </Svg>
  );
}

export function IconSun(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="4" fill="currentColor" fillOpacity="0.22" />
      <line x1="12" y1="2.5" x2="12" y2="5" />
      <line x1="12" y1="19" x2="12" y2="21.5" />
      <line x1="4.93" y1="4.93" x2="6.7" y2="6.7" />
      <line x1="17.3" y1="17.3" x2="19.07" y2="19.07" />
      <line x1="2.5" y1="12" x2="5" y2="12" />
      <line x1="19" y1="12" x2="21.5" y2="12" />
      <line x1="4.93" y1="19.07" x2="6.7" y2="17.3" />
      <line x1="17.3" y1="6.7" x2="19.07" y2="4.93" />
    </Svg>
  );
}

export function IconMoon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20.2 14.4A8.5 8.5 0 0 1 9.6 3.8a8.5 8.5 0 1 0 10.6 10.6z" fill="currentColor" fillOpacity="0.2" />
    </Svg>
  );
}

export function IconCup(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M17 8h1.5a2.5 2.5 0 0 1 0 5H17" />
      <path d="M5 8h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5V8z" fill="currentColor" fillOpacity="0.16" />
      <line x1="4" y1="21" x2="18" y2="21" />
      <path d="M8.5 3.5c-.6.9.6 1.6 0 2.5" />
      <path d="M12.5 3.5c-.6.9.6 1.6 0 2.5" />
    </Svg>
  );
}

export function IconSwatch(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="4" width="16" height="16" rx="4" fill="currentColor" fillOpacity="0.18" />
      <rect x="8.5" y="8.5" width="7" height="7" rx="1.5" />
    </Svg>
  );
}

export function IconSort(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M7 4v16" />
      <path d="M3.5 7.5 7 4l3.5 3.5" />
      <path d="M17 20V4" />
      <path d="M13.5 16.5 17 20l3.5-3.5" />
    </Svg>
  );
}

export function IconZoomIn(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="6.5" fill="currentColor" fillOpacity="0.12" />
      <line x1="16" y1="16" x2="21" y2="21" />
      <line x1="11" y1="8.2" x2="11" y2="13.8" />
      <line x1="8.2" y1="11" x2="13.8" y2="11" />
    </Svg>
  );
}

export function IconEye(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12z" fill="currentColor" fillOpacity="0.14" />
      <circle cx="12" cy="12" r="2.8" fill="currentColor" />
    </Svg>
  );
}

export function IconSlam(props: IconProps) {
  return (
    <Svg {...props}>
      <polygon
        points="13 2 4.5 13 11 13 10 22 19.5 10.5 13 10.5 13 2"
        fill="currentColor"
        fillOpacity="0.28"
      />
    </Svg>
  );
}

export function IconChat(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M21 11.5a7.5 7.5 0 0 1-7.5 7.5H8l-5 3v-5.5A7.5 7.5 0 0 1 10.5 4h3A7.5 7.5 0 0 1 21 11.5z"
        fill="currentColor"
        fillOpacity="0.16"
      />
      <circle cx="9.2" cy="11.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="11.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="15.8" cy="11.5" r="0.9" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconRefresh(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 11a8 8 0 1 0 2 5.3" />
      <polyline points="20 4 20 11 13 11" />
    </Svg>
  );
}

export function IconChevronLeft(props: IconProps) {
  return (
    <Svg {...props} strokeWidth={2.6}>
      <polyline points="15 5 8 12 15 19" />
    </Svg>
  );
}

export function IconChevronRight(props: IconProps) {
  return (
    <Svg {...props} strokeWidth={2.6}>
      <polyline points="9 5 16 12 9 19" />
    </Svg>
  );
}

export function IconStar(props: IconProps) {
  return (
    <Svg {...props} strokeWidth={1.6}>
      <polygon
        points="12 2.8 14.9 8.7 21.4 9.6 16.7 14.2 17.8 20.6 12 17.6 6.2 20.6 7.3 14.2 2.6 9.6 9.1 8.7 12 2.8"
        fill="currentColor"
      />
    </Svg>
  );
}

export function IconTeamShield(props: IconProps) {
  return (
    <Svg {...props} strokeWidth={2}>
      <path
        d="M12 3l7.5 3v5.6c0 4.6-3.2 8.4-7.5 9.4-4.3-1-7.5-4.8-7.5-9.4V6L12 3z"
        fill="currentColor"
        fillOpacity="0.28"
      />
      <circle cx="12" cy="11.2" r="2.2" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconTeamRival(props: IconProps) {
  return (
    <Svg {...props} strokeWidth={2}>
      <polygon
        points="12 3 19.5 7.5 19.5 16.5 12 21 4.5 16.5 4.5 7.5 12 3"
        fill="currentColor"
        fillOpacity="0.26"
      />
      <path d="M9.5 12l2.5-2.5 2.5 2.5-2.5 2.5z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconDominoMark(props: IconProps) {
  return (
    <Svg {...props} strokeWidth={1.8}>
      <rect x="7" y="3" width="10" height="18" rx="2.5" fill="currentColor" fillOpacity="0.14" />
      <line x1="7" y1="12" x2="17" y2="12" />
      <circle cx="12" cy="7.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="10" cy="15.2" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="14" cy="17.8" r="1.1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconLeaf(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M5 19c0-8 5.5-14 14-14 0 8.5-6 14-14 14z"
        fill="currentColor"
        fillOpacity="0.2"
      />
      <path d="M5 19c3.5-3.5 7-7 11-11" />
    </Svg>
  );
}

export function IconUser(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8.2" r="3.8" fill="currentColor" fillOpacity="0.18" />
      <path d="M4.8 19.5c.8-3.6 3.7-5.7 7.2-5.7s6.4 2.1 7.2 5.7" />
    </Svg>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <Svg {...props} strokeWidth={2.8}>
      <polyline points="20 6 9 17 4 12" />
    </Svg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <Svg {...props} strokeWidth={2.4}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </Svg>
  );
}
