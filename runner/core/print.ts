// The everyday report (passing files, what tests print to the console, the summary) without Jest's packages: the text of its default
// reporter. Everything else there is to show is Jest's own reporters' work (tell.ts).
import { readFileSync } from "fs";
import { createRequire } from "module";
import { basename, dirname, isAbsolute, relative, sep } from "path";

export type Said = {
	cwd: string;
	rootDir: string;
	config: string;
	color: boolean;
	slow: number;
	name?: any;
	noStackTrace?: boolean;
	verbose?: boolean;
	expand?: boolean;
	map: () => { stack: (s: string, engine?: string) => string };
};
// As chalk writes it: a style that ends inside is taken up again, and each line has its own.
const paint =
	(on: boolean, ...codes: [number, number][]) =>
	(s: string) => {
		if (!on || !s) return s;
		const open = codes.map(([a]) => `\x1b[${a}m`),
			close = codes.map(([, b]) => `\x1b[${b}m`);
		for (let i = codes.length; i--; )
			s = s.replaceAll(close[i]!, close[i]! + open[i]!);
		const before = open.join(""),
			after = close.reverse().join("");
		return before + s.replace(/\r?\n/g, (nl) => after + nl + before) + after;
	};
export const printer = (o: Said) => {
	const c = o.color,
		bold = paint(c, [1, 22]),
		dim = paint(c, [2, 22]),
		yellow = paint(c, [33, 39]),
		red = paint(c, [31, 39]);
	// chalk's colour of a name given in `displayName`
	const badge = () => {
		const n = typeof o.name === "string" ? o.name : o.name?.name;
		if (!n) return "";
		const at = [
			"black",
			"red",
			"green",
			"yellow",
			"blue",
			"magenta",
			"cyan",
			"white",
		].indexOf(o.name?.color ?? "white");
		return (
			(c
				? paint(true, [0, 0], [7, 27], [at < 0 ? 37 : 30 + at, 39])(` ${n} `)
				: n) + " "
		);
	};
	const frameOf = (from: string, frames: string[]) => {
		for (const l of frames) {
			if (l.includes(`${sep}node_modules${sep}`)) continue;
			const m = /at (?:.*?\()?([^()]+):(\d+):(\d+)\)?$/.exec(l);
			if (!m) continue;
			if (!isAbsolute(m[1]!)) return "";
			try {
				const text = readFileSync(m[1]!, "utf8");
				const q = createRequire(
					createRequire(
						createRequire(
							createRequire(createRequire(o.config).resolve(from)).resolve(
								"jest-cli",
							),
						).resolve("@jest/core"),
					).resolve("jest-message-util"),
				);
				const shown: string = q("@babel/code-frame").codeFrameColumns(
					text,
					{ start: { line: +m[2]!, column: +m[3]! } },
					{ highlightCode: c },
				);
				return `\n${shown.replace(/^/gm, "    ")}\n`;
			} catch {
				return "";
			}
		}
		return "";
	};
	// As jest-message-util's formatStackTrace.
	const trace = (stack: string, loud: boolean) => {
		let n = 0;
		const lines = stack.split("\n").filter((l) => {
			if (
				!l ||
				/^\s+at <anonymous>|^\s+at (?:new )?Promise \(<anonymous>\)|^\s+at Generator\.next \(<anonymous>\)|^\s+at next \(native\)/.test(
					l,
				)
			)
				return false;
			if (!/\s*at.*\(?(:\d*:\d*|native)\)?/.test(l)) return true;
			return (
				++n === 1 ||
				(loud &&
					!/^\s+at.*?jest(-.*?)?(\/|\\)(build|node_modules|packages)(\/|\\)/.test(
						l,
					))
			);
		});
		const code = loud ? frameOf("jest", lines) : "";
		return (
			code +
			(lines.length
				? "\n" +
					lines
						.map((l) => {
							const t = l.trim(),
								m = /(^\s*at .*?\(?)([^()]+)(:\d+:\d+\)?.*$)/.exec(t);
							if (!m) return "      " + t;
							let file = relative(o.rootDir, m[2]!);
							if (/(\.|\/)(spec|test)\.[cm]?[jt]sx?$|__tests__\//.test(file))
								file = paint(c, [0, 0], [36, 39])(file);
							return "      " + dim(m[1]!) + file + dim(m[3]!);
						})
						.join("\n")
				: "")
		);
	};
	// `indent` is that of the heading; with --verbose Jest writes each message as it comes, two columns further left.
	const said = (list: any[], engine?: string, indent = "    ") =>
		list
			.map((e) => {
				const map = o.map(),
					loud = (e.type === "warn" || e.type === "error") && !o.noStackTrace,
					tint =
						e.type === "warn"
							? yellow
							: e.type === "error"
								? red
								: (s: string) => s;
				const message = tint(
					map
						.stack(e.message, engine)
						.split("\n")
						.map((l) => indent + "  " + l)
						.join("\n"),
				);
				const origin = map
					.stack(e.stack ?? "", engine)
					.split("\n")
					.filter((l) => /^\s+at /.test(l))
					.join("\n");
				return `${indent}${dim(tint("console." + e.type))}\n${message.trimEnd()}\n${dim(trace(origin, loud).trimEnd())}\n\n`;
			})
			.join("");
	// As Jest's VerboseReporter: each file's tests under their `describe` titles, with skipped and todo ones last.
	const icon =
		process.platform === "win32"
			? { passed: "\u221a", pending: "\u25cb", todo: "\u270e" }
			: { passed: "\u2713", pending: "\u25cb", todo: "\u270e" };
	const green = paint(c, [32, 39]),
		magenta = paint(c, [35, 39]);
	const titles = (tests: any[]) => {
		const root = { title: "", suites: [] as any[], tests: [] as any[] };
		for (const t of tests) {
			const path: string[] = t.titles ?? [t.name];
			let at = root;
			for (const title of path.slice(0, -1)) {
				let next = at.suites.find((s) => s.title === title);
				if (!next) at.suites.push((next = { title, suites: [], tests: [] }));
				at = next;
			}
			at.tests.push({ ...t, title: path.at(-1) });
		}
		let out = "";
		const line = (s: string, level: number) => {
			out += "  ".repeat(level) + s + "\n";
		};
		const suite = (s: typeof root, level: number) => {
			if (s.title) line(s.title, level);
			const rest: any[] = [],
				todo: any[] = [];
			for (const t of s.tests) {
				if (!o.expand && t.status === "pending") rest.push(t);
				else if (!o.expand && t.status === "todo") todo.push(t);
				else
					line(
						`${t.status === "pending" ? yellow(icon.pending) : t.status === "todo" ? magenta(icon.todo) : green(icon.passed)} ${dim(t.title + (t.ms ? ` (${Math.round(t.ms)} ms)` : ""))}`,
						level + 1,
					);
			}
			for (const t of [...rest, ...todo])
				line(
					`${t.status === "todo" ? magenta(icon.todo) : yellow(icon.pending)} ${dim(`${t.status === "pending" ? "skipped" : t.status} ${t.title}`)}`,
					level + 1,
				);
			for (const inner of s.suites) suite(inner, level + 1);
		};
		suite(root, 0);
		return out + "\n";
	};
	return {
		// What Jest says when a file that passed is done.
		// What a file printed, where Jest writes it as the tests run (--verbose): to stdout, ahead of the file's report.
		printed: (r: any) =>
			(r.console as any[])
				.map((e) => said([e], r.engine, "  ").trimEnd() + "\n\n")
				.join(""),
		file(r: any) {
			if (
				r.tests.every((t: any) => t.status === "pending" || t.status === "todo")
			)
				return "";
			const at = relative(o.cwd, r.name),
				took = Math.round(r.all ?? 0) / 1000;
			const head = `${c ? paint(true, [0, 0], [7, 27], [1, 22], [32, 39])(" PASS ") : "PASS"} ${badge()}${dim(dirname(at) + sep)}${bold(basename(at))}${took > o.slow ? ` (${paint(c, [0, 0], [1, 22], [41, 49])(`${took} s`)})` : ""}`;
			return `${head}\n${r.console?.length ? `  ${bold("● ")}Console\n\n${said(r.console, r.engine)}\n` : ""}${o.verbose ? titles(r.tests) : ""}`;
		},
		summary(
			results: any[],
			total: number,
			started: number,
			ran: {
				silent?: boolean;
				patterns: string[];
				byPath?: boolean;
				changed?: boolean;
				related?: boolean;
				names?: string;
			},
		) {
			const count = (s: string) =>
				results.reduce(
					(a, f) => a + f.tests.filter((t: any) => t.status === s).length,
					0,
				);
			const skipped = results.filter((f) =>
					f.tests.every(
						(t: any) => t.status === "pending" || t.status === "todo",
					),
				).length,
				passed = results.length - skipped;
			const tests = {
					skipped: count("pending"),
					todo: count("todo"),
					passed: count("passed"),
				},
				matched = results.reduce((n, f) => n + (f.snap?.matched ?? 0), 0);
			const part = (n: number, word: string, color: number) =>
				n ? `${paint(c, [1, 22], [color, 39])(`${n} ${word}`)}, ` : "";
			const which = ran.byPath
				? dim(" within paths")
				: ran.changed
					? dim(" related to changed files")
					: ran.patterns.length
						? dim(ran.related ? " related to files matching " : " matching ") +
							ran.patterns.join("|")
						: "";
			const names = ran.byPath
				? " " + ran.patterns.map((p) => `"${p}"`).join(", ")
				: ran.names
					? `${dim(" with tests matching ")}"${ran.names}"`
					: "";
			return `${o.verbose ? "" : "\n"}${bold("Test Suites: ")}${part(skipped, "skipped", 33)}${part(passed, "passed", 32)}${passed === total ? total : `${passed} of ${total}`} total\n${bold("Tests:       ")}${part(tests.skipped, "skipped", 33)}${part(tests.todo, "todo", 35)}${part(tests.passed, "passed", 32)}${tests.skipped + tests.todo + tests.passed} total\n${bold("Snapshots:   ")}${part(matched, "passed", 32)}${matched} total\n${bold("Time:")}        ${(Date.now() - started) / 1000} s\n${ran.silent ? "" : `${dim("Ran all test suites")}${which}${names}${dim(".")}\n`}`;
		},
	};
};
