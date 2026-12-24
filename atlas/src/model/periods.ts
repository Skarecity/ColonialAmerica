import type { Span } from './data.ts';

/**
 * The years that a printed period names: `1640s-1650s`, `c. 1650`, `Antigua, 1787`, `from 1661`, `17th-18th centuries`. It decides only
 * what comes first and what is fainter; the period itself is always printed. Null where it names no year.
 */
export function spanOf(period: string): Span | null {
  const found: Span[] = [];
  for (const [, digits, plural, short, century] of period.matchAll(/(\d{4})(s?)(?:[-–](\d{2})(?!\d))?|(\d{2})(?:st|nd|rd|th)\b/g)) {
    if (century) {
      found.push([(Number(century) - 1) * 100, Number(century) * 100 - 1]);
      continue;
    }
    const from = Number(digits);
    found.push([from, short ? Number(digits!.slice(0, 2) + short) : plural ? from + (from % 100 === 0 ? 99 : 9) : from]);
  }
  if (found.length === 0) return null;
  const about = /\bc\.|\babout\b/.test(period) ? 5 : 0;
  // Only `from` and `onward` say that a thing went on. `After 1750` does not say for how long.
  const open = /\bfrom\b|\bonward\b/.test(period);
  return [Math.min(...found.map(([from]) => from)) - about, open ? Infinity : Math.max(...found.map(([, to]) => to)) + about];
}
