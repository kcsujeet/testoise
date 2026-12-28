import { add } from '~/add.js'
const spy = vi.fn(() => 'kept')
it('what the settings give', () => {
  expect([BUILT_FOR, globalThis.fromSetup, process.env.FROM_SETTINGS, add(1, 1)]).toEqual(['tests', 'set up', 'yes', 2])
})
it('provided', async () => { const { inject } = await import('vitest'); expect(inject('colour')).toBe('green') })
it('stubs', () => { spy(); vi.stubEnv('FROM_SETTINGS', 'no'); vi.stubGlobal('fromSetup', 'stubbed'); expect(spy).toHaveBeenCalledTimes(1) })
it('stubs are undone', () => { expect([spy.mock.calls.length, process.env.FROM_SETTINGS, globalThis.fromSetup]).toEqual([0, 'yes', 'set up']) })
it('no assertion', () => {})
it('too slow', async () => { await new Promise((done) => setTimeout(done, 300)); expect(1).toBe(1) })
let tries = 0
it('second try', () => { expect(++tries).toBe(2) })
it.each(['a rather long value'])('takes %s', (v) => { expect(v).toMatchSnapshot() })
it('shape', () => { expect({ list: [1] }).toMatchSnapshot() })
it('throws later', async () => { setTimeout(() => { throw new Error('to be ignored') }, 0); await new Promise((done) => setTimeout(done, 20)); expect(1).toBe(1) })
