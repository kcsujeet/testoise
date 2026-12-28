// h5: React DOM. Each edit is bound to the sha1 of the text of the function it changes (as the edits before it leave that text).
import { createHash } from "node:crypto";

const whole = (s: string, head: string) => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const j = s.indexOf("\n    }\n", i);
	return j < 0 ? null : s.slice(i, j + 7);
};
const sha = (s: string) =>
	createHash("sha1").update(s).digest("hex").slice(0, 16);
// [first line, hashes of the versions whose text was compared]
type At = [string, string];
const all = (s: string, list: At[]) =>
	list.every(([head, hashes]) => {
		const b = whole(s, head);
		return b !== null && hashes.split(" ").includes(sha(b));
	});
const change = (s: string, head: string, make: (old: string) => string) => {
	const old = whole(s, head)!;
	return s.replace(old, () => make(old));
};

// A component that React does not run again still looks, up to the root, for a context provider above it whose value has
// changed (propagateParentContextChanges): some hundred fibers, nearly always to find none. React pushes and pops every
// provider on the way down and up, so whether any of the ones above has a new value can be counted there. With none, and no
// form's transition provider above, the walk can only answer "nothing": it is not made. It calls no code of a user's.
// A provider without a committed fiber counts as changed: the walk is then made, as before.
const PUSH: At = [
	"    function pushProvider(providerFiber, context, nextValue) {",
	"9e6300f76fa1f2a5",
];
const POP: At = [
	"    function popProvider(context, providerFiber) {",
	"9cdb871a4b38cc97",
];
const PARENTS: At = [
	"    function propagateParentContextChanges(",
	"6166ead59ec39b81 a46de065794256e7",
];
const COUNT = `    var changedProviders = 0, providerChanged = [];
`;
const providers = (s: string) => {
	if (!all(s, [PUSH, POP, PARENTS])) return s;
	s = change(
		s,
		PUSH[0],
		(old) =>
			COUNT +
			old.replace(
				"{\n",
				`{
      var changed = 0;
      if (10 === providerFiber.tag) {
        var committed = providerFiber.alternate;
        changed =
          null === committed ||
          (null !== committed.memoizedProps && !objectIs(providerFiber.pendingProps.value, committed.memoizedProps.value))
            ? 1
            : 0;
      }
      providerChanged.push(changed);
      changedProviders += changed;
`,
			),
	);
	s = change(s, POP[0], (old) =>
		old.replace("{\n", "{\n      changedProviders -= providerChanged.pop();\n"),
	);
	return change(s, PARENTS[0], (old) =>
		old.replace(
			"      current = null;\n",
			`      if (0 === changedProviders && null === hostTransitionProviderCursor.current) {
        workInProgress.flags |= 262144;
        return${old.includes("return null !== current;") ? " !1" : ""};
      }
      current = null;
`,
		),
	);
};

// Asked for every element on the page that is drawn again, and \`props.children\` three times over, on frozen objects where each
// read is dear: read once.
const TEXT: At = [
	"    function shouldSetTextContent(type, props) {",
	"f30e287e3ff4e38f",
];
const text = (s: string) => {
	if (!all(s, [TEXT])) return s;
	return change(s, TEXT[0], (old) =>
		old
			.replace(
				/"string" === typeof props\.children \|\|\s+"number" === typeof props\.children \|\|\s+"bigint" === typeof props\.children \|\|/,
				() => `"string" === (kind = typeof props.children) ||
        "number" === kind ||
        "bigint" === kind ||`,
			)
			.replace("      return (\n", "      var kind;\n      return (\n"),
	);
};

export const EDITS_H5: [string, RegExp, ((source: string) => string)[]][] = [
	[
		"walks",
		/\/react-dom\/cjs\/react-dom-client\.development\.js$/,
		[providers, text],
	],
];
