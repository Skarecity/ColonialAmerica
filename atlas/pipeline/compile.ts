// `npm run data`: turns the dossiers and the curated tables into the files the atlas loads (src/model/data.ts describes them).
// It works out no history of its own. It leaves out what the rulebook leaves out, says where each thing came from, and decides once,
// here, what the map may show in which year, so that nothing is counted twice.
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import type {
  AtlasEvent, CountedWith, CoverageFile, CrossingPeriod, Crossings, FlowsFile, FullCite, Holding, HoldingsFile, Line, MapFact, MapFlow,
  PageData, PageFact, PageFlow, PageTie, PlaceFile, PlaceRow, Source, Span, TradeFile, Within,
} from '../src/model/data.ts';
import { APART } from '../src/map/layers/land.ts';
import { spanOf as yearsNamed } from '../src/model/periods.ts';
import { range, segments } from '../src/model/rules.ts';
import type { Cite, Fact } from '../src/model/types.ts';
import { load } from './load.ts';
import type { CuratedPlace, Entry, FullDossier, Happening, Inputs, Movement, Observation, PrintedTable, Relation, Transfer, VoyagePeriod } from './load.ts';
import { endOf, unitOf, weightOf } from './validate.ts';
import type { Break, JudgedFact, JudgedFlow, Rules } from './validate.ts';

/** The years of the slider. */
const FIRST = 1492;
const LAST = 1804;
/** History rule: how far from its own year a record may still stand in for a year without one. */
const REACH = 12;
/** Groups of one return from different years never add up exactly. Beyond this much more than everybody, one of them is of another time. */
const TOO_MANY = 1.1;
/** A line carried from another year may show up to this many times what its place sent out in a nearer year. */
const TOO_MUCH = 2;

// ---- Choices made here, because no curated table holds them yet ------------------------------------------------------------------------

/**
 * Where the names in an event's words do not give its places. `drop`: a namesake, a comparison, or someone's later life. `add`: where
 * it happened or whom it touched, though the words name a town, a river or a leader that places.json does not have. `page`: a page that
 * tells it too, though the event is not pinned there: the point of the Maroons as a whole lies in the open sea.
 */
const EVENT_PLACES: Record<string, { drop?: string[]; add?: string[]; page?: string }> = {
  'bermuda_bahamas/evt/001': { add: ['bahamas'] },
  'bermuda_bahamas/evt/004': { drop: ['west_indies'], add: ['bermuda'] },
  'bermuda_bahamas/evt/005': { drop: ['grenada', 'st_georges_grenada'], add: ['st_george_bermuda'] },
  'bermuda_bahamas/evt/014': { add: ['bahamas'] },
  'ceded_islands/evt/006': { add: ['st_vincent'] },
  'cuba/evt/001': { add: ['taino'] },
  'cuba/evt/003': { add: ['taino'] },
  'cuba/evt/011': { drop: ['saint_domingue'] },
  'cuba/evt/013': { drop: ['spanish_america'] },
  'danish_west_indies/evt/007': { add: ['st_john'] },
  'danish_west_indies/evt/012': { drop: ['new_york'] },
  'dutch_antilles/evt/007': { add: ['curacao'] },
  'dutch_antilles/evt/008': { drop: ['albany', 'new_york'] },
  'dutch_antilles/evt/013': { add: ['curacao'] },
  'flow_slave_trade/evt/003': { add: ['spanish_america'] },
  'flow_slave_trade/evt/005': { add: ['spanish_america'] },
  'flow_slave_trade/evt/006': { add: ['spanish_america'] },
  'flow_sugar/evt/006': { add: ['british_north_america'] },
  'flow_sugar/evt/007': { add: ['british_north_america'] },
  'guianas/evt/001': { add: ['guianas'] },
  'guianas/evt/002': { drop: ['brazil'] },
  'guianas/evt/003': { add: ['kalina'] },
  'guianas/evt/007': { drop: ['canada_new_france'] },
  'jamaica/evt/003': { drop: ['santo_domingo'] },
  'jamaica/evt/004': { drop: ['cuba'] },
  'jamaica/evt/005': { add: ['panama_cartagena', 'panama_city'] },
  'jamaica/evt/010': { drop: ['british_west_indies'] },
  'jamaica/evt/014': { page: 'maroons' },
  'leeward_islands/evt/015': { drop: ['guadeloupe'] },
  'maroons/evt/002': { add: ['panama_cartagena', 'panama_maroons'] },
  'maroons/evt/007': { add: ['palmares'] },
  'maroons/evt/009': { add: ['moore_town'] },
  'maroons/evt/010': { add: ['jamaica'] },
  'maroons/evt/011': { add: ['suriname'] },
  'maroons/evt/012': { add: ['suriname'] },
  'maroons/evt/013': { add: ['suriname'] },
  'maroons/evt/014': { add: ['bahoruco', 'saint_domingue', 'santo_domingo'] },
  'maroons/evt/015': { add: ['acadia_nova_scotia', 'trelawny_town'] },
  'martinique_guadeloupe/evt/007': { drop: ['kalinago'] },
  'puerto_rico_trinidad/evt/001': { drop: ['santo_domingo', 'trinidad'], add: ['taino'] },
  'puerto_rico_trinidad/evt/002': { add: ['puerto_rico'] },
  'puerto_rico_trinidad/evt/003': { drop: ['san_juan', 'santo_domingo'], add: ['puerto_rico', 'taino'] },
  'puerto_rico_trinidad/evt/005': { add: ['puerto_rico', 'taino'] },
  'puerto_rico_trinidad/evt/013': { drop: ['spanish_america'] },
  'saint_domingue/evt/002': { add: ['guadeloupe', 'martinique'] },
  'saint_domingue/evt/005': { page: 'maroons' },
  // Santo Domingo tells of the same days itself, with the end of slavery.
  'saint_domingue/evt/013': { drop: ['santo_domingo'] },
  'santo_domingo/evt/002': { add: ['taino'] },
  'santo_domingo/evt/003': { add: ['taino'] },
  'santo_domingo/evt/005': { add: ['taino'] },
  'suriname/evt/008': { drop: ['maroons'], page: 'maroons' },
  'suriname/evt/011': { drop: ['maroons'], page: 'maroons' },
  'suriname/evt/013': { drop: ['maroons'], page: 'maroons' },
  'taino_kalinago/evt/001': { add: ['santo_domingo'] },
  'taino_kalinago/evt/002': { add: ['santo_domingo', 'taino'] },
  'taino_kalinago/evt/003': { add: ['santo_domingo'] },
  'taino_kalinago/evt/004': { add: ['taino'] },
  'taino_kalinago/evt/009': { add: ['kalinago'] },
  'taino_kalinago/evt/010': { drop: ['barbados'] },
  'taino_kalinago/evt/011': { add: ['taino'] },
  'taino_kalinago/evt/013': { add: ['baliceaux'] },
  'taino_kalinago/evt/014': { add: ['baliceaux', 'st_vincent'] },
};

/**
 * Events that two dossiers tell. The first is left out and the second, the better sourced, is kept, so that one peace does not look
 * like two. A trade's own file keeps its telling.
 */
const RETOLD: Record<string, string> = {
  'ceded_islands/evt/003': 'martinique_guadeloupe/evt/005',
  'ceded_islands/evt/013': 'taino_kalinago/evt/014',
  'flow_slave_trade/evt/011': 'cuba/evt/010',
  'jamaica/evt/009': 'maroons/evt/010',
  'martinique_guadeloupe/evt/006': 'saint_domingue/evt/002',
  'saint_domingue/evt/008': 'maroons/evt/014',
  'suriname/evt/009': 'maroons/evt/012',
  'suriname/evt/010': 'maroons/evt/013',
  'taino_kalinago/evt/008': 'martinique_guadeloupe/evt/005',
};

/** What a kept telling still needs: a title that says no more than its words do, or the caution of the one left out. */
const EVENT_WORDS: Record<string, { title?: string; warn?: string }> = {
  'maroons/evt/010': { title: 'Peace with Cudjoe' },
  'taino_kalinago/evt/014': { warn: 'How many people were shipped is not settled: one account has 2,248 put aboard, another 2,026 landed, and we have seen both only in search results.' },
  'leeward_islands/evt/002': { warn: 'This was about 1626. Edwards, whom we read, gives no year.' },
  'bermuda_bahamas/evt/006': { warn: 'The account that we follow gives no year. A history of 1902 has 1648, and another, of 1905, has 1649.' },
  'bermuda_bahamas/evt/015': { warn: 'The year is approximate.' },
};

/** Events whose year is the usual one and no more: the passage that we read tells what happened and gives no year. */
const YEAR_NOT_READ = new Set(['santo_domingo/evt/003', 'santo_domingo/evt/007', 'suriname/evt/004']);

/** One end of a movement of people that its name gives too broadly. */
const FLOW_ENDS: Record<string, { from?: string; to?: string }> = {
  // The raids of 1509 to 1518 were on the Lucayan people of the Bahamas, not on Bermuda.
  'santo_domingo/flw/002': { from: 'bahamas' },
  'taino_kalinago/flw/001': { from: 'bahamas' },
  // Edwards names St Kitts, Martinique and Hispaniola. The caution says that nobody knows how many went to each.
  'leeward_islands/flw/012': { from: 'st_kitts', to: 'martinique' },
  // The sources write of Puerto Rico alone.
  'puerto_rico_trinidad/flw/001': { from: 'puerto_rico' },
  'puerto_rico_trinidad/flw/002': { from: 'puerto_rico' },
  'puerto_rico_trinidad/flw/003': { from: 'puerto_rico' },
  'puerto_rico_trinidad/flw/004': { from: 'puerto_rico' },
  'puerto_rico_trinidad/flw/005': { to: 'puerto_rico' },
  'puerto_rico_trinidad/flw/006': { to: 'puerto_rico' },
  'puerto_rico_trinidad/flw/007': { from: 'puerto_rico' },
  'puerto_rico_trinidad/flw/008': { to: 'puerto_rico' },
};

/** Texts that claim more than their sources do: a caution to add, or words closer to the passage that was read. */
const TOLD_WORDS: Record<string, { text?: string; labour?: string; warn?: string }> = {
  'barbados/rel/004': { warn: 'Later historians dispute that Dutch ships brought most of the captives.' },
  'barbados/eco/007': {
    labour: 'Enslaved and free Black hucksters',
    text: 'The enslaved took an active part in the island\'s food market. They sold vegetables they had grown or saved from rations, small livestock, poultry, fodder and firewood, in spite of laws meant to stop them. Many townspeople, white people among them, depended on it.',
  },
  // The people sold are named by the text, never as what a ship carried.
  'ceded_islands/eco/006': { labour: 'Merchants and ship crews' },
  'flow_sugar/eco/010': { labour: 'Ship crews' },
};

/**
 * Records of goods, and of dealings with others, that name a place and do not belong on its page: the copper, timber or trade was another
 * place’s, which this one only bought from or depended on, or the name is that of a namesake. The page of the right place keeps each.
 */
const ONLY_NAMED: Record<string, string[]> = {
  // Copper from El Cobre near Santiago, at the other end of Cuba. The gun foundries of Havana took some of it.
  'cuba/eco/010': ['havana'],
  // Martinique was the market, and Guadeloupe one of the islands that had to buy and sell there.
  'martinique_guadeloupe/eco/008': ['guadeloupe'],
  // The parish of St George in the east of Jamaica, not the town in Bermuda.
  'maroons/rel/019': ['st_george_bermuda'],
  // Cut on estates for building in the colony. The enslaved woodcutters could sell the offcuts in the town.
  'suriname/eco/004': ['paramaribo'],
};

/** Areas of areas/caribbean.geojson that are no place of their own, and the place whose page tells who held them. */
const AREA_PAGES: Record<string, string> = {
  caicos: 'turks_islands',
  cayman_islands: 'jamaica',
  martinique_capesterre: 'martinique',
  st_barthelemy: 'martinique_guadeloupe',
  st_martin_dutch: 'st_martin',
  st_martin_french: 'st_martin',
  st_vincent_windward: 'st_vincent',
};

/** The destinations of the SlaveVoyages table: our places for each, and the name to print where the table's own would mislead. */
const DESTINATIONS: Record<string, { places: string[]; name?: string }> = {
  Africa: { places: ['african_origins'], name: 'Landed again in Africa' },
  Amazonia: { places: ['maranhao_para'] },
  Antigua: { places: ['antigua'] },
  Bahia: { places: ['bahia'] },
  Barbados: { places: ['barbados'] },
  'Brazil unspecified': { places: ['brazil'], name: 'Brazil, port not known' },
  'British Guiana': { places: ['berbice', 'demerara', 'essequibo'], name: 'Berbice, Demerara and Essequibo' },
  'Carolinas / Georgia': { places: ['carolinas_georgia'] },
  Chesapeake: { places: ['chesapeake'] },
  Cuba: { places: ['cuba'] },
  'Danish West Indies': { places: ['danish_west_indies'] },
  Dominica: { places: ['dominica'] },
  'Dutch Caribbean': { places: ['dutch_antilles'] },
  'Dutch Guianas': { places: ['dutch_guianas'] },
  Europe: { places: ['europe'] },
  'French Caribbean unspecified': { places: ['french_caribbean'], name: 'French Caribbean, island not known' },
  'French Guiana': { places: ['cayenne'] },
  Grenada: { places: ['grenada'] },
  Guadeloupe: { places: ['guadeloupe'] },
  'Gulf states': { places: ['louisiana_illinois', 'florida'] },
  Jamaica: { places: ['jamaica'] },
  Martinique: { places: ['martinique'] },
  'Montserrat / Nevis': { places: ['montserrat', 'nevis'], name: 'Montserrat and Nevis together' },
  'Northern U.S.': { places: ['british_north_america'], name: 'Northern colonies of North America' },
  'Other British Caribbean': { places: ['british_west_indies'], name: 'Other British islands' },
  'Other Spanish Americas': { places: ['spanish_america'], name: 'Other parts of Spanish America' },
  Pernambuco: { places: ['pernambuco'] },
  'Puerto Rico': { places: ['puerto_rico'] },
  'Rio de la Plata': { places: ['rio_de_la_plata'] },
  'Saint-Domingue': { places: ['saint_domingue'] },
  'South-east Brazil': { places: ['rio_sao_paulo_south'] },
  'Spanish Circum-Caribbean': { places: ['spanish_america'], name: 'Other Spanish lands around the Caribbean' },
  'St. Kitts': { places: ['st_kitts'] },
  'St. Vincent': { places: ['st_vincent'] },
  'Trinidad / Tobago': { places: ['trinidad', 'tobago'], name: 'Trinidad and Tobago together' },
  'U.S.A. unspecified': { places: ['united_states'], name: 'United States, port not known' },
};

/** What the notes beside the tables say of one column in some periods. */
function destinationIn(column: string, [from]: Span): { places: string[]; name?: string } {
  if (column === 'Gulf states' && from < 1751) return { places: ['louisiana_illinois'], name: 'Louisiana' };
  if (column === 'Gulf states' && from === 1751) return { places: ['florida'] };
  if (column === 'Gulf states' && from === 1776) return { places: ['louisiana_illinois', 'florida'], name: 'Louisiana, lower Mississippi and Florida together' };
  if (column === 'Gulf states' && from === 1801) return { places: ['louisiana_illinois', 'florida'], name: 'Louisiana and Florida together' };
  if (column === 'U.S.A. unspecified' && from < 1776) return { places: ['british_north_america'], name: 'British North America, port not known' };
  if (column === 'Northern U.S.' && from >= 1776) return { places: ['united_states'], name: 'Northern United States' };
  const known = DESTINATIONS[column];
  if (!known) throw new Error(`SlaveVoyages has a destination this script does not know: "${column}". Add it to DESTINATIONS.`);
  return known;
}

