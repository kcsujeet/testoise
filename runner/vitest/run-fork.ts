import { createHash } from "node:crypto";
// run-fork.ts <out dir> <results.jsonl>: starts the program as the model to copy, and reads what the copies wrote.
// TESTOISE_PER=n: files per copy (not set: W copies that live to the end).
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { abandoned, keep } from "../core/called-off";
import { engines, outcome } from "../core/engine";
import { merge } from "../core/formats";
import { over, silent, wasStopped, watch } from "../core/guard";
import { own } from "./own";

const [out, results] = process.argv.slice(2).map((p) => resolve(p)) as string[],
	t0 = performance.now();
// (Programs started from here are handed `process.env`: cli.ts sets it in this process, and Bun's default does not follow.)
const read = (f: string) => JSON.parse(readFileSync(`${out}/${f}`, "utf8")),
	rebuild = async () =>
		(await Bun.spawn([process.env.TESTOISE_BUILD!], {
			env: process.env,
			stdout: "ignore",
			stderr: "inherit",
		}).exited) === 0; // (not spawnSync: a signal to us waits for that)
// What was edited since the build: a file of the program, a settings file, or a folder, whose date shows a new or a missing file.
const edited = () => {
	const {
		at,
		files,
		vars,
		listings,
		by,
		dirs = {},
		absent = [],
	} = read("files.json") as {
		at: number;
		files: string[];
		vars: Record<string, string>;
		listings?: Record<string, string>;
		by?: string;
		dirs?: Record<string, string>;
		absent?: string[];
	};
	if (!vars || by !== own()) return ["the runner itself"];
	const now = (n: string) =>
		n === "VITE_*"
			? JSON.stringify(
					Object.entries(process.env)
						.filter(([k]) => k.startsWith("VITE_"))
						.sort(),
				)
			: process.env[n];
	const other = Object.keys(vars)
		.filter(
			(n) =>
				vars[n] !==
				(now(n) === undefined
					? ""
					: createHash("sha1").update(now(n)!).digest("hex")),
		)
		.map((n) => "the variable " + n);
	if (other.length) return other;
	// What the settings looked for and did not find, and the folders they listed.
	const appeared = [
		...absent.filter((f) => existsSync(f)),
		...Object.keys(dirs).filter(
			(d) => !existsSync(d) || readdirSync(d).sort().join("/") !== dirs[d],
		),
	];
	if (appeared.length) return appeared;
	const roots = read("jobs.json").map((p: any) => p.root + "/"),
		folders = new Set<string>();
	for (const f of files)
		for (
			let d = dirname(f);
			!folders.has(d) && roots.some((r: string) => (d + "/").startsWith(r));
			d = dirname(d)
		)
			folders.add(d);
	return [...files, ...folders].filter(
		(f) =>
			!existsSync(f) ||
			(statSync(f).mtimeMs > at &&
				!(folders.has(f) && listings?.[f] === readdirSync(f).sort().join("/"))),
	);
};
const patch = async (changed: string[]) => {
	const { patchFor } = await import("./patching");
	return patchFor(out, changed);
};
{
	const first =
		existsSync(out + "/files.json") && existsSync(out + "/full.aot")
			? edited()
			: ["nothing was built yet"];
	if (!first.length) rmSync(out + "/patch.json", { force: true });
	// Only the text of modules of the program changed: those are translated again, and the program takes the new text in their place.
	if (first.length && existsSync(out + "/full.aot") && (await patch(first)))
		console.log(
			`NOTE ${first.length} edited file${first.length > 1 ? "s" : ""}: translated again, the rest of the program is kept`,
		);
	else if (first.length) {
		if (!process.env.TESTOISE_BUILD) {
			console.log(
				`RESULT the program is older than ${first.length} of its files: build it again (${first[0]})`,
			);
			process.exit(2);
		}
		if (!(await rebuild())) {
			if (!process.env.TT_REPORT) console.log("RESULT the build failed");
			await (globalThis as any).__theirs?.();
			process.exit(2);
		}
		if (!process.env.TT_REPORT || first[0] !== "nothing was built yet")
			console.log(
				`NOTE built again: ${first[0]!.replace(process.cwd() + "/", "")}${first.length > 1 ? ` and ${first.length - 1} more` : ""}`,
			);
	}
}
// Beside the run: the program is started while the report's side gets ready (its colours and the like are ~9 ms to load).
const speaking =
	process.env.TT_REPORT && !process.env.TT_NEST
		? import("./finish").then((f) => f.beside(out))
		: undefined;
