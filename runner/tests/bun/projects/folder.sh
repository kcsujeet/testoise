# A file required by a name made as the program runs, by the package's own `require` or another name for it; an
# `import()` of one under a package, which the loop has to turn for.
mkdir -p node_modules/words/of
echo '{"name":"words","main":"index.js"}' > node_modules/words/package.json
cat > node_modules/words/index.js <<'E'
var seen = {}
exports.add = function (k, v) { seen[k] = v }
exports.load = function (n) { var other; other = require; other('./of/' + n); return seen[n] }
exports.plain = function (n) { return require('./of/' + n) }
E
echo "require('..').add('a', 'first'); module.exports = 1" > node_modules/words/of/a.js
echo "require('..').add('b', 'second'); module.exports = 2" > node_modules/words/of/b.js
mkdir more; echo "module.exports = 3" > more/c.js
echo "module.exports = 4" > node_modules/words/of/x-d.min.js
cat > load.ts <<'E'
export const grammar = async (n: string) => (await import(`words/of/x-${n}.min.js`)).default
E
cat > a.test.ts <<'E'
import {test, expect} from 'bun:test'
import {grammar} from './load'
import {load, plain} from 'words'
const own = (n: string) => require('./more/' + n)
test('loaded', () => expect([load('a'), plain('b'), load('b'), own('c')]).toEqual(['first', 2, 'second', 3]))
// (The first load of such a file takes turns of the loop: a test that turns none does not see it.)
test('not there within the test that asks first', async () => {
	let got: unknown
	const load = grammar('d').then((v) => (got = v))
	for (let i = 0; i < 100; i++) await null
	expect(got).toBe(undefined)
	await load
	expect(got).toBe(4)
})
test('a template under a package', async () => expect(await grammar('d')).toBe(4))
test('none', () => expect(() => load('z')).toThrow())
E
