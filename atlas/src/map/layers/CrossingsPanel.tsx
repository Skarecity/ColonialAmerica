// What a reader sees on choosing a line of people taken from Africa, or all of them. Words first, then the strokes, then the same in a table.
import type { AtlasData } from '../../data/load.ts';
import { Cited, type OpenSource, SourceContext } from '../../pages/cite.tsx';
import type { Destination } from '../../model/data.ts';
import { chosenAt, type Chosen, countedUnder, deadAt, deathsInWords, fit, hasOwnNumber, inSentence, inside, inTable, type Landing, landingsAt, mostFrom, nameOf, number, onward, type Onward, partlyInside, people, peoplePerStroke, periodAt, perYearInWords, TOO_UNSURE, yearsInWords } from './crossings.ts';
import './CrossingsPanel.css';

export interface CrossingsPanelProps {
  data: AtlasData;
  year: number;
  /** A destination of the table (`CrossingMark.to`), a place, or null for everyone brought from Africa. */
  destination: string | null;
  /** The reader chose a line of Native people taken captive: nothing here is then about people from Africa. */
  native?: boolean;
  /** Gets the id of a flow. Its passage is in the file of the place that the flow starts from: `loadPlace(flow.from)`, by flows.json. */
  openSource: OpenSource;
}

export function CrossingsPanel({ data, year, destination, native = false, openSource }: CrossingsPanelProps) {
  if (native) return <SourceContext value={openSource}><section className="crossings" aria-label="Native people taken captive"><SoldOn data={data} year={year} destination={destination} only="native" /></section></SourceContext>;
  const { crossings } = data.flows;
  const landings = landingsAt(data, year, destination);
  const within = destination === null ? [] : inside(data, year, destination);
  const partly = destination === null ? [] : partlyInside(data, year, destination);
  const name = destination === null ? 'People brought from Africa' : nameOf(data, year, destination);
  const listed = within.length + partly.length > 0;
  return (
    <SourceContext value={openSource}>
      <section className="crossings" aria-label="People brought from Africa">
        <header>
          <p className="crossings-over">{destination === null ? 'Taken captive and carried across the ocean' : 'People brought from Africa'}</p>
          <h2>{name}</h2>
        </header>
        {landings.length === 0 && !listed && <p><strong>No record found{destination !== null && ' in the SlaveVoyages table'}.</strong> {destination === null ? whyNone(data, year, destination) : whyNone(data, year, destination).replace(/^The SlaveVoyages table/, 'It')}</p>}
        {landings.map((landing) => <LandingPart key={landing.id} landing={landing} titled={destination !== null && landing.name !== name} />)}
        {destination !== null && listed && <Narrower name={name} years={periodAt(data, year)!.years} within={within} partly={partly} alone={landings.length === 0} />}
        {destination === null && <Destinations data={data} year={year} />}
        {(landings.length > 0 || listed) && (
          <div className="crossings-part">
            <h3>How these numbers were made</h3>
            <p>{crossings.warn} Where few people were landed, the number of dead is less sure.</p>
            <p>The table gives the part of Africa that people were taken from. It gives no names, nations or languages.</p>
            <p className="crossings-note">{crossings.source.url ? <a href={crossings.source.url} target="_blank" rel="noreferrer">{crossings.source.citation}</a> : crossings.source.citation}</p>
          </div>
        )}
        <SoldOn data={data} year={year} destination={destination} />
      </section>
    </SourceContext>
  );
}

