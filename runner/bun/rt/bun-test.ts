import { restoreSpies } from "./mocks";

// What `bun:test` is inside the program: the scheduler's test, describe and hooks; expect, mock and spyOn are Bun's own.
const B = import.meta.require(["bun", "test"].join(":"));
(globalThis as any).__testoiseRequire = import.meta.require;
// Jest's `.resolves` and `.rejects` answer with what `then` returns. React's `act` returns nothing from it, so under Jest
// such an assertion is not waited for and the test goes on while the call is still under way. Bun waits, and a test
// written in Jest then ends differently. In a project from Jest a thenable that is no promise is asked as Jest asks it.
const asJest = (expectation: any, actual: PromiseLike<unknown>) => {
	for (const kind of ["resolves", "rejects"]) {
		const matchers = (not: boolean): any =>
			new Proxy(
				{},
				{
					get: (_, name: string) =>
						name === "not"
							? matchers(!not)
							: (...args: unknown[]) => {
									const check = (rejected: boolean, value: unknown) => {
										if (rejected !== (kind === "rejects"))
											throw new Error(
												`Expected a promise that ${kind}, but it ${rejected ? "rejected" : "resolved"}: ${Bun.inspect(value)}`,
											);
										const e = B.expect(
											rejected && name.startsWith("toThrow")
												? () => {
														throw value;
													}
												: value,
										);
										(not ? e.not : e)[name](...args);
									};
									return actual.then(
										(v) => check(false, v),
										(e) => check(true, e),
									);
								},
				},
			);
		Object.defineProperty(expectation, kind, { get: () => matchers(false) });
	}
};
const jestExpect = () =>
	new Proxy(B.expect, {
		apply: (target, self, args) => {
			const expectation = Reflect.apply(target, self, args),
				actual = args[0];
			if (actual && typeof actual.then === "function" && !(actual instanceof Promise))
				asJest(expectation, actual);
			return expectation;
		},
	});
// `bun test` runs in UTC unless TZ says otherwise, without setting the variable.
if (!process.env.TZ)
	import.meta.require(["bun", "jsc"].join(":")).setTimeZone("Etc/UTC");
// Jest's `restoreAllMocks` puts back what was spied on and leaves the mock functions as they are: a test (or a mock's
// factory) that still holds one goes on calling it. Bun's empties them too.
const jestSpies = (apis: any[]) => {
	const putBack: (() => void)[] = [];
	for (const api of apis) {
		const spy = api.spyOn;
		api.spyOn = (object: any, key: PropertyKey, ...access: unknown[]) => {
			const own = Object.getOwnPropertyDescriptor(object, key),
				was = access.length ? undefined : object[key],
				made = spy.call(api, object, key, ...access);
			if (made !== was)
				putBack.push(() => {
					if (own) Object.defineProperty(object, key, own);
					else delete object[key];
				});
			return made;
		};
	}
	return () => {
		for (const back of putBack.splice(0).reverse()) back();
	};
};
// Jest's faked timers bring a `Date` of their own, which starts where the one in place stands; a library that had put
// another `Date` there (MockDate) is back once the timers are real.
const jestDate = (api: any) => {
	const Own = Date,
		{ useFakeTimers, useRealTimers } = api;
	let covered: DateConstructor | null = null;
	api.useFakeTimers = (options?: any) => {
		const at = options?.now ?? Date.now();
		if (globalThis.Date !== Own) {
			covered = Date;
			globalThis.Date = Own;
		}
		useFakeTimers.call(api, options);
		B.setSystemTime(at);
		return api;
	};
	api.useRealTimers = () => {
		useRealTimers.call(api);
		if (covered) globalThis.Date = covered;
		covered = null;
		return api;
	};
};
let restoreJestSpies: (() => void) | null = null;
if (process.env.TESTOISE_JEST) {
	restoreJestSpies = jestSpies([B.jest, B.vi]);
	jestDate(B.jest);
}
export const expect = process.env.TESTOISE_JEST ? jestExpect() : B.expect,
	jest = B.jest,
	vi = B.vi,
	mock = B.mock,
	spyOn = process.env.TESTOISE_JEST ? B.jest.spyOn : B.spyOn,
	setSystemTime = B.setSystemTime,
	expectTypeOf = B.expectTypeOf;

