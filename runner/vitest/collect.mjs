// collect.mjs <out dir> <project names...>: every module the project's tests load, exactly as Vitest's own server translates it.

import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { availableParallelism } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// `given`: the environment as it was before Vitest added to it.
const [out, ...names] = process.argv.slice(2),
	root = process.cwd(),
	t0 = performance.now(),
	began = Date.now(),
	given = { ...process.env };
// Node's global names, and which of them are listed: the program, which runs on Bun, shows a test the same ones.
const globals = Object.fromEntries(
	Object.entries(Object.getOwnPropertyDescriptors(globalThis)).map(([k, d]) => [
		k,
		d.enumerable,
	]),
);
const { createVitest } = await import(
	pathToFileURL(createRequire(root + "/x.js").resolve("vitest/node")).href
);
// Vitest's own search for the file in __mocks__ that stands in for a module.
const { findMockRedirect } = await import(
	pathToFileURL(
		createRequire(createRequire(root + "/x.js").resolve("vitest/node")).resolve(
			"@vitest/mocker/redirect",
		),
	).href
);
// (As the command line does before it reads the configuration: plugins ask whether they are under Vitest.)
process.env.TEST = "true";
process.env.VITEST = "true";
process.env.NODE_ENV ??= "test";
const loading = watchReads();
// (not `reporters: []`: it would take away the project's own, which printer.ts has to know of. None of them is started here.)
const vitest = await createVitest("test", {
	watch: false,
	run: true,
	project: names.length ? names : undefined,
	config: process.env.TESTOISE_CONFIG,
	root: process.env.TESTOISE_ROOT,
	...(process.env.TESTOISE_NO_TYPECHECK
		? { typecheck: { enabled: false } }
		: {}),
	...(process.env.TESTOISE_NO_COVERAGE ? { coverage: { enabled: false } } : {}),
});
const read = loading.stop();
// Settings, and what they load: Vite keeps the list. With the time this build began, an edit made during it is not missed either.
const configs = [vitest.vite, ...vitest.projects.map((p) => p.vite)]
	.flatMap((v) => [
		v.config.configFile,
		...(v.config.configFileDependencies ?? []),
	])
	.filter(Boolean);