// cli.ts: --maxWorkers, else what the settings say, else four.
if (process.env.TT_REPORT)
	process.env.TESTOISE_WORKERS =
		process.env.TT_W || String(read("mods.json").workers ?? 4);
const projects = read("jobs.json");
const times: Record<string, number> = existsSync(out + "/times.json")
	? JSON.parse(readFileSync(out + "/times.json", "utf8"))
	: {};
let jobs = projects.flatMap((p: any, project: number) =>
	p.files.map((file: string) => ({
		project,
		file,
		weight: times[file] ?? statSync(file).size / 100,
	})),
);
// The second run below: only the files that asked.
if (process.env.TESTOISE_ONLY)
	jobs = jobs.filter((j: any) =>
		new RegExp(process.env.TESTOISE_ONLY!).test(j.file),
	);
// TT_PICK: the files cli.ts has had Vitest pick (name filters, --shard, --changed, ...), as [project, file].
if (process.env.TT_PICK) {
	const picked = new Set(
		(
			JSON.parse(readFileSync(process.env.TT_PICK, "utf8")) as [
				string,
				string,
			][]
		).map(([p, f]) => p + "\0" + f),
	);
	jobs = jobs.filter((j: any) =>
		picked.has(projects[j.project].name.replace(/ \(.*$/s, "") + "\0" + j.file),
	);
}
if (!jobs.length && !process.env.TT_REPORT) {
	console.log("RESULT no test file matches");
	process.exit(1);
}
// cli.ts --node-too (node-too.ts): the files that passed only on Node the last time go there at once, beside the rest.
const onNode =
	process.env.TT_NODE_TOO && !process.env.TT_NEST
		? (await import("./node-too")).nodeToo(out!, projects)
		: undefined;
const there: any[] = onNode?.remembered(jobs) ?? [];
// How many of the places a program beside the main one gets: its share of the work, rounded up (what it leaves early the others take over; the other way round they would wait for it).
const PLACES = +process.env.TESTOISE_WORKERS! || 4,
	load = (l: any[]) => l.reduce((n, j) => n + j.weight, 0),
	all = load(jobs),
	part = (l: any[], of = PLACES - 1) =>
		l.length
			? Math.max(
					1,
					Math.min(
						of,
						l.length,
						Math.ceil((PLACES * load(l)) / (all || 1) - 0.15),
					),
				)
			: 0;
const nodePlaces = there.length === jobs.length ? PLACES : part(there),
	NODE_DONE = `${results}.node-done`;
rmSync(NODE_DONE, { force: true });
const beside = onNode?.run(there, nodePlaces).finally(() => {
	if (there.length) writeFileSync(NODE_DONE, "");
});
if (there.length) jobs = jobs.filter((j: any) => !there.includes(j));
jobs.sort((a: any, b: any) => b.weight - a.weight);
const env = {
	...process.env,
	NODE_ENV: process.env.NODE_ENV ?? "test",
	VITEST: "true",
	TEST: "true",
	VITEST_MODE: "RUN",
	MODE: "test",
	DEV: "1",
	PROD: "",
	BASE_URL: "/",
	VITEST_POOL_ID: "1",
	VITEST_WORKER_ID: "1",
	// fork() copies one thread: the engine is to have no others.
	BUN_JSC_useConcurrentGC: "0",
	BUN_JSC_numberOfGCMarkers: "1",
	BUN_JSC_useConcurrentJIT: "0",
	BUN_JSC_useMachForExceptions: "0",
	OBJC_DISABLE_INITIALIZE_FORK_SAFETY: "YES",
	BUN_ENABLE_CRASH_REPORTING: "0",
	// A copy inherits its parent's timers for clean-ups, long overdue, so each file began with one that was not needed.
	BUN_GC_TIMER_DISABLE: "1",
	BUN_JSC_percentCPUPerMBForEdenTimer: "0",
	BUN_JSC_percentCPUPerMBForFullTimer: "0",
};
const engine: Record<string, string> = {};
engine.MIMALLOC_PURGE_DELAY = process.env.MIMALLOC_PURGE_DELAY ?? "-1"; // no thread of the allocator's own: core/cli.ts says why
if (process.platform === "darwin")
	engine.MallocLargeCache = process.env.MallocLargeCache ?? "0"; // no list shared with the kernel: the same place
if (process.platform === "linux" && process.env.TESTOISE_REWIND)
	engine.LD_PRELOAD = process.env.TESTOISE_REWIND; // it stands in for the system's madvise
const cwd =
	process.env.TT_CWD ?? projects[0].root.replace(/\/packages\/[^/]+$/, "");
let rows: any[] = [],
	errors: any[] = [];
// For Vitest's reporters (cli.ts): what each file's copy kept, of the runs that count.
let seenByFile: any[] = [];
const extra: any[] = [],
	asked = new Set<string>(),
	stats = { files: 0, cpu: 0, faults: 0, copies: new Set<string>() };
let again = 0;
const work: [number, number] = [0, 0];
// Uncompiled: one program, a copy of it for each file, as many at a time as asked (each program has a folder of its own: two may run at
// once). A file that is over soon pays more for the optimising compiler, which works on the main thread here, than it gets back
// from it: without it such files take about a third less processor time. It stays on when one of them is known to take long.
const long = (j: any) => (times[j.file] ?? 0) > 2000 || picked.has(key(j));
let programs = 0;
const runPlain = (jobs: any[], at: number, more: Record<string, string> = {}) =>
	run(
		jobs,
		true,
		{
			...(jobs.some(long)
				? {}
				: { BUN_JSC_useDFGJIT: process.env.BUN_JSC_useDFGJIT ?? "0" }),
			...more,
			TESTOISE_WORKERS: String(at),
		},
		`-${programs++}`,
	);
let told = 0;
const run = async (
	jobs: any[],
	plain: boolean,
	more: Record<string, string> = {},
	part = "",
) => {
	const dir = `${results}.d${plain ? ".plain" : ""}${part}`;
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir);
	writeFileSync(
		dir + "/jobs.json",
		JSON.stringify(
			jobs.map(({ project, file, weight }: any) => ({
				project,
				file,
				weight,
			})),
		),
	);
	writeFileSync(dir + "/beats", new Uint8Array(1 << 16));
	const p = watch(
		Bun.spawn({
			cmd: plain
				? ["bun", "--no-install", out + "/full.cjs"]
				: ["bun", "--aot-program-file", out + "/full.aot"],
			cwd,
			env: {
				...env,
				...(plain ? {} : engine),
				TESTOISE_FORK: dir,
				TESTOISE_BEATS: dir + "/beats",
				...more,
				...(plain
					? {
							TESTOISE_REWIND: "",
							TESTOISE_PER: "1",
							BUN_FEATURE_FLAG_DISABLE_ASYNC_TRANSPILER: "1",
							TESTOISE_PLAIN_TEXT: "1",
						}
					: {}),
			},
			stdout: "inherit",
			stderr: "inherit",
		}),
		dir + "/beats",
	);
	await p.exited;
	if (existsSync(dir + "/helpers") && !env.TESTOISE_NOWARM) {
		if (!told++)
			console.log(
				`NOTE a package or set-up file loaded ahead leaves ${readFileSync(dir + "/helpers", "utf8")} at work, which a copy would not have: every copy loads for itself`,
			);
		env.TESTOISE_NOWARM = "1";
		keep(out + "/noload", bun);
		return run(jobs, plain, more, part);
	}
	if (!plain)
		merge(process.env.TESTOISE_FORMATS_FILE || out + "/formats.bin", dir);
	if (existsSync(dir + "/work"))
		for (const l of readFileSync(dir + "/work", "utf8")
			.trim()
			.split("\n")) {
			const [i, t] = l.split(" ");
			work[0] += +i! / 1e9;
			work[1] += +t! / 1e9;
		}
	// (Also as an assertion shortens it: `expected ... to include 'x' but got 'Cannot assign to Array.prototype.inde…'`.)
	const LOCKED =
		/built-in objects are read-only|Cannot assign to (Array|Boolean|Date|Error|Function|JSON|Map|Math|Number|Object|Promise|RegExp|Set|String|Symbol|WeakMap|WeakSet)\.|^this file starts a thread$/;
	const seen = new Set<string>(),
		redo: any[] = [],
		differ: any[] = [],
		took: Record<string, number> = {};
	for (const name of readdirSync(dir).filter((n) => n.endsWith(".jsonl")))
		for (const line of readFileSync(`${dir}/${name}`, "utf8")
			.trim()
			.split("\n")) {
			const m = JSON.parse(line);
			seen.add(`${m.project} ${m.file}`);
			errors.push(...m.errors.map((e: any) => ({ ...e, file: m.file })));
			extra.push(
				...m.extra.map((e: any) => ({
					...e,
					project: projects[m.project].name,
				})),
			);
			if (m.extra.length) asked.add(m.file);
			stats.files++;
			stats.cpu += m.cpu;
			stats.faults += m.faults;
			stats.copies.add(name);
			if (
				!plain &&
				[...m.done, ...m.errors].some((r: any) => LOCKED.test(r.message ?? ""))
			) {
				redo.push(
					jobs.find((j: any) => j.file === m.file && j.project === m.project),
				);
				if (m.errors.length) errors.splice(-m.errors.length);
			} // what it said here does not count
			else {
				// (Processor time, not time on the clock: on a busy machine that is several times longer.)
				if (!(known[m.file] === when(m.file))) {
					const say = choice.ran(
						`${projects[m.project].name} ${m.file}`,
						m.file,
						plain ? "plain" : "compiled",
						m.cpu,
						outcome([
							...m.done.map((r: any) => [r.fullName, r.status]),
							[`errors ${m.errors.length}`, ""],
						]),
					);
					if (say) {
						console.log(`NOTE ${say}`);
						differ.push(
							jobs.find(
								(j: any) => j.file === m.file && j.project === m.project,
							),
						);
						if (m.errors.length) errors.splice(-m.errors.length);
						continue;
					}
				}
				if (m.seen)
					seenByFile.push({
						project: projects[m.project].name,
						file: m.file,
						...m.seen,
					});
				rows.push(...m.done);
				times[m.file] = took[m.file] = (took[m.file] ?? 0) + m.ms;
			}
		}
	const died = existsSync(dir + "/died")
			? readFileSync(dir + "/died", "utf8")
			: "",
		stoppedHere = wasStopped(died);
	// A copy the launcher ended for silence (core/guard.ts): its file is run again, once, in a program that loads nothing ahead.
	const unseen = jobs.filter((j) => !seen.has(`${j.project} ${j.file}`)),
		quiet = [...died.matchAll(/copy (\d+) wait status/g)].some((m) =>
			silent.has(+m[1]!),
		);
	if (quiet && !more.TESTOISE_AGAIN) {
		console.log(
			`NOTE ${unseen.map((j) => j.file.slice(cwd.length + 1)).join(", ")}: no sign of life for longer than its tests may take; run again on its own`,
		);
		await runPlain(unseen, +process.env.TESTOISE_WORKERS! || 4, {
			TESTOISE_NOWARM: "1",
			TESTOISE_AGAIN: "1",
			TESTOISE_QUIET_TIMES: "2",
		});
	} else
		for (const j of unseen)
			rows.push({
				file: j.file,
				fullName: "the whole file",
				status: "failed",
				message: stoppedHere
					? "it " + over()
					: quiet
						? "it gave no sign of life for longer than its tests may take, twice"
						: "its copy ended before the file was done" +
							(died ? ": " + died : ""),
				...(stoppedHere || quiet ? { stopped: true } : {}),
			});
	if (plain) again += jobs.length;
	if (redo.length) {
		for (const j of redo) known[j.file] = when(j.file);
		keep(LIST, JSON.stringify({ bun, files: known }));
		await runPlain(redo, +process.env.TESTOISE_WORKERS! || 4);
	}
	// A trial whose tests ended otherwise: its results are not used.
	if (differ.length) await run(differ, false, {}, `-back${programs++}`);
};
// Files that change a built-in object cannot run in a compiled program. Which ones, the last run has found: until they are edited they
// run uncompiled at once, in a program of their own that has one of the places, beside the others.
if (
	existsSync(out + "/noload") &&
	readFileSync(out + "/noload", "utf8") === Bun.version
)
	env.TESTOISE_NOWARM = "1";
