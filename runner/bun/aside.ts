// A test file's code runs once, and compiling it ahead costs more than that saves. Its code is moved out of the program
// into a file of its own, which the program reads from disk. The file reaches the program's names through `with`, so
// every binding stays the live one, and its own lines are left as they were.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

// Words that cannot name a getter's variable, and values that are what they are everywhere.
const UNNAMEABLE = new Set(
	"eval arguments undefined NaN Infinity await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield".split(" "),
);
// What means another thing in a file of its own: a name `import()` or `require` still take is found from that file.
const TIED = /\bimport\.meta\b|(?<![.\w$])(?:__dirname|__filename)\b|(?<![.\w$])(?:import|require)\(/;
const NAME = "[\\p{ID_Start}$_][\\p{ID_Continue}$\\u200c\\u200d]*";

// Every name the program may declare at its top. Too many is harmless: a getter for a name that is not there fails as
// the name itself would. Too few is not, so this takes whatever follows a comma where a list of declarators may go on.
const declarable = (js: string) => {
	const names = new Set<string>();
	const after = new RegExp(
		`(?:\\b(?:var|let|const|function\\*?|class)\\s+|[\\n\`\\]})],\\s*)(${NAME})`,
		"gu",
	);
	for (const m of js.matchAll(after)) names.add(m[1]!);
	const more = new RegExp(`,\\s*(${NAME})`, "gu");
	// (A list may go on after a text in backticks, on a line that starts with the text's own words.)
	for (const [line] of js.matchAll(
		/^(?:(?:[\]})`]|var |let |const )[^\n]*|[^\n]*`[^\n]*)$/gm,
	))
		for (const m of line.matchAll(more)) names.add(m[1]!);
	// What the built-in modules give is imported.
	for (const [, list] of js.matchAll(/^import (.+?) from "[^"\n]*";$/gm))
		for (const part of list!.replace(/[{}]/g, ",").split(",")) {
			const name = part.trim().split(" ").at(-1);
			if (name) names.add(name);
		}
	return names;
};
export const aside = (js: string, files: string[], out: string): string => {
	const lines = js.split("\n"),
		tests = new Set(files),
		wanted = new Set<string>(),
		used = new Set<string>(),
		names = declarable(js);
	// (The run list: `"<test file>": () => … init_x()…`.)
	let start = -1;
	for (let i = 0; i < lines.length; i++) {
		if (lines[i] === "await run({") start = i;
		const m = lines[i]!.match(/^ {2}("(?:[^"\\]|\\.)*"): \(\) => .*?\b(init_[\w$]+)/);
		if (m && tests.has(JSON.parse(m[1]!))) wanted.add(m[2]!);
	}
	if (start < 0 || !wanted.size) return js;
	const parser = new Bun.Transpiler({ loader: "js" }),
		words = new RegExp(NAME, "gu"),
		dir = out + "/aside/";
	mkdirSync(dir, { recursive: true });
	for (let i = 0; i < lines.length; i++) {
		const head = lines[i]!.match(/^var (init_[\w$]+) = __esm\d*\((async )?\(\) => \{$/);
		if (!head || !wanted.has(head[1]!)) continue;
		// The first closing line up to which it parses: one inside a template string does not.
		for (let end = i + 1; end < lines.length; end++) {
			if (lines[end] !== "});") continue;
			const body = lines.slice(i + 1, end).join("\n"),
				file = `module.exports = function (__testoiseNames) { with (__testoiseNames) { return ${head[2] ?? ""}function () { "use strict";\n${body}\n}.call(void 0); } };\n`;
			try {
				parser.transformSync(file);
			} catch {
				continue;
			}
			if (TIED.test(body)) break;
			for (const [word] of body.matchAll(words))
				if (names.has(word) && !UNNAMEABLE.has(word)) used.add(word);
			const name = createHash("sha1").update(file).digest("hex").slice(0, 20) + ".cjs";
			writeFileSync(dir + name, file);
			// The lines stay, empty, so that the program's source map still holds.
			lines[i + 1] = `  return __testoiseAside(${JSON.stringify(dir + name)}, ${i});`;
			lines.fill("", i + 2, end);
			i = end;
			break;
		}
	}
	// (Made before the copies are, which share it.)
	lines[start] = "__testoiseNames(); " + lines[start];
	// The object is built by `eval` at run time: a compiler that sees getters over these names keeps each of them as
	// one another function may change, and compiling the program then takes longer than the test files would have.
	const getters = [...used].map(
		(n) => `get ${n}() { return ${n}; }, set ${n}(__to) { ${n} = __to; },`,
	);
	// (Functions, so that they may stand at the end and be called from anywhere above.)
	return [
		...lines,
		"var __testoiseScope;",
		"function __testoiseNames() {",
		`  __testoiseScope = eval(${JSON.stringify(`({ __proto__: null,\n${getters.join("\n")}\n})`)});`,
		"}",
		"function __testoiseAside(path, above) {",
		// Where its first lines stand in the program, for the positions in a stack.
		"  (globalThis.__testoiseMoved ??= new Map()).set(path.slice(path.lastIndexOf('/') + 1), above);",
		"  return globalThis.__testoiseRequire(path)(__testoiseScope);",
		"}",
		"",
	].join("\n");
};
