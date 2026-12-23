/** The metal of each crown's ground. Six colours cannot all stay apart for every eye, nor from the colours of the people, so each crown
 *  also has a pattern of its own punched into the metal, and every place carries its holder's name while the layer is on. */
export const METAL: Record<string, { name: string; color: string; punch: number }> = {
  france: { name: 'France', color: '#bfa4ea', punch: 2 }, england: { name: 'Britain', color: '#b0487c', punch: 1 }, spain: { name: 'Spain', color: '#b57a35', punch: 0 },
  netherlands: { name: 'Netherlands', color: '#86a93a', punch: 3 }, denmark: { name: 'Denmark', color: '#dcc7a8', punch: 4 }, sweden: { name: 'Sweden', color: '#8d98ab', punch: 5 },
};
/** Ground that Native nations and Maroons held is the brightest on the map: `--own` in tokens.css. */
export const OWN = '#d3dccf';
/** Ground of anyone else: settlers without a crown, rebels, the government of Haiti. Their name stands beside it. */
export const OTHER = '#9d8f96';
