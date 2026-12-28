// bun cli.ts [--config jest.config.js] [--workers 4 | --copies 4 [--per 1] [--no-hold]] [--out results.json] [--testoise dir] [--testoise-cache dir]
//            [--page jsdom|happy-dom] [--rebuild] [--no-aot] [--build-only] [--no-fallback] [--plain-by-source] [--every N] [--shuffle seed] [test path patterns]
// Two ways to run: --workers: long-lived processes that take one file after another. --copies: one process loads the program and runs the
// set-up files once, then each test file (or --per files) runs in a fork of it, that many at a time (macOS).
// Run it in the project's folder, with the environment variables the project's test command sets. Jest's own flags mean what they mean to Jest (flags.ts);
// one that is not honoured here, a setting that is not, or a program that cannot be built hands the whole run to the project's Jest, with one line that says why.
// Brings the compiled program up to date (nothing, a patch of the edited files, or a full build), then runs the test files on it.

import { dlopen } from "bun:ffi";
import {
	appendFileSync,
	closeSync,
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	readSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "fs";
import { createRequire } from "module";
import { cpus } from "os";
import { basename, dirname, relative, resolve } from "path";
import { rewind } from "../native";
import { AGENTS } from "./agents.cjs";
import { alikeStub } from "./alikestub";
import { readMods } from "./bundle";
import { claim, lock, runDir } from "./cache";
import { abandoned, calledOff, give, keep, ran, takeAlong } from "./called-off";
import { compare } from "./compare";
import { asScript, coreList, emit, LIST, plain, useEdits } from "./emit";
import { isCI, jestFlags } from "./flags";
import { freezeStub } from "./freezestub";
import { fromJest } from "./from-jest";
import { over, silent, wasStopped, watch } from "./guard";
import type { Ask } from "./make";
import { projects } from "./projects";
import { quick } from "./quick";
import { adopt, changedVars, harmless } from "./refresh";
import { useParser } from "./skin";
import { follow, look, mark, reads, type S, tree } from "./stamp";
import { useTail } from "./tail";
import { teller } from "./tell";

takeAlong(); // before anything is started

import type { Run } from "./reuse";

const argv = process.argv.slice(2),
	take = (n: string, d = "") => {
		const i = argv.indexOf(n);
		return i < 0 ? d : argv.splice(i, 2)[1]!;
	},
	flag = (n: string) => {
		const i = argv.indexOf(n);
		if (i >= 0) argv.splice(i, 1);
		return i >= 0;
	};
const cwd = process.cwd(),
	core = import.meta.dir;
const out = take("--out"),
	raw = take("--raw"),
	rebuild = flag("--rebuild"),
	noAot = flag("--no-aot"),
	buildOnly = flag("--build-only"),
	extra = take("--compile-args"),
	every = +take("--every", "1"),
	onNode = take("--node"),
	seed = +take("--shuffle", "0");
const workersFlag = take("--workers"),
	copiesFlag = take("--copies"),
	per = take("--per", "1"),
	limit = take("--limit", ""),
	noHold = flag("--no-hold"),
	noWarm = flag("--no-warm"),
	nodeToo = flag("--node-too"),
	second =
		take("--testoise-node") || (nodeToo ? (Bun.which("node") ?? "node") : ""),
	v8 = flag("--v8"),
	strict = flag("--no-fallback"),
	fallback = !strict && !onNode,
	sourceScan = flag("--plain-by-source");
const testoiseFlag = take("--testoise"),
	cacheFlag = take("--testoise-cache"); // (not --cache: that is a switch of Jest's)
// --page jsdom or happy-dom: the project's own one instead of our page (otherpage.cjs). Only where each file has a process state of its own.
const page = take("--page", "testoise");
// Kept results (README). --reuse runs every file whose result cannot be shown to be what it was; --changed-code what an edit can have changed.
const checking = flag("--reuse=check"),
	reusing = flag("--reuse") || checking,
	changedOnly = flag("--changed-code"),
	reuseDays = +take("--reuse-days", "7");
const other = page === "testoise" ? "" : page;
// `debug <files>` and `compare [flags]`: see README.
const command =
	argv[0] === "debug" || argv[0] === "compare" ? argv.shift() : undefined;
// What is left is Jest's.
const { jest: flags, paths, refused } = jestFlags(argv);
const config = resolve(
	flags.config ??
		[
			"jest.config.js",
			"jest.config.ts",
			"jest.config.mjs",
			"jest.config.cjs",
			"jest.config.cts",
			"jest.config.json",
			"package.json",
		].find((f) => existsSync(f))!,
);
const jestBin = createRequire(config)
	.resolve("jest/package.json")
	.replace("package.json", "bin/jest.js");
const jestArgs = () => {
	const l: string[] = [];
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--config" || argv[i] === "-c") {
			i++;
			continue;
		}
		if (argv[i]!.startsWith("--config=")) continue;
		l.push(argv[i]!);
	}
	return ["--config", config, ...l];
};
// What a run cost, for measuring testoise itself (TESTOISE_STATS=1).
const stat = (line: string) => {
	if (process.env.TESTOISE_STATS) process.stderr.write(`${line.trimEnd()}\n`);
};
let stopBegun = async () => {};
// The whole run by the project's own Jest, with what it was given.
const hand = async (why = ""): Promise<never> => {
	if (calledOff) return new Promise<never>(() => {}); // a killed child is no reason to start another
	await stopBegun();
	unlock();
	if (strict) {
		process.stderr.write(
			`testoise cannot run this: ${why || "only Jest does this"}\n`,
		);
		process.exit(1);
	}
	if (why)
		process.stderr.write(`testoise: ${why}; running your Jest instead.\n`);
	return give([Bun.which("node")!, jestBin, ...jestArgs()]);
};
// Anything of ours that breaks (a damaged cache, a fault in this file): the project's Jest gives the answer, and the program is made anew next time.
// What is kept between runs, so that the next one starts anew: what a damaged cache needs.
const forget = () => {
	for (const f of [
		"stamp.json",
		"settings.json",
		"times.json",
		"needs.json",
		"warm.json",
		"calm.txt",
		"stock.json",
		"plain.json",
		"node.json",
		"same.json",
		"frames.json",
	])
		try {
			rmSync(dir + "/" + f, { force: true });
		} catch {}
};
let broken_ = false;
const broke = async (e: any) => {
	if (broken_) process.exit(1);
	broken_ = true;
	forget();
	await hand(
		`something of ours went wrong (${String(e?.message ?? e)
			.split("\n")[0]!
			.slice(0, 200)})`,
	);
};
for (const k of ["uncaughtException", "unhandledRejection"] as const)
	process.on(k, broke);
if (command === "debug")
	await give([
		Bun.which("node")!,
		"--inspect-brk",
		jestBin,
		"--runInBand",
		...jestArgs(),
	]);
if (command === "compare")
	process.exit(
		await compare(
			[Bun.which("node")!, jestBin, "--config", config],
			[
				process.execPath,
				"--no-install",
				import.meta.path,
				"--config",
				config,
				...(testoiseFlag ? ["--testoise", testoiseFlag] : []),
				...(cacheFlag ? ["--testoise-cache", cacheFlag] : []),
				"--no-fallback",
				...(page !== "testoise" ? ["--page", page] : []),
				...(second ? ["--node-too", "--testoise-node", second] : []),
				...(copiesFlag ? ["--copies", copiesFlag] : []),
				...(rebuild ? ["--rebuild"] : []),
			],
			jestArgs().slice(2),
		),
	);
if (
	other &&
	(!["jsdom", "happy-dom"].includes(other) ||
		per !== "1" ||
		onNode ||
		second ||
		workersFlag)
) {
	console.error(
		"NOT YET: --page takes testoise, or jsdom or happy-dom (one file per copy, without --workers, --node or --node-too)",
	);
	process.exit(2);
}
if (refused.length)
	await hand(
		`${refused.join(", ")} ${refused.length > 1 ? "are" : "is"} not supported`,
	);
if (flags.listTests) await hand();
const testoise = resolve(testoiseFlag || core + "/../..");
const base = resolve(
	cacheFlag ||
		cwd +
			"/node_modules/.cache/jest-aot/" +
			Bun.hash(config + other).toString(36),
);
if (!claim(base, !!cacheFlag)) {
	console.error(
		`testoise did not make ${base}, and it holds other files: it is not used as a cache`,
	);
	process.exit(1);
}
// Where they do not apply, the run is an ordinary one, and says so.
const cannot =
	reusing && changedOnly
		? "with both"
		: flags.testNamePattern !== undefined
			? "with -t"
			: flags.updateSnapshot
				? "with -u"
				: other
					? "with --page"
					: onNode || v8
						? "with --node or --v8"
						: workersFlag || per !== "1"
							? "without --copies and --per 1"
							: "";
if ((reusing || changedOnly) && cannot)
	console.error(
		`--reuse and --changed-code do nothing ${cannot}: running everything asked for`,
	);
const mode: Run["mode"] | "" = cannot
	? ""
	: checking
		? "check"
		: reusing
			? "strict"
			: changedOnly
				? "changed"
				: "";
// A run that records has a program of its own: the program of other runs holds nothing for it.
const dir = mode ? base + "/rec" : base;
if (flags.clearCache) {
	rmSync(base, { recursive: true, force: true });
	console.log("Cleared " + base);
	process.exit(0);
}
const where = { testoise, jest: jestBin, config };
mkdirSync(dir, { recursive: true });
const mine = runDir(dir); // this run's own files
// The patch as it was when this run had looked for edits: another run may write a new one.
const patchFile = mine + "/patch.cjs";
let unlock = () => {};
const settings = (): any =>
	existsSync(dir + "/settings.json")
		? JSON.parse(readFileSync(dir + "/settings.json", "utf8"))
		: { written: {} };
// What the settings ask for that only Jest itself does.
const several = (w: any) => w.projects?.length > 1;
// Whether a run with no test file passes, as Jest decides it (-o and --changedSince with nothing changed do).
const emptyPasses = () =>
	!!(flags.passWithNoTests ?? written().passWithNoTests) ||
	(!paths.length &&
		!flags.testPathPatterns &&
		!!(flags.onlyChanged || flags.changedSince !== undefined));
const unsupported = (w: any) =>
	[
		several(w) &&
			w.projects.some((p: any) => typeof p !== "object") &&
			"projects given as paths",
		several(w) && flags.shard && "--shard with several projects",
		(w.collectCoverage || (w.coverageThreshold && flags.ci)) &&
			"coverage (collectCoverage)",
		w.notify && "notify",
		w.watchPlugins && false,
	]
		.filter(Boolean)
		.join(", ");