const AFRICAN_REGIONS: Record<string, string> = {
  'Bight of Benin': 'bight_of_benin',
  'Bight of Biafra': 'bight_of_biafra',
  'Gold Coast': 'gold_coast',
  'Senegambia and off-shore Atlantic': 'senegambia',
  'Sierra Leone': 'sierra_leone',
  'South-east Africa and Indian ocean islands': 'southeast_africa',
  'West Central Africa and St. Helena': 'west_central_africa',
  'Windward Coast': 'windward_coast',
};

// ---- Small tools ---------------------------------------------------------------------------------------------------------------------

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byId = (a: { id: string }, b: { id: string }): number => byText(a.id, b.id);
const unique = <T>(items: T[]): T[] => [...new Set(items)];
const sum = (numbers: number[]): number => numbers.reduce((a, b) => a + b, 0);

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(what);
  return value;
}

/** Leaves out keys without a value, so that the files say nothing where there is nothing to say. */
function tidy<T extends object>(item: T): T {
  return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)) as T;
}

/** How far a year lies outside a span. 0 inside it. */
const gapTo = ([from, to]: Span, year: number): number => (year < from ? from - year : year > to ? year - to : 0);
/** How far two spans lie apart: 0 where they meet. */
const apart = (a: Span, b: Span): number => Math.max(a[0] - b[1], b[0] - a[1], 0);

// ---- Words for readers -----------------------------------------------------------------------------------------------------------------

const ITEM_ID = String.raw`(?:[a-z_]+/)?(?:obs|flw|evt|rel|eco|life|quo|moc)/\d{3}`;
const IN_BRACKETS = new RegExp(String.raw`\s*\([^()]*${ITEM_ID}[^()]*\)`, 'g');
const SEE_ITEM = new RegExp(String.raw`[;:,]\s*see (?:also )?${ITEM_ID}(?: and ${ITEM_ID})*`, 'g');
const HAS_ITEM = new RegExp(String.raw`${ITEM_ID}|\btables\.\w|"tables"`);

/** A trade that its own source shows ending soon after: its line stands in its own years alone. */
const OWN_YEARS = new Set(['ceded_islands/flw/013']);

/** Some notes speak of how the atlas was made: of its files, its sorting and its checks. Each wording is replaced by one with the same meaning. */
const REWORDED: [from: string, to: string][] = [
  ['This is Oldendorp\'s German version, with the long s modernised.', 'This is Oldendorp\'s German version, with its old letter forms modernised.'],
  ['Long s and scan errors corrected', 'Old letter forms and scanning errors corrected'],
  ['Long s and scanning errors modernised', 'Old letter forms and scanning errors corrected'],
  ['long s and scanning errors modernised', 'old letter forms and scanning errors corrected'],
  ['Long s made modern', 'Old letter forms made modern'],
  ['Long s modernised', 'Old letter forms modernised'],
  ['The Martinique and Guadeloupe dossier has the treaty', 'The page for Martinique and Guadeloupe has the treaty'],
  ['The Martinique and Guadeloupe dossier has more on Baba', 'The page for Martinique has more on Baba'],
  ['The Santo Domingo dossier tells the story', 'The page for Santo Domingo tells the story'],
  ['The Saint-Domingue dossier now uses', 'The page for Saint-Domingue uses'],
  ['The Taíno, Lucayan, Kalinago and Garifuna dossier sets out', 'The page for the Taíno, Lucayan, Kalinago and Garifuna sets out'],
  ['see the Taíno, Lucayan, Kalinago and Garifuna dossier', 'see the page for the Garifuna'],
  [' (in the Taíno, Lucayan, Kalinago and Garifuna dossier)', ''],
  ['The Leeward Islands (St Kitts, Nevis, Antigua, Montserrat) dossier gives', 'The page for the Leeward Islands gives'],
  ['The Leeward Islands dossier has the same letter, canoes and houses', 'A shorter passage here tells of the same letter, canoes and houses'],
  ['The Ceded Islands dossier tells the same expedition', 'Another passage here tells the same expedition'],
  ['see the Suriname dossier', 'see the page for Suriname'],
  ['has its own dossier', 'has its own page'],
  ['See the Jamaica dossier for the little there is.', 'The page for Jamaica has the little there is.'],
  ['in the Santo Domingo dossier, which cover', 'on the page for Santo Domingo, which cover'],
  ['Puerto Rico gold shipments in the Puerto Rico dossier', 'gold shipments on the page for Puerto Rico'],
  ['This dossier has no figure for it; the Santo Domingo dossier gives', 'We have no figure for it from the French side; the page for Santo Domingo gives'],
  ['are a flow in the Cuba dossier only', 'are on the page for Cuba only'],
  ['are in the colony dossiers, and by African region in The African societies captives came from', 'are on the pages of the colonies and, by part of Africa, on the map'],
  ['25-year landings in the colony dossiers', '25-year landings on the pages of the colonies'],
  ['free people of colour in this dossier', 'free people of colour in this atlas'],
  ['Some are in the colony dossiers.', 'Some are on the pages of the colonies.'],
  ['one overlaps another dossier', 'one overlaps another record'],
  ['Other dossiers hold smaller Jamaican shipments', 'Other records have smaller Jamaican shipments'],
  ["The dossier's item on August 1640 tells how Kalinago warriors drove English settlers off the island.", 'In August 1640 Kalinago warriors drove English settlers off the island, as the page for St Lucia tells.'],
  [' in the Panama and Cartagena dossier', ''],
  [' (central Mexico dossier)', ''],
  [' (silver dossier)', ''],
  [' See the dossier on Native enslavement.', ''],
  ['The number living there before 1634 is not known to this dossier.', 'We found no number for the people living there before 1634.'],
  ['quoted elsewhere in this dossier', 'quoted elsewhere in this atlas'],
  ['other sources in this dossier', 'other sources in this atlas'],
  ['other parts of the dossier', 'other sources in this atlas'],
  ['quoted in another item here', 'quoted elsewhere in this atlas'],
  ['judgement, in the next item', 'judgement'],
  ['a summary of the dossier as a whole', 'a summary of all we have read on these islands'],
  ['Aimes, already in this dossier, who', 'Aimes, who'],
  ['The nearest this dossier comes', 'The nearest we come in Cuba'],
  ['The period runs past the end of this dossier.', 'The period runs on past 1804, where this atlas ends.'],
  ['none was read for this dossier', 'we have read none of it'],
  ['for which this dossier has a figure', 'for which we have a figure'],
  ["follows this dossier's date for", 'follows the date given here for'],
  ['which this dossier treats as disputed', 'which we treat as disputed'],
  ['This dossier follows the best recorded', 'We follow the best recorded'],
  ['pounds already held for 1752', 'pounds recorded for 1752'],
  ['quintals already held for the two', 'quintals given for the two'],
  ['pounds already held for this year', 'pounds given for this year'],
  ['Same table as the export totals already held.', 'From the same table as the export totals given here.'],
  ["but outside the checker's reach", 'but could not be opened again for a second check'],
  [", outside the checker's reach", ''],
  [", but not through the project's text checker", ''],
  ['We only have a snippet of 82 cases', 'We have only a search result, on 82 cases'],
  ['SlaveVoyages flows', 'SlaveVoyages figures'],
  ['add it to the French flows', 'add it to the sugar sent from the French islands'],
  [' (see the flows)', ''],
  [' Every year from 1699 to 1775 is in the series field.', ''],
  [' The yearly figures are in the tables under series.', ''],
  ['The sheet has no line for St Lucia and merges Tobago', 'SlaveVoyages has no line for St Lucia and counts Tobago together'],
  ['our sheet has no St Lucia line and merges Tobago', 'the table we use has no line for St Lucia and counts Tobago together'],
  ['the local SlaveVoyages table gives', 'the SlaveVoyages table we use gives'],
  ['A Jamaica query on slavevoyages.org', 'A search for Jamaica on slavevoyages.org'],
  ['treaties of 1739; see above.', 'treaties of 1739.'],
  [' (see the observations)', ''],
  ['The biggest British sugar flow', 'The biggest British sugar trade'],
  ['; archive.org scan ashorthistoryba00frergoog', ''],
  ['Both are marked as recalled.', 'Both come from general knowledge.'],
  // People are not imports, exports or deliveries.
  ['does not add up to its printed import total', 'does not add up to its printed total of people brought in'],
  ["the exports match the Report's own total of 137,014 exactly, and the imports come within 310", "the people sent out match the Report's own total of 137,014 exactly, and the people brought in come within 310"],
  ['What the French Guinea Company delivered.', 'How many people the French Guinea Company brought.'],
  ['counts people delivered to Spanish America', 'counts people taken to Spanish America'],
  ['South Sea Company deliveries by port now come from', 'The numbers of people whom the South Sea Company brought to each port now come from'],
  ['has a table of deliveries for 1714-39', 'has a table of the people whom the Company brought in 1714-39'],
  ['The flows here are onward shipments only', 'The figures here count only people sold on from one colony to another'],
  ['the Royal African Company delivered 46,396 people', 'the Royal African Company brought 46,396 people'],
  ['takes on the supply of Spanish America: 38,250 people in nine years.', 'takes on a contract to bring 38,250 people to Spanish America in nine years.'],
  ["Jamaica's recorded exports of enslaved people fall from", 'The number of enslaved people recorded as sent out of Jamaica falls from'],
  ['Slave imports. Bolingbroke', 'How many enslaved people were brought in. Bolingbroke'],
  ["Trinidad's slave imports after 1783 are mixed with Tobago's", 'The enslaved people brought to Trinidad after 1783 are counted together with those brought to Tobago'],
  ['had captured the supply of captives to Spanish America', 'had taken over the sale of captives to Spanish America'],
  ['licensed private contractors to supply captives', 'licensed private contractors to bring captives'],
  ["About 3,600 people were delivered to Spain's mainland colonies", "About 3,600 people were taken to Spain's mainland colonies"],
  ['agreed to deliver a thousand Africans to them', 'agreed to bring a thousand Africans to them'],
  ['He was asking for more slave imports', 'He was asking for more enslaved people to be brought in'],
  ['Not what the average person fetched.', 'Not what the average person was sold for.'],
  ['A cargo in 1722 fetched 125 a head.', 'The people on one ship in 1722 were sold for 125 each.'],
  // Orders to those who draw the atlas, turned into what they mean for a reader.
  [' Show it as a claim, dashed, never as a border.', ' It was a claim on paper, not a border.'],
  ['so do not draw a rise from it to 1757', 'so it does not show a rise to 1757'],
  ['Show 7,055 to 12,000 as a range.', 'The true number may lie anywhere from 7,055 to 12,000.'],
  ['Show a range, not a single number.', 'So only a range can be given, not a single number.'],
  ['Show a range or none.', 'So only a range can be given, or no number at all.'],
  ['Show one or the other.', 'Only one of the two can be used at a time.'],
  ['Draw one figure only.', 'Only one of these figures can be used at a time.'],
  ['A chart should show census counts and estimates differently.', 'So the census counts and the estimates are two different kinds of number.'],
  ['Use the Spanish or French text for anything on slavery.', 'For anything on slavery, only the Spanish or French text will do.'],
  ['Use the customs list for size and the database for direction.', 'The customs list is the better guide to how many people were sold on, and the database to where they were taken.'],
  ['Do not subtract one from the other to get St Eustatius.', 'So taking one from the other does not give St Eustatius.'],
  ['Do not use it for 1762.', 'It does not hold for 1762.'],
  ['Do not use these figures for the time around 1750.', 'So these figures do not hold for the time around 1750.'],
  ['Do not mix the two series on one line.', 'So the two series cannot be joined.'],
  ['Do not mix the two series.', 'So the two series cannot be joined.'],
  ['should not be drawn on one line without a weight', 'cannot be compared without a weight'],
  ['and the 1,200 should not be charted', 'and the 1,200 cannot be relied on'],
  ['with a population of a few thousand, and should not be charted', 'with a population of a few thousand, and cannot be relied on'],
  ['Births and deaths among the enslaved could not be charted.', 'We cannot say how births and deaths among the enslaved changed over the years.'],
  ['so European totals cannot be charted for 1725-1754', 'so there is no total for Europeans for 1725-1754'],
  ['The first edition of 1831 should be used before any of his reported speeches is shown as a quotation.', 'So the speeches he reports cannot be quoted word for word without the first edition of 1831.'],
  ['Neither could be opened here, and any atlas should use them.', 'We could open neither, so what they hold is missing here.'],
  ['Both facts should be shown together.', 'Both facts belong together.'],
  ['; check it against the page image before showing it.', '. We could not check it against an image of the page.'],
  ['Accents still need a check against the page.', 'We have not checked the accents against the printed page.'],
  ['Those are men on a list and must not be turned into people.', 'Those are men on a list, not a count of the people.'],
  ['The book itself, Slave Society in the Danish West Indies (1992), should be checked.', 'We have not opened the book itself, Slave Society in the Danish West Indies (1992).'],
  ['parish returns at Kew (CO 1) should be tried.', 'parish returns at Kew (CO 1) are the places to look.'],
  ['The SlaveVoyages table saved for this project', 'The SlaveVoyages table we use'],
  ['The saved SlaveVoyages table', 'The SlaveVoyages table we use'],
  ['summary prepared for this project', 'summary prepared for this atlas'],
  [' The map point stands for the Canary Islands.', ''],
  // What we call our own lists.
  [' See the entry for 1657.', ''],
  ['is quoted under the observation for that year', 'is quoted with the figure for that year'],
  ['the 500 in observations for 1495; count once.', 'the 500 given for 1495, so never add the two.'],
  ['; see observations.', '; see the figures.'],
  ['; see the observations.', '; see the figures.'],
  ['It is not entered as an observation.', 'It is not among our figures.'],
  ['Seen only in a search digest of the article; the page was not opened.', 'Seen only in a search result for the article; the page was not opened.'],
  ['from a search digest of the transcription', 'from a search result for the transcription'],
  ['From a search digest of a blog post', 'From a search result for a blog post'],
  ['seen only through a search digest', 'seen only in a search result'],
  ['seen only in a search digest', 'seen only in a search result'],
  ['seen only in search digests', 'seen only in search results'],
  ['the search digest did not name', 'the search result did not name'],
  ['(recalled)', '(from general knowledge)'],
  ['(recalled, not checked)', '(from general knowledge, not checked)'],
  ['(recalled; none was opened)', '(from general knowledge; none was opened)'],
];

/** People are not imports or exports, in a sum no more than in a sentence. Only Jamaica's lists of captives have such workings. */
const REWORDED_SUMS: [from: string, to: string][] = [
  ['sum of yearly imports', 'sum of the people brought in each year,'],
  ['sum of yearly exports', 'sum of the people sent out each year,'],
];

const reworded = (words: string): string => REWORDED.reduce((text, [from, to]) => text.replaceAll(from, to), words);

