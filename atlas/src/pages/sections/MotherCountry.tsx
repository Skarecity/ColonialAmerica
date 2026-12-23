// How the country in Europe that held a place ruled it: government, tax, trade law, defence.
import type { MotherCountry as Rule } from '../../model/data.ts';
import { Cited } from '../cite.tsx';
import { span } from '../SourceDrawer.tsx';
import type { SectionProps } from '../types.ts';
import './MotherCountry.css';

/**
 * Which country in Europe held each place that has such records. It repeats public/data/holdings.json, without mere claims, because a section
 * is not given that file; tests/unit/page-trade.test.tsx fails if the two ever differ. Groups of islands are not here: their islands often had two.
 */
export const HELD: Record<string, string> = {
  bahamas: 'england 1784-1804',
  barbados: 'england 1627-1804',
  berbice: 'netherlands 1627-1780, england 1781, france 1782-1783, netherlands 1784-1795, england 1796-1801, netherlands 1802, england 1803-1804',
  bermuda: 'england 1612-1804',
  cayenne: 'france 1634-1643, france 1652, netherlands 1657-1663, france 1664-1804',
  cuba: 'spain 1511-1761, england+spain 1762, spain 1763-1804',
  curacao: 'spain 1525-1633, netherlands 1634-1799, england 1800-1802, netherlands 1803-1804',
  demerara: 'netherlands 1746-1780, england 1781, france 1782-1783, netherlands 1784-1795, england 1796-1801, netherlands 1802, england 1803-1804',
  dominica: 'england 1761-1777, france 1778-1783, england 1784-1804',
  essequibo: 'netherlands 1626-1780, england 1781, france 1782-1783, netherlands 1784-1795, england 1796-1801, netherlands 1802, england 1803-1804',
  grenada: 'france 1650-1761, england 1762-1778, france 1779-1783, england 1784-1804',
  guadeloupe: 'france 1635-1758, england 1759-1762, france 1763-1793, england+france 1794, france 1795-1800, france 1802-1804',
  jamaica: 'spain 1509-1654, england+spain 1655-1659, england 1660-1804',
  martinique: 'france 1635-1761, england 1762, france 1763-1793, england 1794-1801, france 1802-1804',
  puerto_rico: 'spain 1508-1804',
  saint_domingue: 'spain 1503-1605, france 1665-1792, england+france+spain 1793-1794, england+france 1795-1797, france 1798-1800, france 1802-1803',
  santo_domingo: 'spain 1493-1800, france 1802-1804',
  st_croix: 'england+netherlands 1625-1645, england 1646-1649, france 1650, france 1665-1694, denmark 1734-1800, england 1801, denmark 1802-1804',
  st_eustatius: 'netherlands 1636-1664, england 1665, france 1666-1667, netherlands 1668-1671, england 1672-1681, netherlands 1682-1688, france 1689, england 1690-1695, netherlands 1696-1780, france 1781-1783, netherlands 1784-1794, france 1795-1800, england 1801, netherlands 1802-1804',
  st_kitts: 'england 1624, england+france 1625-1665, france 1666-1670, england+france 1671-1688, france 1689, england 1690-1698, england+france 1699-1701, england 1702-1781, france 1782-1783, england 1784-1804',
  st_lucia: 'england 1639, france 1650-1663, england 1664-1665, france 1718-1719, france 1744-1747, france 1756-1761, england 1762, france 1763-1777, england 1778-1783, france 1784-1793, england+france 1794, france 1795, england 1796-1801, france 1802, england 1803-1804',
  st_thomas: 'denmark 1666-1667, denmark 1672-1800, england 1801, denmark 1802-1804',
  st_vincent: 'england 1762-1778, france 1779-1783, england 1784-1794, england+france 1795, england 1796-1804',
  suriname: 'england 1630-1639, france 1640-1642, england 1643-1645, england 1650-1667, netherlands 1668-1798, england 1799-1801, netherlands 1802-1803, england 1804',
  tobago: 'netherlands 1632, netherlands 1654-1665, france 1666, netherlands 1671-1672, netherlands 1676-1677, england 1764-1780, france 1781-1792, england 1793-1801, france 1802, england 1803-1804',
  trinidad: 'spain 1591-1796, england 1797-1804',
};

/** The country or countries that held a place in a year, by their place ids. A town goes with its island. */
export function holders(place: { id: string; partOf?: string }, year: number): string[] {
  for (const span of (HELD[place.id] ?? HELD[place.partOf ?? ''] ?? '').split(', ')) {
    const [who = '', years = ''] = span.split(' ');
    const [from = 0, to = from] = years.split('-').map(Number);
    if (from <= year && year <= to) return who.split('+');
  }
  return [];
}

/** The country's own name in that year. The atlas's place names do not change with time. */
export function countryName(id: string, year: number, nameOf: (id: string) => string): string {
  if (id === 'england' && year >= 1801) return 'The United Kingdom';
  return id === 'england' && year >= 1707 ? 'Great Britain' : nameOf(id);
}

export function MotherCountry({ file, year, nameOf }: SectionProps) {
  const { place, motherCountry } = file;
  // A nation of its own had no mother country. What others did to it is told under relations.
  if (place.kind === 'nation' || motherCountry.length === 0) return null;
  const order = [...motherCountry].sort((a, b) => a.yearFrom - b.yearFrom || a.yearTo - b.yearTo);
  const now = order.filter((row) => row.yearFrom <= year && year <= row.yearTo);
  const then = order.filter((row) => !now.includes(row));
  const names = holders(place, year).map((id) => countryName(id, year, nameOf));
  return (
    <section className="pg-mother">
      <h3>{names.length > 0 ? names.join(' and ').replace(' and The ', ' and the ') : 'The mother country'}</h3>
      <p className="pg-mother-note">How {place.name} was ruled from Europe: government, tax, trade law and defence.</p>
      {now.length > 0 ? <Rows rows={now} /> : <p>No record found here for {year}.</p>}
      {then.length > 0 && <details open={now.length === 0}><summary>At other times ({then.length})</summary><Rows rows={then} faint /></details>}
    </section>
  );
}

/** `faint`: records of other years than the chosen one. */
function Rows({ rows, faint }: { rows: Rule[]; faint?: boolean }) {
  return <ul>{rows.map(({ id, yearFrom, yearTo, warn, cite }) => <li key={id} data-away={faint || undefined}>
    <strong>{span([yearFrom, yearTo])}</strong>
    <p><Cited items={[id]} about={`rule from Europe, ${span([yearFrom, yearTo])}`}>{cite.text}</Cited></p>
    {warn && <small>{warn}</small>}
  </li>)}</ul>;
}
