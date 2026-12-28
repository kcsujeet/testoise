// The end of a run started by cli.ts: what the copies kept goes to report.mjs, which has the project's Vitest print it.
import { existsSync, readFileSync, watch, writeFileSync } from "node:fs";
import { looks, plain, print, reporter, type Shown } from "./printer";

// report.mjs, which waits for the name of the file with the run's results: started beside the run when it is known that
// Vitest itself will have to speak (another reporter; a copy has said so), so that nobody waits for it to load.
const start = (out: string, node?: string) =>
	Bun.spawn(
		[
			node ??
				JSON.parse(readFileSync(out + "/mods.json", "utf8")).node ??
				"node",
			import.meta.dir + "/report.mjs",
			out,
			process.env.TT_CLI!,
		],
		{
			cwd: process.cwd(),
			env: process.env,
			stdin: "pipe",
			stdout: "inherit",
			stderr: "inherit",
		},
	);
let early: ReturnType<typeof start> | undefined;
export const beside = async (out: string) => {
	const cli = JSON.parse(process.env.TT_CLI!),
		made = JSON.parse(readFileSync(out + "/mods.json", "utf8")) as {
			node?: string;
			shown?: Shown;
		};
	if (cli.unshared || made.shown?.unshared)
		console.error(
			"testoise: isolate: false: every test file gets a fresh state here (stricter than asked)",
		);
	const look = made.shown && (await looks(made.shown.root));
	const now = () => {
		early ??= start(out, made.node);
	};
	if (!look || !reporter(cli, made.shown, look)) return now();
	const dir = process.env.TT_REPORT!,
		said = () => {
			if (existsSync(dir + "/need")) {
				now();
				watcher.close();
			}
		};
	const watcher = watch(dir, said);
	watcher.unref();
	said(); // (the run is already on: a copy may have asked before anyone watched)
};

export const finish = async ({
	out,
	rows,
	seen,
	ran,
	projects,
	wall,
	note,
}: {
	note?: string;
	out: string;
	rows: any[];
	errors: any[];
	results: string;
	seen: any[];
	ran: { project: number; file: string }[];
	projects: any[];
	wall: number;
}) => {
	const cli = JSON.parse(process.env.TT_CLI!),
		data = process.env.TT_REPORT + "/report.json";
	// In the order the files were started, as far as that is the order Vitest would have said them in.
	const place = new Map(
		ran.map((j, i) => [projects[j.project].name + j.file, i]),
	);
	const files = [...seen].sort(
		(a, b) => place.get(a.project + a.file)! - place.get(b.project + b.file)!,
	);
	// A file whose copy ended before it was done has no tasks of its own: a file that failed to load, as Vitest would say it.
	for (const r of rows.filter((r) => r.fullName === "the whole file")) {
		const project = projects[ran.find((j) => j.file === r.file)!.project].name,
			name = r.file.slice(
				projects.find((p) => p.name === project)!.root.length + 1,
			);
		files.push({
			project,
			file: r.file,
			logs: [],
			snapshots: [],
			unhandled: [
				{ message: `${name}: ${r.message}`, type: "Unhandled Error" },
			],
			files: [],
		});
	}
	const made = JSON.parse(readFileSync(out + "/mods.json", "utf8")) as {
		node?: string;
		shown?: Shown;
	};
	const look = made.shown && (await looks(made.shown.root)),
		kind = look && reporter(cli, made.shown, look);
	// (in a terminal Vitest shows the tests of a run of one file too)
	if (
		kind &&
		files.length &&
		!(process.stdout.isTTY && files.length < 2) &&
		plain(files, (cli.silent ?? made.shown!.silent) === true, kind)
	) {
		early?.kill();
		print({
			cli,
			shown: made.shown!,
			look: look!,
			kind,
			parts: files,
			began: Date.now() - wall,
			wall,
		});
		if (note) console.log(note);
		return 0;
	}
	writeFileSync(
		data,
		JSON.stringify({
			cli,
			out,
			wall,
			ran: ran.map((j) => [projects[j.project].name, j.file]),
			files,
		}),
	);
	const child = early ?? start(out, made.node);
	child.stdin.write(data + "\n");
	child.stdin.end();
	const code = await child.exited;
	// (on stderr where stdout may be a report a program reads)
	if (note) (cli.reporters?.length ? console.error : console.log)(note);
	return code;
};
