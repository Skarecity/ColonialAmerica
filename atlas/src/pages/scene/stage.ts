// Draws the model with three. It is a file of its own that loads only when the reader asks for the model.
import {
  AmbientLight, Box3, Camera, DirectionalLight, type Material, Mesh, MeshBasicMaterial, type Object3D, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Texture,
  TextureLoader, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SceneError } from './fetch.ts';
import { hold } from './hands.ts';
import { type Bounds, type Box, boundsOf, eyeOf, frame, HOME, homeFrom, keep, middle, nearer, type Point, step, type View } from './orbit.ts';
import { isPeople, objectOf } from './sheet.ts';

const LENS = 28; // degrees, from the top of the picture to its foot
const LAG = 95; // milliseconds in which the view covers two thirds of the way it has to go
const SPOT = 1; // the layer of what is picked out while the rest is dimmed
const REACH = 6; // metres from the person who carries the label to the others shown with them
const PATIENCE = 120; // milliseconds spent on looking for a clear view before the best so far is taken
const DEGREE = Math.PI / 180;

export interface Tag { object: string; x: number; y: number }
interface Hears {
  objects: ReadonlySet<string>;
  /** The reader asked the system for less motion. */
  still(): boolean;
  tag(tag: Tag | null): void;
  /** The pointer rests on this. */
  rest(object: string): void;
  tap(object: string | null): void;
  lost(): void;
}
export interface Stage {
  /** The rows that the model shows. */
  readonly objects: ReadonlySet<string>;
  choose(object: string | null, come: boolean): void;
  turn(yaw: number, tilt: number): void;
  nearer(factor: number): void;
  whole(): void;
  dispose(): void;
}

const point = ({ x, y, z }: Vector3): Point => [x, y, z];
const boxOf = (box: Box3): Box => ({ min: point(box.min), max: point(box.max) });

/** The row of a mesh: by the name in the file of the mesh or of what holds it, and only then by the name of its form. */
function rowOf(mesh: Object3D, objects: ReadonlySet<string>): string | null {
  for (let held: Object3D | null = mesh; held; held = held.parent) {
    const row = objectOf(String(held.userData.name ?? ''), objects);
    if (row) return row;
  }
  return objectOf(mesh.name, objects);
}

function free(root: Object3D) {
  root.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    part.geometry.dispose();
    for (const material of [part.material].flat() as Material[]) {
      for (const value of Object.values(material)) if (value instanceof Texture) {
        value.dispose();
        if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) value.image.close();
      }
      material.dispose();
    }
  });
}

/** What the model is made of, and the row of each part. */
export function partsOf(model: Object3D, objects: ReadonlySet<string>): { meshes: Mesh[]; rows: Map<Object3D, string> } {
  const meshes: Mesh[] = [];
  const rows = new Map<Object3D, string>();
  model.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    // The size that a file states for a form may be wrong, and then nothing is found where the reader points. So it is measured here.
    part.geometry.computeBoundingBox();
    part.geometry.computeBoundingSphere();
    meshes.push(part);
    const row = rowOf(part, objects);
    if (row) rows.set(part, row);
  });
  return { meshes, rows };
}

/** From where most of `shapes` is seen past `others`, turning as little as possible. Of people, each one is to be seen. */
export function clearest(view: View, shapes: Mesh[], others: Mesh[], people: boolean): View {
  const spots = shapes.slice(0, 6).map((mesh) => {
    const corners = mesh.geometry.getAttribute('position');
    return [0, 1, 2, 3, 4, 5].map((i) => new Vector3().fromBufferAttribute(corners, Math.floor((i + 0.5) / 6 * corners.count)).applyMatrix4(mesh.matrixWorld));
  });
  const sight = new Raycaster();
  const eye = new Vector3();
  const free = (spot: Vector3) => {
    sight.set(eye, spot.clone().sub(eye).normalize());
    sight.far = eye.distanceTo(spot) * 0.999;
    return !others.some((mesh) => sight.intersectObject(mesh, false).length > 0);
  };
  const until = performance.now() + PATIENCE;
  let best = { view, seen: -1 };
  for (const turn of [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150]) for (const tilt of [view.tilt, Math.max(view.tilt, 55 * DEGREE)]) {
    const next = { ...view, yaw: view.yaw + turn * DEGREE, tilt };
    eye.set(...eyeOf(next));
    const shares = spots.map((some) => some.filter(free).length / some.length);
    const seen = people ? Math.min(...shares) : shares.reduce((sum, one) => sum + one, 0) / shares.length;
    if (seen > best.seen + 0.1) best = { view: next, seen };
    if (best.seen >= (people ? 0.6 : 0.5) || performance.now() > until) return best.view;
  }
  return best.view;
}

