import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Camera, DataTexture, DynamicDrawUsage, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh,
  NormalBlending, RedFormat, RGBAFormat, Scene, ShaderMaterial, Sphere, Texture, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderer, type IUniform,
} from 'three';
import { type AreaGrid, REACH, paintGrid } from './areas.ts';
import { groundFragment, groundVertex, plainRibbon, ribbonFragment, ribbonVertex } from './glsl.ts';
import { FADE, NEAR, WIDE, isLand, loadSheet, nearness, read, type Sheet, standardHeight } from './relief.ts';
import { RING, type Strip } from './ribbon.ts';
import { rgb, type Ribbon, ringOf, type Stage, type StageOptions, type Uniforms } from './stage.ts';
import type { Eye } from './view.ts';

/** The ground is cut into square tiles this many map units across, each drawn as finely as its size on the screen deserves. */
const TILE = 4;
const DETAIL = [4, 8, 16, 32, 64, 128, 256];
/** Size on screen of one step of the ground's mesh, in pixels. */
const STEP = 4;
const FORMS = { solid: 0, dashed: 1, hatched: 2 };
const CAPS = { flat: 0, round: 1, arrow: 2 };
/** Milliseconds for the full detail to replace the light copy. */
const FADE_IN = 800;

/** A square of n by n steps. Its outermost ring hangs down as a skirt, which hides cracks between tiles of different detail. */
function tile(n: number): BufferGeometry {
  const side = n + 3;
  const position = new Float32Array(side * side * 3);
  const index: number[] = [];
  for (let j = 0; j < side; j += 1) for (let i = 0; i < side; i += 1) {
    const [u, v] = [i - 1, j - 1].map((k) => Math.max(0, Math.min(n, k)) / n) as [number, number];
    const k = j * side + i;
    position.set([u, v, i === 0 || j === 0 || i === side - 1 || j === side - 1 ? 0.12 : 0], k * 3);
    if (i < side - 1 && j < side - 1) index.push(k, k + 1, k + side + 1, k, k + side + 1, k + side);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new Sphere(new Vector3(0.5, 0.5, 0), 0.85);
  return geometry;
}

const uniform = (value: Uniforms[string]): IUniform['value'] => typeof value === 'string' ? new Vector3(...rgb(value))
  : Array.isArray(value) ? [, , new Vector2(), new Vector3(), new Vector4()][value.length]!.fromArray(value) : value;

/** Throws if WebGL 2 is missing, so that the caller can fall back to the flat map. */
export function stage3d(options: StageOptions): Stage {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
  if (!context) throw new Error('no WebGL 2');
  const renderer = new WebGLRenderer({ canvas, context, alpha: true });
  renderer.setClearColor(0, 0); // the container's own background shows until the ground arrives
  // The map turns this into a fall back to the flat one: a phone's driver may refuse what others take.
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    throw new Error(`The ground or ribbon GLSL does not compile:\n${gl.getShaderInfoLog(fragment) || gl.getShaderInfoLog(vertex) || gl.getProgramInfoLog(program)}`);
  };
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); if (!gone) options.lost(); });

  let gone = false;
  let grid: AreaGrid | null = null;
  let makeGrid: ((ground: Sheet) => AreaGrid) | null = null;
  let lit = new Set<string>();
  const sheets: Partial<Record<'wide' | 'near', Sheet>> = {};
  const textures = new Set<Texture>();
  const blank = new DataTexture(new Uint8Array(4), 1, 1);
  const paints = new DataTexture(new Float32Array(256 * 2 * 4), 256, 2, RGBAFormat, FloatType);
  textures.add(blank).add(paints);
  const shared: Record<string, IUniform> = {
    tWide: { value: blank }, tNear: { value: blank }, uWideBox: { value: new Vector4(...WIDE) }, uNearBox: { value: new Vector4(...NEAR) },
    uNear: { value: 0 }, uFade: { value: FADE }, uScale: { value: 1 }, uDense: { value: 1 }, uSize: { value: new Vector2(1, 1) }, uTime: { value: 0 },
  };
  const own: Record<string, IUniform> = {
    tWideLand: { value: blank }, tNearLand: { value: blank }, tWideShade: { value: blank }, tNearShade: { value: blank },
    tAreas: { value: blank }, tPaints: { value: paints }, uAreaBox: { value: new Vector4(0, 0, 1, 1) }, uReach: { value: REACH },
  };
  for (const [name, value] of Object.entries(options.uniforms ?? {})) own[name] = { value: uniform(value) };
  const designer = options.ground ?? 'vec3 ground(Ground g) { return mix(vec3(.62, .68, .72), vec3(.8), g.land) * g.shade; }';
  const material = new ShaderMaterial({
    uniforms: { ...shared, ...own }, vertexShader: groundVertex, fragmentShader: groundFragment(designer),
    defines: /\.(slope|normal)\b/.test(designer) ? { SLOPES: 1 } : {},
  });

  const scene = new Scene();
  scene.matrixWorldAutoUpdate = false;
  const camera = new Camera();
  camera.matrixAutoUpdate = camera.matrixWorldAutoUpdate = false;
  const levels = DETAIL.map(tile);
  const tiles: Mesh[] = [];
  for (let x = WIDE[0]; x < WIDE[2]; x += TILE) for (let y = WIDE[1]; y < WIDE[3]; y += TILE) {
    const mesh = new Mesh(levels[0], material);
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorld.makeScale(TILE, TILE, 1).setPosition(x, y, 0);
    mesh.visible = false;
    tiles.push(mesh);
    scene.add(mesh);
  }
  const ribbons = new Map<string, Mesh<BufferGeometry, ShaderMaterial>>();

  function show(texture: Texture, at: IUniform) {
    texture.generateMipmaps = texture.minFilter === LinearMipmapLinearFilter;
    texture.needsUpdate = true;
    textures.add(texture);
    renderer.initTexture(texture);
    at.value = texture;
  }
  function picture(image: ImageBitmap, at: IUniform) {
    const texture = new Texture(image, undefined, undefined, undefined, LinearFilter, LinearMipmapLinearFilter, RedFormat, UnsignedByteType, 4);
    texture.flipY = false;
    show(texture, at);
    image.close();
  }
  async function load(name: 'wide' | 'near') {
    if (gone) return;
    const sheet = await loadSheet(name, options.height ?? standardHeight, renderer.capabilities.maxTextureSize);
    if (gone) return;
    const data = new DataTexture(sheet.data, sheet.width, sheet.height, RGBAFormat, HalfFloatType);
    data.minFilter = data.magFilter = LinearFilter;
    const [field, land, shade] = name === 'wide' ? [shared.tWide!, own.tWideLand!, own.tWideShade!] : [shared.tNear!, own.tNearLand!, own.tNearShade!];
    show(data, field);
    picture(sheet.land, land);
    picture(sheet.shade, shade);
    sheets[name] = sheet;
  }
  function placeAreas() {
    if (!makeGrid || !sheets.wide) return;
    grid = makeGrid(sheets.wide);
    const texture = new DataTexture(grid.cells, grid.width, grid.height);
    (own.tAreas!.value as Texture).dispose();
    show(texture, own.tAreas!);
    (own.uAreaBox!.value as Vector4).fromArray(grid.box);
    colourAreas();
  }
  function colourAreas() {
    const data = paints.image.data as Float32Array;
    grid?.list.forEach(({ properties, paint, soft }, i) => {
      data.set([...rgb(paint.color), paint.alpha ?? 1], i * 4);
      data.set([soft, paint.kind ?? 0, lit.has(properties.place) ? 1 : 0, 0], (256 + i) * 4);
    });
    paints.needsUpdate = true;
  }
  let nearSince = 0;
  const ready = load('wide').then(placeAreas);
  const full = ready.then(() => load('near')).then(options.redraw);

  return {
    kind: '3d', canvas, ready, full,
    resize(w, h) {
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(w, h, false);
      shared.uDense!.value = renderer.getPixelRatio();
      shared.uSize!.value.set(w, h);
    },
    heightAt(x, y) {
      if (!sheets.wide) return 0;
      const wide = read(sheets.wide, x, y, 2);
      const share = sheets.near ? nearness(x, y) * shared.uNear!.value : 0;
      return share > 0 ? wide + (read(sheets.near!, x, y, 2) - wide) * share : wide;
    },
    isLand: (x, y) => isLand(sheets.wide, sheets.near, x, y),
    setAreas(make) { makeGrid = make; placeAreas(); },
    paintAreas(paint) { if (grid) { paintGrid(grid, paint); colourAreas(); } },
    areas: () => grid,
    light(places) { lit = places; colourAreas(); },
    setUniforms(values) { for (const [name, value] of Object.entries(values)) (own[name] ?? (material.uniforms[name] = own[name] = { value: 0 })).value = uniform(value); },
    setRibbon(ribbon) {
      let mesh = ribbons.get(ribbon.id);
      if (!mesh) {
        const [ringIn, ringOut] = ringOf(options).map((color) => ({ value: new Vector3(...rgb(color)) }));
        mesh = new Mesh(new BufferGeometry(), new ShaderMaterial({
          uniforms: { ...shared, uColor: { value: new Vector4() }, uForm: { value: 0 }, uCap: { value: 0 }, uDrift: { value: 0 }, uLit: { value: 0 }, uRingIn: ringIn!, uRingOut: ringOut! },
          vertexShader: ribbonVertex, fragmentShader: ribbonFragment(options.ribbon ?? plainRibbon), transparent: true, depthTest: false, depthWrite: false, side: 2,
        }));
        mesh.frustumCulled = false;
        ribbons.set(ribbon.id, mesh);
        scene.add(mesh);
      }
      const { uniforms } = mesh.material;
      mesh.material.blending = ribbon.blend === 'add' && !ribbon.lit ? AdditiveBlending : NormalBlending;
      uniforms.uColor!.value.set(...rgb(ribbon.color), ribbon.opacity ?? 1);
      uniforms.uForm!.value = FORMS[ribbon.form ?? 'solid'];
      uniforms.uCap!.value = CAPS[ribbon.cap ?? 'round'];
      uniforms.uDrift!.value = ribbon.drift ?? 0;
      uniforms.uLit!.value = ribbon.lit ? 1 : 0;
    },
    dropRibbon(id) {
      const mesh = ribbons.get(id);
      if (!mesh) return;
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      ribbons.delete(id);
    },
    draw(eye, seconds, strips) {
      if (!sheets.wide) return false;
      if (sheets.near && shared.uNear!.value < 1) {
        nearSince ||= performance.now();
        shared.uNear!.value = Math.min(1, (performance.now() - nearSince) / FADE_IN);
        options.redraw();
      }
      const { frame, at, right, up, ahead } = eye;
      camera.matrixWorld.set(right[0], up[0], -ahead[0], at[0], right[1], up[1], -ahead[1], at[1], right[2], up[2], -ahead[2], at[2], 0, 0, 0, 1);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const [near, far] = [eye.distance * 0.1, eye.distance * 6];
      const cut = near / eye.focal;
      camera.projectionMatrix.makePerspective(-eye.cx * cut, (frame.w - eye.cx) * cut, eye.cy * cut, (eye.cy - frame.h) * cut, near, far);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      shared.uScale!.value = eye.scale;
      shared.uTime!.value = seconds;
      for (const mesh of tiles) {
        const [x, y] = [mesh.matrixWorld.elements[12]!, mesh.matrixWorld.elements[13]!];
        const [nx, ny] = [Math.max(x, Math.min(x + TILE, eye.view.x)), Math.max(y, Math.min(y + TILE, eye.view.y))];
        const steps = eye.toScreen(nx, ny).scale * TILE / STEP;
        mesh.geometry = levels[Math.max(0, DETAIL.findIndex((n) => n >= steps))] ?? levels.at(-1)!;
        if (steps > DETAIL.at(-1)!) mesh.geometry = levels.at(-1)!;
        mesh.visible = true;
      }
      if (strips) {
        for (const mesh of ribbons.values()) mesh.visible = false;
        [...strips].forEach(([id, strip], i) => {
          const mesh = ribbons.get(id)!;
          Object.assign(mesh, { visible: true, renderOrder: i + 1 });
          fill(mesh, strip);
        });
      }
      renderer.render(scene, camera);
      return true;
    },
    dispose() {
      gone = true;
      for (const id of [...ribbons.keys()]) this.dropRibbon(id);
      for (const item of [...levels, ...textures, material]) item.dispose();
      // Let go of the pictures even if somebody still holds the map.
      for (const held of Object.values({ ...shared, ...own })) held.value = null;
      textures.clear();
      grid = makeGrid = null;
      sheets.wide = sheets.near = undefined;
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

/** Put a strip into a mesh: four corners for the arrowhead, then two for each step. Every corner lies a little outside the shape, to leave
 *  room for a soft edge and for the ring round a picked ribbon. */
function fill(mesh: Mesh<BufferGeometry, ShaderMaterial>, { mid, left, right, along, half, head }: Strip): void {
  const count = 4 + mid.length * 2;
  if ((mesh.geometry.getAttribute('at')?.count ?? 0) < count) {
    mesh.geometry.dispose();
    const room = 4 + Math.ceil(mid.length * 1.3) * 2;
    const index = [0, 1, 2, 1, 3, 2];
    for (let i = 4; i + 3 < room; i += 2) index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    mesh.geometry = new BufferGeometry();
    for (const name of ['at', 'more']) mesh.geometry.setAttribute(name, new BufferAttribute(new Float32Array(room * 4), 4).setUsage(DynamicDrawUsage));
    mesh.geometry.setIndex(index);
  }
  const [at, more] = ['at', 'more'].map((name) => mesh.geometry.getAttribute(name) as BufferAttribute) as [BufferAttribute, BufferAttribute];
  const margin = RING[1] + 1.5;
  const total = along.at(-1)! + (head?.long ?? 0);
  mid.forEach(([x, y], i) => {
    const wide = 1 + margin / half[i]!;
    [left[i]!, right[i]!].forEach((edge, k) => {
      const reach = Math.hypot(edge[0] - x, edge[1] - y);
      const out = reach > 0.01 ? 1 + margin / Math.max(reach, half[i]! / 2) : 1;
      at.setXYZW(4 + i * 2 + k, x + (edge[0] - x) * out, y + (edge[1] - y) * out, along[i]!, (k ? 1 : -1) * half[i]! * wide);
      more.setXYZW(4 + i * 2 + k, half[i]!, total - along[i]!, 0, 0);
    });
  });
  for (let k = 0; k < 4; k += 1) {
    if (!head) { at.setXYZW(k, 0, 0, 0, 0); continue; }
    // From `margin` past the tip to as far behind the base, and as wide as the base with its margin all the way.
    const { tip, base, left: l, right: r, long } = head;
    const rest = k < 2 ? -margin * 2 : long + margin;
    const v = (k % 2 ? 1 : -1) * (1 + margin / head.half);
    const place = (axis: 0 | 1) => tip[axis] + (base[axis] - tip[axis]) * rest / long + (r[axis] - l[axis]) / 2 * v;
    at.setXYZW(k, place(0), place(1), total - rest, v * head.half);
    more.setXYZW(k, head.half, rest, long, head.neck);
  }
  at.needsUpdate = more.needsUpdate = true;
  mesh.geometry.setDrawRange(0, 6 * mid.length);
}
