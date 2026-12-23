import picture from '../../public/images/ponce-1791-cap-francois-view.webp';
import type { Kind } from '../../src/model/types.ts';
import { type CaptiveFlow, type Data1788, type Figure, type GoodsFlow, type Group, type Place, type SourceKey, averageText, figureText } from '../kit/data.ts';
import type { AreaProperties } from '../kit/map.ts';
import { el, listed, number } from './dom.ts';
import { HOLDERS } from './holders.ts';
import { THREAD, threadsOf } from './lines.ts';
import { type Part, block, cuts, groupsOf, pieces, skein, yearOf } from './marks.ts';

/** What the page can be about. */
export type Subject =
  | { type: 'place'; id: string } | { type: 'sugar'; id: string } | { type: 'people'; id: string } | { type: 'event'; at: number }
  | { type: 'area'; held?: AreaProperties; claim?: AreaProperties };
export interface Sheet { title: string; lead: Node[]; body: Node[] }

const GROUNDS: Record<string, string> = { wayuu: 'The Guajira', miskito: 'The Mosquito Shore', belize: 'The Belize district', venezuela: 'Venezuela', new_granada: 'New Granada', panama_cartagena: 'Panama and Cartagena', florida: 'Florida', central_america: 'Central America', yucatan: 'Yucatán', tortuga: 'Tortuga', bermuda: 'Bermuda' };
const LEVELS = { documented: 'This is documented in a town, a fort, a treaty or a survey.', inferred: 'The edge is our own reading and only approximate.', claimed: '' };

const LANDED = 'People landed here, by the part of Africa they were taken from, 1776 to 1800';
const ALL_YEARS = 'The numbers are for all 25 years. The strokes are for an average year, 100 people to a stroke.';

