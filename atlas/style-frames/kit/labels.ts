import type { Eye } from './view.ts';

export type Side = 'right' | 'left' | 'top' | 'bottom' | 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left' | 'centre';
export interface PlaceSpec {
  id: string; lon: number; lat: number;
  /** Read out in the list for keyboard and screen readers, with `detail` after it. */
  name: string; detail?: string;
  /** Text, or an element of the designer's own. Text goes in as text, never as markup. */
  label?: string | HTMLElement;
  /** Centred on the place. Without one, the label itself is centred there. */
  mark?: HTMLElement;
  /** Only a name on the map, such as a sea's: not listed, and not picked. */
  caption?: boolean;
  /** Higher numbers get their label first. */
  priority?: number;
  /** Let the label of a place that matters more hide this mark when it finds no other room. The list still has the place. */
  yields?: boolean;
  /** Where the label may go, best first, and how far from the mark in pixels. */
  sides?: Side[]; gap?: number;
  /** Show the place, or only its label, once the view is at most this many map units wide, or while it is picked or pointed at. */
  within?: number; labelWithin?: number;
}
type Rect = [x0: number, y0: number, x1: number, y1: number];
interface Pin extends PlaceSpec { point: [number, number]; box: HTMLElement | null; tag: HTMLElement | null; size: [number, number, number, number]; side: Side; rect: Rect | null; screen: { x: number; y: number; visible: boolean } }

/** Which way each side lies from the mark. */
const SIDES: Record<Side, [across: number, down: number]> = {
  right: [1, 0], left: [-1, 0], top: [0, -1], bottom: [0, 1], 'top-right': [0.6, -0.6], 'bottom-right': [0.6, 0.6], 'top-left': [-0.6, -0.6], 'bottom-left': [-0.6, 0.6], centre: [0, 0],
};
const USUAL = (Object.keys(SIDES) as Side[]).slice(0, -1);
const AIR = 2;
/** The lines are remembered by the blocks of the screen they touch, this many pixels a side. */
const BLOCK = 8;
const clash = (a: Rect, b: Rect) => a[0] < b[2] + AIR && b[0] < a[2] + AIR && a[1] < b[3] + AIR && b[1] < a[3] + AIR;

/** Marks and labels as HTML over the map. */
export class Labels {
  readonly element = Object.assign(document.createElement('div'), { className: 'map-pins' });
  readonly pins = new Map<string, Pin>();
  private redraw: () => void;
  private sizes = new ResizeObserver(() => { this.measure(); this.redraw(); });

  constructor(redraw: () => void) {
    this.redraw = redraw;
    this.element.setAttribute('aria-hidden', 'true');
  }

  set(spec: PlaceSpec, point: [number, number]): void {
    this.drop(spec.id);
    const holder = (className: string, content?: string | HTMLElement) => {
      if (content === undefined) return null;
      const box = Object.assign(document.createElement('div'), { className });
      box.dataset.id = spec.id;
      box.append(content);
      this.element.append(box);
      this.sizes.observe(box);
      return box;
    };
    const [box, tag] = [holder('map-mark', spec.mark), holder('map-label', spec.label)];
    this.pins.set(spec.id, { ...spec, point, box, tag, size: [0, 0, 0, 0], side: spec.sides?.[0] ?? 'right', rect: null, screen: { x: 0, y: 0, visible: false } });
    this.measure();
  }

  drop(id: string): void {
    const pin = this.pins.get(id);
    for (const box of [pin?.box, pin?.tag]) if (box) { this.sizes.unobserve(box); box.remove(); }
    this.pins.delete(id);
  }

  measure(): void {
    for (const pin of this.pins.values()) pin.size = [pin.box?.offsetWidth ?? 0, pin.box?.offsetHeight ?? 0, pin.tag?.offsetWidth ?? 0, pin.tag?.offsetHeight ?? 0];
  }

