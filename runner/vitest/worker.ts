// The worker: Vitest's own worker runtime (the public `vitest/worker`), with its parent and its file server answered in this process.

import { existsSync, readFileSync } from "node:fs";
import { createRequire, isBuiltin, SourceMap } from "node:module";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { init, runBaseTests, setupEnvironment } from "vitest/worker";
// @ts-ignore
import makeBeat from "../core/beat.cjs";
// @ts-ignore
import helpers from "../core/helpers.cjs";
import prime from "../core/prime.cjs";
import { copies, root } from "./forked";
import { serve } from "./formats";
import { applyFlags, bailed, drop, failed, hears, take } from "./results";

const g = globalThis as any;

import { appendFileSync as tlw } from "node:fs";

const O = performance.timeOrigin,
	N = performance.now.bind(performance);
const TL = process.env.TL,
	tl = (g.__tl = (what: string) => {
		if (TL)
			tlw(
				TL,
				`${process.pid} ${(O + N()).toFixed(2)} ${((process.cpuUsage().user + process.cpuUsage().system) / 1000) | 0} ${what}\n`,
			);
	});
tl("program starts");
// The engine's own, from before the page replaces it: Vitest ends its run only after it has sent "finished".
const later = setImmediate;
const exit = process.exit.bind(process),
	send = process.send?.bind(process) as (m: any) => void,
	on = process.on.bind(process);
let keep = () => {};
const listeners = new Set<(m: any) => void>();
const emit = (m: any) => {
	for (const f of listeners) f(m);
};
const code = (g.__mods ??= new Map<string, any>());
// Which module a line of the program is in: the lines of the file it names.
const linesOf = (file: string) =>
	/\/(full|part\d+)\.(cjs|aot)$/.test(file)
		? g.__lines[file.slice(file.lastIndexOf("/") + 1).replace(".aot", ".cjs")]
		: undefined;
g.__where = (file: string, line: number) => {
	const l = linesOf(file);
	if (!l) return;
	let a = 0,
		b = l.length - 1;
	while (a < b) {
		const m = (a + b + 1) >> 1;
		if (l[m][0] <= line) a = m;
		else b = m - 1;
	}
	return l[a][1];
};
g.__def = (id: string, f: any) => code.set(id, f);
g.__vite_code = (id: string) => {
	const real = id.startsWith("mock:") ? id.slice(5) : id;
	const f = code.get(`${g.__project}|${real}`) ?? code.get(real);
	if (!f) process.stderr.write(`NOT COMPILED ${id}\n`);
	return f;
};
// Reads of a name from a CommonJS package without the detour over its wrappers (build.ts, `direct`): from the Proxy to the `exports` behind it.
const madeOf = new WeakMap<object, any>(),
	direct = new WeakMap<object, any>();
g.__cjs = (ns: any, exports: any) => {
	if (
		exports !== null &&
		(typeof exports === "object" || typeof exports === "function")
	)
		madeOf.set(ns, exports);
	return ns;
};
g.__requireAt = (file: string) => createRequire(file);
// (import.meta.resolve of a package's module, build.ts)
g.__resolveFrom = (file: string, name: string) =>
	pathToFileURL(Bun.resolveSync(name, dirname(file))).href;
g.__twin = (proxy: any, ns: any, mod: any, byDefault: any) => {
	if (
		mod === ns &&
		madeOf.get(ns) === byDefault &&
		!("__esModule" in byDefault)
	)
		direct.set(proxy, byDefault);
	return proxy;
};
g.__direct = (ns: any) => direct.get(ns) ?? ns;
// An installed package runs once. What it did to the page then, every later file that uses it gets on its own page too.
const did = new Map<string, any>(),
	given = new Set<string>();