const LIST = out + "/plain.json",
	bun = Bun.version,
	when = (f: string) => statSync(f).mtimeMs;
const known: Record<string, number> = (() => {
	try {
		const l = JSON.parse(readFileSync(LIST, "utf8"));
		return l.bun === bun ? l.files : {};
	} catch {
		return {};
	}
})();
// Which others are faster uncompiled has been measured by earlier runs (core/engine.ts).
const choice = engines(out + "/engine.json"),
	key = (j: any) => `${projects[j.project].name} ${j.file}`;
const picked = !process.env.TESTOISE_REWIND
	? new Set<string>()
	: choice.pick(
			jobs
				.filter((j: any) => known[j.file] !== when(j.file))
				.map((j: any) => ({ key: key(j), path: j.file })),
		);
const apart = !process.env.TESTOISE_REWIND
		? []
		: jobs.filter(
				(j: any) => known[j.file] === when(j.file) || picked.has(key(j)),
			),
	others = jobs.filter((j: any) => !apart.includes(j));
// (Where they are more than one place's share, one place would be the slowest of the four: they run first, in all four.)
const node: [string, number, boolean][] = there.length
		? [[NODE_DONE, nodePlaces, false]]
		: [],
	left = PLACES - (there.length ? nodePlaces : 0),
	more = there.length
		? { TESTOISE_MORE_FILE: NODE_DONE, TESTOISE_MORE_W: String(PLACES) }
		: undefined;
