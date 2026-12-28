import { expect, test } from 'vitest'
import { thing } from 'not-installed'

test('uses it', () => expect(thing).toBe(1))
