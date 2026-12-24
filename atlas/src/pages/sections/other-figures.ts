// Figures that are neither people alive here, nor people on the move, nor goods over the years: prices of people, deaths at sea, sugar works, taxes
// and the like. Which part of the page tells each of them, and in what words. Each stands alone with its own year: nothing is added up or joined.
import type { PageFact, PlaceFile } from '../../model/data.ts';
import { range, reaches } from '../../model/rules.ts';
import { amount, span } from '../SourceDrawer.tsx';
import { labelOf, who } from './people-chart.ts';
import { away, REACH } from './trade-ribbons.ts';

/** A heading under which such figures stand, and what must be said over all of them. */
export const PARTS = {
  // People
  sea: { title: 'Deaths at sea' },
  some: { title: 'Some of the people', note: 'These figures count people at one kind of work, of one standing or in one place. They do not say how many lived here.' },
  lives: { title: 'Births, deaths and shares of the people' },
  free: { title: 'People who escaped or were set free' },
  houses: { title: 'Houses' },
  on: { title: 'People sent on, as a share' },
  promised: { title: 'Contracts to bring captives', note: 'What was allowed, promised or claimed. None of these figures is a count of people landed.' },
  // Work
  needed: { title: 'People needed for the work' },
  works: { title: 'Sugar works, plantations and herds' },
  income: { title: 'Incomes' },
  prices: { title: 'People bought, sold and priced as property', note: 'These are prices of people, in the money or goods of the source.' },
  // Trade
  terms: { title: 'Prices, weights and debts' },
  // Rule from Europe
  taxes: { title: 'Taxes and costs' },
  land: { title: 'Land sold, left or fought over in court' },
} satisfies Record<string, { title: string; note?: string }>;
export type Part = keyof typeof PARTS;
export const IN = {
  people: ['some', 'lives', 'free', 'houses'], moved: ['on', 'promised'], work: ['needed', 'works', 'income', 'prices'], trade: ['terms'], rule: ['taxes', 'land'],
} satisfies Record<string, Part[]>;

