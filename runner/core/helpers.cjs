// A copy (fork) has only the thread that made it. What the parent had started by then is believed to be there and is not: Bun's
// pool of helper threads (fs.promises, zlib, crypto's and dns's async calls), its HTTP client, a file watcher, a Worker. Work a
// copy hands to one of these is never done. So before its first copy the parent looks at itself, and if it finds anything, what it
// loaded has to be loaded in the copies instead.
// (The engine's own, which a copy does without. A thread just started has no name yet, or on Linux its maker's: only the one that
// runs this is let off.)
const HARMLESS = /^JSC|^Heap ?Helper|^JIT|^mi-scavenger/;
const threads = () => {
	if (process.platform === "linux") {
		const fs = require("fs");
		return fs
			.readdirSync("/proc/self/task")
			.filter((t) => +t !== process.pid)
			.map((t) => {
				try {
					return fs.readFileSync(`/proc/self/task/${t}/comm`, "utf8").trim();
				} catch {
					return "";
				}
			});
	}
	const { dlopen, ptr } = require("bun:ffi");
	const c = dlopen("libSystem.B.dylib", {
		proc_pidinfo: { args: ["i32", "i32", "u64", "ptr", "i32"], returns: "i32" },
		getpid: { args: [], returns: "i32" },
	}).symbols;
	const list = new BigUint64Array(1024),
		n = c.proc_pidinfo(c.getpid(), 6, 0n, ptr(list), list.byteLength) / 8,
		info = new Uint8Array(112);
	return Array.from(
		{ length: n },
		(_, i) => (
			info.fill(0),
			c.proc_pidinfo(c.getpid(), 5, list[i], ptr(info), 112),
			Buffer.from(info.subarray(48))
				.toString()
				.replace(/\0[^]*/, "")
		),
	);
};
// A name asked for and not yet answered stays in a cache the copy inherits, with no thread to show for it: asking at all counts.
// A Worker that has already ended leaves no thread, but an object whose copy tries to join it (Bun then panics).
let asked = false,
	worked = false,
	undo = [];
const arm = () => {
	const dns = require("dns"),
		wt = require("worker_threads"),
		was = wt.Worker,
		web = globalThis.Worker;
	const seen = (of) =>
		new Proxy(of, {
			construct: (t, a, as) => ((worked = true), Reflect.construct(t, a, as)),
		});
	try {
		wt.Worker = seen(was);
		undo.push(() => (wt.Worker = was));
	} catch {}
	if (web)
		try {
			globalThis.Worker = seen(web);
			undo.push(() => (globalThis.Worker = web));
		} catch {}
	for (const o of [dns, dns.promises])
		for (const k of [
			"lookup",
			"lookupService",
			"resolve",
			"resolve4",
			"resolve6",
			"resolveAny",
			"reverse",
		]) {
			const was = o?.[k];
			if (typeof was !== "function") continue;
			const seen = function (...a) {
				asked = true;
				return was.apply(this, a);
			};
			for (const s of Object.getOwnPropertySymbols(was)) seen[s] = was[s];
			try {
				o[k] = seen;
				undo.push(() => (o[k] = was));
			} catch {}
		}
};
// The threads that count. macOS lists this one too, unnamed: one unnamed thread is it.
const others = () => {
	const all = threads().filter((t) => !HARMLESS.test(t)),
		self = process.platform === "linux" ? -1 : all.indexOf("");
	if (self >= 0) all.splice(self, 1);
	return all;
};
const found = () => [
	...new Set([
		...others().map((t) => t.replace(/ \d+$/, "") || "a thread"),
		...(asked ? ["a DNS lookup"] : []),
		...(worked ? ["a Worker"] : []),
	]),
];
/** What a copy made now would miss: names of threads, and DNS. Empty: copies may be made. */
const busy = () => {
	for (const u of undo.splice(0)) u();
	return found();
};
module.exports = { arm, busy, found };
