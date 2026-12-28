import { describe, expect, it } from 'vitest'

describe('values', () => {
  it('toBe', () => {
    const answer = 41
    expect(answer).toBe(42)
  })
  it('toEqual objects', () => {
    expect({ a: 1, b: [1, 2, 3], c: { d: 'x' } }).toEqual({ a: 1, b: [1, 2, 4], c: { d: 'y' } })
  })
  it('toStrictEqual', () => { expect([1, undefined]).toStrictEqual([1]) })
  it('toContain', () => {
    expect('hello world').toContain('there')
  })
  it('long strings', () => {
    expect('line one\nline two\nline three').toBe('line one\nline 2\nline three')
  })
  it('a message of its own', () => {
    expect(false, 'the flag should be on').toBe(true)
  })
  it('toHaveLength', () => { expect([1]).toHaveLength(2) })
  it('toMatchObject', () => {
    expect({ name: 'Ada', age: 36, tags: [] }).toMatchObject({ age: 37 })
  })
})

it('a test written as an expression', () => expect(1 + 1).toBe(3))
