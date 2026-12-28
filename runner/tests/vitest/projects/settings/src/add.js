export const add = (a, b) => a + b
if (import.meta.vitest) {
  const { test, expect } = import.meta.vitest
  test('in the source', () => { expect(add(1, 2)).toBe(3) })
}
