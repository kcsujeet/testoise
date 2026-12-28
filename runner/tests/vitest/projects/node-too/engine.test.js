import { expect, test } from 'vitest'

// V8's words for the commonest mistake: true under Node, not on this runner's engine.
test('expects the words of V8', () => expect(() => { const a = null; a.x }).toThrow('Cannot read properties of null'))
test('beside it', () => expect(1).toBe(1))
