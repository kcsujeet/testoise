import { writeFileSync } from 'node:fs'
export default class {
  onTestRunEnd(modules) {
    const lines = []
    for (const m of modules) for (const t of m.children.allTests()) lines.push(`${t.result().state} ${t.fullName} ${t.diagnostic()?.duration >= 0}`)
    writeFileSync('own.txt', lines.sort().join('\n') + '\n')
  }
}