const settings = [
	...new Set([
		...configs,
		...read.files,
		...[root, ...vitest.projects.map((p) => p.config.root)].flatMap((d) =>
			[
				"package.json",
				"pnpm-lock.yaml",
				"yarn.lock",
				"package-lock.json",
				"bun.lock",
				"node_modules/.modules.yaml",
				"tsconfig.json",
				".env",
				".env.local",
				".env.test",
				".env.test.local",
				`.env.${vitest.vite.config.mode}`,
				`.env.${vitest.vite.config.mode}.local`,
				".nvmrc",
				".node-version",
				".tool-versions",
			].map((f) => path.join(d, f)),
		),
	]),
].filter((f) => fs.existsSync(f));
// The environment variables the settings name, with their values (hashed: some are secrets). run-fork.ts compares them.
const named = new Set(["NODE_ENV", "TZ"]);
for (const f of settings.filter(
	(f) => /\.[cm]?[jt]s$/.test(f) && !f.includes("/node_modules/"),
)) {
	const s = fs.readFileSync(f, "utf8");
	for (const m of s.matchAll(
		/\benv\??\.(\w+)|\benv(?:\?\.)?\[['"`](\w+)['"`]\]/g,
	))
		named.add(m[1] ?? m[2]);
	for (const m of s.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b/g))
		for (const n of m[1].split(",")) {
			const name = n.trim().match(/^\w+/)?.[0];
			if (name) named.add(name);
		}
}
for (const n of read.vars) named.add(n);
const hash = (value) =>
	value === undefined ? "" : createHash("sha1").update(value).digest("hex");
const vars = Object.fromEntries([...named].map((n) => [n, hash(given[n])]));
// Vite hands every VITE_ variable to the code: a new one counts too.
vars["VITE_*"] = hash(
	JSON.stringify(
		Object.entries(given)
			.filter(([n]) => n.startsWith("VITE_"))
			.sort(),
	),
);
const pattern =
	vitest.config.testNamePattern ?? vitest.projects[0]?.config.testNamePattern;
// (node, root: patching.ts. The rest: decided when the tests run, see cli.ts and results.ts.)
const result = {
	root,
	at: began,
	settings,
	vars,
	dirs: read.dirs,
	absent: read.absent,
	names: globals,
	node: process.execPath,
	update: vitest.config.update,
	allowOnly: vitest.vite.config.test?.allowOnly,
	testNamePattern: pattern ? [pattern.source, pattern.flags] : undefined,
	projects: [],
};
// What printer.ts needs to know to print a run that passed as Vitest would; `other`: what only Vitest itself shows.
{
	const c = vitest.config,
		user = vitest.vite.config.test ?? {};
	result.shown = {
		version: vitest.version,
		root: c.root,
		reporters: user.reporters,
		silent: c.silent,
		slow: c.slowTestThreshold,
		projects: vitest.projects.map((p) => ({ name: p.name, color: p.color })),
		other: ["logHeapUsage", "hideSkippedTests", "onConsoleLog", "ui"]
			.filter((k) => c[k])
			.concat(
				[
					c.typecheck?.enabled && "typecheck",
					c.coverage?.enabled && "coverage",
					c.sequence?.shuffle && "shuffle",
					(c.experimental?.importDurations?.print ||
						c.experimental?.importDurations?.failOnDanger) &&
						"importDurations",
				].filter(Boolean),
			),
	};
}
// Files that asked to share their state do not here: each has a fresh one, and the run says so. (testoise's environment asks
// for isolate: false because it gives each file a fresh page itself.)
result.shown.unshared = vitest.projects.some(
	(p) =>
		p.config.isolate === false &&
		!/[/\\]dist[/\\]vitest[/\\]environment\.js/.test(p.config.environment),
);
// Better to stop than to leave out quietly what a project asks for. `unsupported`: settings of `vitest run` this runner would
// change the meaning of (runner/tests/vitest/README.md has every key).
function unsupported(c) {
	const t = vitest.config,
		user = vitest.vite.config.test ?? {},
		order = t.sequence ?? {};
	// testoise's own environment is this runner's page.
	const page = /[/\\]dist[/\\]vitest[/\\]environment\.js/.test(c.environment);
	return [
		!["forks", "threads", "vmForks", "vmThreads"].includes(c.pool) &&
			!/^typescript/.test(c.pool) &&
			`pool: ${c.pool}`,
		!page &&
			!["node", "jsdom", "happy-dom"].includes(c.environment) &&
			`environment: ${c.environment}`,
		(order.shuffle === true || order.shuffle?.files) && "sequence.shuffle",
		order.sequencer &&
			!/^(Base|Random)Sequencer$/.test(order.sequencer.name) &&
			"sequence.sequencer",
		c.sequence?.groupOrder && "sequence.groupOrder",
		typeof c.diff === "string" && "diff (a file)",
		c.attachmentsDir &&
			!/\.vitest[/-]attachments$/.test(c.attachmentsDir) &&
			"attachmentsDir",
		user.changed && "changed",
		user.inspect && "inspect",
		t.experimental?.viteModuleRunner === false &&
			"experimental.viteModuleRunner: false",
		t.experimental?.openTelemetry?.enabled && "experimental.openTelemetry",
		t.experimental?.importDurations?.print && "experimental.importDurations",
		c.benchmark?.enabled && "benchmark",
	].filter(Boolean);
}
// As many files at a time as the settings say, where they say it (run-fork.ts).
// (Vitest has filled its own default in by now: one worker less than the processors.)
if (vitest.config.maxWorkers !== Math.max(availableParallelism() - 1, 1))
	result.workers = vitest.config.maxWorkers;
for (const { name, config: c } of vitest.projects) {
	const no = [
		c.globalSetup?.length && "globalSetup",
		c.browser?.enabled && "browser",
		c.bail && !process.env.TT_STRICT && "bail",
		c.runner && "runner",
		c.detectAsyncLeaks && "detectAsyncLeaks",
		c.sequence?.shuffle?.tests && "sequence.shuffle",
		/^typescript/.test(c.pool) && `pool: ${c.pool}`,
		c.execArgv?.some((a) => a !== "--expose-gc") && "execArgv",
		c.tags?.length && "tags",
		c.inspectBrk && "inspectBrk",
		c.snapshotEnvironment && "snapshotEnvironment",
		process.env.TT_STRICT && vitest.config.coverage?.enabled && "coverage",
		process.env.TT_STRICT && c.typecheck?.enabled && "typecheck",
	].filter(Boolean);
	if (process.env.TT_STRICT) no.push(...unsupported(c));
	if (no.length) {
		console.log(
			`NOT YET: this runner has no support for ${no.join(", ")} (project ${name})`,
		);
		process.exit(7);
	}
}
if (vitest.projects.some((p) => p.config.typecheck?.enabled))
	console.log(
		"NOTE this runner does not check types (typecheck.enabled in the Vitest settings)",
	);
if (vitest.config.coverage?.enabled)
	console.log(
		"NOTE this runner does not measure coverage (coverage.enabled in the Vitest settings)",
	);
const clean = (s) => s.split("?")[0];
// A test file may ask for an environment of its own (read as Vitest reads it). Files of one environment run as a project of their own here.
const groups = async (project) => {
	const by = new Map(),
		{ testFiles } = await project.globTestFiles();
	for (const file of [...testFiles].sort()) {
		const text = fs.readFileSync(file, "utf8"),
			asks = text.match(/@(?:vitest|jest)-environment\s+([\w-]+)\b/)?.[1],
			options = JSON.parse(
				text
					.match(/@(?:vitest|jest)-environment-options\s+(.+)/)?.[1]
					.replace(/\*\/$/, "") || "null",
			);
		if (asks && !/^(node|jsdom|happy-dom)$/.test(asks)) {
			console.log(
				`NOT YET: this runner has no environment "${asks}" (${file})`,
			);
			process.exit(7);
		}
		// jsdom and happy-dom: the project's page, where it has one. A file's own options take the place of the project's, except for testoise's switches.
		const name =
			asks === "node" || !asks || project.config.environment === "node"
				? (asks ?? project.config.environment)
				: project.config.environment;
		const own = options
				? {
						testoise: project.config.environmentOptions?.testoise,
						[asks === "happy-dom" ? "happyDOM" : (asks ?? name)]: options,
					}
				: project.config.environmentOptions,
			key = JSON.stringify([name, own]);
		if (!by.has(key)) by.set(key, { project, name, options: own, files: [] });
		by.get(key).files.push(file);
	}
	return [...by.values()];
};
for (const { project, name: envName, options: envOptions, files } of (
	await Promise.all(vitest.projects.map(groups))
).flat()) {
	const config = {
		...project.serializedConfig,
		coverage: { ...project.serializedConfig.coverage, enabled: false },
	};
	// Vite translates and resolves for a page (`client`) or for Node (`ssr`).
	const side = envName === "node" ? "ssr" : "client",
		id =
			envName === project.config.environment &&
			envOptions === project.config.environmentOptions
				? project.name
				: `${project.name} (${envName} ${JSON.stringify(envOptions)})`;
	const fetched = {},
		resolved = {},
		failed = [];
	const seen = new Set();
	const resolve = async (id, importer, envn = side) => {
		const key = `${envn}\0${importer ?? ""}\0${id}`;
		if (key in resolved) return resolved[key];
		const r = await project.vite.environments[envn].pluginContainer.resolveId(
			id,
			importer,
		);
		let v = null;
		if (r) {
			const file = clean(r.id);
			let url = r.id;
			if (!r.external)
				url = r.id.startsWith(project.config.root + "/")
					? r.id.slice(project.config.root.length)
					: r.id.startsWith("/") && fs.existsSync(clean(r.id))
						? "/@fs" + r.id
						: r.id.startsWith("\0")
							? "/@id/__x00__" + r.id.slice(1)
							: r.id.startsWith("/")
								? r.id
								: "/@id/" + r.id;
			v = { file, url, id: r.id };
		}
		return (resolved[key] = v);
	};
	const load = async (url, importer, envn = side) => {
		const key = `${envn}\0${url}`;
		if (seen.has(key)) return;
		seen.add(key);
		let r;
		try {
			// (Vitest 4.1 and 5.0 name it `_fetcher`, with other arguments; 5.1 has a service)
			r = project._transformService
				? await project._transformService.fetch(
						url,
						importer,
						project.vite.environments[envn],
						false,
					)
				: vitest.version.startsWith("4")
					? await project._fetcher(
							url,
							importer,
							project.vite.environments[envn],
							false,
						)
					: await project._fetcher(
							url,
							importer,
							project.vite.environments[envn],
							new Map(),
							{},
						);
		} catch (e) {
			failed.push([url, importer, String(e.message).slice(0, 200)]);
			return;
		}
		if (!("externalize" in r) && r.code == null)
			r = {
				...r,
				code: project.vite.environments[envn].moduleGraph.getModuleById(r.id)
					?.transformResult?.code,
			};
		fetched[key] =
			"externalize" in r
				? { externalize: r.externalize, type: r.type }
				: {
						id: r.id,
						url: r.url,
						file: r.file,
						code: r.code,
						moduleType: r.moduleType,
						map: /InlineSnapshot/.test(r.code)
							? (project.vite.environments[envn].moduleGraph.getModuleById(r.id)
									?.transformResult?.map ?? undefined)
							: undefined,
					};
		if ("externalize" in r) return;
		if (r.code == null) {
			failed.push([url, "no code", JSON.stringify(r).slice(0, 300)]);
			return;
		}
		const code = r.code,
			id = r.id,
			next = [];
		for (const m of code.matchAll(
			/__vite_ssr_(?:dynamic_)?import__\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g,
		))
			next.push(load(lit(m[1]), id, envn));
		// What a test replaces or asks for in full is named to the mocker, not imported.
		for (const m of code.matchAll(
			/(?<![\w$])(?:vi|__vi_import_\d+__\.vi|[\w$]+\.vi)\)?\.(mock|doMock|unmock|doUnmock|importActual|importMock)\(\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/g,
		))
			next.push(
				(async () => {
					const name = lit(m[2]),
						x = await resolve(name, id, envn);
					if (x) await load(x.url, id, envn);
					const stand = findMockRedirect(
						project.config.root,
						x?.file ?? name,
						!x || x.file.includes("/node_modules/") ? name : null,
					);
					if (!stand) return;
					await enter(stand, envn);
					// The mocker asks for it by its path.
					const r = await resolve(stand, undefined, envn);
					if (r && fetched[`${envn}\0${r.url}`])
						fetched[`${envn}\0${stand}`] = fetched[`${envn}\0${r.url}`];
				})(),
			);
		await Promise.all(next);
	};
	const lit = (s) =>
		s[0] === '"'
			? JSON.parse(s)
			: JSON.parse(
					'"' + s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"',
				);
	const enter = async (file, envn = side) => {
		const r = await resolve(file, undefined, envn);
		await load(r ? r.url : file, undefined, envn);
	};
	const setup = project.config.setupFiles;
	for (const f of [...setup, ...(project.config.snapshotSerializers ?? [])])
		await enter(f);
	// Vitest asks for its environment by path, through an environment of its own.
	if (typeof envName === "string" && envName.startsWith("/"))
		fetched[`__vitest__\0${envName}`] = {
			externalize: envName,
			type: "module",
		};
	let at = 0;
	await Promise.all(
		Array.from({ length: 16 }, async () => {
			while (at < files.length) await enter(files[at++]);
		}),
	);
	// Imports only a running test could name, from an earlier run.
	const extra = fs.existsSync(path.join(out, "extra.json"))
		? JSON.parse(fs.readFileSync(path.join(out, "extra.json"), "utf8"))
		: [];
	// By the project's name: Vitest does not always list the projects in the same order.
	for (const e of extra.filter((e) => e.project === id)) {
		const r = await resolve(e.url, e.importer);
		if (!r) continue;
		await load(r.url, e.importer);
		if (fetched[`${side}\0${r.url}`])
			fetched[`${side}\0${e.url}`] = fetched[`${side}\0${r.url}`];
	}
	// Where the project keeps its snapshots, if it says so itself.
	const snapshots =
		vitest.config.resolveSnapshotPath ||
		project.config.resolveSnapshotPath ||
		vitest.snapshot.options.resolveSnapshotPath
			? Object.fromEntries(
					files.map((f) => [f, vitest.snapshot.resolvePath(f, { config })]),
				)
			: undefined;
	// (worker.ts: whether a name only a running test could tell is one the settings give another meaning)
	const alias = project.vite.config.resolve.alias.map((a) =>
		typeof a.find === "string" ? [a.find] : [a.find.source, a.find.flags],
	);
	if (
		project.vite.config.resolve.tsconfigPaths ||
		project.vite.config.plugins.some((p) => /tsconfig.?paths/i.test(p.name))
	)
		alias.push(["", ""]);
	result.projects.push({
		alias,
		gc: !!project.config.execArgv?.includes("--expose-gc"),
		snapshots,
		side,
		name: id,
		root: project.config.root,
		config,
		environment: { name: envName, options: envOptions },
		providedContext: project.getProvidedContext(),
		files,
		setup,
		fetched,
		resolved,
		failed,
	});
	console.log(
		id,
		"files",
		files.length,
		"modules",
		Object.values(fetched).filter((m) => m.code != null).length,
		"externals",
		Object.values(fetched).filter((m) => m.externalize).length,
		"failed",
		failed.length,
		failed.slice(0, 8),
	);
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "mods.json"), JSON.stringify(result));
console.log("collected in", Math.round(performance.now() - t0), "ms");
await vitest.close();
process.exit(0);

