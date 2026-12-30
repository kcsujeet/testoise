#!/bin/bash
# jest.sh <runner/bun>: what a project that has a jest.config can count on, as under Jest. Every test here has to pass in
# the program, without `bun test`'s help; without the jest.config the same ones fail, but for those `bun test` also passes.
front=$1; T=$(cd "$(mktemp -d)" && pwd -P); trap 'rm -rf "$T"' EXIT; cd "$T" || exit 1
mkdir -p node_modules/pkg node_modules/late __mocks__ node_modules/scheduler/cjs
echo '{"name":"scheduler","version":"0.0.0"}' > node_modules/scheduler/package.json
echo '"use strict"; exports.timers = [typeof setImmediate, typeof MessageChannel]' > node_modules/scheduler/cjs/scheduler.development.js
echo '{"name":"pkg","main":"index.js"}' > node_modules/pkg/package.json
echo '{"name":"late","main":"index.js"}' > node_modules/late/package.json
echo "exports.late = 1" > node_modules/late/index.js
echo "exports.of = () => 'real'" > node_modules/pkg/index.js
echo "module.exports = {of: () => 'by hand'}" > __mocks__/pkg.js
cat > m.ts <<'T'
export const limit = 1
export const read = () => limit
export const greet = () => 'real'
export const lazy = () => import('./other')
T
echo "export const other = 1" > other.ts
cat > a.test.ts <<'T'
import {test, expect, jest, mock} from 'bun:test'
import {of} from 'pkg'
import * as ns from './m'
import * as scheduler from './node_modules/scheduler/cjs/scheduler.development.js'
const held = jest.fn(() => 1)
test('a package mock in __mocks__ is used without being asked for', () => expect(of()).toBe('by hand'))
test('a name of a module takes a write', () => { jest.mocked(ns as any).limit = 2; expect(ns.read).toBeDefined(); expect(ns.limit).toBe(2) })
test('a getter is spied on', () => { jest.spyOn(ns, 'limit', 'get').mockReturnValue(3); expect(ns.limit).toBe(3) })
test('restoring all leaves the mocks', () => { held(); jest.restoreAllMocks(); expect(held()).toBe(1) })
test('a replaced property is put back', () => { const o = {a: 1}; jest.replaceProperty(o, 'a', 2); expect(o.a).toBe(2); jest.restoreAllMocks(); expect(o.a).toBe(1) })
test('a thenable that is no promise is not waited for', async () => { let done = false; await expect({then: () => {}}).rejects.toThrow(); done = true; expect(done).toBe(true) })
test('clearing the timers puts the clock back', () => {
  jest.useFakeTimers(); const at = [performance.now(), Date.now()]
  jest.advanceTimersByTime(500); jest.clearAllTimers()
  expect([performance.now(), Date.now()]).toEqual(at); jest.useRealTimers()
})
test('a spy on a timer stays when the timers are cleared', () => {
  jest.useFakeTimers(); const at = Date.now(); jest.spyOn(globalThis, 'setTimeout')
  jest.advanceTimersByTime(500); jest.clearAllTimers()
  let ran = false; setTimeout(() => (ran = true), 10); jest.advanceTimersByTime(10)
  expect(setTimeout).toHaveBeenCalledTimes(1); expect(ran).toBe(true); expect(Date.now()).toBe(at + 10)
  jest.restoreAllMocks(); jest.useRealTimers()
})
test('timers moved while not faked', () => { jest.runOnlyPendingTimers() })
test('faked timers move', () => {
  jest.useFakeTimers(); let ran = false; setTimeout(() => (ran = true), 10); jest.advanceTimersByTime(10)
  expect(ran).toBe(true); jest.useRealTimers()
})
test('errors are equal by message', () => expect(new Error('a', {cause: 1})).toEqual(new Error('a')))
test('a relative request keeps its address', () => expect(new Request('/x').url).toBe('/x'))
test.each([1, [2, 3]])('a row among others is one argument %#', (row, ...rest) => expect(rest.filter((r) => typeof r !== 'function')).toEqual([]))
test('an import() waits no turn of the loop', async () => {
  const name = 'index'; let turned = false; setImmediate(() => (turned = true)); await import(`late/${name}.js`); expect(turned).toBe(false)
})
test('jest.mock inside a test leaves what is imported', () => { jest.mock('./m', () => ({greet: () => 'mocked'})); expect(ns.greet()).toBe('real') })
test('a function names what it imports', () => expect(String(ns.lazy)).toContain('require("./other")'))
test('the scheduler sees neither', () => expect(scheduler.timers).toEqual(['undefined', 'undefined']))
T
run() { TESTOISE_NO_RECHECK=1 bun --no-env-file --no-install "$front/cli.ts" > "$1" 2>&1; }
run plain.log
echo '{}' > jest.config.json
run out.log
if grep -q "^ 18 pass" out.log && grep -q "^ 0 fail" out.log && ! grep -q "^ 0 fail" plain.log; then echo "ok   as under Jest"
else echo "FAIL as under Jest"; cat out.log; grep "^(pass)\|^ *[0-9]* [pf]a" plain.log; exit 1; fi