const written = () => settings().written;
// What CI, -u and --silent mean is decided by this run, not by the one that built the program. All processes of the run read it here.
const ci = flags.ci ?? isCI(process.env);
process.env.TESTOISE_SNAPSHOTS = flags.updateSnapshot
	? "all"
	: ci
		? "none"
		: "new";
if (flags.testNamePattern !== undefined)
	process.env.TESTOISE_GREP = flags.testNamePattern;
if (flags.testTimeout) process.env.TESTOISE_TIMEOUT = String(flags.testTimeout);
if (flags.colors || (flags.colors !== false && process.stderr.isTTY))
	process.env.FORCE_COLOR ??= "1";
const asNumber = (w: string | number | undefined) =>
	w === undefined
		? 0
		: String(w).endsWith("%")
			? Math.max(1, Math.floor((cpus().length * parseFloat(String(w))) / 100))
			: +w;
const maxWorkers = () =>
	flags.runInBand
		? 1
		: asNumber(flags.maxWorkers) ||
			asNumber(written().maxWorkers) ||
			Math.max(1, cpus().length - 1);
let workers = +workersFlag || 0,
	copies = flags.runInBand
		? 1
		: asNumber(flags.maxWorkers) || +(copiesFlag || 0);
if (!workers && !copies) copies = maxWorkers();
const now = () => performance.now(),
	secs = (t: number) => ((now() - t) / 1000).toFixed(2) + " s",
	env = {
		...process.env,
		NODE_ENV: process.env.NODE_ENV || "test",
		BUN_ENABLE_CRASH_REPORTING: "0",
	};
if (other) env.TESTOISE_PAGE = other;
else delete env.TESTOISE_PAGE;
env.TESTOISE_OLD_STYLES = process.env.TESTOISE_OLD_STYLES ?? dir + "/oldstyles";
// --v8: the tests check V8's error texts and stack traces (skin.ts, v8.cjs).
if (v8) process.env.TESTOISE_V8_SKIN = env.TESTOISE_V8_SKIN = "1";
const read = (f: string) => JSON.parse(readFileSync(dir + "/" + f, "utf8"));

const failed = (said: string): never => {
	const no = said.match(
		/^NOT YET: this runner has no support for (.*?)(?: in the Jest settings)?\.?$/m,
	)?.[1];
	throw new Error(no ? `no support for ${no}` : "collecting failed:\n" + said);
};
// The reporters Jest would use, by name: with its own two alone, the everyday report is ours (print.ts).
const reportersOf = (own: any) => {
	const named: string[] | undefined = (
		flags.reporters ? [flags.reporters].flat() : own.reporters
	)?.map((r: any) => [r].flat()[0]);
	return {
		named,
		listeners: !!(
			own.preset ||
			own.testResultsProcessor ||
			named?.some((r) => !["default", "summary"].includes(r))
		),
	};
};
// What the run says when it has ended, or as it goes (tell.ts).
const told = (run: {
	total: number;
	start: number;
	dirs: { base: string; node: string }[];
	patterns: string[];
}) => {
	const own = written(),
		silent = flags.silent ?? own.silent,
		verbose = flags.verbose ?? own.verbose ?? (run.total === 1 && !silent);
	const { named, listeners } = reportersOf(own);
	const color = !!+(env.FORCE_COLOR ?? "0"),
		agent = !named && AGENTS.some((k) => env[k]);
	// A project's own reporter beside Jest's default one (which we print ourselves until something needs Jest) is started late.
	const late =
		listeners &&
		!verbose &&
		!flags.json &&
		!own.preset &&
		!!named?.includes("default");
	return teller({
		core,
		dir,
		cwd,
		env,
		late,
		keep: listeners || !!flags.json,
		jest:
			listeners ||
			!!flags.json ||
			(!!verbose && run.dirs.length > 1) /* a line that names its project */,
		silent,
		live: !!process.stderr.isTTY,
		quiet: agent || (!!named && !named.includes("default")),
		mute: !!named && !named.includes("default") && !named.includes("summary"),
		head: {
			config,
			total: run.total,
			start: run.start,
			dirs: run.dirs,
			argv: Object.fromEntries(
				Object.entries({
					_: run.patterns,
					ci,
					verbose: flags.verbose,
					silent: flags.silent,
					noStackTrace: flags.noStackTrace,
					expand: flags.expand,
					json: flags.json,
					outputFile: flags.outputFile,
					reporters: flags.reporters,
					updateSnapshot: flags.updateSnapshot,
					testNamePattern: flags.testNamePattern,
					useStderr: flags.useStderr,
					passWithNoTests: flags.passWithNoTests,
				}).filter(([, v]) => v !== undefined),
			),
		},
		said: {
			verbose: !!verbose,
			expand: flags.expand ?? own.expand,
			cwd,
			config,
			color,
			rootDir: resolve(dirname(config), own.rootDir ?? "."),
			slow: own.slowTestThreshold ?? 5,
			name: own.displayName,
			noStackTrace: flags.noStackTrace,
		},
		ran: {
			silent: flags.silent ?? own.silent,
			patterns: run.patterns,
			byPath: flags.runTestsByPath,
			changed: flags.onlyChanged,
			related: flags.findRelatedTests,
			names: flags.testNamePattern,
		},
	});
};
const jest = (to: string) => [
	Bun.which("node")!,
	where.jest,
	"--config",
	config,
	"--testRunner",
	core + "/collect.cjs",
	"--reporters=default",
	"--testResultsProcessor",
	core + "/pass.cjs",
	"--silent",
	"--coverage=false",
	"-i",
	"--json",
	"--outputFile",
	to + "/jest.json",
];
const noted = new Set<string>();
// What a collecting Jest left. A test file it could not even start (a mistake in its first comment, an environment that isn't there) stays on
// the list as one that fails to load; the project's own Jest then says what is wrong with it.
const got = (to: string, said: string) => {
	if (!existsSync(to + "/jest.json") || /^NOT YET: /m.test(said))
		failed(said.slice(-3000));
	for (const l of said.match(/^NOTE .*$/gm) ?? [])
		if (!noted.has(l)) {
			noted.add(l);
			console.error(l);
		}
	const text = existsSync(to + "/mods.json")
			? readFileSync(to + "/mods.json", "utf8")
			: "",
		end = text.indexOf("\n"),
		head = text ? JSON.parse(text.slice(0, end)) : null;
	const rows = JSON.parse(readFileSync(to + "/jest.json", "utf8"))
		.testResults.filter((r: any) => r.status === "failed")
		.map((r: any) => {
			if (head?.tests.includes(r.name)) failed(r.message);
			return [
				r.name,
				{
					cond: "",
					code: `throw new Error(${JSON.stringify("Jest could not start this file: " + r.message)})`,
					links: {},
					esm: false,
				},
			];
		});
	// An edited file may have been translated too, as one of the edited sources.
	const body = text.slice(end + 1),
		not = rows.map(([p]: [string]) => `[${JSON.stringify(p)},`);
	return {
		head,
		body: not.length
			? body
					.split("\n")
					.filter((l) => !not.some((n: string) => l.startsWith(n)))
					.join("\n")
			: body,
		rows,
	};
};
const collect = async (to: string, args: string[], more: object = {}) => {
	mkdirSync(to, { recursive: true });
	for (const f of ["mods.json", "jest.json"])
		rmSync(to + "/" + f, { force: true });
	const said = (
		await ran([...jest(to), ...args], {
			env: { ...env, TESTOISE_OUT_DIR: to, TESTOISE_KEEP: dir, ...more },
			stdout: "ignore",
			stderr: "pipe",
		})
	).stderr;
	const { head, body, rows } = got(to, said);
	if (!head) failed(said.slice(-3000));
	for (const [p] of rows) {
		head.tests.push(p);
		head.conds[p] = "";
	}
	if (rows.length)
		writeFileSync(
			to + "/mods.json",
			JSON.stringify(head) +
				"\n" +
				body +
				rows.map((r: any) => JSON.stringify(r) + "\n").join(""),
		);
};
const onlyStaleSnapshots = (file: string) => {
	if (!existsSync(file)) return false;
	const r = JSON.parse(readFileSync(file, "utf8"));
	return (
		!!r.snapshot?.failure &&
		!r.numFailedTests &&
		!r.numFailedTestSuites &&
		!r.numRuntimeErrorTestSuites &&
		!r.runExecError
	);
};
// The first build: four collectors side by side, each with its share of the test files, then one list from all of them.
const collectAll = async (to: string, n: number) => {
	rmSync(to + "/parts", { recursive: true, force: true });
	mkdirSync(to + "/parts/claims", { recursive: true });
	const parts = await Promise.all(
		Array.from({ length: n }, async (_, i) => {
			const at = `${to}/parts/${i + 1}`;
			mkdirSync(at, { recursive: true });
			const p = Bun.spawn(
				[
					...jest(at),
					"--passWithNoTests",
					"--testSequencer",
					core + "/share.cjs",
					`--shard=${i + 1}/${n}`,
				],
				{
					env: {
						...env,
						TESTOISE_OUT_DIR: at,
						TESTOISE_KEEP: dir,
						TESTOISE_CLAIMS: to + "/parts/claims",
					},
					stdout: "ignore",
					stderr: "pipe",
				},
			);
			const said = await new Response(p.stderr).text();
			await p.exited;
			// Jest also ends with 1 when a .snap file has lost its test (renamed, deleted): nothing is missing from the list then.
			if (p.exitCode && !onlyStaleSnapshots(at + "/jest.json"))
				failed(
					"collecting ended with " +
						p.exitCode +
						" (a program with files missing would be made)\n" +
						said.slice(-2000),
				);
			return got(at, said);
		}),
	);
	const heads = parts.map((p) => p.head).filter(Boolean),
		rows = parts.flatMap((p) => p.rows),
		names = [...heads.flatMap((h) => h.tests), ...rows.map(([p]) => p)];
	if (!heads.length) failed("no test files");
	if (new Set(heads.map((h) => h.config.id)).size > 1)
		failed(
			"NOT YET: this runner has no support for several projects in the Jest settings.",
		);
	if (new Set(names).size !== names.length)
		failed("a test file was handed out twice");
	writeFileSync(
		to + "/mods.json",
		JSON.stringify({
			...heads[0],
			tests: names,
			envs: Object.assign({}, ...heads.map((h) => h.envs)),
			conds: Object.assign(
				{},
				...rows.map(([p]) => ({ [p]: "" })),
				...heads.map((h) => h.conds),
			),
			docs: Object.assign({}, ...heads.map((h) => h.docs)),
			missing: [...new Set(heads.flatMap((h) => h.missing))],
			read: [...new Set(heads.flatMap((h) => h.read))],
		}) + "\n",
	);
	for (const p of parts)
		appendFileSync(
			to + "/mods.json",
			p.body + p.rows.map((r: any) => JSON.stringify(r) + "\n").join(""),
		);
	rmSync(to + "/parts", { recursive: true, force: true });
};
// `loads`: what else decides how the project's files are read: its own translators and resolver.
const ourFiles = () => [
	...readdirSync(core)
		.filter((f) => /\.(ts|cjs|js)$/.test(f))
		.map((f) => core + "/" + f),
	testoise + "/dist/dom/page.js",
	testoise + "/dist/jest/environment.cjs",
	...readdirSync(testoise + "/src/dom")
		.filter((f) => /^edit(s.*|-tools)\.ts$/.test(f))
		.map((f) => testoise + "/src/dom/" + f),
	testoise + "/src/host.ts",
	core + "/memo.js",
];
const settingsNow = (rootDir: string, loads: string[]) =>
	reads(settings().reads ?? { files: [], dirs: [], env: [] }) +
	" " +
	mark(
		[...new Set([cwd, dirname(config), rootDir])],
		follow([config, ...loads]),
		ourFiles(),
	);
