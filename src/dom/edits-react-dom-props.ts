// React DOM's prop checks and DOM writes. Each edit is bound to the sha1 of the text of the function it changes.
import { createHash } from "node:crypto";

type Edit = (source: string) => string;
const body = (s: string, head: string) => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const at = s.indexOf("\n    }\n", i) + 7;
	return s.slice(i, at);
};
// React checks the name of every prop of every element against its warnings, each time. A name that passed once, with a value of
// that kind, passes again: the answer depends on nothing else. Bound to the exact text of the functions, so another version, which may
// look at more, is left alone.
const CHECKS: [string, string][] = [
	[
		"    function validateProperty(tagName, name, value, eventRegistry) {",
		"ced356c722749d64 11cb93ace56ec833",
	],
	["    function validateProperty$1(tagName, name) {", "d8eafd3e4c0eddf6"],
	["    function warnUnknownProperties(", "fdbbc47074103fc9"],
	["    function validateProperties$2(", "bcf821102e2d3827"],
];
const NEST: [string, string] = [
	"    function updatedAncestorInfoDev(oldInfo, tag) {",
	"f452b3f00dec3aae",
];
const exact = (s: string, [head, hash]: [string, string]) => {
	const b = body(s, head);
	if (!b) return false;
	const sha = createHash("sha1").update(b).digest("hex");
	// Several hashes: the versions whose text was compared (19.2.4 and 19.3).
	return hash.split(" ").some((h) => sha.startsWith(h));
};
const FINE = `    var fineProps = { string: new Set(), number: new Set(), boolean: new Set(), object: new Set(), function: new Set(), undefined: new Set(), symbol: new Set(), bigint: new Set() }, fineAria = new Set();
`;
const names = (s: string) => {
	if (!CHECKS.every((c) => exact(s, c))) return s;
	return (
		s
			.replace("    function warnUnknownProperties(", (h) => FINE + h)
			.replace(
				/for \(key in props\)\s+validateProperty\(type, key, props\[key\], eventRegistry\) \|\|\s+unknownProps\.push\(key\);/,
				() => `for (key in props) {
        var value = props[key], kind = typeof value;
        // "true", "false" and NaN warn where other values of their kind don't.
        if (fineProps[kind].has(key) && (kind !== "string" || (value !== "true" && value !== "false")) && (kind !== "number" || value === value)) continue;
        if (!validateProperty(type, key, value, eventRegistry)) unknownProps.push(key);
        // Not kept: a name that has warned (it is silent only until the next file), "is" (depends on the value), a form's action (on the tag),
        // "__proto__" (a warning about it is not written down, so it comes every time).
        else if (!hasOwnProperty.call(warnedProperties, key) && key !== "is" && key !== "__proto__" && (kind !== "function" || (key !== "action" && key !== "formAction"))) fineProps[kind].add(key);
      }`,
			)
			.replace(
				/for \(key in props\)\s+validateProperty\$1\(type, key\) \|\| invalidProps\.push\(key\);/,
				() => `for (key in props) {
        // Only a name that starts with "a" can be an ARIA one.
        if (key.charCodeAt(0) !== 97 || fineAria.has(key)) continue;
        if (!validateProperty$1(type, key)) invalidProps.push(key);
        else if (!hasOwnProperty.call(warnedProperties$1, key)) fineAria.add(key);
      }`,
			)
			// Nothing wrong: don't build the empty message.
			.replace(
				/\n\s+props = (invalidProps|unknownProps)\n/g,
				(line, list) => `\n      if (!${list}.length) return;${line}`,
			)
	);
};
// For every element on the page React works out what may be nested in it: the same parent and tag give the same answer.
const nest = (s: string) => {
	if (!exact(s, NEST)) return s;
	return s.replace(
		NEST[0],
		() => `    var infoAtRoot = new Map(), infoBelow = new WeakMap();
    function updatedAncestorInfoDev(oldInfo, tag) {
      var known = oldInfo ? infoBelow.get(oldInfo) : infoAtRoot;
      known === void 0 && infoBelow.set(oldInfo, (known = new Map()));
      var info = known.get(tag);
      info === void 0 && known.set(tag, (info = workOutAncestorInfo(oldInfo, tag)));
      return info;
    }
    function workOutAncestorInfo(oldInfo, tag) {`,
	);
};

// Most props of an element that is drawn again are the ones it had: ask that before asking whether the name is the props' own.
const UPDATE: [string, string] = [
	"    function updateProperties(domElement, tag, lastProps, nextProps) {",
	"21324460b198ae85 3e831a5557718908",
];
const update = (s: string) =>
	exact(s, UPDATE)
		? s.replace(
				/!nextProps\.hasOwnProperty\(lastProp\) \|\|\s+_propKey8 === propKey \|\|\s+\(null == _propKey8 && null == propKey\) \|\|\s+setProp\(/,
				() => `_propKey8 === propKey ||
          (null == _propKey8 && null == propKey) ||
          !nextProps.hasOwnProperty(lastProp) ||
          setProp(`,
			)
		: s;
// Whether the browser knows a tag is asked once per tag, not for every element of it.
const COMPLETE: [string, string] = [
	"    function completeWork(current, workInProgress, renderLanes) {",
	"3c2dc17de597f6a4 25163619803fe89e",
];
const known = (s: string) =>
	exact(s, COMPLETE)
		? s
				.replace(COMPLETE[0], (h) => `    var knownTags = new Set();\n${h}`)
				.replace(
					/"\[object HTMLUnknownElement\]" !==\s+Object\.prototype\.toString\.call\(nextResource\) \|\|\s+hasOwnProperty\.call\(warnedUnknownTags, type\) \|\|/,
					() => `knownTags.has(type) ||
                          ("[object HTMLUnknownElement]" !==
                            Object.prototype.toString.call(nextResource) &&
                            knownTags.add(type)) ||
                          hasOwnProperty.call(warnedUnknownTags, type) ||`,
				)
		: s;
const CLIENT = /\/react-dom\/cjs\/react-dom-client\.development\.js$/;
export const EDITS_REACT_DOM_PROPS: [string, RegExp, Edit[]][] = [
	["names", CLIENT, [names]],
	["nest", CLIENT, [nest]],
	["update", CLIENT, [update]],
	["known", CLIENT, [known]],
];
