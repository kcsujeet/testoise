import { describe, expect, it } from 'vitest'
import { divide, load, total } from './src/math.js'

describe('errors from the source', () => {
  it('a thrown error', () => {
    expect(divide(1, 0)).toBe(1)
  })
  it('an async error', async () => {
    await load(7)
  })
  it('a TypeError in a callback', () => {
    total([{ price: 1 }, null])
  })
  it('toThrow with another message', () => {
    expect(() => divide(1, 0)).toThrow('negative')
  })
  it('did not throw', () => { expect(() => divide(1, 1)).toThrow() })
  it('rejects', async () => {
    await expect(load(8)).rejects.toThrow('other')
  })
  it('resolves', async () => { await expect(Promise.resolve(1)).resolves.toBe(2) })
  it('a cause', () => {
    throw new Error('outer', { cause: new Error('inner') })
  })
  it('a thrown string', () => { throw 'plain text' })
})
