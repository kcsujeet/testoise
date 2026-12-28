import { createHash } from "node:crypto";

// Creating a React element with less work. Each edit is made for one exact text (its sha1); any other is left alone and said
// once. These run after the edits in edits.ts.
type Change = (source: string) => string;
const sha = (text: string) =>
	createHash("sha1").update(text).digest("hex").slice(0, 16);

// react-jsx-runtime.development.js, react.development.js: the element class lists its public fields. The compiler then knows the
// shape of an element and writes the fields directly (without the list it wrote six of them by name in the jsx runtime).
// A listed field is defined, not assigned, which is what React's own object literal does.
const HEAD = "class El { #ref; #info = null; #stack; #task;";
const fields: Change = (s) =>
	s.replace(
		HEAD,
		() =>
			"class El { $$typeof; type; key; props; _owner; _store; #info = null; #stack; #task;",
	);

// react.development.js: `createElement(type, fresh)` for a caller that made `fresh` itself and keeps no hold of it: the object
// becomes the element's props instead of being copied name by name into a second one. Anything that createElement would treat
// differently from a plain copy (a key, __self, __source, another prototype) and a createElement that is no longer React's own
// (a spy, a mock) takes the old way. Not enumerable: nothing that lists React's exports sees it.
const CREATE =
	"    exports.createElement = function (type, config, children) {";
const ADOPT = `
    var createElementAsMade = exports.createElement;
    Object.defineProperty(exports, "__adopt", { value: function (from, type, config) {
      var create = from.createElement;
      if (create !== createElementAsMade || Object.getPrototypeOf(config) !== Object.prototype || "key" in config || "__self" in config || "__source" in config || hasOwnProperty.call(config, "__proto__"))
        return create.call(from, type, config);
      var propName, defaults;
      if (type && type.defaultProps)
        for (propName in ((defaults = type.defaultProps), defaults))
          void 0 === config[propName] && (config[propName] = defaults[propName]);
      return ReactElement(type, null, config, getOwner(), unknownOwnerDebugStack, unknownOwnerDebugTask);
    } });
`;
const adopt: Change = (s) => {
	const i = s.indexOf(CREATE);
	if (i < 0) return s;
	const j = s.indexOf("\n    };\n", i) + 8;
	// 19.3, and 19.2 whose text differs only in how it writes the owner stack it does not take.
	return ["ac3b0d78695c3dac", "89e8357c9a114267"].includes(sha(s.slice(i, j)))
		? s.slice(0, j) + ADOPT + s.slice(j)
		: s;
};

// Emotion's `styled` and its `css` prop build the props object and pass it straight to createElement: hand it over.
const MADE =
	/var newProps = \{\};((?:(?!var newProps)[\s\S])*?)return React__namespace\.createElement\((FinalTag|WrappedComponent), newProps\);/;
const HANDED = ["7d92f8c9a98af066", "8d2388a295d9e7c5"];
const hand: Change = (s) =>
	s.replace(MADE, (all: string, _: string, type: string) =>
		HANDED.includes(sha(all))
			? all.slice(0, all.lastIndexOf("return ")) +
				`var __r = React__namespace["default"]; return __r && __r.__adopt ? __r.__adopt(React__namespace, ${type}, newProps) : React__namespace.createElement(${type}, newProps);`
			: all,
	);

export const G1: [string, RegExp, Change[]][] = [
	[
		"element-fields",
		/\/react\/cjs\/react(-jsx-runtime|-jsx-dev-runtime)?\.development\.js$/,
		[fields],
	],
	["adopt", /\/react\/cjs\/react\.development\.js$/, [adopt]],
	[
		"hand-over",
		/@emotion\/(styled\/base\/dist\/emotion-styled-base|react\/dist\/emotion-element)[\w.-]*cjs\.js$/,
		[hand],
	],
];
