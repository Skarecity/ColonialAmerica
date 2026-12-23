import type { FullCite, Quote } from '../../model/data.ts';
import { Cited } from '../cite.tsx';
import type { SectionProps, StoryFile } from '../types.ts';
import { Caution, useFew } from './Day.tsx';
import './Voices.css';

interface Voice {
  id: string;
  /** In English where there is a translation. */
  words: string;
  original?: string;
  who?: string;
  /** The book or paper that holds the words. */
  from: string;
  /** Of the words, or of the book: the record gives one or the other, so it stands alone, and what is told below it says which. */
  year?: number;
  /** How the words reached us, and every doubt about them. Always shown. */
  reached: string[];
  cite: FullCite;
}

const FEW = 3;

export function Voices({ file, story, year }: SectionProps) {
  const chosen = story ? fromStory(story, [...file.quotes, ...(story.quotes ?? [])]) : [];
  const voices = chosen.length ? chosen : file.quotes.map((quote) => fromQuote(quote)).sort((a, b) => a.year! - b.year!);
  const [shown, button] = useFew(file.place.id, voices.length, FEW, `Show all ${voices.length} voices`);
  if (voices.length === 0) return null;
  // The story's own order stands. Without a story, the voices closest to the chosen year are the ones to show first.
  const first = chosen.length ? voices.slice(0, shown) : closest(voices, year, shown);
  return (
    <section className="pg-voices">
      <h3>Voices</h3>
      {first.map((voice) => <Spoken key={voice.id} {...voice} />)}
      {button}
    </section>
  );
}

function Spoken({ words, original, who, from, year, reached, cite }: Voice) {
  return (
    <figure className="pg-voice">
      <blockquote>
        <p className="pg-words"><Cited items={[cite.item]} about={`the words of ${who ?? from}`}>“{words}” </Cited></p>
        {original && <p className="pg-original"><small>In the original: </small>{original}</p>}
      </blockquote>
      <figcaption>
        {who && <strong>{who}</strong>}
        {from && <span>{year !== undefined && <><b>{year}</b> </>}{from}</span>}
        {reached.map((words) => <p key={words}>{words}</p>)}
        <Caution cite={cite} />
      </figcaption>
    </figure>
  );
}

function fromQuote(quote: Quote, mediation?: string): Voice {
  const { id, text, translation, author, work, year, context, cite } = quote;
  return { id, words: translation || text, original: translation ? text : undefined, who: author, from: work, year, reached: reachedUs(cite, mediation, context), cite };
}

function fromStory(story: StoryFile, quotes: Quote[]): Voice[] {
  return story.voices.flatMap(({ item, mediation }) => {
    const quote = quotes.find((each) => each.cite.item === item);
    if (quote) return [fromQuote(quote, mediation)];
    // The last resort: a passage alone, which names no speaker and has no English.
    const cite = story.cites[item];
    if (!cite) return [];
    const from = story.sources.filter((source) => cite.sourceIds.includes(source.id)).map((source) => source.citation).join(' ');
    return [{ id: item, words: cite.text, from, reached: reachedUs(cite, mediation), cite }];
  });
}

function reachedUs(cite: FullCite, ...told: (string | undefined)[]): string[] {
  const unread = cite.recalledPart && `Not in the passage we read, and not checked unless a source is named: ${cite.recalledPart}`;
  return [...new Set([...told, cite.note, unread].filter((words): words is string => Boolean(words)))];
}

/** The few voices nearest to a year, in order of time. */
function closest(voices: Voice[], year: number, few: number): Voice[] {
  const near = [...voices].sort((a, b) => Math.abs(a.year! - year) - Math.abs(b.year! - year)).slice(0, few);
  return voices.filter((voice) => near.includes(voice));
}
