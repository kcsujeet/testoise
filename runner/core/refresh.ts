// A variable the settings read has another value (a CI run's id, its commit, CI itself): the settings are read again, and the program is kept
// when nothing it is made from has changed. Only `testEnvironmentOptions` can differ then: it is handed to the program as it starts
// (options.json). Whatever is not shown to be harmless makes the program anew.
import {
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "fs";
import { dirname } from "path";
import { keep, ran } from "./called-off";
import { follow, named } from "./stamp";

// Of testEnvironmentOptions, what the collector and the build read themselves.
const BUILD_KEYS = [
	"projectEnvironment",
	"speedEdits",
	"customExportConditions",
];
// Read by the tools under the settings, whether or not a file names them.
const ALWAYS = ["NODE_ENV", "BABEL_ENV"];

// `settingsNow`'s marks: the variables apart from the files, versions and the rest.
const apart = (mark: string) => {
	const vars = new Map<string, string>(),
		rest: string[] = [];
	for (const t of mark.split(" ")) {
		const m = t.match(/^([A-Za-z_]\w*)=(.*)$/);
		if (m) vars.set(m[1]!, (vars.get(m[1]!) ?? "") + m[2]);
		else rest.push(t);
	}
	return { vars, rest: rest.join(" ") };
};
// The names of the variables that differ; null: something else differs too.
export const changedVars = (was: string, now: string) => {
	const a = apart(was),
		b = apart(now);
	return a.rest !== b.rest
		? null
		: [...new Set([...a.vars.keys(), ...b.vars.keys()])].filter(
				(n) => a.vars.get(n) !== b.vars.get(n),
			);
};

// What translates or resolves the project's files, other than its settings: its own files with those they load, its packages, Babel's files.
const translating = (translators: string[], dirs: string[]) => {
	const files = follow(translators),
		walk = (d: string) => {
			for (const e of readdirSync(d, { withFileTypes: true }))
				if (e.isDirectory()) {
					if (e.name !== "node_modules") walk(d + "/" + e.name);
				} else if (
					/\.[cm]?js$/.test(e.name) &&
					statSync(d + "/" + e.name).size < 2e6
				)
					files.push(d + "/" + e.name);
		};
	for (const t of translators.filter((t) => t.includes("/node_modules/")))
		for (let d = dirname(t); d.includes("/node_modules/"); d = dirname(d))
			if (
				existsSync(d + "/package.json") &&
				JSON.parse(readFileSync(d + "/package.json", "utf8")).name
			) {
				walk(d);
				break;
			}
	for (const d of dirs)
		for (const f of readdirSync(d))
			if (/^(\.babelrc|babel\.config|\.swcrc)/.test(f)) files.push(d + "/" + f);
	return [...new Set(files)].filter((f) => existsSync(f));
};

export type Refresh = {
	dir: string;
	stamp: any;
	now: string;
	cwd: string;
	config: string;
	trace: string[];
	env: Record<string, string | undefined>;
};
// What the settings are now, when the program can be kept with them; undefined when it cannot, with the reason.
export const harmless = async ({
	dir,
	stamp,
	now,
	cwd,
	config,
	trace,
	env,
}: Refresh): Promise<
	| { no: string }
	| { settings: any; hooks: any; options: unknown; names: string[] }
> => {
	const names = changedVars(stamp.settings, now);
	if (!names) return { no: "files or versions" };
	const was = JSON.parse(readFileSync(dir + "/settings.json", "utf8"));
	if (!was.normal || !stamp.translated)
		return { no: "nothing to compare with" };
	const files = translating(stamp.translators, [
			...new Set([cwd, dirname(config)]),
		]),
		say = named(files);
	const read = names.find(
		(n) => ALWAYS.includes(n) || stamp.translated.includes(n) || say.has(n),
	);
	if (read) return { no: `${read}, which a translator reads` };
	const r = await ran(trace, { cwd, env, stdout: "pipe", stderr: "pipe" });
	if (r.exitCode) return { no: "the settings could not be read" };
	const { written, normal, writes, ...reads } = JSON.parse(
		r.stdout.toString().trimEnd().split("\n").at(-1)!,
	);
	if (!normal) return { no: "the settings could not be read" };
	if (!Bun.deepEquals(writes, was.writes, true))
		return { no: "variables the settings set" };
	const { testEnvironmentOptions: a = {}, ...before } = was.normal.project,
		{ testEnvironmentOptions: b = {}, ...after } = normal.project;
	const differs =
		[...new Set([...Object.keys(before), ...Object.keys(after)])].find(
			(k) => !Bun.deepEquals(before[k], after[k], true),
		) ??
		Object.keys({ ...was.normal.global, ...normal.global }).find(
			(k) => !Bun.deepEquals(was.normal.global[k], normal.global[k], true),
		) ??
		BUILD_KEYS.find((k) => !Bun.deepEquals(a[k], b[k], true));
	if (differs) return { no: differs };
	if (!Bun.deepEquals(a, b, true)) {
		// Neither may what translates the files take anything from these options, nor the project's environment say from them which of a package's files it takes.
		const own = String(stamp.environment).includes("/")
			? follow([stamp.environment])
			: [];
		if (
			files.some((f) =>
				readFileSync(f, "utf8").includes("testEnvironmentOptions"),
			) ||
			own.some((f) => /exportConditions/i.test(readFileSync(f, "utf8")))
		)
			return { no: "testEnvironmentOptions, which the build may read" };
	}
	return {
		settings: { written, reads, normal: was.normal, writes },
		hooks: b,
		options: b,
		names,
	};
};

// Keeps what `harmless` found. Without a stamp the next run builds in full: a run called off in the middle leaves nothing that is trusted.
export const adopt = (
	dir: string,
	stamp: any,
	found: { settings: any; options: unknown },
	mark: () => string,
) => {
	rmSync(dir + "/stamp.json", { force: true });
	keep(dir + "/settings.json", JSON.stringify(found.settings));
	writeFileSync(dir + "/options.json", JSON.stringify(found.options));
	if (existsSync(dir + "/hooks.json")) {
		const h = JSON.parse(readFileSync(dir + "/hooks.json", "utf8"));
		h.config.testEnvironmentOptions = found.options;
		keep(dir + "/hooks.json", JSON.stringify(h));
	}
	keep(
		dir + "/stamp.json",
		JSON.stringify({ ...stamp, settings: mark(), options: true }),
	);
};
