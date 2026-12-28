// Libraries' hot functions, second pass (after edits-g5.ts, same rules): a piece is replaced only inside a function whose whole
// text is the one the change was made for (sha1); any other text runs untouched.
import { createHash } from "node:crypto";
import { block } from "./edits-g5";

export const WAS_H6: Record<string, [string, string[]]> = {};
const sha = (s: string) =>
	createHash("sha1").update(s).digest("hex").slice(0, 16);
// Several hashes where an ES module's function comes in two forms: as published, and as Jest's transform writes it.
const bound = (
	name: string,
	head: string,
	hashes: string,
	change: (body: string) => string,
) => {
	const known = hashes.split(" ");
	WAS_H6[name] = [head, known];
	return (source: string) => {
		const body = block(source, head);
		return body && known.includes(sha(body))
			? source.replace(body, () => change(body))
			: source;
	};
};
// Each piece must be there exactly once; a change that does not fit is a mistake in this file.
const swap = (
	body: string,
	...pairs: [string | RegExp, string | ((found: string[]) => string)][]
) =>
	pairs.reduce((text, [from, to]) => {
		const times =
			typeof from === "string"
				? text.split(from).length - 1
				: [...text.matchAll(new RegExp(from.source, "g"))].length;
		if (times !== 1)
			throw new Error("edits-h6: not once in the function: " + from);
		return text.replace(from, (...found: any[]) =>
			typeof to === "string" ? to : to(found),
		);
	}, body);

// react-aria `useId` registers the same ref with the same id in a FinalizationRegistry on every render; once does the same.
const ids = (body: string) =>
	"var h6Registered = new WeakMap();\n" +
	swap(
		body,
		[
			"if ($7ac82d1fee77eb8a$var$registry) $7ac82d1fee77eb8a$var$registry.register(cleanupRef, res);",
			`if ($7ac82d1fee77eb8a$var$registry && h6Registered.get(cleanupRef) !== res) {
        $7ac82d1fee77eb8a$var$registry.register(cleanupRef, res);
        h6Registered.set(cleanupRef, res);
    }`,
		],
		[
			"if ($7ac82d1fee77eb8a$var$registry) $7ac82d1fee77eb8a$var$registry.unregister(cleanupRef);",
			`if ($7ac82d1fee77eb8a$var$registry) $7ac82d1fee77eb8a$var$registry.unregister(cleanupRef);
            h6Registered.delete(cleanupRef);`,
		],
	);

// TanStack Hotkeys asks which platform this is for every definition on every commit: `navigator` is read once instead of three
// times, and the same two strings are not put into small letters again.
const platform = (body: string) => {
	// The function itself, under another name, is given what was read: its error messages stay as they were.
	const whole = swap(
		body,
		["function detectPlatform() {", "function h6Detect(navigator) {"],
		['if (typeof navigator === "undefined") return "linux";\n', ""],
	);
	return (
		`var h6Seen = null;
function detectPlatform() {
	let h6Navigator;
	try {
		h6Navigator = navigator;
	} catch (error) {
		if (typeof navigator === "undefined") return "linux";
		throw error;
	}
	if (h6Navigator === void 0) return "linux";
	if (h6Navigator === null) return h6Detect(h6Navigator);
	const platform = h6Navigator.platform;
	// Anything but text here: the function as it was, which may stop before it asks for more.
	if (typeof platform !== "string") return h6Detect(h6Navigator);
	const userAgent = h6Navigator.userAgent;
	if (h6Seen !== null && h6Seen.platform === platform && h6Seen.userAgent === userAgent) return h6Seen.result;
	const result = h6Detect({ platform, userAgent });
	if (typeof userAgent === "string") h6Seen = { platform, userAgent, result };
	return result;
}
` + whole
	);
};

// A hotkey written as text has one normal form per platform: it is worked out once. One that throws is not kept.
const normal = (body: string) =>
	"var h6Normal = new Map();\n" +
	swap(body, [
		"if (Array.isArray(hotkey)) {",
		`if (typeof hotkey === "string" && typeof platform === "string") {
		let known = h6Normal.get(platform);
		if (known === void 0) h6Normal.set(platform, known = new Map());
		let result = known.get(hotkey);
		if (result === void 0) {
			result = normalizeParsedChord(parseChord(hotkey, platform), platform);
			if (known.size < 1000) known.set(hotkey, result);
		}
		return result;
	}
	if (Array.isArray(hotkey)) {`,
	]);

