// Writes the program's files from what the collectors left (mods.json), in a process of its own: what that takes (0.8 GB on Sentry)
// is given back before the compiler starts, and the launcher never holds it. bun make.ts <JSON of Ask>: <dir>/made.json.
import { existsSync, writeFileSync } from "fs";
import { dirname } from "path";
import { bundle, readMods, type Where } from "./bundle";
import { look, type S, tree } from "./stamp";

export type Ask = { dir: string; where: Where; node: string; record: boolean };
const { dir, where, node, record }: Ask = JSON.parse(process.argv[2]!);
const { info, mods } = readMods(dir),
	files: Record<string, S> = {},
	snaps = new Set<string>();
for (const p of tree(info.config, snaps)) files[p] = look(p);
// Also what the program holds from elsewhere in the project, such as a set-up file outside `roots`.
for (const [p] of mods)
	if (!files[p] && !p.includes("/node_modules/") && existsSync(p))
		files[p] = look(p);
// And the package.json that speaks for each of its files: `main`, `exports` and `imports` decide what an import means.
const passed = new Set<string>();
for (const p of Object.keys(files))
	for (let d = dirname(p); !passed.has(d); d = dirname(d)) {
		passed.add(d);
		const j = d + "/package.json";
		if (existsSync(j)) {
			files[j] ??= look(j);
			break;
		}
		if (d === "/") break;
	}
const b = await bundle(
	dir,
	where,
	node,
	record
		? (await import("./units")).recorder(where.config, info.config.rootDir)
		: undefined,
);
writeFileSync(
	dir + "/made.json",
	JSON.stringify({
		config: info.config,
		global: info.global,
		environment: info.environment,
		read: info.read,
		files,
		snaps: [...snaps],
		modules: b.modules,
		mb: b.mb,
		unreadable: b.unreadable.length,
		missing: b.missing,
	}),
);