export type Fn = (...a: any[]) => any;
export type Block = {
	name: string;
	parent: Block | null;
	kids: (Block | Case)[];
	ba: Hook[];
	aa: Hook[];
	be: Hook[];
	ae: Hook[];
	skip: boolean;
	only: boolean;
	todo: boolean;
	// Its callback, until the file has loaded.
	fn?: Fn;
};
export type Case = {
	name: string;
	parent: Block;
	fn?: Fn;
	timeout?: number;
	retry: number;
	repeats: number;
	skip: boolean;
	only: boolean;
	todo: boolean;
	failing: boolean;
	each: boolean;
};
export type Hook = { fn: Fn; timeout?: number };
export const block = (name: string, parent: Block | null): Block => ({
	name,
	parent,
	kids: [],
	ba: [],
	aa: [],
	be: [],
	ae: [],
	skip: false,
	only: false,
	todo: false,
});
// `--globals=vitest`: a hook or a test is handed Vitest's context, not Jest's `done`.
// The runtime's own timers, taken before a preload puts a page's in their place (whose clock may run ahead).
export const real = { setTimeout, clearTimeout, setImmediate };
// A test that returns at once is followed by one turn of the loop, so that a rejection it left is told as its own. `bun
// test` turns no loop there: what was waiting for a turn already (a page's frame, React's work) must not run in ours.
let holding = false;
const cancel = clearImmediate;
const queued = (f: Fn, a: any[]): any => {
	const handle: any = real.setImmediate(() => {
		if (holding) handle.again = queued(f, a);
		else f(...a);
	});
	return handle;
};
globalThis.setImmediate = Object.assign(
	(f: Fn, ...a: any[]) =>
		typeof f === "function" ? queued(f, a) : real.setImmediate(f),
	setImmediate,
) as any;
globalThis.clearImmediate = ((handle: any) => {
	for (; handle; handle = handle.again) cancel(handle);
}) as any;
export const turnOnly = (done: () => void) => {
	holding = true;
	real.setImmediate(() => {
		holding = false;
		done();
	});
};
(globalThis as any).__testoiseImmediate = setImmediate;
// The first `import()` of a package's file on disk takes `bun test` turns of the loop, which the program does not need:
// build.ts sends such imports here, so that a test that turns no loop does not see what they bring.
const loaded = new Set<string>();
(globalThis as any).__testoiseImport = async (
	spec: string,
	load: (spec: string) => Promise<unknown>,
) => {
	if (!loaded.has(spec)) await new Promise<void>((ok) => queued(ok, []));
	const module = await load(spec);
	loaded.add(spec);
	return module;
};
export const state = {
	likeVitest: false,
	path: "",
	vitest: false,
	root: block("", null),
	at: null as unknown as Block,
	timeout: 5000,
	hasOnly: false,
	finished: [] as Hook[],
	task: null as any,
	current: null as null | { name: string; counts: Map<string, number> },
};
state.at = state.root;

const title = (n: any) => (typeof n === "function" ? n.name : String(n));
const opts = (o: any) => (typeof o === "number" ? { timeout: o } : (o ?? {}));
type Mod = {
	skip?: boolean;
	only?: boolean;
	todo?: boolean;
	failing?: boolean;
};
const addCase = (mod: Mod, name: any, fn: any, o: any, each = false) => {
	const x = opts(o);
	if (mod.only) state.hasOnly = true;
	state.at.kids.push({
		name: title(name),
		parent: state.at,
		fn,
		timeout: x.timeout,
		retry: x.retry ?? 0,
		repeats: x.repeats ?? 0,
		skip: !!mod.skip,
		only: !!mod.only,
		todo: !!mod.todo,
		failing: !!mod.failing,
		each,
	});
};
const addBlock = (mod: Mod, name: any, fn: any) => {
	const b = block(title(name), state.at),
		was = state.at;
	b.skip = !!mod.skip;
	b.only = !!mod.only;
	b.todo = !!mod.todo;
	if (mod.only) state.hasOnly = true;
	was.kids.push(b);
	b.fn = fn;
};
// As `bun test` does: a `describe` callback runs after the file has loaded (and so may read what is declared below it),
// each with its own inner ones before the next. One that returns a promise is waited for; one that fails is left out,
// with all it holds, and `failed` is told.
export const collect = async (b: Block, failed: (e: unknown) => void) => {
	for (const k of b.kids) {
		if (!("kids" in k)) continue;
		const fn = k.fn;
		k.fn = undefined;
		if (fn) {
			state.at = k;
			try {
				const done: any = fn();
				if (done?.then) await done;
			} catch (e) {
				k.kids = [];
				failed(e);
			} finally {
				state.at = state.root;
			}
		}
		await collect(k, failed);
	}
};
// printf signs as Bun fills them in from a row, and $name from a row that is an object.
// A value on one line, as Bun puts it into a test's name.
const short = (v: any) =>
	Bun.inspect(v)
		.replace(/,?\n\s*([}\]])/g, " $1")
		.replace(/\n\s*/g, " ");
