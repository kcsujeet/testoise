// What a run has to show, through the project's own Jest packages: failures, console output, snapshots, its reporters, testResultsProcessor,
// --json. The launcher starts this only when there is something to show or somebody to tell (tell.ts), and writes it each file's result on
// stdin, one line each, as they come: {end} when the last one has. node report.cjs <file that says what the run is>
const fs = require("node:fs"),
	path = require("node:path"),
	{ createRequire } = require("node:module");
const run = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const q = createRequire(run.config),
	jest = createRequire(q.resolve("jest")),
	cli = createRequire(jest.resolve("jest-cli")),
	core = createRequire(cli.resolve("@jest/core"));
const { readConfigs } = core("jest-config"),
	reporters = core("@jest/reporters"),
	results = core("@jest/test-result"),
	messages = core("jest-message-util"),
	snapshots = core("jest-snapshot");

// A run that stops before its end (a reporter that never answers leaves Node with nothing to do) must not look like a passing one.
let fails = () => true; // until every result is in and counted
process.on("exit", (code) => {
	if (!code && fails()) {
		process.stderr.write(
			"testoise: the report ended early, this run does not count as passed\n",
		);
		process.exitCode = 1;
	}
});
(async () => {
	const { globalConfig: read, configs } = await readConfigs(
			{ $0: "jest", ...run.argv, config: run.config },
			[process.cwd()],
		),
		config = configs[0];
	const globalConfig = Object.freeze({
		...read,
		verbose:
			run.argv.verbose ??
			read.verbose ??
			(run.total === 1 && !read.silent ? true : undefined),
	});
	const maps = run.dirs.map((d) => require("./frames.cjs")(run.config, d));
	// With several projects each result says which one it is of: its settings and its program.
	const of = (f) => ({
		config: configs[f.project ?? 0],
		map: maps[f.project ?? 0],
	});

	const test = (p, config) => ({ path: p, context: { config }, duration: 0 });
	const failureOf = (map, e, engine) => ({
		message: map.stack(e.message, engine),
		stack: e.stack == null ? undefined : map.stack(e.stack, engine),
		...(e.cause ? { cause: e.cause } : {}),
	});
	const one = (f) => {
		const { config, map } = of(f);
		const t = results.createEmptyTestResult(),
			engine = f.engine ?? "base";
		t.testFilePath = f.name;
		t.displayName = config.displayName;
		const start = f.start ?? run.start,
			runtime = Math.round(f.all ?? 0);
		t.perfStats = {
			...t.perfStats,
			start,
			end: start + runtime,
			runtime,
			slow: runtime / 1000 > globalConfig.slowTestThreshold,
			loadTestEnvironmentStart: start,
			loadTestEnvironmentEnd: start,
			setupFilesStart: start,
			setupFilesEnd: start,
			setupAfterEnvStart: start,
			setupAfterEnvEnd: start,
		};
		if (f.console && !globalConfig.silent)
			t.console = f.console.map((c) => ({
				type: c.type,
				message: map.stack(c.message, engine),
				origin: map
					.stack(c.stack ?? "", engine)
					.split("\n")
					.filter((l) => /^\s+at /.test(l))
					.join("\n"),
			}));
		if (f.snap) {
			const s = t.snapshot;
			for (const k of ["added", "updated", "matched", "unmatched", "unchecked"])
				s[k] = f.snap[k] ?? 0;
			s.uncheckedKeys = f.snap.keys ?? [];
			s.fileDeleted = !!f.snap.deleted;
		}
		t.testResults = f.tests.map((x) => {
			const titles = x.titles ?? [x.name],
				failed = (x.errors ?? (x.error ? [x.error] : [])).map((e) =>
					map.stack(e, engine),
				);
			const retries = (x.retries ?? []).map((e) => map.stack(e, engine));
			return {
				ancestorTitles: titles.slice(0, -1),
				duration: x.ms ?? null,
				failing: !!x.failing,
				failureDetails: (x.details ?? []).map((d) =>
					d ? failureOf(map, d, engine) : {},
				),
				failureMessages: failed,
				fullName: x.name,
				invocations: x.invocations ?? 1,
				location: null,
				numPassingAsserts: x.asserts ?? 0,
				retryMessages: retries,
				retryReasons: retries,
				status: x.status,
				title: titles.at(-1),
				startAt: x.at ?? null,
			};
		});
		t.skipped =
			t.testResults.length > 0 &&
			t.testResults.every((x) => x.status === "pending" || x.status === "todo");
		for (const x of t.testResults)
			if (x.status === "passed") t.numPassingTests++;
			else if (x.status === "failed") t.numFailingTests++;
			else if (x.status === "todo") t.numTodoTests++;
			else t.numPendingTests++;
		if (!f.error && !t.testResults.length)
			f.error = "Your test suite must contain at least one test.";
		if (f.formatted) {
			t.testExecError = { message: f.formatted, stack: "" };
			t.failureMessage = f.formatted;
		} else if (f.unhandled) {
			const errors = f.unhandled.map((e) => failureOf(map, e, engine));
			t.testExecError = {
				message: "",
				stack: errors.map((e) => e.stack).join("\n"),
			};
			t.failureMessage = `${messages.formatResultsErrors(t.testResults, config, globalConfig, f.name) || ""}\n\n${errors.map((e) => messages.formatExecError(e, config, globalConfig)).join("\n")}`;
		} else if (f.error) {
			const info = f.info ?? { message: f.error, stack: "" };
			t.testExecError = failureOf(map, info, engine);
			t.failureMessage = messages.formatExecError(
				t.testExecError,
				config,
				globalConfig,
				f.name,
			);
		} else
			t.failureMessage = messages.formatResultsErrors(
				t.testResults,
				config,
				globalConfig,
				f.name,
			);
		return t;
	};
	// With --verbose (and a single file) Jest prints as the tests go, not with the file's report.
	const { getConsoleOutput } = core("@jest/console"),
		live = (globalConfig.verbose || config.verbose) && !globalConfig.silent;
	const say = (t) => {
		const config = configs[0];
		for (const c of t.console ?? [])
			(globalConfig.useStderr ? process.stderr : process.stdout).write(
				getConsoleOutput([c], config, globalConfig) + "\n",
			);
		t.console = undefined;
		return t;
	};
	const aggregated = results.makeEmptyAggregatedTestResult();
	aggregated.numTotalTestSuites = run.total;
	aggregated.startTime = run.start;
	aggregated.success = false;
	const contexts = new Set(configs.map((config) => ({ config }))),
		list = [];
	const context = { firstRun: true, previousSuccess: true, startRun: () => {} };
	const verbose = globalConfig.verbose || configs.some((c) => c.verbose);
	let summary;
	// As Jest: a coding agent reading the output gets the short report.
	const agent =
		[
			"AI_AGENT",
			"AUGMENT_AGENT",
			"CLAUDE_CODE",
			"CLAUDECODE",
			"CODEX_SANDBOX",
			"CODEX_THREAD_ID",
			"CURSOR_AGENT",
			"GEMINI_CLI",
			"GOOSE_PROVIDER",
			"OPENCODE",
			"REPL_ID",
		].some((k) => process.env[k]) && reporters.AgentReporter;
	for (const [name, options] of globalConfig.reporters ?? [
		[agent ? "agent" : "default", {}],
	]) {
		if (name === "agent") {
			summary = options;
			list.push(new reporters.AgentReporter(globalConfig));
		} else if (name === "default") {
			summary = options;
			list.push(
				verbose
					? new reporters.VerboseReporter(globalConfig)
					: new reporters.DefaultReporter(globalConfig),
			);
		} else if (name === "github-actions") {
			if (process.env.GITHUB_ACTIONS)
				list.push(new reporters.GitHubActionsReporter(globalConfig, options));
		} else if (name === "summary") summary = options;
		else {
			let R = require(name);
			R = R.default ?? R;
			list.push(new R(globalConfig, options, context));
		}
	}
	if (summary !== undefined) {
		const last = new reporters.SummaryReporter(globalConfig, summary);
		// (Jest writes its list of failures a character at a time, each a write of its own: 40 s for 23 MB into a file. The same text, at once.)
		if (last._write) last._write = (text) => process.stderr.write(text);
		list.push(last);
	}
	const shows = (r) =>
		["DefaultReporter", "VerboseReporter", "AgentReporter"].includes(
			r.constructor.name,
		);
	const tell = async (names, to, ...args) => {
		for (const r of to) {
			const f = names.find((n) => typeof r[n] === "function");
			if (f) await r[f](...args);
		}
	};

	// Jest holds every test's result until the run ends, for whoever may ask. Here they wait in a file, taken away from the folder at once,
	// and are read back when a reporter does ask: then the field is as before, and stays.
	let fd,
		end = 0;
	const aside = (t, key) => {
		if (!t[key]?.length) return;
		const v8 = require("node:v8"),
			bytes = v8.serialize(t[key]),
			at = end,
			length = bytes.length;
		if (fd === undefined) {
			const file = process.argv[2] + ".aside";
			fd = fs.openSync(file, "w+");
			fs.rmSync(file);
		}
		fs.writeSync(fd, bytes, 0, length, at);
		end += length;
		const put = (value) =>
			Object.defineProperty(t, key, {
				value,
				writable: true,
				enumerable: true,
				configurable: true,
			});
		const read = () => {
			const b = Buffer.alloc(length);
			fs.readSync(fd, b, 0, length, at);
			const value = v8.deserialize(b);
			put(value);
			return value;
		};
		Object.defineProperty(t, key, {
			get: read,
			set: put,
			enumerable: true,
			configurable: true,
		});
	};

	await tell(["onRunStart"], list, aggregated, {
		estimatedTime: 0,
		showStatus: false,
	});
	const inline = [];
	let obsolete;
	for await (const line of require("node:readline").createInterface({
		input: process.stdin,
		crlfDelay: Infinity,
	})) {
		const f = JSON.parse(line);
		if (f.end) {
			obsolete = f.end.obsolete;
			break;
		}
		const t = live ? say(one(f)) : one(f),
			at = test(t.testFilePath, of(f).config);
		inline.push(
			...(f.inline ?? []).map((i) => ({
				...i,
				engine: f.engine ?? "base",
				project: f.project,
			})),
		);
		// A file the launcher has reported already (print.ts) is only counted here.
		const whom = f.shown ? list.filter((r) => !shows(r)) : list;
		await tell(["onTestFileStart", "onTestStart"], whom, at);
		for (const x of t.testResults)
			await tell(["onTestCaseResult"], whom, at, x);
		results.addResult(aggregated, t);
		await tell(["onTestFileResult", "onTestResult"], whom, at, t, aggregated);
		// As Jest: once every reporter has had the file, what it printed is let go. With Jest's reporters alone, a file that passed has said all
		// it had to.
		t.console = undefined;
		if (!run.keep && !t.failureMessage) t.testResults = [];
		else aside(t, "testResults");
	}
	// The launcher went away: there is no whole run to report on.
	if (!obsolete) process.exit(1);
	// New inline snapshots are written here, where the source's own positions are known.
	if (inline.length) {
		const byFile = new Map();
		for (const i of inline) {
			const at = of(i).map.frame(i.frame, i.engine);
			if (!byFile.has(at.file)) byFile.set(at.file, []);
			byFile.get(at.file).push({ snapshot: i.snapshot, frame: at });
		}
		for (const [file, list] of byFile) {
			const state = new snapshots.SnapshotState(
				path.join(
					path.dirname(file),
					"__snapshots__",
					path.basename(file) + ".snap.inline",
				),
				{
					updateSnapshot: "all",
					rootDir: config.rootDir,
					prettierPath: config.prettierPath ?? null,
					snapshotFormat: config.snapshotFormat,
				},
			);
			state._inlineSnapshots = list;
			state._dirty = true;
			try {
				state.save();
			} catch (e) {
				process.stderr.write(
					`inline snapshot not written in ${file}: ${e.message}\n`,
				);
				process.exitCode = 1;
			}
		}
	}

	// Whole .snap files whose test file is gone, as jest-snapshot's cleanup: removed with -u, else a failure.
	const updateAll = globalConfig.updateSnapshot === "all";
	if (updateAll) for (const f of obsolete) fs.rmSync(f, { force: true });

	const s = aggregated.snapshot;
	s.filesRemoved += obsolete.length;
	s.filesRemovedList = [...(s.filesRemovedList ?? []), ...obsolete];
	s.didUpdate = updateAll;
	s.failure = !!(!updateAll && (s.unchecked || s.unmatched || s.filesRemoved));
	// (a project's reporter may end the process here: then what was counted decides)
	fails = () =>
		!!(
			aggregated.numFailedTests ||
			aggregated.numRuntimeErrorTestSuites ||
			s.failure
		);
	await tell(["onRunComplete"], list, contexts, aggregated);
	let out = aggregated;
	if (globalConfig.testResultsProcessor) {
		const p = require(globalConfig.testResultsProcessor);
		out = await (p.default ?? p)(aggregated);
	}
	if (globalConfig.json) {
		const text = JSON.stringify(results.formatTestResults(out));
		if (globalConfig.outputFile) {
			const to = path.resolve(process.cwd(), globalConfig.outputFile);
			fs.writeFileSync(to, text);
			process.stderr.write(
				`Test results written to: ${path.relative(process.cwd(), to)}\n`,
			);
		} else process.stdout.write(text + "\n");
	}
	const failed =
		aggregated.numFailedTests ||
		aggregated.numRuntimeErrorTestSuites ||
		s.failure ||
		list.some((r) => r.getLastError?.());
	aggregated.success = !failed;
	for (const m of maps) m.save();
	process.stdin.destroy();
	process.exitCode ||= failed ? globalConfig.testFailureExitCode : 0;
	fails = () => false;
})().catch((e) => {
	process.stderr.write(`testoise: the report failed: ${e.stack}\n`);
	process.exitCode = 1;
});
