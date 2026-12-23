// What the map says in words: in the note beside the pointer, to a screen reader, and on the cards.
import type { PeopleMark, PeoplePart } from '../marks.ts';
import { number } from './dom.ts';
import { undividedOf } from './marks.ts';

const GROUPS: Record<string, string> = {
  african_enslaved: 'enslaved people', african_free: 'free people of colour', african_all: 'Black people, enslaved and free,', mixed: 'people of mixed descent',
  european: 'white people', indigenous: 'Native people', other: 'others', total: 'people',
};
const COUNTED: Record<string, string> = { fighting_men: 'fighting men', households: 'households', tributaries: 'people on tax lists' };

export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** `405,564`, `about 20,000` for an estimate, `20 to 30` for a range. */
export function amountOf({ low, high, value, kind }: Pick<PeoplePart, 'low' | 'high' | 'value' | 'kind'>): string {
  if (low !== high) return `${number(Math.round(low))} to ${number(Math.round(high))}`;
  return `${kind === 'counted' ? '' : 'about '}${number(Math.round(value ?? low))}`;
}

/** `405,564 enslaved people` or `Native people: 20 to 30 households`. */
export function groupOf(part: PeoplePart): string {
  const who = GROUPS[part.group] ?? part.group;
  if (part.basis === 'people') return `${amountOf(part)} ${who}`;
  return `${amountOf(part)} ${COUNTED[part.basis] ?? part.unit}${part.group === 'total' ? '' : ` of ${who.replace(/ ?people$/, '') || who}`}`;
}

/** One sentence for the whole mark. */
export function livedOf(mark: PeopleMark | undefined): string {
  if (!mark) return '';
  const parts = [...mark.parts, ...(mark.total ? [mark.total] : [])];
  if (!parts.length) return mark.state === 'none' ? `${upper(mark.label)} of how many people lived here.` : `${upper(mark.label)}.`;
  const rest = undividedOf(mark);
  return `${parts.map(groupOf).join('; ')}${rest ? ` in all, ${amountOf(rest)} of them not divided in the record` : ''}. ${upper(mark.label)}.`;
}