// And what the program was asked for by this run's flags.
const markOf = (stamp: any) =>
	settingsNow(stamp.rootDir, stamp.loads ?? []) +
	onNode +
	(v8 ? " v8" : "") +
	(env.TESTOISE_PAGE ? " " + env.TESTOISE_PAGE : "");
const tracing = [Bun.which("node")!, core + "/trace.cjs", config];
// Only variables differ: the settings are read again, and the program is kept if nothing it is made from has changed (refresh.ts).
let refused_ = "";
const refresh = async () => {
	if (rebuild || !existsSync(dir + "/stamp.json")) return;
	const t = now(),
		stamp = read("stamp.json"),
		is = markOf(stamp);
	if (
		is === stamp.settings ||
		!changedVars(stamp.settings, is)?.length ||
		(!noAot && !stamp.aot)
	)
		return;
	const found = await harmless({
		dir,
		stamp,
		now: is,
		cwd,
		config,
		trace: tracing,
		env,
	});
	if ("no" in found) {
		refused_ = found.no;
		return;
	}
	adopt(dir, stamp, found, () => markOf(stamp));
	process.stderr.write(
		`the program is kept: ${found.names.join(", ")} changed, and nothing it is made from (checked in ${secs(t)})\n`,
	);
};
// The two processes that hold the whole program at once give memory back as soon as they free it, not later: 1.3 GB at most
// instead of 2.2 in the compiler on Sentry, the same output in the same time. (Not for the programs that run tests.)
const PURGE = { MIMALLOC_PURGE_DELAY: "0" };
const compile = async () => {
	const r = await ran(
		[
			process.execPath,
			"build",
			"--compile",
			"--aot",
			"--no-compile-runtime",
			"--compile-exec-argv=--no-install",
			"--aot-allow-code-from-disk",
			...extra.split(" ").filter(Boolean),
			"full.cjs",
			...readdirSync(dir).filter((f) => /^part\d+\.cjs$/.test(f)),
			"--outfile",
			"full.aot.new",
		],
		{
			cwd: dir,
			env: { ...process.env, ...PURGE },
			stdout: "pipe",
			stderr: "pipe",
		},
	);
	if (r.exitCode)
		throw new Error(
			"compiling failed:\n" +
				r.stderr.toString().slice(-3000) +
				r.stdout.toString().slice(-2000),
		);
	freezeStub(dir + "/full.aot.new");
	alikeStub(dir + "/full.aot.new");
	renameSync(dir + "/full.aot.new", dir + "/full.aot");
};
// In most runs nothing was edited: then the program that is there is right. Its parent process starts at once and loads while this one still looks for edits; it starts no
// test before it hears that there were none. With edits it is stopped, and the launcher starts over with the new program.
const locked = async <T>(what: () => Promise<T>) => {
	const held = await lock(dir);
	unlock = held.free;
	try {
		return await what();
	} finally {
		unlock();
	}
};
if (!env.TESTOISE_TRUST) await locked(refresh).catch(() => {}); // what fails here fails again in the full build, which says it
const ahead =
	!mode &&
	copies > 0 &&
	!env.TESTOISE_TRUST &&
	!rebuild &&
	!buildOnly &&
	!onNode &&
	!noAot &&
	["stamp.json", "full.aot"].every((f) => existsSync(dir + "/" + f)) &&
	!["patch.cjs", "hooks.json"].some((f) => existsSync(dir + "/" + f));
const out_ = mine + "/copies",
	go = ahead ? `${out_}/go-${process.pid}` : "";
let begun: ReturnType<typeof begin> | undefined,
	looked = false;
