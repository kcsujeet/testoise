import { promises as fs } from 'node:fs'
import { gzip } from 'node:zlib'
import { pbkdf2 } from 'node:crypto'
import dns from 'node:dns'
import { Worker } from 'node:worker_threads'
import { promisify } from 'node:util'
export const ops = {
  fs: () => fs.readFile(new URL(import.meta.url), 'utf8'), zlib: () => promisify(gzip)('x'.repeat(100000)),
  pbkdf2: () => promisify(pbkdf2)('a', 'b', 10, 32, 'sha1'), lookup: () => dns.promises.lookup('localhost'),
  worker: () => new Promise((done) => new Worker('require("worker_threads").parentPort.postMessage(1)', { eval: true }).on('message', done)),
}
export const all = async () => { for (const k of Object.keys(ops)) await ops[k]() }
