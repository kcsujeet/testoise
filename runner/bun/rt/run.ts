// One test file: load it (which declares its tests), then run them. The parent loads the preloads; each copy takes files.

import { dlopen } from "bun:ffi";
import {
	closeSync,
	openSync,
	readFileSync,
	writeFileSync,
	writeSync,
} from "node:fs";
import { serve } from "../../core/formats.ts";
import {
	type Block,
	type Case,
	collect,
	counted,
	type Fn,
	type Hook,
	real,
	state,
	turnAlways,
	turnOnly,
	vitestMatchers,
} from "./bun-test";
import { errorText, ms } from "./print";
import { snapshots } from "./snapshot";

const zygote = require("../../core/zygote.cjs");
const realSet = real.setTimeout,
	realClear = real.clearTimeout,
	nano = Bun.nanoseconds,
	now = () => nano() / 1e6;

let loose: ((e: any) => void) | null = null;
const strays: any[] = [];
const stray = (e: any) => (loose ? loose(e) : strays.push(e));
let between: (e: any) => void = () => {};

class TimedOut {
	constructor(public ms: number) {}
}
// Errors nobody caught: all of one turn are the running test's, which fails once with them all.
class Thrown {
	constructor(public all: any[]) {}
}
// (As `bun test` does: what a test that returns at once left unhandled is still its own. An async one has waited
// already.) The turn of the loop that tells it comes after the hooks: a page's timers that are due run in it, and
// `bun test` has cleaned up before any of them.
let owed = false,
	// (What tells the launcher that this copy is at work: core/beat.cjs.)
	beat: { step(ms: number): void } | undefined;
const turnOwed = () =>
	new Promise<Thrown | undefined>((ok) => {
		let late: Thrown | undefined;
		owed = false;
		loose = (e: any) =>
			late ? void late.all.push(e) : void (late = new Thrown([e]));
		turnOnly(() => {
			loose = null;
			ok(late);
		});
	});
// What the turn found, with what the test had failed of already.
const withLate = (failed: any, late: Thrown) => {
	if (failed === undefined) return late;
	if (failed instanceof Thrown) failed.all.push(...late.all);
	else late.all.unshift(failed);
	return failed instanceof Thrown ? failed : late;
};
const realImmediate = real.setImmediate;
const call = (fn: Fn, ms: number, turn = false) =>
	new Promise<void>((ok, no) => {
		let settled = false,
			thrown: Thrown | null = null;
		beat?.step(ms || Infinity);
		const timer =
			ms && ms !== Infinity ? realSet(() => end(new TimedOut(ms)), ms) : 0;
		// (What the test itself throws after an error nobody caught has failed it is one more such error.)
		const end = (e?: any) => {
			if (settled) {
				if (
					thrown &&
					e !== undefined &&
					e !== thrown &&
					!(e instanceof TimedOut)
				)
					between(e);
				return;
			}
			settled = true;
			loose = null;
			if (timer) realClear(timer as any);
			e ??= thrown ?? undefined;
			e === undefined ? ok() : no(e);
		};
		loose = (e: any) => {
			if (thrown) return void thrown.all.push(e);
			thrown = new Thrown([e]);
			realImmediate(() => end(thrown));
		};
		try {
			if (fn.length >= 1 && !state.vitest) {
				const r = fn((e?: any) => end(e ? e : undefined));
				if (r?.then) r.then(undefined, end);
			} else {
				// (A test that is over before the loop has turned once is as one that returns at once.)
				const own = turn && !state.vitest;
				let waited = false;
				if (own)
					realImmediate(() => {
						waited = true;
					});
				const r = state.vitest ? fn(context()) : fn();
				// (As `bun test` does, the microtasks and ticks queued by the call run before the test can be over: what one of
				// them throws is its own.)
				let early = own,
					held: (() => void) | null = null;
				const over = () => {
					if (early) return void (held = over);
					if (own) owed = turnAlways || !waited;
					end();
				};
				if (r?.then) r.then(over, (e: any) => end(e ?? new Error("rejected")));
				else over();
				if (own)
					queueMicrotask(() =>
						process.nextTick(() => {
							early = false;
							held?.();
						}),
					);
			}
		} catch (e: any) {
			e ??= new Error("thrown");
			// (A test that throws at once is owed its turn too.)
			if (turn && !state.vitest) owed = true;
			if (!thrown) return end(e);
			thrown.all.unshift(e);
			end(thrown);
		}
	});

