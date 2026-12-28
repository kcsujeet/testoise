import { expect, test } from 'vitest'
test('no import', () => { expect(typeof process.pid).toBe('number') })