const p = (...text: (Node | string)[]) => el('p', {}, ...text);
const h3 = (text: string) => el('h3', {}, text);
const about = (n: number) => number(n >= 10000 ? Math.round(n / 1000) * 1000 : Math.round(n / 100) * 100);
const kindWords = (kind: Kind, year: number) => kind === 'counted' ? `counted, ${year}` : kind === 'estimated' ? `estimated, ${year}` : `modelled, ${year}`;
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function pages(data: Data1788, go: (subject: Subject) => void) {
  const place = new Map(data.places.map((x) => [x.id, x]));
  const name = (id: string) => place.get(id)?.name ?? id;
  const link = (id: string, words = name(id)) => el('button', { type: 'button', class: 'tbl-link', onclick: () => go({ type: 'place', id }) }, words);
  const swatch = (part: Part, kind: Kind) => el('i', { class: `tbl-swatch tbl-${part}`, 'data-kind': kind });

  function sources(keys: { source: SourceKey; usedFor?: string }[], snippet = false): Node {
    const seen = new Map<string, string[]>();
    for (const { source, usedFor } of keys) seen.set(source, [...(seen.get(source) ?? []), ...(usedFor ? [usedFor] : [])]);
    const said = new Map<string, { url?: string; uses: string[] }>();
    for (const [key, uses] of seen) {
      const { citation, url } = data.sources[key]!;
      said.set(citation, { url, uses: [...(said.get(citation)?.uses ?? []), ...uses] });
    }
    return el('details', { class: 'tbl-sources' }, el('summary', {}, `Sources (${said.size})`),
      el('ul', {}, ...[...said].map(([citation, { url, uses }]) => el('li', {}, uses.length ? el('strong', {}, `${[...new Set(uses)].join('. ')}. `) : null,
        url ? el('a', { href: url, target: '_blank', rel: 'noreferrer' }, citation) : citation))),
      snippet ? p('For at least one of these we have seen only a search extract, not the page itself.') : null);
  }

  /** The groups of one place: the block of squares, then a table with every number. */
  function peopleOf(at: Place): Node[] {
    const { people } = at;
    if (!people) {
      if (at.countedWith) {
        const { note, place: inside, record } = at.countedWith;
        const joint = data.jointRecords.find(({ id }) => id === record);
        return [h3('People'), p(note, ' ', ...(inside ? [link(inside)] : [])), ...(joint?.figure.note ? [p(joint.figure.note)] : [])];
      }
      return [h3('People'), p(el('strong', {}, `${data.words.noRecordLong}.`), ' People lived here. We have not found anyone who set down how many.')];
    }
    const list = groupsOf(people);
    const drawn = block(list, list.length ? Math.min(44, Math.max(6, Math.ceil(Math.sqrt(list.reduce((sum, x) => sum + x.high, 0) / 1000 * 3.2)))) : undefined);
    const older = people.groupsTotal && people.total ? people.groupsTotal : null;
    const row = (part: Part | null, label: string, figure: Figure) => el('tr', {},
      el('th', { scope: 'row' }, part ? swatch(part, figure.kind) : null, label, figure.note ? el('small', {}, figure.note) : null),
      el('td', {}, el('b', { 'data-away': figure.year !== data.year }, figureText(figure)), el('small', {}, kindWords(figure.kind, figure.year))));
    const rows = (['enslaved', 'freeOfColour', 'white', 'native'] as Group[]).flatMap((group) => people[group] ? [row(group as Part, data.words.groups[group], people[group]!)] : []);
    for (const figure of people.unsplit ?? []) rows.push(row('undivided', figure.label, figure));
    if (people.groupsTotal) rows.push(row(null, `Everyone in the count of ${people.groupsTotal.year}`, people.groupsTotal));
    // One group that is also everyone is said once.
    if (people.total && !(rows.length === 1 && figureText(people.total) === figureText(list.length ? people.freeOfColour ?? people.native ?? null : people.native))) rows.push(row(rows.length ? null : people.total.unit === 'people' ? 'undivided' : null, people.total.unit === 'families' ? 'Everyone recorded' : data.words.groups.total, people.total));
    // A nation that held ground on the island is not a missing record. What is known of it is said, with a way to its own page.
    const nations = data.places.filter((other) => other.onIsland === at.id && other.kind === 'nation');
    const missing = (['enslaved', 'freeOfColour', 'white', 'native'] as Group[]).filter((group) => !people[group] && !(group === 'native' && nations.length));
    const none = missing.length && at.kind !== 'nation' && at.kind !== 'maroon' ? p(`No separate record found for ${listed(missing.map((g) => g === 'native' ? data.words.groups[g] : lower(data.words.groups[g])))}.`) : null;
    const ranged = list.some(({ low, high }) => Math.round(low / 1000) < Math.round(high / 1000));
    return [h3(older ? `The last count we found that divides them, ${older.year}` : yearOf(list) === data.year || !list.length ? 'People' : `People, from a record of ${yearOf(list)}`),
      ...(older ? [p(`The map shows the ${figureText(people.total)} people of ${people.total!.year}, not divided into groups, because that count is nearer to ${data.year}. Below is the older one.`)] : []),
      ...(drawn ? [el('div', { class: 'tbl-figure', 'data-away': yearOf(list) !== data.year }, drawn)] : []),
      ...(ranged ? [el('p', { class: 'tbl-note' }, 'Where the record gives a range, the squares show its lower end.')] : []),
      ...nations.map(notInReturn),
      el('table', {}, el('tbody', {}, ...rows)), ...(none ? [none] : []), ...(people.note ? [p(people.note)] : [])];
  }

  /** What is known of a nation whose people the colony's return leaves out. */
  function notInReturn(nation: Place): Node {
    const figure = nation.people?.native ?? null;
    const them = link(nation.id, `The ${nation.name.replace(/ of .*$/, '')}`);
    if (!figure) return p(them, ' are not in this return. ', `${data.words.noRecordLong} of how many they were.`);
    const count = figure.unit === 'families' ? `${upper(figureText(figure))} were ${figure.kind} in ${figure.year}.` : nation.id === 'garifuna' ? `${figureText(figure)} who had surrendered were ${figure.kind} in ${figure.year}.` : `${figureText(figure)} were ${figure.kind} in ${figure.year}.`;
    return p(them, ` are not in this return. ${count}`);
  }
  /** One sentence on who lived at a place, or that we do not know. The first words of its page, the pointer's words and the list for the
   *  keyboard are all this sentence, and it speaks of the same record that the map draws. */
  function lived(at: Place): string {
    const { people } = at;
    if (!people) return at.countedWith?.note ?? `${data.words.noRecordLong} of how many people lived here.`;
    const { enslaved, total, groupsTotal } = people;
    const amount = (figure: Figure) => `${figure.kind === 'counted' || figure.value === undefined ? '' : 'about '}${figureText(figure)}`;
    if (!total) return `${upper(amount(enslaved!))} enslaved people were ${enslaved!.kind} in ${enslaved!.year}. No count of everyone was found.`;
    if (at.id === 'garifuna') return `${figureText(total)} who had surrendered to Britain were counted in ${total.year}. That is not the whole people.`;
    if (total.unit === 'families') return `${figureText(total)}, ${kindWords(total.kind, total.year)}.`;
    if (at.kind === 'maroon') return `${upper(amount(total))} people, all free, ${kindWords(total.kind, total.year)}.`;
    if (groupsTotal) return `${figureText(total)} people, ${kindWords(total.kind, total.year)}, not divided into groups. The last count that divides them, of ${groupsTotal.year}, found ${figureText(groupsTotal)}.`;
    if (!enslaved) {
      const said = total.note?.split(/(?<=\.) /).find((sentence) => sentence.includes('enslaved'));
      return `${upper(amount(total))} people, ${kindWords(total.kind, total.year)}${people.unsplit || people.white || people.freeOfColour ? '' : ', not divided into groups'}. ${people.unsplit ? 'The record does not tell the free from the enslaved.' : said ?? ''}`.trim();
    }
    // Numbers that may come from different counts are never set against each other as shares.
    if (!people.oneCount) return `${upper(amount(enslaved))} enslaved people were ${enslaved.kind} in ${enslaved.year}.`;
    if (enslaved.value === undefined) return `${upper(figureText(enslaved))} enslaved people, ${kindWords(enslaved.kind, enslaved.year)}.`;
    return `${upper(amount(enslaved))} of ${figureText(total)} people were enslaved, ${kindWords(total.kind, total.year)}.`;
  }

  function shippedFrom(id: string): { nodes: Node[]; keys: SourceKey[] } {
    const flows = data.goods.filter(({ from }) => from.includes(id));
    const gaps = data.goodsGaps.filter(({ places }) => places.includes(id));
    if (!flows.length && !gaps.length) return { nodes: [], keys: [] };
    return { nodes: [h3('Sugar shipped'), ...flows.flatMap((flow) => sugar(flow)), ...gaps.map(({ why }) => p(why))], keys: [...flows, ...gaps].flatMap((x) => x.sources ?? []) };
  }
  function sugar(flow: GoodsFlow): Node[] {
    const both = flow.from.length > 1 ? ` This is one amount for ${listed(flow.from.map(name))}.` : '';
    return [
      ...(flow.tonnes && flow.leg === 'first' ? [skein(flow.tonnes[0], THREAD)] : []),
      p(el('strong', {}, flow.tonnes ? `${number(flow.tonnes[0])} tonnes` : `${number(flow.value)} ${flow.unit}`), `, ${flow.kind}${flow.yearlyAverage ? ' as a yearly average around' : ' in'} ${flow.year}.`,
        flow.tonnes ? ` The record says ${number(flow.value)} ${flow.unit}.` : ` ${flow.noTonnes}`, both,
        flow.to.stated ? ` It went to ${flow.to.name === 'The Netherlands' ? 'the Netherlands' : flow.to.name}.` : ` ${flow.to.note}`),
      ...(flow.note ? [p(flow.note)] : []),
      ...(flow.leg === 'resale' ? [p('We do not draw it on the map, because light drawn twice would count the same sugar twice.')] : []),
      ...(flow.crossings.length > 1 ? [p('Ships left by two routes. The record does not say how the sugar was divided, so each is drawn with half the threads.')] : []),
    ];
  }

  function landed(flow: CaptiveFlow): Node[] {
    return [
      el('div', { class: 'tbl-figure' }, cuts(flow.averagePerYear, 330)),
      p(el('strong', {}, `${averageText(flow.averagePerYear)} people a year`), `, on average, were brought from Africa and landed alive in ${flow.to.replace(/^The /, 'the ')} from 1776 to 1800. That is ${number(flow.landed)} people in all, by SlaveVoyages’ model.`),
      ...(flow.note ? [p(flow.note)] : []),
      ...(flow.crossings.length > 1 ? [p(`On the map the strokes are cut once, on the way to ${name(flow.places[0]!)}.`)] : []),
    ];
  }
  const regions = (flow: CaptiveFlow | { byRegion: CaptiveFlow['byRegion'] }) => el('dl', { class: 'tbl-regions' }, ...flow.byRegion.filter((r) => r.landed > 0).map((r) => el('div', {},
    el('dt', {}, r.region), el('dd', {}, number(r.landed)), cuts(r.averagePerYear ?? 0, 330, 8, 3))));
  const captiveKeys = data.captives.sources;

  function saintDomingue(): Sheet {
    const { card } = data;
    const at = place.get('saint_domingue')!;
    const other = at.people!.otherCount!;
    const column = (label: string, people: NonNullable<Place['people']>, kind: string) => el('figure', {}, block(pieces(people), 26), el('figcaption', {}, el('strong', {}, figureText(people.total)), label, el('small', {}, kind)));
    const { passage, picture: view, captives, shipped } = card;
    const [left, top, right, bottom] = view.plate;
    return {
      title: card.name,
      lead: [p(card.where), el('p', { class: 'tbl-finding' }, card.finding)],
      body: [
        el('div', { class: 'tbl-two' }, column('the colony’s returns', at.people!, 'counted, 1788'), column('Moreau de Saint-Méry', { ...other } as NonNullable<Place['people']>, 'estimated, 1789')),
        el('p', { class: 'tbl-note' }, 'One square is 1,000 people. Solid squares were counted, slanted ones estimated.'),
        el('table', {}, el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'People'), el('th', { scope: 'col' }, 'Counted 1788'), el('th', { scope: 'col' }, 'Estimated 1789'))),
          el('tbody', {}, ...card.groups.map(({ group, label, figures }) => el('tr', {}, el('th', { scope: 'row' }, swatch(group as Part, 'counted'), label),
            ...figures.map((figure) => el('td', {}, el('b', {}, figureText(figure)))))),
            el('tr', {}, el('th', { scope: 'row' }, 'Everyone'), el('td', {}, el('b', {}, figureText(at.people!.total))), el('td', {}, el('b', {}, figureText(other.total)))))),
        h3('Why the two disagree'), p(card.disagreement),
        h3(`What it shipped to ${shipped.to} in ${shipped.year}`),
        ...shipped.goods.map((good) => el('div', { class: 'tbl-good' }, el('span', {}, upper(good.good)), el('b', {}, `${number(good.tonnes[0])} tonnes`), skein(good.tonnes[0], THREAD), el('small', {}, `${number(good.value)} ${good.unit}, counted`))),
        el('p', { class: 'tbl-note' }, `One whole thread is ${number(THREAD)} tonnes, as on the map. The last is cut to its share.`),
        p(shipped.note),
        h3('Who was landed here'),
        el('div', { class: 'tbl-figure' }, cuts(captives.averagePerYear, 352)),
        el('p', { class: 'tbl-note' }, `One stroke is 100 people landed alive in an average year, ${captives.period[0]} to ${captives.period[1]}, by SlaveVoyages’ model.`),
        p(captives.text), p(captives.bornInAfrica.text),
        el('h4', {}, LANDED), el('p', { class: 'tbl-note' }, ALL_YEARS), regions(captives),
        el('figure', { class: 'tbl-picture' },
          el('div', { style: `aspect-ratio:${(view.width * (right - left)).toFixed(0)}/${(view.height * (bottom - top)).toFixed(0)}` },
            el('img', { src: picture, alt: view.alt, width: view.width, height: view.height, loading: 'lazy', style: `width:${(100 / (right - left)).toFixed(3)}%;margin-left:${(-100 * left / (right - left)).toFixed(3)}%;margin-top:${(-100 * top * view.height / (view.width * (right - left))).toFixed(3)}%` })),
          el('figcaption', {}, view.caption, el('small', {}, `${view.maker}, ${view.year}. `, el('a', { href: view.page, target: '_blank', rel: 'noreferrer' }, view.credit)))),
        el('blockquote', {}, el('p', { class: 'tbl-voice' }, `“${passage.translation}”`), el('footer', {}, el('strong', {}, `${passage.speaker}, ${passage.year}. `), `${passage.who} ${passage.writtenDownBy} ${passage.setting}`),
          el('p', { lang: passage.language, class: 'tbl-original' }, passage.text), el('small', {}, passage.translatedBy)),
        h3('What we did not find'), ...card.notFound.map((text) => p(text)),
        sources(card.sources),
      ],
    };
  }

  function placePage(id: string): Sheet {
    if (id === data.card.place) return saintDomingue();
    const at = place.get(id)!;
    const { holder, alsoHeldBy, claimedBy } = at;
    const own = holder.kind !== 'empire';
    const crown = (word: string) => (word === 'Netherlands' ? 'the Netherlands' : word);
    const holderName = holder.name === 'Accompong' ? 'the Maroons of Accompong' : own ? `the ${holder.name}` : crown(holder.name);
    const shipped = shippedFrom(id);
    const flows = data.captives.flows.filter((flow) => flow.places.includes(id));
    const events = data.events.map((event, i) => ({ event, i })).filter(({ event }) => event.places.includes(id));
    const near = data.places.filter((other) => other.onIsland === id);
    const { people } = at;
    const figures = people ? [people.enslaved, people.freeOfColour, people.white, people.native, people.total, people.groupsTotal, ...(people.unsplit ?? [])].filter((f): f is Figure => Boolean(f)) : [];
    const joint = data.jointRecords.find((r) => r.id === at.countedWith?.record);
    const keys = [...figures, ...(joint ? [joint.figure] : [])].flatMap((f) => f.sources).concat(people?.sources ?? [], shipped.keys, flows.length ? captiveKeys : [], holder.sources ?? [], claimedBy?.sources ?? []);
    return {
      title: at.name.replace(' (Hispaniola)', ''),
      lead: [
        ...(own ? [] : [el('p', { class: 'tbl-finding' }, lived(at))]),
        p(own ? `This ground was held by ${holderName}.` : holder.basis === 'recalled' ? `We believe that ${holderName} held it in 1788.` : `Held by ${holderName}${alsoHeldBy ? ` and ${crown(alsoHeldBy.name)}` : ''} in 1788.`),
        ...(own ? [el('p', { class: 'tbl-finding' }, lived(at))] : []),
        ...(claimedBy ? [p(/claimed/.test(claimedBy.note) ? claimedBy.note : `${upper(listed(claimedBy.by.map(crown)))} claimed it. ${claimedBy.note}`)] : []),
        ...(holder.note ? [p(holder.note)] : []),
        ...(at.approximate ? [p(el('small', {}, `Where the mark stands: ${at.approximate}`))] : []),
      ],
      body: [
        ...peopleOf(at),
        ...(near.length ? [h3('They held ground on this island'), el('p', { class: 'tbl-links' }, ...near.map((other) => link(other.id)))] : []),
        ...(at.onIsland ? [p('On the island of ', link(at.onIsland), '.')] : []),
        ...shipped.nodes,
        ...(flows.length ? [h3('Who was landed here'), ...flows.flatMap(landed)] : []),
        ...(events.length ? [h3('Events'), ...events.map(({ event, i }) => p(el('button', { type: 'button', class: 'tbl-link', onclick: () => go({ type: 'event', at: i }) }, `${event.year}. ${event.title}`)))] : []),
        ...(keys.length ? [sources(keys.map((source) => ({ source })), figures.some((f) => f.verification === 'search_snippet'))] : []),
      ],
    };
  }

  const lines = ({ tonnes, crossings }: GoodsFlow) => { const each = threadsOf(tonnes![0] / crossings.length); return `${each === 1 ? 'one' : each}${crossings.length > 1 ? ' on each of two routes' : ''}`; };
  function sugarPage(id: string): Sheet {
    const flow = data.goods.find((g) => g.id === id)!;
    return {
      title: `Sugar from ${listed(flow.from.map((x) => name(x)))}`,
      lead: [p(flow.to.stated ? `Shipped to ${flow.to.name === 'The Netherlands' ? 'the Netherlands' : flow.to.name}.` : flow.to.note!)],
      body: [...sugar(flow).slice(0, flow.to.stated ? undefined : 9), p('Enslaved people did the work of field and mill.'), p(`On the map the width of a line follows its weight, a thread for each ${number(THREAD)} tonnes, to the nearest thread${flow.tonnes ? `: here ${lines(flow)}` : ''}. ${data.words.schematic}`),
        el('p', { class: 'tbl-links' }, ...flow.from.map((id) => link(id))), sources(flow.sources.map((source) => ({ source })), flow.verification === 'search_snippet')],
    };
  }
  function peoplePage(crossing: string): Sheet {
    const flows = data.captives.flows.filter((flow) => flow.crossings.includes(crossing));
    const { diedAtSea } = data.captives;
    return {
      title: `From Africa to ${listed(flows.map(({ to }) => to.replace(/^The /, 'the ')))}`,
      lead: [p('People taken captive in Africa and landed here, from 1776 to 1800.')],
      body: [...flows.flatMap((flow) => [...landed(flow), el('h4', {}, LANDED), el('p', { class: 'tbl-note' }, ALL_YEARS), regions(flow)]),
        p('One stroke is 100 people landed alive in an average year. ', data.captives.averageMeans),
        p(`Many did not live to be landed. For the whole Caribbean and the Guianas in these 25 years, the same model puts the number of people who died at sea at ${number(diedAtSea.people)}.`),
        p(data.captives.note), p(data.words.schematic),
        el('p', { class: 'tbl-links' }, ...[...new Set(flows.flatMap(({ places }) => places))].map((id) => link(id))), sources(captiveKeys.map((source) => ({ source }))), p(el('small', {}, data.captives.credit))],
    };
  }
  function eventPage(i: number): Sheet {
    const event = data.events[i]!;
    return { title: event.title, lead: [el('p', { class: 'tbl-year' }, String(event.year))], body: [p(event.text), el('p', { class: 'tbl-links' }, ...event.places.map((id) => link(id))), sources(event.sources.map((source) => ({ source })))] };
  }
  function areaPage({ held, claim }: { held?: AreaProperties; claim?: AreaProperties }): Sheet {
    const area = held ?? claim;
    if (!area) return { title: 'Not drawn yet', lead: [p('Who held this land in 1788 is not drawn on this map yet. That is a gap in our work. It does not mean that no record was found.')], body: [] };
    const ground = GROUNDS[area.place] ?? name(area.place);
    if (!held) return { title: ground, lead: [p(`${upper(HOLDERS[claim!.holder!]!)} claimed this ground.`), p('This map does not show who held it.')], body: [p(claim!.note ?? '')] };
    return {
      title: ground, lead: [p(`Held by ${HOLDERS[held.holder!]}.`), ...(claim ? [p(`${upper(HOLDERS[claim.holder!]!)} claimed it.`)] : [])],
      body: [p(held.note ?? ''), p(LEVELS[held.level ?? 'inferred'])],
    };
  }

  /** One line for the pointer. */
  function brief(subject: Subject): [string, string] {
    if (subject.type === 'place') {
      const at = place.get(subject.id)!;
      return [at.name.replace(' (Hispaniola)', ''), lived(at)];
    }
    if (subject.type === 'event') return [String(data.events[subject.at]!.year), data.events[subject.at]!.title];
    if (subject.type === 'sugar') {
      const flow = data.goods.find((g) => g.id === subject.id)!;
      return [`Sugar from ${listed(flow.from.map(name))}`, `${flow.tonnes ? `about ${about(flow.tonnes[0])} tonnes` : `${number(flow.value)} ${flow.unit}`}, ${kindWords(flow.kind, flow.year)}`];
    }
    if (subject.type === 'people') {
      const flows = data.captives.flows.filter((flow) => flow.crossings.includes(subject.id));
      return ['People brought from Africa', flows.map((f) => `${averageText(f.averagePerYear)} a year to ${f.to.replace(/^The /, 'the ')}`).join('; ') + ', average for 1776 to 1800, SlaveVoyages’ model'];
    }
    const { held, claim } = subject;
    if (held) return [`Held by ${HOLDERS[held.holder!]}`, claim ? `Claimed by ${HOLDERS[claim.holder!]}` : ''];
    return claim ? [`Claimed by ${HOLDERS[claim.holder!]}`, 'Who held it is not shown on this map'] : ['Not drawn on this map yet', ''];
  }

  return {
    brief, lived: (id: string) => lived(place.get(id)!),
    of(subject: Subject): Sheet {
      if (subject.type === 'place') return placePage(subject.id);
      if (subject.type === 'sugar') return sugarPage(subject.id);
      if (subject.type === 'people') return peoplePage(subject.id);
      return subject.type === 'event' ? eventPage(subject.at) : areaPage(subject);
    },
  };
}
