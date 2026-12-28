// The matchers Bun only has inside its own runner. (A limitation: values are printed by Jest's printer, not in Bun's own format.)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { format, plugins } from "pretty-format";
import { expect, state } from "./bun-test";
import { framesOf } from "./print";

// Where Bun's printer differs from Jest's: a function's name, Map and Set on lines of their own, a string of several lines.
const QUIRKS = [
	{
		test: (v: any) => typeof v === "function",
		serialize: (v: any) => `[Function${v.name ? `: ${v.name}` : ""}]`,
	},
	{
		test: (v: any) => v instanceof Map || v instanceof Set,
		serialize: (
			v: any,
			config: any,
			indentation: string,
			depth: number,
			refs: any,
			printer: any,
		) => {
			const inner = indentation + config.indent,
				items =
					v instanceof Map
						? [...v].map(
								([k, x]) =>
									`${printer(k, config, inner, depth, refs)} => ${printer(x, config, inner, depth, refs)}`,
							)
						: [...v].map((x) => printer(x, config, inner, depth, refs));
			return `${v instanceof Set ? indentation : ""}\n${v.constructor.name} {${items.map((i) => `\n${inner}${i},`).join("")}${items.length ? "\n" + indentation : ""}}\n`;
		},
	},
	{
		test: (v: any) => typeof v === "string" && v.includes("\n"),
		serialize: (v: string, _: any, __: string, depth: number) =>
			depth ? `\n"${v}"\n` : `"${v}"`,
	},
];
const PLUGINS = [
	...QUIRKS,
	plugins.ReactTestComponent,
	plugins.ReactElement,
	plugins.DOMElement,
	plugins.DOMCollection,
	plugins.Immutable,
	plugins.AsymmetricMatcher,
];
// A file that imports from 'vitest' gets Vitest's snapshots from `bun test`: pretty-format as it stands, and an error
// that was thrown printed as the value it is, not as its message.
const VITEST = PLUGINS.slice(QUIRKS.length);
const print = (v: any) =>
	format(v, {
		plugins: state.likeVitest ? VITEST : PLUGINS,
		escapeString: false,
		printBasicPrototype: false,
		escapeRegex: state.likeVitest,
	}).replace(/\r\n|\r/g, "\n");
let file = "",
	known: Record<string, string> | null = null,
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
			"// Bun Snapshot v1, https://bun.sh/docs/test/snapshots\n" +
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
	let text = "";
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return known;
	}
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
	toMatchSnapshot(this: any, got: any, hint?: any) {
		return snap.call(this, got, hint);
	},
	toMatchInlineSnapshot(got: any, want?: string) {
		return inlineSnap(got, want);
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
	const value = print(got);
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
	const w = dedent(want);
	tally[w === value ? "passed" : "failed"]++;
	return { pass: w === value, message: () => differs(matcher, w, value) };
}
function snap(this: any, got: any, hint?: any) {
	const c = state.current!,
		h = typeof hint === "string" ? hint : "",
		base = h ? `${c.name}: ${h}` : c.name,
		n = (c.counts.get(base) ?? 0) + 1;
	c.counts.set(base, n);
	const key = `${base} ${n}`,
		all = load(),
		value = print(got);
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
	if (!(key in all) || (update && trim(all[key]!) !== value)) {
		all[key] = value.includes("\n") ? `\n${value}\n` : value;
		added++;
		tally.added++;
		return { pass: true, message: () => "" };
	}
	const want = trim(all[key]!);
	tally[want === value ? "passed" : "failed"]++;
	return {
		pass: want === value,
		message: () => differs("toMatchSnapshot", want, value),
	};
}

export { basename };
