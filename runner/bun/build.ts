// One program: the page, the preloads, the scheduler and every test file, built by Bun as ES modules.
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { edit } from "../../src/dom/edits.ts";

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
				const src = readFileSync(p, "utf8");
				if (
					src.match(MOCKS) ||
					(/\bimport\s+\*\s+as\s/.test(src) && /\bspyOn\(/.test(src))
				)
					out.push(p);
			}
		}
	return out;
};
const OUR_PAGE = /testoise\/bun\/config|\/dist\/bun\/config/;
// A module that is mocked may be one no loader here reads (a `.po` catalog): it has no real self to offer.
const CODE = /\.([mc]?[jt]sx?|json)$/;
const MOCKS =
	/(?<![.\w$])(?:jest|mock|vi)\.(mock|module|doMock)\(\s*(["'])([^"'\n]+)\2/g;
// A mock has to be in place before the modules that read it at load: a file's imports are moved below its last mock.
const mocksFirst = (src: string): string => {
	// (Bun's own `mock.module` stays where it is, as under `bun test`: what a file does before it has its imports.)
	const calls = [...src.matchAll(/^(?:jest|vi)\.mock\(/gm)];
	if (!calls.length) return src;
	const imports: string[] = [];
	// An import whose names a mock's factory reads stays where it is: it has to have run when the factory is asked.
	const ends = (text: string, from: number) => {
		if (/\);?[ \t]*$/.test(text.slice(from, text.indexOf("\n", from))))
			return text.indexOf("\n", from);
		const m = text
			.slice(text.indexOf("\n", from))
			.match(/(^\S[^\n]*\);?[ \t]*$)|(^[})\]]+\);?[ \t]*$)/m);
		return m ? text.indexOf("\n", from) + m.index! + m[0].length : text.length;
	};
	// (Bun's `mock.module` is not lifted above the file's own lines by `bun test`: what those above the first call read
	// has to be there when they run.)
	const above = calls[0]![0].startsWith("mock.")
		? src
				.slice(0, calls[0]!.index)
				.replace(/^import\s[^'"]*?(["'])[^"'\n]+\1;?/gm, "")
		: "";
	const read = [
		above,
		...calls.map((c) => src.slice(c.index, ends(src, c.index!))),
	].join("\n");
	src = src.replace(
		/^import\s+(?!type\s)(?:([\w$*\s{},]+?)\s+from\s+)?(["'])([^"'\n]+)\2;?/gm,
		(all, what: string | undefined, _q, spec: string) => {
			if (
				/^(bun:test|@jest\/globals|vitest)$/.test(spec) ||
				spec === here + "/rt/bun-test.ts"
			)
				return all;
			const get = `await import(${JSON.stringify(spec)})`,
				names: string[] = [];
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
			const bound = [
				ns,
				...names.map((n) => n.split(":").at(-1)!.trim()),
			].filter(Boolean);
			if (
				bound.some((n) =>
					new RegExp(
						`(?<![.\\w$])${n.replace(/\$/g, "\\$")}(?![\\w$]|\\s*:)`,
					).test(read),
				)
			)
				return all;
			if (ns) imports.push(`const ${ns} = ${get}`);
			if (names.length)
				imports.push(`const { ${names.join(", ")} } = ${ns || get}`);
			if (!what) imports.push(get);
			return all.replace(/[^\n]/g, "");
		},
	);
	// the last mock statement ends where its line does, or at the first line that closes it
	const last = [...src.matchAll(/^(?:jest|mock|vi)\.(?:mock|module)\(/gm)].at(
		-1,
	)!.index!;
	const at = ends(src, last);
	src = src.slice(0, at) + "\n" + imports.join("; ") + ";" + src.slice(at);
	return src.replace(/^((?:jest|mock|vi)\.(?:mock|module)\()/gm, "await $1");
};
const ACTUAL =
	/(?<![.\w$])(?:jest\.requireActual|vi\.importActual)(?:<[\s\S]{0,200}?>)?\s*\(\s*(["'])([^"'\n]+)\1/g;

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
const exportsOf = (path: string, seen = new Set<string>()): Set<string> => {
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
		if (CODE.test(next))
			for (const n of exportsOf(next, seen)) if (n !== "default") names.add(n);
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
	o: { edits: boolean; plain?: boolean; conditions?: string[] },
	absent = new Set<string>(),
): Promise<{ mocked: number; inputs: string[] }> => {
	mkdirSync(out, { recursive: true });
	const mocked = new Map<string, boolean>(); // module path -> mocked without a factory somewhere
	const keys = new Map<string, Set<string>>(); // what the factories of a module no loader reads give it
	const preloads = [...new Set(setups.flat())];
	const ours = [...new Set([...preloads, ...files, ...replacers(cwd)])];
	for (const f of ours) {
		const src = readFileSync(f, "utf8");
		for (const m of src.matchAll(MOCKS)) {
			let p: string;
			try {
				p = Bun.resolveSync(m[3]!, dirname(f));
			} catch (e) {
				if (files.includes(f)) throw e;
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
		const src = readFileSync(f, "utf8");
		for (const m of src.matchAll(
			/\bimport\s+\*\s+as\s+([\w$]+)\s+from\s*(["'])([^"'\n]+)\2/g,
		)) {
			if (
				!new RegExp(`\\bspyOn\\(\\s*${m[1]!.replace(/\$/g, "\\$")}\\s*,`).test(
					src,
				)
			)
				continue;
			let p: string;
			try {
				p = Bun.resolveSync(m[3]!, dirname(f));
			} catch {
				continue;
			}
			if (!p.startsWith("/")) continue;
			if (!mocked.has(p)) mocked.set(p, false);
			(spied.get(f) ?? spied.set(f, new Map()).get(f)!).set(m[1]!, [p, m[3]!]);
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
	const main = [
		`import ${JSON.stringify(here + "/rt/bun-test.ts")}`,
		...(page ? [`import ${JSON.stringify(here + "/rt/page.ts")}`] : []),
		// One set-up is loaded as it stands; of several, each process loads its own before it takes a file.
		...(setups.length > 1
			? []
			: rest(preloads).map((p) => `import ${JSON.stringify(p)}`)),
		`import { run } from ${JSON.stringify(here + "/rt/run.ts")}`,
		`await run({`,
		...files.map(
			(f) => `  ${JSON.stringify(f)}: () => import(${JSON.stringify(f)}),`,
		),
		`}, ${JSON.stringify(files.filter((f) => /\bfrom\s*["']vitest["']/.test(readFileSync(f, "utf8"))))}, [`,
		...(setups.length > 1
			? setups.map(
					(list) =>
						`  async () => { ${rest(list)
							.map((p) => `await import(${JSON.stringify(p)})`)
							.join("; ")} },`,
				)
			: []),
		`])`,
	].join("\n");
	writeFileSync(out + "/main.ts", main);
	const own = new Set(ours);
	const r = await Bun.build({
		entrypoints: [out + "/main.ts"],
		target: "bun",
		format: "esm",
		conditions: o.conditions,
		throw: false,
		root: cwd,
		sourcemap: "external",
		metafile: true,
		env: "disable",
		ignoreDCEAnnotations: true,
		// Without this `expect` prints a DOM element of the bundle only two levels deep, and one with React's fields on it
		// with all they reach (5 GB a second). With names kept it prints as under `bun test`; why the engine's printer
		// cares has not been found.
		minify: { keepNames: true },
		define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
		plugins: [
			{
				name: "testoise",
				setup(b: any) {
					// A package that is not there: as in `bun test`, only who asks for it fails.
					if (absent.size)
						b.onResolve(
							{
								filter: new RegExp(
									`^(${[...absent].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`,
								),
							},
							({ path }: any) => ({ path, namespace: "absent" }),
						);
					b.onLoad({ filter: /./, namespace: "absent" }, ({ path }: any) => ({
						loader: "js",
						contents: `module.exports = {}; throw new Error(${JSON.stringify(`Cannot find package '${path}'`)})`,
					}));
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
									`(^|/|\\.)(${stems.join("|")}|\\.|\\.\\.)(\\.\\w+)?/?$`,
								),
							},
							({ path, importer }: any) => {
								if (!importer || importer.startsWith("mockable:")) return;
								let p: string;
								try {
									p = Bun.resolveSync(path, dirname(importer));
								} catch {
									return;
								}
								return mocked.has(p)
									? { path: "wrap:" + p, namespace: "mockable" }
									: undefined;
							},
						);
					b.onLoad(
						{ filter: /./, namespace: "mockable" },
						({ path: wrap }: any) => {
							const path = wrap.slice(5);
							if (!CODE.test(path)) {
								const all = [...(keys.get(path) ?? ["default"])];
								return {
									loader: "js",
									resolveDir: dirname(path),
									contents: [
										`import { mockable } from ${JSON.stringify(here + "/rt/mocks.ts")}`,
										...all.map((n, i) => `let v${i}`),
										`export { ${all.map((n, i) => `v${i} as ${JSON.stringify(n)}`).join(", ")} }`,
										`mockable(${JSON.stringify(path)}, {}, ${JSON.stringify(all)}, (m) => { ${all.map((n, i) => `v${i} = m[${JSON.stringify(n)}]`).join("; ")} })`,
									].join("\n"),
								};
							}
							const src = readFileSync(path, "utf8");
							const all = [...exportsOf(path)];
							// CommonJS: its importers read the object's properties when they use them, so a mock can write into a copy.
							if (!/^\s*(import|export)\b/m.test(src))
								return {
									loader: "js",
									resolveDir: dirname(path),
									contents: [
										`const real = require(${JSON.stringify(path + "?real")}), copy = typeof real === 'function' ? real : { ...real }`,
										// (A copy of a module marked as one of ES modules stays marked: else its `default` is taken to be the copy.)
										`if (real?.__esModule && copy !== real) Object.defineProperty(copy, '__esModule', { value: true })`,
										`module.exports = copy`,
										`require(${JSON.stringify(here + "/rt/mocks.ts")}).mockable(${JSON.stringify(path)}, real, Object.keys(real), (m) => Object.assign(copy, m))`,
									].join("\n"),
								};
							return {
								loader: "js",
								resolveDir: dirname(path),
								contents: [
									`import * as real from ${JSON.stringify(path + "?real")}`,
									`import { mockable } from ${JSON.stringify(here + "/rt/mocks.ts")}`,
									...all.map(
										(n, i) => `let v${i} = real[${JSON.stringify(n)}]`,
									),
									`export { ${all.map((n, i) => `v${i} as ${JSON.stringify(n)}`).join(", ")} }`,
									`mockable(${JSON.stringify(path)}, real, ${JSON.stringify(all)}, (m) => { ${all.map((n, i) => `v${i} = m[${JSON.stringify(n)}]`).join("; ")} })`,
								].join("\n"),
							};
						},
					);
					// React's `act` takes Node's `setImmediate` through `module.require`, which a bundled module does not have: it would
					// turn to MessageChannel, and a test would see its effects one turn of the loop later than in `bun test`.
					const NODE_TIMERS =
						/\(module && module\[requireString\]\)\.call\(\s*module,\s*"timers"\s*\)/;
					b.onLoad(
						{
							filter:
								/node_modules\/(react|react-dom|@emotion\/[^/]+)\/.*\.js$/,
						},
						({ path }: any) => {
							const src = readFileSync(path, "utf8").replace(
								NODE_TIMERS,
								"({ setImmediate: globalThis.__testoiseImmediate })",
							);
							return {
								loader: "js",
								contents: o.edits ? edit(path, src) : src,
							};
						},
					);
					b.onLoad({ filter: /\/dist\/dom\/page\.js$/ }, ({ path }: any) => ({
						loader: "js",
						contents: readFileSync(path, "utf8").replace(
							/\bN\w*\.toLocaleString = (function[\s\S]*?\n  \});?/,
							(_: string, f: string) =>
								`try { Object.defineProperty(Number.prototype, 'toLocaleString', { value: ${f}, writable: true, configurable: true }) } catch {}`,
						),
					}));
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
					b.onLoad(
						{ filter: /node_modules\/.*\.m?[jt]s$/ },
						({ path }: any) => {
							const src = readFileSync(path, "utf8");
							return src.includes("import.meta.")
								? {
										loader: path.endsWith("ts") ? "ts" : "js",
										contents: named(src, path),
									}
								: undefined;
						},
					);
					b.onLoad(
						{ filter: /\.(tsx?|jsx?|mts|cts|mjs|cjs)$/ },
						({ path }: any) => {
							if (
								path.includes("/node_modules/") ||
								path.startsWith(here) ||
								path.startsWith(testoise)
							)
								return;
							let src = readFileSync(path, "utf8");
							const was = src;
							if (own.has(path)) src = lookups(src, path);
							src = src.replace(
								/(\bfrom\s*|\brequire\(\s*|\bimport\(\s*|\bimport\s+)(["'])(bun:test|@jest\/globals|vitest)\2/g,
								(_, a) => a + JSON.stringify(here + "/rt/bun-test.ts"),
							);
							if (own.has(path)) {
								const abs = (spec: string) =>
									JSON.stringify(Bun.resolveSync(spec, dirname(path)));
								// (Once `spyOn` is rewritten nothing may use the name the module was imported under: the bundler would drop the
								// import, and with it the wrapper the spy stands in. The line at the end keeps the module.)
								for (const [name, [p, spec]] of spied.get(path) ?? [])
									src =
										src.replace(
											new RegExp(
												`\\bspyOn\\(\\s*${name.replace(/\$/g, "\\$")}\\s*,`,
												"g",
											),
											`__testoiseSpy(${JSON.stringify(p)},`,
										) + `\n;import ${JSON.stringify(spec)}\n`;
								src = mocksFirst(src)
									.replace(MOCKS, (all, fn, q, spec) =>
										fn === "doMock"
											? `__testoiseMock(${abs(spec)}`
											: `__testoiseMock(${abs(spec)}, () => import(${JSON.stringify(Bun.resolveSync(spec, dirname(path)) + "?real")})`,
									)
									.replace(
										ACTUAL,
										(all, q, spec) =>
											`__testoiseActual(require(${JSON.stringify(Bun.resolveSync(spec, dirname(path)) + "?real")})`,
									);
							}
							src = placed(src, path);
							if (src === was) return;
							return {
								loader: extname(path).slice(1).replace(/^[mc]/, "") as any,
								contents: src,
							};
						},
					);
				},
			},
		],
	} as any);
	const missing = r.logs
		.flatMap(
			(x: any) =>
				String(x.message ?? x).match(/Could not resolve: "([^"]+)"/)?.[1] ?? [],
		)
		.filter((n: string) => !n.startsWith(".") && !absent.has(n));
	if (!r.success && missing.length)
		return build(cwd, setups, files, out, o, new Set([...absent, ...missing]));
	if (!r.success)
		throw new Error(
			r.logs
				.filter((x: any) => x.level === "error")
				.map(String)
				.join("\n") || r.logs.map(String).join("\n"),
		);
	writeFileSync(out + "/main.js", await r.outputs[0]!.text());
	{
		const map = JSON.parse(
			await r.outputs.find((x: any) => x.kind === "sourcemap")!.text(),
		);
		delete map.sourcesContent;
		writeFileSync(out + "/main.map", JSON.stringify(map));
	}
	if (!o.plain) {
		const c = Bun.spawnSync(
			[
				process.execPath,
				"build",
				"--compile",
				"--aot",
				"--no-compile-runtime",
				"--compile-exec-argv=--no-install",
				// (What is loaded from disk has to find its own packages from there.)
				"--compile-autoload-package-json",
				"--aot-allow-code-from-disk",
				"--env=disable",
				"main.js",
				"--outfile",
				"prog.new",
			],
			{ cwd: out, stdout: "pipe", stderr: "pipe" },
		);
		if (c.exitCode)
			throw new Error(
				"compiling failed:\n" +
					c.stderr.toString().slice(-3000) +
					c.stdout.toString().slice(-2000),
			);
		renameSync(out + "/prog.new", out + "/prog");
	}
	// Every file the build loaded. (The source map leaves out those without code of their own, as .json and .txt.)
	const inputs = Object.keys((r as any).metafile.inputs)
		.map((p) => resolve(cwd, p.replace(/^(raw|mockable|nothing):(wrap:)?/, "")))
		.filter((p) => !p.startsWith(out) && existsSync(p));
	return { mocked: mocked.size, inputs };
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
		process.stdout.write(String(e?.message ?? e).split("\n")[0]!);
		process.exit(1);
	}
}
