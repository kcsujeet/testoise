// report.mjs <out dir> <cli options>, then on stdin the name of the file with the run's results: hands a finished run to the project's own Vitest, which prints it with its reporters (the default
// one, or those the settings or --reporter name) as if it had run the tests itself. Under Node, from the project's folder.
import fs from "node:fs";
import { places } from "./places.mjs";
import { vitestOf } from "./translate.mjs";

// A launcher that was killed (SIGKILL) can ask nothing of us any more: what is left to write is not written (core/called-off.ts).
const caller = +(process.env.TESTOISE_CALLER || 0);
if (caller)
	setInterval(() => {
		try {
			process.kill(caller, 0);
		} catch {
			process.exit(1);
		}
	}, 200).unref();
const [out, given] = process.argv.slice(2),
	cli = JSON.parse(given);
const { createVitest } = await vitestOf(
	JSON.parse(fs.readFileSync(out + "/mods.json", "utf8")).root,
);
const options = { watch: false, run: true };
if (cli.update) options.update = true;
for (const k of [
	"config",
	"root",
	"reporters",
	"outputFile",
	"silent",
	"passWithNoTests",
	"project",
])
	if (cli[k] !== undefined) options[k] = cli[k];
const vitest = await createVitest("test", options);
// Everything above is done while the tests run, when this was started beside them.
const named = await new Promise((done) => {
	let text = "";
	process.stdin
		.on("data", (d) => {
			text += d;
		})
		.on("end", () => done(text.trim()));
});
if (!named) process.exit(1);
const data = JSON.parse(fs.readFileSync(named, "utf8"));
if (data.cli.filtered) {
	vitest._sourceFilterResult = data.cli.filtered.result;
	vitest.config.related = data.cli.filtered.related;
	if (cli.changed !== undefined) vitest.config.changed = cli.changed;
}
const projectOf = (name) =>
	vitest.getProjectByName(name.replace(/ \(.*$/s, ""));
const mapped = places(out, vitest);
// The engine's own words for the commonest mistakes, as Node says them.
const words = (m) =>
	m
		.replace(
			/^(null|undefined) is not an object \(evaluating '.*?\??\.([\w$]+)'\)$/,
			"Cannot read properties of $1 (reading '$2')",
		)
		.replace(
			/^(.+) is not a function\. \(In '.*', .* is .*\)$/,
			"$1 is not a function",
		);
// line:column of the statement that names it, else the top of the file.
const importedAt = (file, name) => {
	let lines = [];
	try {
		lines = fs.readFileSync(file, "utf8").split("\n");
	} catch {}
	const at = lines.findIndex((l) =>
		[`'${name}'`, `"${name}"`].some((q) => l.includes(q)),
	);
	return at < 0
		? "1:1"
		: `${at + 1}:${/^\s*(import|export)\b/.test(lines[at]) ? lines[at].search(/\S/) + 1 : lines[at].search(/import\s*\(|require\s*\(/) + 1 || 1}`;
};
const fix = async (e) => {
	if (!e || typeof e !== "object") return;
	if (e.name === "TypeError" && typeof e.message === "string") {
		const said = words(e.message);
		if (e.stack) e.stack = e.stack.replace(e.message, () => said);
		e.message = said;
	}
	if (e.stack) e.stack = await mapped(e.stack);
	// An import of something that is not there is shown at the file that has it.
	const asked =
		e.code === "ERR_MODULE_NOT_FOUND" &&
		/^Cannot find (?:module|package) '(.+)' imported from (.+)$/.exec(
			e.message,
		);
	if (asked) {
		e.stack = `Error: ${e.message}\n    at ${asked[2]}:${importedAt(asked[2], asked[1])}`;
		// (Vitest shows the code of a file only if its own server has read it)
		for (const project of vitest.projects)
			await project.vite.environments.ssr
				.transformRequest(asked[2])
				.catch(() => {});
	}
	if (e.stackStr) e.stackStr = await mapped(e.stackStr);
	await fix(e.cause);
	for (const one of e.errors ?? []) await fix(one);
};
// Back up from every task to its file and suite, and what happened to each, in the order it happened.
const walk = async (task, file, updates, events) => {
	task.file = file;
	// (results.ts leaves these out of a test)
	if (task.type === "test") {
		task.fullTestName =
			task.suite && task.suite !== file
				? `${task.suite.fullTestName} > ${task.name}`
				: task.name;
		task.fullName = `${task.suite && task.suite !== file ? task.suite.fullName : file.fullName} > ${task.name}`;
		for (const list of ["annotations", "artifacts", "benchmarks", "tags"])
			task[list] ??= [];
	}
	// (Vitest 5 keeps the errors of each attempt beside those of the result)
	for (const e of [task.result, ...(task.result?.attempts ?? [])].flatMap(
		(r) => r?.errors ?? [],
	))
		await fix(e);
	const kind = task.type === "test" ? "test" : "suite";
	events.push([task.id, kind === "test" ? "test-prepare" : "suite-prepare"]);
	for (const t of task.tasks ?? []) {
		if (task !== file) t.suite = task;
		await walk(t, file, updates, events);
	}
	updates.push([task.id, task.result, task.meta ?? {}]);
	events.push([task.id, kind === "test" ? "test-finished" : "suite-finished"]);
};

const specs = new Map();
const spec = (project, file) => {
	const key = project + "\0" + file;
	return (
		specs.get(key) ??
		specs.set(key, projectOf(project).createSpecification(file)).get(key)
	);
};
// (Vitest names them in the order its search finds them, which is by name; they ran longest first)
for (const [project, file] of [...data.ran].sort((a, b) =>
	a[1] < b[1] ? -1 : 1,
))
	spec(project, file);
const run = vitest._testRun;
await vitest.report("onInit", vitest);
await run.start([...specs.values()]);
// (the reporters time the run from here: it began that long ago)
for (const r of vitest.reporters)
	if (typeof r.start === "number") r.start -= data.wall;
vitest.snapshot.clear();
const unhandled = [];
const silent = (log, task) =>
	vitest.config.silent === true ||
	(vitest.config.silent === "passed-only" && task?.result?.state !== "fail") ||
	vitest.config.onConsoleLog?.(
		log.content,
		log.type,
		task && vitest.state.getReportedEntity(task),
	) === false;
for (const kept of data.files) {
	// (a file that ran left its results beside the run; one that crashed has only its error)
	const part = kept.at
		? { ...JSON.parse(fs.readFileSync(kept.at, "utf8")), project: kept.project }
		: kept;
	for (const file of part.files) {
		const updates = [],
			events = [];
		await walk(file, file, updates, events);
		await run.collected(projectOf(part.project), [file]);
		for (const log of part.logs) {
			const task = vitest.state.idMap.get(log.taskId);
			// (the task's state is known once its results are in)
			if (
				!silent(
					log,
					updates.find(([id]) => id === log.taskId) && {
						...task,
						result: updates.find(([id]) => id === log.taskId)[1],
					},
				)
			)
				await run.log(log);
		}
		await run.updated(updates, events);
	}
	for (const snapshot of part.snapshots) vitest.snapshot.add(snapshot);
	// (the settings' own filter, which Vitest applies where it hears of the error)
	for (const e of part.unhandled) {
		await fix(e);
		if (vitest.config.onUnhandledError?.(e) !== false) unhandled.push(e);
	}
}
await run.end([...specs.values()], unhandled);
if (unhandled.length && !vitest.config.dangerouslyIgnoreUnhandledErrors)
	process.exitCode = 1;
await vitest.close();
process.exit(process.exitCode ?? 0);
