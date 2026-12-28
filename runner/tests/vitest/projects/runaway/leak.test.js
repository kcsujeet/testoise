import { test } from 'vitest'
// Runs away in our runner only, and ends by itself at 3 GB should nothing stop it. With pauses: the guard looks every 0.2 s, and a fast machine fills 3 GB in less.
test('holds more and more', () => { const held = []; while (process.versions.bun && held.length < 300) { held.push(new Uint8Array(1e7).fill(1)); if (held.length % 10 === 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30) } })
