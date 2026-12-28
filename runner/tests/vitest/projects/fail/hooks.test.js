import { beforeEach, describe, expect, it, test } from 'vitest'

describe('a failing hook', () => {
  beforeEach(() => {
    throw new Error('the hook broke')
  })
  it('never runs', () => {})
})

test.each([1, 2, 3])('each %i is odd', (n) => {
  expect(n % 2).toBe(1)
})

it('times out', async () => { await new Promise(() => {}) }, 50)

it('counts assertions', () => {
  expect.assertions(2)
  expect(1).toBe(1)
})
