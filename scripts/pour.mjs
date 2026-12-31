// Writes a large file from the web to the output, in order, while eight connections bring its parts.
// One connection gets a part of the speed that a machine has, and sometimes hangs: then only that
// part is asked for again.
// usage: URL=<address> node pour.mjs | …     the address is not in the arguments, for it is a key
import { once } from 'node:events';

const url = process.env.URL;
const PART = Number(process.env.PART ?? 16 * 1024 * 1024);
const LINES = 8;

async function part(n) {
  for (let attempt = 1; ; attempt++) {
    try {
      const from = n * PART;
      const res = await fetch(url, {
        headers: { Range: `bytes=${from}-${from + PART - 1}` },
        signal: AbortSignal.timeout(15_000 * attempt),
      });
      const size = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]);
      if (res.status !== 206 || !size) throw new Error(`answer ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length !== Math.min(PART, size - from)) throw new Error('cut short');
      return { bytes, size };
    } catch (error) {
      if (attempt === 5) throw error;
      console.error(`part ${n} again: ${error.message}`);
    }
  }
}

const first = await part(0);
const parts = Math.ceil(first.size / PART);
const coming = [Promise.resolve(first)];
let asked = 1;
for (let n = 0; n < parts; n++) {
  while (asked < parts && asked < n + LINES) {
    const next = part(asked++);
    // Its turn may come later than its failure.
    next.catch(() => {});
    coming.push(next);
  }
  const { bytes } = await coming.shift();
  if (!process.stdout.write(bytes)) await once(process.stdout, 'drain');
}
