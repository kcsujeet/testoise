import { describe, expect, it } from 'vitest'
describe('arithmetic', () => {
  it('adds', () => { expect(1 + 1).toBe(2) })
  it('multiplies', () => { expect(2 * 3).toBe(6) })
  it.skip('divides', () => {})
})
