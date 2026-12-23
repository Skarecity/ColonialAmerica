import type { SectionProps } from '../types.ts';
import { Told, useFew } from './Day.tsx';
import './Unknown.css';

export function Unknown({ file, story, placeOf, openPlace }: SectionProps) {
  const told = story?.unknown ?? [];
  const total = told.length + file.gaps.length;
  const [shown, button] = useFew(file.place.id, total, 3, `Show all ${total} gaps`);
  if (total === 0) return null;
  const group = file.place.partOf ? placeOf(file.place.partOf) : undefined;
  return (
    <section className="pg-unknown">
      <h3>What we don’t know</h3>
      <ul>
        {story && told.slice(0, shown).map((line, i) => <li key={`told-${i}`}><Told line={line} story={story} about="what we don’t know" /></li>)}
        {file.gaps.slice(0, Math.max(0, shown - told.length)).map((gap, i) => <li key={`gap-${i}`}>{gap}</li>)}
      </ul>
      {button}
      {group?.built && (
        <p className="pg-note">For gaps that concern others as well, see <button type="button" className="tbl-link" onClick={() => openPlace(group.id)}>{group.name}</button></p>
      )}
    </section>
  );
}
