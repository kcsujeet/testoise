// units.ts: a module cut into units: its top level, and each function in it. A unit's hash covers its own code, with every function
// inside it replaced by that function's header. No positions and no comments, so moving code does not change a hash.
// `noting` also writes `__h[n]=1;` at the start of every unit, so that a run can say which units it ran.
import { readFileSync, writeFileSync } from "fs";
import { createRequire } from "module";

// The parser the project's own Jest translates with.
let tool: any;
export const useUnits = (config: string) => {
	let q = createRequire(config);
	for (const n of [
		"jest",
		"jest-cli",
		"@jest/core",
		"jest-config",
		"@babel/core",
	])
		q = createRequire(q.resolve(n));
	tool = q("@babel/parser");
};
// `line`: the unit's own code reads a stack or Bun's own file functions where the runner cannot see it being done.
export type Unit = { key: string; hash: string; parent: number; line?: 1 };
// Packages whose readings of the clock, of random numbers and of functions' source stay inside them. Their call sites are marked as the program is
// built; any other reader counts. A judgement about each package, not a proof (README has the reason for each). A project adds and removes names in its
// package.json: "testoise": { "reuseIgnores": { "add": ["name", "@scope/*"], "remove": ["name"] } }.
export const IGNORED = [
	"react",
	"react-dom",
	"scheduler",
	"react-aria",
	"react-aria-components",
	"@react-aria/*",
	"react-stately",
	"@react-stately/*",
	"react-router",
	"@sentry/*",
	"@testing-library/*",
	"motion-dom",
	"framer-motion",
	"nuqs",
	"@tanstack/devtools-event-client",
];
export const ignoredIn = (dirs: string[]) => {
	const names = new Set(IGNORED);
	for (const d of dirs) {
		let own: any;
		try {
			own = JSON.parse(readFileSync(d + "/package.json", "utf8")).testoise
				?.reuseIgnores;
		} catch {}
		for (const n of own?.add ?? []) names.add(n);
		for (const n of own?.remove ?? []) names.delete(n);
	}
	return new RegExp(
		`/node_modules/(${[...names].map((n) => n.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace("*", "[\\w.-]+")).join("|") || "(?!)"})/`,
	);
};
const quieten = (path: string, code: string) => {
	// mockdate calls the real Date only to set up its own object and drops what it says.
	if (path.includes("/node_modules/mockdate/"))
		return code.replace(
			/_super\.call\(this\) \|\| this;/g,
			"(globalThis.__raw?.get(_super) || _super).call(this) || this;",
		);
	// Temporal takes one reading as it loads, only for the digits below a millisecond. Its other readings are what it says the time is: they count.
	if (path.includes("/node_modules/@js-temporal/polyfill/"))
		return code.replace(
			/\.BigInt\(Date\.now\(\)(\s*)%/g,
			".BigInt(__qc(Date,'now')$1%",
		);
	return /\.((now|random|toString)\(\)|(getRandomValues|randomUUID)\()/.test(
		code,
	)
		? quietCalls(code)
		: code;
};
// Every `a.now()`, `a.random()`, `a.toString()` becomes `__qc(a,"now")`. By the parser, not by the text: the same letters in a string stay as
// they are. What cannot be parsed is left alone, so its readings count.
const quietCalls = (code: string) => {
	let ast: any;
	try {
		ast = tool.parse(code, {
			sourceType: "script",
			allowReturnOutsideFunction: true,
			errorRecovery: true,
		});
	} catch {
		return code;
	}
	const at: [number, number, string][] = [],
		stack: any[] = [ast.program];
	while (stack.length) {
		const n = stack.pop();
		if (Array.isArray(n)) {
			for (const x of n) if (x && typeof x === "object") stack.push(x);
			continue;
		}
		const c = n.type === "CallExpression" ? n.callee : undefined,
			name = c?.property?.name ?? "";
		if (
			c?.type === "MemberExpression" &&
			!c.computed &&
			c.object.type !== "Super"
		) {
			const dot = code.lastIndexOf(".", c.property.start);
			if (
				!n.arguments.length &&
				/^(now|random|toString|randomUUID)$/.test(name)
			)
				at.push([n.start, n.start, "__qc("], [dot, n.end, `,"${name}")`]);
			else if (name === "getRandomValues" && n.arguments.length === 1) {
				const a = n.arguments[0];
				at.push([n.start, n.start, "__qc("], [dot, a.start, `,"${name}",`]);
			}
		}
		for (const k in n)
			if (
				k !== "loc" &&
				n[k] &&
				typeof n[k] === "object" &&
				!k.endsWith("Comments")
			)
				stack.push(n[k]);
	}
	at.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	let out = "",
		from = 0;
	for (const [s, e, text] of at) {
		out += code.slice(from, s) + text;
		from = e;
	}
	return out + code.slice(from);
};
const FN =
	/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ObjectMethod|ClassMethod|ClassPrivateMethod)$/;
const SKIP = new Set([
	"start",
	"end",
	"loc",
	"range",
	"extra",
	"comments",
	"leadingComments",
	"trailingComments",
	"innerComments",
	"typeAnnotation",
	"returnType",
	"typeParameters",
	"typeArguments",
	"superTypeParameters",
	"superTypeArguments",
	"implements",
	"predicate",
	"definite",
	"accessibility",
	"optional_type",
	"tokens",
	"errors",
]);
const gone = (n: any) =>
	!n
		? false
		: /^(TSInterfaceDeclaration|TSTypeAliasDeclaration|TSDeclareFunction|TSDeclareMethod)$/.test(
				n.type,
			) ||
			n.declare === true ||
			n.importKind === "type" ||
			n.exportKind === "type";
const keyName = (k: any): string =>
	!k
		? ""
		: k.type === "Identifier"
			? k.name
			: k.type === "PrivateName"
				? "#" + k.id.name
				: k.type === "StringLiteral" || k.type === "NumericLiteral"
					? String(k.value)
					: "";
export const units = (
	code: string,
	o: { ts?: boolean; first?: number; root?: string } = {},
): { units: Unit[]; code: string } | null => {
	let ast: any;
	try {
		ast = tool.parse(
			code,
			o.ts
				? {
						sourceType: "module",
						plugins: ["typescript", "jsx", "decorators-legacy"],
						errorRecovery: true,
					}
				: {
						sourceType: "script",
						allowReturnOutsideFunction: true,
						errorRecovery: true,
					},
		);
	} catch {
		return null;
	}
	const out: Unit[] = [],
		cuts: [number, string][] = [],
		note = o.first !== undefined;
	const unit = (key: string, parent: number) => {
		out.push({ key, hash: "", parent });
		return out.length - 1;
	};
	// Where the project stands is no part of what its code does.
	const digest = (s: string[]) =>
		Bun.hash(o.root ? s.join("").replaceAll(o.root, "") : s.join("")).toString(
			36,
		);
	const still = new Set<any>(),
		chained = new Set<any>();
	const PLACED = (n: any) =>
		(n?.type === "MemberExpression" ||
			n?.type === "OptionalMemberExpression") &&
		/^(stack|componentStack)$/.test(
			n.computed ? (n.property?.value ?? "") : (n.property?.name ?? ""),
		);
	// One unit's text. `seen`: how many children of each name it has had, so that a child's key does not depend on the others' names.
	const text = (
		node: any,
		me: number,
		seen: Map<string, number>,
		hint: string,
		s: string[],
	) => {
		if (node === null || typeof node !== "object") {
			s.push(
				typeof node === "bigint" ? node + "n" : (JSON.stringify(node) ?? "u"),
			);
			return;
		}
		if (Array.isArray(node)) {
			s.push("[");
			for (const c of node) {
				if (gone(c)) continue;
				text(c, me, seen, hint, s);
				s.push(",");
			}
			s.push("]");
			return;
		}
		const t = node.type;
		if (
			/^TS(AsExpression|SatisfiesExpression|NonNullExpression|TypeAssertion|InstantiationExpression)$/.test(
				t,
			)
		)
			return text(node.expression, me, seen, hint, s);
		if (FN.test(t)) return fn(node, me, seen, hint, s);
		if (t === "RegExpLiteral") {
			s.push("R", node.pattern, "/", node.flags);
			return;
		}
		if (t === "BigIntLiteral") {
			s.push("B", node.value);
			return;
		}
		// Places in source files. Most things called `stack` are not one, so a read is looked at as it happens (`__st`); where the read cannot be
		// wrapped without changing what the code does, the whole unit counts.
		if (t === "AssignmentExpression") still.add(node.left);
		else if (
			t === "UpdateExpression" ||
			(t === "UnaryExpression" && node.operator === "delete")
		)
			still.add(node.argument);
		else if (
			t === "CallExpression" ||
			t === "OptionalCallExpression" ||
			t === "NewExpression"
		) {
			if (PLACED(node.callee)) still.add(node.callee);
			if (t === "OptionalCallExpression" && !node.optional)
				chained.add(node.callee);
		} else if (t === "OptionalMemberExpression" && !node.optional)
			chained.add(node.object);
		else if (
			t === "ObjectPattern" &&
			node.properties.some((p: any) =>
				/^(stack|componentStack)$/.test(keyName(p.key)),
			)
		)
			out[me]!.line = 1;
		else if (t === "Identifier" && node.name === "Bun") out[me]!.line = 1;
		if (PLACED(node) && !still.has(node)) {
			if (chained.has(node)) out[me]!.line = 1;
			else if (note) cuts.push([node.start, "__st("], [-node.end, ")"]);
		}
		s.push("{", t ?? "");
		for (const k in node) {
			if (k === "type" || SKIP.has(k)) continue;
			const v = node[k];
			if (v === undefined || v === null || v === false) continue;
			const h =
				t === "VariableDeclarator" && k === "init"
					? keyName(node.id)
					: (t === "ObjectProperty" || t === "ClassProperty") && k === "value"
						? keyName(node.key)
						: t === "AssignmentExpression" && k === "right"
							? keyName(node.left.property ?? node.left)
							: t === "ClassExpression" || t === "ClassDeclaration"
								? keyName(node.id) || hint
								: hint;
			s.push(k, ":");
			text(v, me, seen, h, s);
			s.push(";");
		}
		s.push("}");
	};
	const fn = (
		n: any,
		parent: number,
		seen: Map<string, number>,
		hint: string,
		s: string[],
	) => {
		const name =
			keyName(n.id) ||
			(n.key && !n.computed
				? (n.kind === "get" || n.kind === "set"
						? n.kind + " "
						: n.static
							? "static "
							: "") + keyName(n.key)
				: "") ||
			hint ||
			"?";
		const k = seen.get(name) ?? 0;
		seen.set(name, k + 1);
		const me = unit(out[parent]!.key + ">" + name + ":" + k, parent),
			own = new Map<string, number>();
		const simple = n.params.every((p: any) => p.type === "Identifier");
		// The header, which belongs to the parent: what can be seen of a function that was never called. Parameters that run code of their own
		// (patterns, defaults) can throw before the body starts, so they belong to the parent too.
		s.push(
			"F",
			n.type,
			n.id?.name ?? "",
			n.async ? "a" : "",
			n.generator ? "g" : "",
			n.kind ?? "",
			n.static ? "s" : "",
			String(n.params.length),
		);
		if (n.computed || n.key) {
			if (n.computed) s.push("c");
			text(n.key, parent, seen, "", s);
		}
		if (n.decorators) text(n.decorators, parent, seen, "", s);
		const body: string[] = [];
		text(n.params, me, own, "", simple ? body : s);
		if (!simple) {
			body.push(String(n.params.length));
		}
		for (const d of n.body.directives ?? []) body.push("D", d.value.value);
		if (n.body.type === "BlockStatement") text(n.body.body, me, own, "", body);
		else text(n.body, me, own, "", body);
		out[me]!.hash = digest(body);
		if (note) {
			const id = o.first! + me;
			if (n.body.type === "BlockStatement")
				cuts.push([
					n.body.directives?.length
						? n.body.directives.at(-1).end
						: n.body.start + 1,
					`;__h[${id}]=1;`,
				]);
			else cuts.push([n.body.start, `(__h[${id}]=1,`], [-n.body.end, ")"]);
		}
	};
	const top = unit("", -1),
		s: string[] = [],
		p = ast.program;
	for (const d of p.directives) s.push("D", d.value.value);
	text(p.body, top, new Map(), "", s);
	out[top]!.hash = digest(s);
	if (note) {
		cuts.push([
			p.directives.length ? p.directives.at(-1).end : 0,
			`;__h[${o.first}]=1;`,
		]);
		// From the end, so that places stay true. A closing bracket (marked by a negative place) goes before what an outer unit opens at the same place.
		cuts.sort(
			(a, b) =>
				Math.abs(b[0]) - Math.abs(a[0]) ||
				(a[0] < 0 ? 1 : 0) - (b[0] < 0 ? 1 : 0),
		);
		for (const [at, ins] of cuts)
			code = code.slice(0, Math.abs(at)) + ins + code.slice(Math.abs(at));
	}
	return { units: out, code };
};

// ---------- what a build that records adds to the program. Without --reuse or --changed-code none of this is in it.
// Per module, the number of its first unit and its units. `__h[n]` is set when unit n runs.
export type Hits = {
	next: number;
	mods: [string, number, Unit[]][];
	root: string;
};
// `__st` looks at a stack as it is read, `__qc` calls the real function behind a watched one.
const GLOBALS = `globalThis.__h ??= new Uint8Array(1 << 21);
globalThis.__st ??= (v) => { if (typeof v === 'string' && /\\.[cm]?[jt]sx?:\\d/.test(v.replace(/\\b(part\\d+|full|patch)\\.cjs:\\d+/g, ''))) globalThis.__sts = 1; return v };
const __raws = (globalThis.__raw ??= new WeakMap()); globalThis.__qc ??= (o, k, a) => { const f = o[k], r = __raws.get(f) ?? f; return a === undefined ? r.call(o) : r.call(o, a) };
`;
// runner.cjs holds `/*@rec:name*/` where the recorder is called. A comment: nothing of it is in a program that does not record.
const CALLS: Record<string, string> = {
	start: "const rec = require('./record.cjs')(g, real, fs, proc, R);",
	lend: "rec.lend(lent);",
	clock: "rec.clock();",
	common: "rec.common(ownProcess);",
	watch: "rec.watch();",
	fakes: "rec.fakes(modern);",
	done: "rec.done(path, out);",
	realtime: "rec.realtime(),",
};
// The runner's own two looks at a function's text: the recorder's marks are not to be seen there, and it is not a test's look.
const OWN: [string, string][] = [
	["Function.prototype.toString.call(factory)", "rec.text(factory)"],
	["R.byPath.get(name).fn.toString()", "rec.text(R.byPath.get(name).fn)"],
];
export const recorder = (config: string, root: string, next = 0) => {
	useUnits(config);
	const hits: Hits = { next, mods: [], root },
		ignored = ignoredIn([
			...new Set([
				root,
				config.slice(0, config.lastIndexOf("/")),
				process.cwd(),
			]),
		]);
	// What a name in this module stands for is part of its top level: a new file can change it without a change of the text.
	const note = (p: string, m: any, list: Unit[]) => {
		list[0]!.hash = Bun.hash(
			list[0]!.hash +
				JSON.stringify([m.links, m.other ?? null]).replaceAll(root, ""),
		).toString(36);
		hits.mods.push([p, hits.next, list]);
		hits.next += list.length;
	};
	return {
		hits,
		globals: GLOBALS,
		head: "const __h = globalThis.__h;\n",
		// A JSON module says it was loaded by being asked for its text.
		json: (i: number, p: string, m: any) => {
			if (p.includes("/node_modules/")) return "";
			const id = hits.next;
			note(p, m, [
				{
					key: "",
					hash: Bun.hash(JSON.stringify(m.json)).toString(36),
					parent: -1,
				},
			]);
			return `{ const t = ${JSON.stringify(m.json)}; Object.defineProperty(__R.mods[${i}], 'json', { get() { globalThis.__h[${id}] = 1; return t }, configurable: true }) }\n`;
		},
		// One module's code, on its way into the program.
		code: (p: string, m: any, code: string) => {
			const special =
				p.includes("/node_modules/mockdate/") ||
				p.includes("/node_modules/@js-temporal/polyfill/");
			if (p.includes("/node_modules/"))
				return special || ignored.test(p) ? quieten(p, code) : code;
			const cut = units(code, { first: hits.next, root });
			if (cut) {
				note(p, m, cut.units);
				return cut.code;
			}
			// A module that cannot be cut up is one unit: any change in it counts for every file that loads it.
			const id = hits.next;
			note(p, m, [
				{
					key: "",
					hash: Bun.hash(code.replaceAll(root, "")).toString(36),
					parent: -1,
				},
			]);
			return `;__h[${id}]=1;` + code;
		},
		// The runner and the page are not the project's: their own readings of the clock are theirs.
		runner: (source: string) => {
			for (const [name, call] of Object.entries(CALLS)) {
				if (!source.includes(`/*@rec:${name}*/`))
					throw new Error(`runner.cjs has no place for the recorder's ${name}`);
				source = source.replaceAll(`/*@rec:${name}*/`, call);
			}
			for (const [was, is] of OWN) {
				if (!source.includes(was))
					throw new Error(
						"runner.cjs no longer reads a function's text where the recorder expects it",
					);
				source = source.replace(was, is);
			}
			return source;
		},
		quiet: (code: string) => quieten("", code),
		write: (file: string) => writeFileSync(file, JSON.stringify(hits)),
	};
};
export type Recorder = ReturnType<typeof recorder>;
