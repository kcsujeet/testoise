# What a test that returns at once leaves waiting for a turn of the loop does not run before a later test waits.
cat > a.test.ts <<'E'
import {test,expect} from 'bun:test'
const seen: string[] = []
let left: any
test('leaves one', () => { setImmediate((n: string) => seen.push(n), 'one'); left = setImmediate(() => seen.push('cleared')) })
test('nothing ran', () => { expect(seen).toEqual([]) })
test('still nothing', () => { expect(seen).toEqual([]) })
test('cleared then waits', async () => { clearImmediate(left); await Bun.sleep(5); expect(seen).toEqual(['one']) })
E
# Nor does a timer that is due run before the hooks have cleaned up after a test that waited for no turn.
cat > b.test.ts <<'E'
import {test,expect,afterEach} from 'bun:test'
const seen: string[] = []
let mounted = false
afterEach(() => { mounted = false })
test('leaves a due timer', async () => {
  mounted = true
  setTimeout(() => seen.push(mounted ? 'while mounted' : 'after cleanup'), 0)
  await null; await null
  const t = performance.now(); while (performance.now() - t < 3);
})
test('which', async () => { await Bun.sleep(5); expect(seen).toEqual(['after cleanup']) })
E
