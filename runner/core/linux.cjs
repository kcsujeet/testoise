// What the copies (zygote.cjs) need from the system, for Linux: the same names as macOS's own, so that zygote.cjs reads the same on both.
// A fork shares its parent's event queue (epoll), wake-up counters (eventfd) and timers (timerfd): what one arms or empties, the other sees. Bun's loop needs its own
// under the same numbers. The kernel says in /proc/self/fdinfo what a queue watches, so note() writes that down in the parent and remake() builds it anew in the copy.
// The open descriptors as a folder lists them, without the one that read the list: taken for one the process had, the first
// descriptor a file left open would take its number and never be closed.
const listed = (dir = "/proc/self/fd") => {
	const fs = require("node:fs");
	return fs
		.readdirSync(dir)
		.map(Number)
		.filter((fd) => {
			try {
				fs.fstatSync(fd);
				return true;
			} catch (e) {
				return e.code !== "EBADF";
			}
		});
};
module.exports = () => {
	const { dlopen, ptr } = require("bun:ffi"),
		fs = require("node:fs"),
		i32 = "i32",
		page = 4096; // statm counts in the system's pages; see below
	const { symbols: s } = dlopen("libc.so.6", {
		fork: { args: [], returns: i32 },
		waitpid: { args: [i32, "ptr", i32], returns: i32 },
		_exit: { args: [i32], returns: "void" },
		dup3: { args: [i32, i32, i32], returns: i32 },
		dup2: { args: [i32, i32], returns: i32 },
		dup: { args: [i32], returns: i32 },
		close: { args: [i32], returns: i32 },
		getpid: { args: [], returns: i32 },
		sleep: { args: ["u32"], returns: "u32" },
		lseek: { args: [i32, "i64", i32], returns: "i64" },
		getentropy: { args: ["ptr", "u64"], returns: i32 },
		dlopen: { args: ["ptr", i32], returns: "ptr" },
		getrusage: { args: [i32, "ptr"], returns: i32 },
		sysconf: { args: [i32], returns: "i64" },
		epoll_create1: { args: [i32], returns: i32 },
		epoll_ctl: { args: [i32, i32, i32, "ptr"], returns: i32 },
		eventfd: { args: ["u32", i32], returns: i32 },
		timerfd_create: { args: [i32, i32], returns: i32 },
		madvise: { args: ["u64", "u64", i32], returns: i32 },
	});
	const PAGE = Number(s.sysconf(30)) || page,
		CLOEXEC = 0o2000000,
		NONBLOCK = 0o4000,
		wide = process.arch === "x64" ? 4 : 8; // struct epoll_event is packed on x64 only
	const open = () => listed();
	let noted = [];
	// The engine keeps its machine code (and room for WebAssembly) out of forks: a copy that ran code its parent had compiled would fall into a hole.
	const DOFORK = 11,
		whole = () => {
			for (const [, a, e] of fs
				.readFileSync("/proc/self/maps", "latin1")
				.matchAll(/^([0-9a-f]+)-([0-9a-f]+) rw.p \S+ \S+ 0 *$/gm))
				s.madvise(parseInt(a, 16), parseInt(e, 16) - parseInt(a, 16), DOFORK);
		};
	const note = () => {
		noted = [];
		whole();
		for (const fd of open()) {
			let to;
			try {
				to = fs.readlinkSync("/proc/self/fd/" + fd);
			} catch {
				continue;
			} // the one that read the list
			if (!to.startsWith("anon_inode:")) continue;
			const kind = to.slice(11).replace(/[[\]]/g, ""),
				info = fs.readFileSync("/proc/self/fdinfo/" + fd, "utf8");
			if (kind === "eventfd") noted.push({ kind, fd });
			else if (kind === "timerfd")
				noted.push({ kind, fd, clock: +info.match(/clockid: (\d+)/)[1] });
			else if (kind === "eventpoll")
				noted.push({
					kind,
					fd,
					watches: [
						...info.matchAll(
							/tfd:\s*(\d+) events:\s*([0-9a-f]+) data:\s*([0-9a-f]+)/g,
						),
					].map((m) => [+m[1], parseInt(m[2], 16), BigInt("0x" + m[3])]),
				});
			else throw new Error(`a copy can't have its own ${to}`);
		}
		noted.sort((a, b) => (a.kind === "eventpoll") - (b.kind === "eventpoll"));
	}; // a queue watches the others, so they come first
	const remake = () => {
		for (const n of noted) {
			const fd =
				n.kind === "eventfd"
					? s.eventfd(0, CLOEXEC | NONBLOCK)
					: n.kind === "timerfd"
						? s.timerfd_create(n.clock, CLOEXEC | NONBLOCK)
						: s.epoll_create1(CLOEXEC);
			if (fd < 0 || s.dup3(fd, n.fd, CLOEXEC) < 0)
				throw new Error("no " + n.kind);
			s.close(fd);
			for (const [to, events, data] of n.watches ?? []) {
				const e = new DataView(new ArrayBuffer(16));
				e.setUint32(0, events, true);
				e.setBigUint64(wide, data, true);
				s.epoll_ctl(n.fd, 1, to, ptr(e));
			}
		}
	};
	// Memory of this process alone or shared with its parent by the fork, without files' pages; the most there was at once.
	const footprint = () => {
		const [, all, files] = fs
			.readFileSync("/proc/self/statm", "latin1")
			.split(" ");
		return Math.round(((all - files) * PAGE) / 1e6);
	};
	// What a process has written and shares with nobody: what it holds beyond what a fork shares with its parent, and what a
	// Mac calls its footprint. (statm counts the shared pages as the copy's own.)
	const sizeOf = (pid) => {
		try {
			const s = fs.readFileSync(`/proc/${pid}/smaps_rollup`, "latin1");
			return (Number(s.match(/Private_Dirty:\s+(\d+)/)[1]) * 1024) / 1e6;
		} catch {
			return 0;
		}
	};
	const rusage = () => {
		const b = new BigInt64Array(18);
		s.getrusage(0, ptr(b));
		return {
			user: Number(b[0]) + Number(b[1]) / 1e6,
			system: Number(b[2]) + Number(b[3]) / 1e6,
			most: Number(b[4]) / 1000,
			faults: Number(b[8]),
		};
	};
	return {
		c: s,
		x: s,
		PAGE,
		open,
		note,
		remake,
		footprint,
		sizeOf,
		peak: () => Math.round(rusage().most),
		written: () => Math.round((rusage().faults * PAGE) / 1e6),
		// As proc_pid_rusage's columns in zygote.cjs: instructions and clock ticks are not known here, times in 24ths of a microsecond.
		work: () => {
			const u = rusage();
			return [0, 0, u.user * 24, u.system * 24, 0, 0, 0].map(
				(n) => +n.toFixed(4),
			);
		},
	};
};
module.exports.listed = listed;