export type Flags = {
	only?: boolean;
	todo?: boolean;
	pattern?: string;
	timeout?: number;
	retry?: number;
	agent?: boolean;
	bail?: number;
};
const context = () => ({
	task: state.task,
	expect: (globalThis as any).expect,
	onTestFinished: (f: Fn) => {
		state.finished.push({ fn: f });
	},
	skip: () => {
		throw new Skipped();
	},
});
class Skipped {}

const say = (s: string) => writeSync(2, s);

// Clean-ups between tests, not in the middle of one: what a test has made is garbage by then, so there is little to keep.
// Young ones are cheap and keep a file from growing the heap until the engine starts a whole one late, and in a copy a
// whole one writes to every page shared with the parent. One of those is ours only once a file's heap has grown.
const engine = import.meta.require(["bun", "jsc"].join(":"));
const APART = 40, // ms between two
	FIRST = 100, // none in a file's first: a short file never pays one
	GROWN = 48e6; // bytes more in use than after the last whole one
let due = 0,
	young = 0,
	held = 0;
const tidy = () => {
	const t = now();
	due ||= t + FIRST;
	if (t < due) return;
	// What the page looked up in the last test's tree would hold all of it.
	(globalThis as any).__forget?.();
	engine.edenGC();
	// (Asking for the size walks the heap: at every third.)
	if (young++ % 3 === 0) {
		const size = engine.heapSize();
		held ||= size;
		if (size > held + GROWN) {
			engine.fullGC();
			held = engine.heapSize();
		}
	}
	due = now() + APART;
};

