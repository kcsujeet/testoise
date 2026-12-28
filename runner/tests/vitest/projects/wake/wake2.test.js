import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'

// An answer from a helper thread has to wake the copy the file runs in: when nothing did, each one waited for a 20 ms tick.
test('50 reads of a file do not wait for anything', async () => {
  const began = Date.now()
  for (let i = 0; i < 50; i++) await readFile(import.meta.filename)
  expect(Date.now() - began).toBeLessThan(500)
})
