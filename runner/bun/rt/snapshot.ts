// The matchers Bun only has inside its own runner.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { format, plugins } from "pretty-format";
import { counted, expect, state } from "./bun-test";
import { framesOf } from "./print";

// The text of a Jest or Vitest snapshot: what a file with their header holds, and what Bun also accepts in its own.
// (React 19 marks its elements by another name, which this pretty-format does not know.)
const REACT_19 = {
	test: (v: any) => v?.$$typeof === Symbol.for("react.transitional.element"),
	serialize: (v: any, ...rest: [any, any, any, any, any]) =>
		plugins.ReactElement.serialize(
			{
				$$typeof: Symbol.for("react.element"),
				type: v.type,
				key: v.key,
				props: v.props,
			},
			...rest,
		),
};
const PLUGINS = [
	REACT_19,
	plugins.ReactTestComponent,
	plugins.ReactElement,
	plugins.DOMElement,
	plugins.DOMCollection,
	plugins.Immutable,
	plugins.AsymmetricMatcher,
];
const jestPrint = (v: any, vitest = false) =>
	format(v, {
		plugins: PLUGINS,
		escapeString: false,
		printBasicPrototype: false,
		printFunctionName: false,
		escapeRegex: vitest,
	}).replace(/\r\n|\r/g, "\n");
