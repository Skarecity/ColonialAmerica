// Checks the page texts in curation/pages against the dossiers they cite. Each fault says which line and which number.
// The small wrong pages further down prove that each rule bites.
//
// A number may be written in digits or in words. It must stand in a passage that the line itself cites: in its text, evidence, note,
// value or years. What a dossier marks as recalled from memory (a whole item, or its `recalled_part`) does not count, nor do the page
// numbers of the books it names.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile } from '../../pipeline/compile.ts';
import { load } from '../../pipeline/load.ts';
import { citedBy, compileStories, print, readStories } from '../../pipeline/stories.ts';
import type { FullCite } from '../../src/model/data.ts';
import type { Story } from '../../src/pages/types.ts';

const root = join(import.meta.dirname, '../../..');
const folder = join(root, 'curation/pages');
const FIRST = 1492;
const LAST = 1804;

// ---- Numbers in a text -----------------------------------------------------------------------------------------------------------------

type About = 'near' | 'below' | 'above';
interface Said {
  /** The words as they stand. */
  words: string;
  value: number;
  /** `span`: a decade or a century, from `value` to `to`. `share`: a fraction such as two thirds. */
  kind: 'count' | 'year' | 'span' | 'share';
  to?: number;
  percent?: true;
  /** A bare 1500 that reads as an amount, as in `1500 hommes`, and may be no year. */
  amount?: true;
  /** Written in digits: then one and two are checked as well. */
  digits?: true;
  about?: About;
  /** `after 1750` says the same as `from 1751`, and `before 1651` as `to 1650`: the year beside this one. */
  beside?: number;
}

const listed = (words: string, start: number, step = 1): [string, number][] => words.split(' ').map((word, i) => [word, start + i * step]);
const SMALL = new Map([
  ...listed('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen', 1),
  ...listed('twenty thirty forty fifty sixty seventy eighty ninety', 20, 10),
]);
const SCALE = new Map([['dozen', 12], ['score', 20], ['hundred', 100], ['thousand', 1e3], ['million', 1e6], ['billion', 1e9]]);
const WHOLE = new Map([['threescore', 60], ['fourscore', 80], ['triple', 3], ['tripled', 3], ['treble', 3], ['trebled', 3], ['quadruple', 4], ['quadrupled', 4],
  ['thrice', 3], ['tripling', 3], ['trebling', 3], ['quadrupling', 4]]);
