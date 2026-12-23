// What a reader sees on choosing a line of people taken from Africa, or all of them. Words first, then the strokes, then the same in a table.
import type { AtlasData } from '../../data/load.ts';
import { Cited, type OpenSource, SourceContext } from '../../pages/cite.tsx';
import { deathsInWords, type Landing, landingsAt, mostFrom, nameOf, number, onward, type Onward, people, peoplePerStroke, periodAt, perYearInWords, touches, yearsInWords } from './crossings.ts';
import './CrossingsPanel.css';

export interface CrossingsPanelProps {
  data: AtlasData;
  year: number;
  /** A destination of the table (`CrossingMark.to`), a place, or null for everyone brought from Africa. */
  destination: string | null;
  openSource: OpenSource;
}

export function CrossingsPanel({ data, year, destination, openSource }: CrossingsPanelProps) {
  const { crossings } = data.flows;
  const landings = landingsAt(data, year, destination);
  const places = destination === null ? [] : [destination, ...landings.flatMap((landing) => landing.places)];
  const records = onward(data, year).filter((record) => destination === null || touches(data, record, places));
  const native = records.filter((record) => record.who === 'native_captives');
  return (
    <SourceContext value={openSource}>
      <section className="crossings" aria-label="People brought from Africa">
        <header>
          <p className="crossings-over">{destination === null ? 'Taken captive and carried across the ocean' : 'People brought from Africa'}</p>
          <h2>{destination === null ? 'People brought from Africa' : landings.length === 1 ? landings[0]!.name : nameOf(data, destination)}</h2>
        </header>
        {landings.length === 0 && <p><strong>No record found.</strong> {whyNone(data, year, destination)}</p>}
        {landings.map((landing) => <LandingPart key={landing.id} data={data} landing={landing} titled={landings.length > 1} item={crossings.source.id} />)}
        {destination === null && <Destinations data={data} year={year} />}
        {landings.length > 0 && (
          <div className="crossings-part">
            <h3>How these numbers were made</h3>
            <p>{crossings.warn}</p>
            <p>The table gives the part of Africa that people were taken from. It gives no names, nations or languages.</p>
            <p className="crossings-note">{crossings.source.url ? <a href={crossings.source.url} target="_blank" rel="noreferrer">{crossings.source.citation}</a> : crossings.source.citation}</p>
          </div>
        )}
        <Records title="Sold on to another colony" records={records.filter((record) => record.who === 'captives')}
          lead="These people were sold again after they were landed, and taken to another colony. Never add them to the numbers of people landed, which may already hold them." />
        {native.length > 0 && <Records title="Native people taken captive" records={native} lead="These people were taken captive in the Americas, not in Africa." />}
      </section>
    </SourceContext>
  );
}

function whyNone(data: AtlasData, year: number, destination: string | null): string {
  const { periods } = data.flows.crossings;
  const listed = destination === null || periods.some((period) => period.destinations.some((d) => d.id === destination || d.places.includes(destination)));
  if (!listed) return 'The SlaveVoyages table has no line for this place by itself. People landed here may be counted under a wider name.';
  const period = periodAt(data, year);
  if (period) return `The SlaveVoyages table shows nobody brought here from Africa ${yearsInWords(period.years)}.`;
  return year < periods[0]!.years[0] ? `The SlaveVoyages table begins in ${periods[0]!.years[0]}.` : `The part of the SlaveVoyages table used here ends in ${periods.at(-1)!.years[1]}.`;
}

function LandingPart({ data, landing, titled, item }: { data: AtlasData; landing: Landing; titled: boolean; item: string }) {
  const { name, places, years, landed, died, perYear, regions } = landing;
  if (landed === 0) return <p>{titled ? `${name}: ` : ''}The table shows people put aboard {yearsInWords(years)}, and nobody landed. It does not say what became of them.</p>;
  const deaths = deathsInWords(landed, died);
  const from = mostFrom(landing);
  return (
    <div className="crossings-part">
      {titled && <h3>{name}</h3>}
      <p className="crossings-first">
        <Cited items={[item]} about={`people landed, ${name}, ${years.join(' to ')}`}>
          <strong>{people(landed)}</strong> taken from Africa were landed alive {places.length === 0 ? '' : 'here '}{yearsInWords(years)}, {perYearInWords(perYear)}.
          {died === undefined ? ' The table gives no number for those who died on the way.' : ` ${number(died)} more died on the way.`}
        </Cited>
      </p>
      {deaths && <p>{deaths}</p>}
      {places.length > 1 && <p>The table gives one number for these places together. It does not say how many were landed in {places.length === 2 ? 'either' : 'any one of them'} alone.</p>}
      {from && <p>{from}</p>}
      <Regions regions={regions} years={years} />
    </div>
  );
}

