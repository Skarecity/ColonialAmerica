// Who dealt with whom: which ties are drawn in a year, and where the parties and the lines go. No React here.
import type { FullCite, PageTie, PlaceFile } from '../../model/data.ts';
import type { Story, StoryFile } from '../types.ts';

export type Side = Story['actors'][number]['side'];
/** `side` is null where no page is written: we do not guess it from a name. */
export interface Party { id: string; label: string; side: Side | null }
/** One recorded tie, whoever it joins. `tie` is its own id, `who` the parties as the record names them. */
export interface Rec { tie: string; who: string[]; nature: string; from: number; to: number | null; warn?: string; cite: FullCite }
/** One line of the diagram. A record that a story joins to several pairs gives one bond for each: count records, never bonds. */
export interface Bond extends Rec { id: string; a: Party; b: Party }
export interface Relations {
  parties: Party[];
  bonds: Bond[];
  /**
   * Records with their years that are told in words, not drawn. Without a story: those naming more than two parties, because who
   * dealt with whom is then a judgement. With one: those of the place that the story does not join to its parties.
   */
  aside: Rec[];
  /** Records that a story names but whose years are not in our files. */
  undated: FullCite[];
}

export const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function gather(file: PlaceFile, story: StoryFile | null, nameOf: (id: string) => string): Relations {
  return story ? fromStory(file, story, nameOf) : fromFacts(file, nameOf);
}

function fromFacts(file: PlaceFile, nameOf: (id: string) => string): Relations {
  const parties = new Map<string, Party>();
  // "enslaved Africans" and "Enslaved Africans" are one party.
  const party = (words: string): Party => {
    const label = upper(nameOf(words));
    const known = parties.get(label) ?? { id: label, label, side: null };
    parties.set(label, known);
    return known;
  };
  const [bonds, aside]: [Bond[], Rec[]] = [[], []];
  for (const tie of file.ties) {
    if (tie.a === undefined || tie.b === undefined) aside.push(rec(tie, nameOf));
    else bonds.push(bond(rec(tie, nameOf), party(tie.a), party(tie.b)));
  }
  return { parties: [...parties.values()], bonds: inOrder(bonds), aside: inOrder(aside), undated: [] };
}

function fromStory(file: PlaceFile, story: StoryFile, nameOf: (id: string) => string): Relations {
  const parties = new Map(story.actors.map((actor) => [actor.id, actor satisfies Party]));
  // Many ties of a story stand in another dossier's file, so the story brings those records itself.
  const records = new Map([...file.ties, ...(story.records ?? [])].map((tie) => [tie.id, rec(tie, nameOf)]));
  const bonds: Bond[] = [];
  const undated = new Map<string, FullCite>();
  for (const { item, a, b } of story.ties) {
    const [tie, one, other] = [records.get(item), parties.get(a), parties.get(b)];
    if (tie && one && other && one !== other) bonds.push(bond(tie, one, other));
    else if (!tie && story.cites[item]) undated.set(item, story.cites[item]);
  }
  const drawn = new Set(bonds.map((b) => b.tie));
  const aside = [...records.values()].filter(({ tie }) => !drawn.has(tie));
  return { parties: story.actors, bonds: inOrder(bonds), aside: inOrder(aside), undated: [...undated.values()] };
}

function rec({ id: tie, parties, nature, yearFrom: from, yearTo: to, warn, cite }: PageTie, nameOf: (id: string) => string): Rec {
  return { tie, who: parties.map((words) => upper(nameOf(words))), nature, from, to, cite, ...(warn ? { warn } : {}) };
}
const bond = (record: Rec, a: Party, b: Party): Bond => ({ ...record, id: `${record.tie} ${a.id} ${b.id}`, a, b });
const inOrder = <T extends Rec>(list: T[]) => [...list].sort((x, y) => x.from - y.from || end(x) - end(y) || (x.tie < y.tie ? -1 : x.tie > y.tie ? 1 : 0));

