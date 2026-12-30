// The program, built one module at a time: each is translated by Bun on its own, with everything it imports left outside,
// so the builder holds one batch of modules and never the whole suite. What a module imports is reached through a table of
// factories, as a bundle would reach it. The modules most test files load are compiled ahead; the rest are read from disk.
import { createRequire, isBuiltin } from "node:module";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";

type Module = {
	id: number;
	ns: string;
	path: string;
	// Its body, and where the body starts in what Bun wrote (for the source map).
	code: string;
	skip: number;
	source: string;
	mappings: string;
	needs: boolean; // uses a `require` of its own
	strict: boolean; // an ES module: its code runs in strict mode, as it does as one
	deps: number[];
	done: boolean;
};
type Handler = { filter: RegExp; namespace?: string; fn: (a: any) => any };

// What Bun writes before a module's body. A body that needs anything else keeps all it was given.
const HELPERS = new Set(
	"__create __getProtoOf __defProp __getOwnPropNames __getOwnPropDesc __hasOwnProp __accessProp __reExport __toESMCache_node __toESMCache_esm __toESM __toCommonJS __moduleCache __export __MEMO_CACHE_SENTINEL __EARLY_RETURN_SENTINEL".split(
		" ",
	),
);
const GIVEN =
	"__r, __imp, __toESM, __toCommonJS, __export, __reExport, __dyn, __native, __meta, __MEMO_CACHE_SENTINEL, __EARLY_RETURN_SENTINEL, __create, __getProtoOf, __getOwnPropNames, __getOwnPropDesc, __hasOwnProp, __defProp, __accessProp";

// The runtime at the head of the program. A module Bun gave ES exports is its own namespace: an importer reads through
// it, late `export *` names among them, as between ES modules.
const RUNTIME = String.raw`var __native = import.meta.require;
var __f = [], __c = [];
var __esm = new WeakSet(), __cache = new WeakMap(), __nodeCache = new WeakMap(), __commons = new WeakMap();
var __MEMO_CACHE_SENTINEL = Symbol.for("react.memo_cache_sentinel"), __EARLY_RETURN_SENTINEL = Symbol.for("react.early_return_sentinel");
var __create = Object.create, __getProtoOf = Object.getPrototypeOf, __getOwnPropNames = Object.getOwnPropertyNames, __getOwnPropDesc = Object.getOwnPropertyDescriptor, __hasOwnProp = Object.prototype.hasOwnProperty, __defProp = Object.defineProperty;
function __accessProp(key) { return this[key]; }
var __def = Object.defineProperty, __names = Object.getOwnPropertyNames, __own = Object.prototype.hasOwnProperty;
function __read(key) { return this[key]; }
function __write(key, value) { this[key] = value; }
var __writes = Symbol.for("testoise.writes");
function __r(i) {
	var m = __c[i];
	if (m !== void 0) return m.exports;
	m = __c[i] = { exports: {} };
	try { __f[i].call(m.exports, m.exports, m); } catch (e) { __c[i] = void 0; throw e; }
	return m.exports;
}
var __toESM = (mod, isNodeMode) => {
	var object = mod != null && typeof mod === "object", cache, to;
	if (object) {
		if (__esm.has(mod)) return mod;
		cache = isNodeMode ? __nodeCache : __cache;
		if ((to = cache.get(mod))) return to;
	}
	var target = mod != null ? Object.create(Object.getPrototypeOf(mod)) : {};
	to = isNodeMode || !mod || !mod.__esModule || !__own.call(mod, "default") ? __def(target, "default", { value: mod, enumerable: true }) : target;
	if (object || typeof mod === "function") {
		var writes = object && mod[__writes] === true;
		for (let key of __names(mod))
			if (!__own.call(to, key)) __def(to, key, { get: __read.bind(mod, key), set: writes ? __write.bind(mod, key) : void 0, enumerable: true });
	}
	if (object) cache.set(mod, to);
	return to;
};
var __toCommonJS = (from) => {
	var entry = __commons.get(from), desc;
	if (entry) return entry;
	entry = __def({}, "__esModule", { value: true });
	if ((from && typeof from === "object") || typeof from === "function")
		for (var key of __names(from))
			if (!__own.call(entry, key))
				__def(entry, key, { get: __read.bind(from, key), enumerable: !(desc = Object.getOwnPropertyDescriptor(from, key)) || desc.enumerable });
	__commons.set(from, entry);
	__esm.add(entry);
	return entry;
};
var __export = (target, all) => {
	for (var name in all) __def(target, name, { get: all[name], enumerable: true, configurable: true });
};
var __reExport = (target, mod, second) => {
	var keys = (mod && typeof mod === "object") || typeof mod === "function" ? __names(mod) : [];
	for (let to of second ? [target, second] : [target])
		for (let key of keys)
			if (!__own.call(to, key) && key !== "default") __def(to, key, { get: __read.bind(mod, key), enumerable: true });
	return second;
};
var __imp = (i, node = 1) => Promise.resolve().then(() => {
	var x = __r(i);
	return x && x.__tla ? x.__tla.then(() => __toESM(x, node)) : __toESM(x, node);
});
var __dyn = (dir) => {
	var r = (name) => __native(/^(node|bun):/.test(name) ? name : Bun.resolveSync(name, dir));
	r.resolve = (name) => Bun.resolveSync(name, dir);
	r.cache = {};
	return r;
};
var __meta = (path) => {
	var dir = path.slice(0, path.lastIndexOf("/"));
	return { dir, dirname: dir, path, filename: path, url: Bun.pathToFileURL(path).href, main: false, env: process.env, require: __dyn(dir), resolveSync: (n) => Bun.resolveSync(n, dir) };
};
var __H = { __r, __imp, __toESM, __toCommonJS, __export, __reExport, __dyn, __native, __meta, __MEMO_CACHE_SENTINEL, __EARLY_RETURN_SENTINEL, __create, __getProtoOf, __getOwnPropNames, __getOwnPropDesc, __hasOwnProp, __defProp, __accessProp, __f };`;

