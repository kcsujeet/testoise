// Copies: this process loads the program once and runs the set-up files; the test files then run in forks of that state,
// COPIES at a time. A copy takes one file after another, the slowest first, until it has run PER of them or its memory is
// over LIMIT MB; another copy then takes its place. The parent runs no test and keeps no result: each copy writes its own.
// macOS and Linux (linux.cjs).
module.exports = async (R, files, one) => {
	const proc = process,
		env = proc.env,
		fs = require("node:fs"),
		{ dlopen, ptr, read, toArrayBuffer } = require("bun:ffi"),
		{ setRandomSeed } = require("bun:jsc"),
		i32 = "i32",
		u32 = "u32";
	const linux = proc.platform === "linux" && require("./linux.cjs")();
	const { symbols: c } = linux
		? { symbols: linux.c }
		: dlopen("libSystem.B.dylib", {
				fork: { args: [], returns: i32 },
				waitpid: { args: [i32, "ptr", i32], returns: i32 },
				_exit: { args: [i32], returns: "void" },
				dup: { args: [i32], returns: i32 },
				dup2: { args: [i32, i32], returns: i32 },
				close: { args: [i32], returns: i32 },
				kqueue: { args: [], returns: i32 },
				getpid: { args: [], returns: i32 },
				proc_pidinfo: { args: [i32, i32, "u64", "ptr", i32], returns: i32 },
				proc_pid_rusage: { args: [i32, i32, "ptr"], returns: i32 },
				arc4random_buf: { args: ["ptr", "u64"], returns: "void" },
				lseek: { args: [i32, "i64", i32], returns: "i64" },
				task_self_trap: { args: [], returns: u32 },
				task_info: { args: [u32, i32, "ptr", "ptr"], returns: i32 },
				mach_port_names: {
					args: [u32, "ptr", "ptr", "ptr", "ptr"],
					returns: i32,
				},
				proc_pidfdinfo: { args: [i32, i32, i32, "ptr", i32], returns: i32 },
				kevent64: {
					args: [i32, "ptr", i32, "ptr", i32, u32, "ptr"],
					returns: i32,
				},
				mach_port_allocate_name: { args: [u32, u32, u32], returns: i32 },
				mach_port_insert_right: { args: [u32, u32, u32, u32], returns: i32 },
			});
	// A fork does not get the parent's kqueues or Mach ports. Bun's loop needs both under the same numbers, so they are noted
	// here and made again in each copy. Without the ports a copy is killed (EXC_GUARD) the first time its loop is woken.
	const ports = linux
		? []
		: (() => {
				const a = new BigUint64Array(1),
					b = new BigUint64Array(1),
					n = new Uint32Array(1),
					k = new Uint32Array(1);
				if (
					c.mach_port_names(c.task_self_trap(), ptr(a), ptr(n), ptr(b), ptr(k))
				)
					return [];
				const got = [];
				for (let i = 0; i < n[0]; i++) {
					const name = read.u32(Number(a[0]), 4 * i);
					if (name && read.u32(Number(b[0]), 4 * i) & 0x20000) got.push(name);
				}
				return got;
			})();
	const fds = new Int32Array(4096),
		kq = [];
	if (!linux) {
		const n = c.proc_pidinfo(c.getpid(), 1, 0, ptr(fds), fds.byteLength) / 8;
		for (let i = 0; i < n; i++) if (fds[2 * i + 1] === 5) kq.push(fds[2 * i]);
	} // PROC_PIDLISTFDS, type 5: kqueue
	// What wakes the loop when a helper thread is done (`fs.promises`, say) is a Mach port its queue watches. A queue made again watches nothing, and the answer
	// then waits for the next tick, 20 ms each time. So what each queue watched is noted (PROC_PIDFDKQUEUE_EXTINFO, 104 bytes each) and asked for again (kevent64_s, 48 bytes).
	const wakes = kq.flatMap((fd) => {
		const info = new DataView(new ArrayBuffer(104 * 64)),
			n = Math.min(
				64,
				c.proc_pidfdinfo(c.getpid(), fd, 9, ptr(info), info.byteLength),
			);
		return Array.from({ length: Math.max(n, 0) }, (_, i) => 104 * i)
			.filter((at) => info.getInt16(at + 8, true) === -8)
			.map((at) => {
				const ask = new DataView(new ArrayBuffer(48));
				ask.setBigUint64(0, info.getBigUint64(at, true), true);
				ask.setInt16(8, -8, true);
				ask.setUint16(10, 5, true);
				ask.setUint32(12, info.getUint32(at + 84, true), true);
				for (const [to, from] of [
					[24, 16],
					[32, 40],
					[40, 48],
				])
					ask.setBigUint64(to, info.getBigUint64(at + from, true), true);
				return [fd, ask];
			});
	});
	const queues = () => {
		for (const fd of kq) {
			const k = c.kqueue();
			if (k !== fd) {
				c.dup2(k, fd);
				c.close(k);
			}
		}
		for (const [fd, ask] of wakes)
			c.kevent64(fd, ptr(ask), 1, null, 0, 0, null);
	};
	const usage = (i) => {
			const b = new BigUint64Array(64);
			c.proc_pid_rusage(c.getpid(), 6, ptr(b));
			return Math.round(Number(b[i]) / 1e6);
		},
		footprint = linux ? linux.footprint : () => usage(9),
		peak = linux ? linux.peak : () => usage(30);
	delete env.DYLD_INSERT_LIBRARIES;
	delete env.LD_PRELOAD;
	// The first whole run counts which packages the files load: the bookkeeping stays on for it. (What a copy has counted is told
	// file by file below: a copy that is put back forgets it.)
	R.once = env.TESTOISE_PER === "1" && !env.TESTOISE_USED;
	const GO = env.TESTOISE_GO;
	delete env.TESTOISE_GO;
	const N = +env.TESTOISE_COPIES,
		PER = +(env.TESTOISE_PER || 1),
		LIMIT = +(env.TESTOISE_LIMIT || Infinity),
		out = env.TESTOISE_RUN_DIR,
		st = new Int32Array(1),
		live = new Map();
	// Pages this process has written that it shared with its parent (TASK_EVENTS_INFO). "footprint" also counts pages a copy
	// only reads, so the footprints of parent and copies added up count shared memory once for each.
	const written = linux
		? linux.written
		: () => {
				const a = new Int32Array(8),
					n = new Uint32Array([8]);
				c.task_info(c.task_self_trap(), 2, ptr(a), ptr(n));
				return Math.round(a[2] * 0.016384);
			};
	// Files of one environment (jsdom, node, the project's own) share a set-up; the largest such set starts after it.
	const kinds = new Map();
	for (const p of files) {
		const env = R.envs[p] ?? R.environment,
			doc = R.docs[p],
			k = JSON.stringify([
				env,
				R.conds[p],
				env.includes("/") ? doc : doc?.["jest-environment-options"],
			]);
		if (!kinds.has(k)) kinds.set(k, []);
		kinds.get(k).push(p);
	}
	const sets = [...kinds.values()].sort((a, b) => b.length - a.length),
		group = (l, PER = env.TESTOISE_REWIND ? 1 : +(env.TESTOISE_PER || 1)) =>
			Array.from({ length: Math.ceil(l.length / PER) }, (_, i) =>
				l.slice(i * PER, i * PER + PER),
			);
	// Every large set is held, not only the largest: each in a process of its own, one after the other, the set with the
	// slowest file first. The files of the small sets come last, each in a copy of the bare program.
	let big =
		env.TESTOISE_HOLD === "0"
			? []
			: sets
					.filter((l, i) => !i || l.length >= 8)
					.sort((a, b) => files.indexOf(a[0]) - files.indexOf(b[0]));
	const fresh = sets.filter((l) => !big.includes(l)).flatMap((l) => group(l));
	let held = [],
		line = -1,
		board = 0;
	// Copies that live on: the files waiting are on a board all copies share (board.c). COPIES files run at a time; SPARE more copies are there, so that the next file is loaded while the
	// others run and the copy of the one before puts its memory back. TESTOISE_PLACE_FREE: one place is taken by a worker outside this program until that file is there.
	let away = env.TESTOISE_PLACE_FREE ? 1 : 0;
	const SPARE = env.TESTOISE_REWIND ? +(env.TESTOISE_SPARE || 1) : 0,
		needs = env.TESTOISE_NEEDS
			? JSON.parse(fs.readFileSync(env.TESTOISE_NEEDS, "utf8"))
			: {},
		times = env.TESTOISE_TIMES
			? JSON.parse(fs.readFileSync(env.TESTOISE_TIMES, "utf8"))
			: {};
	let free = Array.from({ length: N + SPARE }, (_, i) => i + 1),
		bare = false;
	// Otherwise the line of files waiting: their numbers in a file whose read position the parent and all copies share, as forks do.
	const queue = (set, k) => {
		held = set;
		fs.writeFileSync(
			out + "/line" + k,
			new Uint8Array(Int32Array.from(set.keys()).buffer),
		);
		line = fs.openSync(out + "/line" + k, "r");
	};
	// For the tests of the runner: TESTOISE_CRASHTEST=<where>:<part of a file's name>[:<mark file>] ends the copy there, as a crash would (with a mark file: the first time only).
	const [at, of, mark] = (env.TESTOISE_CRASHTEST || "").split(":"),
		crash = (here, f) => {
			if (at !== here || !f?.includes(of)) return;
			if (mark)
				try {
					fs.closeSync(fs.openSync(mark, "wx"));
				} catch {
					return;
				}
			proc.kill(c.getpid(), "SIGKILL");
		};
	const next = (slot) => {
		if (board) {
			const k = RW.board_take(slot);
			R.go =
				k < 0
					? null
					: () => {
							R.go = null;
							crash("waiting", held[k]);
							env.JEST_WORKER_ID = String(RW.board_go(slot));
							crash("placed", held[k]);
						};
			return held[k];
		}
		const n = new Int32Array(1);
		return fs.readSync(line, new Uint8Array(n.buffer), 0, 4, null) === 4
			? held[n[0]]
			: undefined;
	};
	const waiting = () =>
		board
			? RW.board_left() > 0
			: line >= 0 && Number(c.lseek(line, 0, 1)) < 4 * held.length;
	// With no more files than places each gets a copy of its own: nothing to put back, so no memory list and no snapshot (20 ms of a run of one file).
	const single = !env.TESTOISE_VERIFY && files.length <= N;
	let made = 0,
		early = 0;
	// TESTOISE_REWIND: a copy lives on. After each file its memory is put back as it was before the first one (rewind.c).
	const RW = env.TESTOISE_REWIND
			? dlopen(env.TESTOISE_REWIND, {
					list: { args: [], returns: i32 },
					snap: { args: [], returns: i32 },
					back: { args: [i32], returns: "void" },
					threads: { args: [], returns: i32 },
					quiet: { args: [], returns: i32 },
					stat_: { args: [i32], returns: "u64" },
					verify: { args: [i32], returns: "void" },
					reply: { args: [], returns: u32 },
					names: { args: [], returns: "void" },
					board: { args: [i32, i32, i32, i32], returns: "ptr" },
					board_ready: { args: [], returns: "void" },
					board_group: { args: [i32], returns: "void" },
					board_waits: { args: [i32], returns: i32 },
					board_lane: { args: [i32], returns: i32 },
					board_take: { args: [i32], returns: i32 },
					board_go: { args: [i32], returns: i32 },
					board_done: { args: [i32], returns: i32 },
					board_lost: { args: [i32, i32], returns: i32 },
					board_lanes: { args: [i32, i32], returns: "void" },
					board_left: { args: [], returns: i32 },
					board_mem: { args: [i32, i32], returns: i32 },
					press: { args: [i32], returns: "void" },
					board_pages: { args: [i32, i32], returns: "void" },
					board_most: { args: [], returns: i32 },
					board_top: { args: [], returns: i32 },
				}).symbols
			: null,
		{ symbols: x } = linux
			? { symbols: linux.x }
			: dlopen("libSystem.B.dylib", {
					mach_port_destroy: { args: [u32, u32], returns: i32 },
					getentropy: { args: ["ptr", "u64"], returns: i32 },
					dlopen: { args: ["ptr", i32], returns: "ptr" },
				});
	const open = linux
		? linux.open
		: () => {
				const n =
						c.proc_pidinfo(c.getpid(), 1, 0, ptr(fds), fds.byteLength) / 8,
					l = [];
				for (let i = 0; i < n; i++) l.push(fds[2 * i]);
				return l;
			};
	// What the kernel keeps, put back by hand: open files, event queues, ports.
	const again = (had) => {
		for (const fd of open()) if (!had.has(fd)) c.close(fd);
		if (linux) return linux.remake();
		const me = c.task_self_trap();
		const mine = RW.reply();
		for (const name of ports) {
			if (name === mine) continue;
			x.mach_port_destroy(me, name);
			if (!c.mach_port_allocate_name(me, 1, name))
				c.mach_port_insert_right(me, name, name, 20);
		}
		queues();
	};
	const report = (w) => {
		let log = "";
		try {
			log = fs.readFileSync(w.base + ".log", "utf8");
		} catch {}
		let done = new Set();
		try {
			done = new Set(
				fs
					.readFileSync(w.base + ".json", "utf8")
					.trim()
					.split("\n")
					.map((l) => JSON.parse(l).name),
			);
		} catch {}
		let now = w.files;
		if (!now)
			try {
				now = fs.readFileSync(w.base + ".now", "utf8").split("\n");
			} catch {
				now = [];
			}
		for (const name of now.filter((f) => f && !done.has(f)))
			fs.writeFileSync(
				w.base + ".json",
				JSON.stringify({
					name,
					tests: [],
					died: true,
					error:
						"its copy ended before this file was done, wait status " +
						w.status +
						"\n" +
						log.slice(-2000),
				}) + "\n",
				{ flag: "a" },
			);
		if (log) fs.writeSync(2, log);
	};
	const reap = (now) => {
		const pid = c.waitpid(-1, ptr(st), now ? 1 : 0),
			w = live.get(pid);
		if (!w) return;
		live.delete(pid);
		free.push(w.slot);
		w.status = st[0];
		if (w.status >> 8 === LARGE && ++large >= 8 && large * 2 > made % 1e5)
			afresh = true;
		if (board) RW.board_lost(w.slot, pid);
		report(w);
		// Copies that end before they have taken a file: the next would too.
		if (!w.files) {
			let took = true;
			try {
				took = fs.statSync(w.base + ".now").size > 0;
			} catch {
				took = false;
			}
			if (took) early = 0;
			else if (++early > 4 && waiting()) {
				fs.writeFileSync(
					out + "/setup-error",
					"the copies end at once, wait status " + w.status,
				);
				c._exit(4);
			}
		}
	};
	// A copy's two files stay open: opening, writing and closing them anew for every test file cost 0.25 ms of each. Opened before the snapshot, they are part of
	// what a rewind goes back to. The name in .now is padded, so that one write replaces the whole of a longer one before it.
	let nowFd = -1,
		jsonFd = -1;
	// Where the run's own stdout and stderr are pipes, Bun's streams for them were made before the fork and go on writing there, but they
	// wait for room through a watch that a copy's new event queue does not hold: the callback of a `process.stderr.write` then never came.
	// So a copy writes to them itself, and waits for room here.
	const pipes = [
		[proc.stdout, 1],
		[proc.stderr, 2],
	].flatMap(([stream, fd]) => {
		const kind = fs.fstatSync(fd);
		return kind.isFIFO() || kind.isSocket() ? [[stream, c.dup(fd)]] : [];
	});
	const tick = proc.nextTick.bind(proc);
	const writeThere = (to) => (chunk, encoding, done) => {
		const bytes =
				typeof chunk === "string"
					? Buffer.from(chunk, typeof encoding === "string" ? encoding : "utf8")
					: chunk,
			then = typeof encoding === "function" ? encoding : done;
		let failed;
		for (let at = 0; at < bytes.byteLength && !failed; )
			try {
				at += fs.writeSync(to, bytes, at);
			} catch (e) {
				if (e.code === "EAGAIN") Bun.sleepSync(1);
				else failed = e;
			}
		if (then) tick(then, failed);
		return !failed;
	};
	// The launcher that started the run (called-off.ts). Once it is gone (SIGKILL, which nobody can answer) no further file is run.
	const caller = +env.TESTOISE_CALLER || 0,
		signal = proc.kill.bind(proc),
		abandoned = () => {
			if (!caller) return false;
			try {
				signal(caller, 0);
				return false;
			} catch {
				return true;
			}
		};
	delete env.TESTOISE_CALLER; // (a program a test starts is not part of the run)
	// In the new process: what must be its own.
	const become = (base, slot) => {
		// Bun read its pid once, at its start: without this a test's process.kill(process.pid) would end the parent, and the run with it.
		R.pid(c.getpid());
		if (linux) linux.remake();
		else {
			const me = c.task_self_trap();
			for (const name of ports)
				if (!c.mach_port_allocate_name(me, 1, name))
					c.mach_port_insert_right(me, name, name, 20);
		}
		queues();
		for (const [stream, to] of pipes) stream.write = writeThere(to);
		const log = fs.openSync(base + ".log", "w");
		c.dup2(log, 1);
		c.dup2(log, 2);
		nowFd = fs.openSync(base + ".now", "w");
		jsonFd = fs.openSync(base + ".json", "a");
		// Random numbers, ids and the worker's number would otherwise be the same in every copy.
		const seed = new Uint32Array(1);
		x.getentropy(ptr(seed), 4);
		setRandomSeed(seed[0]);
		env.JEST_WORKER_ID = String(slot);
		const fill = (a) => {
				for (let i = 0; i < a.byteLength; i += 256)
					x.getentropy(ptr(a, i), Math.min(256, a.byteLength - i));
				return a;
			},
			cr = globalThis.crypto;
		if (cr)
			Object.defineProperties(cr, {
				getRandomValues: { value: fill, configurable: true, writable: true },
				randomUUID: {
					value: () => {
						const b = fill(new Uint8Array(16));
						b[6] = (b[6] & 15) | 64;
						b[8] = (b[8] & 63) | 128;
						const h = Buffer.from(b).toString("hex");
						return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
					},
					configurable: true,
					writable: true,
				},
			});
	};
	// Memory. A copy that holds much after a file is not put back: it ends and a fresh one takes its place, which takes about as
	// long as putting much memory back and leaves nothing behind. Once most copies end that way they are not noted either
	// (10 to 40 ms a copy), and each runs one file. And no further copy is started while those at work hold more than their
	// share together, so that large files do not all run at once.
	const KEEP = 100, // MB a copy may hold and still be put back
		BUDGET = 100 * N; // MB for the copies at work together
	const sizeOf = linux
		? linux.sizeOf
		: (pid) => {
				const b = new BigUint64Array(64);
				return c.proc_pid_rusage(pid, 6, ptr(b)) ? 0 : Number(b[9]) / 1e6;
			};
	const LARGE = 11; // exit code of a copy that ended for what it held
	let large = 0,
		afresh = false; // from then on: a copy for every file
	const mine = linux ? () => sizeOf("self") : footprint;
	let seen = 0,
		over = false;
	// Is there no memory for one more copy? (Looked up twenty times a second at most: on Linux a look walks a copy's pages.)
	const full = () => {
		if (live.size < 2) return false;
		if (R.now() - seen > 50) {
			seen = R.now();
			let held = KEEP;
			for (const pid of live.keys()) held += sizeOf(pid);
			over = held > BUDGET;
		}
		return over;
	};
	// Waits for a copy to end; while a place is taken outside, it looks for that to end too.
	const wait = () => {
		if (!away) return reap();
		reap(true);
		if (fs.existsSync(env.TESTOISE_PLACE_FREE)) away = 0;
		else Bun.sleepSync(3);
	};
	// While a worker outside the program has a place, the copy that would only wait for it is not made yet. (RW: the set's process has away = 0, so it looks itself.)
	const taken = () =>
		!!env.TESTOISE_PLACE_FREE &&
		live.size >= N + SPARE - 1 &&
		!fs.existsSync(env.TESTOISE_PLACE_FREE);
	const room = () => {
		if (!board) {
			while (live.size >= N + SPARE - away) wait();
			for (; full(); Bun.sleepSync(3)) reap(true);
			return;
		}
		for (;;) {
			if (!free.length) wait();
			else if (taken() || full()) {
				reap(true);
				Bun.sleepSync(3);
			} else return;
		}
	};
	let alone = false;
	const beat = env.TESTOISE_BEATS
		? require("./beat.cjs")(env.TESTOISE_BEATS)
		: null;
	R.beat = beat;
	const helpers = require("./helpers.cjs");
	helpers.arm();
	// (which set-up file it was, for the line that says so; looked at only until the copies are made)
	R.look = (file) => {
		if (!alone && R.blame === undefined && helpers.found().length)
			R.blame = file;
	};
	// The system may have no process to give for a moment. Never taken for a copy: the parent would wait for it for ever.
	const fork = (mine = live) => {
		for (let i = 1; ; i++) {
			const pid = c.fork();
			if (pid >= 0) return pid;
			if (i === 6) break;
			Bun.sleepSync(20 * i);
		}
		const why = "the system gave no new process (fork failed)";
		fs.writeFileSync(out + "/setup-error", why);
		fs.writeSync(2, "testoise: " + why + "\n");
		for (const pid of mine.keys())
			try {
				signal(pid, "SIGKILL");
			} catch {}
		c._exit(4);
	};
	// Waits for a free place and starts a copy. In the copy it returns what the copy needs, in the parent nothing.
	const start = (files) => {
		room();
		if (abandoned()) {
			for (const pid of live.keys())
				try {
					signal(pid, "SIGKILL");
				} catch {}
			c._exit(1);
		}
		if (linux && !linux.ready) {
			linux.note();
			linux.ready = true;
		}
		// A copy has only the thread that made it. Another one at work here would leave it half-done data, or a lock nobody opens.
		// See helpers.cjs. A parent that has loaded nothing but the program itself (TESTOISE_HOLD=0) has no other way left.
		if (!alone) {
			alone = true;
			const busy = helpers.busy();
			if (busy.length && env.TESTOISE_HOLD !== "0") {
				fs.writeFileSync(
					out + "/helpers",
					(R.blame ?? "what was loaded ahead") + "\n" + busy.join(", "),
				);
				c._exit(7);
			}
			if (busy.length)
				fs.writeSync(
					2,
					`testoise: ${busy.join(", ")} at work while the copies were made: a copy may wait for ever\n`,
				);
		}
		const slot = free.shift(),
			base = out + "/" + made++,
			pid = fork();
		if (pid === 0) {
			become(base, slot);
			let n = 0;
			if (RW && !bare && !single && !afresh) {
				const had = new Set(open());
				if (env.TESTOISE_VERIFY) RW.verify(1);
				n = RW.snap();
				if (n < 0) throw new Error("rewind: " + n);
				if (n) {
					RW.board_pages(slot, Number(RW.stat_(22)));
					again(had);
					const seed = new Uint32Array(1);
					x.getentropy(ptr(seed), 4);
					setRandomSeed(seed[0]);
				}
			}
			return { files, base, slot, born: R.now(), n };
		}
		live.set(pid, { slot, base, files });
	};
	// Started ahead of the launcher's look for edits: no test runs before the launcher says that there were none. With edits it says so, and this program is of no use.
	const ready = () => {
		for (let i = 0; GO && !fs.existsSync(GO); i++) {
			if (i > 60000 || fs.existsSync(GO + ".no")) c._exit(0);
			Bun.sleepSync(1);
		}
	};
	// One copy per group of files; or, without groups, copies as long as files wait in line.
	const spread = (groups) => {
		ready();
		if (groups)
			for (const g of groups) {
				const me = start(g);
				if (me) return me;
			}
		else
			for (single || RW?.list(); ; ) {
				room();
				if (!waiting()) break;
				const me = start();
				if (me) return me;
			}
		while (live.size) wait();
	};
	// The next file for this copy; noted first, so that the parent can name it if the copy dies.
	const take = (me) => {
		if (abandoned()) c._exit(1);
		beat?.rest();
		const f = me.files ? me.files.shift() : next(me.slot);
		if (f)
			beat?.file(c.getpid(), 30000 /* loading, which Jest gives no limit */);
		crash("taken", f);
		if (f && !me.files) fs.writeSync(nowFd, f.padEnd(1024, "\n"), 0);
		crash("loading", f);
		return f;
	};
	const home = proc.cwd(),
		mask = proc.umask();
	// The copy: runs its files, writes a line for each, ends.
	const finish = async (me, r) => {
		let end = 0;
		for (let i = 0, f; ; ) {
			if (i) r = await one(f);
			else {
				const u = proc.resourceUsage();
				r.cpu = (u.userCPUTime + u.systemCPUTime) / 1000;
				r.sys = u.systemCPUTime / 1000;
				r.faults = u.minorPageFault;
				r.wall = R.now() - me.born;
				r.mem = footprint();
				r.written = written();
			}
			beat?.rest();
			if (board && !me.files) RW.board_done(me.slot); // the next file may start; what follows here is housekeeping
			proc.chdir(home);
			proc.umask(mask); // before anything is written: a file may have left another folder or mask behind, and the kernel keeps both
			r.peak = peak();
			fs.writeSync(jsonFd, JSON.stringify(r) + "\n");
			crash("done", r.name);
			// The first whole run counts which packages the files load: told file by file, as a copy that is put back forgets what it has counted.
			if (env.TESTOISE_USED)
				fs.appendFileSync(me.base + ".used", JSON.stringify(R.used()) + "\n");
			// A file that made a huge buffer (oxlint's rule tester: 2 GB, almost none of it used) leaves the engine thinking that much
			// is in use: it would hardly clean up any more and the next file would pile up garbage (1.1 GB instead of 0.26).
			if (RW && !bare && !single && !afresh) {
				// Threads started while the file ran (the engine's helpers for clean-ups, a native library's) end here; should one stay, this copy makes place for a new one.
				const n = RW.threads();
				if (n > 1 && env.TESTOISE_TRACE) {
					fs.writeSync(2, "AFTER " + r.name + "\n");
					RW.names();
				}
				const left = n > 1 ? RW.quiet() : 0;
				if (waiting() && !left && mine() > KEEP) end = LARGE;
				else if (waiting() && !left) {
					if (board)
						RW.press(RW.board_mem(me.slot, footprint()) > 137 * N ? 1 : 0);
					RW.back(me.n + 1);
				}
				if (env.TESTOISE_TRACE) {
					const q = (i) => Number(RW.stat_(i)),
						k = me.n || 1;
					fs.writeSync(
						2,
						`REWIND ${me.n} times, each: ${Math.round(q(1) / k)} us (worst ${q(10)}), asking ${Math.round(q(2) / k)}, writing ${Math.round(q(3) / k)} | pages copied ${Math.round(q(4) / k)} zeroed ${Math.round(q(5) / k)} not used ${Math.round(q(17) / k)} asked ${Math.round(q(8) / k)} in ${(q(11) / k).toFixed(1)} areas | unmapped ${q(6)} remapped ${q(7)} renewed ${q(18)} regions ${q(9)} | snapshot ${q(12)} us (list ${q(14)}) | again ${q(13)} | threads ${n}\n`,
					);
				}
				break;
			}
			if (
				++i >= PER ||
				single ||
				footprint() > LIMIT ||
				proc.memoryUsage().external > 256e6
			)
				break;
			f = take(me);
			if (!f) break;
		}
		count();
		c._exit(end);
	};
	// Work done, in millions of instructions and clock ticks: hardly changes when the machine is busy with something else.
	const count = () =>
		fs.appendFileSync(
			out + "/work",
			(linux ? linux.work() : [31, 32, 2, 3, 38, 39, 41].map(usage)).join(" ") +
				"\n",
		); // instructions, ticks, time, system time, both on the fast cores, ticks there
	const own = () => ({
		mb: footprint(),
		copies: made % 1e5,
		cpu:
			proc.resourceUsage().userCPUTime / 1e6 +
			proc.resourceUsage().systemCPUTime / 1e6,
	});
	// Set where one process both holds the set and says how the whole run went: see `lone` below.
	let whole;
	const ended = () => {
		count();
		if (board) {
			fs.appendFileSync(out + "/sides", JSON.stringify(own()) + "\n");
			whole?.();
		} else
			fs.writeFileSync(
				out + "/parent.json",
				JSON.stringify({ most: N, top: 0, ...own() }),
			);
		c._exit(0);
	};
	// In the root: runs the set in a new process and waits for it. In that process: says so.
	const apart = (k) => {
		linux && linux.note();
		const base = out + "/set" + k,
			pid = fork();
		if (pid === 0) {
			become(base, 1);
			made = (k + 1) * 1e5;
			return true;
		}
		c.waitpid(pid, ptr(st), 0);
		try {
			fs.writeSync(2, fs.readFileSync(base + ".log", "utf8"));
		} catch {}
		if (st[0]) c._exit(st[0] >> 8 || 4);
	};
	// With copies that live on, all sets are on one board and never more than COPIES files run, whatever set they are of. A set's process starts when no file of the
	// set before waits any more: what still runs of that shares the places with it. The files of the small sets come last, each in a copy of the bare program.
	if (RW) {
		const small = new Set(fresh.flat()),
			sides = small.size ? [...big, files.filter((p) => small.has(p))] : big,
			running = new Map();
		let bad = 0,
			i = 0,
			g = 0,
			child = false;
		for (const set of sides)
			set.sort((a, b) => (times[b] ?? 40) - (times[a] ?? 40));
		held = sides.flat();
		const budget = (SPARE > 1 ? 120 : 130) * N;
		board = RW.board(
			held.length,
			N - away,
			away ? Math.max(budget - +(env.TESTOISE_OUTSIDE || 100), 100) : budget,
			SPARE,
		);
		const l = new Int32Array(toArrayBuffer(board, 0, 32 * held.length));
		sides.forEach((set, g) => {
			for (const p of set) {
				l.set([needs[p] ?? 40, 0, 0, g], 8 * i++);
			}
		});
		RW.board_ready();
		const look = (last) => {
			const pid = c.waitpid(-1, ptr(st), away || !last ? 1 : 0),
				g = running.get(pid);
			if (away && fs.existsSync(env.TESTOISE_PLACE_FREE)) {
				away = 0;
				RW.board_lanes(N, budget);
			}
			if (g === undefined) {
				if (GO && fs.existsSync(GO + ".no")) c._exit(0);
				if (away || !last) Bun.sleepSync(2);
				return;
			}
			running.delete(pid);
			try {
				fs.writeSync(2, fs.readFileSync(out + "/set" + g + ".log", "utf8"));
			} catch {}
			if (st[0]) bad ||= st[0] >> 8 || 4;
		};
		// How the run went, told once every set has ended.
		const tell = () => {
			fs.writeFileSync(
				out + "/needs",
				JSON.stringify(
					Object.fromEntries(
						held
							.map((p, i) => [p, Math.round(l[8 * i + 2] * 0.016384)])
							.filter(([, mb]) => mb),
					),
				),
			);
			const all = fs
					.readFileSync(out + "/sides", "utf8")
					.trim()
					.split("\n")
					.map((x) => JSON.parse(x)),
				sum = (k) => all.reduce((n, o) => n + o[k], 0);
			fs.writeFileSync(
				out + "/parent.json",
				JSON.stringify({
					most: RW.board_most(),
					top: RW.board_top(),
					mb: Math.max(...all.map((o) => o.mb)),
					copies: sum("copies"),
					cpu: sum("cpu"),
				}),
			);
		};
		// With one set and nothing outside to watch, no process is needed above the one that holds the set: this one holds it.
		// (One more would keep its own copy of every page the set-up writes: 50 MB and more for a large suite.)
		const lone = sides.length === 1 && !away && !GO;
		if (linux) linux.note();
		for (; !lone && g < sides.length && !bad; g++) {
			const pid = fork(running);
			if (!pid) {
				child = true;
				break;
			}
			running.set(pid, g);
			while (!bad && RW.board_waits(g) > 0) look();
		}
		if (lone) {
			whole = tell;
			env.JEST_WORKER_ID = "1"; // (as a set's own process has it: see `become`)
		} else if (!child) {
			while (running.size) look(true);
			if (bad) c._exit(bad);
			count();
			tell();
			c._exit(0);
		} else become(out + "/set" + g, 1);
		made = (g + 1) * 1e5;
		away = 0;
		bare = g >= big.length;
		RW.board_group(g);
		crash("set", sides[g][0]);
		const n = Math.min(N + SPARE, sides[g].length);
		free = Array.from({ length: n }, (_, i) => g * (N + SPARE) + i + 1);
		if (bare) {
			const me = spread();
			return me
				? finish(me, await one(take(me) ?? (count(), c._exit(0))))
				: ended();
		}
		big = [sides[g]];
	} else {
		let k = 0;
		// (A single set and nothing beside it: held here, as above.)
		while (!(big.length === 1 && !fresh.length) && k < big.length && !apart(k))
			k++;
		if (k === big.length) {
			const me = spread(fresh);
			return me ? finish(me, await one(take(me))) : ended();
		}
		queue(big[k], k);
		big = [big[k]];
	}
	require("./prime.cjs")(); // before any of the project's code: see there
	if (
		env.TESTOISE_WARM &&
		(await R.warm(JSON.parse(fs.readFileSync(env.TESTOISE_WARM, "utf8")))) ===
			false
	)
		c._exit(6); // what an earlier run has learnt is wrong: begin again without it
	let inCopy;
	R.hold = async (reads) => {
		// A set-up that read the test's path cannot be shared: say so, and the caller starts again without sharing it.
		if (reads.size) {
			fs.writeFileSync(out + "/reads", [...reads].join(" "));
			c._exit(3);
		}
		// Libraries that tests of the last run loaded while they ran (a native add-on): loaded here once, they are there for every copy. A copy that loads one itself can't be used again.
		if (RW && env.TESTOISE_LIBS) {
			const had = RW.threads();
			for (const l of JSON.parse(env.TESTOISE_LIBS))
				if (
					fs.existsSync(l) ||
					l.startsWith("/usr/lib/") ||
					l.startsWith("/System/")
				)
					x.dlopen(Buffer.from(l + "\0"), linux ? 1 : 5);
			if (RW.threads() > had) {
				fs.writeFileSync(out + "/threads", "");
				c._exit(5);
			}
		}
		// What loading has left behind is cleaned up once here, not in every copy: without it each copy's first clean-up goes through the parent's garbage and writes to its pages.
		Bun.gc(true);
		inCopy = spread();
		if (!inCopy) ended();
		return take(inCopy) ?? (count(), c._exit(0));
	};
	const r = await one(big[0][0]);
	if (!inCopy) {
		fs.writeFileSync(out + "/setup-error", String(r.error));
		c._exit(4);
	}
	return finish(inCopy, r);
};
