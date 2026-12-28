// What a copy keeps for Vitest's own reporters, and the settings that are decided when the tests run (not when the program
// was built). Both come from cli.ts through the environment; a run without it (TT_REPORT, TT_FLAGS unset) does nothing here.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

export type Flags = {
	update?: string;
	ci: boolean;
	allowOnly?: boolean;
	pattern?: string;
	retry?: number;
	bail?: number;
};
// What the settings files say of the same things (build.ts, `made`).
type Made = {
	update?: unknown;
	allowOnly?: boolean;
	testNamePattern?: [string, string];
};
const flags: Flags | undefined = process.env.TT_FLAGS
	? JSON.parse(process.env.TT_FLAGS)
	: undefined;
export const keeping = !!process.env.TT_REPORT;

export const applyFlags = (config: any, made: Made) => {
	if (made.testNamePattern)
		config.testNamePattern = new RegExp(...made.testNamePattern);
	if (!flags) return;
	// (as Vitest decides it)
	const wanted = flags.update ?? made.update;
	config.snapshotOptions = {
		...config.snapshotOptions,
		updateSnapshot:
			wanted === "all" || wanted === "new" || wanted === "none"
				? wanted
				: wanted
					? "all"
					: flags.ci
						? "none"
						: "new",
	};
	config.allowOnly = flags.allowOnly ?? made.allowOnly ?? !flags.ci;
	if (flags.pattern !== undefined)
		config.testNamePattern = new RegExp(flags.pattern);
	if (flags.retry !== undefined) config.retry = flags.retry;
	if (flags.bail !== undefined) config.bail = flags.bail;
};

// --bail: the failures of every copy, one line each, in a file they share.
const failures = () => {
	try {
		return readFileSync(process.env.TT_REPORT + "/failed", "utf8").length;
	} catch {
		return 0;
	}
};
export const failed = (n: number) => {
	if (n) need();
	if (flags?.bail && n)
		appendFileSync(process.env.TT_REPORT + "/failed", "x".repeat(n));
};
// Said once by a copy, when something happens that Vitest itself will have to show: finish.ts starts loading it then.
let needed = false;
const need = () => {
	if (keeping && !needed) {
		needed = true;
		writeFileSync(process.env.TT_REPORT + "/need", "");
	}
};
export const bailed = () => !!flags?.bail && failures() >= flags.bail;

let logs: any[] = [],
	snapshots: any[] = [],
	unhandled: any[] = [];
// The calls of Vitest's runtime to its parent that a reporter hears of.
export const hears = keeping
	? {
			getCountOfFailedTests: failures,
			onUserConsoleLog: (log: any) => {
				need();
				logs.push(log);
			},
			snapshotSaved: (result: any) => {
				snapshots.push(result);
			},
			unhandled: (error: any, type: string) => {
				need();
				unhandled.push({
					...error,
					message: String(error?.message ?? error),
					stack: error?.stack,
					type,
				});
			},
		}
	: undefined;

// What printer.ts needs of a file: whether there is anything to show beyond its line, what that line counts, its slow tests.
export type Module = {
	name: string;
	symbol: string;
	ms?: number;
	tests: number;
	skipped: number;
	todo: number;
	slow: Slow[];
	sum: {
		passed: number;
		expected: number;
		skipped: number;
		todo: number;
		total: number;
		state?: string;
		mode: string;
	};
};
export type Slow = {
	under: { id: string; name: string; symbol: string; tests: number }[];
	name: string;
	ms: number;
	retried?: number;
	repeated?: number;
};
export type Sum = { bad: boolean; logs: boolean; modules: Module[] };

const symbol = (t: any) =>
	t.mode === "todo" || t.mode === "skip"
		? t.mode
		: !t.result
			? "pending"
			: t.result.state;
