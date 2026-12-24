import type { Flat } from '../kit/map.ts';

const NOBODY = [0, 0, 0, 0] as const;
/** The same pattern in each crown's ground as in the relief. A step of the pattern is a fixed share of the map here. */
function punched(kind: number, [x, y]: [number, number]): number {
  const wave = (v: number, share: number) => (((v / 0.17) % 1 + 1) % 1 < share ? 1 : 0);
  if (kind === 1) return Math.max(wave((x + y) * 0.7, 0.25), wave((x - y) * 0.7, 0.25));
  if (kind === 2) return wave(x, 0.35);
  if (kind === 3) return wave(y, 0.35);
  if (kind === 4) return wave(x, 0.5) * wave(y, 0.5);
  return kind === 5 ? Math.abs(wave(x, 0.5) - wave(y, 0.5)) : 0;
}

/** The same colours in plain code, for a reader whose browser cannot draw the relief. The three numbers it gives are good until the next call. */
export const flatGround = (land: () => boolean): Flat => {
  const out: [number, number, number] = [0, 0, 0];
  return (g) => {
    const on = land(), held = on ? g.held.paint : NOBODY, claim = on ? g.claim.paint : NOBODY;
    const groove = 1 - 0.4 * (on && held[3] ? punched(g.held.kind, g.at) : 0);
    const stripe = claim[3] && Math.sin((g.at[0] * 0.62 + g.at[1] * 0.78) * 34) > 0.45 ? 0.8 : 0;
    const shallow = Math.exp(-g.depth / 700);
    const shade = Math.min(1.7, g.shade);
    for (let i = 0; i < 3; i += 1) {
      const sea = [44, 27, 36][i]! + [34, 24, 26][i]! * shallow;
      const metal = [88, 118, 108][i]!;
      const own = metal + (held[i]! * 200 * groove - metal) * held[3];
      const cast = (own + (claim[i]! * 225 - own) * claim[3] * (1 - held[3]) * stripe) * (0.25 + 0.8 * shade);
      out[i] = sea * (0.7 + 0.3 * shade) * (1 - g.land) + cast * g.land;
    }
    return out;
  };
};
