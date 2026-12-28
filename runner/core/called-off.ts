// A run that is called off. Both launchers (core/cli.ts, vitest/cli.ts) import this first.
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";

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
	const fresh = `${file}.new.${process.pid}`;
	writeFileSync(fresh, text);
	renameSync(fresh, file);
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

/** Whether a signal has ended this run: nothing more is started or handed over then. */
export let calledOff = false;

const SIGNALS = [
	["SIGHUP", 1],
	["SIGINT", 2],
	["SIGTERM", 15],
] as const;

// The run is another program's from here on: a signal goes to it, and this process ends as it does.
export const give = async (
	cmd: string[],
	env: Record<string, string | undefined> = process.env,
): Promise<never> => {
	if (calledOff) return new Promise<never>(() => {});
	const p = Bun.spawn(cmd, { env, stdio: ["inherit", "inherit", "inherit"] });
	for (const [signal] of SIGNALS) {
		process.removeAllListeners(signal);
		process.on(signal, () => p.kill(signal));
	}
	await p.exited;
	const by = SIGNALS.find(([s]) => s === p.signalCode)?.[1];
	process.exit(p.exitCode ?? 128 + (by ?? 9));
};

// Each process and the one that started it. (Linux: from /proc, as a slim image has no `ps`.)
const processes = (): [number, number][] => {
	if (process.platform === "linux")
		return readdirSync("/proc").flatMap((d) => {
			if (!/^\d+$/.test(d)) return [];
			try {
				const s = readFileSync(`/proc/${d}/stat`, "utf8");
				// (after the name in brackets, which may hold spaces: state, then the parent)
				return [[+d, +s.slice(s.lastIndexOf(")") + 2).split(" ")[1]!]];
			} catch {
				return [];
			}
		});
	const ps = Bun.spawnSync(["ps", "-A", "-o", "pid=,ppid="]);
	return ps.stdout
		.toString()
		.trim()
		.split("\n")
		.map((l) => l.trim().split(/\s+/).map(Number) as [number, number])
		.filter(([pid]) => pid !== ps.pid);
};

// A signal to this process alone (CI cancel, `timeout`) takes its processes along: the program's parent and its copies would go on
// without it. Each is stopped before its children are listed, so that none is made unseen. It then ends by the same signal.
// (A handler runs only between two turns of the event loop: a child that is waited for with `spawnSync` puts it off.)
export const takeAlong = () => {
	for (const [signal, number] of SIGNALS)
		process.on(signal, () => {
			calledOff = true;
			const found = new Set<number>();
			try {
				for (let more = true; more; ) {
					more = false;
					for (const [pid, of] of processes())
						if (!found.has(pid) && (of === process.pid || found.has(of))) {
							found.add(pid);
							more = true;
							try {
								process.kill(pid, "SIGSTOP");
							} catch {}
						}
				}
			} catch {}
			for (const pid of found)
				try {
					process.kill(pid, "SIGKILL");
				} catch {}
			process.removeAllListeners(signal);
			process.kill(process.pid, signal);
			setTimeout(() => process.exit(128 + number), 100);
		});
};
