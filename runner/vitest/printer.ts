// Vitest's default output of a run with nothing to say but which files passed, printed here: starting Node and the project's
// Vitest to say it costs more than the rest of the reporting together. Everything else (a failure, output of a test, another
// reporter, a snapshot written or left over, a setting that changes what is shown) goes to report.mjs; `plain` decides.
// Taken from the reporters of Vitest 5: with another major version everything goes to report.mjs.
import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { Module, Sum } from "./results";

/** What collect.mjs noted of the settings, for this file. */
export type Shown = {
	unshared?: boolean;
	version: string;
	root: string;
	reporters?: unknown;
	silent?: unknown;
	slow: number;
	other: string[];
	projects: { name: string; color?: string }[];
};
type Cli = {
	reporters?: string[];
	silent?: unknown;
	filtered?: {
		result: { affected: number; total: number; failed?: number };
		related: string[];
	};
	changed?: unknown;
};

const own = (dir: string, name: string) =>
	import(createRequire(dir + "/x.js").resolve(name));
const load = async (vitestDir: string) => ({
	$: (await own(vitestDir, "tinyrainbow")).default,
	agent: (await own(vitestDir, "std-env")).isAgent as boolean,
});
type Look = Awaited<ReturnType<typeof load>>;

export const looks = (root: string) =>
	load(dirname(createRequire(root + "/x.js").resolve("vitest/package.json")));

/** Which of the two quiet reporters shows this run, or nothing: then Vitest has to. */
export const reporter = (cli: Cli, shown: Shown | undefined, look: Look) => {
	if (!shown || !shown.version.startsWith("5.") || shown.other.length) return;
	// (the settings' own, or what Vitest has filled in for none: `['default', {}]` says no more than `'default'`)
	const named =
		cli.reporters ??
		([shown.reporters ?? []].flat() as unknown[]).map((r) =>
			Array.isArray(r) && !Object.keys(r[1] ?? {}).length ? r[0] : r,
		);
	if (!named.length)
		return process.env.GITHUB_ACTIONS === "true"
			? undefined
			: look.agent
				? "minimal"
				: "default";
	if (named.length !== 1) return;
	return named[0] === "default"
		? "default"
		: named[0] === "minimal" || named[0] === "agent"
			? "minimal"
			: undefined;
};

/** Whether what these files kept is nothing that needs more than the lines of a run that passed. */
export const plain = (
	parts: { sum?: Sum }[],
	silent: boolean,
	kind: "default" | "minimal",
) =>
	parts.every(
		(p) => p.sum && !p.sum.bad && (silent || kind === "minimal" || !p.sum.logs),
	);

