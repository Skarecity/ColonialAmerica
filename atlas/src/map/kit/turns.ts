/** Milliseconds that a long job works before it lets the browser draw and answer the hand. */
const TURN = 8;

/** Does one long job at a time, a short turn after another. A new job takes the place of the one before. */
export function turns() {
  let job: Iterator<unknown> | null = null;
  let [timer, number] = [0, 0];
  // A message to itself comes back after whatever else waits, and sooner than a timer would.
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }) => { if (data === number) go(); };
  function go() {
    const mine = job;
    for (const until = performance.now() + TURN; mine && job === mine && performance.now() < until;) if (mine.next().done && job === mine) job = null;
    if (job && job === mine) port2.postMessage(number);
  }
  return {
    /** Begin after `wait` milliseconds. */
    start(next: Iterator<unknown>, wait = 0) { clearTimeout(timer); job = next; number += 1; timer = window.setTimeout(go, wait); },
    stop() { clearTimeout(timer); job = null; number += 1; },
    /** Whether something is being done or waits to be done. */
    get busy() { return job !== null; },
    dispose() { this.stop(); port1.close(); },
  };
}
