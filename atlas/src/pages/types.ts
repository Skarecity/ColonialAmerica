// What the parts of a place page are given. Every section is a component with these props and nothing else.
import type { FullCite, PageTie, PlaceFile, PlaceRow, Quote, Source } from '../model/data.ts';
import type { Held } from './held.ts';

/** One sentence or short paragraph written for the page, and the items that bear it out. */
export interface Line { text: string; cites: string[] }

/** curation/pages/<id>.json, written by hand from the dossiers. */
export interface Story {
  id: string;
  lede: Line[];
  /** In order of time. Together they tell the place's story; none may overlap another. */
  periods: { from: number; to: number; title: string; lines: Line[] }[];
  /** The parties of the relations diagram. `side` places them: native, african, european, mixed, crown. */
  actors: { id: string; label: string; side: 'native' | 'african' | 'european' | 'mixed' | 'crown' }[];
  /** Which actors a recorded relation (`<dossier>/rel/NNN`) joins. */
  ties: { item: string; a: string; b: string }[];
  /** A day here: work, food, housing, clothing, worship, family, health, leisure and so on. */
  day: { aspect: string; from?: number; to?: number; lines: Line[] }[];
  /** Quotations to show, and how the words reached us. */
  voices: { item: string; mediation: string }[];
  unknown: Line[];
}

/** public/data/story/<id>.json: the story with every passage and source that it cites. Made by `npm run stories`. */
export interface StoryFile extends Story {
  cites: Record<string, FullCite>;
  sources: Source[];
  /** The chosen quotations in full. Many stand in another dossier's file, so the place file does not have them. */
  quotes?: Quote[];
  /** The records behind the story's ties, with their years and nature, for the same reason. */
  records?: PageTie[];
}

export interface SectionProps {
  file: PlaceFile;
  /** Null for a place whose page is not written yet: the section must still stand, from the compiled facts alone. */
  story: StoryFile | null;
  year: number;
  /** Who held the ground of the place in the year, worked out from holdings.json. */
  held: Held;
  /** The printed name of a place id. Words that are no id come back as they are. */
  nameOf: (id: string) => string;
  placeOf: (id: string) => PlaceRow | undefined;
  openPlace: (id: string) => void;
}
