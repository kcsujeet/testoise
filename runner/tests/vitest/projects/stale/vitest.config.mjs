import { readFileSync } from 'node:fs'
const list = JSON.parse(readFileSync(new URL('./list.json', import.meta.url), 'utf8'))
export default { test: { environment: 'node', include: process.env.PART === 'b' ? ['b.test.js'] : list } }