// Bun's own text of a value is native code with no way in but a failure message: its diff of the value against a text
// of two lines prints the value as a snapshot has it.
const OTHER = "\u0001\n\u0001";
const bunPrint = (v: any): string => {
	const calls = counted.calls;
	try {
		expect(v).toEqual(OTHER);
	} catch (e: any) {
		let text: string = e.message;
		if (text.split("\n", 1)[0]!.includes("\u001b["))
			text = text.replace(/\u001b\[[\d;]*m/g, "");
		const from = text.indexOf('- \u0001"\n'),
			to = text.lastIndexOf("\n\n- Expected  - 2");
		if (from >= 0 && to > from)
			return uncut(
				text
					.slice(from + 5, to)
					.split("\n")
					.map((l) => l.slice(2))
					.join("\n"),
				v,
			);
	} finally {
		counted.calls = calls;
	}
	return jestPrint(v); // (a value that is itself `expect.anything()` equals the other text)
};
// That diff cuts the middle out of a long line: it is put back from the value's own strings.
const CUT = /\.\.\. \((\d+) bytes truncated\) \.\.\./;
const uncut = (text: string, value: unknown) => {
	if (!CUT.test(text)) return text;
	const long: string[] = [],
		seen = new Set<unknown>();
	const collect = (v: any) => {
		if (typeof v === "string") {
			for (const l of v.replace(/\\/g, "\\\\").split(/\r\n|\r|\n/))
				if (l.length > 200) long.push(l);
		} else if (v && typeof v === "object" && !seen.has(v)) {
			seen.add(v);
			if (typeof v.nodeType === "number") {
				for (const a of v.attributes ?? []) collect(a.value);
				collect(v.nodeValue);
				for (const c of v.childNodes) collect(c);
			} else
				for (const x of v instanceof Map || v instanceof Set
					? v
					: Object.values(v))
					collect(x);
		}
	};
	collect(value);
	const bytes = (s: string) => Buffer.byteLength(s);
	return text
		.split("\n")
		.map((line) => {
			const cut = CUT.exec(line);
			if (!cut) return line;
			const head = line.slice(0, cut.index),
				tail = line.slice(cut.index + cut[0].length);
			for (const s of long) {
				const start = head.indexOf(s.slice(0, 20)),
					end = tail.lastIndexOf(s.slice(-20)) + 20;
				if (start < 0 || end < 20) continue;
				const shown =
					bytes(s.slice(0, head.length - start)) + bytes(s.slice(-end));
				if (bytes(s) - shown === Number(cut[1]))
					return head.slice(0, start) + s + tail.slice(end);
			}
			return line;
		})
		.join("\n");
};
// Which tool's text a snapshot file holds, by its first line. A new one follows the test: `bun test` or Vitest.
type Kind = "bun" | "jest" | "vitest";
const HEADERS: Record<Kind, string> = {
	bun: "// Bun Snapshot v1, https://bun.sh/docs/test/snapshots",
	jest: "// Jest Snapshot v1, https://jestjs.io/docs/snapshot-testing",
	vitest: "// Vitest Snapshot v1, https://vitest.dev/guide/snapshot.html",
};
const kindOf = (text: string): Kind => {
	const first = text.split("\n", 1)[0]!;
	if (first.startsWith("// Vitest Snapshot v")) return "vitest";
	if (first.startsWith("// Jest Snapshot v") && !first.includes("//bun.sh/"))
		return "jest";
	return "bun";
};
const print = (v: any, kind: Kind) =>
	kind === "bun" ? bunPrint(v) : jestPrint(v, kind === "vitest");
// Whether a stored text is this value's: in Bun's own files Jest's text of it passes too.
const holds = (want: string, got: string, v: any, kind: Kind) =>
	want === got || (kind === "bun" && want === jestPrint(v));
// Property matchers stand in the snapshot where the values they matched were.
const withMatchers = (v: any, m: any): any => {
	if (
		!m ||
		(!Array.isArray(m) && Object.getPrototypeOf(m) !== Object.prototype)
	)
		return m;
	const out: any = Array.isArray(v)
		? [...v]
		: Object.assign(Object.create(Object.getPrototypeOf(v)), v);
	for (const k of Object.keys(m)) out[k] = withMatchers(v[k], m[k]);
	return out;
};
let file = "",
	known: Record<string, string> | null = null,
	kind: Kind = "bun",
	added = 0,
	tally = { added: 0, passed: 0, failed: 0 };
export const snapshots = {
	open: (path: string, t: typeof tally) => {
		tally = t;
		file = path.replace(/([^/]+)$/, "__snapshots__/$1.snap");
		known = null;
		added = 0;
	},
	save: () => {
		writeInline();
		// -u drops the snapshots no test asked for any more.
		let dropped = 0;
		if (update && used.size)
			for (const k of Object.keys(load()))
				if (!used.has(k)) {
					delete known![k];
					dropped++;
				}
		used.clear();
		if (!added && !dropped && !(update && known)) return;
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(
			file,
			HEADERS[kind] +
				"\n" +
				Object.entries(known!)
					.map(([k, v]) => `\nexports[\`${esc(k)}\`] = \`${esc(v)}\`;\n`)
					.join(""),
		);
	},
};
// As Bun words it: two short texts side by side, longer ones as its own diff of lines.
const differs = (matcher: string, want: string, got: string) => {
	let body = `Expected: ${want}\nReceived: ${got}\n`;
	if (want.includes("\n") || got.includes("\n"))
		try {
			expect(got).toBe(want);
		} catch (e: any) {
			body = e.message.slice(e.message.indexOf("\n\n") + 2);
		}
	return `expect(received).${matcher}(expected)\n\n${body}`;
};
const update: boolean = !!JSON.parse(process.env.TESTOISE_FLAGS ?? "{}").update,
	inCI = !!process.env.CI && process.env.CI !== "false",
	used = new Set<string>();
const inline: {
	file: string;
	line: number;
	col: number;
	value: string;
	matcher: string;
}[] = [];
const writeInline = () => {
	for (const path of new Set(inline.map((x) => x.file))) {
		let text = readFileSync(path, "utf8");
		const starts = [0];
		for (let i = 0; i < text.length; i++)
			if (text[i] === "\n") starts.push(i + 1);
		for (const x of inline
			.filter((y) => y.file === path)
			.sort((a, b) => b.line - a.line || b.col - a.col)) {
			const from = text.indexOf(
				x.matcher + "(",
				starts[x.line - 1]! + Math.max(0, x.col - 2),
			);
			if (from < 0) continue;
			const open = from + x.matcher.length + 1,
				indent = text.slice(starts[x.line - 1]!).match(/^[ \t]*/)![0];
			if (!/^\s*\)/.test(text.slice(open, open + 80))) continue; // (already written: --rerun-each runs the call again)
			const body = x.value.includes("\n")
				? `\n${x.value
						.split("\n")
						.map((l) => (l ? indent + "  " + l : l))
						.join("\n")}\n${indent}`
				: x.value;
			text = text.slice(0, open) + "`" + esc(body) + "`" + text.slice(open);
		}
		writeFileSync(path, text);
	}
	inline.length = 0;
};
const esc = (s: string) =>
	s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