function Regions({ regions, years }: { regions: Landing['regions']; years: Landing['years'] }) {
  const each = peoplePerStroke(Math.max(...regions.map((region) => region.landed)));
  return (
    <figure className="crossings-regions">
      <figcaption>
        People landed, by the part of Africa they were taken from, {years.join(' to ')}
        <small>One broken stroke stands for {people(each)}, and a short one for fewer. The strokes are broken because SlaveVoyages worked the numbers out; nobody counted them.</small>
      </figcaption>
      <dl>
        {regions.map(({ id, name, landed }) => <div key={id}><dt>{name}</dt><dd>{number(landed)}</dd><Strokes landed={landed} each={each} /></div>)}
      </dl>
      <p className="crossings-note">The table gives the people landed from each part. It does not say how many died from each.</p>
      <details>
        <summary>The same as a table</summary>
        <table>
          <thead><tr><th scope="col">Part of Africa</th><th scope="col">Landed alive</th></tr></thead>
          <tbody>{regions.map(({ id, name, landed }) => <tr key={id}><th scope="row">{name}</th><td>{number(landed)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

const [PITCH, TALL, ROOM] = [5, 12, 60];
/** Upright strokes, each for the same number of people. The last is cut to its share. */
function Strokes({ landed, each }: { landed: number; each: number }) {
  const whole = Math.floor(landed / each);
  const rest = landed / each - whole;
  const strokes = Array.from({ length: whole }, (_, i) => `M${i * PITCH + 1.5} 0v${TALL}`);
  if (rest > 0) strokes.push(`M${whole * PITCH + 1.5} ${TALL}v${-Math.max(2, rest * TALL).toFixed(1)}`);
  return <svg className="crossings-strokes" viewBox={`0 0 ${ROOM * PITCH} ${TALL}`} aria-hidden="true"><path d={strokes.join('')} /></svg>;
}

/** Where everyone was landed. A table only: the map is the picture of it. */
function Destinations({ data, year }: { data: AtlasData; year: number }) {
  const period = periodAt(data, year);
  if (!period) return null;
  const rows = period.destinations.filter((d) => d.landed > 0).sort((a, b) => b.landed - a.landed);
  const elsewhere = period.died - rows.reduce((sum, d) => sum + (d.died ?? 0), 0);
  return (
    <div className="crossings-part">
      <h3>Where they were landed</h3>
      <table>
        <thead><tr><th scope="col">Place</th><th scope="col">Landed alive</th><th scope="col">Died on the way</th></tr></thead>
        <tbody>{rows.map((d) => <tr key={d.id}><th scope="row">{d.name}</th><td>{number(d.landed)}</td><td>{d.died === undefined ? 'not known' : number(d.died)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Everyone</th><td>{number(period.landed)}</td><td>{number(period.died)}</td></tr></tfoot>
      </table>
      {elsewhere > 0 && <p className="crossings-note">The last line also holds {people(elsewhere)} put aboard where the table shows nobody landed, so the lines above it add up to less.</p>}
    </div>
  );
}

function Records({ title, lead, records }: { title: string; lead: string; records: Onward[] }) {
  return (
    <div className="crossings-part">
      <h3>{title}</h3>
      {records.length === 0 ? <p>No record found for these years.</p> : <p>{lead}</p>}
      <ul>
        {[...records].sort((a, b) => Number(a.when === 'near') - Number(b.when === 'near')).map((record) => (
          <li key={record.id} data-kind={record.kind} data-who={record.who} data-when={record.when}>
            <p><Cited items={[record.item]} about={record.label}>{record.label}</Cited></p>
            {record.when === 'near' && <p className="crossings-note">This is the nearest record we have, from other years than the one you chose.</p>}
            <p className="crossings-note">{record.text}</p>
            {record.warn && <p className="crossings-note">{record.warn}</p>}
            {record.snippet && <p className="crossings-note">We have seen this only in a search result, not in the source itself.</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