const ORDINAL = new Map([
  ...listed('first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth', 1),
  ...listed('twentieth thirtieth fortieth fiftieth sixtieth seventieth eightieth ninetieth hundredth', 20, 10),
]);
/** Names that hold a number but count nothing. */
const NAMES = /\b(?:(?:Seven|Nine|Ten|Twelve|Thirty|Eighty|Hundred) Years['’]? (?:War|Truce|Peace)|(?:Five|Six) Nations|Thirteen Colonies|Hundred Associates)\b/gi;
const ITEM_ID = /\b(?:[a-z_]+\/)?(?:obs|flw|evt|rel|eco|life|quo|moc)\/\d{3}\b/g;
const TOKEN = /(?<!\d)\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|(?<!\d)\d{1,3}(?:\.\d{3})+(?!\d)|\d+(?:\.\d+)?|\p{L}+|[^\s\p{L}\d]/gu;

const MONEY = String.raw`\s*[£$]?\s*$`;
const NEAR = new RegExp(String.raw`(?:\b(?:about|around|roughly|approximately|some|close to|near|circa|c\.|ca\.|perhaps|maybe|probably))${MONEY}`, 'i');
const BELOW = new RegExp(String.raw`\b(?:nearly|almost|under|fewer than|less than|below|not quite|up to|close on)${MONEY}`, 'i');
const DATED = /\b(?:in|en|an|ann[eé]e|anno|a[nñ]o|the|le|la|el|of|de|del|du|to|by|from|since|until|till|year|after|before|and|et|y|between|january|february|march|april|may|june|july|august|september|october|november|december)\s*$/i;
const ABOVE = new RegExp(String.raw`\b(?:more than|over|above|at least|upwards of|no fewer than|no less than)${MONEY}`, 'i');

function numbersIn(raw: string): Said[] {
  const text = raw.replace(ITEM_ID, ' ').replace(NAMES, (name) => ' '.repeat(name.length)).replace(/[–—−]/g, '-').replace(/’/g, "'")
    .replace(/(\d)\s?([½¼¾])/g, (_, n: string, f: string) => n + { '½': '.5', '¼': '.25', '¾': '.75' }[f]).replace(/½/g, '1/2').replace(/¼/g, '1/4').replace(/¾/g, '3/4');
  const tokens = [...text.matchAll(TOKEN)].map((match) => ({ text: match[0].toLowerCase(), at: match.index, end: match.index + match[0].length }));
  const word = (i: number): string => tokens[i]?.text ?? '';
  const touches = (i: number): boolean => tokens[i] !== undefined && tokens[i]?.at === tokens[i - 1]?.end;
  const isDigits = (i: number): boolean => /^\d/.test(word(i));
  const pastHyphen = (i: number): number => (word(i) === '-' ? i + 1 : i);
  const scaleAt = (i: number): number | undefined => SCALE.get(word(i)) ?? SCALE.get(word(i).replace(/s$/, ''));

  const isPercent = (i: number): boolean => word(i) === '%' || word(i) === 'percent' || (/^(per|pour|por)$/.test(word(i)) && /^(cent|centum|ciento|cento)$/.test(word(i + 1)));
  /** `a third` is a part in `a third of them`, `a third were lost` and `fell by a third`, and an ordinal in `a third voyage`. `a quarter` is always a part. */
  const isPart = (i: number, under: number, part: number): boolean => {
    const next = word(under + 1);
    if (word(under).endsWith('s') || !/^an?$/.test(word(i)) || next === 'of') return true;
    if (part === 4) return next !== '-';
    return /^(were|was|are|is|had|have|has|died|did|went|came|fled|lived|worked|survived|could|more|less|as|cheaper|smaller|higher)$/.test(next)
      || /^(about|nearly|almost|over|than|only|roughly|around|under|fully|good|perhaps|least|most)$/.test(word(i - 1))
      || (/^(by|of|lost|to)$/.test(word(i - 1)) && /^([.,;:)]|in|to|or|and|)$/.test(next));
  };

  /** `seventeenth` in `the seventeenth and early eighteenth centuries`. */
  const isCentury = (after: number): boolean => {
    for (let i = after; i < after + 7; i += 1) {
      if (word(i).startsWith('centur')) return true;
      if (!/^(and|to|or|-|early|late|later|mid|the|st|nd|rd|th|\d{1,2})$/.test(word(i)) && !ORDINAL.has(word(i))) return false;
    }
    return false;
  };

  interface Read { value: number; next: number; scale: number; digits?: true; year?: true }

  /** `and a half` after a number, with or without a further `million`. */
  const withHalf = (read: Read): Read => {
    if (word(read.next) !== 'and' || word(read.next + 1) !== 'a' || word(read.next + 2) !== 'half') return read;
    const further = SCALE.get(word(read.next + 3));
    if (further !== undefined) return { ...read, value: (read.value + 0.5) * further, scale: further, next: read.next + 4 };
    return { ...read, value: read.value + 0.5 * (read.scale >= 1000 ? read.scale : 1), next: read.next + 3 };
  };

  const digitsAt = (i: number): Read => {
    const said = word(i);
    let value = Number(/^\d{1,3}(\.\d{3})+$/.test(said) ? said.replaceAll('.', '') : said.replaceAll(',', ''));
    let next = i + 1;
    let scale = 1;
    for (let k = pastHyphen(next); SCALE.has(word(k)) || (SCALE.has(word(k).slice(0, -1)) && word(k).endsWith('s')); k = pastHyphen(next)) {
      scale = scaleAt(k) ?? 1;
      value = Math.round(value * scale * 1000) / 1000;
      next = k + 1;
    }
    return withHalf({ value, next, scale, digits: true, ...(scale === 1 && /^\d{4}$/.test(said) && value >= 1400 && value <= 2100 ? { year: true } : {}) });
  };

  const wordsAt = (i: number): Read | null => {
    if (word(i) === 'half' && /^an?$/.test(word(i + 1)) && SCALE.has(word(i + 2))) return { value: 0.5 * (scaleAt(i + 2) ?? 0), next: i + 3, scale: scaleAt(i + 2) ?? 1 };
    const whole = WHOLE.get(word(i));
    if (whole !== undefined) {
      const more = word(i + 1) === 'and' ? SMALL.get(word(i + 2)) : undefined;
      return whole >= 60 && more !== undefined ? { value: whole + more, next: i + 3, scale: 1 } : { value: whole, next: i + 1, scale: 1 };
    }
    const folded = word(i).endsWith('fold') ? SMALL.get(word(i).slice(0, -4)) ?? SCALE.get(word(i).slice(0, -4)) : undefined;
    if (folded !== undefined) return { value: folded, next: i + 1, scale: 1 };
    let [total, current, scale, next] = [0, 0, 1, i];
    let last: 'none' | 'article' | 'tens' | 'unit' | 'scale' = 'none';
    if (/^an?$/.test(word(i)) && SCALE.has(word(i + 1))) [last, next, current] = ['article', i + 1, 1];
    for (;;) {
      const joined: number = last === 'scale' && word(next) === 'and' ? next + 1 : last === 'none' ? next : pastHyphen(next);
      const small = SMALL.get(word(joined));
      const times: number | undefined = SCALE.get(word(joined)) ?? (last === 'unit' ? scaleAt(joined) : undefined);
      if (small !== undefined && (last === 'none' || last === 'scale' || (last === 'tens' && small < 10))) {
        // `between a hundred and two hundred` is two numbers.
        if (joined !== next && last === 'scale' && word(next) === 'and' && (scaleAt(pastHyphen(joined + 1)) ?? 0) >= scale) break;
        current += small;
        last = small >= 20 ? 'tens' : 'unit';
      } else if (times !== undefined && last !== 'none') {
        if (last === 'scale' && times < 1000) break;
        if (times >= 1000) [total, current] = [total + (current || 1) * times, 0];
        else current = (current || 1) * times;
        [last, scale] = ['scale', times];
      } else break;
      next = joined + 1;
    }
    if (next > i && last !== 'article') return withHalf({ value: total + current, next, scale: last === 'scale' ? scale : 1 });
    // `in every hundred` is a number; `several hundred` and `hundreds` are not.
    const bare = /^(hundred|thousand|million)$/.test(word(i)) && !/^(several|few|many|couple|of|some)$/.test(word(i - 1)) ? SCALE.get(word(i)) : undefined;
    return bare === undefined ? null : { value: bare, next: i + 1, scale: 1 };
  };

  const readAt = (i: number): Read | null => (isDigits(i) ? digitsAt(i) : wordsAt(i));

  const found: Said[] = [];
  const add = (from: number, next: number, said: Omit<Said, 'words' | 'about'>, earlier?: Said): Said => {
    const [start, end] = [tokens[from]?.at ?? 0, tokens[next - 1]?.end ?? 0];
    const [before, after] = [text.slice(Math.max(0, start - 24), start), text.slice(end, end + 20)];
    const about = /^\s*(or so|or thereabouts)\b/.test(after) || NEAR.test(before) ? 'near' : BELOW.test(before) || /^\s*or (fewer|less)\b/.test(after) ? 'below'
      : ABOVE.test(before) || /^\s*or more\b/.test(after) ? 'above' : earlier?.about;
    const one: Said = { words: text.slice(start, end), ...said, ...(about ? { about } : {}) };
    found.push(one);
    return one;
  };

  let earlier: { said: Said; next: number } | undefined;
  for (let i = 0; i < tokens.length;) {
    // The first of two numbers lends its `about` to the second: `about 4,000 to 5,000`.
    const lent = earlier && i === earlier.next + 1 && /^(to|or|and|-)$/.test(word(i - 1)) ? earlier.said : undefined;

    // A fraction: 2/3, a third of, two thirds, three quarters.
    if (/^\d{1,2}$/.test(word(i)) && word(i + 1) === '/' && /^\d{1,2}$/.test(word(i + 2)) && Number(word(i)) < Number(word(i + 2))) {
      add(i, i + 3, { kind: 'share', value: Number(word(i)) / Number(word(i + 2)) }, lent);
      i += 3;
      continue;
    }
    const top = /^an?$/.test(word(i)) ? 1 : (SMALL.get(word(i)) ?? (/^\d{1,2}$/.test(word(i)) ? Number(word(i)) : undefined));
    const under = pastHyphen(i + 1);
    const part = /^quarters?$/.test(word(under)) ? 4 : ORDINAL.get(word(under).replace(/s$/, ''));
    if (top !== undefined && top < 20 && part !== undefined && part > 2 && isPart(i, under, part)) {
      add(i, under + 1, { kind: 'share', value: top / part }, lent);
      i = under + 1;
      continue;
    }

    // The fourth, the twenty-first, the seventeenth century.
    const tens = (SMALL.get(word(i)) ?? 0) >= 20 && ORDINAL.has(word(under)) && (ORDINAL.get(word(under)) ?? 0) < 10 ? SMALL.get(word(i)) ?? 0 : 0;
    const place = tens > 0 ? under : i;
    const suffixed = /^\d{1,3}$/.test(word(i)) && touches(i + 1) && /^(st|nd|rd|th|d)$/.test(word(i + 1));
    const nth = suffixed ? Number(word(i)) : ORDINAL.has(word(place)) ? tens + (ORDINAL.get(word(place)) ?? 0) : undefined;
    if (nth !== undefined) {
      const next = (suffixed ? i + 1 : place) + 1;
      if (isCentury(next)) add(i, next, { kind: 'span', value: (nth - 1) * 100, to: nth * 100 }, lent);
      else if (suffixed || nth > 2) add(i, next, { kind: 'count', value: nth, ...(suffixed ? { digits: true } : {}) }, lent);
      i = next;
      continue;
    }

    const read = readAt(i);
    if (!read) {
      i += 1;
      continue;
    }
    let { next } = read;
    // The 1640s, the 1700s.
    const plural = touches(next) && word(next) === 's' ? next + 1 : touches(next) && word(next) === "'" && touches(next + 1) && word(next + 1) === 's' ? next + 2 : 0;
    // The 50s of `the 1640s and 50s`.
    const short = lent?.kind === 'span' && /^\d0$/.test(word(i));
    if ((read.year || short) && plural > 0 && read.value % 10 === 0) {
      const value = read.value + (short ? Math.floor((lent?.value ?? 0) / 100) * 100 : 0);
      earlier = { said: add(i, plural, { kind: 'span', value, to: value + (value % 100 === 0 && !short ? 99 : 9) }, lent), next: plural };
      i = plural;
      continue;
    }
    // 1647-50, 1791/92.
    if (read.year && /^[-/]$/.test(word(next)) && touches(next) && touches(next + 1) && /^\d{1,2}$/.test(word(next + 1))) {
      const size = 10 ** word(next + 1).length;
      const until = Math.floor(read.value / size) * size + Number(word(next + 1));
      if (until > read.value) {
        add(i, next, { kind: 'year', value: read.value, digits: true }, lent);
        add(i, next + 2, { kind: 'year', value: until, digits: true }, lent);
        i = next + 2;
        continue;
      }
    }
    // `four or five thousand` starts at four thousand.
    const joint = word(next);
    const second = /^(to|or|-)$/.test(joint) || (joint === 'and' && word(i - 1) === 'between') ? readAt(next + 1) : null;
    const value = second && read.scale === 1 && !read.year && second.scale > 1 && read.value < second.scale && read.value * second.scale < second.value * 1.0001 ? read.value * second.scale : read.value;
    const percent = isPercent(next);
    // The 40 of `40 to 50 per cent`.
    if (percent && lent?.kind === 'count') lent.percent = true;
    const [start, end] = [tokens[i]?.at ?? 0, tokens[next - 1]?.end ?? 0];
    const amount = read.year === true && /^\s+\p{L}{4,}/u.test(text.slice(end)) && !DATED.test(text.slice(Math.max(0, start - 12), start));
    const edge = read.year ? /\b(after|before) $/i.exec(text.slice(0, start))?.[1]?.toLowerCase() : undefined;
    const said = add(i, next, { kind: read.year ? 'year' : 'count', value, ...(amount ? { amount } : {}), ...(edge ? { beside: value + (edge === 'after' ? 1 : -1) } : {}), ...(read.digits ? { digits: true } : {}), ...(percent ? { percent: true } : {}) }, lent);
    earlier = { said, next };
    i = next;
  }
  return found;
}

// ---- Numbers in the words of French, Spanish, Portuguese and Dutch sources --------------------------------------------------------------

const FOREIGN = new Map([
  ...listed('trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize', 3), ...listed('vingt trente quarante cinquante soixante', 20, 10),
  ...listed('dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve', 2),
  ...listed('veinte treinta cuarenta cincuenta sesenta setenta ochenta noventa', 20, 10), ...listed('doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos', 200, 100),
  ...listed('dois tres quatro cinco seis sete oito nove dez onze doze treze catorze quinze', 2), ...listed('vinte trinta quarenta cincoenta sessenta setenta oitenta noventa', 20, 10), ...listed('duzentos trezentos quatrocentos quinhentos', 200, 100),
  ...listed('drie vier vijf zes zeven acht negen tien elf twaalf dertien veertien vijftien zestien zeventien achttien negentien', 3), ...listed('twintig dertig veertig vijftig zestig zeventig tachtig negentig', 20, 10),
  ['deux', 2], ['twee', 2], ['douzaine', 12], ['vingtaine', 20], ['docena', 12], ['ciento', 100], ['cien', 100], ['cem', 100],
] as [string, number][]);
const FOREIGN_SCALE = new Map([['cent', 100], ['cens', 100], ['centaine', 100], ['cento', 100], ['honderd', 100], ['mille', 1e3], ['mil', 1e3], ['duizend', 1e3], ['million', 1e6], ['millon', 1e6], ['cuento', 1e6], ['miljoen', 1e6]]);
const FOREIGN_PART = new Map([['tiers', 3], ['tercio', 3], ['terco', 3], ['derde', 3], ['quart', 4], ['cuarto', 4], ['quinto', 5]]);

/** Many passages are quoted as printed, with their numbers in words, and a long s often scanned as f: `feize mille` is 16,000. */
function foreignNumbers(text: string): { counts: number[]; shares: number[] } {
  const found = { counts: [] as number[], shares: [] as number[] };
  if (/\b(the|and)\b/i.test(text)) return found;
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const look = (table: Map<string, number>, word: string): number | undefined => [word, word.replaceAll('f', 's')].flatMap((one) => [one, one.replace(/s$/, ''), one.replace(/as$/, 'os'), one.replace(/es$/, '')])
    .map((one) => table.get(one)).find((value) => value !== undefined);
  let [total, current, last] = [0, 0, 0];
  const close = (): void => {
    if (total + current > 0) found.counts.push(total + current);
    [total, current, last] = [0, 0, 0];
  };
  for (const word of plain.replace(/\b(?:pour|por|per) (?:cent|ciento|cento|centum)\b/g, '%').match(/\p{L}+|[^\s\p{L}'’-]/gu) ?? []) {
    if (word === '%' && total + current > 0) {
      found.shares.push((total + current) / 100);
      [total, current, last] = [0, 0, 0];
    }
    const [small, scale, part] = [look(FOREIGN, word), look(FOREIGN_SCALE, word), look(FOREIGN_PART, word)];
    if (part !== undefined) {
      const top = last > 0 && last < part ? last : 0;
      found.shares.push((top || 1) / part);
      current -= top;
      close();
    } else if (small !== undefined) {
      // Quatre-vingts, six-vingts.
      if (small === 20 && [4, 6].includes(last)) current += 20 * last - last;
      else current += small;
      last = small;
    } else if (scale !== undefined) {
      if (scale === 100) current = current - last + (last > 0 && last < 100 ? last : 1) * 100;
      else [total, current] = [total + (current || 1) * scale, 0];
      last = scale;
    } else if (!/^(et|y|e|en|ende)$/.test(word) || last === 0) close();
  }
  close();
  return found;
}

// ---- What an item bears out ------------------------------------------------------------------------------------------------------------

type Item = Record<string, unknown> & { id: string };
/** The dossiers, or a small stand-in for them. */
interface Library {
  items: Map<string, Item>;
  /** Items the rulebook keeps out of the atlas, and why. */
  never: Map<string, string>;
  /** Place id to kind. */
  places: Map<string, string>;
  /** The printed names of the sources of an item. */
  citations: (item: Item) => string[];
  /** By dossier: what it says was not found, or is disputed. These have no ids, so a line cannot cite them. */
  gaps: Map<string, string[]>;
}
interface Known {
  counts: Set<number>;
  years: Set<number>;
  /** Decades and centuries that a text names. */
  spans: [number, number][];
  /** The years an item covers from first to last. */
  covers: [number, number][];
  shares: number[];
  /** Whether it speaks of a half, and of something twice or doubled. */
  half: boolean;
  twice: boolean;
}

const HALF = /(?<!\p{L})(?:half(?!-)|halves|halved|halving|demie?s?|moities?|mitad|medi[oa]|metade|mei[oa]|helft|halve)(?!\p{L})/iu;
const TWICE = /(?<!\p{L})(?:twice|twofold|two-fold|two times|(?:doubl|dobl|dobr|dubbel|duplic)\p{L}*|deux fois|dos veces|duas vezes|tweemaal)(?!\p{L})/iu;
/** Page numbers: `p. 195`, and the 192-195 of `(Sauer 1966:192-195)`. */
const PAGES = /(?<=\b(?:1[89]|20)\d\d[a-z]?:\s?)\d+(?:\s?[-–,]\s?\d+)*(?=[);])|\b(?:pp?\.|fols?\.|pages?)\s?\d+(?:\s?[-–]\s?\d+|,\s\d+(?!,?\d))*/gi;

/** The parts of an item that hold its text, evidence and notes. Not `recalled_part`, and not a `snippet` seen only in a search. */
const WORDS = /^(text|translation|original|evidence.*|more_evidence|note|title|scope|date|period|context|mediation|written_down|outcome|formula|labour|destination|unit|(date|period|text|dating_or_source)_note)$/;
const isNumber = (value: unknown): value is number => typeof value === 'number';

function knownFrom(texts: string[], item?: Item): Known {
  const known: Known = { counts: new Set(), years: new Set(), spans: [], covers: [], shares: [], half: false, twice: false };
  for (const text of texts.map((one) => one.replace(PAGES, ' '))) {
    const plain = text.normalize('NFD').replace(/\p{M}/gu, '');
    // `The first half of the century` is no half of anybody.
    known.half ||= HALF.test(plain.replace(/\b(?:first|second|latter|later|earlier) half\b/gi, ' '));
    known.twice ||= TWICE.test(plain);
    for (const { kind, value, to, percent, amount } of numbersIn(text)) {
      if (kind === 'span') known.spans.push([value, to ?? value]);
      else if (kind === 'share') known.shares.push(value);
      else if (kind === 'year') known.years.add(value);
      // Forty acres are not 40 per cent.
      if (percent) known.shares.push(value / 100);
      else if (kind === 'count' || amount) known.counts.add(value);
    }
    const { counts, shares } = foreignNumbers(text);
    for (const value of counts) {
      known.counts.add(value);
      if (value >= 1400 && value <= 2100) known.years.add(value);
    }
    known.shares.push(...shares);
  }
  if (!item) return known;
  const size = /^(thousand|million)\b/.exec(String(item.unit ?? ''))?.[1];
  // A fall is stored as a number below nothing.
  for (const value of [item.value, item.low, item.high].filter(isNumber).map(Math.abs)) {
    if (/per ?cent|%/.test(String(item.unit ?? ''))) known.shares.push(value / 100);
    else known.counts.add(value);
    if (size) known.counts.add(Math.round(value * (SCALE.get(size) ?? 1) * 1000) / 1000);
  }
  for (const year of [item.year, item.from, item.to, item.period_end, item.end_year].filter(isNumber)) known.years.add(year);
  if (isNumber(item.from)) known.covers.push([item.from, isNumber(item.to) ? item.to : item.from]);
  const period = numbersIn(String(item.period ?? '')).filter(({ kind }) => kind === 'year' || kind === 'span').flatMap(({ value, to }) => [value, to ?? value]);
  if (period.length > 0) known.covers.push([Math.min(...period), Math.max(...period)]);
  return known;
}

/** The words in a value, however deep. A list of further evidence also names its sources, which are no words. */
const textsIn = (value: unknown): string[] => (typeof value === 'string' ? [value] : typeof value === 'object' && value !== null
  ? Object.entries(value).flatMap(([key, one]) => (/^(source_id|url|ref)$/.test(key) ? [] : textsIn(one))) : []);
const wordsOf = (item: Item): string[] => Object.entries(item).flatMap(([key, value]) => (WORDS.test(key) ? textsIn(value) : []));

const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));

