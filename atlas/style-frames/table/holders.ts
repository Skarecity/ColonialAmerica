export type Layer = 'land' | 'people' | 'trade' | 'events';

/** The metal of each crown's ground. Six colours cannot all stay apart for every eye, nor from the colours of the people, so each crown
 *  also has a pattern of its own punched into the metal, and every place carries its holder's name while the layer is on. */
export const METAL: Record<string, { color: string; punch: number }> = {
  spain: { color: '#b57a35', punch: 0 }, britain: { color: '#b0487c', punch: 1 }, france: { color: '#bfa4ea', punch: 2 }, netherlands: { color: '#86a93a', punch: 3 }, denmark: { color: '#dcc7a8', punch: 4 }, sweden: { color: '#8d98ab', punch: 5 },
};
/** Ground that Native nations and Maroons held is the brightest on the map. */
export const OWN = '#d3dccf';

export const HOLDERS: Record<string, string> = {
  france: 'France', britain: 'Britain', spain: 'Spain', netherlands: 'the Netherlands', denmark: 'Denmark', sweden: 'Sweden', garifuna: 'the Garifuna', kalinago: 'the Kalinago', maroons: 'Maroons',
  saramaka: 'the Saramaka', ndyuka: 'the Ndyuka', wayuu: 'the Wayuu', kalina: 'the Kali’na', lokono: 'the Lokono', miskito: 'the Miskito',
};
