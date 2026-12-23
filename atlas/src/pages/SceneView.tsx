// A scene of one place: its picture at once, and the model behind it when the reader asks. The drawing code and the model load only then.
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { canDraw, canRetry, type Failure, failureOf, fetchModel, sayFailure, SceneError } from './scene/fetch.ts';
import { Card, Lede, List, Sources } from './scene/Notes.tsx';
import { groupsOf, type Sheet, sheetOf } from './scene/sheet.ts';
import type { Stage, Tag } from './scene/stage.ts';
import './SceneView.css';

const stillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const address = (scene: string, type: 'webp' | 'glb') => `./scenes/${scene}.${type}`;

export function SceneView({ scene, year }: { scene: string; /** The year on the map. */ year?: number }) {
  const sheet = sheetOf(scene);
  return sheet && <SceneBoard key={scene} sheet={sheet} year={year} />;
}

type Phase = { at: 'picture' } | { at: 'loading'; share: number | null } | { at: 'open' } | { at: 'failed'; why: Failure };

export function SceneBoard({ sheet, year, start = { at: 'picture' } }: { sheet: Sheet; year?: number; /** For the tests, which draw a state without a browser. */ start?: Phase }) {
  const groups = groupsOf(sheet.rows);
  const rows = groups.flatMap((group) => group.rows);
  const [phase, setPhase] = useState<Phase>(start);
  const [picture, setPicture] = useState(true);
  const [chosen, setChosen] = useState<string | null>(null);
  const [rested, setRested] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLParagraphElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const failure = useRef<HTMLParagraphElement>(null);
  /** The focus was on the model or its buttons when they went away. */
  const homeless = useRef(false);
  const help = useId();
  const running = phase.at === 'loading' || phase.at === 'open';
  const shown = rows.find(({ object }) => object === (chosen ?? rested)) ?? null;
  const group = shown && groups.find((one) => one.rows.includes(shown))!;

  useEffect(() => {
    if (!running) return;
    const stop = new AbortController();
    const { signal } = stop;
    let mine: Stage | null = null;
    const fail = (error: unknown) => {
      if (signal.aborted) return;
      homeless.current = side.current?.contains(document.activeElement) ?? false;
      setPhase({ at: 'failed', why: failureOf(error) });
    };
    const label = (at: Tag | null) => {
      const element = tag.current;
      if (!element) return;
      element.hidden = at === null;
      if (!at) return;
      element.textContent = rows.find(({ object }) => object === at.object)?.label ?? '';
      const wide = host.current!.clientWidth;
      const half = Math.min(wide, element.offsetWidth) / 2;
      element.style.translate = `${Math.max(half, Math.min(wide - half, at.x)) - half}px ${Math.max(4, at.y - element.offsetHeight - 14)}px`;
    };
    async function open() {
      if (!canDraw()) throw new SceneError('webgl');
      const [{ raise }, bytes] = await Promise.all([
        import('./scene/stage.ts').catch(() => { throw new SceneError('network'); }),
        fetchModel(address(sheet.id, 'glb'), signal, (share) => setPhase({ at: 'loading', share })),
      ]);
      if (signal.aborted || !host.current) return;
      const raised = await raise(host.current, bytes, {
        objects: new Set(rows.map(({ object }) => object)), still: stillness, tag: label,
        rest: setRested, tap: setChosen, lost: () => fail(new SceneError('lost')),
      });
      if (signal.aborted) return raised.dispose();
      mine = raised;
      setStage(raised);
      setPhase({ at: 'open' });
    }
    host.current?.focus({ preventScroll: true });
    open().catch(fail);
    return () => { stop.abort(); mine?.dispose(); setStage(null); };
  }, [running, sheet]);

  useEffect(() => {
    if (phase.at === 'failed' && homeless.current) (button.current ?? failure.current)?.focus({ preventScroll: true });
    homeless.current = false;
  }, [phase.at]);
  useEffect(() => { stage?.choose(chosen, false); }, [stage, chosen]);

  const choose = (object: string) => { setChosen(object); stage?.choose(object, true); };
  /** The list may be long: what was chosen from it must not be shown out of sight. */
  const fromList = (object: string) => {
    choose(object);
    (stage ? host : card).current?.scrollIntoView({ block: 'nearest', behavior: stillness() ? 'auto' : 'smooth' });
  };
  const next = (by: number) => {
    const at = rows.indexOf(shown!);
    choose(rows[at < 0 ? (by > 0 ? 0 : rows.length - 1) : (at + by + rows.length) % rows.length]!.object);
  };
  const letGo = () => { setChosen(null); setRested(null); };
  const close = () => { setPhase({ at: 'picture' }); letGo(); requestAnimationFrame(() => button.current?.focus()); };
  // Escape first lets go of what was chosen. Only the next press is for the page behind.
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !chosen) return;
    event.stopPropagation();
    letGo();
    // The card empties, and a source mark in it goes with the focus: that must stay in the scene for the next press.
    if ((event.target as Element).closest('.scene-card')) (host.current ?? card.current?.querySelector('button'))?.focus({ preventScroll: true });
  };

  return (
    <Sources sheet={sheet} year={year}><section className="scene" aria-label={sheet.title} data-at={phase.at} onKeyDown={keys}>
      <div className="scene-in">
        <div ref={side} className="scene-side">
          {(picture || running) && (
            <div className="scene-view">
              {picture && <img src={address(sheet.id, 'webp')} width={1600} height={900} alt={`${sheet.title}: a model seen from above.`} onError={() => setPicture(false)} />}
              {running && <>
                <div ref={host} className="scene-stage" role="group" tabIndex={0} aria-label={`${sheet.title}, a model to look round`} aria-describedby={help} />
                <p ref={tag} className="scene-tag" aria-hidden="true" hidden />
              </>}
              {phase.at === 'loading' && <p className="scene-wait" role="status">Loading the model{phase.share !== null && <span aria-hidden="true"> {Math.round(phase.share * 100)}%</span>}</p>}
            </div>
          )}
          {!running && (phase.at !== 'failed' || canRetry(phase.why)) && (
            <button ref={button} type="button" className="scene-open" onClick={() => setPhase({ at: 'loading', share: null })}>
              {phase.at === 'failed' ? 'Try again' : 'Look round the sugar works'}
            </button>
          )}
          {running && <>
            <div className="scene-tools">
              <button type="button" onClick={() => stage?.turn(-0.4, 0)} aria-label="Turn to the left"><span aria-hidden="true">↶</span></button>
              <button type="button" onClick={() => stage?.turn(0.4, 0)} aria-label="Turn to the right"><span aria-hidden="true">↷</span></button>
              <button type="button" onClick={() => stage?.nearer(0.7)} aria-label="Closer"><span aria-hidden="true">+</span></button>
              <button type="button" onClick={() => stage?.nearer(1.4)} aria-label="Further away"><span aria-hidden="true">−</span></button>
              <button type="button" onClick={() => { letGo(); stage?.whole(); }}>Whole</button>
              <button type="button" className="scene-close" onClick={close}>Close</button>
            </div>
            <p id={help} className="scene-small">
              <span className="scene-mouse">Drag to turn and tilt. Press the model, then use the wheel to come closer. </span>
              <span className="scene-touch">Drag sideways to turn. Use two fingers to tilt and come closer. </span>
              <span className="scene-keys">Keys: arrows turn and tilt, + comes closer, − goes back, 0 shows the whole.</span>
            </p>
          </>}
        </div>
        <div className="scene-words">
          {phase.at === 'failed' && <p ref={failure} className="scene-failed" role="status" tabIndex={-1}>{sayFailure(phase.why, picture)}</p>}
          {(phase.at === 'picture' || phase.at === 'failed') && <Lede sheet={sheet} />}
          {phase.at !== 'picture' && rows.length > 0 && <>
            <div ref={card} className="scene-steps">
              <button type="button" onClick={() => next(-1)} aria-label="Previous"><span aria-hidden="true">‹</span></button>
              <p>{shown && group ? `${group.title}, ${group.rows.indexOf(shown) + 1} of ${group.rows.length}` : 'Who and what is here'}</p>
              <button type="button" onClick={() => next(1)} aria-label="Next"><span aria-hidden="true">›</span></button>
            </div>
            <div className="scene-card" aria-live="polite">
              {shown ? <Card row={shown} missing={stage !== null && !stage.objects.has(shown.object)} />
                : <p>{phase.at === 'failed' ? 'Step through them, or choose one from the list.' : 'Point at the model, or press it, to read who or what is there and how we know.'}</p>}
            </div>
            <List sheet={sheet} chosen={shown?.object ?? null} choose={fromList} open={phase.at === 'failed'} />
          </>}
          <p className="scene-small">{sheet.scale_note}</p>
        </div>
      </div>
    </section></Sources>
  );
}
