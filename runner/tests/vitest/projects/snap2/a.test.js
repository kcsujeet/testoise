import { expect, it } from 'vitest'
it('inline kept', () => { expect([1, 2]).toMatchInlineSnapshot(`
  [
    1,
    2,
  ]
`) })
it('inline old', () => {
  expect({ b: 2, a: 'one' }).toMatchInlineSnapshot(`"before"`)
})
it('inline new', () => {
  expect('two\nlines').toMatchInlineSnapshot()
})
it('in the file', () => { expect('kept').toMatchSnapshot() })
