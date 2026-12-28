import { unicode } from "./unicode";
// `kill`: once a test has made the file `started`, the run's first process gets this signal from outside, and nothing of the run may be left.
// `exit`: our exit code, where it is meant to differ from Jest's.
export type Step = {
	kill?: "SIGTERM" | "SIGHUP" | "SIGINT" | "SIGKILL";
	exit?: number;
	args?: string[];
	env?: Record<string, string>;
	write?: Record<string, string>;
	remove?: string[];
};
export type Case = {
	name: string;
	files: Record<string, string>;
	steps?: Step[];
	ours?: string[];
	color?: boolean;
	see?: (s: string) => string;
	expect?: Record<string, RegExp>[];
};

const config = (more: object) =>
	`module.exports = ${JSON.stringify({ testEnvironment: "node", transform: { "^.+\\.[jt]sx?$": "@swc/jest" }, ...more })}`;
// The names, places and counts of a report: without the frames' function names and the two engines' differences in wording.
const places = (s: string) =>
	[
		...s.matchAll(
			/^\s*● (.*)$|((?:src|<dir>)\/[\w./-]+\.[jt]sx?:\d+:\d+)|^((?:PASS|FAIL) .*|Tests:.*|Test Suites:.*|Snapshots:.*| ›.*)$/gm,
		),
	]
		.map((m) => m[1] ?? m[2] ?? m[3])
		.join("\n");

const math = `export type Box = { width: number; height: number }
export const area = (box: Box): number => {
  const { width, height } = box
  return width * height
}
export const explode = (why: string): never => { throw new Error(why) }
export const later = async (why: string) => {
  await Promise.resolve()
  throw new TypeError(why)
}
export class Store {
  items: string[] = []
  add(item: string) {
    if (!item) {
      throw new RangeError('empty')
    }
    this.items.push(item)
    return this
  }
}
export const deep = {
  read(from: any) {
    return from.one.two
  },
  call: (from: any) => from.missing(),
}
`;
const failures = `import { area, explode, later, Store, deep } from './math'

const double = (n: number) => n * 2

describe('failures', () => {
  test('equal', () => {
    expect(double(2)).toBe(5)
  })
  test('deep', () => {
    const got = { a: [1, 2, 3], b: 'x' }
    expect(got).toEqual({ a: [1, 2], b: 'y' })
  })
  test('thrown in the source', () => { explode('boom') })
  test('thrown from a method', () => {
    new Store().add('a').add('')
  })
  test('rejected', async () => {
    await later('later boom')
  })
  test('resolves', async () => {
    await expect(Promise.resolve(area({ width: 2, height: 3 }))).resolves.toBe(7)
  })
  test('property of undefined', () => {
    const none: any = undefined
    none.width
  })
  test('property read in the source', () => {
    deep.read({})
  })
  test('not a function', () => {
    const box: any = {}
    box.open()
  })
  test('not a function in the source', () => { deep.call({}) })
  test('assertions', () => {
    expect.assertions(2)
    expect(1).toBe(1)
  })
  test('mock', () => {
    const fn = jest.fn()
    fn('a')
    expect(fn).toHaveBeenCalledWith('b')
  })
  test('custom error', () => {
    class Mine extends Error {}
    throw new Mine('mine')
  })
  test('in a helper', () => {
    const check = (n: number) => expect(n).toBeGreaterThan(10)
    check(1)
  })
  test('in a callback', () => {
    ;[1, 2].forEach((n) => expect(n).toBeUndefined())
  })
  test('constructed', () => {
    const made = new   Error('spaced out'); throw made
  })
  test('same line', () => { const a = [1, 2]; expect(a.length).toBe(2); expect(a.join()).toContain('3') })
  test('to throw', () => {
    expect(() => explode('other')).toThrow('boom')
  })
  test('did not throw', () => {
    expect(() => area({ width: 1, height: 1 })).toThrow()
  })
  test('async done', (done) => {
    setTimeout(() => {
      try {
        expect(1).toBe(2)
        done()
      } catch (e) {
        done(e)
      }
    }, 1)
  })
  test('rejects', async () => {
    await expect(Promise.resolve(1)).rejects.toThrow()
  })
  test('match object', () => {
    expect({ a: 1, nested: { b: 'é→' } }).toMatchObject({ nested: { b: 'e' } })
  })
  test('timeout', async () => {
    await new Promise(() => {})
  }, 50)
  it.each([1, 2])('each %s', (n) => {
    expect(n).toBe(0)
  })
  test('passes', () => { expect(true).toBe(true) })
  test.skip('skipped', () => {})
  test.todo('to do')
})
test('call by index', () => { const list = [() => { throw new Error('by index') }]
  list[0]() })
test('read by index', () => { const calls: any[][] = []
  expect(calls[0][0]).toBe(1) })
`;
const hooks = `describe('hooks', () => {
  beforeEach(() => {
    throw new Error('in a hook')
  })
  test('one', () => {})
})
describe('after', () => {
  afterAll(() => { throw new Error('after all') })
  test('two', () => {})
})
`;
const unloadable = `import { area } from './math'
const x: any = undefined
x.boom(area)
test('never', () => {})
`;

