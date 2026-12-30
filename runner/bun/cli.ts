#!/usr/bin/env -S bun --no-env-file --no-install
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	type Stats,
	statSync,
	writeFileSync,
	writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { lock, runDir } from "../core/cache";
import { calledOff, give, keep, takeAlong } from "../core/called-off";
import { engines } from "../core/engine";
import { merge } from "../core/formats";
import { limit, silent, stopped, watch } from "../core/guard";
import { rewind as library } from "../native";
import { fromJest, JEST_CONFIGS, testFiles } from "./build";

takeAlong();
const cwd = process.cwd(),
	here = import.meta.dir;
const t0 = performance.now();
const argv = process.argv.slice(2);
// `bun test` reads .env, .env.test and .env.test.local. This has to be started with --no-env-file (its first line does), so
// that it has read none. Started as `bun cli.ts` it has read others: what has the same value as in such a file is taken out.
const dotenv = readdirSync(cwd).some((f) => f.startsWith(".env"));
if (dotenv && !process.env.TESTOISE_CLEAN) {
	const env: any = { ...process.env, TESTOISE_CLEAN: "1" };
	if (!process.execArgv.includes("--no-env-file"))
		for (const f of [
			".env",
			".env.development",
			".env.local",
			".env.development.local",
		]) {
			let text = "";
			try {
				text = readFileSync(f, "utf8");
			} catch {
				continue;
			}
			for (const [, k, v] of text.matchAll(
				/^\s*(?:export\s+)?([\w.]+)\s*=\s*(.*?)\s*$/gm,
			))
				if (env[k!] === v!.replace(/^(["'`])(.*)\1$/, "$2")) delete env[k!];
		}
	delete env.NODE_ENV;
	const r = Bun.spawnSync(
		[
			process.execPath,
			"--no-install",
			"-e",
			"process.stdout.write(JSON.stringify(process.env))",
		],
		{
			cwd,
			env: { ...env, NODE_ENV: process.env.NODE_ENV ?? "test" },
			stdout: "pipe",
		},
	);
	await give(
		[
			process.execPath,
			"--no-env-file",
			"--no-install",
			import.meta.path,
			...argv,
		],
		JSON.parse(r.stdout.toString()),
	);
}
const flags: any = {
		agent: !!(
			process.env.CLAUDECODE === "1" ||
			process.env.AI_AGENT ||
			process.env.REPL_ID === "1"
		),
	},
	filters: string[] = [],
	filterAt = new Set<number>(); // where they stand: `-t save save` has the word twice
let rebuild = false,
	update = false,
	rerun = 0; // (not asked for: each set-up's own `rerunEach`)
// Each `-c` is a set-up of its own (its preloads and its files): a suite run several ways is one program and one run.
const configs: string[] = [],
	conditions: string[] = [];
const hand = async (why: string): Promise<never> => {
	if (calledOff) return new Promise<never>(() => {}); // a killed child is no reason to start another
	process.stderr.write(
		`testoise: ${why}; running your \`bun test\` instead.\n`,
	);
	// (A clean state for every file is what this runner promises: `bun test` gives one only when asked.)
	const own = argv.some((a) => /^--(isolate|parallel)\b/.test(a));
	return give([
		process.execPath,
		"--no-install",
		"test",
		...(own ? [] : ["--isolate"]),
		// (`bun test` reads `-c` only as `--config=`.)
		...argv.flatMap((x, i) =>
			/^(-c|--config)$/.test(argv[i - 1] ?? "")
				? []
				: /^(-c|--config)$/.test(x)
					? [`--config=${argv[i + 1]}`]
					: [x],
		),
	]);
};
for (let i = 0; i < argv.length; i++) {
	const [a, ...v] = argv[i]!.split("="),
		value = () => (v.length ? v.join("=") : argv[++i]!);
	if (!a!.startsWith("-")) {
		filters.push(argv[i]!);
		filterAt.add(i);
	} else if (a === "-t" || a === "--test-name-pattern") flags.pattern = value();
	else if (a === "--timeout") flags.timeout = +value();
	else if (a === "--retry") flags.retry = +value();
	else if (a === "--rerun-each") rerun = +value();
	else if (a === "--todo") flags.todo = true;
	else if (a === "--only") flags.only = true;
	else if (a === "-u" || a === "--update-snapshots") update = true;
	else if (a === "-c" || a === "--config") configs.push(resolve(cwd, value()));
	else if (a === "--conditions") conditions.push(...value().split(","));
	else if (a === "--rebuild") rebuild = true;
	else if (a === "--globals") flags.globals = value();
	else if (a === "--bail") flags.bail = v.length ? +v[0]! : 1;
	else await hand(`${a} is not supported`);
}
if (!configs.length) configs.push(resolve(cwd, "bunfig.toml"));
const KNOWN = [
	"root",
	"preload",
	"pathIgnorePatterns",
	"coverageReporter",
	"coverageDir",
	"coverageSkipTestFiles",
	"coveragePathIgnorePatterns",
	"coverageThreshold",
	"smol",
	"isolate",
	"parallel",
	"retry",
	"rerunEach",
];
const setups: {
	config: string;
	preloads: string[];
	all: string[];
	retry: number;
	rerun: number;
}[] = [];
let reactCompiler: boolean | string | undefined;
let speedEdits = false; // (packages run as published unless a bunfig.toml asks)
for (const config of configs) {
	const bunfig: any = existsSync(config)
		? Bun.TOML.parse(readFileSync(config, "utf8"))
		: {};
	const test = bunfig.test ?? {};
	conditions.push(...[bunfig.testoise?.conditions ?? []].flat());
	reactCompiler ??= bunfig.testoise?.reactCompiler;
	speedEdits ||= bunfig.testoise?.speedEdits === true;
	for (const k of Object.keys(test))
		if (!KNOWN.includes(k) && !(k === "coverage" && !test[k]))
			await hand(`bunfig.toml test.${k} is not supported`);
	for (const k of [
		"define",
		"loader",
		"jsx",
		"jsxImportSource",
		"jsxFactory",
		"macros",
	])
		if (k in bunfig) await hand(`bunfig.toml ${k} is not supported`);
	setups.push({
		config,
		retry: flags.retry ?? test.retry ?? 0,
		rerun: rerun || test.rerunEach || 1,
		preloads: [test.preload ?? []]
			.flat()
			.map((p: string) => Bun.resolveSync(p, cwd)),
		all: testFiles(
			cwd,
			test.root ?? ".",
			[test.pathIgnorePatterns ?? []].flat(),
		),
	});
}
const all = [...new Set(setups.flatMap((s) => s.all))];
const chosen = (f: string) =>
	!filters.length ||
	filters.some((x) =>
		x.startsWith("./") || x.startsWith("/")
			? f.startsWith(resolve(cwd, x))
			: f.slice(cwd.length + 1).includes(x),
	);
const files = all.filter(chosen);
// What the program can't do as `bun test` does it: a file that asks for its modules anew. Such files are left to
// `bun test` itself, in a process beside ours, and their lines and counts stand with ours.
const ANEW =
	/\b(?:vi|jest)\s*\.\s*(?:resetModules|isolateModules\w*|doMock|doUnmock)\b/;
const stock = new Set(all.filter((f) => ANEW.test(readFileSync(f, "utf8"))));
const compiled = (process.env.TESTOISE_ONLY ? files : all).filter(
	(f) => !stock.has(f),
);
const out = resolve(
	process.env.TESTOISE_CACHE ?? join(cwd, "node_modules/.cache/testoise-bun"),
);
// A file that fails here and passes under `bun test` (one that reads a function's source text, for one, which is not the
// same in a bundle) may as well be a fault of ours or a test that fails now and then: only one that does so in two runs
// on the same content is `bun test`'s from then on, until it is changed. See `failed` below.
const content = (f: string) => Bun.hash(readFileSync(f)).toString(36);
const before = (name: string): Record<string, string> => {
	try {
		return rebuild ? {} : JSON.parse(readFileSync(out + "/" + name, "utf8"));
	} catch {
		return {};
	}
};
const always = before("theirs.json"),
	once = before("once.json");
for (const f of all) if (always[f] === content(f)) stock.add(f);
const changers = new Set<string>(
	(() => {
		try {
			return JSON.parse(readFileSync(out + "/changers.json", "utf8"));
		} catch {
			return [];
		}
	})(),
);
// (--bail counts failures file after file: one copy, in the order of the files.)
const bail = async () => {
	if (flags.bail && files.some((f) => stock.has(f) || changers.has(f)))
		await hand(
			"--bail with a file that needs `bun test` or runs uncompiled is not supported",
		);
};
await bail(); // (before anything is built)
// The program is built anew when anything it was made of has changed: its sources, the list of test files, the settings,
// Bun itself. Of a folder, what it holds that an import could find: a new a.ts wins over a/index.ts.
const holds = (dir: string) =>
	readdirSync(dir, { withFileTypes: true })
		.filter(
			(e) =>
				!/^(\.|node_modules$|__snapshots__$)/.test(e.name) &&
				(e.isDirectory() || /\.([mc]?[jt]sx?|json)$/.test(e.name)),
		)
		.map((e) => e.name)
		.sort()
		.join("/");
const bun = `${Bun.version} ${Bun.revision}`;
const stamp = (paths: string[]) =>
	paths.map((p) => {
		try {
			const s: Stats = statSync(p);
			return s.isDirectory()
				? `${p} ${holds(p)}`
				: `${p} ${s.mtimeMs} ${s.size}`;
		} catch {
			return `${p} -`;
		}
	});
const inputs = JSON.stringify([
	setups.map((s) => [s.preloads, s.all]),
	conditions,
]);
const settings = [
	...configs,
	"tsconfig.json",
	"jsconfig.json",
	"package.json",
	"bun.lock",
	"bun.lockb",
	"package-lock.json",
	"pnpm-lock.yaml",
	"yarn.lock",
	...JEST_CONFIGS,
].map((f) => resolve(cwd, f));
const current = () => {
	try {
		const was = JSON.parse(readFileSync(out + "/inputs.json", "utf8"));
		const has = new Set(was.files);
		return (
			was.bun === bun &&
			was.tests === inputs &&
			// (A program built with TESTOISE_ONLY holds only the files that run asked for.)
			compiled.every((f) => has.has(f)) &&
			was.stamp.join("\n") === stamp(was.paths).join("\n")
		);
	} catch {
		return false;
	}
};
// The builder and the compiler free as much as they take: handed back at once, their peaks are a third to a half less, in
// the same time.
const FREED = { MIMALLOC_PURGE_DELAY: "0" };
const build = async (free: () => void) => {
	rmSync(out + "/inputs.json", { force: true });
	// (In a process of its own: a large suite's build holds gigabytes, which this one would keep while the tests run.)
	const made = Bun.spawn(
		[
			process.execPath,
			"--no-env-file",
			"--no-install",
			// (So that the paths the build asks Bun for are those the bundler takes.)
			...conditions.map((c: string) => "--conditions=" + c),
			here + "/build.ts",
		],
		{
			cwd,
			// (And the engine told it has 500 MB to work in: it cleans up sooner, a fifth less at the peak in the same time.)
			env: { BUN_JSC_forceRAMSize: "500000000", ...process.env, ...FREED },
			stdin: Buffer.from(
				JSON.stringify([
					cwd,
					setups.map((s) => s.preloads),
					compiled,
					out,
					{
						edits: speedEdits,
						reactCompiler,
						conditions,
					},
				]),
			),
			stdout: "pipe",
			stderr: "inherit",
		},
	);
	const [said, exit] = await Promise.all([
		new Response(made.stdout).text(),
		made.exited,
	]);
	if (exit) {
		free();
		await hand(`the program could not be built (${said.slice(0, 200)})`);
	}
	const b: { mocked: number; inputs: string[]; theirs: string[] } =
		JSON.parse(said);
	// (After the builder has ended: what it held is free by now.)
	const compiler = Bun.spawn(
		[
			process.execPath,
			"build",
			"--compile",
			"--aot",
			"--no-compile-runtime",
			"--compile-exec-argv=--no-install",
			// (What is loaded from disk has to find its own packages from there.)
			"--compile-autoload-package-json",
			"--aot-allow-code-from-disk",
			"--env=disable",
			"main.js",
			"--outfile",
			"prog.new",
		],
		{ cwd: out, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...FREED } },
	);
	const [printed, wrong, failed] = await Promise.all([
		new Response(compiler.stdout).text(),
		new Response(compiler.stderr).text(),
		compiler.exited,
	]);
	if (failed) {
		free();
		process.stderr.write(wrong.slice(-3000) + printed.slice(-2000));
		await hand("the program could not be compiled");
	}
	renameSync(out + "/prog.new", out + "/prog");
	// (and their folders, up to the project's)
	const folders = new Set<string>();
	for (const p of b.inputs)
		if (p.startsWith(cwd + "/") && !p.includes("/node_modules/"))
			for (let d = dirname(p); d.length >= cwd.length; d = dirname(d))
				folders.add(d);
	const paths = [
		...new Set(
			[
				...settings,
				...setups.flatMap((s) => s.preloads),
				...stock,
				...b.inputs,
				...folders,
				...readdirSync(here),
				...readdirSync(here + "/rt"),
			].map((p) =>
				p.startsWith("/")
					? p
					: existsSync(here + "/" + p)
						? here + "/" + p
						: here + "/rt/" + p,
			),
		),
	];
	keep(
		out + "/inputs.json",
		JSON.stringify({
			bun,
			tests: inputs,
			files: compiled,
			theirs: b.theirs,
			paths,
			stamp: stamp(paths),
		}),
	);
	if (process.env.TESTOISE_VERBOSE)
		process.stderr.write(
			`built ${compiled.length} test files (${b.mocked} mocked modules) in ${((performance.now() - t0) / 1000).toFixed(1)} s\n`,
		);
};
const stale = () => rebuild || !existsSync(out + "/prog") || !current();
mkdirSync(out, { recursive: true });
const runFiles = runDir(out); // this run's own: another may be going on in the same project
if (stale()) {
	const held = await lock(out);
	if (stale()) await build(held.free);
	held.free();
}
if (!files.length) await hand("no test file matches");
// (The files that load a source file that does not parse, as the build found them.)
const unparsed = new Set<string>(
	JSON.parse(readFileSync(out + "/inputs.json", "utf8")).theirs,
);
for (const f of unparsed) stock.add(f);
await bail();
const mine = files.filter((f) => !stock.has(f)),
	theirs = files.filter((f) => stock.has(f));
const passed = argv.filter(
	(a, i) =>
		!filterAt.has(i) &&
		a !== "--rebuild" &&
		!/^(-c|--config)(=|$)/.test(a) &&
		!/^(-c|--config)$/.test(argv[i - 1] ?? ""),
);
// What `bun test` ran of each file, from the report it writes (not asked for when the run has a reporter of its own).
let reports = 0;
const reporting = !passed.some((a) => a.startsWith("--reporter"));
// What the runner runs, its program and the `bun test` it starts itself, has zero timers that wait turns (dom/clock.ts).
const TURNS = { TESTOISE_TURN_TIMERS: "1" };
const bunTest = async (
	setup: number,
	args: string[],
	list: string[],
	timeout?: number,
) => {
	const xml = `${runFiles}/report-${reports++}.xml`;
	const p = Bun.spawn(
		[
			process.execPath,
			"--no-install",
			"test",
			"--preload=" + here + "/rt/theirs.ts",
			...(reporting ? ["--reporter=junit", "--reporter-outfile=" + xml] : []),
			...args,
			...(existsSync(setups[setup]!.config)
				? [`--config=${setups[setup]!.config}`]
				: []),
			...passed,
			...list.map((f) => "./" + f.slice(cwd.length + 1)),
		],
		{
			cwd,
			// `bun test` frees as much as it takes: handed back at once. And the engine is told it has 100 MB to work in: it
			// cleans up sooner. A large file then takes a third less at its peak, for up to a quarter more work.
			env: {
				BUN_JSC_forceRAMSize: "100000000",
				MIMALLOC_PURGE_DELAY: "0",
				...process.env,
				...TURNS,
				...(fromJest(cwd) && { TESTOISE_JEST: "1" }),
			},
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
			timeout,
		},
	);
	const [o, e, exit] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
		p.exited,
	]);
	let tests: Map<string, number> | null = null;
	if (reporting && existsSync(xml)) {
		tests = new Map(list.map((f) => [f, 0]));
		for (const [, file] of readFileSync(xml, "utf8").matchAll(
			/<testcase [^>]*\bfile="([^"]*)"/g,
		)) {
			const f = resolve(cwd, file!.replaceAll("&amp;", "&"));
			tests.set(f, (tests.get(f) ?? 0) + 1);
		}
	}
	return { o, e, exit, tests, rss: Number(p.resourceUsage()!.maxRSS) };
};
const heard = Promise.all(
	setups.flatMap((s, i) => {
		const list = theirs.filter((f) => s.all.includes(f));
		return list.length
			? [
					bunTest(
						i,
						[
							list.length > 8
								? `--parallel=${Number(process.env.TESTOISE_COPIES ?? 4)}`
								: "--isolate",
						],
						list,
					),
				]
			: [];
	}),
);
const results = runFiles + "/copies";
const copies = String(Number(process.env.TESTOISE_COPIES ?? 4));
// The library that puts a copy's memory back. "": none here, and every file gets a copy of its own.
const rewind = process.env.TESTOISE_REWIND ?? library();
const env: any = {
	NODE_ENV: "test",
	...process.env,
	...TURNS,
	NODE_ENV_SET: "1",
	...(fromJest(cwd) && { TESTOISE_JEST: "1" }),
	BUN_JSC_useConcurrentGC: "0",
	BUN_JSC_numberOfGCMarkers: "1",
	BUN_JSC_useConcurrentJIT: "0",
	BUN_JSC_useMachForExceptions: "0",
	OBJC_DISABLE_INITIALIZE_FORK_SAFETY: "YES",
	BUN_GC_TIMER_DISABLE: "1",
	BUN_JSC_percentCPUPerMBForEdenTimer: "0",
	BUN_JSC_percentCPUPerMBForFullTimer: "0",
	BUN_JSC_markedBlockCageSizeInMB: "16384",
	MIMALLOC_PURGE_DELAY: "-1",
	MallocLargeCache: "0",
	TESTOISE_OUT: out,
	TESTOISE_HERE: here,
	TESTOISE_FLAGS: JSON.stringify({
		...flags,
		update,
		retries: setups.map((s) => s.retry),
	}),
	TESTOISE_REWIND: rewind,
	...(process.platform === "linux" && rewind
		? { LD_PRELOAD: rewind /* it stands in for the system's madvise */ }
		: {}),
	TESTOISE_COPIES: flags.bail ? "1" : copies,
	TESTOISE_SPARE: flags.bail
		? "0" /* it would have the next file's tests under way */
		: (process.env.TESTOISE_SPARE ?? "0"),
	TESTOISE_PER: "1",
	TESTOISE_FORMATS_FILE: out + "/formats.bin",
	TESTOISE_RUN_DIR: results,
	// Libraries an earlier run's tests loaded: loaded in the parent, so that a copy that uses one can still be put back.
	...(existsSync(out + "/libs.json") && !existsSync(out + "/nolibs")
		? { TESTOISE_LIBS: readFileSync(out + "/libs.json", "utf8") }
		: {}),
	// How long each run took before: the longest are started first.
	...(existsSync(out + "/times.json")
		? { TESTOISE_TIMES: out + "/times.json" }
		: {}),
};
const go = async (args: string[], extra: any) => {
	// Where each copy notes that it is at work: one that waits for what will not come is ended (core/guard.ts).
	const beats = extra.TESTOISE_RUN_DIR + "/beats";
	writeFileSync(beats, Buffer.alloc(4096 * 16));
	const p = watch(
		Bun.spawn([process.execPath, ...args], {
			cwd,
			env: { ...env, TESTOISE_BEATS: beats, ...extra },
			stdio: ["inherit", "inherit", "inherit"],
		}),
		beats,
	);
	await p.exited;
	return p.exitCode;
};
const read = (dir: string) =>
	readdirSync(dir)
		.filter((f) => /^\d+\.json$/.test(f))
		.flatMap((f) =>
			readFileSync(dir + "/" + f, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l)),
		);
