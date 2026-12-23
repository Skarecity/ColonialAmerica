// The evidence sheet of a scene: curation/scenes/<scene>.json, written by hand. Whatever the model shows is one of its rows.
import licences from '../../../../curation/licences.json';
import type { Line } from '../types.ts';

export type Basis = 'described' | 'pictured' | 'typical' | 'guessed';
export interface Row {
  /** The name of its meshes in the model. */
  object: string;
  label: string;
  /** Items of the dossiers (`barbados/eco/001`), pictures of curation/licences.json, or sources of this sheet. */
  seen_in: string[];
  basis: Basis;
  note: string;
}
/** A source named by the sheet itself, or a picture of the time that the atlas holds. */
export interface Work { id: string; citation: string; url?: string; picture?: string; /** The year of the picture, as licences.json has it. */ made?: string; title?: string }
export interface Sheet { id: string; place: string; year: number; title: string; lede: Line[]; rows: Row[]; sources: Work[]; scale_note: string }

const FOLDER = '../../../../curation/scenes/';
// A pattern, not a plain import, so that a scene without its sheet leaves the page whole.
const sheets = import.meta.glob<Sheet>('../../../../curation/scenes/*.json', { eager: true, import: 'default' });
export const sheetOf = (scene: string): Sheet | null => sheets[`${FOLDER}${scene}.json`] ?? null;

export const BASIS: Record<Basis, { word: string; says: string }> = {
  described: { word: 'Described', says: 'A writer of the time tells of this.' },
  pictured: { word: 'Pictured', says: 'A picture of the time shows this.' },
  typical: { word: 'Typical of such works', says: 'Known from sugar works of the kind, but not recorded for this one.' },
  guessed: { word: 'Our guess', says: 'We have found no record of this, and chose what seemed most likely.' },
};

export const isPeople = (object: string): boolean => object.startsWith('people_');
/** The people of a scene are never listed or counted with buildings, beasts and tools. They come first. */
export function groupsOf(rows: Row[]): { title: string; rows: Row[] }[] {
  const person = ({ object }: Row) => isPeople(object);
  return [{ title: 'The people', rows: rows.filter(person) }, { title: 'The place and its tools', rows: rows.filter((row) => !person(row)) }].filter((group) => group.rows.length > 0);
}

/** The row that a mesh belongs to. A number at the end of the name (`cart.001`, `cart_2`) marks a copy. */
export function objectOf(name: string, objects: ReadonlySet<string>): string | null {
  for (let rest = name; ; ) {
    if (objects.has(rest)) return rest;
    const less = rest.replace(/[._]\d+$/, '');
    if (less === rest) return null;
    rest = less;
  }
}

const pictures = new Map<string, Work>(licences.pictures.map(({ id, title, credit, page_url, file, year }) => [id, { id, title, citation: credit, url: page_url, picture: `./${file}`, made: year }]));

/** What a list of ids stands for: `items` open in the drawer of the page, `works` are shown by the scene, `lost` lead nowhere. */
export function sourcesOf(ids: string[], sheet: Sheet): { items: string[]; works: Work[]; lost: string[] } {
  const known = (id: string) => sheet.sources.find((work) => work.id === id) ?? pictures.get(id);
  const rest = ids.filter((id) => !known(id));
  return { items: rest.filter((id) => id.includes('/')), works: ids.flatMap((id) => known(id) ?? []), lost: rest.filter((id) => !id.includes('/')) };
}