/** The bonds of each record together, in their order. */
export function byRecord(bonds: Bond[]): Bond[][] {
  const records = new Map<string, Bond[]>();
  for (const b of bonds) records.set(b.tie, [...(records.get(b.tie) ?? []), b]);
  return [...records.values()];
}

/** Where no end is recorded, only the first year is certain. */
const end = (b: Rec) => b.to ?? b.from;
export const activeIn = <T extends Rec>(list: T[], year: number): T[] => list.filter((b) => b.from <= year && year <= end(b));

/**
 * Treaties whose years do not say how long an agreement was in force, read one by one: a demand for justice after a killing, and a free
 * community that made none before 1764.
 */
export const NOT_IN_FORCE = new Set(['taino_kalinago/rel/016', 'santo_domingo/rel/012']);
/** Whether a record's own years say that it was an agreement made before the year and still in force after it. */
const inForce = (b: Rec, year: number) => b.nature === 'treaty' && b.from < year && year < end(b) && !NOT_IN_FORCE.has(b.tie);

/** Records of a year under true headings: those of the year itself, agreements still in force, and the others by the year they began. `id` stays the same from year to year. */
export function headed(list: Rec[], year: number): { id: string; title: string; list: Rec[] }[] {
  const older = list.filter((b) => b.from !== year && !inForce(b, year));
  return [
    { id: 'of the year', title: `Records of ${year} that name several parties`, list: list.filter((b) => b.from === year) },
    { id: 'in force', title: `Agreements still in force in ${year}`, list: list.filter((b) => inForce(b, year)) },
    ...[...new Set(older.map((b) => b.from))].map((from) => ({ id: `from ${from}`, title: `Records from ${from} that name several parties`, list: older.filter((b) => b.from === from) })),
  ].filter((group) => group.list.length > 0);
}

export function yearsOf(b: Rec): string {
  if (b.to === null) return `${b.from}, no end recorded`;
  return b.from === b.to ? String(b.from) : `${b.from} to ${b.to}`;
}

/** How many records the year leaves out of the diagram, and when they were. Null if there are none. `among` narrows down which are counted. */
export function others(bonds: Bond[], year: number, among = ''): string | null {
  const records = byRecord(bonds).map(([first]) => first!);
  const groups = [['earlier', records.filter((b) => end(b) < year)], ['later', records.filter((b) => b.from > year)]] as const;
  const count = groups[0][1].length + groups[1][1].length;
  if (count === 0) return null;
  const parts = groups.filter(([, list]) => list.length > 0).map(([when, list]) => {
    const [first, last] = [Math.min(...list.map((b) => b.from)), Math.max(...list.map(end))];
    const how = list.length < count ? `${list.length} ${when}` : count > 1 ? `all ${when}` : when;
    return `${how}, ${list.length === 1 ? yearsOf(list[0]!) : first === last ? `in ${first}` : `between ${first} and ${last}`}`;
  });
  return `${count === 1 ? `One other tie${among} is` : `${count} other ties${among} are`} on record${count === 1 || parts.length > 1 ? ':' : ','} ${parts.join('; ')}.`;
}

/** The closest years, before and after, that have a tie and that the slider can reach. */
export function nearestYears(bonds: Rec[], year: number, first: number, last: number): number[] {
  const before = Math.max(...bonds.map(end).filter((y) => y < year && y >= first));
  const after = Math.min(...bonds.map((b) => b.from).filter((y) => y > year && y <= last));
  return [before, after].filter(Number.isFinite);
}

// ---- The drawing ------------------------------------------------------------------------------------------------------------------------

/** Height of one tie: its word, a target of at least 24 px, over its line. */
const LANE = 34;
const LINE = 17;
/** Space above and below a party's name. */
const PAD = 7;
/** Space above the heading of a second or third side. */
const HEAD_GAP = 8;

/** A party's name stands in the left or right column, and stays there in every year. */
export interface Spot { party: Party; column: 0 | 1; top: number; height: number }
export interface Frame {
  width: number;
  /** Width of a column of names. */
  names: number;
  /** Where the words of the ties stand, between the columns. */
  run: [from: number, to: number];
  spots: Map<string, Spot>;
  heads: { side: Side; column: 0 | 1; top: number }[];
  /** Given where every party is shown in every year. */
  height: number | null;
}