// What runs: each file under each set-up that has it, or each of those runs under --rerun-each. A run is named
// "file", then its set-up's number and its run number where there is more than one.
const tag = (i: number) => (setups.length > 1 ? `\t@${i}` : "");
const runs = setups.flatMap((s, i) =>
	mine
		.filter((f) => s.all.includes(f))
		.flatMap((f) =>
			s.rerun > 1
				? Array.from({ length: s.rerun }, (_, k) => `${f}${tag(i)}\t${k + 1}`)
				: [f + tag(i)],
		),
);
const setupOf = (run: string) => Number(run.match(/\t@(\d+)/)?.[1] ?? 0);
const numberOf = (run: string) => run.match(/\t(\d+)$/)?.[1];
// A compiled program's built-ins are read-only: a file that changes one is run uncompiled. Which files did is kept, so
// that the next time they run beside the compiled ones and not after them.
const FIXED = /read-only in a compiled executable/;
const text = (dir: string, i: number, fd: number) => {
	try {
		return readFileSync(`${dir}/f${i}.${fd}`, "utf8");
	} catch {
		return "";
	}
};
const got = new Map<string, any>(),
	where = new Map<string, [string, number]>();
const part = async (list: string[], dir: string, args: string[]) => {
	if (!list.length) return 0;
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	// (The list goes through a file: Linux takes no more than 128 KB in one variable of the environment.)
	const listed = dir + "/list";
	writeFileSync(listed, list.join("\n"));
	const extra = { TESTOISE_FILES: listed, TESTOISE_RUN_DIR: dir };
	let exit = await go(args, extra);
	// (One of the libraries loaded ahead starts a thread, which no copy could take with it: without them from now on.)
	if (existsSync(dir + "/threads") && env.TESTOISE_LIBS) {
		writeFileSync(out + "/nolibs", "");
		delete env.TESTOISE_LIBS;
		rmSync(dir + "/threads");
		exit = await go(args, extra);
	}
	merge(out + "/formats.bin", dir);
	for (const r of read(dir)) {
		got.set(r.name, r);
		where.set(r.name, [dir, list.indexOf(r.name)]);
	}
	if (existsSync(dir + "/libs"))
		keep(
			out + "/libs.json",
			JSON.stringify([
				...new Set(
					readFileSync(dir + "/libs", "utf8")
						.trim()
						.split("\n"),
				),
			]),
		);
	return exit;
};
const uncompiled = ["--no-install", out + "/main.js"],
	compiledToo = ["--aot-program-file", out + "/prog"];