/** True when the item gives the number, or gives one within 3 per cent on the right side and the line says `about`, `nearly` or the like. */
function bears(known: Known, said: Said): boolean {
  const { kind, value, about, percent } = said;
  const near = (real: number): boolean => same(value, real) || (about !== undefined && Math.abs(value - real) <= 0.03 * Math.abs(real)
    && (about === 'near' || (about === 'below' ? real <= value : real >= value)));
  if (kind === 'span') {
    const to = said.to ?? value;
    return [...known.years].some((year) => value <= year && year <= to) || known.spans.some(([a, b]) => value <= a && b <= to)
      || known.covers.some(([a, b]) => a <= to && value <= b);
  }
  // Three per cent of a year would be half a century. `About 1650` may stand for 1648, no further.
  if (kind === 'year') return known.years.has(value) || (said.amount === true && known.counts.has(value)) || (said.beside !== undefined && known.years.has(said.beside)) || (about === 'near' && [...known.years].some((year) => Math.abs(year - value) <= 3));
  // A third is 33 per cent.
  if (kind === 'share') return known.shares.some((share) => near(share) || Math.abs(share - value) < 0.005);
  // A year is no count: 1,655 people do not follow from the year 1655.
  return percent === true ? known.shares.some((share) => near(share * 100)) : [...known.counts].some(near);
}

