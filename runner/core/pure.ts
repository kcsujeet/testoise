// The build's half of "a style is computed once": every top-level function of the project gets a twin, a second copy that
// records what it reads and checks everything it does (see memo.js). Syntax not listed here: no twin, the function runs as ever.
import { createRequire } from "module";

// The text between the backticks of a file's templates, taken out: rewrites that read text must not reach into it (a lint
// rule's test is code in templates). `back` puts it there again.
export const maskTemplates = (code: string) => {
	const taken: string[] = [];
	const back = (s: string) =>
		s.replace(/__testoiseText(\d+)__/g, (_, i) => taken[+i]!);
	if (!tool || !code.includes("`")) return { code, back };
	let tree: any;
	try {
		tree = tool.parse(code, {
			sourceType: "module",
			plugins: ["jsx", "typescript"],
		});
	} catch {
		return { code, back };
	}
	const spans: [number, number][] = [];
	tool.traverse(tree, {
		TemplateElement(p: any) {
			const { start, end } = p.node;
			if (/\b(jest|vi|mock|import)\b/.test(code.slice(start, end)))
				spans.push([start, end]);
		},
	});
	let out = code;
	for (const [start, end] of spans.sort((a, b) => b[0] - a[0]))
		out =
			out.slice(0, start) +
			`__testoiseText${taken.push(out.slice(start, end)) - 1}__` +
			out.slice(end);
	return { code: out, back };
};

