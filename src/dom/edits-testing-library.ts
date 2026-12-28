// The test tools. Each edit is bound to the sha1 of the text of the function it changes.
import { createHash } from "node:crypto";

type Edit = (source: string) => string;
const body = (s: string, head: string, end = "\n}\n") => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const at = s.indexOf(end, i) + end.length;
	return s.slice(i, at);
};
const exact = (s: string, head: string, hash: string, end?: string) => {
	const b = body(s, head, end);
	return !!b && createHash("sha1").update(b).digest("hex").startsWith(hash);
};
// The page as a failed query's message shows it: only its first 7,000 characters are kept, so only they are printed.
const PRETTY = "function prettyDOM(dom, maxLength, options = {}) {";
const pretty: Edit = (s) => {
	if (!exact(s, PRETTY, "9d6c7b75936232d1")) return s;
	return s.replace(
		"  const debugContent = prettyFormat.format(dom, {",
		() => `  if (filterNode === filterCommentsAndDefaultIgnoreTagsTags && typeof __printStart === 'function' && Reflect.ownKeys(prettyFormatOptions).length === 0) {
    const start = __printStart(dom, maxLength, (0, _config.getConfig)().defaultIgnore, shouldHighlight());
    if (start !== null) return start;
  }
  const debugContent = prettyFormat.format(dom, {`,
	);
};
// An element's own text, without a list of its children.
const TEXT = "function getNodeText(node) {";
const nodeText: Edit = (s) => {
	if (!exact(s, TEXT, "ec0de56b2b085bc4", "\n}")) return s;
	return s.replace(
		"  return Array.from(node.childNodes)",
		() => `  if (typeof __nodeText === 'function') {
    const text = __nodeText(node);
    if (text !== null) return text;
  }
  return Array.from(node.childNodes)`,
	);
};
export const EDITS_TESTING_LIBRARY: [string, RegExp, Edit[]][] = [
	["pretty", /\/@testing-library\/dom\/dist\/pretty-dom\.js$/, [pretty]],
	[
		"node-text",
		/\/@testing-library\/dom\/dist\/get-node-text\.js$/,
		[nodeText],
	],
];
