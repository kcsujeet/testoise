// build.ts <out dir> <testoise dir>: one program from what was collected: Vitest's worker, the packages, the page, and every module as a function.
import {
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { keep } from "../core/called-off";
import { own } from "./own";

const [out, testoise] = process.argv.slice(2) as string[],
	here = import.meta.dir,
	t0 = performance.now();
const { edit, restartable } = await import(testoise + "/src/dom/edits.ts");
const { KEYS, LIST, settable } = await import(here + "/../core/emit.ts");
const T = JSON.parse(readFileSync(out + "/mods.json", "utf8"));
const want = createRequire(T.root + "/x.js");
const externals = new Map<string, string>();
const bodies = new Map<string, any>();
for (const [pi, p] of (T.projects as any[]).entries())
	for (const [key, m] of Object.entries<any>(p.fetched)) {
		if ("externalize" in m) {
			if (m.type !== "builtin" && m.externalize !== "/@vite/client")
				externals.set(m.externalize, m.externalize);
		} else if (!bodies.has(m.id)) bodies.set(m.id, m);
		// Another project may write the same module's imports differently.
		else if (bodies.get(m.id).code !== m.code)
			bodies.set(`${pi}|${m.id}`, { ...m, id: `${pi}|${m.id}` });
	}
// Vitest asks for its own package by name.
externals.set("vitest", "vitest");
// A package that finds files beside itself (a native part, its own data) does not work from inside the program: it is loaded from disk.
function fromDisk(path: string) {
	for (let d = dirname(path); d.includes("/node_modules/"); d = dirname(d)) {
		if (!existsSync(d + "/package.json")) continue;
		const j = JSON.parse(readFileSync(d + "/package.json", "utf8"));
		if (!j.name) continue;
		return !!(
			j.optionalDependencies ||
			j.gypfile ||
			/\b__(dir|file)name\b|import\.meta\.(url|dir)/.test(
				readFileSync(path, "utf8"),
			)
		);
	}
	return false;
}
// (The compiler sees through `disk("path")` and puts the file in the program, where a CommonJS file keeps its `__dirname` but an ES
// module's `import.meta` names the program: a package that reads it, anywhere it imports from, is asked for by a name the compiler
// cannot see, and so is really loaded from where it is.)
const away: string[] = [];
const readsPlace = (entry: string) => {
	const seen = new Set([entry]),
		scan = new Bun.Transpiler({ loader: "js" });
	for (const file of seen) {
		let text = "";
		try {
			text = readFileSync(file, "utf8");
		} catch {
			continue;
		}
		if (/\bimport\.meta\.(url|dir|dirname|filename|path|resolve)\b/.test(text))
			return true;
		for (const { path } of scan.scanImports(text))
			if (!/^(node|bun):/.test(path) && seen.size < 300)
				try {
					const next = Bun.resolveSync(path, dirname(file));
					if (/\.[cm]?js$/.test(next)) seen.add(next);
				} catch {}
	}
	return false;
};
const thunks = [...externals.keys()].map((k) => {
	let path = k.startsWith("file://") ? new URL(k).pathname : k;
	if (!path.startsWith("/")) path = Bun.resolveSync(path, T.root);
	return `${JSON.stringify(k)}: ${!fromDisk(path) ? `() => import(${JSON.stringify(path)})` : readsPlace(path) ? `() => disk(AWAY[${away.push(path) - 1}]!)` : `() => disk(${JSON.stringify(path)})`}`;
});
// Loaded from disk with require: an import() there is translated on another thread, which a copy does not have (it would wait for ever).
const DISK = `const disk = async (p: string) => { const m = require(process.env.__NOWHERE || p); return Object.prototype.toString.call(m) === '[object Module]' ? m : Object.assign({}, m, { default: m }) }\n`;
writeFileSync(
	out + "/entry.ts",
	DISK +
		`const AWAY: string[] = JSON.parse(${JSON.stringify(JSON.stringify(away))})\nimport ${JSON.stringify(here + "/worker.ts")}\n;(globalThis as any).__externals = {\n${thunks.join(",\n")}\n}\n`,
);
const swap = (s: string, from: string, to: string) => {
	if (!s.includes(from))
		throw new Error("no longer there: " + from.slice(0, 80));
	return s.replace(from, () => to);
};
const patch = {
	name: "ahead",
	setup(b: any) {
		// Vitest's own jsdom and happy-dom environments ask for the package by name: the project's, from where it is.
		b.onResolve({ filter: /^(jsdom|happy-dom)$/ }, (a: any) => {
			try {
				return { path: Bun.resolveSync(a.path, T.root), external: true };
			} catch {
				return { path: a.path, external: true };
			}
		});
		// A package asked for that is not installed (an optional engine, say) fails when the code runs, as in Node, not the build.
		b.onResolve({ filter: /^[^./#]/ }, (a: any) => {
			if (a.importer && /^(require|dynamic)/.test(a.kind))
				try {
					if (a.kind.startsWith("require"))
						createRequire(a.importer).resolve(a.path);
					else Bun.resolveSync(a.path, dirname(a.importer));
				} catch {
					return { path: a.path, external: true };
				}
		});
		// A package that brings a program or addon of its platform looks for it from its own folder: it stays where it is.
		const native = new Map<string, string | null>();
		b.onResolve({ filter: /^[^.#]/ }, (a: any) => {
			if (!a.importer) return;
			try {
				// (What Vite left outside is imported by its whole path: the package is read from the path.)
				const at = a.path.startsWith("/")
						? a.path
						: Bun.resolveSync(a.path, dirname(a.importer)),
					found = at.match(/^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/);
				if (!found) return;
				const own = found[0] + "/package.json";
				if (!native.has(own))
					native.set(
						own,
						Object.keys(
							JSON.parse(readFileSync(own, "utf8")).optionalDependencies ?? {},
						).some((d) => /(darwin|linux|win32)[-_](x64|arm64)/.test(d))
							? own
							: null,
					);
				return native.get(own) ? { path: at, external: true } : undefined;
			} catch {
				return;
			}
		});
		b.onResolve({ filter: /^vitest(\/worker)?$/ }, (a: any) => ({
			path: Bun.resolveSync(a.path, T.root),
		}));
		b.onLoad(
			{ filter: /vitest\/dist\/module-evaluator\.js$/ },
			({ path }: any) => {
				let s = readFileSync(path, "utf8");
				// (Vitest 4.1 passes the arguments one by one, 5 as a list: the part before them is the same)
				s = swap(
					s,
					"vm.runInThisContext(wrappedCode, options))(",
					"(globalThis.__vite_code(module.id) ?? vm.runInThisContext(wrappedCode, options)))(",
				);
				s = swap(s, ": import(file))", ": globalThis.__vite_ext(file))");
				// What a CommonJS package gives is wrapped in a Proxy, asked on every read of a name. The wrapper stays what a module sees as the namespace; see `direct`.
				s = swap(
					s,
					"const { Proxy, Reflect } = this.primitives;\n\t\treturn new Proxy(mod, {",
					"const { Proxy: P, Reflect } = this.primitives, Proxy = function (mod, how) { return globalThis.__twin(new P(mod, how), namespace, mod, defaultExport); };\n\t\treturn new Proxy(mod, {",
				);
				return { contents: s, loader: "js" };
			},
		);
		b.onLoad(
			{ filter: /vite\/dist\/node\/module-runner\.js$/ },
			({ path }: any) => ({
				contents: swap(
					readFileSync(path, "utf8"),
					"return import(filepath);",
					"return globalThis.__vite_ext(filepath);",
				),
				loader: "js",
			}),
		);
		// Vitest finds the file that called vi.mock in a stack trace. Here that line is a line of the one program.
		b.onLoad(
			{ filter: /vitest\/dist\/chunks\/(index|test)\.[\w-]+\.js$/ },
			({ path }: any) => {
				let s = readFileSync(path, "utf8");
				const was =
					'return parseSingleStack(stackArray[importerStackIndex + 1])?.file || "";';
				if (s.includes(was))
					s = s.replace(
						was,
						() =>
							'const at = parseSingleStack(stackArray[importerStackIndex + 1]); return (at && (globalThis.__where(at.file, at.line) ?? at.file)) || "";',
					);
				// Vitest 4.1 says the same in other words.
				s = s.replace(
					/return parseSingleStack\((stackArray\[stackArray\.findLastIndex\([\s\S]*?\) \+ 1\])\)\?\.file \|\| "";/,
					(_, line) =>
						`const at = parseSingleStack(${line}); return (at && (globalThis.__where(at.file, at.line) ?? at.file)) || "";`,
				);
				// A compiled program keeps built-ins such as Uint8Array where they are: Vitest, laying a real jsdom over the global names, passes them by.
				if (s.includes("function populateGlobal("))
					s = swap(
						swap(
							s,
							"Object.defineProperty(global, key, {",
							"try { Object.defineProperty(global, key, {",
						),
						"configurable: true\n\t\t});\n\t}\n\tglobal.window = global;",
						'configurable: true\n\t\t}); } catch (e) { if (!String(e).includes("read-only")) throw e; keys.delete(key); originals.delete(key); }\n\t}\n\tglobal.window = global;',
					);
				return { contents: s, loader: "js" };
			},
		);
		// The environment reads the page's text and runs it; here the page is part of the program.
		b.onLoad({ filter: /dist\/vitest\/environment\.js$/ }, ({ path }: any) => {
			let s = readFileSync(path, "utf8");
			s = swap(s, 'code = fs.readFileSync(file, "utf8")', 'code = ""');
			s = swap(
				s,
				"new vm.Script(code, { filename: file }).runInThisContext();",
				"globalThis.__page();",
			);
			return { contents: s, loader: "js" };
		});
		// testoise's small edits to React and Emotion, made at build time instead of as Node loads them.
		b.onLoad(
			{ filter: /\/node_modules\/(react|react-dom|@emotion)\// },
			({ path }: any) => {
				if (!/\.(c|m)?js$/.test(path)) return;
				const before = readFileSync(path, "utf8");
				let s = restartable(path, before);
				if (s !== before)
					s +=
						'\n;(process[Symbol.for("testoise.restart")] ??= new Set()).add(exports.__restart);';
				s = edit(path, s);
				return { contents: s, loader: "js" };
			},
		);
		// Where a package's own module is: in one program `import.meta` names the program, and a package that looks for a file beside
		// itself, or resolves another from itself, would look there. (Vite's modules have theirs from Vite; CommonJS has __requireAt.)
		b.onLoad({ filter: /\/node_modules\/.*\.m?js$/ }, ({ path }: any) => {
			if (/\/node_modules\/(vite|vitest|@vitest)\//.test(path)) return;
			const s = readFileSync(path, "utf8");
			if (!s.includes("import.meta.")) return;
			const is: Record<string, string> = {
				url: JSON.stringify(pathToFileURL(path).href),
				dirname: JSON.stringify(dirname(path)),
				dir: JSON.stringify(dirname(path)),
				filename: JSON.stringify(path),
				path: JSON.stringify(path),
			};
			return {
				contents: s
					.replace(
						/\bimport\.meta\.resolve\(/g,
						() => `globalThis.__resolveFrom(${JSON.stringify(path)}, `,
					)
					.replace(
						/\bimport\.meta\.(url|dirname|dir|filename|path)\b/g,
						(_, name) => is[name]!,
					),
				loader: "js",
			};
		});
	},
};
const built = await Bun.build({
	entrypoints: [out + "/entry.ts"],
	target: "bun",
	format: "cjs",
	throw: false,
	plugins: [patch],
	external: ["@edge-runtime/vm", "@emotion/*"],
	define: {
		"process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV ?? "test"),
		// A compiled program locks Object.keys, which the page changes to hide a node's inner fields: the matchers and printers ask the page's own.
		"Object.keys": "__keys",
	},
} as any);
if (!built.success) {
	console.log(
		built.logs
			.map((l: any) => `${l} (in ${l.position?.file ?? l.referrer ?? "?"})`)
			.join("\n"),
	);
	process.exit(1);
}
let runtime = (await built.outputs[0]!.text())
	.replace(/^\/\/ @bun[^\n]*\n/, "")
	.trim()
	.replace(/;?$/, "")
	// Node gives every CommonJS module a `require` of its own; React takes the real `setImmediate` through it, and without it
	// falls back to a MessageChannel, whose turns come in another order.
	.replace(/\(mod = \{ exports: \{\} \}\)/g, "(mod = { exports: {}, require })")
	// An inline snapshot is written where the test's source has it, not where the program has it.
	.replace(
		"const stack = this.environment.processStackTrace?.(_stack) || _stack;",
		"const stack = globalThis.__source(_stack);",
	);
// Which `exports` a CommonJS package's namespace was made from.
let cjs = 0;
runtime = runtime.replace(
	/(": \(\) => Promise\.resolve\(\)\.then\(\(\) => )__toESM\((require_[\w$]+\(\))\)\)/g,
	(_, a, r) => (cjs++, `${a}globalThis.__cjs(__toESM(${r}), ${r}))`),
);
// A CommonJS module that asks for a name only known as it runs (`require(name)`, `require.resolve(...)`) asks from its own folder, as
// under Node: the bundler leaves those calls to the program's `require`, which would look from where the program is.
runtime = runtime.replace(
	/\n\/\/ (\S+)\nvar require_[\w$]+ = __commonJS\(function\([^)]*\) \{(\n  "use strict";)?/g,
	(head, path, _strict, at, all) => {
		const body = all.slice(at + head.length, all.indexOf("\n});\n", at));
		if (!/(?<![\w$.])require(\.resolve\(|\((?!["'`)]))/.test(body)) return head;
		return `${head}\n  var require = globalThis.__requireAt(${JSON.stringify(resolve(out, path))});`;
	},
);
if (!runtime.includes("globalThis.__source(_stack)"))
	throw new Error("no longer there: the place of an inline snapshot");
// `import * as React from 'react'` and `import { useRef } from 'react'` become `__vite_ssr_import_0__.useRef`: a read through Vitest's Proxy
// and the bundler's getter to the package's own `exports.useRef`. Written as `__vite_ssr_imporT_0__.useRef` it reads `exports` itself:
// for a package without `__esModule` the two give the same for every name but `default`, whatever was assigned since (worker.ts, `__twin`).
// Everything else (the namespace passed on, a mocked package) stays as it is. The names are of one length: no column moves.
const { NAMES, writer } = await import(here + "/body");
const written = writer(T);
const list = [...bodies.values()];
// The translator's own source map comes with a module's code. In one file with other modules the engine reads the last one as the
// whole file's (uncompiled runs): places in stack traces then name another file, and an inline snapshot cannot be found.
// Places are read back here from __lines and maps.json.
const mods = list.map(
	(m) =>
		`__def(${JSON.stringify(m.id)}, async (${NAMES}) => ${written(m.code.replace(/^\/\/# sourceMappingURL=data:\S+$/gm, ""), m.file)});`,
);
writeFileSync(
	out + "/maps.json",
	JSON.stringify(
		Object.fromEntries(
			list.filter((m) => m.map).map((m) => [m.file ?? m.id, m.map]),
		),
	),
);
const tables = {
	made: {
		update: T.update,
		allowOnly: T.allowOnly,
		testNamePattern: T.testNamePattern,
	},
	projects: T.projects.map((p: any) => ({
		alias: p.alias,
		root: p.root,
		gc: p.gc,
		environment: p.environment,
		config: p.config,
		providedContext: p.providedContext,
		snapshots: p.snapshots,
		resolved: p.resolved,
		missing: p.failed
			.filter((f: any[]) =>
				/^(Failed to (resolve|load url) |Cannot find (module|package) )/.test(
					String(f[2]),
				),
			)
			.map((f: any[]) => f[0]),
		fetched: Object.fromEntries(
			Object.entries<any>(p.fetched).map(([k, { code, map, ...m }]) => [k, m]),
		),
	})),
};
let page = readFileSync(testoise + "/dist/dom/page.js", "utf8");
// A compiled program locks built-in objects. Number text keeps the engine's own method (the page only made it faster),
// and Intl is replaced as a whole instead of member by member.
page = swap(
	page,
	"N2.toLocaleString = function(l, o) {",
	"globalThis.__numberText = function(l, o) {",
);
const engine =
	page.match(/var \w+ = Intl\.NumberFormat[,;]/)?.[0] ??
	"var F = Intl.NumberFormat";
page = swap(
	page,
	engine,
	"globalThis.Intl = Object.create(Intl, Object.getOwnPropertyDescriptors(Intl));\n  " +
		engine,
);
page = swap(
	page,
	"Intl[n2] = p;",
	"Object.defineProperty(Intl, n2, { value: p, writable: true, configurable: true });",
);
// Bun's global names that this project's Node does not have are taken away, the rest is listed or not as Node does, and the program's own names are not listed.
const OURS =
	"__B __T __atExit __requireAt __resolveFrom __cjs __def __direct __externals __forked __fromPackage __lines __mods __numberText __out __page __project __source __start __twin __vite_code __vite_ext __warm __where".split(
		" ",
	);
const names = `{ const node = ${JSON.stringify(T.names)}; for (const k of Object.getOwnPropertyNames(globalThis)) { const d = Object.getOwnPropertyDescriptor(globalThis, k); if (!d.configurable) continue; if (!(k in node)) delete globalThis[k]; else if (d.enumerable !== !!node[k]) try { Object.defineProperty(globalThis, k, { ...d, enumerable: !!node[k] }) } catch {} }
  for (const k of ${JSON.stringify(OURS)}) Object.defineProperty(globalThis, k, { value: undefined, writable: true, configurable: true }) }
${KEYS}${LIST}`;
// A compiled program locks the built-in objects, except the properties its own code is seen to assign. A test that spies on one
// (`vi.spyOn(Date.prototype, 'getTimezoneOffset')`) names it in a way the build does not read: say it in a way it does, in code that never runs.
const assigned = new Set<string>();
for (const m of list)
	for (const x of m.code.matchAll(
		/spyOn\)?\(\s*((?:globalThis\.)?(?:Array|ArrayBuffer|Boolean|Date|Error|Function|JSON|Map|Math|Number|Object|Promise|Reflect|RegExp|Set|String|Symbol|WeakMap|WeakSet|Intl(?:\.[A-Z]\w+)?|Atomics|BigInt|DataView|Uint8Array)(?:\.prototype)?)\s*,\s*["'](\w+)["']/g,
	))
		assigned.add(`${x[1]}.${x[2]}`);
// The same through another name for the object (`const array_prototype = Array.prototype`, then, in any module,
// `array_prototype.includes = ...`).
const aliases = new Map<string, string>();
for (const m of list)
	for (const x of m.code.matchAll(
		/(?<![\w$.])([\w$]+)\s*=\s*((?:Array|Boolean|Date|Error|Function|Map|Number|Object|Promise|RegExp|Set|String|Symbol|WeakMap|WeakSet)\.prototype)\s*[;,\n]/g,
	))
		aliases.set(x[1]!, x[2]!);
if (aliases.size) {
	const set = new RegExp(
		`(?<![\\w$])(${[...aliases.keys()].map((n) => n.replaceAll("$", "\\$")).join("|")})\\.([\\w$]+)\\s*=(?![=>])`,
		"g",
	);
	for (const m of list)
		for (const x of m.code.matchAll(set))
			assigned.add(`${aliases.get(x[1]!)}.${x[2]}`);
}
const never = assigned.size
	? `if (globalThis.__never) { ${[...assigned].map((a) => `${a} = 0;`).join(" ")} }\n`
	: "";
// The compiler's time grows much faster than a file's length (20 MB of packages: 60 s; the same as 1 MB files: 8 s). A CommonJS package
// is a closed function but for the bundle's own top-level names: each goes to a file of its own group, and is handed those names when first required.
const { split } = await import(here + "/split");
const cut = split(runtime, names + never);
// (`#PACKAGES#`: where the files that hold the bodies are required, once the global names are as they will be)
let head = `${names}${never}globalThis.__B = {};\n#PACKAGES#\n${cut.main}(exports, require, module, __filename, __dirname);\nglobalThis.__T = ${JSON.stringify(tables)};\nglobalThis.__page = function () {\n${page}\n};\n`;
// Where each module begins, to tell which module a line of the program is in.
const lines: [number, string][] = [];
// The packages come first; the bundler names each in a comment.
const bundles: { text: string; lines: [number, string][]; line: number }[] = [];
for (const c of cut.bodies) {
	let part = bundles.at(-1);
	if (!part || part.text.length + c.text.length > 1e6)
		bundles.push(
			(part = {
				text:
					"// @bun @bun-cjs\n(function(exports, require, module, __filename, __dirname) {" +
					LIST.trimEnd() +
					"\n",
				lines: [],
				line: 3,
			}),
		);
	if (c.path) part.lines.push([part.line, resolve(out, c.path)]);
	part.text += c.text;
	part.line += c.text.split("\n").length - 1;
}
head = head.replace("#PACKAGES#", () =>
	bundles.map((_, n) => `require("./pkg${n + 1}.cjs");`).join(""),
);
head.split("\n").forEach((text, i) => {
	const m = /^\/\/ (\S+\.[cm]?[jt]sx?)$/.exec(text);
	if (m && i) lines.push([i + 1, resolve(out, m[1]!)]);
});
// Bun compiles separate files side by side, so the modules are spread over several, about 1 MB each.
type Part = {
	text: string[];
	lines: [number, string][];
	line: number;
	size: number;
};
const parts: Part[] = [];
mods.forEach((text, i) => {
	let part = parts.at(-1);
	if (!part || part.size > 1e6)
		parts.push(
			(part = {
				text: [
					"// @bun @bun-cjs\n(function(exports, require, module, __filename, __dirname) {" +
						LIST.trimEnd(),
				],
				lines: [],
				line: 4,
				size: 0,
			}),
		);
	part.lines.push([part.line, list[i].file ?? list[i].id]);
	part.text.push(text);
	part.line += text.split("\n").length;
	part.size += text.length;
});
rmSync(out + "/patch.json", { force: true });
for (const f of readdirSync(out))
	if (/^(part|pkg)\d+\.cjs$/.test(f)) rmSync(out + "/" + f);
parts.forEach((part, n) =>
	writeFileSync(
		`${out}/part${n + 1}.cjs`,
		settable(part.text.join("\n")) + "\n})\n",
	),
);
bundles.forEach((b, n) =>
	writeFileSync(`${out}/pkg${n + 1}.cjs`, settable(b.text) + "})\n"),
);
const places = Object.fromEntries([
	["full.cjs", lines],
	...bundles.map((b, n) => [`pkg${n + 1}.cjs`, b.lines]),
	...parts.map((part, n) => [`part${n + 1}.cjs`, part.lines]),
]);
// (the "@base-ui/" spelling in warm.ts only widens what is left out)
const { warm } = await import(here + "/warm");
const warmed = T.projects.map((p: any) =>
	warm(p, +(process.env.WARM_MIN ?? 2)),
);
console.log(
	"warm-up modules",
	warmed.map((w: string[]) => w.length).join(" + "),
);
// Uncompiled, Bun takes a `// @bun` file one byte for one character: a minus sign in a test would arrive as three. There the parts are read
// as the UTF-8 they are and evaluated, the same text on the same lines (run-fork.ts says PLAIN_TEXT). The compiled program keeps its require.
const TEXT = `const __text = (f) => { (0, eval)(require('node:fs').readFileSync(f, 'utf8') + '\\n//# sourceURL=' + f)(module.exports, require, module, f, ${JSON.stringify(out)}) };\n`;
const all = `${head}${TEXT}${parts.map((_, n) => `process.env.PLAIN_TEXT ? __text(${JSON.stringify(`${out}/part${n + 1}.cjs`)}) : require("./part${n + 1}.cjs");`).join("\n")}\nglobalThis.__warm = ${JSON.stringify(warmed)};\nglobalThis.__lines = ${JSON.stringify(places)};\nglobalThis.__out = ${JSON.stringify(out)};\nglobalThis.__start();\n`;
writeFileSync(out + "/full.cjs", settable(all));
// Which module a line of the program is in, for the stacks of a report (report.mjs).
writeFileSync(out + "/lines.json", JSON.stringify(places));
// What the program was made of: run-fork.ts builds again when one of these was edited since, and always when a file could not be loaded.
const files = new Set<string>(
	[
		...T.settings,
		...(T.projects as any[]).flatMap((p) =>
			Object.values<any>(p.fetched).map((m) => m.file),
		),
	].filter(
		(f) =>
			f &&
			(!f.includes("/node_modules/") || f.endsWith(".modules.yaml")) &&
			existsSync(f),
	),
);
// And the package.json that speaks for each of them: `main`, `exports` and `imports` decide what an import means.
const passed = new Set<string>();
for (const f of [...files])
	for (let d = dirname(f); d[0] === "/" && !passed.has(d); d = dirname(d)) {
		passed.add(d);
		const j = d + "/package.json";
		if (existsSync(j)) {
			files.add(j);
			break;
		}
		if (d === "/") break;
	}
// What each folder of the project holds, so that a file saved by writing a new one in its place is not taken for a new file.
const listings: Record<string, string> = {};
for (const f of files)
	for (
		let d = dirname(f);
		!listings[d] &&
		(T.projects as any[]).some((p) => (d + "/").startsWith(p.root + "/"));
		d = dirname(d)
	)
		listings[d] = readdirSync(d).sort().join("/");
// An import that resolves to nothing stays so until something is installed or added, which is seen; another failure is tried again.
// A module Vite could not translate is tried again by the next run. One that fails the same way twice, from the same files, is not: it
// would have every run build the whole program.
const broken = JSON.stringify(
		(T.projects as any[])
			.flatMap((p) =>
				p.failed
					.filter(
						(f: any[]) =>
							!/^(Failed to (resolve|load url) |Cannot find (module|package) )/.test(
								String(f[2]),
							),
					)
					.map((f: any[]) => f.join(" ")),
			)
			.sort(),
	),
	before = existsSync(out + "/broken.json")
		? readFileSync(out + "/broken.json", "utf8")
		: "";
writeFileSync(out + "/broken.json", broken);
keep(
	out + "/files.json",
	JSON.stringify({
		by: own(),
		listings,
		at: broken !== "[]" && broken !== before ? 0 : T.at,
		vars: T.vars,
		dirs: T.dirs,
		absent: T.absent,
		files: [...files],
	}),
);
writeFileSync(
	out + "/jobs.json",
	JSON.stringify(
		T.projects.map((p: any) => ({
			name: p.name,
			root: p.root,
			files: p.files,
		})),
	),
);
console.log(
	"modules",
	bodies.size,
	"externals",
	externals.size,
	"size MB",
	(
		(all.length +
			[
				...parts.map((p) => p.size),
				...bundles.map((b) => b.text.length),
			].reduce((n, p) => n + p, 0)) /
		1e6
	).toFixed(1),
	"files",
	parts.length + bundles.length + 1,
	"in",
	Math.round(performance.now() - t0),
	"ms",
);
