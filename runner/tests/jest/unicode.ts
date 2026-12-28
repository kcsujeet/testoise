// Non-ASCII text, however the program runs it: compiled, patched after an edit, uncompiled (--no-aot) or in the plain worker.
const words = String.raw`import { far } from './far'
export const s = 'héllo — 世界 🎉'
export const t = ${"`"}ça ${"$"}{1 + 1} ü 🎉${"`"}
export const tag = (x: TemplateStringsArray, ...v: unknown[]) => [String.raw(x, ...v), x.join('|'), x.raw.join('|')]
export const tagged = tag${"`"}naïve \n ${"$"}{'é'} 日本 \u00e9 ${"`"}
export const raw = String.raw${"`"}ø\u00e9 😀${"`"}
// A tag from another module, one on an object that counts how often it is asked for, one found by name, and one inside another.
let asked = 0
const box = { name: 'boîte', get(x: TemplateStringsArray) { return [this.name, x.raw[0]] } }
const give = () => { asked++; return box }
export const tags = [far${"`"}é \n${"`"}, give()
  .get${"`"}ü \n${"`"}, give()['g' + 'et']${"`"}ø${"`"}, far${"`"}à ${"$"}{far${"`"}ñ${"`"}}${"`"}, far.twice${"`"}é${"`"}${"`"}è${"`"}, asked]
export const re = /^h(é)llo — 世界/
export const reU = /^.{2}(🎉)[é-ü]$/u
export const reNoU = /^..(..)é$/
export const key = { 'clé': 1, naïve: 2, '😀': 3 }
export const ñandú = 'ñ'
export const escaped = ['\é', /\é/.source, /\é/.test('é')]
const React = { createElement: (_t: unknown, _p: unknown, ...c: unknown[]) => c.join('') }
export const jsx = <p>naïve — 世界 🎉 {ñandú}</p>
`;
const far = `export const far = (x: TemplateStringsArray, ...v: unknown[]) => x.raw.join('|') + v.join('/')
far.twice = (x: TemplateStringsArray) => (y: TemplateStringsArray) => x.raw[0] + y.raw[0]
`;
const check = `import * as w from './words'
test('non-ascii — 世界 🎉', () => {
  expect([w.s, w.s.length, w.t, w.tagged, w.raw, w.raw.length, w.tags]).toMatchSnapshot()
  expect([w.re.source, w.re.exec(w.s)![1], w.reU.exec('ab🎉é')![1], w.reNoU.exec('ab🎉é')![1], Object.keys(w.key), w.key['clé'], w.ñandú, 'naïve'.length, w.escaped, w.jsx]).toMatchSnapshot()
  expect('héllo — 世界 🎉').toMatch(/世界 🎉$/)
})
test('fails — ü', () => { expect(w.s).toBe('héllo — 世界 🎊') })
`;
export const unicode = (
	name: string,
	args: string[],
	more = "",
	ours: string[] = [],
	files: Record<string, string> = {},
) => ({
	name,
	ours,
	files: {
		...files,
		"src/words.tsx": words,
		"src/far.ts": far,
		"src/w.test.ts": more + check,
	},
	see: (s: string) => s.replace(/at Object\.\S+ \(/g, "at ("),
	steps: [
		{ args },
		{
			args,
			write: { "src/words.tsx": words.replace("'ñ'", "'Ñ añadido 🎈'") },
		},
	],
});
