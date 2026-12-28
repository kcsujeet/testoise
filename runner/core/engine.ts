// Which engine a test file runs on: the program compiled ahead of time, or the just-in-time compiler (`bun full.cjs`, a process of its
// own). Ahead of time wins for code that runs a few times; a file that spends seconds in the same loops can be several times faster
// just in time. So a file that takes long is tried the other way on a later run, and the faster way is kept until the file changes.
// A busy machine makes any single time two or three times longer, so what is compared is the shortest of several: a file moves only
// after three compiled runs and one uncompiled, and only for a large gain. A file whose tests end otherwise the other way stays compiled: the run says so, and takes the results of a compiled run.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
export type Way = "compiled" | "plain";
// c, p: the least the file took compiled and uncompiled (ms; uncompiled with its process). n: how many times it has run compiled. o: how its tests ended compiled. no: why it stays.
type Seen = {
	at: number;
	c?: number;
	n?: number;
	p?: number;
	o?: string;
	no?: string;
};
const LONG = +(process.env.ENGINE_LONG ?? 2000),
	GAIN = 0.6,
	TRIALS = 2;
export const outcome = (tests: [name: string, status: string][]) =>
	createHash("sha1")
		.update(
			tests
				.map(([n, s]) => `${s} ${n}`)
				.sort()
				.join("\n"),
		)
		.digest("hex");
export const engines = (list: string) => {
	const bun = Bun.version,
		off = process.env.ENGINE === "0";
	const files: Record<string, Seen> = (() => {
		try {
			const l = JSON.parse(readFileSync(list, "utf8"));
			return l.bun === bun ? l.files : {};
		} catch {
			return {};
		}
	})();
	const changed = (path: string) =>
		statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0;
	const seen = (key: string, path: string) => {
		const at = changed(path);
		return files[key]?.at === at ? files[key]! : (files[key] = { at });
	};
	return {
		// Of these files, the ones to run uncompiled this time: those found faster so, and a few long ones not yet tried.
		pick(all: { key: string; path: string }[]) {
			const out = new Set<string>();
			if (off) return out;
			let trials = 0;
			for (const { key, path } of all) {
				const f = files[key];
				if (
					!f ||
					f.no ||
					f.at !== changed(path) ||
					f.c === undefined ||
					(f.n ?? 0) < 2
				)
					continue;
				if (
					f.p === undefined
						? f.c > LONG && trials++ < TRIALS
						: f.p < GAIN * f.c && f.n! > 2
				)
					out.add(key);
			}
			return out;
		},
		// After a file has run one way. Returns what there is to say when its uncompiled results are not to be used: run it compiled.
		ran(
			key: string,
			path: string,
			way: Way,
			ms: number,
			ended: string,
		): string | undefined {
			const f = seen(key, path);
			if (way === "compiled") {
				f.c = Math.min(ms, f.c ?? ms);
				f.n = (f.n ?? 0) + 1;
				f.o = ended;
				return;
			}
			if (f.o === undefined) return;
			if (f.o !== ended) {
				f.no = "its tests end otherwise uncompiled";
				return `${path}: ${f.no}, so it stays compiled`;
			}
			f.p = Math.min(ms, f.p ?? ms);
		},
		save() {
			writeFileSync(list, JSON.stringify({ bun, files }));
		},
	};
};
