// s6: React DOM's development build, render side. Bound to the sha1 of the functions it relies on.
import { createHash } from "node:crypto";

const whole = (s: string, head: string) => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const j = s.indexOf("\n    }\n", i);
	return j < 0 ? null : s.slice(i, j + 7);
};
const sha = (s: string) =>
	createHash("sha1").update(s).digest("hex").slice(0, 16);
const is = (s: string, head: string, hashes: string) => {
	const b = whole(s, head);
	return b !== null && hashes.split(" ").includes(sha(b));
};

// Every hook call of a development build notes its name (on the first run) or compares it with the noted one
// (on later runs), in a function of its own. The usual case is one comparison: it is made in place, and the function
// is called only when the names differ, so that what it says and the frames a stack shows are its own.
// Noting a name is one push, made in place too.
const hookTypes = (s: string) => {
	if (
		!is(s, "    function updateHookTypesDev() {", "24ee21b88c691c15") ||
		!is(s, "    function mountHookTypesDev() {", "39769f255d4a808a")
	)
		return s;
	return s
		.replace(
			/\bupdateHookTypesDev\(\);/g,
			"null === hookTypesDev || (hookTypesDev[hookTypesUpdateIndexDev + 1] === currentHookNameInDev ? hookTypesUpdateIndexDev++ : updateHookTypesDev());",
		)
		.replace(
			/\bmountHookTypesDev\(\);/g,
			"null === hookTypesDev ? (hookTypesDev = [currentHookNameInDev]) : hookTypesDev.push(currentHookNameInDev);",
		);
};

export const EDITS_S6: [string, RegExp, ((source: string) => string)[]][] = [
	[
		"hooktypes",
		/\/react-dom\/cjs\/react-dom-client\.development\.js$/,
		[hookTypes],
	],
];

// The development `jsx` and `jsxs` are a shell round `jsxDEVImpl` (their owner stacks are switched off by the edit "stacks",
// so the shell only passes constants): the body is made part of each. A "key" that was just seen not to be the config's own
// is not asked for a second time (hasValidKey asks again), and the owner is read in place.
const block = (s: string, head: string, end: string) => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const j = s.indexOf(end, i);
	return j < 0 ? null : s.slice(i, j + end.length);
};
const one = (s: string, from: string, to: string) => {
	const i = s.indexOf(from);
	return i < 0 || s.indexOf(from, i + 1) >= 0
		? null
		: s.slice(0, i) + to + s.slice(i + from.length);
};
const jsxWhole = (s: string) => {
	const impl = block(s, "    function jsxDEVImpl(", "\n    }\n");
	const jsx = block(s, "    exports.jsx = function (", "\n    };\n");
	const jsxs = block(s, "    exports.jsxs = function (", "\n    };\n");
	if (
		!impl ||
		!jsx ||
		!jsxs ||
		sha(impl) !== "7d67eda7355c33c3" ||
		sha(jsx) !== "b1f62460607f93dc" ||
		sha(jsxs) !== "4d6af86eea5c6b20"
	)
		return s;
	let body: string | null = impl.slice(
		impl.indexOf("\n    ) {\n") + "\n    ) {\n".length,
		-"\n    }\n".length,
	);
	body = one(
		body,
		'if (hasOwnProperty.call(config, "key")) {',
		'var own = hasOwnProperty.call(config, "key");\n      if (own) {',
	);
	body =
		body &&
		one(
			body,
			"hasValidKey(config) &&",
			"(own || void 0 !== maybeKey ? hasValidKey(config) : void 0 !== config.key) &&",
		);
	body =
		body &&
		one(
			body,
			"getOwner(),",
			"null === (own = ReactSharedInternals.A) ? null : own.getOwner(),",
		);
	if (!body) return s;
	const made = (name: string, many: string) =>
		`    exports.${name} = function (type, config, maybeKey) {\n      var isStaticChildren = ${many}, debugStack = unknownOwnerDebugStack, debugTask = unknownOwnerDebugTask;\n${body}\n    };\n`;
	return s
		.replace(jsx, () => made("jsx", "!1"))
		.replace(jsxs, () => made("jsxs", "!0"));
};