const fileOf = (run: string) => run.split("\t")[0]!;
const baseOf = (run: string) => run.replace(/\t\d+$/, "");
// A file that spends seconds in the same loops is several times faster just in time than in the compiled program: which
// ones is measured over the runs, as for the other test runners (core/engine.ts).
const choice = engines(out + "/engine.json");
const picked = flags.bail
	? new Set<string>()
	: choice.pick(
			runs
				.filter((f) => !changers.has(fileOf(f)))
				.map((f) => ({ key: f, path: fileOf(f) })),
		);
const plain = runs.filter((f) => changers.has(fileOf(f)) || picked.has(f));
const fast = runs.filter((f) => !plain.includes(f));
let [code] = await Promise.all([
	part(fast, results, compiledToo),
	part(plain, runFiles + "/plain", uncompiled),
]);
const again = fast.filter((f, i) => FIXED.test(text(results, i, 2)));
if (again.length && flags.bail)
	await hand("--bail with a file that runs uncompiled is not supported");
if (again.length) {
	await part(again, runFiles + "/again", uncompiled);
	keep(
		out + "/changers.json",
		JSON.stringify([...new Set([...changers, ...again.map(fileOf)])]),
	);
}
// (A file whose tests end otherwise uncompiled: run compiled after all.)
const back = runs.filter((f) => {
	const r = got.get(f);
	if (!r || r.died || r.unrun || again.includes(f) || changers.has(fileOf(f)))
		return false;
	return !!choice.ran(
		f,
		fileOf(f),
		picked.has(f) ? "plain" : "compiled",
		r.all,
		`${r.pass} ${r.fail} ${r.skip} ${r.todo}`,
	);
});
await part(back, runFiles + "/back", compiledToo);
choice.save();
keep(
	out + "/times.json",
	JSON.stringify(
		Object.fromEntries(
			runs.flatMap((f) => {
				const ms = got.get(f)?.all;
				return ms ? [[f, Math.round(ms)]] : [];
			}),
		),
	),
);
const sum = {
		pass: 0,
		fail: 0,
		skip: 0,
		todo: 0,
		filtered: 0,
		errors: 0,
		calls: 0,
	},
	snap = { added: 0, passed: 0, failed: 0 };