const load = () => {
	if (known) return known;
	known = {};
	kind = state.likeVitest ? "vitest" : "bun";
	let text = "";
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return known;
	}
	if (text) kind = kindOf(text);
	const out: any = {};
	new Function("exports", text)(out);
	return (known = out);
};
const trim = (s: string) => s.replace(/^\n|\n$/g, "");
const dedent = (s: string) => {
	const lines = trim(s.replace(/\n[ \t]*$/, "\n")).split("\n"),
		n = Math.min(
			...lines
				.filter((l) => l.trim())
				.map((l) => l.match(/^[ \t]*/)![0].length),
		);
	return lines.map((l) => l.slice(n)).join("\n");
};
// The arguments are a hint or a written text, each after property matchers if there are any.
const after = (a: any, b: any) =>
	a && typeof a === "object" ? { matchers: a, text: b } : { text: a };
const matched = (got: any, matchers?: object) => {
	if (!matchers) return got;
	const calls = counted.calls;
	try {
		expect(got).toMatchObject(matchers);
	} finally {
		counted.calls = calls;
	}
	return withMatchers(got, matchers);
};
expect.extend({
	toThrowErrorMatchingSnapshot(this: any, got: any, hint?: any) {
		const t = thrown(this, got);
		return t === null
			? { pass: false, message: () => "the function did not throw" }
			: snap.call(this, t, hint);
	},
	toThrowErrorMatchingInlineSnapshot(this: any, got: any, want?: string) {
		const t = thrown(this, got);
		return t === null
			? { pass: false, message: () => "the function did not throw" }
			: inlineSnap(t, want, "toThrowErrorMatchingInlineSnapshot");
	},
	toMatchSnapshot(this: any, got: any, a?: any, b?: any) {
		const { matchers, text } = after(a, b);
		return snap.call(this, matched(got, matchers), text);
	},
	toMatchInlineSnapshot(got: any, a?: any, b?: any) {
		const { matchers, text } = after(a, b);
		return inlineSnap(matched(got, matchers), text);
	},
});
const thrown = (self: any, got: any) => {
	const of = (e: any) => (state.likeVitest ? e : String(e?.message ?? e));
	if (self.promise === "rejects") return of(got);
	try {
		got();
	} catch (e: any) {
		return of(e);
	}
	return null;
};
function inlineSnap(
	got: any,
	want?: string,
	matcher = "toMatchInlineSnapshot",
) {
	const k: Kind = state.likeVitest ? "vitest" : "bun",
		value = print(got, k);
	if (want === undefined) {
		const at = framesOf(new Error().stack!)[0];
		if (!at)
			return {
				pass: false,
				message: () =>
					"testoise: the place of this inline snapshot was not found",
			};
		// (A second run of the file, --rerun-each, finds what the first one wrote.)
		const now = (
			readFileSync(at.file, "utf8").split("\n")[at.line - 1] ?? ""
		).slice(Math.max(0, at.col - 2));
		if (now[now.indexOf(matcher + "(") + matcher.length + 1] === "`") {
		} // (not counted again, as in `bun test`)
		else {
			inline.push({ ...at, value, matcher });
			tally.added++;
		}
		return { pass: true, message: () => "" };
	}
	const w = dedent(want),
		pass = holds(w, value, got, k);
	tally[pass ? "passed" : "failed"]++;
	return { pass, message: () => differs(matcher, w, value) };
}
function snap(this: any, got: any, hint?: any) {
	const c = state.current!,
		h = typeof hint === "string" ? hint : "",
		base = h ? `${c.name}: ${h}` : c.name,
		n = (c.counts.get(base) ?? 0) + 1;
	c.counts.set(base, n);
	const key = `${base} ${n}`,
		all = load(),
		value = print(got, kind);
	// -u writes the file in the order the tests ask.
	if (update && key in all && !used.has(key)) {
		const old = all[key]!;
		delete all[key];
		all[key] = old;
	}
	used.add(key);
	// (In CI `bun test` writes no new snapshot unless asked to.)
	if (!(key in all) && inCI && !update)
		return {
			pass: false,
			message: () =>
				`snapshot ${key} is new, and new snapshots are not written in CI without --update-snapshots`,
		};
	if (!(key in all) || (update && !holds(trim(all[key]!), value, got, kind))) {
		// (Line breaks around a text of several lines, as each tool writes them: Bun none around a React element.)
		const own =
			value.includes("\n") && !(kind === "bun" && got?.$$typeof !== undefined);
		all[key] = own ? `\n${value}\n` : value;
		added++;
		tally.added++;
		return { pass: true, message: () => "" };
	}
	const want = trim(all[key]!);
	const pass = holds(want, value, got, kind);
	tally[pass ? "passed" : "failed"]++;
	return {
		pass,
		message: () => differs("toMatchSnapshot", want, value),
	};
}

export { basename };