// The props handed to createElement through `__adopt` were built by assignment alone, which cannot make an own "__proto__".
const adoptProto = (s: string) => {
	const b = block(
		s,
		'    Object.defineProperty(exports, "__adopt", {',
		"\n    } });\n",
	);
	if (!b || sha(b) !== "24d417804246bee7") return s;
	return s.replace(b, () =>
		b.replace(' || hasOwnProperty.call(config, "__proto__")', ""),
	);
};

// After every other edit of these files: bound to the text they leave.
export const EDITS_S6_JSX: [string, RegExp, ((source: string) => string)[]][] =
	[
		[
			"jsx-whole",
			/\/react\/cjs\/react-jsx-runtime\.development\.js$/,
			[jsxWhole],
		],
		["adopt-proto", /\/react\/cjs\/react\.development\.js$/, [adoptProto]],
	];

// Emotion around the style lookup.
const part = (s: string, head: string, end: string) => {
	const i = s.indexOf(head);
	const j = i < 0 ? -1 : s.indexOf(end, i);
	return j < 0 ? null : s.slice(i, j + end.length);
};
const bound = (s: string, head: string, hash: string) => {
	const b = part(s, head, "\n}\n") ?? part(s, head, "\n};\n");
	return b !== null && sha(b) === hash ? b : null;
};

// Emotion reads React through a copy of its exports in which every name is a getter that reads React's own object, live.
// The same read is made on that object itself: a spy or a replaced export is seen the same way.
const direct = (s: string) => {
	if (!bound(s, "function _interopNamespace(e) {", "aa5ece52d2714d7d"))
		return s;
	for (const [name, from] of [
		["React", "react"],
		["ReactJSXRuntime", "react/jsx-runtime"],
	]) {
		const made = new RegExp(
			`var ${name}__namespace = /\\*#__PURE__\\*/_interopNamespace\\(${name}\\);`,
		);
		const required = new RegExp(
			`var ${name} = require\\((?:'${from}'|\\d+)\\);`,
		);
		if (!made.test(s) || !required.test(s)) continue;
		s = s
			.replace(
				new RegExp(`\\b${name}__namespace\\.(?!default\\b)(?=\\w)`, "g"),
				`${name}.`,
			)
			.replaceAll(`__r.__adopt(${name}__namespace, `, `__r.__adopt(${name}, `);
	}
	return s;
};

// A remembered answer for a string is read once. (An object would be turned into its name once per read: left as it is.)
const memoized = (s: string) => {
	const b = bound(s, "function memoize(fn) {", "24e96db79d8f0bf3");
	if (!b) return s;
	return s.replace(b, () =>
		b.replace(
			"return function (arg) {\n",
			"return function (arg) {\n    if (typeof arg === 'string') { var kept = cache[arg]; if (kept !== undefined) return kept; }\n",
		),
	);
};

// The class name is joined only where it is used. Every styled element asks for it here, and uses it the first time only.
const JOIN = '  var className = cache.key + "-" + serialized.name;\n';
const joined = (s: string) => {
	const register = bound(
		s,
		"var registerStyles = function",
		"c816281180cbf910",
	);
	const insert = bound(s, "var insertStyles = function", "64f41814abfafd07");
	if (!register || !insert) return s;
	return s
		.replace(register, () =>
			register
				.replace(JOIN, "  var className;\n")
				.replace(
					"isBrowser === false ) && cache.registered[className] === undefined",
					'isBrowser === false ) && cache.registered[className = cache.key + "-" + serialized.name] === undefined',
				),
		)
		.replace(insert, () =>
			insert
				.replace(JOIN, "")
				.replace(
					"    var current = serialized;\n",
					`  ${JOIN}    var current = serialized;\n`,
				),
		);
};

export const EDITS_S6_EMOTION: [
	string,
	RegExp,
	((source: string) => string)[],
][] = [
	[
		"emotion-direct",
		/@emotion\/(styled\/base\/dist\/emotion-styled-base|react\/dist\/emotion-(react|element)|react\/jsx-runtime\/dist\/emotion-react-jsx-runtime)[\w.-]*cjs\.js$/,
		[direct],
	],
	[
		"emotion-memoize",
		/@emotion\/memoize\/dist\/emotion-memoize[\w.-]*cjs[\w.]*\.js$/,
		[memoized],
	],
	[
		"emotion-joined",
		/@emotion\/utils\/dist\/emotion-utils[\w.-]*cjs[\w.]*\.js$/,
		[joined],
	],
];