let tool: any;
// Babel is the project's own.
export const useBabel = (cwd: string) => {
	try {
		let found: string;
		try {
			found = createRequire(cwd + "/package.json").resolve("@babel/core");
		} catch {
			found = createRequire(import.meta.path).resolve("@babel/core"); // this package's own
		}
		const core = createRequire(found);
		const d = (m: any) => m.default ?? m;
		tool = {
			parse: core("@babel/parser").parse,
			traverse: d(core("@babel/traverse")),
			gen: d(core("@babel/generator")),
			t: core("@babel/types"),
		};
	} catch {
		tool = undefined;
	}
};
const HELPERS = "__N __g __go __m __om __mo __c __co __t __o __obj __all __arr __rest __in __w __s __b __stop __eq".split(" ");
const GLOBALS = new Set([
	"undefined",
	"NaN",
	"Infinity",
	"Math",
	"String",
	"Number",
	"Boolean",
	"Object",
	"Array",
	"JSON",
	"parseInt",
	"parseFloat",
	"isNaN",
	"isFinite",
]);
const NO = Symbol("no");
// What has no twin form gives up when (and only if) a run reaches it.
const twinOf = (path: any, t: any) => {
	const reject = (why = ""): never => {
		throw NO;
	};
	const root = path.node,
		kind = new Map<any, string>();
	const see = (p: any) => {
		const name = p.node.name,
			b = p.scope.getBinding(name);
		if (!b) {
			kind.set(
				p.node,
				GLOBALS.has(name)
					? "global"
					: name === "exports" || name === "module"
						? "fixed"
						: "bad",
			);
			return;
		}
		let s = b.scope,
			inside = false;
		while (s) {
			if (s.path.node === root) {
				inside = true;
				break;
			}
			s = s.parent;
		}
		kind.set(
			p.node,
			inside
				? "local"
				: b.constantViolations.length ||
						(b.kind !== "const" &&
							b.kind !== "hoisted" &&
							b.kind !== "module" &&
							b.kind !== "param")
					? "moving"
					: "fixed",
		);
	};
	path.traverse({
		Identifier(p: any) {
			if (p.isReferencedIdentifier() || p.isBindingIdentifier()) see(p);
		},
	});
	let tmp = 0;
	const id = (n: string) => t.identifier(n),
		str = (s: string) => t.stringLiteral(s);
	const call = (f: string, ...a: any[]) => t.callExpression(id(f + "$aot"), a);
	const safe = (n: any) =>
		t.isLiteral(n) && !t.isTemplateLiteral(n) && !t.isRegExpLiteral(n);
	const prim = (n: any) => {
		const x = expr(n);
		return safe(n) ? x : call("__s", x);
	};
	const key = (m: any) =>
		m.computed
			? expr(m.property)
			: m.property.type === "Identifier"
				? str(m.property.name)
				: reject("private");
	const args = (list: any[]) =>
		list.map((a: any) =>
			a.type === "SpreadElement"
				? t.spreadElement(call("__all", expr(a.argument)))
				: expr(a),
		);
	const give = (why: string) => call("__stop", str(why));
	const expr = (n: any): any => {
		try {
			return expr1(n);
		} catch (e) {
			if (e !== NO) throw e;
			return give(n.type);
		}
	};
	const expr1 = (n: any): any => {
		switch (n.type) {
			case "Identifier": {
				const k = kind.get(n);
				if (k === "bad" || k === undefined) reject("global " + n.name);
				return k === "moving"
					? call("__b", t.arrowFunctionExpression([], id(n.name)))
					: id(n.name);
			}
			case "StringLiteral":
			case "NumericLiteral":
			case "BooleanLiteral":
			case "NullLiteral":
			case "RegExpLiteral":
			case "BigIntLiteral":
				return t.cloneNode(n);
			case "ParenthesizedExpression":
				return expr(n.expression);
			case "TemplateLiteral":
				return t.templateLiteral(n.quasis, n.expressions.map(prim));
			case "TaggedTemplateExpression":
				return t.taggedTemplateExpression(
					call("__c", expr(n.tag)),
					t.templateLiteral(n.quasi.quasis, n.quasi.expressions.map(expr)),
				);
			case "MemberExpression":
				if (n.object.type === "Super") reject("super");
				return call("__g", expr(n.object), key(n));
			// A chain with ?. : short-circuiting over more than one step is not kept, and a twin that throws is simply not used.
			case "OptionalMemberExpression":
				return call(n.optional ? "__go" : "__g", expr(n.object), key(n));
			case "CallExpression":
			case "OptionalCallExpression": {
				const c = n.callee;
				if (
					c.type === "Super" ||
					c.type === "Import" ||
					(c.type === "Identifier" &&
						(c.name === "require" || c.name === "eval"))
				)
					reject("call " + c.name);
				if (
					c.type === "MemberExpression" ||
					c.type === "OptionalMemberExpression"
				)
					return t.callExpression(
						call(
							n.optional ? "__mo" : c.optional ? "__om" : "__m",
							expr(c.object),
							key(c),
						),
						args(n.arguments),
					);
				return t.callExpression(
					call(n.optional ? "__co" : "__c", expr(c)),
					args(n.arguments),
				);
			}
			case "SequenceExpression":
				return t.sequenceExpression(n.expressions.map(expr));
			case "ConditionalExpression":
				return t.conditionalExpression(
					expr(n.test),
					expr(n.consequent),
					expr(n.alternate),
				);
			case "LogicalExpression":
				return t.logicalExpression(n.operator, expr(n.left), expr(n.right));
			case "BinaryExpression": {
				const o = n.operator;
				if (o === "===" || o === "!==") {
					// Against text, a number or `undefined` it says nothing about which object was there.
					const plain = (x: any) =>
						(safe(x) && x.type !== "RegExpLiteral") ||
						(x.type === "Identifier" && x.name === "undefined") ||
						x.type === "UnaryExpression";
					if (plain(n.left) || plain(n.right))
						return t.binaryExpression(o, expr(n.left), expr(n.right));
					const e = call("__eq", expr(n.left), expr(n.right));
					return o === "===" ? e : t.unaryExpression("!", e);
				}
				if (
					(o === "==" || o === "!=") &&
					(n.right.type === "NullLiteral" || n.left.type === "NullLiteral")
				)
					return t.binaryExpression(o, expr(n.left), expr(n.right));
				if (o === "in") return call("__in", prim(n.left), expr(n.right));
				if (o === "instanceof") return reject("instanceof");
				return t.binaryExpression(o, prim(n.left), prim(n.right));
			}
			case "UnaryExpression":
				if (n.operator === "delete" || n.operator === "throw")
					reject(n.operator);
				return t.unaryExpression(
					n.operator,
					n.operator === "typeof" || n.operator === "!" || n.operator === "void"
						? expr(n.argument)
						: prim(n.argument),
				);
			case "ObjectExpression":
				return call(
					"__o",
					t.objectExpression(
						n.properties.map((p: any) => {
							if (p.type === "SpreadElement")
								return t.spreadElement(call("__all", expr(p.argument)));
							if (p.type !== "ObjectProperty") return reject("method");
							const k = p.computed ? prim(p.key) : t.cloneNode(p.key);
							return t.objectProperty(k, expr(p.value), p.computed);
						}),
					),
				);
			case "ArrayExpression":
				return call(
					"__o",
					t.arrayExpression(
						n.elements.map((e: any) =>
							e === null
								? null
								: e.type === "SpreadElement"
									? t.spreadElement(call("__all", expr(e.argument)))
									: expr(e),
						),
					),
				);
			case "ArrowFunctionExpression":
			case "FunctionExpression":
				return call("__t", fn(n));
			case "AssignmentExpression": {
				const l = n.left;
				// --reuse's note that a unit ran (units.ts): kept as it is. A computation that is not done again was done, and noted, before in this same process.
				if (l.type === "MemberExpression" && l.object.name === "__h")
					return t.cloneNode(n);
				if (l.type === "Identifier" && kind.get(l) === "local")
					return t.assignmentExpression(
						n.operator,
						id(l.name),
						n.operator === "=" || /^(&&|\|\||\?\?)=$/.test(n.operator)
							? expr(n.right)
							: prim(n.right),
					);
				if (l.type === "MemberExpression" && n.operator === "=")
					return t.assignmentExpression(
						"=",
						t.memberExpression(
							call("__w", expr(l.object)),
							l.computed ? prim(l.property) : t.cloneNode(l.property),
							l.computed,
						),
						expr(n.right),
					);
				return reject("assign");
			}
			case "UpdateExpression":
				if (
					n.argument.type !== "Identifier" ||
					kind.get(n.argument) !== "local"
				)
					reject("update");
				return t.cloneNode(n);
			default:
				return reject(n.type);
		}
	};
	// `{a, b: c = 1, ...rest} = from` becomes reads that are recorded.
	const bind = (pat: any, from: any, out: any[]) => {
		if (pat.type === "Identifier")
			out.push(t.variableDeclarator(id(pat.name), from));
		else if (pat.type === "AssignmentPattern") {
			const v = "__v" + tmp++;
			out.push(t.variableDeclarator(id(v), from));
			bind(
				pat.left,
				t.conditionalExpression(
					t.binaryExpression("===", id(v), id("undefined")),
					expr(pat.right),
					id(v),
				),
				out,
			);
		} else if (pat.type === "ObjectPattern") {
			const v = "__v" + tmp++,
				taken: any[] = [];
			out.push(t.variableDeclarator(id(v), call("__obj", from)));
			for (const p of pat.properties) {
				if (p.type === "RestElement") {
					bind(
						p.argument,
						call("__rest", id(v), t.arrayExpression(taken)),
						out,
					);
					continue;
				}
				const k = p.computed
					? prim(p.key)
					: p.key.type === "Identifier"
						? str(p.key.name)
						: expr(p.key);
				if (p.computed && taken) taken.push(t.cloneNode(k));
				else taken.push(k);
				bind(p.value, call("__g", id(v), t.cloneNode(k)), out);
			}
		} else if (pat.type === "ArrayPattern") {
			const v = "__v" + tmp++;
			out.push(t.variableDeclarator(id(v), call("__arr", from)));
			pat.elements.forEach((e: any, i: number) => {
				if (!e) return;
				if (e.type === "RestElement") reject("array rest");
				bind(e, t.memberExpression(id(v), t.numericLiteral(i), true), out);
			});
		} else reject(pat.type);
	};
	const stmt = (n: any): any => {
		try {
			return stmt1(n);
		} catch (e) {
			if (e !== NO) throw e;
			return t.expressionStatement(give(n.type));
		}
	};
	const stmt1 = (n: any): any => {
		switch (n.type) {
			case "BlockStatement":
				return t.blockStatement(n.body.map(stmt));
			case "ReturnStatement":
				return t.returnStatement(n.argument ? expr(n.argument) : null);
			case "ExpressionStatement":
				return t.expressionStatement(expr(n.expression));
			case "IfStatement":
				return t.ifStatement(
					expr(n.test),
					stmt(n.consequent),
					n.alternate ? stmt(n.alternate) : null,
				);
			case "VariableDeclaration": {
				const out: any[] = [];
				// A declaration that gives up must still declare.
				for (const d of n.declarations)
					if (d.init === null)
						out.push(t.variableDeclarator(t.cloneNode(d.id), null));
					else bind(d.id, expr(d.init), out);
				return t.variableDeclaration(n.kind, out);
			}
			case "SwitchStatement":
				return t.switchStatement(
					expr(n.discriminant),
					n.cases.map((c: any) =>
						t.switchCase(c.test ? expr(c.test) : null, c.consequent.map(stmt)),
					),
				);
			case "ForOfStatement": {
				if (n.await || n.left.type !== "VariableDeclaration") reject("for of");
				const v = "__v" + tmp++,
					out: any[] = [];
				bind(n.left.declarations[0].id, id(v), out);
				return t.forOfStatement(
					t.variableDeclaration("const", [t.variableDeclarator(id(v))]),
					call("__all", expr(n.right)),
					t.blockStatement([
						t.variableDeclaration(n.left.kind, out),
						stmt(n.body),
					]),
				);
			}
			case "ForInStatement":
				if (
					n.left.type !== "VariableDeclaration" ||
					n.left.declarations[0].id.type !== "Identifier"
				)
					reject("for in");
				return t.forInStatement(
					t.cloneNode(n.left),
					call("__all", expr(n.right)),
					stmt(n.body),
				);
			case "ForStatement":
				return t.forStatement(
					n.init
						? n.init.type === "VariableDeclaration"
							? stmt(n.init)
							: expr(n.init)
						: null,
					n.test ? expr(n.test) : null,
					n.update ? expr(n.update) : null,
					stmt(n.body),
				);
			case "BreakStatement":
			case "ContinueStatement":
			case "EmptyStatement":
				return t.cloneNode(n);
			default:
				return reject(n.type);
		}
	};
	const fn = (n: any): any => {
		if (n.async || n.generator) reject("async");
		const params: any[] = [],
			head: any[] = [];
		for (const p of n.params) {
			if (p.type === "Identifier") params.push(id(p.name));
			else if (p.type === "RestElement") {
				if (p.argument.type !== "Identifier") reject("rest");
				params.push(t.restElement(id(p.argument.name)));
			} else {
				const a = "__p" + tmp++;
				params.push(id(a));
				bind(p, id(a), head);
			}
		}
		const body =
			n.body.type === "BlockStatement"
				? n.body.body.map(stmt)
				: [t.returnStatement(expr(n.body))];
		if (head.length) body.unshift(t.variableDeclaration("let", head));
		return t.arrowFunctionExpression(params, t.blockStatement(body));
	};
	return fn(root);
};
export const twins = (code: string): string => {
	if (!tool || (!code.includes("=>") && !code.includes("function")))
		return code;
	let ast: any;
	try {
		ast = tool.parse(code, {
			sourceType: "module",
			plugins: ["jsx", "typescript"],
			errorRecovery: true,
		});
	} catch {
		return code;
	}
	const { t } = tool,
		cuts: [number, number, string][] = [],
		made: string[] = [];
	// Components and hooks: never a style, only weight.
	const ui = (n: any) =>
		/\.jsxs?\b|jsxDEV|\buse[A-Z]\w*\)?\(/.test(code.slice(n.start, n.end));
	const twin = (path: any) => {
		try {
			return tool.gen(twinOf(path, t), { compact: true, comments: false })
				.code as string;
		} catch {
			return null;
		}
	};
	// The name a function gets from where it stands, which wrapping it would lose.
	const named = (path: any): string | null => {
		const n = path.node,
			up = path.parentPath.node;
		if (n.id) return null;
		if (
			up.type === "VariableDeclarator" &&
			up.init === n &&
			up.id.type === "Identifier"
		)
			return up.id.name;
		if (
			up.type === "ObjectProperty" &&
			up.value === n &&
			!up.computed &&
			up.key.type === "Identifier"
		)
			return up.key.name === "__proto__" ? null : up.key.name;
		return null;
	};
	// True when the function is written where a value goes, so it can be wrapped where it stands.
	const wrappable = (path: any) => {
		const up = path.parentPath;
		return (
			(up.isCallExpression() && path.listKey === "arguments") ||
			up.isTemplateLiteral() ||
			up.isArrowFunctionExpression() ||
			up.isReturnStatement() ||
			up.isConditionalExpression() ||
			up.isLogicalExpression() ||
			up.isArrayExpression() ||
			(up.isObjectProperty() &&
				path.key === "value" &&
				!up.node.computed &&
				!up.node.shorthand) ||
			(up.isVariableDeclarator() && path.key === "init")
		);
	};
	const enter = (path: any, deep: number) => {
		const n = path.node,
			up = path.parentPath;
		if (n.async || n.generator || ui(n)) {
			path.skip();
			return;
		}
		const top = !path.getFunctionParent();
		if (n.type === "FunctionDeclaration") {
			const whole = up.isExportDeclaration() ? up.parentPath : up;
			if (top && n.id && whole.isProgram()) {
				const out = twin(path);
				if (out) {
					const i = made.push(out) - 1;
					cuts.push([
						whole.node.body[0].start,
						0,
						`__N$aot(${n.id.name},__tw,${i});`,
					]);
				}
			}
			return;
		}
		if (!wrappable(path)) return;
		const name = named(path);
		if (
			name === null &&
			(up.isVariableDeclarator() || up.isObjectProperty()) &&
			!n.id
		)
			return;
		// At the top the twin goes to the module's end (all its names are in reach there, and no line moves); inside another function it stays beside it.
		let s = path.scope.parent;
		while (s && s.path.type === "Program") s = s.parent;
		const atEnd = top && !s;
		if (top && !atEnd) return;
		// Inside another function only what can leave it and then be called by a style gets a twin: a value in a template, a property of an object, what is
		// returned. A callback given to a call or kept in a variable is reached through the twin of the function around it, and a getter that is being
		// defined is no style. (Of 2.8 million such twins in Sentry's suite one in 2,000 was ever asked for, all of them properties of an object.)
		if (
			!atEnd &&
			(path.listKey === "arguments" ||
				up.isVariableDeclarator() ||
				(up.isObjectProperty() &&
					/^(Object|Reflect)\.definePropert(y|ies)$/.test(
						up.parentPath.parentPath?.isCallExpression()
							? code.slice(
									up.parentPath.parentPath.node.callee.start,
									up.parentPath.parentPath.node.callee.end,
								)
							: "",
					)))
		)
			return;
		const out = twin(path);
		if (!out) return;
		const open = name === null ? "__N$aot(" : `__N$aot({${name}:`,
			shut = name === null ? "" : `}.${name}`;
		if (atEnd) {
			const i = made.push(out) - 1;
			cuts.push([n.start, 1, open], [n.end, 0, `${shut},__tw,${i})`]);
		} else
			cuts.push(
				[n.start, 1, open],
				[n.end, 0, `${shut},()=>${out.replace(/\n/g, " ")})`],
			);
	};
	try {
		// The twins are plain JavaScript; the positions of what is left stay, so the cuts still fit.
		tool.traverse(ast, {
			Identifier(path: any) {
				if (path.node.name === "this" && path.listKey === "params") path.remove();
			},
			TSTypeAnnotation: (path: any) => path.remove(),
			TSTypeParameterDeclaration: (path: any) => path.remove(),
			TSTypeParameterInstantiation: (path: any) => path.remove(),
			"TSAsExpression|TSSatisfiesExpression|TSNonNullExpression|TSTypeAssertion|TSInstantiationExpression"(path: any) {
				path.replaceWith(path.node.expression);
			},
		});
		tool.traverse(ast, {
			Function(path: any) {
				enter(path, 0);
			},
		});
	} catch {
		return code;
	}
	if (!cuts.length) return code;
	// From the end; at one place, closings before openings, and the outer function's text around the inner's.
	const order = cuts
		.map((c, i) => [...c, i] as const)
		.sort(
			(a, b) =>
				b[0] - a[0] || b[1] - a[1] || (a[1] ? b[3] - a[3] : a[3] - b[3]),
		);
	for (const [at, , s] of order) code = code.slice(0, at) + s + code.slice(at);
	const first = ast.program.body[0]?.start ?? 0;
	return (
		code.slice(0, first) +
		"var __tw=[];" +
		"const {" + HELPERS.map((h) => `${h}: ${h}$aot`).join(", ") + "} = globalThis.__H;" +
		code.slice(first) +
		"\n;" +
		made.map((m, i) => `__tw[${i}]=${m};`).join("") +
		"\n"
	);
};
