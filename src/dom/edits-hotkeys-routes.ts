// Libraries' hot functions, second pass (after edits-libraries.ts, same rules): a piece is replaced only inside a function whose whole
// text is the one the change was made for (sha1); any other text runs untouched.
import { bound } from "./edit-tools";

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
			throw new Error(
				"edits-hotkeys-routes: not once in the function: " + from,
			);
		return text.replace(from, (...found: any[]) =>
			typeof to === "string" ? to : to(found),
		);
	}, body);

// react-aria `useId` registers the same ref with the same id in a FinalizationRegistry on every render; once does the same.
const ids = (body: string) => {
	const registry = /\$\w+\$var\$registry/.exec(body)![0];
	return (
		"var testoiseRegistered = new WeakMap();\n" +
		swap(
			body,
			[
				`if (${registry}) ${registry}.register(cleanupRef, res);`,
				`if (${registry} && testoiseRegistered.get(cleanupRef) !== res) {
        ${registry}.register(cleanupRef, res);
        testoiseRegistered.set(cleanupRef, res);
    }`,
			],
			[
				`if (${registry}) ${registry}.unregister(cleanupRef);`,
				`if (${registry}) ${registry}.unregister(cleanupRef);
            testoiseRegistered.delete(cleanupRef);`,
			],
		)
	);
};

// TanStack Hotkeys asks which platform this is for every definition on every commit: `navigator` is read once instead of three
// times, and the same two strings are not put into small letters again.
const platform = (body: string) => {
	// The function itself, under another name, is given what was read: its error messages stay as they were.
	const whole = swap(
		body,
		["function detectPlatform() {", "function testoiseDetect(navigator) {"],
		['if (typeof navigator === "undefined") return "linux";\n', ""],
	);
	return (
		`var testoiseSeen = null;
function detectPlatform() {
	let testoiseNavigator;
	try {
		testoiseNavigator = navigator;
	} catch (error) {
		if (typeof navigator === "undefined") return "linux";
		throw error;
	}
	if (testoiseNavigator === void 0) return "linux";
	if (testoiseNavigator === null) return testoiseDetect(testoiseNavigator);
	const platform = testoiseNavigator.platform;
	// Anything but text here: the function as it was, which may stop before it asks for more.
	if (typeof platform !== "string") return testoiseDetect(testoiseNavigator);
	const userAgent = testoiseNavigator.userAgent;
	if (testoiseSeen !== null && testoiseSeen.platform === platform && testoiseSeen.userAgent === userAgent) return testoiseSeen.result;
	const result = testoiseDetect({ platform, userAgent });
	if (typeof userAgent === "string") testoiseSeen = { platform, userAgent, result };
	return result;
}
` + whole
	);
};

// A hotkey written as text has one normal form per platform: it is worked out once. One that throws is not kept.
const normal = (body: string) =>
	"var testoiseNormal = new Map();\n" +
	swap(body, [
		"if (Array.isArray(hotkey)) {",
		`if (typeof hotkey === "string" && typeof platform === "string") {
		let known = testoiseNormal.get(platform);
		if (known === void 0) testoiseNormal.set(platform, known = new Map());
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
		"var testoisePaths = new Map();\n" +
		swap(
			body.slice(0, open) +
				`	let testoiseKey;
	if (typeof path === "string" && (path === "*" || !path.endsWith("*") || path.endsWith("/*"))) {
		testoiseKey = (caseSensitive ? "1" : "0") + (end ? "1" : "0") + path;
		const known = testoisePaths.get(testoiseKey);
		if (known !== void 0) return known;
	}
` +
				body.slice(open),
			[
				/return \[\s*new RegExp\(regexpSource, caseSensitive \? void 0 : "i"\),\s*params\s*\];/,
				`const testoiseResult = [new RegExp(regexpSource, caseSensitive ? void 0 : "i"), params];
	if (testoiseKey !== void 0 && testoisePaths.size < 5000) testoisePaths.set(testoiseKey, testoiseResult);
	return testoiseResult;`,
			],
		)
	);
};

// moment builds a regular expression for every piece of literal text in a format, at every parse.
const tokens = (body: string) =>
	"var testoiseTokens = new Map();\n    " +
	swap(body, [
		"return new RegExp(unescapeFormat(token));",
		`var known = testoiseTokens.get(token);
            if (known === void 0) {
                known = new RegExp(unescapeFormat(token));
                if (testoiseTokens.size < 1000) testoiseTokens.set(token, known);
            }
            return known;`,
	]);

export const EDITS_HOTKEYS_ROUTES: [
	string,
	RegExp,
	((source: string) => string)[],
][] = [
	[
		"ids",
		/\/react-aria\/dist\/private\/utils\/useId\.cjs$/,
		[
			bound(
				"function $7ac82d1fee77eb8a$export$f680877a34711e37(",
				"1458a824edd5ade4",
				ids,
			),
		],
	],
	[
		"ids",
		/\/react-aria\/dist\/private\/utils\/useId\.mjs$/,
		[
			bound(
				"function $390e54f620492c70$export$f680877a34711e37(",
				"e64955df98192e6b",
				ids,
			),
		],
	],
	[
		"hotkey platform",
		/\/@tanstack\/hotkeys\/dist\/platform\.js$/,
		[
			bound(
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
				"function createHotkeyBindings() {",
				"b66c2da6700c889c b0326ea4cbcd8bfd",
				bindings,
			),
			bound(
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
				"function compilePath(",
				"32555acdd689f3e4 e590d1c6e21ac9d6",
				paths,
			),
		],
	],
	[
		"date tokens",
		/\/moment\/moment\.js$/,
		[bound("    function getParseRegexForToken(", "4d6795e8089d97cd", tokens)],
	],
];
