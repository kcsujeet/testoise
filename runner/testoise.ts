#!/usr/bin/env bun
// testoise [jest|vitest|bun] [what you would give that runner]: runs a project's tests on testoise's own runner.
// Without a name, the project's settings say which: a Vitest config, a Jest config, or else `bun test`.
import { existsSync, readFileSync } from "node:fs";
import { rewind } from "./native";

const LAUNCHERS = {
	jest: "./core/cli.ts",
	vitest: "./vitest/cli.ts",
	bun: "./bun/cli.ts",
};
type Kind = keyof typeof LAUNCHERS;

const EXTENSIONS = ["ts", "mts", "cts", "js", "mjs", "cjs", "json"];
const has = (name: string) =>
	EXTENSIONS.some((e) => existsSync(`${name}.${e}`));
const kindOf = (): Kind => {
	if (has("vitest.config") || has("vitest.workspace")) return "vitest";
	const pkg = existsSync("package.json")
		? JSON.parse(readFileSync("package.json", "utf8"))
		: {};
	if (has("jest.config") || pkg.jest) return "jest";
	const used = { ...pkg.dependencies, ...pkg.devDependencies };
	return used.vitest ? "vitest" : used.jest ? "jest" : "bun";
};

const [first, ...rest] = process.argv.slice(2);
const named = first !== undefined && first in LAUNCHERS;
const kind = named ? (first as Kind) : kindOf();
const args = named ? rest : process.argv.slice(2);
// (--dom jsdom or happy-dom: the project's own instead of testoise's. The launcher calls it --page.)
const dom = args.findIndex((a) => a === "--dom" || a.startsWith("--dom="));
if (dom >= 0) {
	if (kind === "bun") {
		console.error(
			"testoise: --dom is not for a Bun project: set the DOM in bunfig.toml (test.preload), as for `bun test`.",
		);
		process.exit(2);
	}
	const name = args[dom]!.split("=")[1];
	args.splice(dom, 1, "--page", ...(name === undefined ? [] : [name]));
}
if (process.platform === "win32") {
	console.error(
		"testoise's runner needs macOS or Linux (on Windows: WSL). Its DOM works everywhere.",
	);
	process.exit(2);
}
// (An empty TESTOISE_REWIND says there is no library; the launchers then do without.)
process.env.TESTOISE_REWIND ??= rewind((s) => process.stderr.write(s));
// (`testoise vitest run …` as in `vitest run …`)
process.argv.splice(2, Infinity, ...args);
await import(LAUNCHERS[kind]);
