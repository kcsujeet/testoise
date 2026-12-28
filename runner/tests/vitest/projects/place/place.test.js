import { expect, test } from 'vitest'
import * as reads from 'reads'
import * as deeper from 'deeper'

test('a package reads the file beside its entry', () => expect([reads.data(), reads.found()]).toEqual(['beside the entry', true]))
test('a package reads the file beside a file further in', () => expect([deeper.data(), deeper.resolved()]).toEqual(['beside a deeper file', true]))
