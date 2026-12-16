/** The Prototyle mark: a rounded square holding an abstract "P" built from frames. */
export function AppMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="pd-mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4f7cff" />
          <stop offset="1" stopColor="#7a4dff" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#pd-mark-bg)" />
      <rect x="19" y="14" width="8" height="36" rx="3" fill="#fff" />
      <path d="M27 14h9a11 11 0 0 1 0 22h-9v-7h8.5a4 4 0 0 0 0-8H27z" fill="#fff" />
      <rect x="35" y="40" width="10" height="10" rx="2.5" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="3" />
    </svg>
  );
}
