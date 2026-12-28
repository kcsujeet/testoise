cat > a.test.ts <<'E'
import {test,expect,describe} from 'bun:test'
console.log('load a')
test('ok', () => { console.log('out'); console.error('err'); expect(1).toBe(1) })
test('bad', () => { expect({a:1}).toEqual({a:2}) })
test.skip('sk', () => {}); test.todo('td')
describe('d', () => { test('snap', () => { expect('x').toMatchSnapshot(); expect(2).toMatchInlineSnapshot() }) })
E
cat > b.test.ts <<'E'
import {test,expect} from 'bun:test'
test('ok b', () => { expect(1).toBe(1) })
throw new Error('boom')
E
cat > c.test.ts <<'E'
import {test,expect} from 'bun:test'
test('c1', () => {setTimeout(()=>{throw new Error('later')},0)}); test('c2', async () => { await Bun.sleep(10) }); test.failing('cf', ()=>{expect(1).toBe(2)})
E