g.__vite_ext = async (file: string) => {
	if (file.startsWith("file://")) file = new URL(file).pathname;
	const f = g.__externals[file];
	if (!f) {
		if (!/^(node:|bun:)/.test(file)) miss(`external ${file}`);
		return import(file);
	}
	if (did.has(file)) {
		if (!given.has(file)) {
			given.add(file);
			if (did.get(file)) g.__again(did.get(file));
		}
		return f();
	}
	// (not where this memory holds one file only: nothing later uses the record)
	const before = !g.__once && g.__did?.(),
		m = await f();
	given.add(file);
	const all = before && g.__did(before);
	did.set(
		file,
		all &&
			(all.props.length ||
				all.put.length ||
				all.tags.length ||
				all.nodes[0].length ||
				all.nodes[1].length)
			? all
			: undefined,
	);
	if (process.env.DIDSHOW && did.get(file))
		process.stderr.write(
			`DID ${file}: ${all.props.map((p: any) => String(p[1]))} | ${all.put.map((p: any) => p[1])} | ${all.nodes[0].length}+${all.nodes[1].length} | ${all.tags.map((t: any) => t[0])}\n`,
		);
	return m;
};
// The place in the source file of a place in the one program. Vitest asks for it at every inline snapshot, matching ones too,
// so the maps are read once and each module's is decoded once.
let maps: any;
const decoded = new Map<any, SourceMap>();
g.__source = (at: any) => {
	const l = linesOf(at.file) ?? [],
		i = l.findLastIndex((x: any) => x[0] <= at.line);
	const map =
		i < 0
			? undefined
			: (maps ??= JSON.parse(readFileSync(g.__out + "/maps.json", "utf8")))[
					l[i][1]
				];
	if (!map)
		throw new Error(
			`NOT YET: this runner cannot write an inline snapshot here (${at.file}:${at.line}); run the file once with Vitest`,
		);
	if (!decoded.has(map)) decoded.set(map, new SourceMap(map));
	const e = decoded.get(map)!.findEntry(at.line - l[i][0], at.column - 1);
	return {
		...at,
		file: l[i][1],
		line: e.originalLine + 1,
		column: e.originalColumn + 1,
	};
};

const extra: any[] = [];
let pending: any,
	project: any,
	files: any[] = [],
	errors: any[] = [],
	misses = new Set<string>();
// (Our own words, for whoever works on the runner: TT_DEBUG=1.)
const miss = (what: string) => {
	if (process.env.TT_DEBUG && !misses.has(what)) {
		misses.add(what);
		process.stderr.write(`NOT COLLECTED ${what}\n`);
	}
};
// Said as Vitest says it of an import of what is not there.
const notFound = (url: string, importer: string) =>
	Object.assign(
		new Error(
			`Cannot find ${/^[./]/.test(url) ? "module" : "package"} '${url}' imported from ${importer}`,
		),
		{ code: "ERR_MODULE_NOT_FOUND" },
	);
