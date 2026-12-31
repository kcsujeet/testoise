# A rejection nobody caught that is told only after the last test: the run must not end with 0.
cat > a.test.ts <<'E'
import {test,afterAll} from 'bun:test'
function leave() { Promise.reject(new Error('after all')) }
afterAll(leave)
test('one', () => {})
E
cat > b.test.ts <<'E'
import {test} from 'bun:test'
function late() { Promise.reject(new Error('late')) }
test('two', async () => { await Bun.sleep(1); Promise.resolve().then(() => {}).then(late) })
E
cat > c.test.ts <<'E'
function atLoad() { Promise.reject(new Error('at load')) }
atLoad()
E
