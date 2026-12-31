cat > a.test.ts <<'E'
import {test,expect,describe} from 'bun:test'
test('one', () => {})
describe('d', () => { test('two', () => expect(1).toBe(2)); test('three', () => {}) })
E
cat > b.test.ts <<'E'
import {test,expect} from 'bun:test'
test('four', () => {}); test('five', () => expect(1).toBe(2))
E
cp a.test.ts c.test.ts
