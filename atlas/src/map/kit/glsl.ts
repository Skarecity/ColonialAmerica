/** The kit's half of the shaders. A designer writes `vec3 ground(Ground g)` and, if wanted, `vec4 ribbon(vec4 color, Ribbon r)`.
 *  Colours are plain screen values: what `ground` returns is what a colour picker reads. */

import { SEAM } from './areas.ts';
import { HATCH, RING } from './ribbon.ts';

const SHEETS = /* glsl */ `
uniform sampler2D tWide, tNear;
uniform vec4 uWideBox, uNearBox;
uniform float uNear, uFade, uScale, uDense;
uniform vec2 uSize;
vec2 on(vec4 box, vec2 p) { return vec2(p.x - box.x, box.w - p.y) / (box.zw - box.xy); }
float nearness(vec2 p) { vec2 d = min(p - uNearBox.xy, uNearBox.zw - p); return uNear * smoothstep(0., uFade, min(d.x, d.y)); }
/** metres, distance to the shore, height on the map */
vec3 lie(vec2 p) { return mix(texture2D(tWide, on(uWideBox, p)).xyz, texture2D(tNear, on(uNearBox, p)).xyz, nearness(p)); }
`;

export const groundVertex = /* glsl */ `
${SHEETS}
varying vec2 vAt;
varying float vSkirt;
void main() {
  vSkirt = position.z;
  vAt = (modelMatrix * vec4(position.xy, 0., 1.)).xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, lie(vAt).z - position.z, 1.);
}`;

