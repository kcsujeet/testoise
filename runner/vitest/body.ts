// How a module's code, as Vite translated it, is written into the program. Used by build.ts and by the patch after an edit.
import { createRequire } from "node:module";

const { askKeys } = await import(import.meta.dir + "/../core/emit.ts");
export const NAMES =
	"__vite_ssr_exports__, __vite_ssr_import_meta__, __vite_ssr_import__, __vite_ssr_dynamic_import__, __vite_ssr_exportAll__, __vite_ssr_exportName__, __filename, __dirname, module, exports, require";
export const writer = (T: any) => {
	const outside = new Set<string>();
	for (const p of T.projects as any[])
		for (const [key, m] of Object.entries<any>(p.fetched))
			if ("externalize" in m) outside.add(key.slice(key.indexOf("\0") + 1));
	const direct = (code: string) => {
		const names = new Set<string>(),
			twin = (n: string) => n.replace("import", "imporT");
		code = code.replace(
			/^const (__vite_ssr_import_\d+__) = await __vite_ssr_import__\(("(?:[^"\\]|\\.)*")[^\n]*$/gm,
			(line, n, url) => {
				if (!outside.has(JSON.parse(url))) return line;
				names.add(n);
				return `${line} const ${twin(n)} = globalThis.__direct(${n});`;
			},
		);
		return names.size
			? code.replace(
					/__vite_ssr_import_\d+__(?=\.(?!default\b)[A-Za-z_$])/g,
					(n) => (names.has(n) ? twin(n) : n),
				)
			: code;
	};
	// Vue writes `v-model={x}` as `$event => x = $event` even where x is a `const`: a throw only when it runs, but Bun refuses the whole
	// program for it. Such a name is declared with `let` (only the throw is lost).
	const writable = (code: string) => {
		for (const [, name] of code.matchAll(
			/\$event => ([A-Za-z_$][\w$]*) = \$event/g,
		))
			code = code.replace(
				new RegExp(`\\bconst(?=\\s+${name.replace(/\$/g, "\\$")}\\s*=)`, "g"),
				"let",
			);
		return code;
	};
	// This engine leaves a function out of a stack when what it returns is a call (a tail call), in strict code. In a test file
	// that is often the test itself, `it('adds', () => expect(1 + 1).toBe(3))`, and with it the place of the failure: such a
	// call is wrapped in `[ ][0]`, which gives the same value. (The marks are taken out again where a place is read back.)
	const tests = new Set<string>((T.projects as any[]).flatMap((p) => p.files));
	const vitest = createRequire(
		createRequire(T.root + "/x.js").resolve("vitest/package.json"),
	);
	const { parseAst } = require(vitest.resolve("vite"));
	const kept = (code: string) => {
		const at: [number, string][] = [];
		const wrap = (node: any) => {
			if (
				node &&
				/^(CallExpression|ChainExpression|TaggedTemplateExpression)$/.test(
					node.type,
				)
			)
				at.push([node.start, "[/*~*/"], [node.end, "][0/*~*/]"]);
		};
		const walk = (node: any) => {
			if (Array.isArray(node)) return node.forEach(walk);
			if (!node || typeof node.type !== "string") return;
			if (node.type === "ReturnStatement") wrap(node.argument);
			if (
				node.type === "ArrowFunctionExpression" &&
				node.body.type !== "BlockStatement" &&
				!node.async
			)
				wrap(node.body);
			for (const value of Object.values(node))
				if (value && typeof value === "object") walk(value);
		};
		try {
			walk(parseAst(`(async () => {${code}\n})`));
		} catch {
			return code;
		}
		const before = "(async () => {".length;
		let out = "",
			from = 0;
		for (const [i, text] of at.sort((a, b) => a[0] - b[0])) {
			out += code.slice(from, i - before) + text;
			from = i - before;
		}
		return out + code.slice(from);
	};
	return (code: string, file?: string) =>
		`{'use strict';{${askKeys(writable(process.env.NODIRECT ? (file && tests.has(file) ? kept(code) : code) : direct(file && tests.has(file) ? kept(code) : code))).replace(/(?<![.\w$])process\.env\.NODE_ENV\b/g, "globalThis.process.env.NODE_ENV")}\n}}`;
};
