import { execSync } from 'node:child_process'
import { expect, test } from 'vitest'
test('hangs', () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000) }, 20000)
