// A test file that runs away must not take the machine down: the launcher looks at the memory of the program's processes and
// kills one that has more than the limit. The program's parent then writes its file as one whose copy died, and the project's own
// tool runs it. Looked at twenty times a second once one is past half the limit, five times a second before that (a leak of
// 5 GB a second then overshoots by at most 1 GB, and by some 250 MB from half the limit on).
// One copy for all three runners; a run's build is not watched, only its tests.
import { dlopen, ptr } from "bun:ffi";
import { readFileSync } from "node:fs";
import { totalmem } from "node:os";

const MB = 1e6;
/** For one process, and for all of one run together. 4 GB: the hungriest file measured needs 1.9 GB here (Base UI parse.test.ts run
 * whole; 1.0 GB under Vitest). */
export const limit = +(
	process.env.TESTOISE_LIMIT_MB ||
	Math.round(Math.min(4096, totalmem() / 4 / MB))
);
const all = +(
	process.env.TESTOISE_LIMIT_ALL_MB || Math.round(totalmem() / 2 / MB)
);

const mac = () => {
	const { symbols: c } = dlopen("libSystem.B.dylib", {
		proc_listchildpids: { args: ["i32", "ptr", "i32"], returns: "i32" },
		proc_pid_rusage: { args: ["i32", "i32", "ptr"], returns: "i32" },
	});
	const pids = new Int32Array(4096),
		usage = new BigUint64Array(64);
	return {
		children: (pid: number) =>
			Array.from(
				pids.subarray(
					0,
					Math.max(0, c.proc_listchildpids(pid, ptr(pids), pids.byteLength)),
				),
			),
		// (phys_footprint: what Activity Monitor shows.)
		mb: (pid: number) =>
			c.proc_pid_rusage(pid, 0, ptr(usage)) ? 0 : Number(usage[9]) / MB,
		// (user and system time, in the clock's own ticks: 24 million a second on Apple's chips, a thousand million on Intel's)
		cpu: (pid: number) =>
			c.proc_pid_rusage(pid, 0, ptr(usage))
				? 0
				: Number(usage[2]! + usage[3]!) /
					(process.arch === "arm64" ? 24e3 : 1e6),
	};
};
// Linux: smaps_rollup walks a process's whole page table, which is dear for a large one twenty times a second. status is read at
// once and only over-counts (pages shared with the parent after a fork are in it), so it is asked first, and smaps_rollup (its own
// dirty pages) only for a process that status puts over `from`.
const linux = (from: number) => {
	const read = (file: string) => {
		try {
			return readFileSync(file, "utf8");
		} catch {
			return "";
		}
	};
	return {
		children: (pid: number) =>
			read(`/proc/${pid}/task/${pid}/children`)
				.trim()
				.split(" ")
				.filter(Boolean)
				.map(Number),
		// (fields 14 and 15 of stat, hundredths of a second; the name in brackets before them may hold spaces)
		cpu: (pid: number) => {
			const f = read(`/proc/${pid}/stat`).split(") ").pop()!.split(" ");
			return (+f[11]! + +f[12]! || 0) * 10;
		},
		mb: (pid: number) => {
			const most =
				(Number(
					read(`/proc/${pid}/status`).match(/^RssAnon:\s+(\d+)/m)?.[1] ?? 0,
				) *
					1024) /
				MB;
			return most <= from
				? most
				: (Number(
						read(`/proc/${pid}/smaps_rollup`).match(
							/^Private_Dirty:\s+(\d+)/m,
						)?.[1] ?? 0,
					) *
						1024) /
						MB;
		},
	};
};

const roots = new Set<number>();
// A copy with a file that has given no sign of life (beat.cjs) for longer than it may is ended too: it waits for something that
// will not come. Read once a second. Only one that waits: a test that computes for minutes, or waits for a program it has started,
// is not stopped by the project's own tool either.
const beats = new Map<
	string,
	Map<number, { key: string; since: number; cpu: number }>
>();
/** Processes ended for silence. */
export const silent = new Set<number>();
let listened = 0;
const listen = (now: number) => {
	if (now - listened < 1000) return;
	listened = now;
	for (const [file, seen] of beats) {
		let a: Int32Array;
		try {
			const b = readFileSync(file);
			a = new Int32Array(b.buffer, b.byteOffset, b.byteLength >> 2);
		} catch {
			continue;
		}
		for (let at = 0; at < a.length; at += 4) {
			const pid = a[at]!;
			if (!pid || !a[at + 3]) {
				if (pid) seen.delete(pid);
				continue;
			}
			const key = `${a[at + 1]}`,
				was = seen.get(pid);
			if (was?.key !== key)
				seen.set(pid, { key, since: now, cpu: os!.cpu(pid) });
			else if (now - was.since > a[at + 2]! * 1000 && !silent.has(pid)) {
				const cpu = os!.cpu(pid);
				if (cpu - was.cpu > (now - was.since) / 20 || os!.children(pid).length)
					seen.set(pid, { key, since: now, cpu });
				else
					try {
						process.kill(pid, "SIGKILL");
						silent.add(pid);
					} catch {}
			}
		}
	}
};
/** What has been killed, in this launcher's time (MB each). */
export const stopped: number[] = [];
let os: ReturnType<typeof mac> | undefined,
	timer: ReturnType<typeof setTimeout> | undefined;
const look = () => {
	listen(performance.now());
	let most = 0;
	for (const root of roots) {
		const found = [root];
		for (let i = 0; i < found.length; i++)
			found.push(...os!.children(found[i]!));
		let sum = 0,
			big = 0,
			biggest = 0;
		for (const pid of found) {
			const mb = os!.mb(pid);
			sum += mb;
			if (mb > big) [big, biggest] = [mb, pid];
		}
		most = Math.max(most, big);
		if (biggest && (big > limit || sum > all))
			try {
				process.kill(biggest, "SIGKILL");
				stopped.push(Math.round(big));
			} catch {}
	}
	timer = setTimeout(look, most > limit / 2 ? 50 : 200);
};

/** Watches a program that runs tests, and all it has started, until it ends. */
export const watch = <P extends { pid: number; exited: Promise<unknown> }>(
	program: P,
	file?: string,
): P => {
	if (file) beats.set(file, new Map());
	os ??= process.platform === "darwin" ? mac() : linux(limit / 2);
	roots.add(program.pid);
	timer ??= setTimeout(look, 50);
	void program.exited.then(() => {
		roots.delete(program.pid);
		if (file) beats.delete(file);
		if (!roots.size) {
			clearTimeout(timer);
			timer = undefined;
		}
	});
	return program;
};

/** Whether a copy that ended so is one the guard has stopped: it says so in the words of who noted its end. */
export const wasStopped = (error: unknown) =>
	stopped.length > 0 &&
	/(wait status|ended with) (9|SIGKILL)\b/.test(String(error));

/** What is said of a file whose process the guard has stopped. */
export const over = () =>
	`used more than ${stopped.length && Math.max(...stopped) <= limit ? all + " MB together with the other files" : limit + " MB of memory"} and was stopped (TESTOISE_LIMIT_MB sets the limit)`;
