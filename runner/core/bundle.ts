// One program holding the runner, the page and every module, as Jest translated it.
import {
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "fs";
import { createRequire } from "module";
import { runInNewContext } from "vm";
import {
	asScript,
	coreList,
	emit,
	KEYS,
	LIST,
	plain,
	settable,
	useEdits,
} from "./emit";
import { jestEdits } from "./jestedits";
import { useBabel } from "./pure";
import { skin, useParser } from "./skin";
import { useTail } from "./tail";
import type { Recorder } from "./units";

const core = import.meta.dir;
export type Where = { testoise: string; jest: string; config: string };
// Jest's own parts, taken from the Jest that runs the project.
const jestDeps = (config: string) => {
	const q = createRequire(config),
		jest = createRequire(q.resolve("jest")),
		cli = createRequire(jest.resolve("jest-cli")),
		c = createRequire(cli.resolve("@jest/core")),
		conf = createRequire(c.resolve("jest-config"));
	const circus = createRequire(conf.resolve("jest-circus/runner")),
		rt = createRequire(c.resolve("jest-runtime"));
	return {
		circus: conf.resolve("jest-circus"),
		expect: circus.resolve("@jest/expect"),
		mock: rt.resolve("jest-mock"),
		timers: rt.resolve("@jest/fake-timers"),
		util: rt.resolve("jest-util"),
		snapshot: circus.resolve("jest-snapshot"),
		each: circus.resolve("jest-each"),
	} as Record<string, string>;
};
export const projectEnvironment = (config: any) => {
	const own =
		config.testEnvironmentOptions?.projectEnvironment ??
		(/[\\/]node_modules[\\/](jest-environment-(jsdom|node)|@happy-dom)[\\/]|[\\/]dist[\\/]jest[\\/]environment\.cjs$/.test(
			config.testEnvironment,
		)
			? ""
			: config.testEnvironment);
	return own
		? createRequire(config.rootDir + "/x.js").resolve(
				own.replace("<rootDir>", config.rootDir),
			)
		: "";
};
const near = (file: string) =>
	`require('node:module').createRequire(${JSON.stringify(file)})`;
export const readMods = (dir: string) => {
	const [head, ...rows] = readFileSync(dir + "/mods.json", "utf8")
			.trimEnd()
			.split("\n"),
		info = JSON.parse(head!),
		found = new Map<string, any[]>();
	for (const r of rows) {
		const [p, m] = JSON.parse(r);
		found.get(p)?.push(m) ?? found.set(p, [m]);
	}
	// One module, reached from test files of several kinds of environment: the imports of the first kind by name, and beside them what the others import instead.
	const one = ([m, ...rest]: any[]) => {
		for (const o of rest)
			for (const n of new Set([
				...Object.keys(m.links),
				...Object.keys(o.links),
			]))
				if (!Bun.deepEquals(m.links[n], o.links[n]))
					((m.other ??= {})[o.cond] ??= {})[n] = o.links[n] ?? null;
		return m;
	};
	return {
		info,
		mods: inOrder(
			info,
			[...found].map(
				([p, all]) =>
					[
						p,
						one(
							all.length > 1
								? all.sort((a, b) => (a.cond < b.cond ? -1 : 1))
								: all,
						),
					] as [string, any],
			),
		),
	};
};
// The collectors take test files as they come, so what they bring lies in another order each time, and with it the program's cost: on a ninth of Sentry 89.5 G instructions in the order of one such run, 87 in the order of loading.
// The modules get an order that is always the same: as they are loaded, from the set-up files and then from the tests by name.
const inOrder = (info: any, mods: [string, any][]) => {
	info.tests?.sort();
	const all = new Map(mods),
		done = new Set<string>(),
		out: [string, any][] = [],
		by = process.env.MOD_ORDER ?? "load";
	if (by === "given") return mods;
	if (by === "path") return mods.sort(([a], [b]) => (a < b ? -1 : 1));
	const to = (m: any) =>
		[
			m.links,
			...Object.keys(m.other ?? {})
				.sort()
				.map((c) => m.other[c]),
		]
			.flatMap((l) => Object.values<any>(l))
			.flatMap((l) => (l ? [l.path, l.manual] : []))
			.filter((p) => p && all.has(p)) as string[];
	const from = (p: string) => {
		if (!all.has(p) || done.has(p)) return;
		done.add(p);
		if (by === "first") out.push([p, all.get(p)]);
		const path: [string, string[]][] = [[p, to(all.get(p)).reverse()]];
		while (path.length) {
			const [q, rest] = path.at(-1)!,
				n = rest.pop();
			if (n === undefined) {
				path.pop();
				if (by !== "first") out.push([q, all.get(q)]);
			} else if (!done.has(n)) {
				done.add(n);
				if (by === "first") out.push([n, all.get(n)]);
				path.push([n, to(all.get(n)).reverse()]);
			}
		}
	};
	for (const p of [
		...(info.config?.setupFiles ?? []),
		...(info.config?.setupFilesAfterEnv ?? []),
		...(info.tests ?? []),
		...[...all.keys()].sort(),
	])
		from(p);
	return out;
};
// The page once more, for `new JSDOM()` in a test: as a function of its window, so that all windows share one compiled code. The language's own names are
// the window's, taken once; what a page is lent from Node is read from the window each time, as the page or a test may replace it.
const windowPage = async (testoise: string) => {
	const { lent } = await import(testoise + "/src/host.ts"),
		language = Object.getOwnPropertyNames(runInNewContext("globalThis")).filter(
			(n) =>
				/^[A-Za-z]/.test(n) &&
				!/^(globalThis|undefined|console|eval)$/.test(n) &&
				!lent.includes(n),
		);
	const b = await Bun.build({
		entrypoints: [testoise + "/dist/dom/page.js"],
		target: "bun",
		format: "iife",
		define: Object.fromEntries(
			[...lent, "console"].map((n: string) => [n, "globalThis." + n]),
		),
	} as any);
	const code = (await b.outputs[0]!.text()).replace(/^\/\/ @bun[^\n]*\n/, "");
	return `function (globalThis) { 'use strict'; const { ${language.filter((n) => new RegExp("\\b" + n + "\\b").test(code)).join(", ")} } = globalThis;\n${code}\n}`;
};
export const bundle = async (
	dir: string,
	where: Where,
	node = "",
	rec?: Recorder,
) => {
	useEdits(await import(where.testoise + "/src/dom/edits.ts"));
	useParser(where.config);
	useBabel(where.config);
	useTail(where.config);
	const { info, mods } = readMods(dir),
		ids = new Map(mods.map(([p], i) => [p, i])),
		deps = jestDeps(where.config),
		config = info.config;
	const b = await Bun.build({
		entrypoints: [core + "/runner.cjs"],
		target: "bun",
		format: "cjs",
		throw: false,
		// A compiled program locks Object.keys, which the page changes to hide a node's inner fields: the matchers and printers ask the page's own.
		define: node ? {} : { "Object.keys": "__keys" },
		plugins: [
			{
				name: "jest",
				setup(x: any) {
					if (rec)
						x.onLoad({ filter: /\/runner\.cjs$/ }, ({ path }: any) => ({
							loader: "js",
							contents: rec.runner(readFileSync(path, "utf8")),
						}));
					x.onResolve({ filter: /^jest-dep:/ }, ({ path }: any) => ({
						path: deps[path.slice(9)],
					}));
					x.onResolve({ filter: /^testoise-host$/ }, () => ({
						path: where.testoise + "/src/host.ts",
					}));
					// Only Jest's writer of inline snapshots and its file translator need these (most of the runner's size): read from the project's folder when asked for.
					x.onResolve(
						{
							filter:
								/^(@babel\/(core|generator|types|parser|traverse|template)|babel-plugin-istanbul|jest-haste-map|synckit)$/,
						},
						({ path, importer }: any) => ({
							path: importer + "|" + path,
							namespace: "disk",
						}),
					);
					x.onLoad({ filter: /./, namespace: "disk" }, ({ path }: any) => ({
						loader: "js",
						contents: `module.exports = ${near(path.split("|")[0])}(${JSON.stringify(path.split("|")[1])})`,
					}));
					x.onLoad(
						{ filter: /jest-snapshot\/build\/index\.js$/ },
						({ path }: any) => ({
							loader: "js",
							contents: readFileSync(path, "utf8").replaceAll(
								"require.resolve(",
								near(path) + ".resolve(",
							),
						}),
					);
					x.onLoad(
						{ filter: /node_modules\/(expect|jest-mock)\/build\/index\.js$/ },
						({ path }: any) => ({ loader: "js", contents: jestEdits(path) }),
					);
					// The page has no MessageChannel, as in jsdom; the fake clock that moves by itself needs one.
					x.onLoad(
						{ filter: /fake-timers\/src\/fake-timers-src\.js$/ },
						({ path }: any) => ({
							loader: "js",
							contents: readFileSync(path, "utf8").replaceAll(
								"new MessageChannel()",
								"new (require('node:worker_threads').MessageChannel)()",
							),
						}),
					);
					// Jest drops frames without a function's name, its own machinery on V8. Here they are the project's (map.cjs drops the runner's).
					x.onLoad(
						{ filter: /jest-message-util\/build\/index\.js$/ },
						({ path }: any) => ({
							loader: "js",
							contents: readFileSync(path, "utf8").replace(
								/const ANONYMOUS_FN_IGNORE = .*;/,
								"const ANONYMOUS_FN_IGNORE = /^\\s+at (new Promise|.*full\\.cjs)/;",
							),
						}),
					);
					x.onLoad(
						{ filter: /jest-circus\/build\/index\.js$/ },
						({ path }: any) => ({
							loader: "js",
							contents: readFileSync(path, "utf8").replace(
								"module.exports = __webpack_exports__;",
								'module.exports = __webpack_exports__; module.exports.__dispatch = __webpack_require__("./src/state.ts").dispatch;',
							),
						}),
					);
				},
			},
		],
	} as any);
	if (!b.success) throw new Error(b.logs.map(String).join("\n"));
	let runner =
		(await b.outputs[0]!.text())
			.replace(/^\/\/ @bun[^\n]*\n/, "")
			.trim()
			.replace(/;?$/, "") + "({}, require, {exports: {}});\n";
	if (rec) runner = rec.quiet(runner);
	// circus looks jest-each up to cut its own lines from stack traces; a compiled program cannot.
	const TIMER =
		/timeoutID = (\w+)\(\(\) => reject\((_makeTimeoutMessage\(timeout, isHook, doneCallback\))\), timeout\);/g;
	// A code frame of the whole program costs seconds and gigabytes, and shows nothing a reader can use.
	const main = (node || !process.env.V8_SKIN ? runner : skin(runner).code)
		.replaceAll(
			"!options.noStackTrace && !options.noCodeFrame",
			"!options.noStackTrace && !options.noCodeFrame && !/(full|part\\d+|patch)\\.cjs/.test(getTopFrame(lines)?.file ?? '')",
		)
		.replaceAll('require.resolve("jest-each")', JSON.stringify(deps.each))
		.replace(
			TIMER,
			(all, _, message) =>
				`${all} globalThis.__R.idle(timeoutID, () => reject(${message}));`,
		);
	const HEAD =
		"// @bun @bun-cjs\n(function(exports, require, module, __filename, __dirname) {";
	const out: string[] = [
			node
				? HEAD
				: HEAD +
					KEYS +
					(rec?.globals ?? "") +
					LIST +
					(rec?.head ?? "") +
					readFileSync(core + "/memo.js", "utf8"),
			main,
		],
		push = (s: string) => {
			out.push(s);
		};
	// Is this module reached again from what it imports? Only then could another one see its exports half made.
	const graph = new Map<string, string[]>(
		mods.map(([p, m]) => [
			p,
			[m.links, ...Object.values<any>(m.other ?? {})]
				.flatMap((l) => Object.values<any>(l))
				.flatMap((l) => (l ? [l.path, l.manual] : []))
				.filter(Boolean),
		]),
	);
	const alone = (p: string) => {
		const seen = new Set<string>(),
			todo = [...(graph.get(p) ?? [])];
		while (todo.length) {
			const q = todo.pop()!;
			if (q === p) return false;
			if (seen.has(q)) continue;
			seen.add(q);
			todo.push(...(graph.get(q) ?? []));
		}
		return true;
	};
	const unreadable: string[] = [],
		cores = new Set<string>(),
		o = {
			speedEdits: config.testEnvironmentOptions?.speedEdits !== false,
			tests: new Set<string>(info.tests),
			alone,
			rec,
		} as Parameters<typeof emit>[6];
	// For Node every module is a script of its own, under its real path and line numbers. The wrapper is Jest's, so stacks read the same.
	const src: Buffer[] = [],
		at: Record<number, [string, number, number]> = {};
	let size = 0;
	if (node)
		o.out = (i, p, code) => {
			const b = Buffer.from(asScript(code));
			src.push(b);
			at[i] = [p, size, (size += b.length)];
		};
	push("const __R = globalThis.__R, __d = __R.def;\n");
	// Bun compiles separate files side by side, so the modules are spread over several, about 1 MB each: Sentry's 100 MB compile in 4 s instead of 60. (On Node each module is a script of its own.)
	const parts: {
		text: string[];
		lines: number[];
		first: number;
		line: number;
		size: number;
	}[] = [];
	// A part is written as soon as it is full, and a module's code is let go once it is in one: the whole program is never held twice.
	for (const f of readdirSync(dir))
		if (/^part\d+\.cjs$/.test(f)) rmSync(dir + "/" + f);
	const flush = () => {
		const part = parts.at(-1);
		if (!part) return;
		part.lines.push(part.line);
		writeFileSync(
			`${dir}/part${parts.length}.cjs`,
			plain(settable(part.text.join("")) + "})\n"),
		);
		part.text = [];
		push(`require("./part${parts.length}.cjs");\n`);
	};
	mods.forEach(([p, m], i) => {
		const text = emit(i, p, m, ids, cores, unreadable, o);
		m.code = m.json = undefined;
		if (node) return push(text);
		let part = parts.at(-1);
		if (!part || part.size > 1e6) {
			flush();
			parts.push(
				(part = {
					text: [
						HEAD +
							LIST +
							(rec?.head ?? "") +
							"const __R = globalThis.__R, __d = __R.def;\n",
					],
					lines: [],
					first: i,
					line: 4,
					size: 0,
				}),
			);
		}
		part.lines.push(part.line);
		part.text.push(text);
		part.line += text.split("\n").length - 1;
		part.size += text.length;
	});
	flush();
	// The page changes a built-in that a compiled program has locked; that one change is left out there.
	const page = readFileSync(
		where.testoise + "/dist/dom/page.js",
		"utf8",
	).replace(
		/\bN\w*\.toLocaleString = (function[\s\S]*?\n  \});?/,
		(_, f) =>
			`try { Object.defineProperty(Number.prototype, 'toLocaleString', { value: ${f}, writable: true, configurable: true }) } catch {}`,
	);
	push(`__R.parts = ${JSON.stringify(Object.fromEntries(parts.map(({ lines, first }, n) => [`part${n + 1}.cjs`, { lines, first }])))}; Object.assign(__R.core, {${coreList(cores)}}); __R.config = ${JSON.stringify(config)}; __R.globalConfig = ${JSON.stringify(info.global)};
__R.environment = ${JSON.stringify(info.environment)}; __R.envs = ${JSON.stringify(info.envs)}; __R.conds = ${JSON.stringify(info.conds)}; __R.docs = ${JSON.stringify(info.docs)}; __R.nodeNames = ${JSON.stringify(info.names)}; __R.root = __R.config.rootDir; __R.tests = ${JSON.stringify(info.tests)};
if (process.env.TESTOISE_OPTIONS) __R.config.testEnvironmentOptions = JSON.parse(require('fs').readFileSync(process.env.TESTOISE_OPTIONS, 'utf8'));\n__R.page(function () {${rec ? rec.quiet(page) : page}\n});\n${mods.some(([p]) => p === where.testoise + "/dist/jsdom.cjs") ? `__R.windows(${await windowPage(where.testoise)});\n` : ""}__R.start();\n})\n`);
	// Under Node the program's own file sits in a node_modules folder: whatever filters stack frames (React's server renderer, Jest)
	// then treats the runner's frames as it treats jest-circus's.
	if (node) mkdirSync(dir + "/node_modules/.runner", { recursive: true });
	writeFileSync(
		dir + (node ? "/node_modules/.runner" : "") + "/full.cjs",
		plain(settable(out.join(""))),
	);
	// The same for the worker that runs a few files uncompiled: it reads the parts as it needs them.
	if (!node)
		writeFileSync(
			dir + "/plain.cjs",
			plain(
				out
					.join("")
					.replace(/^require\("\.\/part\d+\.cjs"\);\n/gm, "")
					.replace(
						"\n__R.page(function () {",
						() =>
							`\n__R.onDemand(${JSON.stringify(mods.map(([p]) => p))}, (n) => require('./part' + n + '.cjs'));\n__R.page(function () {`,
					),
			),
		);
	if (node) {
		writeFileSync(dir + "/src.bin", Buffer.concat(src));
		writeFileSync(dir + "/src.json", JSON.stringify(at));
		const r = Bun.spawnSync([node, core + "/mkcache.cjs", dir], {
			stdout: "inherit",
			stderr: "inherit",
		});
		if (r.exitCode) throw new Error("making the code cache failed");
	}
	rec?.write(dir + "/units.json");
	writeFileSync(
		dir + "/ids.json",
		JSON.stringify({
			ids: mods.map(([p]) => p),
			tests: info.tests,
			conds: info.conds,
			cores: [...cores],
		}),
	);
	// For an edit later: what each of the project's own files imports, and which ones look for files by pattern or found nothing.
	const lost = new Set(info.missing.map((x: string) => x.split(" in ").pop()));
	writeFileSync(
		dir + "/links.json",
		JSON.stringify(
			mods
				.filter(([p]) => !p.includes("/node_modules/"))
				.map(([p, m]) => [
					p,
					[m.links, ...Object.values<any>(m.other ?? {})]
						.flatMap((l) => Object.entries<any>(l))
						.filter(([, l]) => l?.path)
						.map(([n, l]) => [n, l.path, l.manual ?? ""]),
					m.open || lost.has(p) ? 1 : 0,
				]),
		),
	);
	return {
		modules: mods.length,
		mb:
			(out.join("").length + parts.reduce((n, p) => n + p.size, 0) + size) /
			1e6,
		unreadable,
		missing: info.missing.length,
	};
};
