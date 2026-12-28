// The small C library that puts a process's memory back (core/rewind.c on macOS, core/rewind-linux.c on Linux). It is compiled once, by the machine's own C compiler,
// and kept beside its source, or in the user's cache folder where the install is read-only. Without one every test file gets a process copy of its own: slower, the same results.
import { dlopen } from "bun:ffi";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const core = `${import.meta.dir}/core`;
const mac = process.platform === "darwin";

/** The library's path, or "" where it cannot be had or the system refuses it. */
export const rewind = (say = (_: string) => {}): string => {
	const sources = [
		`${core}/${mac ? "rewind.c" : "rewind-linux.c"}`,
		`${core}/board.c`,
	];
	const hash = Bun.hash(
		[process.platform, process.arch]
			.concat(sources.map((s) => readFileSync(s, "utf8")))
			.join("\0"),
	).toString(36);
	const name = `rewind-${hash}.${mac ? "dylib" : "so"}`;
	const dirs = [
		core,
		join(
			process.env.XDG_CACHE_HOME ||
				join(homedir(), mac ? "Library/Caches" : ".cache"),
			"testoise",
		),
	];
	// (Linux before 6.7 has the library's calls refused.)
	const able = (library: string) =>
		mac ||
		dlopen(library, { able: { args: [], returns: "i32" } }).symbols.able()
			? library
			: "";
	const made = dirs.map((d) => `${d}/${name}`).find((f) => existsSync(f));
	if (made) return able(made);
	const without = (why: string) => {
		say(
			`testoise: ${why}, so every test file gets a process of its own, which is slower.\n`,
		);
		return "";
	};
	// (macOS answers for a missing compiler with a dialog: ask first whether there is one.)
	const cc =
		mac && Bun.spawnSync(["/usr/bin/xcode-select", "-p"]).exitCode
			? null
			: Bun.which("cc");
	if (!cc) return without("no C compiler (cc) here");
	const how = mac
		? ["-O2", "-w", "-dynamiclib"]
		: ["-O2", "-w", "-shared", "-fPIC", "-Wl,-z,now"];
	for (const dir of dirs) {
		const fresh = `${dir}/${name}.${process.pid}`;
		try {
			mkdirSync(dir, { recursive: true });
			writeFileSync(fresh, "");
		} catch {
			continue;
		}
		const run = Bun.spawnSync([cc, ...how, "-o", fresh, ...sources]);
		if (run.exitCode)
			return without(
				`the C library could not be compiled (${run.stderr.toString().trim().split("\n")[0]})`,
			);
		renameSync(fresh, `${dir}/${name}`);
		return able(`${dir}/${name}`);
	}
	return without("no folder to compile the C library into");
};
