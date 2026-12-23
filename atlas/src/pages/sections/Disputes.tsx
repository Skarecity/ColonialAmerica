import type { SectionProps } from '../types.ts';
import { useFew } from './Day.tsx';
import './Disputes.css';

export function Disputes({ file }: SectionProps) {
  const total = file.disputes.length;
  const [shown, button] = useFew(file.place.id, total, 3, `Show all ${total} disputes`);
  if (total === 0) return null;
  return (
    <section className="pg-disputes">
      <h3>Where historians disagree</h3>
      <p className="pg-note">The atlas’s own notes, made while its sources were read.</p>
      <ul>{file.disputes.slice(0, shown).map((dispute, i) => <li key={i}><Dispute text={dispute} /></li>)}</ul>
      {button}
    </section>
  );
}

/** Most notes open with their subject and a colon, or with a question. That much stands out. */
function Dispute({ text }: { text: string }) {
  const subject = /^[^.:?]{3,90}[:?](?=\s)/.exec(text)?.[0] ?? '';
  return <>{subject && <strong>{subject}</strong>}{text.slice(subject.length)}</>;
}
