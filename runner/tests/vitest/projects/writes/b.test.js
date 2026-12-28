import { spawn } from 'node:child_process'
import { expect, test } from 'vitest'

// More than a pipe holds, so that whoever writes has to be told when there is room again.
const big = 'x'.repeat(1 << 20) + '\n'
const written = (stream, text) => new Promise((resolve, reject) => stream.write(text, (e) => (e ? reject(e) : resolve(true))))

test('its own stdout and stderr', async () => {
  for (let i = 0; i < 4; i++) {
    await written(process.stdout, big)
    await written(process.stderr, big)
  }
})

test('a child process with a piped stdin', async () => {
  const child = spawn('cat')
  let got = 0
  child.stdout.on('data', (d) => (got += d.length))
  const closed = new Promise((resolve) => child.on('close', resolve))
  for (let i = 0; i < 8; i++) await written(child.stdin, big)
  child.stdin.end()
  expect(await closed).toBe(0)
  expect(got).toBe(8 * big.length)
})

test('a child that reads late: the writer waits for room', async () => {
  const child = spawn('sh', ['-c', 'sleep 0.2; wc -c'])
  let got = ''
  child.stdout.on('data', (d) => (got += d))
  const closed = new Promise((resolve) => child.on('close', resolve))
  for (let i = 0; i < 4; i++) if (!child.stdin.write(big)) await new Promise((resolve) => child.stdin.once('drain', resolve))
  child.stdin.end()
  expect(await closed).toBe(0)
  expect(Number(got)).toBe(4 * big.length)
})