/**
 * `Half of them` and `twice as many` are figures too, though no number stands there to compare. The cited item must say the same or give 50
 * per cent, or hold a number within 3 per cent of half, or twice, one that stands in the line: `42,091 people, about half of them by 1775`.
 */
function partsIn(text: string): { words: string; isBorne: (known: Known) => boolean }[] {
  const numbers = numbersIn(text);
  const wholes = numbers.filter(({ kind, value }) => kind === 'count' && value >= 10).map(({ value }) => value);
  const holds = (known: Known, times: number): boolean => wholes.some((whole) => [...known.counts].some((count) => Math.abs(count - times * whole) <= 0.03 * times * whole));
  const open = numbers.filter(({ words }) => /\bhalf\b/i.test(words)).reduce((left, { words }) => left.replace(words, ' '), text.replace(/’/g, "'").replace(/\b(?:first|second|latter|later|earlier) half\b/gi, ' '));
  const half = /(?<!\p{L})(?:half|halved|halving)(?![-\p{L}])/iu.exec(open);
  const twice = /(?<!\p{L})(?:twice|twofold|doubled?|doubling)(?![-\p{L}])/iu.exec(open);
  return [
    ...(half ? [{ words: half[0], isBorne: (known: Known) => known.half || known.shares.some((share) => same(share, 0.5)) || holds(known, 0.5) }] : []),
    ...(twice ? [{ words: twice[0], isBorne: (known: Known) => known.twice || holds(known, 2) }] : []),
  ];
}

const mustStand = ({ kind, value, digits }: Said): boolean => (digits === true || kind !== 'count' || value > 2) && !(kind === 'share' && value === 0.5);

// ---- The rules --------------------------------------------------------------------------------------------------------------------------

const QUOTED = /“[^”]*”|"[^"]*"|‘[^‘]*?’(?!\p{L})|(?<![\p{L}\d])'(?! )[^']*(?:'\p{L}[^']*)*'(?!\p{L})/gu;
const REFUSED: [RegExp, string][] = [
  [/\bslaves?\b/i, 'write "enslaved people", "captives" or "slavery"'],
  [/\bdiscovered\b/i, 'write "found", "reached" or "came upon"'],
  // The name only: a new world may well open to somebody.
  [/\bN(?:ew|EW)\s+W(?:orld|ORLD)\b/, 'write "the Americas"'],
];

const SHAPE = {
  story: ['id', 'lede', 'periods', 'actors', 'ties', 'day', 'voices', 'unknown'],
  line: ['text', 'cites'], period: ['from', 'to', 'title', 'lines'], actor: ['id', 'label', 'side'], tie: ['item', 'a', 'b'],
  day: ['aspect', 'lines'], voice: ['item', 'mediation'],
};
const SIDES = ['native', 'african', 'european', 'mixed', 'crown'];

