// A place in the compiled program, as a stack has it, back to the place in the project's source file: the module by the line
// (lines.json, from build.ts), then the line and column of the module's code, then Vite's source map for that code.
import fs from "node:fs";
import { SourceMap } from "node:module";
import { translate } from "./translate.mjs";

const FRAME =
	/^(\s*at )(?:(.*?) \()?((?:file:\/\/)?[^\s()]*?\/(full\.cjs|full\.aot|part\d+\.cjs|pkg\d+\.cjs)):(\d+):(\d+)\)?$/;
export const places = (out, vitest) => {
	const T = JSON.parse(fs.readFileSync(out + "/mods.json", "utf8"));
	const lines = JSON.parse(fs.readFileSync(out + "/lines.json", "utf8"));
	const patched =
		fs.existsSync(out + "/patch.new.json") && fs.existsSync(out + "/patch.json")
			? JSON.parse(fs.readFileSync(out + "/patch.new.json", "utf8"))
			: [];
	const texts = new Map(),
		text = (name) =>
			texts.get(name) ??
			texts
				.set(name, fs.readFileSync(`${out}/${name}`, "utf8").split("\n"))
				.get(name);
	const maps = new Map();
	// The code of a module as it is in the program, and its map to the source.
	const moduleOf = async (name, file) => {
		const key = `${name}\0${file}`;
		if (!maps.has(key))
			maps.set(
				key,
				(async () => {
					for (const p of T.projects)
						for (const [at, m] of Object.entries(p.fetched))
							if (m.file === file && m.code != null) {
								const project =
									vitest.projects.find(
										(x) => x.name === p.name.replace(/ \(.*$/s, ""),
									) ?? vitest.projects[0];
								const { code, map } = await translate(
									vitest,
									project,
									at.slice(0, at.indexOf("\0")),
									at.slice(at.indexOf("\0") + 1),
								);
								return (
									map && { code: code.split("\n"), map: new SourceMap(map) }
								);
							}
				})(),
			);
		return maps.get(key);
	};
	// The column Node would give. This engine points after the callee of a call (at its `(` or `.`), at the name of what `new`
	// makes, and at the start of `a.b` where reading `b` failed.
	const column = (line, at) => {
		let i = at;
		const name = (j) => {
			while (j > 0 && /[\w$]/.test(line[j - 1])) j--;
			return j;
		};
		if (line[i] === ".") return i + 1;
		if (line[i - 1] === "(") i--;
		if (i < at || line[i] === "(") {
			const j = name(i);
			if (j < i) i = j;
		}
		if (/(?:^|[^\w$.])new $/.test(line.slice(0, i))) return i - 4;
		const read = /^(?:[\w$]+\??\.)+(?=[\w$]+(?![\w$]*\s*\())/.exec(
			line.slice(i),
		);
		return read && i === name(i) ? i + read[0].length : i;
	};
	// `written`: the line of the program; `source`: the same line of the module's code; `head`: how much of the program's line
	// comes before the module's first.
	const locate = (file, mod, written, here, col, head) => {
		// (without what body.ts put in; the writer's small renamings move what follows them: the same text is looked for again)
		const unmarked = (s) =>
				s.replaceAll("[/*~*/", "").replaceAll("][0/*~*/]", ""),
			compiled = unmarked(written),
			source = mod.code[here] ?? "";
		col -=
			written.slice(0, col - 1).length -
			unmarked(written.slice(0, col - 1)).length;
		const rest = compiled.slice(col - 1, col + 23);
		let at =
			rest.length > 3
				? source.indexOf(rest, Math.max(0, col - 1 - head - 8))
				: -1;
		if (at < 0) at = Math.max(0, col - 1 - head);
		const found = mod.map.findEntry(here, column(source, at));
		return found && found.originalLine !== undefined
			? { file, line: found.originalLine + 1, column: found.originalColumn + 1 }
			: undefined;
	};
	const before = (s) => s.indexOf("'use strict';{") + "'use strict';{".length;
	const place = async (name, line, col) => {
		const base = name.replace(".aot", ".cjs"),
			table = lines[base];
		if (!table || base.startsWith("pkg")) return;
		const i = table.findLastIndex((x) => x[0] <= line);
		if (i < 0) return;
		const file = table[i][1],
			mod = await moduleOf(base, file);
		if (!mod) return;
		const here = line - table[i][0],
			written = text(base)[line - 1] ?? "";
		return locate(
			file,
			mod,
			written,
			here,
			col,
			here === 0 ? before(written) : 0,
		);
	};
	// A file patched after the build runs from a text of its own, named as the source file.
	const patchedPlace = async (file, line, col) => {
		const m = patched.find((p) => p.file === file);
		if (!m) return;
		const mod = await moduleOf("patch", file),
			fns = JSON.parse(fs.readFileSync(out + "/patch.json", "utf8"));
		const fn = Object.values(fns)
				.find((f) => f.file === file)
				?.fn.split("\n"),
			start = fn?.findIndex((l) => l.includes("'use strict';{"));
		if (!mod || !(start >= 0) || line - 1 < start) return;
		return locate(
			file,
			mod,
			fn[line - 1] ?? "",
			line - 1 - start,
			col,
			line - 1 === start ? before(fn[start]) : 0,
		);
	};
	return async (stack) => {
		const out_ = [];
		for (const l of String(stack).split("\n")) {
			if (/^\s*at .*(\(native\)|\bnative)$/.test(l)) continue;
			const f = l.match(FRAME);
			if (!f) {
				const p = l.match(/^(\s*at )(?:(.*?) \()?(\/[^():]+):(\d+):(\d+)\)?$/),
					at = p && (await patchedPlace(p[3], +p[4], +p[5]));
				if (at) out_.push(`${p[1]}${at.file}:${at.line}:${at.column}`);
				else out_.push(l);
				continue;
			}
			// (The program's own frames, and those of packages bundled into it, which have no map, are left out.)
			// (the program's own are named beside it)
			if (!f[3].startsWith("./") && !f[3].includes(out)) {
				out_.push(l);
				continue;
			}
			const at = await place(f[4], +f[5], +f[6]);
			if (!at) continue;
			const name =
				f[2] && !/^<anonymous>$|^async$/.test(f[2])
					? f[2].replace(/^async /, "")
					: "";
			out_.push(
				name
					? `${f[1]}${name} (${at.file}:${at.line}:${at.column})`
					: `${f[1]}${at.file}:${at.line}:${at.column}`,
			);
		}
		return out_.join("\n");
	};
};