const runFile = async (rootBlock: Block, out: any, flags: Flags) => {
	const pattern =
		flags.pattern === undefined ? null : new RegExp(flags.pattern);
	const up = (c: any, k: "skip" | "todo" | "only") => {
		for (let b = c; b; b = b.parent) if (b[k]) return true;
		return false;
	};
	const any_ = (b: Block): boolean =>
		b.kids.some((k) => k.only || ("kids" in k && any_(k)));
	const hasOnly = !!flags.only || any_(rootBlock);
	const fullName = (path: string[], name: string) => [...path, name].join(" ");
	const chosen = (c: Case) => !hasOnly || up(c, "only");
	const matches = (c: Case, path: string[]) =>
		!pattern || pattern.test(fullName(path, c.name));
	const runs = (c: Case) =>
		chosen(c) && !up(c, "skip") && (!up(c, "todo") || !!flags.todo) && !!c.fn;
	const live = (b: Block, path: string[]): boolean =>
		b.kids.some((k) =>
			"kids" in k ? live(k, [...path, k.name]) : matches(k, path) && runs(k),
		);
	const timeout = flags.timeout ?? state.timeout;
	const hooks = async (list: Hook[]) => {
		for (const h of list) await call(h.fn, h.timeout ?? timeout);
	};
	const line = (status: string, name: string, t?: number) => {
		out[status]++;
		if (flags.agent && status !== "fail") return;
		say(`(${status}) ${name}${t === undefined ? "" : ms(t)}\n`);
	};
	const failure = (e: any) => {
		if (e instanceof Thrown) e.all.forEach(failure);
		else if (!(e instanceof TimedOut)) say(errorText(e));
	};
	const one = async (c: Case, path: string[], chain: Block[]) => {
		const name = [...path, c.name].join(" > ");
		if (!matches(c, path)) return void out.filtered++;
		if (!chosen(c)) return;
		if (up(c, "skip")) return line("skip", name);
		const todo = up(c, "todo");
		if (!c.fn || (todo && !flags.todo)) return line("todo", name);
		tidy();
		let tries = 0;
		const t0 = now(),
			retry = c.retry || flags.retry || 0;
		let failed: any;
		for (let attempt = 0; attempt <= retry; attempt++) {
			failed = undefined;
			tries = attempt + 1;
			state.current = { name: fullName(path, c.name), counts: new Map() };
			state.finished = [];
			state.task = {
				name: c.name,
				fullName: fullName(path, c.name),
				meta: {},
				context: {},
			};
			counted.wants = null;
			counted.has = false;
			const before = counted.calls;
			try {
				for (const b of chain) await hooks(b.be);
				await call(c.fn, c.timeout ?? timeout, true);
			} catch (e) {
				failed = e;
			}
			const skipped = failed instanceof Skipped;
			if (skipped) failed = undefined;
			for (let i = chain.length - 1; i >= 0; i--)
				for (const h of chain[i]!.ae)
					try {
						await call(h.fn, h.timeout ?? timeout);
					} catch (e) {
						failed ??= e;
					}
			for (const h of state.finished)
				try {
					await call(h.fn, h.timeout ?? timeout);
				} catch (e) {
					failed ??= e;
				}
			if (owed) {
				const late = await turnOwed();
				if (late) failed = withLate(failed, late);
			}
			if (skipped) {
				line("skip", name);
				return;
			}
			if (failed === undefined) {
				const got = counted.calls - before;
				if (counted.wants !== null && got !== counted.wants)
					failed = {
						assertion: `expected ${counted.wants} assertions, but test ended with ${got} assertion${got === 1 ? "" : "s"}`,
					};
				else if (counted.has && !got)
					failed = {
						assertion:
							"received 0 assertions, but expected at least one assertion to be called",
					};
			}
			if (failed === undefined || c.failing) break;
			if (attempt < retry) {
				failure(failed);
				counted.calls = before;
			}
		}
		const took = Math.max(0, now() - t0);
		const shown = tries > 1 ? `${name} (attempt ${tries})` : name;
		if (c.failing) {
			if (failed === undefined) {
				line("fail", shown, took);
				say(
					"  ^ this test is marked as failing but it passed. Remove `.failing` if tested behavior now works\n",
				);
			} else line("pass", shown, took);
		} else if (todo) {
			if (failed === undefined) {
				line("fail", shown, took);
				say(
					"  ^ this test is marked as todo but passes. Remove `.todo` if tested behavior now works\n",
				);
			} else {
				failure(failed);
				line("todo", shown, took);
			}
		} else if (failed === undefined) line("pass", shown, took);
		else {
			if (failed.assertion) say(`AssertionError: ${failed.assertion}\n`);
			else failure(failed);
			line("fail", shown, took);
			if (failed instanceof TimedOut)
				say(`  ^ this test timed out after ${failed.ms}ms.\n`);
		}
		if (flags.bail && out.fail >= flags.bail) out.bail = true;
	};
	const unnamed = (path: string[], e: any) => {
		failure(e);
		line("fail", [...path, "(unnamed)"].join(" > "));
	};
	const walk = async (b: Block, path: string[], chain: Block[]) => {
		const alive = live(b, path),
			inner = [...chain, b];
		let broken = false;
		if (alive)
			try {
				await hooks(b.ba);
			} catch (e) {
				broken = true;
				unnamed(path, e);
			}
		for (const k of b.kids) {
			if (broken || out.bail) break;
			if ("kids" in k) await walk(k, [...path, k.name], inner);
			else await one(k, path, inner);
		}
		if (alive)
			for (const h of b.aa)
				try {
					await call(h.fn, h.timeout ?? timeout);
				} catch (e) {
					unnamed(path, e);
				}
	};
	await walk(rootBlock, [], []);
};