function whyNone(data: AtlasData, year: number, destination: string | null): string {
  const { periods } = data.flows.crossings;
  const period = periodAt(data, year);
  const wider = period && destination !== null && countedUnder(period, destination);
  if (wider) return `The SlaveVoyages table has no number for ${inSentence(nameOf(data, year, destination))} alone in these years. It has one number for ${inSentence(wider.name)} (${number(wider.landed)}), and does not say how many of those people were landed here.`;
  if (destination !== null && !inTable(data, destination)) return 'The SlaveVoyages table has no line for this place by itself. People landed here may be counted under another name.';
  if (period) return `The SlaveVoyages table shows nobody brought here from Africa ${yearsInWords(period.years)}.`;
  return year < periods[0]!.years[0] ? `The SlaveVoyages table begins in ${periods[0]!.years[0]}.` : `The part of the SlaveVoyages table used here ends in ${periods.at(-1)!.years[1]}.`;
}

/** A group of colonies that the table counts by its parts. */
function Narrower({ name, years, within, partly, alone }: { name: string; years: Landing['years']; within: Destination[]; partly: Destination[]; alone: boolean }) {
  const list = (destinations: Destination[]) => destinations.map((d) => `${d.name} (${number(d.landed)})`).join('; ');
  // A line for one place is here in part only because the place joined the group partway through the period.
  const joined = partly.filter((d) => d.places.length === 1);
  const together = partly.filter((d) => d.places.length > 1);
  return (
    <p>
      {alone && `The SlaveVoyages table gives no one number for ${inSentence(name)}. `}
      {within.length > 0 && (alone ? `It lists the people landed ${yearsInWords(years)} by place: ${list(within)}. ` : `Others were landed at places that the table lists apart: ${list(within)}. `)}
      {joined.length > 0 && `The table also lists ${list(joined)}. These places became part of ${inSentence(name)} only partway through these years, and the table does not say how many people were landed there before and after. `}
      {together.length > 0 && `The table ${alone && within.length === 0 ? '' : 'also '}has one number for ${list(together)}, and does not say how many of those people were landed here.`}
    </p>
  );
}

