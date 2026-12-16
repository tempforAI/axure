import { icons, Square, type LucideIcon, type LucideProps } from 'lucide-react';
import { iconSvg } from '@prototyle/runtime';

const ALIASES: Record<string, string> = {
  ChevronDownSquare: 'SquareChevronDown',
  SquareCheck: 'SquareCheckBig',
  SeparatorVertical: 'SeparatorVertical',
  SquareDashed: 'SquareDashed',
};

/** Lucide icon by name (as used in WIDGET_DEFINITIONS), with a fallback. */
export function lucideByName(name: string | undefined): LucideIcon {
  if (!name) return Square;
  const map = icons as Record<string, LucideIcon>;
  return map[name] ?? map[ALIASES[name] ?? ''] ?? Square;
}

export function NamedIcon({ name, ...rest }: { name: string | undefined } & LucideProps) {
  const I = lucideByName(name);
  return <I {...rest} />;
}

/** Runtime icon (the icon widget library), drawn from the runtime's own constant SVG bodies. */
export function RuntimeIcon({ name, size = 18 }: { name: string; size?: number }) {
  return <span className="pe-rt-icon" dangerouslySetInnerHTML={{ __html: iconSvg(name, { size, color: 'currentColor' }) }} />;
}
