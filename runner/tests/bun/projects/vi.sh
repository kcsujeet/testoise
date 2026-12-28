cat > a.test.ts <<'E'
import {test,expect,vi} from 'vitest'
test('waitFor', async () => { let n = 0; await vi.waitFor(() => { expect(++n).toBe(3) }); })
test('reject then waitFor', async () => { let rej; const p = new Promise((_, r) => { rej = r }); let done = false; p.catch(() => { done = true }); rej(new Error('x')); await vi.waitFor(() => expect(done).toBe(true)) })
test('waitUntil', async () => { let n = 0; expect(await vi.waitUntil(() => ++n > 2)).toBe(true) })
test('waitFor times out', async () => { await vi.waitFor(() => { expect(1).toBe(2) }, {timeout: 120}) })
test('waitFor fake', async () => { vi.useFakeTimers(); let x = false; setTimeout(() => { x = true }, 200); await vi.waitFor(() => expect(x).toBe(true)); vi.useRealTimers() })
E