export const groundFragment = (designer: string) => /* glsl */ `
${SHEETS}
varying vec2 vAt;
varying float vSkirt;     // 0 except on the hanging edge of a tile, where a line has no width to go by
uniform sampler2D tWideLand, tNearLand, tWideShade, tNearShade, tAreas, tPaints;
uniform vec4 uAreaBox;
uniform float uReach;

struct Area {
  float id;     // 0 where there is none
  float edge;   // map units in from the nearest border on land, at most .4; shores do not count, nor lines within one crown's ground
  float kind;   // the number the designer gave it
  float lit;    // 1 while it is picked or pointed at
  vec4 paint;   // the designer's colour; alpha fades in from a soft edge and is 0 where there is no area
};
struct Ground {
  vec2 at;          // map units, x east and y north; 1 is 100 km
  float land;       // 0 sea, 1 land, a clean edge at any zoom
  float coast;      // map units to the nearest shore, minus at sea, at most 1 either way
  float elevation;  // metres above the sea; 0 at sea
  float depth;      // metres below it; 0 on land
  float shade;      // light from the north-west: 1 on the level, to about 1.6 in sun and .2 in shadow
  float slope;      // rise over run of the ground as displaced
  vec3 normal;      // of the ground as displaced, z up
  float pixel;      // map units in one screen pixel
  vec2 screen;      // 0 to 1 across the picture and up it
  Area held, claim; // who held it, and who claimed it
};

float perPixel(float d) { return max(length(vec2(dFdx(d), dFdy(d))), 1e-9); }
/** A line where d is 0, \`wide\` screen pixels across. d is any smooth field. */
float line(float d, float wide) { return vSkirt != 0. ? 0. : clamp(.5 + wide * .5 * uDense - abs(d) / perPixel(d), 0., 1.); }
/** Parallel lines on the ground: \`gap\` map units apart, \`wide\` pixels across, at an angle in radians. */
float hatch(vec2 at, float angle, float gap, float wide) {
  float d = dot(at, vec2(cos(angle), sin(angle))) / gap;
  return vSkirt != 0. ? 0. : clamp(.5 + wide * .5 * uDense - abs(fract(d) - .5) / max(fwidth(d), 1e-9), 0., 1.);
}
/** A gap for \`hatch\` that is near this many pixels, in steps, so that lines stay put on the ground while zooming. */
float gapFor(float pixels) { return exp2(floor(log2(pixels / uScale) + .5)); }
/** Distance to the shore: close by from the land picture, whose edge it then keeps to, further out from the coarser distances. */
float shoreOf(float mask, float stored, float texel, float pixel) {
  float side = mask < .5 ? -1. : 1.;
  float close = (mask - .5) / perPixel(mask) * pixel / uDense;
  float far = side * max(side * stored, max(.75 * texel, 2.5 * pixel));
  return abs(close) < abs(far) ? close : far;
}

float pickBy(vec4 from, vec4 weight) {
  float m = max(max(weight.x, weight.y), max(weight.z, weight.w));
  return weight.x == m ? from.x : weight.y == m ? from.y : weight.z == m ? from.z : from.w;
}
vec4 paintOf(float id, float edge) {
  vec4 paint = texelFetch(tPaints, ivec2(int(id), 0), 0);
  float soft = texelFetch(tPaints, ivec2(int(id), 1), 0).x;
  if (soft > 0.) paint.a *= smoothstep(0., soft, edge);
  return paint;
}
/** Exact distances at the four cells round a point say on which side of the border it lies, much finer than a cell. */
Area findArea(vec4 ids, vec4 far, vec4 weight, float pixel) {
  float a = pickBy(ids, weight);
  vec4 same = vec4(equal(ids, vec4(a)));
  float b = all(equal(ids, vec4(a))) ? a : pickBy(ids, weight * (1. - same) - same);
  float inside = dot(weight, far * (2. * same - 1.));
  float edge = min(min(far.x, far.y), min(far.z, far.w)) > ${SEAM} ? dot(weight, far) : abs(inside);
  vec4 pa = paintOf(a, edge), pb = paintOf(b, edge);
  float share = clamp(.5 + inside * uDense / pixel, 0., 1.), alpha = mix(pb.a, pa.a, share);
  float id = inside < 0. ? b : a;
  vec4 more = texelFetch(tPaints, ivec2(int(id), 1), 0);
  return Area(id, edge, more.y, more.z, vec4(mix(pb.rgb * pb.a, pa.rgb * pa.a, share) / max(alpha, 1e-4), alpha));
}

${designer}

void main() {
  Ground g;
  g.at = vAt;
  g.pixel = max(length(vec2(dFdx(vAt.x), dFdx(vAt.y))) * uDense, .3 / uScale);
  g.screen = gl_FragCoord.xy / (uSize * uDense);
  float n = nearness(vAt);
  vec2 wide = on(uWideBox, vAt), near = on(uNearBox, vAt);
  vec3 here = lie(vAt);
  float mask = mix(texture2D(tWideLand, wide).r, texture2D(tNearLand, near).r, n);
  float blur = clamp(fwidth(mask), .04, .5);
  g.land = smoothstep(.5 - blur, .5 + blur, mask);
  float soft = mix(texture2D(tWideLand, wide, 1.).r, texture2D(tNearLand, near, 1.).r, n); // a step blurrier, to slope for a few pixels
  g.coast = shoreOf(soft, here.y, mix((uWideBox.z - uWideBox.x) / float(textureSize(tWideLand, 0).x), (uNearBox.z - uNearBox.x) / float(textureSize(tNearLand, 0).x), n), g.pixel);
  g.elevation = max(here.x, 0.) * g.land;
  g.depth = max(-here.x, 0.) * (1. - g.land);
  g.shade = mix(texture2D(tWideShade, wide).r, texture2D(tNearShade, near).r, n) / .6;
  g.slope = 0.; g.normal = vec3(0., 0., 1.);
#ifdef SLOPES
  float s = max(.02, g.pixel);
  vec2 rise = vec2(lie(vAt + vec2(s, 0.)).z - lie(vAt - vec2(s, 0.)).z, lie(vAt + vec2(0., s)).z - lie(vAt - vec2(0., s)).z) / (2. * s);
  g.slope = length(rise);
  g.normal = normalize(vec3(-rise, 1.));
#endif
  vec2 cells = vec2(textureSize(tAreas, 0)), c = on(uAreaBox, vAt) * cells - .5, f = fract(c);
  ivec2 i = ivec2(clamp(floor(c), vec2(0.), cells - 2.));
  vec4 p = texelFetch(tAreas, i, 0), q = texelFetch(tAreas, i + ivec2(1, 0), 0), r = texelFetch(tAreas, i + ivec2(0, 1), 0), t = texelFetch(tAreas, i + 1, 0);
  vec4 weight = vec4((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y);
  g.held = findArea(floor(vec4(p.x, q.x, r.x, t.x) * 255. + .5), vec4(p.y, q.y, r.y, t.y) * uReach, weight, g.pixel);
  g.claim = findArea(floor(vec4(p.z, q.z, r.z, t.z) * 255. + .5), vec4(p.w, q.w, r.w, t.w) * uReach, weight, g.pixel);
  gl_FragColor = vec4(ground(g), 1.);
}`;

