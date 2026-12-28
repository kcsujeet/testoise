import { expect, test } from 'vitest'
import { other } from './not-there.js'

test('uses it', () => expect(other).toBe(1))