export const summarize = (
	file: any,
	threshold: number,
	out: { bad: boolean },
): Module => {
	const sum = {
		passed: 0,
		expected: 0,
		skipped: 0,
		todo: 0,
		total: 0,
		state: file.result?.state,
		mode: file.mode,
	};
	const slow: Slow[] = [];
	let skipped = 0,
		todo = 0;
	const look = (t: any) => {
		if (
			t.result?.state === "fail" ||
			t.annotations?.length ||
			t.artifacts?.length
		)
			out.bad = true;
	};
	const walk = (tasks: any[], under: Slow["under"]) => {
		let tests = 0;
		for (const t of tasks) {
			look(t);
			if (t.type === "suite") {
				const here = { id: t.id, name: t.name, symbol: symbol(t), tests: 0 };
				tests += here.tests = walk(t.tasks, [...under, here]);
				continue;
			}
			tests++;
			sum.total++;
			// (the file's line counts by the state a test ended in, the summary by its mode: as Vitest's reporters do)
			if (
				!["pass", "fail", "run", "queued"].includes(t.result?.state ?? t.mode)
			) {
				if (t.mode === "todo") todo++;
				else skipped++;
			}
			if (t.result?.state === "pass") {
				if (t.fails) sum.expected++;
				else sum.passed++;
			}
			if (t.mode === "skip") sum.skipped++;
			if (t.mode === "todo") sum.todo++;
			if ((t.result?.duration ?? 0) > threshold)
				slow.push({
					under,
					name: t.name,
					ms: t.result.duration,
					retried: t.result.retryCount,
					repeated: t.result.repeatCount,
				});
		}
		return tests;
	};
	look(file);
	const tests = walk(file.tasks, []);
	return {
		name: file.name,
		symbol: symbol(file),
		ms: file.result?.duration,
		tests,
		skipped,
		todo,
		slow,
		sum,
	};
};

/** The parent's own run before the copies: what it said is nobody's. */
export const drop = () => {
	logs = [];
	snapshots = [];
	unhandled = [];
	return undefined;
};
// The whole of what a file's run left goes into a file of its own, which only report.mjs reads; the launcher gets the summary.
// A file's tasks without the ways back up (`file`, `suite`, `context`), as JSON can hold them: report.mjs puts them back. They
// are cut off in place, the tasks being done with: a JSON replacer, called for every key, cost ten times as much.
// A test also goes without what report.mjs can make again (its full names, its empty lists): half of what is written.
const EMPTY = ["annotations", "artifacts", "benchmarks", "tags"] as const;
const cut = (task: any) => {
	task.file = task.suite = task.context = undefined;
	if (task.type !== "test") return void task.tasks?.forEach(cut);
	task.fullName = task.fullTestName = undefined;
	for (const list of EMPTY)
		if (task[list]?.length === 0) task[list] = undefined;
};
const big = (_: string, value: unknown) =>
	typeof value === "bigint" ? `${value}n` : value;
const json = (value: unknown) => {
	try {
		return JSON.stringify(value);
	} catch {
		return JSON.stringify(value, big);
	}
};
// (Named by what ran, not counted: a copy whose memory is put back would count from the start again.)
/** Keeps what these files left. The tasks are of no use to anyone here afterwards. */
export const take = (files: any[], threshold = 300, key = "") => {
	if (!keeping) return undefined;
	const found = {
		bad:
			unhandled.length > 0 ||
			snapshots.some(
				(s) =>
					s.added || s.updated || s.unmatched || s.unchecked || s.fileDeleted,
			),
	};
	const sum: Sum = {
		bad: false,
		logs: logs.length > 0,
		modules: files.map((f) => summarize(f, threshold, found)),
	};
	sum.bad = found.bad;
	const at = `${process.env.TESTOISE_FORK}/seen-${Bun.hash(key).toString(36)}.json`;
	files.forEach(cut);
	writeFileSync(at, json({ files, logs, snapshots, unhandled }));
	logs = [];
	snapshots = [];
	unhandled = [];
	return { at, sum };
};
