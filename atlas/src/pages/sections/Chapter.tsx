// The chapter of the chosen year. It stands open at the head of a written page, and the Timeline leads up to it.
import type { Story, StoryFile } from '../types.ts';
import { Told } from './Day.tsx';
import './Chapter.css';

export type Period = Story['periods'][number];
export const yearsOf = ({ from, to }: Period): string => (from === to ? String(from) : `${from} to ${to}`);
export const chapterOf = (story: StoryFile | null, year: number): Period | undefined => story?.periods.find(({ from, to }) => from <= year && year <= to);

export function Lines({ period, story }: { period: Period; story: StoryFile }) {
  return <>{period.lines.map((line, i) => <p key={i}><Told line={line} story={story} about={`${period.title}, ${yearsOf(period)}`} /></p>)}</>;
}

const ID = 'pg-chapter';
export function Chapter({ chapter, story }: { chapter: Period; story: StoryFile }) {
  return (
    <section id={ID} className="pg-chapter" data-now aria-labelledby={`${ID}-title`}>
      <h3 id={`${ID}-title`} tabIndex={-1}><span>{chapter.title}</span> <small>{yearsOf(chapter)}</small></h3>
      {/* With another chapter these are other lines, but the part stays, so a reader in the middle of it is still in it. */}
      <Lines key={chapter.from} period={chapter} story={story} />
    </section>
  );
}

export function toChapter() {
  document.getElementById(ID)?.scrollIntoView({ block: 'start' });
  document.getElementById(`${ID}-title`)?.focus({ preventScroll: true });
}
