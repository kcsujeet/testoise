// Kept results (--reuse, --changed-code; README). A test file's last passing result is kept while everything it used is as it was: the units it ran
// (units.ts), its own text, its snapshot file, what it looked up on disk, the variables it read (record.cjs writes all that down), and what counts
// for every file (`portable`). Anything not known to be the same means the file runs.
// --reuse also runs every file that did something after which the same code can answer differently (the clock, random numbers, the network, ...).
// --changed-code leaves out a file whose only such thing is the clock or random numbers, as Jest's -o and Vitest's --changed do. It keeps its results
// in a store of its own, which --reuse never reads. A file that did not pass last time, in any kind of run, is in neither store.
// The stores name files from the project's folder and hold contents' hashes only, so they can be carried to another machine.
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "fs";
import { basename, dirname, relative, resolve } from "path";
import { follow } from "./stamp";
import type { Hits } from "./units";

type Rec = {
	hash: string;
	snap: string;
	bits: string;
	reads: [string, string][];
	env: [string, string][];
	tests: { name: string; status: string }[];
	at: number;
	uses: string[];
};
type Store = { global: string; keys: string[]; files: Record<string, Rec> };
const STRICT = "reuse.json.gz",
	CHANGED = "changed.json.gz";
// What --changed-code overlooks.
const CHANCE = new Set(["real clock", "Math.random", "crypto"]);
const h = (s: string | Buffer) => Bun.hash(s).toString(36);
const fileHash = (p: string) => {
	try {
		return h(readFileSync(p));
	} catch {
		return "gone";
	}
};
const look = (kind: string, p: string) => {
	try {
		const s = statSync(p);
		if (kind === "e") return s.isDirectory() ? "dir" : "file";
		return s.isDirectory()
			? h(readdirSync(p).sort().join("\n"))
			: h(readFileSync(p));
	} catch {
		return "gone";
	}
};
const snapFile = (p: string) =>
	dirname(p) + "/__snapshots__/" + basename(p) + ".snap";
// A snapshot that holds a place in a source file is wrong once a line above that place is added: no hash of code sees that.
const PLACE = /\.[cm]?[jt]sx?:\d+/;
const holdsPlace = (test: string) => {
	try {
		if (PLACE.test(readFileSync(snapFile(test), "utf8"))) return true;
	} catch {}
	try {
		return /InlineSnapshot\(\s*(?:[\w.{}\s,:]*,\s*)?`[^`]*\.[cm]?[jt]sx?:\d+/.test(
			readFileSync(test, "utf8"),
		);
	} catch {
		return true;
	}
};
const load = (file: string): Store =>
	existsSync(file)
		? JSON.parse(Buffer.from(Bun.gunzipSync(readFileSync(file))).toString())
		: { global: "", keys: [], files: {} };
const write = (file: string, s: Store) => {
	writeFileSync(
		file + ".new",
		Bun.gzipSync(Buffer.from(JSON.stringify(s)), { level: 1 }),
	);
	renameSync(file + ".new", file);
};
// Takes files out of the stores: they did not pass, so their earlier results are not to be had.
export const forget = (
	dir: string,
	root: string,
	files: string[],
	stores = [STRICT, CHANGED],
) => {
	for (const name of stores) {
		const file = dir + "/" + name;
		if (!existsSync(file)) continue;
		const s = load(file),
			before = Object.keys(s.files).length;
		for (const f of files) delete s.files[relative(root, f)];
		if (Object.keys(s.files).length < before) write(file, s);
	}
};

