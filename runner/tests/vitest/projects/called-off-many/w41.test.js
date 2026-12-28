import fs from 'node:fs'
import { test } from 'vitest'
test('takes a while', () => { fs.writeFileSync('started', ''); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500) })
