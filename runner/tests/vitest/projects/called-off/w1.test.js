import fs from 'node:fs'
import { test } from 'vitest'
test('waits', async () => { fs.writeFileSync('started', ''); await new Promise((r) => setTimeout(r, 15000)) }, 20000)
