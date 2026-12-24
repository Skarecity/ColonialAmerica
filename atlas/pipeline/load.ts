// Reads what the atlas is compiled from: research/dossiers, curation and research/data. Nothing here changes a figure.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AreaProperties, Holding } from '../src/model/data.ts';
import type { Cite } from '../src/model/types.ts';
import { readRules } from './validate.ts';
import type { Break, FactsFile, Overlap, Rules } from './validate.ts';

/** What every dossier item has. */
export interface Entry {
  id: string;
  source_ids: string[];
  verification: Cite['verification'];
  evidence?: string;
  evidence_2?: string;
  evidence_3?: string;
  more_evidence?: { source_id?: string; evidence?: string }[];
  recalled_part?: string;
  formula?: string;
  note?: string;
  /** The dossier this item was copied from. */
  from_dossier?: string;
}

interface Amount {
  value?: number | null;
  low?: number | null;
  high?: number | null;
  unit: string;
}

export interface Observation extends Entry, Amount {
  metric: string;
  group: string;
  year: number;
  /** First and last year, where the figure is an average or total of several. */
  from?: number;
  to?: number;
  period_end?: number;
  scope: string;
}

export interface Movement extends Entry, Amount {
  commodity: string;
  from_place: string;
  to_place: string;
  from: number;
  to: number;
  text: string;
}

export interface EconomyItem extends Entry { commodity: string; from: number; to: number; rank?: number | null; labour?: string; destination: string; text: string }
export interface LifeItem extends Entry { aspect: string; period: string; text: string }
export interface Relation extends Entry { parties: string[]; from: number; to?: number | null; nature: string; text: string }
export interface Rule extends Entry { from: number; to: number; text: string }
export interface Happening extends Entry { year: number; title: string; text: string }
export interface Quotation extends Entry { text: string; translation?: string; author: string; work: string; year: number; context: string }

export interface DossierSource {
  id: string;
  citation: string;
  type?: 'primary' | 'secondary' | 'dataset';
  ref?: string;
  url?: string;
}

/** A research dossier, with every part the atlas shows. */
export interface FullDossier {
  id: string;
  name: string;
  summary?: string;
  sources: DossierSource[];
  observations: Observation[];
  flows: Movement[];
  economy: EconomyItem[];
  life: LifeItem[];
  relations: Relation[];
  mother_country: Rule[];
  events: Happening[];
  primary_quotes: Quotation[];
  disputes: string[];
  gaps: string[];
}

/** A row of curation/places.json. */
export interface CuratedPlace {
  id: string;
  name: string;
  also?: string[];
  kind: 'colony' | 'nation' | 'partner' | 'town';
  lon: number;
  lat: number;
  dossier: string | null;
  part_of?: string | null;
  page: 'full' | 'card';
  active: [number, number];
  moves?: { year: number; lon: number; lat: number; note: string }[];
  edge?: true;
}

/** A row of curation/transfers.json: one place passing from one holder to another. */
export interface Transfer {
  id: string;
  place: string;
  year: number;
  note: string;
  cites: string[];
  sources: { citation: string; ref: string; evidence: string; verification: Cite['verification'] }[];
}

export interface AreasFile {
  type: 'FeatureCollection';
  features: { type: 'Feature'; properties: AreaProperties; geometry: unknown }[];
}

/** A SlaveVoyages table as its page prints it. */
export interface PrintedTable { rows: string[][] }
export interface VoyagePeriod { period: string; years: [number, number]; embarked: PrintedTable; disembarked: PrintedTable }

export interface Inputs {
  /** Every dossier, sorted or not, by id: holdings cite some that are not sorted yet. */
  dossiers: Map<string, FullDossier>;
  /** curation/facts, by dossier. A dossier with a file here is compiled in full. */
  sorted: Map<string, FactsFile>;
  places: CuratedPlace[];
  rules: Rules;
  overlaps: Overlap[];
  /** curation/breaks.json: the years across which no figure is carried. */
  breaks: Break[];
  holdings: Holding[];
  transfers: Transfer[];
  areas: AreasFile;
  /** curation/areas/caribbean.geojson as written: it is copied, not rewritten. */
  areasText: string;
  /** People embarked and landed, by African region and destination: twelve periods of 25 years, then 1801 to 1804. */
  voyages: { source: string; retrieved: string; periods: VoyagePeriod[] };
}

export function load(root: string): Inputs {
  const text = (path: string): string => {
    const file = join(root, path);
    if (!existsSync(file)) throw new Error(`${path} is missing: the atlas cannot be compiled without it.`);
    return readFileSync(file, 'utf8');
  };
  const read = <T>(path: string): T => {
    try {
      return JSON.parse(text(path)) as T;
    } catch (error) {
      throw new Error(`${path} cannot be read: ${(error as Error).message}`, { cause: error });
    }
  };
  // The order in which a disk lists its files differs from machine to machine, so it is never used.
  const ids = (folder: string): string[] =>
    readdirSync(join(root, folder)).filter((name) => name.endsWith('.json') && !name.startsWith('.')).map((name) => name.slice(0, -5)).sort();

  const byYears = read<Inputs['voyages']>('research/data/slavevoyages_region_to_dest_by_25yr.json');
  const lastYears = read<Inputs['voyages']>('research/data/slavevoyages_region_to_dest_1801_1804.json');
  const areasText = text('curation/areas/caribbean.geojson');
  const inputs: Inputs = {
    dossiers: new Map(ids('research/dossiers').map((id) => [id, read<FullDossier>(`research/dossiers/${id}.json`)])),
    sorted: new Map(ids('curation/facts').map((id) => [id, read<FactsFile>(`curation/facts/${id}.json`)])),
    places: read<CuratedPlace[]>('curation/places.json'),
    rules: readRules(root),
    overlaps: read<Overlap[]>('curation/overlaps.json'),
    breaks: read<Break[]>('curation/breaks.json'),
    holdings: read<Holding[]>('curation/holdings/caribbean.json'),
    transfers: read<Transfer[]>('curation/transfers.json'),
    areas: JSON.parse(areasText) as AreasFile,
    areasText,
    voyages: { source: byYears.source, retrieved: byYears.retrieved, periods: [...byYears.periods, ...lastYears.periods] },
  };
  for (const id of inputs.sorted.keys()) {
    if (!inputs.dossiers.has(id)) throw new Error(`curation/facts/${id}.json sorts a dossier that does not exist.`);
  }
  // Two entries under one id would share one judgement, and a link to the one could open the other.
  for (const { observations, economy, life, relations, mother_country, flows, events, primary_quotes } of inputs.dossiers.values()) {
    const seen = new Set<string>();
    for (const { id } of [observations, economy, life, relations, mother_country, flows, events, primary_quotes].flat()) {
      if (seen.has(id)) throw new Error(`${id} stands twice in its dossier.`);
      seen.add(id);
    }
  }
  return inputs;
}