export const ribbonVertex = /* glsl */ `
attribute vec4 at;      // pixels across and down the screen, pixels from the start, pixels from the middle line
attribute vec4 more;    // half the width, pixels left to the tip; for the arrowhead also its length, and half the width of the ribbon behind it
uniform vec2 uSize;
varying vec2 vAt;
varying vec4 vMore;
void main() {
  vAt = at.zw;
  vMore = more;
  gl_Position = vec4(at.x / uSize.x * 2. - 1., 1. - at.y / uSize.y * 2., 0., 1.);
}`;

/** The look of a ribbon unless the designer supplies one. */
export const plainRibbon = /* glsl */ `
vec4 ribbon(vec4 color, Ribbon r) {
  color.rgb = mix(color.rgb, vec3(1.), .3 * r.moving * smoothstep(.75, 1., sin((r.along - r.time * r.moving) * .05)));
  return color;
}`;

export const ribbonFragment = (designer: string) => /* glsl */ `
varying vec2 vAt;
varying vec4 vMore;
uniform vec4 uColor;
uniform vec3 uRingIn, uRingOut;
uniform float uDense, uForm, uCap, uTime, uDrift, uLit;
struct Ribbon {
  float along;   // pixels from the start, at the scale of the middle of the view
  float across;  // -1 at one edge, 1 at the other
  float rest;    // pixels left to the tip
  float half_;   // half the width, in pixels
  float moving;  // speed in pixels a second; 0 when still, or when the reader asked for less motion
  float time;    // seconds
  float lit;     // 1 while picked or pointed at
};
${designer}
float cover(float d) { return clamp(d * uDense + .5, 0., 1.); }
void main() {
  float a = abs(vAt.y), wide = vMore.x, rest = vMore.y, long_ = vMore.z;
  float d = wide - a, rim = d;                                               // pixels in from the edge
  if (long_ > 0.) {                                                          // the arrowhead, open to the ribbon behind it
    d = (wide * rest / long_ - a) * long_ / length(vec2(long_, wide));
    rim = a < vMore.w ? d : min(d, long_ - rest);
    d = min(d, long_ - rest + (a < vMore.w ? .5 : 0.));
  } else if (uCap > .5 && uCap < 1.5) d = rim = wide - length(vec2(a, max(0., wide - min(rest, vAt.x))));
  else d = rim = min(d, uCap < .5 ? min(rest, vAt.x) : vAt.x);
  float px = vAt.x - uTime * uDrift, shown = cover(d);
  if (uForm > 1.5) {                                                         // hatched, with a thin rim
    float stripe = abs(fract((px + vAt.y) / ${HATCH}.) - .5) * ${HATCH}.;
    shown *= max(clamp(2.1 - stripe, 0., 1.), clamp(1.5 - rim, 0., 1.));
  } else if (uForm > .5 && long_ == 0.) {                                    // dashed, the arrowhead whole
    float dash = clamp(wide, 1.3, 4.), step_ = abs(fract(px / (dash * 7.)) - .5) * dash * 7.;
    shown *= clamp(dash * 2. - step_ + .5, 0., 1.);
  }
  vec4 color = shown > 0. ? ribbon(vec4(uColor.rgb, uColor.a * shown), Ribbon(vAt.x, vAt.y / wide, rest, wide, uDrift, uTime, uLit)) : vec4(0.);
  // A picked ribbon lies on a band of its own with two lines round it, one light and one dark, which show on any ground.
  float band = uLit * cover(d + ${RING[1].toFixed(1)});
  vec3 ring = mix(uRingOut, uRingIn, cover(d + ${RING[0].toFixed(1)}));
  float alpha = color.a + band * (1. - color.a);
  if (alpha <= 0.) discard;
  gl_FragColor = vec4((color.rgb * color.a + ring * band * (1. - color.a)) / alpha, alpha);
}`;
