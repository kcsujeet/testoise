cat > a.test.ts <<'E'
import {test,expect} from 'bun:test'
import {promises as fs} from 'node:fs'
import {gzip} from 'node:zlib'
import {pbkdf2, randomBytes} from 'node:crypto'
const T = {timeout: 700}
test('subtle digest', async () => { await crypto.subtle.digest('SHA-256', new Uint8Array(8)) }, T)
test('subtle hmac', async () => { const k = await crypto.subtle.importKey('raw', new Uint8Array(32), {name:'HMAC', hash:'SHA-256'}, false, ['sign']); await crypto.subtle.sign('HMAC', k, new Uint8Array(8)) }, T)
test('pbkdf2', async () => { await new Promise((r) => pbkdf2('a','b',1,8,'sha256',r)) }, T)
test('randomBytes', async () => { await new Promise((r) => randomBytes(8, r)) }, T)
test('gzip', async () => { await new Promise((r) => gzip('abc', r)) }, T)
test('fs.promises', async () => { await fs.readFile('a.test.ts') }, T)
test('Bun.file', async () => { await Bun.file('a.test.ts').text() }, T)
test('password', async () => { await Bun.password.hash('x', {algorithm:'bcrypt', cost: 4}) }, T)
test('fetch serve', async () => { const s = Bun.serve({port: 0, fetch: () => new Response('ok')}); expect(await (await fetch(s.url)).text()).toBe('ok'); s.stop(true) }, T)
test('spawn', async () => { const p = Bun.spawn(['true']); await p.exited }, T)
test('worker', async () => { const w = new Worker(URL.createObjectURL(new Blob(['postMessage(1)']))); await new Promise((r) => w.onmessage = r); w.terminate() }, T)
E