/** Notes were written for the people who built the atlas. This takes out what points at our own item numbers, and names our files in words. */
function forReaders(words: string, names: Map<string, string>): string {
  const plain = words.replace(IN_BRACKETS, '').replace(SEE_ITEM, '')
    .split(/(?<=[.?!]['’”"]?)(?<!\b(?:St|Mr|Mrs|Dr|Capt|vol|no|p|pp|c)\.)\s+/)
    .filter((sentence) => !HAS_ITEM.test(sentence)).join(' ');
  const named = plain.replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (id) => names.get(id) ?? id);
  return reworded(named).trim();
}

/** Words with which a note says that a figure does not count someone, or that nobody knows whether it does. */
const LEFT_OUT = /\b(without|except|excluding|leaves? out|left out|missing|not (included|counted|in)|no line|merges|separate(ly)?|whether)\b/i;

/** Words in a scope that take in the small islands under a larger one, without naming them. */
const WITH_ALL = /\b(whole colony|dependent islands|Grenadines)\b/;

/**
 * The scope of a count that still speaks for the whole colony: all of it but a small part, or everyone on a list that left some out.
 * A district, a town, one owner's people or one band never do. A colony "without Maroons" is the colony: they lived outside it.
 */
const NEARLY_WHOLE = /^only (the colony, without .*|the main island, without Marie-Galante|civilians, without the garrison|people on the (head-)?tax lists|people on whom head tax was paid|white and enslaved people|outside Garifuna and Kalinago land)$/;

/** People on a list that somebody kept, which may leave many out. It is nearer to the whole colony than to a part of it. */
const A_LIST = /^only people (listed in the allotment|on (the .*(lists?|register)|whom .* tax was paid))$/;
/** A count of the men of a whole colony. It is no district, so the nearer year decides between it and a count of everyone. */
const ONLY_MEN = 'only men';

/** Scopes that give one power's share of a divided island or group: the English part and the French part of St Kitts hold different people. */
const SHARE_OF = /^only the (English|French|Dutch|Danish|Spanish) (?:part|side|colony|colonies)\b/;

/** A count of one part of a colony's land. After "only" stands the name of a province, a parish or some towns, and no people. */
const ONE_DISTRICT = /^only (?!Protestants)(the \p{Lu}\p{L}+ province|the parish of .+|\p{Lu}[\p{L}’']+(?:(?: |, | and )\p{Lu}[\p{L}’']+)*(?: and its district)?)$/u;

/** A total that leaves out free people of colour, who may then stand beside it. */
const WHITE_AND_ENSLAVED = 'only white and enslaved people';

/**
 * A people with towns or land of its own beside the colony, such as the Maroons of Jamaica or the Garifuna of St Vincent. No count of the
 * colony has them in it, so their figure stands beside the colony's own and neither gives way to the other.
 */
const LIVES_OUTSIDE = /^only (?!.*(without|outside|inside)).*(Maroon|Garifuna|Kalinago|of the interior| Town$)/;

/** True for a figure that answers for all of its place. */
const speaksForAll = (fact: PageFact | undefined): boolean => !fact?.scope.startsWith('only ') || NEARLY_WHOLE.test(fact.scope);
/** The same, and for the people on a list as well. */
const isWhole = (fact: PageFact | undefined): boolean => speaksForAll(fact) || A_LIST.test(fact?.scope ?? '');
/** True for a count of the people of one district and no more. */
const isOfDistrict = (fact: PageFact): boolean => fact.basis === 'people' && ONE_DISTRICT.test(fact.scope);

/** One coast under two names, before and after 1776. */
const ONE_COAST = ['british_north_america', 'united_states'];

/** Large islands with small ones filed under them. Their records say when they take those in, or leave it open. */
const MAIN_ISLANDS = new Set(['grenada', 'guadeloupe', 'st_vincent']);

// ---- Places ------------------------------------------------------------------------------------------------------------------------------

/** What lies in what: from `part_of` in places.json and the wider regions in rules.json. */
class Atlas {
  readonly rows: CuratedPlace[];
  readonly byId: Map<string, CuratedPlace>;
  private readonly above = new Map<string, Set<string>>();
  private readonly words: { word: string; pattern: RegExp; places: CuratedPlace[] }[];

  constructor(rows: CuratedPlace[], rules: Rules) {
    this.rows = [...rows].sort(byId);
    this.byId = new Map(this.rows.map((place) => [place.id, place]));
    const direct = new Map(this.rows.map((place) => [place.id, place.part_of ? [place.part_of] : []]));
    for (const [region, held] of Object.entries(rules.double_counts.holds)) for (const id of held) direct.get(id)?.push(region);
    const climb = (id: string, seen: Set<string>): Set<string> => {
      for (const up of direct.get(id) ?? []) if (!seen.has(up)) climb(up, seen.add(up));
      return seen;
    };
    for (const id of this.byId.keys()) this.above.set(id, climb(id, new Set()));
    const words = this.rows
      .flatMap((place) => [place.name.replace(/ \(.*\)$/, ''), ...(place.also ?? [])].map((word) => ({ word: plainWords(word), place })))
      .filter(({ word }) => word.length > 3);
    this.words = [...groupBy(words, ({ word }) => word)]
      .map(([word, all]) => ({ word, pattern: new RegExp(`(?<![\\p{L}-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}-])`, 'gu'), places: all.map(({ place }) => place) }))
      .sort((a, b) => b.word.length - a.word.length || byText(a.word, b.word));
  }

  get(id: string): CuratedPlace {
    return must(this.byId.get(id), `"${id}" is not in curation/places.json.`);
  }

  regionsOf(id: string): Set<string> {
    return this.above.get(id) ?? new Set();
  }

  /** True for one place and itself, or a region that holds it. */
  meets(a: string, b: string): boolean {
    return a === b || this.regionsOf(a).has(b) || this.regionsOf(b).has(a);
  }

  /** The places a text names, longest name first, so that `St John's, Antigua` is not taken for St John. */
  named(text: string, home?: string): string[] {
    let left = plainWords(text);
    const found: string[] = [];
    for (const { word, pattern, places } of this.words) {
      if (!left.includes(word)) continue;
      const without = left.replace(pattern, ' ~ ');
      if (without === left) continue;
      left = without;
      const place = places.find(({ dossier }) => dossier === home) ?? places[0];
      if (place) found.push(place.id);
    }
    return unique(found).sort();
  }
}

/** One spelling of apostrophes and of `St`, so that names in the texts match those in places.json. */
const plainWords = (text: string): string => text.replace(/[’ʼ]/g, "'").replace(/\bSt\. /g, 'St ').replace(/\s+/g, ' ');

// ---- Yearly runs -------------------------------------------------------------------------------------------------------------------------

/** One column of a table that a dossier holds for many years, and how it may be shown. curation/series.json says what each field means. */
export interface Run {
  table: string;
  columns: string[];
  suffix?: string;
  unit: string;
  group?: string;
  verification?: Cite['verification'];
  why_read?: string;
  flow?: JudgedFlow;
  fact?: JudgedFact;
  /** Words for the rows from each year on. */
  text: Record<string, string>;
  note?: string;
  sources_from?: Record<string, number>;
  years?: Span;
  skip?: Record<string, string>;
  doubt_years?: number[];
  /** Words added to the caution of one year (`1702`) or of several (`1699-1754`). */
  cautions?: Record<string, string>;
  within?: Record<string, Span>;
  map?: 'whole' | 'year';
  blank_years?: number[];
}

/** A table as the dossiers write it: rows by year, rows by colony with a column for each year, or bare lists under a row of headings. */
interface RunTable { source_ids: string[]; verification?: Cite['verification']; columns?: string[]; rows: (Record<string, unknown> | unknown[])[] }
type YearRow = Record<string, unknown> & { year: number };

const readRuns = (): Run[] => (JSON.parse(readFileSync(join(import.meta.dirname, '../../curation/series.json'), 'utf8')) as { runs: Run[] }).runs;

/** `1702` or `1699-1754`, as curation/series.json writes the years of a caution. */
function spanOf(years: string): Span {
  const [from = NaN, to = from] = years.split('-').map(Number);
  if (!(from <= to)) throw new Error(`"${years}" in curation/series.json is no year and no span of years.`);
  return [from, to];
}

/** Every kind of table as one row for each year, with a value under the name of each column. */
function yearRows({ columns = [], rows }: RunTable): YearRow[] {
  const named = rows.map((row) => (Array.isArray(row) ? Object.fromEntries(row.map((cell, i) => [columns[i] ?? '', cell])) : row));
  if (named.every((row) => typeof row.year === 'number')) return named as YearRow[];
  const years = unique(named.flatMap((row) => Object.keys(row).filter((key) => /^\d{4}$/.test(key))));
  return years.map((year) => ({ year: Number(year), ...Object.fromEntries(named.map((row) => [String(row.colony), row[year]])) }));
}

// ---- Sorted figures ------------------------------------------------------------------------------------------------------------------------

/** A figure or flow the atlas may show, with what the rulebook says about it. */
interface Kept<T> {
  dossier: FullDossier;
  item: T;
  shown: T extends Observation ? PageFact : PageFlow;
  within: string[];
  overlap?: string;
  years: Span;
  /** Given for one year of a run in curation/series.json. */
  run?: Run;
}
type KeptFact = Kept<Observation> & { judged: JudgedFact };
type KeptFlow = Kept<Movement> & { judged: JudgedFlow };

/** `captives_shipped_on-west_indies` in `within`, without a year, means every figure so named (curation/RULES.md). */
const means = (name: string, overlap: string | undefined): boolean =>
  overlap !== undefined && (name === overlap || (name.split('-').length === 2 && overlap.startsWith(`${name}-`) && overlap.split('-').length === 3));
const holds = (whole: { overlap?: string }, part: { within: string[] }): boolean => part.within.some((name) => means(name, whole.overlap));

const isOfPeople = ({ shown }: KeptFact | KeptFlow): boolean => 'basis' in shown && shown.basis !== 'not_people';

/** The years of several spans, each once, within those of the slider. */
const joinedYears = (all: Span[]): Span[] => spans(unique(all.map(([from, to]): Span => [Math.max(from, FIRST), Math.min(to, LAST)]).flatMap(([from, to]) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i))).sort((a, b) => a - b));
/** The years for which a shipment may speak on a page. */
const speaksFor = ({ yearFrom, yearTo, reach }: PageFlow): Span => reach ?? [Math.max(yearFrom - REACH, FIRST), Math.min(yearTo + REACH, LAST)];

/**
 * The years of a run share one name, and a total holds only those years that lie in its own. The people of a town in 1749 are named within
 * a count of 1739 so that the map never carries both into one year, but the older number does not hold the younger.
 */
const holdsInTime = (whole: KeptFact | KeptFlow, part: KeptFact | KeptFlow): boolean => {
  if (!holds(whole, part)) return false;
  const gap = Math.max(whole.years[0] - part.years[1], part.years[0] - whole.years[1]);
  if (whole.run || part.run) return gap <= 0;
  return gap <= 1 || !isOfPeople(whole) || !isOfPeople(part);
};

function seriesOf(name: string, rules: Rules): { show: PageFact['show']; join_years?: number; product?: string; act?: string } {
  const listed = rules.series[name];
  if (listed) return listed;
  const cut = name.lastIndexOf('_');
  const act = must(rules.acts[name.slice(cut + 1)], `"${name}" is no series in curation/rules.json.`);
  return { ...act, product: name.slice(0, cut), act: name.slice(cut + 1) };
}

/** What the flows call people who were moved, by force or not. They are never counted with goods. */
const MOVED_PEOPLE = ['captives', 'native_captives', 'migrants', 'deported'];

/** The series of people that the map shows. Each is a different way of counting, so no two are ever one number. */
const PEOPLE_ON_MAP = ['population', 'fighting_men', 'tributaries', 'households'];
/** Where goods are when each kind of figure counts them. A flow says the same with its leg. */
const STEPS: Record<string, 'first' | 'in' | 'resale'> = { made: 'first', exported: 'first', imported: 'in', reexported: 'resale' };
/** The goods of flows that a figure's product may be part of, where the names differ. */
const GOODS_OF: Record<string, string[]> = { rum: ['molasses_rum'], molasses: ['molasses_rum'], silver_and_gold: ['silver', 'gold'], beaver: ['furs'], livestock: ['livestock'], horses: ['livestock'] };

/** Something the map may show: a figure at a place, or a flow. */
interface Mark {
  id: string;
  kept: { fact?: PageFact; flow?: PageFlow };
  years: Span;
  /** The one line of its trade in its own years: a yearly run that already counts every single island. */
  whole: boolean;
  /** One voyage or raid is not the state of a trade, and a yearly run has its own figure for each year it covers: neither stands in for another year. */
  once: boolean;
  /** Marks with one slot answer the same question, so only one of them is shown. */
  slot: string;
  /** Lower comes first, among marks of one slot that are equally near in time. */
  order: number[];
  at: string[];
  goods: string[];
  step?: string;
  wide: boolean;
  /** For a return that gives a number for each of several places in its region: those places. */
  tells: string[];
  overlap?: string;
  within: string[];
}

/** Everything the map may show, with the marks that count some of the same people or goods as each, which can never stand beside it. */
interface Field { marks: Mark[]; slots: Map<string, Mark[]>; rivals: Map<Mark, Set<Mark>>; nearer: Map<Mark, Mark[]>; groupsOf: Map<Mark, Mark[]> }

/** A figure for goods. The map leaves these out and draws the trade as lines (src/map/layers/people.ts), so no line ever gives way to one. */
const isGoods = ({ kept: { fact } }: Mark): boolean => fact?.basis === 'not_people';
const GOODS_OVER_YEARS = /_(exported|imported|made|reexported)$|^(exports_value|ships)$/;

/** The two sides to which a figure is carried from its own year. */
const SIDES = [0, 1] as const;

function compare(a: number[], b: number[]): number {
  for (const [i, n] of a.entries()) if (n !== (b[i] ?? 0)) return n - (b[i] ?? 0);
  return 0;
}

/** Years in order, as spans without gaps. */
function spans(years: number[]): Span[] {
  const found: Span[] = [];
  for (const year of years) {
    const last = found.at(-1);
    if (last && last[1] === year - 1) last[1] = year;
    else found.push([year, year]);
  }
  return found;
}

/** Reads a SlaveVoyages table: people by African region and destination. The printed totals are used as they stand. */
function readTable({ rows }: PrintedTable): { columns: string[]; cells: Map<string, number[]> } {
  const [, header = [], ...body] = rows;
  const number = (cell: string): number => {
    if (!/^\d{1,3}(,\d{3})*$/.test(cell)) throw new Error(`"${cell}" in the SlaveVoyages table is no whole number.`);
    return Number(cell.replaceAll(',', ''));
  };
  return { columns: header.slice(1), cells: new Map(body.map(([region = '', ...cells]) => [region, cells.map(number)])) };
}

/**
 * Years in which slavery was ended in law at a place of landing, by the event named. The SlaveVoyages number is one average for some 25
 * years, and the map must not bring people into slavery at a place, a year after it was ended there. Guadeloupe had it back in 1802.
 */
export const SLAVERY_ENDED: Record<string, { years: Span; event: string }> = {
  saint_domingue: { years: [1794, 1804], event: 'saint_domingue/evt/012' },
  guadeloupe: { years: [1794, 1801], event: 'martinique_guadeloupe/evt/013' },
  french_guiana: { years: [1794, 1800], event: 'guianas/evt/012' },
};
function stopped(id: string, [from, to]: Span): Span | undefined {
  const { years } = SLAVERY_ENDED[id] ?? {};
  return years && years[0] <= to && from <= years[1] ? [Math.max(from, years[0]), Math.min(to, years[1])] : undefined;
}

function crossingsIn({ years, embarked, disembarked }: VoyagePeriod, nameOf: (place: string) => string): CrossingPeriod {
  const [aboard, landed] = [readTable(embarked), readTable(disembarked)];
  if (aboard.columns.join() !== landed.columns.join()) throw new Error(`The two SlaveVoyages tables for ${years.join('-')} do not have the same columns.`);
  const totalOf = (table: typeof aboard, column: number): number => must(table.cells.get('Totals')?.at(column), 'The SlaveVoyages table has no totals.');
  const columns = landed.columns.flatMap((column, i) => (column === '' || totalOf(aboard, i) + totalOf(landed, i) === 0 ? [] : [{ column, i, id: column.toLowerCase().replace(/[^a-z]+/g, '_').replace(/_$/, '') }]));
  return {
    years,
    landed: totalOf(landed, -1),
    died: totalOf(aboard, -1) - totalOf(landed, -1),
    destinations: columns.map(({ column, i, id }) => {
      const [on, off] = [totalOf(aboard, i), totalOf(landed, i)];
      const { places, name } = destinationIn(column, years);
      return tidy({ id, name: name ?? places.map(nameOf).join(' and '), places, landed: off, died: off === 0 || off > on ? undefined : on - off, stopped: stopped(id, years) });
    }),
    // One cell of the table cannot tell how many died: some show more people landed than put aboard.
    routes: [...landed.cells].filter(([region]) => region !== 'Totals').flatMap(([region, cells]) => columns.flatMap(({ i, id }) => {
      const people = must(cells[i], 'A row of the SlaveVoyages table is too short.');
      return people === 0 ? [] : [{ from: must(AFRICAN_REGIONS[region], `SlaveVoyages has a region of Africa this script does not know: "${region}".`), to: id, landed: people }];
    })),
  };
}

