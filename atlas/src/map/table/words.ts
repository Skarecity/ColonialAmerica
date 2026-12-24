// What the map says in words: in the note beside the pointer, to a screen reader, and on the cards.
import type { PeopleMark, PeoplePart } from '../marks.ts';
import { number } from './dom.ts';
import { undividedOf } from './marks.ts';
import { upTo } from '../../model/rules.ts';

const GROUPS: Record<string, string> = {
  african_enslaved: 'enslaved people', african_free: 'free people of colour', african_all: 'Black people, enslaved and free', mixed: 'people of mixed descent',
  european: 'white people', indigenous: 'Native people', other: 'others', total: 'people',
};
/** Fighting men, households and people on a tax list, for each group in the words that go with them. */
const COUNTED: Record<string, (who: string | undefined, group: string) => string> = {
  fighting_men: (who, group) => ({ european: 'white fighting men', indigenous: 'Native fighting men', african_free: 'free fighting men of colour' })[group] ?? `fighting men${who ? ` among ${who}` : ''}`,
  households: (who, group) => ({ european: 'white households', indigenous: 'Native households' })[group] ?? `households${who ? ` of ${who}` : ''}`,
  tributaries: (who) => (who ? `${who} on tax lists` : 'people on tax lists'),
};

export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** `405,564`, `about 20,000` for an estimate, `20 to 30` for a range, `at most 95,000` for a limit. */
export function amountOf({ low, high, value, kind, limit }: Pick<PeoplePart, 'low' | 'high' | 'value' | 'kind' | 'limit'>): string {
  if (low !== high) return upTo({ limit }, `${number(Math.round(low))} to ${number(Math.round(high))}`);
  if (limit) return upTo({ limit }, number(Math.round(value ?? low)));
  return `${kind === 'counted' ? '' : 'about '}${number(Math.round(value ?? low))}`;
}

/** `405,564 enslaved people` or `20 to 30 Native households`. */
export function groupOf(part: PeoplePart): string {
  const who = GROUPS[part.group] ?? part.group;
  if (part.basis === 'people') return `${amountOf(part)} ${who}`;
  return `${amountOf(part)} ${COUNTED[part.basis]?.(part.group === 'total' ? undefined : who, part.group) ?? part.unit}`;
}

/** One sentence for the whole mark. */
export function livedOf(mark: PeopleMark | undefined): string {
  if (!mark) return '';
  const parts = [...mark.parts, ...(mark.total ? [mark.total] : [])];
  if (!parts.length) return mark.state === 'none' ? `${upper(mark.label)} of how many people lived here.` : `${upper(mark.label)}.`;
  const rest = undividedOf(mark);
  const more = !rest ? '' : mark.parts.some(({ basis, year }) => basis === 'people' && year !== rest.year)
    ? ` in all, of another year, which leaves ${amountOf(rest)} not divided in these records` : ` in all, ${amountOf(rest)} of them not divided in the record`;
  // Where the numbers do not all count the same part of the place, each says for itself whom it leaves out: the 1,300 free people of the Maroon towns of Jamaica are not
  // the 10,000 of the rest of the island. The label has then no more to say of it.
  const each = new Set(parts.map(({ scope }) => scope)).size > 1;
  const told = each ? parts.reduce((label, { scope }) => (scope ? label.replaceAll(`, ${scope}`, '') : label), mark.label.replaceAll(', not everyone', '')) : mark.label;
  return `${parts.map((part) => groupOf(part) + (each && part.scope ? ` (${part.scope})` : '')).join('; ')}${more}. ${upper(told)}.`;
}
