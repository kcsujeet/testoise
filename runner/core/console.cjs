// What a test file leaves behind for the report, beside its results. Nothing here runs unless a test prints, fails, or a flag asks.
const fs = require("node:fs"),
	{ format } = require("node:util");

// The page's console, keeping what is printed and from where, as Jest's own buffered console does.
module.exports = (c, out, real) => {
	let depth = 0;
	const counts = new Map(),
		times = new Map();
	const put = (type, message) => {
		const list = (out.console ??= []);
		if (list.length > 5000) return;
		list.push({
			type,
			message: depth ? message.replace(/^/gm, "  ".repeat(depth)) : message,
			stack: new Error().stack,
		});
	};
	for (const k of ["debug", "error", "info", "log", "warn"])
		c[k] = (...a) => put(k, format(...a));
	c.dir = (x) => put("dir", format("%O", x));
	c.dirxml = (...a) => put("dirxml", format(...a));
	c.table = (x) => put("log", format(x));
	c.trace = (...a) =>
		put(
			"log",
			"Trace: " +
				format(...a) +
				"\n" +
				new Error().stack.split("\n").slice(2).join("\n"),
		);
	c.assert = (ok, ...a) => {
		if (!ok)
			put("assert", "Assertion failed" + (a.length ? ": " + format(...a) : ""));
	};
	const colour = !!+(process.env.FORCE_COLOR ?? "0");
	c.group = c.groupCollapsed = (...a) => {
		depth++;
		if (a.length) {
			const t = format(...a);
			put(
				"group",
				colour
					? "\x1b[1m" + t.replace(/\n/g, "\x1b[22m\n\x1b[1m") + "\x1b[22m"
					: t,
			);
		}
	};
	c.groupEnd = () => {
		if (depth) depth--;
	};
	c.count = (l = "default") => {
		counts.set(l, (counts.get(l) ?? 0) + 1);
		put("count", `${l}: ${counts.get(l)}`);
	};
	c.countReset = (l = "default") => {
		counts.set(l, 0);
	};
	c.time = (l = "default") => {
		times.set(l, real.now());
	};
	c.timeEnd = c.timeLog = (l = "default") => {
		if (times.has(l))
			put("time", `${l}: ${Math.round(real.now() - times.get(l))} ms`);
	};
	return c;
};

// The engine's stack can leave the message out; Jest's formatting reads it there.
const whole = (e) => {
	if (!e || typeof e !== "object") return String(e);
	const m = String(e.message ?? ""),
		s = e.stack;
	if (!s) return m;
	return m && !s.includes(m) ? `${e.name || "Error"}: ${m}\n${s}` : s;
};
const info = (e, depth = 0) => {
	const x = Array.isArray(e) ? (e[0] ?? e[1]) : e;
	return x && typeof x === "object"
		? {
				message: String(x.message ?? ""),
				stack: whole(x),
				...(x.cause && depth < 3 ? { cause: info(x.cause, depth + 1) } : {}),
			}
		: { message: String(x), stack: "" };
};
// A test as Jest reports it: its describe blocks, its errors.
module.exports.detail = (x, t) => {
	x.titles = t.testPath.slice(1);
	x.asserts = t.numPassingAsserts;
	x.invocations = t.invocations;
	x.at = t.startedAt;
	if (t.failing) x.failing = true;
	if (t.retryReasons?.length) x.retries = t.retryReasons.map(String);
	if (!t.errors.length) return;
	x.errors = t.errorsDetailed.map((e, i) => {
		const at = Array.isArray(e) ? (e[0] ?? e[1]) : e;
		return at && typeof at === "object" && at.stack
			? whole(at)
			: String(t.errors[i]);
	});
	x.details = t.errorsDetailed.map((e) => {
		const i = info(e);
		return i.cause ? i : null;
	});
	x.error = x.errors.join("\n");
};
// A file that failed outside its tests.
module.exports.fail = (out, e, text) => {
	out.error = text.slice(0, 20000);
	out.info = info(e);
};
// Errors outside any test (an afterAll, a timer), which Jest shows beside the tests' own.
module.exports.unhandled = (out, errors, text) => {
	out.error = text.slice(0, 20000);
	out.unhandled = errors.map((e) => info(e));
};

// Saves the file's snapshots as Jest's adapter does. New inline snapshots are written by the report, which knows the source's positions.
module.exports.save = (state, out) => {
	const inline = state._inlineSnapshots ?? [];
	if (inline.length) {
		out.inline = inline.map((i) => ({
			snapshot: i.snapshot,
			frame: { file: i.frame.file, line: i.frame.line, column: i.frame.column },
		}));
		state._inlineSnapshots = [];
	}
	const unchecked = state.getUncheckedCount(),
		keys = state.getUncheckedKeys();
	if (unchecked) state.removeUncheckedKeys();
	const saved = state.save();
	const s = {
		added: state.added,
		updated: state.updated,
		matched: state.matched,
		unmatched: state.unmatched,
		unchecked: saved.deleted ? 0 : unchecked,
		keys: saved.deleted || !unchecked ? undefined : keys,
		deleted: saved.deleted,
	};
	if (
		s.added ||
		s.updated ||
		s.matched ||
		s.unmatched ||
		s.unchecked ||
		s.deleted
	)
		out.snap = s;
};

const failed = (out) =>
	!!out.error || out.tests.some((t) => t.status === "failed");
module.exports.bailed = (env) => {
	try {
		return fs.statSync(env.TESTOISE_BAIL).size >= +env.TESTOISE_BAIL_AFTER;
	} catch {
		return false;
	}
};
module.exports.count = (env, out) => {
	if (failed(out)) fs.appendFileSync(env.TESTOISE_BAIL, "x");
};
