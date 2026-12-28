// What a team does with `vitest run`, on the small projects in projects/.
import fs from "node:fs";

const file = (name) =>
	fs.readFileSync(new URL(`./projects/${name}`, import.meta.url), "utf8");

export const cases = [
	{ name: "pass", project: "pass" },
	// A run with nothing to say is printed by the runner itself: slow tests, todo, skips, colours, an AI agent's shorter form.
	{ name: "quiet", project: "quiet" },
	{ name: "quiet-colors", project: "quiet", colors: true },
	{ name: "quiet-agent", project: "quiet", after: { AI_AGENT: "1" } },
	{ name: "quiet-reporter", project: "quiet", args: ["--reporter=default"] },
	// (Known differences, taken out of both: see README.md.)
	{
		name: "failures",
		project: "fail",
		ignore: [
			/(?<=\.(js|ts):\d+):\d+/g,
			/^\s*\|\s*\^\s*$/gm,
			/^ ❯ total src.*$/gm,
			/null is not an object.*|Cannot read properties of null.*/g,
			/^ +\d\| (import \{ missing|import \{ it \} from 'vitest'|it\('cannot load').*$/gm,
			/^\s*\n/gm,
		],
	},
	{ name: "console", project: "console" },
	{ name: "silent", project: "console", args: ["--silent"] },

	{ name: "snapshots", project: "snap" },
	{ name: "snapshots-update", project: "snap", args: ["-u"] },
	{ name: "snapshots-ci", project: "snap", env: { CI: "true" } },
	// The rule for a new snapshot is that of the run, not of the run that built the program.
	{
		name: "snapshots-ci-after",
		project: "snap",
		steps: [
			{},
			{
				env: { CI: "true" },
				write: {
					"a.test.js": file("snap/a.test.js").replace(
						"it('outdated'",
						"it('later', () => { expect(1).toMatchSnapshot() })\nit('outdated'",
					),
				},
			},
		],
	},

	{ name: "inline-and-obsolete", project: "snap2" },
	{ name: "inline-and-obsolete-update", project: "snap2", args: ["-u"] },

	// After an edit the program is patched, not built again.
	{
		name: "edit",
		project: "two",
		sorted: true,
		steps: [
			{ args: ["--project", "server"] },
			{
				args: ["--project", "server"],
				write: { "server/port.js": "export const port = () => 81\n" },
			},
		],
	},
	{
		name: "edit-other-node",
		project: "two",
		sorted: true,
		steps: [
			{ args: ["--project", "server"] },
			{
				args: ["--project", "server"],
				write: { "server/port.js": "export const port = () => 82\n" },
				bin: { node: () => 'echo "another node" >&2; exit 1' },
			},
		],
	},
	{
		name: "from-outside",
		project: "two",
		outside: true,
		sorted: true,
		steps: [
			{ args: ["--root", "project", "--project", "server"] },
			{
				args: ["--root", "project", "--project", "server"],
				write: { "server/port.js": "export const port = () => 81\n" },
			},
		],
	},
	{
		name: "unknown-flag",
		project: "pass",
		args: ["--poolOptions=1"],
		tells: /the flag --poolOptions=1 is not done here/,
	},
	{
		name: "flag-not-done",
		project: "pass",
		args: ["--testTimeout=9000"],
		tells: /the flag --testTimeout=9000 is not done here/,
	},

	{ name: "filter", project: "pass", args: ["b.test"] },
	{ name: "filter-none", project: "pass", args: ["nothing"] },
	{
		name: "pass-with-no-tests",
		project: "pass",
		args: ["nothing", "--passWithNoTests"],
	},
	{ name: "name-pattern", project: "pass", args: ["-t", "adds"] },
	{
		name: "shard",
		project: "pass",
		steps: [{ args: ["--shard=1/2"] }, { args: ["--shard=2/2"] }],
	},
	{
		name: "bail",
		project: "fail",
		args: ["--bail=1", "values"],
		ignore: [/ \| \d+ skipped/g, /[↓·] /g],
	},
	{ name: "retry", project: "fail", args: ["--retry=1", "hooks"] },
	{ name: "exclude", project: "pass", args: ["--exclude", "a.test.js"] },

	// A package that asks where it is (import.meta) gets its own place, not the compiled program's.
	{ name: "package-place", project: "place" },
	// What a helper thread has done (fs.promises) is heard at once, in the first file of a copy and in the next.
	{ name: "wake", project: "wake", sorted: true },
	{ name: "projects", project: "two" },
	{ name: "one-project", project: "two", args: ["--project", "server"] },
	{
		name: "related",
		project: "two",
		args: ["server/port.js"],
		command: "related",
	},
	{
		name: "changed",
		project: "two",
		git: true,
		steps: [
			{
				write: { "server/port.js": "export const port = () => 80 // moved\n" },
				args: ["--changed"],
			},
		],
	},

	// Settings the runner honours, many at once (the list is in README.md).
	{ name: "settings", project: "settings", sorted: false },
	{ name: "settings-none", project: "passing-none" },

	// Files that asked to share their state each get a fresh one here, and the run says so.
	{
		name: "isolate",
		project: "pass",
		tells: /every test file gets a fresh state/,
		write: {
			"vitest.config.mjs":
				"export default { test: { environment: 'node', isolate: false } }",
		},
	},
	{
		name: "isolate-flag",
		project: "pass",
		args: ["--no-isolate"],
		tells: /every test file gets a fresh state/,
	},

	// What the command line switches off is not asked of the settings file, and the run stays here.
	{
		name: "switched-off",
		project: "pass",
		stays: true,
		args: ["--typecheck.enabled=false", "--coverage.enabled=false"],
		write: {
			"vitest.config.mjs":
				"export default { test: { environment: 'node', typecheck: { enabled: true }, coverage: { enabled: true } } }",
		},
	},

	// --node-too: a file that fails here and passes under Node passes, and the run says so; the second run sends it there at once.
	{
		name: "node-too",
		project: "node-too",
		ours: ["--node-too"],
		sorted: true,
		tells: /1 test file failed here and passed under Node .*: engine\.test\.js/,
		steps: [{}, {}],
	},
	// A file that fails under Node as well stays failed (here a mistake planted after the file was remembered).
	{
		name: "node-too-real",
		project: "node-too",
		ours: ["--node-too"],
		sorted: true,
		exits: true,
		steps: [
			{},
			{
				write: {
					"engine.test.js":
						"import { expect, test } from 'vitest'\ntest('expects the words of V8', () => expect(() => { const a = null; a.x }).toThrow('Cannot read properties of null'))\ntest('beside it', () => expect(1).toBe(2))\n",
				},
			},
		],
	},
	{
		name: "node-too-json",
		project: "node-too",
		ours: ["--node-too"],
		args: ["--reporter=json", "--outputFile=report.json"],
		tells: /"testoise":"passed under Node only \(--node-too\)"/,
		ignore: [/"testoise":"[^"]*"/g, /"(startTime|endTime|duration)":[\d.]+,?/g],
	},

	// An import of what is not there, a package or a file: the frame Vitest shows, no words of ours, and no second build.
	{ name: "missing", project: "missing", sorted: true, steps: [{}, {}] },

	// Much written to a pipe (the test's own output, a child's stdin), file after file: nothing waits for good.
	{
		name: "writes",
		project: "writes",
		sorted: true,
		seconds: 60,
		args: ["--silent"],
		ignore: [/x{100,}/g, /^\n/gm, /^.*RUN  v.*\n/gm],
	},

	// Called off from outside (CI cancel, `timeout`): nothing is left running, the exit code is the signal's, and what a later run finds
	// is whole. While files run, while the program is built (the settings file is slow to load, or its compiling has begun) and while
	// the report is printed; with SIGKILL, which the launcher cannot answer, its programs see by themselves that it is gone.
	{
		name: "called-off-running",
		project: "called-off",
		steps: [{ kill: "SIGTERM" }, { kill: "SIGHUP" }, { kill: "SIGINT" }],
	},
	{
		name: "called-off-killed",
		project: "called-off-many",
		steps: [{ kill: "SIGKILL" }],
	},
	{
		name: "called-off-building",
		project: "called-off-slow",
		steps: [{ kill: "SIGTERM" }, { kill: "SIGKILL" }, {}],
	},
	{
		name: "called-off-compiling",
		project: "pass",
		steps: [{ kill: "SIGTERM", when: "built:full.cjs", oursOnly: true }, {}],
	},
	{
		name: "called-off-compiling-killed",
		project: "pass",
		steps: [{ kill: "SIGKILL", when: "built:full.cjs", oursOnly: true }, {}],
	},
	{
		name: "called-off-reporting",
		project: "called-off-report",
		steps: [{ kill: "SIGTERM" }],
	},

	{
		name: "shuffle",
		project: "pass",
		ignore: [/seed "\d+"/g],
		sorted: true,
		write: {
			"vitest.config.mjs":
				"export default { test: { environment: 'node', sequence: { shuffle: true } } }",
		},
	},
	{
		name: "environment",
		project: "pass",
		write: {
			"vitest.config.mjs":
				"export default { test: { environment: './own.js' } }",
			"own.js":
				"export default { name: 'own', viteEnvironment: 'ssr', setup: () => ({ teardown() {} }) }",
		},
	},
	{ name: "global-setup", project: "setup" },
	// A compiler that fails (a stand-in): the run goes to the project's own Vitest.
	{
		name: "compile-fails",
		project: "pass",
		bin: {
			bun: (real) =>
				`case "$*" in *--compile*) echo "error: the compiler stopped" >&2; exit 1;; esac\nexec ${real} "$@"`,
		},
	},
	// Watch mode is the project's own Vitest; both are stopped after a while.
	{ name: "watch", project: "pass", command: "watch", seconds: 8 },
	{ name: "coverage", project: "pass", args: ["--coverage.enabled=false"] },

	// A file whose memory runs away is stopped (core/guard.ts) and is the project's Vitest's; without that it is a failed file.
	{
		name: "runaway",
		project: "runaway",
		env: { TESTOISE_LIMIT_MB: "300" },
		tells:
			/testoise: leak\.test\.js used more than 300 MB of memory and was stopped[^\n]*your Vitest ran it: passed/,
	},
	// A copy that waits for what will not come is ended and its file is the project's Vitest's; one that computes, or waits for a program, is not.
	{
		name: "silent-copy",
		project: "silent",
		env: { TESTOISE_QUIET_S: "2" },
		tells:
			/testoise: hang\.test\.js gave no sign of life[^\n]*your Vitest ran it: passed/,
	},
	{
		name: "runaway-no-fallback",
		project: "runaway",
		ours: ["--no-fallback"],
		env: { TESTOISE_LIMIT_MB: "300" },
		steps: [{ exit: 1 }],
		tells: /it used more than 300 MB of memory and was stopped/,
	},

	// The settings' own reporters are called for a run where all passes, too (junit.xml is compared).
	{ name: "junit-pass", project: "report-pass" },
	{ name: "junit", project: "report" },
	{
		name: "json",
		project: "report",
		args: ["--reporter=json", "--outputFile=out.json"],
	},
	{ name: "github", project: "report", args: ["--reporter=github-actions"] },
	{
		name: "own-reporter",
		project: "report",
		args: ["--reporter=./own-reporter.mjs"],
	},
	{ name: "verbose", project: "report", args: ["--reporter=verbose"] },

	// What the settings read while they are loaded: a change must be noticed.
	{
		name: "stale-list",
		project: "stale",
		steps: [{}, { write: { "list.json": '["b.test.js"]' } }],
	},
	{
		name: "stale-variable",
		project: "stale",
		steps: [{}, { env: { PART: "b" } }],
	},

	// Work left at Bun's helpers by what the parent loads (core/helpers.cjs), and the same used in set-up, hooks and tests.
	{
		name: "helpers-load",
		project: "helpers-load",
		ignore: [/^.*leaves .* at work.*\n/gm],
	},
	{ name: "helpers-use", project: "helpers-use" },
];
