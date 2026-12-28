// A Jest "test runner" that runs nothing: it follows every file's imports with Jest's own resolver and Jest's own translated code, and writes them down,
// with the project's settings. Used as `jest --testRunner=<this> -i`. TESTOISE_OUT_DIR says where to write.
const fs = require("node:fs"),
	path = require("node:path"),
	{ createRequire } = require("node:module"),
	{ createHash } = require("node:crypto");
const all = (process.__aot ??= {
	read: new Set(),
	mods: new Map(),
	begun: new Set(),
	conds: {},
	tests: [],
	missing: new Set(),
	config: null,
	global: null,
	environment: null,
});
const OUT = process.env.TESTOISE_OUT_DIR;
// The variables that translating a file asks for: one of them with another value needs a full build (refresh.ts).
const noting = (run) => {
	const real = process.env,
		note = (k) => {
			if (typeof k === "string") all.read.add(k);
		};
	process.env = new Proxy(real, {
		get: (t, k) => (note(k), t[k]),
		has: (t, k) => (note(k), k in t),
		getOwnPropertyDescriptor: (t, k) => (
			note(k), Reflect.getOwnPropertyDescriptor(t, k)
		),
	});
	try {
		return run();
	} finally {
		process.env = real;
	}
};
// For a patch: only these files are translated, plus what they newly need.
// Jest's own reader of a test file's first comment.
const settings = ["jest-cli", "@jest/core", "jest-config"].reduce(
		(from, name) => createRequire(from).resolve(name),
		process.argv[1],
	),
	{ extract, parse } = createRequire(settings)("jest-docblock");
const only = process.env.TESTOISE_ONLY_FILES
		? JSON.parse(fs.readFileSync(process.env.TESTOISE_ONLY_FILES, "utf8"))
		: null,
	known = new Set(only?.known);
// Several collectors at once: each file is followed by the one that claims it first.
const CLAIMS = process.env.TESTOISE_CLAIMS,
	claim = (p) => {
		try {
			fs.closeSync(
				fs.openSync(
					CLAIMS + "/" + createHash("sha1").update(p).digest("base64url"),
					"wx",
				),
			);
			return true;
		} catch {
			return false;
		}
	};