// What is not there however the program is built (a path that leads nowhere, a package that is not installed): nothing to build it
// again for. A name the settings could give another meaning (an alias, a plugin's `virtual:`) is left to the build.
const PACKAGE = /^(@[\w.~-]+\/)?[\w~-][\w.~-]*(\/|$)/;
const nowhere = (url: string, importer: string) => {
	const name = url.replace(/\?.*$/, ""),
		path = /^[./]/.test(name);
	if (
		!path &&
		(!PACKAGE.test(name) ||
			project.alias.some(([find, flags]: string[]) =>
				flags === undefined
					? name === find || name.startsWith(find + "/")
					: new RegExp(find!, flags).test(name),
			))
	)
		return false;
	// (a path from the root of the project is written from /, as a full one is)
	// (A package is looked for by its folder: Bun's own resolver goes to the registry for one that is not there.)
	if (!path) {
		const folder = name
			.split("/")
			.slice(0, name.startsWith("@") ? 2 : 1)
			.join("/");
		for (let at = dirname(importer); ; at = dirname(at)) {
			if (existsSync(`${at}/node_modules/${folder}`)) return false;
			if (at === dirname(at)) return !isBuiltin(name);
		}
	}
	if (name.startsWith("/@")) return false;
	for (const at of name.startsWith("/") ? [name, project.root + name] : [name])
		try {
			Bun.resolveSync(at, dirname(importer));
			return false;
		} catch {}
	return true;
};
const rpc: Record<string, (...a: any[]) => any> = {
	fetch(url: string, importer: string, envn: string) {
		if (url.includes(WARM))
			return {
				code: " ",
				id: warmFile(),
				url,
				file: warmFile(),
				moduleType: "js",
				invalidate: false,
			};
		const m = project.fetched[`${envn}\0${url}`];
		// An import of something that is not there: said as Vitest says it.
		if (!m && project.missing.includes(url)) throw notFound(url, importer);
		if (!m) {
			miss(`${url} from ${importer} (${envn})`);
			if (!importer)
				throw new Error(`Failed to load url ${url}: not collected`);
			if (!nowhere(url, importer)) extra.push({ url, importer });
			throw notFound(url, importer);
		}
		return "externalize" in m
			? { externalize: m.externalize, type: m.type }
			: {
					code: " ",
					id: m.id,
					url: m.url,
					file: m.file,
					moduleType: m.moduleType,
					invalidate: false,
				};
	},
	fetchWarmModules: () => null,
	resolve(id: string, importer: string | undefined, envn: string) {
		if (id.includes(WARM))
			return { id: warmFile(), url: warmFile(), file: warmFile() };
		const r = project.resolved[`${envn}\0${importer ?? ""}\0${id}`];
		if (r !== undefined) return r;
		const m = project.fetched[`${envn}\0${id}`];
		if (m?.id) return { id: m.id, url: m.url, file: m.file };
		miss(`resolve ${id} from ${importer}`);
		return null;
	},
	// A file split over several workers: every one collects all of it and runs its own share of the tests.
	onCollected: (f: any[]) => {
		if (fork?.me) {
			const t = performance.now();
			tl("s" + fork.me.slot + " collected");
			beat?.rest();
			const want = process.env.WANT_FILE;
			if (want) {
				tlw(want, "x");
				while (!existsSync(want + ".go")) Bun.sleepSync(1);
			}
			fork.me.go();
			own = Math.max(0, ...f.map(slowest));
			beat?.file(process.pid, allowed());
			began += performance.now() - t;
			tl("s" + fork.me.slot + " go " + process.env.VITEST_POOL_ID);
		}
		if (shard) for (const x of f) share(x);
		for (const x of f) if (!files.includes(x)) files.push(x);
	},
	onUnhandledError: (e: any, type: string) => {
		hears?.unhandled(e, type);
		errors.push({
			type,
			message: String(e?.stack ?? e?.message ?? e),
			test: e?.VITEST_TEST_NAME,
		});
	},
	getCountOfFailedTests: () => 0,
	...hears,
	resolveSnapshotPath: (file: string) =>
		project.snapshots?.[file] ??
		join(dirname(file), "__snapshots__", basename(file) + ".snap"),
};
// Tests written with `each` over the same values (a locale, say) end in the same "(value)" and go to the same part:
// they mostly share what was made for that value.
let shard: [number, number] | undefined;
// fork(): the warm-up file, and what a warmed copy or a copy of it is doing.
const WARM = "__warm__.test",
	warmFile = () => `${project.config.root}/${WARM}.ts`;
let fork:
	| {
			dir: string;
			files: (string | [string, number, number])[];
			me?: ReturnType<typeof copies>;
			file?: string;
			part?: number;
	  }
	| undefined;
const usage = () => {
	const u = process.resourceUsage();
	return {
		cpu: (u.userCPUTime + u.systemCPUTime) / 1000,
		faults: u.minorPageFault + u.majorPageFault,
	};
};
let before = { cpu: 0, faults: 0 };
// The copy's signs of life (core/beat.cjs). What it may be silent for comes from the settings as they are now (vi.setConfig)
// and the longest limit one of the file's tests gives itself.
const beat = process.env.BEATS ? makeBeat(process.env.BEATS) : undefined;
let own = 0;
const allowed = () => {
	const c = (globalThis as any).__vitest_worker__?.config ?? project.config;
	return Math.max(own, c.testTimeout || 1e9, c.hookTimeout || 1e9);
};
const slowest = (t: any): number =>
	Math.max(t.timeout ?? 0, ...(t.tasks ?? []).map(slowest));
