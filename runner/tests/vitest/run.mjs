// run.mjs [case name pattern]: every case is run by the project's own Vitest and by our runner on a fresh copy of the same
// project, in the same place; what they print (times and addresses of the run taken out), their exit codes and the files
// they leave must be the same. Logs of both are in work/<case>/.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { cases } from "./cases.mjs";

const here = import.meta.dirname,
	work = path.join(here, "work"),
	runner = path.resolve(here, "../../vitest/cli.ts");
const vitest = path.join(here, "node_modules/vitest/vitest.mjs"),
	only = new RegExp(process.argv[2] ?? "");

const clean = (text, at, colors) =>
	text
		.replaceAll(fs.realpathSync(at), "<project>")
		.replaceAll(at, "<project>")
		.replace(/\x1b\[[\d;]*m/g, (code) => (colors ? code : ""))
		.replace(/ \d+(\x1b\[2m)?ms/g, " $1ms")
		// (Frames of packages in a stack written into a report: this runner has no map for most of them, and leaves them out.)
		.replace(/\\n\s+at new Promise \(<anonymous>\)/g, "")
		.replace(
			/\\n\s+at (?:[^"\\]*?\()?(?:file:)?[^"\\]*node_modules[^"\\]*/g,
			"",
		)
		.split("\n")
		// What differs between any two runs, and our own lines.
		.filter(
			(l) =>
				!/^\s*(Start at|Duration)\s|^\s*Isolate\s{2}|^\s*at least ~|^testoise: |^NOTE |^collected in|imports only a running test/.test(
					l.replace(/\x1b\[[\d;]*m/g, ""),
				),
		)
		.map((l) =>
			l
				.replace(/ \d+(\.\d+)?\s?m?s\b/g, "")
				.replace(
					/\b(time|timestamp|duration|startTime|endTime)(="|":\s?)[^",}]*/g,
					"$1$2-",
				)
				.replace(/(hostname=")[^"]*/, "$1-"),
		)
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();

const written = (dir, under = "") =>
	fs
		.readdirSync(path.join(dir, under), { withFileTypes: true })
		.flatMap((e) => {
			const name = path.join(under, e.name);
			if (e.name === "node_modules" || e.name === ".git") return [];
			return e.isDirectory()
				? written(dir, name)
				: [[name, fs.readFileSync(path.join(dir, name), "utf8")]];
		});

const one = (c, name, ours, step) => {
	const at = path.join(work, name, "project");
	const env = {
		...process.env,
		NO_COLOR: "1",
		CI: "",
		GITHUB_ACTIONS: "",
		...c.env,
		...step.env,
	};
	delete env.FORCE_COLOR;
	if (c.colors) {
		delete env.NO_COLOR;
		env.FORCE_COLOR = "1";
	}
	// (Vitest picks a shorter reporter under an AI agent)
	for (const k of Object.keys(env))
		if (/^(CLAUDE|AI_AGENT$)/.test(k)) delete env[k];
	Object.assign(env, c.after);
	if (ours) env.TT_CACHE = path.join(work, name, "cache");
	// `bin`: programs of those names, stand-ins written for this step, that our runner finds first on PATH.
	const bin = step.bin ?? c.bin;
	if (ours && bin) {
		const dir = path.join(work, name, "bin");
		fs.mkdirSync(dir, { recursive: true });
		for (const [program, script] of Object.entries(bin))
			fs.writeFileSync(
				path.join(dir, program),
				`#!/bin/sh\n${script(spawnSync("which", [program], { encoding: "utf8" }).stdout.trim())}\n`,
				{ mode: 0o755 },
			);
		env.PATH = `${dir}:${env.PATH}`;
	}
	const where = c.outside ? path.dirname(at) : at;
	const argv = [
		ours ? "bun" : "node",
		ours ? runner : vitest,
		c.command ?? "run",
		"--maxWorkers=1",
		...(step.args ?? []),
		...(ours ? (c.ours ?? []) : []),
		...(c.command === "related" ? ["--run"] : []),
	];
	// (`kill`: called off from outside once `when` is there, called-off.mjs. `oursOnly`: a step only our runner takes.)
	if (step.kill)
		argv.splice(
			0,
			0,
			"node",
			path.join(here, "called-off.mjs"),
			at,
			path.join(work, name, "cache"),
			step.kill,
			step.when ?? "started",
			ours ? "1" : "0",
		);
	const r =
		step.oursOnly && !ours
			? {
					status: { SIGTERM: 143, SIGKILL: 137 }[step.kill],
					stdout: "",
					stderr: "",
				}
			: spawnSync(argv[0], argv.slice(1), {
					cwd: where,
					env,
					encoding: "utf8",
					maxBuffer: 1 << 28,
					timeout: c.seconds ? c.seconds * 1000 : 180_000,
					killSignal: "SIGKILL",
				});
	const same = (text) =>
		(c.ignore ?? []).reduce((t, what) => t.replace(what, ""), text);
	return {
		code: r.status,
		out: same(clean(r.stdout ?? "", at, c.colors)),
		err: same(clean(r.stderr ?? "", at, c.colors)),
		raw: `${r.stdout}\n--- stderr\n${r.stderr}`,
		wrote: written(at)
			.map(([, text]) => text)
			.join("\n"),
		files: same(
			written(at)
				.map(([f, text]) => `=== ${f}\n${clean(text, at)}`)
				.join("\n"),
		),
	};
};

// Both, step by step: a step may first change files of the project (`write`), as someone working on it would.
const both = (c) => {
	const dir = path.join(work, c.name);
	fs.rmSync(dir, { recursive: true, force: true });
	return [false, true].map((ours) => {
		const at = path.join(dir, "project");
		fs.rmSync(at, { recursive: true, force: true });
		fs.cpSync(path.join(here, "projects", c.project), at, { recursive: true });
		// (a repository of its own, for --changed)
		if (c.git)
			for (const args of [
				["init", "-q"],
				["add", "."],
				[
					"-c",
					"user.name=t",
					"-c",
					"user.email=t@t.invalid",
					"commit",
					"-qm",
					"start",
				],
			])
				spawnSync("git", args, { cwd: at });
		return (c.steps ?? [c]).map((step, i) => {
			for (const [file, text] of Object.entries(step.write ?? {}))
				fs.writeFileSync(path.join(at, file), text);
			const r = one(c, c.name, ours, step);
			fs.writeFileSync(
				path.join(dir, `${ours ? "ours" : "vitest"}.${i}.log`),
				r.raw,
			);
			fs.writeFileSync(
				path.join(dir, `${ours ? "ours" : "vitest"}.${i}.txt`),
				`exit ${r.code}\n--- stdout\n${c.sorted ? r.out.split("\n").sort().join("\n") : r.out}\n--- stderr\n${c.sorted ? r.err.split("\n").sort().join("\n") : r.err}\n--- files\n${r.files}\n`,
			);
			return r;
		});
	});
};

let bad = 0;
for (const c of cases.filter((c) => only.test(c.name))) {
	const [theirs, ours] = both(c);
	// (`says`: the stock runner has no such message; ours must stop and say it.)
	if (c.says) {
		const ok = ours.every((r) => r.code !== 0 && c.says.test(r.raw));
		console.log(`${ok ? "same   " : "DIFFERS"} ${c.name} (says ${c.says})`);
		bad += ok ? 0 : 1;
		continue;
	}
	const differ = theirs.flatMap((_, i) => {
		const text = (who) =>
			fs.readFileSync(path.join(work, c.name, `${who}.${i}.txt`), "utf8");
		// (`exits`: only how it ends is compared: what is said of a file that fails on both differs by the engine's words.)
		const want = c.steps?.[i]?.exit; // (`exit`: ours ends otherwise than Vitest, and so)
		if (want !== undefined) return ours[i].code === want ? [] : [i];
		return (
			c.exits
				? theirs[i].code === ours[i].code
				: text("vitest") === text("ours")
		)
			? []
			: [i];
	});
	// (`stays`: the run is ours to the end, not handed to Vitest.)
	if (
		c.stays &&
		ours.some((r) => /running with the project's own Vitest/.test(r.raw))
	)
		differ.push("(handed over)");
	// (`tells`: a line of ours, not compared, that has to be there.)
	if (c.tells && !ours.every((r) => c.tells.test(r.raw + r.wrote)))
		differ.push(`(says nothing like ${c.tells})`);
	console.log(
		`${differ.length ? "DIFFERS" : "same   "} ${c.name} (exit ${theirs.map((r) => r.code)} / ${ours.map((r) => r.code)})${differ.length ? ` step ${differ}` : ""}`,
	);
	bad += differ.length ? 1 : 0;
}
console.log(bad ? `${bad} cases differ` : "all the same");
process.exit(bad ? 1 : 0);
