// --node-too: a test file that fails in the compiled program is run once more by the project's own Vitest, under Node (V8 and
// Node's own internals, as the tests were written for), and only those files. One that passes there is taken as Vitest saw it,
// and the run says so; one that fails there too keeps what was seen here. Which files passed only there is remembered
// (node.json, until the file is edited): next time they go to Node at once, beside the rest.
import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { keep } from "../core/called-off";
import { summarize } from "./results";

export type Job = { project: number; file: string };
type Project = { name: string; root: string };
export type Passed = {
	job: Job;
	part: { project: string; file: string; at: string; sum: any };
};
export const nodeToo = (out: string, projects: Project[]) => {
	const LIST = out + "/node.json",
		when = (file: string) => statSync(file).mtimeMs;
	const known: Record<string, number> = existsSync(LIST)
		? JSON.parse(readFileSync(LIST, "utf8"))
		: {};
	const key = (job: Job) => `${projects[job.project]!.name} ${job.file}`;
	const node: string =
		JSON.parse(readFileSync(out + "/mods.json", "utf8")).node ?? "node";
	let runs = 0;
	/** The jobs Vitest passes under Node, with what it saw. */
	const run = async (jobs: Job[], workers: number): Promise<Passed[]> => {
		if (!jobs.length) return [];
		const dir = `${process.env.TT_REPORT}/node${runs++}`;
		rmSync(dir, { recursive: true, force: true });
		mkdirSync(dir);
		const cwd = process.env.TT_CWD!,
			vitest = join(
				dirname(createRequire(cwd + "/x.js").resolve("vitest/package.json")),
				"vitest.mjs",
			);
		// (a project made for an environment of its own here is `name (environment …)`; Vitest knows it by the name)
		const names = [
			...new Set(
				jobs.map((j) => projects[j.project]!.name.replace(/ \(.*$/s, "")),
			),
		];
		const only = names.every(Boolean)
			? names.flatMap((name) => ["--project", name])
			: [];
		const env = {
			...((globalThis as any).__given ?? process.env),
			TT_KEEP: dir,
		};
		const child = Bun.spawn(
			[
				node,
				vitest,
				...JSON.parse(process.env.TT_AGAIN!),
				...only,
				"--maxWorkers=" + workers,
				"--reporter=" + import.meta.dir + "/keep.mjs",
				...new Set(jobs.map((j) => j.file)),
			],
			{
				cwd,
				env,
				stdout: Bun.file(dir + "/log"),
				stderr: Bun.file(dir + "/log.err"),
			},
		);
		await child.exited;
		// No index: it could not run, and nothing has passed.
		const index: {
			project: string;
			file: string;
			at: string;
			passed: boolean;
		}[] = existsSync(dir + "/index.json")
			? JSON.parse(readFileSync(dir + "/index.json", "utf8"))
			: [];
		return jobs.flatMap((job) => {
			const project = projects[job.project]!.name,
				seen = index.find(
					(s) =>
						s.file === job.file && s.project === project.replace(/ \(.*$/s, ""),
				);
			if (!seen?.passed) return [];
			const kept = JSON.parse(readFileSync(seen.at, "utf8")),
				found = { bad: false };
			const modules = kept.files.map((f: any) => summarize(f, 300, found));
			// In the JSON report every test of such a file says where it passed.
			const mark = (task: any) => {
				if (task.type === "test")
					(task.meta ??= {}).testoise = "passed under Node only (--node-too)";
				task.tasks?.forEach(mark);
			};
			kept.files.forEach(mark);
			writeFileSync(seen.at, JSON.stringify(kept));
			return [
				{
					job,
					part: {
						project,
						file: job.file,
						at: seen.at,
						sum: { bad: found.bad, logs: kept.logs.length > 0, modules },
					},
				},
			];
		});
	};
	return {
		run,
		/** Of these, the ones that passed only on Node when they were last run, and are as they were. */
		remembered: <J extends Job>(jobs: J[]) =>
			jobs.filter((j) => known[key(j)] === when(j.file)),
		remember: (passed: Job[], failed: Job[]) => {
			for (const j of passed) known[key(j)] = when(j.file);
			for (const j of failed) delete known[key(j)];
			keep(LIST, JSON.stringify(known));
		},
		note: (passed: Passed[]) =>
			passed.length
				? `testoise: ${passed.length} test file${passed.length > 1 ? "s" : ""} failed here and passed under Node with the project's own Vitest (--node-too): ${passed.map((p) => basename(p.job.file)).join(", ")}`
				: "",
	};
};
