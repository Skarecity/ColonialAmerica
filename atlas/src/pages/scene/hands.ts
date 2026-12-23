// Mouse, touch and keys on the model. One finger moving up or down is left to the page, which must still scroll on a phone.
interface Hands {
  turn(yaw: number, tilt: number): void;
  /** A factor under 1 comes closer. The place is in pixels of the stage, or null for the middle. */
  nearer(factor: number, at: { x: number; y: number } | null): boolean;
  whole(): void;
  point(at: { x: number; y: number } | null): void;
  tap(at: { x: number; y: number }): void;
}

const DEGREE = Math.PI / 180;
const TURN = 0.42 * DEGREE; // for each pixel

export function hold(stage: HTMLElement, hands: Hands): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  const down = new Map<number, { x: number; y: number }>();
  let travelled = 0;
  /** The wheel belongs to the page until the reader has pressed the model. */
  let pressed = false;
  const at = (event: MouseEvent) => {
    const box = stage.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const pair = () => {
    const [a, b] = [...down.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, wide: Math.hypot(b.x - a.x, b.y - a.y) || 1, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };

  stage.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (down.size === 0) travelled = 0;
    if (down.size === 2) return;
    pressed = true;
    down.set(event.pointerId, at(event));
    stage.setPointerCapture(event.pointerId);
  }, { signal });
  stage.addEventListener('pointermove', (event) => {
    const from = down.get(event.pointerId);
    if (!from) { if (down.size === 0 && event.pointerType !== 'touch') hands.point(at(event)); return; }
    const before = down.size === 2 ? pair() : null;
    const to = at(event);
    travelled += Math.hypot(to.x - from.x, to.y - from.y);
    down.set(event.pointerId, to);
    if (before) {
      const now = pair();
      const twist = Math.atan2(Math.sin(now.angle - before.angle), Math.cos(now.angle - before.angle));
      hands.nearer(before.wide / now.wide, now);
      hands.turn((before.x - now.x) * TURN + twist, (now.y - before.y) * TURN);
    } else if (travelled > 4) {
      hands.point(null);
      hands.turn((from.x - to.x) * TURN, event.pointerType === 'touch' ? 0 : (to.y - from.y) * TURN);
    }
  }, { signal });
  const up = (event: PointerEvent) => {
    if (!down.delete(event.pointerId)) return;
    if (event.type === 'pointerup' && down.size === 0 && travelled <= 4) hands.tap(at(event));
    // The finger that stays down must not end as a tap.
    if (down.size > 0) travelled = Infinity;
  };
  stage.addEventListener('pointerup', up, { signal });
  stage.addEventListener('pointercancel', up, { signal });
  stage.addEventListener('pointerleave', () => { if (down.size === 0) { pressed = false; hands.point(null); } }, { signal });
  // Two fingers are ours: without this the browser would scroll or enlarge the page.
  const two = (event: TouchEvent) => { if (event.touches.length > 1 && event.cancelable) event.preventDefault(); };
  stage.addEventListener('touchstart', two, { signal, passive: false });
  stage.addEventListener('touchmove', two, { signal, passive: false });

  stage.addEventListener('wheel', (event) => {
    if (!pressed && !event.ctrlKey) return;
    const lines = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
    // At the nearest and the furthest view the page scrolls again.
    if (hands.nearer(Math.exp(Math.max(-240, Math.min(240, lines)) * (event.ctrlKey ? 0.008 : 0.0018)), at(event)) || event.ctrlKey) event.preventDefault();
  }, { signal, passive: false });

  stage.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const does: Record<string, () => void> = {
      ArrowLeft: () => hands.turn(-10 * DEGREE, 0), ArrowRight: () => hands.turn(10 * DEGREE, 0),
      ArrowUp: () => hands.turn(0, 6 * DEGREE), ArrowDown: () => hands.turn(0, -6 * DEGREE),
      '+': () => hands.nearer(0.8, null), '=': () => hands.nearer(0.8, null), '-': () => hands.nearer(1.25, null), _: () => hands.nearer(1.25, null),
      0: hands.whole, Home: hands.whole,
    };
    const act = does[event.key];
    if (!act) return;
    act();
    event.preventDefault();
  }, { signal });
  return () => stop.abort();
}
