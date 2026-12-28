import { createHash } from "node:crypto";

// React's hook machinery without the work nobody can see. Every replacement is bound to the exact text of the function it
// was made for; any other text runs untouched.

// The text from `head` to the function's closing line.
const whole = (s: string, head: string, end: string) => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const j = s.indexOf(end, i);
	return j < 0 ? null : s.slice(i, j + end.length);
};
const sha = (s: string) =>
	createHash("sha1").update(s).digest("hex").slice(0, 16);
// [first line, hash of the whole function, the new text made from the old one]
type Swap = [string, string, (old: string) => string];
const swaps = (end: string, list: Swap[]) =>
	list.map(([head, hash, make]) => (source: string) => {
		const old = whole(source, head, end);
		return old && hash.split(" ").includes(sha(old))
			? source.replace(old, () => make(old))
			: source;
	});

// `React.useX(…)` asked `resolveDispatcher()` for the dispatcher: a call around one read, for every hook of every render.
// The read is made in place; `resolveDispatcher` is still the one that answers when there is no dispatcher, so the console
// message and the TypeError after it are the same, word for word.
const direct = (old: string) =>
	old.replace(
		/\n {6}return resolveDispatcher\(\)\.(\w+)\(([\s\S]*?)\);\n {4}\};\n$/,
		(_: string, name: string, args: string) =>
			`\n      var dispatcher = ReactSharedInternals.H;\n      if (null === dispatcher) return resolveDispatcher().${name}(${args});\n      return dispatcher.${name}(${args});\n    };\n`,
	);
const HOOKS: [string, string][] = [
	["use", "8113f93581b8e3b8"],
	["useActionState", "1697435218ed8a02"],
	["useCallback", "45441974e5b5d627"],
	["useDeferredValue", "fd257d280002fdec"],
	["useEffect", "ccfff51bebfa442d"],
	["useEffectEvent", "47be949255bffeba"],
	["useId", "29d1fcedd7ac2f3c"],
	["useImperativeHandle", "e0199253328224e1"],
	["useInsertionEffect", "38c4125991621a20"],
	["useLayoutEffect", "7a0d03e68a8dfccb"],
	["useMemo", "32472294325f2e33"],
	["useOptimistic", "680e2af15e791002"],
	["useReducer", "863c43d39502635f"],
	["useRef", "1297a67d3f041b2b"],
	["useState", "dffee6d74ba46d28"],
	["useSyncExternalStore", "a7fd4c4fd45150bc"],
	["useTransition", "3381e873cc9d4345"],
];

// Whether a component is an async function was asked twice for every render, one `toString` each: the answer is read once.
const asyncCheck = (old: string) =>
	old.replace(
		/if \(\s*"\[object AsyncFunction\]" ===\s*Object\.prototype\.toString\.call\(Component\) \|\|\s*"\[object AsyncGeneratorFunction\]" ===\s*Object\.prototype\.toString\.call\(Component\)\s*\)/,
		() =>
			`var componentTag = Object.prototype.toString.call(Component);
      if (
        "[object AsyncFunction]" === componentTag ||
        "[object AsyncGeneratorFunction]" === componentTag
      )`,
	);

// The compiler's memo cache is copied for every new render of a component: a loop instead of `map` with a new function, while
// `map` is still the one React was loaded with.
const memoCopy = (old: string) =>
	old.replace(
		/data: current\.data\.map\(function \(array\) \{\s*return array\.slice\(\);\s*\}\),/,
		() => `data: copyMemoData(current.data),`,
	) +
	`    var nativeArrayMap = Array.prototype.map;
    function copyMemoData(data) {
      if (data.map !== nativeArrayMap)
        return data.map(function (array) {
          return array.slice();
        });
      for (var length = data.length, copy = Array(length), i = 0; i < length; i++)
        if (i in data) {
          var array = data[i];
          copy[i] = array.slice();
        }
      return copy;
    }
`;

// `useContext` asks for the dispatcher first and then warns about a consumer.
const context = (old: string) =>
	old.replace(
		"var dispatcher = resolveDispatcher();",
		"var dispatcher = ReactSharedInternals.H;\n      null === dispatcher && (dispatcher = resolveDispatcher());",
	);

// Every bail-out walks from the component to the root and compared each fiber with the host transition's provider, read
// anew each time. Nothing in the walk can change it.
const parents = (old: string) =>
	old
		.replace(
			"      current = null;\n",
			"      current = null;\n      var transitionProvider = hostTransitionProviderCursor.current;\n",
		)
		.replace(
			"} else if (parent === hostTransitionProviderCursor.current) {",
			"} else if (parent === transitionProvider) {",
		);

export const EDITS_G4: [string, RegExp, ((source: string) => string)[]][] = [
	[
		"dispatcher",
		/\/react\/cjs\/react\.development\.js$/,
		swaps("\n    };\n", [
			...HOOKS.map(
				([name, hash]): Swap => [
					`    exports.${name} = function (`,
					hash,
					direct,
				],
			),
			["    exports.useContext = function (", "959ef2bbe4e2952a", context],
		]),
	],
	[
		"hooks",
		/\/react-dom\/cjs\/react-dom-client\.development\.js$/,
		swaps("\n    }\n", [
			["    function renderWithHooks(", "1c2fd3bf4262a11e", asyncCheck],
			["    function useMemoCache(size) {", "585c979bc8763669", memoCopy],
			[
				"    function propagateParentContextChanges(",
				"b1e8e39b665b5ebd b3eca0b6ea6fc922",
				parents,
			],
		]),
	],
];