// What counts for every file, by contents alone: it must come out the same on another machine, in another folder, on a fresh checkout. The settings
// are what the config says after it has read its variables (`written`): a variable that leaves them equal changed nothing. A variable a test or a
// module reads is noted for the files that read it.
const portable = (
	root: string,
	dirs: string[],
	files: string[],
	ours: string[],
) => {
	const l = new Set(files);
	for (const d of dirs)
		for (const f of readdirSync(d))
			if (
				/^(package\.json|pnpm-workspace\.yaml|\.babelrc.*|\.swcrc|\.nvmrc|\.node-version|\.tool-versions|tsconfig.*\.json)$|jest|babel\.config|JestConfig/i.test(
					f,
				) &&
				!/\.(spec|test)\./.test(f)
			) {
				const p = d + "/" + f;
				if (statSync(p).isFile()) l.add(p);
			}
	// What is installed: the lock files, and the package manager's own note of what it put there.
	for (let d = root; ; d = dirname(d)) {
		for (const f of [
			"pnpm-lock.yaml",
			"yarn.lock",
			"package-lock.json",
			"bun.lock",
			"bun.lockb",
			"node_modules/.pnpm/lock.yaml",
			"node_modules/.package-lock.json",
			"node_modules/.yarn-integrity",
			"node_modules/.yarn-state.yml",
		])
			if (existsSync(d + "/" + f)) l.add(d + "/" + f);
		if (dirname(d) === d || existsSync(d + "/.git")) break;
	}
	// These change what the language or the tool does without a test ever asking for them.
	const vars = Object.keys(process.env)
		.filter((n) =>
			/^(NODE_ENV|BABEL_ENV|TZ|LANG|LC_(?!CTYPE)\w+|NODE_OPTIONS|NO_\w+|V8_SKIN|OWN_TIMERS|OLD_STYLES|FLAT\w*|SHARE\w*)$/.test(
				n,
			),
		)
		.sort()
		.map((n) => n + "=" + h(process.env[n]!));
	return [
		Bun.version,
		Bun.revision,
		...vars,
		...[...l]
			.map((p) => {
				const r = relative(root, p);
				return (r.startsWith("..") ? basename(p) : r) + ":" + fileHash(p);
			})
			.sort(),
		...ours.map((p) => basename(p) + ":" + fileHash(p)).sort(),
	].join(" ");
};

