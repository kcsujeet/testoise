import { expect, it } from 'vitest'
it('new one', () => { expect({ id: 1, name: 'x', list: [1, 2] }).toMatchSnapshot() })
it('outdated', () => { expect('now').toMatchSnapshot() })
it('inline new', () => {
  expect({ b: 2, a: 'one' }).toMatchInlineSnapshot()
})
