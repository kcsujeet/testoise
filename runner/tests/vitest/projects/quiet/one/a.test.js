import { describe, expect, it } from 'vitest'
const wait = () => new Promise((done) => setTimeout(done, 350))
describe('outer', () => {
  it('quick', () => { expect(1).toBe(1) })
  describe('inner', () => {
    it('slow', async () => { await wait() })
    it.skip('left out', () => {})
  })
})
it.todo('later')
it.fails('fails as it should', () => { expect(1).toBe(2) })
let tries = 0
it('flaky and slow', { retry: 1 }, async () => { await wait(); expect(++tries).toBe(2) })
it('left out while running', (c) => { c.skip() })