const lit = (s) => {
	try {
		return s[0] === '"'
			? JSON.parse(s)
			: s[0] === "'"
				? JSON.parse(
						'"' +
							s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') +
							'"',
					)
				: null;
	} catch {
		return null;
	}
};
const S = `("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*')`;
const C = `(?:\\/\\*(?:[^*]|\\*(?!\\/))*\\*\\/\\s*)*`; // comments (one can't run into the next: else a row of them is tried in every grouping)
const RE = new RegExp(
	`(?<![.\\w$])(require|require\\.resolve)\\(\\s*${C}${S}\\s*\\)|\\.(mock|doMock|unmock|dontMock|setMock|requireActual|requireMock|createMockFromModule|unstable_unmockModule|deepUnmock)\\(\\s*${C}${S}`,
	"g",
);
// `import(`alias/${name}`)`: the folder an alias stands for is found through the project's own name mapping.
const folderOf = (from, dir, config) => {
	if (dir[0] === ".") return path.resolve(path.dirname(from), dir);
	for (const [pattern, to] of config.moduleNameMapper ?? []) {
		const probe = dir + "__probe__",
			m = probe.match(new RegExp(pattern));
		if (!m) continue;
		for (const t of [to].flat()) {
			const d = path.dirname(t.replace(/\$(\d)/g, (_, i) => m[i] ?? ""));
			if (fs.existsSync(d)) return d;
		}
	}
	const [first, second] = dir.split("/"),
		pkg = first[0] === "@" ? first + "/" + second : first;
	try {
		return path.join(
			path.dirname(createRequire(from).resolve(pkg + "/package.json")),
			dir.slice(pkg.length + 1),
		);
	} catch {}
	for (const base of config.modulePaths ?? [])
		if (fs.existsSync(path.join(base, dir))) return path.join(base, dir);
	for (const m of config.moduleDirectories ?? [])
		if (m !== "node_modules")
			for (const base of [config.rootDir, path.join(config.rootDir, m)])
				if (fs.existsSync(path.join(base, dir))) return path.join(base, dir);
	return null;
};
const ofEnv = new Set(); // modules reached from the project's environment
// The page environments are the runner's own; a project environment that builds on one gets a stand-in.
const STUBS = {
	"@jest/globals": "@@jest",
	"jest-environment-jsdom": "@@env-jsdom",
	"@jest/environment-jsdom-abstract": "@@env-jsdom",
	"@ilamy/testoise/jest/environment": "@@env-jsdom",
	"jest-environment-node": "@@env-node",
};
const kind = (name, config) => {
	if (
		name === "jsdom" ||
		/[\\/]node_modules[\\/](jest-environment-jsdom|@happy-dom)[\\/]|[\\/]dist[\\/]jest[\\/]environment\.cjs$/.test(
			name,
		)
	)
		return "jsdom";
	if (
		name === "node" ||
		/[\\/]node_modules[\\/]jest-environment-node[\\/]/.test(name) ||
		name === "jest-environment-node"
	)
		return "node";
	return createRequire(config.rootDir + "/x.js").resolve(
		name.replace("<rootDir>", config.rootDir),
	);
};
const COMPUTED =
	/(?<![.\w$])require(\.resolve)?\(\s*[^"'`\s)]|\.requireActual\)?\(\s*[^"'`\s)]/;
const sources = (config) => {
	const out = [],
		walk = (d) => {
			for (const e of fs.readdirSync(d, { withFileTypes: true })) {
				const p = d + "/" + e.name;
				if (e.isDirectory()) {
					if (
						!/^(node_modules|__tests__|npm|\..*|dist|build|coverage)$/.test(
							e.name,
						)
					)
						walk(p);
				} else if (
					/\.(js|jsx|ts|tsx)$/.test(e.name) &&
					!e.name.endsWith(".d.ts") &&
					!(config.modulePathIgnorePatterns ?? []).some((r) =>
						new RegExp(r).test(p),
					)
				)
					out.push(p);
			}
		};
	for (const r of config.roots) if (fs.existsSync(r)) walk(r);
	return out;
};
module.exports = async (
	globalConfig,
	config,
	environment,
	runtime,
	testPath,
) => {
	// A package can name another file for a page than for Node (`exports`), and the test file's environment decides. So a module is followed once for
	// each kind of environment that reaches it; bundle.ts puts them together again.
	const cond = (environment.exportConditions?.() ?? []).join(" "),
		at = (p) => cond + "\0" + p;
	all.conds[testPath] = cond;
	const r = runtime._resolution,
		{ mods, missing } = all;
	const resolve = (from, name) => {
		if (Object.hasOwn(STUBS, name)) return { core: STUBS[name] };
		// An environment hands jsdom on to the page it builds on, which has no use for it.
		if (name === "jsdom" && ofEnv.has(from)) return { core: "@@jsdom" };
		if (r.isCoreModule(name)) return { core: name.replace(/^node:/, "") };
		let p;
		try {
			p = r.resolveCjs(from, name);
		} catch {
			// A name that only a __mocks__ folder provides: Jest gives that file.
			const m = r.getCjsMockModule(from, name);
			return m ? { path: m, manual: m, auto: true } : null;
		}
		let manual = r.getCjsMockModule(from, name) || null;
		// jest.mock(name) without a factory uses the file in __mocks__ beside it.
		if (!manual) {
			const m = path.join(path.dirname(p), "__mocks__", path.basename(p));
			if (fs.existsSync(m)) manual = m;
		}
		return { path: p, manual, auto: !!r.getCjsMockModule(from, name) };
	};
	let from;
	const todo = [],
		add = (p) => {
			if (!mods.has(at(p)) && !known.has(p) && !known.has(at(p))) {
				if (CLAIMS && !claim(at(p))) {
					known.add(at(p));
					return;
				}
				mods.set(at(p), null);
				todo.push(p);
				if (ofEnv.has(from)) ofEnv.add(p);
			}
		};
	// What this runner can't do yet is said, never passed over.
	// `written`: as the project wrote them, since this file took the place of its testRunner and coverage is off.
	const written = (all.written ??= (
			await require(settings).readInitialOptions(
				process.argv[process.argv.indexOf("--config") + 1],
			)
		).config),
		its = (k, usual) => written[k] && !usual.test(written[k]);
	const cannot = [
		...[
			"automock",
			"errorOnDeprecated",
			"detectLeaks",
			"snapshotResolver",
		].filter((k) => config[k] || globalConfig[k]),
		...["sandboxInjectedGlobals", "extensionsToTreatAsEsm"].filter(
			(k) => config[k]?.length,
		),
		...["randomize"].filter((k) => globalConfig[k]),
		...(its("testRunner", /jest-circus/)
			? ["a testRunner other than jest-circus"]
			: []),
		...(its("runner", /jest-runner$|[\\/]jest-runner[\\/]/)
			? ["a runner of its own"]
			: []),
		...(all.config && all.config.id !== config.id ? ["several projects"] : []),
	];
	if (cannot.length) {
		process.stderr.write(
			`NOT YET: this runner has no support for ${cannot.join(", ")} in the Jest settings.\n`,
		);
		process.exit(7);
	}
	if (!all.config) {
		if (written.collectCoverage || written.coverageThreshold)
			process.stderr.write(
				"NOTE this runner does not measure coverage (collectCoverage or coverageThreshold in the Jest settings).\n",
			);
		all.config = config;
		all.global = {
			testTimeout: globalConfig.testTimeout,
			maxConcurrency: globalConfig.maxConcurrency,
			ci: globalConfig.ci,
			updateSnapshot: globalConfig.updateSnapshot,
			expand: globalConfig.expand,
			globalSetup: config.globalSetup ?? globalConfig.globalSetup,
			globalTeardown: config.globalTeardown ?? globalConfig.globalTeardown,
		};
		all.names = Object.getOwnPropertyNames(globalThis);
		all.envs = {};
		all.docs = {};
		all.environment = kind(
			config.testEnvironmentOptions?.projectEnvironment ??
				config.testEnvironment,
			config,
		);
	}
	if (!all.begun.has(cond)) {
		all.begun.add(cond);
		if (!only) {
			for (const p of [
				...config.setupFiles,
				...config.setupFilesAfterEnv,
				...config.snapshotSerializers,
			])
				add(p);
			if (all.environment.includes("/")) {
				ofEnv.add(all.environment);
				add(all.environment);
			}
			if (
				[...config.setupFiles, ...config.setupFilesAfterEnv].some(
					(p) =>
						!p.includes("/node_modules/") &&
						COMPUTED.test(fs.readFileSync(p, "utf8")),
				)
			)
				for (const p of sources(config)) add(p);
		}
	}
	if (only) for (const p of only.files) add(p);
	else add(testPath);
	{
		const doc = parse(extract(fs.readFileSync(testPath, "utf8"))),
			asks = doc["jest-environment"];
		if (Object.keys(doc).length) all.docs[testPath] = { ...doc };
		if (asks) {
			const e = kind(asks, config);
			all.envs[testPath] = e;
			if (e.includes("/")) add(e);
		}
	}
	all.tests.push(testPath);
	while (todo.length) {
		const p = (from = todo.pop()),
			m = { cond, json: undefined, code: undefined, links: {}, esm: false };
		mods.set(at(p), m);
		if (p.endsWith(".json")) {
			m.json = runtime.transformCache.transformJson(p, {});
			continue;
		}
		if (p.endsWith(".node") || runtime.unstable_shouldLoadAsEsm(p)) {
			m.esm = true;
			missing.add("ESM " + p);
			continue;
		}
		let src;
		try {
			src = noting(() => runtime.transformCache.transform(p, {}));
		} catch (e) {
			missing.add("TRANSFORM " + p + " " + String(e).slice(0, 100));
			m.code = `throw new Error(${JSON.stringify("not translated: " + p)})`;
			continue;
		}
		src = src.replace(/\n\/\/# sourceMappingURL=data:[^\n]*\s*$/, "");
		// The translator's source map, for the positions a report names (map.cjs). Kept now: Jest's cache may be gone by then.
		const map =
			!p.includes("/node_modules/") &&
			process.env.TESTOISE_KEEP &&
			runtime.transformCache.getSourceMaps?.().get(p);
		if (map)
			try {
				fs.mkdirSync(process.env.TESTOISE_KEEP + "/maps", { recursive: true });
				fs.copyFileSync(
					map,
					process.env.TESTOISE_KEEP +
						"/maps/" +
						createHash("sha1").update(p).digest("hex"),
				);
			} catch {}
		// Names kept in a list and passed on later: every text in such a file that is the name of a module.
		if (
			!p.includes("/node_modules/") &&
			/\.(mock|doMock|unmock|requireActual|requireMock)\(\s*[^"'\s]/.test(src)
		) {
			m.open = true;
			for (const x of src.matchAll(new RegExp(S, "g"))) {
				const name = lit(x[1]);
				if (
					!name ||
					!/^[@\w.][\w@./-]*$/.test(name) ||
					Object.hasOwn(m.links, name)
				)
					continue;
				const l = resolve(p, name);
				if (l) {
					m.links[name] = l;
					if (l.path) add(l.path);
					if (l.manual) add(l.manual);
				}
			}
		}
		// import(`folder/${name}`): everything in that folder that the pattern can mean.
		for (const x of src.matchAll(
			/(?:Promise\.resolve|require|requireActual)\(\s*(?:\/\*(?:[^*`]|\*(?!\/))*\*\/\s*)*`([^`$]*\/)([^`$/]*)\$\{[^}`]*\}([^`$]*)`\)/g,
		)) {
			const [, dir, pre, post] = x,
				at = folderOf(p, dir, config);
			if (!at || !fs.existsSync(at)) {
				missing.add("PATTERN " + x[0] + " in " + p);
				continue;
			}
			// `../../${path}`: nothing but the placeholder after a step up can name any source below, not only the folder's own files.
			if (!pre && !post && /(^|\/)\.\.\/$/.test(dir)) {
				m.open = true;
				for (const f of sources(config))
					if (f.startsWith(path.join(at, "/"))) add(f);
				continue;
			}
			m.open = true;
			for (const f of fs.readdirSync(at)) {
				let n = f;
				if (post) {
					if (!f.endsWith(post)) continue;
					n = f.slice(0, -post.length);
				} else n = f.replace(/\.(tsx?|jsx?)$/, "");
				if (/\.(spec|test|snap)|__/.test(f) || !n.startsWith(pre)) continue;
				const name = dir + n + post;
				if (name in m.links) continue;
				const l = resolve(p, name);
				if (l) {
					m.links[name] = l;
					m.keep = m.keep ?? [];
					m.keep.push(name);
					if (l.path) add(l.path);
				}
			}
		}
		for (const x of src.matchAll(RE)) {
			const mock = !!x[3],
				name = lit(x[2] ?? x[4]);
			if (name === null || name in m.links) {
				if (
					name !== null &&
					mock &&
					m.links[name]?.path &&
					m.links[name].manual
				)
					add(m.links[name].manual);
				continue;
			}
			const l = resolve(p, name);
			if (!l) {
				missing.add(name + " in " + p);
				continue;
			}
			m.links[name] = l;
			if (l.path) add(l.path);
			if (l.manual && (mock || l.auto)) add(l.manual);
		}
		m.code = src;
	}
	return {
		console: null,
		displayName: undefined,
		failureMessage: null,
		leaks: false,
		numFailingTests: 0,
		numPassingTests: 1,
		numPendingTests: 0,
		numTodoTests: 0,
		openHandles: [],
		perfStats: {
			start: 0,
			end: 0,
			runtime: 0,
			slow: false,
			loadTestEnvironmentStart: 0,
			loadTestEnvironmentEnd: 0,
			setupFilesStart: 0,
			setupFilesEnd: 0,
			setupAfterEnvStart: 0,
			setupAfterEnvEnd: 0,
		},
		skipped: false,
		snapshot: {
			added: 0,
			fileDeleted: false,
			matched: 0,
			unchecked: 0,
			uncheckedKeys: [],
			unmatched: 0,
			updated: 0,
		},
		testFilePath: testPath,
		testResults: [
			{
				ancestorTitles: [],
				duration: 0,
				failureMessages: [],
				fullName: "x",
				invocations: 1,
				location: null,
				numPassingAsserts: 0,
				status: "passed",
				title: "x",
			},
		],
	};
};
process.on("exit", () => {
	if (!all.tests.length) return;
	const w = fs.openSync(OUT + "/mods.json", "w");
	fs.writeSync(
		w,
		JSON.stringify({
			tests: all.tests,
			conds: all.conds,
			envs: all.envs,
			docs: all.docs,
			names: all.names,
			environment: all.environment,
			config: all.config,
			global: all.global,
			missing: [...all.missing],
			read: [...all.read],
		}) + "\n",
	);
	for (const [k, m] of all.mods)
		fs.writeSync(w, JSON.stringify([k.slice(k.indexOf("\0") + 1), m]) + "\n");
	fs.closeSync(w);
	process.stderr.write(
		`COLLECTED ${all.mods.size} files, ${all.tests.length} tests, ${all.missing.size} not found\n`,
	);
});
