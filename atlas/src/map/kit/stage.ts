import type { AreaGrid, PaintArea } from './areas.ts';
import type { HeightOf, Sheet } from './relief.ts';
import type { Strip } from './ribbon.ts';
import type { Eye } from './view.ts';

/** The three kinds of number look different everywhere: counted is solid, estimated is hatched, modelled is dashed. */
export type Form = 'solid' | 'hatched' | 'dashed';

export interface RibbonStyle {
  color: string;
  /** Pixels across, or map units (1 = 100 km) when `unit` is 'map'. Hatching needs 8 pixels or more to show. */
  width: number;
  unit?: 'pixel' | 'map';
  form?: Form;
  opacity?: number;
  cap?: 'flat' | 'round' | 'arrow';
  /** How much of the line is drawn, 0 to 1, from its start. */
  progress?: number;
  /** Slow movement along the line, pixels a second. The map keeps it still when the reader asks for less motion. */
  drift?: number;
  /** 'add' lets a line brighten what lies under it. */
  blend?: 'normal' | 'add';
}
/** A ribbon ready to draw: its path as evenly spaced map points, and the distance run at each. */
export interface Ribbon extends RibbonStyle { id: string; points: [number, number][]; run: number[]; lit: boolean }

export interface FlatArea { id: number; edge: number; kind: number; lit: number; paint: [red: number, green: number, blue: number, alpha: number] }
/** The plain-JavaScript twin of the GLSL `Ground`, for the flat map. See glsl.ts for what each part means. Which areas `flat` asks for may
 *  depend on the point, never on their colours: a new year is asked for again only where an area was asked for before. */
export interface FlatGround {
  at: [number, number]; land: number; elevation: number; depth: number; shade: number;
  held: FlatArea; claim: FlatArea;
}
/** Colour one point of the flat map: red, green and blue, 0 to 255. */
export type Flat = (g: FlatGround) => [red: number, green: number, blue: number];
export type Uniforms = Record<string, number | number[] | string>;

export interface StageOptions {
  /** GLSL with `vec3 ground(Ground g)`, and any uniforms it declares. Colours are screen values, as in CSS. */
  ground?: string;
  /** GLSL with `vec4 ribbon(vec4 color, Ribbon r)`, to paint ribbons another way. */
  ribbon?: string;
  uniforms?: Uniforms;
  /** The two colours of the lines round a ribbon that is picked, pointed at or reached with the keyboard: one light, one dark. */
  ring?: [inner: string, outer: string];
  flat?: Flat;
  height?: HeightOf;
  redraw: () => void;
  lost: () => void;
}
/** What draws the map: the 3D relief, or the flat picture that stands in for it. */
export interface Stage {
  kind: '3d' | 'flat';
  canvas: HTMLCanvasElement;
  /** Resolves when the ground can be drawn; `full` when all its detail has arrived. */
  ready: Promise<void>;
  full: Promise<void>;
  resize(w: number, h: number): void;
  heightAt(x: number, y: number): number;
  isLand(x: number, y: number): boolean;
  setAreas(make: (ground: Sheet) => AreaGrid): void;
  /** New colours for the same areas. */
  paintAreas(paint: PaintArea): void;
  areas(): AreaGrid | null;
  light(places: Set<string>): void;
  setUniforms(values: Uniforms): void;
  setRibbon(ribbon: Ribbon): void;
  dropRibbon(id: string): void;
  /** Draw one picture; false if there is nothing to draw yet. `strips` are the ribbons in the order to draw them, given only when they have moved. */
  draw(eye: Eye, seconds: number, strips: Map<string, Strip> | null): boolean;
  dispose(): void;
}

/** '#rrggbb' as three numbers from 0 to 1. */
export function rgb(color: string): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) throw new Error(`the kit takes colours as #rrggbb, not ${color}`);
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export const ringOf = ({ ring }: StageOptions) => ring ?? ['#ffffff', '#10181c'];