if (
	apart.length &&
	others.length &&
	(apart.length * 3 > others.length || left < 2)
) {
	if (more) await runPlain(apart, Math.max(left, 1), more);
	else await run(apart, true);
	await run(others, false, { TESTOISE_PLACE_FREE: JSON.stringify(node) });
} else if (apart.length && others.length) {
	const PLACE_FREE = `${results}.free`,
		PLACE_WANT = `${results}.want`;
	rmSync(PLACE_FREE, { force: true });
	for (const f of [PLACE_WANT, PLACE_WANT + ".go"]) rmSync(f, { force: true });
	const MORE = `${results}.more`;
	rmSync(MORE, { force: true });
	// some places beside the compiled program; once that has ended, its places take up the files still waiting
	const wide = part(apart, left - 1);
	await Promise.all([
		runPlain(apart, wide, {
			TESTOISE_WANT_FILE: PLACE_WANT,
			TESTOISE_MORE_FILE: MORE,
			TESTOISE_MORE_W: String(left),
		}).then(() => writeFileSync(PLACE_FREE, "")),
		run(others, false, {
			TESTOISE_PLACE_FREE: JSON.stringify([...node, [PLACE_FREE, wide, true]]),
			TESTOISE_PLACE_WANT: PLACE_WANT,
		}).then(() => {
			writeFileSync(PLACE_WANT + ".go", "");
			writeFileSync(MORE, "");
		}),
	]);
} else if (apart.length) await runPlain(jobs, Math.max(left, 1), more);
else if (jobs.length)
	await run(jobs, false, { TESTOISE_PLACE_FREE: JSON.stringify(node) }); // (none: Vitest says so, finish.ts)
