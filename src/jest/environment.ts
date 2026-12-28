// A Jest environment that holds our page instead of jsdom's. Each worker makes one page and wipes it between test files.
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import { jsdomVersion, lendHttp, lent, ownPerf, PageFile } from "../host.js";
import {
	installCommonGlobals,
	LegacyFakeTimers,
	ModernFakeTimers,
	ModuleMocker,
	translated,
} from "./project-jest.js";

const file = path.join(__dirname, "../dom/page.js"),
	code = fs.readFileSync(file, "utf8");
let cachedData: any;
const make = () => {
	const c = vm.createContext(vm.constants.DONT_CONTEXTIFY ?? {}); // plain globals: no detour on every lookup
	for (const k of lent)
		Object.defineProperty(c, k, {
			value: k === "File" ? PageFile : (globalThis as any)[k],
			configurable: true,
			writable: true,
			enumerable: true,
		});
	const g = vm.runInContext("globalThis", c);
	g.global = g;
	g.performance = ownPerf();
	g.__clockLater = true;
	lendHttp(g);
	g.__jsdom = jsdomVersion(true);
	g.console = console;
	const s = new vm.Script(code, { filename: file, cachedData });
	s.runInContext(c);
	cachedData ??= s.createCachedData();
	return { c, g };
};
let kept: any;
const WATCHED = [
	"expect",
	"test",
	"it",
	"describe",
	"xit",
	"fit",
	"xdescribe",
	"fdescribe",
	"beforeEach",
	"afterEach",
	"beforeAll",
	"afterAll",
	"localStorage",
	"sessionStorage",
];
// What Jest's `expect` starts with.
const EXPECT_STATE = {
	assertionCalls: 0,
	expectedAssertionsNumber: null,
	isExpectingAssertions: false,
	numPassingAsserts: 0,
	suppressedErrors: [],
};

