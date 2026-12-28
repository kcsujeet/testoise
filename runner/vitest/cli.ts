// `vitest run` on our runner: cli.ts [run] [filters] [flags], from the project's folder. A flag it does not know stops the
// run; what the runner does not do (coverage, watch, browser mode) is handed to the project's own Vitest, with one line.

import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { takeAlong } from "../core/called-off"; // first: the programs started from here are told who started them

const argv = process.argv.slice(2),
	here = import.meta.dir,
	home = resolve(here, "..");
takeAlong();
delete process.env.TESTOISE_ONLY; // the runner's own, for its second run (run-fork.ts)
const stop = (why: string): never => {
	console.error(`testoise: ${why}`);
	process.exit(1);
};
const vitestBin = () => {
	const pkg = createRequire(process.cwd() + "/x.js").resolve(
		"vitest/package.json",
	);
	return join(dirname(pkg), "vitest.mjs");
};
const theirs = async (why?: string): Promise<never> => {
	if (why)
		console.error(`testoise: ${why}: running with the project's own Vitest`);
	const given = argv.filter(
		(a) => !/^--(node-?too|no-?fallback)(=|$)/i.test(a),
	); // (flags of ours, which Vitest would refuse)
	const command =
		["run", "watch", "related", "bench", "list"].includes(given[0]!) ||
		given.includes("--watch") ||
		given.includes("-w")
			? given
			: ["run", ...given];
	process.exit(
		await Bun.spawn(["node", vitestBin(), ...command], {
			stdio: ["inherit", "inherit", "inherit"],
		}).exited,
	);
};

type Cli = {
	filters: string[];
	config?: string;
	root?: string;
	reporters?: string[];
	outputFile?: any;
	silent?: any;
	passWithNoTests?: boolean;
	project?: string[];
	shard?: string;
	changed?: boolean | string;
	related?: string[];
	dir?: string;
	exclude?: string[];
	update?: boolean;
	filtered?: unknown;
	unshared?: boolean;
};
let nodeToo = false;
const cli: Cli = { filters: [] };
const run: {
	pattern?: string;
	bail?: number;
	retry?: number;
	workers?: number;
	update?: "all" | "new" | "none";
	allowOnly?: boolean;
} = {};
const camel = (s: string) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const args = [...argv];
if (args[0] === "run") args.shift();
else if (
	args[0] === "watch" ||
	args[0] === "dev" ||
	args[0] === "bench" ||
	args[0] === "list" ||
	args[0] === "typecheck"
)
	await theirs(`there is no "${args[0]}" here`);
