import fs from 'node:fs'
// A reporter that takes its time at the end: the signal comes while the run is being reported.
export default { test: { environment: 'node', reporters: [{ async onTestRunEnd() { fs.writeFileSync('started', ''); await new Promise((r) => setTimeout(r, 15000)) } }] } }
