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
const dom = args.indexOf("--dom");
if (dom >= 0) args[dom] = "--page";
// (The Jest launcher takes the Node.js to use with the flag; here the flag alone means the one on PATH.)
const node = args.indexOf("--node-too");
if (kind === "jest" && node >= 0 && !args[node + 1]?.startsWith("/"))
	args.splice(node + 1, 0, Bun.which("node") ?? "node");
if (process.platform === "win32") {
	console.error(
		"testoise's runner needs macOS or Linux (on Windows: WSL). Its DOM works everywhere.",
	);
	process.exit(2);
}
// (Each launcher finds the library itself; an empty TESTOISE_REWIND says there is none.)
if (
	process.env.TESTOISE_REWIND === undefined &&
	!rewind((s) => process.stderr.write(s))
)
	process.env.TESTOISE_REWIND = "";
// (`testoise vitest run …` as in `vitest run …`)
process.argv.splice(2, Infinity, ...args);
await import(LAUNCHERS[kind]);