// Switched off on the command line: the settings file's own choice is not asked (collect.mjs).
const off = { TESTOISE_NO_TYPECHECK: false, TESTOISE_NO_COVERAGE: false };
const related = args[0] === "related" ? (args.shift(), true) : false;
for (let i = 0; i < args.length; i++) {
	const a = args[i]!;
	if (!a.startsWith("-") || a === "-") {
		cli.filters.push(a);
		continue;
	}
	const eq = a.indexOf("="),
		flag = camel(a.slice(0, eq < 0 ? undefined : eq).replace(/^--?/, "")),
		given = eq < 0 ? undefined : a.slice(eq + 1);
	const value = () => given ?? args[++i] ?? stop(`${a} needs a value`);
	const number = () => {
		const n = Number(value());
		if (!Number.isInteger(n) || n < 0) stop(`${a} needs a whole number`);
		return n;
	};
	const on = () => given !== "false";
	switch (flag) {
		case "run":
			break;
		case "nodeToo":
			nodeToo = on();
			break;
		// (a file the memory guard has stopped is then a failed file, not the project's Vitest's)
		case "noFallback":
			process.env.TT_NO_FALLBACK = "1";
			break;
		case "isolate":
		case "noIsolate":
			cli.unshared = flag === "isolate" ? !on() : on();
			break;
		case "watch":
		case "w":
			if (on()) await theirs("there is no watch mode here");
			break;
		case "coverage":
		case "coverage.enabled":
			if (on()) await theirs("there is no coverage here");
			off.TESTOISE_NO_COVERAGE = true;
			break;
		case "typecheck":
		case "typecheck.enabled":
			if (on()) await theirs(`--${flag} is not done here`);
			off.TESTOISE_NO_TYPECHECK = true;
			break;
		case "ui":
		case "browser":
		case "browser.enabled":
		case "inspect":
		case "inspectBrk":
		case "standalone":
		case "mergeReports":
			if (on()) await theirs(`--${flag} is not done here`);
			break;
		case "t":
		case "testNamePattern":
			run.pattern = value();
			break;
		case "u":
		case "update": {
			const v =
				given ??
				(/^(all|new|none)$/.test(args[i + 1] ?? "") ? args[++i]! : "all");
			run.update =
				v === "false" ? undefined : v === "new" || v === "none" ? v : "all";
			break;
		}
		case "c":
		case "config":
			cli.config = resolve(value());
			break;
		case "r":
		case "root":
			cli.root = resolve(value());
			break;
		case "dir":
			cli.dir = value();
			break;
		case "exclude":
			(cli.exclude ??= []).push(value());
			break;
		case "project":
			(cli.project ??= []).push(value());
			break;
		case "shard":
			cli.shard = value();
			break;
		case "changed":
			cli.changed = given ?? true;
			break;
		case "bail":
			run.bail = number();
			break;
		case "retry":
			run.retry = number();
			break;
		case "maxWorkers":
			run.workers = number();
			break;
		case "fileParallelism":
			if (!on()) run.workers = 1;
			break;
		case "noFileParallelism":
			run.workers = 1;
			break;
		case "passWithNoTests":
			cli.passWithNoTests = on();
			break;
		case "allowOnly":
			run.allowOnly = on();
			break;
		case "silent":
			cli.silent = given === "passed-only" ? given : on();
			break;
		case "reporter":
		case "reporters":
			(cli.reporters ??= []).push(value());
			break;
		case "outputFile":
			cli.outputFile = value();
			break;
		case "color":
		case "noColor":
			process.env[flag === "color" && on() ? "FORCE_COLOR" : "NO_COLOR"] = "1";
			break;
		default:
			if (flag.startsWith("outputFile."))
				(cli.outputFile ??= {})[flag.slice(11)] = value();
			else if (flag.startsWith("coverage.") || flag.startsWith("browser."))
				await theirs(`--${flag} is not done here`);
			else await theirs(`the flag ${a} is not done here`);
	}
}
if (run.update === "all") cli.update = true;
if (related) {
	cli.related = cli.filters.map((f) => resolve(f));
	cli.filters = [];
}

// A program of its own for another settings file, and for a choice of projects: the others are then not read at all.
const unasked = Object.entries(off)
	.filter(([, is]) => is)
	.map(([name]) => name);
// A node_modules that is a link (a second checkout sharing the first one's) holds each project's program under its own name:
// one program would run the other checkout's tests.
const place = cli.root ?? process.cwd();
const linked = (() => {
	try {
		return (
			realpathSync(join(place, "node_modules")) !==
			join(realpathSync(place), "node_modules")
		);
	} catch {
		return false;
	}
})();
const own = [
	cli.config,
	cli.project,
	...unasked,
	...(linked && !process.env.TT_CACHE ? [realpathSync(place)] : []),
];
const which = own.some(Boolean)
	? `for-${Bun.hash(JSON.stringify(own)).toString(36)}`
	: ".";
const out = resolve(
	process.env.TT_CACHE ??
		join(cli.root ?? process.cwd(), "node_modules/.cache/testoise"),
	which,
);
const work = out + "/run";
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const env: Record<string, string> = {
	...(process.env as Record<string, string>),
	TESTOISE_BUILD_DIR: out,
	TT_STRICT: "1",
};
for (const name of unasked) env[name] = "1";
if (cli.config) env.TESTOISE_CONFIG = cli.config;
if (cli.root) env.TESTOISE_ROOT = cli.root;
env.TESTOISE_REWIND =
	process.env.TESTOISE_REWIND ??
	`${home}/core/rewind.${process.platform === "linux" ? "so" : "dylib"}`;
