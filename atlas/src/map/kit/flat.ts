import { type AreaGrid, paintGrid } from './areas.ts';
import { type Drawn, type Inks, type Painting, inksOf, isBehind, paintAll, paintChanges } from './paint.ts';
import { type Sheet, isLand, loadSheet, standardHeight } from './relief.ts';
import { HATCH, RING, type Strip, dashOf } from './ribbon.ts';
import { type FlatGround, type Ribbon, ringOf, type Stage, type StageOptions } from './stage.ts';
import { turns } from './turns.ts';
import type { Box, Eye } from './view.ts';

interface Piece { painting: Painting; pen: CanvasRenderingContext2D }
/** Most pixels across that one painting has, for the whole sheet and for the part in view. */
const [WHOLE, PART] = [900, 1400];
const plain = ({ land, shade, held: { paint } }: FlatGround) => [0, 1, 2].map((i) => {
  const base = (150 + land * 60) * shade;
  return base + (paint[i]! * 255 * shade - base) * paint[3] * land * 0.5;
}) as [number, number, number];

/** The map without WebGL: the same relief seen from straight above, painted once for each view by the designer's `flat`. */
export function stageFlat(options: StageOptions): Stage {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;
  const ribbons = new Map<string, Ribbon>();
  let strips = new Map<string, Strip>();
  const sheets: Sheet[] = [];
  let grid: AreaGrid | null = null;
  let makeGrid: Parameters<Stage['setAreas']>[0] | null = null;
  let inks: Inks = inksOf(null, new Set());
  let lit = new Set<string>();
  let dense = 1;
  /** The whole sheet painted coarsely, and the part in view painted at full size once the map is still. */
  let [whole, part] = [null as Piece | null, null as Piece | null];
  /** The view that is about to be painted, and whether the painted one is out of date. */
  let [due, stale] = [null as Box | null, false];
  /** What has to be painted from nothing: the part in view, and then the whole sheet. */
  let [view, all] = [null as Box | null, false];
  let [timer, gone] = [0, false];
  const work = turns(), flat = options.flat ?? plain;

  /** Paint one piece from nothing, unless the reader has moved on meanwhile. */
  function* bake(box: Box, w: number, h: number, goes: () => boolean): Generator<void, Piece | null> {
    const pen = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true })!;
    pen.imageSmoothingQuality = 'high';
    const layer = (sheet: Sheet, picture: ImageBitmap) => {
      const [kx, ky] = [picture.width / (sheet.box[2] - sheet.box[0]), picture.height / (sheet.box[3] - sheet.box[1])];
      pen.clearRect(0, 0, w, h);
      pen.drawImage(picture, (box[0] - sheet.box[0]) * kx, (sheet.box[3] - box[3]) * ky, (box[2] - box[0]) * kx, (box[3] - box[1]) * ky, 0, 0, w, h);
      return pen.getImageData(0, 0, w, h).data;
    };
    const drawn: Drawn[] = [];
    for (const sheet of sheets) { drawn.push({ sheet, land: layer(sheet, sheet.land), shade: layer(sheet, sheet.shade) }); yield; }
    const rows = paintAll(box, w, h, drawn, grid, inks, flat);
    for (;;) {
      const { done, value } = rows.next();
      if (done) { pen.putImageData(new ImageData(value.data, w, h), 0, 0); return { painting: value, pen }; }
      yield;
      if (!goes()) return null;
    }
  }
  function sheetSize(): [Box, number, number] { const { box } = sheets[0]!; return [box, WHOLE, Math.round(WHOLE * (box[3] - box[1]) / (box[2] - box[0]))]; }
  /** Everything that is still to be painted, what the reader sees first. */
  function* painting(): Generator<void> {
    for (;;) {
      const behind = [part, whole].filter((piece) => piece !== null && isBehind(piece.painting, inks)) as Piece[];
      if (behind.length) {
        for (const { painting, pen } of behind) {
          const box = yield* paintChanges(painting, () => inks, flat);
          if (box) pen.putImageData(new ImageData(painting.data, painting.width, painting.height), 0, 0, box[0], box[1], box[2] - box[0] + 1, box[3] - box[1] + 1);
        }
        options.redraw();
      } else if (view) {
        const seen: Box = view, shrink = Math.min(1, PART / Math.max(canvas.width, canvas.height));
        const fresh = yield* bake(seen, Math.round(canvas.width * shrink), Math.round(canvas.height * shrink), () => view === seen);
        if (fresh) { [part, view, due] = [fresh, null, null]; options.redraw(); }
      } else if (all) {
        all = false;
        whole = (yield* bake(...sheetSize(), () => !all)) ?? whole;
        options.redraw();
      } else return;
    }
  }
  function paint() { if (!gone && sheets[0] && !work.busy) work.start(painting()); }
  /** More has changed than the colours of areas: paint everything anew, the part in view first. */
  function repaint() {
    all = true;
    if (view) view = [...view]; else if (part && !due) due = view = part.painting.box;
    paint();
  }
  function placeAreas() {
    if (makeGrid && sheets[0]) grid = makeGrid(sheets[0]);
    ink();
  }
  function ink() { inks = inksOf(grid, lit); }
  const load = async (name: 'wide' | 'near') => { const sheet = await loadSheet(name, options.height ?? standardHeight); if (!gone) sheets.push(sheet); };
  const ready = load('wide').then(() => {
    if (gone) return;
    placeAreas();
    // There is nothing to see before this, so it is done in one go.
    const first = bake(...sheetSize(), () => true);
    for (let step = first.next(); ; step = first.next()) if (step.done) { [whole, all] = [step.value, false]; break; }
    options.redraw();
  });
  const full = ready.then(() => load('near')).then(() => { repaint(); options.redraw(); });

  function stroke({ color, opacity = 1, cap = 'round', form = 'solid', drift = 0, blend, lit: picked }: Ribbon, strip: Strip, eye: Eye, seconds: number) {
    const { mid, left, right, along, half, head } = strip;
    type Point = [number, number];
    const [w, h] = [eye.frame.w + 60, eye.frame.h + 60];
    const steps = mid.slice(1).map((_, i) => i).filter((i) => Math.max(mid[i]![0], mid[i + 1]![0]) > -60 && Math.min(mid[i]![0], mid[i + 1]![0]) < w && Math.max(mid[i]![1], mid[i + 1]![1]) > -60 && Math.min(mid[i]![1], mid[i + 1]![1]) < h);
    /** The point `far` pixels along the ribbon and `v` half widths off its middle line. */
    const on = (far: number, v: number, near: number): Point => {
      let i = near;
      while (i > 0 && along[i]! > far) i -= 1;
      while (i < along.length - 2 && along[i + 1]! < far) i += 1;
      const [t, edge] = [(far - along[i]!) / (along[i + 1]! - along[i]! || 1), v < 0 ? left : right];
      const at = (k: number, axis: 0 | 1) => mid[k]![axis] + (edge[k]![axis] - mid[k]![axis]) * Math.abs(v);
      return [at(i, 0) + (at(i + 1, 0) - at(i, 0)) * t, at(i, 1) + (at(i + 1, 1) - at(i, 1)) * t];
    };
    const trace = (points: Point[], pen: Path2D) => { points.forEach((p, i) => (i ? pen.lineTo(...p) : pen.moveTo(...p))); return pen; };
    const [body, arrow, whole] = [trace([...left, ...right.toReversed()], new Path2D()), new Path2D(), new Path2D()];
    if (cap === 'round') for (const i of [0, mid.length - 1]) { body.moveTo(mid[i]![0] + half[i]!, mid[i]![1]); body.arc(...mid[i]!, half[i]!, 0, 7); }
    if (head) trace([head.left, head.tip, head.right], arrow);
    if (head) trace([...left, head.left, head.tip, head.right, ...right.toReversed()], whole); else whole.addPath(body);
    whole.closePath();
    context.save();
    context.lineJoin = 'round';
    if (picked) for (const [k, ink] of ringOf(options).toReversed().entries()) {
      Object.assign(context, { strokeStyle: ink, fillStyle: ink, lineWidth: RING[1 - k]! * 2 });
      context.stroke(whole);
      context.fill(whole);
    }
    Object.assign(context, { globalAlpha: opacity, strokeStyle: color, fillStyle: color });
    if (blend === 'add' && !picked) context.globalCompositeOperation = 'lighter';
    if (form === 'solid') context.fill(whole);
    else if (form === 'dashed') {
      const dash = dashOf(half[0]!);
      const [every, pen, moved] = [dash * 7, new Path2D(), seconds * drift];
      for (const i of steps) for (let k = Math.ceil((along[i]! - moved) / every); k * every + moved < along[i + 1]!; k += 1) {
        const [a, b] = [k * every + moved, Math.min(along.at(-1)!, k * every + moved + dash * 4)];
        const cuts = [a, ...along.slice(i, i + 40).filter((far) => far > a && far < b), b];
        trace([...cuts.map((far) => on(far, -1, i)), ...cuts.toReversed().map((far) => on(far, 1, i))], pen);
        pen.closePath();
      }
      pen.addPath(arrow);
      context.fill(pen);
    } else {
      // Strokes across the ribbon, counted along it as in 3D, so that hatching shows whichever way the ribbon runs; then a thin rim.
      const moved = seconds * drift;
      const counts = (from: number, to: number) => { const list = []; for (let k = Math.ceil((from - moved) / HATCH - 0.5); (k + 0.5) * HATCH + moved < to; k += 1) list.push((k + 0.5) * HATCH + moved); return list; };
      const [strokes, more, ends, last] = [new Path2D(), new Path2D(), along.at(-1)!, mid.length - 2];
      for (const i of steps) for (const far of counts(along[i]! - (i ? 0 : half[0]!), along[i + 1]! + (i < last ? 0 : half[i]!))) trace([on(far + half[i]!, -1, i), on(far - half[i]!, 1, i)], strokes);
      if (head) {
        const { tip, base, right: corner, long, half: broad } = head;
        const at = (far: number, v: number) => [0, 1].map((axis) => { const a = axis as 0 | 1; return base[a] + (tip[a] - base[a]) * (far - ends) / long + (corner[a] - base[a]) * v; }) as Point;
        for (const far of counts(ends - broad, ends + long + broad)) trace([at(far + broad, -1), at(far - broad, 1)], more);
      }
      for (const [part, lines] of [[body, strokes], [arrow, more]] as const) {
        context.save();
        context.clip(part);
        context.lineWidth = 2.4;
        context.stroke(lines);
        context.restore();
      }
      context.clip(whole);
      context.lineWidth = 2.6; // half of it lies outside
      context.stroke(whole);
    }
    context.restore();
  }

  return {
    kind: 'flat', canvas, ready, full,
    resize(w, h) {
      dense = Math.min(devicePixelRatio, 2);
      Object.assign(canvas, { width: Math.round(w * dense), height: Math.round(h * dense) });
      [due, view, stale] = [null, null, true];
    },
    heightAt: () => 0,
    isLand: (x, y) => isLand(sheets[0], sheets[1], x, y),
    setAreas(make) { makeGrid = make; placeAreas(); if (whole) repaint(); },
    paintAreas(colours) {
      if (!grid) return;
      paintGrid(grid, colours);
      ink();
      paint();
    },
    areas: () => grid,
    light(places) { lit = places; ink(); paint(); },
    setUniforms: repaint,
    setRibbon(ribbon) { ribbons.set(ribbon.id, ribbon); },
    dropRibbon(id) { ribbons.delete(id); },
    draw(eye, seconds, moved) {
      if (moved) strips = moved;
      if (!whole) return false;
      context.setTransform(dense, 0, 0, dense, 0, 0);
      for (const piece of [whole, part]) {
        if (!piece) continue;
        const { painting: { box }, pen } = piece, [a, b] = [eye.toScreen(box[0], box[3]), eye.toScreen(box[2], box[1])];
        context.drawImage(pen.canvas, a.x, a.y, b.x - a.x, b.y - a.y);
      }
      for (const [id, strip] of strips) if (ribbons.has(id)) stroke(ribbons.get(id)!, strip, eye, seconds);
      const now = [...eye.toGround(0, eye.frame.h)!, ...eye.toGround(eye.frame.w, 0)!] as Box;
      const same = (box?: Box | null) => box?.every((v, i) => Math.abs(v - now[i]!) * eye.scale < 0.5);
      if (same(due)) return true;
      clearTimeout(timer);
      view = null; // a painting of another view is no longer wanted
      due = !stale && same(part?.painting.box) ? null : now;
      if (due) timer = window.setTimeout(() => { [view, stale] = [now, false]; paint(); }, 140);
      return true;
    },
    dispose() {
      gone = true;
      clearTimeout(timer);
      work.dispose();
      for (const sheet of sheets.splice(0)) { sheet.land.close(); sheet.shade.close(); }
      [whole, part, grid] = [null, null, null];
      canvas.remove();
    },
  };
}