const ESM = /^\s*(import\s*[\w{*"'$]|export[\s{*])/m;

// What Bun loads as it stands: no second translation of it, and no second source map kept for it, which for the modules
// read from disk together would be hundreds of megabytes over the copies.
// (The test files' own are loaded as any module: the places in their stacks are then those `bun test` gives, which an inline
// snapshot is written at.)
const READY = "// @bun @bun-cjs\n(function(exports, require, module, __filename, __dirname) {";

const compiles = (code: string) => {
	try {
		new Function(code);
		return true;
	} catch {
		return false;
	}
};

export const parses = (src: string, path: string) => {
	try {
		new Bun.Transpiler({
			loader: extname(path).slice(1).replace(/^[mc]/, "") as any,
		}).transformSync(src);
		return true;
	} catch {
		return false;
	}
};

export const translate = async (
	cwd: string,
	o: {
		out: string;
		options: any; // for Bun.build
		plugins: any[];
		entries: string[]; // loaded as the program starts, in order
		files: string[];
		setups: string[][]; // of several set-ups, each process loads its own
		vitest: string[];
		run: string; // the module that runs them
		core: number; // bytes of code compiled ahead
		asyncWrap: (src: string) => string;
		// Keep beside each `import()` what it named, as a function's source text shows it under Jest.
		named?: boolean;
	},
) => {
	const resolvers: Handler[] = [],
		loaders: Handler[] = [];
	const collect = {
		onResolve: (q: any, fn: any) => resolvers.push({ ...q, fn }),
		onLoad: (q: any, fn: any) => loaders.push({ ...q, fn }),
		onStart: (fn: any) => fn(),
		onEnd: () => {},
		config: o.options,
	};
	for (const p of o.plugins) await p.setup(collect);

	const modules: Module[] = [],
		ids = new Map<string, number>(),
		queue: Module[] = [],
		waits = new Set<string>(), // modules with `await` at their top
		broken = new Map<Module, string>(); // source files that do not parse -> what the build said of them
	const idOf = (ns: string, path: string) => {
		const key = ns + "\0" + path;
		let id = ids.get(key);
		if (id === undefined) {
			id = modules.length;
			const m: Module = {
				id,
				ns,
				path,
				code: "",
				skip: 0,
				source: "",
				mappings: "",
				needs: false,
				strict: false,
				deps: [],
				done: false,
			};
			modules.push(m);
			queue.push(m);
			ids.set(key, id);
		}
		return id;
	};
	const tt = (args: any, id: number) => ({
		path: "tt#" + id + (o.named && args.kind === "dynamic-import" ? "#" + args.path : ""),
		external: true,
	});
	// A name an import is written with: the module it leads to, or itself, to be asked of Bun when the program runs.
	const target = async (args: any) => {
		for (const r of resolvers) {
			if (!r.filter.test(args.path)) continue;
			if (r.namespace && r.namespace !== args.namespace) continue;
			const to = await r.fn(args);
			if (to?.external) return { path: to.path ?? args.path, external: true };
			if (to?.path) return tt(args, idOf(to.namespace || "file", to.path));
		}
		if (isBuiltin(args.path) || /^(bun|node):/.test(args.path) || args.path === "bun")
			return { path: args.path, external: true };
		const from = args.importer.replace(/^[\w-]+:(wrap:)?(?=\/)/, "");
		try {
			const p =
				args.kind === "require-call" || args.kind === "require-resolve"
					? createRequire(from).resolve(args.path)
					: Bun.resolveSync(args.path, dirname(from));
			return p.startsWith("/")
				? tt(args, idOf("file", p))
				: { path: args.path, external: true };
		} catch {
			return { path: args.path, external: true };
		}
	};
	const plugin = {
		name: "testoise-modules",
		setup(b: any) {
			b.onResolve({ filter: /^tt:\d+$/ }, ({ path }: any) => {
				const m = modules[+path.slice(3)]!;
				return { path: m.path, namespace: seenAs(m) };
			});
			// A style sheet on its own becomes a style sheet: what a module that imports it would get is asked of one.
			b.onLoad({ filter: /./, namespace: "tt-css" }, ({ path }: any) => ({
				loader: "js",
				contents: `import s from ${JSON.stringify("tt-own:" + path)}; module.exports = s;`,
				resolveDir: dirname(path),
			}));
			b.onResolve({ filter: /^tt-own:/ }, ({ path }: any) => ({ path: path.slice(7), namespace: "file" }));
			b.onResolve({ filter: /./ }, (a: any) => (a.importer ? target(a) : undefined));
			for (const l of loaders)
				b.onLoad({ filter: l.filter, namespace: l.namespace }, async (a: any) => {
					const given = await l.fn(a);
					const key = (a.namespace || "file") + "\0" + a.path;
					if (!waits.has(key)) return given;
					return {
						loader: given?.loader ?? a.loader,
						resolveDir: given?.resolveDir,
						contents: o.asyncWrap(String(given?.contents ?? readFileSync(a.path, "utf8"))),
					};
				});
		},
	};

	const build = (entries: string[]) =>
		Bun.build({
			...o.options,
			entrypoints: entries,
			format: "cjs",
			define: { ...o.options.define, "import.meta.require": "__native", "import.meta.env": "process.env", "import.meta.main": "false", "import.meta.webpackHot": "undefined", "import.meta.hot": "undefined" },
			naming: "[dir]/[name]-[hash].[ext]",
			metafile: true,
			sourcemap: "external",
			throw: false,
			plugins: [plugin],
		} as any);
	const seenAs = (m: Module) => (m.ns === "file" && m.path.endsWith(".css") ? "tt-css" : m.ns);
	const label = (m: Module) =>
		seenAs(m) === "file" ? m.path : `${seenAs(m)}:${m.path}`;
	const take = async (m: Module, js: string, map: any) => {
		const lines = js.split("\n");
		let start = lines.findIndex((l) => l.startsWith("(function(exports, require, module"));
		if (start < 0) throw new Error(`not translated: ${label(m)}`);
		let end = lines.length - 1;
		while (end > start && lines[end] !== "})") end--;
		// (What Bun writes before the body has no comment: the first one is the line that names the module. A published
		// bundle holds such lines of its own, further down.)
		let at = start;
		while (at < end && !/(^|\{)\/\/ /.test(lines[at]!)) at++;
		if (at < end && !lines[at]!.endsWith(basename(m.path))) at = end;
		// (The first of the helpers is written on the header's own line.)
		lines[start] = lines[start]!.slice(lines[start]!.indexOf("{") + 1);
		// Ours to give are taken out, what else a module was given stays with it. Each starts at the margin and runs to the next.
		let ours = false;
		const before = lines.slice(start, at).filter((l) => {
			const name = l.match(/^(?:var|function|let|const) ([\w$]+)/)?.[1];
			if (name) ours = HELPERS.has(name);
			return !ours;
		});
		const kept = at < end ? before : lines.slice(start, at),
			from = at < end ? at + 1 : start;
		let code = lines.slice(from, end).join("\n");
		const skip = from - (at < end ? kept.filter((l) => l !== "").length : 0);
		if (at < end && kept.some((l) => l !== "")) code = kept.filter((l) => l !== "").join("\n") + "\n" + code;
		// (What takes a name's place is as long as what stood there: the map's columns are those of Bun's text.)
		const put = (name: RegExp, by: (i: number, before: string) => string) => {
			code = code.replace(name, (found: string, ...got: any[]) => {
				const given = got.slice(0, -2),
					text = by(+given[given.length - 1], given.length > 1 ? given[0] : "");
				return text + " ".repeat(Math.max(0, found.length - text.length));
			});
		};
		put(/\brequire\.resolve\("tt#(\d+)"\)/g, (i) => JSON.stringify(modules[i]!.path));
		put(/__toESM\((?:__require|require)\("tt#(\d+)"\), 1\)/g, (i) =>
			modules[i]!.ns === "mockable" ? `__toESM(__r(${i}))` : `__toESM(__r(${i}), 1)`,
		);
		// (`...require(…)` is a call of ours too: only a single dot before it makes it a member.)
		put(/(?<![\w$]|(?<!\.\.)\.)(?:__require|require)\("tt#(\d+)"\)/g, (i) => `__r(${i})`);
		// (Bun leaves a comment written inside `import(…)` there: its lines stay.)
		// (Longer than what it replaces when the name is kept: a column moves, no line does.)
		code = code.replace(/(?<![.\w$])import\(((?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*)"tt#(\d+)(?:#([^"\n]*))?"\s*\)/g, (found, before, id, spec) => {
			const lines = before.replace(/[^\n]/g, ""),
				was = spec && !spec.includes("*/") ? `/*require("${spec}")*/` : "",
				text = `__imp(${lines}${id}${was}${modules[+id]!.ns === "mockable" ? ", 0" : ""})`;
			return text + " ".repeat(Math.max(0, found.length - text.length));
		});
		if (code.includes("tt#")) throw new Error(`an import left in ${label(m)}: ${JSON.stringify(code.match(/(.{0,200}\n){0,3}.{0,60}tt#.{0,40}/)![0])}`);
		m.deps = [...new Set([...code.matchAll(/\b__(?:r|imp)\(\s*(\d+)[,)/]/g)].map((x) => +x[1]!))];
		// (What is left of `import.meta` would be a syntax error outside a module, and in a string it stays as it is.)
		if (code.includes("import.meta") && !compiles(code))
			code = code.replace(/(?<![.\w$])import\.meta\b/g, `__meta(${JSON.stringify(m.path)})`);
		m.needs = /(?<![\w$]|(?<!\.\.)\.)require\b/.test(code);
		m.strict =
			m.ns === "file" &&
			(/\.(m[jt]s|tsx?)$/.test(m.path) ||
				(/\.m?jsx?$/.test(m.path) && ESM.test(readFileSync(m.path, "utf8"))));
		m.code = code;
		m.skip = skip;
		if (map?.sources?.length) {
			m.source = resolve(cwd, map.sources[0]);
			m.mappings = map.mappings;
		}
		m.done = true;
	};

	const starts = [...o.entries, ...o.setups.flat(), o.run].map((p) => idOf("file", p)),
		tests = o.files.map((p) => idOf("file", p));
	const said = (x: any) =>
		String(x).split("\n")[0] + (x.position ? ` in ${x.position.file}:${x.position.line}: ${x.position.lineText?.slice(0, 120)}` : "");
	// (What the builder holds at once. Larger batches are no faster.)
	const BATCH = 200;
	while (queue.length) {
		const batch = queue.splice(0, BATCH),
			// (A file is given by its path: one a plugin leads to loses what its `tsconfig.json` says of JSX.)
			r: any = await build(batch.map((m) => (seenAs(m) === "file" ? m.path : "tt:" + m.id)));
		if (!r.success) {
			const errors = r.logs.filter((x: any) => x.level === "error");
			const later = errors.filter((x: any) => /Top-level await/.test(x.message));
			let again = false;
			for (const x of later) {
				const m = batch.find((m) => x.position?.file && m.path.endsWith(x.position.file.replace(/^[\w-]+:(wrap:)?/, "")));
				if (m && !waits.has(m.ns + "\0" + m.path)) {
					waits.add(m.ns + "\0" + m.path);
					again = true;
				}
			}
			// A source file that does not parse must not stop the build: the launcher would give the whole suite to
			// `bun test`. It is left out, and only the test files that load it are `bun test`'s.
			for (const x of errors) {
				const file = x.position?.file?.replace(/^[\w-]+:(wrap:)?/, "");
				const m = batch.find((m) => m.ns === "file" && file && resolve(cwd, file) === m.path);
				if (!m || broken.has(m) || parses(readFileSync(m.path, "utf8"), m.path)) continue;
				broken.set(m, said(x));
				m.code = `throw new SyntaxError(${JSON.stringify(said(x))});`;
				m.done = true;
				again = true;
			}
			if (again) {
				queue.unshift(...batch.filter((m) => !m.done));
				continue;
			}
			throw new Error(errors.map(said).join("\n"));
		}
		const of = new Map<string, string>();
		for (const [out, x] of Object.entries<any>(r.metafile.outputs))
			if (x.entryPoint && out.endsWith(".js")) of.set(x.entryPoint, basename(out));
		const outputs = new Map<string, any>(r.outputs.map((x: any) => [basename(x.path), x]));
		for (const m of batch) {
			const name =
				of.get(seenAs(m) === "file" ? m.path.slice(cwd.length + 1) : label(m)) ??
				[...of].find(([e]) => e === label(m) || (seenAs(m) === "file" && resolve(cwd, e) === m.path))?.[1];
			const out = name && outputs.get(name);
			if (!out) throw new Error(`no output for ${label(m)}: ${[...of.keys()].slice(0, 5).join(", ")}`);
			const map = outputs.get(name + ".map");
			await take(m, await out.text(), map ? JSON.parse(await map.text()) : null);
		}
	}

	// What is compiled ahead: what most test files load, up to the bytes given.
	const reach = new Int32Array(modules.length),
		seen = new Int32Array(modules.length);
	let round = 0;
	const walk = (from: number[], add: number) => {
		round++;
		const todo = [...from];
		for (const i of todo) seen[i] = round;
		while (todo.length) {
			const i = todo.pop()!;
			reach[i]! += add;
			for (const d of modules[i]!.deps)
				if (seen[d] !== round) {
					seen[d] = round;
					todo.push(d);
				}
		}
	};
	// (The wrapper of a mocked file that does not parse throws as well, see build.ts.)
	for (const m of modules) {
		const path = m.path.replace(/^wrap:/, "");
		if (m.ns === "mockable" && /\.[mc]?[jt]sx?$/.test(path) && !parses(readFileSync(path, "utf8"), path))
			broken.set(m, `${path} does not parse`);
	}
	walk(starts, o.files.length + 1);
	// (Without what the program starts with there is no program.)
	for (const [m, message] of broken) if (reach[m.id]) throw new Error(message);
	const theirs: string[] = [];
	tests.forEach((t, i) => {
		walk([t], 1);
		if ([...broken.keys()].some((m) => seen[m.id] === round)) theirs.push(o.files[i]!);
	});
	// A compiled program's built-ins can be replaced only where its own code is seen to assign them: those assigned by
	// code that is read from disk are assigned here too, in a function nothing calls.
	const builtins = new Set(Object.getOwnPropertyNames(globalThis));
	for (const n of ["undefined", "NaN", "Infinity", "eval", "arguments"]) builtins.delete(n);
	const assigned = new Set<string>();
	// (Looked for from each `=` back: asked for a name first, every name of every module would be tried.)
	const EQUALS = /=(?![=>])/g,
		SPACE = /\s/,
		NAME = /[\w$]/;
	for (const { code } of modules)
		for (EQUALS.lastIndex = 0; EQUALS.test(code); ) {
			let end = EQUALS.lastIndex - 1;
			const two = code.slice(end - 2, end);
			if (two === "||" || two === "&&" || two === "??") end -= 2;
			while (end > 0 && SPACE.test(code[end - 1]!)) end--;
			let start = end;
			while (start > 0 && NAME.test(code[start - 1]!)) start--;
			if (start === end) continue;
			const name = code.slice(start, end);
			if (builtins.has(name)) assigned.add(name);
		}
	const isTest = new Set(tests);
	const core = new Set<number>();
	let bytes = 0;
	for (const m of modules
		.filter((m) => !isTest.has(m.id))
		.sort((a, b) => reach[b.id]! - reach[a.id]! || a.code.length - b.code.length || a.id - b.id)) {
		// (What the program starts with is compiled whatever its size: it sets up the built-ins the tests see.)
		if (bytes + m.code.length > o.core && reach[m.id]! <= o.files.length) continue;
		bytes += m.code.length;
		core.add(m.id);
	}

	const out = o.out,
		sections: [number, number, number, string, string][] = []; // line, lines, skip, source, mappings
	const count = (s: string) => {
		let n = 1;
		for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n", i + 1)) n++;
		return n;
	};
	const head = (m: Module) =>
		`function (exports, module) {${m.strict ? ' "use strict";' : ""}${m.needs ? ` var require = __dyn(${JSON.stringify(dirname(m.path))});` : ""}`;
	// (A file is written piece by piece, with the line each piece starts at.)
	const file = (first: string) => {
		const parts = [first];
		let line = count(first) + 1;
		return {
			add(text: string) {
				parts.push(text);
				const at = line;
				line += count(text);
				return at;
			},
			get lines() {
				return line - 1;
			},
			write: (path: string) => pieces(path, parts, "", "\n", ""),
		};
	};
	// Written piece by piece: joined first, the whole would be held twice more, as text and as the bytes of it.
	const pieces = (path: string, parts: Iterable<string>, head: string, after: string, tail: string) => {
		const fd = openSync(path, "w");
		writeFileSync(fd, head);
		for (const p of parts) writeFileSync(fd, p + after);
		writeFileSync(fd, tail);
		closeSync(fd);
	};
	const section = (m: Module, at: number) => {
		if (m.mappings) sections.push([at, count(m.code), m.skip, m.source, m.mappings]);
	};
	const factory = (to: ReturnType<typeof file>, m: Module, above: number) => {
		const at = to.add(`__f[${m.id}] = ${head(m)}\n${m.code}\n};`);
		section(m, above + at + 1);
	};
	const main = file(RUNTIME);
	for (const m of modules) if (core.has(m.id)) factory(main, m, 0);
	main.add(`globalThis.__testoiseAssigns = (v) => { ${[...assigned].map((n) => `${n} = v;`).join(" ")} };`);
	const restPath = out + "/rest.cjs";
	// (Named as the program runs: a path the compiler can read it would compile.)
	const load = [
		`__native(process.env.TESTOISE_OUT + "/rest.cjs")(__H);`,
		"",
	];
	const entry = async (p: string) => {
		const id = ids.get("file\0" + p)!;
		return `{ const x = __r(${id}); if (x.__tla) await x.__tla; }`;
	};
	// The test files: each in a file of its own, read by the copy that runs it.
	const each = tests.map((id) => ({ m: modules[id]!, path: `${out}/tests/t${id}.cjs`, name: `t${id}.cjs` }));
	const tail = [
		`function __test(id, name, above) {`,
		`  (globalThis.__testoiseMoved ??= new Map()).set(name, above);`,
		`  __f[id] ??= __native(process.env.TESTOISE_OUT + "/tests/" + name)(__H);`,
		`  const x = __r(id);`,
		`  return x.__tla ? x.__tla.then(() => x) : x;`,
		`}`,
	];
	const starting: string[] = [];
	for (const p of o.entries) starting.push(await entry(p));
	const { run, setups } = { run: ids.get("file\0" + o.run)!, setups: o.setups };
	const setupCalls: string[] = [];
	if (setups.length > 1)
		for (const list of setups) {
			const calls: string[] = [];
			for (const p of list) calls.push(await entry(p));
			setupCalls.push(`  async () => { ${calls.join(" ")} },`);
		}
	// (How many lines main.js will have: the other files' lines are numbered after it, for one source map.)
	const list = (above: number[]) =>
		[
			...load,
			...starting,
			`await __r(${run}).run({`,
			...each.map(
				({ m, name }, i) =>
					`  ${JSON.stringify(m.path)}: () => Promise.resolve().then(() => __test(${m.id}, ${JSON.stringify(name)}, ${above[i]})),`,
			),
			`}, ${JSON.stringify(o.vitest)}, [`,
			...setupCalls,
			`]);`,
			...tail,
		].join("\n");
	const total = main.lines + count(list(each.map(() => 0)));
	const rest = file(`${READY}module.exports = function (__H) {\nconst { ${GIVEN}, __f } = __H;`);
	for (const m of modules) if (!core.has(m.id) && !isTest.has(m.id)) factory(rest, m, total);
	rest.add("};})");
	let virtual = total + rest.lines;
	const above: number[] = [];
	mkdirSync(out + "/tests", { recursive: true });
	for (const { m, path } of each) {
		const text = `module.exports = function (__H) { const { ${GIVEN} } = __H; return ${head(m)}\n${m.code}\n}; };\n`;
		writeFileSync(path, text);
		above.push(virtual);
		section(m, virtual + 2);
		virtual += count(text);
	}
	load[1] = `(globalThis.__testoiseMoved ??= new Map()).set("rest.cjs", ${total});`;
	main.add(list(above));
	main.write(out + "/main.js");
	rest.write(restPath);
	sections.sort((a, b) => a[0] - b[0]);
	const map = (function* () {
		for (const [i, x] of sections.entries()) yield (i ? "," : "") + JSON.stringify(x);
	})();
	pieces(out + "/main.map", map, '{"sections":[', "", "]}");
	if (process.env.TESTOISE_VERBOSE)
		process.stderr.write(
			`translated ${modules.length} modules; ${core.size} (${(bytes / 1e6).toFixed(1)} MB) of them compiled ahead, ${waits.size} that await at their top\n`,
		);
	return { inputs: modules.map((m) => m.path), theirs };
};