// More than one file: then nothing is verbose, and the report of passing files and their console output is our own (print.ts).
const several = {
	"src/log.test.ts": `import { say } from './say'
test('prints', () => {
  console.log('hello %s', 'there', { a: 1 })
  console.warn('careful')
  console.group('g')
  console.info('inside', [1, 2])
  console.groupEnd()
  say()
})
test.skip('later', () => {})
`,
	"src/say.ts": `export const say = () => {
  console.error(new Error('not thrown').message)
  console.debug('two\\nlines')
}
`,
	"src/quiet.test.ts": `test('nothing', () => { expect(1).toMatchSnapshot() })
test.todo('write me')
`,
	"src/skipped.test.ts": `test.skip('all of it', () => {})`,
	"src/__snapshots__/quiet.test.ts.snap": `// Jest Snapshot v1, https://jestjs.io/docs/snapshot-testing\n\nexports[\`nothing 1\`] = \`1\`;\n`,
};
const all = (s: string) => s;
// Work a set-up file leaves at Bun's helpers when it is loaded must not be waited for by a copy that does not have them
// (core/helpers.cjs); used in hooks and tests, it must work in a copy that is put back and runs the next file.
const OPS = `const fs = require('fs'), zlib = require('zlib'), crypto = require('crypto'), dns = require('dns'), { promisify } = require('util')
const { Worker } = require('worker_threads')
module.exports = {
  fs: () => fs.promises.readFile(__filename, 'utf8'), zlib: () => promisify(zlib.gzip)('x'.repeat(100000)),
  pbkdf2: () => promisify(crypto.pbkdf2)('a', 'b', 10, 32, 'sha1'), lookup: () => dns.promises.lookup('localhost'),
  worker: () => new Promise((done) => new Worker('require("worker_threads").parentPort.postMessage(1)', { eval: true }).on('message', done)),
}
`;
const helpers = (
	name: string,
	setup: string,
	test: string,
	ours?: string[],
	said?: boolean,
): Case => ({
	name,
	ours,
	see: (s) => s.replace(/^.*leaves .* at work.*\n+/gm, "").trim(),
	...(said ? { expect: [{ all: /leaves .* at work, which a copy/ }] } : {}),
	files: {
		"jest.config.js": config({
			transform: {},
			setupFilesAfterEnv: ["<rootDir>/setup.js"],
		}),
		"ops.js": OPS,
		"setup.js": "const ops = require('./ops')\n" + setup,
		...Object.fromEntries(
			[1, 2, 3, 4].map((i) => [
				`src/a${i}.test.js`,
				`const ops = require('../ops')\ntest('uses them', async () => { ${test} }, 3000)\n`,
			]),
		),
	},
});
const EACH = "for (const k of Object.keys(ops)) await ops[k]()";
export const cases: Case[] = [
	{
		name: "our own report",
		files: several,
		steps: [
			{},
			{ args: ["--silent"] },
			{ args: ["src/log", "quiet"] },
			{ args: ["-t", "nothing"] },
			{ args: ["--ci"] },
		],
	},
	{ name: "our own report in colour", color: true, files: several },
	{
		name: "our own report for an agent",
		files: several,
		steps: [{ env: { CLAUDECODE: "1" } }],
	},
	{
		name: "our own report with a display name",
		files: {
			...several,
			"jest.config.js": `module.exports = { displayName: 'unit', testEnvironment: 'node', transform: { '^.+\\\\.[jt]sx?$': '@swc/jest' } }`,
		},
	},
	// A failure after a file that passed: Jest's reporters take over, and each file is still reported once.
	{
		name: "a failure beside passing files",
		files: {
			...several,
			"src/z.test.ts": `test('no', () => { console.log('before'); expect(1).toBe(2) })`,
		},
	},
	// Work of a helper thread, with nothing else to wake the loop: the first file and one after a put-back.
	{
		name: "waits for a helper thread",
		files: Object.fromEntries(
			[1, 2, 3, 4].map((n) => [
				`t/${n}.test.js`,
				`const fs = require('fs')
test('reads', async () => { const t = performance.now(); for (let i = 0; i < 20; i++) await fs.promises.readFile('package.json'); expect(performance.now() - t).toBeLessThan(300) }, 2000)
test('derives', async () => { await new Promise((r) => require('crypto').pbkdf2('a', 'b', 1, 16, 'sha1', r)) }, 2000)`,
			]),
		),
		steps: [{ args: ["--ci=false"] }, { args: ["--ci=false"] }],
	},
	unicode("non-ascii", ["--ci=false"]),
	unicode("non-ascii on the page", ["--ci=false"], "", [], {
		"jest.config.js": `module.exports = async () => (await import('@ilamy/testoise/jest/config')).withTestoiseDom({ testEnvironment: 'jsdom', transform: { '^.+\\\\.[jt]sx?$': '@swc/jest' } })`,
	}),
	unicode(
		"non-ascii with --page jsdom",
		["--ci=false"],
		"",
		["--page", "jsdom"],
		{
			"jest.config.js": `module.exports = { testEnvironment: 'jsdom', transform: { '^.+\\\\.[jt]sx?$': '@swc/jest' } }`,
		},
	),
	unicode("non-ascii uncompiled", ["--ci=false"], "", ["--no-aot"]),
	unicode(
		"non-ascii in the plain worker",
		["--ci=false"],
		`jest.spyOn(Math, 'random')\n`,
		["--plain-by-source"],
	),
	// Known difference, left out: Jest also lists the `describe` and `it.each` lines above a failure's own frame; we don't.
	{
		name: "failures",
		files: {
			"src/math.ts": math,
			"src/failures.test.ts": failures,
			"src/hooks.test.ts": hooks,
			"src/load.test.ts": unloadable,
		},
		see: (s) =>
			places(s).replace(/^src\/failures\.test\.ts:(81:3|5:1)\n?/gm, ""),
		expect: [{ all: /src\/math\.ts:6:/ }],
	},
	{
		name: "several projects",
		files: {
			"jest.config.js": `module.exports = { projects: ['one', 'two'].map((n) => ({ displayName: n, testEnvironment: 'node', transform: { '^.+\\\\.[jt]sx?$': '@swc/jest' }, testMatch: ['**/' + n + '/*.test.js'] })) }`,
			"one/a.test.js": `test('a', () => { expect(1).toMatchSnapshot() })`,
			"two/b.test.js": `test('b', () => { expect(2).toBe(3) })`,
		},
		see: places,
		steps: [{ args: ["--ci=false"] }, { args: ["one"] }],
	},
	// Test code is rewritten a little (tail.ts): the ways a call can end a function must all still give the same value.
	{
		name: "calls that end a function",
		files: {
			"src/t.test.js": `const id = (x) => x
function a() { return(id(1)) }
function b() { return (id(1), id(2)) }
const c = () => (id(1), id(3))
const d = (x) => x?(id(4)):(id(5))
const e = () => ((id(6)))
function f(x) { return x&&id(7) }
const g = () => ({ h: id(8) }).h
const i = () => (id)\n(9)
test('values', () => { expect([a(), b(), c(), d(0), e(), f(1), g(), i()]).toEqual([1, 2, 3, 5, 6, 7, 8, 9]) })
`,
		},
	},
	{
		name: "the real time under fake timers",
		files: {
			"src/real.test.js": `const real = () => jest.getRealSystemTime() > 1.7e12
afterEach(() => jest.useRealTimers())
test('modern', () => { jest.useFakeTimers(); jest.setSystemTime(0); expect([Date.now(), real()]).toEqual([0, true]) })
test('a clock that moves on', async () => { jest.useFakeTimers({ advanceTimers: true }); jest.setSystemTime(0); await new Promise((r) => setTimeout(r, 40)); expect([Date.now() < 1e6, real()]).toEqual([true, true]) })
test('real timers', () => { expect(real()).toBe(true) })
test('legacy', () => { jest.useFakeTimers({ legacyFakeTimers: true }); expect(() => jest.getRealSystemTime()).toThrow('jest.getRealSystemTime()\` is not available when using legacy fake timers.'); expect(() => jest.setSystemTime(0)).toThrow('jest.setSystemTime()\` is not available when using legacy fake timers.') })
`,
		},
	},
	// One file: Jest is verbose by itself, and we print that report ourselves.
	{
		name: "one file, verbose",
		files: {
			"src/v.test.ts": `test('top', () => { console.log('one %s', 'two\\nlines'); console.warn('careful'); console.error('bad') })
describe('outer', () => {
  test.skip('skipped first', () => {})
  test.todo('later')
  test('slow one', async () => { await new Promise((r) => setTimeout(r, 30)); console.info({ a: [1, 2] }) })
  describe('inner', () => { test('deep', () => { console.debug('dbg') }) })
  test('after inner', () => {})
})
describe('outer', () => { test('same title again', () => {}) })
describe('other', () => { test.skip('s', () => {}) })
`,
		},
		steps: [
			{ args: [] },
			{ args: ["--expand"] },
			{ args: ["--silent"] },
			{ args: ["--verbose=false"] },
		],
	},
	// A copy of ours that dies, at each place where one can (zygote.cjs): the file is run again, then by the project's Jest, and the results are Jest's.
	{
		name: "a copy that crashes",
		files: {
			"src/a.test.js": `test('a', () => { expect(1).toBe(1) })`,
			"src/b.test.js": `test('b', () => { expect(2).toBe(3) })`,
			"src/own.test.js": `Math.max = () => 7; test('own max', () => { if (process.versions.bun && process.env.OWN_CRASH) process.kill(process.pid, 'SIGKILL'); expect(Math.max(1)).toBe(7) })`,
		},
		see: (s) =>
			s
				.replace(
					/^(a process of the run ended|  its copy ended|  not run|  the worker ended|no result of ours|run by the project's Jest).*\n?/gm,
					"",
				)
				.replace(/\n[ \t]*(?=\n)/g, "")
				.replace(/\n+/g, "\n")
				.trim(),
		steps: [
			...["waiting", "placed", "taken", "loading", "done", "set"].map((at) => ({
				env: { TESTOISE_CRASHTEST: at + ":b.test" },
			})),
			{ env: { OWN_CRASH: "1" } },
		],
	},
	// A file the project's Jest runs for us counts its snapshots too.
	{
		name: "snapshots of a file Jest ran",
		files: {
			"src/s.test.js": `test('s', () => { expect({ a: 1 }).toMatchSnapshot() })`,
			"src/o.test.js": `test('o', () => { expect(2).toMatchSnapshot() })`,
		},
		see: (s) =>
			s
				.replace(
					/^(a process of the run ended|  its copy ended|  not run|  the worker ended|no result of ours|run by the project's Jest).*\n?/gm,
					"",
				)
				.replace(/\n[ \t]*(?=\n)/g, "")
				.replace(/\n+/g, "\n")
				.trim(),
		steps: [
			{ args: ["--ci=false"] },
			{ args: ["--ci=false"], env: { TESTOISE_CRASHTEST: "taken:s.test" } },
			{ args: ["--ci"], env: { TESTOISE_CRASHTEST: "taken:s.test" } },
		],
	},
	// A run called off from outside: its processes go with it, and it does not look like a passing one.
	{
		name: "the run is called off",
		files: Object.fromEntries(
			[1, 2, 3].map((i) => [
				`src/w${i}.test.js`,
				`test('waits', async () => { require('fs').writeFileSync('started', ''); await new Promise((r) => setTimeout(r, 15000)) }, 20000)`,
			]),
		),
		steps: [{ kill: "SIGTERM" }, { kill: "SIGHUP" }],
	},
	// SIGKILL cannot be answered: the program sees between two files that the launcher is gone, runs no further one and writes nothing.
	{
		name: "the run is killed",
		files: Object.fromEntries(
			Array.from({ length: 40 }, (_, i) => [
				`src/w${i}.test.js`,
				`test('takes a while', () => { require('fs').writeFileSync('started', ''); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500) })`,
			]),
		),
		steps: [{ kill: "SIGKILL" }],
	},
	// Called off while the settings are being read, that is, before the program is built: nothing is left, and the next run is whole.
	{
		name: "the run is called off while it is built",
		files: {
			"jest.config.js": `require('fs').writeFileSync('started', ''); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000); module.exports = { testEnvironment: 'node', transform: { '^.+\\\\.[jt]sx?$': '@swc/jest' } }`,
			"src/a.test.js": `test('adds', () => expect(1 + 1).toBe(2))`,
		},
		steps: [{ kill: "SIGTERM" }, {}],
	},
	// A file whose memory runs away is stopped by the launcher's guard (core/guard.ts) and is the project's Jest's: it never
	// counts as passed here. (It runs away in our runner only, and ends by itself at 3 GB should nothing stop it.)
	...([[], ["--no-fallback"]] as string[][]).map((ours) => ({
		name: "a file that runs away in memory " + ours.join(""),
		ours,
		files: {
			"src/leak.test.js": `test('holds more and more', () => { const held = []; while (process.versions.bun && held.length < 300) held.push(new Uint8Array(1e7).fill(1)) })`,
			"src/ok.test.js": `test('adds', () => expect(1 + 1).toBe(2))`,
		},
		steps: [
			{
				env: { TESTOISE_LIMIT_MB: "300" },
				...(ours.length ? { exit: 1 } : {}),
			},
		],
		see: (s: string) =>
			ours.length
				? ""
				: s
						.replace(
							/^(no result of ours|run by the project's Jest).*\n?/gm,
							"",
						)
						.replace(/\n[ \t]*(?=\n)/g, "")
						.replace(/\n+/g, "\n")
						.trim(),
		expect: [
			{
				all: ours.length
					? /used more than 300 MB of memory and was stopped/
					: /leak\.test\.js: it used more than 300 MB of memory and was stopped[^\n]*your Jest runs it/,
			},
		],
	})),
	// A project's reporter that never answers when the run is over must not turn a failing run into a passing one (Jest ends it with 0).
	{
		name: "a reporter that never answers",
		files: {
			"src/t.test.js": `test('bad', () => { expect(1).toBe(2) })`,
			"mute.js": `module.exports = class { onRunComplete() { return new Promise(() => {}) } }`,
			"jest.config.js": `module.exports = { testEnvironment: 'node', transform: { '^.+\\\\.[jt]sx?$': '@swc/jest' }, reporters: ['default', '<rootDir>/mute.js'] }`,
		},
		see: () => "",
		steps: [{ exit: 1 }],
	},
	{
		name: "console",
		files: {
			"src/log.test.ts": `test('prints', () => {
  console.log('hello %s', 'there', { a: 1 })
  console.warn('careful')
  console.group('g')
  console.info('inside')
  console.groupEnd()
  console.error(new Array(3).fill('x'))
})
`,
		},
		see: (s) => s.replace(/at Object\.[\w<>]+ /g, "at "),
		steps: [{}, { args: ["--silent"] }],
	},
	{
		name: "snapshots",
		files: {
			"src/s.test.ts": `test('file', () => { expect({ a: 1, b: ['two'] }).toMatchSnapshot() })
test('inline', () => {
  expect({ deep: { list: [1, 2] } }).toMatchInlineSnapshot()
})
test('throws inline', () => {
  expect(() => { throw new Error('nope') }).toThrowErrorMatchingInlineSnapshot()
})
test('string', () => { expect('multi\\nline').toMatchInlineSnapshot() })
test('through a helper', () => {
  const check = (value: unknown) => expect(value).toMatchInlineSnapshot()
  check(7)
})
`,
		},
		see: places,
		steps: [{}, {}],
	},
	{
		name: "snapshots on CI",
		files: {
			"src/s.test.ts": `test('file', () => { expect(1).toMatchSnapshot() })
test('inline', () => { expect(2).toMatchInlineSnapshot() })
`,
		},
		see: places,
		steps: [{ args: ["--ci"] }, { env: { CI: "1" } }, {}],
	},
	{
		name: "snapshots changed and obsolete",
		files: {
			"src/s.test.ts": `test('value', () => { expect(1).toMatchSnapshot() })
test('gone', () => { expect(2).toMatchSnapshot() })
test('inline', () => { expect(1).toMatchInlineSnapshot(\`1\`) })
`,
			"src/old.test.ts": `test('old', () => { expect(1).toMatchSnapshot() })
`,
		},
		see: places,
		steps: [
			{},
			{
				write: {
					"src/s.test.ts": `test('value', () => { expect(10).toMatchSnapshot() })
test('inline', () => { expect(10).toMatchInlineSnapshot(\`1\`) })
`,
				},
				remove: ["src/old.test.ts"],
			},
			{ args: ["--ci"] },
			{ args: ["-u"] },
			{},
		],
	},
	{
		name: "settings read a file and a variable",
		files: {
			"jest.config.js": `const list = require('fs').readFileSync(__dirname + '/list.json', 'utf8')
const shard = process.env.SHARD_INDEX
module.exports = { testEnvironment: 'node', transform: { '^.+\\\\.[jt]sx?$': '@swc/jest' }, testMatch: JSON.parse(list).filter((_, i) => shard === undefined || i === +shard).map((f) => '**/' + f) }
`,
			"list.json": '["a.test.js"]',
			"src/a.test.js": `test('a', () => {})`,
			"src/b.test.js": `test('b', () => {})`,
		},
		see: places,
		steps: [
			{},
			{ write: { "list.json": '["a.test.js", "b.test.js"]' } },
			{ env: { SHARD_INDEX: "1" } },
			{ env: { SHARD_INDEX: "0" } },
		],
	},
	{
		name: "flags",
		files: {
			"src/a.test.js": `describe('group', () => { test('Alpha', () => {}); test('beta', () => { expect(1).toBe(2) }) })`,
			"src/b.test.js": `test('gamma', () => {})`,
			"src/c.test.js": `test('delta', () => {})`,
		},
		see: places,
		steps: [
			{
				args: [
					"--ci",
					"--watch=false",
					"--watchman=false",
					"--colors=false",
					"--coverage=false",
					"--maxWorkers=2",
					"--passWithNoTests",
				],
			},
			{ args: ["-t", "alpha"] },
			{ args: ["b.test", "c.test"] },
			{ args: ["--runInBand", "--runTestsByPath", "src/c.test.js"] },
			{ args: ["--shard=1/2"] },
			{ args: ["--shard=2/2"] },
			{ args: ["nothing"] },
			{ args: ["nothing", "--passWithNoTests"] },
			{ args: ["--findRelatedTests", "src/b.test.js"] },
			{ args: ["--verbose"] },
		],
	},
	{
		name: "list tests",
		files: {
			"src/a.test.js": `test('a', () => {})`,
			"src/b.test.js": `test('b', () => {})`,
		},
		steps: [{ args: ["--listTests"] }],
		see: (s) => s.split("\n").sort().join("\n"),
	},
	{
		name: "bail",
		files: { "src/a.test.js": `test('a', () => { expect(1).toBe(2) })` },
		see: places,
		steps: [{ args: ["--bail"] }],
	},
	{
		name: "not supported is handed over",
		files: { "src/a.test.js": `test('a', () => {})` },
		see: places,
		steps: [{ args: ["--coverage"] }, { args: ["--nonsense"] }],
		expect: [{ err: /running your Jest instead/ }],
	},
	{
		name: "reporters, processor and json",
		files: {
			"jest.config.js": config({
				reporters: ["default", "<rootDir>/reporter.js"],
				testResultsProcessor: "<rootDir>/processor.js",
			}),
			"reporter.js": `const fs = require('fs'), path = require('path')
module.exports = class {
  onRunStart() { this.seen = [] }
  onTestResult(test, result) { this.seen.push({ file: path.basename(test.path), passing: result.numPassingTests, failing: result.numFailingTests, names: result.testResults.map((t) => [t.ancestorTitles, t.title, t.fullName, t.status]), timed: result.perfStats.end >= result.perfStats.start && result.perfStats.runtime >= 0 }) }
  onRunComplete(_, r) { fs.writeFileSync('reporter.txt', JSON.stringify([this.seen.sort((a, b) => a.file.localeCompare(b.file)), r.numTotalTests, r.numFailedTestSuites, r.success])) }
}
`,
			"processor.js": `module.exports = (r) => { require('fs').appendFileSync('processor.txt', JSON.stringify([r.numTotalTests, r.numFailedTests, r.testResults.map((t) => require('path').basename(t.testFilePath)).sort()]) + '\\n'); return r }`,
			"src/a.test.js": `describe('d', () => { test('a', () => {}); test('b', () => { expect(1).toBe(2) }) })`,
			"src/b.test.js": `test('c', () => {})`,
		},
		see: places,
		steps: [{}],
	},
	// A reporter that asks, when the run has ended, for what each file held: it waited in a file on disk and is as Jest has it. With
	// Jest's default reporter beside it, the runner starts it late.
	{
		name: "every result asked for at the end",
		files: {
			"jest.config.js": config({
				reporters: ["default", "<rootDir>/reporter.js"],
			}),
			"reporter.js": `const fs = require('fs'), path = require('path')
module.exports = class {
  onRunStart() { this.seen = ['start'] }
  onTestResult(test) { this.seen.push(path.basename(test.path)) }
  onRunComplete(_, r) {
    const keep = (m) => String(m).split('\\n').filter((l) => !/^\\s+at /.test(l)).join('\\n')
    const files = [...r.testResults].sort((a, b) => a.testFilePath.localeCompare(b.testFilePath))
    fs.writeFileSync('reporter.txt', JSON.stringify([this.seen[0], this.seen.slice(1).sort(), files.map((f) => ({ file: path.basename(f.testFilePath), console: f.console && f.console.map((c) => [c.type, c.message]), tests: f.testResults.map((t) => [Object.keys(t), t.fullName, t.status, t.ancestorTitles, t.failing, t.failureMessages.map(keep), t.retryReasons.map(keep), t.retryMessages.length, typeof t.startAt]), again: f.testResults === f.testResults }))]))
  }
}
`,
			"src/a.test.js": `describe('d', () => { test('a', () => { console.log('said in a') }); test('b', () => { expect(1).toBe(2) }) })`,
			"src/b.test.js": `test('c', () => { console.warn('said in b') })`,
			"src/c.test.js": `test.skip('d', () => {})`,
			"src/d.test.js": `test.failing('known to fail', () => { expect(1).toBe(2) })
jest.retryTimes(2)
let n = 0
test('the third time', () => { expect(++n).toBe(3) })`,
		},
		see: places,
	},
	// More files than Jest's limit for listing the failures again at the end, which it writes a character at a time.
	{
		name: "many failing files",
		files: Object.fromEntries(
			Array.from({ length: 24 }, (_, i) => [
				`src/f${i + 10}.test.js`,
				`test('é — ${i}', () => { expect('a'.repeat(40)).toBe('b') })`,
			]),
		),
		see: places,
	},
	// A reporter started when the run is over still hears of each file once, after its start.
	{
		name: "a reporter started late",
		files: {
			"jest.config.js": config({
				reporters: ["default", "<rootDir>/reporter.js"],
			}),
			"reporter.js": `const fs = require('fs'), path = require('path')
module.exports = class {
  onRunStart() { this.seen = []; this.started = true }
  onTestResult(test, result) { this.seen.push([path.basename(test.path), result.numPassingTests, this.started]) }
  onRunComplete(_, r) { fs.writeFileSync('reporter.txt', JSON.stringify([this.seen.sort(), r.numTotalTests, r.numPassedTests, r.numTotalTestSuites, r.success, r.testResults.map((f) => f.testResults.length)])) }
}
`,
			...Object.fromEntries(
				Array.from({ length: 60 }, (_, i) => [
					`src/f${i + 100}.test.js`,
					`test('t${i}', () => { console.log('file ${i}') })`,
				]),
			),
		},
		see: places,
	},
	// Much written to a pipe (the test's own output, a child's stdin), file after file: nothing waits for good.
	// (stock Jest does not always call back such a write to its own stdout: so only ours is held to it, by `expect`)
	{
		name: "much written to pipes",
		files: Object.fromEntries(
			["a", "b", "c"].map((n) => [
				`src/${n}.test.js`,
				`const { spawn } = require('child_process')
const big = 'x'.repeat(1 << 20) + '\\n'
const written = (stream, text) => new Promise((resolve, reject) => stream.write(text, (e) => (e ? reject(e) : resolve(true))))
test('its own stdout and stderr', async () => {
  let back = 0
  const soon = (stream) => Promise.race([written(stream, big).then(() => back++), new Promise((resolve) => setTimeout(resolve, 500))])
  for (let i = 0; i < 4; i++) { await soon(process.stdout); await soon(process.stderr) }
  process.stdout.write('called back ' + back + ' of 8\\n')
})
test('a child process with a piped stdin', async () => {
  const child = spawn('cat')
  let got = 0
  child.stdout.on('data', (d) => (got += d.length))
  const closed = new Promise((resolve) => child.on('close', resolve))
  for (let i = 0; i < 8; i++) await written(child.stdin, big)
  child.stdin.end()
  await closed
  expect(got).toBe(8 * big.length)
})
test('a child that reads late: the writer waits for room', async () => {
  const child = spawn('sh', ['-c', 'sleep 0.2; wc -c'])
  let got = ''
  child.stdout.on('data', (d) => (got += d))
  const closed = new Promise((resolve) => child.on('close', resolve))
  for (let i = 0; i < 4; i++) if (!child.stdin.write(big)) await new Promise((resolve) => child.stdin.once('drain', resolve))
  child.stdin.end()
  await closed
  expect(Number(got)).toBe(4 * big.length)
})
`,
			]),
		),
		see: (s) =>
			s
				.replace(/x{100,}/g, "")
				.replace(/called back.*/g, "")
				.replace(/^\s*\n/gm, "")
				.split("\n")
				.sort()
				.join("\n"),
		expect: [{ all: /called back 8 of 8/ }],
	},
	// A copy that waits for what will not come (core/guard.ts); one that computes, or waits for a program it started, is left alone.
	{
		name: "a silent copy",
		steps: [{ env: { TESTOISE_QUIET_S: "2" } }],
		see: places,
		expect: [
			{ err: /no result of ours for hang\.test\.js[^]*your Jest runs it/ },
		],
		files: {
			"jest.config.js": config({ transform: {} }),
			"src/busy.test.js":
				"const { execSync } = require('child_process')\ntest('computes', () => { const until = Date.now() + 5000; let n = 0; while (Date.now() < until) n++; expect(n).toBeGreaterThan(1) })\n",
			"src/program.test.js":
				"const { execSync } = require('child_process')\ntest('waits for a program', () => { execSync('sleep 5') })\n",
			"src/hang.test.js":
				"const { execSync } = require('child_process')\ntest('hangs', () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000) })\n",
		},
	},
	...["fs", "zlib", "pbkdf2", "lookup", "worker"].map((op) =>
		helpers(
			`${op} at the set-up file's load`,
			`ops.${op}()\nbeforeAll(() => ops.${op}())\n`,
			`await ops.${op}()`,
			undefined,
			true,
		),
	),
	helpers(
		"helpers in hooks and tests, one copy for all files",
		`beforeAll(async () => { ${EACH} })\n`,
		EACH,
		["--copies", "1"],
	),
];
