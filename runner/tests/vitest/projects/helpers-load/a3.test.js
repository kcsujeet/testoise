import { test } from 'vitest'
import './shared.js'
import { all } from './ops.js'
test('uses them', all, 3000)
