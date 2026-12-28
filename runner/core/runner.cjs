// Runs Jest test files inside one program: Jest's own test functions, mocks, timers and expect; our page; every module already in the program.
// - The project's own files run anew for every test file. An installed package stays loaded under the same rules as our Jest runtime (see w/fast/runtime.cjs).
const g = globalThis,
	realConsole = console,
	real = {
		now: performance.now.bind(performance),
		Date: g.Date,
		origin: performance.timeOrigin,
	};
const circus = require("jest-dep:circus"),
	{ jestExpect } = require("jest-dep:expect"),
	{ ModuleMocker } = require("jest-dep:mock"),
	{ LegacyFakeTimers, ModernFakeTimers } = require("jest-dep:timers"),
	{ installCommonGlobals } = require("jest-dep:util"),
	{
		SnapshotState,
		addSerializer,
		getSerializers,
	} = require("jest-dep:snapshot");
const host = require("testoise-host");

const fs = require("node:fs"),
	proc = process;
// Node's own streams are made ready before any test can put a fake clock in the way of what they hold on to.
require("node:stream");
require("node:stream/web");
// The runner's own names are there, but not in a list of what the page has.
for (const k of [
	"__R",
	"__clockLater",
	"__realTime",
	"__nodeToo",
	"__fixedLanguage",
	"__jsdom",
])
	Object.defineProperty(g, k, {
		value: undefined,
		writable: true,
		configurable: true,
	});
const R = (g.__R = {
	mods: [],
	byPath: new Map(),
	tests: [],
	setup: [],
	core: {},
	now: real.now,
	t0: real.now(),
});
/*@rec:start*/
// Under Node each module is a script of its own, made when first asked for and kept for the life of the worker.
let scripts;
R.sources = [];
// The hand-through of a test's last calls (tail.ts).
R.k = (v) => v;
// A tagged template with letters outside ASCII gets the raw strings as written (ascii.ts); the array stays one per place, as the language says.
const written = new WeakMap();
const asWritten = (strings, raw) => {
	let s = written.get(strings);
	if (!s)
		written.set(
			strings,
			(s = Object.freeze(
				Object.defineProperty([...strings], "raw", {
					value: Object.freeze(raw),
				}),
			)),
		);
	return s;
};
R.asWritten =
	(tag, raw) =>
	(strings, ...values) =>
		tag(asWritten(strings, raw), ...values);
R.asWrittenOn = (on, name, raw) => {
	const tag = on[name];
	return (strings, ...values) =>
		Reflect.apply(tag, on, [asWritten(strings, raw), ...values]);
};
// Do two records, or two dense arrays, hold the same values? 0: don't know. 1: the same names in the same order, some value not bit for bit the
// same. 2: every value bit for bit the same (so also NaN with NaN, but not -0 with 0; the same object twice is 2, whatever it holds).
// R.differs: the place of the first difference; -2: don't know. The body of alike is replaced in the built program (alikestub.ts); these
// bodies are the answer everywhere else. The number is how the build finds it.
// The choice keeps callers from taking the body into their own code, where the stub would not reach.
R.alike = globalThis.__alikeNone
	? () => 0
	: function alike(a, b) {
			try {
				return globalThis.__alikeNone?.(a, b, 0x5a11ce1) | 0;
			} catch {
				return 0;
			}
		};
R.differs = () => -2;
// On JavaScriptCore: V8's messages and stack traces (skin.ts).
if (process.versions.bun && process.env.V8_SKIN)
	(g.__skin = require("./v8.cjs")(R)).install();
const counts = (R.counts = { compiled: 0, rejected: 0, bytes: 0, ms: 0 });
// Only the part that is needed is read: all of it (89 MB for React's suite) would stay in every worker's memory.
const { readFileSync, openSync, readSync } = fs,
	part = (f, a, b) => {
		const bytes = Buffer.allocUnsafeSlow(b - a);
		readSync(f, bytes, 0, b - a, a);
		return bytes;
	};
const compile = (m) => {
	const vm = require("node:vm");
	// In the compiled program, a test file is a script made as it is asked for: a compiled function is named in a stack as its source names
	// it, whatever `name` or `displayName` it is given while it runs, and test files are where tests do that. Each runs once in a copy.
	if (process.versions.bun)
		return new vm.Script(R.sources[m.id], {
			filename: m.path,
		}).runInThisContext()["Object.<anonymous>"];
	if (!scripts) {
		const file = (f) => proc.env.SCRIPTS + "/" + f,
			json = (f) => JSON.parse(readFileSync(file(f), "utf8"));
		scripts = {
			src: openSync(file("src.bin")),
			at: json("src.json"),
			cache: openSync(file("cache.bin")),
			cached: json("cache.json"),
		};
	}
	const t = real.now(),
		edited = R.sources[m.id],
		[, a, b] = edited ? [0, 0, edited.length] : scripts.at[m.id],
		c = proc.env.NO_CC || edited ? null : scripts.cached[m.id];
	const s = new vm.Script(edited ?? part(scripts.src, a, b).toString("utf8"), {
		filename: m.path,
		cachedData: c ? part(scripts.cache, c[0], c[1]) : undefined,
		importModuleDynamically: vm.constants?.USE_MAIN_CONTEXT_DEFAULT_LOADER,
	});
	counts.compiled++;
	counts.bytes += b - a;
	if (s.cachedDataRejected) counts.rejected++;
	const fn = s.runInThisContext()["Object.<anonymous>"];
	counts.ms += real.now() - t;
	return fn;
};
// One module of the program: its number, path, function, what each name in it means.
let blank = null;
R.def = (id, path, flags, links, fn) => {
	let m = {
		id,
		path,
		dir: path.slice(0, path.lastIndexOf("/")),
		links,
		fn,
		json: undefined,
		pkg: (flags & 1) !== 0,
		jest: (flags & 2) !== 0,
		protos: (flags & 4) !== 0,
		frames: (flags & 8) !== 0,
		require: null,
		jestObj: null,
	};
	if (blank && R.mods[id] && Object.getPrototypeOf(R.mods[id]) === blank)
		m = Object.assign(Object.setPrototypeOf(R.mods[id], Object.prototype), m);
	if (blank && R.mods[id] && R.mods[id] !== m) return; // already there, from the part of the used modules
	R.mods[id] = m;
	R.byPath.set(path, m);
	m.require = makeRequire(m);
	if (blank && fn !== undefined)
		Object.defineProperty(m, "fn", {
			configurable: true,
			get() {
				R.ran.add(id);
				Object.defineProperty(m, "fn", { value: fn });
				return fn;
			},
		});
	if (fn === undefined)
		Object.defineProperty(m, "fn", {
			configurable: true,
			get() {
				const f = compile(m);
				Object.defineProperty(m, "fn", { value: f });
				return f;
			},
		});
};
// A worker for a few files only (cli.ts: the plain one) reads a part of the program when it needs a module of it. Until then a module is a record that knows no more than its path.
R.onDemand = (paths, read, used) => {
	const firsts = Object.values(R.parts).map((p) => p.first),
		parts = new Set(),
		some = new Set(used?.ids);
	blank = {};
	R.ran = new Set();
	const fill = (id) => {
		R.ran.add(id);
		if (some.size) {
			const has = some.has(id);
			if (has) {
				some.clear();
				R.parts["part0.cjs"] = used;
				used.read();
				return;
			}
		}
		let a = 0,
			b = firsts.length - 1;
		while (a < b) {
			const c = (a + b + 1) >> 1;
			if (firsts[c] <= id) a = c;
			else b = c - 1;
		}
		if (!parts.has(a)) {
			parts.add(a);
			(R.read ??= []).push(a + 1);
			read(a + 1);
		}
	};
	for (const k of [
		"links",
		"fn",
		"json",
		"pkg",
		"jest",
		"protos",
		"frames",
		"require",
		"jestObj",
		"other",
		"settings",
		"fns",
		"cuts",
	])
		Object.defineProperty(blank, k, {
			get() {
				fill(this.id);
				return this[k];
			},
		});
	paths.forEach((path, id) => {
		const m = Object.create(blank);
		m.id = id;
		m.path = path;
		m.dir = path.slice(0, path.lastIndexOf("/"));
		R.mods[id] = m;
		R.byPath.set(path, m);
	});
};
const STATS = proc.env.STATS ? { kept: 0, adopted: 0, ran: 0, why: {} } : null;
const HEALS =
		/\/node_modules\/(react-dom|react-router|@testing-library\/[\w-]+)\//,
	short = (p) => p.split("node_modules/").pop();

