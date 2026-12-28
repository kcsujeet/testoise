// lazy.ts: an import of an installed package is run when it is first used, not where it is written.
// `var _x = require("pkg")` becomes `var _x = __R.lazy(require, "pkg", () => require("pkg"))`, and every use of `_x` becomes `_x()`.
// The runner decides at run time: only a package that was seen to load without changing anything is put off (see R.lazy).
import { createRequire } from "module";

const tools = new Map<string, any>();
const load = (p: string) => {
	try {
		const r = createRequire(p),
			parser = r.resolve("@babel/parser"),
			t = r.resolve("@babel/traverse");
		const k = parser + t;
		if (!tools.has(k))
			tools.set(k, { parse: r(parser).parse, traverse: r(t).default ?? r(t) });
		return tools.get(k);
	} catch {
		return null;
	}
};
// Where the module a name stands for is known (`numberOf`), an import that is not put off asks for it by number: the runner's `require` does the
// same with either, and by name it first looks the name up, in an object of this module's own that no engine cache knows (0.4% of a suite's time).
// Only calls the parser finds (never text in a string), written over to the same length, so lines and columns stay.
export const lazy = (
	p: string,
	code: string,
	isPackage: (name: string) => boolean,
	numberOf: (name: string) => number | undefined,
): string => {
	if (!/require\(["'][^"'./]/.test(code)) return code;
	const tool = load(p);
	if (!tool) return code;
	let ast;
	try {
		ast = tool.parse(code, {
			sourceType: "script",
			allowReturnOutsideFunction: true,
			errorRecovery: true,
		});
	} catch {
		return code;
	}
	const cuts: [number, number, string][] = [];
	// The call of require itself, inside whatever wraps it.
	const callOf = (n: any): any =>
		n.callee.name === "require" ? n : callOf(n.arguments[0]);
	const requireOf = (n: any): string | null => {
		if (n?.type !== "CallExpression") return null;
		if (
			n.callee.type === "Identifier" &&
			n.callee.name === "require" &&
			n.arguments.length === 1 &&
			n.arguments[0].type === "StringLiteral"
		)
			return n.arguments[0].value;
		// Babel's helpers that wrap an import; they change nothing.
		if (
			n.callee.type === "Identifier" &&
			/^_interopRequire(Default|Wildcard)$/.test(n.callee.name) &&
			n.arguments.length >= 1
		)
			return requireOf(n.arguments[0]);
		return null;
	};
	try {
		tool.traverse(ast, {
			Program(path: any) {
				for (const st of path.get("body")) {
					if (!st.isVariableDeclaration()) continue;
					for (const d of st.get("declarations")) {
						const id = d.node.id,
							init = d.node.init,
							name = requireOf(init);
						if (name === null) continue;
						const b =
							id.type === "Identifier" && isPackage(name)
								? d.scope.getBinding(id.name)
								: null;
						if (
							!b ||
							b.constantViolations.length ||
							b.referencePaths.some(
								(r: any) =>
									r.node.start < d.node.end ||
									r.parentPath.isExportNamedDeclaration?.(),
							)
						) {
							const at = callOf(init),
								num = numberOf(name),
								was = code.slice(at.start, at.end),
								to = `require(${num}`;
							if (
								num !== undefined &&
								to.length < was.length &&
								!was.includes("\n")
							)
								cuts.push([at.start, at.end, to.padEnd(was.length - 1) + ")"]);
							continue;
						}
						const call = callOf(init);
						cuts.push(
							[
								init.start,
								init.start,
								`__R.lazy(require, ${numberOf(name) ?? JSON.stringify(name)}, (_q) => (`,
							],
							[call.start, call.end, "_q"],
							[init.end, init.end, `))`],
						);
						for (const r of b.referencePaths) {
							const n = r.node,
								up = r.parentPath.node;
							if (
								up.type === "ObjectProperty" &&
								up.shorthand &&
								up.value === n
							)
								cuts.push([n.start, n.end, `${n.name}: ${n.name}()`]);
							else {
								// `new X.y()` must construct what X.y is, not call X.
								let c: any = r;
								while (c.parentPath.isMemberExpression() && c.key === "object")
									c = c.parentPath;
								if (c.parentPath.isNewExpression() && c.key === "callee")
									cuts.push([n.start, n.start, "("], [n.end, n.end, "())"]);
								else cuts.push([n.end, n.end, "()"]);
							}
						}
					}
				}
				path.stop();
			},
		});
	} catch {
		return code;
	}
	cuts.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
	for (const [a, b, s] of cuts) code = code.slice(0, a) + s + code.slice(b);
	return code;
};