const fill = (name: string, row: any[], i: number) => {
	let k = 0;
	if (row.length === 1 && row[0] && typeof row[0] === "object")
		name = name.replace(/\$([\w.$]+)/g, (all, path) => {
			let v: any = row[0];
			for (const p of path.split(".")) {
				if (v == null || !(p in Object(v))) return all;
				v = v[p];
			}
			return typeof v === "string" ? v : short(v);
		});
	return name.replace(/%[sdifjop#%]/g, (s) => {
		if (s === "%%") return "%";
		if (s === "%#") return String(i);
		if (k >= row.length) return s;
		const v = row[k++];
		if (s === "%s") return typeof v === "string" ? v : short(v);
		if (s === "%d" || s === "%i")
			return String(s === "%i" ? Math.trunc(Number(v)) : Number(v));
		if (s === "%f") return String(Number(v));
		if (s === "%j") return JSON.stringify(v);
		return short(v);
	});
};
const table = (rows: any, keys: any[]) => {
	if (!Array.isArray(rows?.raw)) return rows as any[];
	const names = rows[0]
			.split("|")
			.map((s: string) => s.trim())
			.filter(Boolean),
		out: any[] = [];
	for (let i = 0; i < keys.length; i += names.length)
		out.push(
			Object.fromEntries(names.map((n: string, j: number) => [n, keys[i + j]])),
		);
	return out;
};
const make = (
	add: (mod: Mod, name: any, fn: any, o: any, each?: boolean) => void,
	mod: Mod,
	deep = true,
): any => {
	const f: any = (name: any, fn?: any, o?: any) =>
		typeof fn === "object" && typeof o === "function"
			? add(mod, name, o, fn)
			: add(mod, name, fn, o);
	f.each =
		(rows: any, ...keys: any[]) =>
		(name: any, fn: any, o?: any) =>
			table(rows, keys).forEach((r, i) => {
				const row = Array.isArray(r) ? r : [r];
				add(mod, fill(title(name), row, i), fn && (() => fn(...row)), o, true);
			});
	// Vitest's: the row is handed over as it is.
	f.for =
		(rows: any, ...keys: any[]) =>
		(name: any, fn: any, o?: any) =>
			table(rows, keys).forEach((r, i) =>
				add(
					mod,
					fill(title(name), Array.isArray(r) ? r : [r], i),
					fn &&
						(() =>
							fn(r, {
								task: state.task,
								expect: (globalThis as any).expect,
								onTestFinished,
							})),
					o,
					true,
				),
			);
	if (deep) {
		for (const [k, m] of [
			["skip", { skip: true }],
			["only", { only: true }],
			["todo", { todo: true }],
			["failing", { failing: true }],
		] as const)
			Object.defineProperty(f, k, {
				get: () => make(add, { ...mod, ...m }, false),
			});
		f.skipIf = (c: any) => make(add, { ...mod, skip: !!c || mod.skip }, false);
		f.todoIf = (c: any) => make(add, { ...mod, todo: !!c || mod.todo }, false);
		f.if = f.runIf = (c: any) =>
			make(add, { ...mod, skip: !c || mod.skip }, false);
		f.concurrent = f.serial = f;
	}
	return f;
};
export const test = make(addCase, {}),
	it = test,
	describe = make(addBlock, {});
export const xit = test.skip,
	xtest = test.skip,
	xdescribe = describe.skip;
const hook = (k: "ba" | "aa" | "be" | "ae") => (fn: Fn, o?: any) => {
	state.at[k].push({ fn, timeout: opts(o).timeout });
};
export const beforeAll = hook("ba"),
	afterAll = hook("aa"),
	beforeEach = hook("be"),
	afterEach = hook("ae");
export const onTestFinished = (fn: Fn, o?: any) => {
	state.finished.push({ fn, timeout: opts(o).timeout });
};
export const setDefaultTimeout = (n: number) => {
	state.timeout = n;
};
export const aroundAll = () => {
		throw new Error("testoise: aroundAll is not supported yet");
	},
	aroundEach = aroundAll;
