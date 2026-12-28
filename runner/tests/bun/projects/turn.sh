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