export const print = ({
	cli,
	shown,
	look: { $ },
	kind,
	parts,
	began,
	wall,
}: {
	cli: Cli;
	shown: Shown;
	look: Look;
	kind: "default" | "minimal";
	parts: { project: string; sum?: Sum }[];
	began: number;
	wall: number;
}) => {
	const lines: string[] = [],
		log = (line = "") => lines.push(line);
	const colors = [$.bgYellow, $.bgCyan, $.bgGreen, $.bgMagenta];
	const label = (name: string) => {
		if (!name) return "";
		if (!$.isColorSupported) return ` |${name}|`;
		const color = shown.projects.find((p) => p.name === name)?.color;
		const background =
			(color && $[`bg${color[0]!.toUpperCase()}${color.slice(1)}`]) ||
			colors[
				[...name].reduce((n, c, i) => n + c.charCodeAt(0) + i, 0) %
					colors.length
			];
		return ` ${$.black(background(` ${name} `))}`;
	};
	const symbol = (state: string) =>
		state === "todo"
			? $.dim($.gray("□"))
			: state === "skip"
				? $.dim($.gray("↓"))
				: state === "pending"
					? $.gray("·")
					: state === "pass"
						? $.green("✓")
						: " ";
	const took = (duration: number | undefined) => {
		const ms = duration && Math.round(duration);
		return ms == null
			? ""
			: (ms > shown.slow ? $.yellow : $.green)(` ${ms}${$.dim("ms")}`);
	};
	// The line of a file, and under it its slow tests, each under the suites it is in.
	const line = (file: Module, project: string) => {
		let counts = $.dim(`${file.tests} test${file.tests > 1 ? "s" : ""}`);
		if (file.skipped)
			counts += $.dim(" | ") + $.yellow(`${file.skipped} skipped`);
		if (file.todo) counts += $.dim(" | ") + $.gray(`${file.todo} todo`);
		log(
			` ${symbol(file.symbol)}${label(project)} ${file.name} ${$.dim("(")}${counts}${$.dim(")")}${took(file.ms)}`,
		);
		const said = new Set<string>();
		for (const t of file.slow) {
			t.under.forEach((s, i) => {
				if (!said.has(s.id)) {
					said.add(s.id);
					log(
						` ${"  ".repeat(i + 1)}${symbol(s.symbol)} ${s.name} ${$.dim(`(${s.tests})`)}`,
					);
				}
			});
			const retried = t.retried ? $.yellow(` (retry x${t.retried})`) : "",
				repeated = t.repeated ? $.yellow(` (repeat x${t.repeated})`) : "";
			log(
				` ${"  ".repeat(t.under.length + 1)}${$.yellow($.dim("✓"))} ${t.name}${took(t.ms)}${retried}${repeated}`,
			);
		}
	};
	type Counts = {
		passed: number;
		expected: number;
		skipped: number;
		todo: number;
		total: number;
	};
	const count = (all: Counts[]) => {
		const sum = (key: keyof Counts) => all.reduce((n, c) => n + c[key], 0);
		const [passed, expected, skipped, todo, total] = [
			sum("passed"),
			sum("expected"),
			sum("skipped"),
			sum("todo"),
			sum("total"),
		];
		if (!total) return $.dim("no tests");
		return (
			[
				passed && $.bold($.green(`${passed} passed`)),
				expected && $.cyan(`${expected} expected fail`),
				skipped && $.yellow(`${skipped} skipped`),
				todo && $.gray(`${todo} todo`),
			]
				.filter(Boolean)
				.join($.dim(" | ")) + $.gray(` (${total})`)
		);
	};
	const title = (name: string) => $.dim(`${name.padStart(11)} `);

	log();
	log(
		`${$.bold($.black($.bgCyan(" RUN ")))} ${$.cyan(`v${shown.version} `)}${$.gray(shown.root)}`,
	);
	log();
	if (kind === "default")
		for (const p of parts)
			for (const file of p.sum!.modules)
				line(file, p.project.replace(/ \(.*$/s, ""));
	const files: Module[] = parts.flatMap((p) => p.sum!.modules);
	const ofFiles = files.map((f) => ({
		passed: +(f.sum.state === "pass"),
		expected: 0,
		skipped: +(f.sum.mode === "skip"),
		todo: +(f.sum.mode === "todo"),
		total: 1,
	}));
	log();
	log(`${title("Test Files")} ${count(ofFiles)}`);
	if (cli.filtered) {
		const { result, related } = cli.filtered,
			changed = cli.changed !== undefined;
		const sources =
			related.length === 1 && !changed
				? related[0]!.replace(shown.root + "/", "")
				: `${related.length} ${changed ? "changed " : ""}file${related.length === 1 ? "" : "s"}`;
		log(
			`${title("Affected")} ${result.affected} of ${result.total} test files ${$.dim(`(related to ${sources}${result.failed ? `, ${result.failed} previously failed` : ""})`)}`,
		);
	}
	log(`${title("Tests")} ${count(files.map((f) => f.sum))}`);
	log(`${title("Start at")} ${new Date(began).toTimeString().split(" ")[0]}`);
	log(
		`${title("Duration")} ${wall > 1000 ? `${(wall / 1000).toFixed(2)}s` : `${Math.round(wall)}ms`}`,
	);
	log();
	process.stdout.write(lines.join("\n") + "\n");
};
