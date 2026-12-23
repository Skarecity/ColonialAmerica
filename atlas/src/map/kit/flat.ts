import { type AreaGrid, REACH, areaAt, paintGrid } from './areas.ts';
import { type Sheet, isLand, loadSheet, nearness, read, standardHeight } from './relief.ts';
import { HATCH, RING, type Strip, dashOf } from './ribbon.ts';
import { rgb, type FlatArea, type FlatGround, type Ribbon, ringOf, type Stage, type StageOptions } from './stage.ts';
import type { Box, Eye } from './view.ts';

interface Piece { box: Box; image: HTMLCanvasElement }
/** Most pixels across that one painting has, for the whole sheet and for the part in view. */
const [WHOLE, PART] = [900, 1400];
const NONE: FlatArea = { id: 0, edge: REACH, kind: 0, lit: 0, paint: [0, 0, 0, 0] };
const smooth = (low: number, high: number, v: number) => { const t = Math.max(0, Math.min(1, (v - low) / (high - low))); return t * t * (3 - 2 * t); };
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
  let inks: FlatArea['paint'][] = [];
  let lit = new Set<string>();
  let dense = 1;
  /** The whole sheet painted coarsely, and the part in view painted at full size once the map is still. */
  let [whole, part] = [null as Piece | null, null as Piece | null];
  /** The view that is about to be painted, and whether the painted one is out of date. */
  let [due, stale] = [null as Box | null, false];
  let [timer, waiting, gone] = [0, 0, false];
  /** Whether the designer's `flat` asked for an area in the last painting. If not, new colours for the areas would change nothing. */
  let asked = false;

  function bake(box: Box, w: number, h: number): Piece {
    const image = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const pen = image.getContext('2d', { willReadFrequently: true })!;
    pen.imageSmoothingQuality = 'high';
    const layer = (sheet: Sheet, picture: ImageBitmap) => {
      const [kx, ky] = [picture.width / (sheet.box[2] - sheet.box[0]), picture.height / (sheet.box[3] - sheet.box[1])];
      pen.clearRect(0, 0, w, h);
      pen.drawImage(picture, (box[0] - sheet.box[0]) * kx, (sheet.box[3] - box[3]) * ky, (box[2] - box[0]) * kx, (box[3] - box[1]) * ky, 0, 0, w, h);
      return pen.getImageData(0, 0, w, h).data;
    };
    const pictures = sheets.map((sheet) => ({ sheet, land: layer(sheet, sheet.land), shade: layer(sheet, sheet.shade) }));
    const area = (x: number, y: number, claim: boolean): FlatArea => {
      const { index, edge } = grid ? areaAt(grid, x, y, claim) : { index: 0, edge: REACH };
      const { properties, paint, soft } = grid?.list[index] ?? {};
      const [r, g, b, a] = inks[index] ?? [0, 0, 0, 0];
      return { id: index, edge, kind: paint?.kind ?? 0, lit: properties && lit.has(properties.place) ? 1 : 0, paint: [r, g, b, soft ? a * smooth(0, soft, edge) : a] };
    };
    const out = pen.createImageData(w, h);
    const [far, near] = pictures;
    let [x, y, share, o] = [0, 0, 0, 0];
    const pixel = (box[2] - box[0]) / w;
    const texel = Math.max(...sheets.map((sheet) => (sheet.box[2] - sheet.box[0]) / sheet.land.width));
    let [held, claim] = [null as FlatArea | null, null as FlatArea | null];
    const mix = (a: number, b: number) => a + (b - a) * share;
    const mask = (k: number) => mix(far!.land[k] ?? 0, near?.land[k] ?? 0) / 255;
    const lie = (channel: 0 | 1) => mix(share < 1 ? read(far!.sheet, x, y, channel) : 0, share > 0 ? read(near!.sheet, x, y, channel) : 0);
    // One object serves for every point. Areas cost more, so they are looked up only when asked for, and never at sea.
    const g = {
      at: [0, 0] as [number, number], land: 0, elevation: 0, depth: 0, shade: 1,
      /** As `shoreOf` in glsl.ts. */
      get coast() {
        const [m, side] = [mask(o), mask(o) < 0.5 ? -1 : 1];
        const close = (m - 0.5) / Math.max(1e-9, Math.hypot(mask(o + 4) - m, mask(o + w * 4) - m)) * pixel;
        const away = side * Math.max(side * lie(1), 0.75 * texel, 2.5 * pixel);
        return Math.abs(close) < Math.abs(away) ? close : away;
      },
      get held() { asked = true; return held ??= g.land ? area(x, y, false) : NONE; },
      get claim() { asked = true; return claim ??= g.land ? area(x, y, true) : NONE; },
    };
    for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1, o += 4) {
      x = g.at[0] = box[0] + (i + 0.5) / w * (box[2] - box[0]);
      y = g.at[1] = box[3] - (j + 0.5) / h * (box[3] - box[1]);
      share = near ? nearness(x, y) : 0;
      held = claim = null;
      g.land = smooth(0.25, 0.75, mask(o));
      g.shade = mix(far!.shade[o]!, near?.shade[o] ?? 0) / 153;
      const metres = lie(0);
      g.elevation = Math.max(metres, 0) * g.land;
      g.depth = Math.max(-metres, 0) * (1 - g.land);
      const colour = (options.flat ?? plain)(g);
      for (let k = 0; k < 3; k += 1) out.data[o + k] = colour[k]!;
      out.data[o + 3] = 255;
    }
    pen.putImageData(out, 0, 0);
    return { box, image };
  }
  function repaint() {
    stale = true;
    if (gone || !sheets[0]) return;
    const { box } = sheets[0];
    asked = false;
    whole = bake(box, WHOLE, Math.round(WHOLE * (box[3] - box[1]) / (box[2] - box[0])));
    options.redraw();
  }
  function placeAreas() {
    if (makeGrid && sheets[0]) grid = makeGrid(sheets[0]);
    ink();
  }
  function ink() { inks = grid?.list.map(({ paint }) => [...rgb(paint.color), paint.alpha ?? 1]) ?? []; }
  /** Painting takes a moment, so while the year is being dragged only the last one asked for is painted. */
  function later() { clearTimeout(waiting); waiting = window.setTimeout(repaint, 240); }
  const load = async (name: 'wide' | 'near') => { const sheet = await loadSheet(name, options.height ?? standardHeight); if (!gone) sheets.push(sheet); };
  const ready = load('wide').then(() => { placeAreas(); repaint(); });
  const full = ready.then(() => load('near')).then(() => { stale = true; options.redraw(); });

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
      stale = true;
    },
    heightAt: () => 0,
    isLand: (x, y) => isLand(sheets[0], sheets[1], x, y),
    setAreas(make) { makeGrid = make; placeAreas(); repaint(); },
    paintAreas(paint) {
      if (!grid) return;
      const look = () => JSON.stringify(grid!.list.map(({ paint, soft }) => [paint, soft])), before = look();
      paintGrid(grid, paint);
      ink();
      if (asked && look() !== before) later();
    },
    areas: () => grid,
    light(places) {
      stale ||= asked && Boolean(grid?.list.some(({ properties: { place } }) => lit.has(place) !== places.has(place)));
      lit = places;
    },
    setUniforms: later,
    setRibbon(ribbon) { ribbons.set(ribbon.id, ribbon); },
    dropRibbon(id) { ribbons.delete(id); },
    draw(eye, seconds, moved) {
      if (moved) strips = moved;
      if (!whole) return false;
      context.setTransform(dense, 0, 0, dense, 0, 0);
      for (const piece of [whole, part]) {
        if (!piece) continue;
        const [a, b] = [eye.toScreen(piece.box[0], piece.box[3]), eye.toScreen(piece.box[2], piece.box[1])];
        context.drawImage(piece.image, a.x, a.y, b.x - a.x, b.y - a.y);
      }
      for (const [id, strip] of strips) if (ribbons.has(id)) stroke(ribbons.get(id)!, strip, eye, seconds);
      const view = [...eye.toGround(0, eye.frame.h)!, ...eye.toGround(eye.frame.w, 0)!] as Box;
      const same = (box?: Box | null) => box?.every((v, i) => Math.abs(v - view[i]!) * eye.scale < 0.5);
      if (same(due)) return true;
      clearTimeout(timer);
      due = !stale && same(part?.box) ? null : view;
      if (!due) return true;
      const shrink = Math.min(1, PART / Math.max(canvas.width, canvas.height));
      timer = window.setTimeout(() => {
        [due, stale] = [null, false];
        part = bake(view, Math.round(canvas.width * shrink), Math.round(canvas.height * shrink));
        options.redraw();
      }, 140);
      return true;
    },
    dispose() {
      gone = true;
      clearTimeout(timer);
      clearTimeout(waiting);
      for (const sheet of sheets.splice(0)) { sheet.land.close(); sheet.shade.close(); }
      [whole, part, grid] = [null, null, null];
      canvas.remove();
    },
  };
}
