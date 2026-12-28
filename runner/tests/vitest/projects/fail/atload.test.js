import { it } from 'vitest'
import { divide } from './src/math.js'

const half = divide(1, 0)

it('never collected', () => half)