/** Every cite in a page, wherever it stands. */
function citesIn(value: unknown): FullCite[] {
  if (typeof value !== 'object' || value === null) return [];
  return 'item' in value && 'verification' in value ? [value as FullCite] : Object.values(value).flatMap(citesIn);
}

/** A range stays a range, and a missing number stays missing. */
const amount = ({ value, low, high }: { value?: number | null; low?: number | null; high?: number | null }): Pick<Fact, 'value' | 'low' | 'high'> =>
  tidy({ value: value ?? null, low: low ?? undefined, high: high ?? undefined });

class Compiler {
  readonly inputs: Inputs;
  readonly rules: Rules;
  readonly atlas: Atlas;
  readonly built: FullDossier[];
  readonly names: Map<string, string>;
  readonly sources = new Map<string, Source>();
  readonly facts: KeptFact[] = [];
  readonly flows: KeptFlow[] = [];
  /** Years for which a run says that nothing was entered, by the name of the trade: no average of other years may stand there. */
  readonly blank = new Map<string, number[]>();

  constructor(inputs: Inputs, runs: Run[]) {
    this.inputs = inputs;
    this.rules = inputs.rules;
    this.atlas = new Atlas(inputs.places, inputs.rules);
    this.built = [...inputs.sorted.keys()].sort().map((id) => must(inputs.dossiers.get(id), `No dossier ${id}.`));
    this.names = new Map([...inputs.dossiers.values()].map((dossier) => [dossier.id, dossier.name]));
    for (const place of this.atlas.rows) if (!this.names.has(place.id)) this.names.set(place.id, place.name);
    for (const dossier of this.built) {
      const file = must(inputs.sorted.get(dossier.id), `No curation/facts/${dossier.id}.json.`);
      for (const item of dossier.observations) {
        const judged = must(file.facts[item.id], `${item.id} is not sorted in curation/facts.`);
        if (judged.rule !== 'never') this.facts.push(this.fact(dossier, item, judged));
      }
      for (const item of dossier.flows) {
        const judged = must(file.flows[item.id], `${item.id} is not sorted in curation/facts.`);
        if (judged.rule !== 'never') this.flows.push(this.flow(dossier, item, judged));
      }
    }
    for (const run of runs) this.addRun(run);
    this.facts.sort((a, b) => byId(a.item, b.item));
    this.flows.sort((a, b) => byId(a.item, b.item));
  }

  // ---- Yearly runs

  /** One figure or flow for each year of a run, made in the same way as those of single items. */
  private addRun(run: Run): void {
    const [id = '', name = ''] = run.table.split('/');
    const dossier = this.built.find((one) => one.id === id);
    if (!dossier) return;
    const { series = {}, tables = {} } = dossier as FullDossier & Partial<Record<'series' | 'tables', Record<string, RunTable>>>;
    const table = must(series[name] ?? tables[name], `${id} has no table ${name}, which curation/series.json names.`);
    const rows = yearRows(table).filter(({ year }) => !run.skip?.[year] && gapTo(run.years ?? [year, year], year) === 0);
    const within = Object.entries(run.within ?? {}).map(([whole, years]) => ({ whole: this.nameOf(whole), years }));
    const cautions = Object.entries(run.cautions ?? {}).map(([years, caution]) => ({ years: spanOf(years), caution }));
    if (run.flow && run.blank_years) this.blank.set(run.flow.overlap, run.blank_years);
    for (const row of rows) {
      const { year } = row;
      const parts = run.columns.map((column) => [column, row[column]] as const);
      const known = parts.filter((part): part is [string, number] => typeof part[1] === 'number');
      if (known.length < parts.length) {
        if (parts.every(([, value]) => value === null) && run.blank_years?.includes(year)) continue;
        throw new Error(`${run.table} has no number for ${run.columns.join(' and ')} in ${year}.`);
      }
      const words = (text: string): string => text.replace(/\{(\w+)\}/g, (_, key: string) => (key === 'year' ? String(year) : Number(row[key]).toLocaleString('en-US')));
      const [, text = ''] = must(Object.entries(run.text).filter(([from]) => Number(from) <= year).at(-1), `${run.table} has no text for ${year}.`);
      const doubt = run.doubt_years?.includes(year) ? `The old print is hard to read for this year: ${String(row.reading_doubt)}.` : '';
      const judged = must(run.flow ?? run.fact, `${run.table} is neither a flow nor a figure.`);
      const why = [words(judged.why), ...cautions.filter(({ years }) => gapTo(years, year) === 0).map(({ caution }) => caution), doubt].filter(Boolean).join(' ');
      const value = sum(known.map(([, part]) => part));
      const kg = weightOf(run.unit, this.rules);
      const tonnes = kg?.map((weight) => Number(((value * weight) / 1000).toPrecision(5))) as Span | undefined;
      const sorted = { unit: run.unit, why, rule: why ? 'warn' as const : 'ok' as const, text: words(text), within: within.filter(({ years }) => gapTo(years, year) === 0).map(({ whole }) => whole) };
      const entry = {
        id: `${id}/ser/${name}/${year}${run.suffix ? `/${run.suffix}` : ''}`, value, unit: run.unit,
        source_ids: table.source_ids.filter((source) => year >= (run.sources_from?.[source] ?? 0)),
        verification: must(table.verification ?? run.verification, `${run.table} does not say whether it was read in the source.`),
        // A sum of two columns says so.
        formula: known.filter(([, part]) => part > 0).length > 1 ? known.map(([column, part]) => `${part.toLocaleString('en-US')} ${column}`).join(' + ') : undefined,
      };
      if (run.flow) {
        const item: Movement = { ...entry, commodity: run.flow.good, from_place: '', to_place: '', from: year, to: year, text: words(text), note: run.note };
        this.flows.push({ ...this.flow(dossier, item, { ...run.flow, ...sorted, text: undefined, tonnes }), run });
      } else if (run.fact) {
        const item: Observation = { ...entry, metric: run.fact.series, group: run.group ?? 'n/a', year, scope: run.fact.scope };
        this.facts.push({ ...this.fact(dossier, item, { ...run.fact, ...sorted }), run });
      }
    }
  }

  /** The name under which a larger count holds the rows of a run. A single item without a name of its own is called by its id. */
  private nameOf(whole: string): string {
    const kept = this.facts.find(({ item }) => item.id === whole);
    if (!kept) return whole;
    kept.overlap ??= whole;
    return kept.overlap;
  }

  // ---- What stands behind an item

  /** Notes that a source is in use, and gives its id in the output. */
  private know(dossier: FullDossier, id: string, item: Entry): string {
    const key = `${dossier.id}/${id}`;
    const { citation, type, ref, url } = must(dossier.sources.find((source) => source.id === id), `${item.id} rests on a source that ${dossier.id} does not list: ${id}.`);
    // Some citations also say where our own copy of a table lies, which is no help to a reader. Nor is a number that the address repeats.
    this.sources.set(key, tidy({ id: key, citation: reworded(citation.replace(/;[^;()]*research\/data\/[^;()]*/g, '')), type, ref: ref?.startsWith('local:') || url === `https://archive.org/details/${ref?.replace('ia:', '')}` ? undefined : ref, url }));
    return key;
  }

  cite(dossier: FullDossier, item: Entry, text: string, note?: string): FullCite {
    for (const id of item.source_ids) {
      this.know(dossier, id, item);
    }
    const said = note === undefined ? '' : forReaders(note, this.names);
    const recalled = item.recalled_part === undefined ? '' : forReaders(item.recalled_part, this.names);
    const more: FullCite['more'] = [
      ...[item.evidence_2, item.evidence_3].flatMap((evidence) => (evidence ? [{ evidence }] : [])),
      ...(item.more_evidence ?? []).flatMap(({ source_id, evidence }) => (evidence ? [tidy({ sourceId: source_id && this.know(dossier, source_id, item), evidence })] : [])),
    ];
    return tidy({
      item: item.id,
      text: forReaders(text, this.names),
      evidence: item.evidence || undefined,
      recalledPart: recalled || undefined,
      note: said || undefined,
      sourceIds: item.source_ids.map((id) => `${dossier.id}/${id}`),
      verification: item.verification,
      // Some workings name the table in the dossier they were added up from. The sum itself stays.
      formula: REWORDED_SUMS.reduce((sums, [from, to]) => sums.replaceAll(from, to), item.formula?.replace(/,? (?:(?:sums )?(?:of|from|in) )?tables\.\w+/g, '') ?? '') || undefined,
      more: more.length > 0 ? more : undefined,
    });
  }

  private fact(dossier: FullDossier, item: Observation, judged: JudgedFact): KeptFact {
    const series = seriesOf(judged.series, this.rules);
    const years: Span = [Math.min(item.from ?? item.year, item.year), Math.max(item.to ?? item.period_end ?? item.year, item.year)];
    const several = years[1] > years[0];
    // The sorter's sentence, which is there because the note will not do for readers. Then the note. A figure with neither gets its bare label, which claims nothing new.
    const written = judged.text ?? forReaders(item.note ?? '', this.names);
    const label = `${item.metric.slice(0, 1).toUpperCase()}${item.metric.slice(1).replaceAll('_', ' ')}: ${item.scope}, ${several ? years.join(' to ') : item.year}.`;
    const cite = this.cite(dossier, item, written || label);
    const shown: PageFact = tidy({
      id: item.id, place: this.atlas.get(judged.place).id, scope: judged.scope, group: item.group, basis: judged.basis, metric: judged.series,
      year: item.year, years: several ? years : undefined, ...amount(item), unit: unitOf(item, judged, this.rules), kind: judged.kind,
      model: judged.model ?? undefined, limit: judged.limit, warn: judged.why || undefined, ...unread(item), show: series.show, cite,
    });
    return { dossier, item, judged, shown, within: [judged.within ?? []].flat(), overlap: judged.overlap, years };
  }

  private flow(dossier: FullDossier, item: Movement, judged: JudgedFlow): KeptFlow {
    // The name says the route in our place ids, and is finer than the dossier's own where that names a whole region.
    const [, first = '', last = ''] = judged.overlap.split('-');
    const { from = first, to = last } = FLOW_ENDS[item.id] ?? {};
    const shown: PageFlow = tidy({
      id: item.id, good: judged.good, from: this.atlas.get(from).id, to: this.atlas.get(to).id, yearFrom: item.from, yearTo: item.to,
      per: judged.per, ...amount(item), unit: unitOf(item, judged, this.rules), tonnes: judged.tonnes, leg: judged.leg, legal: judged.legal,
      kind: judged.kind, model: judged.model ?? undefined, limit: judged.limit, warn: judged.why || undefined, ...unread(item), overlap: judged.overlap,
      cite: this.cite(dossier, item, judged.text ?? item.text, judged.text === undefined ? item.note : undefined),
    });
    return { dossier, item, judged, shown, within: [judged.within ?? []].flat(), overlap: judged.overlap, years: [item.from, item.to] };
  }

  // ---- The map

  /** Copies of one count are one record: the one the sorter marked is shown, and the others stand behind it as witnesses. */
  private merged(facts: KeptFact[]): { main: KeptFact; also: KeptFact[] }[] {
    return [...groupBy(facts, ({ item, overlap }) => overlap ?? item.id).values()].map((copies) => {
      const main = must(copies.find(({ judged }) => judged.draw) ?? copies[0], 'an empty group');
      return { main, also: copies.filter((copy) => copy !== main) };
    });
  }

  /** What the map can show: people alive in a place, goods it made or traded, and flows. The rest is for the pages. */
  private marks(): Mark[] {
    const facts = this.merged(this.facts).map(({ main }) => main);
    const figures = facts.flatMap((kept): Mark[] => {
      const { shown, judged, item, overlap, within, years, run } = kept;
      if ((run && !run.map) || this.rules.binding[item.id]?.rule === 'own_page') return [];
      const { act, product } = seriesOf(judged.series, this.rules);
      const step = act === undefined ? undefined : STEPS[act];
      if (!PEOPLE_ON_MAP.includes(judged.series) && step === undefined) return [];
      if (this.isSumOfParts(kept, facts)) return [];
      return [{
        id: item.id, years, whole: false, once: false, overlap, within, kept: { fact: shown },
        slot: JSON.stringify([shown.place, shown.metric, shown.group, shown.basis, ...(LIVES_OUTSIDE.test(shown.scope) ? [shown.scope] : [])]),
        at: [shown.place], goods: product === undefined ? [] : GOODS_OF[product] ?? [product], step, tells: this.toldApart(shown),
        wide: this.isWide(shown.place), order: [Number(shown.scope !== 'whole'), Number(shown.kind !== 'counted'), years[1] - years[0], shown.year],
      }];
    });
    const routes = this.flows.flatMap(({ shown, item, overlap, within, years, run }): Mark[] => {
      if (run && !run.map) return [];
      if (this.rules.binding[item.id]?.rule === 'own_page') return [];
      // People taken from Africa are drawn from the SlaveVoyages table alone, which gives the part of Africa too.
      if (shown.good === 'captives' && shown.leg === 'first' && this.fromAfrica(shown.from)) return [];
      return [{
        id: item.id, years, whole: run?.map === 'whole', once: shown.per === 'once' || run !== undefined || OWN_YEARS.has(item.id), overlap, within, kept: { flow: shown },
        slot: shown.overlap, at: [shown.from, shown.to], goods: [shown.good], step: shown.leg, wide: this.isWide(shown.from), tells: [],
        // The same choice as `drawable` in src/model/flows.ts.
        order: [Number(shown.kind !== 'counted'), years[1] - years[0]],
      }];
    });
    return [...routes, ...figures];
  }

  fromAfrica(place: string): boolean {
    return place === 'african_origins' || this.atlas.regionsOf(place).has('african_origins');
  }

  /** A region that no dossier is about, such as the British West Indies: it is shown only where nothing in it has a record of its own. */
  private isWide(place: string): boolean {
    return this.atlas.get(place).dossier === null;
  }

  /** True for a figure that only adds up others of the same year, all of which the map can show in its stead. */
  private isSumOfParts({ item, shown, overlap }: KeptFact, facts: KeptFact[]): boolean {
    const inside = facts.filter((part) => part.item.id !== item.id && holds({ overlap }, part) && part.shown.year === shown.year
      && part.shown.metric === shown.metric && part.shown.group === shown.group && part.shown.place !== shown.place);
    // The Irish of Montserrat are within the people of Montserrat, so they are no further part of the whole.
    const parts = inside.filter((part) => !inside.some((other) => holds(other, part)));
    return parts.length > 1 && shown.value !== null && parts.every((part) => part.shown.value !== null) && sum(parts.map((part) => part.shown.value ?? 0)) === shown.value;
  }

  /** True when two marks may show the same people or goods, so that the map must choose. */
  private clash(a: Mark, b: Mark): boolean {
    const [one, other] = [a.kept.fact, b.kept.fact];
    if (one && other) {
      if (one.place === other.place && one.group !== other.group) return false;
      if (holds(a, b) || holds(b, a)) return true;
      if (one.place === other.place && one.scope !== other.scope && (LIVES_OUTSIDE.test(one.scope) || LIVES_OUTSIDE.test(other.scope))) return false;
      if (!this.atlas.meets(one.place, other.place) || this.mayLeaveOut(one, other) || this.mayLeaveOut(other, one)) return false;
      const [share, second] = [one, other].map(({ scope }) => SHARE_OF.exec(scope)?.[1]);
      if (share !== undefined && second !== undefined && share !== second) return false;
      if (one.group !== other.group) return this.sharesPeople(one, other) || this.sharesPeople(other, one);
      return one.metric === other.metric || (a.step === 'first' && b.step === 'first' && a.goods.some((good) => b.goods.includes(good)));
    }
    if (holds(a, b) || holds(b, a)) return true;
    if (!a.goods.some((good) => b.goods.includes(good))) return false;
    const [flow, second] = [a.kept.flow ?? b.kept.flow, a.kept.flow && b.kept.flow];
    if (flow && second) {
      return this.isOneTrade(flow, second);
    }
    const fact = one ?? other;
    const step = one ? a.step : b.step;
    if (!flow || !fact) return false;
    // What went to Great Britain alone is none of what went to North America.
    const end = endOf(fact.scope, this.rules);
    if (step === 'in') return this.atlas.meets(flow.to, fact.place) && (end?.way !== 'from' || this.meetsAtSea(flow.from, end.place));
    return step === flow.leg && this.atlas.meets(flow.from, fact.place) && (end === undefined || end.way === 'from' || this.meetsAtSea(flow.to, end.place));
  }