const nextFile = () => {
	const next = fork!.me!.next();
	if (!next) {
		tl("no more");
		return fork!.me!.end();
	}
	const [file, i, n] = typeof next === "string" ? [next] : next;
	if (bailed()) return void fileSkipped(file, i);
	fork!.file = file;
	fork!.part = i;
	before = usage();
	own = 0;
	beat?.file(
		process.pid,
		Math.max(30000 /* loading, which has no limit */, allowed()),
	);
	tl(
		"s" +
			fork!.me!.slot +
			" begin " +
			file.split("/").pop() +
			(i === undefined ? "" : " " + i),
	);
	run({ file, project: g.__project, shard: n ? [i, n] : undefined });
};
// --bail: enough has failed, the files left are not run.
const fileSkipped = (file: string, part?: number) => {
	beat?.rest();
	fork!.me!.go();
	fork!.me!.done();
	fork!.me!.report({
		project: g.__project,
		file,
		part,
		done: [],
		errors: [],
		extra: [],
		ms: 0,
		cpu: 0,
		faults: 0,
	});
	nextFile();
};
const fileDone = () => {
	const ran = files,
		done = results(),
		seen = fork!.me
			? take(
					ran,
					g.__project.config?.slowTestThreshold,
					`${g.__project} ${fork!.file} ${fork!.part}`,
				)
			: drop(),
		e = errors.splice(0),
		x = extra.splice(0);
	if (!fork!.me) {
		tl("warm");
		if (process.env.WARMSHOW)
			process.stderr.write(
				"WARM " + JSON.stringify([done, e]).slice(0, 2000) + "\n",
			);
		const copied = () => {
			prime(); // see core/prime.cjs
			if (existsSync(g.__out + "/maps.json"))
				maps ??= JSON.parse(readFileSync(g.__out + "/maps.json", "utf8")); // see __source
			// What was loaded ahead may have left work that no copy would see done (core/helpers.cjs): the launcher then begins again
			// and loads nothing ahead.
			const busy = helpers.busy();
			if (busy.length && !process.env.NOWARM) {
				process
					.getBuiltinModule("node:fs")
					.writeFileSync(`${fork!.dir}/helpers`, busy.join(", "));
				return void exit(0);
			}
			if (busy.length)
				process.stderr.write(
					`testoise: ${busy.join(", ")} at work while the copies were made: a copy may wait for ever\n`,
				);
			// returns in each copy only
			fork!.me = copies(fork!.files, fork!.dir, String(g.__project));
			g.__forked = true;
			g.__once = !!process.env.REWIND;
			// What went wrong while the parent got ready (the page, say) is wrong for every file.
			errors.push(...e);
			nextFile();
		};
		// The page is cleaned here once, so each copy starts with a clean one (testoise's vitest/start).
		if (g.__prepare)
			return void g.__prepare().then(copied, (x: any) => {
				process.stderr.write(
					`NOTE the clean-up before the copies failed: ${x?.stack ?? x}\n`,
				);
				copied();
			});
		return copied();
	}
	const u = usage();
	tl("s" + fork!.me.slot + " end " + fork!.file!.split("/").pop());
	beat?.rest();
	fork!.me.done();
	tl("s" + fork!.me.slot + " done");
	keep();
	failed(done.filter((r: any) => r.status === "failed").length);
	fork!.me.report({
		seen,
		project: g.__project,
		file: fork!.file,
		part: fork!.part,
		done,
		errors: e,
		extra: x,
		ms: performance.now() - began,
		cpu: u.cpu - before.cpu,
		faults: u.faults - before.faults,
	});
	nextFile();
};
const others = new WeakSet<any>();
const share = (t: any): boolean => {
	if (t.type === "suite") {
		const any = t.tasks.map(share).includes(true);
		if (!any && t.file !== t && t.mode === "run") t.mode = "skip";
		return any;
	}
	if (t.mode !== "run") {
		if (shard![0]) others.add(t);
		return false;
	}
	if (
		Bun.hash.crc32(t.name.match(/\(([^()]*)\)$/)?.[1] ?? t.name) % shard![1] ===
		shard![0]
	)
		return true;
	t.mode = "skip";
	others.add(t);
	return false;
};
const worker = {
	on: (f: any) => {
		listeners.add(f);
	},
	off: (f: any) => {
		listeners.delete(f);
	},
	post(m: any) {
		if (m?.__vitest_worker_response__) return answered(m);
		if (m?.t !== "q") return;
		if (fork?.file) beat?.step(allowed());
		let r: any, e: any;
		try {
			r = rpc[m.m]?.(...m.a);
		} catch (x) {
			e = x;
		}
		if (m.i !== undefined)
			queueMicrotask(() =>
				emit(e === undefined ? { t: "s", i: m.i, r } : { t: "s", i: m.i, e }),
			);
	},
	runTests: (state: any, traces: any) => runBaseTests("run", state, traces),
	collectTests: (state: any, traces: any) =>
		runBaseTests("collect", state, traces),
	setup: setupEnvironment,
};
const results = () => {
	const out: any[] = [];
	const walk = (file: string, t: any, names: string[]) => {
		if (t.type === "suite") {
			if (t.result?.errors?.length)
				out.push({
					file,
					fullName: [...names, t.name].join(" "),
					status: "suite-error",
					message: String(t.result.errors[0].message).slice(0, 600),
				});
			for (const k of t.tasks)
				walk(file, k, t.file === t ? [] : [...names, t.name]);
			return;
		}
		if (others.has(t)) return;
		const s = t.result?.state;
		out.push({
			file,
			fullName: [...names, t.name].join(" "),
			status:
				s === "pass"
					? "passed"
					: s === "fail"
						? "failed"
						: t.mode === "todo"
							? "todo"
							: "pending",
			ms: t.result?.duration,
			message:
				s === "fail"
					? String(
							t.result.errors?.[0]?.stack ?? t.result.errors?.[0]?.message,
						).slice(0, 1500)
					: undefined,
		});
	};
	for (const f of files) walk(f.filepath, f, []);
	if (process.env.SPANS)
		for (const f of files)
			process.stderr.write(
				"SPAN " +
					JSON.stringify([
						f.filepath.split("/").pop(),
						f.environmentLoad,
						f.prepareDuration,
						f.setupDuration,
						f.collectDuration,
						f.result?.duration,
						performance.now() - began,
					]) +
					"\n",
			);
	files = [];
	return out;
};
let started = false,
	began = 0;