// (A pipe takes what it has room for, and says EAGAIN when it has none: written until all of it is out.)
const write = (fd: 1 | 2, s: string) => {
	const b = Buffer.from(s);
	for (let at = 0; at < b.length; )
		try {
			at += writeSync(fd, b, at);
		} catch (e: any) {
			if (e.code !== "EAGAIN") throw e;
			Bun.sleepSync(1);
		}
};
// What fails here is asked of `bun test` itself, a file a process: a file it passes is its result, not ours. One whose
// copy did not live through it (the memory guard's doing, or a crash) is `bun test`'s result either way.
const lost = (f: string) => {
	const r = got.get(f);
	return !r || !!r.died;
};
const failed = new Set(
	runs
		.filter((f) => lost(f) || got.get(f).fail || got.get(f).errors)
		.map(baseOf),
);
const died = new Set(runs.filter((f) => got.get(f)?.died).map(baseOf));
// (A copy the guard killed ends with signal 9: for its memory, or for giving no sign of life.)
const killed = runs.filter((f) =>
		/wait status 9\b/.test(got.get(f)?.error ?? ""),
	),
	overLimit = stopped.length ? killed.map(fileOf) : [],
	hung = new Set(silent.size && !stopped.length ? killed.map(fileOf) : []);
const failedFiles = new Set([...failed].map(fileOf));
for (const f of new Set(runs.map(fileOf)))
	if (!failedFiles.has(f)) delete once[f];
