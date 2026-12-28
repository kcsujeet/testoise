// A run that is called off. Both launchers (core/cli.ts, vitest/cli.ts) import this first.
import { renameSync, writeFileSync } from "node:fs";

// The first launcher of a run: the ones it starts inherit this, and so do the programs, which end by themselves once it is gone
// (nobody can answer SIGKILL, so they look, between files: forked.ts, zygote.cjs).
process.env.TESTOISE_CALLER ??= String(process.pid);

/** Whether the launcher that started this run is gone: a launcher started by another then writes nothing. */
export const abandoned = () => {
	try {
		process.kill(Number(process.env.TESTOISE_CALLER), 0);
		return false;
	} catch {
		return true;
	}
};

/** A cache file is there whole or as it was: a run that is called off in the middle of writing it leaves no half of it. */
export const keep = (file: string, text: string) => {
	writeFileSync(file + ".new", text);
	renameSync(file + ".new", file);
};

/** As `Bun.spawnSync`, but a signal is answered while the other program runs. */
export const ran = async (
	cmd: string[],
	opts: {
		cwd?: string;
		env?: Record<string, string | undefined>;
		stdout?: "pipe" | "ignore";
		stderr?: "pipe" | "ignore" | "inherit";
	},
) => {
	const p = Bun.spawn(cmd, opts),
		text = (s: unknown) =>
			s instanceof ReadableStream ? new Response(s).text() : "";
	const [stdout, stderr, exitCode] = await Promise.all([
		text(p.stdout),
		text(p.stderr),
		p.exited,
	]);
	return { exitCode, stdout, stderr };
};

// A signal to this process alone (CI cancel, `timeout`) takes its processes along: the program's parent and its copies would go on
// without it. Each is stopped before its children are listed, so that none is made unseen. It then ends by the same signal.
// (A handler runs only between two turns of the event loop: a child that is waited for with `spawnSync` puts it off.)
export const takeAlong = () => {
	for (const [signal, number] of [
		["SIGHUP", 1],
		["SIGINT", 2],
		["SIGTERM", 15],
	] as const)
		process.on(signal, () => {
			const found = new Set<number>();
			for (let more = true; more; ) {
				more = false;
				const ps = Bun.spawnSync(["ps", "-A", "-o", "pid=,ppid="]),
					mine = ps.pid;
				for (const [pid, of] of ps.stdout
					.toString()
					.trim()
					.split("\n")
					.map((l) => l.trim().split(/\s+/).map(Number)) as [number, number][])
					if (
						pid !== mine &&
						!found.has(pid) &&
						(of === process.pid || found.has(of))
					) {
						found.add(pid);
						more = true;
						try {
							process.kill(pid, "SIGSTOP");
						} catch {}
					}
			}
			for (const pid of found)
				try {
					process.kill(pid, "SIGKILL");
				} catch {}
			process.removeAllListeners(signal);
			process.kill(process.pid, signal);
			setTimeout(() => process.exit(128 + number), 100);
		});
};
