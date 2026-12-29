# A spy on a module's namespace, in a file that also mocks: a name the file imports from that module hands out the spy,
# and the file's mocks are still in place before that module loads.
cat > n.ts <<'E'
export const n = 1
E
cat > m.ts <<'E'
import {n} from './n'
export const at = n
export const greet = () => 'real'
E
cat > a.test.ts <<'E'
import {test, expect, jest} from 'bun:test'
import {greet, at} from './m'
import * as ns from './m'
jest.mock('./n', () => ({n: 2}))
const call = () => greet()
test('spied', () => {
  const spy = jest.spyOn(ns, 'greet').mockReturnValue('spy')
  expect([call(), at]).toEqual(['spy', 2])
  expect(spy).toHaveBeenCalledTimes(1)
  spy.mockRestore()
  expect(call()).toBe('real')
})
test('restored with all the others', () => {
  jest.spyOn(ns, 'greet').mockReturnValue('spy')
  jest.restoreAllMocks()
  expect(call()).toBe('real')
})
E
cat > b.test.ts <<'E'
import {test, expect, jest, beforeEach} from 'bun:test'
import * as ns from './m'
const call = () => ns.greet()
let first: any
beforeEach(() => { jest.spyOn(ns, 'greet').mockReturnValue('spy') })
test('spied', () => { first = ns.greet; expect(call()).toBe('spy') })
test('a second spy is the first', () => { expect(ns.greet === first).toBe(true) })
test('one restore gives the real one back', () => { (ns.greet as any).mockRestore(); expect(call()).toBe('real') })
test('spied again', () => { expect(call()).toBe('spy') })
test('reset', () => { jest.resetAllMocks(); expect(call()).toBe(undefined) })
test('after a reset', () => { expect(call()).toBe('spy'); jest.restoreAllMocks(); expect(call()).toBe('real') })
test('last', () => { expect(call()).toBe('spy') })
test('a name is not an accessor', () => { expect(() => jest.spyOn(ns, 'greet', 'get')).toThrow('Cannot spy on the getter of the `greet` export') })
E