choice.save();
// Imports only a running test could name: noted for every later build. The first time, the program is built again (TESTOISE_BUILD: the
// command) and the files that asked for them run again.
if (extra.length) {
	const had = existsSync(out + "/extra.json")
		? JSON.parse(readFileSync(out + "/extra.json", "utf8"))
		: [];
	const all = [
			...new Map(
				[...had, ...extra].map((e: any) => [JSON.stringify(e), e]),
			).values(),
		],
		more = all.length > had.length;
	keep(out + "/extra.json", JSON.stringify(all));
	if (more && process.env.TESTOISE_BUILD) {
		if (!(await rebuild())) {
			console.log("RESULT the second build failed");
			await (globalThis as any).__theirs?.();
			process.exit(2);
		}
		// (For a report: the places in stacks are lines of the program that made them, so what failed runs again with the files that asked.)
		if (process.env.TT_REPORT)
			for (const r of rows)
				if (r.status === "failed" || r.status === "suite-error")
					asked.add(r.file);
		if (process.env.TT_REPORT) for (const e of errors) asked.add(e.file);
		const only = [...asked]
			.map((f) => "^" + f.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&") + "$")
			.join("|");
		await Bun.spawn(["bun", import.meta.path, out, results + ".again"], {
			env: {
				...process.env,
				TESTOISE_ONLY: only,
				TESTOISE_BUILD: "",
				TT_NEST: "1",
			},
			stdout: "ignore",
			stderr: "inherit",
		}).exited;
		rows = [
			...rows.filter((r) => !asked.has(r.file)),
			...readFileSync(results + ".again", "utf8")
				.trim()
				.split("\n")
				.map((l) => JSON.parse(l)),
		];
		errors = [
			...errors.filter((e) => !asked.has(e.file)),
			...JSON.parse(readFileSync(out + "/errors.json", "utf8")),
		];
		if (process.env.TT_REPORT)
			seenByFile = [
				...seenByFile.filter((s) => !asked.has(s.file)),
				...JSON.parse(readFileSync(results + ".again.seen.json", "utf8")),
			];
		if (!process.env.TT_REPORT || process.env.TT_DEBUG)
			console.log(
				`${extra.length} imports only a running test could name: built again with them, ${asked.size} files run again`,
			);
	} else if (!process.env.TT_REPORT || process.env.TT_DEBUG)
		console.log(
			`${extra.length} imports were not in the program${more ? ": collect and build again" : ""}`,
		);
}
// --node-too: the files that failed, run by Vitest under Node. The ones that pass there take that run's place.
let note = "";
if (onNode) {
	const passed = await beside!;
	// (one that went there at once and fails there too is run here after all, to be shown as it fails here)
	const back = there.filter((j: any) => !passed.some((p) => p.job === j));
	if (back.length) await run(back, false, {}, "-after-node");
	const broken = new Set(
		[
			...rows.filter(
				(r) => r.status === "failed" || r.status === "suite-error",
			),
			...errors,
		].map((r) => r.file),
	);
	const failed = [
		...new Map(
			jobs
				.filter((j: any) => broken.has(j.file))
				.map((j: any) => [
					`${j.project} ${j.file}`,
					{ project: j.project, file: j.file, weight: j.weight },
				]),
		).values(),
	];
	const rescued = await onNode.run(
		failed.filter(
			(j) =>
				!back.some((b: any) => b.file === j.file && b.project === j.project),
		),
		PLACES,
	);
	passed.push(...rescued);
	onNode.remember(
		passed.map((p) => p.job),
		[...back, ...failed.filter((j) => !rescued.some((p) => p.job === j))],
	);
	const is = (project: string, file: string) =>
		passed.some((p) => p.part.project === project && p.part.file === file);
	// (rows and errors name a file, not its project: they go once no project of the file still fails)
	const still = new Set(
			failed
				.filter((j) => !is(projects[j.project].name, j.file))
				.map((j) => j.file),
		),
		saved = new Set(passed.map((p) => p.job.file).filter((f) => !still.has(f)));
	rows = rows.filter((r) => !saved.has(r.file));
	errors = errors.filter((e) => !saved.has(e.file));
	seenByFile = [
		...seenByFile.filter((s) => !is(s.project, s.file)),
		...passed.map((p) => p.part),
	];
	jobs.push(...there);
	note = onNode.note(passed);
}
// A file the memory guard has stopped (core/guard.ts) is the project's own Vitest's: one that passes there is taken as it saw it. Without
// that (--no-fallback, --bail, or a run not started by cli.ts) it stays a failed file.
const stopped = new Set<string>(
	rows.filter((r) => r.stopped).map((r) => r.file),
);
if (
	stopped.size &&
	!onNode &&
	process.env.TT_AGAIN &&
	!process.env.TT_NEST &&
	!process.env.TT_NO_FALLBACK
) {
	const node = (await import("./node-too")).nodeToo(out!, projects);
	const passed = await node.run(
		jobs.filter((j: any) => stopped.has(j.file)),
		PLACES,
	);
	const saved = new Set(passed.map((p) => p.job.file));
	rows = rows.filter((r) => !saved.has(r.file));
	errors = errors.filter((e) => !saved.has(e.file));
	seenByFile = [
		...seenByFile.filter((s) => !saved.has(s.file)),
		...passed.map((p) => p.part),
	];
	const names = [...stopped].map((f) => f.slice(cwd.length + 1)).join(", ");
	note = `testoise: ${names} ${silent.size ? "gave no sign of life for longer than its tests may take" : over()}; your Vitest ran ${stopped.size > 1 ? "them" : "it"}: ${saved.size === stopped.size ? "passed" : "not passed"}`;
}
if (abandoned()) process.exit(1); // started by a launcher that was killed: the programs have ended, and nothing is written
writeFileSync(results!, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
keep(out + "/errors.json", JSON.stringify(errors, null, 1));
if (!process.env.TESTOISE_ONLY)
	keep(out + "/times.json", JSON.stringify(times));
const n: Record<string, number> = {};
for (const r of rows) n[r.status] = (n[r.status] ?? 0) + 1;
if (process.env.TT_REPORT) {
	if (process.env.TT_NEST) {
		writeFileSync(results + ".seen.json", JSON.stringify(seenByFile));
		process.exit(0);
	}
	await speaking;
	const { finish } = await import("./finish");
	process.exit(
		await finish({
			out,
			results: results!,
			rows,
			errors,
			seen: seenByFile,
			ran: jobs,
			projects,
			wall: performance.now() - t0,
			note,
		}),
	);
}
console.log(
	`RESULT ${JSON.stringify(n)} errors ${errors.length} wall ${((performance.now() - t0) / 1000).toFixed(2)} s rerun-uncompiled ${again} | files ${stats.files} copies ${stats.copies.size} instructions ${work[0].toFixed(1)} G ticks ${work[1].toFixed(1)} G test-cpu ${(stats.cpu / 1000).toFixed(1)} s page-faults ${stats.faults}`,
);
// As Vitest ends: a failed test, a file that could not load, or an error nobody caught is not a success.
process.exit(n.failed || n["suite-error"] || errors.length ? 1 : 0);
