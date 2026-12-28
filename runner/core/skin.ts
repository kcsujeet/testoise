// The compiled program runs on JavaScriptCore; tests written for Node see V8. The build's half of making them look alike, on each module's code:
// - A call in tail position of strict code drops the caller's frame in JavaScriptCore. Its result is handed through __r(), so the caller stays.
// - A catch block turns the engine's message into V8's (__E), and an assignment to *.prepareStackTrace keeps V8's layout as the default (__dp).
// - A table of the module's functions (for the frame names V8 gives, `Class.method`, and where each begins) and of what was inserted, so that
//   columns in a stack are those of the code as Jest translated it.
import { createRequire } from "module";

let parse: (code: string, o: object) => any;
export const useParser = (config: string) => {
	const q = createRequire(config),
		jest = createRequire(q.resolve("jest")),
		cli = createRequire(jest.resolve("jest-cli")),
		c = createRequire(cli.resolve("@jest/core")),
		conf = createRequire(c.resolve("jest-config"));
	parse = createRequire(conf.resolve("@babel/core"))("@babel/parser").parse;
};
const FUNCTION =
	/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ClassMethod|ClassPrivateMethod|ObjectMethod)$/;
// The callbacks Jest calls with an object as `this`: V8 names their frames `Object.<anonymous>`.
const HOOK =
	/^(it|test|fit|xit|xtest|beforeEach|afterEach|beforeAll|afterAll|_test_gate|_test_gate_focus)$/;
const called = (n: any): boolean =>
	n.type === "Identifier"
		? HOOK.test(n.name)
		: n.type === "MemberExpression"
			? called(n.object)
			: n.type === "CallExpression" || n.type === "TaggedTemplateExpression"
				? called(n.callee ?? n.tag)
				: false;
const tail = (n: any): boolean => {
	switch (n.type) {
		case "CallExpression":
		case "OptionalCallExpression":
			return (
				!(n.callee.type === "Identifier" && n.callee.name === "eval") &&
				n.callee.type !== "Super"
			);
		case "TaggedTemplateExpression":
			return true;
		case "ConditionalExpression":
			return tail(n.consequent) || tail(n.alternate);
		case "LogicalExpression":
			return tail(n.right);
		case "SequenceExpression":
			return tail(n.expressions[n.expressions.length - 1]);
		case "ParenthesizedExpression":
			return tail(n.expression);
		default:
			return false;
	}
};
export type Skinned = { code: string; fns: string; cuts: string };
export const skin = (code: string): Skinned => {
	let ast: any;
	try {
		ast = parse(code, {
			sourceType: "script",
			allowReturnOutsideFunction: true,
			errorRecovery: true,
		});
	} catch {
		return { code, fns: "", cuts: "" };
	}
	const puts: [number, string, number, number][] = []; // position, text, line, column (0-based)
	const put = (
		pos: number,
		at: { line: number; column: number },
		text: string,
	) => puts.push([pos, text, at.line, at.column]);
	const wrap = (n: any) => {
		const two = n.type === "SequenceExpression";
		put(n.start, n.loc.start, two ? " __r((" : " __r(");
		put(n.end, n.loc.end, two ? "))" : ")");
	};
	const fns: [number, number, number, number, string][] = [];
	const walk = (n: any, parent: any, cls: string, sync: boolean) => {
		const t = n.type;
		if (FUNCTION.test(t)) {
			sync = !n.async && !n.generator;
			let type = "";
			if (t === "ClassMethod" || t === "ClassPrivateMethod") {
				if (n.kind !== "constructor") type = cls;
			} else if (t === "ObjectMethod") type = "Object";
			else if (parent?.type === "ObjectProperty" && parent.value === n)
				type = "Object";
			else if (
				parent?.type === "CallExpression" &&
				parent.callee !== n &&
				called(parent.callee)
			)
				type = "Object";
			else if (
				parent?.type === "AssignmentExpression" &&
				parent.right === n &&
				parent.left.type === "MemberExpression"
			) {
				const o = parent.left.object;
				type =
					o.type === "MemberExpression" &&
					o.property.name === "prototype" &&
					o.object.type === "Identifier"
						? o.object.name
						: "Object";
			}
			const l = n.loc;
			fns.push([l.start.line, l.start.column, l.end.line, l.end.column, type]);
			if (
				t === "ArrowFunctionExpression" &&
				sync &&
				n.body.type !== "BlockStatement" &&
				tail(n.body)
			)
				wrap(n.body);
		} else if (t === "ClassDeclaration" || t === "ClassExpression")
			cls =
				n.id?.name ??
				(parent?.type === "VariableDeclarator"
					? parent.id.name
					: parent?.type === "AssignmentExpression" &&
							parent.left.type === "Identifier"
						? parent.left.name
						: "");
		else if (t === "ReturnStatement") {
			if (sync && n.argument && tail(n.argument)) wrap(n.argument);
		} else if (t === "CatchClause") {
			if (n.param?.type === "Identifier")
				put(
					n.body.start + 1,
					{ line: n.body.loc.start.line, column: n.body.loc.start.column + 1 },
					`__E(${n.param.name});`,
				);
		} else if (
			t === "AssignmentExpression" &&
			n.operator === "=" &&
			n.left.type === "MemberExpression" &&
			n.left.property.name === "prepareStackTrace"
		) {
			put(n.right.start, n.right.loc.start, " __dp(");
			put(n.right.end, n.right.loc.end, ")");
		}
		for (const k in n) {
			if (
				k === "loc" ||
				k === "leadingComments" ||
				k === "trailingComments" ||
				k === "innerComments" ||
				k === "extra"
			)
				continue;
			const v = n[k];
			if (!v || typeof v !== "object") continue;
			if (Array.isArray(v)) {
				for (const c of v)
					if (c && typeof c.type === "string") walk(c, n, cls, sync);
			} else if (typeof v.type === "string") walk(v, n, cls, sync);
		}
	};
	walk(ast.program, null, "", true);
	// Stable for equal positions: openings were pushed before closings of the same node, and outer nodes before inner ones.
	puts.sort((a, b) => a[0] - b[0]);
	let out = "",
		from = 0,
		line = 0,
		added = 0;
	const cuts: number[] = [];
	for (const [pos, text, l, column] of puts) {
		out += code.slice(from, pos) + text;
		from = pos;
		if (l !== line) {
			line = l;
			added = 0;
		}
		cuts.push(l, column + added, text.length);
		added += text.length;
	}
	return {
		code: out + code.slice(from),
		fns: JSON.stringify(fns),
		cuts: JSON.stringify(cuts),
	};
};