export type Run = {
	dir: string;
	cwd: string;
	config: string;
	core: string;
	testoise: string;
	ours: string[];
	node: string;
	extra: string;
	mode: "strict" | "check" | "changed";
	maxAgeDays: number;
};
export const reuse = (o: Run) => {
	const { dir, mode } = o,
		loose = mode === "changed",
		hits = dir + "/hits",
		began = performance.timeOrigin;
	const json = (f: string) => JSON.parse(readFileSync(dir + "/" + f, "utf8"));
	const stamp = json("stamp.json"),
		root: string = stamp.rootDir;
	const head = JSON.parse(
		readFileSync(dir + "/mods.json", "utf8").split("\n", 1)[0]!,
	);
	const loads = [
		o.config,
		...(stamp.loads ?? []),
		head.config.testEnvironment,
		head.global.globalSetup,
		head.global.globalTeardown,
	].filter(
		(p) =>
			typeof p === "string" && p[0] === "/" && !p.includes("/node_modules/"),
	);
	const places = [...new Set([root, dirname(o.config), o.cwd])].sort(
		(a, b) => b.length - a.length,
	);
	// A project can name settings that only label a run, such as a commit in a reporter's tags: "testoise": { "reuseIgnores": { "settings": ["a.b"] } }.
	const settings = json("settings.json").written;
	for (const d of places) {
		let paths: string[] = [];
		try {
			paths =
				JSON.parse(readFileSync(d + "/package.json", "utf8")).testoise
					?.reuseIgnores?.settings ?? [];
		} catch {}
		for (const path of paths) {
			const keys = path.split("."),
				last = keys.pop()!,
				at = keys.reduce((o: any, k) => o?.[k], settings);
			if (at) delete at[last];
		}
	}
	const written = places.reduce(
		(s, p) => s.replaceAll(p, "."),
		JSON.stringify(settings),
	);
	const zone = Intl.DateTimeFormat().resolvedOptions();
	const version = Bun.spawnSync([o.node || "node", "--version"])
		.stdout.toString()
		.trim();
	const global = h(
		[
			portable(
				root,
				[...new Set([o.cwd, dirname(o.config), root])],
				follow(loads),
				o.ours,
			),
			written,
			version,
			o.extra,
			process.platform,
			process.arch,
			zone.timeZone,
			zone.locale,
		].join("\n"),
	);
	const ignore = new Set(
		(process.env.REUSE_IGNORE ?? "").split(",").filter(Boolean),
	);
	const rel = (p: string) => relative(root, p),
		abs = (p: string) => resolve(root, p);
	// Written since this process started: whether the run saw the old or the new text is not known.
	const fresh = (p: string) => {
		try {
			const s = statSync(p);
			return s.mtimeMs >= began || s.ctimeMs >= began;
		} catch {
			return false;
		}
	};
	// The units of the program as it stands: the base, and over it what the patch has translated anew.
	const units = () => {
		const base: Hits = json("units.json"),
			patched_ =
				existsSync(dir + "/patch.cjs") && existsSync(dir + "/units.patch.json"),
			over: Hits = patched_
				? json("units.patch.json")
				: { next: base.next, mods: [], root };
		const patched = new Set(over.mods.map((m) => m[0])),
			byId: string[] = [],
			keys = new Set<string>(),
			line = new Set<string>(),
			modOf = new Map<string, string>();
		const add = (
			path: string,
			first: number,
			list: Hits["mods"][number][2],
			live: boolean,
		) =>
			list.forEach((u, i) => {
				const key = rel(path) + "\0" + u.key + "\0" + u.hash;
				byId[first + i] = key;
				modOf.set(key, path);
				if (u.line) line.add(key);
				if (live) keys.add(key);
			});
		// (A base unit of a patched module can still run: a module the patch did not replace. Its old key then counts as not there, and the file runs again.)
		for (const [path, first, list] of base.mods)
			add(path, first, list, !patched.has(path) && existsSync(path));
		for (const [path, first, list] of over.mods) add(path, first, list, true);
		return { byId, keys, line, modOf, next: over.next };
	};
	// As the run was started: the tool adds variables of its own on the way.
	let env: Record<string, string | undefined> = {};
	const varHash = (k: string) =>
		ignore.has(k) || env[k] === undefined ? "" : h(env[k]!);
	// `*`: the file listed the variables, so each of them counts.
	let every: string | undefined;
	const allVars = () =>
		(every ??= h(
			Object.keys(env)
				.filter(
					(k) =>
						!/^(TT_\w+|TESTOISE_CALLER|HITS\w*|PWD|OLDPWD|SHLVL|_|TERM\w*)$/.test(
							k,
						) && !ignore.has(k),
				)
				.sort()
				.map((k) => k + "=" + env[k])
				.join("\n"),
		));
	let kept: [string, Rec][] = [],
		asked = 0;
	const why = new Map<string, number>(),
		blame = new Map<string, number>(),
		always = new Map<string, number>(),
		unkept = new Map<string, number>();
	const count = (m: Map<string, number>, k: string) =>
		m.set(k, (m.get(k) ?? 0) + 1);
	const trusted = (r: Rec) => r.uses.every((u) => loose && CHANCE.has(u));

	// Which of these files must run. The environment as the run was started is noted here, before the tool adds to it.
	const choose = (
		list: string[],
		given: Record<string, string | undefined>,
	) => {
		env = { ...given };
		asked = list.length;
		const cur = units(),
			seen = new Map<string, string>(),
			oldest = Date.now() - o.maxAgeDays * 864e5;
		// --changed-code looks in its own store first, then in the other: what --reuse trusts, it can trust.
		const stores = (loose ? [CHANGED, STRICT] : [STRICT])
			.map((f) => load(dir + "/" + f))
			.filter((s) => s.global)
			.map((s) => {
				const dead = new Uint32Array(Math.ceil(s.keys.length / 32));
				s.keys.forEach((k, i) => {
					if (!cur.keys.has(k)) dead[i >> 5]! |= 1 << (i & 31);
				});
				return { ...s, dead, same: s.global === global };
			});
		const reasonOf = (
			s: (typeof stores)[number],
			file: string,
			note: boolean,
		): string => {
			if (!s.same) return "settings, packages, engine or runner changed";
			const r = s.files[rel(file)];
			if (!r) return "no kept result (new, failed, or not run here)";
			if (!trusted(r)) {
				if (note)
					for (const w of r.uses)
						if (!(loose && CHANCE.has(w))) count(always, w);
				return "its result cannot be proven (it used: see below)";
			}
			if (r.hash !== fileHash(file)) return "the test file was edited";
			if (r.snap !== fileHash(snapFile(file)))
				return "its snapshot file changed";
			if (r.at < oldest) return "kept result too old";
			for (const [k, was] of r.env)
				if ((k === "*" ? allVars() : varHash(k)) !== was)
					return (
						"a variable it read changed: " +
						(k === "*" ? "(it lists them all)" : k)
					);
			const bits = Buffer.from(r.bits, "base64");
			for (let i = 0; i < bits.length; i++) {
				const d = bits[i]! & (s.dead[i >> 2]! >>> ((i & 3) * 8)) & 255;
				if (d) {
					const k = s.keys[i * 8 + 31 - Math.clz32(d & -d)]!.split("\0");
					if (note)
						count(blame, k[0]!.split("/").slice(-2).join("/") + (k[1] ?? ""));
					return k[1]
						? "a function it ran changed"
						: "a module it loaded changed";
				}
			}
			for (const [kp, was] of r.reads) {
				let v = seen.get(kp);
				if (v === undefined) seen.set(kp, (v = look(kp[0]!, abs(kp.slice(1)))));
				if (v !== was) return "a file or folder it looked at changed";
			}
			return "";
		};
		const run: string[] = [];
		for (const file of list) {
			const at = stores.find((s) => !reasonOf(s, file, false));
			if (at) kept.push([file, at.files[rel(file)]!]);
			else {
				run.push(file);
				const s = stores.find((s) => s.same) ?? stores[0];
				count(why, s ? reasonOf(s, file, true) : "no results kept yet");
			}
		}
		rmSync(hits, { recursive: true, force: true });
		mkdirSync(hits, { recursive: true });
		Object.assign(given, {
			HITS: hits,
			HITS_SKIP: JSON.stringify(
				[dir, o.testoise, o.core].map((d) => resolve(d)),
			),
			HITS_N: String(cur.next),
		});
		return mode === "check" ? list : run;
	};

	// `results`: what ran now. Kept: only a file that ran in a copy of the compiled program (`mine`; only those leave a record) and passed.
	const save = (ran: string[], results: any[], mine: Set<string>) => {
		const file = dir + "/" + (loose ? CHANGED : STRICT),
			s = load(file),
			cur = units();
		const index = new Map(s.keys.map((k, i) => [k, i]));
		if (s.global !== global) s.files = {};
		for (const f of ran) delete s.files[rel(f)];
		const passed = (r: any) =>
			r &&
			!r.error &&
			!r.died &&
			!r.tests.some((t: any) => t.status === "failed");
		const by = new Map(results.map((r) => [r.name, r])),
			looked = new Map<string, string>(),
			changed = new Map<string, boolean>(),
			isFresh = (p: string) => {
				let v = changed.get(p);
				if (v === undefined) changed.set(p, (v = fresh(p)));
				return v;
			};
		for (const name of existsSync(hits) ? readdirSync(hits) : []) {
			const rec = JSON.parse(readFileSync(hits + "/" + name, "utf8")),
				r = by.get(rec.file);
			if (!mine.has(rec.file) || !passed(r)) continue;
			const saw = rec.saw as string[],
				uses = new Set(saw.filter((x) => x[0] === "?").map((x) => x.slice(1)));
			const bits = Buffer.from(rec.bits, "base64"),
				ids: number[] = [];
			let known = true;
			for (let i = 0; i < bits.length; i++)
				for (let b = bits[i]!; b; b &= b - 1) {
					const key = cur.byId[i * 8 + 31 - Math.clz32(b & -b)];
					if (key === undefined || isFresh(cur.modOf.get(key)!)) {
						known = false;
						continue;
					}
					if (cur.line.has(key))
						uses.add(
							"a stack or a line number (in a way that cannot be watched)",
						);
					let n = index.get(key);
					if (n === undefined) {
						index.set(key, (n = s.keys.length));
						s.keys.push(key);
					}
					ids.push(n);
				}
			if (holdsPlace(rec.file)) uses.add("a line number (in its snapshot)");
			const paths = saw
				.filter((x) => x[0] === "r" || x[0] === "d" || x[0] === "e")
				.filter((kp) => kp.slice(1) !== rec.file);
			if (
				!known ||
				isFresh(rec.file) ||
				isFresh(snapFile(rec.file)) ||
				paths.some((kp) => isFresh(kp.slice(1)))
			)
				continue;
			for (const w of uses) if (!(loose && CHANCE.has(w))) count(unkept, w);
			const out = Buffer.alloc(
				(ids.reduce((m, n) => Math.max(m, n), -1) + 8) >> 3,
			);
			for (const n of ids) out[n >> 3]! |= 1 << (n & 7);
			const reads = paths.map((kp) => {
				let v = looked.get(kp);
				if (v === undefined) looked.set(kp, (v = look(kp[0]!, kp.slice(1))));
				return [kp[0] + rel(kp.slice(1)), v] as [string, string];
			});
			// (A file that lists the variables reads each of them too: the ones a shell changes on its own say nothing then.)
			const vars = saw
				.filter(
					(x) =>
						x[0] === "%" &&
						!(
							saw.includes("%*") &&
							/^%(SHLVL|_|TERM\w*|TT_\w+|TESTOISE_CALLER|HITS\w*)$/.test(x)
						),
				)
				.map(
					(x) =>
						[x.slice(1), x === "%*" ? allVars() : varHash(x.slice(1))] as [
							string,
							string,
						],
				);
			s.files[rel(rec.file)] = {
				hash: fileHash(rec.file),
				snap: fileHash(snapFile(rec.file)),
				at: Date.now(),
				bits: out.toString("base64"),
				reads,
				env: vars,
				tests: r.tests.map((t: any) => ({ name: t.name, status: t.status })),
				uses: [...uses],
			};
		}
		s.global = global;
		// Keys that no kept result names are dropped, so that the store does not grow with every edit.
		const used = new Uint8Array(s.keys.length),
			all = Object.values(s.files).map((r) => Buffer.from(r.bits, "base64"));
		for (const b of all)
			for (let i = 0; i < b.length; i++)
				for (let x = b[i]!; x; x &= x - 1)
					used[i * 8 + 31 - Math.clz32(x & -x)] = 1;
		let n = 0;
		const to = new Int32Array(s.keys.length).map((_, i) =>
			used[i] ? n++ : -1,
		);
		if (n < s.keys.length) {
			Object.values(s.files).forEach((r, f) => {
				const b = all[f]!,
					out = Buffer.alloc((n + 7) >> 3);
				for (let i = 0; i < b.length; i++)
					for (let x = b[i]!; x; x &= x - 1) {
						const m = to[i * 8 + 31 - Math.clz32(x & -x)]!;
						out[m >> 3]! |= 1 << (m & 7);
					}
				r.bits = out.toString("base64");
			});
			s.keys = s.keys.filter((_, i) => used[i]);
		}
		write(file, s);
		// What did not pass goes from the other store too.
		forget(
			dir,
			root,
			ran.filter((f) => !passed(by.get(f))),
			[loose ? STRICT : CHANGED],
		);
		return statSync(file).size;
	};

	// After the run: the results are kept, what was left out is told. --reuse puts the kept results into the report; a check compares them.
	const after = (ran: string[], results: any[], mine: Set<string>) => {
		const t = performance.now(),
			size = save(ran, results, mine),
			written_ = `results file ${(size / 1e6).toFixed(1)} MB, written in ${((performance.now() - t) / 1000).toFixed(2)} s`;
		const passed = kept.reduce(
			(n, [, r]) => n + r.tests.filter((t) => t.status === "passed").length,
			0,
		);
		let wrong = 0;
		if (loose)
			console.log(
				`changed-code: ran ${ran.length} of ${asked} files, left out ${kept.length} (${kept.filter(([, r]) => r.uses.length).length} of them read the clock or random numbers), NOT run now`,
			);
		else if (mode === "check") {
			const by = new Map(results.map((r) => [r.name, r])),
				says = (ts: any[]) =>
					ts
						.map((t) => t.name + "\0" + t.status)
						.sort()
						.join("\n");
			const bad = kept.filter(([name, r]) => {
				const is = by.get(name);
				return !is || is.error || says(is.tests) !== says(r.tests);
			});
			wrong = bad.length;
			console.log(
				`REUSE check: ran all ${ran.length} of ${asked} files; ${kept.length} would have been kept (${passed} tests), ${wrong} of them WRONGLY | ${written_}`,
			);
			for (const [name] of bad.slice(0, 20))
				console.log(`REUSE   WRONGLY KEPT: ${name}`);
		} else {
			for (const [name, r] of kept)
				results.push({ name, error: null, kept: true, tests: r.tests });
			console.log(
				`REUSE ran ${ran.length} of ${asked} files, kept ${kept.length} earlier results (${passed} tests passed then, NOT run now) | ${written_}`,
			);
		}
		if (!loose || process.env.TRACE) {
			for (const [w, n] of [...always].sort((a, b) => b[1] - a[1]))
				console.log(`REUSE   always run, ${n}: it used ${w}`);
			for (const [w, n] of [...unkept].sort((a, b) => b[1] - a[1]))
				console.log(
					`REUSE   not to be kept after this run, ${n}: it used ${w}`,
				);
			for (const [w, n] of [...why].sort((a, b) => b[1] - a[1]))
				console.log(`REUSE   ran ${n}: ${w}`);
			for (const [w, n] of [...blame].sort((a, b) => b[1] - a[1]).slice(0, 8))
				console.log(`REUSE   changed, first of ${n}: ${w.replace(">", " > ")}`);
		}
		return wrong;
	};
	return {
		choose,
		after,
		get left() {
			return mode === "check" ? 0 : kept.length;
		},
		get reported() {
			return mode === "strict" ? kept.length : 0;
		},
	};
};
