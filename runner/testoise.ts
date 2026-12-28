#!/usr/bin/env bun
// testoise [what you would give `bun test`]: runs a project's `bun test` tests on testoise's own runner.
import { existsSync } from "node:fs";
import { rewind } from "./native";

if (process.platform === "win32") {
	console.error(
		"testoise's runner needs macOS or Linux (on Windows: WSL). Its DOM works everywhere.",
	);
	process.exit(2);
}
// A project on its way to Bun: said once a run, as settings that are not read are hard to notice.
const other = ["vitest.config", "vitest.workspace", "jest.config"]
	.flatMap((n) =>
		["ts", "mts", "cts", "js", "mjs", "cjs", "json"].map((e) => `${n}.${e}`),
	)
	.find((f) => existsSync(f));
if (other && !existsSync("bunfig.toml"))
	console.error(
		`testoise: ${other} is not read: tests run as under \`bun test\`, whose settings are in bunfig.toml.`,
	);
// (An empty TESTOISE_REWIND says there is no library; the launcher then does without.)
process.env.TESTOISE_REWIND ??= rewind((s) => process.stderr.write(s));
await import("./bun/cli.ts");
