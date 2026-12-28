// Who says what a run has to show. Passing files and their console output: print.ts, here. Anything more (failures, snapshots to show, a
// reporter or processor of the project's own, --json, --verbose): report.cjs on Node with the project's Jest packages, which is given each
// file's result as it comes; it is started at once where that is known from the start, else at the first result that needs it.
import { rmSync, writeFileSync, writeSync } from "fs";
import { printer, type Said } from "./print";

export type Told = {
	core: string;
	dir: string;
	cwd: string;
	env: Record<string, string | undefined>;
	head: {
		config: string;
		argv: object;
		dirs: { base: string; node: string }[];
		total: number;
		start: number;
	};
	said: Omit<Said, "map">;
	ran: Parameters<ReturnType<typeof printer>["summary"]>[3];
	jest: boolean;
	keep: boolean;
	live: boolean;
	quiet: boolean;
	mute: boolean; // needed whatever comes; a reporter wants all of every result; a terminal; only the summary; nothing
	silent?: boolean;
	late: boolean; // the files' lines are ours to print, and what needs Jest can wait: it starts when the run is over, when nothing else is in memory
};
const needsJest = (r: any) =>
	r.error ||
	r.formatted ||
	r.unhandled ||
	r.inline ||
	!r.tests.length ||
	r.tests.some((t: any) => t.status === "failed") ||
	(r.snap &&
		(r.snap.added ||
			r.snap.updated ||
			r.snap.unmatched ||
			r.snap.unchecked ||
			r.snap.deleted));
export const teller = (o: Told) => {
	const told = new Set<string>(),
		held: any[] = [];
	let child: ReturnType<typeof Bun.spawn> | undefined, map: any;
	const out = printer({
		...o.said,
		map: () =>
			(map ??= require(o.core + "/frames.cjs")(o.head.config, o.head.dirs[0])),
	});
	const say = (s: string) => {
		if (s && !o.quiet) writeSync(2, s);
	};
	const send = (m: object) => {
		const w = child!.stdin as import("bun").FileSink;
		w.write(JSON.stringify(m) + "\n");
		w.flush();
	};
	// With --verbose what a file printed is not part of its report, and no reporter's choice hides it.
	const file = (r: any) => {
		if (o.said.verbose && r.console) {
			if (!o.silent) writeSync(1, out.printed(r));
			r.console = undefined;
		}
		say(out.file(r));
	};
	const give = (r: any, shown = false) => {
		send(shown ? { ...r, console: undefined, shown } : r);
		r.console = undefined;
	};
	const to = `${o.dir}/report-${process.pid}.json`;
	const start = () => {
		writeFileSync(to, JSON.stringify({ ...o.head, keep: o.keep }));
		// (A small young generation: a third of the memory, no slower.)
		child = Bun.spawn(
			[
				Bun.which("node")!,
				"--max-semi-space-size=4",
				o.core + "/report.cjs",
				to,
			],
			{
				cwd: o.cwd,
				env: o.env,
				stdin: "pipe",
				stdout: "inherit",
				stderr: "inherit",
			},
		);
		for (const [r, shown] of held.splice(0)) give(r, shown);
	};
	const add = (r: any) => {
		if (told.has(r.name + (r.project ?? ""))) return;
		told.add(r.name + (r.project ?? ""));
		if (!child && needsJest(r)) start();
		if (child) return give(r);
		// (In a terminal a file is reported as it ends; in a CI log all of them at the end, when nothing else is running. What a file printed
		// is shown at the end in either: finding its places in the sources takes a parser and source maps, which stay in memory.)
		const now = (o.live || o.late) && !r.console;
		if (now) file(r);
		held.push([r, now]);
	};
	return {
		add,
		// The program is up to date and the run goes ahead: what is needed from the start is started.
		ready() {
			if (o.jest && !o.late && !child) start();
		},
		async end(results: any[], obsolete: string[]): Promise<number> {
			for (const r of results) add(r);
			if (!child && o.jest) start();
			if (!child && obsolete.length) start();
			if (!child) {
				for (const [r, shown] of held) if (!shown) file(r);
				if (!o.mute)
					writeSync(2, out.summary(results, o.head.total, o.head.start, o.ran));
				map?.save();
				// (whatever fails is shown by report.cjs; should one ever get past that, the run still fails)
				return results.some(needsJest) ? 1 : 0;
			}
			send({ end: { obsolete } });
			(child.stdin as import("bun").FileSink).end();
			await child.exited;
			if (!o.env.TESTOISE_KEEP_REPORT) rmSync(to, { force: true });
			return child.exitCode ?? 1;
		},
	};
};