function LandingPart({ landing, titled }: { landing: Landing; titled: boolean }) {
  const { name, places, years, landed, died, perYear, regions } = landing;
  if (landed === 0) return <p>{titled ? `${name}: ` : ''}The table shows people put aboard {yearsInWords(years)}, and nobody landed. It does not say what became of them.</p>;
  const deaths = deathsInWords(landed, died);
  const from = mostFrom(landing);
  return (
    <div className="crossings-part">
      {titled && <h3>{name}</h3>}
      <p className="crossings-first">
        <strong>{people(landed)}</strong> taken from Africa were landed alive {places.length === 0 ? '' : 'here '}{yearsInWords(years)}, {perYearInWords(perYear)}. {died === undefined ? TOO_UNSURE : `${number(died)} more died on the way.`}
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
        {regions.map(({ id, name, landed }) => <div key={id}><dt>{name}</dt><dd>{number(landed)}</dd><dd aria-hidden="true"><Strokes landed={landed} each={each} /></dd></div>)}
      </dl>
      {regions.length > 1 && <p className="crossings-note">The table gives the people landed from each part. It does not say how many died from each.</p>}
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
  const unsure = rows.some((d) => deadAt(period, d) === undefined);
  // Put aboard for a destination where the table shows nobody landed.
  const elsewhere = period.died - rows.reduce((sum, d) => sum + (d.died ?? 0), 0);
  return (
    <div className="crossings-part">
      <h3>Where they were landed</h3>
      <table>
        <thead><tr><th scope="col">Place</th><th scope="col">Landed alive</th><th scope="col">Died on the way</th></tr></thead>
        <tbody>
          {rows.map((d) => {
            const died = deadAt(period, d);
            return <tr key={d.id}><th scope="row">{d.name}</th><td>{number(d.landed)}</td><td>{died === undefined ? 'not sure' : number(died)}</td></tr>;
          })}
        </tbody>
        <tfoot><tr><th scope="row">Everyone</th><td>{number(period.landed)}</td><td>{number(period.died)}</td></tr></tfoot>
      </table>
      {unsure && <p className="crossings-note">‘Not sure’ stands where the table is too unsure to say how many died on the way to that place. The last line counts those people too.</p>}
      {elsewhere > 0 && <p className="crossings-note">The last line also holds {people(elsewhere)} put aboard where the table shows nobody landed, so the lines above it add up to less.</p>}
    </div>
  );
}

const AGAIN = 'These people were sold again after they were landed, and taken to another colony. Never add them to the numbers of people landed, which may already hold them.';

/** Records of people sold on, and of Native people taken captive: all of the year's, or those of the chosen place, sold from it and brought to it. */
function SoldOn({ data, year, destination, only }: { data: AtlasData; year: number; destination: string | null; only?: 'native' }) {
  const all = onward(data, year);
  const captives = all.filter((record) => record.who === 'captives');
  const native = all.filter((record) => record.who === 'native_captives');
  const nativeLead = 'These people were taken captive in the Americas, not in Africa.';
  if (destination === null) {
    return (
      <>
        <Records title="Sold on to another colony" lead={AGAIN} records={captives} />
        {native.length > 0 && <Records title="Native people taken captive" lead={nativeLead} records={native} />}
      </>
    );
  }
  const chosen = chosenAt(data, year, destination);
  const at = (records: Onward[], end: 'from' | 'to') => records.filter((record) => fit(data, year, record[end], chosen) !== null);
  const note = (record: Onward) => ofTheGroup(data, year, record, chosen, nameOf(data, year, destination));
  const [from, to] = [at(captives, 'from'), at(captives, 'to')];
  const nativeHere = native.filter((record) => at([record], 'from').length + at([record], 'to').length > 0);
  if (only) return <Records title="From where, to where" lead={nativeLead} records={nativeHere} note={note} />;
  return (
    <>
      {from.length + to.length === 0 ? <Records title="Sold on from here, or brought from another colony" lead="" records={[]} /> : (
        <>
          <Records title="Sold on from here" lead={AGAIN} records={from} note={note} />
          <Records title="Brought here from another colony" lead="These people had already been landed in another colony and were sold again." records={to} note={note} />
        </>
      )}
      {nativeHere.length > 0 && <Records title="Native people taken captive" lead={nativeLead} records={nativeHere} note={note} />}
    </>
  );
}

/** Says that a number is for a whole group of colonies, where the reader chose one place in it. */
function ofTheGroup(data: AtlasData, year: number, record: Onward, chosen: Chosen, name: string): string | null {
  const [from, to] = [fit(data, year, record.from, chosen), fit(data, year, record.to, chosen)];
  if (from === 'here' || to === 'here') return null;
  const all = `This number is for all of ${inSentence(nameOf(data, year, from ? record.from : record.to))}.`;
  if (!chosen.rest && hasOwnNumber(record.text, name)) return all;
  const how = from ? (record.who === 'captives' ? 'sold from' : 'taken from') : 'brought to';
  return `${all} It does not say how many were ${how} ${chosen.rest ? 'the places this line covers' : inSentence(name)}.`;
}

function Records({ title, lead, records, note }: { title: string; lead: string; records: Onward[]; note?: (record: Onward) => string | null }) {
  return (
    <div className="crossings-part">
      <h3>{title}</h3>
      {records.length === 0 ? <p>No record found for these years.</p> : <p>{lead}</p>}
      <ul>
        {[...records].sort((a, b) => Number(a.when === 'near') - Number(b.when === 'near')).map((record) => (
          <li key={record.id} data-kind={record.kind} data-who={record.who} data-when={record.when}>
            <p><Cited items={[record.item]} about={record.label}>{record.label}</Cited></p>
            {record.when === 'near' && <p className="crossings-note">This is the nearest record we have, from other years than the one you chose.</p>}
            {note?.(record) && <p className="crossings-note">{note(record)}</p>}
            <p className="crossings-note">{record.text}</p>
            {record.warn && <p className="crossings-note">{record.warn}</p>}
            {record.snippet && <p className="crossings-note">We have seen this only in a search result, not in the source itself.</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
