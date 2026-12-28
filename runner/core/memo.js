// The run's half of "a style is computed once". A style is kept with everything that was read to compute it and is used again
// only when all of that reads the same. What was read is found by running the twins (pure.ts) once: they read through __g and
// friends, and they stop, before doing it, at a call or a write that is not known to be harmless.
globalThis.__M = (() => {
	const registry = new WeakMap(),
		own = new WeakSet(),
		STOP = Symbol("stop"),
		THUNK = Symbol("thunk"),
		KEYS = Symbol("keys"),
		THEME = Symbol("theme"),
		LIST_ = Symbol("list"),
		UNDEF = Symbol("undefined"),
		nativeKeys = Object.keys;
	const stats = { hit: 0, miss: 0, kept: 0, off: 0, why: {}, diff: 0 };
	const keysOf = globalThis.__list ?? Object.keys;
	let S = null;
	const CHECK = !!process.env.E2CHECK,
		CHECK_FILE = process.env.E2CHECK,
		STATS = process.env.E2STATS,
		report = (file, x) =>
			require("node:fs").appendFileSync(file, JSON.stringify(x) + "\n");
	let id = 0;
	const tell = () => {
		if (STATS) report(STATS, { id: (id ||= Math.random()), ...stats });
	};
	let at = null;
	const stop = (why) => {
		if (STATS) {
			if (/^(walk|too much|function in)/.test(why))
				why += " @ " + String(at).slice(0, 90).replace(/\s+/g, " ");
			stats.why[why] = (stats.why[why] || 0) + 1;
		}
		throw STOP;
	};
	const isObj = (v) =>
		v !== null && (typeof v === "object" || typeof v === "function");
	const fresh = (v) => {
		if (isObj(v)) S.fresh.add(v);
		return v;
	};
	// The theme is read, never compared by itself: another object that reads the same gives the same style.
	const note = (h, k, v) => {
		let keys = S.seen.get(h);
		if (keys === undefined) S.seen.set(h, (keys = new Map()));
		// Read twice and found the same: once is enough. (Not the same means the run itself changed it: then nothing is kept.)
		// (An undefined that was read is kept under a stand-in, so that one question to the map is enough.)
		let was = keys.get(k);
		if (was !== undefined) {
			if (was === UNDEF) was = undefined;
			if (
				was !== v &&
				h !== THUNK &&
				!((k === KEYS || k === LIST_) && same(was, v))
			)
				stop("changed while read");
			return;
		}
		keys.set(k, v === undefined ? UNDEF : v);
		S.obs.push(
			h === S.theme && h !== null && typeof h === "object" ? THEME : h,
			k,
			v,
		);
		if (S.obs.length > 900) stop("too much read");
	};
	const get = (o, k) => {
		const v = o[k];
		if (o === S.root) {
			if (typeof k !== "string" || k in Object.prototype)
				stop("odd prop " + String(k));
			S.names[k] = 1;
		} else if (!S.fresh.has(o)) note(o, k, v);
		return v;
	};
	// The names an object has (for a list, also how long it is), checked name by name: no list is put together to compare.
	const same = (a, b) => {
		const n = a.length;
		if (b.length !== n) return false;
		for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
		return true;
	};
	const names_ = (o) => {
		if (Array.isArray(o)) note(o, "length", o.length);
		note(o, KEYS, nativeKeys(o));
	};
	// A list that is only walked (by a method of lists, or as a style): what is read is how long it is and what it holds, by number.
	// Kept as one copy and compared number by number, which costs a small part of reading each place by its name. A list with a
	// hole or an undefined in it is kept name by name, as any object.
	const walked = (o) => {
		if (
			!Array.isArray(o) ||
			S.fresh.has(o) ||
			Object.getPrototypeOf(o) !== Array.prototype
		)
			return false;
		const copy = [];
		for (let i = 0; i < o.length; i++) {
			const v = o[i];
			if (v === undefined) return false;
			copy.push(v);
		}
		note(o, LIST_, copy);
		return true;
	};
	// As a style, Emotion also asks a list whether it is one of its own kinds of value.
	const walkedStyle = (o) =>
		walked(o) &&
		(note(o, "anim", o.anim),
		note(o, "styles", o.styles),
		note(o, "__emotion_styles", o.__emotion_styles),
		true);
	// Everything in an object is about to be read.
	const all = (o) => {
		if (!isObj(o) || S.fresh.has(o)) return o;
		if (typeof o === "function") stop("walk function");
		if (o === S.root) stop("walk props");
		const p = Object.getPrototypeOf(o);
		if (p !== Object.prototype && p !== Array.prototype && p !== null)
			stop("walk odd object");
		if (Object.getOwnPropertySymbols(o).length) stop("symbol keys");
		names_(o);
		for (const k of nativeKeys(o)) note(o, k, o[k]);
		return o;
	};
	// Emotion looks a string of this shape up among the class names it has made: then the style depends on those.
	const text = (v) => {
		if (typeof v === "string" && v.startsWith(S.key)) stop("class name");
		return v;
	};
	const deep = (o, n) => {
		if (!isObj(o)) return text(o);
		// (A component as a selector: always the same name.)
		if (typeof o === "function") {
			if (o.__emotion_styles !== undefined) return;
			stop("function in object");
		}
		if (n > 8) stop("deep");
		if (walkedStyle(o)) {
			for (let i = 0; i < o.length; i++) deep(o[i], n + 1);
			return;
		}
		const local = S.fresh.has(o);
		if (!local) names_(o);
		for (const k of nativeKeys(o)) {
			const v = o[k];
			if (!local) note(o, k, v);
			// (Emotion reads a keyframes object's name and styles, never its toString.)
			if (!(k === "toString" && o.anim === 1)) deep(v, n + 1);
		}
	};
	const builtins = new Map();
	const allow = (holder, names, kind) => {
		for (const n of names.split(" "))
			if (typeof holder[n] === "function") builtins.set(holder[n], kind);
	};
	allow(
		String.prototype,
		"split slice substring substr replace replaceAll toUpperCase toLowerCase trim trimStart trimEnd startsWith endsWith includes indexOf lastIndexOf charAt charCodeAt codePointAt padStart padEnd repeat concat at match toString valueOf localeCompare",
		"plain",
	);
	allow(Number.prototype, "toFixed toString toPrecision valueOf", "plain");
	allow(
		Math,
		"abs ceil floor round max min pow sqrt trunc sign log log2 log10 exp hypot cbrt",
		"plain",
	);
	allow(Number, "isNaN isFinite isInteger parseFloat parseInt", "plain");
	allow(Array, "isArray", "look");
	allow(Array, "from", "read");
	allow(
		Array.prototype,
		"map filter join includes indexOf lastIndexOf find findIndex some every reduce flatMap flat slice concat at forEach entries keys values",
		"read",
	);
	allow(
		Array.prototype,
		"push pop shift unshift splice sort reverse fill",
		"write",
	);
	allow(Object, "keys values entries fromEntries", "read");
	builtins.set(keysOf, "read");
	allow(Object, "assign", "assign");
	allow(Object, "freeze", "write");
	allow(Object.prototype, "hasOwnProperty toString", "read");
	allow(JSON, "stringify", "prims");
	const globals = new Set([
		String,
		Number,
		Boolean,
		parseInt,
		parseFloat,
		isNaN,
		isFinite,
		Array,
		Object,
	]);
	const trusted = new Set();
	const callee = (f) => {
		if (typeof f !== "function") stop("call of " + typeof f);
		const r = registry.get(f);
		if (r !== undefined) {
			if (r.a === null) r.a = [r.make()];
			const t = r.a[r.i];
			if (t === undefined) stop("twin not there yet");
			return t;
		}
		if (own.has(f)) return f;
		if (
			f === String ||
			f === Number ||
			f === Boolean ||
			f === parseInt ||
			f === parseFloat ||
			f === isNaN ||
			f === isFinite
		)
			return (v, ...more) => f(prim(v), ...more);
		if (trusted.has(f))
			return (...a) => {
				for (let i = 0; i < a.length; i++)
					if (i > 0 || !(a[i] && a[i].raw)) deep(a[i], 0);
				return fresh(f(...a));
			};
		stop(
			"unknown function " +
				(f.name || "?") +
				" " +
				String(f).slice(0, 60).replace(/\s+/g, " "),
		);
	};
	const prim = (v) => {
		if (isObj(v)) stop("object as text");
		return v;
	};
	function* pairs(it) {
		for (const p of it) yield fresh(p);
	}
	const method = (o, k) => {
		if (o === null || o === undefined) stop("method of nothing");
		const f = o === S.root ? get(o, k) : (note(o, k, o[k]), o[k]);
		const kind = builtins.get(f);
		if (kind === undefined) {
			const t = callee(f);
			return t;
		}
		return (...args) => {
			if (o === S.root) stop("method on props");
			if (kind === "plain") {
				for (let i = 0; i < args.length; i++)
					if (isObj(args[i]) && !(args[i] instanceof RegExp))
						args[i] =
							typeof args[i] === "function"
								? callee(args[i])
								: stop("object argument");
			} else if (kind === "read") {
				if (
					(k === "includes" || k === "indexOf" || k === "lastIndexOf") &&
					args[0] !== null &&
					args[0] === S.theme
				)
					stop("identity of the theme");
				if (isObj(o) && o !== Object && o !== Array && !walked(o)) all(o);
				for (let i = 0; i < args.length; i++)
					args[i] =
						typeof args[i] === "function" ? callee(args[i]) : all(args[i]);
			} else if (kind === "write") {
				const target = o === Object ? args[0] : o;
				if (!S.fresh.has(target)) stop("write to " + k);
				for (let i = 0; i < args.length; i++)
					if (typeof args[i] === "function") args[i] = callee(args[i]);
			} else if (kind === "assign") {
				if (!S.fresh.has(args[0])) stop("assign");
				for (let i = 1; i < args.length; i++) all(args[i]);
			} else if (kind === "prims") args.forEach(prim);
			// A global or sticky expression remembers where it was.
			for (const a of args)
				if (a instanceof RegExp && a.lastIndex !== 0) stop("used regexp");
			const r = Reflect.apply(f, o, args);
			// The pairs `entries` hands out are made for this call: nobody else holds them, so reading them says nothing. (Kept and
			// checked, they were most of what a kept style had to read.)
			if (f === Object.entries) for (let i = 0; i < r.length; i++) fresh(r[i]);
			else if (f === Array.prototype.entries) return fresh(pairs(r));
			// What these build is new; an object found inside it is not.
			return isObj(r) &&
				kind !== "write" &&
				k !== "find" &&
				k !== "at" &&
				k !== "reduce"
				? fresh(r)
				: r;
		};
	};
	globalThis.__H = {
		__N: (f, a, i) => (
			registry.set(
				f,
				i === undefined ? { make: a, a: null, i: 0 } : { make: null, a, i },
			),
			f
		),
		__stop: stop,
		__g: get,
		__go: (o, k) => (o === null || o === undefined ? undefined : get(o, k)),
		__m: method,
		__om: (o, k) =>
			o === null || o === undefined ? stop("optional chain") : method(o, k),
		__mo: (o, k) =>
			o[k] === null || o[k] === undefined
				? stop("optional call")
				: method(o, k),
		__c: callee,
		__co: (f) => (f === null || f === undefined ? f : callee(f)),
		__t: (f) => (own.add(f), S.fresh.add(f), f),
		__o: fresh,
		__obj: (o) =>
			o === null || o === undefined ? stop("destructure nothing") : o,
		__all: all,
		// A list that is taken apart (`const [a, b] = list`) is read as a list, not by the names it has.
		__arr: (o) => (
			(Array.isArray(o) &&
				Object.getOwnPropertySymbols(o).length === 0 &&
				walked(o)) ||
				all(o),
			o
		),
		__rest: (o, taken) => {
			all(o);
			const r = {};
			for (const k of keysOf(o)) if (!taken.includes(k)) r[k] = o[k];
			return fresh(r);
		},
		__in: (k, o) => {
			if (o === S.root) stop("in props");
			const v = k in o;
			note(o, k, o[k]);
			if (k in o !== (o[k] !== undefined)) stop("in: undefined value");
			return v;
		},
		__eq: (a, b) => {
			if (
				(isObj(a) || isObj(b)) &&
				S.theme !== null &&
				(a === S.theme || b === S.theme || a === S.root || b === S.root)
			)
				stop("identity of the theme");
			return a === b;
		},
		__w: (o) => (S.fresh.has(o) ? o : stop("write")),
		__s: prim,
		__b: (thunk) => {
			const v = thunk();
			note(thunk, THUNK, v);
			return v;
		},
	};
	// One value a style list holds, worked out as handleInterpolation would, with everything read on the way noted.
	const resolve = (v, props, n) => {
		if (typeof v === "function") {
			if (v.__emotion_styles !== undefined) return v;
			if (n > 8) stop("loop");
			at = v;
			return resolve(callee(v)(props), props, n + 1);
		}
		if (Array.isArray(v)) {
			if (!S.fresh.has(v) && !walkedStyle(v)) {
				names_(v);
				v.forEach((x, i) => note(v, i, x));
			}
			return v.map((x) => resolve(x, props, n + 1));
		}
		if (isObj(v)) deep(v, 0);
		else text(v);
		return v;
	};
	const MAX = 48,
		OFF = !!process.env.E2OFF;
	const make = () =>
		OFF ? undefined : { list: [], misses: 0, hits: 0, off: false };
	const find = (memo, props, theme, cache, ci, styles, key, serialize, own) => {
		const list = memo.list,
			registered = cache.registered,
			prefix = cache.key;
		next: for (let e = 0; e < list.length; e++) {
			const x = list[e];
			// (A spy put in Emotion's place is a different function: then everything runs.)
			if (
				x.cache !== registered ||
				x.key !== prefix ||
				x.ci !== ci ||
				x.serialize !== serialize
			)
				continue;
			// The props that were there when they were read, each asked for by its name: the other props are not looked at. The one an
			// entry last differed by is moved to the front: most entries that do not fit are told apart by it.
			const p = x.props;
			for (let i = 0; i < p.length; i += 2) {
				if (props[p[i]] !== p[i + 1]) {
					if (i > 0) {
						const k = p[i],
							v = p[i + 1];
						p[i] = p[0];
						p[i + 1] = p[1];
						p[0] = k;
						p[1] = v;
					}
					continue next;
				}
			}
			// The names that were read and were not there must still not be: they are asked for by name, and only with very many
			// of them is walking the props that are there cheaper (starting a walk of React's frozen props costs as much as two dozen reads).
			const none = x.none;
			if (none.length < 24) {
				for (let i = 0; i < none.length; i++)
					if (props[none[i]] !== undefined) continue next;
			} else {
				const gone = x.gone;
				for (const k in props)
					if (gone[k] === 1 && props[k] !== undefined) continue next;
			}
			const o = x.obs;
			for (let i = 0; i < o.length; i += 3) {
				let h = o[i];
				if (h === THEME) h = theme;
				const k = o[i + 1];
				// (Almost all are plain reads by a name or a number: asked for first, with one question instead of three.)
				if (typeof k !== "symbol") {
					if (h[k] !== o[i + 2]) continue next;
				} else if (k === LIST_) {
					if (!same(o[i + 2], h)) continue next;
				} else if (k === KEYS) {
					if (!same(nativeKeys(h), o[i + 2])) continue next;
				} else if ((k === THUNK ? h() : h[k]) !== o[i + 2]) continue next;
			}
			if (e > 0) {
				for (let j = e; j > 0; j--) list[j] = list[j - 1];
				list[0] = x;
			}
			memo.hits++;
			if (STATS) {
				if (++stats.hit % 50 === 0) tell();
			}
			if (CHECK) {
				let merged = props;
				if (!own) {
					merged = {};
					for (const k in props) merged[k] = props[k];
					merged.theme = theme;
				}
				const now = serialize(styles.concat(key), cache.registered, merged);
				if (
					now.styles !== x.serialized.styles ||
					now.name !== x.serialized.name
				) {
					stats.diff++;
					report(CHECK_FILE, { kept: x.serialized.styles, now: now.styles });
				}
			}
			return x.serialized;
		}
		return undefined;
	};
	const record = (
		memo,
		styles,
		ci,
		key,
		props,
		theme,
		cache,
		serialized,
		serialize,
	) => {
		stats.miss++;
		tell();
		if (memo.off) {
			if (STATS) stats.why["miss: off"] = (stats.why["miss: off"] || 0) + 1;
			return;
		}
		if (STATS) {
			const w = "miss: " + (memo.list.length === 0 ? "first" : "variant");
			stats.why[w] = (stats.why[w] || 0) + 1;
		}
		if (++memo.misses > 64 && memo.hits * 2 < memo.misses) {
			memo.off = true;
			memo.list.length = 0;
			stats.off++;
			return;
		}
		const was = S;
		S = {
			root: props,
			theme: props.theme,
			key: cache.key + "-",
			names: { __proto__: null },
			obs: [],
			seen: new Map(),
			fresh: new WeakSet(),
		};
		try {
			const out = styles.map((v) => resolve(v, props, 0));
			for (const c of key) out.push(c);
			const again = serialize(out, cache.registered, props);
			if (
				again.name !== serialized.name ||
				again.styles !== serialized.styles ||
				!!again.next !== !!serialized.next
			)
				stop("twin differs");
			const read = [],
				none = [],
				gone = { __proto__: null };
			for (const k in S.names) {
				if (k === "theme") continue;
				const v = props[k];
				if (v === undefined) {
					none.push(k);
					gone[k] = 1;
					continue;
				}
				if (!Object.prototype.propertyIsEnumerable.call(props, k))
					stop("hidden prop");
				read.push(k, v);
			}
			if (memo.list.length >= MAX) memo.list.pop();
			memo.list.unshift({
				cache: cache.registered,
				key: cache.key,
				ci,
				props: read,
				none,
				gone,
				obs: S.obs,
				serialized,
				serialize,
			});
			stats.kept++;
		} catch (e) {
			if (e !== STOP && STATS) {
				const w = "threw " + String(e && e.message).slice(0, 80);
				stats.why[w] = (stats.why[w] || 0) + 1;
			}
			// Once it stops it would stop again.
			if (memo.hits === 0 && memo.misses > 2) memo.off = true;
		} finally {
			S = was;
		}
	};
	return {
		make,
		find,
		record,
		stats,
		trust: (f) => {
			if (typeof f === "function") trusted.add(f);
		},
	};
})();