/** The fixed places of a page's parties, worked out from all its years at once. */
export function frame(relations: Relations, width: number): Frame {
  const names = Math.round(Math.min(230, width * .3));
  const half = Math.min(150, Math.max(92, width * .17)) / 2;
  const base = { width, names, run: [width / 2 - half, width / 2 + half] as [number, number] };
  return relations.parties.every((p) => p.side !== null) ? { ...base, ...bySide(relations, names) } : { ...base, ...byTurns(relations, names) };
}

/** Lines a text takes in a column, a little on the safe side: nothing is measured, so a page reads the same before it is drawn. */
function tall(text: string, names: number): number {
  const room = Math.max(8, Math.floor((names - 14) / 7.1));
  let [lines, used] = [1, 0];
  for (const word of text.split(/\s+/)) {
    if (used > 0 && used + 1 + word.length > room) { lines++; used = 0; }
    used += (used > 0 ? 1 : 0) + word.length;
    while (used > room) { lines++; used -= room; }
  }
  return lines * LINE;
}

export const SIDES: Record<Side, string> = { native: 'Native people', african: 'Black people', mixed: 'Of mixed origin', european: 'Europeans', crown: 'Crown' };
const LEFT: Side[] = ['native', 'african', 'mixed'];
const RIGHT: Side[] = ['european', 'crown'];

/** With a story: Native and Black people on the left, Europeans on the right. Every party is there in every year. */
function bySide({ parties, bonds }: Relations, names: number): Pick<Frame, 'spots' | 'heads' | 'height'> {
  const inTurn = [...LEFT, ...RIGHT].flatMap((side) => parties.filter((p) => p.side === side));
  const left = inTurn.filter((p) => LEFT.includes(p.side!)).length;
  // Where all stand on one side, half of them cross over.
  const split = left === 0 || left === inTurn.length ? Math.ceil(inTurn.length / 2) : left;
  const columns = [inTurn.slice(0, split), inTurn.slice(split)].map((list) => {
    const rows: { side: Side; party?: Party; height: number }[] = [];
    for (const party of list) {
      const side = party.side!;
      if (rows.at(-1)?.side !== side) rows.push({ side, height: tall(`-- ${SIDES[side]}`, names) + PAD + (rows.length ? HEAD_GAP : 0) });
      rows.push({ side, party, height: tall(party.label, names) + 2 * PAD });
    }
    return { rows, height: rows.reduce((sum, row) => sum + row.height, 0) };
  });

  const busiest = Math.max(0, ...bonds.map((b) => activeIn(bonds, b.from).length));
  const height = Math.max(busiest * LANE + 8, ...columns.map((c) => c.height));
  const [spots, heads]: [Frame['spots'], Frame['heads']] = [new Map(), []];
  columns.forEach(({ rows, height: own }, i) => {
    const column = i as 0 | 1;
    const gap = Math.min(14, (height - own) / Math.max(1, rows.length));
    let top = 0;
    for (const { side, party, height: tallness } of rows) {
      if (party) spots.set(party.id, { party, column, top, height: tallness });
      else heads.push({ side, column, top: top + (top ? HEAD_GAP : 0) });
      top += tallness + (party ? gap : 0);
    }
  });
  return { spots, heads, height };
}

/**
 * Without a story a place may have fifty parties, few of them in any one year. Each still has one fixed place, but parties whose
 * years never meet may use the same one, so a year shows at most a handful.
 */