env.BUN_JSC_forceRAMSize ??= "500000000";
// A function left out of a stack by a tail call is often the test itself. (Compiled code ignores this; a file run uncompiled does not.)
env.BUN_JSC_useTailCalls ??= "0";
// How the program is built, when there is none or it is older than what it was made of. Why it could not be is left in `why`.
const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
writeFileSync(
	out + "/make.sh",
	`#!/bin/bash
cd ${q(process.cwd())}
# (a launcher that was killed asks for nothing any more: no further step is begun; core/called-off.ts)
wanted() { [ -z "$TESTOISE_CALLER" ] || kill -0 $TESTOISE_CALLER 2>/dev/null; }
rm -f ${q(work + "/why")} ${q(out + "/files.json")} # until the build is whole, there is none
node ${q(here + "/collect.mjs")} ${q(out)} ${(cli.project ?? []).map(q).join(" ")} > ${q(out + "/collect.log")} 2>&1 || { grep -m1 '^NOT YET' ${q(out + "/collect.log")} > ${q(work + "/why")} || echo "the project could not be read (see ${out}/collect.log)" > ${q(work + "/why")}; exit 1; }
grep '^NOTE\\|^NOT ' ${q(out + "/collect.log")} >&2 || true
wanted || exit 1
bash ${q(here + "/build.sh")} > ${q(out + "/build.log")} 2>&1 || { echo "it could not be compiled ($(grep -m1 '^error' ${q(out + "/build.log")} || tail -1 ${q(out + "/build.log")}); see ${out}/build.log)" > ${q(work + "/why")}; exit 1; }
`,
);
chmodSync(out + "/make.sh", 0o755);

// (build.sh finds the testoise folder beside itself; the program is made, when it has to be, by the launcher.)
// (--project alone needs no picking: the program is made of those projects only)
const selecting =
	cli.filters.length ||
	cli.shard ||
	cli.changed !== undefined ||
	cli.related ||
	cli.dir ||
	cli.exclude;
if (selecting) {
	writeFileSync(work + "/cli.json", JSON.stringify(cli));
	const code = await Bun.spawn(
		["node", here + "/select.mjs", work + "/cli.json", work + "/picked.json"],
		{ env, stdio: ["inherit", "pipe", "inherit"] },
	).exited;
	if (code !== 0) await theirs("the files could not be picked");
	// Nothing to run: Vitest says it in its own words, and with its own exit code.
	if (readFileSync(work + "/picked.json", "utf8") === "[]") await theirs();
	env.TT_PICK = work + "/picked.json";
	if (existsSync(env.TT_PICK + ".filtered"))
		cli.filtered = JSON.parse(readFileSync(env.TT_PICK + ".filtered", "utf8"));
}
// What is decided now, not when the program was built; what the settings file itself says is in the program (results.ts).
const flags = {
	update: run.update ?? process.env.UPDATE_SNAPSHOT,
	ci:
		!!(process.env.CI && process.env.CI !== "false") ||
		!!(
			process.env.CONTINUOUS_INTEGRATION ||
			process.env.BUILD_NUMBER ||
			process.env.GITHUB_ACTIONS
		),
	allowOnly: run.allowOnly,
	pattern: run.pattern,
	retry: run.retry,
	bail: run.bail,
};
// What the second run under Node is given (--node-too, node-too.ts): the choices that decide how a test ends.
const second = !run.bail
	? [
			"run",
			...(cli.config ? ["--config", cli.config] : []),
			...(cli.root ? ["--root", cli.root] : []),
			...(run.pattern !== undefined ? ["-t", run.pattern] : []),
			...(run.retry !== undefined ? [`--retry=${run.retry}`] : []),
			...(run.update ? [`--update=${run.update}`] : []),
			...(run.allowOnly !== undefined ? [`--allowOnly=${run.allowOnly}`] : []),
			"--typecheck.enabled=false",
			"--coverage.enabled=false",
			"--passWithNoTests",
		]
	: undefined;
(globalThis as any).__given = { ...process.env };
// The launcher, in this process (starting another is 15 ms): it ends the run itself, and hands over through `__theirs` when
// the program could not be made.
Object.assign(process.env, env, {
	TESTOISE_BUILD: out + "/make.sh",
	TESTOISE_PER: "1",
	TT_W: String(run.workers ?? ""),
	TT_REPORT: work,
	TT_FLAGS: JSON.stringify(flags),
	TT_CLI: JSON.stringify(cli),
	TT_CWD: process.cwd(),
	...(second
		? { TT_AGAIN: JSON.stringify(second), TT_NODE_TOO: nodeToo ? "1" : "" }
		: {}),
});
(globalThis as any).__theirs = () =>
	theirs(
		existsSync(work + "/why")
			? readFileSync(work + "/why", "utf8").trim()
			: "the program could not be made",
	);
process.argv.splice(
	1,
	Infinity,
	here + "/run-fork.ts",
	out,
	work + "/results.jsonl",
);
await import("./run-fork");
