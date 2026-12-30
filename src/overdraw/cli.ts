#!/usr/bin/env node
import { spawn } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { constants, tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { locate } from "./locate.js";
import type { Entry } from "./record.js";
import {
	filesOf,
	type Limits,
	limitsOf,
	overLimit,
	reportOf,
	type Sources,
	splitBlind,
} from "./report.js";

const HELP = `Usage: overdraw [options] <your test command>

Runs your tests and reports what they draw but never look at.

  overdraw npm test
  overdraw npx vitest run src/forms

Options:
  --all     list every file and every test, not only the first ten
  --save    write overdraw.json, with a limit for each file that has too much overdraw today
  --help    show this

When overdraw.json is there, a test file with more overdraw than its limit makes the command fail.`;

const LIMITS = "overdraw.json";

const run = (command: string[], to: string) =>
	new Promise<number>((resolve) => {
		const [name = "", ...args] = command;
		const child = spawn(name, args, {
			stdio: "inherit",
			env: {
				...process.env,
				OVERDRAW: to,
				// Bun (JavaScriptCore) drops the caller from the stack when a tag is the last thing it does, so React would not
				// note who wrote it. Other runtimes pass this by.
				BUN_JSC_useTailCalls: "0",
			},
			shell: process.platform === "win32",
		});
		// (Ctrl+C reaches the tests by itself. This waits for them, to clean up after.)
		const wait = () => {};
		process.on("SIGINT", wait);
		const pass = () => child.kill("SIGTERM");
		process.on("SIGTERM", pass);
		child.on("error", (error) => {
			console.error(`overdraw: could not start ${name}: ${error.message}`);
			resolve(127);
		});
		child.on("exit", (code, signal) =>
			resolve(code ?? 128 + (signal ? constants.signals[signal] : 0)),
		);
	});

const read = (folder: string): Entry[] =>
	readdirSync(folder)
		.sort()
		.flatMap((file) =>
			readFileSync(join(folder, file), "utf8")
				.split("\n")
				.filter(Boolean)
				.map((line) => JSON.parse(line) as Entry),
		);

const sources = (): Sources => {
	const known = new Map<string, ReturnType<typeof locate>>();
	return {
		short: (file) => relative(process.cwd(), file).split(sep).join("/"),
		place(file, test) {
			let find = known.get(file);
			if (!find) {
				find = locate(existsSync(file) ? readFileSync(file, "utf8") : "");
				known.set(file, find);
			}
			return find(test);
		},
	};
};

const main = async (args: string[]): Promise<number> => {
	const options = new Set<string>();
	while (args[0]?.startsWith("--")) {
		const option = args.shift() as string;
		if (option === "--") break;
		options.add(option);
	}
	const unknown = [...options].find(
		(option) => !["--all", "--save", "--help"].includes(option),
	);
	if (unknown) console.error(`overdraw: unknown option ${unknown}\n`);
	if (unknown || options.has("--help") || !args.length) {
		console.log(HELP);
		return options.has("--help") && !unknown ? 0 : 2;
	}

	const folder = mkdtempSync(join(tmpdir(), "overdraw-"));
	try {
		const code = await run(args, folder);
		const entries = read(folder);
		if (!entries.length) {
			console.error(
				`\noverdraw: no test drew anything that overdraw could see. Check that "@ilamy/testoise/overdraw" is the first setup file, and that the tests really ran (a cached run does not count).`,
			);
			return code || 1;
		}
		const from = sources();
		const { seen, warning } = splitBlind(entries, from);
		const files = filesOf(seen, from);
		if (seen.length) console.log(`\n${reportOf(files, options.has("--all"))}`);
		if (warning) console.error(`\n${warning}`);
		// Tests that failed stopped early, so their numbers say nothing.
		if (code) return code;
		// A report that leaves tests out neither passes nor sets the limits.
		if (warning) return 1;

		const limits: Limits | undefined = existsSync(LIMITS)
			? JSON.parse(readFileSync(LIMITS, "utf8"))
			: undefined;
		if (options.has("--save")) {
			const next = limitsOf(files, limits, existsSync);
			writeFileSync(LIMITS, `${JSON.stringify(next, null, "\t")}\n`);
			console.log(
				`\nSaved ${LIMITS}: ${next.limit} elements for each file, and more for ${Object.keys(next.files).length}.`,
			);
			return 0;
		}
		const over = limits ? overLimit(files, limits) : [];
		if (!over.length) return 0;
		console.error(
			`\nToo much overdraw:\n${over.map((line) => `  ${line}`).join("\n")}\nMake the new tests render less, or accept it with: overdraw --save <your test command>`,
		);
		return 1;
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
};

process.exitCode = await main(process.argv.slice(2));