const declared = new Map(
	runs.map((f) => [fileOf(f), Number(got.get(f)?.declared ?? 0)]),
);
const instead: Awaited<ReturnType<typeof bunTest>>[] = [],
	passedThere = new Set<string>(),
	needed = new Map<string, number>();
if (failed.size && !process.env.TESTOISE_NO_RECHECK) {
	const queue = [...failed];
	// (On Linux each `bun test` holds a third more than on a Mac: one fewer, so that together they stay under the copies.)
	const atOnce = Math.min(Number(copies), process.platform === "linux" ? 3 : Infinity);
	await Promise.all(
		Array.from({ length: Math.min(atOnce, queue.length) }, async () => {
			for (let key; (key = queue.shift()); ) {
				const f = fileOf(key);
				// (`bun test` sets no limit on what hung here: should it hang there too, the run still ends.)
				const r = await bunTest(
					setupOf(key),
					["--isolate"],
					[f],
					hung.has(f) ? 120_000 : undefined,
				);
				needed.set(f, Math.round(r.rss / 1e6));
				if (r.exit && !died.has(key)) {
					failed.delete(key);
					delete once[f];
					continue;
				}
				// (A pass that ran fewer tests than the file declares is not one: ours stands.)
				const n = r.tests?.get(f);
				if (!r.exit && n !== undefined && (!n || n < declared.get(f)!)) {
					failed.delete(key);
					continue;
				}
				instead.push(r);
				if (!r.exit) passedThere.add(f);
			}
		}),
	);
} else failed.clear();
const forGood = new Set<string>();
for (const f of passedThere) {
	const now = content(f);
	if (once[f] === now) {
		always[f] = now;
		forGood.add(f);
		delete once[f];
	} else once[f] = now;
}
keep(out + "/theirs.json", JSON.stringify(always));
keep(out + "/once.json", JSON.stringify(once));
if (flags.bail && instead.length)
	await hand("--bail with a file that needs `bun test` is not supported");
