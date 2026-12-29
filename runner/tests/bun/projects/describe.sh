# A `describe` that returns a promise is waited for, with what it declares after the wait; one that throws or rejects is
# left out with all it holds, and the rest of the file runs.
cat > a.test.ts <<'E'
import {test, describe, beforeAll, expect} from 'bun:test'
describe('late', async () => { await Bun.sleep(5); test('after await', () => expect(1).toBe(1)); describe('inner', () => { test('deep', () => {}) }) })
describe('rejects', async () => { test('before', () => {}); await null; throw new Error('boom in describe') })
describe('throws', () => { beforeAll(() => { console.log('HOOK') }); test('gone', () => {}); describe('in', () => { test('deeper', () => {}) }); throw new Error('sync boom') })
describe('sib', () => { test('s', () => {}) })
test('top', () => {})
E
