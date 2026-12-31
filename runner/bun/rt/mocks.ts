// mock.module and jest.mock: each module some file mocks is reached through a wrapper whose exports are getters, which
// read the mock while there is one and the real module otherwise.
type Entry = {
	load: () => any;
	real?: any;
	now?: any; // what stands in for the module
	whole?: boolean; // the mock is the module (Jest); else what it does not name stays as it was (`bun test`)
	over: Record<string, any>; // spies
	add: (names: string[]) => void;
};
const known = new Map<string, Entry>(),
	given = new Map<string, any>(), // what a factory or a `__mocks__` file returned
	wholes = new Set<string>(),
	// (Mocked before it was loaded: under `bun test` such a module is what the factory gave, and the next mock of it too.)
	fresh = new Set<string>(),
	unmocked = new Set<string>(),
	// A mock is made when its module is first loaded, as Jest makes it at the first `require`.
	pending = new Map<string, (load: () => any) => void>();
const make = (path: string, load: () => any) => {
	const f = pending.get(path);
	if (f) {
		pending.delete(path);
		f(load);
	}
};
const realOf = (e: Entry) => (e.real ??= e.load());
// (A factory may give a plain value, as for a picture's address: it is the default export.)
const shape = (m: any) =>
	m === null || (typeof m !== "object" && typeof m !== "function")
		? { default: m }
		: typeof m === "function" ||
				(m && typeof m === "object" && !("default" in m) && !m.__esModule)
			? Object.create(m, { default: { value: m, enumerable: true } })
			: m;
const set = (e: Entry, m: any, whole: boolean) => {
	e.now = m === undefined ? undefined : shape(m);
	e.whole = whole;
	if (m && (typeof m === "object" || typeof m === "function"))
		e.add(Object.keys(m));
};
/** `names`: an ES module's; null for a CommonJS one, whose names are asked of it. `open`: there are more, from a CommonJS
 * module it passes on whole. */
export const wrap = (
	module: { exports: any },
	path: string,
	load: () => any,
	names: string[] | null,
	open?: boolean,
	// A package's `__mocks__` file in a project from Jest: the module, until a test unmocks it.
	standing?: { load: () => any; names: string[] },
) => {
	make(path, load);
	if (standing && !unmocked.has(path)) {
		if (!given.has(path)) given.set(path, standing.load());
		names = [...new Set([...standing.names, ...(names ?? [])])];
		// (Unmocked later: a CommonJS module's `module.exports` is then its default export.)
		const bare = load;
		load = () => shape(bare());
	}
	if (!names) {
		// A CommonJS function can't be written into: a mock that is there when it loads is the module.
		if (given.has(path)) {
			module.exports = given.get(path);
			return;
		}
		const real = load();
		if (typeof real === "function") {
			module.exports = real;
			return;
		}
		names = Object.keys(real);
		if (real.__esModule && !names.includes("__esModule"))
			Object.defineProperty(module.exports, "__esModule", { value: true });
	} else Object.defineProperty(module.exports, "__esModule", { value: true });
	const out = module.exports;
	// (An importer's copy of the names, translate.ts, takes what is written into one back here.)
	if (process.env.TESTOISE_JEST)
		Object.defineProperty(out, Symbol.for("testoise.writes"), { value: true });
	const e: Entry = {
		load,
		over: {},
		add: (more) => {
			for (const n of more)
				if (n !== "__esModule" && !Object.hasOwn(out, n))
					Object.defineProperty(out, n, {
						enumerable: true,
						// (A module's object may be written into, as `Prism.manual = true` does.)
						set: (v) => {
							e.over[n] = v;
						},
						get: () => {
							if (n in e.over) return e.over[n];
							const now = e.now;
							if (now !== undefined && (e.whole || n in now)) return now[n];
							return realOf(e)[n];
						},
					});
		},
	};
	known.set(path, e);
	e.add(names);
	if (given.has(path)) {
		fresh.add(path);
		set(e, given.get(path), true);
	} else if (!standing) {
		const real = realOf(e);
		if (open) e.add(Object.keys(real));
	}
};
const jestOf = (): any => import.meta.require(["bun", "test"].join(":")).jest;
// An automatic mock, as Jest makes them: functions and a class's methods are mock functions, arrays are empty.
const auto = (v: any, jest: any, seen = new Map<any, any>()): any => {
	if (Array.isArray(v)) return [];
	if (!v || (typeof v !== "function" && typeof v !== "object")) return v;
	if (seen.has(v)) return seen.get(v);
	const out: any = typeof v === "function" ? jest.fn() : {};
	seen.set(v, out);
	for (const k of Object.getOwnPropertyNames(v)) {
		if (
			k === "prototype" ||
			(typeof v === "function" &&
				(k === "length" || k === "name" || k === "caller" || k === "arguments"))
		)
			continue;
		const d = Object.getOwnPropertyDescriptor(v, k)!;
		out[k] = auto("value" in d ? d.value : v[k], jest, seen);
	}
	// (A class's prototype chain becomes one prototype, and an instance's becomes its own properties, data among them:
	// React knows a class component by `isReactComponent`, which is no function.)
	const cls = typeof v === "function";
	const into = cls ? v.prototype && out.prototype : out;
	if (into)
		for (
			let p = cls ? v.prototype : Object.getPrototypeOf(v);
			p && p !== Object.prototype && p !== Function.prototype;
			p = Object.getPrototypeOf(p)
		)
			for (const k of Object.getOwnPropertyNames(p)) {
				const d = Object.getOwnPropertyDescriptor(p, k)!;
				if (k !== "constructor" && "value" in d && !Object.hasOwn(into, k))
					into[k] = auto(d.value, jest, seen);
			}
	return out;
};
const put = (path: string, m: any, whole: boolean) => {
	given.set(path, m);
	unmocked.delete(path);
	whole ? wholes.add(path) : wholes.delete(path);
	const e = known.get(path);
	if (e) {
		set(e, m, whole || fresh.has(path));
		takeAgain();
	}
};
const forget = (path: string) => {
	pending.delete(path);
	given.delete(path);
	const e = known.get(path);
	if (e) {
		e.now = undefined;
		e.over = {};
	}
};
// Vitest's factory may ask for the real module and may be a promise: such a mock is made when it is asked for.
const eager = (factory: Function) =>
	factory.length > 0 || factory.constructor.name === "AsyncFunction";
