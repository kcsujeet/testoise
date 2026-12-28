// A run that is called off from outside (run.mjs, steps with `kill`): starts it, waits for `when` to exist, sends the signal and
// counts what is left. Says nothing of the run itself; a line that starts with BAD is something our runner left behind.
//   node called-off.mjs <project> <cache> <signal> <when> <ours: 1|0> <command...>
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [project, cache, signal, when, ours, ...command] = process.argv.slice(2);
const table = () =>
	spawnSync("ps", ["-A", "-o", "pid=,ppid=,command="], {
		encoding: "utf8",
		maxBuffer: 1 << 26,
	})
		.stdout.split("\n")
		.flatMap((l) => {
			const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l);
			return m && !m[3].startsWith("(")
				? [{ pid: +m[1], of: +m[2], command: m[3] }]
				: [];
		});
// Of this case: what names its folder, and every process started by one of those or by the run.
const found = (all, first) => {
	const got = new Set([
		first,
		...all
			.filter(
				(p) =>
					p.command.includes(path.dirname(project) + "/") &&
					p.pid !== process.pid,
			)
			.map((p) => p.pid),
	]);
	for (let more = true; more; ) {
		more = false;
		for (const p of all)
			if (!got.has(p.pid) && got.has(p.of) && p.pid !== process.pid) {
				got.add(p.pid);
				more = true;
			}
	}
	return got;
};
// `started`: a file a test, a settings file or a reporter of the project writes. `built:<name>`: a file of our cache.
const there = () =>
	when.startsWith("built:")
		? fs.existsSync(cache) &&
			fs
				.readdirSync(cache, { recursive: true })
				.some((f) => path.basename(String(f)) === when.slice(6))
		: fs.existsSync(path.join(project, when));
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

fs.rmSync(path.join(project, "started"), { force: true });
const child = spawn(command[0], command.slice(1), {
	cwd: project,
	stdio: "ignore",
});
const ended = new Promise((r) =>
	child.on("exit", (code, by) =>
		r(by ? 128 + { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 }[by] : code),
	),
);
for (let i = 0; i < 1200 && !there(); i++) await nap(50);
if (!there()) console.log(`BAD ${when} never came`);
const before = found(table(), child.pid);
child.kill(signal);
const code = await ended;
// A killed launcher says nothing to the others: they look between files. What builds the program goes on, and ends by itself.
const building = () =>
	table().filter((p) => before.has(p.pid) && p.pid !== child.pid);
await nap(signal === "SIGKILL" ? 2500 : 700);
let left = building();
if (signal === "SIGKILL") {
	for (
		let i = 0;
		i < 600 &&
		left.some((p) =>
			/collect\.mjs| build |make\.sh|build\.sh|build\.ts/.test(p.command),
		);
		i++
	) {
		await nap(100);
		left = building();
	}
}
if (ours === "1") {
	for (const p of left)
		console.log(
			`BAD left running: ${p.command.replace(path.dirname(project), ".").slice(0, 120)}`,
		);
	if (
		signal === "SIGKILL" &&
		!when.startsWith("built:") &&
		fs.existsSync(cache) &&
		fs
			.readdirSync(cache, { recursive: true })
			.some((f) => /(^|\/)(times|errors)\.json$/.test(String(f)))
	)
		console.log("BAD results were written");
}
for (const p of left)
	if (p.command.includes(path.dirname(project) + "/"))
		try {
			process.kill(p.pid, "SIGKILL");
		} catch {}
process.exit(code);
