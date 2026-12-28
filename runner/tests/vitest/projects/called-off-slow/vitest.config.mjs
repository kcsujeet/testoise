import fs from 'node:fs'
// A settings file that takes a while to load: the signal comes while it is being read.
fs.writeFileSync('started', '')
await new Promise((r) => setTimeout(r, 2000))
export default { test: { environment: 'node' } }
