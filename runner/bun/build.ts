import { createRequire } from "node:module";
// One program: the page, the preloads, the scheduler and every test file, translated by Bun module by module.
import { maskTemplates, useBabel } from "../core/pure";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { edit } from "../../src/dom/edits.ts";
import { parses, translate } from "./translate";

const here = import.meta.dir,
	testoise = resolve(here, "../..");
// In the order `bun test` takes them: a folder's files as the system lists them, then its folders, level by level.
const TEST = /(\.|_)(test|spec)\.(js|jsx|ts|tsx|mjs|cjs|mts|cts)$/;
export const testFiles = (cwd: string, root: string, ignore: string[] = []) => {
	const out: string[] = [],
		dirs = [join(cwd, root)],
		not = ignore.map((p) => new Bun.Glob(p));
	// (The folder the search starts in comes out sorted, those below it as they are listed.)
	for (let i = 0; i < dirs.length; i++)
		for (const e of i
			? readdirSync(dirs[i]!, { withFileTypes: true })
			: readdirSync(dirs[0]!, { withFileTypes: true }).sort((a, b) =>
					a.name < b.name ? -1 : 1,
				)) {
			const p = join(dirs[i]!, e.name),
				rel = p.slice(cwd.length + 1);
			if (not.some((g) => g.match(rel))) continue;
			if (e.isDirectory()) {
				if (e.name !== "node_modules" && !e.name.startsWith(".")) dirs.push(p);
			} else if (TEST.test(e.name)) out.push(p);
		}
	return out;
};
// Several passes look at the project's own files: each is read once.
const held = new Map<string, string>();
const source = (p: string) => {
	let src = held.get(p);
	if (src === undefined) held.set(p, (src = readFileSync(p, "utf8")));
	return src;
};
// Files that are no test file and replace a module or spy on one (a helper a test imports, as `test-utils/motion-mock.ts`):
// their mocks and spies are as those of a test file.
const replacers = (cwd: string) => {
	const out: string[] = [],
		dirs = [cwd];
	for (let i = 0; i < dirs.length; i++)
		for (const e of readdirSync(dirs[i]!, { withFileTypes: true })) {
			const p = join(dirs[i]!, e.name);
			if (e.isDirectory()) {
				if (e.name !== "node_modules" && !e.name.startsWith(".")) dirs.push(p);
			} else if (/\.[mc]?[jt]sx?$/.test(e.name)) {
				// (Looked for in the bytes first: most files have none of these, and need not be made into text.)
				const bytes = readFileSync(p);
				if (![".mock(", ".module(", ".doMock(", "spyOn("].some((w) => bytes.includes(w)))
					continue;
				const src = source(p);
				if (
					src.match(MOCKS) ||
					(/\bimport\s+\*\s+as\s/.test(src) && /\bspyOn\(/.test(src))
				)
					out.push(p);
			}
		}
	return out;
};
// A project that still has its Jest config is one moved from Jest: its tests count on two things Jest does and `bun test`
// does not (see `standing` below, and `spyOn` on a getter in rt/mocks.ts).
export const JEST_CONFIGS = ["js", "ts", "mjs", "cjs", "cts", "json"].map((e) => "jest.config." + e);
export const fromJest = (cwd: string) => {
	if (JEST_CONFIGS.some((f) => existsSync(join(cwd, f)))) return true;
	try {
		return "jest" in JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
	} catch {
		return false;
	}
};
// `__mocks__` folders, used as `bun test` uses them, where `jest.mock` names a module without a factory: a file beside
// the module stands in for it, and so does one in the project's own folder named after a package. In a project from
// Jest, one named after a package stands in for it wherever it is imported (`standing`), from whichever folder.
const EXT = /\.[mc]?[jt]sx?$/;
const manualMocks = (cwd: string, jest: boolean) => {
	const beside = new Map<string, string>(),
		packages = new Map<string, string>(),
		standing = new Map<string, string>(),
		files: string[] = [],
		dirs = [cwd];
	for (let i = 0; i < dirs.length; i++)
		for (const e of readdirSync(dirs[i]!, { withFileTypes: true })) {
			const p = join(dirs[i]!, e.name);
			if (e.isDirectory()) {
				if (e.name !== "node_modules" && !e.name.startsWith(".")) dirs.push(p);
			} else if (EXT.test(e.name) && p.includes("/__mocks__/")) files.push(p);
		}
	for (const f of files) {
		const at = f.lastIndexOf("/__mocks__/"),
			folder = f.slice(0, at),
			name = f.slice(at + "/__mocks__/".length).replace(EXT, "");
		const near = [".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx"]
			.map((x) => folder + "/" + name + x)
			.find((x) => existsSync(x));
		if (near) beside.set(near, f);
		else if (folder === cwd || jest)
			try {
				const p = Bun.resolveSync(name, folder);
				if (!p.includes("/node_modules/")) continue;
				packages.set(p, f);
				if (jest) standing.set(p, f);
			} catch {}
	}
	return { files, beside, packages, standing };
};

// The wrapper of a mocked ES module is CommonJS. An importer the bundler takes for Node's kind (`"type": "module"`,
// `.mjs`) would take the wrapper itself for its default export: its `__toESM` is told the module is an ES one.
// A rewrite of a name that leads nowhere leaves the text as it is: it may be inside a string.
const kept =
	(to: (...m: string[]) => string) =>
	(...m: string[]) => {
		try {
			return to(...m);
		} catch {
			return m[0]!;
		}
	};
// `import(`folder/${name}`)` can't be followed by a bundler: every file it could name is listed. A file left to be read
// from disk would load its packages a second time.
const contexts = (src: string, from: string, cwd: string) =>
	src.replace(
		/\bimport\(\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)?`([^`$]+\/)\$\{([^}`]+)\}`\s*\)/g,
		(all, prefix: string, name: string) => {
			const dir = folderOf(prefix, from, cwd);
			if (!dir) return all;
			const cases: string[] = [];
			for (const f of readdirSync(dir, { recursive: true }) as string[]) {
				if (!/\.[jt]sx?$/.test(f) || TEST.test(f) || /\.d\.ts$/.test(f)) continue;
				const key = f.replace(/\.[jt]sx?$/, "");
				for (const k of new Set([f, key, key.replace(/\/index$/, "")]))
					cases.push(
						`case ${JSON.stringify(k)}: return import(${JSON.stringify(dir + "/" + f)});`,
					);
			}
			return `((n) => { switch (n) { ${cases.join(" ")} } return Promise.reject(new Error("Cannot find module " + n)); })(String(${name}))`;
		},
	);