// ---------- the page, one per process, wiped between files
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
const page = {};
let other = false; // otherpage.cjs
R.page = (load) => {
	if (proc.env.TESTOISE_PAGE) {
		other = true;
		require("./otherpage.cjs")(R);
		page.add = g.addEventListener;
		page.remove = g.removeEventListener;
		page.had = page.own = new Map();
		R.unlock();
		return common();
	}
	// What the runtime had before the page took its place: a project's own environment reads these, as it reads Node's in Jest.
	// A name that this project's Node does not have (Bun has some of its own) is not there for a test either.
	const known = new Set(R.nodeNames),
		isKnown = (k) => known.has(k) || k === "Bun" || k.startsWith("__");
	const outer = Object.getOwnPropertyNames(g)
		.filter(isKnown)
		.map((k) => [k, Object.getOwnPropertyDescriptor(g, k)]);
	R.outer = () => {
		const lent = new Set();
		for (const [k, d] of outer)
			if (!(k in g) && ("value" in d || d.get)) {
				let v;
				try {
					v = "value" in d ? d.value : d.get.call(g);
				} catch {
					continue;
				}
				lent.add(k);
				Object.defineProperty(g, k, {
					configurable: true,
					enumerable: false,
					get: () => v,
					set: (x) => {
						lent.delete(k);
						Object.defineProperty(g, k, {
							configurable: true,
							writable: true,
							enumerable: true,
							value: x,
						});
					},
				});
			}
		return () => {
			for (const k of lent) delete g[k];
		};
	};
	// The names the page replaces with its own version: a Node world has Node's.
	R.nodeOwn = () => {
		for (const [k, d] of outer)
			if (k === "URL" || k === "AbortController")
				Object.defineProperty(g, k, d);
	};
	g.__clockLater = true;
	g.__realTime = !!R.config.testEnvironmentOptions?.realTime;
	g.__nodeToo = false;
	g.__jsdom = host.jsdomVersion(true);
	if (g.__jsdom < 27) host.loadOldStyles(proc.env.OLD_STYLES ?? "");
	g.__fixedLanguage =
		!!process.versions.bun &&
		require("bun:jsc").numberOfDFGCompiles(() => {}) === 1_000_000;
	g.performance = host.ownPerf();
	// jsdom has a getter here, which a test can spy on.
	{
		const at = g.performance.timeOrigin;
		Object.defineProperty(g.performance, "timeOrigin", {
			get: () => at,
			configurable: true,
			enumerable: true,
		});
	}
	// A compiled program locks the built-in objects; tests spy on some of them, so those get a copy that can change.
	R.unlock();
	host.lendHttp(g);
	const File_ = host.PageFile;
	// The page starts with the language itself and what Jest's page is lent from Node, nothing else.
	const lent = new Set([
		...host.lent,
		..."console global globalThis Bun __R __H __M __list __r __E __dp __skin __clockLater __url __userAgent __realTime __nodeToo __fixedLanguage __jsdom __http __oldCss __oldColor __oldPart __oldWhole __modifiers WebAssembly gc escape unescape eval isFinite isNaN parseFloat parseInt decodeURI decodeURIComponent encodeURI encodeURIComponent undefined NaN Infinity Object Function Array Number Boolean String Symbol Date Promise RegExp Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError SuppressedError DisposableStack AsyncDisposableStack JSON Math Intl ArrayBuffer SharedArrayBuffer Atomics DataView Map BigInt Set Iterator WeakMap WeakSet WeakRef FinalizationRegistry Proxy Reflect Temporal Uint8Array Int8Array Uint16Array Int16Array Uint32Array Int32Array Float16Array Float32Array Float64Array Uint8ClampedArray BigUint64Array BigInt64Array".split(
			" ",
		),
	]);
	/*@rec:lend*/
	R.lentNames = [...lent];
	for (const k of Object.getOwnPropertyNames(g))
		if (!lent.has(k) || !isKnown(k))
			try {
				delete g[k];
			} catch {}
	g.File = File_;
	if (
		process.versions.bun &&
		!Object.getOwnPropertyDescriptor(Blob.prototype, "lastModified")?.set
	)
		g.Blob = host.PageBlob;
	load();
	common();
	// Node's own getters for some names (performance, Buffer, localStorage) remember what is assigned to them: putting the getter
	// back after a test file would not undo that. So they become plain values.
	for (const [k, d] of outer) {
		const n = Object.getOwnPropertyDescriptor(g, k);
		if (d.set && n?.set === d.set && !SKIP.has(k))
			Object.defineProperty(g, k, {
				value: g[k],
				writable: true,
				configurable: true,
				enumerable: n.enumerable,
			});
	}
	page.add = g.addEventListener;
	page.remove = g.removeEventListener;
	const all = () =>
		new Map(
			Reflect.ownKeys(g)
				.filter((k) => !SKIP.has(k))
				.map((k) => [k, Object.getOwnPropertyDescriptor(g, k)]),
		);
	page.had = all();
	g.__startClock(); /*@rec:clock*/
	page.clock = [...all()].filter(
		([k, d]) => d.value !== page.had.get(k)?.value && k !== "__startClock",
	);
	page.had.set("__startClock", {
		value: () => {
			for (const [k, d] of page.clock) Object.defineProperty(g, k, d);
		},
		configurable: true,
		writable: true,
	});
	Object.defineProperty(g, "__startClock", page.had.get("__startClock"));
	for (const [k, d] of page.clock)
		if (page.had.has(k)) Object.defineProperty(g, k, page.had.get(k));
		else page.had.set(k, d);
	// What the clock puts in place is the same for every file, its Date above all: a test can change that too.
	page.own = new Map(
		page.clock
			.map(([, d]) => d.value)
			.filter(isThing)
			.map((o) => [o, propsOf(o)]),
	);
	g.__fresh();
};
const isThing = (o) =>
		o !== null && (typeof o === "object" || typeof o === "function"),
	propsOf = (o) =>
		new Map(
			Reflect.ownKeys(o).map((k) => [k, Object.getOwnPropertyDescriptor(o, k)]),
		);
const SKIP = new Set(["__R", "Bun", "webkit", "process", "__http"]);
// Each test file gets its own `process`, as in Jest. A compiled program does not let the global one be replaced, so files are handed theirs by name.
let ownProcess;
R.pid = (pid) => {
	proc.pid = pid;
	if (ownProcess) ownProcess.pid = pid;
};
const common = () => {
	const f = { Symbol: g.Symbol, Date: g.Date };
	try {
		g.process = proc;
	} catch {}
	installCommonGlobals(f, R.config.globals);
	ownProcess = f.process; /*@rec:common*/
	try {
		g.process = f.process;
	} catch {}
	for (const k of Reflect.ownKeys(f))
		if (k !== "Symbol" && k !== "Date" && k !== "process")
			Object.defineProperty(g, k, {
				value: f[k],
				writable: true,
				configurable: true,
				enumerable: Object.getOwnPropertyDescriptor(f, k).enumerable,
			});
	if (proc.env.COPIES) workerId(ownProcess.env);
};
// In a copy the worker's number is the place its tests run in, and `env` above was made before that was known. A file that asks while it is being loaded waits for its
// place first (R.go). A set-up that asks cannot be shared between copies, and a package that asks as it loads is not kept: both would hold on to another worker's number.
const workerId = (env) =>
	Object.defineProperty(env, "JEST_WORKER_ID", {
		configurable: true,
		enumerable: true,
		get: () => {
			R.reads?.add("JEST_WORKER_ID");
			touch("reads the worker id");
			R.go?.();
			return proc.env.JEST_WORKER_ID;
		},
		set: (value) =>
			Object.defineProperty(env, "JEST_WORKER_ID", {
				configurable: true,
				enumerable: true,
				writable: true,
				value: String(value),
			}),
	});
R.unlock = () => {
	const locked = (o, k) => {
		const d = Object.getOwnPropertyDescriptor(o, k);
		return (
			!d.writable ||
			Object.isFrozen(o) ||
			(() => {
				try {
					Object.defineProperty(o, k, d);
					o[k] = o[k];
					return false;
				} catch {
					return true;
				}
			})()
		);
	};
	const RD = g.Date;
	if (locked(RD, "now")) {
		const F = function Date(...a) {
			return new.target
				? Reflect.construct(RD, a, new.target === F ? RD : new.target)
				: RD();
		};
		F.prototype = RD.prototype;
		for (const k of ["now", "parse", "UTC"])
			Object.defineProperty(F, k, {
				configurable: true,
				writable: true,
				value: RD[k],
			});
		Object.defineProperty(F, "length", { value: 7 });
		g.Date = F;
	}
	const RI = g.Intl;
	if (locked(RI, "DateTimeFormat")) {
		const I = Object.create(Object.getPrototypeOf(RI));
		for (const k of Reflect.ownKeys(RI)) {
			const d = Object.getOwnPropertyDescriptor(RI, k);
			if (typeof d.value === "function" && d.value.prototype) {
				const C = d.value,
					P = Object.create(C.prototype);
				for (const n of Reflect.ownKeys(C.prototype))
					if (n !== "constructor")
						Object.defineProperty(P, n, {
							...Object.getOwnPropertyDescriptor(C.prototype, n),
							configurable: true,
							...("value" in Object.getOwnPropertyDescriptor(C.prototype, n)
								? { writable: true }
								: {}),
						});
				const N = {
					[k]: function (...a) {
						return Reflect.construct(C, a, new.target ?? N);
					},
				}[k];
				N.prototype = P;
				Object.defineProperty(P, "constructor", {
					value: N,
					writable: true,
					configurable: true,
				});
				if (C.supportedLocalesOf)
					N.supportedLocalesOf = C.supportedLocalesOf.bind(C);
				Object.defineProperty(I, k, {
					value: N,
					writable: true,
					configurable: true,
				});
			} else
				Object.defineProperty(I, k, {
					...d,
					configurable: true,
					...("value" in d ? { writable: true } : {}),
				});
		}
		Object.defineProperty(g, "Intl", {
			value: I,
			writable: true,
			configurable: true,
		});
	}
};
const wipe = () => {
	if (other) return; // each file has a process state of its own
	g.__fresh();
	// A file that spied on the clock's start and restored it can leave it gone.
	if (g.performance && !Object.hasOwn(g.performance, "timeOrigin")) {
		const at = real.origin;
		Object.defineProperty(g.performance, "timeOrigin", {
			get: () => at,
			configurable: true,
			enumerable: true,
		});
	}
	for (const k of Reflect.ownKeys(g)) {
		if (SKIP.has(k)) continue;
		const d = page.had.get(k);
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
		const n = Object.getOwnPropertyDescriptor(g, k);
		if (n.value !== d.value || n.get !== d.get || n.set !== d.set)
			try {
				Object.defineProperty(g, k, d);
			} catch {
				try {
					g[k] = d.value;
				} catch {}
			}
	}
	for (const [k, d] of page.had)
		if (!Object.hasOwn(g, k)) Object.defineProperty(g, k, d);
	for (const [o, had] of page.own) {
		for (const k of Reflect.ownKeys(o))
			if (!had.has(k))
				try {
					delete o[k];
				} catch {}
		for (const [k, d] of had) {
			const n = Object.getOwnPropertyDescriptor(o, k);
			if (!n || n.value !== d.value || n.get !== d.get || n.set !== d.set)
				try {
					Object.defineProperty(o, k, d);
				} catch {}
		}
	}
};
let keysWere, plain, changed, effects;
const mark = (before, protos) => {
	const names = (plain ??= [...page.had]
		.filter(([, d]) => "value" in d)
		.map(([k]) => k)
		.filter((k) => !WATCHED.includes(k)));
	const now = {
		size: Reflect.ownKeys(g).length,
		keys: null,
		page: g.__marks(),
		put: g.__put().length,
		values: names.map((k) => g[k]),
		protos: protos ? g.__sizes() : 0,
	};
	if (!before) {
		now.keys =
			keysWere?.length === now.size
				? keysWere
				: (keysWere = Reflect.ownKeys(g));
		return now;
	}
	changed =
		now.size < before.size
			? "removed name"
			: now.page !== before.page
				? "the page"
				: now.protos !== before.protos
					? "a class"
					: names.find((_, i) => !Object.is(now.values[i], before.values[i]));
	const had2 = now.size !== before.size && new Set(before.keys);
	effects = {
		names: had2
			? Reflect.ownKeys(g)
					.filter((k) => !had2.has(k))
					.map((k) => [k, Object.getOwnPropertyDescriptor(g, k)])
			: [],
		put: g
			.__put()
			.slice(before.put)
			.filter((p) => p[0]),
	};
	return !!changed;
};
const replay = (fx) => {
	for (const [k, d] of fx.names)
		if (!Object.hasOwn(g, k))
			try {
				Object.defineProperty(g, k, d);
			} catch {}
	for (const [t, type, fn, o] of fx.put) t.addEventListener(type, fn, o);
};

