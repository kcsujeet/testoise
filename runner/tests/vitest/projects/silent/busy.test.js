import { execSync } from 'node:child_process'
import { expect, test } from 'vitest'
test('computes', () => { const until = Date.now() + 5000; let n = 0; while (Date.now() < until) n++; expect(n).toBeGreaterThan(1) }, 20000)
