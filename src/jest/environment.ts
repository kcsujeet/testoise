// A Jest environment that holds our page instead of jsdom's. Each worker makes one page and wipes it between test files.
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import { jsdomVersion, lendHttp, lent, ownPerf, PageFile } from "../host.js";
import {
	installCommonGlobals,
	jestRuntime,
	LegacyFakeTimers,
	ModernFakeTimers,
	ModuleMocker,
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
		} else if (e.name === "test_done") shorten(e.test.errors);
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

/**
 * The Jest environment with testoise's DOM: `testEnvironment: "@ilamy/testoise/jest/dom"`.
 * An environment of your own can extend it.
 */
export { PageEnvironment as default, PageEnvironment as TestEnvironment };

// A failure's details go to Jest's main process without their classes, where a node would go round in circles through
// its parent: each goes as a short text instead. Told by what testoise's nodes have, as one may be shown to an
// environment with other globals than the page's.
const shorten = (errors: any[]) => {
	for (const x of errors.flat())
		if (x?.matcherResult) x.matcherResult = plain(x.matcherResult);
};
const plain = (v: any, d = 0): any => {
	if (!v || typeof v !== "object") return v;
	const brief = v[Symbol.for("nodejs.util.inspect.custom")];
	if (v.nodeType && brief) return brief.call(v);
	if (d > 5) return v;
	if (Array.isArray(v)) return v.map((x) => plain(x, d + 1));
	const p = Object.getPrototypeOf(v);
	if (p && Object.getPrototypeOf(p)) return v; // an instance of a class
	return Object.fromEntries(
		Object.entries(v).map(([k, x]) => [k, plain(x, d + 1)]),
	);
};

// An environment that borrows our window but is not one of ours (on Jest's node environment, say).
const listenForFailures = (env: any) => {
	const theirs = env.handleTestEvent?.bind(env);
	env.handleTestEvent = (event: any, state: any) => {
		if (event.name === "test_done") shorten(event.test.errors);
		return theirs?.(event, state);
	};
};

// An environment that extends ours may listen to Jest's events itself and not pass them on, so the page hears of them here.
const listen = (env: any) => {
	const theirs = env.handleTestEvent?.bind(env);
	env.handleTestEvent = (event: any, state: any) => {
		const ours = env.pageEvent(event),
			rest = theirs?.(event, state);
		// A test may have put something else in the place of Promise.
		return ours?.then ? ours.then(() => rest) : rest;
	};
};
// Jest's runtime, with ours in its place for the projects that are on our page: the one that keeps packages loaded.
const jests = jestRuntime.exports.default;
// Loaded before Jest's is replaced, because it extends Jest's.
const Ours = createRequire(__filename)("./runtime.cjs").default;
const projects = new Set<string>();
const instead = (ours: (project: string) => boolean) => {
	const its: any = new Proxy(jests, {
		get: (of, key, by) =>
			key === "__testoise" ? true : Reflect.get(of, key, by),
		construct(of, args, by) {
			const { id } = args[0];
			if (args[1] instanceof PageEnvironment) {
				projects.add(id);
				listen(args[1]);
			} else if (ours(id)) listenForFailures(args[1]);
			const Runtime = ours(id) ? Ours : of;
			return Reflect.construct(Runtime, args, by === its ? Runtime : by);
		},
	});
	return its;
};
/** What the preset names as Jest's runtime: ours from the first file on. */
export const Runtime = instead(() => true);
// Without the preset: Jest loads its runtime right after the environment, so a project gets ours from its first file with
// a page on (files that ask for `node` too). A project on another environment, in the same worker, keeps Jest's own.
if (!jests.__testoise)
	jestRuntime.exports = {
		__esModule: true,
		default: instead((id) => projects.has(id)),
	};
