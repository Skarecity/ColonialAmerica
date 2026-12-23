import type { Eye, View } from './view.ts';

interface Hands {
  /** The view being moved towards, and the camera that goes with it. Call `take` to end any flight, change `goal`, then call `moved`,
   *  which keeps it in bounds. */
  eye(): Eye; goal: View; take(): void; moved(): void; home(): void;
  point(x: number, y: number, touch: boolean): void; tap(x: number, y: number, touch: boolean): void; leave(): void;
}

/** Drag to pan, wheel or pinch to zoom about the pointer, twist two fingers to turn, right-drag or Shift-drag to turn and tilt.
 *  With the map focused: arrows pan, + and - zoom, Shift and arrows turn and tilt, 0 goes back to the start. */
export function controls(element: HTMLElement, hands: Hands): () => void {
  const { goal } = hands;
  const down = new Map<number, { x: number; y: number }>();
  let travelled = 0;
  let glide = { x: 0, y: 0, time: 0 };
  const stop = new AbortController();
  const at = (event: MouseEvent) => {
    const box = element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  function pan(from: { x: number; y: number }, to: { x: number; y: number }) {
    const eye = hands.eye();
    const [a, b] = [eye.toGround(from.x, from.y), eye.toGround(to.x, to.y)];
    if (!a || !b) return;
    goal.x += a[0] - b[0];
    goal.y += a[1] - b[1];
  }
  /** Zoom by a factor, keeping the ground under a pixel where it is. */
  function zoom(factor: number, x: number, y: number) {
    const [before, point] = [goal.width, hands.eye().toGround(x, y)];
    goal.width *= factor;
    hands.moved();
    const real = goal.width / before;
    if (point && real !== 1) {
      goal.x = point[0] + (goal.x - point[0]) * real;
      goal.y = point[1] + (goal.y - point[1]) * real;
      hands.moved();
    }
  }
  const pair = () => {
    const [a, b] = [...down.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(b.x - a.x, b.y - a.y), angle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI };
  };

  const on = <K extends keyof HTMLElementEventMap>(type: K, act: (event: HTMLElementEventMap[K]) => void) =>
    element.addEventListener(type, act, { signal: stop.signal, passive: false });
  on('contextmenu', (event) => event.preventDefault());
  on('wheel', (event) => {
    event.preventDefault();
    hands.take();
    const { x, y } = at(event);
    const lines = event.deltaMode === 1 ? 18 : 1;
    zoom(Math.exp(Math.max(-120, Math.min(120, event.deltaY * lines)) * (event.ctrlKey ? 0.008 : 0.0022)), x, y);
  });
  on('pointerdown', (event) => {
    hands.take();
    if (down.size === 0) travelled = 0;
    down.set(event.pointerId, at(event));
    element.setPointerCapture(event.pointerId);
    glide = { x: 0, y: 0, time: 0 };
  });
  on('pointermove', (event) => {
    const to = at(event);
    const from = down.get(event.pointerId);
    if (!from) { if (event.pointerType !== 'touch') hands.point(to.x, to.y, false); return; }
    const before = down.size === 2 ? pair() : null;
    down.set(event.pointerId, to);
    travelled += Math.hypot(to.x - from.x, to.y - from.y);
    if (travelled < 5) return;
    if (before) {
      const now = pair();
      const turned = ((now.angle - before.angle + 540) % 360) - 180;
      if (now.apart > 10 && before.apart > 10) zoom(before.apart / now.apart, now.x, now.y);
      goal.bearing -= turned;
      pan(before, now);
    } else if (event.buttons === 2 || event.shiftKey || event.ctrlKey) {
      goal.bearing += (to.x - from.x) * 0.15;
      goal.tilt -= (to.y - from.y) * 0.15;
    } else {
      pan(from, to);
      const span = Math.max(1, event.timeStamp - glide.time);
      glide = { x: (to.x - from.x) / span, y: (to.y - from.y) / span, time: event.timeStamp };
    }
    hands.moved();
  });
  const up = (event: PointerEvent) => {
    const last = down.get(event.pointerId);
    if (!down.delete(event.pointerId) || !last || down.size) return;
    if (event.type === 'pointerup' && travelled < 5) hands.tap(last.x, last.y, event.pointerType === 'touch');
    else if (event.timeStamp - glide.time < 60 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pan(last, { x: last.x + glide.x * 110, y: last.y + glide.y * 110 });
      hands.moved();
    }
  };
  on('pointerup', up);
  on('pointercancel', up);
  on('pointerleave', (event) => { if (event.pointerType !== 'touch') hands.leave(); });
  on('keydown', (event) => {
    if (event.target !== element || event.altKey || event.metaKey || event.ctrlKey) return;
    if (!/^(Arrow(Left|Right|Up|Down)|[-_+=0]|Home)$/.test(event.key)) return;
    event.preventDefault();
    hands.take();
    const { frame, cx, cy } = hands.eye();
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const arrow = arrows[event.key];
    if (arrow && event.shiftKey) {
      goal.bearing += arrow[0] * 5;
      goal.tilt -= arrow[1] * 5;
    } else if (arrow) pan({ x: cx + arrow[0] * frame.w * 0.12, y: cy + arrow[1] * frame.h * 0.12 }, { x: cx, y: cy });
    else if (event.key === '+' || event.key === '=') zoom(0.75, cx, cy);
    else if (event.key === '-' || event.key === '_') zoom(1 / 0.75, cx, cy);
    else hands.home();
    hands.moved();
  });
  return () => stop.abort();
}
