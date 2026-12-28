// born.ts: the names a package's module always gives its `exports`, so that the object can be born with them (reads of them are then plain reads).
// Only where nothing but the module itself can tell: `exports` is used as `exports.name` only, `module` not at all, every assignment stands where it
// always runs (top of the module, or the top of the usual development-only wrapper), and no `return` leaves in between.
// The order of the keys is the order of first assignment, as before. The caller must also know that the module is in no cycle.
import { createRequire } from "module";

const tools = new Map<string, any>();
export const load = (p: string) => {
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
export type Born = { names: string[]; dev: boolean; why?: string };
const isDev = (n: any) =>
	n?.type === "BinaryExpression" &&
	(n.operator === "!==" || n.operator === "!=") &&
	[n.left, n.right].some(
		(s: any) => s.type === "StringLiteral" && s.value === "production",
	) &&
	[n.left, n.right].some(
		(s: any) =>
			s.type === "MemberExpression" &&
			s.property.name === "NODE_ENV" &&
			s.object?.property?.name === "env" &&
			s.object.object?.name === "process",
	);
export const born = (p: string, code: string): Born => {
	const no = (why: string): Born => ({ names: [], dev: false, why });
	if (!/(?<![.\w$])exports\./.test(code)) return no("no exports");
	if (/__proto__/.test(code) && /exports\.__proto__/.test(code))
		return no("__proto__");
	const tool = load(p);
	if (!tool) return no("no parser");
	let ast;
	try {
		ast = tool.parse(code, { sourceType: "script" });
	} catch {
		return no("parse");
	}
	// where an assignment always runs: the statements themselves; `order` is the order in which they make the names
	const sure = new Set<any>(),
		order: string[] = [];
	let dev = false,
		early = false;
	const take = (e: any) => {
		if (e.type === "SequenceExpression") return e.expressions.forEach(take);
		if (e.type !== "AssignmentExpression" || e.operator !== "=") return;
		take(e.right);
		const l = e.left;
		if (
			l.type === "MemberExpression" &&
			!l.computed &&
			l.object.name === "exports"
		) {
			sure.add(e);
			last = Math.max(last, e.start);
			if (!order.includes(l.property.name)) order.push(l.property.name);
		}
	};
	// both ways of an `if` that make the same names in the same order
	const named = (n: any): string[] => {
		const out: string[] = [],
			list = n?.type === "BlockStatement" ? n.body : n ? [n] : [];
		for (const s of list) {
			if (s.type !== "ExpressionStatement") continue;
			const t = (e: any) => {
				if (e.type === "SequenceExpression") return e.expressions.forEach(t);
				if (e.type === "AssignmentExpression" && e.operator === "=") {
					t(e.right);
					if (
						e.left.type === "MemberExpression" &&
						!e.left.computed &&
						e.left.object.name === "exports"
					)
						out.push(e.left.property.name);
				}
			};
			t(s.expression);
		}
		return out;
	};
	// `Object.defineProperty(exports, "name", …)` after the last assignment adds its name at the end, born or not (the page's edits to React do that)
	const late = new Map<any, { at: number; name: string }>();
	const hidden = (e: any) => {
		if (
			e.type === "CallExpression" &&
			e.callee.object?.name === "Object" &&
			e.callee.property?.name === "defineProperty" &&
			e.arguments[0]?.name === "exports" &&
			e.arguments[1]?.type === "StringLiteral"
		)
			late.set(e.arguments[0], { at: e.start, name: e.arguments[1].value });
	};
	let last = 0;
	const visit = (list: any[]) => {
		for (const s of list) {
			if (s.type === "ReturnStatement" || s.type === "ThrowStatement")
				early = true;
			else if (s.type === "ExpressionStatement") {
				let e = s.expression,
					guarded = false;
				if (
					e.type === "LogicalExpression" &&
					e.operator === "&&" &&
					isDev(e.left)
				) {
					e = e.right;
					guarded = true;
				}
				if (e.type === "UnaryExpression") e = e.argument;
				if (
					e.type === "CallExpression" &&
					!e.arguments.length &&
					e.callee.type === "FunctionExpression" &&
					!e.callee.params.length &&
					!e.callee.async &&
					!e.callee.generator
				) {
					if (guarded) dev = true;
					visit(e.callee.body.body);
				} else {
					take(s.expression);
					hidden(s.expression);
				}
			} else if (
				s.type === "IfStatement" &&
				isDev(s.test) &&
				!s.alternate &&
				s.consequent.type === "BlockStatement"
			) {
				dev = true;
				visit(s.consequent.body);
			} else if (s.type === "IfStatement" && s.alternate) {
				const a = named(s.consequent),
					b = named(s.alternate);
				if (a.length && a.join() === b.join())
					for (const c of [s.consequent, s.alternate])
						for (const t of c.type === "BlockStatement" ? c.body : [c])
							if (t.type === "ExpressionStatement") take(t.expression);
			}
		}
	};
	visit(ast.program.body);
	if (early) return no("leaves early");
	let why = "";
	tool.traverse(ast, {
		// `module` may be asked for other things (React asks it for Node's require), but not for its exports, and may not be handed on
		ReferencedIdentifier(path: any) {
			if (path.node.name === "eval" && !path.scope.getBinding("eval"))
				why = "eval";
			if (path.node.name !== "module" || path.scope.getBinding("module"))
				return;
			const m = path.parentPath;
			if (
				m.isUnaryExpression({ operator: "typeof" }) ||
				(m.isLogicalExpression({ operator: "&&" }) && path.key === "left")
			)
				return;
			if (
				m.isMemberExpression() &&
				path.key === "object" &&
				(m.node.computed
					? m.node.property.type === "Identifier"
					: m.node.property.name !== "exports") &&
				!m.parentPath.isAssignmentExpression()
			)
				return;
			if (
				m.isCallExpression() &&
				path.listKey === "arguments" &&
				path.key === 0 &&
				m.node.callee.property?.name === "call"
			)
				return;
			why = "module";
		},
		ThisExpression(path: any) {
			if (
				!path.findParent(
					(q: any) => q.isFunction() && !q.isArrowFunctionExpression(),
				)
			)
				why = "this";
		},
		Identifier(path: any) {
			if (
				path.node.name !== "exports" ||
				(!path.isReferencedIdentifier() &&
					!(path.parentPath.isMemberExpression() && path.key === "object")) ||
				path.scope.getBinding("exports")
			)
				return;
			const m = path.parentPath;
			if (m.isUnaryExpression({ operator: "typeof" })) return;
			// (the page's own two hidden names may be added anywhere: they are not enumerable, only their place among the hidden ones moves)
			if (
				m.isCallExpression() &&
				m.node.callee.object?.name === "Object" &&
				m.node.callee.property?.name === "defineProperty" &&
				/^__(restart|adopt)$/.test(m.node.arguments[1]?.value) &&
				m.node.arguments[0] === path.node
			)
				return;
			const d = late.get(path.node);
			if (
				d &&
				d.at > last &&
				!order.includes(d.name) &&
				d.name !== "__esModule"
			)
				return;
			if (!m.isMemberExpression() || path.key !== "object" || m.node.computed) {
				why = "exports used as a whole";
				return;
			}
			const name = m.node.property.name,
				up = m.parentPath;
			if (name in Object.prototype) {
				why = "name of Object.prototype";
				return;
			}
			if (up.isAssignmentExpression() && m.key === "left") {
				if (!sure.has(up.node)) why = "assigned conditionally or in a function";
			} else if (
				up.isUpdateExpression() ||
				up.isUnaryExpression({ operator: "delete" }) ||
				up.isAssignmentPattern() ||
				up.isArrayPattern() ||
				up.isRestElement() ||
				(up.isObjectProperty() && up.parentPath.isObjectPattern()) ||
				((up.isForOfStatement() || up.isForInStatement()) && m.key === "left")
			)
				why = "written another way";
		},
	});
	if (why) return no(why);
	return order.length ? { names: order, dev } : no("nothing");
};
export const maker = (b: Born) => {
	const o = `{${b.names.map((n) => `${JSON.stringify(n)}: void 0`).join(", ")}}`;
	return b.dev
		? `(process) => process.env.NODE_ENV !== "production" ? (${o}) : {}`
		: `() => (${o})`;
};