// Bun counts matcher calls and expect.assertions only inside its own runner: counted here, at the matchers.
export const counted = {
	calls: 0,
	wants: null as number | null,
	has: false,
	at: 0,
};
const proto = Object.getPrototypeOf(B.expect(0)),
	wrapped = new WeakSet<Function>();
// A file that imports from 'vitest' gets Vitest's `expect` from `bun test`: there `toContain` asks a DOM node itself.
const contain = proto.toContain;
export const vitestMatchers = () =>
	B.expect.extend({
		toContain(this: any, got: any, want: any) {
			if (state.likeVitest && got && typeof got.nodeType === "number")
				return {
					pass: got.contains(want),
					message: () =>
						`expect(element).${this.isNot ? "not." : ""}toContain(element)`,
				};
			try {
				const e = B.expect(got);
				contain.call(this.isNot ? e.not : e, want);
			} catch (x: any) {
				return { pass: this.isNot, message: () => x.message };
			}
			return { pass: !this.isNot, message: () => "" };
		},
	});
const count = () => {
	for (const k of Object.getOwnPropertyNames(proto)) {
		const d = Object.getOwnPropertyDescriptor(proto, k)!,
			f = d.value;
		if (k === "constructor" || typeof f !== "function" || wrapped.has(f))
			continue;
		const g = function (this: any, ...a: any[]) {
			counted.calls++;
			return Reflect.apply(f, this, a);
		};
		wrapped.add(g);
		try {
			Object.defineProperty(proto, k, { ...d, value: g });
		} catch {}
	}
};
count();
const extend = B.expect.extend;
B.expect.extend = (m: any) => {
	const r = extend.call(B.expect, m);
	count();
	return r;
};
B.expect.assertions = (n: number) => {
	counted.wants = n;
};
B.expect.hasAssertions = () => {
	counted.has = true;
};
const getState = B.expect.getState;
B.expect.getState = () => ({
	...getState.call(B.expect),
	currentTestName: state.current?.name,
	testPath: state.path,
	assertionCalls: counted.calls,
});
// Jest's, which Bun lacks: a property holds another value until the mocks are restored.
const replaced = new Set<() => void>();
jest.replaceProperty ??= (object: any, key: PropertyKey, value: unknown) => {
	const before = object[key],
		restore = () => {
			object[key] = before;
			replaced.delete(restore);
		},
		replaceValue = (v: unknown) => {
			object[key] = v;
			return property;
		},
		property = { replaceValue, restore };
	replaced.add(restore);
	return replaceValue(value);
};
const restoreAll = jest.restoreAllMocks;
jest.restoreAllMocks =
	vi.restoreAllMocks =
	mock.restore =
		(...a: any[]) => {
			const r = restoreJestSpies ? restoreJestSpies() : restoreAll.apply(jest, a);
			restoreSpies();
			for (const back of [...replaced].reverse()) back();
			return r;
		};
// (Bun's `vi.waitFor` and `waitUntil` ask its own runner for the running test: ours.)
const wait = async (cb: () => any, o: any, until: boolean) => {
	const { timeout = 1000, interval = 50 } =
			typeof o === "number" ? { timeout: o } : (o ?? {}),
		start = nanos();
	for (;;) {
		let failed: any;
		try {
			const r = await cb();
			if (!until || r) return r;
		} catch (e) {
			if (until) throw e;
			failed = e;
		}
		if ((nanos() - start) / 1e6 >= timeout)
			throw (
				failed ?? new Error(`Timed out in ${until ? "waitUntil" : "waitFor"}!`)
			);
		if (vi.isFakeTimers?.()) vi.advanceTimersByTime(interval);
		await new Promise((ok) => later(ok, interval));
	}
};
const nanos = Bun.nanoseconds,
	later = real.setTimeout;
vi.waitFor = (cb: () => any, o?: any) => wait(cb, o, false);
vi.waitUntil = (cb: () => any, o?: any) => wait(cb, o, true);
export default {
	expect,
	jest,
	vi,
	mock,
	spyOn,
	test,
	it,
	describe,
	beforeAll,
	afterAll,
	beforeEach,
	afterEach,
};
Object.assign(globalThis, {
	onTestFinished,
	expect,
	jest,
	vi,
	test,
	it,
	describe,
	beforeAll,
	afterAll,
	beforeEach,
	afterEach,
	xit,
	xtest,
	xdescribe,
});
// (`jest.spyOn(namespace, name)` is rewritten to this, see mocks.ts.)
jest.__testoiseSpy = vi.__testoiseSpy = (...args: [string, string, any?]) =>
	(globalThis as any).__testoiseSpy(...args);
