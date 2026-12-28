// Jest's own runtime with a quicker loader for files that share a page.
// - What a name points to, and the translated and compiled code, are looked up once per worker.
// - The project's own files run anew for every test file.
// - An installed package stays loaded, unless in this test file something it uses is mocked, or loading it touches the page, the test hooks or globals; then it is loaded anew.
import path from "node:path";
import v8 from "node:v8";
import vm from "node:vm";
import { edit, restartable } from "../dom/edits.js";
import { BaseRuntime, tested } from "./project-jest.js";

// Our own built files, dist/: never the package that did something.
const own = path.dirname(__dirname) + path.sep;
const byContext = new WeakMap(),
	byProject = new Map<string, any>(),
	isPackage = (p: string) => p.includes("/node_modules/");
// Node lets memory grow for a long time before it clears up. Between two files is a good moment to do it: little is in use.
const GROWTH = 600 * 1024 * 1024;
let clear: (() => void) | undefined,
	left = 0;
const clearUp = () => {
	if (process.memoryUsage().heapUsed - left < GROWTH) return;
	if (!clear) {
		v8.setFlagsFromString("--expose-gc");
		clear = vm.runInNewContext("gc") as () => void;
	}
	clear();
	left = process.memoryUsage().heapUsed;
};
let current: any; // the runtime of the test file that runs now

// These note on the page itself, or in the thing they made, what they put there, so a clean page is a new start for them.
const HEALS =
	/\/node_modules\/(react-dom|react-router|@testing-library\/[\w-]+)\//;