/** By the metric: the scope is printed after the words. */
const BY_METRIC: Record<string, [Part, string]> = {
  workers: ['some', 'People at work'], servants: ['some', 'Servants'], landowners: ['some', 'Landowners'], church_members: ['some', 'Members of the church'],
  births: ['lives', 'Births'], deaths: ['lives', 'Deaths'], runaways: ['free', 'People who escaped'], people_freed: ['free', 'People set free'], houses: ['houses', 'Houses'],
  captives_promised: ['promised', 'People allowed or promised'],
  sugar_works: ['works', 'Sugar works'], other_works: ['works', 'Plantations'], acres_in_cane: ['works', 'Land planted in sugar cane'], livestock: ['works', 'Cattle'],
  captive_price: ['prices', 'Price of one person'], sugar_price: ['terms', 'Price of sugar'], royal_revenue: ['taxes', 'Taxes and duties'],
};
/** By the scope, where many figures of a series share it, or by the item: a share, a rate or a single case says nothing until it is said of what. The words hold the scope. */
const BY_RECORD: Record<string, [Part, string]> = {
  'only people put on slave ships': ['sea', 'Not landed, of all the people put on slave ships: nearly all of them died at sea, and a few were landed elsewhere or freed'],
  'flow_slave_trade/obs/065': ['sea', 'Died on the crossing, of the people bought on voyages that witnesses described to Parliament'],
  'flow_slave_trade/obs/066': ['sea', 'Died at sea, of the people carried to Montego Bay in 38 ships'],
  'flow_slave_trade/obs/067': ['sea', 'Sailors lost in one voyage, of the crews of slave ships from Liverpool and Bristol'],

  'guianas/obs/002': ['some', 'Staff of the West India Company'],
  'bermuda_bahamas/obs/050': ['some', 'Salt rakers'],
  'saint_domingue/obs/046': ['some', 'Workers on the plantations, free by law but bound to the estates'],
  'barbados/obs/013': ['some', 'Servants still under indenture'],
  'dutch_antilles/obs/012': ['some', 'Free servants'],
  'maroons/obs/014': ['some', 'People old enough to confess, in the church’s count'],
  'taino_kalinago/obs/004': ['some', 'Men in one town on the north coast'],
  'taino_kalinago/obs/005': ['some', 'The greatest chiefs'],
  'taino_kalinago/obs/006': ['some', 'Chiefs at one gathering in Xaraguá'],
  'taino_kalinago/obs/007': ['some', 'Rowers in the largest canoe that Columbus saw'],
  'taino_kalinago/obs/011': ['some', 'Lucayans found by one ship that searched the islands'],
  'taino_kalinago/obs/012': ['some', 'Native fighters in one night attack on Spaniards'],
  'taino_kalinago/obs/013': ['some', 'People of working age assigned with one chief'],
  'taino_kalinago/obs/019': ['some', 'The guard of the Kalinago chief at one meeting'],
  'taino_kalinago/obs/020': ['some', 'Garifuna men at one meeting'],
  'bermuda_bahamas/obs/041': ['some', 'Pirates who surrendered to Governor Rogers'],
  'leeward_islands/obs/047': ['some', 'Native people enslaved on Sir Thomas Warner’s own plantation'],

  'saint_domingue/obs/047': ['lives', 'Working life of an enslaved person who had outlived the first years in the colony'],
  'saint_domingue/obs/048': ['lives', 'Died within three years of landing, of the Africans brought in'],
  'saint_domingue/obs/049': ['lives', 'Deaths beyond births in a year, as a share of the enslaved people'],
  'suriname/obs/049': ['lives', 'Deaths beyond births in a year, among enslaved people'],
  'barbados/obs/034': ['lives', 'Born in Barbados, of the enslaved people on 22 plantations'],
  'santo_domingo/obs/010': ['lives', 'Children, of the Native people listed in the allotment'],
  'taino_kalinago/obs/030': ['lives', 'Died of smallpox, of the Kalinago whom the epidemic reached'],
  'guianas/obs/033': ['lives', 'Settlers from Europe who died of disease'],
  'leeward_islands/obs/052': ['lives', 'People executed after the alleged conspiracy of 1736'],
  'barbados/obs/036': ['lives', 'Burials written down by eleven parishes'],
  'taino_kalinago/obs/027': ['lives', 'Native descent in the mother’s line, of the people in a DNA sample'],

  'maroons/obs/004': ['free', 'People who escaped in a year, among those newly landed from Africa'],
  'maroons/obs/011': ['free', 'People in Domingo Bioho’s first group'],
  'maroons/obs/045': ['free', 'Enslaved people who had run away or been carried off during the war with the Caribs'],
  'puerto_rico_trinidad/obs/007': ['free', 'Native people of the island whom the bishop recognised as free'],

  'only people brought in, on the customs list': ['on', 'Sent out again, of the people brought in on the customs list'],
  'flow_slave_trade/obs/045': ['on', 'Taken to the Spanish mainland, Cuba or Puerto Rico, of the people on known voyages between American ports'],
  'flow_slave_trade/obs/056': ['on', 'Sold to French buyers, of the captives newly landed'],
  'flow_slave_trade/obs/074': ['promised', 'What the French Guinea Company said it had delivered under the whole contract'],

  'santo_domingo/obs/038': ['needed', 'Enslaved workers needed for one large water-powered mill'],
  'santo_domingo/obs/039': ['works', 'Cost of building and equipping one large water-powered mill'],
  'flow_sugar/obs/068': ['works', 'Sugar made in a year for each enslaved person, on one model estate'],
  'jamaica/obs/056': ['income', 'How unequal incomes were, from 0, where all have the same, to 1, where one person has everything'],

  'flow_slave_trade/obs/064': ['prices', 'Price of one person on the African coast'],
  'taino_kalinago/obs/009': ['prices', 'Price of one Lucayan, as fixed for raiders'],
  'taino_kalinago/obs/010': ['prices', 'Price of one Lucayan sold as a pearl diver'],
  'santo_domingo/obs/049': ['prices', 'Price at which an enslaved woman could buy her own freedom'],
  'suriname/obs/047': ['prices', 'Value set on each person handed over as ransom'],
  'flow_sugar/obs/080': ['prices', 'Raw sugar taken as the price of one enslaved African'],
  'flow_sugar/obs/081': ['prices', 'Raw sugar taken as the price of one enslaved African'],
  'flow_slave_trade/obs/082': ['prices', 'Value set on the people sold from Liverpool ships'],
  'flow_slave_trade/obs/083': ['prices', 'Profit on each person sold, on six Liverpool voyages'],

  'flow_sugar/obs/066': ['terms', 'Price of molasses at Léogane'],
  'flow_sugar/obs/067': ['terms', 'Price of French molasses smuggled into Philadelphia'],
  'suriname/obs/087': ['terms', 'Weight of one hogshead of sugar when it was loaded'],
  'suriname/obs/088': ['terms', 'Weight of one hogshead of sugar, as reckoned for a ransom'],
  'suriname/obs/050': ['terms', 'Owed by the planters to merchants in Holland'],
  'dutch_antilles/obs/054': ['terms', 'Came from Saint-Domingue, of the French sugar brought in'],

  'only what the royal treasurer at Seville received': ['taxes', 'Received from all the Indies by the royal treasurer at Seville'],
  'cuba/obs/046': ['taxes', 'Income of the Crown from the island'],
  'cuba/obs/047': ['taxes', 'Income of the Crown from the island'],
  'puerto_rico_trinidad/obs/046': ['taxes', 'Income of the Crown from the island'],
  'puerto_rico_trinidad/obs/047': ['taxes', 'Income of the Crown from the island'],
  'maroons/obs/012': ['taxes', 'Cost of the war on Domingo Bioho’s people'],
  'taino_kalinago/obs/021': ['land', 'Damages won in court by the Garifuna chief Chatoyer, for wood cut on his land'],
  'taino_kalinago/obs/025': ['land', 'Land said to have been left to the Kalinago at Salybia'],
  'taino_kalinago/obs/026': ['land', 'Land near Morne Ronde for people who had not been deported'],
  'ceded_islands/obs/058': ['land', 'Land sold by the Crown at auction'],
};

