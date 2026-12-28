cat > a.test.ts <<'E'
import {test,expect,afterEach} from 'bun:test'
const rej = (s: string) => Promise.reject(new Error(s))
test('two at once', () => { rej('a1'); rej('a2') })
test('async two', async () => { rej('b1'); rej('b2'); await Bun.sleep(5); process.stdout.write('b goes on\n'); rej('b3'); await Bun.sleep(5); process.stdout.write('b done\n') })
test('n1', async () => { await Bun.sleep(20) })
test('later', async () => { setTimeout(() => { throw new Error('c1') }, 1); setTimeout(() => { throw new Error('c2') }, 3); await Bun.sleep(10); process.stdout.write('c done\n'); expect(1).toBe(2) })
test('report', () => { reportError(new Error('d1')); reportError(new Error('d2')); process.stdout.write('d done\n') })
test('report async', async () => { await Bun.sleep(1); reportError(new Error('e1')); process.stdout.write('e on\n'); reportError(new Error('e2')); await Bun.sleep(1); process.stdout.write('e done\n') })
test('own failure first', async () => { await Bun.sleep(1); setTimeout(() => { throw new Error('f1') }, 2); throw new Error('f0') })
test('n2', async () => { await Bun.sleep(20) })
E
