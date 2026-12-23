// When a picture was made, against the year on the map.

/** A picture made further than this from the year on the map says so before anything else. */
export const NEAR = 25;

/** `made` is the maker's year as curation/licences.json has it: `1657`, `ca. 1780`, `1788 or later, date uncertain`. */
export function otherTime(made: string, year: number): string | null {
  const [, about, when, rest] = /^(ca\. )?(\d{4})(.*)$/.exec(made) ?? [];
  if (!when || Math.abs(Number(when) - year) <= NEAR) return null;
  return `Made ${about ? 'about' : 'in'} ${when}${rest}, not in ${year}.`;
}
