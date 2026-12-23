import type { Flat } from '../kit/map.ts';

/** The same pattern in each crown's ground as in the relief. A step of the pattern is a fixed share of the map here. */
function punched(kind: number, [x, y]: [number, number]): number {
  const wave = (v: number, share: number) => (((v / 0.17) % 1 + 1) % 1 < share ? 1 : 0);
  if (kind === 1) return Math.max(wave((x + y) * 0.7, 0.25), wave((x - y) * 0.7, 0.25));
  if (kind === 2) return wave(x, 0.35);
  if (kind === 3) return wave(y, 0.35);
  if (kind === 4) return wave(x, 0.5) * wave(y, 0.5);
  return kind === 5 ? Math.abs(wave(x, 0.5) - wave(y, 0.5)) : 0;
}

/** The same colours in plain code, for a reader whose browser cannot draw the relief. */
export const flatGround = (land: () => boolean): Flat => (g) => {
  const [held, claim] = land() ? [g.held.paint, g.claim.paint] : [[0, 0, 0, 0], [0, 0, 0, 0]];
  const stripe = Math.sin((g.at[0] * 0.62 + g.at[1] * 0.78) * 34) > 0.45 ? 0.8 : 0;
  const groove = 1 - 0.4 * (land() ? punched(g.held.kind, g.at) : 0);
  const shallow = Math.exp(-g.depth / 700);
  const shade = Math.min(1.7, g.shade);
  return [0, 1, 2].map((i) => {
    const sea = [44, 27, 36][i]! + [34, 24, 26][i]! * shallow;
    const metal = [88, 118, 108][i]!;
    const own = metal + (held[i]! * 200 * groove - metal) * held[3]!;
    const cast = (own + (claim[i]! * 225 - own) * claim[3]! * (1 - held[3]!) * stripe) * (0.25 + 0.8 * shade);
    return sea * (0.7 + 0.3 * shade) * (1 - g.land) + cast * g.land;
  }) as [number, number, number];
};