export const run = async (
	files: Record<string, () => Promise<unknown>>,
	vitest: string[] = [],
	setups: (() => Promise<void>)[] = [],
) => {
	const likeVitest = new Set(vitest);
	const all = Object.keys(files),
		listed = process.env.TESTOISE_FILES,
		paths = listed
			? readFileSync(listed, "utf8")
					.split("\n")
					.filter((f) => f.split("\t")[0]! in files)
			: all;
	// Which set-up a run is of: its name says (cli.ts).
	const setupOf = (run: string) => Number(run.match(/\t@(\d+)/)?.[1] ?? 0);
	let ready: Promise<void> | null = null;
	const flags: Flags & { globals?: string; retries?: number[] } = JSON.parse(
			process.env.TESTOISE_FLAGS ?? "{}",
		),
		dir = process.env.TESTOISE_RUN_DIR!;
	const R: any = {
		envs: {},
		conds: {},
		docs: {},
		environment: "node",
		now,
		pid: (p: number) => {
			process.pid = p;
		},
		once: process.env.TESTOISE_PER === "1",
		go: null,
		hold: null,
		used: () => [],
		warm: async () => true,
	};
	state.vitest = flags.globals === "vitest";
	if (likeVitest.size) vitestMatchers();
	process.on("uncaughtException", stray);
	process.on("unhandledRejection", stray);
	const libc = dlopen(
		process.platform === "darwin" ? "libSystem.B.dylib" : "libc.so.6",
		{ dup2: { args: ["i32", "i32"], returns: "i32" } },
	);
	// (Before the copies are made: they share the table's memory.)
	const formats = process.env.TESTOISE_FORMATS_FILE,
		keep =
			formats && (globalThis as any).__minidom ? serve(formats, dir) : () => {};
	const one = async (path: string): Promise<any> => {
		beat = R.beat;
		// (One process, one set-up: the files a process takes are all of the set-up it was made for.)
		if (setups.length) await (ready ??= setups[setupOf(path)]!());
		if (R.hold) {
			const hold = R.hold;
			R.hold = null;
			path = await hold(new Set());
		}
		const [file = path] = path.split("\t");
		// (--bail: what the files before this one failed is kept on disk, which no putting back of memory undoes.)
		let before_ = 0;
		if (flags.bail)
			try {
				before_ = Number(readFileSync(dir + "/failed", "utf8"));
			} catch {}
		const t0 = now(),
			out: any = {
				name: path,
				pass: 0,
				fail: 0,
				skip: 0,
				todo: 0,
				filtered: 0,
				errors: 0,
				calls: 0,
				snapshots: { added: 0, passed: 0, failed: 0 },
			};
		// The file's own output, to be shown under its name.
		const i = paths.indexOf(path);
		for (const fd of [1, 2]) {
			const f = openSync(`${dir}/f${i}.${fd}`, "w");
			libc.symbols.dup2(f, fd);
			closeSync(f);
		}
		state.at = state.root;
		state.path = file;
		state.likeVitest = likeVitest.has(file);
		strays.length = 0;
		snapshots.open(file, out.snapshots);
		// (A file that does not load is a failed test too; an error that comes between two tests is only an error.)
		// (Where a file fails to load, `bun test` names no function.)
		const unhandled = (
			e: any,
			fails = 0,
			text = errorText(e).replace(/at <anonymous> \(([^()\n]*)\)\n$/, "at $1\n"),
		) => {
			out.errors++;
			out.fail += fails;
			say(
				`\n# Unhandled error between tests\n-------------------------------\n${text}-------------------------------\n\n`,
			);
		};
		between = unhandled;
		if (flags.bail && before_ >= flags.bail) return { ...out, unrun: true };
		try {
			const before = counted.calls;
			await files[file]!();
			await collect(state.root, (e) => unhandled(e, 0, errorText(e)));
			// (How many tests the file has declared: what is reported has to come to that, or cli.ts says so.)
			const declared = (b: Block): [number, boolean] =>
				b.kids.reduce<[number, boolean]>(
					([n, only], k) => {
						if (!("kids" in k)) return [n + 1, only || !!k.only];
						const [m, o] = declared(k);
						return [n + m, only || o || !!k.only];
					},
					[0, false],
				);
			const [tests, only] = declared(state.root);
			out.declared = only || flags.only || flags.pattern ? 0 : tests;
			await runFile(state.root, out, {
				...flags,
				retry: flags.retries![setupOf(path)],
				bail: flags.bail && flags.bail - before_,
			});
			// (A rejection nobody caught is told once the loop has turned: without this one left by the last test, an `afterAll`
			// or the file itself was lost, and the run ended with 0.)
			await new Promise((ok) => realImmediate(ok));
			for (const e of strays.splice(0)) unhandled(e);
			snapshots.save();
			out.calls = counted.calls - before;
		} catch (e) {
			out.unloaded = true;
			unhandled(e, 1);
		}
		if (flags.bail) writeFileSync(dir + "/failed", String(before_ + out.fail));
		keep();
		out.all = now() - t0;
		return out;
	};
	// (Files of one set-up share a process that has loaded it.)
	if (setups.length) for (const p of paths) R.envs[p] = `node ${setupOf(p)}`;
	await zygote(R, paths, one);
};