// Our page as a Jest environment, in the place of `jest-environment-jsdom`.
class PageEnvironment {
	page: any;
	global: any;
	// Which build of a package an import takes. Jest's own names: an environment that builds on this one may set the first.
	customExportConditions = ["browser"];
	_configuredExportConditions: string[] | undefined;
	moduleMocker: any;
	fakeTimers: any;
	fakeTimersModern: any;
	faked: boolean;
	off: any;
	keys: PropertyKey[] | undefined;
	// What the package that just loaded changed, and what it added.
	changed: any;
	effects: any;
	declare handleTestEvent?: (event: any, state: any) => any;
	onTouch: ((what: string) => void) | undefined;
	constructor({ projectConfig }: any, context: any) {
		const o = projectConfig.testEnvironmentOptions ?? {};
		this._configuredExportConditions = o.customExportConditions;
		const p = kept || make();
		this.page = p;
		const g = (this.global = p.g);
		if (!p.had) {
			installCommonGlobals(g, projectConfig.globals);
			p.stackLimit = 100;
			p.add = g.addEventListener;
			p.remove = g.removeEventListener;
			{
				kept = p;
				p.shared = true;
				const all = () =>
					new Map(
						Reflect.ownKeys(g).map((k) => [
							k,
							Object.getOwnPropertyDescriptor(g, k),
						]),
					);
				p.had = all();
				g.__startClock();
				p.clock = [...all()].filter(
					([k, d]) => d!.value !== p.had.get(k)?.value && k !== "__startClock",
				);
				p.had.set("__startClock", {
					value: () => {
						for (const [k, d] of p.clock) Object.defineProperty(g, k, d);
					},
					configurable: true,
					writable: true,
				});
				Object.defineProperty(g, "__startClock", p.had.get("__startClock"));
				for (const [k, d] of p.clock)
					if (p.had.has(k)) Object.defineProperty(g, k, p.had.get(k));
					else p.had.set(k, d);
				// What the clock puts in place is the same for every file, its Date above all: a test can change that too.
				p.own = new Map(
					p.clock
						.map(([, d]: any) => d.value)
						.filter((v: any) => Object(v) === v)
						.map((o: any) => [o, Object.getOwnPropertyDescriptors(o)]),
				);
				g.__fresh();
			}
		} else {
			p.wipe();
			const f: any = { Symbol: g.Symbol, Date: g.Date };
			installCommonGlobals(f, projectConfig.globals);
			g.process = f.process;
			for (const k in projectConfig.globals) g[k] = f[k];
		}
		// The project's options and this file's own (`@jest-environment-options`).
		g.__open(o);
		g.__realTime = !!o.realTime;
		p.wipe = () => {
			g.__fresh();
			for (const k of Reflect.ownKeys(g)) {
				const d = p.had.get(k);
				if (!d) {
					try {
						if (!delete g[k]) g[k] = undefined;
					} catch {
						try {
							g[k] = undefined;
						} catch {}
					}
					continue;
				}
				const n = Object.getOwnPropertyDescriptor(g, k)!;
				if (n.value !== d.value || n.get !== d.get || n.set !== d.set)
					try {
						Object.defineProperty(g, k, d);
					} catch {
						try {
							g[k] = d.value;
						} catch {}
					}
			}
			for (const [k, d] of p.had)
				if (!Object.hasOwn(g, k)) Object.defineProperty(g, k, d);
			for (const [o, had] of p.own) {
				for (const k of Reflect.ownKeys(o))
					if (!Object.hasOwn(had, k)) delete o[k];
				Object.defineProperties(o, had);
			}
			// Jest puts its matchers where nothing can delete them, and adds its own again for each file.
			const jests = g[Symbol.for("$$jest-matchers-object")];
			if (jests) {
				jests.matchers = Object.create(null);
				jests.customEqualityTesters = [];
				jests.state = { ...EXPECT_STATE };
			}
		};
		g.Error.stackTraceLimit = 100;
		g.__report = (e: any) => context.console.error(e);
		let mine = 0;
		const onError = (e: any) => {
			if (!mine && e.error != null) process.emit("uncaughtException", e.error);
		};
		this.off = () => p.remove.call(g, "error", onError);
		p.add.call(g, "error", onError);
		g.addEventListener = function (this: any, ...a: any[]) {
			if (a[0] === "error") mine++;
			return p.add.apply(this ?? g, a);
		};
		g.removeEventListener = function (this: any, ...a: any[]) {
			if (a[0] === "error") mine--;
			return p.remove.apply(this ?? g, a);
		};
		this.moduleMocker = new ModuleMocker(g);
		// Fake timers keep the timers they find as the real ones, to wait with: those of
		// the page's clock, which lets nobody sit idle. So it stands while they are made.
		const before = p.clock.map(([k]: any) => [
			k,
			Object.getOwnPropertyDescriptor(g, k),
		]);
		for (const [k, d] of p.clock) Object.defineProperty(g, k, d);
		this.fakeTimers = new LegacyFakeTimers({
			config: projectConfig,
			global: g,
			moduleMocker: this.moduleMocker,
			timerConfig: { idToRef: (i: any) => i, refToId: (r: any) => r },
		});
		this.fakeTimersModern = new ModernFakeTimers({
			config: projectConfig,
			global: g,
		});
		for (const [k, d] of before)
			if (d) Object.defineProperty(g, k, d);
			else delete g[k];
		this.faked = false;
		for (const t of [this.fakeTimers, this.fakeTimersModern]) {
			const use = t.useFakeTimers;
			t.useFakeTimers = (...a: any[]) => {
				this.faked = true;
				return use.apply(t, a);
			};
		}
	}
	// Did loading a package change something on the page or a global?
	mark(before: any, protos: boolean) {
		const { g, had } = this.page,
			names = (this.page.plain ??= [...had]
				.filter(([, d]) => "value" in d)
				.map(([k]) => k)
				.filter((k) => !WATCHED.includes(k)));
		const now = {
			size: Reflect.ownKeys(g).length,
			keys: null as PropertyKey[] | null,
			page: g.__marks(),
			put: g.__put().length,
			values: names.map((k: any) => g[k]),
			protos: protos ? g.__sizes() : 0,
		};
		if (!before) {
			now.keys =
				this.keys?.length === now.size
					? this.keys
					: (this.keys = Reflect.ownKeys(g));
			return now;
		}
		this.changed =
			now.size < before.size
				? "removed name"
				: now.page !== before.page
					? "the page"
					: now.protos !== before.protos
						? "a class"
						: names.find(
								(_: any, i: any) => !Object.is(now.values[i], before.values[i]),
							);
		// New names and listeners can be put back when the package is used again.
		const had2 = now.size !== before.size && new Set(before.keys);
		this.effects = {
			names: had2
				? Reflect.ownKeys(g)
						.filter((k) => !had2.has(k))
						.map((k) => [k, Object.getOwnPropertyDescriptor(g, k)])
				: [],
			put: g
				.__put()
				.slice(before.put)
				.filter((p: any) => p[0]),
		};
		return !!this.changed;
	}
	replay(fx: any) {
		const { g } = this.page;
		for (const [k, d] of fx.names)
			if (!Object.hasOwn(g, k))
				try {
					Object.defineProperty(g, k, d);
				} catch {}
		for (const [t, type, fn, o] of fx.put) t.addEventListener(type, fn, o);
	}
	// The test hooks and storage tell when they are used while a package loads.
	watch() {
		const g = this.global,
			on = (w: any) => this.onTouch?.(w);
		g.__onTouch(on);
		for (const k of WATCHED) {
			let v = g[k];
			if (v !== undefined)
				Object.defineProperty(g, k, {
					configurable: true,
					enumerable: true,
					get() {
						on(k);
						return v;
					},
					set(x) {
						v = x;
					},
				});
		}
	}
	async setup() {}
	// Jest's jsdom environment has its window here, and environments built on it use that.
	get dom() {
		return { window: this.global };
	}
	pageEvent(e: any) {
		const g = this.global;
		if (!g) return;
		if (e.name === "run_finish") return g.__drain?.();
		if (e.name === "setup") {
			g.__startClock?.();
			this.watch();
		} else if (e.name === "test_start") {
			g.__testStart?.();
			g.__forget?.();
		} else if (e.name === "test_done")
			for (const x of e.test.errors.flat())
				if (x?.matcherResult) x.matcherResult = this.plain(x.matcherResult);
	}
	// A failure's details go to Jest's main process: page nodes in them as a short text, not the whole page.
	plain(v: any, d = 0): any {
		if (!v || typeof v !== "object") return v;
		if (v.nodeType && v.ownerDocument !== undefined)
			return this.global.__brief.call(v);
		if (d > 5) return v;
		if (Array.isArray(v)) return v.map((x) => this.plain(x, d + 1));
		const p = Object.getPrototypeOf(v);
		if (p && p !== this.global.Object.prototype && p !== Object.prototype)
			return v;
		return Object.fromEntries(
			Object.entries(v).map(([k, x]) => [k, this.plain(x, d + 1)]),
		);
	}
	async teardown() {
		this.fakeTimers?.dispose();
		this.fakeTimersModern?.dispose();
		this.off?.();
		this.global?.__clearTimers?.();
		this.global = this.fakeTimers = this.fakeTimersModern = this.off = null;
		this.page = null;
	}
	exportConditions() {
		return this._configuredExportConditions ?? this.customExportConditions;
	}
	getVmContext() {
		return this.page?.c ?? null;
	}
}

