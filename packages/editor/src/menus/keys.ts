/** Platform-aware shortcut labels. */
export function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** Format "Mod+Shift+Z" as "⌘⇧Z" on macOS or "Ctrl+Shift+Z" elsewhere. */
export function keyLabel(combo: string): string {
  const mac = isMac();
  return combo
    .split('+')
    .map((k) => {
      if (k === 'Mod') return mac ? '⌘' : 'Ctrl';
      if (k === 'Shift') return mac ? '⇧' : 'Shift';
      if (k === 'Alt') return mac ? '⌥' : 'Alt';
      if (k === 'Ctrl') return mac ? '⌃' : 'Ctrl';
      return k;
    })
    .join(mac ? '' : '+');
}

/** Whether a keyboard event matches a combo like "Mod+Shift+G". */
export function matches(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.split('+');
  const key = parts[parts.length - 1]!;
  const mod = parts.includes('Mod');
  const shift = parts.includes('Shift');
  const alt = parts.includes('Alt');
  const modPressed = isMac() ? e.metaKey : e.ctrlKey;
  if (mod !== modPressed) return false;
  if (shift !== e.shiftKey) return false;
  if (alt !== e.altKey) return false;
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (key.length === 1) return k === key.toUpperCase() || e.code === `Key${key.toUpperCase()}` || e.code === `Digit${key}`;
  return k === key || e.code === key;
}
