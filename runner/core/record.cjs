// The recorder (--reuse, --changed-code): beside the units a test file ran (__h), what it looked up on disk, which environment variables it read, and
// whether it did something after which the same code can give another answer ('?...'). One file in TESTOISE_HITS per test file, for reuse.ts.
// bundle.ts puts it into the program only for those runs; runner.cjs calls it where it says `@rec:`.
module.exports = (g, real, fs, proc, R) => {
	// --reuse (TESTOISE_HITS): beside the units a file ran (__h), what it looked up on disk, which environment variables it read, and whether it did something
	// after which the same code can give another answer ('?...': such a file is always run).
	const HITS = proc.env.TESTOISE_HITS,
		Buf = require("node:buffer").Buffer,
		saw = new Map(),
		__hit = g.__h;
	// (A reason is written down once: after that a call costs no more than the question.)
	const said = Object.create(null);
	const noted = (why) => {
		if (said[why]) return;
		said[why] = 1;
		saw.set("?" + why, 1);
	};
	// A function that says it was called. `__raw` holds, for it, the function itself: the call sites known to keep what they read to themselves go through it (units.ts).
	const wrapped = new WeakSet(),
		raw = (g.__raw ??= new WeakMap());
	const watchCall = (of, name, why, when) => {
		let was;
		try {
			was = of?.[name];
		} catch {
			return;
		}
		if (typeof was !== "function" || wrapped.has(was)) return;
		const now = new Proxy(was, {
			apply: (t, self, a) => {
				const x = Reflect.apply(t, self, a);
				if (!when || when(x, self)) {
					noted(why);
				}
				return x;
			},
			construct: (t, a, n) => {
				noted(why);
				return Reflect.construct(t, a, n === now ? t : n);
			},
		});
		wrapped.add(now);
		raw.set(now, was);
		try {
			of[name] = now;
		} catch {}
	};
	const realDates = new Set([real.Date]);
	// A fake clock that was given no date starts at the real one: until a date is set, what it says is the real clock.
	let dated = true;
	const watchFake = (t) => {
		const use = t.useFakeTimers.bind(t),
			set = t.setSystemTime.bind(t),
			real_ = t.getRealSystemTime.bind(t);
		t.getRealSystemTime = () => {
			noted("real clock");
			return real_();
		};
		t.setSystemTime = (to) => {
			if (to !== undefined) dated = true;
			return set(to);
		};
		t.useFakeTimers = (c) => {
			use(c);
			dated = c?.now !== undefined || R.config.fakeTimers?.now !== undefined;
			const F = g.Date;
			if (dated || typeof F !== "function" || wrapped.has(F)) return;
			const P = new Proxy(F, {
				construct: (to, a, n) => {
					if (!a.length && !dated) noted("real clock");
					return Reflect.construct(to, a, n === P ? to : n);
				},
				apply: (to, self, a) => {
					if (!dated) noted("real clock");
					return Reflect.apply(to, self, a);
				},
			});
			watchCall(F, "now", "real clock", () => !dated);
			wrapped.add(P);
			g.Date = P;
		};
	};
	const sourceRead = (s) =>
		typeof s === "string" && /;__h\[\d+\]=1;|\(__h\[\d+\]=1,/.test(s);
	// The page's own things, which a fresh clock or a fresh set of built-ins can replace: looked at again before every file.
	const watchPage = () => {
		if (!HITS) return;
		// The date and time of now, asked for without saying which.
		const I = g.Intl?.DateTimeFormat?.prototype,
			format = I && Object.getOwnPropertyDescriptor(I, "format");
		if (format?.get && !wrapped.has(format.get)) {
			const get = function () {
				const f = format.get.call(this);
				return (d) => {
					if (d === undefined) noted("real clock");
					return f(d);
				};
			};
			wrapped.add(get);
			try {
				Object.defineProperty(I, "format", { ...format, get });
			} catch {}
		}
		{
			const was = I?.formatToParts;
			if (was && !wrapped.has(was)) {
				const now = function formatToParts(d) {
					if (d === undefined) noted("real clock");
					return was.call(this, d);
				};
				wrapped.add(now);
				try {
					I.formatToParts = now;
				} catch {}
			}
		}
		const P = g.performance,
			origin = P && Object.getOwnPropertyDescriptor(P, "timeOrigin");
		if (origin?.get && origin.configurable && !wrapped.has(origin.get)) {
			const get = () => {
				noted("real clock");
				return origin.get.call(P);
			};
			wrapped.add(get);
			Object.defineProperty(P, "timeOrigin", { ...origin, get });
		}
		// Only the real clock: a date library that a test has put in its place (MockDate) answers with the date it was given, and reaches the real one
		// through what was wrapped before it loaded.
		const D = g.Date;
		if (realDates.has(D) && !wrapped.has(D)) {
			const P = new Proxy(D, {
				construct: (t, a, n) => {
					if (!a.length) noted("real clock");
					return Reflect.construct(t, a, n === P ? t : n);
				},
				apply: (t, self, a) => {
					noted("real clock");
					return Reflect.apply(t, self, a);
				},
			});
			wrapped.add(P);
			raw.set(P, D);
			try {
				g.Date = P;
				D.prototype.constructor = P;
			} catch {}
		}
		if (realDates.has(g.Date) || wrapped.has(g.Date))
			watchCall(g.Date, "now", "real clock");
		watchCall(g.performance, "now", "real clock");
		watchCall(Math, "random", "Math.random");
		for (const k of ["getRandomValues", "randomUUID"])
			watchCall(g.crypto, k, "crypto");
		watchCall(g.crypto?.subtle, "generateKey", "crypto");
		watchCall(g, "fetch", "network");
		watchCall(g.XMLHttpRequest?.prototype, "send", "network");
		watchCall(g, "WebSocket", "network");
		watchCall(
			Function.prototype,
			"toString",
			"a function's source text",
			sourceRead,
		);
	};
	if (HITS) {
		const at = require("node:path"),
			skip = JSON.parse(proc.env.TESTOISE_HITS_SKIP),
			keep = (kind, p) => {
				if (p instanceof URL) p = p.pathname;
				else if (Buf.isBuffer(p)) p = String(p);
				if (typeof p !== "string") return;
				const full = at.resolve(p);
				if (!skip.some((d) => full === d || full.startsWith(d + "/")))
					saw.set(kind + full, 1);
			};
		const watch = (of, names, kind) => {
			for (const n of names) {
				const was = of?.[n];
				if (typeof was !== "function") continue;
				const now = function (p, ...rest) {
					keep(kind, p);
					return was.call(this, p, ...rest);
				};
				Object.assign(now, was);
				try {
					of[n] = now;
				} catch {}
			}
		};
		for (const of of [fs, fs.promises]) {
			watch(
				of,
				[
					"readFileSync",
					"readFile",
					"openSync",
					"open",
					"createReadStream",
					"copyFileSync",
					"copyFile",
				],
				"r",
			);
			watch(of, ["readdirSync", "readdir", "opendirSync", "opendir"], "d");
			watch(
				of,
				[
					"statSync",
					"stat",
					"lstatSync",
					"lstat",
					"existsSync",
					"exists",
					"accessSync",
					"access",
					"realpathSync",
					"realpath",
					"readlinkSync",
					"readlink",
				],
				"e",
			);
			for (const n of [
				"globSync",
				"glob",
				"cpSync",
				"cp",
				"watch",
				"watchFile",
			])
				watchCall(of, n, "a read that is not followed (glob, cp, watch)");
		}
		const each = (mod, names, why) => {
			const of = require(mod);
			for (const n of names) watchCall(of, n, why);
		};
		each(
			"node:child_process",
			[
				"spawn",
				"spawnSync",
				"exec",
				"execSync",
				"execFile",
				"execFileSync",
				"fork",
			],
			"another program",
		);
		each("node:worker_threads", ["Worker"], "another program");
		each(
			"node:crypto",
			[
				"randomBytes",
				"randomUUID",
				"randomInt",
				"randomFill",
				"randomFillSync",
				"generateKey",
				"generateKeySync",
				"generateKeyPair",
				"generateKeyPairSync",
			],
			"crypto",
		);
		for (const m of ["node:http", "node:https"])
			each(m, ["request", "get"], "network");
		each("node:net", ["connect", "createConnection"], "network");
		each("node:tls", ["connect"], "network");
		each("node:dns", ["lookup", "resolve"], "network");
		watchCall(require("node:dns").promises, "lookup", "network");
		each(
			"node:os",
			[
				"hostname",
				"cpus",
				"freemem",
				"totalmem",
				"uptime",
				"loadavg",
				"networkInterfaces",
				"userInfo",
			],
			"the machine",
		);
	}
	const noteDown = (path, out) => {
		if (g.__sts) noted("a stack or a line number");
		// Four flags at a time: nearly all of them are not set, and the array is long.
		const h = __hit,
			words = new Uint32Array(
				h.buffer,
				0,
				(+proc.env.TESTOISE_HITS_N + 3) >> 2,
			),
			bits = Buf.alloc((words.length + 1) >> 1);
		let last = 0;
		for (let w = 0; w < words.length; w++) {
			const v = words[w];
			if (v === 0) continue;
			const b = (v & 1) | ((v >> 7) & 2) | ((v >> 14) & 4) | ((v >> 21) & 8);
			bits[w >> 1] |= w & 1 ? b << 4 : b;
			last = (w >> 1) + 1;
		}
		noteDown.write(
			HITS + "/" + Bun.hash(path).toString(36),
			JSON.stringify({
				file: path,
				ms: Math.round(out.all),
				saw: [...saw.keys()],
				bits: bits.toString("base64", 0, last),
			}),
		);
	};
	noteDown.write = fs.writeFileSync.bind(fs);
	// Which variables a file asked for: a kept result depends on those and no others.
	const watchProcess = (p) => {
		const asked = Object.create(null),
			read = (k) => {
				if (typeof k === "string" && !asked[k]) {
					asked[k] = 1;
					saw.set("%" + k, 1);
				}
			};
		const env = new Proxy(p.env, {
			get: (t, k) => {
				read(k);
				return t[k];
			},
			has: (t, k) => {
				read(k);
				return k in t;
			},
			getOwnPropertyDescriptor: (t, k) => {
				read(k);
				return Reflect.getOwnPropertyDescriptor(t, k);
			},
			ownKeys: (t) => {
				saw.set("%*", 1);
				return Reflect.ownKeys(t);
			},
		});
		Object.defineProperty(p, "env", {
			value: env,
			writable: true,
			enumerable: true,
			configurable: true,
		});
		for (const n of ["uptime", "memoryUsage", "cpuUsage", "resourceUsage"])
			watchCall(p, n, "real clock");
		watchCall(p, "hrtime", "real clock");
		watchCall(raw.get(p.hrtime) ?? p.hrtime, "bigint", "real clock");
		watchCall(p, "dlopen", "a read that is not followed (a native library)");
		watchCall(p, "binding", "a read that is not followed (a native library)");
	};
	const text = (f) => {
		const t =
			raw.get(Function.prototype.toString) ?? Function.prototype.toString;
		return t
			.call(f)
			.replace(/\(__h\[\d+\]=1,([\w$]+)\)/g, "$1")
			.replace(/;__h\[\d+\]=1;/g, "");
	};
	return {
		// Its own names are not the page's: they stay what they are.
		lend: (lent) => {
			for (const n of ["__h", "__qc", "__st", "__sts", "__raw"]) lent.add(n);
		},
		clock: () => {
			realDates.add(g.Date);
		},
		common: (ownProcess) => {
			if (HITS) watchProcess(ownProcess);
			watchPage();
		},
		watch: watchPage,
		realtime: () => {
			if (HITS) noted("real clock");
		},
		fakes: (modern) => {
			if (HITS) watchFake(modern);
		},
		done: (path, out) => {
			if (HITS) noteDown(path, out);
		},
		text,
	};
};