const stopAhead = async () => {
	if (!begun) return;
	writeFileSync(go + ".no", "");
	await begun.exited;
	begun = undefined;
};
stopBegun = stopAhead;
const full = async (why: string) => {
	await stopAhead();
	let t = now();
	for (const f of [
		"stamp.json",
		"patch.cjs",
		"noshare.json",
		"warm.json",
		"calm.txt",
		"stock.json",
		"plain.json",
		"node.json",
		"same.json",
	])
		rmSync(dir + "/" + f, { force: true }); // what earlier runs have learnt was learnt with the program before
	rmSync(dir + "/quick", { recursive: true, force: true });
	process.stderr.write(`testoise: building the program (${why})\n`);
	rmSync(dir + "/options.json", { force: true });
	{
		const r = await ran(tracing, { cwd, env, stdout: "pipe", stderr: "pipe" });
		if (r.exitCode)
			throw new Error(
				"the Jest settings could not be read:\n" +
					r.stderr.toString().slice(-2000),
			);
		const {
				written: w,
				normal,
				writes,
				...seen
			} = JSON.parse(r.stdout.toString().trimEnd().split("\n").at(-1)!),
			no = unsupported(w);
		if (no) throw new Error("no support for " + no);
		keep(
			dir + "/settings.json",
			JSON.stringify({ written: w, reads: seen, normal, writes }),
		);
		if (several(w)) return;
	}
	rmSync(dir + "/maps", { recursive: true, force: true });
	rmSync(dir + "/frames.json", { force: true });
	// The run on Node is of the same files as translated for the run that started it: they are not translated again.
	const had = onNode ? process.env.TESTOISE_COLLECTED : undefined;
	if (had) {
		copyFileSync(had + "/mods.json", dir + "/mods.json");
		if (existsSync(had + "/maps"))
			cpSync(had + "/maps", dir + "/maps", { recursive: true });
	} else await collectAll(dir, copies || workers);
	const c = secs(t);
	t = now();
	Bun.gc(true); // what the collectors' lists took here is not held beside the next two steps
	const ask: Ask = { dir, where, node: onNode, record: !!mode },
		made = await ran(
			[
				process.execPath,
				"--no-install",
				core + "/make.ts",
				JSON.stringify(ask),
			],
			{
				cwd,
				env: { ...process.env, ...PURGE },
				stdout: "ignore",
				stderr: "pipe",
			},
		);
	if (made.exitCode)
		throw new Error(
			"the program could not be written:\n" + made.stderr.slice(-3000),
		);
	process.stderr.write(made.stderr);
	const b = read("made.json"),
		info = {
			config: b.config,
			global: b.global,
			environment: b.environment,
			read: b.read,
		},
		files: Record<string, S> = b.files;
	for (const p of b.snaps) snaps.add(p);
	const loads = [
		...(info.config.transform ?? []).map((x: any) => x[1]),
		info.config.resolver,
	].filter(
		(p) =>
			typeof p === "string" && p[0] === "/" && !p.includes("/node_modules/"),
	);
	const bu = secs(t);
	t = now();
	if (!noAot) await compile();
	if (info.global.globalSetup || info.global.globalTeardown)
		writeFileSync(
			dir + "/hooks.json",
			JSON.stringify({ global: info.global, config: info.config }),
		);
	else rmSync(dir + "/hooks.json", { force: true });
	keep(
		dir + "/stamp.json",
		JSON.stringify({
			rootDir: info.config.rootDir,
			roots: info.config.roots,
			moduleFileExtensions: info.config.moduleFileExtensions,
			speedEdits: info.config.testEnvironmentOptions?.speedEdits !== false,
			testRegex: info.config.testRegex,
			translators: [
				...(info.config.transform ?? []).map((x: any) => x[1]),
				info.config.resolver,
			].filter((p) => typeof p === "string"),
			translated: info.read,
			environment: info.environment,
			testMatch: info.config.testMatch,
			ignored: [
				...(info.config.testPathIgnorePatterns ?? []),
				...(info.config.modulePathIgnorePatterns ?? []),
			],
			loads,
			settings: markOf({ rootDir: info.config.rootDir, loads }),
			aot: !noAot,
			files,
		}),
	);
	stat(
		`collect ${c}, bundle ${bu} (${b.modules} modules, ${b.mb.toFixed(1)} MB, ${b.unreadable} unreadable, ${b.missing} not found), compile ${secs(t)}\n`,
	);
};
// Is a new file a test? Jest's own matcher says so: its patterns use signs that Bun's Glob doesn't know, such as `(a|b)` and `?(x)`.
const isTest = (stamp: any) => {
	const { globsToMatcher } = createRequire(
		createRequire(where.jest).resolve("@jest/core"),
	)("jest-util");
	const glob = stamp.testMatch?.length
			? globsToMatcher(stamp.testMatch)
			: () => false,
		regex = (stamp.testRegex ?? []).map((r: string) => new RegExp(r)),
		not = (stamp.ignored ?? []).map((r: string) => new RegExp(r));
	return (p: string) =>
		!not.some((r: RegExp) => r.test(p)) &&
		(glob(p) || regex.some((r: RegExp) => r.test(p)));
};
const snaps = new Set<string>();
// Only the edited files are translated, into a patch that the compiled program loads over its own copies.
const update = async () => {
	if (rebuild || !existsSync(dir + "/stamp.json"))
		return full(rebuild ? "asked" : "first run");
	const t = now(),
		stamp = read("stamp.json"),
		base = read("ids.json") as {
			ids: string[];
			tests: string[];
			conds: Record<string, string>;
			cores: string[];
		},
		inBase = new Set(base.ids),
		tests = new Set(base.tests);
	rmSync(dir + "/patch.cjs", { force: true });
	const mk = markOf(stamp);
	if (mk !== stamp.settings || (!noAot && !stamp.aot)) {
		const a = new Set(stamp.settings.split(" "));
		return full(
			"changed: " +
				(refused_ ? refused_ + ": " : "") +
				mk
					.split(" ")
					.filter((x) => !a.has(x))
					.join(" "),
		);
	}
	const walked = tree(stamp, snaps),
		inside = new Set(walked),
		all = [
			...walked,
			...Object.keys(stamp.files).filter(
				(p) => !inside.has(p) && existsSync(p),
			),
		],
		seen = new Set(all),
		added = all.filter((p) => !stamp.files[p]),
		gone = Object.keys(stamp.files).filter((p) => !seen.has(p));
	const changed = all.filter(
		(p) =>
			inBase.has(p) &&
			stamp.files[p] &&
			look(p, stamp.files[p])[2] !== stamp.files[p][2],
	);
	const manifest = [
		...added,
		...gone,
		...all.filter(
			(p) =>
				p.endsWith("/package.json") &&
				stamp.files[p] &&
				look(p, stamp.files[p])[2] !== stamp.files[p][2],
		),
	].find((p) => p.endsWith("/package.json"));
	if (manifest) return full("changed: " + manifest);
	const spec = { test: added.length ? isTest(stamp) : () => false },
		todo = new Set(changed);
	for (const p of added) if (spec.test(p)) todo.add(p);
	// A new or missing file can change what an import elsewhere means: a.ts beside a.tsx, a/index.ts, __mocks__/a.ts, an import that found nothing before.
	const moved = [...added, ...gone];
	if (moved.length) {
		const key = (p: string) =>
				p.replace(/\.[^./]+$/, "").replace(/\/index$/, ""),
			keys = new Set(moved.map(key)),
			mocks = moved
				.filter((p) => p.includes("/__mocks__/"))
				.map((p) => key(p.split("/__mocks__/").pop()!));
		for (const [p, links, open] of read("links.json") as [
			string,
			[string, string, string][],
			number,
		][])
			if (
				seen.has(p) &&
				(open ||
					links.some(
						([n, to, manual]) =>
							keys.has(key(to)) ||
							(manual && keys.has(key(manual))) ||
							mocks.some((k) => k === n || key(to).endsWith("/" + k)),
					))
			)
				todo.add(p);
	}
	if (!todo.size && !gone.length) {
		stat(`program is up to date (checked in ${secs(t)})`);
		return true;
	}
	await stopAhead();
	const cores = new Set<string>(),
		unreadable: string[] = [],
		ids = new Map(base.ids.map((p, i) => [p, i]));
	let mods: [string, any][] = [],
		envs: Record<string, string | null> = {},
		docs: Record<string, any> = {},
		conds: Record<string, string> = {};
	if (todo.size) {
		writeFileSync(
			dir + "/only.json",
			JSON.stringify({
				files: [...todo],
				known: base.ids.filter((p) => !todo.has(p)),
			}),
		);
		// Jest starts one test file of each kind of environment, for the edited sources, and the edited test files themselves: it knows which environment each asks for.
		const small = [...tests]
				.filter((p) => seen.has(p) && !todo.has(p))
				.sort((a, b) => statSync(a).size - statSync(b).size),
			kinds = new Set(Object.values(base.conds));
		const run = new Set([
			...([...kinds]
				.map((k) => small.find((p) => base.conds[p] === k))
				.filter(Boolean) as string[]),
			...[...todo].filter((p) => tests.has(p) || spec.test(p)),
		]);
		await collect(dir + "/new", ["--runTestsByPath", ...run], {
			TESTOISE_ONLY_FILES: dir + "/only.json",
		});
		{
			const got = readMods(dir + "/new");
			mods = got.mods;
			conds = got.info.conds;
			for (const p of run) {
				envs[p] = got.info.envs?.[p] ?? null;
				docs[p] = got.info.docs?.[p] ?? null;
			}
		}
		if (!mods.length)
			return full("the edited files could not be translated alone");
	}
	for (const [p] of mods) if (!ids.has(p)) ids.set(p, ids.size);
	useEdits(await import(testoise + "/src/dom/edits.ts"));
	useParser(config);
	useTail(config);
	const HEAD =
			"// @bun @bun-cjs\n(function(exports, require, module, __filename, __dirname) {" +
			(onNode ? "" : LIST) +
			"const __R = globalThis.__R, __d = __R.def;\n",
		o = [HEAD],
		lines: number[] = [];
	let line = onNode ? 3 : 4;
	const less = new Set(gone),
		list = [
			...base.tests.filter((p) => !less.has(p)),
			...added.filter((p) => spec.test(p)),
		],
		opts = { speedEdits: stamp.speedEdits, tests: new Set(list) } as Parameters<
			typeof emit
		>[6];
	if (mode)
		opts.rec = (await import("./units")).recorder(
			config,
			stamp.rootDir,
			read("units.json").next,
		);
	if (onNode)
		opts.out = (i, _, code) => {
			const s = `__R.sources[${i}] = ${JSON.stringify(asScript(code))};\n`;
			o.push(s);
			line++;
		};
	for (const [p, m] of mods) {
		lines.push(line);
		const s = emit(ids.get(p)!, p, m, ids, cores, unreadable, opts);
		o.push(s);
		line += s.split("\n").length - 1;
	}
	lines.push(line);
	o.push(
		`__R.patch = {lines: ${JSON.stringify(lines)}, ids: ${JSON.stringify(mods.map(([p]) => ids.get(p)))}}; Object.assign(__R.core, {${coreList([...cores].filter((c) => !base.cores.includes(c)))}}); for (const p of ${JSON.stringify(gone)}) __R.byPath.delete(p); __R.tests = ${JSON.stringify(list)}; Object.assign(__R.envs, ${JSON.stringify(envs)}); Object.assign(__R.conds, ${JSON.stringify(conds)}); Object.assign(__R.docs, ${JSON.stringify(docs)});\n})\n`,
	);
	keep(dir + "/patch.cjs", plain(o.join("")));
	opts.rec?.write(dir + "/units.patch.json");
	stat(
		`patched ${mods.length} files (changed ${changed.length}, new ${added.length}, gone ${gone.length}) in ${secs(t)}\n`,
	);
};
const built = async () => {
	unlock = (await lock(dir)).free;
	try {
		if (existsSync(dir + "/settings.json") && several(written()))
			rmSync(dir + "/stamp.json", { force: true });
		const r = await update();
		const no = unsupported(written());
		if (no) await hand("no support for " + no);
		if (existsSync(dir + "/patch.cjs"))
			copyFileSync(dir + "/patch.cjs", patchFile);
		unlock();
		return r;
	} catch (e: any) {
		unlock();
		if (!fallback) throw e;
		if (e instanceof SyntaxError) forget();
		const [first, ...rest] = String(e.message).split("\n");
		if (rest.length) process.stderr.write(rest.slice(-30).join("\n") + "\n");
		return hand(
			"the program could not be built (" + first!.replace(/:$/, "") + ")",
		);
	}
};
if (!ahead && !env.TESTOISE_TRUST) await built(); // trusted: the program was made a moment ago
if (env.TESTOISE_TRUST && existsSync(dir + "/patch.cjs"))
	copyFileSync(dir + "/patch.cjs", patchFile);
if (several(written())) {
	if (mode)
		console.error(
			"--reuse and --changed-code do nothing with several projects: running everything asked for",
		);
	const start = Date.now(),
		shared = [
			...(testoiseFlag ? ["--testoise", testoiseFlag] : []),
			...(workersFlag ? ["--workers", workersFlag] : []),
			...(copiesFlag ? ["--copies", copiesFlag] : []),
			...(rebuild ? ["--rebuild"] : []),
			...(noAot ? ["--no-aot"] : []),
			...(second ? ["--node-too", "--testoise-node", second] : []),
			...(other ? ["--page", other] : []),
		];
	const parts = await projects(
		config,
		written().projects.length,
		cwd,
		dir,
		mine,
		async (file, cache, to) => {
			const p = Bun.spawn(
				[
					process.execPath,
					"--no-install",
					import.meta.path,
					...shared,
					"--testoise-cache",
					cache,
					"--raw",
					to,
					...jestArgs().slice(2),
					"--config",
					file,
				],
				{ cwd, stdio: ["inherit", "inherit", "inherit"] },
			);
			await p.exited;
			return p.exitCode ?? 1;
		},
	);
	if (!parts) await hand("one of the projects did not run");
	if (
		fallback &&
		parts!.some(
			(p) => !flags.bail && !written().bail && p.results.length < p.total,
		)
	)
		await hand("not every file of a project has a result");
	const results = parts!.flatMap((p, i) =>
			p.results.map((r) => ({ ...r, project: i })),
		),
		total = parts!.reduce((n, p) => n + p.total, 0);
	if (!total && !flags.json) {
		const code = emptyPasses() ? 0 : 1;
		process.stderr.write(`No tests found, exiting with code ${code}\n`);
		process.exit(code);
	}
	process.exit(
		await told({
			total,
			start,
			dirs: parts!.map((p) => ({ base: p.dir, node: p.dir + "/second" })),
			patterns: paths,
		}).end(results, [...new Set(parts!.flatMap((p) => p.obsolete))]),
	);
}
if (buildOnly) process.exit(0);
// What the program was made with, unless the settings have been read again since.
if (existsSync(dir + "/stamp.json") && read("stamp.json").options)
	env.TESTOISE_OPTIONS = dir + "/options.json";
else delete env.TESTOISE_OPTIONS;
// As in Jest: the project's global set-up runs once, before any test process starts, and what it puts in the environment reaches them all.
const hooks = existsSync(dir + "/hooks.json") ? read("hooks.json") : null;
const hook = async (file?: string) => {
	if (!file) return;
	const m = await import(file),
		f = [m.default?.default, m.default, m].find((x) => typeof x === "function");
	if (!f) throw new Error(`${file} must export a function`);
	await f(hooks.global, hooks.config);
};
if (hooks) {
	const was: Record<string, string | undefined> = { ...process.env },
		to: Record<string, string | undefined> = env;
	await hook(hooks.global.globalSetup);
	for (const k of Object.keys({ ...was, ...process.env }))
		if (process.env[k] !== was[k]) to[k] = process.env[k];
}

// ---------- run: one process per worker, each with the whole program; files are handed out one at a time, the slowest first.
const t0 = now(),
	patch = existsSync(patchFile);
