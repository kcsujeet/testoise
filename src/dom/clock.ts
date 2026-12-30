// Timers that never make anyone sit idle.
// A zero timer waits N turns of the event loop, in the order asked, so finished work settles first. Under `bun test` it
// is the runtime's own instead: there a project's work takes real time between turns (an `import()` that loads, a
// `setImmediate` loop), and a timer that comes after two turns runs in the middle of it. Under testoise runner it waits
// turns again (`g.__turnTimers`): its program has a project compiled in, and a zero timer of 1 ms costs CPU there.
// A longer one waits its time while there is work; once nothing has been left to do for QUIET turns the clock jumps to the next one.
// A short wait (a frame, a 20 ms buffer) is over after a third of its time even while there is work: the work itself is about
// three times faster than on jsdom, and what ended inside a test there must not spill into the next one here.
// Order is kept, and Date and performance.now jump along. While a request is out, time passes as usual.
const g = globalThis as any,
	st = g.setTimeout,
	ct = g.clearTimeout,
	iv = g.setInterval,
	ci = g.clearInterval,
	si = g.setImmediate,
	N = 2;
const QUIET = 12,
	SHORT = 50,
	FASTER = 3,
	FINISH = 1000,
	perf = g.performance,
	real = perf.now.bind(perf);
// Vitest keeps its own timers for its own limits, so there the clock starts after it (g.__clockLater).
const start = () => {
	{
		let q: any[] = [],
			turn = 0,
			pumping = false,
			n = 1e9;
		const byId = new Map<number, any>();
		const own = !!g.Bun && !g.__turnTimers;
		const ready = (h: any) => real() - h.at >= 1; // a real zero timer is due after 1 ms, however few turns that was
		// Node runs what `setImmediate` asked for first, and React does its work there: a zero timer waits for that too.
		let asked = 0,
			busy = -N;
		const due = (h: any) =>
			(!asked && h.due <= turn && busy + N <= turn) || ready(h);
		if (g.setImmediate && !own) {
			const immediate = (f: any, ...a: any[]) => {
				asked++;
				const h = si(() => {
					open.delete(h);
					asked--;
					busy = turn;
					f(...a);
				});
				open.add(h);
				return h;
			};
			const open = new Set<any>(),
				none = g.clearImmediate;
			g.setImmediate = Object.assign(immediate, si);
			g.clearImmediate = (h: any) => {
				if (open.delete(h)) asked--;
				none(h);
			};
		}
		// While a file's last jobs are let finish, what one throws fails nothing: a runner is done with the file, and on
		// jsdom these die with the window.
		let draining = false;
		const call = (f: any, a: any[]) => {
			if (!draining) return f(...a);
			try {
				f(...a);
			} catch {}
		};
		// All that is due runs in one go, as in Node: promises settle between two timers, but no other turn gets in.
		const tick = g.process?.nextTick,
			micro = g.queueMicrotask,
			soon = tick ? (f: any) => micro(() => tick(f)) : si;
		const pump = () => {
			turn++;
			go();
		};
		const go = () => {
			let i = 0,
				more = false;
			try {
				while (i < q.length && due(q[i])) {
					const h = q[i++];
					if (!h.f) continue;
					const f = h.f;
					h.f = null;
					byId.delete(h.id);
					more = true;
					call(f, h.a);
					break;
				}
			} finally {
				if (i) q = q.slice(i);
				if (more && q.length && due(q[0])) soon(go);
				else if (q.length) si(pump);
				else pumping = false;
			}
		};
		// The runtime's own zero timer. It stays queued until it has run: frames and the clock read the queue.
		const run = (h: any) => {
			const i = q.indexOf(h);
			if (i >= 0) q.splice(i, 1);
			const f = h.f;
			if (!f) return;
			h.f = null;
			byId.delete(h.id);
			call(f, h.a);
		};
		class Soon {
			due = turn + N;
			at = real();
			id = ++n;
			constructor(
				public f: any,
				public a: any[],
			) {
				byId.set(this.id, this);
			}
			ref() {
				return this;
			}
			unref() {
				return this;
			}
			hasRef() {
				return !!this.f;
			}
			refresh() {
				return this;
			}
			close() {
				this.f = null;
				byId.delete(this.id);
			}
			[Symbol.toPrimitive]() {
				return this.id;
			}
		}

		let off = 0,
			spent = 0,
			late: Late[] = [],
			looking = false,
			quiet = 0,
			out = 0;
		const now = () => real() + off;
		const put = (h: Late) => {
			let i = late.length;
			while (i && late[i - 1]!.due > h.due) i--;
			late.splice(i, 0, h);
			quiet = 0;
			if (!looking) {
				looking = true;
				si(look);
			} else if (resting) {
				// Something new to wait for: no need to sit out the rest first.
				ct(resting);
				resting = null;
				si(look);
			}
		};
		// Who asked: noted cheaply, read only when a test file ends with the wait still open.
		const E = g.Error,
			asker = () => {
				const n = E.stackTraceLimit;
				E.stackTraceLimit = 6;
				const e = new E();
				E.stackTraceLimit = n;
				return e;
			};
		class Late {
			from: any;
			due = 0;
			at = real();
			id = ++n;
			constructor(
				public f: any,
				public ms: number,
				public a: any[],
				public every: boolean,
			) {
				if (!every && ms <= FINISH && g.__keeps) this.from = asker();
				this.due = Math.ceil(now() + ms);
				byId.set(this.id, this);
				put(this);
			}
			ref() {
				return this;
			}
			unref() {
				return this;
			}
			hasRef() {
				return !!this.f;
			}
			refresh() {
				if (this.f) {
					const i = late.indexOf(this);
					if (i >= 0) late.splice(i, 1);
					this.at = real();
					this.due = Math.ceil(now() + this.ms);
					put(this);
				}
				return this;
			}
			close() {
				this.f = null;
				byId.delete(this.id);
				const i = late.indexOf(this);
				if (i >= 0) late.splice(i, 1);
			}
			[Symbol.toPrimitive]() {
				return this.id;
			}
		}
		// At most as far ahead in one test as a test may last.
		const MOST = 5000;
		const look = () => {
			if (!late.length || g.__fakeClock) {
				looking = false;
				return;
			}
			quiet = q.length || out ? 0 : quiet + 1;
			const next = late[0]!,
				wait = next.due - now(),
				over = !out && next.ms < SHORT && real() - next.at >= next.ms / FASTER;
			if (wait > 0) {
				if (g.__realTime) return void rest(1);
				if (quiet < QUIET && !over) return void (out ? rest(1) : si(look));
				if (spent + wait > MOST) return void rest(Math.min(wait, 5));
				// By whole milliseconds, or Date could show 999 after a wait of 1000.
				off += Math.ceil(wait);
				spent += wait;
			}
			quiet = 0;
			// As in Node, promises settle between two timers that are due together.
			const at = now();
			const fire = () => {
				const h = late[0];
				if (!h || h.due > at) return void si(look);
				late.shift();
				const f = h.f;
				if (h.every) {
					h.at = real();
					h.due = Math.ceil(at + h.ms);
					put(h);
				} else {
					h.f = null;
					byId.delete(h.id);
				}
				try {
					call(f, h.a);
				} finally {
					if (late[0] && late[0].due <= at) soon(fire);
					else si(look);
				}
			};
			fire();
		};
		let resting: any = null;
		const rest = (ms: number) => {
			resting = st(() => {
				resting = null;
				look();
			}, ms);
		};
		g.__testStart = () => {
			spent = 0;
		};
		// The page's own time, which a test's fake timers cannot replace or set back: frames are counted on it.
		g.__now = now;
		g.__realNow = real;
		// Is a zero timer still waiting that was set before this moment of the real clock? (They run in the order set.)
		g.__queuedBefore = (t: number) => {
			if (g.__fakeClock) return false;
			const h = q.find((h) => h.f);
			return !!h && h.at < t;
		};
		// Is this clock running, with no zero timer waiting on it?
		g.__idle = () => !g.__fakeClock && !q.some((h) => h.f);
		// Is a longer timer due by this time of the page?
		g.__dueBy = (t: number) =>
			!g.__fakeClock && late.length > 0 && late[0]!.due <= t;
		// Moves the clock on, for a frame that comes early.
		g.__skip = (ms: number) => {
			if (g.__fakeClock || g.__realTime || spent + ms > MOST) return;
			off += Math.ceil(ms);
			spent += ms;
		};
		// Waits until what is due now has run (at most `ms`): a job cut off half way leaves its library thinking it still runs.
		// The same for the next animation frame. A loop that never ends is left after a few.
		g.__drain = (ms = 50) =>
			new Promise<void>((done) => {
				spent = 0;
				draining = true;
				const end = real() + ms,
					last = now() + 60,
					see = () =>
						(q.length ||
							(late.length &&
								!g.__fakeClock &&
								late[0]!.ms <= 20 &&
								late[0]!.due < last)) &&
						real() < end
							? si(see)
							: finish(done);
				see();
			});
		// A package that stays loaded gets to finish its short waits, or it would believe forever that they still run:
		// react-aria, for one, ignores the mouse until 500 ms after a touch.
		const finish = (done: () => void) => {
			const last = now() + FINISH;
			if (!g.__fakeClock && g.__keeps)
				for (const h of [...late]) {
					if (!h.f || !h.from || h.due > last || !g.__keeps(h.from)) continue;
					const f = h.f;
					h.close();
					off += Math.max(0, Math.ceil(h.due - now()));
					try {
						f(...h.a);
					} catch {} // no test is left to blame
				}
			si(() => {
				draining = false;
				done();
			});
		};
		g.__clearTimers = () => {
			for (const h of byId.values()) h.f = null;
			q = [];
			late = [];
			byId.clear();
			spent = out = 0;
			g.__clearFrames?.();
		};
		g.__clockBack = () => {
			if (late.length && !looking) {
				looking = true;
				si(look);
			}
		};

		g.setTimeout = Object.assign((f: any, ms?: any, ...a: any[]) => {
			if (typeof f !== "function" || g.__fakeClock) return st(f, ms, ...a);
			// As a browser takes it: a whole number, the fraction cut off (33.34 ms is over before two frames are).
			ms = ms >= 2 ** 31 ? ms | 0 : Math.trunc(ms);
			if (ms > 1) return new Late(f, ms, a, false);
			const h = new Soon(f, a);
			q.push(h);
			if (own) st(run, 0, h);
			else if (!pumping) {
				pumping = true;
				si(pump);
			}
			return h;
		}, st);
		g.setInterval = Object.assign(
			(f: any, ms?: any, ...a: any[]) =>
				typeof f !== "function" || g.__fakeClock
					? iv(f, ms, ...a)
					: new Late(f, Math.max(1, Math.trunc(ms) || 1), a, true),
			iv,
		);
		g.__pageTimeout = g.setTimeout;
		const stop = (old: any) => (h: any) =>
			h instanceof Soon || h instanceof Late
				? h.close()
				: byId.has(h)
					? byId.get(h).close()
					: old(h);
		g.clearTimeout = stop(ct);
		g.clearInterval = stop(ci);

		{
			const D = Date,
				// React reads `performance.now` around each piece of its work: nothing else is asked until the clock has jumped,
				// and then the time just read is handed on, so that it is not read twice.
				ahead = (t?: number) =>
					off === 0 || g.__fakeClock || g.__timeSet?.(t) ? 0 : off;
			const When: any = function (this: any, ...a: any[]): any {
				if (!new.target) return new D(D.now() + ahead()).toString();
				if (new.target === When && a.length < 2)
					return new D(a.length ? a[0] : D.now() + Math.round(ahead()));
				return Reflect.construct(
					D,
					a.length ? a : [D.now() + Math.round(ahead())],
					new.target === When ? D : new.target,
				);
			};
			When.prototype = D.prototype;
			When.now = () => D.now() + Math.round(ahead());
			When.parse = D.parse;
			When.UTC = D.UTC;
			Object.defineProperty(When, "name", { value: "Date" });
			Object.defineProperty(When, "length", { value: 7 });
			g.Date = When;
			if (!g.__fixedLanguage) Reflect.set(D.prototype, "constructor", When);
			try {
				Object.defineProperty(perf, "now", {
					value: () => {
						const t = real();
						return t + ahead(t);
					},
					configurable: true,
					writable: true,
				});
			} catch {}
			g.__requestOut = (n: number) => {
				out += n;
			};
			g.__waits = () => out > 0;
			// Counted until the answer is there, and again while its body is read.
			const during = (p: any) => {
				out++;
				const back = () => {
					out--;
				};
				p.then(back, back);
				return p;
			};
			const ask = g.fetch;
			if (ask)
				g.fetch = Object.assign((...a: any[]) => {
					return during(ask(...a)).then((r: any) => {
						for (const k of [
							"json",
							"text",
							"arrayBuffer",
							"blob",
							"formData",
						]) {
							const read = r?.[k];
							if (typeof read === "function")
								Object.defineProperty(r, k, {
									value: () => during(read.call(r)),
									configurable: true,
									writable: true,
								});
						}
						return r;
					});
				}, ask);
		}
	}
};
if (g.__clockLater)
	g.__startClock = () => {
		g.__startClock = () => {};
		start();
	};
else start();
