import { EDITS_HOTKEY_UPDATES } from "./edits-hotkey-updates";
import { EDITS_HOTKEYS_ROUTES } from "./edits-hotkeys-routes";
import {
	EDITS_EMOTION,
	EDITS_HOOK_TYPES,
	EDITS_JSX,
} from "./edits-jsx-emotion";
import { EDITS_LIBRARIES } from "./edits-libraries";
import { EDITS_QUERY_COMPARE } from "./edits-query-compare";
import { EDITS_REACT_DOM_COMMIT } from "./edits-react-dom-commit";
import { EDITS_REACT_DOM_PROPS } from "./edits-react-dom-props";
import { EDITS_REACT_DOM_WALKS } from "./edits-react-dom-walks";
import { EDITS_REACT_ELEMENT } from "./edits-react-element";
import { EDITS_REACT_HOOKS } from "./edits-react-hooks";
import { EDITS_TESTING_LIBRARY } from "./edits-testing-library";
import { EDITS_USER_EVENT } from "./edits-user-event";

// Small edits to React and Emotion, made as they load. They save time and change two things a test could see:
// - `<Profiler>` times read 0.
// - React's warnings lose the "owner" part of their stack.
// Turn them off with `testEnvironmentOptions: { speedEdits: false }`.
// An edit that no longer matches a new version is skipped and said once: tests get slower, not wrong.
// The same package without work that only words a warning better.
// React's element, made by a class: the fields nobody lists stay hidden, in private ones, instead of being defined one by one each time.
const ELEMENT = `
    class StoreV { #v = 0; get validated() { return this.#v } set validated(v) { this.#v = v } }
    Object.defineProperty(StoreV.prototype, "constructor", { value: Object });
    class El { #ref; #info = null; #stack; #task;
      constructor(type, key, props, owner, stack, task) { this.$$typeof = REACT_ELEMENT_TYPE; this.type = type; this.key = key; this.props = props; this._owner = owner; this._store = new StoreV(); this.#stack = stack; this.#task = task }
      get ref() { return this.props.ref != null ? elementRefGetterWithDeprecationWarning.call(this) : null }
      get _debugInfo() { return this.#info } set _debugInfo(v) { this.#info = v } get _debugStack() { return this.#stack } set _debugStack(v) { this.#stack = v } get _debugTask() { return this.#task } set _debugTask(v) { this.#task = v } }
    Object.defineProperty(El.prototype, "constructor", { value: Object });
    function ReactElement(type, key, props, owner, debugStack, debugTask) { const e = new El(type, key, props, owner, debugStack, debugTask); Object.freeze(props); Object.freeze(e); return e }
`;
type Edit = ((source: string) => string) | [RegExp, any];
const body = (s: string, head: string) => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const at = s.indexOf("\n    }\n", i) + 7;
	return s.slice(i, at);
};
const swap = (head: string, text: string) => (s: string) => {
	const b = body(s, head);
	return b ? s.replace(b, () => text) : s;
};
const EL = swap("    function ReactElement(type, key, props, owner", ELEMENT);
const INSERT: Edit = [
	/return \/\*#__PURE__\*\/React__namespace\.createElement\(React__namespace\.Fragment, null, [\s\S]*?React__namespace\.createElement\((FinalTag|WrappedComponent), newProps\)\);/,
	(_: string, t: string) =>
		`utils.insertStyles(cache, serialized, typeof ${t} === 'string'); return React__namespace.createElement(${t}, newProps);`,
];
const EDITS: [string, RegExp, Edit[]][] = [
	[
		"stacks",
		/\/react\/cjs\/react(-jsx-runtime|-jsx-dev-runtime)?\.development\.js$/,
		[[/1e4 > ReactSharedInternals\.recentlyCreatedOwnerStacks\+\+/g, "false"]],
	],
	[
		"el",
		/\/react\/cjs\/react(-jsx-runtime|-jsx-dev-runtime)?\.development\.js$/,
		[EL],
	],
	// How long each component took: read by the browser's profiler only.
	[
		"now",
		/\/react-dom\/cjs\/react-dom-client\.development\.js$/,
		[
			[/profilerStartTime = now\(\)/g, "profilerStartTime = 0"],
			[/elapsedTime = now\(\) - profilerStartTime/g, "elapsedTime = 0"],
			[/var endTime = now\(\),/g, "var endTime = 0,"],
		],
	],
	// The same styles give the same name: worked out once.
	[
		"hash",
		/@emotion\/serialize\/dist\/emotion-serialize[\w.-]*cjs\.js$/,
		[
			[
				/labelPattern\.lastIndex = 0;/,
				"var known = names.get(styles); if (known !== undefined) return { name: known, styles: styles, next: cursor };\n  labelPattern.lastIndex = 0;",
			],
			[/(var name = hash[^;]*identifierName;)/, "$1 names.set(styles, name);"],
			[
				/function serializeStyles\(/,
				"var names = new Map();\nfunction serializeStyles(",
			],
		],
	],
	// Styles go on the page while their element is drawn, not from a second component beside it.
	[
		"insert",
		/@emotion\/(styled\/base\/dist\/emotion-styled-base|react\/dist\/emotion-element)[\w.-]*cjs\.js$/,
		[INSERT],
	],
];
// A rule that goes into the sheet of a tag already on the page changes nothing anyone can see until that sheet is read,
// so Emotion's own work for it (stylis: reading, prefixing, writing out) waits until then. Only with Emotion's own plugins.
// A style that was worked out is used again when everything it was worked out from reads the same (the program's memo.js).
const REMEMBER: Edit[] = [
	[
		/var Styled = react\.withEmotionCache\(/,
		() =>
			`var __memo = typeof __M === 'object' ? __M.make() : void 0; var Styled = react.withEmotionCache(`,
	],
	[
		/var mergedProps = props;\s*if \(props\.theme == null\) \{[\s\S]*?mergedProps\.theme = React__namespace\.useContext\(react\.ThemeContext\);\s*\}(\s*if \(typeof props\.className === 'string'\) \{[\s\S]*?)var serialized = serialize\.serializeStyles\(styles\.concat\(classInterpolations\), cache\.registered, mergedProps\);/,
		(_: string, names: string) => `var theme = props.theme, own = theme != null;
      if (!own) theme = React__namespace.useContext(react.ThemeContext);
      ${names}var __ci = classInterpolations.length === 0 ? "" : classInterpolations.join("\\u0001");
      var serialized = __memo ? __M.find(__memo, props, theme, cache, __ci, serialize.serializeStyles) : undefined;
      if (serialized === undefined) {
        var mergedProps = props;
        if (!own) { mergedProps = {}; for (var key in props) mergedProps[key] = props[key]; mergedProps.theme = theme; }
        serialized = serialize.serializeStyles(styles.concat(classInterpolations), cache.registered, mergedProps);
        if (__memo) __M.record(__memo, styles, __ci, classInterpolations, mergedProps, theme, cache, serialized, serialize.serializeStyles);
      }`,
	],
];
EDITS.push([
	"remember",
	/@emotion\/styled\/base\/dist\/emotion-styled-base\.browser\.cjs\.js$/,
	REMEMBER,
]);
// Emotion's `css` only puts its arguments together: a style function may call it.
EDITS.push([
	"css",
	/@emotion\/react\/dist\/emotion-react\.browser\.cjs\.js$/,
	[
		(s: string) =>
			s + "\n;typeof __M === 'object' && __M.trust(exports.css);\n",
	],
]);
EDITS.push([
	"later",
	/@emotion\/cache\/dist\/emotion-cache\.browser\.cjs\.js$/,
	[
		[
			/_insert = function insert\(selector, serialized, sheet, shouldCache\) \{\s*currentSheet = sheet;(?=\s*stylis\$1\(selector \? selector \+ "\{" \+ serialized\.styles \+ "\}" : serialized\.styles\);\s*if \(shouldCache\))/,
			() => `_insert = function insert(selector, serialized, sheet, shouldCache) {
      var tags = sheet.tags, tag = !options.stylisPlugins && sheet.isSpeedy && sheet.ctr < 60000 && tags[tags.length - 1];
      var put = tag && !Object.prototype.hasOwnProperty.call(sheet, "insert") && typeof __mayWait === "function" && __mayWait(tag);
      if (put) {
        var text = selector ? selector + "{" + serialized.styles + "}" : serialized.styles;
        (tag.__later || (tag.__later = [])).push(function (into) {
          var was = currentSheet;
          currentSheet = { insert: function (rule) { try { put.call(into, rule, into.cssRules.length); } catch (e) {} } };
          stylis$1(text);
          currentSheet = was;
        });
        sheet.ctr++;
        if (shouldCache) cache.inserted[serialized.name] = true;
        return;
      }
      currentSheet = sheet;`,
		],
	],
]);
// Under the name of the other edit of the same file: a version that fits neither is said once.
EDITS.find((e) => e[0] === "now")![2].push(
	...EDITS_REACT_DOM_PROPS.flatMap((e) => e[2]),
);
const said = new Set();
// Is there an edit for this file?
export const editable = (path: string) =>
	EDITS.some(([, files]) => files.test(path));
export const edit = (path: string, source: string) => {
	for (const [name, files, list] of EDITS)
		if (files.test(path))
			for (const e of list) {
				const next =
					typeof e === "function" ? e(source) : source.replace(e[0], e[1]);
				if (next === source && !said.has(name)) {
					said.add(name);
					process.stderr.write(
						`testoise: the speed edit "${name}" does not fit this version of ${path.split("node_modules/").pop()}, so it is skipped.\n`,
					);
				}
				source = next;
			}
	return source;
};

// React stays loaded between test files, and it remembers things a file of its own would find as new. `restartable` adds a way to
// put them back, run at the start of each file.
// It hands out update slots and `useId` numbers in turn, so a test could behave differently after another file (an update that
// lands where the slots start over).
const COUNTER =
	/\b(next(?:Transition\w*|Retry)Lane|globalClientIdCounter(?:\$\d+)?) = (\d+|(?:Transition|Retry)Lane1)\b/g;
// It gives each warning once, so a later file that has to fail on one would pass.
const WARNED =
	/(?<![.\w$])(did(?:Warn|Issue)\w*|\w*[wW]arnedA?\w*|ownerHas\w+Warning|specialPropKeyWarningShown) = (!0|!1|true|false|null|\{[^{}]*\}|new (?:Set|Map)\(\))/g;
export const restartable = (path: string, source: string) => {
	// It collects the themes of every file that makes one, up to 25: the project's own files make theirs anew for each test file.
	if (/\/@ant-design\/cssinjs\/lib\/theme\/createTheme\.js$/.test(path))
		return source.replace(
			"const cacheThemes = new",
			'Object.defineProperty(exports, "__restart", { value: () => { cacheThemes.cache = new Map(); cacheThemes.keys = []; } });\nconst cacheThemes = new',
		);
	// React's scheduler: what it had yet to do, and whether a message to itself is on its way. One that got lost as a file ended (its
	// timers go, or they were fake) would keep it waiting for ever, and React with it.
	if (/\/scheduler\/cjs\/scheduler\.development\.js$/.test(path)) {
		const back = [
			...["taskQueue", "timerQueue"].map((name) => [
				name,
				`${name}.length = 0`,
			]),
			...["currentTask", "scheduledHostCallback"].map((name) => [
				name,
				`${name} = null`,
			]),
			...[
				"isMessageLoopRunning",
				"isHostCallbackScheduled",
				"isHostTimeoutScheduled",
				"isPerformingWork",
			].map((name) => [name, `${name} = false`]),
		]
			.filter(([name]) => new RegExp(`\\b${name} = `).test(source))
			.map(([, code]) => `${code};`)
			.join(" ");
		return source.replace(
			/^\s*exports\.\w+ = /m,
			(line) =>
				`\nObject.defineProperty(exports, "__restart", { value: () => { ${back} } });\n${line}`,
		);
	}
	if (
		!/\/react(-dom)?\/cjs\/react(-dom|-dom-client|-jsx-runtime|-jsx-dev-runtime)?\.development\.js$/.test(
			path,
		)
	)
		return source;
	const first = new Map<string, string>();
	for (const [, name, value] of source.matchAll(COUNTER))
		if (!first.has(name!)) first.set(name!, value!);
	for (const [, name, value] of source.matchAll(WARNED))
		if (/^[!tf]/.test(value!)) first.set(name!, "false");
		else if (value !== "null" || !first.has(name!)) first.set(name!, value!);
	if (!first.size) return source;
	// A name that is not in reach there is skipped.
	const back = [...first]
		.map(([name, value]) => `try { ${name} = ${value}; } catch {}`)
		.join(" ");
	return source.replace(
		/^\s*exports\.\w+ = /m,
		(line) =>
			`\nObject.defineProperty(exports, "__restart", { value: () => { ${back} } });\n${line}`,
	);
};
EDITS.push(
	...EDITS_REACT_HOOKS,
	...EDITS_LIBRARIES,
	...EDITS_TESTING_LIBRARY,
	...EDITS_HOTKEYS_ROUTES,
	...EDITS_HOTKEY_UPDATES,
	...EDITS_USER_EVENT,
);
// Last: their hashes are of the text the others leave.
EDITS.push(...EDITS_REACT_ELEMENT);
// Under the hooks edit of the same file, after it: an unknown version of React is not said once more.
EDITS.find((e) => e[0] === "hooks")![2].push(
	...EDITS_REACT_DOM_WALKS.flatMap((e) => e[2]),
);
EDITS.find((e) => e[0] === "hooks")![2].push(
	...EDITS_HOOK_TYPES.flatMap((e) => e[2]),
);
EDITS.find((e) => e[0] === "hooks")![2].push(
	...EDITS_REACT_DOM_COMMIT.flatMap((e) => e[2]),
);
EDITS.push(...EDITS_JSX);
// After the element edits as well, whose hashes are of the text before.
EDITS.push(...EDITS_EMOTION);
EDITS.push(...EDITS_QUERY_COMPARE);
