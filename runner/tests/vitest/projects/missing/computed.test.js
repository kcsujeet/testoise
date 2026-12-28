import { expect, test } from 'vitest'

// Names only the running test can tell.
const gone = ['./not-', 'here.js'].join(''), absent = ['not', 'installed', 'either'].join('-')
test('a computed path that leads nowhere', async () => expect(import(/* @vite-ignore */ gone)).rejects.toThrow('Cannot find module'))
test('a computed package that is not installed', async () => expect(import(/* @vite-ignore */ absent)).rejects.toThrow('Cannot find package'))