function faultsOf(page: unknown, name: string, library: Library): string[] {
  const faults: string[] = [];
  const say = (where: string, what: string): void => void faults.push(`${name}, ${where}: ${what}`);

  /** An object with exactly these keys, or null. */
  const object = (value: unknown, where: string, keys: string[], maybe: string[] = []): Record<string, unknown> | null => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return say(where, 'must be an object'), null;
    for (const key of keys) if (!(key in value)) say(where, `"${key}" is missing`);
    for (const key of Object.keys(value)) if (!keys.includes(key) && !maybe.includes(key)) say(where, `"${key}" is not part of the shape`);
    return value as Record<string, unknown>;
  };
  const list = (value: unknown, where: string, atLeast = 0): unknown[] => {
    if (!Array.isArray(value)) return say(where, 'must be a list'), [];
    if (value.length < atLeast) say(where, 'must not be empty');
    return value;
  };
  const words = (value: unknown, where: string): string => {
    if (typeof value !== 'string' || value.trim() === '') return say(where, 'must be words'), '';
    const open = value.replace(QUOTED, ' ');
    for (const [refused, instead] of REFUSED) {
      const found = refused.exec(open);
      if (found) say(where, `"${found[0]}" outside quotation marks in "${value}": ${instead}`);
    }
    return value;
  };
  const cache = new Map<string, Known>();
  const knownOf = (id: string): Known => {
    const item = library.items.get(id);
    const known = cache.get(id) ?? (item ? knownFrom(wordsOf(item), item) : knownFrom([]));
    cache.set(id, known);
    return known;
  };
  /** One item that the page rests on. Gives its id back if it may be used. */
  const item = (id: unknown, where: string): string | null => {
    if (typeof id !== 'string' || !library.items.has(id)) return say(where, `no dossier has the item ${JSON.stringify(id)}`), null;
    if (library.items.get(id)?.verification === 'recalled') return say(where, `${id} is recalled from memory, so no source bears it out`), null;
    const why = library.never.get(id);
    if (why !== undefined) return say(where, `${id} is marked "never" in curation/facts, so the page may not rest on it (${why})`), null;
    return id;
  };
  const numbers = (text: string, where: string, ids: string[], more: Known[] = []): void => {
    const known = [...ids.map(knownOf), ...more];
    for (const said of numbersIn(text).filter(mustStand)) {
      if (known.some((one) => bears(one, said))) continue;
      const recalled = ids.filter((id) => bears(knownFrom([String(library.items.get(id)?.recalled_part ?? '')]), said));
      const homes = new Set(ids.map((id) => id.split('/')[0]));
      const elsewhere = recalled.length > 0 || said.value < 100 ? [] : [...library.items.keys()]
        .filter((id) => homes.has(id.split('/')[0]) && !library.never.has(id) && library.items.get(id)?.verification !== 'recalled' && bears(knownOf(id), { ...said, about: undefined })).slice(0, 3);
      const hint = recalled.length > 0 ? ` It is only in the recalled_part of ${recalled.join(', ')}, which no source bears out.`
        : elsewhere.length > 0 ? ` It does stand in ${elsewhere.join(', ')}.`
          : said.about ? ' "About" and the like allow 3 per cent, and 3 years.' : '';
      say(where, `the number "${said.words}" stands in none of its cited items (${ids.join(', ') || 'none'}).${hint} The text: "${text}"`);
    }
    for (const { words: said, isBorne } of partsIn(text)) {
      if (!known.some(isBorne)) say(where, `"${said}" is a figure too, and none of its cited items (${ids.join(', ') || 'none'}) says so. The text: "${text}"`);
    }
  };
  /** Checks lines and gives back every item they cite. */
  const lines = (value: unknown, where: string, more: (ids: string[]) => Known[] = () => []): string[] => list(value, where, 1).flatMap((one, i) => {
    const at = `${where}[${i}]`;
    const line = object(one, at, SHAPE.line);
    if (!line) return [];
    const text = words(line.text, `${at}.text`);
    const cites = list(line.cites, `${at}.cites`, 1);
    if (new Set(cites).size < cites.length) say(`${at}.cites`, 'the same item twice');
    const ids = cites.flatMap((id) => item(id, `${at}.cites`) ?? []);
    numbers(text, at, ids, more(ids));
    return ids;
  });
  const year = (value: unknown, where: string, last: number): number => {
    if (Number.isInteger(value) && Number(value) >= FIRST && Number(value) <= last) return Number(value);
    return say(where, `${JSON.stringify(value)} is not a year from ${FIRST} to ${last}`), NaN;
  };

  const story = object(page, 'the file', SHAPE.story);
  if (!story) return faults;
  if (story.id !== name) say('id', `must be "${name}", as the file is called, not ${JSON.stringify(story.id)}`);
  const kind = library.places.get(name);
  if (kind === undefined) say('id', `"${name}" is not in curation/places.json`);
  // A nation is still here, so its page need not stop with the slider.
  const end = kind === 'nation' ? new Date().getFullYear() : LAST;

  lines(story.lede, 'lede');

  let before = -Infinity;
  const periods = list(story.periods, 'periods', 1);
  periods.forEach((one, i) => {
    const at = `periods[${i}]`;
    const period = object(one, at, SHAPE.period);
    if (!period) return;
    const [from, to] = [year(period.from, `${at}.from`, LAST), year(period.to, `${at}.to`, i === periods.length - 1 ? end : LAST)];
    if (from > to) say(at, `runs backwards, from ${from} to ${to}`);
    if (from <= before) say(at, `starts in ${from}, but the one before it ends in ${before}: they must be in order and share no year`);
    if (!Number.isNaN(to)) before = to;
    const title = words(period.title, `${at}.title`);
    const cited = lines(period.lines, `${at}.lines`);
    numbers(title, `${at}.title`, cited, [{ ...knownFrom([]), years: new Set([from, to]), covers: [[from, to]] }]);
  });

  const actors = new Set<unknown>();
  const labels: { id: unknown; label: string; at: string }[] = [];
  list(story.actors, 'actors', 1).forEach((one, i) => {
    const at = `actors[${i}]`;
    const actor = object(one, at, SHAPE.actor);
    if (!actor) return;
    if (typeof actor.id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(actor.id)) say(`${at}.id`, `${JSON.stringify(actor.id)} must be small letters and _`);
    if (actors.has(actor.id)) say(`${at}.id`, `${JSON.stringify(actor.id)} is there twice`);
    actors.add(actor.id);
    labels.push({ id: actor.id, label: words(actor.label, `${at}.label`), at });
    if (!SIDES.includes(String(actor.side))) say(`${at}.side`, `${JSON.stringify(actor.side)} is none of ${SIDES.join(', ')}`);
  });

  const ties = new Set<string>();
  const joined: { actor: unknown; id: string }[] = [];
  list(story.ties, 'ties').forEach((one, i) => {
    const at = `ties[${i}]`;
    const tie = object(one, at, SHAPE.tie);
    if (!tie) return;
    const id = item(tie.item, `${at}.item`);
    if (id !== null && !id.includes('/rel/')) say(`${at}.item`, `${id} is no relation: a tie needs a "rel" item`);
    const parties = id === null ? [] : textsIn(library.items.get(id)?.parties);
    const between = parties.length > 0 ? `: ${id} is between ${parties.join(' / ')}` : '';
    for (const end of ['a', 'b']) if (!actors.has(tie[end])) say(`${at}.${end}`, `${JSON.stringify(tie[end])} is no actor of this page${between}`);
    if (tie.a === tie.b) say(at, `joins an actor to itself${between}`);
    const key = [tie.item, ...[tie.a, tie.b].map(String).sort()].join(' ');
    if (ties.has(key)) say(at, `${key} is there twice`);
    ties.add(key);
    if (id !== null) for (const end of [tie.a, tie.b]) joined.push({ actor: end, id });
  });
  // A name has no cites of its own: a year in it, as in `until 1793`, must stand in one of the actor's relations.
  for (const { id, label, at } of labels) numbers(label, `${at}.label`, joined.filter(({ actor }) => actor === id).map((one) => one.id));

  list(story.day, 'day').forEach((one, i) => {
    const at = `day[${i}]`;
    const day = object(one, at, SHAPE.day, ['from', 'to']);
    if (!day) return;
    const aspect = words(day.aspect, `${at}.aspect`);
    const from = 'from' in day ? year(day.from, `${at}.from`, end) : -Infinity;
    const to = 'to' in day ? year(day.to, `${at}.to`, end) : Infinity;
    if (from > to) say(at, `runs backwards, from ${from} to ${to}`);
    numbers(aspect, `${at}.aspect`, lines(day.lines, `${at}.lines`));
  });

  const voices = new Set<unknown>();
  list(story.voices, 'voices').forEach((one, i) => {
    const at = `voices[${i}]`;
    const voice = object(one, at, SHAPE.voice);
    if (!voice) return;
    const mediation = words(voice.mediation, `${at}.mediation`);
    if (voices.has(voice.item)) say(`${at}.item`, `${JSON.stringify(voice.item)} is there twice`);
    voices.add(voice.item);
    const id = item(voice.item, `${at}.item`);
    const quote = id === null ? undefined : library.items.get(id);
    if (!id || !quote) return;
    if (!id.includes('/quo/')) say(`${at}.item`, `${id} is no quotation: a voice needs a "quo" item`);
    else if (quote.verification !== 'read_in_source') say(`${at}.item`, `${id} was not read in its source (${String(quote.verification)})`);
    // How the words reached us is told by the title page too.
    numbers(mediation, `${at}.mediation`, [id], [knownFrom([quote.author, quote.work, ...library.citations(quote)].map(String))]);
  });

  // `No count between 1739 and 1763`: the years of a gap stand in the dossier's own list of gaps. Years only: an amount needs an item.
  lines(story.unknown, 'unknown', (ids) => {
    const { years, spans } = knownFrom([...new Set(ids.map((id) => id.split('/')[0] ?? ''))].flatMap((dossier) => library.gaps.get(dossier) ?? []));
    return [{ ...knownFrom([]), years, spans }];
  });
  return faults;
}

// ---- The pages --------------------------------------------------------------------------------------------------------------------------

const inputs = load(root);
const items = new Map([...inputs.dossiers.values()].flatMap((d) =>
  [d.observations, d.flows, d.economy, d.life, d.relations, d.mother_country, d.events, d.primary_quotes].flat().map((one) => [one.id, one as unknown as Item] as const)));
const library: Library = {
  items,
  never: new Map([...inputs.sorted.values()].flatMap(({ facts, flows }) => [...Object.entries(facts), ...Object.entries(flows)])
    .filter(([, { rule }]) => rule === 'never').map(([id, { why }]) => [id, why] as const)),
  places: new Map(inputs.places.map(({ id, kind }) => [id, kind])),
  gaps: new Map([...inputs.dossiers.values()].map(({ id, gaps, disputes }) => [id, [...gaps, ...disputes]])),
  citations: ({ id, source_ids }) => (inputs.dossiers.get(id.split('/')[0] ?? '')?.sources ?? []).filter((source) => (source_ids as string[]).includes(source.id)).map(({ citation }) => citation),
};
const names = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5)).sort() : [];

