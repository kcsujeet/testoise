import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
// The runner's own files, by name, size and date: a program that another version of the runner made is built again.
export const own = () => {
	const home = import.meta.dir + "/..",
		h = createHash("sha1");
	for (const d of ["core", "vitest", "../dist"])
		for (const f of (
			readdirSync(`${home}/${d}`, { recursive: true }) as string[]
		)
			.filter((f) => /\.(c?js|mjs|ts|c|sh)$/.test(f))
			.sort()) {
			const s = statSync(`${home}/${d}/${f}`);
			h.update(`${d}/${f} ${s.size} ${Math.floor(s.mtimeMs)}\n`);
		}
	return h.digest("hex");
};
