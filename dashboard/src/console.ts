// Every RCON command the dashboard sends makes the server log its connection thread. Those lines are noise.
const NOISE = /Thread RCON Client .* (started|shutting down)/;

export const quiet = (text: string) => text.split('\n').filter(l => !NOISE.test(l)).join('\n');

/** For a live stream: chunks end anywhere, so an unfinished line that could still become noise is held back. */
export function quietStream(send: (text: string) => void) {
  let rest = '';
  return (chunk: string) => {
    const text = rest + chunk;
    const cut = text.lastIndexOf('\n') + 1;
    const tail = text.slice(cut);
    rest = tail.includes('Thread RCON') ? tail : '';
    const out = quiet(text.slice(0, cut)) + (rest ? '' : tail);
    if (out) send(out);
  };
}