describe('the page texts', () => {
  it.each(names)('%s says nothing its cited items do not bear out', (name) => {
    const faults = faultsOf(JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8')), name, library);
    if (faults.length > 0) throw new Error(`${faults.length} to mend in curation/pages/${name}.json:\n\n${faults.join('\n\n')}\n`);
  });
});

// ---- The files made from them -------------------------------------------------------------------------------------------------------------

describe('the story files', () => {
  const stories = existsSync(folder) ? readStories(root) : [];
  const out = compile(inputs);
  const made = compileStories(inputs, stories, out);
  /** Every passage as the compiler words it for the place and trade pages. */
  const passages = new Map<string, FullCite>();
  JSON.stringify([...out.pages.values(), ...out.trades.values()], (_, value: unknown) => {
    if (typeof value === 'object' && value !== null && 'item' in value && 'sourceIds' in value) passages.set((value as FullCite).item, value as FullCite);
    return value;
  });
  const lines = new Map([...out.pages.values(), ...out.trades.values()].flatMap(({ sources }) => sources.map((source) => [source.id, source] as const)));
  /** Items of every kind that the compiler leaves off its pages: from dossiers not sorted yet, and a quotation. */
  const others: Story = {
    id: 'barbados', lede: [], periods: [], actors: [], ties: [], day: [], voices: [], unknown: [{ text: '', cites: [...inputs.dossiers.values()].filter(({ id }) => !inputs.sorted.has(id))
      .flatMap((d) => [d.observations, d.flows, d.economy, d.life, d.relations, d.mother_country, d.events, d.primary_quotes].flatMap(([one]) => one?.id ?? [])) }],
  };

  it('keep the page as written, and hold each passage it cites and nothing else', () => {
    expect([...made.keys()].sort()).toEqual([...new Set(stories.map(({ id }) => id))].sort());
    for (const story of stories) {
      const { cites, sources, quotes, records, ...rest } = made.get(story.id)!;
      expect(rest).toEqual(story);
      // Each voice with its author and year, and each tie with its years and nature, once and in the order of the page.
      expect(quotes!.map(({ cite }) => cite.item)).toEqual(story.voices.map(({ item }) => item));
      expect(records!.map(({ cite }) => cite.item)).toEqual([...new Set(story.ties.map(({ item }) => item))]);
      for (const { cite } of [...quotes!, ...records!]) expect(cite).toEqual(cites[cite.item]);
      expect(Object.keys(cites).sort()).toEqual(citedBy(story).sort());
      const used = Object.values(cites).flatMap(({ sourceIds, more = [] }) => [...sourceIds, ...more.flatMap(({ sourceId }) => sourceId ?? [])]);
      expect(sources.map(({ id }) => id)).toEqual([...new Set(used)].sort());
      expect(sources.every(({ id, citation }) => /^[a-z_]+\/./.test(id) && citation.length > 0)).toBe(true);
    }
  });

  it.each([...made])('%s on disk is made from the page and the data as they are now', (id, story) => {
    const file = join(root, 'atlas/public/data/story', `${id}.json`);
    if (!existsSync(file) || readFileSync(file, 'utf8') !== print(story)) throw new Error(`public/data/story/${id}.json is out of date: run "npm run stories" in atlas.`);
  });

  it('can give any quotation read in its source and any relation in full, whichever dossier it stands in', { timeout: 30_000 }, () => {
    const all = [...inputs.dossiers.values()];
    const quotes = all.flatMap((d) => d.primary_quotes).filter(({ verification }) => verification === 'read_in_source');
    const relations = all.flatMap((d) => d.relations);
    const file = compileStories(inputs, [{ ...others, unknown: [], voices: quotes.map(({ id }) => ({ item: id, mediation: '' })), ties: relations.map(({ id }) => ({ item: id, a: '', b: '' })) }], out).get('barbados')!;
    expect(file.quotes!.map(({ id, author, year }) => [id, author, year])).toEqual(quotes.map(({ id, author, year }) => [id, author, year]));
    expect(file.records!.map(({ id, parties, yearFrom }) => [id, parties, yearFrom])).toEqual(relations.map(({ id, parties, from }) => [id, parties, from]));
    expect(quotes.length).toBeGreaterThan(300);
    expect(relations.length).toBeGreaterThan(300);
  });

  it('give the passages and sources of the compiler, and for the rest what stands in the dossier', { timeout: 30_000 }, () => {
    const files = [...made.values(), ...compileStories(inputs, [others], out).values()];
    const wrong = files.flatMap(({ cites }) => Object.entries(cites)).filter(([id, cite]) => {
      const known = passages.get(id);
      if (known) return JSON.stringify(cite) !== JSON.stringify(known);
      const own = items.get(id)!;
      const home = id.split('/')[0]!;
      return cite.item !== id || cite.dossier !== home || cite.text === '' || cite.evidence !== (own.evidence || undefined) || cite.verification !== own.verification
        || cite.sourceIds.join() !== (own.source_ids as string[]).map((source) => `${home}/${source}`).join();
    });
    expect(wrong.map(([id]) => id)).toEqual([]);
    expect(files.flatMap(({ sources }) => sources).filter((source) => lines.has(source.id) && JSON.stringify(lines.get(source.id)) !== JSON.stringify(source))).toEqual([]);
    expect(Object.keys(files.at(-1)!.cites).length).toBeGreaterThan(200);
  });

  it('are the same bytes each time, and good JSON', { timeout: 30_000 }, () => {
    const again = compileStories(load(root), stories);
    for (const [id, story] of made) {
      expect(print(again.get(id)!)).toBe(print(story));
      expect(JSON.parse(print(story))).toEqual(JSON.parse(JSON.stringify(story)));
    }
  });

  it('refuse an item that is marked never, or that no dossier has', { timeout: 30_000 }, () => {
    const cite = (id: string) => () => compileStories(inputs, [{ ...others, unknown: [{ text: '', cites: [id] }] }], out);
    expect(cite('barbados/obs/035')).toThrow('keeps out of the atlas');
    expect(cite('barbados/obs/999')).toThrow('no dossier holds');
    expect(cite('atlantis/obs/001')).toThrow('no dossier holds');
    expect(() => compileStories(inputs, [{ ...others, unknown: [], voices: [{ item: 'barbados/life/001', mediation: '' }] }], out)).toThrow('no quotation');
    expect(() => compileStories(inputs, [{ ...others, unknown: [], ties: [{ item: 'barbados/life/001', a: '', b: '' }] }], out)).toThrow('no relation');
  });
});

// ---- The rules bite --------------------------------------------------------------------------------------------------------------------

const small: Library = {
  items: new Map(([
    { id: 'isle/obs/001', year: 1655, value: 23000, text: '', note: 'A return of eleven parishes, by the governor.', evidence: 'whites 23,000', recalled_part: 'Another 7,777 had left.' },
    { id: 'isle/obs/002', year: 1655, value: 20437, note: 'Counted with isle/obs/026.', evidence: 'Negroes 20437' },
    { id: 'isle/obs/003', year: 1788, value: 163.4, unit: 'million lb', note: 'Two thirds went to France.' },
    { id: 'isle/obs/004', year: 1788, value: 999000, note: 'A guess of 999,000.' },
    { id: 'isle/life/001', period: '1640s-1650s', text: 'Servants worked ten hours a day. Three or four hundred of them ran in 1647-50. A third of the crop was lost, and 40 per cent of the rum.' },
    { id: 'isle/eco/001', from: 1627, to: 1645, text: 'Tobacco, on farms of ten to thirty acres.' },
    { id: 'isle/evt/001', year: 1700, period: '1690-1720', text: 'Ships came in the seventeenth century.', evidence: '1500 hommes; en 1512 il partit; about 2000 seamen; feize mille Blancs; 33 per cent' },
    { id: 'isle/obs/005', year: 1700, value: 40, unit: 'per cent', note: 'Fifty to sixty per cent by 1720.' },
    { id: 'isle/obs/006', year: 1700, value: 5555, verification: 'recalled', source_ids: [], note: 'From memory.' },
    { id: 'isle/obs/008', year: 1700, value: 1655, note: '1,655 sheep.' },
    { id: 'isle/obs/009', year: 1700, value: 42091, formula: '20632 + 21459' },
    { id: 'isle/obs/007', year: 1700, value: -15, unit: 'percent', note: 'A fall.' },
    { id: 'isle/life/002', period: '1700s', text: 'Half of the huts burned. The number of ships doubled.', evidence: 'came here (Sauer 1966:192-195; Handler 1969a: 39-40), and 12 huts. See p. 412, 413, and 50 people. Vol. iv, fol. 88' },
    { id: 'isle/life/003', period: '1700s', text: '', evidence: 'dix pour cent des hommes; la moitié des femmes; dos veces' },
    { id: 'isle/life/004', period: '1700s', text: 'Three ships came in the first half of the century.' },
    { id: 'isle/rel/001', from: 1660, to: 1663, text: 'A treaty.', parties: ['Kalinago of the isle', 'England'] },
    { id: 'isle/quo/001', year: 1657, text: 'The slaves have more hurt', verification: 'read_in_source' },
    { id: 'isle/quo/002', year: 1657, text: 'Words', verification: 'search_snippet' },
  ] as Item[]).map((one) => [one.id, one])),
  never: new Map([['isle/obs/004', 'A slip of the pen.']]),
  places: new Map([['isle', 'colony'], ['people', 'nation']]),
  gaps: new Map([['isle', ['No count from 1700 to 1715 was found, though 12,500 ships came.']]]),
  citations: () => ['A True History (London, 1657; reprinted 1970)'],
};
const line = (text: string, ...cites: string[]) => ({ text, cites });
const good = {
  id: 'isle',
  lede: [line('In 1655 the governor counted 23,000 white people and 20,437 Africans.', 'isle/obs/001', 'isle/obs/002')],
  periods: [
    { from: 1492, to: 1626, title: 'Before the farms', lines: [line('Nobody wrote it down.', 'isle/eco/001')] },
    { from: 1627, to: 1804, title: 'Tobacco from 1627', lines: [line('Farms had ten to thirty acres in the 1630s.', 'isle/eco/001')] },
  ],
  actors: [{ id: 'kalinago', label: 'Kalinago', side: 'native' }, { id: 'england', label: 'The English crown', side: 'crown' }],
  ties: [{ item: 'isle/rel/001', a: 'kalinago', b: 'england' }],
  day: [{ aspect: 'Work', from: 1640, to: 1659, lines: [line('Servants worked ten hours a day.', 'isle/life/001')] }],
  voices: [{ item: 'isle/quo/001', mediation: 'Printed in London in 1657.' }],
  unknown: [line('How the enslaved people counted themselves.', 'isle/obs/002')],
};
type Page = typeof good;
const changed = (change: (page: Page) => void): string[] => {
  const page = structuredClone(good);
  change(page);
  return faultsOf(page, page.id, small);
};
const says = (text: string, ...cites: string[]): string[] => changed((page) => { page.lede = [line(text, ...cites)]; });
const [A, B, C, L, E] = ['isle/obs/001', 'isle/obs/002', 'isle/obs/003', 'isle/life/001', 'isle/eco/001'];
const V = 'isle/evt/001';
const [P, H, F] = ['isle/obs/005', 'isle/life/002', 'isle/life/003'];

describe('the rules', () => {
  it('passes a good page', () => expect(changed(() => {})).toEqual([]));

  it.each<[string, (page: Page) => void, RegExp]>([
    ['a missing part', (p) => { delete (p as Partial<Page>).unknown; }, /"unknown" is missing/],
    ['a part of its own', (p) => { Object.assign(p, { mood: 'sad' }); }, /"mood" is not part/],
    ['a line with a wrong key', (p) => { Object.assign(p.lede[0]!, { cite: [] }); }, /lede\[0\]: "cite"/],
    ['a line without a cite', (p) => { p.lede[0] = line('Nothing.'); }, /lede\[0\]\.cites: must not be empty/],
    ['an unknown item', (p) => { p.lede[0]!.cites = ['isle/obs/999']; }, /no dossier has the item "isle\/obs\/999"/],
    ['an item marked never', (p) => { p.lede[0] = line('There were 999,000.', 'isle/obs/004'); }, /isle\/obs\/004 is marked "never".*slip/],
    ['an item recalled from memory', (p) => { p.lede[0] = line('There were 5,555.', 'isle/obs/006'); }, /isle\/obs\/006 is recalled from memory/],
    ['the wrong id', (p) => { p.periods[0]!.title = 'x'; p.id = 'people'; p.id = 'nowhere'; }, /"nowhere" is not in curation\/places/],
    ['a tie to nobody', (p) => { p.ties[0]!.b = 'spain'; }, /ties\[0\]\.b: "spain" is no actor of this page: isle\/rel\/001 is between Kalinago of the isle \/ England/],
    ['a tie to itself', (p) => { p.ties[0]!.b = 'kalinago'; }, /joins an actor to itself/],
    ['a tie that is no relation', (p) => { p.ties[0]!.item = 'isle/obs/001'; }, /no relation/],
    ['a tie without its item', (p) => { p.ties[0]!.item = 'isle/rel/009'; }, /ties\[0\]\.item: no dossier/],
    ['the same actor twice', (p) => { p.actors.push(p.actors[0]!); }, /there twice/],
    ['an unknown side', (p) => { p.actors[0]!.side = 'other'; }, /actors\[0\]\.side: "other"/],
    ['a voice that is no quotation', (p) => { p.voices[0]!.item = 'isle/life/001'; }, /no quotation/],
    ['a voice not read in its source', (p) => { p.voices[0]!.item = 'isle/quo/002'; }, /not read in its source/],
    ['a wrong year for a book', (p) => { p.voices[0]!.mediation = 'Printed in 1675.'; }, /"1675"/],
    ['periods that share a year', (p) => { p.periods[1]!.from = 1626; }, /periods\[1\]: starts in 1626/],
    ['a period that runs backwards', (p) => { p.periods[0]!.to = 1400; }, /1400 is not a year/],
    ['a colony after 1804', (p) => { p.periods[1]!.to = 1900; }, /1900 is not a year from 1492 to 1804/],
    ['a wrong year in a title', (p) => { p.periods[1]!.title = 'Tobacco from 1605'; }, /periods\[1\]\.title: the number "1605"/],
    ['a wrong number in a day', (p) => { p.day[0]!.lines[0]!.text = 'Servants worked twelve hours a day.'; }, /day\[0\]\.lines\[0\]: the number "twelve"/],
    ['a day out of time', (p) => { p.day[0]!.from = 1700; }, /day\[0\]: runs backwards/],
    ['a number in a name', (p) => { p.actors[0]!.label = 'The four captains'; }, /actors\[0\]\.label: the number "four"/],
    ['a number in a heading', (p) => { p.day[0]!.aspect = 'Work of twelve hours'; }, /day\[0\]\.aspect: the number "twelve"/],
    ['the word slave', (p) => { p.lede[0]!.text = 'The Slave trade.'; }, /"Slave" outside quotation marks/],
    ['the word discovered', (p) => { p.day[0]!.aspect = 'What Columbus discovered'; }, /"discovered"/],
    ['the New World', (p) => { p.actors[0]!.label = 'People of the New World'; }, /"New World"/],
  ])('refuses %s', (_, change, fault) => expect(changed(change).join('\n')).toMatch(fault));

  it('lets a nation run on to the present, and only its last period', () => {
    const until = (i: number) => changed((p) => { p.id = 'people'; p.periods[i]!.to = 2000; }).join('\n');
    expect(until(1)).toBe('');
    expect(until(0)).toMatch(/periods\[0\]\.to: 2000/);
  });

  it('allows the refused words inside quotation marks, and words that only look like them', () => {
    expect(says('It was a new world for them.', E)).toEqual([]);
    for (const text of ['Ligon wrote of “masters, servants and slaves”.', 'He said "the New World".', "He wrote 'the planter's slaves' and left.", 'Enslaved people and enslavers.', 'The ‘slave code’ of the planters.']) expect(says(text, E)).toEqual([]);
    for (const text of ['“Masters” owned slaves and “servants”.', "The planters' slaves and the servants' huts."]) expect(says(text, E).join()).toMatch(/"slaves" outside/);
  });

  it.each([
    ['23,000 people', A], ['Twenty-three thousand people', A], ['23 thousand people', A], ['eleven parishes', A], ['in 1655', A], ['in the 1650s', A], ['in the seventeenth century', A], ['the 17th century', A],
    ['about 22,500 people', A], ['more than 22,900 people', A], ['nearly 23,500 people', A], ['about 1654', A], ['about 20,400', B], ['163.4 million pounds', C], ['163,400,000 pounds', C], ['more than 160 million pounds', C],
    ['two thirds of it', C], ['two-thirds of it', C], ['2/3 of it', C], ['three or four hundred', L], ['300 to 400 people', L], ['between three and four hundred', L], ['1647–50', L], ['from 1647 to 1650', L], ['a third of the crop', L],
    ['40 per cent', L], ['forty percent', L], ['ten to thirty acres', E], ['the 1640s', E], ['several hundred, hundreds, thousands of people', E], ['one or two of them', E], ['the Seven Years’ War', E], ['half of them', H], ['on that score', E],
    ['1,500 men', V], ['about 2,000 seamen', V], ['after 1699', V], ['before 1701', V], ['in 1512', V], ['sixteen thousand people', V], ['a third of them', V], ['in the 1710s', V], ['half an acre', H],
    ['perhaps 22,500 people', A], ['a third were lost', L], ['cut by a third', L], ['a third had gone', L], ['the 1640s and 50s', L], ['40 per cent', P], ['50 per cent', P], ['sixty per cent', P], ['a fall of 15 per cent', 'isle/obs/007'], ['10 per cent', F],
    ['half of the women', F], ['twice as many', F], ['twice as many', H], ['doubling', H], ['half the crop, 50 per cent', P], ['12 huts and 50 people', H], ['his half-brother in the first half of the century', E], ['42,091 people, about half of them later', 'isle/obs/009'],
  ])('finds "%s" in what is cited', (text, id) => expect(says(`It was ${text}.`, id)).toEqual([]));

  it.each([
    ['23,500 people', A, '23,500'], ['about 24,000 people', A, '24,000'], ['nearly 22,900 people', A, '22,900'], ['more than 23,400 people', A, '23,400'], ['twenty-four thousand people', A, 'twenty-four thousand'],
    ['1,655 people', A, '1,655'], ['in 1656', A, '1656'], ['about 1690', A, '1690'], ['in the 1660s', A, '1660s'], ['the eighteenth century', A, 'eighteenth'], ['twelve parishes', A, 'twelve'], ['7,777 people', A, '7,777'],
    ['26 people', B, '26'], ['three quarters of it', C, 'three quarters'], ['a quarter of it', C, 'a quarter'], ['163.4 pounds and 170 million', C, '170 million'], ['five or six hundred', L, 'five'], ['1647–51', L, '1647-51'],
    ['half a million', E, 'half a million'], ['a hundred and fifty', E, 'a hundred and fifty'], ['between a hundred and two hundred', E, 'two hundred'], ['a dozen ships', E, 'a dozen'], ['three score men', E, 'three score'],
    ['the fourth voyage', E, 'fourth'], ['14 August', E, '14'], ['2 ships', E, '2'], ['three ships', E, 'three'], ['tenfold', A, 'tenfold'], ['£5,000', E, '5,000'], ['tripled', E, 'tripled'],
    ['1,512 men', V, '1,512'], ['after 1701', V, '1701'], ['in 1699', V, '1699'], ['in the 1610s', V, '1610s'], ['a quarter of them', V, 'a quarter'], ['1,700 men', V, '1,700'], ['one in three', E, 'three'],
    ['so: a quarter died', L, 'a quarter'], ['so: a quarter were lost', C, 'a quarter'], ['a third died', E, 'a third'], ['less by a third', E, 'a third'], ['a tripling', E, 'tripling'], ['the 1640s and 60s', L, '60s'], ['perhaps 24,000 people', A, '24,000'],
    ['40 acres', P, '40'], ['ten per cent', E, 'ten'], ['23,000 per cent', A, '23,000'], ['40 people', P, '40'], ['ten men', F, 'ten'], ['195 people', H, '195'], ['39 people', H, '39'], ['412 people', H, '412'], ['413 people', H, '413'], ['88 people', H, '88'],
    ['in 1655', 'isle/obs/008', '1655'], ['so: about a third starved', 'isle/life/004', 'a third'], ['so: it fell by a third in one year', 'isle/life/004', 'a third'],
  ])('refuses "%s"', (text, id, number) => expect(says(`It was ${text}.`, id).join('\n')).toContain(`the number "${number}" stands in none`));

  it.each([
    ['half of them died', E, 'half'], ['half an acre', E, 'half'], ['doubled in size', E, 'doubled'], ['twice as many', A, 'twice'], ['halved', E, 'halved'], ['half of 20,000 people', A, 'half'], ['a doubling', B, 'doubling'], ['half of them', L, 'half'], ['half of them', 'isle/life/004', 'half'],
  ])('refuses "%s" where no cited item says so', (text, id, word) => expect(says(`It was ${text}.`, id).join('\n')).toContain(`"${word}" is a figure too`));

  it('takes the years of a gap, and no amount, from the gaps of the dossier, and only for what is unknown', () => {
    const unknown = (text: string) => changed((p) => { p.unknown = [line(text, 'isle/obs/002')]; }).join();
    expect(unknown('Nobody counted between 1700 and 1715.')).toBe('');
    expect(unknown('Nobody counted in 1720.')).toMatch(/"1720"/);
    expect(unknown('Nobody counted 12,500 ships.')).toMatch(/"12,500"/);
    expect(says('Nobody counted in 1715.', B).join()).toMatch(/"1715"/);
  });

  it('says where a number does stand', () => {
    expect(says('There were 20,437.', A).join()).toContain('It does stand in isle/obs/002');
    expect(says('Another 7,777 had left.', A).join()).toContain('recalled_part of isle/obs/001');
  });

  it('reads numbers in the words of French, Spanish and Dutch sources', () => {
    expect(foreignNumbers('on peut compter feize mille Blancs, dont plus des deux tiers font du fexe mafculin')).toEqual({ counts: [16000], shares: [2 / 3] });
    expect(foreignNumbers("cent foixante-dix 'mille efclaves, comme neuf eft à fept")).toEqual({ counts: [170000, 9, 7], shares: [] });
    expect(foreignNumbers('mil sept cent quatre-vingt-neuf; quatre cens hommes; six cent mille; deux cens').counts).toEqual([1789, 400, 600000, 200]);
    expect(foreignNumbers('un cuento y cien mil ánimas; doscientas y treinta personas').counts).toEqual([1100000, 230]);
    expect(foreignNumbers('nog geen derde van het eiland; vijf en twintig man').counts).toEqual([25]);
    expect(foreignNumbers('Once there were six of the men').counts).toEqual([]);
  });

  it('reads numbers in words', () => {
    const values = (text: string) => numbersIn(text).map(({ value }) => value);
    expect(values('two thousand three hundred and forty-five')).toEqual([2345]);
    expect(values('a million and a half, two and a half million, one and a half')).toEqual([1.5e6, 2.5e6, 1.5]);
    expect(values('four hundred thousand; threescore and ten; six score; a hundred and one')).toEqual([400000, 70, 120, 101]);
    expect(values('sobre 40.000 ánimas')).toEqual([40000]);
    expect(values('twenty or thirty, 2½ and 1/2')).toEqual([20, 30, 2.5, 0.5]);
  });
});
