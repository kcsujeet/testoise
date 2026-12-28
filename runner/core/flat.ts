// flat.ts: packages built with esbuild (tsup, for one) hand out every export through two functions: `module.exports` has a getter that reads the same name,
// by key, from an inner object, whose getter gives the binding. And they read React through a copy of its exports made of such getters. Here the outer object
// gets the inner getter itself, and a copy that is only ever asked for known names gives way to the object it copies (__R.gives, .arrow, .names in runner.cjs).
// Only where the helpers read exactly as esbuild writes them. Off with NO_FLAT=1.
import { load } from "./born";

const COPY =
	"__defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });";
const HELPERS = [
	"var __defProp = Object.defineProperty;\n",
	"var __getOwnPropDesc = Object.getOwnPropertyDescriptor;\n",
	"var __getOwnPropNames = Object.getOwnPropertyNames;\n",
	"var __hasOwnProp = Object.prototype.hasOwnProperty;\n",
	`var __copyProps = (to, from, except, desc) => {\n  if (from && typeof from === "object" || typeof from === "function") {\n    for (let key of __getOwnPropNames(from))\n      if (!__hasOwnProp.call(to, key) && key !== except)\n        ${COPY}\n  }\n  return to;\n};\n`,
];
const EXPORT =
	"var __export = (target, all) => {\n  for (var name in all)\n    __defProp(target, name, { get: all[name], enumerable: true });\n};\n";
const TO_COMMON =
	'var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);\n';
const LISTED =
	/var (\w+) = \{\};\n__export\(\1, \{\n((?:  (?:[\w$]+|"[^"\\\n]+"): \(\) => [\w$.]+,?\n)*)\}\);\nmodule\.exports = __toCommonJS\(\1\);/;
const TO_ESM =
	/var (\w+) = __toESM\((require\((?:\d+|"[^"\\\n]+"|'[^'\\\n]+')\s*\))(, 1)?\);/g;
export const flat = (p: string, code: string): string => {
	if (!code.includes(COPY) || HELPERS.some((h) => !code.includes(h)))
		return code;
	// what is copied from another package's exports: its getter itself, if it is one that can't change and that doesn't ask who reads
	code = code.replace(
		COPY,
		"__defProp(to, key, { enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable, get: __R.arrow(desc) || (() => from[key]) });",
	);
	if (code.includes(EXPORT) && code.includes(TO_COMMON))
		code = code.replace(LISTED, (all, inner, list) =>
			/^  "?(?:__esModule|__proto__)"?:/m.test(list)
				? all
				: all.replace(
						`module.exports = __toCommonJS(${inner});`,
						`module.exports = __R.gives(__defProp({}, "__esModule", { value: true }), ${inner});`,
					),
		);
	const copies = [...code.matchAll(TO_ESM)];
	if (!copies.length) return code;
	const tool = load(p);
	if (!tool) return code;
	let ast;
	try {
		ast = tool.parse(code, { sourceType: "script" });
	} catch {
		return code;
	}
	const names = new Map<string, string[]>();
	tool.traverse(ast, {
		Program(path: any) {
			for (const [, name] of copies) {
				const b = path.scope.getBinding(name),
					used = new Set<string>();
				if (
					!b ||
					b.constantViolations.length ||
					b.path.parentPath?.parentPath !== path
				)
					continue;
				// read as `React.name` and nothing else
				if (
					b.referencePaths.every((r: any) => {
						const m = r.parentPath,
							up = m.parentPath;
						if (
							!m.isMemberExpression() ||
							r.key !== "object" ||
							m.node.computed ||
							(up.isAssignmentExpression() && m.key === "left") ||
							up.isUpdateExpression() ||
							up.isUnaryExpression({ operator: "delete" }) ||
							(up.isAssignmentPattern() && m.key === "left") ||
							up.isArrayPattern() ||
							up.isRestElement() ||
							(up.isObjectProperty() && up.parentPath.isObjectPattern()) ||
							((up.isForOfStatement() || up.isForInStatement()) &&
								m.key === "left")
						)
							return false;
						used.add(m.node.property.name);
						return true;
					}) &&
					!used.has("default") &&
					!used.has("__esModule") &&
					!used.has("__proto__") &&
					used.size
				)
					names.set(name, [...used]);
			}
			path.stop();
		},
	});
	return code.replace(TO_ESM, (all, name, from, node) =>
		names.has(name)
			? `var ${name} = __R.names(__toESM, ${from}, ${node ? 1 : "void 0"}, ${JSON.stringify(names.get(name))});`
			: all,
	);
};