/** Units as the files have them, where a reader would stumble. What one person cost is said by the words beside it. */
const UNITS: [RegExp, string][] = [
  [/^index from 0 to 1$/, ''], [/ per person$/, ''], [/^people per mills$/, 'people'], [/^gold pesos per Spanish arrobas$/, 'gold pesos for 25 pounds'], [/^(shillings sterling) per cwt$/, '$1 a hundredweight'],
  [/^pence per gallon$/, 'pence a gallon'], [/^head$/, 'cattle'], [/^persons of working age$/, 'people'], [/^persons with bows$/, 'people with bows'], [/^principal kings$/, 'chiefs'], [/^Dutch lb$/, 'Dutch pounds'], [/^kilograms, when loaded in Suriname$/, 'kilograms'], [/^piezas de Indias, whole contract$/, 'piezas de Indias'],
];

export interface Told { fact: PageFact; part: Part; label: string; /** Whom or what the figure covers, where the label does not say it. */ scope: string; amount: string; years: string }

/** How a figure of this kind is told, or null where another part of the page has it: People, People brought or sent, and goods over the years. */
export function toldAs(fact: PageFact): Told | null {
  const record = BY_RECORD[fact.id] ?? BY_RECORD[fact.scope], [part, label] = record ?? BY_METRIC[fact.metric] ?? [];
  if (!part || !label) return null;
  const several = fact.years !== undefined && fact.years[0] !== fact.years[1];
  const unit = UNITS.reduce((words, [from, to]) => words.replace(from, to), fact.unit.replace(/ in the period$/, several ? '' : ', over several years'));
  // Whose births or whose price it was. Of money and works a file says `n/a`, or names the people whom the price was set on.
  const whom = !record && fact.basis === 'people' && !['n/a', 'total', 'other', 'african_all'].includes(fact.group) && part !== 'promised' ? labelOf(fact.group) : '';
  return {
    fact, part, label, amount: (amount({ ...fact, unit }) ?? 'number not known').trim(), years: several ? span(fact.years!) : String(fact.year),
    scope: record ? '' : [whom, fact.scope === 'whole' ? '' : fact.scope].filter(Boolean).join(', '),
  };
}

/** The atlas ends in 1804. A study of our own time is no figure of any of its years. */
export const isOfToday = ({ year }: PageFact): boolean => year > 1900;

const known = new WeakMap<PlaceFile, Told[]>();
/** All such figures of a page, in order of time: worked out once, since every section asks for them in every year. */
export function toldIn(file: PlaceFile): Told[] {
  const all = known.get(file) ?? file.facts.flatMap((fact) => toldAs(fact) ?? []).sort((a, b) => a.fact.year - b.fact.year);
  known.set(file, all);
  return all;
}

const kindOf = ({ label, scope, fact }: Told) => [label, scope, fact.unit].join('|');
/** Of each kind the nearest within twelve years, if no break lies between; of two equally near the earlier. */
function nearestOf(all: Told[], year: number): Told[] {
  const able = all.filter(({ fact }) => away(fact, year) <= REACH && reaches(fact, year));
  return able.filter((one) => {
    const gap = away(one.fact, year);
    return !able.some((other) => kindOf(other) === kindOf(one) && (away(other.fact, year) < gap || (gap > 0 && away(other.fact, year) === gap && other.fact.year < one.fact.year)));
  });
}

/** The figures of one part for a year: those that stand open, and all others, which stand under their own years. As under Work, nothing is said to be missing. */
export function forYear(file: PlaceFile, part: Part, year: number): { now: Told[]; then: Told[]; today: Told[] } {
  const all = toldIn(file).filter((one) => one.part === part);
  const today = all.filter(({ fact }) => isOfToday(fact)), past = all.filter((one) => !today.includes(one)), now = nearestOf(past, year);
  return { now, then: past.filter((one) => !now.includes(one)), today };
}

// ---- Where no figure says how many lived here

const SOME = ['workers', 'servants', 'landowners', 'church_members'];
const OTHERS: Record<string, string> = { fighting_men: 'men able to fight', households: 'households', tributaries: 'people on tax lists' };
/**
 * Counts of some of the people, or of households, near the year: `800 salt rakers`. A page that has no figure for everyone tells them beside those words.
 * Soldiers are left out: a garrison says nothing of the people of a place.
 */
export function someOf(file: PlaceFile, year: number): { fact: PageFact; words: string; years: string }[] {
  const others = file.facts.filter((fact) => fact.metric in OTHERS && range(fact)).map((fact): Told => (
    { fact, part: 'some', label: OTHERS[fact.metric]!, scope: who(fact).part, amount: '', years: span(fact.years ?? [fact.year, fact.year]) }));
  return nearestOf([...toldIn(file).filter(({ fact }) => SOME.includes(fact.metric)), ...others], year).map(({ fact, label, scope, years }) => ({ fact, years, words: `${amount({ ...fact, unit: '' })!.trim()} ${label.charAt(0).toLowerCase()}${label.slice(1)}${scope && ` (${scope})`}` }));
}