write(1, `bun test v${Bun.version} (${Bun.revision.slice(0, 9)})\n`);
const short = (f: string) => f.slice(cwd.length + 1);
for (const f of hung)
	write(
		2,
		`testoise: ${short(f)} gave no sign of life for longer than its limits allow and was stopped.\n`,
	);
for (const f of new Set(overLimit))
	write(
		2,
		`testoise: ${short(f)} took more than ${limit} MB here and was stopped${needed.has(f) ? `; \`bun test\` ran it, in ${needed.get(f)} MB` : ""}.\n`,
	);
for (const f of passedThere)
	write(
		2,
		`testoise: ${short(f)} failed here and passed under \`bun test\`${forGood.has(f) ? ", twice on this content: it is run by `bun test` from now on" : ""}.\n`,
	);
const ran = new Set<string>();
runs.forEach((f) => {
	const r = got.get(f),
		[dir, k] = where.get(f) ?? [results, fast.indexOf(f)],
		file = fileOf(f),
		run = numberOf(f);
	if (
		failed.has(baseOf(f)) ||
		(run && run !== "1" && got.get(baseOf(f) + "\t1")?.unloaded)
	)
		return;
	if (r?.unrun) return;
	ran.add(baseOf(f));
	write(1, text(dir, k, 1));
	const err = text(dir, k, 2),
		head = `\n${file!.slice(cwd.length + 1)}:${run ? ` (run #${run})` : ""}\n`;
	if (!r || r.died) {
		sum.errors++;
		sum.fail++;
		write(2, `${head}${err}${r?.error ?? "not run"}\n`);
		return;
	}
	for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += r[k];
	for (const k of Object.keys(snap) as (keyof typeof snap)[])
		snap[k] += r.snapshots[k];
	write(2, head + err);
});
const add = (o: string, e: string, exit: number) => {
	write(1, o.replace(/^bun test v[^\n]*\n/, ""));
	// (Its summary is the last run of lines that begins with a count of passes.)
	const at = [...e.matchAll(/\n *\d+ pass\n/g)].at(-1)?.index;
	if (at === undefined) {
		write(2, e);
		sum.errors++;
	} else {
		write(2, e.slice(0, at));
		const end = e.slice(at),
			count = (re: RegExp) => Number(end.match(re)?.[1] ?? 0);
		sum.pass += count(/^ *(\d+) pass$/m);
		sum.fail += count(/^ *(\d+) fail$/m);
		sum.skip += count(/^ *(\d+) skip$/m);
		sum.todo += count(/^ *(\d+) todo$/m);
		sum.filtered += count(/^ *(\d+) filtered out$/m);
		sum.errors += count(/^ *(\d+) errors?$/m);
		sum.calls += count(/(\d+) expect\(\) calls/);
		snap.passed += count(/^snapshots:[^\n]*?(\d+) passed/m);
		snap.added += count(/^snapshots:[^\n]*?\+?(\d+) added/m);
		snap.failed += count(/^snapshots:[^\n]*?(\d+) failed/m);
		snap.passed += count(/^ *(\d+) snapshots,/m);
	}
	if (exit) code ||= exit;
};
// (Our own run's exit says only that something failed: with every result in, the counts say it.)
if (instead.length && runs.every((f) => got.has(f))) code = 0;
for (const r of await heard) add(r.o, r.e, r.exit);
for (const r of instead) add(r.o, r.e, r.exit);
// No file that was asked for goes unsaid: one with no test reported, or fewer than it declared, is an error.
if (flags.pattern === undefined && !flags.bail && !flags.only) {
	const reported = new Map<string, number>();
	for (const f of runs) {
		const r = got.get(f);
		if (!r || failed.has(baseOf(f))) continue;
		reported.set(
			fileOf(f),
			Math.max(
				reported.get(fileOf(f)) ?? 0,
				r.pass + r.fail + r.skip + r.todo + r.filtered,
			),
		);
	}
	for (const r of [...(await heard), ...instead])
		for (const [f, n] of r.tests ?? []) reported.set(f, n);
	for (const f of files) {
		const n = reported.get(f),
			of = declared.get(f) ?? 0;
		// (Not known: run by `bun test` with a reporter of the run's own.)
		if (n === undefined) continue;
		if (n && n >= of) continue;
		// (A file whose error is printed under its name is already said.)
		if (!n && runs.some((r) => fileOf(r) === f && !failed.has(baseOf(r)) && got.get(r)?.errors))
			continue;
		sum.errors++;
		write(
			2,
			`testoise: ${short(f)} reported ${n ? `${n} of its ${of} tests` : "no tests"}.\n`,
		);
	}
}
const total = sum.pass + sum.fail + sum.skip + sum.todo,
	n = setups.reduce(
		(n, s) => n + files.filter((f) => s.all.includes(f)).length,
		0,
	),
	took = performance.now() - t0;
const time =
	took >= 1000 ? `[${(took / 1000).toFixed(2)}s]` : `[${took.toFixed(2)}ms]`;
if (flags.pattern !== undefined && !total) {
	write(
		2,
		`error: regex ${JSON.stringify(flags.pattern)} matched 0 tests. Searched ${n} file${n === 1 ? "" : "s"} (skipping ${sum.filtered} test${sum.filtered === 1 ? "" : "s"}) ${time}\n`,
	);
	process.exit(1);
}
if (flags.bail && sum.fail >= flags.bail) {
	write(
		2,
		`Ran ${total} test${total === 1 ? "" : "s"} across ${ran.size} file${ran.size === 1 ? "" : "s"}. ${time}\nBailed out after ${sum.fail} failure${sum.fail === 1 ? "" : "s"}\n`,
	);
	process.exit(1);
}
let s = `\n ${sum.pass} pass\n`;
if (sum.filtered) s += ` ${sum.filtered} filtered out\n`;
if (sum.skip) s += ` ${sum.skip} skip\n`;
if (sum.todo) s += ` ${sum.todo} todo\n`;
s += ` ${sum.fail} fail\n`;
if (sum.errors) s += ` ${sum.errors} error${sum.errors === 1 ? "" : "s"}\n`;
const snapped = [
	snap.passed && `${snap.passed} passed`,
	snap.added && `${snap.passed || snap.failed ? "" : "+"}${snap.added} added`,
	snap.failed && `${snap.failed} failed`,
].filter(Boolean);
if (snap.added || snap.failed) s += `snapshots: ${snapped.join(", ")}\n`;
const shots = snap.added + snap.passed + snap.failed;
if (shots && !snap.added && !snap.failed)
	s += ` ${shots} snapshots, ${sum.calls} expect() calls\n`;
else if (sum.calls) s += ` ${sum.calls} expect() calls\n`;
s += `Ran ${total} test${total === 1 ? "" : "s"} across ${n} file${n === 1 ? "" : "s"}. ${time}\n`;
const theirsNow = files.filter(
	(f) => (stock.has(f) && !unparsed.has(f)) || forGood.has(f),
).length;
if (theirsNow)
	s += `testoise: ${theirsNow} of these file${n === 1 ? "" : "s"} ${theirsNow === 1 ? "is" : "are"} run by \`bun test\` for good.\n`;
write(2, s);
process.exit(sum.fail || sum.errors || code ? 1 : 0);
