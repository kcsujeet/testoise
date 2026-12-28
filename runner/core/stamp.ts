// What every file looked like when the program was compiled, and what changed since.
import {
	existsSync,
	readdirSync,
	readFileSync,
	realpathSync,
	statSync,
} from "fs";
import { dirname, resolve } from "path";
export type S = [number, number, string];
const hash = (p: string) => Bun.hash(readFileSync(p)).toString(36);
export const look = (p: string, was?: S): S => {
	const s = statSync(p);
	return was && was[0] === s.size && was[1] === s.mtimeMs
		? was
		: [s.size, s.mtimeMs, hash(p)];
};
// `snaps`: the snapshot files passed on the way, to find those whose test is gone.
export const tree = (config: any, snaps?: Set<string>) => {
	const ext = new RegExp(
			`\\.(${[...config.moduleFileExtensions, "json", "mjs", "cjs"].join("|")})$`,
		),
		skip = /^(node_modules|\.[^.].*|dist|build|coverage)$/,
		out = new Set<string>();
	const walk = (d: string) => {
		for (const e of readdirSync(d, { withFileTypes: true }))
			if (e.isDirectory()) {
				if (!skip.test(e.name)) walk(d + "/" + e.name);
			} else if (e.isFile() && ext.test(e.name)) out.add(d + "/" + e.name);
			else if (e.name.endsWith(".snap") && d.endsWith("/__snapshots__"))
				snaps?.add(d + "/" + e.name);
	};
	for (const r of config.roots) if (existsSync(r)) walk(r);
	return [...out];
};
// A settings file and the project's own files it loads, and those that they load.
export const follow = (files: string[], seen = new Set<string>()) => {
	for (const p of files) {
		if (seen.has(p) || p.includes("/node_modules/") || !existsSync(p)) continue;
		seen.add(p);
		follow(
			[
				...readFileSync(p, "utf8").matchAll(
					/(?:\bfrom|\bimport|\brequire|\bresolve)\s*\(?\s*['"](\.{1,2}\/[^'"\n]+)['"]/g,
				),
			].flatMap((m) => {
				const q = resolve(dirname(p), m[1]!),
					all = [
						q,
						q.replace(/\.([cm]?)js$/, ".$1ts"),
						...[
							".js",
							".cjs",
							".mjs",
							".ts",
							".cts",
							".mts",
							".json",
							"/index.js",
							"/index.ts",
						].map((e) => q + e),
					];
				return all
					.filter((f) => existsSync(f) && statSync(f).isFile())
					.slice(0, 1);
			}),
			seen,
		);
	}
	return [...seen];
};
// The environment variables a settings file or a translator names, with their values (hashed: some are secrets).
export const named = (files: string[]) => {
	const names = new Set<string>();
	for (const p of files) {
		const s = readFileSync(p, "utf8");
		for (const m of s.matchAll(
			/\benv\??\.(\w+)|\benv(?:\?\.)?\[['"`](\w+)['"`]\]/g,
		))
			names.add(m[1] ?? m[2]!);
		for (const m of s.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b/g))
			for (const n of m[1]!.split(",")) {
				const name = n.trim().match(/^\w+/)?.[0];
				if (name) names.add(name);
			}
	}
	return names;
};
const asked = (files: string[]) =>
	[...new Set(["NODE_ENV", "BABEL_ENV", ...named(files)])]
		.sort()
		.filter((n) => process.env[n] !== undefined)
		.map((n) => n + "=" + Bun.hash(process.env[n]!).toString(36));
// A change in one of these can change every file, so it needs a full build: settings and the variables they read, installed packages, our own
// code (`ours`), Bun and Node themselves.
export const mark = (dirs: string[], files: string[], ours: string[]) => {
	const l = new Set(files),
		node = Bun.which("node");
	for (const d of dirs) {
		for (const f of readdirSync(d))
			if (
				/^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|package-lock\.json|bun\.lockb?|\.babelrc.*|\.swcrc|\.nvmrc|\.node-version|\.tool-versions|tsconfig.*\.json)$|jest|babel\.config|JestConfig/i.test(
					f,
				) &&
				!/\.(spec|test)\./.test(f)
			) {
				const p = d + "/" + f;
				if (statSync(p).isFile()) l.add(p);
			}
		if (existsSync(d + "/node_modules/.modules.yaml"))
			l.add(d + "/node_modules/.modules.yaml");
	}
	const vars = asked([...l].filter((p) => /\.[cm]?[jt]s$|\.babelrc/.test(p)));
	return (
		[
			Bun.version,
			node ? realpathSync(node) + ":" + statSync(node).mtimeMs : "",
			...vars,
		].join(" ") +
		" " +
		[...l, ...ours]
			.sort()
			.map((p) => p.slice(p.lastIndexOf("/") + 1) + ":" + hash(p))
			.join(" ")
	);
};
// What the settings read while they were loaded (trace.cjs), as it is now.
export const reads = (r: {
	files: string[];
	dirs: string[];
	env: string[];
}) => {
	const at = (p: string) => {
		try {
			const s = statSync(p);
			return s.isDirectory() ? "d" : hash(p);
		} catch {
			return "-";
		}
	};
	const list = (d: string) => {
		try {
			return Bun.hash(readdirSync(d).join("\n")).toString(36);
		} catch {
			return "-";
		}
	};
	return [
		...r.files.map((p) => p + ":" + at(p)),
		...r.dirs.map((d) => d + ":" + list(d)),
		...r.env.map(
			(n) =>
				n +
				"=" +
				(process.env[n] === undefined
					? "-"
					: Bun.hash(process.env[n]!).toString(36)),
		),
	]
		.sort()
		.map((x) => x.replaceAll(" ", "_"))
		.join(" ");
};
