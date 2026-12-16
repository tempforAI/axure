import { Link } from 'react-router-dom';

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="pw-logo-mark">
      <defs>
        <linearGradient id="pw-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3370ff" />
          <stop offset="1" stopColor="#7b5cff" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#pw-logo-g)" />
      <rect x="15" y="15" width="22" height="22" rx="5" fill="#fff" opacity=".95" />
      <rect x="27" y="27" width="22" height="22" rx="5" fill="none" stroke="#fff" strokeWidth="4" />
    </svg>
  );
}

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="pw-logo" aria-label="Prototyle">
      <LogoMark />
      <span>Prototyle</span>
    </Link>
  );
}