// Which files. A selection that takes Jest's own knowledge (its shards, what a change reaches) is asked of Jest itself.
const asked = async () => {
	const p = await ran(
		[Bun.which("node")!, jestBin, ...jestArgs(), "--listTests", "--json"],
		{ cwd, env, stdout: "pipe", stderr: "inherit" },
	);
	if (p.exitCode) process.exit(p.exitCode);
	return new Set<string>(
		JSON.parse(
			p.stdout
				.toString()
				.split("\n")
				.findLast((l) => l.startsWith("["))!,
		),
	);
};
const patterns = flags.findRelatedTests
	? []
	: [...paths, ...(flags.testPathPatterns ?? [])];
let list: string[] = await (async () => {
	const l: string[] = patch
		? JSON.parse(
				readFileSync(patchFile, "utf8").match(/__R\.tests = (\[.*?\]);/)![1]!,
			)
		: read("ids.json").tests;
	let got = l;
	if (
		flags.shard ||
		flags.findRelatedTests ||
		flags.onlyChanged ||
		flags.changedSince !== undefined
	) {
		const set = await asked();
		got = l.filter((p) => set.has(p));
	} else if (flags.runTestsByPath) {
		const want = new Set(patterns.map((p) => resolve(p)));
		got = l.filter((p) => want.has(p));
	} else if (patterns.length) {
		const want = patterns.map((a) => new RegExp(a.replace(/^\.\//, ""), "i"));
		got = l.filter((p) =>
			want.some((r) => r.test(p) || r.test(relative(cwd, p))),
		);
	}
	return every > 1 ? [...got].sort().filter((_, i) => i % every === 0) : got;
})();
// Kept results: files that need not run are taken off the list (reuse.ts).
const kept = mode
	? (await import("./reuse")).reuse({
			dir,
			cwd,
			config,
			core,
			testoise,
			ours: ourFiles(),
			node: onNode,
			mode,
			maxAgeDays: reuseDays,
			// What of this run's own flags can change a result.
			extra: JSON.stringify([
				Object.entries(flags).filter(
					([k]) =>
						![
							"config",
							"onlyChanged",
							"changedSince",
							"findRelatedTests",
							"shard",
							"testPathPatterns",
							"runTestsByPath",
							"json",
							"outputFile",
							"verbose",
							"silent",
							"reporters",
							"maxWorkers",
							"runInBand",
							"colors",
							"passWithNoTests",
							"noStackTrace",
							"expand",
							"useStderr",
							"ci",
							"listTests",
							"clearCache",
						].includes(k),
				),
				env.TESTOISE_SNAPSHOTS,
				env.TESTOISE_TIMEOUT,
			]),
		})
	: undefined;
if (kept) list = kept.choose(list, env);
// What a report needs beyond a failure's own words is kept only when something will read it.
const own = written(),
	verbose = flags.verbose ?? own.verbose ?? list.length === 1;
const { listeners } = reportersOf(own);
if (verbose || listeners || flags.json) env.TESTOISE_TITLES = "1";
if (flags.silent ?? own.silent) env.TESTOISE_SILENT = "1";
// (A run for one of several projects, or the second run on Node, reports nothing: it hands its results on.)
const reporting = raw
	? undefined
	: told({
			total: list.length + (kept?.reported ?? 0),
			start: Date.now() - Math.round(now() - t0),
			dirs: [{ base: dir, node: dir + "/second" }],
			patterns,
		});
// A result that nothing will run again: it can be told at once.
const settled = (r: any) =>
	!r.died &&
	!r.bailed &&
	!r.error &&
	!r.unhandled &&
	r.tests.length &&
	(!r.tests.some((t: any) => t.status === "failed") ||
		(!second &&
			!bail &&
			!r.tests.some((t: any) => t.error?.includes(READ_ONLY))));
const bail = flags.bail ?? own.bail,
	bailFile = bail ? mine + "/bail" : "";
if (bail) {
	rmSync(bailFile, { force: true });
	Object.assign(env, {
		TESTOISE_BAIL: bailFile,
		TESTOISE_BAIL_AFTER: String(bail === true ? 1 : bail),
	});
}
// As Jest does: a file's time from the last run decides the order; a new one goes by its size.
const times: Record<string, number> = existsSync(dir + "/times.json")
	? read("times.json")
	: {};
// (A file deleted since the last run is still on this list when the parent is started ahead of the look for edits.)
const weight = (p: string) =>
	times[p] ?? (statSync(p, { throwIfNoEntry: false })?.size ?? 0) / 50;
// Two kinds of file do not run in the compiled program. A compiled program has read-only built-ins, so a file that replaces one runs in a plain
// Bun process of the same program. A file that cannot even load here (a native helper that needs something only Node has) is run by the project's
// own Jest. Neither takes more places than --workers or --copies, and which files those are is remembered; their results never are.
const READ_ONLY = "built-in objects are read-only",
	BUILT_IN =
		"(Object|Array|String|Number|Function|Promise|Map|Set|JSON|Math|Reflect|Symbol|RegExp|Error)";
const CHANGES = new RegExp(
	`spyOn\\(\\s*${BUILT_IN}(\\.prototype)?\\s*,|\\b${BUILT_IN}(\\.prototype)?\\.[\\w$]+\\s*=[^=]`,
);
// A file is remembered as it was: once edited it is tried here again.
const remembered = (f: string): string[] =>
	fallback && existsSync(dir + "/" + f)
		? Object.entries(read(f) as Record<string, number>)
				.filter(([p, at]) => existsSync(p) && statSync(p).mtimeMs === at)
				.map(([p]) => p)
		: [];
const remember = (f: string, l: Iterable<string>) =>
	keep(
		dir + "/" + f,
		JSON.stringify(
			Object.fromEntries([...l].map((p) => [p, statSync(p).mtimeMs])),
		),
	);
const stock = new Set<string>(second ? [] : remembered("stock.json")),
	knownPlain = new Set(remembered("plain.json"));
const later: string[] = list.filter((p) => stock.has(p));
// --node-too <node>: a file that fails in the compiled program is run again on Node, with V8 as the tests were written for, and Node's
// result counts. Which files those were is remembered: they go to Node at once, beside the rest, until they are edited.
const onSecond = new Set(second ? remembered("node.json") : []);
const sorted = list
	.filter((p) => !stock.has(p) && !onSecond.has(p))
	.sort((a, b) => weight(b) - weight(a));
// --shuffle <seed>: files in a random order, to show that none depends on what ran before it in the same process.
if (seed) {
	let n = seed;
	const random = () => (n = (n * 48271) % 2147483647) / 2147483647;
	for (let i = sorted.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[sorted[i], sorted[j]] = [sorted[j]!, sorted[i]!];
	}
}
const plainSet = new Set(
	noAot
		? []
		: sorted.filter(
				(p) =>
					knownPlain.has(p) ||
					(sourceScan &&
						existsSync(p) &&
						CHANGES.test(readFileSync(p, "utf8"))),
			),
);
const plainQueue = sorted.filter((p) => plainSet.has(p)),
	queue = sorted.filter((p) => !plainSet.has(p));
const results: any[] = [],
	cpu: number[] = [],
	walls: number[] = [],
	notes: string[] = [];
let outside = 0; // MB: the most a worker outside the program has needed
const program = (isPlain: boolean) =>
	onNode
		? [onNode, core + "/node-run.cjs", dir + "/node_modules/.runner/full.cjs"]
		: noAot || isPlain
			? [
					process.execPath,
					"--no-install",
					dir +
						(isPlain && !patch && existsSync(dir + "/plain.cjs")
							? existsSync(dir + "/quick/plain.cjs")
								? "/quick/plain.cjs"
								: "/plain.cjs"
							: "/full.cjs"),
				]
			: [process.execPath, "--aot-program-file", dir + "/full.aot"];
let partsRan: number[] = []; // and the modules it has used
let partsRead: number[] = []; // the parts of the program the uncompiled worker has read
// That worker lives for a moment: the engine's helper threads and its compilers cost it more than they bring, the compilers unless its files take long.
const brief = () => ({
	BUN_JSC_useConcurrentGC: "0",
	BUN_JSC_numberOfGCMarkers: "1",
	...(plainQueue.every((p) => times[p]) &&
	plainQueue.reduce((a, p) => a + times[p], 0) < 1000
		? {
				BUN_JSC_useDFGJIT: "0",
				BUN_JSC_thresholdForJITAfterWarmUp: "20000",
				BUN_JSC_thresholdForJITSoon: "20000",
			}
		: {}),
});
const spent = (p: { resourceUsage(): any }) =>
	cpu.push(Number(p.resourceUsage()!.cpuTime.total) / 1e6);
// A result from the compiled program that says "run me elsewhere".
const taken = (r: any, isPlain: boolean) => {
	if (
		!isPlain &&
		!noAot &&
		fallback &&
		(String(r.error).includes(READ_ONLY) ||
			r.tests.some((t: any) => t.error?.includes(READ_ONLY)))
	) {
		plainSet.add(r.name);
		plainQueue.push(r.name);
	} else if (fallback && !second && r.error && !r.tests.length && !r.died) {
		stock.add(r.name);
		later.push(r.name);
	} else results.push(r);
};
let unusable = false;
const withJest = async (files: string[]) => {
	const report = mine + "/stock-" + files.length + ".json";
	rmSync(report, { force: true });
	process.stderr.write(
		`run by the project's Jest: ${files.length} file(s): ${files
			.slice(0, 5)
			.map((f) => f.split("/").pop())
			.join(" ")}\n`,
	);
	const p = Bun.spawn({
		cmd: [
			Bun.which("node")!,
			"--max-semi-space-size=1",
			where.jest,
			"--config",
			config,
			"--maxWorkers=1",
			"--json",
			"--outputFile=" + report,
			"--silent",
			"--coverage=false",
			`--ci=${ci}`,
			...(flags.testNamePattern !== undefined
				? ["--testNamePattern", flags.testNamePattern]
				: []),
			...(flags.updateSnapshot ? ["--updateSnapshot"] : []),
			"--runTestsByPath",
			...files,
		],
		cwd,
		env,
		stdout: "ignore",
		stderr: "ignore",
	});
	await p.exited;
	spent(p);
	outside = Math.max(
		outside,
		Math.round(Number(p.resourceUsage()!.maxRSS) / 1e6),
	); // the copies leave that much room for it next time
	if (!existsSync(report)) {
		for (const name of files)
			results.push({
				name,
				tests: [],
				error: `the project's Jest ended with ${p.exitCode ?? p.signalCode} and no result for this file`,
			});
		return;
	}
	const said = JSON.parse(readFileSync(report, "utf8")),
		s = said.snapshot ?? {};
	// Jest counts snapshots for the whole of what it ran, not by file: the first one carries them.
	let snap: object | undefined = {
		matched: s.matched ?? 0,
		added: s.added ?? 0,
		updated: s.updated ?? 0,
		unmatched: s.unmatched ?? 0,
	};
	for (const f of said.testResults) {
		if (!f.assertionResults.length) stock.delete(f.name); // broken for Jest too: not a matter of where it runs
		results.push({ ...fromJest(f), snap });
		snap = undefined;
	}
};
// ---------- long-lived workers: one process each, with the whole program; files are handed out one at a time, the slowest first.
const onNodeToo = async (files: string[]) => {
	const report = mine + "/node-" + files.length + ".json";
	rmSync(report, { force: true });
	const exact = files.map(
		(f) => "^" + f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
	);
	const p = Bun.spawn({
		cmd: [
			process.execPath,
			"--no-install",
			import.meta.path,
			"--config",
			config,
			"--testoise",
			testoise,
			"--testoise-cache",
			dir + "/second",
			"--no-aot",
			"--node",
			second,
			"--workers",
			"1",
			"--raw",
			report,
			...exact,
		],
		cwd,
		env: {
			...process.env,
			...(files.length && copies > 1
				? { TESTOISE_WORKER_ID_FROM: String(copies - 1) }
				: {}),
			TESTOISE_TRUST:
				undefined /* its program is one of its own, and has to look for edits itself */,
			TESTOISE_COLLECTED:
				!patch && existsSync(dir + "/stamp.json") && !read("stamp.json").options
					? dir
					: undefined,
			TESTOISE_RECYCLE: "200",
			TESTOISE_OWN_TIMERS: "1",
			TESTOISE_WORKER_OPTIONS:
				"--max-old-space-size=1500 --max-semi-space-size=8",
		},
		stdout: env.TESTOISE_TRACE ? "inherit" : "ignore",
		stderr: "inherit",
	});
	await p.exited;
	spent(p);
	if (!existsSync(report)) {
		for (const name of files)
			results.push({
				name,
				tests: [],
				error: "the run on Node ended without a result",
				died: true,
			});
		return;
	}
	const result = JSON.parse(readFileSync(report, "utf8"));
	outside = Math.max(outside, result.peak ?? 0);
	for (const f of result.results) {
		onSecond.add(f.name);
		results.push({ ...f, engine: "node" });
	}
	process.stderr.write(
		`run on Node: ${files.length} file(s), in ${secsN(t0)} s\n`,
	);
};
const slot = (i: number, isPlain: boolean, first: string[]) =>
	new Promise<void>((done) => {
		let running = "",
			idle = 0; // starts in a row after which the worker ended without asking for a file
		const once = new Set<string>();
		const finish = async () => {
			while (later.length) await withJest(later.splice(0));
			walls.push(secsN(t0));
			done();
		};
		const start = (isPlain: boolean) => {
			const from = isPlain ? plainQueue : queue;
			const p = watch(
				Bun.spawn({
					cmd: program(isPlain),
					cwd,
					env: {
						...env,
						...(isPlain && !onNode && !noAot ? brief() : {}),
						...(env.TESTOISE_PAGE
							? { TESTOISE_RECYCLE: "1" }
							: {}) /* a new process for each file */,
						...(onNode && env.TESTOISE_WORKER_OPTIONS
							? { NODE_OPTIONS: env.TESTOISE_WORKER_OPTIONS }
							: {}),
						TESTOISE_POOL: "1",
						JEST_WORKER_ID: String(
							i + 1 + +(process.env.TESTOISE_WORKER_ID_FROM ?? 0),
						),
						...(onNode ? { TESTOISE_SCRIPTS: dir } : {}),
						...(patch ? { TESTOISE_PATCH: patchFile } : {}),
					},
					stdout: "inherit",
					stderr: "inherit",
					serialization: "json",
					ipc(m: any) {
						idle = 0;
						if (m.done) taken(m.done, isPlain);
						if (m.read) partsRead = m.read;
						if (m.ran) partsRan = m.ran;
						running = m.tired ? "" : (from.shift() ?? "");
						if (env.TESTOISE_TRACE)
							process.stderr.write(
								`TRACE worker ${i} ${secsN(t0)} next ${running.split("/").pop()}\n`,
							);
						p.send(running || null);
					},
					onExit(_p, code) {
						spent(p);
						outside = Math.max(
							outside,
							Math.round(Number(p.resourceUsage()!.maxRSS) / 1e6),
						);
						if (++idle > 2) {
							const why = `its worker could not start (it ended with ${code ?? p.signalCode})`;
							for (const name of from.splice(0))
								results.push({ name, tests: [], error: why, died: true });
						}
						if (running) {
							const how = `the worker ended with ${code ?? p.signalCode} while running this file`;
							if (wasStopped(how)) {
								stock.add(running);
								results.push({
									name: running,
									tests: [],
									error: "it " + over(),
									died: true,
								});
							} else if (once.has(running))
								results.push({
									name: running,
									tests: [],
									error: how,
									died: true,
								});
							else {
								once.add(running);
								from.unshift(running);
								process.stderr.write(
									`a process of the run ended before ${running} was done; the file is run again\n  ${how}\n`,
								);
							}
							running = "";
							if (from.length) return start(isPlain);
						}
						if (from.length) return start(isPlain); // the worker grew too big and was let go
						if (isPlain && queue.length) return start(false);
						if (!isPlain && plainQueue.length) return start(true);
						finish();
					},
				}),
			);
		};
		if (first.length)
			withJest(first).then(() =>
				(isPlain ? plainQueue : queue).length ? start(isPlain) : finish(),
			);
		else start(isPlain);
	});
// ---------- copies: one parent holds the loaded program and forks one process per file (zygote.cjs).
// A fork keeps only the calling thread, so the parent runs no collector or compiler threads.
// Compiled code finds 'undefined.x' by letting the read fail. The engine catches that on a thread of its own, which a fork does not have:
// the copy would die. With useMachForExceptions off it is caught by a signal handler on the same thread.
// macOS ends a fork that is the first to use one of its text classes, as another thread might have been setting it up: here there is none.
const ONE_THREAD = {
	BUN_JSC_useConcurrentGC: "0",
	BUN_JSC_numberOfGCMarkers: "1",
	BUN_JSC_useConcurrentJIT: "0",
	BUN_JSC_useMachForExceptions: "0",
	OBJC_DISABLE_INITIALIZE_FORK_SAFETY: "YES",
	// A copy inherits its parent's timers for clean-ups, long overdue, so each file began with one that was not needed. The engine still cleans up when enough was allocated.
	BUN_GC_TIMER_DISABLE: "1",
	BUN_JSC_percentCPUPerMBForEdenTimer: "0",
	BUN_JSC_percentCPUPerMBForFullTimer: "0",
	// Clean-ups are due as a test starts, 40 ms apart and not in a file's first 100 ms (runner.cjs): nothing of the test before is needed then. In heavy files that takes a quarter off the memory and 1.5% off the time.
	TESTOISE_GCAT: env.TESTOISE_GCAT ?? "40",
	TESTOISE_GCFIRST: env.TESTOISE_GCFIRST ?? "100",
	// Those clean-ups are young ones: what a heavy file's earlier tests leave stays until a whole one, which the engine starts late. A whole one of ours once
	// 48 MB more are in use than after the last: files with small heaps never pay it; a heavy one holds a third less.
	TESTOISE_GCFULL: env.TESTOISE_GCFULL ?? "48",
	// The engine reserves 32 GB of addresses for its objects, in 256 areas of 128 MB that nothing has touched. A rewind asks the kernel about every area after
	// every file: half as many save 0.2 ms of each. A file's objects may then take 16 GB. Below that the engine runs more instructions (+3% at 8 GB).
	BUN_JSC_markedBlockCageSizeInMB:
		env.BUN_JSC_markedBlockCageSizeInMB ?? "16384",
	// The stack Node gives a program: tests that recurse until it is full are written for that size.
	...(v8 ? { BUN_JSC_maxPerThreadStackUsage: "984000" } : {}),
};
let share = !noHold && !existsSync(dir + "/noshare.json");
const stats = {
	copies: 0,
	sys: 0,
	faults: 0,
	mem: 0,
	written: 0,
	parent: 0,
	load: 0,
	run: 0,
	instructions: 0,
	ticks: 0,
	time: 0,
	kernel: 0,
	fast: 0,
	fastTicks: 0,
	most: 0,
	top: 0,
};
// The packages many test files use are loaded by the parent, before any test has run. Which ones, the first run of the whole suite finds out.
const warm = dir + "/warm.json";
if (per !== "1") env.TESTOISE_REWIND = "";
// With one file per copy, a copy is not ended after its file: its memory is put back as it was (rewind.c) and it takes the next one. TESTOISE_REWIND= (empty) switches that off.
if (copies && per === "1" && env.TESTOISE_REWIND === undefined)
	env.TESTOISE_REWIND = rewind();
if (
	process.platform === "linux" &&
	env.TESTOISE_REWIND &&
	!dlopen(env.TESTOISE_REWIND, {
		able: { args: [], returns: "i32" },
	}).symbols.able()
) {
	env.TESTOISE_REWIND = "";
	if (env.TESTOISE_TRACE)
		process.stderr.write(
			"this machine cannot put memory back: a fork per file\n",
		);
}
// The allocator's own thread (it gives freed memory back a little later) is not in a copy: one made while it works gets its half-done books, or a lock nobody opens. With -1 there is no such thread, and memory comes back when the copy is put back. (Not 0, which gives memory back at once: after 15 to 20 files a copy got stuck.)
Object.assign(ONE_THREAD, {
	MIMALLOC_PURGE_DELAY: env.MIMALLOC_PURGE_DELAY ?? "-1",
});
// macOS's allocator shares a list of freed large blocks with the kernel, which writes to it and takes the blocks back whenever it likes, also in the middle of a rewind. Without its cache for large blocks there is no such list.
if (process.platform === "darwin")
	Object.assign(ONE_THREAD, { MallocLargeCache: env.MallocLargeCache ?? "0" });
if (process.platform === "linux" && env.TESTOISE_REWIND)
	Object.assign(ONE_THREAD, { LD_PRELOAD: env.TESTOISE_REWIND }); // it stands in for the system's madvise
// One copy more than files may run, so that the next file is loaded while the copy of the one before puts its memory back: worth their memory only in a suite that takes a while.
// Files so short that putting a copy's memory back takes longer than the file does.
const short = (files: string[]) =>
	files.length > 25 * copies &&
	files.every((p) => p in times) &&
	files.reduce((n, p) => n + times[p]!, 0) < 5 * files.length;
// In a suite of ten seconds and more a second one pays too: heavy files at the same time ask for theirs at the same time.
const spare = (files: string[]) => {
	const ms = files.reduce((n, p) => n + (times[p] ?? 0), 0);
	return ms > 10000 * copies ? "2" : ms > 4000 * copies ? "1" : "0";
};
// Such a suite, and no file that needed much memory last time: the engine reserves less, and a rewind has fewer areas to ask about. A file can then hold 2 GB of objects.
const cage = (files: string[]) =>
	short(files) &&
	existsSync(dir + "/needs.json") &&
	Object.values(read("needs.json") as Record<string, number>).every(
		(mb) => mb < 256,
	)
		? {
				BUN_JSC_markedBlockCageSizeInMB:
					env.BUN_JSC_markedBlockCageSizeInMB ?? "2048",
			}
		: {};
// Which packages the files load is counted by the first run. A program without any package has nothing to count, and can put memory back from the first run on.
const packages = () =>
	(read("ids.json").ids as string[]).some((id) =>
		id.includes("/node_modules/"),
	);
// A run of a few chosen files says little about which packages a suite loads: nothing is learnt from it.
const picked = !!(
	patterns.length ||
	flags.shard ||
	flags.findRelatedTests ||
	flags.onlyChanged ||
	flags.changedSince !== undefined ||
	flags.testNamePattern !== undefined ||
	kept?.left
);
const begin = (files: string[], free: string) => {
	const out = out_;
	rmSync(out, { recursive: true, force: true });
	mkdirSync(out, { recursive: true });
	writeFileSync(out + "/files.txt", files.join("\n"));
	writeFileSync(out + "/beats", new Uint8Array(1 << 16));
	return watch(
		Bun.spawn({
			cmd: program(false),
			cwd,
			env: {
				...env,
				...ONE_THREAD,
				TESTOISE_BEATS: out + "/beats",
				...cage(files),
				...(go && !looked ? { TESTOISE_GO: go } : {}),
				...(free
					? {
							TESTOISE_PLACE_FREE: free,
							TESTOISE_OUTSIDE: String(
								existsSync(dir + "/outside.json") ? read("outside.json") : 100,
							),
						}
					: {}),
				TESTOISE_COPIES: String(copies),
				TESTOISE_SPARE: env.TESTOISE_SPARE ?? spare(files),
				TESTOISE_PER: per,
				TESTOISE_LIMIT: limit,
				TESTOISE_HOLD: share ? "1" : "0",
				TESTOISE_FILE_LIST: out + "/files.txt",
				TESTOISE_RUN_DIR: out,
				...(existsSync(dir + "/needs.json")
					? { TESTOISE_NEEDS: dir + "/needs.json" }
					: {}),
				...(existsSync(dir + "/times.json")
					? { TESTOISE_TIMES: dir + "/times.json" }
					: {}),
				...(existsSync(dir + "/libs.json")
					? { TESTOISE_LIBS: readFileSync(dir + "/libs.json", "utf8") }
					: {}),
				...(noWarm
					? {}
					: existsSync(warm)
						? { TESTOISE_WARM: warm }
						: picked
							? {}
							: packages()
								? { TESTOISE_USED: "1" }
								: {}),
				...(patch ? { TESTOISE_PATCH: patchFile } : {}),
			},
			stdout: "inherit",
			stderr: "inherit",
		}),
		out + "/beats",
	);
};
const parent = async (
	files: string[],
	free: string,
	p = begin(files, free),
	retried = false,
): Promise<void> => {
	const out = out_;
	// This process only waits from here on: what finding the files and checking the program needed is given back, so that it is not held beside the tests.
	Bun.gc(true);
	// Files end in the copies long before this process hears of it: what they have written so far is looked at ten times a second, for the report.
	const seenUpTo = new Map<string, number>(),
		look_ = () => {
			for (const f of readdirSync(out))
				if (/^\d+\.json$/.test(f)) {
					const from = seenUpTo.get(f) ?? 0,
						size = statSync(out + "/" + f).size;
					if (size <= from) continue;
					const bytes = Buffer.alloc(size - from),
						fd = openSync(out + "/" + f, "r");
					readSync(fd, bytes, 0, bytes.length, from);
					closeSync(fd);
					const end = bytes.lastIndexOf(10) + 1;
					seenUpTo.set(f, from + end);
					for (const l of bytes.toString("utf8", 0, end).split("\n"))
						if (l) {
							const r = JSON.parse(l);
							if (settled(r)) reporting!.add(r);
						}
				}
		};
	const looking = reporting && setInterval(look_, 100);
	await p.exited;
	spent(p);
	clearInterval(looking);
	// The set-up read the test's path: it cannot be shared, so start again with each copy running it (and remember).
	if (p.exitCode === 3) {
		const why = readFileSync(out + "/reads", "utf8");
		notes.push(`the set-up reads ${why}: each copy runs it again`);
		share = false;
		keep(dir + "/noshare.json", JSON.stringify(why));
		return parent(files, free, undefined, retried);
	}
	// Loading it started work that a copy would not have (helpers.cjs): the copies load it themselves, from now on.
	if (p.exitCode === 7) {
		const [who, what] = readFileSync(out + "/helpers", "utf8").split("\n");
		notes.push(
			`${who!.replace(cwd + "/", "")} leaves ${what} at work, which a copy of the program would not have: each copy loads the set-up files itself`,
		);
		share = false;
		keep(dir + "/noshare.json", JSON.stringify(what));
		return parent(files, free, undefined, retried);
	}
	// One of the libraries started a thread as it was loaded: they stay with the tests that load them.
	if (p.exitCode === 5) {
		keep(dir + "/libs.json", "[]");
		return parent(files, free, undefined, retried);
	}
	// What it had learnt about its packages no longer held (R.warm): it has thrown that away.
	if (p.exitCode === 6) return parent(files, free, undefined, retried);
	if (existsSync(out + "/libs") && !existsSync(dir + "/libs.json"))
		keep(
			dir + "/libs.json",
			JSON.stringify([
				...new Set(
					readFileSync(out + "/libs", "utf8")
						.trim()
						.split("\n"),
				),
			]),
		);
	// How much memory each file needed: the next run does not start the hungriest at the same time.
	const needs = Object.assign(
		existsSync(dir + "/needs.json") ? read("needs.json") : {},
		...readdirSync(out)
			.filter((f) => f.startsWith("needs"))
			.map((f) => JSON.parse(readFileSync(out + "/" + f, "utf8"))),
	);
	if (Object.keys(needs).length)
		keep(dir + "/needs.json", JSON.stringify(needs));
	const seen = new Set<string>();
	for (const f of readdirSync(out).filter((f) => /^\d+\.json$/.test(f)))
		for (const l of readFileSync(out + "/" + f, "utf8")
			.split("\n")
			.filter(Boolean)) {
			const r = JSON.parse(l);
			seen.add(r.name);
			if (r.faults !== undefined) {
				stats.copies++;
				stats.sys += r.sys;
				stats.faults += r.faults;
				stats.mem += r.mem;
				stats.written += r.written;
				stats.load += r.cpu;
			}
			taken(r, false);
		}
	const uses = new Map<number, number>();
	for (const f of readdirSync(out).filter((f) => f.endsWith(".used")))
		for (const l of readFileSync(out + "/" + f, "utf8")
			.split("\n")
			.filter(Boolean))
			for (const [id, n] of JSON.parse(l))
				uses.set(id, (uses.get(id) ?? 0) + n);
	// (also when no file loaded a package: without the file every run would count again, and put nothing back)
	if (uses.size || readdirSync(out).some((f) => f.endsWith(".used")))
		keep(
			warm,
			JSON.stringify(
				[...uses]
					.filter(([, n]) => n >= Math.max(3, files.length / 100))
					.sort((a, b) => b[1] - a[1])
					.map(([id]) => id),
			),
		);
	if (existsSync(out + "/work"))
		for (const l of readFileSync(out + "/work", "utf8")
			.trim()
			.split("\n")) {
			const [i, t, u, y, pu, py, pt] = l.split(" ").map(Number);
			stats.instructions += i!;
			stats.ticks += t!;
			stats.time += (u! + y!) / 24;
			stats.kernel += y! / 24;
			stats.fast += (pu! + py!) / 24;
			stats.fastTicks += pt!;
		}
	if (existsSync(out + "/parent.json")) {
		const e = JSON.parse(readFileSync(out + "/parent.json", "utf8"));
		stats.parent = e.mb;
		stats.most = e.most;
		stats.top = e.top;
	}
	const why = existsSync(out + "/setup-error")
		? readFileSync(out + "/setup-error", "utf8")
		: `the parent ended with ${p.exitCode ?? p.signalCode}`;
	// (a program that ended with a fault of its own and no result is not trusted again)
	if (!seen.size && p.exitCode !== 0 && p.exitCode !== 4) unusable = true;
	for (const name of files)
		if (!seen.has(name))
			results.push({
				name,
				tests: [],
				error: "not run: " + why.slice(0, 2000),
			});
	// A file whose copy ended before the file was done (a crash, a kill), or that such a copy had taken and not yet noted, is run once more, in a copy of its own.
	// Both runs are told: nothing is lost, and nothing passes without a word. A file whose copy ends again is a failed file.
	// (4: one of the processes between this one and the copies died, and no set-up failed; a signal: the program itself was ended.)
	if (
		retried ||
		(p.exitCode !== 0 && p.exitCode !== 4 && !p.signalCode) ||
		existsSync(out + "/setup-error")
	)
		return;
	const mine = new Set(files),
		ended = results.filter(
			(r) => mine.has(r.name) && (r.died || !seen.has(r.name)),
		);
	if (!ended.length) return;
	// (one the memory guard has stopped would run away again: it goes to the project's Jest at once, and there next time too)
	for (const r of ended.filter((r) => wasStopped(r.error))) {
		ended.splice(ended.indexOf(r), 1);
		r.error = "it " + over();
		stock.add(r.name);
	}
	if (!ended.length) return;
	for (const r of ended) results.splice(results.indexOf(r), 1);
	for (const r of ended)
		process.stderr.write(
			`a process of the run ended before ${r.name} was done; the file is run again\n  ${r.error.slice(0, 1500).replaceAll("\n", "\n  ")}\n`,
		);
	const names = ended.map((r) => r.name);
	// A file silent too long may wait for something the thread check (helpers.cjs) does not see: the second try shares no set-up.
	if (silent.size) {
		share = false;
		env.TESTOISE_QUIET_TIMES = "2";
	}
	await parent(names, "", undefined, true);
	for (const name of names) {
		const r = results.find((r) => r.name === name);
		notes.push(
			`a process of the run ended before ${name} was done; run again: ${!r || r.error ? "it did not finish then either" : r.tests.some((t: any) => t.status === "failed") ? "tests fail" : "it passed"}`,
		);
	}
};
// Files that have no result of ours, after the second try, are the project's Jest's work: the run ends with their real results.
async function rescue() {
	const lost = !fallback
		? []
		: results.filter(
				(r) =>
					r.died ||
					(!r.tests.length && String(r.error).startsWith("not run: ")),
			);
	if (!lost.length) return;
	for (const r of lost) {
		results.splice(results.indexOf(r), 1);
		later.push(r.name);
	}
	process.stderr.write(
		`no result of ours for ${lost
			.map((r) => r.name.split("/").pop())
			.slice(0, 5)
			.join(
				" ",
			)}${lost.length > 5 ? ` and ${lost.length - 5} more` : ""}: ${lost[0]!.error.split("\n")[0].slice(0, 200)}; your Jest runs ${lost.length > 1 ? "them" : "it"}\n`,
	);
	if (unusable) forget();
	await withJest(later.splice(0));
}
if (copies) {
	// The plain worker takes one of the places while it runs: the parent leaves that one empty until the file below says it is free.
	const beside = [...onSecond].filter((p) => list.includes(p));
	const files = queue.splice(0),
		early = later.splice(0),
		free =
			(plainQueue.length || early.length || beside.length) && copies > 1
				? mine + "/place-free"
				: "";
	if (free) rmSync(free, { force: true });
	if (ahead) {
		if (files.length && (free || !early.length)) begun = begin(files, free);
		if ((await built()) !== true) {
			await give(
				[process.execPath, ...process.execArgv, ...process.argv.slice(1)],
				{ ...process.env, TESTOISE_TRUST: "1" },
			);
		}
		looked = true;
		if (begun) writeFileSync(go, "");
	}
	reporting?.ready();
	if (!free && early.length) await withJest(early.splice(0));
	const side = !free
		? undefined
		: (async () => {
				if (beside.length) await onNodeToo(beside);
				if (early.length || plainQueue.length)
					await slot(copies - 1, true, early);
			})().then(() => writeFileSync(free, ""));
	// Until it is known which packages the parent should load, each copy loads them anew and counts them: that costs several times a
	// file's own work. So the first whole run counts on a spread of 300 files or so, and the rest start with what those have shown
	// (on Sentry the 1,817 of a count over every file, and 9 more).
	const step = Math.floor(files.length / 300),
		counting =
			step > 1 &&
			!begun &&
			!noWarm &&
			!picked &&
			per === "1" &&
			!existsSync(warm) &&
			packages();
	if (counting) {
		await parent(
			files.filter((_, i) => i % step === 0),
			free,
		);
		await parent(
			files.filter((_, i) => i % step),
			free,
		);
	} else if (files.length) await parent(files, free, begun);
	await side;
	if (abandoned()) process.exit(1); // an inner launcher of a run that was killed: its programs have ended, and it writes nothing
	if (plainQueue.length) await slot(0, true, []);
	await rescue();
	while (later.length) await withJest(later.splice(0));
	if (second) {
		// A file whose same tests fail on Node too stays here from then on: its result is the same (same.json: until anything is edited, or it fails in another way).
		// Any edit, not only of the test file: once the source is put right, Node may pass what still fails here.
		const program_ = existsSync(patchFile)
			? Bun.hash(readFileSync(patchFile)).toString(36)
			: "";
		const same: Record<string, [number, string, string]> = existsSync(
				dir + "/same.json",
			)
				? read("same.json")
				: {},
			at = (p: string) => statSync(p).mtimeMs;
		const lost = (f: any) =>
			f.error
				? ""
				: f.tests
						.filter((t: any) => t.status === "failed")
						.map((t: any) => t.name)
						.sort()
						.join("\n");
		const failed = new Map(
			results
				.filter(
					(f) =>
						!beside.includes(f.name) &&
						(f.error || lost(f)) &&
						!(
							same[f.name]?.[0] === at(f.name) &&
							same[f.name]![1] === lost(f) &&
							same[f.name]![2] === program_
						),
				)
				.map((f) => [f.name, lost(f)]),
		);
		for (let i = results.length; i--; )
			if (failed.has(results[i].name)) results.splice(i, 1);
		if (failed.size) await onNodeToo([...failed.keys()]);
		for (const f of results)
			if (failed.get(f.name) && failed.get(f.name) === lost(f)) {
				same[f.name] = [at(f.name), lost(f), program_];
				onSecond.delete(f.name);
			}
		// One that fails as many tests or more on Node, in another way, has a fault of its own: nothing is gained by keeping it there.
		const lostN = (l: string | undefined, error: boolean) =>
			error ? 1e9 : l ? l.split("\n").length : 0;
		for (const f of results)
			if (
				failed.has(f.name) &&
				lostN(lost(f), !!f.error) >=
					lostN(failed.get(f.name), failed.get(f.name) === "")
			)
				onSecond.delete(f.name);
		keep(dir + "/same.json", JSON.stringify(same));
	}
} else {
	reporting?.ready();
	const early = later.splice(0);
	await Promise.all(
		Array.from({ length: Math.min(workers, list.length) }, (_, i) =>
			slot(i, i === 1 && plainQueue.length > 0, i === 0 ? early : []),
		),
	);
}
if (fallback) {
	remember("stock.json", stock);
	remember("plain.json", plainSet);
}
if (partsRead.length && !patch && !noAot && !onNode)
	await locked(() => quick(dir, partsRead, partsRan));
if (outside) keep(dir + "/outside.json", String(outside));
if (second) remember("node.json", onSecond);
for (const p of [...queue, ...plainQueue])
	results.push({
		name: p,
		tests: [],
		error: "not run: every worker had ended",
		died: true,
	});
await rescue();
// Never a passing run that did not run everything: each file that was chosen has a result, or the run fails and says which.
{
	const have = new Set(results.map((r) => r.name));
	for (const name of list)
		if (!have.has(name))
			results.push({
				name,
				tests: [],
				error: "no result: this file was chosen and did not run",
			});
}
function secsN(t: number) {
	return +((now() - t) / 1000).toFixed(2);
}
for (const r of results) if (r.all) times[r.name] = Math.round(r.all);
keep(dir + "/times.json", JSON.stringify(times));
if (bail) {
	rmSync(bailFile, { force: true });
	for (let i = results.length; i--; )
		if (results[i].bailed) results.splice(i, 1);
}
const count = (s: string) =>
		results.reduce(
			(a, f) => a + f.tests.filter((t: any) => t.status === s).length,
			0,
		),
	broken = results.filter((f) => f.error);
let checked = 0;
if (kept)
	checked = kept.after(
		list,
		results,
		new Set(
			list.filter((p) => !stock.has(p) && !onSecond.has(p) && !plainSet.has(p)),
		),
	);
// A file that does not pass in a run that records nothing loses the results kept for it all the same.
else if (existsSync(base + "/rec"))
	(await import("./reuse")).forget(
		base + "/rec",
		existsSync(dir + "/stamp.json") ? read("stamp.json").rootDir : cwd,
		results
			.filter(
				(f) =>
					f.error || f.died || f.tests.some((t: any) => t.status === "failed"),
			)
			.map((f) => f.name),
	);
if (out)
	writeFileSync(
		out,
		JSON.stringify({
			peak: outside,
			testResults: results.map((f) => ({
				name: f.name,
				...(f.kept ? { kept: true } : {}),
				status:
					f.error || f.tests.some((t: any) => t.status === "failed")
						? "failed"
						: "passed",
				message: f.error ?? "",
				assertionResults: f.tests.map((t: any) => ({
					fullName: t.name,
					status: t.status,
					duration: t.ms,
					failureMessages: t.errors ?? (t.error ? [t.error] : []),
				})),
			})),
		}),
	);
for (const n of notes) process.stderr.write(n + "\n");
if (env.TESTOISE_REWIND) stats.copies = results.length;
if (copies)
	stat(
		`COPIES ${stats.copies} at most ${stats.most || copies} files at a time${stats.top ? `, expected to need ${stats.top} MB together` : ""} | sys ${Math.round(stats.sys)} ms, faults ${stats.faults}, first file cpu ${Math.round(stats.load)} ms | MB: parent ${stats.parent}, copy avg ${Math.round(stats.mem / (stats.copies || 1))} of which written by it ${Math.round(stats.written / (stats.copies || 1))}, this launcher ${Math.round(process.memoryUsage.rss() / 1e6)} rss`,
	);
if (copies)
	stat(
		`WORK ${(stats.instructions / 1000).toFixed(1)} G instructions, ${(stats.ticks / 1000).toFixed(1)} G clock ticks | ${stats.time.toFixed(1)} CPU-s, system ${stats.kernel.toFixed(1)} | on the fast cores ${Math.round((100 * stats.fast) / stats.time)}% of the time at ${(stats.fastTicks / stats.fast / 1000).toFixed(2)} GHz, else ${((stats.ticks - stats.fastTicks) / (stats.time - stats.fast) / 1000).toFixed(2)}`,
	);
stat(
	`TESTS passed ${count("passed")} failed ${count("failed")} skipped ${count("pending")} todo ${count("todo")} | files ${results.length} with an error of their own ${broken.length} | ${copies ? "copies " + copies : "workers " + workers} | ran ${secs(t0)} | cpu ${cpu.reduce((a, b) => a + b, 0).toFixed(1)} s${copies ? "" : " | workers ended at " + walls.join(" ")}`,
);
await hook(hooks?.global.globalTeardown);
if (!list.length && !kept?.left && !raw) {
	const pass = emptyPasses();
	process.stderr.write(`No tests found, exiting with code ${pass ? 0 : 1}\n`);
	if (!flags.json && !listeners) process.exit(pass ? 0 : 1);
}
// Snapshot files whose test is gone (Jest counts them in every run, and -u removes them).
if (env.TESTOISE_TRUST && existsSync(dir + "/stamp.json"))
	tree(read("stamp.json"), snaps);
const obsolete = [...snaps].filter((s) => {
	const t = dirname(dirname(s)) + "/" + basename(s, ".snap");
	return (
		!existsSync(t) &&
		!(own.testPathIgnorePatterns ?? []).some((r: string) =>
			new RegExp(r.replace("<rootDir>", cwd)).test(t),
		)
	);
});
// Asked for the results only (a run for one of several projects, or the second run on Node): that run reports them.
if (raw) {
	writeFileSync(
		raw,
		JSON.stringify({ peak: outside, results, total: list.length, obsolete }),
	);
	await hook(hooks?.global.globalTeardown);
	process.exit(0);
}
process.exit((await reporting.end(results, obsolete)) || (checked ? 1 : 0));