// ---------- modules
class Module {
	constructor(m, from) {
		this.children = [];
		this.exports = {};
		this.filename = this.id = m.path;
		this.path = m.dir;
		this.isPreloading = this.loaded = false;
		this.require = m.require;
		this._f = from;
	}
	get parent() {
		return (this._f && reg.get(this._f)) || null;
	}
	get paths() {
		return [];
	}
	get main() {
		return main;
	}
}
const kept = new Map(),
	users = new Map(),
	never = new Set(),
	restart = new Map(),
	settled = new Set();
// A test file may give a package a setting; it sits inside the package, so the package is loaded anew for the next file (as src/jest/runtime.ts).
const family = (p) => /.*\/node_modules\/(@[^/]+\/|[^/]+\/)/.exec(p)?.[1];
const renew = () => {
	for (const m of settled) {
		const name = family(m.path),
			todo = [m],
			seen = new Set(todo);
		while (todo.length)
			for (const d of kept.get(todo.pop())?.deps ?? [])
				if (!seen.has(d) && family(d.path) === name) {
					seen.add(d);
					todo.push(d);
				}
		for (const f of seen) {
			drop(f);
			kept.delete(f);
			restart.delete(f);
		}
	}
	settled.clear();
};
const sets = (m) => {
	for (const n of m.settings) {
		let l;
		try {
			l = link(m, n);
		} catch {
			continue;
		}
		if (typeof l === "string") continue;
		const t = R.mods[typeof l === "number" ? l : l[0]];
		if (t.pkg) settled.add(t);
	}
};
// once: this process state is for one test file only, so nothing has to be noted for the files after it.
let once = false;
let reg = new Map(),
	iso = null,
	mocks = new Map(),
	mockReg = new Map(),
	isoMocks = null,
	mocked = [],
	barred = new Set(),
	adopted = new Set(),
	stack = [],
	keep = true,
	main = null,
	file = null,
	on = false,
	faked = false,
	mocker,
	legacy,
	modern,
	timers;
