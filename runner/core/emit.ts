// emit.ts: one module as it stands in the program. Used for the whole program and for the patch over it.
import { builtinModules } from "module";
import { asWritten } from "./ascii";
import { born, maker } from "./born";
import { flat } from "./flat";
import { lazy } from "./lazy";
import { twins } from "./pure";
import { skin } from "./skin";
import { HELPERS, noTailCalls } from "./tail";
import type { Recorder } from "./units";

// What is taken from testoise as it is now: its speed edits and the way a kept package starts over.
type Edits = {
	edit: (p: string, s: string) => string;
	restartable: (p: string, s: string) => string;
};
let edits: Edits;
export const useEdits = (e: Edits) => {
	edits = e;
};
// From testoise's src/jest/runtime.ts (not exported there): the packages a test file gives a setting to.
const SETS =
	/\.(?:set[A-Z]\w*|configure\w*|extend|locale|use|register\w*|(?:en|dis)able[A-Z]\w*)\)?\(/;
// Also what is assigned to: `pkg.defaults.url = …`, `delete pkg.x`, `Settings.zone = …`.
const GIVES = /(?: [-+*/|&?]{0,3}= ?(?!=)|(?:\+\+|--))/;
export const settingsOf = (src: string) => {
	const found = new Set<string>();
	for (const [, name, from] of src.matchAll(
		/\b([\w$]+) = (?:\/\*[^*]*\*\/ ?)?(?:[\w$.]+\()*require\(["']([^"'.][^"']*)["']\)/g,
	)) {
		if (/^react(-dom)?($|\/)/.test(from!)) continue;
		const id = name!.replace(/\$/g, "\\$");
		if (
			new RegExp(
				`(?<![\\w$.])${id}(?:\\.\\w+)*(?:${SETS.source}|(?:\\.\\w+|\\[[^\\]\\n]*\\])${GIVES.source})`,
			).test(src)
		)
			found.add(from!);
	}
	return found.size ? [...found] : null;
};
const S = `("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*')`,
	lit = (s: string) => {
		try {
			return s[0] === '"'
				? JSON.parse(s)
				: JSON.parse(
						'"' +
							s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') +
							'"',
					);
		} catch {
			return null;
		}
	};
const RE = new RegExp(`(?<![.\\w$])require\\(\\s*${S}\\s*\\)`, "g");
// The page hides a node's inner fields by changing Object.keys, which a compiled program locks. So there the program's code asks this function instead: the
// page's own list, or, where nothing is locked, whatever Object.keys is at that moment (a test may spy on it). Each file of the program begins with LIST.
// The helpers skin.ts puts into code; the runner gives them their work (__skin) once it is there.
export const KEYS = `Object.assign(globalThis, { __r: (v) => v, __E: (e) => globalThis.__skin?.translate(e), __dp: (f) => globalThis.__skin ? globalThis.__skin.set(f) : f });\nObject.defineProperty(globalThis, '__list', { configurable: true, writable: true, value: (() => { const was = Object.keys, mine = (o) => was(o); try { Object.keys = mine } catch {} if (Object.keys !== mine) return (o) => (globalThis.__keys ?? was)(o); Object.keys = was; return (o) => Object.keys(o) })() });\n`;
export const LIST =
	"const __keys = globalThis.__list, __r = globalThis.__r, __E = globalThis.__E, __dp = globalThis.__dp;\nconst { __N: __N$aot, __g: __g$aot, __go: __go$aot, __m: __m$aot, __om: __om$aot, __mo: __mo$aot, __c: __c$aot, __co: __co$aot, __t: __t$aot, __o: __o$aot, __obj: __obj$aot, __all: __all$aot, __arr: __arr$aot, __rest: __rest$aot, __in: __in$aot, __w: __w$aot, __s: __s$aot, __b: __b$aot, __stop: __stop$aot, __eq: __eq$aot } = globalThis.__H ?? {}, __M = globalThis.__M;\n";
// A package may assign Object.keys (the shim for old browsers does): the file of the program it is in gets a __keys that can change.
export const settable = (text: string) =>
	/\b__keys\s*=[^=]/.test(text.replace(LIST, ""))
		? text.replace(
				"const __keys = globalThis.__list, ",
				"let __keys = globalThis.__list; const ",
			)
		: text;
export const askKeys = (code: string) =>
	code.replace(
		/(?<![\w$'"`]|[^.]\.)Object\.keys(?=\s*[(;,)\]}]|\.(?:call|apply|bind)\b)/g,
		"__keys",
	);
// A module's own script under Node, with the wrapper Jest uses, so that stack traces read the same.
export const asScript = (code: string) =>
	`({"Object.<anonymous>":function(module,exports,require,__dirname,__filename,global,jest,process){${code}\n}});`;
export const emit = (
	i: number,
	p: string,
	m: any,
	ids: Map<string, number>,
	cores: Set<string>,
	unreadable: string[],
	o: {
		speedEdits: boolean;
		tests: Set<string>;
		out?: (id: number, path: string, code: string) => void;
		alone?: (path: string) => boolean;
		rec?: Recorder;
	},
): string => {
	if (m.json !== undefined)
		return (
			`__d(${i}, ${JSON.stringify(p)}, 1, {}, null); __R.mods[${i}].json = ${JSON.stringify(m.json)};\n` +
			(o.rec?.json(i, p, m) ?? "")
		);
	const numbered = (from: any) => {
		const links: any = {};
		for (const [n, l] of Object.entries<any>(from)) {
			if (n === "@jest/globals") {
				links[n] = "@@jest";
				continue;
			}
			if (!l) {
				links[n] = null;
				continue;
			}
			if (l.core) {
				if (!l.core.startsWith("@@")) cores.add(l.core);
				links[n] = l.core;
			} else {
				const man = l.manual ? (ids.get(l.manual) ?? -1) : -1;
				links[n] =
					man >= 0 ? [ids.get(l.path), man, l.auto ? 1 : 0] : ids.get(l.path);
			}
		}
		return links;
	};
	// `other`: what this module imports instead when the test file runs in another kind of environment.
	const links = numbered(m.links),
		other: any =
			m.other &&
			Object.fromEntries(
				Object.entries(m.other).map(([cond, l]) => [cond, numbered(l)]),
			),
		varies = new Set(
			Object.values<any>(other ?? {}).flatMap((l) => Object.keys(l)),
		);
	let code: string = (m.code ?? `throw new Error("not translated")`)
		.replace(/^#![^\n]*/, "")
		.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "");
	if (p.includes("/node_modules/")) {
		if (o.speedEdits) code = edits.edit(p, code);
		code = edits.restartable(p, code);
		if (!process.env.NO_FLAT && !o.out && !process.env.V8_SKIN)
			code = flat(p, code);
	}
	// (Names whose text lazy.ts writes over keep their link: a test can still ask for one.)
	const settings = o.tests.has(p) ? settingsOf(code) : null,
		numbered_ = new Set<string>();
	code = code.replace(RE, (all, s) => {
		const n = lit(s),
			l = links[n];
		return typeof l === "number" &&
			!varies.has(n!) &&
			p.includes("/node_modules/")
			? `require(${l})`
			: all;
	});
	// A setter for a constant throws when it is used; the compiler refuses to see it at all, so it is written out.
	code = code.replace(
		/set ?\((\w+)\) \{\s*([\w$]+) = \1;\s*\}/g,
		(all, _, n) =>
			new RegExp(
				`^(?:async )?(?:function\\*?|class|let|var) ${n.replace(/\$/g, "\\$")}\\b`,
				"m",
			).test(code)
				? all
				: 'set (v) { throw new TypeError("Assignment to constant variable.") }',
	);
	if (o.rec) code = o.rec.code(p, m, code);
	if (
		!p.includes("/node_modules/") &&
		!o.out &&
		!process.env.V8_SKIN &&
		!process.env.NO_MEMO &&
		!o.tests.has(p)
	)
		code = twins(p, code);
	if (!p.includes("/node_modules/") && !process.env.NO_LAZY)
		code = lazy(
			p,
			code,
			(n) =>
				!!m.links[n]?.path?.includes("/node_modules/") &&
				!m.links[n].manual &&
				!m.other,
			(n) =>
				Object.hasOwn(links, n) &&
				typeof links[n] === "number" &&
				!varies.has(n)
					? (numbered_.add(n), links[n])
					: undefined,
		);
	if (
		!p.includes("/node_modules/") &&
		!o.out &&
		!process.env.V8_SKIN &&
		(o.tests.has(p) || HELPERS.test(p))
	)
		code = noTailCalls(code);
	code = asWritten(code);
	// Jest cannot read these either; a test that reaches one fails there too.
	try {
		new Function(
			"module",
			"exports",
			"require",
			"__dirname",
			"__filename",
			"global",
			"jest",
			"process",
			code,
		);
	} catch (e) {
		unreadable.push(p.split("node_modules/").pop()!);
		code = `throw new SyntaxError(${JSON.stringify(String(e))})`;
	}
	const left: any = {};
	for (const n in links)
		if (
			typeof links[n] !== "number" ||
			m.keep?.includes(n) ||
			varies.has(n) ||
			numbered_.has(n) ||
			code.includes(n)
		)
			left[n] = links[n];
	const flags =
		(p.includes("/node_modules/") ? 1 : 0) |
		(/\bjest\b/.test(code) ? 2 : 0) |
		(/\b(Element|Node|Document|Event|EventTarget|Array|String|Number|Object|Function|Promise|Map|Set|RegExp|Date|URL|Blob|Storage|Range|Window)\.prototype\b/.test(
			code,
		)
			? 4
			: 0) |
		(/requestAnimationFrame/.test(code) ? 8 : 0);
	let extra = "",
		script = "";
	const names =
		p.includes("/node_modules/") &&
		!o.out &&
		!process.env.V8_SKIN &&
		!process.env.NO_BORN &&
		o.alone?.(p)
			? born(p, code)
			: null;
	if (o.out) o.out(i, p, code);
	else if (!process.env.V8_SKIN) code = askKeys(code);
	else {
		const s = skin(askKeys(code));
		code = s.code;
		if (o.tests.has(p))
			script = `__R.sources[${i}] = ${JSON.stringify(asScript(code.replace(/(?<![\w$])__keys(?![\w$])/g, "__list")))};\n`;
		extra = `__R.mods[${i}].fns = ${JSON.stringify(s.fns)}; __R.mods[${i}].cuts = ${JSON.stringify(s.cuts)};\n`;
	}
	return (
		script +
		`__d(${i}, ${JSON.stringify(p)}, ${flags}, ${JSON.stringify(left)}` +
		(o.out || script
			? ");\n"
			: `, function (module, exports, require, __dirname, __filename, global, jest, process) {${code}\n});\n`) +
		(other ? `__R.mods[${i}].other = ${JSON.stringify(other)};\n` : "") +
		(settings
			? `__R.mods[${i}].settings = ${JSON.stringify(settings)};\n`
			: "") +
		(names?.names.length ? `__R.mods[${i}].born = ${maker(names)};\n` : "") +
		extra
	);
};
// Bun reads a file marked as ready one byte per character, so other letters are written as \\u….
// (A backslash before such a letter only means the letter: it goes, or it would escape the \ of \u….)
export const plain = (s: string) =>
	s.replace(
		/(\\*)([^\x00-\x7f])/g,
		(_, b: string, c: string) =>
			b.slice(b.length % 2) +
			"\\u" +
			c.charCodeAt(0).toString(16).padStart(4, "0"),
	);
export const coreList = (cores: Iterable<string>) =>
	[...cores]
		.map((c) => {
			const b = c.replace(/^node:/, "");
			return `${JSON.stringify(c)}: () => require(${JSON.stringify(builtinModules.includes(b) ? "node:" + b : b)})`;
		})
		.join(", ");
