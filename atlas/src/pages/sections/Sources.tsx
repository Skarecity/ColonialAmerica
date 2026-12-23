// Every source of the page, the writings of the time first.
import type { Source } from '../../model/data.ts';
import { Citation } from '../SourceDrawer.tsx';
import type { SectionProps } from '../types.ts';
import './Sources.css';

const GROUPS: { title: string; of: (type: Source['type']) => boolean }[] = [
  { title: 'Written or printed at the time', of: (type) => type === 'primary' },
  { title: 'Historians', of: (type) => type === 'secondary' },
  { title: 'Data sets', of: (type) => type === 'dataset' },
  { title: 'Others', of: (type) => type === undefined },
];

export function Sources({ file, story }: SectionProps) {
  // One book may stand here under the ids of two dossiers: the same words are printed once.
  const all = [...new Map([...file.sources, ...(story?.sources ?? [])].map((source) => [source.citation, source])).values()]
    .sort((a, b) => a.citation.localeCompare(b.citation, 'en'));
  if (all.length === 0) return null;
  return (
    <details className="pg-sources">
      <summary><h3>Sources ({all.length})</h3></summary>
      {GROUPS.map(({ title, of }) => {
        const some = all.filter(({ type }) => of(type));
        return some.length > 0 && <section key={title}><h4>{title}</h4><ul>{some.map((source) => <li key={source.id}><Citation source={source} /></li>)}</ul></section>;
      })}
    </details>
  );
}
