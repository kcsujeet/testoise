// The loaded program as a model to copy (fork). The root loads the program and starts no test. For each project it copies
// itself once; that copy starts Vitest's runtime, runs a warm-up file (setup files, then the modules most test files share),
// and copies itself again for each group of PER files, W copies at a time. After a7's notes on fork() in Bun.
import { dlopen, ptr, read, toArrayBuffer } from "bun:ffi";
import { setRandomSeed } from "bun:jsc";
import {
	appendFileSync,
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
// @ts-ignore
import linuxCore from "../core/linux.cjs";

const i32 = "i32";
// Linux: the same names over libc (core/linux.cjs); what only macOS has (kqueues, Mach ports) is empty there.
const linux = process.platform === "linux" ? linuxCore() : undefined;
// The engine's own, from before the page replaces it.
const every = setInterval;
const open = (): any => {
	if (linux)
		return {
			...linux.c,
			proc_pid_rusage: () => 0,
			arc4random_buf: (at: any, n: number) => {
				for (let i = 0; i < n; i += 256)
					linux.x.getentropy(Number(at) + i, Math.min(256, n - i));
			},
			task_self_trap: () => 0,
			mach_port_destroy: () => 0,
			mach_port_allocate_name: () => 0,
			mach_port_insert_right: () => 0,
		};
	const { symbols: c } = dlopen("libSystem.B.dylib", {
		proc_pidfdinfo: { args: [i32, i32, i32, "ptr", i32], returns: i32 },
		kevent64: {
			args: [i32, "ptr", i32, "ptr", i32, "u32", "ptr"],
			returns: i32,
		},
		fork: { args: [], returns: i32 },
		waitpid: { args: [i32, "ptr", i32], returns: i32 },
		_exit: { args: [i32], returns: "void" },
		dup2: { args: [i32, i32], returns: i32 },
		close: { args: [i32], returns: i32 },
		kqueue: { args: [], returns: i32 },
		getpid: { args: [], returns: i32 },
		lseek: { args: [i32, "i64", i32], returns: "i64" },
		mach_port_destroy: { args: ["u32", "u32"], returns: i32 },
		proc_pid_rusage: { args: [i32, i32, "ptr"], returns: i32 },
		proc_pidinfo: { args: [i32, i32, "u64", "ptr", i32], returns: i32 },
		arc4random_buf: { args: ["ptr", "u64"], returns: "void" },
		task_self_trap: { args: [], returns: "u32" },
		mach_port_names: {
			args: ["u32", "ptr", "ptr", "ptr", "ptr"],
			returns: i32,
		},
		mach_port_allocate_name: { args: ["u32", "u32", "u32"], returns: i32 },
		mach_port_insert_right: {
			args: ["u32", "u32", "u32", "u32"],
			returns: i32,
		},
	});
	return c;
};
let c: ReturnType<typeof open>;
// How much work this process was, in instructions and clock ticks: added up by the launcher.
const leave = (dir: string) => {
	const b = new BigUint64Array(64);
	c.proc_pid_rusage(c.getpid(), 4, ptr(b));
	appendFileSync(`${dir}/work`, `${b[31]} ${b[32]}\n`);
	c._exit(0);
};
// What a copy is not handed: the kqueue, and the Mach ports Bun wakes its loop through (sending to a missing one kills it).
const fds = new Int32Array(4096);
const open_ = (): any => {
	if (linux) return linux.open().map((fd: number) => [fd, 0] as const);
	const n = c.proc_pidinfo(c.getpid(), 1, 0, ptr(fds), fds.byteLength) / 8;
	return Array.from(
		{ length: n },
		(_, i) => [fds[2 * i]!, fds[2 * i + 1]!] as const,
	);
};
// What wakes an event loop when a helper thread is done (`fs.promises`, say): a Mach port the loop's queue watches. A queue made
// again watches nothing, and the answer then waits for the next tick (20 ms each time). The kernel says what the queue watched
// (struct kevent_extinfo, 104 bytes), and that is asked for again (struct kevent64_s, 48 bytes).
const MACHPORT = -8,
	KNOTES = 9;
const watched = (kq: number[]) =>
	kq.flatMap((fd) => {
		const info = new DataView(new ArrayBuffer(104 * 64)),
			n = Math.min(
				64,
				c.proc_pidfdinfo(c.getpid(), fd, KNOTES, ptr(info), info.byteLength),
			);
		return Array.from({ length: Math.max(n, 0) }, (_, i) => 104 * i)
			.filter((at) => info.getInt16(at + 8, true) === MACHPORT)
			.map((at) => {
				const ask = new DataView(new ArrayBuffer(48));
				ask.setBigUint64(0, info.getBigUint64(at, true), true);
				ask.setInt16(8, MACHPORT, true);
				ask.setUint16(10, 5 /* EV_ADD | EV_ENABLE */, true);
				ask.setUint32(12, info.getUint32(at + 84, true), true); // what it asked of the port
				ask.setBigUint64(24, info.getBigUint64(at + 16, true), true);
				ask.setBigUint64(32, info.getBigUint64(at + 40, true), true);
				ask.setBigUint64(40, info.getBigUint64(at + 48, true), true);
				return { fd, ask };
			});
	});
const held = () => {
	if (linux) {
		linux.note();
		return {
			kq: [] as number[],
			ports: [] as number[],
			wakes: [] as ReturnType<typeof watched>,
		};
	}
	const kq = open_()
		.filter(([, type]) => type === 5)
		.map(([fd]) => fd);
	const ports: number[] = [],
		a = new BigUint64Array(1),
		b = new BigUint64Array(1),
		na = new Uint32Array(1),
		nb = new Uint32Array(1);
	if (!c.mach_port_names(c.task_self_trap(), ptr(a), ptr(na), ptr(b), ptr(nb)))
		for (let i = 0; i < na[0]!; i++)
			if (
				read.u32(Number(a[0]) as any, 4 * i) &&
				read.u32(Number(b[0]) as any, 4 * i) & 0x20000
			)
				ports.push(read.u32(Number(a[0]) as any, 4 * i));
	return { kq, ports, wakes: watched(kq) };
};
type Held = ReturnType<typeof held>;
// The ones the root had. Only those are made again: what a process makes later for itself may be guarded, and replacing it kills.
let atStart: Held;
const port = (me: number, name: number) => {
	if (!c.mach_port_allocate_name(me, 1, name))
		c.mach_port_insert_right(me, name, name, 20);
};
const queues = ({ kq, wakes }: Held) => {
	for (const fd of kq) {
		const k = c.kqueue();
		if (k !== fd) {
			c.dup2(k, fd);
			c.close(k);
		}
	}
	for (const { fd, ask } of wakes)
		c.kevent64(fd, ptr(ask), 1, null, 0, 0, null);
};
// what two files must not share
const reseed = () => {
	const seed = new Uint32Array(1);
	c.arc4random_buf(ptr(seed), 4);
	setRandomSeed(seed[0]!);
};
const copy = (had: Held = atStart): number => {
	const pid = c.fork();
	if (pid) return pid;
	process.pid = c.getpid(); // Bun read it once, at its start: a test's process.kill(process.pid) would end the parent
	const me = c.task_self_trap();
	for (const name of had.ports) port(me, name);
	queues(had);
	linux?.remake();
	reseed();
	const fill = (x: any) => (c.arc4random_buf(ptr(x), x.byteLength), x),
		cr = globalThis.crypto as any;
	if (cr)
		Object.defineProperties(cr, {
			getRandomValues: { value: fill, configurable: true, writable: true },
			randomUUID: {
				value: () => {
					const x = fill(new Uint8Array(16));
					x[6] = (x[6] & 15) | 64;
					x[8] = (x[8] & 63) | 128;
					const h = Buffer.from(x).toString("hex");
					return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
				},
				configurable: true,
				writable: true,
			},
		});
	return 0;
};
// Rewind (rewind.c): a copy lives on, and after each file every byte of its memory is put back as it was before its first.
const rewinder = () =>
	dlopen(process.env.REWIND!, {
		list: { args: [], returns: i32 },
		snap: { args: [], returns: i32 },
		back: { args: [i32], returns: "void" },
		threads: { args: [], returns: i32 },
		quiet: { args: [], returns: i32 },
		verify: { args: [i32], returns: "void" },
		reply: { args: [], returns: "u32" },
		stat_: { args: [i32], returns: "u64" },
		board: { args: [i32, i32, i32, i32], returns: "ptr" },
		board_go: { args: [i32], returns: i32 },
		board_ready: { args: [], returns: "void" },
		board_group: { args: [i32], returns: "void" },
		board_waits: { args: [i32], returns: i32 },
		board_take: { args: [i32], returns: i32 },
		board_lane: { args: [i32], returns: i32 },
		board_done: { args: [i32], returns: i32 },
		board_lost: { args: [i32, i32], returns: i32 },
		board_lanes: { args: [i32, i32], returns: "void" },
		board_times: { args: [], returns: "ptr" },
		board_left: { args: [], returns: i32 },
		board_most: { args: [], returns: i32 },
	}).symbols;
let RW: ReturnType<typeof rewinder>;
// What the kernel keeps and a rewind cannot put back, put back by hand: files opened since, event queues, ports.
const again = (had: Held, files: Set<number>, mine: number) => {
	for (const [fd] of open_()) if (!files.has(fd)) c.close(fd);
	const me = c.task_self_trap();
	for (const name of had.ports)
		if (name !== mine) {
			c.mach_port_destroy(me, name);
			port(me, name);
		}
	queues(had);
	linux?.remake();
	reseed();
};
const status = new Int32Array(1);
// The launcher that started the run (core/called-off.ts). Once it is gone (SIGKILL, which nobody can answer) no further file is run.
const caller = +(process.env.TESTOISE_CALLER || 0),
	signal = process.kill.bind(process);
delete process.env.TESTOISE_CALLER; // (a program a test starts is not part of the run)
const abandoned = () => {
	if (!caller) return false;
	try {
		signal(caller, 0);
		return false;
	} catch {
		return true;
	}
};
const leaveAll = (live: Map<number, unknown>) => {
	for (const pid of live.keys())
		try {
			signal(pid, "SIGKILL");
		} catch {}
	c._exit(1);
};
const reap = () => c.waitpid(-1, ptr(status), 0);

export type Jobs = { file: string; project: number; weight: number }[];
const W = +process.env.W! || 4;
// The places of a run without the board: a file for each one taken, which holds who took it. MORE_FILE: once it is there (the compiled program beside this one has ended), there are MORE_W.
let more = process.env.MORE_FILE,
	places = W,
	warming = 0,
	waits = false;
// Of the projects that wait for a place, the one whose next file takes longest goes first (`wait-<project>` holds how long).
const seat = (dir: string, project: number) => {
	if (more && existsSync(more)) {
		more = undefined;
		places = +process.env.MORE_W!;
	}
	const mine = `wait-${project}`,
		weight = (f: string) => {
			try {
				return +readFileSync(`${dir}/${f}`, "utf8");
			} catch {
				return 0;
			}
		};
	if (!waits) {
		waits = true;
		writeFileSync(
			`${dir}/${mine}`,
			String(
				jobs
					.filter((j) => j.project === project)
					.find((_, i) => !existsSync(`${dir}/${project}-${i}.claim`))
					?.weight ?? 0,
			),
		);
	}
	const own = weight(mine);
	if (
		!readdirSync(dir).some(
			(f) => f.startsWith("wait-") && f !== mine && weight(f) > own,
		)
	)
		for (let i = 1; i <= places; i++)
			try {
				writeFileSync(`${dir}/seat-${i}`, String(c.getpid()), { flag: "wx" });
				rmSync(`${dir}/${mine}`);
				waits = false;
				return i;
			} catch {}
	return 0;
};
let jobs: Jobs;
// In the root: returns only in the copy that is to warm up one project.
export const root = (all: Jobs, dir: string): number => {
	jobs = all;
	c = open();
	atStart = held();
	if (process.env.REWIND) return together(dir);
	// Every project's copy at once; what runs is limited by the places they share (`seat`), so that a project with one slow file does not keep the others waiting.
	// Uncompiled, about 1 in 2,000 of these copies dies as it starts (a bus error inside Bun). Nothing has run in it yet, so another
	// one takes its place, and the output says so.
	const parents = new Map<number, number>(),
		tries = new Map<number, number>();
	const start = (p: number) => {
		const pid = copy();
		if (pid) {
			parents.set(pid, p);
			tries.set(p, (tries.get(p) ?? 0) + 1);
		} else {
			if (+(process.env.CRASHTEST ?? 0) > (tries.get(p) ?? 0))
				read.u32(8 as any, 0);
			while (!(warming = seat(dir, p))) {
				if (abandoned()) c._exit(1);
				Bun.sleepSync(4);
			}
		}
		return pid;
	};
	for (const p of new Set(jobs.map((j) => j.project))) if (!start(p)) return p;
	while (parents.size) {
		const pid = reap(),
			p = parents.get(pid);
		if (p === undefined) continue;
		parents.delete(pid);
		for (const f of readdirSync(dir))
			if (
				f.startsWith("seat-") &&
				readFileSync(`${dir}/${f}`, "utf8") === String(pid)
			)
				rmSync(`${dir}/${f}`);
		rmSync(`${dir}/wait-${p}`, { force: true });
		if (!status[0] || existsSync(`${dir}/${p}-0.claim`)) continue;
		const again = tries.get(p)! < 3;
		process.stderr.write(
			`NOTE a copy crashed as it started (wait status ${status[0]}), ${again ? "started again" : "given up"}\n`,
		);
		if (!again)
			appendFileSync(
				`${dir}/died`,
				`${p} the copy that prepares the others: wait status ${status[0]}\n`,
			);
		else if (!start(p)) return p;
	}
	leave(dir);
	return -1;
};
// The same with copies that live on: every project's copy starts at once, and which file comes next is on a board all of them share
// (board.c), so that never more than W files run, whatever project they are of. PLACE_FREE: one of the W places is taken by a program
// outside until that file is there.
const time = (l: Jobs) => l.reduce((n, j) => n + j.weight, 0),
	spares = () => +(process.env.SPARE ?? (time(jobs) > 1000 * W ? 1 : 0));
const together = (dir: string): number => {
	RW = rewinder();
	// (WANT: the place is given up only once the program outside is loaded and says that it wants it. It runs its tests only once a file
	// running here has ended, which is written beside: never more than W run.)
	const WANT = process.env.PLACE_WANT;
	// PLACE_FREE: [file, places, asked for?] of each program outside.
	const outside: [string, number, boolean][] = JSON.parse(
			process.env.PLACE_FREE || "[]",
		),
		gone = (all = true) =>
			outside.reduce((n, [, k, asks]) => n + (all || !asks ? k : 0), 0);
	let away = gone(),
		taken = !WANT;
	const table = new Int32Array(
			toArrayBuffer(
				RW.board(jobs.length, W - gone(taken), 1e6, spares())!,
				0,
				32 * jobs.length,
			),
		),
		parents = new Map<number, number>(),
		tries = new Map<number, number>();
	jobs.forEach((j, i) =>
		table.set([40, 0, 0, j.project, Math.round(j.weight)], 8 * i),
	);
	RW.board_ready();
	// Files that have a place and are not done, from the board's own times (ask, take, ready, place, done, slot of each file).
	const times = new BigUint64Array(
			toArrayBuffer(RW.board_times()!, 0, 48 * jobs.length),
		),
		running = () =>
			jobs.reduce(
				(n, _, i) => n + (times[6 * i + 3] && !times[6 * i + 4] ? 1 : 0),
				0,
			);
	let granted = !WANT;
	const count = (p: number) => jobs.filter((j) => j.project === p).length;
	const start = (p: number) => {
		const pid = copy();
		if (pid) {
			parents.set(pid, p);
			tries.set(p, (tries.get(p) ?? 0) + 1);
		} else if (+(process.env.CRASHTEST ?? 0) > (tries.get(p) ?? 0))
			read.u32(8 as any, 0);
		return pid;
	};
	for (const p of new Set(jobs.map((j) => j.project))) if (!start(p)) return p;
	while (parents.size) {
		const pid = c.waitpid(-1, ptr(status), away ? 1 : 0),
			p = parents.get(pid);
		if (abandoned()) leaveAll(parents);
		if (away && !taken && existsSync(WANT!)) {
			taken = true;
			RW.board_lanes(W - away, 0);
		}
		if (!granted && taken && running() <= W - away) {
			granted = true;
			writeFileSync(WANT + ".go", "");
		}
		for (let i = outside.length; i--; )
			if (existsSync(outside[i]![0])) {
				outside.splice(i, 1);
				away = gone();
				RW.board_lanes(W - gone(taken), 0);
			}
		if (p === undefined) {
			if (away) Bun.sleepSync(2);
			continue;
		}
		parents.delete(pid);
		if (!status[0]) continue;
		const again = RW.board_waits(p) === count(p) && tries.get(p)! < 3;
		process.stderr.write(
			`NOTE a copy crashed as it started (wait status ${status[0]}), ${again ? "started again" : "given up"}\n`,
		);
		if (!again)
			appendFileSync(
				`${dir}/died`,
				`${p} the copy that prepares the others: wait status ${status[0]}\n`,
			);
		else if (!start(p)) return p;
	}
	appendFileSync(`${dir}/most`, `${RW.board_most()}\n`);
	leave(dir);
	return -1;
};
// In a warmed copy: makes the copies and never comes back; in each of those it returns the way to get files and report them.
// A file may be a part of one, [file, i, n]: it gets a copy of its own, which ends with it, and its memory with it.
export const copies = (
	files: (string | [string, number, number])[],
	dir: string,
	tag: string,
) => {
	const PER = +(process.env.PER || 0) || Infinity;
	linux?.note();
	if (process.env.REWIND) return rewound(files, dir, +tag);
	const claimed = (i: number) => existsSync(`${dir}/${tag}-${i}.claim`);
	const live = new Map<number, number>();
	const wait = (how: number) => {
		const pid = c.waitpid(-1, ptr(status), how),
			slot = live.get(pid);
		if (slot === undefined) return false;
		live.delete(pid);
		rmSync(`${dir}/seat-${slot}`, { force: true });
		if (status[0])
			appendFileSync(
				`${dir}/died`,
				`${tag} copy ${pid} wait status ${status[0]}\n`,
			);
		return true;
	};
	while (!claimed(files.length - 1)) {
		if (abandoned()) leaveAll(live);
		while (wait(1 /* WNOHANG */)) {}
		const slot = warming || seat(dir, +tag); // (the place this copy got ready in goes to its first file)
		if (!slot) {
			Bun.sleepSync(4);
			continue;
		}
		warming = 0;
		const pid = copy();
		if (pid) {
			live.set(pid, slot);
			continue;
		}
		process.env.VITEST_POOL_ID = process.env.VITEST_WORKER_ID = String(slot);
		// A Vitest worker is kept alive by the channel to its parent. A copy has none, and Vitest's own timeouts don't count, so while a
		// test waited for something the engine doesn't count either, the copy ended without a word. The tick also wakes the loop for
		// what a helper thread has finished.
		if (!process.env.NOTICK) every(() => {}, 20);
		const out = `${dir}/${tag}-${c.getpid()}.jsonl`;
		let done = 0,
			i = 0,
			ended = false;
		return {
			slot,
			next() {
				if (abandoned()) c._exit(1);
				for (; !ended && done < PER && i < files.length; i++) {
					const part = typeof files[i] !== "string";
					if (claimed(i) || (part && done)) continue;
					try {
						writeFileSync(`${dir}/${tag}-${i}.claim`, String(files[i]), {
							flag: "wx",
						});
					} catch {
						continue;
					}
					done++;
					ended = part;
					return files[i++];
				}
			},
			go() {},
			done() {},
			report: (row: any) => appendFileSync(out, JSON.stringify(row) + "\n"),
			end: () => leave(dir),
		};
	}
	if (warming) rmSync(`${dir}/seat-${warming}`, { force: true });
	rmSync(`${dir}/wait-${tag}`, { force: true });
	while (live.size) wait(0);
	leave(dir);
};
// The same, with copies that live on. In a suite long enough for it to pay there are two copies more than files may run: the next
// files are loaded while the copies of the ones before put their memory back.
const rewound = (
	files: (string | [string, number, number])[],
	dir: string,
	project: number,
) => {
	RW.board_group(project);
	const mine = new Map<number, number>(),
		had = atStart,
		live = new Map<number, number>();
	jobs.forEach((j, i) => {
		if (j.project === project) mine.set(i, mine.size);
	});
	const own = jobs.filter((j) => j.project === project),
		share = time(own) / (time(jobs) || 1),
		SPARE = share > 0.5 ? spares() : 0;
	// No more files than copies: each file gets a copy of its own, and nothing is noted to put its memory back, which none will ask
	// for (listing it alone is 17 ms, noting it 5).
	const places = Math.max(
			1,
			Math.min(W, Math.ceil(1.5 * W * share), own.length),
		),
		once = own.length <= places;
	const N = once ? places : places + SPARE,
		free = Array.from(
			{ length: N },
			(_, i) => 1 + project * (W + spares()) + i,
		);
	// (no collection here: with one before the state is noted, a copy crashed in the engine after coming back)
	if (!once) RW.list();
	const reaped = () => {
		const pid = reap(),
			slot = live.get(pid);
		if (slot === undefined) return;
		live.delete(pid);
		free.push(slot);
		RW.board_lost(slot, pid);
		if (status[0] && status[0] >> 8 !== 98)
			appendFileSync(
				`${dir}/died`,
				`${project} copy ${pid} wait status ${status[0]}\n`,
			);
	};
	for (;;) {
		while (!free.length) reaped();
		if (abandoned()) leaveAll(live);
		if (!RW.board_left()) break;
		const slot = free.shift()!,
			pid = copy(had);
		if (pid) {
			live.set(pid, slot);
			continue;
		}
		const open = new Set(open_().map(([fd]) => fd)),
			out = `${dir}/${project}-${c.getpid()}.jsonl`;
		if (process.env.VERIFY) RW.verify(1);
		const times = once ? 0 : RW.snap();
		if (times < 0) throw new Error("rewind: " + times);
		if (times) again(had, open, RW.reply());
		// (made anew after each rewind: see above why the loop is woken at all)
		if (!process.env.NOTICK) every(() => {}, 20);
		let taken = false;
		return {
			slot,
			next() {
				if (abandoned()) c._exit(1);
				if (!taken) {
					taken = true;
					const k = RW.board_take(slot);
					if (k < 0) return;
					return files[mine.get(k)!];
				}
				// Threads the file has started end here; should one stay, this copy makes place for a new one.
				const left = RW.threads() > 1 ? RW.quiet() : 0;
				if (!once && RW.board_left() && !left) RW.back(times + 1);
				if (process.env.TRACE) {
					const q = (i: number) => Number(RW.stat_(i)),
						k = times || 1;
					process.stderr.write(
						`REWIND ${times} times, each ${Math.round(q(1) / k)} us (worst ${q(10)}), pages copied ${Math.round(q(4) / k)} zeroed ${Math.round(q(5) / k)}\n`,
					);
				}
				return undefined;
			},
			// The file is loaded: waits for one of the W places to run its tests in. Which one, as a worker's number is.
			go: () => {
				process.env.VITEST_POOL_ID = process.env.VITEST_WORKER_ID = String(
					RW.board_go(slot),
				);
			},
			// The file is done: its place is free, what follows is housekeeping.
			done: () => {
				RW.board_done(slot);
			},
			report: (row: any) => appendFileSync(out, JSON.stringify(row) + "\n"),
			end: () => leave(dir),
		};
	}
	while (live.size) reaped();
	leave(dir);
};