const answered = (m: any) => {
	if (m.error)
		errors.push({
			type: m.type,
			message: String(m.error.stack ?? m.error.message ?? m.error),
		});
	if (m.type === "started") {
		tl("vitest started");
		const j = pending;
		pending = undefined;
		run(j);
		return;
	}
	if (m.type === "testfileFinished") {
		if (fork) return void later(fileDone);
		send({
			extra: extra.splice(0),
			done: results(),
			errors: errors.splice(0),
			ms: performance.now() - began,
		});
	}
};
// A thread the engine starts in a forked copy may wait for ever. A file that asks for one is run again in a process of its own.
const alone = () => {
	const wt = (process as any).getBuiltinModule("node:worker_threads"),
		was = wt.Worker,
		web = g.Worker;
	const stand = (of: any) =>
			new Proxy(of, {
				construct: (t, a, as) => {
					if (fork?.file) apart();
					return Reflect.construct(t, a, as === mine.get(t) ? t : as);
				},
			}),
		mine = new Map<any, any>();
	const apart = () => {
		fork!.me.done();
		fork!.me.report({
			project: g.__project,
			file: fork!.file,
			part: fork!.part,
			done: [],
			errors: [{ type: "apart", message: "this file starts a thread" }],
			extra: [],
			ms: 0,
			cpu: 0,
			faults: 0,
		});
		fork!.me.end();
	};
	mine.set(was, (wt.Worker = stand(was)));
	if (web) mine.set(web, (g.Worker = web === was ? wt.Worker : stand(web)));
};
g.__start = () => {
	const dir = process.env.FORK;
	if (dir) {
		if (process.env.REWIND) alone();
		helpers.arm();
		tl("loaded");
		// Modules edited since the program was made (patching.ts).
		if (existsSync(g.__out + "/patch.json"))
			for (const [key, m] of Object.entries<any>(
				JSON.parse(readFileSync(g.__out + "/patch.json", "utf8")),
			))
				code.set(key, (0, eval)(`${m.fn}\n//# sourceURL=${m.file}`));
		const jobs = JSON.parse(readFileSync(dir + "/jobs.json", "utf8"));
		// before the copies are made: they share the table's memory
		keep = serve(process.env.FORMATS_FILE || g.__out + "/formats.bin", dir);
		tl("table ready");
		const p = root(jobs, dir);
		tl("project copy " + p);
		project = g.__T.projects[(g.__project = p)];
		applyFlags(project.config, g.__T.made);
		if (project.gc) g.gc = () => Bun.gc(true);
		// A copy per file is Vitest's `isolate`, whatever the settings say for a worker that lives on: without it the setup files of
		// the warm-up are not run again for the test file, and their `beforeEach` hooks are missing.
		if (process.env.PER === "1") project.config.isolate = true;
		fork = {
			dir,
			files: jobs
				.filter((j: any) => j.project === p)
				.map((j: any) => (j.shard ? [j.file, ...j.shard] : j.file)),
		};
		// the warm-up file: what most test files share, loaded once, in the order the graph gives
		const urls: string[] = process.env.NOWARM ? [] : (g.__warm?.[p] ?? []);
		code.set(warmFile(), async (_e: any, _m: any, imp: any) => {
			for (const url of urls) {
				try {
					await imp(url);
				} catch (x) {
					process.stderr.write(`warm-up: ${url}: ${x}\n`);
				}
			}
		});
		started = true;
		pending = { file: warmFile(), project: p };
		emit({
			__vitest_worker_request__: true,
			type: "start",
			poolId: 1,
			workerId: 1,
			options: {},
			traces: { enabled: false },
			context: {
				environment: project.environment,
				config: project.config,
				pool: "forks",
			},
		});
		return;
	}
	if (process.env.PROFSERVE)
		keep = serve(g.__out + "/formats.bin", process.env.PROFSERVE);
	on("message", (m: any) => {
		if (!m || !("job" in m)) return;
		if (!m.job) {
			if (process.env.MEM)
				process.stderr.write(`MEM ${JSON.stringify(process.memoryUsage())}\n`);
			g.__atExit?.();
			exit(0);
		}
		const { job } = m;
		project ??= g.__T.projects[(g.__project = job.project)];
		began = performance.now();
		if (!started) {
			started = true;
			pending = job;
			emit({
				__vitest_worker_request__: true,
				type: "start",
				poolId: +process.env.VITEST_POOL_ID!,
				workerId: +process.env.VITEST_POOL_ID!,
				options: {},
				traces: { enabled: false },
				context: {
					environment: project.environment,
					config: project.config,
					pool: "forks",
				},
			});
			return;
		}
		run(job);
	});
	send({ hello: true });
};
const run = (job: any) => {
	began = performance.now();
	given.clear();
	shard = job.shard;
	emit({
		__vitest_worker_request__: true,
		type: "run",
		otelCarrier: undefined,
		context: {
			files: [{ filepath: job.file }],
			invalidates: [],
			providedContext: project.providedContext,
			workerId: +process.env.VITEST_POOL_ID!,
			// The project's own set-up files are not run in the parent, only in each file's copy: what they do (a matcher that keeps
			// the file's state, a changed global) would be there twice.
			config:
				job.file === warmFile()
					? {
							...project.config,
							setupFiles: [project.config.setupFiles]
								.flat()
								.filter(
									(f: string) =>
										!process.env.NOWARM &&
										(!f.startsWith(project.config.root + "/") ||
											f.includes("/node_modules/")),
								),
						}
					: project.config,
		},
	});
};
init(worker as any);