  /** True when two lines of one good may count the same goods: they are at the same step, and their ends meet. */
  private isOneTrade(a: PageFlow, b: PageFlow): boolean {
    // Two named parts of one trade, such as raw and white sugar, may stand side by side.
    const parts = a.from === b.from && a.to === b.to && [a, b].every(({ overlap }) => overlap.split('-').length > 3);
    return a.leg === b.leg && !parts && !this.unlike(a, b) && this.meetsAtSea(a.from, b.from) && this.meetsAtSea(a.to, b.to);
  }

  /** Where a line starts. Its name may be finer than its first place: `sugar-cuba-spain-havana` is what the port of Havana sent. */
  private startOf({ from, overlap }: PageFlow): string {
    const detail = overlap.split('-')[3] ?? '';
    return this.atlas.byId.has(detail) && this.atlas.regionsOf(detail).has(from) ? detail : from;
  }

  /** True when the last words of two names say that they are different goods, as with rum and molasses, which share a name in our list. */
  private unlike(a: PageFlow, b: PageFlow): boolean {
    const [one = '', other = ''] = [a, b].map(({ overlap }) => overlap.split('-')[3]);
    const is = (word: string, kind: string): boolean => kind.split('|').includes(word);
    return this.rules.double_counts.unlike.some(([x, y]) => (is(one, x) && is(other, y)) || (is(one, y) && is(other, x)));
  }

  /** True when two ends of a trade may be one coast, which the thirteen colonies and the United States were. */
  private meetsAtSea(a: string, b: string): boolean {
    return this.atlas.meets(a, b) || (ONE_COAST.includes(a) && ONE_COAST.includes(b));
  }

  /** True when a main island's record of people does not say that it took in this small island. Whether Carriacou was in Grenada's count of 1753 is not known. */
  private mayLeaveOut(main: PageFact, small: PageFact): boolean {
    const takesIn = WITH_ALL.test(main.scope) || (main.scope.startsWith('with ') && this.atlas.named(main.scope).includes(small.place));
    return MAIN_ISLANDS.has(main.place) && this.atlas.regionsOf(small.place).has(main.place) && main.basis !== 'not_people' && !takesIn;
  }

  /** True when a figure for a region and one for a place in it count some of the same people under two names: everyone, and the enslaved. */
  private sharesPeople(region: PageFact, inside: PageFact): boolean {
    if (region.metric !== inside.metric || region.basis !== inside.basis || !this.atlas.regionsOf(inside.place).has(region.place)) return false;
    const takesIn = (all: PageFact, some: PageFact): boolean => all.group === 'total' || (all.group === 'african_all' && ['african_enslaved', 'african_free'].includes(some.group));
    // Everyone in a town is more than the colony's count of the enslaved alone can hold.
    return takesIn(region, inside) || (this.atlas.get(inside.place).kind !== 'town' && takesIn(inside, region));
  }

  /**
   * True for the free people of colour of a colony where the map has no record of anyone else that year.
   * They were a few among many, and alone they would pass for everyone who lived there.
   */
  private isLeftAlone({ kept: { fact } }: Mark, chosen: Mark[]): boolean {
    const isFew = ({ group, scope, basis }: PageFact): boolean => ['african_free', 'mixed'].includes(group) && scope === 'whole' && basis === 'people';
    if (!fact || !isFew(fact) || this.atlas.get(fact.place).kind !== 'colony') return false;
    return !chosen.some(({ kept: { fact: other } }) => other?.place === fact.place && other.basis === 'people' && !isFew(other));
  }

  /**
   * True for a group where the map knows everyone from another year, and all the groups beside that total come to less than a tenth of it.
   * A mark is drawn from its groups, so 2,302 Native people would pass for all 115,557 people of Puerto Rico.
   */
  private isTooFew({ kept: { fact } }: Mark, chosen: Mark[]): boolean {
    if (!fact || fact.group === 'total' || fact.basis !== 'people' || LIVES_OUTSIDE.test(fact.scope)) return false;
    const here = chosen.flatMap(({ kept: { fact: other } }) => (other?.place === fact.place && other.basis === 'people' && other.metric === fact.metric && !LIVES_OUTSIDE.test(other.scope) ? [other] : []));
    const everybody = here.find((other) => other.group === 'total' && speaksForAll(other));
    const groups = here.filter(({ group }) => group !== 'total');
    // The map can draw the rest of a total that is of the same year.
    return everybody !== undefined && groups.every(({ year }) => year !== everybody.year) && sum(groups.map(({ high, value }) => high ?? value ?? 0)) * 10 < (everybody.low ?? everybody.value ?? 0);
  }

  // ---- The years of the map (curation/RULES.md, "The years in which a figure is drawn")