// The adapter's update makes a set of the few new keys on every commit, to see which old ones are gone. They are looked through.
const bindings = (body: string) =>
	swap(
		body,
		[
			/const keys = new Set\(prepared\.map\(\(binding\) ?=> ?binding\.key\)\);/,
			"",
		],
		[
			"if (!keys.has(key))",
			"if (!prepared.some((binding) => binding.key === key))",
		],
	);
// Taking `target` out of an object that has none only copies it, and the object is this function's own.
const prepare = (body: string) =>
	swap(
		body,
		["const { target, ...merged } = {", "let target, merged = {"],
		[
			/\.\.\.definition\.options\s*\};/,
			`...definition.options
		};
		if ("target" in merged) ({ target, ...merged } = merged);`,
		],
	);
// react-router builds the same regular expression for the same route on every match. Paths that warn are not kept.
const paths = (body: string) => {
	const open = body.indexOf("{\n", body.indexOf("end = true)")) + 2;
	return (
		"var h6Paths = new Map();\n" +
		swap(
			body.slice(0, open) +
				`	let h6Key;
	if (typeof path === "string" && (path === "*" || !path.endsWith("*") || path.endsWith("/*"))) {
		h6Key = (caseSensitive ? "1" : "0") + (end ? "1" : "0") + path;
		const known = h6Paths.get(h6Key);
		if (known !== void 0) return known;
	}
` +
				body.slice(open),
			[
				/return \[\s*new RegExp\(regexpSource, caseSensitive \? void 0 : "i"\),\s*params\s*\];/,
				`const h6Result = [new RegExp(regexpSource, caseSensitive ? void 0 : "i"), params];
	if (h6Key !== void 0 && h6Paths.size < 5000) h6Paths.set(h6Key, h6Result);
	return h6Result;`,
			],
		)
	);
};

// moment builds a regular expression for every piece of literal text in a format, at every parse.
const tokens = (body: string) =>
	"var h6Tokens = new Map();\n    " +
	swap(body, [
		"return new RegExp(unescapeFormat(token));",
		`var known = h6Tokens.get(token);
            if (known === void 0) {
                known = new RegExp(unescapeFormat(token));
                if (h6Tokens.size < 1000) h6Tokens.set(token, known);
            }
            return known;`,
	]);

export const EDITS_H6: [string, RegExp, ((source: string) => string)[]][] = [
	[
		"ids",
		/\/react-aria\/dist\/private\/utils\/useId\.cjs$/,
		[
			bound(
				"useId",
				"function $7ac82d1fee77eb8a$export$f680877a34711e37(",
				"1458a824edd5ade4",
				ids,
			),
		],
	],
	[
		"hotkey platform",
		/\/@tanstack\/hotkeys\/dist\/platform\.js$/,
		[
			bound(
				"detectPlatform",
				"function detectPlatform() {",
				"541c3c6f55465d28 1005ae491b93cb96",
				platform,
			),
		],
	],
	[
		"hotkey names",
		/\/@tanstack\/hotkeys\/dist\/parse\.js$/,
		[
			bound(
				"normalizeHotkey",
				"function normalizeHotkey(",
				"4ea7184d1ee76397 427baa2e5e5cb356",
				normal,
			),
		],
	],
	[
		"hotkey bindings",
		/\/@tanstack\/hotkeys\/dist\/adapter\.js$/,
		[
			bound(
				"createHotkeyBindings",
				"function createHotkeyBindings() {",
				"b66c2da6700c889c b0326ea4cbcd8bfd",
				bindings,
			),
			bound(
				"prepareHotkeyDefinitions",
				"function prepareHotkeyDefinitions(",
				"077260c6c9de64a2 890fd60085d6fb21",
				prepare,
			),
		],
	],
	[
		"route patterns",
		/\/react-router\/dist\/(development|production)\/(lib\/router\/utils|index-react-server)\.js$/,
		[
			bound(
				"compilePath",
				"function compilePath(",
				"32555acdd689f3e4 e590d1c6e21ac9d6",
				paths,
			),
		],
	],
	[
		"date tokens",
		/\/moment\/moment\.js$/,
		[
			bound(
				"getParseRegexForToken",
				"    function getParseRegexForToken(",
				"4d6795e8089d97cd",
				tokens,
			),
		],
	],
];