const folderOf = (prefix: string, from: string, cwd: string) => {
	const tries = prefix.startsWith(".")
		? [resolve(dirname(from), prefix)]
		: [];
	try {
		const paths = Bun.JSONC.parse(
			readFileSync(resolve(cwd, "tsconfig.json"), "utf8"),
		) as any;
		const { baseUrl = ".", paths: map = {} } = paths.compilerOptions ?? {};
		for (const [key, to] of Object.entries<string[]>(map)) {
			const head = key.replace(/\*$/, "");
			if (key.endsWith("*") && prefix.startsWith(head))
				for (const t of to)
					tries.push(
						resolve(cwd, baseUrl, t.replace(/\*$/, "") + prefix.slice(head.length)),
					);
		}
	} catch {}
	// (And a package, as a workspace linked into node_modules.)
	if (!prefix.startsWith("."))
		for (let at = dirname(from); at !== dirname(at); at = dirname(at))
			tries.push(resolve(at, "node_modules", prefix));
	return tries.find((d) => existsSync(d) && statSync(d).isDirectory());
};
const OUR_PAGE = /testoise\/bun\/config|\/dist\/bun\/config/;
// A module that is mocked may be one no loader here reads (a `.po` catalog): it has no real self to offer.
const CODE = /\.([mc]?[jt]sx?|json)$/;
const MOCKS =
	/(?<![\w$]|(?<!\.\.)\.)(?:jest|mock|vi)\.(mock|module|doMock)\(\s*(["'])([^"'\n]+)\2/g;
// Static imports become `await import` calls where they stand, line for line: the names then are copies, taken again after
// each spy for the modules in `spied`. `first` is where the first one stood.
const awaited = (src: string, spied: Set<string>, keep = /^(bun:test|@jest\/globals|vitest)$/): [string, number] => {
	let first = -1;
	const out = src.replace(
		/(?<=^|^"use no memo";)import\s+(?!type\s)(?:([\w$*\s{},]+?)\s+from\s+)?(["'])([^"'\n]+)\2;?/gm,
		(all, what: string | undefined, _q, spec: string, at: number) => {
			if (keep.test(spec)) return all;
			const get = `await import(${JSON.stringify(spec)})`,
				names: string[] = [],
				out: string[] = [];
			let rest = what?.trim() ?? "",
				ns = "";
			rest = rest
				.replace(/\*\s+as\s+([\w$]+)/, (_: string, n: string) => {
					ns = n;
					return "";
				})
				.replace(/\{([\s\S]*)\}/, (_: string, list: string) => {
					for (const part of list.split(",")) {
						const m = part
							.trim()
							.match(/^(?!type\s)([\w$]+)(?:\s+as\s+([\w$]+))?$/);
						if (m) names.push(m[2] ? `${m[1]}: ${m[2]}` : m[1]!);
					}
					return "";
				});
			const def = rest.replace(/[,\s]/g, "");
			if (def) names.unshift(`default: ${def}`);
			if (ns) out.push(`const ${ns} = ${get}`);
			if (names.length && spied.has(spec)) {
				const held = `__testoiseSpied${at}`,
					take = `{ ${names.join(", ")} }`;
				out.push(
					`const ${held} = ${ns || get}`,
					`let ${take} = ${held}`,
					`__testoiseLive(() => { (${take} = ${held}); })`,
				);
			} else if (names.length)
				out.push(`const { ${names.join(", ")} } = ${ns || get}`);
			if (!what) out.push(get);
			if (first < 0) first = at;
			return out.length
				? out.join("; ") + ";" + all.replace(/[^\n]/g, "")
				: all.replace(/[^\n]/g, "");
		},
	);
	return [out, first];
};
// A module with `await` at its top has no CommonJS form: all of it is run by a function whose promise the program waits
// for. Lines stay where they are.
const asyncWrap = (given: string) => {
	const masked = maskTemplates(given),
		text = masked ? masked.code : given,
		directive = text.startsWith('"use no memo";') ? '"use no memo";' : "",
		src = text.slice(directive.length);
	const out = (
		directive +
		"module.exports.__tla = (async () => { " +
		awaited(
			src.replace(/^(import|export)\s+type\s[\s\S]*?from\s*(["'])[^"'\n]+\2;?/gm, (all) => all.replace(/[^\n]/g, "")),
			new Set(),
			/(?!)/,
		)[0].replace(/^export\s+(?:default\s+)?(?=(const|let|var|function|async|class)\b)/gm, "") +
		"\n})();\n"
	);
	return masked ? masked.back(out) : out;
};

// Jest lets a test assign to a module's export (`jest.mocked(constants).NODE_ENV = 'x'`), and its importers read the new
// value. Looked for in a test's own text: the names a file imports whole and writes into.
const writesInto = (src: string, name: string) => {
	const ns = name.replace(/\$/g, "\\$");
	return new RegExp(
		`(?<![\\w$.])(?:(?:jest|vi)\\.mocked\\(\\s*${ns}\\s*\\)|\\(\\s*${ns}\\s+as\\s+[\\w$]+\\s*\\)|${ns})\\.[\\w$]+\\s*=(?![=>])`,
	).test(src);
};

// jsdom, as Jest sets it up, has neither `setImmediate` nor `MessageChannel`, so React does its work there on zero
// timers. A test written against that order (a click that is over before a fetched answer is drawn) needs it.
const SCHEDULER = /\/scheduler\/cjs\/scheduler\.(development|production)(\.min)?\.js$/,
	STRICT = /^((?:\s*\/\*[\s\S]*?\*\/)?\s*["']use strict["'];)?/,
	NO_TURNS = "const setImmediate = void 0, MessageChannel = void 0;\n";

// A mock has to be in place before the modules it is for are loaded: as Jest's transform does, a file's `jest.mock` calls
// are moved above its imports, and those become `await import` calls where they stand, so that they run after the mocks.
// A name taken from an `await import` is a copy: for the modules in `spied`, and those the file mocks, it is taken again
// after each spy, restore and mock.
const mocksFirst = (src: string, spied: Set<string>): string => {
	// (Bun's own `mock.module` stays where it is, as under `bun test`.)
	const calls = [
		...src.matchAll(/^(?:jest|vi)\.(?:mock|unmock|dontMock)\(/gm),
	];
	const bun = [...src.matchAll(/^mock\.module\(/gm)];
	if (!calls.length && !bun.length) return src;
	for (const m of src.matchAll(MOCKS)) spied.add(m[3]!);
	const ends = (text: string, from: number) => {
		const eol = text.indexOf("\n", from);
		if (eol < 0) return text.length;
		if (/\);?[ \t]*$/.test(text.slice(from, eol))) return eol;
		// (The first line that starts at the margin and ends the call.)
		const m = text.slice(eol).match(/^(\S[^\n]*)?\);?[ \t]*$/m);
		return m ? eol + m.index! + m[0].length : text.length;
	};
	const lifted: string[] = [];
	for (const c of calls.reverse()) {
		const to = ends(src, c.index!);
		const call = src.slice(c.index, to).replace(/;?\s*$/, ";");
		// (A factory that is async, or asks for the real module, is made at once: its mock has to be there before the imports.)
		lifted.unshift(
			/^[\w$.]+\(\s*(["'])[^"'\n]+\1\s*,\s*(?:async\b|\(\s*[\w$]|[\w$]+\s*=>)/.test(
				call,
			)
				? `await ${call}`
				: call,
		);
		src = src.slice(0, c.index) + src.slice(to);
	}
	let first: number;
	[src, first] = awaited(src, spied);
	const at = first >= 0 ? first : (calls.at(-1)?.index ?? 0);
	return (
		src.slice(0, at) +
		lifted.join("\n") +
		"\n" +
		src.slice(at)
	).replace(/^(mock\.module\()/gm, "await $1");
};
const ACTUAL =
	/(?<![\w$]|(?<!\.\.)\.)(?:jest\.requireActual|vi\.importActual)(?:<[\s\S]{0,200}?>)?\s*\(\s*(["'])([^"'\n]+)\1/g;

// `await import(mui.resolve('chai'))`, where `mui` is a `createRequire` of a place that can be told from the text: a
// compiled program would load that module from the disk, a second copy beside the one it holds (and chai's plugins would
// be added to one, asked of the other). Written as an import of the path found now.
const lookups = (src: string, path: string) => {
	const here = dirname(path),
		find = (spec: string, from: string) => {
			try {
				return Bun.resolveSync(spec, from);
			} catch {
				return null;
			}
		};
	const place = (arg: string): string | null => {
		if (/^\s*(import\.meta\.(url|path|filename)|__filename)\s*$/.test(arg))
			return path;
		const m = arg.match(
			/^\s*(?:Bun\.resolveSync\(\s*(["'])([^"'\n]+)\1\s*,\s*(?:import\.meta\.(?:dir|dirname)|__dirname)\s*\)|require\.resolve\(\s*(["'])([^"'\n]+)\3\s*\))\s*$/,
		);
		return m ? find(m[2] ?? m[4]!, here) : null;
	};
	const from = new Map<string, string>([["require", path]]);
	for (const m of src.matchAll(
		/\b(?:const|let)\s+([\w$]+)\s*=\s*createRequire\(((?:[^()\n]|\((?:[^()\n]|\([^()\n]*\))*\))*)\)/g,
	)) {
		const p = place(m[2]!);
		if (p) from.set(m[1]!, p);
	}
	return src.replace(
		/\bimport\(\s*([\w$]+)\.resolve\(\s*(["'])([^"'\n]+)\2\s*\)\s*\)/g,
		(all, name, _, spec) => {
			const base = from.get(name),
				p = base && find(spec, dirname(base));
			return p && p.startsWith("/") ? `import(${JSON.stringify(p)})` : all;
		},
	);
};

// A file asked for by a name made as the program runs: the bundle holds no such file. For `require` (moment its locales)
// each one that the fixed part of the name allows is written in, to be loaded when it is asked for: it requires the
// package back, which has to be the same one. An `import()` of a package's file (Prism its grammars) is left to Bun,
// told where the folder is, and made to take a turn of the loop the first time, as it does under `bun test`. (A relative
// `import()` of a template the bundler sees to.)
const NAMED =
	/(?<![\w$.])([\w$]+)\(\s*(?:(["'])([^"'\n]*\/[^"'\n]*)\2\s*\+\s*([\w$.]+)(?:\s*\+\s*(["'])([^"'\n]*)\5)?|`([^`$\\\n]*\/[^`$\\\n]*)\$\{\s*([\w$.]+)\s*\}([^`$\\\n/]*)`)\s*\)/g;
// (Where `pkg/some/start-` says to look: the package's own folder, and what follows of the name.)
const packageFolder = (fixed: string, path: string) => {
	const parts = fixed.split("/"),
		pkg = parts.splice(0, fixed.startsWith("@") ? 2 : 1).join("/");
	try {
		const home = dirname(Bun.resolveSync(`${pkg}/package.json`, dirname(path)));
		return `${home}/${parts.join("/")}`;
	} catch {
		return null;
	}
};
// (What `NAMED` can match has a bracket before a quoted path and a `+`, or before a template with a `${`: told apart far
// faster than by it, which tries every name in the text.)
const MAY_NAME = /\(\s*(?:["'][^"'\n]*\/[^"'\n]*["']\s*\+|`[^`$\\\n]*\/[^`$\\\n]*\$\{)/;
const folders = (src: string, path: string) => {
	if (!MAY_NAME.test(src)) return src;
	const aliases = /=\s*require\s*;/.test(src)
		? [...src.matchAll(/([\w$]+)\s*=\s*require\s*;/g)].map((m) => m[1]!)
		: [];
	const tables: string[] = [];
	const out = src.replace(NAMED, (all, call: string, ...m: string[]) => {
		const fixed = m[1] ?? m[5]!,
			name = m[2] ?? m[6]!,
			end = m[4] ?? m[7] ?? "",
			relative = fixed.startsWith("."),
			sees = relative && m[1] === undefined;
		if (call === "import" ? sees : call !== "require" && !aliases.includes(call))
			return all;
		if (call === "import" && !relative) {
			const at = packageFolder(fixed, path);
			return at
				? `__testoiseImport(${JSON.stringify(at)}+${name}${end ? `+${JSON.stringify(end)}` : ""},(s)=>import(s))`
				: all;
		}
		const folder = fixed.slice(0, fixed.lastIndexOf("/") + 1),
			start = fixed.slice(folder.length);
		// (Never all that lies beside a file.)
		if (!start && /^(\.\.?\/)+$/.test(folder)) return all;
		const dir = relative
			? resolve(dirname(path), folder)
			: packageFolder(folder, path);
		let files: string[];
		try {
			files = readdirSync(dir!);
		} catch {
			return all;
		}
		const entries = files.flatMap((f) => {
			const stem = f.match(/^(.+)(?<!\.d)\.([cm]?js|json)$/)?.[1];
			if (!stem || !f.startsWith(start) || !f.endsWith(end)) return [];
			const to = JSON.stringify(relative ? folder + f : join(dir!, f));
			return (end || !stem.startsWith(start) ? [f] : [f, stem]).map(
				(k) => `${JSON.stringify(folder + k)}:()=>require(${to})`,
			);
		});
		if (!entries.length || entries.length > 1000) return all;
		const table = `__testoiseFolder${tables.length}`,
			spec = `${JSON.stringify(fixed)}+${name}${end ? `+${JSON.stringify(end)}` : ""}`;
		tables.push(`var ${table}={__proto__:null,${entries.join(",")}};`);
		return `(${table}[${spec}]?${table}[${spec}]():${call}(${spec}))`;
	});
	return tables.length ? `${out}\n${tables.join("\n")}\n` : out;
};

// Where a module says it is, it has to say so in the bundle too.
const META = /\bimport\.meta\.(dirname|dir|filename|path|file|url)\b/g;
const value = (k: string, path: string) =>
	k === "dir" || k === "dirname"
		? dirname(path)
		: k === "file"
			? basename(path)
			: k === "url"
				? Bun.pathToFileURL(path).href
				: path;
const placed = (src: string, path: string) =>
	src.replace(META, (_, k) => JSON.stringify(value(k, path)));
// (In a package the words may stand inside a string too, where a quoted path would break it: a name stands for them.)
const named = (src: string, path: string) => {
	const used = new Set<string>(),
		out = src.replace(META, (_, k) => (used.add(k), `__testoise_${k}`));
	return (
		[...used]
			.map((k) => `var __testoise_${k} = ${JSON.stringify(value(k, path))};`)
			.join("") + out
	);
};

// A module's names, those it passes on with `export * from` among them.
const ESM = /^\s*(import|export)\b/m;
// (`open` is told when an `export *` leads to a CommonJS module, whose names only the run has.)
const exportsOf = (
	path: string,
	open?: () => void,
	seen = new Set<string>(),
): Set<string> => {
	if (seen.has(path)) return new Set();
	seen.add(path);
	const src = readFileSync(path, "utf8"),
		loader = extname(path).slice(1).replace(/^[mc]/, "") as any;
	const names = new Set<string>(
		new Bun.Transpiler({ loader }).scan(src).exports,
	);
	for (const m of src.matchAll(/\bexport\s*\*\s*from\s*(["'])([^"'\n]+)\1/g)) {
		let next: string;
		try {
			next = Bun.resolveSync(m[2]!, dirname(path));
		} catch {
			continue;
		}
		if (!CODE.test(next)) continue;
		if (!next.endsWith(".json") && !ESM.test(readFileSync(next, "utf8")))
			open?.();
		for (const n of exportsOf(next, open, seen))
			if (n !== "default") names.add(n);
	}
	return names;
};

// A package that finds a program or a native library of its own platform beside itself (esbuild, rollup) does not find
// it from inside the program: it is loaded from where it is installed.
const PLATFORM = /(darwin|linux|win32|freebsd|android|macos|windows)/;
const native = new Map<string, boolean>();
const byPlatform = (path: string) => {
	const at = path.lastIndexOf("/node_modules/");
	if (at < 0) return false;
	const parts = path.slice(at + 14).split("/"),
		dir =
			path.slice(0, at + 14) +
			parts.slice(0, parts[0]!.startsWith("@") ? 2 : 1).join("/");
	let is = native.get(dir);
	if (is === undefined) {
		try {
			const p = JSON.parse(readFileSync(dir + "/package.json", "utf8"));
			is = Object.keys(p.optionalDependencies ?? {}).some((n) =>
				PLATFORM.test(n),
			);
		} catch {
			is = false;
		}
		native.set(dir, is);
	}
	return is;
};

export const build = async (
	cwd: string,
	setups: string[][],
	files: string[],
	out: string,
	o: {
		edits: boolean;
		reactCompiler?: boolean | string;
		conditions?: string[];
	},
): Promise<{ mocked: number; inputs: string[]; theirs: string[] }> => {
	mkdirSync(out, { recursive: true });
	const mocked = new Map<string, boolean>(); // module path -> mocked without a factory somewhere
	const keys = new Map<string, Set<string>>(); // what the factories of a module no loader reads give it
	const preloads = [...new Set(setups.flat())];
	const jest = fromJest(cwd);
	const manual = manualMocks(cwd, jest);
	for (const p of manual.standing.keys()) mocked.set(p, false);
	const ours = [...new Set([...preloads, ...files, ...replacers(cwd), ...manual.files])];
	// Bun's plugins a preload registers hold for the build too: such a preload exports the plugin as its default.
	const plugins: any[] = [];
	for (const p of preloads)
		if (/\bplugin\(/.test(readFileSync(p, "utf8"))) {
			const m = await import(p);
			if (m.default?.setup) plugins.push(m.default);
		}
	// Where a project's plugin sends a name (a moduleNameMapper's stand-in): a mock of that name is a mock of that file.
	const redirects: [RegExp, (a: any) => any][] = [];
	for (const p of plugins)
		p.setup({
			onResolve: (o: any, to: any) => redirects.push([o.filter, to]),
			onLoad: () => {},
			onStart: () => {},
			config: {},
		});
	const resolved = (spec: string, importer: string): string => {
		for (const [filter, to] of redirects)
			if (filter.test(spec)) {
				const p = to({ path: spec, importer })?.path;
				if (p) return p;
			}
		return Bun.resolveSync(spec, dirname(importer));
	};
	const asked = new Set<string>(); // the last part of each name a mock is written with
	for (const f of ours) {
		const src = source(f);
		for (const m of src.matchAll(MOCKS)) {
			let p: string;
			try {
				p = resolved(m[3]!, f);
				asked.add(basename(m[3]!, extname(m[3]!)));
			} catch {
				// (Also the text of a mock inside a string, as a lint rule's test holds it.)
				continue;
			}
			mocked.set(
				p,
				mocked.get(p) || /^\s*\)/.test(src.slice(m.index! + m[0].length)),
			);
			if (CODE.test(p)) continue;
			const given =
				src
					.slice(m.index! + m[0].length)
					.match(
						/^\s*,\s*\(\)\s*=>\s*\(\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}\s*\)/,
					)?.[1] ?? "";
			const set = keys.get(p) ?? keys.set(p, new Set(["default"])).get(p)!;
			for (const k of given
				.replace(/\{(?:[^{}]|\{[^{}]*\})*\}/g, "0")
				.split(",")) {
				const n = k.match(/^\s*([\w$]+)/)?.[1];
				if (n) set.add(n);
			}
		}
	}
	const spied = new Map<string, Map<string, [string, string]>>(); // file -> name it imports a namespace under -> module, and as it is written
	for (const f of ours) {
		const src = source(f);
		for (const m of src.matchAll(
			/\bimport\s+\*\s+as\s+([\w$]+)\s+from\s*(["'])([^"'\n]+)\2/g,
		)) {
			const spies = new RegExp(`\\bspyOn\\(\\s*${m[1]!.replace(/\$/g, "\\$")}\\s*,`).test(src),
				writes = jest && writesInto(src, m[1]!);
			if (!spies && !writes) continue;
			let p: string;
			try {
				p = Bun.resolveSync(m[3]!, dirname(f));
			} catch {
				continue;
			}
			if (!p.startsWith("/")) continue;
			if (!mocked.has(p)) mocked.set(p, false);
			if (spies) (spied.get(f) ?? spied.set(f, new Map()).get(f)!).set(m[1]!, [p, m[3]!]);
		}
	}
	// (What an importer may write for it: the file's name, or its folder's for an index; a package's name, or the last
	// part of it, when the file is the package's entry.)
	const stems = [
		...new Set(
			[...mocked.keys()].flatMap((p) => {
				const b = basename(p, extname(p)),
					pkg =
						p.split("/node_modules/").length > 1
							? p.split("/node_modules/").at(-1)!.split("/")
							: null;
				return [
					b === "index" ? basename(dirname(p)) : b,
					...(pkg ? [pkg[0]!.startsWith("@") ? pkg[1]! : pkg[0]!] : []),
				];
			}),
		),
	];
	const page = preloads.some((p) => OUR_PAGE.test(p)),
		rest = (list: string[]) => list.filter((p) => !OUR_PAGE.test(p));
	const loaded = [
		here + "/rt/bun-test.ts",
		...(page ? [here + "/rt/page.ts"] : []),
		// One set-up is loaded as it stands; of several, each process loads its own before it takes a file.
		...(setups.length > 1 ? [] : rest(preloads)),
	];
	const own = new Set(ours);
	useBabel(cwd);
	const options = {
		target: "bun",
		conditions: o.conditions,
		root: cwd,
		env: "disable",
		ignoreDCEAnnotations: true,
		define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
		reactCompiler: !!o.reactCompiler,
		// (For the "bun" target the default is the server's form, which drops state setters.)
		...(o.reactCompiler && { reactCompilerOutputMode: "client" }),
	};
	const testoisePlugins = [
			{
				name: "testoise",
				setup(b: any) {
					b.onResolve({ filter: /^(bun:test|@jest\/globals|vitest)$/ }, () => ({
						path: here + "/rt/bun-test.ts",
					}));
					// (`bun test` gives a `?raw` import the file's text.)
					b.onResolve({ filter: /\?raw$/ }, ({ path, importer }: any) => ({
						path: Bun.resolveSync(path.slice(0, -4), dirname(importer)),
						namespace: "raw",
					}));
					b.onLoad({ filter: /./, namespace: "raw" }, ({ path }: any) => ({
						loader: "text",
						contents: readFileSync(path, "utf8"),
					}));
					b.onResolve(
						{ filter: /^(@[\w.-]+\/)?[\w-][\w.-]*(\/.*)?$/ },
						({ path, importer }: any) => {
							if (!importer) return;
							let p: string;
							try {
								p = Bun.resolveSync(path, dirname(importer));
							} catch {
								return;
							}
							return byPlatform(p) ? { path: p, namespace: "disk" } : undefined;
						},
					);
					// (Asked for when it is used, not as the program starts: what the parent loads from disk starts Bun's helper
					// threads, which no copy takes with it, and a worker a test makes there never starts.)
					b.onLoad({ filter: /./, namespace: "disk" }, ({ path }: any) => ({
						loader: "js",
						contents: `module.exports = globalThis.__testoiseRequire(${JSON.stringify(path)})`,
					}));
					b.onResolve({ filter: /\?real$/ }, ({ path }: any) =>
						CODE.test(path.slice(0, -5))
							? { path: path.slice(0, -5) }
							: { path, namespace: "nothing" },
					);
					b.onLoad({ filter: /./, namespace: "nothing" }, () => ({
						loader: "js",
						contents: "export default {}",
					}));
					if (mocked.size)
						b.onResolve(
							{
								filter: new RegExp(
									`(^|/|\\.)(${[...new Set([...stems, ...[...asked].map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))])].join("|")}|\\.|\\.\\.)(\\.\\w+)?/?$`,
								),
							},
							({ path, importer, kind }: any) => {
								if (!importer || importer.startsWith("mockable:")) return;
								let p: string;
								try {
									p = resolved(path, importer);
									// (`require` may lead into a package by another file than `import` does: as in `bun test`, only
									// the file that is mocked is replaced.)
									if (kind === "require-call" && p.includes("/node_modules/") && !path.startsWith("/"))
										p = createRequire(importer).resolve(path);
								} catch {
									return;
								}
								return mocked.has(p)
									? { path: "wrap:" + p, namespace: "mockable" }
									: undefined;
							},
						);
					// A CommonJS module of getters: its importers read a name when they use it, as Jest's do, so a mock put in
					// place later (a getter of its own among them) is what they get.
					b.onLoad(
						{ filter: /./, namespace: "mockable" },
						({ path: wrap }: any) => {
							const path = wrap.slice(5),
								code = CODE.test(path),
								byHand = manual.beside.get(path) ?? manual.packages.get(path),
								stands = manual.standing.get(path);
							const src = code ? readFileSync(path, "utf8") : "",
								esm = !code || ESM.test(src);
							// (`bun test` fails a file that imports a module that does not parse, mocked or not.)
							if (code && !parses(src, path))
								return {
									loader: "js",
									contents: `throw new SyntaxError(${JSON.stringify(path + " does not parse")})`,
								};
							// (`open`: some of its names come from a CommonJS module, and the run adds them.)
							let open = false;
							const all = () => [
								...new Set([
									...exportsOf(path, () => (open = true)),
									...(byHand ? exportsOf(byHand) : []),
								]),
							];
							let names: string[] | null = !code
								? [...(keys.get(path) ?? ["default"])]
								: esm
									? all()
									: null;
							const real = code
								? `() => require(${JSON.stringify(path + "?real")})`
								: "() => ({})";
							const inPlace = stands
								? `, { load: () => require(${JSON.stringify(stands)}), names: ${JSON.stringify([...exportsOf(stands)])} }`
								: "";
							return {
								loader: "js",
								resolveDir: dirname(path),
								contents: `require(${JSON.stringify(here + "/rt/mocks.ts")}).wrap(module, ${JSON.stringify(path)}, ${real}, ${JSON.stringify(names)}, ${open}${inPlace})`,
							};
						},
					);
					// React's `act` takes Node's `setImmediate` through `module.require`, which a bundled module does not have: it would
					// turn to MessageChannel, and a test would see its effects one turn of the loop later than in `bun test`.
					const NODE_TIMERS =
						/\(module && module\[requireString\]\)\.call\(\s*module,\s*"timers"\s*\)/;
					// The speed edits are written against this package's CommonJS files.
					if (o.edits)
						b.onResolve(
							{ filter: /^@testing-library\/dom$/ },
							({ path, importer }: any) => ({
								path: createRequire(importer).resolve(path),
							}),
						);
					b.onLoad({ filter: /\/dist\/dom\/page\.js$/ }, ({ path }: any) => ({
						loader: "js",
						contents: readFileSync(path, "utf8").replace(
							/\bN\w*\.toLocaleString = (function[\s\S]*?\n  \});?/,
							(_: string, f: string) =>
								`try { Object.defineProperty(Number.prototype, 'toLocaleString', { value: ${f}, writable: true, configurable: true }) } catch {}`,
						),
					}));
					// A set-up file of the project's own may start the page itself (`bun/dom`, `bun/dom/start`): it gets the same
					// page as a set-up that preloads it, without the speed edits, which are made here as the program is built.
					b.onLoad({ filter: /\/dist\/bun\/start\.js$/ }, ({ path }: any) => {
						if (path !== testoise + "/dist/bun/start.js") return;
						return {
							loader: "js",
							contents: `import { startTestoiseDom as start } from ${JSON.stringify(testoise + "/src/bun/start.ts")};
export const startTestoiseDom = (options) => start({ ...options, speedEdits: false });`,
						};
					});
					b.onLoad({ filter: /\/src\/bun\/start\.ts$/ }, ({ path }: any) => ({
						loader: "ts",
						contents: readFileSync(path, "utf8")
							.replace(
								'createRequire(import.meta.url)("./page.js")',
								"require(" +
									JSON.stringify(testoise + "/dist/dom/page.js") +
									")",
							)
							.replace("numberOfDFGCompiles(() => {}) === 1_000_000", "true"),
					}));
					// (A package that reads a file beside itself, as Vite does its package.json.)
					// Packages: the speed edits, React's timers, and a place for `import.meta`.
					b.onLoad(
						{ filter: /node_modules\/.*\.[mc]?[jt]s$/ },
						({ path }: any) => {
							const was = readFileSync(path, "utf8");
							let src = was.replace(
								NODE_TIMERS,
								"({ setImmediate: globalThis.__testoiseImmediate })",
							);
							if (o.edits && !/\.[mc]?ts$/.test(path)) src = edit(path, src);
							if (jest && SCHEDULER.test(path)) src = src.replace(STRICT, `$1${NO_TURNS}`);
							if (src.includes("import.meta.")) src = named(src, path);
							if (src.includes("require")) src = folders(src, path);
							if (src === was) return;
							return {
								loader: /\.[mc]?ts$/.test(path) ? "ts" : "js",
								contents: src,
							};
						},
					);
					b.onLoad(
						{ filter: /\.(tsx?|jsx?|mts|cts|mjs|cjs)$/ },
						({ path }: any) => {
							if (
								path.includes("/node_modules/") ||
								// (With the separator: a project's folder may start with testoise's name.)
								path.startsWith(here + "/") ||
								path.startsWith(testoise + "/")
							)
								return;
							let src = own.has(path) ? source(path) : readFileSync(path, "utf8");
							const was = src;
							const masked = own.has(path) ? maskTemplates(src, spied.has(path)) : null;
							if (masked) src = masked.code;
							if (
								typeof o.reactCompiler === "string" &&
								(!path.startsWith(resolve(cwd, o.reactCompiler) + "/") ||
									TEST.test(path) ||
									path.includes("/__mocks__/"))
							)
								src = '"use no memo";' + src;
							if (own.has(path)) src = lookups(src, path);
							if (/\b(require|import)\b/.test(src)) src = folders(src, path);
							src = src.replace(
								/(\bfrom\s*|\brequire\(\s*|\bimport\(\s*|\bimport\s+)(["'])(bun:test|@jest\/globals|vitest)\2/g,
								(_, a) => a + JSON.stringify(here + "/rt/bun-test.ts"),
							);
							if (own.has(path)) {
								const abs = (spec: string) =>
									JSON.stringify(Bun.resolveSync(spec, dirname(path)));
								// (Once `spyOn` is rewritten nothing may use the name the module was imported under: the bundler would drop the
								// import, and with it the wrapper the spy stands in. The line at the end keeps the module; where the file mocks,
								// it moves below the mocks like any other import.)
								for (const [name, [p, spec]] of spied.get(path) ?? [])
									src =
										src.replace(
											new RegExp(
												`\\bspyOn\\(\\s*${name.replace(/\$/g, "\\$")}\\s*,`,
												"g",
											),
											`__testoiseSpy(${JSON.stringify(p)},`,
										) + `\nimport ${JSON.stringify(spec)};\n`;
								const real = (spec: string) =>
									JSON.stringify(
										Bun.resolveSync(spec, dirname(path)) + "?real",
									);
								src = mocksFirst(
									src,
									new Set([...(spied.get(path)?.values() ?? [])].map((s) => s[1])),
								)
									// `jest.mock(x)` without a factory: the file in `__mocks__`, or an automatic mock.
									.replace(
										/(?<![\w$]|(?<!\.\.)\.)(?:jest|vi)\.mock\(\s*(["'])([^"'\n]+)\1\s*,?\s*\)/g,
										kept((_, q, spec) => {
											const p = Bun.resolveSync(spec, dirname(path)),
												by = manual.beside.get(p) ?? manual.packages.get(p);
											return `__testoiseAuto(${abs(spec)}, () => require(${real(spec)})${by ? `, () => require(${JSON.stringify(by)})` : ""})`;
										}),
									)
									.replace(MOCKS, kept((all, fn, q, spec) =>
										fn === "doMock"
											? `__testoiseMock(${abs(spec)}`
											: `__testoiseMock(${abs(spec)}, () => require(${real(spec)})`,
									))
									.replace(
										/(?<![\w$]|(?<!\.\.)\.)(?:jest\.unmock|jest\.dontMock|vi\.unmock)\(\s*(["'])([^"'\n]+)\1/g,
										kept((_, q, spec) => `__testoiseUnmock(${abs(spec)}`),
									)
									.replace(
										/(?<![\w$]|(?<!\.\.)\.)jest\.requireMock(?:<[\s\S]{0,200}?>)?\s*\(\s*(["'])([^"'\n]+)\1/g,
										kept((_, q, spec) =>
											`__testoiseRequired(require(${abs(spec)})`),
									)
									.replace(
										ACTUAL,
										kept((all, q, spec) =>
											`__testoiseActual(require(${JSON.stringify(Bun.resolveSync(spec, dirname(path)) + "?real")})`),
									);
							}
							if (masked) src = masked.back(src);
							// (The rewrites read text, not code: a test of a lint rule holds mocks inside strings. A file they break
							// is taken as it was written.)
							if (own.has(path) && src !== was && !parses(src, path)) src = was;
							src = placed(src, path);
							src = contexts(src, path, cwd);
							if (src === was) return;
							return {
								loader: extname(path).slice(1).replace(/^[mc]/, "") as any,
								contents: src,
							};
						},
					);
				},
			},
		...plugins,
	];
	const { inputs: loadedFiles, theirs } = await translate(cwd, {
		out,
		options,
		named: jest,
		plugins: testoisePlugins,
		entries: loaded,
		files,
		setups: setups.length > 1 ? setups.map(rest) : [],
		vitest: files.filter((f) => /\bfrom\s*["']vitest["']/.test(source(f))),
		run: here + "/rt/run.ts",
		// More code compiled ahead is less to translate in each copy, and more memory for the compiler: at 24 MB it takes
		// about 0.55 GB, and a suite of 13,000 modules runs about as fast as with all of it compiled.
		// On Linux the same code takes it half as much again, the most of anything in a run of a few hundred files: there
		// 16 MB, which takes such a run no longer. With thousands of files what is left out is translated too often.
		core: Number(process.env.TESTOISE_CORE ?? (process.platform === "linux" && files.length < 1000 ? 16e6 : 24e6)),
		asyncWrap,
	});
	// Every file the build loaded.
	const inputs = loadedFiles
		.map((p) => resolve(cwd, p.replace(/^wrap:/, "")))
		.filter((p) => !p.startsWith(out) && existsSync(p));
	return { mocked: mocked.size, inputs, theirs };
};

// Run by cli.ts: what to build comes on stdin, what came of it goes to stdout.
if (import.meta.main) {
	try {
		console.log(
			JSON.stringify(
				await build(...((await Bun.stdin.json()) as Parameters<typeof build>)),
			),
		);
	} catch (e: any) {
		const at = e?.errors?.[0]?.position ?? e?.position;
		process.stdout.write(
			String(e?.errors?.[0]?.message ?? e?.message ?? e).split("\n")[0]! +
				(at ? ` in ${at.file}:${at.line}` : ""),
		);
		process.exit(1);
	}
}