  /** The places in its region for which a return prints a number each, such as the four Leeward Islands in the return of 1672. */
  private toldApart({ place, basis, cite: { text, formula = '', evidence = '' } }: PageFact): string[] {
    if (basis === 'not_people') return [];
    const inside = this.atlas.rows.filter(({ id, kind }) => kind !== 'town' && this.atlas.regionsOf(id).has(place));
    if (inside.length < 2) return [];
    const words = plainWords(`${text} ~ ${formula} ~ ${evidence}`);
    const beside = (name: string): boolean => new RegExp(`(?<!\\p{L})${name}["\\s,:}=—-]{0,6}\\d|\\d[\\d,]*(?: \\p{L}+){0,2} ${name}(?!\\p{L})`, 'u').test(words);
    const told = inside.filter(({ name, also = [] }) => [name, ...also].some((word) => beside(plainWords(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).map(({ id }) => id);
    return told.length < 2 ? [] : told;
  }

  private known?: Field;

  /** Worked out once: a break changes how far a figure is carried, never whom it counts. */
  private field(): Field {
    if (this.known) return this.known;
    const marks = this.marks();
    const rivals = new Map(marks.map((mark) => [mark, new Set<Mark>()]));
    for (const [i, a] of marks.entries()) {
      for (const b of marks.slice(i + 1)) {
        if (a.slot !== b.slot && !this.clash(a, b)) continue;
        rivals.get(a)?.add(b);
        rivals.get(b)?.add(a);
      }
    }
    // The returns of a wider group that have a number of their own for this place and these people.
    const nearer = new Map(marks.map((mark) => [mark, marks.filter(({ tells, kept }) => {
      const [own, wide] = [mark.kept.fact, kept.fact];
      return own !== undefined && wide !== undefined && tells.includes(own.place) && own.metric === wide.metric && own.group === wide.group && own.basis === wide.basis;
    })]));
    // The other groups that the same return counted at the same place.
    const isGroup = ({ kept: { fact } }: Mark): boolean => fact?.basis === 'people' && fact.group !== 'total';
    const returns = groupBy(marks.filter(isGroup), ({ years, kept: { fact } }) => `${fact?.place} ${fact?.metric} ${years.join('-')}`);
    const groupsOf = new Map([...returns.values()].flatMap((groups) => groups.map((mark) => [mark, groups] as const)));
    return this.known = { marks, slots: groupBy(marks, ({ slot }) => slot), rivals, nearer, groupsOf };
  }

  /** True when a break of curation/breaks.json touches this figure or line. */
  private touches({ id, at, kept: { fact } }: Pick<Mark, 'id' | 'at' | 'kept'>, { places, groups, items }: Break): boolean {
    return items ? items.includes(id) : at.some((place) => places.includes(place)) && (groups === undefined || (fact !== undefined && groups.includes(fact.group)));
  }

  /** The furthest years a mark may be carried to: twelve to each side, but never across a break, nor to a year in which its place was not there. */
  private reachOf(mark: Pick<Mark, 'id' | 'at' | 'kept' | 'years' | 'once'>, breaks: Break[]): Span {
    const { years, once, at } = mark;
    if (once) return years;
    const active = at.map((place) => this.atlas.get(place).active);
    let [first, last] = [Math.max(years[0] - REACH, ...active.map(([from]) => from)), Math.min(years[1] + REACH, ...active.map(([, to]) => to))];
    for (const row of breaks) {
      if (!this.touches(mark, row)) continue;
      if (years[1] < row.year) last = Math.min(last, row.year - 1);
      if (years[0] >= row.year) first = Math.max(first, row.year);
      // A figure for several years with the break among them is in part of the new state, so it is not carried back into the old one.
      if (mark.kept.fact && years[0] < row.year && row.year <= years[1]) first = years[0];
    }
    return [Math.min(first, years[0]), Math.max(last, years[1])];
  }

  /**
   * True when a total does not go with a count of the enslaved people from another year. It goes with the count in its own return, or, where
   * that has none, with the one nearest to it in time. Beside another count, more than a tenth of everybody would seem to be free people
   * who were never there: the 10,200 of St Croix in 1755, 8,897 of them enslaved, beside the 2,878 enslaved people of 1745.
   */
  private isOfAnotherTime(total: Mark, count: Mark, breaks: Break[]): boolean {
    const all = total.kept.fact;
    if (!isWhole(all) || !isWhole(count.kept.fact)) return false;
    const isCut = (other: Mark): boolean => breaks.some((row) => (this.touches(total, row) || this.touches(other, row)) && (total.years[1] < row.year) !== (other.years[1] < row.year));
    const counts = (this.field().slots.get(count.slot) ?? []).filter((other) => isWhole(other.kept.fact) && !isCut(other));
    const nearest = Math.min(...counts.map(({ years }) => apart(years, total.years)));
    const range = ({ kept: { fact } }: Mark): Span => [fact?.low ?? fact?.value ?? 0, fact?.high ?? fact?.value ?? 0];
    const tenth = (TOO_MANY - 1) * (all?.high ?? all?.value ?? 0);
    return counts.filter(({ years }) => apart(years, total.years) === nearest).every((own) => apart(range(own), range(count)) > tenth);
  }

  /**
   * True when a figure cannot be of the same time as those that already stand at its place: one group would be more than everybody, or a
   * total would stand beside a count of the enslaved people that does not go with it, or over a nearer return of every group. The groups of
   * one return are judged as one, for without its free people of colour a return would say that there were none.
   */
  private isAtOdds(mark: Mark, year: number, chosen: Iterable<Mark>, breaks: Break[]): boolean {
    const { fact: own } = mark.kept;
    if (!own || own.basis !== 'people') return false;
    const here = [...chosen, mark, ...this.field().groupsOf.get(mark) ?? []].filter(({ kept: { fact } }) => fact?.place === own.place && fact.basis === 'people' && fact.metric === own.metric && !LIVES_OUTSIDE.test(fact.scope));
    const of = (group: string): Mark | undefined => here.find(({ kept: { fact } }) => fact?.group === group);
    const everybody = of('total');
    if (!everybody) return false;
    const africans = of('african_all') ?? of('african_enslaved');
    const groups = [of('european'), africans, ...(of('african_all') ? [] : [of('african_free')])];
    // Free people of colour were few almost everywhere, so white and enslaved people of a nearer year tell of everybody.
    if (mark === everybody && [of('european'), africans].every((group) => group !== undefined && gapTo(group.years, year) < gapTo(mark.years, year))) return true;
    if (africans && this.isOfAnotherTime(everybody, africans, breaks)) return true;
    const { value, high, scope } = everybody.kept.fact ?? {};
    const most = high ?? value ?? Infinity;
    const least = groups.flatMap((group) => (group === undefined || (scope === WHITE_AND_ENSLAVED && group.kept.fact?.group === 'african_free') ? [] : [group.kept.fact?.low ?? group.kept.fact?.value ?? 0]));
    return least.some((people) => people > most) || sum(least) > most * TOO_MANY;
  }

  /**
   * True when a line from another year would show more than twice as much as its island grew or sent out in all, by a nearer record in the
   * same measure. The map does not draw that record, and a gap is better than a line known to be wrong: Jamaica sent England over four
   * times as much coffee in 1802 as left the island in 1793.
   */
  private isTooMuch(line: Mark, year: number, reaches: (mark: Mark, year: number) => boolean): boolean {
    const { flow } = line.kept;
    if (!flow) return false;
    const nearer = [...this.field().rivals.get(line) ?? []].filter((mark) => {
      const { fact } = mark.kept;
      return isGoods(mark) && fact !== undefined && fact.unit === flow.unit && fact.years === undefined && gapTo(mark.years, year) < gapTo(line.years, year) && reaches(mark, year)
        && (holds(mark, line) || (fact.place === flow.from && speaksForAll(fact)));
    });
    const nearest = Math.min(...nearer.map(({ years }) => gapTo(years, year)));
    const least = (flow.low ?? flow.value ?? 0) / (flow.per === 'period' ? line.years[1] - line.years[0] + 1 : 1);
    const most = nearer.filter(({ years }) => gapTo(years, year) === nearest).map(({ kept: { fact } }) => fact?.high ?? fact?.value ?? Infinity);
    return most.length > 0 && most.every((all) => least > all * TOO_MUCH);
  }

  /**
   * The years in which each mark is on the map. Every mark first stands in its own years. Then all are carried outwards together, one year
   * at a time, so that a year without a record of its own goes to the nearest one, and none is carried past the middle between two. People
   * and lines are settled first, and the figures for goods afterwards, because the map does not show those.
   */
  drawnYears(breaks: Break[] = this.inputs.breaks): { mark: Mark; drawn: Span[] }[] {
    const { marks, slots, rivals, nearer, groupsOf } = this.field();
    const reach = new Map(marks.map((mark) => [mark, this.reachOf(mark, breaks)]));
    const reaches = (mark: Mark, year: number): boolean => gapTo(reach.get(mark) ?? mark.years, year) === 0;
    const on = new Map<number, Set<Mark>>();
    for (let year = FIRST - REACH; year <= LAST + REACH; year += 1) on.set(year, new Set());
    const at = (year: number): Set<Mark> => on.get(year) ?? new Set();
    const isBlank = ({ kept: { flow } }: Mark, year: number): boolean => this.blank.get(flow?.overlap ?? '')?.includes(year) === true;
    const taken = (mark: Mark, year: number): Mark[] => [...rivals.get(mark) ?? []].filter((rival) => at(year).has(rival));
    const isLinked = (a: Mark, b: Mark): boolean => holds(a, b) || holds(b, a);

    // A broad place comes before the places in it, so that a group of islands is not cut down to the one island with a record.
    const depth = ({ at: places }: Mark): number => sum(places.map((place) => this.atlas.regionsOf(place).size));
    // A town, or a small island beside a large one, must not push out the colony that it belongs to.
    const isLesser = ({ kept: { fact } }: Mark): boolean => {
      if (fact === undefined || fact.basis === 'not_people') return false;
      const { kind, part_of } = this.atlas.get(fact.place);
      return kind === 'town' || MAIN_ISLANDS.has(part_of ?? '');
    };
    // One district must not pass for the whole colony.
    const isPart = ({ kept: { fact } }: Mark): boolean => !speaksForAll(fact) && fact?.scope !== ONLY_MEN && !LIVES_OUTSIDE.test(fact?.scope ?? '');
    // Nor must it stand beside a count of the whole colony: the white people of the South province beside everyone enslaved in Saint-Domingue
    // would give a false proportion.
    const isDistrictBeside = ({ kept: { fact } }: Mark, stands: (other: Mark) => boolean): boolean => fact !== undefined && isOfDistrict(fact)
      && marks.some((other) => other.kept.fact?.place === fact.place && other.kept.fact.basis === 'people' && speaksForAll(other.kept.fact) && stands(other));
    // A region gives way to a record of one place in it, but not in a year when its own shipments were counted.
    const givesWay = ({ wide, kept: { flow } }: Mark): boolean => wide && flow?.kind !== 'counted';
    const isUnread = ({ kept: { fact, flow } }: Mark): boolean => (fact ?? flow)?.unread === true;

    // 1. Each in its own years. A year goes to a figure of another year in three cases only: to one for the whole colony, for a figure that
    // counts one district, even of another group; to one that curation/overlaps.json names as the whole of this, for a part of the same place and for a town in its
    // colony; and to a line, for goods that it carries, alone or with those of the islands around.
    const heldBack = (mark: Mark, year: number): boolean => {
      const { fact } = mark.kept;
      if (!fact || fact.basis === 'not_people') return false;
      if (isPart(mark) && !isWhole(fact) && (slots.get(mark.slot) ?? []).some((other) => speaksForAll(other.kept.fact) && reaches(other, year))) return true;
      if (isDistrictBeside(mark, (other) => reaches(other, year))) return true;
      return [...rivals.get(mark) ?? []].some((whole) => {
        const { fact: all } = whole.kept;
        if (!all || all.basis !== fact.basis || !holds(whole, mark) || !reaches(whole, year)) return false;
        return gapTo(whole.years, year) > 0 && (all.place === fact.place || this.atlas.get(fact.place).kind === 'town');
      });
    };
    const isLineOver = ({ kept: { flow } }: Mark, mark: Mark): boolean => {
      const start = flow && this.startOf(flow);
      return start !== undefined && mark.at.some((place) => this.atlas.regionsOf(place).has(start));
    };
    // A figure for goods of this very year stands beside a line that was only carried there, unless the line has the same goods in it.
    const isFree = (mark: Mark, year: number): boolean => taken(mark, year).every((rival) => isGoods(mark) && rival.kept.flow && gapTo(rival.years, year) > 0 && !isLinked(rival, mark) && !isLineOver(rival, mark));
    // The Protestants of Curaçao come after the Protestants and Jews together, whom the same census counted.
    const isShareOf = (mark: Mark): boolean => [...rivals.get(mark) ?? []].some((whole) => holds(whole, mark) && whole.slot === mark.slot && whole.years[0] <= mark.years[1] && mark.years[0] <= whole.years[1]);
    const first = (mark: Mark): number[] => [Number(!mark.whole), Number(!mark.kept.flow), Number(givesWay(mark)), Number(isLesser(mark)), depth(mark), Number(isPart(mark)), Number(isShareOf(mark)), Number(isUnread(mark)), ...mark.order];
    const ranked = [...marks].sort((a, b) => compare(first(a), first(b)) || byId(a, b));

    // 2. A figure that another keeps out of its own years is not carried to others, unless that one counts a whole trade or a group of islands
    // at once, with this one in it, or is one of the single years of which this figure is the average.
    const own = (mark: Mark): number[] => [...on.keys()].filter((year) => gapTo(mark.years, year) === 0);
    const takesIn = ({ whole, wide, at: places }: Mark, mark: Mark): boolean => whole || wide || (mark.kept.fact !== undefined && places.some((place) => mark.at.some((inside) => this.atlas.regionsOf(inside).has(place) && this.atlas.get(inside).kind !== 'town')));
    const isYearOf = (one: Mark, average: Mark): boolean => one.once && one.slot === average.slot && average.years[1] > average.years[0];
    const isAtHome = (mark: Mark): boolean => own(mark).some((year) => at(year).has(mark)
      || (!isGoods(mark) && taken(mark, year).length > 0 && taken(mark, year).every((other) => takesIn(other, mark) || holds(mark, other) || isYearOf(other, mark))));
    const next = (mark: Mark): number[] => [Number(isUnread(mark)), Number(!mark.kept.flow), depth(mark), ...mark.order];

    const settle = (those: Mark[], stages: ((mark: Mark) => boolean)[]): void => {
      const stand = (may: (mark: Mark, year: number) => boolean): void => {
        const mine = ranked.filter((mark) => those.includes(mark));
        for (const year of on.keys()) for (const mark of mine) if (gapTo(mark.years, year) === 0 && !isBlank(mark, year) && may(mark, year) && isFree(mark, year)) at(year).add(mark);
      };
      stand((mark, year) => !heldBack(mark, year));
      const carried = those.filter((mark) => !mark.once && isAtHome(mark));
      // The same people counted another way, such as the men able to fight or those on a tax list. A record of everyone, or of nearly everyone,
      // is carried no further than halfway to it either.
      const otherwise = new Map(carried.map((mark) => [mark, carried.filter((other) => {
        const [one, second] = [mark.kept.fact, other.kept.fact];
        return one !== undefined && second !== undefined && one.basis !== second.basis && one.place === second.place && one.group === second.group && isWhole(one) && isWhole(second);
      })]));
      const ended = new Set<string>();
      // The groups of one return come and go together. Where a figure for a wider place has one of them in it, and that place shows the others
      // too, none of them is carried there: the white people of Carriacou in 1750 would pass for everyone beside Grenada's number for 1763,
      // which has Carriacou's Black people in it.
      const isLeftBehind = (mark: Mark, year: number): boolean => (groupsOf.get(mark) ?? []).some((other) => {
        if (other === mark || !reaches(other, year) || (slots.get(other.slot) ?? []).some((same) => at(year).has(same))) return false;
        const wider = taken(other, year).flatMap(({ kept: { fact } }) => (fact && fact.place !== other.kept.fact?.place && other.at.some((place) => this.atlas.regionsOf(place).has(fact.place)) ? [fact.place] : []));
        return [...at(year)].some(({ kept: { fact } }) => fact?.basis === 'people' && fact.group === mark.kept.fact?.group && wider.includes(fact.place));
      });
      for (const isIn of stages) {
        const stage = carried.filter(isIn).sort((a, b) => compare(next(a), next(b)) || byId(a, b));
        for (let gap = 1; gap <= REACH; gap += 1) {
          for (const mark of stage) {
            const isOfPlace = mark.kept.fact !== undefined && !isGoods(mark);
            for (const side of SIDES) {
              const year = side === 0 ? mark.years[0] - gap : mark.years[1] + gap;
              const key = `${mark.id} ${side}`;
              if (!reaches(mark, year) || ended.has(key) || isBlank(mark, year)) continue;
              // It stops where another figure for the same people is nearer, and a part of a colony where one for all of it reaches. A weaker
              // witness to the same count, which curation/overlaps.json keeps off the map, stops nothing.
              const isOff = (other: Mark): boolean => isOfPlace && isLinked(other, mark) && !carried.includes(other) && !at(year).has(other);
              const same = (slots.get(mark.slot) ?? []).filter((other) => other !== mark && reaches(other, year) && !isOff(other));
              const isNearerSame = same.some((other) => (isPart(mark) ? at(year).has(other) || speaksForAll(other.kept.fact) || gapTo(other.years, year) < gap : !isPart(other) && (at(year).has(other) || gapTo(other.years, year) < gap)));
              const isCountedNearer = (otherwise.get(mark) ?? []).some((other) => reaches(other, year) && gapTo(other.years, year) < gap + Number(mark.kept.fact?.basis !== 'people' && other.kept.fact?.basis === 'people'));
              // Nor is it carried past the middle to a figure of which curation/overlaps.json makes it the whole or a part.
              const isLinkedNearer = isOfPlace && [...rivals.get(mark) ?? []].some((other) => carried.includes(other) && isLinked(other, mark) && reaches(other, year) && gapTo(other.years, year) < gap);
              // The figure of a town does not come back beyond the years that a carried figure for its colony has filled, nor one for goods
              // beyond the years of a line.
              const isPast = taken(mark, year).some((other) => (isGoods(mark) ? other.kept.flow !== undefined : isLesser(mark) && !isLesser(other) && gapTo(other.years, year) > 0));
              if (isNearerSame || isCountedNearer || isLinkedNearer || isPast || isDistrictBeside(mark, (other) => reaches(other, year)) || this.isTooMuch(mark, year, reaches)) ended.add(key);
              else if (taken(mark, year).length === 0 && !this.isNearer(nearer.get(mark) ?? [], mark, year) && !this.isAtOdds(mark, year, at(year), breaks) && !isLeftBehind(mark, year)) at(year).add(mark);
            }
          }
        }
      }
      stand((mark, year) => !isDistrictBeside(mark, (other) => at(year).has(other)));
    };
    settle(marks.filter((mark) => !isGoods(mark)), [(mark) => !mark.wide && !isLesser(mark), (mark) => !mark.wide && isLesser(mark), ({ wide }) => wide]);
    settle(marks.filter(isGoods), [({ wide }) => !wide, ({ wide }) => wide]);

    const years = new Map(marks.map((mark) => [mark, [] as number[]]));
    for (let year = FIRST; year <= LAST; year += 1) {
      const chosen = [...at(year)];
      for (const mark of chosen) if (gapTo(mark.years, year) === 0 || !(this.isLeftAlone(mark, chosen) || this.isTooFew(mark, chosen))) years.get(mark)?.push(year);
    }
    return marks.map((mark) => ({ mark, drawn: spans(years.get(mark) ?? []) })).filter(({ drawn }) => drawn.length > 0).sort((a, b) => byId(a.mark, b.mark));
  }

  /** True when a return of a wider group, with a number of its own for this place, is nearer to the year, or as near and read where this figure was not. */
  private isNearer(returns: Mark[], mark: Mark, year: number): boolean {
    const gap = gapTo(mark.years, year);
    return returns.some((wide) => gapTo(wide.years, year) < gap || (gapTo(wide.years, year) === gap && mark.kept.fact?.unread === true && wide.kept.fact?.unread !== true));
  }

  crossings(): Crossings {
    const { voyages } = this.inputs;
    return {
      model: 'SlaveVoyages',
      warn: 'Worked out by the SlaveVoyages project from the records of voyages, with an allowance for voyages whose records are lost. Nobody counted these people one by one. The dead are those put aboard and not landed.',
      source: {
        id: 'slavevoyages/estimates',
        citation: `SlaveVoyages, Trans-Atlantic Slave Trade Estimates: people put aboard and people landed, by part of Africa, place of landing and period (read on ${voyages.retrieved}).`,
        type: 'dataset',
        url: voyages.source,
      },
      periods: [...voyages.periods].sort((a, b) => a.years[0] - b.years[0]).map((period) => crossingsIn(period, (id) => this.atlas.get(id).name)),
    };
  }

  // ---- Events

  /** Every place an event touched. `active` years play no part here: they are for a place's own marker. */
  placesOf(dossier: FullDossier, event: Happening): string[] {
    const home = event.from_dossier ?? dossier.id;
    const own = this.atlas.byId.get(home);
    const isRegion = this.atlas.rows.filter((place) => place.part_of === home && place.kind !== 'town').length > 1;
    const { drop = [], add = [] } = EVENT_PLACES[event.id] ?? {};
    const moved = this.inputs.transfers.filter(({ cites }) => cites.includes(event.id)).map(({ place }) => place);
    const named = [...this.atlas.named(`${event.title}. ${event.text}`, home), ...moved, ...add].filter((id) => !drop.includes(id));
    // A town brings its island with it.
    const towns = named.flatMap((id) => (this.atlas.get(id).kind === 'town' ? [this.atlas.get(id).part_of ?? id] : []));
    // England or Lisbon is where a thing was decided. It is the place of an event only if the event names no other.
    const isAway = (id: string): boolean => {
      const { kind, part_of } = this.atlas.get(id);
      return (kind === 'partner' || (part_of !== undefined && part_of !== null && this.atlas.get(part_of).kind === 'partner')) && !this.fromAfrica(id);
    };
    const all = unique([...named, ...towns, ...(own && !isRegion ? [own.id] : [])]);
    const here = all.filter((id) => !isAway(id));
    // An island stands for its region, which is the place only of what touched all of it.
    const closer = here.filter((id) => id !== own?.id || !isRegion || add.includes(id));
    const found = [closer, here, own ? [own.id] : [], all].find((ids) => ids.length > 0);
    return [...must(found, `${event.id} names no place of the atlas: say where it belongs in EVENT_PLACES.`)].sort();
  }

  /** The caution on a figure goes wherever a text repeats the figure. Round numbers are left alone: they turn up by chance. */
  cautions(dossier: FullDossier, text: string, [from, to]: Span): string | undefined {
    const repeated = [...this.facts, ...this.flows].filter((kept) => {
      const { value, warn } = kept.shown;
      return kept.dossier === dossier && !kept.run && warn !== undefined && value !== null && value > 999 && value % 100 !== 0
        && kept.years[0] - 3 <= to && from <= kept.years[1] + 3 && new RegExp(`(?<![\\d,])${value.toLocaleString('en-US')}(?![\\d,]*\\d)`).test(text);
    });
    return unique([...groupBy(repeated, ({ shown }) => String(shown.value)).values()].map(([first]) => first?.shown.warn)).join(' ') || undefined;
  }

  private event(dossier: FullDossier, item: Happening): AtlasEvent {
    const caution = YEAR_NOT_READ.has(item.id) ? `The passage that we read gives no year; ${item.year} is the usual date.` : this.cautions(dossier, item.text, [item.year, item.year]);
    const { title = item.title, warn = caution } = EVENT_WORDS[item.id] ?? {};
    return tidy({
      id: item.id, year: item.year, title, places: this.placesOf(dossier, item), warn, cite: this.cite(dossier, item, item.text, item.note),
    });
  }

  events(): { dossier: FullDossier; event: AtlasEvent }[] {
    return this.built.flatMap((dossier) => dossier.events.filter((item) => !this.isCopy(item) && RETOLD[item.id] === undefined).map((item) => ({ dossier, event: this.event(dossier, item) })))
      .sort((a, b) => a.event.year - b.event.year || byId(a.event, b.event));
  }

  /** A dossier about a trade repeats some items of the places' own dossiers. Where both are compiled, the place's own is enough. */
  private isCopy(item: Entry): boolean {
    return item.from_dossier !== undefined && this.inputs.sorted.has(item.from_dossier);
  }

  // ---- Who held each area

  private readonly held = new Map<string, FullCite>();

  /** What a row of the holdings rests on: a transfer from curation/transfers.json, or an item of any dossier. */
  private holdingCite(id: string): FullCite {
    const known = this.held.get(id);
    if (known) return known;
    const transfer = id.startsWith('transfer/') ? must(this.inputs.transfers.find((row) => `transfer/${row.id}` === id), `No transfer ${id}.`) : undefined;
    const cite = transfer ? this.transferCite(transfer) : this.itemCite(id);
    this.held.set(id, cite);
    return cite;
  }

  private transferCite({ id, note, sources }: Transfer): FullCite {
    const keys = sources.map(({ citation, ref }) => {
      // One book may be cited with different pages or volumes, so the wording is part of what makes a source.
      const key = `transfers/${ref}`;
      const same = [...this.sources.values()].filter((source) => source.id === key || source.id.startsWith(`${key}#`));
      const source = same.find((other) => other.citation === citation) ?? { id: same.length === 0 ? key : `${key}#${same.length + 1}`, citation, ref };
      this.sources.set(source.id, source);
      return source.id;
    });
    const [first, ...more] = sources.map(({ evidence }, i) => ({ sourceId: keys[i], evidence }));
    return tidy({
      item: `transfer/${id}`, text: forReaders(note, this.names), evidence: first?.evidence, sourceIds: unique(keys),
      verification: sources.every(({ verification }) => verification === 'read_in_source') ? 'read_in_source' as const : 'search_snippet' as const,
      more: more.length > 0 ? more : undefined,
    });
  }

  private itemCite(id: string): FullCite {
    const kept = [...this.facts, ...this.flows].find(({ item }) => item.id === id);
    if (kept) return kept.shown.cite;
    const dossier = must(this.inputs.dossiers.get(id.split('/')[0] ?? ''), `No dossier holds ${id}.`);
    const item = [...dossier.events, ...dossier.relations, ...dossier.mother_country, ...dossier.life, ...dossier.economy].find((entry) => entry.id === id);
    if (!item) throw new Error(`curation/holdings rests on ${id}, which is missing or not to be shown.`);
    return this.cite(dossier, item, item.text, item.note);
  }

  holdings(): HoldingsFile {
    const rows = [...this.inputs.holdings]
      .sort((a, b) => byText(a.area, b.area) || a.from - b.from || a.to - b.to || byText(a.holder, b.holder))
      .map((row): Holding => tidy({ ...row, note: forReaders(row.note, this.names) }));
    const ids = unique(rows.flatMap(({ cites }) => cites)).sort();
    const areas = unique(rows.map(({ area }) => area)).filter((area) => !this.atlas.byId.has(area));
    return {
      rows,
      cites: Object.fromEntries(ids.map((id) => [id, light(this.holdingCite(id))])),
      pages: Object.fromEntries(areas.map((area) => [area, this.atlas.get(must(AREA_PAGES[area], `${area} is no place: name in AREA_PAGES the place whose page tells who held it.`)).id])),
    };
  }

  // ---- Pages

  /** Figures and flows in the order of time, each count once, with what it already holds and which lines may join it. */
  private figures(facts: KeptFact[], flows: KeptFlow[]): Pick<PageData, 'facts' | 'lines' | 'flows'> {
    const counts = this.merged(facts);
    // Two witnesses to one trade in the same years are one flow. Others with that name cover other years.
    const trades = [...groupBy(flows, ({ overlap, years }) => `${overlap} ${years.join('-')}`).values()].map((copies) => {
      const [main, ...also] = [...copies].sort((a, b) => Number(b.shown.kind === 'counted') - Number(a.shown.kind === 'counted') || byId(a.item, b.item));
      return { main: must(main, 'an empty group'), also };
    });
    const all = [...counts, ...trades].map(({ main }) => main);
    const heldBy = (whole: KeptFact | KeptFlow): string[] | undefined => {
      const ids = all.filter((part) => part !== whole && holdsInTime(whole, part)).map(({ item }) => item.id).sort();
      return ids.length > 0 ? ids : undefined;
    };
    return {
      facts: counts.map(({ main, also }) => tidy({ ...main.shown, reach: this.shortReach(main), holds: heldBy(main), also: also.length > 0 ? also.map(({ shown }) => shown) : undefined }))
        .sort((a, b) => byText(a.metric, b.metric) || byText(a.group, b.group) || a.year - b.year || byId(a, b)),
      lines: this.lines(counts.map(({ main }) => main)),
      flows: trades.map(({ main, also }) => tidy({ ...main.shown, reach: this.shortReach(main), holds: heldBy(main), also: also.length > 0 ? also.map(({ shown }) => shown) : undefined }))
        .sort((a, b) => byText(a.overlap, b.overlap) || a.yearFrom - b.yearFrom || byId(a, b)),
    };
  }

  /** The years for which a figure for people or a shipment may speak on a page, where that is less than twelve to each side. The map keeps to the same years. */
  private shortReach({ shown, item, years }: KeptFact | KeptFlow): Span | undefined {
    const isFlow = 'good' in shown;
    // Goods over the years are drawn as a chart, which shows every figure in its own year.
    if (!isFlow && shown.basis === 'not_people' && GOODS_OVER_YEARS.test(shown.metric)) return undefined;
    const [at, kept] = isFlow ? [[shown.from, shown.to], { flow: shown }] : [[shown.place], { fact: shown }];
    const inside = ([from, to]: Span): Span => [Math.max(from, FIRST), Math.min(to, LAST)];
    const [own, full] = [inside(this.reachOf({ id: item.id, at, kept, years, once: false }, this.inputs.breaks)), inside([years[0] - REACH, years[1] + REACH])];
    return own[0] === full[0] && own[1] === full[1] ? undefined : own;
  }

  private lines(facts: KeptFact[]): Line[] {
    const byItem = new Map(facts.map((kept) => [kept.item.id, kept]));
    // An average gives way to the yearly figures it was worked out from.
    const isAverageOfRun = (kept: KeptFact): boolean => kept.shown.years !== undefined && facts.some((year) => year.run && year.shown.metric === kept.shown.metric && holdsInTime(kept, year));
    // A limit is no point that a line can run through: how far below it the number was, nobody said.
    const joinable = facts.filter((kept) => kept.shown.show === 'line' && kept.judged.alone !== true && !kept.judged.limit && !isAverageOfRun(kept)).map(({ shown }) => shown);
    return segments(joinable).filter(({ from, to }) => {
      const [a, b] = [must(byItem.get(from.id), from.id), must(byItem.get(to.id), to.id)];
      const reach = seriesOf(from.metric, this.rules).join_years ?? 0;
      // No line runs through a break: the two figures are of two states of a place, and nobody recorded a change from the one to the other.
      const isCut = this.inputs.breaks.some((row) => a.years[1] < row.year && row.year <= b.years[0] && [a, b].some(({ item, shown }) => this.touches({ id: item.id, at: [shown.place], kept: { fact: shown } }, row)));
      // An average and a year inside it are not two moments.
      return !isCut && to.year - from.year <= reach && a.years[1] < b.years[0] && !holds(a, b) && !holds(b, a);
    }).map(({ from, to, style }) => ({ from: from.id, to: to.id, style })).sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
  }

  /** The rest of a dossier, or the part of it that `keep` picks out by its words. */
  private told(dossier: FullDossier, keep: (text: string) => boolean): Omit<PageData, 'facts' | 'lines' | 'flows' | 'events' | 'sources'> {
    const own = <T extends Entry>(items: T[], words: (item: T) => string): T[] => items.filter((item) => keep(words(item))).sort(byId);
    const warn = (text: string, years: Span): string | undefined => this.cautions(dossier, text, years);
    const always: Span = [-Infinity, Infinity];
    return {
      ties: this.ties(dossier, (tie) => keep(`${tie.parties.join('. ')}. ${tie.text}`)),
      life: own(dossier.life, ({ aspect, text }) => `${aspect}. ${text}`).map((item) => tidy({
        id: item.id, aspect: item.aspect.replaceAll('_', ' '), period: item.period, warn: warn(item.text, always), cite: this.cite(dossier, item, item.text, item.note),
      })),
      economy: own(dossier.economy, ({ text, destination }) => `${text} ${destination}`).map((item) => tidy({
        id: item.id, commodity: item.commodity, yearFrom: item.from, yearTo: item.to, rank: item.rank ?? undefined, labour: TOLD_WORDS[item.id]?.labour ?? item.labour, destination: item.destination,
        warn: warn(item.text, [item.from, item.to]), cite: this.cite(dossier, item, TOLD_WORDS[item.id]?.text ?? item.text, item.note),
      })).sort((a, b) => a.yearFrom - b.yearFrom || byId(a, b)),
      motherCountry: own(dossier.mother_country, ({ text }) => text).map((item) => tidy({
        id: item.id, yearFrom: item.from, yearTo: item.to, warn: warn(item.text, [item.from, item.to]), cite: this.cite(dossier, item, item.text, item.note),
      })).sort((a, b) => a.yearFrom - b.yearFrom || byId(a, b)),
      quotes: own(dossier.primary_quotes.filter(({ verification }) => verification === 'read_in_source'), ({ text, translation = '', context, work }) => `${text} ${translation} ${context} ${work}`).map((item) => tidy({
        id: item.id, text: item.text, translation: item.translation, author: item.author, work: item.work, year: item.year,
        context: forReaders(item.context, this.names), cite: this.cite(dossier, item, item.text),
      })).sort((a, b) => a.year - b.year || byId(a, b)),
      disputes: dossier.disputes.filter(keep).map((text) => forReaders(text, this.names)),
      gaps: dossier.gaps.filter(keep).map((text) => forReaders(text, this.names)),
    };
  }

  private ties(dossier: FullDossier, keep: (tie: Relation) => boolean): PageTie[] {
    return dossier.relations.filter(keep).map((tie): PageTie => {
      const [a, b, ...others] = tie.parties;
      return tidy({
        id: tie.id, parties: tie.parties, ...(others.length === 0 ? { a, b } : {}), nature: tie.nature.replaceAll('_', ' '), yearFrom: tie.from, yearTo: tie.to ?? null,
        warn: TOLD_WORDS[tie.id]?.warn ?? this.cautions(dossier, tie.text, [tie.from, tie.to ?? tie.from]), cite: this.cite(dossier, tie, tie.text, tie.note),
      });
    }).sort((x, y) => x.yearFrom - y.yearFrom || byId(x, y));
  }

  /** Every source that a page's cites name, and no other. */
  private sourcesOf(page: object): Source[] {
    const ids = new Set<string>();
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (typeof value === 'object' && value !== null) {
        const { sourceIds = [], sourceId } = value as { sourceIds?: string[]; sourceId?: string };
        for (const id of sourceId === undefined ? sourceIds : [sourceId]) ids.add(id);
        Object.values(value).forEach(walk);
      }
    };
    walk(page);
    return [...ids].sort().map((id) => must(this.sources.get(id), `No source ${id}.`));
  }

  trades(): Map<string, TradeFile> {
    const drawn = new Set(this.drawnYears().map(({ mark }) => mark.id));
    return new Map(this.built.filter(({ id }) => !this.atlas.byId.has(id)).map((dossier) => {
      // Every figure stands on the page of its place. This file repeats only those that the map shows, whose sources are read from here.
      const own = <T>(kept: Kept<T>): boolean => kept.dossier === dossier && !(kept.run && !kept.run.map);
      const data = {
        ...this.figures(this.facts.filter((kept) => own(kept) && drawn.has(kept.item.id)), this.flows.filter(own)), ...this.told(dossier, () => true),
        events: dossier.events.map((item) => this.event(dossier, item)).sort((a, b) => a.year - b.year || byId(a, b)),
      };
      return [dossier.id, { id: dossier.id, name: dossier.name, summary: forReaders(dossier.summary ?? '', this.names), ...data, sources: this.sourcesOf(data) }];
    }));
  }

  /**
   * Trades on the page of `here` that one record gives for a region and another for a place within it, where some year may have both. Barbados
   * sent some of the sugar that the customs in England counted for all the British islands, so a list has the one or the other.
   */
  private sameGoods(here: string, flows: PageFlow[]): NonNullable<PlaceFile['sameGoods']> {
    const goods = flows.filter(({ good }) => !MOVED_PEOPLE.includes(good));
    const other = ({ from, to }: PageFlow): string => (from === here ? to : from);
    const inOneYear = (a: Span, b: Span): boolean => a[0] <= b[1] && b[0] <= a[1];
    const pairs = goods.flatMap((wide) => goods
      .filter((part) => part.good === wide.good && this.atlas.regionsOf(other(part)).has(other(wide)) && this.isOneTrade(wide, part) && inOneYear(speaksFor(wide), speaksFor(part)))
      .map((part) => ({ overlap: wide.overlap, part: part.overlap })));
    return [...groupBy(pairs, ({ overlap }) => overlap)].map(([overlap, of]) => ({ overlap, of: unique(of.map(({ part }) => part)).sort() })).sort((a, b) => byText(a.overlap, b.overlap));
  }

  /** The places within a region that sent out, took in or made goods, each with the years that its records are for and those for which they may speak on its own page. */
  private tradeWithin(region: string): NonNullable<PlaceFile['tradeWithin']> {
    const isIn = (place: string): boolean => this.atlas.regionsOf(place).has(region);
    const { facts, flows } = this.figures(
      this.facts.filter(({ shown }) => isIn(shown.place) && shown.basis === 'not_people' && shown.show === 'line'),
      this.flows.filter(({ shown: { good, from, to } }) => !MOVED_PEOPLE.includes(good) && (isIn(from) || isIn(to))),
    );
    const ends = [
      ...flows.flatMap((flow) => (['from', 'to'] as const).filter((way) => isIn(flow[way])).map((way) => ({ place: flow[way], way, of: [flow.yearFrom, flow.yearTo] as Span, years: speaksFor(flow) }))),
      ...facts.flatMap(({ metric, place, year, years: [from, to] = [year, year] }) => (/_imported$/.test(metric) ? ['to' as const] : /_(exported|reexported)$|^exports_value$/.test(metric) ? ['from' as const] : /_made$|^ships$/.test(metric) ? ['made' as const] : [])
        .map((way) => ({ place, way, of: [from, to] as Span, years: [from - REACH, to + REACH] as Span }))),
    ];
    return [...groupBy(ends, ({ place, way }) => `${place} ${way}`).values()].map((some) => {
      const { place, way } = must(some[0], 'an empty group');
      return { place, way, of: joinedYears(some.map(({ of }) => of)), years: joinedYears(some.map(({ years }) => years)) };
    }).sort((a, b) => byText(a.place, b.place) || byText(a.way, b.way));
  }

  /** The pages of all built places, and a part of a page for any other place that they say something about. */
  pages(events: { dossier: FullDossier; event: AtlasEvent }[]): Map<string, PlaceFile> {
    const homes = new Map(this.built.map((dossier) => [dossier.id, dossier]));
    const holdings = this.holdings().rows;
    const land = groupBy(holdings, ({ area }) => AREA_PAGES[area] ?? area);
    // The page of a place in parts tells who held each of them, so it needs the passages of them all.
    for (const [id, islands] of Object.entries(APART)) land.set(id, holdings.filter(({ area }) => area === id || islands.includes(area)));
    const pages = new Map<string, PlaceFile>();
    for (const place of this.atlas.rows) {
      const home = place.dossier === null ? undefined : homes.get(place.dossier);
      const isHome = home?.id === place.id;
      const names = (text: string): boolean => this.atlas.named(text, home?.id).includes(place.id);
      const tied = home && this.built.filter((dossier) => dossier !== home && this.atlas.byId.has(dossier.id));
      // An island of a group has its own page, so the card of the group keeps only what none of them tells. A nation's page keeps all.
      const family = isHome && place.page === 'card' ? this.atlas.rows.filter(({ dossier, page, id }) => dossier === home.id && page === 'full' && id !== place.id).map(({ id }) => id) : [];
      const told = (ids: string[]): boolean => (isHome ? !ids.some((id) => family.includes(id)) : ids.includes(place.id));
      const parts = home && this.told(home, (text) => told(this.atlas.named(text, home.id)));
      const isOwn = ({ id }: { id: string }): boolean => !ONLY_NAMED[id]?.includes(place.id);
      const row = this.row(place, home !== undefined);
      const data = {
        ...this.figures(
          this.facts.filter(({ shown }) => shown.place === place.id),
          // A flow is told in full at each of its ends, so that neither page says that there is no record of it.
          this.flows.filter(({ shown: { from, to } }) => from === place.id || to === place.id),
        ),
        // From other dossiers come only the relations in which this place's people are a party, not each one that mentions it.
        ties: [...(parts?.ties ?? []), ...(tied ?? []).flatMap((dossier) => this.ties(dossier, ({ parties }) => names(parties.join('. '))))].filter(isOwn).sort((a, b) => a.yearFrom - b.yearFrom || byId(a, b)),
        life: parts?.life ?? [], economy: (parts?.economy ?? []).filter(isOwn), motherCountry: parts?.motherCountry ?? [],
        events: events.filter(({ dossier, event }) => event.places.includes(place.id) || EVENT_PLACES[event.id]?.page === place.id || (dossier === home && told(event.places))).map(({ event }) => event),
        quotes: parts?.quotes ?? [], disputes: parts?.disputes ?? [], gaps: parts?.gaps ?? [],
      };
      const rows = land.get(place.id);
      // A passage that the page already has elsewhere is not written twice.
      const there = new Set(citesIn(data).map(({ item }) => item));
      const held = rows && { cites: Object.fromEntries(unique(rows.flatMap(({ cites }) => cites)).filter((id) => !there.has(id)).sort().map((id) => [id, this.holdingCite(id)])) };
      if (!home && data.facts.length + data.flows.length + data.events.length === 0 && !held) continue;
      const counted = home ? this.countedWith(place) : [];
      const [sameGoods, tradeWithin] = [this.sameGoods(place.id, data.flows), this.tradeWithin(place.id)];
      const page = tidy({
        place: home ? row : { ...row, partial: true as const },
        summary: isHome && home.summary ? forReaders(home.summary, this.names) : undefined,
        ...data, countedWith: counted.length > 0 ? counted : undefined, land: held,
        sameGoods: sameGoods.length > 0 ? sameGoods : undefined, tradeWithin: tradeWithin.length > 0 ? tradeWithin : undefined,
      });
      pages.set(place.id, { ...page, sources: this.sourcesOf(page) });
    }
    for (const [id, page] of pages) {
      const within = this.within(id, pages);
      if (within.length > 0) page.within = within;
    }
    return pages;
  }

  /** What the finished pages of the places within a place hold, by kind, with the years. A nation is ruled by nobody in Europe, so its page has no such section. */
  private within(region: string, pages: Map<string, PlaceFile>): NonNullable<PlaceFile['within']> {
    const whole = must(pages.get(region), region);
    return [...pages.values()].filter(({ place }) => this.atlas.regionsOf(place.id).has(region)).sort((a, b) => byText(a.place.id, b.place.id)).flatMap(({ place, facts, flows, economy, life, motherCountry, ties, events }) => {
      const people = facts.filter((fact) => fact.metric === 'population' && fact.basis === 'people' && range(fact) !== null);
      const all: [Within, Span[]][] = [
        ['economy', economy.filter(({ commodity }) => !/captive|runaway|enslaved (africans|people (as|for))/i.test(commodity)).map(({ yearFrom, yearTo }) => [yearFrom, yearTo])],
        ['rule', place.kind === 'nation' ? [] : motherCountry.map(({ yearFrom, yearTo }) => [yearFrom, yearTo])],
        ['life', life.flatMap(({ period }) => { const years = yearsNamed(period); return years ? [years] : []; })],
        ['ties', ties.map(({ yearFrom, yearTo }) => [yearFrom, yearTo ?? yearFrom])],
        ['events', events.map(({ year }) => [year, year])],
        ['landed', flows.filter(({ good, from, to, leg, unit }) => good === 'captives' && from === 'african_origins' && to === place.id && leg === 'first' && unit === 'people').map(({ yearFrom, yearTo }) => [yearFrom, yearTo])],
        // Nobody looks for people at a place before or after it was one.
        ['moved', [
          ...flows.filter(({ good }) => ['captives', 'native_captives', 'migrants', 'deported'].includes(good)).map(({ yearFrom, yearTo }): Span => [yearFrom, yearTo]),
          ...facts.filter(({ metric, basis }) => basis === 'people' && /^(captives_(landed|shipped_on|embarked)|people_deported|migrants_landed)$/.test(metric)).map(({ year, years }): Span => years ?? [year, year]),
        ]],
        ['people', people.map(({ year, reach }): Span => reach ?? [year - REACH, year + REACH]).map(([from, to]): Span => [Math.max(from, place.active[0]), Math.min(to, place.active[1])]).filter(([from, to]) => from <= to)],
        ['counted', people.map(({ year, years }) => years ?? [year, year])],
      ];
      // A page that is not built has no card and none of these sections but those for people and events.
      return all.filter(([what]) => whole.place.built || ['landed', 'moved', 'people', 'counted', 'events'].includes(what)).map(([what, years]) => ({ place: place.id, what, of: joinedYears(years) })).filter(({ of }) => of.length > 0);
    });
  }

  /**
   * Figures that exist only for a group of places this one belongs to. The number itself is never passed on: nobody knows this place's
   * share. If the source names whom it counted, this place must be among them.
   *
   * A people whose own figures stand under the name of an island or colony has those records here too, so that its page can lead there. They
   * were chosen one by one, by what the scope or the passage says of who was counted, and are the ones that TOLD_AT in src/map/layers/people.ts
   * has for its mark and its page: tests/unit/told-with.test.tsx holds the two together. A second witness to the same year needs no row.
   */
  countedWith(place: CuratedPlace): CountedWith[] {
    if (place.kind === 'town' || place.kind === 'partner') return [];
    const [towns, suriname] = ['maroons/obs/025 maroons/obs/026 maroons/obs/031 maroons/obs/032 maroons/obs/043 jamaica/obs/033', 'maroons/obs/035'];
    const told: Record<string, string> = {
      taino: 'santo_domingo/obs/004 santo_domingo/obs/005 santo_domingo/obs/006 santo_domingo/obs/007 santo_domingo/obs/009 santo_domingo/obs/011 santo_domingo/obs/012 santo_domingo/obs/013',
      lucayan: 'bermuda_bahamas/obs/019',
      kalinago: 'ceded_islands/obs/001 ceded_islands/obs/013 ceded_islands/obs/033 ceded_islands/obs/078 ceded_islands/obs/079 martinique_guadeloupe/obs/021 martinique_guadeloupe/obs/045 taino_kalinago/obs/018',
      garifuna: 'ceded_islands/obs/032 ceded_islands/obs/034 ceded_islands/obs/035 ceded_islands/obs/077 ceded_islands/obs/080 ceded_islands/obs/082 ceded_islands/obs/083 taino_kalinago/obs/031',
      ndyuka: suriname, saramaka: suriname, accompong: towns, charles_town_maroons: towns, moore_town: towns, trelawny_town: `${towns} maroons/flw/003`,
    };
    const theirs = this.facts.filter(({ shown }) => told[place.id]?.split(' ').includes(shown.id));
    const taken = this.flows.filter(({ shown }) => told[place.id]?.split(' ').includes(shown.id)).map(({ shown, years }): CountedWith => ({ place: shown.from, item: shown.id, of: shown.good, way: 'from', years }));
    const regions = this.atlas.regionsOf(place.id);
    const meets = (a: Span, b: Span): boolean => a[0] <= b[1] && b[0] <= a[1];
    // Nobody was counted in Demerara before there was a colony there.
    const isThere = (years: Span): boolean => place.active[0] <= years[1];
    const members = (region: string, text: string): string[] => this.atlas.named(text).filter((id) => this.atlas.regionsOf(id).has(region));
    const isLeftOut = (text: string): boolean => text.split(/(?<=[.;?!])\s+/).some((sentence) => LEFT_OUT.test(sentence) && this.atlas.named(sentence).includes(place.id));
    const covers = ({ item, shown }: KeptFact): boolean => {
      const words = [item.scope, shown.scope, shown.cite.text, item.note, shown.warn].join('. ');
      const named = members(shown.place, item.scope);
      if (isLeftOut(words)) return false;
      if (named.length > 0) return named.includes(place.id);
      // The sorter's words on what a main island's record took in go before the dossier's own.
      if (MAIN_ISLANDS.has(shown.place) && !WITH_ALL.test(shown.scope)) return false;
      // The card of a group stands for all its islands. Of any other place the source must say that it means more than the island itself.
      const isGroup = this.atlas.get(shown.place).page === 'card' && !this.isWide(shown.place);
      return isGroup || WITH_ALL.test(item.scope) || members(shown.place, `${words}. ${item.evidence ?? ''}`).includes(place.id);
    };
    // A flow is often put down to a group when it is one island's. Only where two or more are named was it counted for them together.
    const shares = ({ item }: KeptFlow, region: string): boolean => {
      const words = `${item.text} ${item.note ?? ''}`;
      const named = members(region, words);
      return named.length > 1 && named.includes(place.id) && !isLeftOut(words);
    };
    const mine = this.facts.filter(({ shown }) => shown.place === place.id);
    // What the place sent or took in, told as a flow, is its own record of those goods.
    const hasFlow = ({ judged, years }: KeptFact): boolean => {
      const { act, product } = seriesOf(judged.series, this.rules);
      const leg = act === undefined ? undefined : STEPS[act];
      if (leg === undefined || product === undefined) return false;
      const goods = GOODS_OF[product] ?? [product];
      return this.flows.some(({ shown, years: when }) => goods.includes(shown.good) && meets(when, years)
        && (leg === 'in' ? shown.to === place.id : shown.leg === leg && shown.from === place.id));
    };
    const joint = this.merged(this.facts).map(({ main }) => main).filter((kept) => {
      const { shown, years } = kept;
      if (shown.show !== 'line' || !regions.has(shown.place) || !isThere(years) || hasFlow(kept)) return false;
      const known = mine.filter((own) => own.shown.metric === shown.metric && own.shown.basis === shown.basis && meets(own.years, years));
      const groups = unique(known.map((own) => own.shown.group));
      return !groups.includes(shown.group) && !(shown.group === 'total' && groups.length > 1) && covers(kept);
    });
    // Where the Leeward Islands have a figure, the one for all the West Indies has nothing to add.
    const closer = (a: KeptFact, b: KeptFact): boolean => this.atlas.regionsOf(b.shown.place).has(a.shown.place) && b.years[0] <= a.years[0] && a.years[1] <= b.years[1]
      && a.shown.metric === b.shown.metric && a.shown.group === b.shown.group && a.shown.basis === b.shown.basis;
    const figures = [...joint.filter((kept) => !joint.some((other) => closer(kept, other))), ...theirs].map(({ shown, years }): CountedWith => tidy({ place: shown.place, item: shown.id, of: shown.metric, group: shown.group === 'n/a' ? undefined : shown.group, basis: shown.basis, years }));
    const flows = (['from', 'to'] as const).flatMap((way) => this.flows.filter((kept) => {
      const { shown, years } = kept;
      const own = this.flows.some((other) => other.shown.good === shown.good && other.shown[way] === place.id && meets(other.years, years));
      return regions.has(shown[way]) && isThere(years) && !own && shares(kept, shown[way]);
    }).map(({ shown, years }): CountedWith => ({ place: shown[way], item: shown.id, of: shown.good, way, years })));
    const key = ({ item: _item, ...rest }: CountedWith): string => JSON.stringify(rest);
    return [...groupBy([...figures, ...flows, ...taken], key).values()].flatMap(([first]) => first ?? [])
      .sort((a, b) => byText(a.of, b.of) || a.years[0] - b.years[0] || byText(a.item, b.item));
  }

  row({ id, name, also, kind, lon, lat, part_of, page, active, moves, edge }: CuratedPlace, built: boolean): PlaceRow {
    return tidy({ id, name, also: also && also.length > 0 ? also : undefined, kind, lon, lat, partOf: part_of ?? undefined, page, active, moves: moves && moves.length > 0 ? moves : undefined, edge, built });
  }

  coverage(events: AtlasEvent[]): CoverageFile {
    const years = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i);
    const moving = (year: number, people: boolean): number =>
      unique(this.flows.filter(({ shown }) => MOVED_PEOPLE.includes(shown.good) === people && gapTo([shown.yearFrom, shown.yearTo], year) === 0).map(({ shown }) => shown.overlap)).length;
    return {
      first: FIRST,
      last: LAST,
      facts: years.map((year) => unique(this.facts.filter(({ shown }) => shown.year === year).map(({ item, overlap }) => overlap ?? item.id)).length),
      people: years.map((year) => moving(year, true)),
      goods: years.map((year) => moving(year, false)),
      counted: years.map((year) => unique(this.facts.filter(({ shown }) => shown.metric === 'population' && shown.year === year && shown.years === undefined && [shown.value, shown.low, shown.high].some((n) => typeof n === 'number')).map(({ shown }) => shown.place)).sort()),
      events: years.map((year) => events.filter((event) => event.year === year).length),
    };
  }
}

/** Marks a number that nobody read in its source: it stood in a search result, a summary or another writer's book. */
const unread = ({ verification }: Entry): { unread?: true } => (verification === 'search_snippet' ? { unread: true } : {});

/** The part of a cite that the map carries. The passage waits in the page file of the place. */
function light({ item, text, recalledPart, sourceIds, verification }: FullCite): Cite {
  return tidy({ item, text, recalledPart, sourceIds, verification });
}

/** Everything the atlas loads. */
export interface Compiled {
  places: PlaceRow[];
  factsMap: MapFact[];
  flows: FlowsFile;
  holdings: HoldingsFile;
  events: AtlasEvent[];
  coverage: CoverageFile;
  areasText: string;
  pages: Map<string, PlaceFile>;
  trades: Map<string, TradeFile>;
}

export function compile(inputs: Inputs, runs: Run[] = readRuns()): Compiled {
  const compiler = new Compiler(inputs, runs);
  const events = compiler.events();
  const shown = events.map(({ event }) => event).filter(({ year }) => year >= FIRST && year <= LAST);
  const drawn = compiler.drawnYears();
  const pages = compiler.pages(events), reach = new Map([...pages.values()].flatMap(({ facts }) => facts.map((fact) => [fact.id, fact.reach])));
  return {
    places: compiler.atlas.rows.map((place) => pages.get(place.id)?.place ?? compiler.row(place, false)),
    factsMap: drawn.flatMap(({ mark: { kept: { fact } }, drawn: years }): MapFact[] => {
      if (!fact) return [];
      const { show: _show, cite, ...rest } = fact;
      return [tidy({ ...rest, drawn: years, reach: reach.get(fact.id), cite: light(cite) })];
    }),
    flows: {
      flows: drawn.flatMap(({ mark: { kept: { flow } }, drawn: years }): MapFlow[] => (flow ? [{ ...flow, drawn: years, cite: light(flow.cite) }] : [])),
      crossings: compiler.crossings(),
    },
    holdings: compiler.holdings(),
    events: shown.map((event) => ({ ...event, cite: light(event.cite) })),
    coverage: compiler.coverage(shown),
    areasText: inputs.areasText,
    pages,
    trades: compiler.trades(),
  };
}

/** One record to a line, so that a change to one figure shows as a change to one line. */
function print(value: object): string {
  if (Array.isArray(value)) return `[\n${value.map((item) => JSON.stringify(item)).join(',\n')}\n]\n`;
  const parts = Object.entries(value).map(([key, item]) => {
    const long = Array.isArray(item) && item.length > 0 && typeof item[0] === 'object';
    return `${JSON.stringify(key)}: ${long ? `[\n${item.map((one) => JSON.stringify(one)).join(',\n')}\n]` : JSON.stringify(item)}`;
  });
  return `{\n${parts.join(',\n')}\n}\n`;
}

/** Every file, by its path under public/data. */
export function toFiles(data: Compiled): Map<string, string> {
  return new Map([
    ['places.json', print(data.places)],
    ['facts-map.json', print(data.factsMap)],
    ['flows.json', print(data.flows)],
    ['holdings.json', print(data.holdings)],
    ['events.json', print(data.events)],
    ['coverage.json', print(data.coverage)],
    ['areas/caribbean.geojson', data.areasText],
    ...[...data.pages].map(([id, page]): [string, string] => [`place/${id}.json`, print(page)]),
    ...[...data.trades].map(([id, trade]): [string, string] => [`trade/${id}.json`, print(trade)]),
  ]);
}

/** Writes the files. One that an earlier run left behind is reported, for a person to remove: this script deletes nothing. `story` belongs to `npm run stories`. */
export function write(files: Map<string, string>, folder: string): void {
  for (const [path, text] of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  const left = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/')).filter((path) => !files.has(path) && !path.startsWith('story/')).sort();
  if (left.length > 0) throw new Error(`No longer compiled, so delete by hand from ${folder}: ${left.join(', ')}`);
}

if (process.argv[1] !== undefined && import.meta.filename === realpathSync(process.argv[1])) {
  const files = toFiles(compile(load(join(import.meta.dirname, '../..'))));
  write(files, join(import.meta.dirname, '../public/data'));
  const bytes = (paths: string[], size: (text: string) => number): string => `${Math.round(sum(paths.map((path) => size(files.get(path) ?? ''))) / 1000)} KB`;
  const all = [...files.keys()];
  const first = all.filter((path) => !/^(place|trade)\//.test(path));
  process.stdout.write(`${files.size} files, ${bytes(all, (text) => Buffer.byteLength(text))} in all; ${bytes(first, (text) => gzipSync(text).length)} compressed at first view.\n`);
}
