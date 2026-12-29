// Errors and results as `bun test` writes them (no colours).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Frames of the runner itself are not shown: what is in its folder `rt` and in the two folders beside it. The launcher says
// where it is (in the compiled program `import.meta.dir` is a place inside the program).
const HERE = process.env.TESTOISE_HERE!;
const FOLDERS = ["rt", "../core", "../../src", "../../dist"].map(
	(f) => resolve(HERE, f) + "/",
);
const OURS = (file: string) =>
	FOLDERS.some((f) => file.startsWith(f)) || /\/(main\.js|rest\.cjs)$/.test(file);
// The program's positions are those of main.js; its map (written by the build) says where each came from. Read only when something failed.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
// A large suite's map has millions of entries: none is kept as an object. The map is one section a module: the program's
// line where it starts, how many lines, how many lines Bun wrote before it, its source and Bun's mappings for it.
type Section = [number, number, number, string, string];
let map: Section[] | null = null;
const DIGIT = new Int8Array(128);
for (let i = 0; i < 64; i++) DIGIT[B64.charCodeAt(i)] = i;
// Reads one line of mappings, adding to the running sums of source, line and column.
const walk = (
	text: string,
	i: number,
	sums: number[],
	each?: (gen: number) => void,
) => {
	let gen = 0;
	while (i < text.length && text.charCodeAt(i) !== 59) {
		if (text.charCodeAt(i) === 44) {
			i++;
			continue;
		}
		for (let f = 0; i < text.length; f++) {
			const c = text.charCodeAt(i);
			if (c === 44 || c === 59) break;
			let n = 0,
				sh = 0,
				d = 0;
			do {
				d = DIGIT[text.charCodeAt(i++)]!;
				n |= (d & 31) << sh;
				sh += 5;
			} while (d & 32);
			n = n & 1 ? -(n >>> 1) : n >>> 1;
			if (f === 0) gen += n;
			else if (f < 4) sums[f - 1] = sums[f - 1]! + n;
		}
		each?.(gen);
	}
	return i;
};
const sectionAt = (line: number) => {
	map ??= JSON.parse(
		readFileSync(process.env.TESTOISE_OUT + "/main.map", "utf8"),
	).sections as Section[];
	let lo = 0,
		hi = map.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (map[mid]![0] <= line) lo = mid + 1;
		else hi = mid;
	}
	const s = map[lo - 1];
	return s && line < s[0] + s[1] ? s : null;
};
const original = (f: {
	fn: string;
	file: string;
	line: number;
	col: number;
}) => {
	// (Code in a file of its own: its lines are numbered after the program's, see translate.ts.)
	const above = (globalThis as any).__testoiseMoved?.get(
		f.file.slice(f.file.lastIndexOf("/") + 1),
	);
	if (above !== undefined)
		f = { ...f, file: process.env.TESTOISE_OUT + "/main.js", line: f.line + above };
	if (!/\/main\.js$/.test(f.file)) return f;
	const s = sectionAt(f.line);
	if (!s) return f;
	const [at, , skip, path, text] = s,
		sums = [0, 0, 0];
	let i = 0;
	for (let n = f.line - at + skip; n > 0 && i < text.length; n--)
		i = walk(text, i, sums) + 1;
	let hit: number[] | null = null;
	walk(text, i, sums, (gen) => {
		if (!hit || gen <= f.col - 1) hit = [gen, sums[1]!, sums[2]!];
	});
	if (!hit) return f;
	const [gen, line, col] = hit as number[];
	return {
		fn: f.fn,
		file: path,
		line: line! + 1,
		col: col! + 1 + Math.max(0, f.col - 1 - gen!),
	};
};
const sources = new Map<string, string[] | null>();
const source = (p: string) => {
	if (!sources.has(p)) {
		try {
			sources.set(p, readFileSync(p, "utf8").split("\n"));
		} catch {
			sources.set(p, null);
		}
	}
	return sources.get(p)!;
};
const frames = (stack: string) =>
	stack.split("\n").flatMap((l) => {
		const m = l.match(
			/^\s*at (?:(.*?) \()?(?:async )?([^()\s][^()]*?):(\d+):(\d+)\)?$/,
		);
		if (!m) return [];
		const [, fn, file, line, col] = m;
		if (
			file === "native" ||
			/^native:|\(unknown\)$/.test(file!) ||
			/\(unknown\)$/.test(l)
		)
			return [];
		const at = original({
			fn: fn ?? "",
			file: resolve(process.env.TESTOISE_OUT!, file!),
			line: +line!,
			col: +col!,
		});
		return OURS(at.file) ? [] : [at];
	});
const codeFrame = (f: { file: string; line: number; col: number }) => {
	const src = source(f.file);
	if (!src) return "";
	const from = Math.max(1, f.line - 5),
		width = String(f.line).length;
	let out = "";
	for (let n = from; n <= f.line; n++)
		out += `${String(n).padStart(width)} | ${src[n - 1] ?? ""}\n`;
	return out + " ".repeat(width + 3 + Math.max(0, f.col - 1)) + "^\n";
};
export const framesOf = (stack: string) => frames(stack);
export const errorText = (e: any) => {
	if (!(e && typeof e === "object" && "stack" in e))
		return `error: ${typeof e === "string" ? e : Bun.inspect(e)}\n`;
	const at = frames(String(e.stack)),
		name = e.name && e.name !== "Error" ? e.name : "error";
	let out = at[0] ? codeFrame(at[0]) : "";
	out += `${name}: ${e.message}\n`;
	if (Array.isArray(e.errors))
		return (
			out +
			e.errors
				.slice(0, 4)
				.map((x: any) => errorText(x))
				.join("")
		);
	for (const f of at)
		out += `      at ${f.fn && f.fn !== "<anonymous>" ? f.fn : "<anonymous>"} (${f.file}:${f.line}:${f.col})\n`;
	return out;
};
export const ms = (n: number) =>
	n >= 1000 ? ` [${(n / 1000).toFixed(2)}s]` : ` [${n.toFixed(2)}ms]`;
