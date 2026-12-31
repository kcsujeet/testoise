# A mocked package: an ES entry that passes a CommonJS module on whole keeps all its names, for the test and for another
# package that loads it; `require` gets the file `require` names, as under `bun test`; a `jest.mock` made after the
# module has loaded changes only what it names.
mkdir -p node_modules/both node_modules/user
echo '{"name":"both","exports":{"import":"./index.mjs","require":"./index.js"}}' > node_modules/both/package.json
echo 'exports.a = "a"; exports.b = "b"; exports.hello = function () { return "hello" }' > node_modules/both/index.js
echo 'export * from "./index.js"' > node_modules/both/index.mjs
echo '{"name":"user","main":"index.js"}' > node_modules/user/package.json
echo 'const both = require("both"); exports.say = () => both.hello() + both.a' > node_modules/user/index.js
echo '{"name":"p"}' > package.json
# (A set-up file that mocks a package before anything has loaded it.)
mkdir -p node_modules/early
echo '{"name":"early","type":"module","main":"i.js"}' > node_modules/early/package.json
echo 'export const one = 1; export const two = 2' > node_modules/early/i.js
printf '[test]\npreload = ["./setup.ts"]\n' > bunfig.toml
printf 'import {jest} from "bun:test"\njest.mock("early", () => ({ ...jest.requireActual("early") }))\nimport "early"\n' > setup.ts
cat > d.test.ts <<'E'
import {test, expect, jest} from 'bun:test'
import * as early from 'early'
jest.mock('early', () => ({one: 10}))
test('a second mock of it is all of it', () => { expect([early.one, early.two]).toEqual([10, undefined]) })
E
# (A factory that asks for the real module is made before the imports that follow it in the file run.)
echo 'export const flag = { v: 1 as number | undefined }' > safe.ts
printf 'import { flag } from "./safe"\nconst kept = flag.v\nexport const read = () => kept\n' > use.ts
cat > e.test.ts <<'E'
import {test, expect, vi} from 'bun:test'
import {read} from './use'
vi.mock('./safe', async (importOriginal) => ({ flag: { ...(await importOriginal<any>()).flag, v: undefined } }))
test('the factory is in place first', () => { expect(read()).toBe(undefined) })
E
cat > a.test.ts <<'E'
import {test, expect, jest} from 'bun:test'
import {a, hello} from 'both'
import {say} from 'user'
jest.mock('both', () => ({a: 'mocked', extra: 1}))
test('the test and a package that requires it', async () => {
	const m: any = await import('both')
	expect([m.a, a, require('both').a, say()]).toEqual(['mocked', 'mocked', 'a', 'helloa'])
})
E
cat > b.test.ts <<'E'
import {test, expect, mock} from 'bun:test'
import {a, hello} from 'both'
mock.module('both', () => ({a: 'mocked'}))
test('what is not named stays', () => { expect([a, hello()]).toEqual(['mocked', 'hello']) })
test('mocked again inside a test', () => { mock.module('both', () => ({a: 'again'})); expect([a, hello()]).toEqual(['again', 'hello']) })
E
cat > c.test.ts <<'E'
import {test, expect, jest} from 'bun:test'
import {a, b, hello} from 'both'
test('mocked once loaded', () => { jest.mock('both', () => ({a: 'late'})); expect([a, b, hello()]).toEqual(['late', 'b', 'hello']) })
E
