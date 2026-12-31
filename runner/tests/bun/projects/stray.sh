cat > a.test.ts <<'E'
import {test,expect} from 'bun:test'
test('reject', () => { Promise.reject(new Error('r1')) })
test('tick', () => { process.nextTick(() => { throw new Error('r2') }) })
test('micro', () => { queueMicrotask(() => { throw new Error('r3') }) })
test('timer', () => { setTimeout(() => { throw new Error('r4') }, 0) })
test('next', async () => { await Bun.sleep(5) })
test('asyncfn', async () => { setTimeout(async () => { throw new Error('r5') }, 0); await Bun.sleep(5) })
test('last', () => { expect(1).toBe(1) })
E