/** The pictures inside the model are read as images, not fetched: a page may be allowed to fetch nothing but its own files, and a blob is not one of them. */
const reader = () => new GLTFLoader().register((parser) => { parser.textureLoader = new TextureLoader(parser.options.manager); return { name: 'pictures as images' }; });

export async function raise(host: HTMLElement, bytes: ArrayBuffer, hears: Hears): Promise<Stage> {
  const model = await reader().parseAsync(bytes, '').then((file) => file.scene, () => { throw new SceneError('broken'); });
  model.updateMatrixWorld(true);
  const { meshes, rows } = partsOf(model, hears.objects);
  const baked = meshes.some(({ geometry }) => geometry.hasAttribute('color'));
  // Bare metal mirrors its surroundings, and there are none here: it would be black.
  for (const material of meshes.flatMap((mesh) => mesh.material)) if ('metalness' in material) material.metalness = Math.min(material.metalness as number, 0.3);
  const whole = new Box3().setFromObject(model);
  if (meshes.length === 0 || whole.isEmpty()) { free(model); throw new SceneError('broken'); }

  const canvas = document.createElement('canvas');
  let renderer: WebGLRenderer;
  try {
    const context = canvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!context) throw new Error('no WebGL 2');
    renderer = new WebGLRenderer({ canvas, context, alpha: true });
  } catch {
    free(model);
    throw new SceneError('webgl');
  }
  renderer.setClearColor(0, 0);
  renderer.autoClear = false;
  host.append(canvas);

  const style = getComputedStyle(host);
  const colour = (name: string) => style.getPropertyValue(name).trim() || '#2a1a22';
  const scene = new Scene();
  // One warm lamp, low on the left of the first view. It belongs to the table, so its light stays where it is while the reader goes round.
  const lamp = new DirectionalLight('#ffd9ab', baked ? 1.1 : 3);
  lamp.position.set(-0.8, 0.5, 0.34).applyAxisAngle(new Vector3(0, 1, 0), HOME.yaw);
  const air = new AmbientLight('#eadfe6', baked ? 2.5 : 1.15);
  for (const light of [lamp, air]) light.layers.enable(SPOT);
  scene.add(model, lamp, air);
  const camera = new PerspectiveCamera(LENS);
  const veil = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial({ color: colour('--cut'), transparent: true, opacity: 0.6, depthTest: false, depthWrite: false }));
  veil.frustumCulled = false;
  const front = new Camera();

  const box = boxOf(whole);
  let size = { w: 1, h: 1 };
  let bounds: Bounds = boundsOf(box, 1, 1);
  let goal: View = bounds.home;
  let now: View = goal;
  let chosen: string | null = null;
  let over: { x: number; y: number } | null = null;
  let looked = true;
  let resting = 0;
  let restingOn: string | null = null;
  let waiting = 0;
  let last = 0;
  let gone = false;

  const redraw = () => { if (!waiting && !gone) waiting = requestAnimationFrame(draw); };
  const ray = new Raycaster();
  const aim = (at: { x: number; y: number }) => { ray.setFromCamera(new Vector2(at.x / size.w * 2 - 1, 1 - at.y / size.h * 2), camera); return ray.intersectObjects(meshes, false)[0]; };
  const seenAt = (at: { x: number; y: number }) => { const hit = aim(at); return hit ? rows.get(hit.object) ?? null : null; };

  function place(view: View, eye: PerspectiveCamera) {
    eye.position.set(...eyeOf(view));
    eye.lookAt(...view.at);
    eye.near = Math.max(view.far * 0.02, bounds.near * 0.05);
    eye.far = view.far + bounds.far * 2;
    eye.aspect = size.w / size.h;
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
  }
  /** The place on the screen just over what was chosen: over the copy nearest to the middle of them all. */
  function headOf(object: string): Tag | null {
    const at = new Vector3(...headOfRow(object)).project(camera);
    return Math.abs(at.x) > 1 || Math.abs(at.y) > 1 || at.z > 1 ? null : { object, x: (at.x + 1) / 2 * size.w, y: (1 - at.y) / 2 * size.h };
  }
  const own = (object: string) => meshes.filter((mesh) => rows.get(mesh) === object);
  /** What the view comes to. People stand far apart: it comes to those by the label, near enough to see them at their work. */
  function group(object: string): Mesh[] {
    if (!isPeople(object)) return own(object);
    const head = new Vector3(...headOfRow(object));
    return own(object).filter((mesh) => new Box3().setFromObject(mesh).distanceToPoint(head) < REACH);
  }
  /** The ground goes from side to side. It hides nothing from above, though the foot of a plant stands in it. */
  const across = whole.getSize(new Vector3()).multiplyScalar(0.9);
  const ground = meshes.filter((mesh) => { const { x, z } = new Box3().setFromObject(mesh).getSize(new Vector3()); return x > across.x && z > across.z; });
  const heads = new Map<string, Point>();
  function headOfRow(object: string): Point {
    let head = heads.get(object);
    if (!head) {
      const all = own(object).map((mesh) => new Box3().setFromObject(mesh));
      const centre = all.reduce((sum, one) => sum.union(one), new Box3()).getCenter(new Vector3());
      const off = (one: Box3) => one.getCenter(new Vector3()).distanceToSquared(centre);
      const nearest = all.reduce((best, one) => (off(one) < off(best) ? one : best));
      const [x, , z] = middle(boxOf(nearest));
      head = [x, nearest.max.y, z];
      heads.set(object, head);
    }
    return head;
  }

  function rest(object: string | null) {
    if (object === restingOn) return;
    restingOn = object;
    clearTimeout(resting);
    if (object) resting = window.setTimeout(() => hears.rest(object), 220);
  }
  function draw(time: number) {
    waiting = 0;
    const part = hears.still() ? 1 : 1 - Math.exp(-Math.min(60, last ? time - last : 16) / LAG);
    now = step(now, goal, part);
    last = now === goal ? 0 : time;
    place(now, camera);
    renderer.clear();
    camera.layers.set(0);
    renderer.render(scene, camera);
    if (chosen) {
      renderer.render(veil, front);
      camera.layers.set(SPOT);
      renderer.render(scene, camera);
    }
    if (over && !looked && now === goal) {
      const object = seenAt(over);
      host.toggleAttribute('data-over', object !== null);
      rest(object);
      hears.tag(object ? { object, ...over } : chosen ? headOf(chosen) : null);
      looked = true;
    } else if (!over) hears.tag(chosen ? headOf(chosen) : null);
    if (now !== goal) redraw();
  }
  const go = (view: View) => { goal = keep(view, bounds); looked = false; redraw(); };

  const letGo = hold(host, {
    turn: (yaw, tilt) => go({ ...goal, yaw: goal.yaw + yaw, tilt: goal.tilt + tilt }),
    nearer(factor, at) {
      const hit = at && factor < 1 ? aim(at)?.point : undefined;
      const next = nearer(goal, factor, bounds, hit ? point(hit) : null);
      const moved = Math.abs(next.far - goal.far) > goal.far * 1e-3;
      go(next);
      return moved;
    },
    whole: () => go(homeFrom(goal, bounds)),
    point(at) {
      over = at;
      looked = false;
      if (!at) { rest(null); host.removeAttribute('data-over'); }
      redraw();
    },
    tap: (at) => hears.tap(seenAt(at)),
  });

  function measure() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    const first = size.w === 1;
    size = { w, h };
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    const high = Math.tan(LENS * DEGREE / 2);
    const before = bounds.home.far;
    bounds = boundsOf(box, high * w / h, high);
    if (first) now = goal = bounds.home;
    else { const same = (view: View) => keep({ ...view, far: view.far * bounds.home.far / before }, bounds); goal = same(goal); now = same(now); }
    looked = false;
    redraw();
  }
  const watch = new ResizeObserver(measure);
  watch.observe(host);
  measure();
  const lost = (event: Event) => { event.preventDefault(); if (!gone) hears.lost(); };
  canvas.addEventListener('webglcontextlost', lost);

  return {
    objects: new Set(rows.values()),
    choose(object, come) {
      for (const mesh of meshes) if (rows.get(mesh) === object) mesh.layers.enable(SPOT); else mesh.layers.disable(SPOT);
      chosen = object && own(object).length > 0 ? object : null;
      if (chosen && come) {
        over = null;
        const people = isPeople(chosen);
        const near = group(chosen);
        const around = boxOf(near.reduce((sum, mesh) => sum.expandByObject(mesh), new Box3()));
        const high = Math.tan(LENS * DEGREE / 2);
        const close = frame(around, goal.yaw, Math.max(goal.tilt, 24 * DEGREE), high * size.w / size.h, high);
        const view = keep({ ...close, at: middle(around), far: close.far * (people ? 1.25 : 2) }, bounds);
        go(clearest(view, near, meshes.filter((mesh) => rows.get(mesh) !== chosen && !ground.includes(mesh)), people));
      }
      redraw();
    },
    turn: (yaw, tilt) => go({ ...goal, yaw: goal.yaw + yaw, tilt: goal.tilt + tilt }),
    nearer: (factor) => go(nearer(goal, factor, bounds)),
    whole: () => go(homeFrom(goal, bounds)),
    dispose() {
      gone = true;
      cancelAnimationFrame(waiting);
      clearTimeout(resting);
      letGo();
      watch.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      free(model);
      free(veil);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
