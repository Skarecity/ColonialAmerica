// Fetches the model, and says in plain words what went wrong when something does.

/** Why the scene cannot be drawn: no WebGL 2, no such file, no answer, a file we cannot read, or a drawing the browser gave up. */
export type Failure = 'webgl' | 'missing' | 'network' | 'broken' | 'lost';
export class SceneError extends Error {
  readonly why: Failure;
  constructor(why: Failure) { super(why); this.why = why; }
}
export const failureOf = (error: unknown): Failure => (error instanceof SceneError ? error.why : 'broken');

const SAID: Record<Failure, string> = {
  webgl: 'This browser cannot draw the model.',
  missing: 'The model is not here at the moment.',
  network: 'The model did not arrive. The connection may have dropped.',
  broken: 'The model could not be opened.',
  lost: 'The browser stopped drawing the model.',
};
/** What is left to the reader depends on whether the picture came. */
export const sayFailure = (why: Failure, picture: boolean): string =>
  `${SAID[why]} ${picture ? 'The picture stays, and everything' : 'Everything'} in the scene is described here.`;
export const canRetry = (why: Failure): boolean => why !== 'webgl';

/** The share of the file that has come, or null where it cannot be told: a packed file counts its bytes otherwise. */
export function share(got: number, headers: Headers): number | null {
  const all = Number(headers.get('content-length'));
  return !headers.get('content-encoding') && all > 0 && got <= all ? got / all : null;
}

type Get = (address: string, options: { signal: AbortSignal }) => Promise<Response>;
export async function fetchModel(address: string, signal: AbortSignal, came: (share: number | null) => void, get: Get = fetch): Promise<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  let got = 0;
  try {
    const answer = await get(address, { signal });
    if (!answer.ok || !answer.body) throw new SceneError('missing');
    const reader = answer.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      parts.push(part.value);
      got += part.value.length;
      came(share(got, answer.headers));
    }
  } catch (error) {
    throw error instanceof SceneError ? error : new SceneError('network');
  }
  const bytes = new Uint8Array(got);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  // Many servers answer a missing file with a page of their own: a model always begins with these four letters.
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== 'glTF') throw new SceneError('missing');
  return bytes.buffer;
}

/** Asked before anything is fetched, so that a browser without WebGL 2 loads nothing for nothing. */
export function canDraw(): boolean {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return context !== null;
  } catch {
    return false;
  }
}
