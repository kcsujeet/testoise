# A spy on a module's namespace, in a file that also mocks: a name the file imports from that module hands out the spy.
cat > m.ts <<'E'
export const greet = () => 'real'
E
cat > other.ts <<'E'
export const n = 1
E
cat > a.test.ts <<'E'
import {test, expect, jest} from 'bun:test'
import {greet} from './m'
import * as ns from './m'
import {n} from './other'
jest.mock('./other', () => ({n: 2}))
const call = () => greet()
test('spied', () => {
  const spy = jest.spyOn(ns, 'greet').mockReturnValue('spy')
  expect([call(), n]).toEqual(['spy', 2])
  expect(spy).toHaveBeenCalledTimes(1)
  spy.mockRestore()
  expect(call()).toBe('real')
})
E