// A project may have an environment of its own that builds on Jest's jsdom one, for example to report its tests.
// It is loaded as it is, and gets our page where it asks for jsdom.
const JSDOM_ENVIRONMENTS =
	/^(@jest\/environment-jsdom-abstract|jest-environment-jsdom)$/;
const loaded = new Map(),
	built = path.dirname(__dirname) + path.sep;
const projectEnvironment = (name: string, config: any) => {
	const { rootDir } = config;
	const file = createRequire(path.join(rootDir, "testoise.js")).resolve(
		name.replace("<rootDir>", rootDir),
	);
	if (loaded.has(file)) return loaded.get(file);
	const inner = Module as any,
		load = inner._load,
		// Another environment of the project may use the same files with the real jsdom: each gets its own copy.
		mine = () =>
			Object.keys(require.cache).filter(
				(f) => !/[\\/]node_modules[\\/]/.test(f) && !f.startsWith(built),
			),
		before = Object.fromEntries(mine().map((f) => [f, require.cache[f]]));
	for (const f in before) delete require.cache[f];
	inner._load = function (this: any, request: string, ...rest: any[]) {
		if (JSDOM_ENVIRONMENTS.test(request))
			return {
				__esModule: true,
				default: PageEnvironment,
				TestEnvironment: PageEnvironment,
			};
		// Handed on to the environment above, which has no use for it. The real one loads only if somebody looks inside.
		if (request === "jsdom")
			return new Proxy(
				{},
				{ get: (_: any, key) => load.call(this, request, ...rest)[key] },
			);
		return load.call(this, request, ...rest);
	};
	let its: any;
	try {
		its = translated(config, () => require(file));
	} finally {
		inner._load = load;
		for (const f of mine()) delete require.cache[f];
		Object.assign(require.cache, before);
	}
	its = its.default ?? its.TestEnvironment ?? its;
	if (!(its.prototype instanceof PageEnvironment))
		process.stderr.write(
			`testoise: ${name} does not build on Jest's jsdom environment, so its tests run without testoise's page.\n`,
		);
	loaded.set(file, its);
	return its;
};

/** For an environment of your own: extend this one instead of Jest's jsdom one. */
export { PageEnvironment as TestEnvironment };

export default function Environment(config: any, context: any) {
	const { testEnvironmentOptions: o = {} } = config.projectConfig;
	const its = o.projectEnvironment
		? projectEnvironment(o.projectEnvironment, config.projectConfig)
		: PageEnvironment;
	const env: any = new its(config, context);
	if (!(env instanceof PageEnvironment)) return env;
	// Its own listener may not pass events on, so the page hears of them here.
	const theirs = env.handleTestEvent?.bind(env);
	env.handleTestEvent = (event: any, state: any) => {
		const ours = env.pageEvent(event),
			rest = theirs?.(event, state);
		// A test may have put something else in the place of Promise.
		return ours?.then ? ours.then(() => rest) : rest;
	};
	return env;
}
