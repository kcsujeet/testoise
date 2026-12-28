import { execSync } from 'node:child_process'
import { expect, test } from 'vitest'
test('waits for a program', () => { execSync('sleep 5') }, 20000)
