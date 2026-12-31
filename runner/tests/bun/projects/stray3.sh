cat > a.test.ts <<'E'
import {test} from 'bun:test'
const rej = (s: string) => Promise.reject(new Error(s))
test('async over at once', async () => { rej('g1') })
test('throws and leaves one', () => { rej('h1'); throw new Error('h0') })
test('after awaits', async () => { await null; await Bun.sleep(1); rej('i1') })
test('last', () => {})
E
