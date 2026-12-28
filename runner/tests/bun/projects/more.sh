mkdir -p src __snapshots__
printf '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}\n' > tsconfig.json
cat > src/dep.ts <<'X'
export const name = () => 'real'
export const twice = (n: number) => n * 2
export default 'D'
X
cat > src/user.ts <<'X'
import d, { name, twice } from './dep'
export const use = () => `${name()} ${twice(2)} ${d}`
X
printf 'A=base\nB=b\n' > .env; printf 'A=testenv\n' > .env.test; printf 'C=local\n' > .env.local
cat > setup.ts <<'X'
import { beforeEach, afterAll } from 'bun:test'
;(globalThis as any).fromSetup = 1
beforeEach(() => {})
X
printf '[test]\npreload = ["./setup.ts"]\npathIgnorePatterns = ["ignored/**"]\n' > bunfig.toml
mkdir ignored; echo "throw 1" > ignored/x.test.ts
cat > mock.test.ts <<'X'
import { test, expect, mock, jest } from 'bun:test'
import { use } from '@/user'
test('before', () => { expect(use()).toBe('real 4 D') })
test('mocked', () => { mock.module('@/dep', () => ({ name: () => 'fake', twice: (n: number) => n, default: 'F' })); expect(use()).toBe('fake 2 F') })
X
cat > spy.test.ts <<'X'
import { test, expect, spyOn, jest, afterEach } from 'bun:test'
import * as dep from './src/dep'
import { use } from './src/user'
test('spy', () => { const s = spyOn(dep, 'name').mockReturnValue('spied'); expect(use()).toBe('spied 4 D'); expect(s).toHaveBeenCalledTimes(1); s.mockRestore(); expect(use()).toBe('real 4 D') })
test('spy all restored', () => { spyOn(dep, 'twice').mockImplementation(() => 0); expect(use()).toBe('real 0 D'); jest.restoreAllMocks(); expect(use()).toBe('real 4 D') })
X
cat > misc.test.ts <<'X'
import { test, expect, jest, setSystemTime, describe, beforeAll, afterAll } from 'bun:test'
import.meta.dir
const top = await Promise.resolve(1)
test('env', () => { console.log(process.env.A, process.env.B, process.env.C, process.env.NODE_ENV, process.env.TZ, top, (globalThis as any).fromSetup, import.meta.file) })
test('timers', () => { jest.useFakeTimers(); let n = 0; setTimeout(() => n++, 1000); jest.advanceTimersByTime(1000); expect(n).toBe(1); jest.useRealTimers() })
test('time', () => { setSystemTime(new Date('2020-01-01T00:00:00Z')); expect(new Date().getFullYear()).toBe(2020); setSystemTime() })
test('assertions', () => { expect.assertions(2); expect(1).toBe(1) })
test('has', () => { expect.hasAssertions() })
test('slow', async () => { await new Promise(() => {}) }, 30)
describe('broken', () => { beforeAll(() => { throw new Error('no') }); test('x', () => {}) })
describe('after', () => { afterAll(() => { throw new Error('late') }); test('y', () => {}) })
X
cat > snap.test.ts <<'X'
import { test, expect } from 'bun:test'
test('kept', () => { expect({ a: [1, 'two', true, null], m: new Map([[1, 2]]), s: new Set([3]), f() {}, d: new Date(0), n: -0, u: undefined }).toMatchSnapshot() })
test('changed', () => { expect('new value').toMatchSnapshot() })
test('fresh', () => { expect([]).toMatchSnapshot(); expect({}).toMatchSnapshot('hint'); expect('multi\nline `tick` ${x}').toMatchSnapshot() })
test('inline', () => { expect({ a: 1 }).toMatchInlineSnapshot(); expect('s').toMatchInlineSnapshot(`"s"`); expect(() => { throw new Error('bang') }).toThrowErrorMatchingInlineSnapshot() })
test('throws', () => { expect(() => { throw new Error('bang') }).toThrowErrorMatchingSnapshot() })
X
printf '// Bun Snapshot v1, https://bun.sh/docs/test/snapshots\n\nexports[`changed 1`] = `"old value"`;\n\nexports[`gone 1`] = `1`;\n' > __snapshots__/snap.test.ts.snap