// When a later `jest.mock` changes nothing, as Jest has it: a mock that was made stays (a test file's factory for what
// its set-up mocked and loaded is never called), and one inside a test moves to the top of that block only, so what was
// imported before keeps the real module. (`__testoiseInTest` is set for a project from Jest only.)
const late = (path: string) => {
	const inTest = (globalThis as any).__testoiseInTest;
	return !!inTest && known.has(path) && (given.has(path) || inTest());
};
(globalThis as any).__testoiseMock = (
	path: string,
	load: () => any,
	factory: (importOriginal: () => Promise<any>) => any,
) => {
	if (late(path)) return;
	unmocked.delete(path);
	if (eager(factory)) {
		const m = factory(async () => ({ ...(known.get(path)?.real ?? load()) }));
		return m && typeof m.then === "function"
			? m.then((x: any) => put(path, x, false))
			: put(path, m, false);
	}
	// (On a module that is loaded already, what the factory does not name stays, as under `bun test`.)
	if (known.has(path)) return put(path, factory(load), false);
	forget(path);
	pending.set(path, () => put(path, factory(load), true));
};
(globalThis as any).__testoiseAuto = (
	path: string,
	load: () => any,
	byHand?: () => any,
) => {
	if (late(path)) return;
	const of = () => {
		if (byHand) return put(path, byHand(), false);
		const e = known.get(path),
			r = e ? realOf(e) : load();
		put(path, auto(typeof r === "function" ? r : { ...r }, jestOf()), false);
	};
	unmocked.delete(path);
	if (known.has(path)) return of();
	forget(path);
	pending.set(path, of);
};
(globalThis as any).__testoiseUnmock = (path: string) => {
	unmocked.add(path);
	forget(path);
};
(globalThis as any).__testoiseRequired = (m: any) => m;
(globalThis as any).__testoiseActual = (m: any) =>
	typeof m === "function" ? m : { ...m };
// The namespace of a bundled module can't be spied on so that its users see it: the spy sits on a plain object, and what
// that object holds is what the module's getter hands out. Restoring takes it away.
const live = new Map<object, () => void>();
// (What a test file holds by name from a spied module, taken again.)
const takers: (() => void)[] = [];
const takeAgain = () => takers.forEach((take) => take());
(globalThis as any).__testoiseLive = (take: () => void) => takers.push(take);
(globalThis as any).__testoiseSpy = (
	path: string,
	name: string,
	access?: "get" | "set",
) => {
	// (As `bun test` does: a module's names are no accessors. Under Jest they have a getter, and a test may count on it.)
	if (access === "set" || (access && !process.env.TESTOISE_JEST))
		throw new TypeError(
			`Cannot spy on the ${access}ter of the \`${name}\` export because the exports of a module namespace object are not accessors`,
		);
	const e = known.get(path)!;
	if (access) return spyGetter(e, name);
	const was =
			name in e.over
				? e.over[name]
				: e.now !== undefined && (e.whole || name in e.now)
					? e.now[name]
					: realOf(e)[name],
		holder: any = { [name]: was },
		before = name in e.over ? e.over[name] : undefined,
		had = name in e.over;
	// (As `bun test` does: a second spy on it is the first one, whose restore gives the real one back.)
	if (live.has(was)) return was;
	const spy = import.meta
			.require(["bun", "test"].join(":"))
			.spyOn(holder, name),
		put = () => {
			e.over[name] = holder[name];
		};
	put();
	takeAgain();
	const restore = spy.mockRestore.bind(spy),
		takeAway = () => {
			delete e.over[name];
			if (had) e.over[name] = before;
			live.delete(spy);
			takeAgain();
		};
	Object.defineProperty(spy, "mockRestore", {
		value: () => {
			restore();
			takeAway();
		},
		configurable: true,
		writable: true,
	});
	live.set(spy, takeAway);
	return spy;
};
// The export is read through a mock function until it is restored.
const spyGetter = (e: Entry, name: string) => {
	const before = Object.getOwnPropertyDescriptor(e.over, name),
		under = () =>
			before
				? (before.get?.() ?? before.value)
				: e.now !== undefined && (e.whole || name in e.now)
					? e.now[name]
					: realOf(e)[name],
		spy = jestOf().fn(under),
		back = () => {
			delete e.over[name];
			if (before) Object.defineProperty(e.over, name, before);
			live.delete(spy);
			takeAgain();
		};
	Object.defineProperty(e.over, name, {
		enumerable: true,
		configurable: true,
		get: spy,
	});
	Object.defineProperty(spy, "mockRestore", {
		value: back,
		configurable: true,
		writable: true,
	});
	live.set(spy, back);
	takeAgain();
	return spy;
};
export const restoreSpies = () => {
	for (const back of [...live.values()]) back();
};