// What the settings read while they were loaded, files and variables: run-fork.ts builds again when one has changed. Only
// reads made by the project's own code count (the settings and what they import, not Vite or a plugin).
function watchReads() {
	const files = new Set(),
		absent = new Set(),
		dirs = {},
		variables = new Set(),
		env = process.env,
		was = {};
	const byProject = () => {
		// (0: Error, 1: this function, 2: the replaced function, 3: who called it)
		const caller = new Error().stack.split("\n")[3] ?? "";
		return (
			!/node:|[( ]file:.*\/vitest\/runner\//.test(caller) &&
			(!caller.includes("/node_modules/") ||
				/\/\.vite-temp\/|\.timestamp-/.test(caller))
		);
	};
	const note = (p) => {
		const file =
			typeof p === "string"
				? path.resolve(p)
				: p instanceof URL && p.protocol === "file:"
					? p.pathname
					: undefined;
		if (!file || file.includes("/node_modules/")) return;
		let s;
		try {
			s = was.statSync(file);
		} catch {
			return void absent.add(file);
		}
		if (s.isDirectory()) dirs[file] = was.readdirSync(file).sort().join("/");
		else files.add(file);
	};
	was.statSync = fs.statSync;
	was.readdirSync = fs.readdirSync;
	const watched = [
		[fs, "readFileSync"],
		[fs, "existsSync"],
		[fs, "readdirSync"],
		[fs, "readFile"],
		[fs.promises, "readFile"],
		[fs.promises, "readdir"],
	];
	const originals = watched.map(([of, name]) => of[name]);
	watched.forEach(([of, name], i) => {
		of[name] = function (p, ...more) {
			if (byProject()) note(p);
			return originals[i].call(this, p, ...more);
		};
	});
	syncBuiltinESMExports();
	process.env = new Proxy(env, {
		get: (t, k) => {
			if (typeof k === "string" && byProject()) variables.add(k);
			return t[k];
		},
	});
	return {
		stop() {
			watched.forEach(([of, name], i) => {
				of[name] = originals[i];
			});
			syncBuiltinESMExports();
			process.env = env;
			return {
				files: [...files],
				absent: [...absent],
				dirs,
				vars: [...variables],
			};
		},
	};
}
