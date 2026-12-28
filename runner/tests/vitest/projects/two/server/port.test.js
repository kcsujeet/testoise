import { expect, test } from 'vitest'
import { port } from './port.js'
test('the port', () => { expect(port()).toBe(80) })
