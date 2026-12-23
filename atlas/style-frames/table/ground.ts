/** The look of the table: a copper casting, green in its hollows and rubbed pale on its ridges, standing on dark logwood, with one lamp
 *  low on the left. The same light falls on everything, so mountains throw shadows on the sea. As the reader leans in, the lamp comes a
 *  little higher and the marks of the work show: the grain of the sand mould, the strokes of the file, the lines of the wood. */

/** Taller than the kit's standard, and with a thicker foot, so that every island stands on the wood as a casting does. */
export const castHeight = (metres: number, coast: number): number => coast <= 0
  ? Math.min(metres, 0) * 3.4e-5
  : 0.15 * ((1 + Math.max(metres, 0) / 1000) ** 0.62 - 1) / 0.62 + 0.026 * Math.min(1, coast / 0.03);

export const WOOD = '#2a1a22';

export const groundGlsl = /* glsl */ `
uniform vec3 uWood, uWoodLit, uCopper, uGreen, uOxide, uLamp;
uniform float uLand;       // how far the land layer is on

float spot(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(spot(i), spot(i + vec2(1., 0.)), f.x), mix(spot(i + vec2(0., 1.)), spot(i + 1.), f.x), f.y);
}
/** A texture that stays put on the ground and yet keeps its size on the screen: two sizes, one fading into the other while zooming. */
float grit(vec2 p, float pixels) {
  float level = log2(uScale / pixels), f = exp2(floor(level));
  return mix(noise(p * f), noise(p * f * 2. + 3.1), fract(level));
}
float close() { return smoothstep(70., 260., uScale); }
vec3 lampAt(float near) { return normalize(vec3(-.80, .46, mix(.385, .66, near))); }   // low, from the west-north-west

/** How much of the lamp reaches a point: walk towards it and see whether the ground rises into the way. */
float reach(vec3 p, vec3 to) {
  float dark = 0., far = .03, soft = mix(1., .34, close());
  for (int i = 0; i < 11; i++) {
    vec2 q = p.xy + to.xy * far;
    float over = lie(q).z - (p.z + to.z * far);
    dark = max(dark, over / ((.012 + far * .055) * soft));
    far *= 1.33;
  }
  return 1. - clamp(dark, 0., 1.);
}
/** The pattern punched into the ground of each crown, so that nobody has to tell them by colour alone. */
float punched(float kind, vec2 at) {
  if (kind < .5 || kind > 5.5) return 0.;
  if (kind < 1.5) return max(hatch(at, .785, gapFor(8.), 1.1), hatch(at, -.785, gapFor(8.), 1.1));
  if (kind < 2.5) return hatch(at, 0., gapFor(6.), 1.6);
  if (kind < 3.5) return hatch(at, 1.571, gapFor(6.), 1.6);
  vec2 p = fract(at / gapFor(6.)) - .5;
  if (kind < 4.5) return clamp((.26 - length(p)) * 8., 0., 1.);
  return step(p.x * p.y, 0.);
}

vec3 ground(Ground g) {
  float falloff = mix(1.12, .70, smoothstep(.1, 1.25, distance(g.screen * vec2(1., .8), vec2(.12, .74))));
  float lean = close();
  vec3 lampTo = lampAt(lean);
  vec3 here = vec3(g.at, lie(g.at).z);
  float near = smoothstep(-.75, -.6, g.coast);
  float sun = near > 0. ? mix(1., reach(here, lampTo), near) : 1.;
  vec3 eye = normalize(cameraPosition - here);

  // The wood. Its grain runs with the length of the table; the sea floor is carved into it, shallow where the sea is shallow.
  vec2 w = g.at * vec2(.55, 3.1) + vec2(0., .9 * noise(g.at * vec2(.22, .5)));
  float grain = noise(w * 2.) * .5 + noise(w * vec2(3., 9.)) * .32 + noise(w * vec2(9., 34.)) * .18;
  float lines = grit(vec2(g.at.x * .05, g.at.y + .05 * noise(g.at * vec2(.9, 2.)) + .02 * noise(g.at * vec2(3., 6.))), 3.2);
  vec3 sn = normalize(vec3(g.normal.xy * 1.5 / max(g.normal.z, .2), 1.));
  float slant = dot(sn, lampTo) / lampTo.z;
  float shallow = exp(-g.depth / 700.);
  vec3 sea = mix(uWood, uWoodLit, .20 * grain + .34 * shallow + .16 * exp(-g.depth / 3200.) + lean * .26 * (lines - .5));
  sea *= mix(.78, 1.12, clamp(slant * .55, 0., 1.35)) * mix(.42, 1., sun);
  float sheen = pow(max(dot(normalize(sn + vec3(0., 0., grain * .1)), normalize(lampTo + eye)), 0.), 26.);
  sea += uLamp * sheen * .10 * sun;
  sea *= mix(.62, 1., smoothstep(0., .10, -g.coast));   // where the casting meets the wood

  // The casting. Bare metal shows where hands would have rubbed it, dark oxide in patches on the level ground, green in the hollows.
  float r = max(.05, g.pixel * 1.6);
  float mean = (lie(g.at + vec2(r, 0.)).z + lie(g.at - vec2(r, 0.)).z + lie(g.at + vec2(0., r)).z + lie(g.at - vec2(0., r)).z) * .25;
  float ridge = clamp((here.z - mean) / r * 3.6 / (1. + 9. * r * smoothstep(60., 160., uScale)), -1., 1.);
  // Close to, a small island would be all ridge and shine white. There only its true crests may, well in from the shore.
  float crest = (g.shade - 1.) * .9;
  ridge = mix(ridge, clamp(ridge * .45 * smoothstep(.04, .3, g.coast) + crest * .55, -1., 1.), lean);
  float sand = grit(g.at, 1.6) - .5;
  vec2 along = mat2(.86, -.51, .51, .86) * g.at;
  float file = grit(along * vec2(.13, 1.) + vec2(.25 * noise(g.at * 5.), 0.), 2.6) - .5;
  float pits = smoothstep(.80, .93, grit(g.at + 5.3, 5.));
  float blotch = noise(g.at * 1.7 + 7.) * .5 + noise(g.at * 5.3) * .3 + noise(g.at * 17.) * .2;
  float bloom = mix(blotch, blotch * .55 + (noise(g.at * 41.) * .6 + noise(g.at * 93.) * .4) * .45, lean);   // the patina's own edges
  vec3 n = normalize(g.normal * vec3(1., 1., mix(1., 1.5, lean)) + vec3(sand * .07, sand * .07, 0.) + lean * vec3(.51, .86, 0.) * file * .30);
  float slope = max(dot(n, lampTo), 0.) / lampTo.z;
  float lamp = (1. - exp(-.62 * slope)) * mix(1., clamp(g.shade, .22, 1.5), lean * .85);
  vec3 metal = mix(uOxide, uGreen, smoothstep(.22, .72, bloom + ridge * -.12 + sand * .16));
  metal = mix(metal, uCopper, .86 * smoothstep(.06, .85, ridge));
  metal *= 1. + lean * (file * .20 - pits * .34);
  vec3 poured = g.held.paint.rgb * mix(.8, 1.2, smoothstep(-.5, .6, ridge)) * mix(.88, 1.06, blotch) * (1. - .46 * punched(g.held.kind, g.at));
  metal = mix(metal, poured * (1. + lean * (file * .14 - pits * .2)), g.held.paint.a * uLand);
  float claimed = g.claim.paint.a * (1. - g.held.paint.a) * uLand;
  metal = mix(metal, g.claim.paint.rgb * 1.15, claimed * hatch(g.at, .9, gapFor(11.), 1.5) * .9);
  float shine = pow(max(dot(n, normalize(lampTo + eye)), 0.), 22.);
  // Poured metal gives back the light of the room, so that ground on the far side of a mountain still shows whose it was.
  float glaze = g.held.paint.a * uLand;
  vec3 land = metal * (mix(.13, .40, glaze) + .24 * glaze * smoothstep(.62, .8, min(g.held.paint.r, g.held.paint.g)) + mix(1.45, 1.2, glaze) * lamp * mix(.16, 1., sun)) + uLamp * shine * mix(.42, .20, lean) * sun * (.35 + .65 * smoothstep(-.2, .7, ridge));
  land = mix(land, land + uLamp * .16, max(g.held.lit, g.claim.lit) * uLand);

  return mix(sea, land, g.land) * falloff;
}`;
