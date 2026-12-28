import { describe, expect, it } from 'vitest'
console.log('while the file loads')
describe('talk', () => {
  it('logs', () => { console.log('hello', { a: 1 }); console.warn('careful') })
  it('errors and fails', () => { console.error('bad thing'); expect(1).toBe(2) })
})
