// The small C library that puts a process's memory back (core/rewind.c on macOS, core/rewind-linux.c on Linux). It is compiled once, by the machine's own C compiler,
// and kept beside its source. Without one every test file gets a process copy of its own: slower, the same results.
import { existsSync, renameSync, statSync } from "node:fs";

const core = `${import.meta.dir}/core`;
const mac = process.platform === "darwin";
const library = `${core}/rewind.${mac ? "dylib" : "so"}`;
const sources = [
	`${core}/${mac ? "rewind.c" : "rewind-linux.c"}`,
	`${core}/board.c`,
];

/** The library's path, or "" where it cannot be had. */
export const rewind = (say = (_: string) => {}): string => {
	const made = () => existsSync(library) && statSync(library).mtimeMs;
	if (sources.every((s) => made() >= statSync(s).mtimeMs)) return library;
	// (macOS answers for a missing compiler with a dialog: ask first whether there is one.)
	const cc =
		mac && Bun.spawnSync(["xcode-select", "-p"]).exitCode
			? null
			: Bun.which("cc");
	const how = mac
		? ["-O2", "-w", "-dynamiclib"]
		: ["-O2", "-w", "-shared", "-fPIC", "-Wl,-z,now"];
	const fresh = `${library}.${process.pid}`;
	const run = cc && Bun.spawnSync([cc, ...how, "-o", fresh, ...sources]);
	if (run && run.exitCode === 0) {
		renameSync(fresh, library);
		return library;
	}
	say(
		cc
			? `testoise: rewind could not be compiled, so every test file gets a process of its own:\n${run?.stderr}`
			: "testoise: no C compiler (cc) here, so every test file gets a process of its own, which is slower.\n",
	);
	return "";
};