const drop = (m) => {
	const todo = [m],
		seen = new Set(todo);
	while (todo.length)
		for (const u of users.get(todo.pop()) ?? [])
			if (!seen.has(u)) {
				seen.add(u);
				kept.delete(u);
				todo.push(u);
			}
};
const touch = (why, always = true) => {
	if (why === "document.body") return;
	const f = stack[stack.length - 1];
	if (f) {
		f.bad ||= why;
		f.always ||= always;
	}
};
const missing = (name, from) => {
	const e = new Error(`Cannot find module '${name}' from '${from.path}'`);
	e.code = "MODULE_NOT_FOUND";
	return e;
};
const cacheView = new Proxy(Object.create(null), {
	get: (_, k) => {
		const m = R.byPath.get(k);
		return m && (iso ?? reg).get(m);
	},
	has: (_, k) => {
		const m = R.byPath.get(k);
		return !!m && (iso ?? reg).has(m);
	},
	ownKeys: () => [...(iso ?? reg).keys()].map((m) => m.path),
	getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
	set: () => true,
	deleteProperty: () => true,
});
// A link is [module number, number of its __mocks__ file or -1, 1 when that one is used without being asked], or the name of a built-in module.
// Modules that code outside the packages has asked for: the only ones a test can put something else into.
const exposed = new Set();
const link = (m, name) => {
	const o = m.other?.[R.cond]?.[name],
		l = o === undefined ? m.links[name] : o;
	if (l === null) throw missing(name, m);
	if (l === undefined) {
		const c = typeof name === "string" && name.replace(/^node:/, "");
		if (c in R.core || c === "timers") return c;
		if (typeof name === "string") {
			try {
				const at = require("node:module").createRequire(m.path).resolve(name),
					t = R.byPath.get(at) ?? fromDisk(at);
				if (t) {
					learn(m, name, at);
					return (m.links[name] = t.id);
				}
			} catch {}
		}
		throw missing(name, m);
	}
	return l;
};
// A name that was not known when the program was built (a computed require) is looked up on disk, by every file anew: 1 ms. What was looked up is written down, and the
// parent of the next run looks the same names up again itself, before its copies are made. Only packages' own modules: no test writes those.
const learned = () => proc.env.WARM?.replace(/warm\.json$/, "looked-up.txt");
const learn = (m, name, at) => {
	const to = learned();
	if (
		to &&
		at.includes("/node_modules/") &&
		R.byPath.get(at) &&
		R.byPath.get(m.path) === m
	)
		try {
			fs.appendFileSync(to, JSON.stringify([m.path, name]) + "\n");
		} catch {}
};
const lookUp = () => {
	try {
		const to = learned(),
			lines = fs.readFileSync(to, "utf8").split("\n").filter(Boolean),
			once = new Set(lines);
		if (once.size < lines.length)
			fs.writeFileSync(to, [...once].join("\n") + "\n");
		for (const line of once)
			try {
				const [p, name] = JSON.parse(line),
					m = R.byPath.get(p);
				if (m) link(m, name);
			} catch {}
	} catch {}
};
const fromDisk = (path) => {
	if (!/\.(c?js|json)$/.test(path)) return null;
	const source = fs.readFileSync(path, "utf8").replace(/^#![^\n]*/, ""),
		id = R.mods.length,
		json = path.endsWith(".json");
	R.def(
		id,
		path,
		path.includes("/node_modules/") ? 1 : 0,
		{},
		json
			? null
			: new Function(
					"module",
					"exports",
					"require",
					"__dirname",
					"__filename",
					"global",
					"jest",
					"process",
					source,
				),
	);
	if (json) R.mods[id].json = source;
	return R.mods[id];
};
// Which module a `require` belongs to. A Map, not a WeakMap: every module stays with its require for as long as this process lives, and each clean-up
// of the memory walks through a whole WeakMap (13,000 modules in Sentry: 1.2% of the suite's time).
const ofRequire = new Map();
const makeRequire = (m) => {
	const q = (name) => {
		const l = typeof name === "number" ? name : link(m, name);
		return typeof l === "number"
			? (mocks.size && manual.has(R.mods[l]) ? get : want)(R.mods[l], m)
			: typeof l === "string"
				? core(l, m)
				: l[2] && mocks.size && l[1] !== l[0] && mocks.get(R.mods[l[1]])
					? mockOf(R.mods[l[1]], null, m)
					: (mocks.has(R.mods[l[0]]) ? mocks.get(R.mods[l[0]]) !== false : l[2])
						? mockOf(R.mods[l[0]], l, m)
						: get(R.mods[l[0]], m);
	};
	ofRequire.set(q, m);
	q.extensions = Object.create(null);
	q.cache = cacheView;
	q.resolve = (name) => {
		const l = link(m, name);
		return typeof l === "string"
			? l
			: R.mods[typeof l === "number" ? l : l[0]].path;
	};
	q.resolve.paths = () => [];
	Object.defineProperty(q, "main", { get: () => main, enumerable: true });
	return q;
};
const want = (t, m) =>
	mocks.size && mocks.get(t) ? mockOf(t, null, m) : get(t, m);
const timersMod = { ...require("node:timers") };
// An import put off to its first use (lazy.ts). Only a package that has been seen to load without changing anything (it could be kept for the next
// file) is put off, and only while nothing it loads is mocked. It is then loaded into the registry that was there where the import stands.
const quiet0 = new Set(),
	inside = new Map();
let pending = [];
const reach = (t) => {
	let s = inside.get(t);
	if (!s) {
		s = new Set([t]);
		for (const m of s) for (const d of kept.get(m)?.deps ?? []) s.add(d);
		inside.set(t, s);
	}
	return s;
};
const seen = new Map();
const nowMocked = (t) => {
	if (!mocks.size) return false;
	const w = seen.get(t);
	if (w && w.of === mocks && w.size === mocks.size) return w.yes;
	let yes = false;
	for (const d of reach(t))
		if (mocks.has(d)) {
			yes = true;
			break;
		}
	seen.set(t, { of: mocks, size: mocks.size, yes });
	return yes;
};
R.lazy = (require, name, init) => {
	const m = ofRequire.get(require),
		l = typeof name === "number" ? name : m && link(m, name),
		t =
			typeof l === "number"
				? R.mods[l]
				: Array.isArray(l) && !l[2]
					? R.mods[l[0]]
					: null;
	// (A name whose module was known when the program was built comes as a number: nothing to look up, here or in `require`.)
	if (typeof l === "number") name = l;
	if (!t || !quiet0.has(t) || nowMocked(t)) {
		const v = init(require(name));
		if (t && kept.has(t)) quiet0.add(t);
		return () => v;
	}
	// The registry is held weakly: a function of an old copy that stays reachable (a listener on the page) must not keep all the other modules of that
	// copy with it. What was loaded late is remembered beside it, so that two importers in one registry still get the same package.
	const at = iso ?? reg;
	let home = homes.get(at);
	if (!home) homes.set(at, (home = new Map()));
	const r = new WeakRef(reg),
		i = iso && new WeakRef(iso),
		mr = new WeakRef(mockReg),
		im = isoMocks && new WeakRef(isoMocks);
	let v,
		done = false;
	// What is remembered beside the registry is what require gave; each importer wraps it in its own way.
	const get = () => {
		if (done) return v;
		if (home.has(t)) {
			done = true;
			return (v = init(home.get(t)));
		}
		const a = reg,
			b = iso,
			c = mockReg,
			e = isoMocks;
		reg = r.deref() ?? new Map();
		iso = i ? (i.deref() ?? new Map()) : null;
		mockReg = mr.deref() ?? new Map();
		isoMocks = im ? (im.deref() ?? new Map()) : null;
		try {
			const raw = require(name);
			home.set(t, raw);
			v = init(raw);
			done = true;
			return v;
		} finally {
			reg = a;
			iso = b;
			mockReg = c;
			isoMocks = e;
		}
	};
	pending.push([t, new WeakRef(get)]);
	return get;
};
const homes = new WeakMap();
// For packages built with esbuild (core/flat.ts). `gives`: the inner object's getters, which can't change, on the object that is handed out. `arrow`: the getter
// of another object's name, if it is an arrow function (it doesn't ask who reads) and can't change. `names`: a copy of a module that is only read by these names
// is the module itself, if it has them all of its own: each name of the copy would read the module's own at every use.
const define = Object.defineProperty,
	ownNames = Object.getOwnPropertyNames,
	ownDesc = Object.getOwnPropertyDescriptor,
	has = Function.prototype.call.bind(Object.prototype.hasOwnProperty),
	toText = Function.prototype.call.bind(Function.prototype.toString);
R.gives = (to, from) => {
	for (const k of ownNames(from)) define(to, k, ownDesc(from, k));
	return to;
};
R.arrow = (d) => {
	const f = d?.get;
	return f && !d.configurable && toText(f).startsWith("() => ") ? f : undefined;
};
R.names = (toESM, mod, node, names) =>
	((typeof mod === "object" && mod !== null) || typeof mod === "function") &&
	names.every((n) => has(mod, n))
		? mod
		: toESM(mod, node);
const core = (n, m) => {
	if (mocks.size && coreMods.has(n) && mocks.get(coreMods.get(n)))
		return requireMock(coreMods.get(n), null, m);
	return actualCore(n, m);
};
const actualCore = (n, m) => {
	if (n === "timers") return timersMod;
	if (n === "@@jest") {
		touch("uses jest");
		const o = { jest: jestFor(m) };
		for (const k of [
			"afterAll",
			"afterEach",
			"beforeAll",
			"beforeEach",
			"describe",
			"expect",
			"fdescribe",
			"fit",
			"it",
			"test",
			"xdescribe",
			"xit",
			"xtest",
		])
			o[k] = g[k];
		return o;
	}
	if (n === "module") touch("node:module");
	if (n === "process") return ownProcess;
	if (!R.core[n]) R.core[n] = () => require(n);
	return R.core[n]();
};
const mockOf = (t, l, m) => {
	const v = requireMock(t, l, m),
		f = stack[stack.length - 1];
	if (f) {
		const r = reg.get(t) ?? kept.get(t)?.m;
		if (r && r.exports === v) f.deps.add(t);
		else touch("mock: " + t.path, false);
	}
	return v;
};
const requireMock = (t, l, m) => {
	const rs = isoMocks ?? mockReg;
	if (rs.has(t)) return rs.get(t);
	if (mockReg.has(t)) return mockReg.get(t);
	const f = mocks.get(t);
	if (typeof f === "function") {
		const v = f();
		rs.set(t, v);
		return v;
	}
	const man = l?.[1] ?? manual.get(t);
	let v;
	if (man !== undefined && man >= 0) v = get(R.mods[man], m);
	else v = auto(t, m);
	rs.set(t, v);
	return v;
};
const metas = new Map(),
	manual = new Map();
// Jest's old fake timers are mocks, and a mock remembers the arguments of every call until its file ends. A callback given to
// setTimeout or setImmediate, or what process.nextTick is to hand it, so keeps alive all it can reach: in React's own suite a whole
// React and a window per test, 450 MB for one file. Here the timers' record holds a function or an object only as long as something
// else does too. A test that reads one from the record after that gets one of these two in its place.
const gone = () => {
	throw new Error(
		"This callback was given to a fake timer, has run, and nothing else kept it: it is no longer there to call.",
	);
};
// A plain object or a list stays: a test may compare it by its content, `expect(setTimeout).toHaveBeenCalledWith(f, 100, { a: 1 })`, and nothing else holds it.
const byContent = (o) => {
	if (Array.isArray(o)) return true;
	const p = Object.getPrototypeOf(o);
	return p === null || Object.getPrototypeOf(p) === null;
};
const goneObject = Object.freeze({
	"given to a fake timer, has run, and nothing else kept it": true,
});
const lightPush = function (...calls) {
	for (const args of calls) {
		const kept = args.slice();
		args.forEach((a, i) => {
			if (
				typeof a !== "function" &&
				(typeof a !== "object" || a === null || byContent(a))
			)
				return;
			const held = new WeakRef(a),
				instead = typeof a === "function" ? gone : goneObject;
			Object.defineProperty(kept, i, {
				get: () => held.deref() ?? instead,
				enumerable: true,
				configurable: true,
			});
		});
		this[this.length] = kept;
	}
	return this.length;
};
const timerMock = (mocker) => {
	const timers = new WeakSet(),
		ensure = mocker._ensureMockState,
		light = (state) => {
			Object.defineProperty(state.calls, "push", {
				value: lightPush,
				writable: true,
				configurable: true,
			});
			return state;
		};
	mocker._ensureMockState = function (f) {
		const fresh = !this._mockState.has(f),
			state = ensure.call(this, f);
		return fresh && timers.has(f) ? light(state) : state;
	};
	return (does) => {
		const f = mocker.fn(does);
		timers.add(f);
		light(mocker._ensureMockState(f));
		return f;
	};
};
const auto = (t, m) => onMock.reduce((v, f) => f(t.path, v), made(t, m));
const made = (t, m) => {
	if (t.core)
		return mocker.generateFromMetadata(
			mocker.getMetadata(actualCore(t.core, m)) ?? {},
		);
	if (!metas.has(t)) {
		const a = reg,
			b = mockReg,
			was = adopted;
		adopted = new Set(was);
		reg = new Map();
		mockReg = new Map();
		try {
			metas.set(t, mocker.getMetadata(get(t, m)) ?? {});
		} finally {
			reg = a;
			mockReg = b;
			adopted = was;
		}
	}
	return mocker.generateFromMetadata(metas.get(t));
};
const get = (m, from) => {
	const rs = iso ?? reg,
		f = stack[stack.length - 1],
		had =
			rs.get(m) ??
			(iso && reg.get(m) && m.pkg && /\/react\//.test(m.path)
				? reg.get(m)
				: undefined);
	if (had) {
		if (f) {
			f.deps.add(m);
			if (had.loaded && kept.get(m)?.m !== had) {
				f.bad ||= "uses " + short(m.path);
				f.always ||= never.has(m);
			}
		}
		return had.exports;
	}
	if (keep && !iso && kept.has(m) && !isBarred(m)) {
		adopt(m);
		if (f) f.deps.add(m);
		return kept.get(m).m.exports;
	}
	return run(m, from, rs, f);
};
// A module's exports born with the names it always gives them (core/born.ts). BORN_CHECK=1: born empty as ever, and after the module ran its own names
// are compared with the list; BORN_CHECK=/file also writes a line for each module compared.
const CHECK = proc.env.BORN_CHECK;
const born = (m, mod) => {
	if (!CHECK) mod.exports = m.born(ownProcess);
};
const check = (m, mod) => {
	const want = Object.keys(m.born(ownProcess)),
		got = Object.keys(mod.exports),
		plain = got.every((k) => {
			const d = Object.getOwnPropertyDescriptor(mod.exports, k);
			return d.writable && d.configurable;
		});
	const bad = !plain || want.join() !== got.slice(0, want.length).join(),
		line = bad
			? `BORN differs ${m.path}: list ${want.join()} | made ${got.join()}${plain ? "" : " (not plain data)"}\n`
			: `BORN same ${m.path} ${got.length}\n`;
	if (bad) proc.stderr.write(line);
	if (CHECK.startsWith("/")) fs.appendFileSync(CHECK, line);
};
const run = (m, from, rs, f) => {
	if (once) {
		const mod = new Module(m, from);
		rs.set(m, mod);
		if (m.born) born(m, mod);
		try {
			main ??= m === file ? mod : null;
			if (m.json !== undefined) mod.exports = JSON.parse(m.json);
			else
				m.fn.call(
					mod.exports,
					mod,
					mod.exports,
					m.require,
					m.dir,
					m.path,
					g,
					m.jest ? jestFor(m) : undefined,
					ownProcess,
				);
			mod.loaded = true;
			if (CHECK && m.born) check(m, mod);
		} catch (e) {
			rs.delete(m);
			throw e;
		}
		return mod.exports;
	}
	const mod = new Module(m, from),
		pkg = keep && m.pkg && !iso;
	if (STATS) STATS.ran++;
	if (m.born) born(m, mod);
	if (m.pkg && (stack.length === 0 || !stack[stack.length - 1].pkg))
		exposed.add(m);
	rs.set(m, mod);
	const frame = {
		pkg: m.pkg,
		path: m.path,
		deps: new Set(),
		bad: "",
		always: false,
	};
	stack.push(frame);
	const before =
		pkg && !never.has(m) && !calm?.has(m) ? mark(null, m.protos) : null;
	if (never.has(m)) {
		frame.bad = "known";
		frame.always = true;
	}
	try {
		main ??= m === file ? mod : null;
		if (m.json !== undefined) mod.exports = JSON.parse(m.json);
		else
			m.fn.call(
				mod.exports,
				mod,
				mod.exports,
				m.require,
				m.dir,
				m.path,
				g,
				m.jest ? (pkg ? watched(m) : jestFor(m)) : undefined,
				ownProcess,
			);
		mod.loaded = true;
		if (CHECK && m.born) check(m, mod);
	} catch (e) {
		rs.delete(m);
		frame.bad ||= "threw";
		throw e;
	} finally {
		stack.pop();
		if (m.settings && keep) sets(m);
		if (before && !frame.bad && mark(before, m.protos)) {
			frame.bad = "changes a global: " + String(changed);
			frame.always = true;
		}
		if (!pkg) {
			frame.bad ||= "own file";
			frame.always = true;
		}
		if (f) {
			f.deps.add(m);
			if (frame.bad) {
				f.bad ||= pkg ? "uses " + short(m.path) : frame.bad;
				f.always ||= frame.always;
			}
		}
		if (pkg && mod.loaded) {
			if (!frame.bad && !kept.has(m))
				keep_(m, mod, frame.deps, before && effects);
			else if (frame.bad) {
				if (STATS && frame.bad !== "known") why(m.path, frame.bad);
				if (frame.always) never.add(m);
				if (!kept.has(m)) drop(m);
			}
		}
	}
	return mod.exports;
};
const why = (p, w) => {
	if (STATS) {
		const k = short(p) + " <- " + w;
		STATS.why[k] = (STATS.why[k] ?? 0) + 1;
	}
};
const watched = (m) =>
	new Proxy(
		{},
		{
			get: (_, k) => {
				touch("uses jest");
				return jestFor(m)[k];
			},
			has: (_, k) => k in jestFor(m),
		},
	);
// (A process that is for one test file only puts no package back, so it needs no picture of one.)
const UNSEEN = { keys: null, shape: [] };
const shape = (e) =>
	!e || (typeof e !== "object" && typeof e !== "function")
		? { keys: null, shape: [] }
		: {
				keys: Object.isExtensible(e) ? new Set(Reflect.ownKeys(e)) : null,
				shape: Object.entries(Object.getOwnPropertyDescriptors(e)).filter(
					([, d]) => "value" in d && d.writable,
				),
			};
const keep_ = (m, mod, deps, fx) => {
	if (STATS) STATS.kept++;
	const e = mod.exports;
	const again =
		e && typeof e === "object"
			? Object.getOwnPropertyDescriptor(e, "__restart")?.value
			: undefined;
	if (again) restart.set(m, again);
	kept.set(m, {
		...(R.once ? UNSEEN : shape(e)),
		frames: m.frames,
		m: mod,
		deps: [...deps],
		e,
		fx: fx && (fx.names.length || fx.put.length) ? fx : null,
	});
	for (const d of deps) {
		const k = kept.get(d);
		if (k?.keys && Reflect.ownKeys(k.e).length !== k.keys.size)
			Object.assign(k, shape(k.e));
	}
	adopted.add(m);
	for (const d of deps) {
		let u = users.get(d);
		if (!u) users.set(d, (u = new Set()));
		u.add(m);
	}
};
const putBack = () => {
	for (const m of adopted) {
		if (!exposed.has(m)) continue;
		const k = kept.get(m);
		if (!k) continue;
		if (k.keys)
			for (const n of Reflect.ownKeys(k.e))
				if (!k.keys.has(n))
					try {
						delete k.e[n];
					} catch {}
		if (k.m.exports !== k.e)
			try {
				k.m.exports = k.e;
			} catch {}
		for (const [n, d] of k.shape)
			if (!Object.is(k.e[n], d.value))
				try {
					Object.defineProperty(k.e, n, d);
				} catch {}
	}
};
const adopt = (m) => {
	const todo = [m];
	while (todo.length) {
		const q = todo.pop();
		if (reg.has(q)) continue;
		const k = kept.get(q);
		if (!k) continue;
		if (STATS) STATS.adopted++;
		reg.set(q, k.m);
		adopted.add(q);
		if (k.fx) replay(k.fx);
		for (const d of k.deps) if (!reg.has(d)) todo.push(d);
	}
};
const isBarred = (m) => {
	for (const { m: d, factory } of mocked.splice(0)) {
		if (
			factory &&
			/^\s*\(\s*\)\s*=>\s*[\w$]+\s*$/.test(
				Function.prototype.toString.call(factory),
			)
		) {
			let v;
			try {
				v = factory();
			} catch {}
			const r = reg.get(d) ?? kept.get(d)?.m;
			if (v !== undefined && r?.exports === v) continue;
		}
		const todo = [d],
			seen = new Set();
		while (todo.length)
			for (const u of users.get(todo.pop()) ?? [])
				if (!seen.has(u)) {
					seen.add(u);
					if (!adopted.has(u)) barred.add(u);
					todo.push(u);
				}
	}
	return barred.has(m);
};
const byStack = (fn) => {
	if (stack.length) return "";
	return "";
};

// ---------- the jest object, one per file that asks
const T = Symbol.for("TEST_TIMEOUT_SYMBOL"),
	RT = Symbol.for("RETRY_TIMES");
// A built-in module a test mocks gets a stand-in record, so it can be mocked like any other.
const coreMods = new Map(),
	coreMod = (n) =>
		coreMods.get(n) ?? coreMods.set(n, { path: n, core: n, pkg: false }).get(n);
const target = (m, name) => {
	const l = link(m, name);
	if (typeof l === "string") return [coreMod(l), undefined];
	return [
		R.mods[typeof l === "number" ? l : l[0]],
		typeof l === "number" ? undefined : l,
	];
};
const restoreAll = () => mocker.restoreAllMocks(),
	clearAll = () => mocker.clearAllMocks();
const isolate = (fn, wait) => {
	const a = iso,
		b = isoMocks;
	iso = new Map();
	isoMocks = new Map();
	const end = () => {
		iso = a;
		isoMocks = b;
	};
	let r;
	try {
		r = fn();
	} catch (e) {
		end();
		throw e;
	}
	if (wait) return Promise.resolve(r).finally(end);
	end();
};
const resetModules = () => {
	iso = isoMocks = null;
	reg = new Map();
	mockReg = new Map();
	keep = false;
	mocker.clearMocksOnScope?.(g);
	legacy.clearAllTimers();
};
const cannot = (what) => () => {
	throw new Error(`jest.${what}() is not supported by this runner yet.`);
};
let onMock = []; // jest.onGenerateMock
// Jest's two calls that legacy timers do not have. (The library's `getRealSystemTime` reads the global `Date`, which here is the faked one.)
const asModern = (call) => {
	if (timers !== modern)
		throw new TypeError(
			`\`jest.${call}()\` is not available when using legacy fake timers.`,
		);
	return modern;
};
const jestFor = (m) => {
	if (m.jestObj?.mocker === mocker) return m.jestObj.j;
	const set = (name, factory) => {
		const [t, l] = target(m, name);
		if (pending.length)
			for (const [p, w] of pending) if (reach(p).has(t)) w.deref()?.();
		mocks.set(t, factory ?? true);
		if (l && l[1] >= 0) manual.set(t, l[1]);
		mocked.push({ m: t, factory });
		return j;
	};
	const j = {
		fn: mocker.fn.bind(mocker),
		spyOn: mocker.spyOn.bind(mocker),
		mocked: mocker.mocked.bind(mocker),
		replaceProperty: mocker.replaceProperty.bind(mocker),
		isMockFunction: mocker.isMockFunction,
		mock: set,
		doMock: set,
		setMock: (n, v) => set(n, () => v),
		unmock: (n) => {
			mocks.set(target(m, n)[0], false);
			return j;
		},
		requireActual: (n) => {
			const l = link(m, n);
			return typeof l === "string"
				? actualCore(l, m)
				: get(R.mods[typeof l === "number" ? l : l[0]], m);
		},
		requireMock: (n) => {
			const [t, l] = target(m, n);
			return requireMock(t, l, m);
		},
		createMockFromModule: (n) => auto(target(m, n)[0], m),
		clearAllMocks: () => (clearAll(), j),
		resetAllMocks: () => (mocker.resetAllMocks(), j),
		restoreAllMocks: () => (restoreAll(), j),
		resetModules: () => (resetModules(), j),
		isolateModules: (f) => (isolate(f, false), j),
		isolateModulesAsync: (f) => isolate(f, true),
		useFakeTimers: (c) => {
			timers =
				(c?.legacyFakeTimers ?? R.config.fakeTimers?.legacyFakeTimers)
					? legacy
					: modern;
			faked = true;
			timers.useFakeTimers({ ...c });
			return j;
		},
		useRealTimers: () => {
			timers.useRealTimers();
			return j;
		},
		setSystemTime: (n) => asModern("setSystemTime").setSystemTime(n),
		getRealSystemTime: () => (
			asModern("getRealSystemTime"), /*@rec:realtime*/ real.Date.now()
		),
		setTimeout: (n) => {
			g[T] = n;
			return j;
		},
		retryTimes: (n) => {
			g[RT] = n;
			return j;
		},
		getSeed: () => 1,
		isEnvironmentTornDown: () => !on,
		now: () => timers.now(),
	};
	Object.assign(j, {
		deepUnmock: j.unmock,
		disableAutomock: () => j,
		autoMockOff: () => j,
		onGenerateMock: (f) => {
			onMock.push(f);
			return j;
		},
		setTimerTickMode: (mode) => {
			if (timers !== modern)
				throw new TypeError(
					"`jest.setTimerTickMode()` is not available when using legacy fake timers.",
				);
			modern.setTimerTickMode(mode);
			return j;
		},
	});
	for (const k of [
		"enableAutomock",
		"autoMockOn",
		"unstable_mockModule",
		"unstable_unmockModule",
	])
		j[k] = cannot(k);
	for (const k of [
		"advanceTimersByTime",
		"advanceTimersByTimeAsync",
		"advanceTimersToNextFrame",
		"advanceTimersToNextTimer",
		"advanceTimersToNextTimerAsync",
		"clearAllTimers",
		"getTimerCount",
		"runAllTicks",
		"runAllTimers",
		"runAllTimersAsync",
		"runOnlyPendingTimers",
		"runOnlyPendingTimersAsync",
		"runAllImmediates",
	])
		j[k] = (...a) => timers[k](...a);
	j.dontMock = j.unmock;
	m.jestObj = { mocker, j };
	return j;
};

// ---------- one test file
// Jest writes stack traces through source-map-support: the error's name without Node's code, and no `async` before a frame. React's tests read them.
const traceAsJest = (error, frames) =>
	`${error.name || "Error"}: ${error.message || ""}${frames.map((f) => "\n    at " + String(f).replace(/^async /, "")).join("")}`;
// The same functions as the console Jest gives a test. (Bun's own also has timeStamp, which makes React keep a timeline.)
const quiet = (out) => {
	if (proc.env.CONSOLE) return realConsole;
	const c = {};
	for (const k of "assert clear count countReset debug dir dirxml error group groupCollapsed groupEnd info log table time timeEnd timeLog trace warn".split(
		" ",
	))
		c[k] = () => {};
	return proc.env.SILENT || !out ? c : require("./console.cjs")(c, out, real);
};
const matchers0 = Object.getOwnPropertySymbols(g).find(
		(s) => String(s) === "Symbol($$jest-matchers-object)",
	),
	jestMatchers = { ...g[matchers0]?.matchers },
	serializers = [...getSerializers()],
	stateKeys = new Set(Object.keys(jestExpect.getState()));
const flat = (e) => {
	const x = Array.isArray(e) ? (e[0] ?? e[1]) : e;
	return String(
		x?.stack && !x.stack.includes(x.message)
			? x.message + "\n" + x.stack
			: (x?.stack ?? x?.message ?? x),
	);
};
const doFile = async (path) => {
	let t0 = real.now();
	const out = {
		name: path,
		tests: [],
		error: null,
		load: 0,
		run: 0,
		start: real.Date.now(),
	};
	file = R.byPath.get(path);
	// --bail: once enough files have failed, the rest are not run.
	if (proc.env.BAIL && !R.hold && require("./console.cjs").bailed(proc.env))
		return { name: path, tests: [], error: null, bailed: true };
	// What a set-up learns about "its" file while the fork point is still ahead would be shared by every copy: note it.
	const reads = R.hold ? new Set() : null;
	R.reads = reads;
	const told = (o) => {
		if (!reads) return o;
		const v = o.testPath;
		return Object.defineProperty(o, "testPath", {
			configurable: true,
			enumerable: true,
			get: () => (reads.add("testPath"), v),
			set(x) {
				Object.defineProperty(o, "testPath", {
					configurable: true,
					enumerable: true,
					writable: true,
					value: x,
				});
			},
		});
	};
	pending = [];
	reg = new Map();
	mockReg = new Map();
	mocks = new Map();
	mocked = [];
	barred = new Set();
	adopted = new Set();
	stack = [];
	keep = true;
	main = null;
	faked = false;
	onMock = [];
	iso = isoMocks = null;
	manual.clear();
	if (nodeWorld) fromNode();
	wipe();
	common();
	// The project's settings, with the options its first comment gives the environment.
	const doc = R.docs[path] ?? {},
		asks = doc["jest-environment-options"],
		config = asks
			? {
					...R.config,
					testEnvironmentOptions: {
						...R.config.testEnvironmentOptions,
						...JSON.parse(asks),
					},
				}
			: R.config;
	if (other && asks)
		return {
			...out,
			error:
				"NOT YET: --page makes one window for all files; this one asks for options of its own (@jest-environment-options)",
		};
	g.__open(config.testEnvironmentOptions ?? {});
	g.__realTime = !!config.testEnvironmentOptions?.realTime;
	renew();
	for (const again of restart.values()) again();
	g.Error.stackTraceLimit = 100;
	if (!process.versions.bun) g.Error.prepareStackTrace = traceAsJest;
	const con = quiet(out);
	g.console = con;
	g.__report = (e) => con.error(e);
	let mine = 0;
	const { add, remove } = page,
		onError = (e) => {
			if (!mine && e.error != null) proc.emit("uncaughtException", e.error);
		};
	add.call(g, "error", onError);
	g.addEventListener = function (...a) {
		if (a[0] === "error") mine++;
		return add.apply(this ?? g, a);
	};
	g.removeEventListener = function (...a) {
		if (a[0] === "error") mine--;
		return remove.apply(this ?? g, a);
	};
	mocker = new ModuleMocker(g);
	g.__putFrom(() => (stack.length ? "" : here()));
	g.__keeps = (from) => kept.has(R.byPath.get(caller(from)));
	on = true;
	// The file's environment, as in Jest.
	let env;
	try {
		// A project's own environment is loaded and built with Node's globals in reach, as under Jest; what it sets stays.
		let back = R.outer();
		const was = nodeWorld,
			cond = R.conds[path],
			[world, E, both] = environmentOf(path);
		nodeWorld = world === "node";
		if (nodeWorld || both) {
			back();
			back = undefined;
		}
		// What stays loaded belongs to one kind of world.
		if (was !== nodeWorld || cond !== R.cond) {
			kept.clear();
			users.clear();
			restart.clear();
			never.clear();
		}
		R.cond = cond;
		if (nodeWorld) {
			toNode();
			g.console = con;
		}
		if (both) node();
		if (E)
			env = new E(
				{ projectConfig: config, globalConfig: R.globalConfig },
				told({ testPath: path, console: con, docblockPragmas: doc }),
			);
		if (env)
			Object.assign(env, {
				moduleMocker: mocker,
				fakeTimers: legacy,
				fakeTimersModern: modern,
			});
		back?.();
	} catch (e) {
		require("./console.cjs").fail(out, e, flat(e));
	}
	const fakes = () => {
		legacy = new LegacyFakeTimers({
			config,
			global: g,
			moduleMocker: { fn: timerMock(mocker) },
			timerConfig: { idToRef: (i) => i, refToId: (r) => r },
		});
		modern = timers = new ModernFakeTimers({
			config,
			global: g,
		}); /*@rec:fakes*/
	};
	fakes();
	reg = new Map();
	mockReg = new Map();
	mocks = new Map();
	mocked = [];
	const snapshot = () =>
		new SnapshotState(path.replace(/([^/]+)$/, "__snapshots__/$1.snap"), {
			expand: !!R.globalConfig.expand,
			prettierPath: config.prettierPath ?? null,
			rootDir: R.root,
			snapshotFormat: config.snapshotFormat,
			updateSnapshot:
				proc.env.SNAPSHOTS ??
				(R.globalConfig.ci ? "none" : R.globalConfig.updateSnapshot),
		});
	circus.resetState();
	const st = circus.getState();
	st.testTimeout = +(proc.env.TIMEOUT || R.globalConfig.testTimeout || 5000);
	st.maxConcurrency = R.globalConfig.maxConcurrency ?? 5;
	// expect starts anew: its added matchers and what a test told it.
	if (g[matchers0]) {
		const o = g[matchers0];
		for (const k in o.matchers) if (!(k in jestMatchers)) delete o.matchers[k];
		Object.assign(o.matchers, jestMatchers);
		if (o.customEqualityTesters) o.customEqualityTesters.length = 0;
	}
	{
		const now = getSerializers();
		now.splice(0, now.length, ...serializers);
		const s = jestExpect.getState();
		for (const k of Object.keys(s)) if (!stateKeys.has(k)) delete s[k];
	}
	jestExpect.setState({
		assertionCalls: 0,
		isExpectingAssertions: false,
		expectedAssertionsNumber: null,
		suppressedErrors: [],
		testPath: path,
		currentTestName: undefined,
		snapshotState: snapshot(),
	});
	if (reads) told(jestExpect.getState());
	try {
		if (env) await env.setup?.();
		for (const p of config.setupFiles) {
			get(R.byPath.get(p), null);
			R.look?.(p);
		}
		const c = circus,
			globals = {
				...c.default,
				fdescribe: c.describe.only,
				fit: c.it.only,
				xdescribe: c.describe.skip,
				xit: c.it.skip,
				xtest: c.it.skip,
				expect: jestExpect,
			};
		Object.assign(g, globals);
		await R.dispatchSetup(globals, env);
		/*@rec:watch*/ g.__startClock(); /*@rec:watch*/
		// Fake timers keep the timers they found as the real ones, to wait with: those of the page's clock, which lets nobody sit idle. Not for the files that run on Node
		// because they need Node itself: they may follow a timer through `async_hooks`, which only sees Node's own.
		if (!faked && !proc.env.OWN_TIMERS) {
			legacy.dispose();
			modern.dispose();
			fakes();
			if (env)
				Object.assign(env, { fakeTimers: legacy, fakeTimersModern: modern });
		}
		g.__onTouch((w) => touch(w));
		for (const k of WATCHED) {
			let v = g[k];
			if (v !== undefined)
				Object.defineProperty(g, k, {
					configurable: true,
					enumerable: true,
					get() {
						touch(k);
						return v;
					},
					set(x) {
						v = x;
					},
				});
		}
		if (config.injectGlobals !== false) Object.assign(g, globals);
		if (config.fakeTimers?.enableGlobally) {
			timers = config.fakeTimers.legacyFakeTimers ? legacy : modern;
			faked = true;
			timers.useFakeTimers();
		}
		// In the order of Jest's adapter.
		if (
			config.resetModules ||
			config.clearMocks ||
			config.resetMocks ||
			config.restoreMocks
		)
			c.beforeEach(() => {
				if (config.resetModules) resetModules();
				if (config.clearMocks) clearAll();
				if (config.resetMocks) {
					mocker.resetAllMocks();
					if (
						config.fakeTimers?.enableGlobally &&
						config.fakeTimers.legacyFakeTimers
					)
						legacy.useFakeTimers();
				}
				if (config.restoreMocks) restoreAll();
			});
		for (const p of config.setupFilesAfterEnv) {
			const f = get(R.byPath.get(p), null);
			if (typeof f === "function") await f();
			R.look?.(p);
		}
		for (const p of config.snapshotSerializers)
			addSerializer(get(R.byPath.get(p), null));
		// The fork point: what has run so far is the same for every file of this environment.
		if (R.hold) {
			const hold = R.hold;
			R.hold = null;
			jestExpect.setState({ testPath: path });
			R.reads = null;
			path = await hold(reads); /*@rec:watch*/
			out.name = path;
			if (R.once) alone();
			file = R.byPath.get(path);
			t0 = real.now();
			if (env) env.testPath = path;
			jestExpect.setState({ testPath: path, snapshotState: snapshot() });
		} else if (proc.env.ONCE) alone();
		get(file, null);
		out.load = real.now() - t0;
		// Loaded ahead: its tests wait here until fewer than COPIES files run.
		if (R.go) {
			const w = real.now();
			R.go();
			t0 += real.now() - w;
		}
		const t1 = real.now();
		const res = await circus.run();
		out.run = real.now() - t1;
		g.__freshLanguage(); // a test may have broken JSON or Array: from here on the runner itself needs them
		for (const t of res.testResults) {
			const x = {
				name: t.testPath.slice(1).join(" "),
				status:
					t.status === "skip"
						? "pending"
						: t.status === "todo"
							? "todo"
							: t.errors.length
								? "failed"
								: "passed",
				ms: t.duration,
			};
			if (t.errors.length || proc.env.TITLES)
				require("./console.cjs").detail(x, t);
			out.tests.push(x);
		}
		// As Jest's adapter: a skipped or failed test's snapshots don't count as unused, and new ones are written unless on CI.
		{
			const snaps = jestExpect.getState().snapshotState;
			for (const t of res.testResults)
				if (t.status === "skip" || t.errors.length || t.failing)
					snaps.markSnapshotsAsCheckedForTest(t.testPath.slice(1).join(" "));
			require("./console.cjs").save(snaps, out);
		}
		if (res.unhandledErrors.length)
			require("./console.cjs").unhandled(
				out,
				res.unhandledErrorsDetailed,
				res.unhandledErrorsDetailed.map(flat).join("\n"),
			);
	} catch (e) {
		require("./console.cjs").fail(out, e, flat(e));
	}
	if (proc.env.BAIL) require("./console.cjs").count(proc.env, out);
	on = false;
	try {
		await circus.__dispatch({ name: "teardown" });
	} catch {}
	try {
		await env?.teardown?.();
	} catch {}
	if (once) {
		out.all = real.now() - t0; /*@rec:done*/
		return out;
	}
	for (const e of R.offs.splice(0)) e();
	for (const [m, k] of [...kept])
		if (faked && m.frames && !HEALS.test(m.path)) {
			why(m.path, "frames under a fake clock");
			kept.delete(m);
			drop(m);
		}
	const bad = (p, w) => {
		const m = R.byPath.get(p);
		if (m && !HEALS.test(p) && kept.has(m)) {
			why(p, w);
			never.add(m);
			kept.delete(m);
			drop(m);
		}
	};
	for (const [n, f] of g.__added())
		if (f) bad(caller(f), "left an element: " + n.localName);
	for (const [, type, , , f] of g.__left())
		if (f) bad(caller(f), "left a listener: " + type);
	try {
		mocker.restoreAllMocks();
	} catch {}
	if (used)
		for (const m of reg.keys()) if (m.pkg) used.set(m, (used.get(m) ?? 0) + 1);
	legacy.dispose();
	modern.dispose();
	remove.call(g, "error", onError);
	g.__clearTimers?.();
	putBack();
	out.all = real.now() - t0; /*@rec:done*/
	return out;
};
const alone = () => {
	g.__alone?.();
	once = true;
	g.__putFrom(null);
	g.__onTouch(null);
	g.__keeps = undefined;
	for (const k of WATCHED) {
		const d = Object.getOwnPropertyDescriptor(g, k);
		if (d?.get)
			Object.defineProperty(g, k, {
				value: g[k],
				writable: true,
				configurable: true,
				enumerable: true,
			});
	}
};
// Which package put a listener on the page while a test ran.
const caller = (from) => {
	if (stack.length) return "";
	const E = Error,
		n = E.stackTraceLimit,
		f = E.prepareStackTrace;
	try {
		E.prepareStackTrace = undefined;
		E.stackTraceLimit = 12;
		const s = String((from ?? new E()).stack);
		for (const x of s.matchAll(/(?:\(|at )([^()\n]*?):(\d+):\d+\)?$/gm)) {
			const p = R.byPath.has(x[1])
				? x[1]
				: R.at(
						+x[2],
						x[1].endsWith("patch.cjs")
							? R.patch
							: R.parts[x[1].slice(x[1].lastIndexOf("/") + 1)],
					);
			if (p) return p;
		}
	} finally {
		E.stackTraceLimit = n;
		E.prepareStackTrace = f;
	}
	return "";
};
// Who it was is worked out only for what is still there at the end of a file; here only the stack is taken.
const here = () => {
	const E = Error,
		n = E.stackTraceLimit;
	E.stackTraceLimit = 12;
	const e = new E();
	E.stackTraceLimit = n;
	return e;
};
// Which module a line belongs to. The last entry is where the modules end; a patch has its own lines and numbers.
R.startOf = ({ lines: l }, line) => {
	let a = 0,
		b = l.length - 1;
	while (a < b) {
		const c = (a + b + 1) >> 1;
		if (l[c] <= line) a = c;
		else b = c - 1;
	}
	return l[a];
};
R.parts = {};
R.at = (line, { lines: l, ids, first = 0 } = { lines: [] }) => {
	let a = 0,
		b = l.length - 1;
	if (!(line >= l[0] && line < l[b])) return "";
	while (a < b) {
		const c = (a + b + 1) >> 1;
		if (l[c] <= line) a = c;
		else b = c - 1;
	}
	return R.mods[ids ? ids[a] : first + a]?.path ?? "";
};
R.offs = [];
// As Jest's adapter (unhandledRejectionHandler): a rejection nobody handled fails the test or hook it happened in.
const nextTurn = setImmediate,
	later = setTimeout;
const rejected = (e, state) => {
	const n = e.name,
		take = (map) => {
			if (!map?.size) return [];
			const v = [...map.values()];
			for (const p of map.keys())
				state.unhandledRejectionErrorByPromiseTarget?.delete(p);
			map.clear();
			return v;
		};
	const toTest = (t, at) => {
		for (const x of take(t.unhandledRejectionErrorByPromise))
			t.errors.push([x, at ?? t.asyncError]);
	};
	const toHook = (hook, errors) => {
		if (hook.type === "beforeAll")
			for (const x of errors)
				forTests(hook.parent, (t) => t.errors.push([x, hook.asyncError]));
		else if (hook.type === "afterAll")
			for (const x of errors) state.unhandledErrors.push([x, hook.asyncError]);
	};
	const ofHook = (hook) => {
		const byHook = state.unhandledRejectionErrorByPromiseByHook;
		if (!byHook) return take(state.unhandledRejectionErrorByPromise);
		const v = take(byHook.get(hook));
		byHook.delete(hook);
		return v;
	};
	if (n === "test_fn_success" || n === "test_fn_failure") toTest(e.test);
	else if (n === "hook_success" || n === "hook_failure") {
		if (e.hook.type === "beforeAll" || e.hook.type === "afterAll")
			toHook(e.hook, ofHook(e.hook));
		else toTest(e.test, e.hook.asyncError);
	}
	const walk = (b) => {
		for (const h of b.hooks)
			if (state.unhandledRejectionErrorByPromiseByHook?.get(h))
				toHook(h, ofHook(h));
		for (const c of b.children)
			if (c.type === "test") toTest(c);
			else walk(c);
	};
	if (n === "run_describe_finish") walk(e.describeBlock);
	// Bun can report a rejection after its test and block are over: what is still waiting then belongs to them all the same, or it would be lost.
	else if (n === "run_finish") {
		walk(state.rootDescribeBlock);
		state.unhandledErrors.push(...take(state.unhandledRejectionErrorByPromise));
	}
};
const forTests = (block, fn) => {
	for (const c of block.children)
		if (c.type === "test") fn(c);
		else forTests(c, fn);
};
R.events = async (e, state) => {
	// Node has handed out a test's rejections when the loop turned during it; Bun may need one turn more.
	// That turn is given at the end of the file only. Given after each test, work still pending ran inside it (or before the next
	// one's mocks were back) and React and the API mock reported it: 123 failures in a ninth of Sentry's suite.
	if (
		R.globalConfig.waitForUnhandledRejections
			? /^(test_fn_|hook_(success|failure)|run_(describe_)?finish)/.test(e.name)
			: e.name === "run_finish"
	)
		await new Promise((r) => nextTurn(r));
	if (
		R.beat &&
		(e.name === "test_start" ||
			e.name === "hook_start" ||
			e.name === "test_done")
	)
		R.beat.step(e.test?.timeout ?? e.hook?.timeout ?? state.testTimeout);
	rejected(e, state);
	if (e.name === "run_finish") await g.__drain?.();
	if (running?.handleTestEvent) await running.handleTestEvent(e, state);
	if (e.name === "test_start") {
		jestExpect.setState({
			currentTestName: names(e.test),
			testFailing: e.test.failing,
		});
		g.__testStart?.();
		tidy();
	} else if (e.name === "test_done") afterTest(e.test);
};
// Clean-ups between tests, not in the middle of one: what a test has made is garbage by now, so there is little to keep, and nothing is taken for long-lived by accident.
// GCAT: at least that many ms apart, the first one that long after the file's first test began. GCFULL: a whole one once that many MB more than after the last whole one are
// taken for long-lived; asked at every third, as the answer takes a walk through the heap.
const GCAT = +(proc.env.GCAT ?? 0),
	GCFULL = +(proc.env.GCFULL ?? 0),
	GCFIRST = +(proc.env.GCFIRST ?? GCAT),
	jsc = GCAT && proc.versions.bun ? require("bun:jsc") : null;
let tidied = 0,
	base = 0,
	tidies = [0, 0];
const tidy = () => {
	if (!jsc) return;
	const t = real.now();
	if (!tidied) tidied = t + GCFIRST - GCAT;
	if (t - tidied < GCAT) return;
	g.__forget?.();
	jsc.edenGC();
	if (tidies[0]++ % 3 === 0 && GCFULL) {
		const n = jsc.heapSize();
		if (!base) base = n;
		else if (n > base + GCFULL * 1e6) {
			jsc.fullGC();
			tidies[1]++;
			base = jsc.heapSize();
		}
	}
	tidied = real.now();
};
const names = (t) => {
	const l = [];
	for (let x = t; x.parent; x = x.parent) l.unshift(x.name);
	return l.join(" ");
};
// As Jest's adapter: expect.assertions and errors an expect kept for later.
const afterTest = (test) => {
	const s = jestExpect.getState();
	test.numPassingAsserts = s.numPassingAsserts;
	const { suppressedErrors } = s;
	jestExpect.setState({ suppressedErrors: [] });
	if (suppressedErrors?.length) test.errors.push(...suppressedErrors);
	for (const e of jestExpect.extractExpectedAssertionsErrors())
		test.errors.push(e.error);
};
let running;
R.dispatchSetup = async (runtimeGlobals, env) => {
	running = env;
	circus.addEventHandler(R.events);
	R.offs.push(() => circus.removeEventHandler(R.events));
	await circus.__dispatch({
		name: "setup",
		parentProcess: proc,
		runtimeGlobals,
		testNamePattern: proc.env.GREP ? new RegExp(proc.env.GREP, "i") : undefined,
	});
};
// Environments. The page is this process's global object; a file that runs in plain Node has the page's names taken away.
// A project's own environment is one of its modules, built on a stand-in for Jest's jsdom or node environment.
let pageNames,
	nodeWorld = false;
const windowOf = () => {
	const o = {};
	for (const [k, d] of page.had)
		if (!k.toString().startsWith("__")) Object.defineProperty(o, k, d);
	Object.defineProperty(o, "window", { value: o });
	Object.defineProperty(o, "self", { value: o });
	return o;
};
class Environment {
	constructor(c) {
		this.global = nodeWorld ? windowOf() : g;
		this.customExportConditions = ["browser"];
		this._configuredExportConditions =
			c?.projectConfig?.testEnvironmentOptions?.customExportConditions;
	}
	async setup() {}
	async teardown() {}
	getVmContext() {
		return null;
	}
	exportConditions() {
		return this._configuredExportConditions ?? this.customExportConditions;
	}
	get dom() {
		return { window: this.global };
	}
}
class NodeEnvironment {
	constructor() {
		this.global = g;
		this.context = require("node:vm").createContext({ process: proc });
	}
	async setup() {}
	async teardown() {}
	getVmContext() {
		return this.context;
	}
	exportConditions() {
		return ["node"];
	}
}
R.core["@@env-jsdom"] = () => ({
	default: Environment,
	TestEnvironment: Environment,
});
R.core["@@env-node"] = () => ({
	default: NodeEnvironment,
	TestEnvironment: NodeEnvironment,
});
// The real one is loaded only if an environment looks inside.
R.core["@@jsdom"] = () =>
	new Proxy(
		{},
		{
			get: (_, k) =>
				typeof k === "string" && k !== "__esModule"
					? require("node:module").createRequire(R.root + "/x.js")("jsdom")[k]
					: undefined,
		},
	);
const environmentOf = (path) => {
	const name = R.envs[path] ?? R.environment;
	if (name === "jsdom" || name === "node") return [name];
	// A project's environment belongs to the runner's own world, as under Jest: its `process` is the process, not a test's copy of it
	// (an environment that sets `process.env.TZ` means the zone of the process).
	const own = ownProcess;
	ownProcess = proc;
	let x;
	try {
		x = get(R.byPath.get(name), null);
	} finally {
		ownProcess = own;
	}
	const E = x.default ?? x.TestEnvironment ?? x;
	// A node environment that builds a jsdom one inside it (server rendering into a page) keeps the page.
	const both =
		E.prototype instanceof NodeEnvironment &&
		/new\s+[\w$]*(JSDOM|Dom|DOM)[\w$]*\(/.test(
			R.byPath.get(name).fn.toString(),
		);
	return E.prototype instanceof NodeEnvironment && !both
		? ["node", E]
		: ["jsdom", E, both];
};
const toNode = () => {
	for (const k of Reflect.ownKeys(g))
		if (
			!pageNames.has(k) &&
			!(typeof k === "string" && k.startsWith("__")) &&
			!SKIP.has(k)
		)
			try {
				delete g[k];
			} catch {}
	R.outer();
	R.nodeOwn();
};
// Node's own names beside the page's, for a node environment that builds a page inside it: its globals can be assigned.
const node = () => {
	R.outer();
	R.nodeOwn();
	for (const k of ["navigator", "location"]) {
		const v = g[k];
		Object.defineProperty(g, k, {
			configurable: true,
			writable: true,
			enumerable: true,
			value: v,
		});
	}
};
const fromNode = () => {
	for (const [k, d] of page.had)
		try {
			Object.defineProperty(g, k, d);
		} catch {}
};
// Loads packages before any test has run, for the process that is copied: as a test file without tests would. Which ones is
// known from an earlier run: with USED set, the packages each file had loaded are counted.
// Whether a package changes a global as it loads is asked by listing all globals before and after, 0.1 ms and 3,000 strings each. The first time it is asked for every
// package, and the numbers of those that left everything as it was are written down (calm.txt). From then on it is asked once around all of these together: they are
// the same packages in the same order. Should the answer be another one all the same, the list is thrown away, and false says that this process must start again.
let calm = null;
R.warm = async (ids) => {
	const path = R.root + "/__warm__.test.js",
		id = R.mods.length,
		list = proc.env.WARM?.replace(/warm\.json$/, "calm.txt");
	let right = true;
	if (list && R.once)
		try {
			calm = new Set(
				JSON.parse(fs.readFileSync(list, "utf8")).map((i) => R.mods[i]),
			);
		} catch {}
	// It counts as a test file of the kind most of them are; for a file of another kind (page or Node, other import conditions) what is loaded here does not count.
	const kinds = new Map();
	for (const t of R.tests)
		if (!R.envs[t]) kinds.set(R.conds[t], (kinds.get(R.conds[t]) ?? 0) + 1);
	R.conds[path] = [...kinds].sort((a, b) => b[1] - a[1])[0]?.[0];
	R.def(id, path, 0, {}, () => {
		const before = calm && mark(null, true);
		for (const i of ids)
			if (R.mods[i]?.pkg)
				try {
					get(R.mods[i], R.mods[id]);
				} catch {}
		if (calm) {
			const known = [...kept.values()].flatMap((k) => k.fx ?? []),
				names = new Set(known.flatMap((f) => f.names.map(([k]) => k))),
				put = new Set(known.flatMap((f) => f.put));
			right =
				!mark(before, true) &&
				effects.names.every(([k]) => names.has(k)) &&
				effects.put.every((p) => put.has(p));
		}
	});
	lookUp();
	await doFile(path);
	if (proc.env.TRACE)
		proc.stderr.write(
			`WARM asked ${ids.length} kept ${kept.size} calm ${calm?.size ?? "not known"} in ${Math.round(R.now())} ms\n`,
		);
	if (!right) {
		fs.rmSync(list, { force: true });
		return false;
	}
	if (list && R.once && !calm) {
		const to = list + proc.pid;
		fs.writeFileSync(
			to,
			JSON.stringify(
				[...kept].filter(([m, k]) => !k.fx && m.id < id).map(([m]) => m.id),
			),
		);
		fs.renameSync(to, list);
	}
	calm = null;
};
const used = proc.env.USED ? new Map() : null;
R.used = () => {
	const l = [...used].filter(([m]) => !never.has(m)).map(([m, n]) => [m.id, n]);
	used.clear();
	return l;
};
// ---------- which files: a list, or one after another from a parent process
R.run = async () => {
	// Files edited since the program was compiled are read from here and take the place of the compiled ones.
	if (proc.env.PATCH) {
		if (process.versions.bun) require(proc.env.PATCH);
		else
			require("node:vm").runInThisContext(
				fs.readFileSync(proc.env.PATCH, "utf8"),
				{ filename: proc.env.PATCH },
			)({}, require, { exports: {} });
	}
	let had = [0, 0],
		ffi;
	const work = () => {
		ffi ??= require("bun:ffi").dlopen("libSystem.B.dylib", {
			proc_pid_rusage: { args: ["i32", "i32", "ptr"], returns: "i32" },
		}).symbols;
		const b = new BigUint64Array(40);
		ffi.proc_pid_rusage(proc.pid, 4, require("bun:ffi").ptr(b));
		const n = [Number(b[31]) / 1e6, Number(b[32]) / 1e6],
			d = [n[0] - had[0], n[1] - had[1]];
		had = n;
		return `instr ${d[0].toFixed(0)} ticks ${d[1].toFixed(0)}`;
	};
	const all = [],
		started = R.now(),
		one = async (p) => {
			const r = await doFile(p);
			all.push(r);
			if (proc.env.HEAP && !process.versions.bun) {
				if (proc.env.HEAP === "gc") {
					require("node:v8").setFlagsFromString("--expose-gc");
					require("node:vm").runInNewContext("gc")();
				}
				const m = proc.memoryUsage();
				proc.stderr.write(
					`HEAP ${proc.pid} ${all.length} heap ${(m.heapUsed / 1e6).toFixed(0)} total ${(m.heapTotal / 1e6).toFixed(0)} rss ${(m.rss / 1e6).toFixed(0)} MB contexts ${require("node:v8").getHeapStatistics().number_of_native_contexts} ${p.split("/").pop()}\n`,
				);
			}
			if (
				proc.env.HEAP &&
				process.versions.bun &&
				all.length % +proc.env.HEAP === 0
			) {
				const { heapStats } = require("bun:jsc"),
					h = heapStats();
				proc.stderr.write(
					`HEAP ${all.length} ${(h.heapSize / 1e6).toFixed(0)} MB rss ${(proc.memoryUsage.rss() / 1e6).toFixed(0)}\n`,
				);
			}
			if (proc.env.LIVE)
				proc.stderr.write(
					`${proc.env.LIVE === "work" ? work() + " " : ""}${Math.round(r.all)} ms load ${Math.round(r.load)} n ${r.tests.length} bad ${r.tests.filter((t) => t.status === "failed").length} ${r.error ? "ERROR " + r.error.slice(0, 300) : ""} ${short(p).slice(-70)}\n`,
				);
			return r;
		};
	// A test still waiting when no timer, request or message is left that could wake it can never end: fail it at once
	// with the message its time limit would give, as Node's own test runner does. The limit's timer and the channel to the
	// parent must not count, so both are let go of while a test waits; Bun then says 'beforeExit' when nothing else is left.
	let waiting, strikes;
	R.idle = (timer, fire) => {
		if (!timer?.unref) return;
		timer.unref();
		proc.channel?.unref();
		waiting = fire;
		strikes = 0;
	};
	proc.on("beforeExit", () => {
		const fire = waiting;
		if (!fire) return;
		proc.channel?.ref();
		// Bun has said this while work was still under way (seen in a compiled program only): look again, twice, before believing it.
		if (strikes < 2) {
			if (proc.env.TRACE) proc.stderr.write("IDLE look " + strikes + "\n");
			later(() => {
				if (waiting === fire) proc.channel?.unref();
			}, ++strikes * 20);
			return;
		}
		if (proc.env.TRACE) proc.stderr.write("IDLE gave up\n");
		waiting = undefined;
		nextTurn(() => {});
		fire();
	});
	if (R.ready) await R.ready;
	if (proc.env.COPIES)
		return require("./zygote.cjs")(
			R,
			fs.readFileSync(proc.env.FILES, "utf8").split("\n").filter(Boolean),
			one,
		);
	if (proc.env.POOL)
		await new Promise((done) => {
			proc.on("message", async (p) => {
				if (p === null) return done();
				const r = await one(p);
				waiting = undefined;
				proc.channel?.ref();
				proc.send({
					done: r,
					read: R.read,
					ran: R.ran && [...R.ran],
					tired:
						!!proc.env.RECYCLE &&
						proc.memoryUsage().rss > +proc.env.RECYCLE * 1e6,
				});
			});
			proc.send({ ready: 1 });
		});
	else {
		await R.first?.();
		for (const p of proc.env.FILES
			? fs.readFileSync(proc.env.FILES, "utf8").split("\n").filter(Boolean)
			: R.tests)
			await one(p);
	}
	if (proc.env.CC) proc.stderr.write("CC " + JSON.stringify(counts) + "\n");
	if (proc.env.SNAP) require("node:v8").writeHeapSnapshot(proc.env.SNAP);
	if (STATS)
		proc.stderr.write(
			"STATS " +
				JSON.stringify({
					...STATS,
					why: Object.entries(STATS.why)
						.sort((a, b) => b[1] - a[1])
						.slice(0, 40),
				}) +
				"\n",
		);
	const n = (s) =>
			all.reduce((a, f) => a + f.tests.filter((t) => t.status === s).length, 0),
		sum = (k) => Math.round(all.reduce((a, f) => a + (f[k] ?? 0), 0));
	if (GCAT)
		proc.stderr.write("TIDY young " + tidies[0] + " whole " + tidies[1] + "\n");
	proc.stderr.write(
		`RESULT files ${all.length} start ${Math.round(started)} load ${sum("load")} run ${sum("run")} files-total ${sum("all")} process ${Math.round(R.now())} pass ${n("passed")} fail ${n("failed")} skip ${n("pending")}\n`,
	);
	if (proc.env.POOL) proc.disconnect?.();
	proc.exit(0);
};
// `new JSDOM()` in a test: testoise's stand-in runs the page's script in the new window's context, where its code is prepared anew for each window. Here it calls the compiled page instead.
R.windows = (page) => {
	const vm = require("node:vm");
	vm[Symbol.for("testoise.jsdom")] = {
		script: {
			runInContext(c) {
				page(vm.runInContext("globalThis", c));
			},
		},
	};
};
// Bun has these and neither Node nor a jsdom window does: React reports errors with reportError when it finds one.
R.start = () => {
	delete g.reportError;
	pageNames = new Set([...R.lentNames, "console", "global", "globalThis"]);
	R.run();
};
