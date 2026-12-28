#!/bin/bash
# fixes.sh <runner/bun>: what once failed in the program. Every test here has to pass there, without `bun test`'s help.
front=$1; T=$(cd "$(mktemp -d)" && pwd -P); trap 'rm -rf "$T"' EXIT; cd "$T" || exit 1
printf '[test]\npreload = ["./plugin.ts"]\n' > bunfig.toml
cat > plugin.ts <<'T'
import {plugin} from 'bun'
const stub = {name: 'stub', setup(b: any) { b.onResolve({filter: /\.png$/}, () => ({path: import.meta.dirname + '/stub.ts'})) }}
plugin(stub)
export default stub
T
echo "export default 'stub'" > stub.ts
mkdir pages; echo "export const n = 1" > pages/a.ts
cat > a.test.ts <<'T'
import {test, expect, jest} from 'bun:test'
import url from './logo.png'
jest.mock('./logo.png', () => 'mocked')
test('a mock of a name a plugin redirects', () => expect(url).toBe('mocked'))
test('text in a template is left alone', () => {
  const code = `
import x from 'y'
jest.mock('./nothing', () => ({}))
`
  expect(code.split('\n')[1]).toBe("import x from 'y'")
  expect(code).toContain("jest.mock('./nothing'")
})
test('a template import is bundled', async () => { const k = 'a'; expect((await import(`./pages/${k}`)).n).toBe(1) })
T
TESTOISE_NO_RECHECK=1 bun --no-env-file --no-install "$front/cli.ts" > out.log 2>&1
if grep -q "^ 3 pass" out.log && grep -q "^ 0 fail" out.log; then echo "ok   program fixes"; else echo "FAIL program fixes"; cat out.log; exit 1; fi
