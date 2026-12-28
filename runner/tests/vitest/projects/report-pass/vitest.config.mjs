import { resolve } from 'node:path'
export default { test: { environment: 'node', reporters: ['default', ['junit', { outputFile: resolve(import.meta.dirname, 'junit.xml') }]] } }
