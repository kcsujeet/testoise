// patching.ts: the run after an edit, without building again. Says no (false) whenever the new text could ask for something the
// program does not hold: a new file, a settings file, a new import or mock.
import {
	existsSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { keep } from "../core/called-off";
import { NAMES, writer } from "./body";

const { LIST } = await import(import.meta.dir + "/../core/emit.ts");
export const patchFor = async (out: string, changed: string[]) => {
	// The same files, untouched since: the text made last time still holds.
	const began = Date.now(),
		stamp = out + "/patch.stamp",
		files = changed.join("\n");
	if (
		existsSync(out + "/patch.json") &&
		existsSync(stamp) &&
		readFileSync(stamp, "utf8") === files &&
		changed.every(
			(f) => existsSync(f) && statSync(f).mtimeMs < statSync(stamp).mtimeMs,
		)
	)
		return true;
	rmSync(out + "/patch.json", { force: true });
	if (
		changed.some(
			(f) => !f.startsWith("/") || !existsSync(f) || !statSync(f).isFile(),
		)
	)
		return false;
	// As the program was collected: with that Node, in that folder (Vitest looks for its settings from there).
	const made = JSON.parse(readFileSync(out + "/mods.json", "utf8")) as {
		node?: string;
		root: string;
	};
	const node =
		process.env.PATCH_NODE ??
		(made.node && existsSync(made.node) ? made.node : "node");
	const r = Bun.spawn([node, import.meta.dir + "/patch.mjs", out, ...changed], {
			cwd: made.root,
			env: process.env,
			stdout: "ignore",
			stderr: "pipe",
		}),
		said = new Response(r.stderr).text();
	if ((await r.exited) !== 0) {
		console.log(
			`NOTE the edit cannot be patched in, so everything is built again: ${(await said).trim().split("\n").pop()?.slice(0, 200)}`,
		);
		return false;
	}
	const { T, patched } = {
		T: JSON.parse(readFileSync(out + "/mods.json", "utf8")),
		patched: JSON.parse(readFileSync(out + "/patch.new.json", "utf8")) as {
			project: number;
			id: string;
			file: string;
			code: string;
		}[],
	};
	// (An inline snapshot is written where the source has it, which only a built program can tell.)
	if (patched.some((m) => /InlineSnapshot/.test(m.code))) {
		console.log(
			"NOTE the edited file has an inline snapshot: everything is built again",
		);
		return false;
	}
	const written = writer(T);
	keep(
		out + "/patch.json",
		JSON.stringify(
			Object.fromEntries(
				patched.map((m) => [
					`${m.project}|${m.id}`,
					{
						file: m.file, // (with the names every file of the program begins with)
						fn: `(() => { ${LIST} return (async (${NAMES}) => ${written(m.code, m.file)}) })()`,
					},
				]),
			),
		),
	);
	writeFileSync(stamp, files);
	utimesSync(stamp, began / 1000, began / 1000);
	return true;
};