function byTurns({ parties, bonds }: Relations, names: number): Pick<Frame, 'spots' | 'heads' | 'height'> {
  const column = new Map<string, 0 | 1>();
  for (const { a, b } of bonds) {
    const [atA, atB] = [column.get(a.id), column.get(b.id)];
    if (atA === undefined) column.set(a.id, atB === undefined ? 0 : atB === 0 ? 1 : 0);
    if (atB === undefined) column.set(b.id, column.get(a.id) === 0 ? 1 : 0);
  }
  const years = new Map(parties.map((p) => [p.id, bonds.filter((b) => b.a === p || b.b === p)]));
  const meet = (p: Party, q: Party) => years.get(p.id)!.some((x) => years.get(q.id)!.some((y) => x.from <= end(y) && y.from <= end(x)));
  const spots: Frame['spots'] = new Map();
  for (const side of [0, 1] as const) {
    const places: Party[][] = [];
    for (const party of parties.filter((p) => column.get(p.id) === side).sort((p, q) => years.get(p.id)![0]!.from - years.get(q.id)![0]!.from)) {
      const free = places.find((taken) => taken.every((other) => !meet(party, other)));
      if (free) free.push(party);
      else places.push([party]);
    }
    let top = 0;
    for (const sharing of places) {
      const height = Math.max(...sharing.map((p) => tall(p.label, names))) + 2 * PAD;
      for (const party of sharing) spots.set(party.id, { party, column: side, top, height });
      top += height;
    }
  }
  return { spots, heads: [], height: null };
}

/** One tie as drawn: its word stands on `y`, the line under it, and `ends` run from the line to the two names. */
export interface Drawn { bond: Bond; y: number; run: string; ends: [string, string] }

export function draw(f: Frame, bonds: Bond[]): { height: number; drawn: Drawn[] } {
  const middle = (p: Party) => { const { top, height } = f.spots.get(p.id)!; return top + height / 2; };
  const bottom = Math.max(0, ...bonds.flatMap((b) => [b.a, b.b]).map((p) => { const { top, height } = f.spots.get(p.id)!; return top + height; }));
  const height = Math.max(f.height ?? bottom, bonds.length * LANE + 8);

  // Each word stands midway between its two parties, or as near as the other words let it.
  const sorted = [...bonds].sort((x, y) => middle(x.a) + middle(x.b) - middle(y.a) - middle(y.b));
  const ys: number[] = [];
  sorted.forEach((b, i) => ys.push(Math.max((middle(b.a) + middle(b.b)) / 2 + 9, (ys[i - 1] ?? -6) + LANE)));
  for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i]!, (ys[i + 1] ?? height + LANE - 6) - LANE);

  const [x1, x2] = f.run;
  // Several lines that reach one name arrive side by side, not on top of each other.
  const port = (p: Party, i: number) => {
    const mine = sorted.flatMap((b, j) => (b.a === p || b.b === p ? [j] : []));
    const step = Math.min(8, (f.spots.get(p.id)!.height - 8) / mine.length);
    return middle(p) + (mine.indexOf(i) - (mine.length - 1) / 2) * step;
  };
  const reach = (p: Party, i: number) => {
    const onLeft = f.spots.get(p.id)!.column === 0;
    const [from, to] = onLeft ? [f.names, x1] : [f.width - f.names, x2];
    const [start, y, bend] = [port(p, i), ys[i]!, (from + to) / 2];
    return `M${r(from)} ${r(start)}C${r(bend)} ${r(start)} ${r(bend)} ${r(y)} ${r(to)} ${r(y)}`;
  };
  const drawn = sorted.map((b, i): Drawn => ({
    bond: b, y: ys[i]!, ends: [reach(b.a, i), reach(b.b, i)],
    run: b.nature === 'war' ? zigzag(x1, x2, ys[i]!) : `M${r(x1)} ${r(ys[i]!)}H${r(x2)}`,
  }));
  return { height, drawn };
}

function zigzag(from: number, to: number, y: number): string {
  const teeth = Math.round((to - from) / 5);
  const at = (i: number) => `${r(from + ((to - from) * i) / teeth)} ${r(i === 0 || i === teeth ? y : y + (i % 2 ? 3 : -3))}`;
  return `M${Array.from({ length: teeth + 1 }, (_, i) => at(i)).join('L')}`;
}
const r = (n: number) => Math.round(n * 10) / 10;