// A test file may give a package a setting (`notifyManager.setScheduler(setTimeout)`, `dayjs.locale("nl")`). It sits inside the package, where
// nobody can put it back, so the package is loaded anew for the next file. This finds the packages a translated test file does that to.
// Not for the project's other files: they set the same thing whenever they load, and reloading for each cost Sentry's suite 12%.
const SETS =
	/\.(?:set[A-Z]\w*|configure\w*|extend|locale|use|register\w*|(?:en|dis)able[A-Z]\w*)\)?\(/;
// The same for a value it puts on a package: `dayjs.Ls.en.weekStart = 1`, `config.retries++`.
const GIVES = /(?:\.\w+|\[[^\]\n]*\])(?: [-+*/|&?]{0,3}= ?(?!=)|\+\+|--)/;
const settingsOf = (src: string) => {
	const found = new Set<string>();
	// swc writes `= /*#__PURE__*/ _interop_require_default(require("x"))`.
	for (const [, name, from] of src.matchAll(
		/\b([\w$]+) = (?:\/\*[^*]*\*\/ ?)?(?:[\w$.]+\()*require\(["']([^"'.][^"']*)["']\)/g,
	)) {
		if (/^react(-dom)?($|\/)/.test(from!)) continue; // these start over for every file already
		const id = name!.replace(/\$/g, "\\$");
		if (
			new RegExp(
				`(?<![\\w$.])${id}(?:\\.\\w+)*(?:${SETS.source}|${GIVES.source})`,
			).test(src)
		)
			found.add(from!);
	}
	return found.size ? [...found] : null;
};
// `@scope/` or `name/`: a setting often lands in a package's own helper package.
const family = (p: string) =>
	/.*\/node_modules\/(@[^/]+\/|[^/]+\/)/.exec(p)?.[1];
// The folder a package is installed in.
const folder = (p: string) =>
	/.*\/node_modules\/(?:@[^/]+\/)?[^/]+\//.exec(p)?.[0];
class Module_ {
	children: any[];
	exports: any;
	filename: string;
	id: string;
	path: string;
	isPreloading: boolean;
	loaded: boolean;
	require: any;
	_from: string | null;
	_r: Map<string, any>;
	constructor(
		filename: string,
		rec: any,
		from: string | null,
		registry: Map<string, any>,
	) {
		this.children = [];
		this.exports = {};
		this.filename = this.id = filename;
		this.path = rec.dir;
		this.isPreloading = this.loaded = false;
		this.require = rec.require;
		this._from = from;
		this._r = registry;
	}
	get parent() {
		return this._r.get(this._from || "") || null;
	}
	get paths() {
		return [
			...current._resolution.getModulePaths(this.path),
			...current._resolution.getGlobalPaths(),
		];
	}
	get main() {
		return current.testMainModule.current;
	}
}
const cacheView = new Proxy(Object.create(null), {
	get: (_, k) => current.registries.getRequireCacheProxy()[k],
	has: (_, k) => k in current.registries.getRequireCacheProxy(),
	ownKeys: () => Reflect.ownKeys(current.registries.getRequireCacheProxy()),
	getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
	set: () => true,
	deleteProperty: () => true,
	defineProperty: () => true,
});

// Everything remembered for one page.
class Store {
	constructor(
		public found: {
			links: Map<string, Map<string, any>>;
			texts: Map<string, any>;
		},
	) {}
	files = new Map<string, any>();
	inner = new Map<string, any>();
	kept = new Map<string, any>();
	users = new Map<string, Set<string>>();
	never = new Set<string>();
	// What a kept package has to set back when a file starts.
	restart = new Map<string, () => void>();
	// Files of packages that got a setting from the test file that ran before.
	changed = new Set<string>();
	renew() {
		for (const p of this.changed) {
			const name = family(p),
				todo = [p],
				seen = new Set(todo);
			while (todo.length)
				for (const d of this.kept.get(todo.pop()!)?.deps ?? [])
					if (!seen.has(d) && family(d) === name) {
						seen.add(d);
						todo.push(d);
					}
			// Its other files too, though it does not load them itself: a plugin of dayjs remembers that it was installed.
			const home = folder(p);
			for (const f of this.kept.keys()) if (folder(f) === home) seen.add(f);
			for (const f of seen) {
				this.drop(f);
				this.kept.delete(f);
				this.restart.delete(f);
			}
		}
		this.changed.clear();
	}
	// What was built on `p` cannot stay if `p` itself does not (files that need each other in a circle).
	drop(p: string) {
		const todo = [p],
			seen = new Set(todo);
		while (todo.length)
			for (const u of this.users.get(todo.pop()!) ?? [])
				if (!seen.has(u)) {
					seen.add(u);
					this.kept.delete(u);
					todo.push(u);
				}
	}
}

export default class FastRuntime extends BaseRuntime {
	constructor(...a: any[]) {
		super(...a);
		clearUp();
		const env = (this.env = a[1]),
			c = env.getVmContext();
		current = this;
		if (
			a[5]?.collectCoverage ||
			a[0].automock ||
			a[0].sandboxInjectedGlobals?.length ||
			a[0].testEnvironmentOptions?.keepPackages === false ||
			!tested ||
			!c
		)
			return;
		// Without our page (a Node environment, say) every file starts from nothing, but finding and translating files is still done once.
		const page = env.page?.shared && env.page;
		let s = byContext.get(c);
		if (!s)
			byContext.set(
				c,
				(s = new Store(this.sharedBy(a[0], env.exportConditions?.()))),
			);
		this.s = s;
		this.edits = a[0].testEnvironmentOptions?.speedEdits !== false;
		this.keep = !!page;
		this.stack = [];
		this.mocked = [];
		this.barred = new Set();
		this.adopted = new Set();
		this.started = true;
		s.renew();
		for (const again of s.restart.values()) again();
		if (page) {
			page.g.__putFrom(() => this.caller());
			page.g.__keeps = (from: Error) => this.s.kept.has(this.caller(from));
		}
		const g = env.global;
		this.touch = (why: any, always = true) => {
			if (why === "document.body") return;
			const f = this.stack[this.stack.length - 1];
			if (f) {
				f.bad ||= why;
				f.always ||= always;
			}
		};
		if (page) env.onTouch = this.touch;
		const mark = this.mockState.markExplicitCjsMock.bind(this.mockState);
		this.mockState.markExplicitCjsMock = (from: string, name: string) => {
			mark(from, name);
			this.noteMock(from, name);
		};
		this.executor.compile = (src: string, filename: string) =>
			this.compile_(src, filename);
		const plain = this.cjsLoader.requireModule.bind(this.cjsLoader);
		this.cjsLoader.requireModule = (
			from: string,
			name: string,
			options: any,
			actual: any,
		) => this.require_(from, name, options, actual, plain);
	}
	sharedBy(config: any, conditions: string[] = []) {
		const key = `${config.id} ${conditions}`;
		let f = byProject.get(key);
		if (!f) byProject.set(key, (f = { links: new Map(), texts: new Map() }));
		return f;
	}
	compile_(src: string, filename: string) {
		const c = this.env.getVmContext();
		if (c == null) return null;
		const name = this._resolution.isCoreModule(filename)
			? `jest-nodejs-core-${filename}`
			: filename;
		return vm.compileFunction(src, this.executor.injectedModuleParameters, {
			filename: name,
			parsingContext: c,
			importModuleDynamically: async (s, _f, attrs, ...rest) =>
				current.executor.dynamicImport(s, name, c, attrs, rest[0]),
		});
	}
	// What `name` means when `from` asks for it. null: leave it to Jest.
	link(from: string, name: string) {
		let m = this.s.found.links.get(from);
		if (!m) this.s.found.links.set(from, (m = new Map()));
		let l = m.get(name);
		if (l !== undefined) return l;
		const r = this._resolution;
		try {
			if (r.isCoreModule(name))
				l = { core: true, id: r.getCjsModuleId(new Map(), from, name) };
			else if (r.getModule(name)) l = null;
			else {
				const p = r.resolveCjs(from, name),
					id = r.getCjsModuleId(new Map(), from, name);
				l =
					r.getCjsMockModule(from, name) ||
					path.extname(p) === ".node" ||
					this.unstable_shouldLoadAsEsm(p)
						? null
						: { path: p, id };
			}
		} catch {
			return null;
		}
		m.set(name, l);
		return l;
	}
	requireModuleOrMock(from: string, name: string) {
		const ms = this.mockState;
		if (
			!this.started ||
			name === "@jest/globals" ||
			ms.shouldAutoMock ||
			ms.virtualCjsMocks.size ||
			this.testState.isTornDown()
		) {
			this.touch?.("left to Jest");
			return super.requireModuleOrMock(from, name);
		}
		const l = this.link(from, name);
		if (!l) {
			this.touch("left to Jest: " + name);
			return super.requireModuleOrMock(from, name);
		}
		if (ms.explicitCjsMock.get(l.id)) {
			const v = this._requireMockWithId(from, name, l.id),
				f = this.stack[this.stack.length - 1];
			if (f) {
				const real =
					l.path &&
					(this.registries.getActiveCjsRegistry().get(l.path) ??
						this.s.kept.get(l.path)?.m);
				if (real && real.exports === v) f.deps.add(l.path);
				else this.touch("mock: " + name, false);
			}
			return v;
		}
		// `createRequire` hands out a loader that belongs to the file running now.
		if (l.core) {
			if (name === "module" || name === "node:module")
				this.touch("node:module");
			return super.requireModuleOrMock(from, name);
		}
		return this.get(l.path, from, name);
	}
	require_(from: string, name: string, options: any, actual: any, plain: any) {
		if (!this.started || this.mockState.virtualCjsMocks.size)
			return plain(from, name, options, actual);
		if (options?.isInternalModule) {
			const l = name ? this.link(from, name) : { path: from };
			return l?.path
				? this.get(l.path, from, name, options)
				: plain(from, name, options, actual);
		}
		if (!name)
			return this.unstable_shouldLoadAsEsm(from) ||
				path.extname(from) === ".node"
				? plain(from, name, options, actual)
				: this.get(from, null, undefined);
		const l = this.link(from, name);
		if (l?.path) return this.get(l.path, from, name);
		if (!l?.core) this.touch("left to Jest: " + name);
		return plain(from, name, options, actual);
	}
	get(p: string, from: string | null, name: string | undefined, options?: any) {
		const inner = !!options,
			reg = inner
				? this.registries.getInternalCjsRegistry()
				: this.registries.getActiveCjsRegistry(),
			f = inner ? undefined : this.stack[this.stack.length - 1];
		const had = reg.get(p);
		if (had) {
			if (f) {
				f.deps.add(p);
				if (had.loaded && this.s.kept.get(p)?.m !== had)
					this.touch(
						"uses " + p.split("node_modules/").pop(),
						this.s.never.has(p),
					);
			}
			return had.exports;
		}
		if (!inner && this.keep && this.s.kept.has(p) && !this.isBarred(p)) {
			this.adopt(p, reg);
			if (f) f.deps.add(p);
			return this.s.kept.get(p).m.exports;
		}
		return this.run(p, from, name, options, reg, inner, f);
	}
	run(
		p: string,
		from: string | null,
		name: string | undefined,
		options: any,
		reg: Map<string, any>,
		inner: boolean,
		f: any,
	) {
		const rec = this.file(p, options, inner),
			m = new Module_(p, rec, from, reg),
			ex = this.executor,
			was = ex.currentlyExecutingManualMock,
			pkg = !inner && this.keep && isPackage(p) && !this.registries.isolation;
		reg.set(p, m);
		ex.currentlyExecutingManualMock = p;
		const frame: any = inner ? null : { path: p, deps: new Set(), bad: "" };
		if (frame) this.stack.push(frame);
		const before =
			pkg && !this.s.never.has(p) ? this.env.mark(null, rec.protos) : null;
		if (frame && this.s.never.has(p)) {
			frame.bad = "known";
			frame.always = true;
		}
		try {
			if (rec.json !== undefined)
				m.exports = this.env.global.JSON.parse(rec.json);
			else {
				if (!this.testMainModule.current && p === this._testPath)
					this.testMainModule.current = m;
				rec.fn.call(
					m.exports,
					m,
					m.exports,
					m.require,
					rec.dir,
					p,
					...(this._config.injectGlobals
						? [
								inner || rec.jest
									? pkg
										? this.watched(p)
										: this.jestGlobals.jestObjectFor(p)
									: undefined,
							]
						: []),
				);
			}
			m.loaded = true;
		} catch (e) {
			reg.delete(p);
			if (frame) frame.bad ||= "threw";
			ex.handleExecutionError(e, m);
		} finally {
			ex.currentlyExecutingManualMock = was;
			if (frame) {
				this.stack.pop();
				if (before && !frame.bad && this.env.mark(before, rec.protos)) {
					frame.bad = "changes a global: " + this.env.changed;
					frame.always = true;
				}
				if (!pkg) {
					if (rec.settings)
						for (const n of rec.settings) {
							const l = this.link(p, n);
							if (l?.path && isPackage(l.path)) this.s.changed.add(l.path);
						}
					frame.bad ||= "own file";
					frame.always = true;
				}
				if (f) {
					f.deps.add(p);
					if (frame.bad) {
						f.bad ||= pkg
							? "uses " + p.split("node_modules/").pop()
							: frame.bad;
						f.always ||= frame.always;
					}
				}
				if (pkg && m.loaded) {
					if (!frame.bad && !this.s.kept.has(p))
						this.keep_(p, m, frame.deps, before && this.env.effects);
					else if (frame.bad) {
						if (frame.always) this.s.never.add(p);
						if (this.s.kept.get(p) === undefined) this.s.drop(p);
					}
				}
			}
		}
		return m.exports;
	}
	// A package that uses `jest` itself: noted, and always the running file's.
	watched(p: string) {
		return new Proxy(
			{},
			{
				get: (_, k) => {
					current.touch("uses jest");
					return current.jestGlobals.jestObjectFor(p)[k];
				},
				has: (_, k) => k in current.jestGlobals.jestObjectFor(p),
			},
		);
	}
	file(p: string, options?: any, inner = false) {
		const all = inner ? this.s.inner : this.s.files;
		let r = all.get(p);
		if (!r) {
			r = {
				dir: path.dirname(p),
				require: null,
				fn: null,
				json: undefined,
				tf: null,
				jest: false,
			};
			if (path.extname(p) === ".json")
				r.json = this.transformCache.transformJson(p, options);
			else {
				const key = (inner ? "inner " : "") + p,
					known = p !== this._testPath && this.s.found.texts.get(key);
				if (known) {
					this.transformCache.transforms.set(p, known.tf);
					if (known.map) this.transformCache.getSourceMaps().set(p, known.map);
				}
				let src = known?.src ?? this.transformCache.transform(p, options);
				if (!known && p !== this._testPath)
					this.s.found.texts.set(key, {
						src,
						tf: this.transformCache.transforms.get(p),
						map: this.transformCache.getSourceMaps().get(p),
					});
				if (!inner && isPackage(p)) {
					if (this.edits) src = edit(p, src);
					src = restartable(p, src);
				}
				r.tf = this.transformCache.transforms.get(p);
				r.map = this.transformCache.getSourceMaps().get(p);
				r.fn = this.compile_(src, p);
				if (this.keep && p === this._testPath) r.settings = settingsOf(src);
				r.jest = /\bjest\b/.test(src);
				r.frames = /requestAnimationFrame/.test(src);
				r.protos =
					/\b(Element|Node|Document|Event|EventTarget|Array|String|Number|Object|Function|Promise|Map|Set|RegExp|Date|URL|Blob|Storage|Range|Window)\.prototype\b/.test(
						src,
					);
			}
			const q: any = inner
				? (n: any) => current.requireInternalModule(p, n)
				: (n: any) => current.requireModuleOrMock(p, n);
			q.extensions = Object.create(null);
			q.cache = cacheView;
			// Jest's own: it marks what must be loaded outside the page, such as the Prettier that writes inline snapshots.
			q.resolve = (n: any, o: any) =>
				current.requireBuilder
					.for({ filename: p }, { isInternalModule: inner })
					.resolve(n, o);
			q.resolve.paths = (n: any) => current.requireBuilder.resolvePaths(p, n);
			Object.defineProperty(q, "main", {
				get: () => current.testMainModule.current,
				enumerable: true,
			});
			r.require = q;
			if (p !== this._testPath) all.set(p, r);
		} else if (r.tf) {
			this.transformCache.transforms.set(p, r.tf);
			if (r.map) this.transformCache.getSourceMaps().set(p, r.map);
		}
		return r;
	}
	// ---- kept packages
	keep_(p: string, m: any, deps: Set<string>, fx: any) {
		const e = m.exports;
		const again =
			e && typeof e === "object"
				? Object.getOwnPropertyDescriptor(e, "__restart")?.value
				: undefined;
		if (again) this.s.restart.set(p, again);
		this.s.kept.set(p, {
			...this.shape(e),
			frames: this.file(p).frames,
			m,
			deps: [...deps],
			e,
			fx: fx && (fx.names.length || fx.put.length) ? fx : null,
		});
		// Loading it may have added to a package it uses (moment-timezone to moment): that is part of that package now.
		for (const d of deps) {
			const k = this.s.kept.get(d);
			if (k?.keys && Reflect.ownKeys(k.e).length !== k.keys.size)
				Object.assign(k, this.shape(k.e));
		}
		m._r = new Map();
		this.adopted.add(p);
		for (const d of deps) {
			let u = this.s.users.get(d);
			if (!u) this.s.users.set(d, (u = new Set()));
			u.add(p);
		}
	}
	shape(e: any) {
		if (!e || (typeof e !== "object" && typeof e !== "function"))
			return { keys: null, shape: [] };
		return {
			keys: Object.isExtensible(e) ? new Set(Reflect.ownKeys(e)) : null,
			shape: Object.entries(Object.getOwnPropertyDescriptors(e)).filter(
				([, d]) => "value" in d && d.writable,
			),
		};
	}
	// A test may have put something else in a package's exports.
	putBack() {
		for (const p of this.adopted) {
			const k = this.s.kept.get(p);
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
	}
	_generateMock(from: string, name: string) {
		const a = this.adopted;
		this.adopted = new Set(a);
		try {
			return super._generateMock(from, name);
		} finally {
			this.adopted = a;
		}
	}
	adopt(p: string, reg: Map<string, any>) {
		const todo = [p];
		while (todo.length) {
			const q = todo.pop()!;
			if (reg.has(q)) continue;
			const k = this.s.kept.get(q);
			if (!k) continue;
			reg.set(q, k.m);
			this.adopted.add(q);
			if (k.fx) this.env.replay(k.fx);
			for (const d of k.deps) if (!reg.has(d)) todo.push(d);
		}
	}
	isBarred(p: string) {
		for (const { path: d, factory } of this.mocked.splice(0)) {
			// jest.mock('react', () => theRealReact) changes nothing.
			if (
				factory &&
				/^\s*\(\s*\)\s*=>\s*[\w$]+\s*$/.test(
					Function.prototype.toString.call(factory),
				)
			) {
				let v: any;
				try {
					v = factory();
				} catch {}
				const real =
					this.registries.getActiveCjsRegistry().get(d) ??
					this.s.kept.get(d)?.m;
				if (v !== undefined && real?.exports === v) continue;
			}
			const todo = [d],
				seen = new Set();
			while (todo.length)
				for (const u of this.s.users.get(todo.pop()) ?? [])
					if (!seen.has(u)) {
						seen.add(u);
						if (!this.adopted.has(u)) this.barred.add(u);
						todo.push(u);
					}
		}
		return this.barred.has(p);
	}
	setMock(from: string, name: string, factory: any, options: any) {
		super.setMock(from, name, factory, options);
		this.noteMock(from, name, factory, options);
	}
	noteMock(from: string, name: string, factory?: any, options?: any) {
		if (!this.started) return;
		const l = options?.virtual ? null : this.link(from, name);
		if (l?.path) this.mocked.push({ path: l.path, factory });
	}
	// Which package put a listener on the page while a test ran.
	caller(from?: Error): string {
		if (!this.env.page?.g || this.stack.length) return "";
		const E = this.env.page.g.Error,
			was = E.prepareStackTrace,
			n = E.stackTraceLimit;
		let files: any = [];
		try {
			E.stackTraceLimit = 12;
			E.prepareStackTrace = (_: any, s: any) =>
				s.map((c: any) => c.getFileName());
			files = (from ?? new E()).stack;
		} finally {
			E.prepareStackTrace = was;
			E.stackTraceLimit = n;
		}
		return (
			(Array.isArray(files) ? files : []).find(
				(f) => f && !f.startsWith(own),
			) ?? ""
		);
	}
	// Listeners still there at the end of a file belong to state inside a package that believes it is set up: that package starts anew next time.
	leftovers() {
		// Frames asked of a fake clock that was then taken away never come: a package that draws by frames may wait for one forever.
		if (this.env.faked)
			for (const [f, k] of [...this.s.kept])
				if (k.frames && !HEALS.test(f)) {
					this.s.kept.delete(f);
					this.s.drop(f);
				}
		for (const [n, f] of this.env.page.g.__added())
			if (f && !HEALS.test(f) && this.s.kept.has(f)) {
				this.s.never.add(f);
				this.s.kept.delete(f);
				this.s.drop(f);
			}
		for (const [, type, , , f] of this.env.page.g.__left())
			if (f && !HEALS.test(f) && this.s.kept.has(f)) {
				this.s.never.add(f);
				this.s.kept.delete(f);
				this.s.drop(f);
			}
	}
	// A test that asks for new copies gets them.
	resetModules() {
		super.resetModules();
		if (this.started) {
			this.keep = false;
		}
	}
	teardown() {
		if (this.started && this.env.page?.shared) this.leftovers();
		this.started = false;
		super.teardown();
		if (this.adopted) this.putBack();
	}
}
