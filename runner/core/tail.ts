// A report names the line each call was made on. The engine leaves a function's frame out when its last act is a call (`() => expect(x).toBe(y)`),
// and compiled code does that whatever the engine is told. So in test code such a call is handed through `__R.k`: no longer the function's last act.
// Written in place: lines stay.
import { createRequire } from "module";
// The project's Jest always has a parser with it.
export let parser: any;
export const useTail = (config: string) => {
	try {
		let r = createRequire(config);
		for (const n of [
			"jest",
			"jest-cli",
			"@jest/core",
			"jest-snapshot",
			"@babel/core",
		])
			r = createRequire(r.resolve(n));
		parser = r("@babel/parser");
	} catch {
		parser = undefined;
	}
};
export const HELPERS = /(test|spec|mock|fixture|setup|stories)/i;
export const noTailCalls = (code: string): string => {
	if (!code.includes("=>") && !code.includes("return")) return code;
	if (!parser) return code;
	let ast;
	try {
		ast = parser.parse(code, {
			sourceType: "script",
			allowReturnOutsideFunction: true,
			errorRecovery: true,
		});
	} catch {
		return code;
	}
	const calls = (n: any): boolean =>
		!!n &&
		(n.type === "CallExpression" ||
			n.type === "OptionalCallExpression" ||
			n.type === "TaggedTemplateExpression" ||
			(n.type === "ConditionalExpression" &&
				(calls(n.consequent) || calls(n.alternate))) ||
			(n.type === "LogicalExpression" && calls(n.right)) ||
			(n.type === "SequenceExpression" && calls(n.expressions.at(-1))));
	const cuts: [number, string][] = [];
	// Inside any parentheses the argument has of its own, which stay; a list of expressions needs one pair more. (`return(x())` has no space to lean on.)
	const wrap = (n: any) => {
		if (!calls(n)) return;
		const list = n.type === "SequenceExpression";
		cuts.push(
			[n.start, list ? " __R.k((" : " __R.k("],
			[n.end, list ? "))" : ")"],
		);
	};
	const walk = (n: any, plain: boolean) => {
		if (/Function|Method/.test(n.type) && n.body) {
			plain = !n.async && !n.generator;
			if (plain && n.body.type !== "BlockStatement") wrap(n.body);
		}
		if (n.type === "ReturnStatement" && plain) wrap(n.argument);
		for (const k in n) {
			const v = n[k];
			if (Array.isArray(v)) {
				for (const x of v) if (x && typeof x.type === "string") walk(x, plain);
			} else if (v && typeof v.type === "string") walk(v, plain);
		}
	};
	walk(ast.program, false);
	cuts.sort((a, b) => b[0] - a[0]);
	for (const [at, s] of cuts) code = code.slice(0, at) + s + code.slice(at);
	return code;
};
