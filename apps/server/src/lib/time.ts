export const iso = (d: Date | string | null | undefined): string | null => (d == null ? null : new Date(d).toISOString());
export const isoNN = (d: Date | string): string => new Date(d).toISOString();
export const addMs = (d: Date, ms: number) => new Date(d.getTime() + ms);
export const addDays = (d: Date, days: number) => addMs(d, days * 86_400_000);
export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

/** Add calendar months/years (prepaid billing periods). */
export function addInterval(d: Date, interval: 'month' | 'year', count = 1): Date {
  const out = new Date(d);
  if (interval === 'year') out.setUTCFullYear(out.getUTCFullYear() + count);
  else {
    const day = out.getUTCDate();
    out.setUTCMonth(out.getUTCMonth() + count);
    // Clamp e.g. Jan 31 + 1 month to the last day of February.
    if (out.getUTCDate() < day) out.setUTCDate(0);
  }
  return out;
}