  /** Put everything in its place, what matters most first. A label shows only where it covers no other label and no mark, save one
   *  that yields, and it keeps off the lines if it can. */
  layout(eye: Eye, heightAt: (x: number, y: number) => number, active: Set<string>, lines: [number, number][][], moving: boolean): void {
    const { w, h } = eye.frame;
    const crossed = new Set<number>();
    for (const [x, y] of lines.flat()) crossed.add(Math.floor(y / BLOCK) * 1e4 + Math.floor(x / BLOCK));
    const onLine = (r: Rect) => {
      for (let j = Math.floor(r[1] / BLOCK); j <= r[3] / BLOCK; j += 1) for (let i = Math.floor(r[0] / BLOCK); i <= r[2] / BLOCK; i += 1) if (crossed.has(j * 1e4 + i)) return true;
      return false;
    };
    const pins = [...this.pins.values()].sort((a, b) => Number(active.has(b.id)) - Number(active.has(a.id)) || (b.priority ?? 0) - (a.priority ?? 0));
    let taken: { id: string; rect: Rect; yields?: Pin }[] = [];
    for (const pin of pins) {
      const at = eye.toScreen(...pin.point, Math.max(0, heightAt(...pin.point)));
      pin.screen = { x: at.x, y: at.y, visible: at.front && at.x >= 0 && at.x <= w && at.y >= 0 && at.y <= h && (active.has(pin.id) || eye.view.width <= (pin.within ?? Infinity)) };
      const [mw, mh] = pin.size;
      if (pin.box) {
        pin.box.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
        this.flag(pin.box, pin.screen.visible, active.has(pin.id));
        if (pin.screen.visible) taken.push({ id: pin.id, rect: [at.x - mw / 2, at.y - mh / 2, at.x + mw / 2, at.y + mh / 2], yields: pin.yields && !active.has(pin.id) ? pin : undefined });
      }
    }
    for (const pin of pins) {
      for (const other of taken) if (other.id === pin.id) other.yields = undefined; // its turn has come, so it stays
      if (!pin.tag) continue;
      const [mw, mh, lw, lh] = pin.size;
      const { x, y, visible } = pin.screen;
      const gap = pin.gap ?? 6;
      const spot = (side: Side): Rect => {
        const [across, down] = SIDES[side];
        const x0 = x + across * (mw / 2 + gap) + (Math.sign(across) - 1) * lw / 2;
        const y0 = y + down * (mh / 2 + gap) + (Math.sign(down) - 1) * lh / 2;
        return [x0, y0, x0 + lw, y0 + lh];
      };
      const allowed = pin.sides ?? (pin.box ? USUAL : ['centre' as const]);
      const inside = (r: Rect) => r[0] >= 2 && r[1] >= 2 && r[2] <= w - 2 && r[3] <= h - 2;
      const under = (r: Rect) => taken.filter((other) => other.id !== pin.id && clash(r, other.rect));
      const free = (side: Side) => inside(spot(side)) && under(spot(side)).length === 0;
      const cleared = (side: Side) => inside(spot(side)) && under(spot(side)).every((other) => other.yields);
      const wanted = visible && eye.view.width <= (active.has(pin.id) ? Infinity : pin.labelWithin ?? Infinity);
      // While the map moves, try the side it is on first, so that labels do not jump about. At rest, take the best.
      const order = moving && allowed.includes(pin.side) ? [pin.side, ...allowed] : allowed;
      const side = wanted ? order.find((s) => free(s) && !onLine(spot(s))) ?? order.find(free) ?? order.find(cleared) ?? (active.has(pin.id) ? order.find((s) => inside(spot(s))) : undefined) : undefined;
      this.flag(pin.tag, side !== undefined, active.has(pin.id));
      pin.rect = side ? spot(side) : null;
      if (!side || !pin.rect) continue;
      pin.side = side;
      const hidden = under(pin.rect).filter((other) => other.yields);
      for (const { yields: other } of hidden) { other!.screen.visible = false; this.flag(other!.box!, false, false); }
      taken = [...taken.filter((other) => !hidden.includes(other)), { id: pin.id, rect: pin.rect }];
      pin.tag.dataset.side = side;
      pin.tag.style.transform = `translate(${Math.round(pin.rect[0])}px, ${Math.round(pin.rect[1])}px)`;
    }
  }

  private flag(box: HTMLElement, shown: boolean, active: boolean) {
    box.dataset.shown = String(shown);
    box.dataset.active = String(active);
  }

  /** The place whose mark or label is under a pixel, or whose mark is nearest within `slack` of it. */
  hit(x: number, y: number, slack: number): string | null {
    let [best, least] = [null as string | null, 0];
    for (const { id, rect, size, screen, caption, box } of this.pins.values()) {
      if (!screen.visible || caption) continue;
      const onLabel = rect && x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3];
      const away = onLabel ? -1e3 : box ? Math.hypot(x - screen.x, y - screen.y) - Math.max(size[0], size[1]) / 2 - slack : 0;
      if (away < least) [best, least] = [id, away];
    }
    return best;
  }

  dispose(): void { this.sizes.disconnect(); this.pins.clear(); this.element.remove(); }
}
