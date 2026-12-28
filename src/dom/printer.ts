// The start of a page as testing-library writes it into the message of a query that failed: the first `max` characters, without
// printing what comes after them. The same text as pretty-format with testing-library's DOMElement plugin, for plain elements,
// texts and comments of this page; anything else (a custom element, a method put on a node, a replaced getter) returns null and
// is printed the long way.
import { Element_ } from "./elements.js";

const g = globalThis as any;
const NAME = /^((HTML|SVG)\w*)?Element$/;
const E: any = Element_.prototype,
	N: any = Object.getPrototypeOf(E);
const get = (o: any, k: string) => Object.getOwnPropertyDescriptor(o, k)?.get;
const childNodes = get(N, "childNodes"),
	attributes = get(E, "attributes"),
	getAttribute = E.getAttribute,
	matches = E.matches;
const own = Object.prototype.hasOwnProperty;
// What may hold children that outerHTML does not write as they are.
const unwritten = new Set(
	"area base br col embed hr img input keygen link meta param source track wbr script style template".split(
		" ",
	),
);

// pretty-format's highlight theme (ansi-styles): what stands around a tag, a prop's name and value, and a text.
const plain = ["", "", "", "", "", "", "", ""];
const coloured = [
	"\x1b[36m",
	"\x1b[39m",
	"\x1b[33m",
	"\x1b[39m",
	"\x1b[32m",
	"\x1b[39m",
	"\x1b[0m",
	"\x1b[0m",
];

const printStart = (
	root: any,
	maxLength: any,
	ignore: any,
	highlight: boolean,
): string | null => {
	const max = Number(maxLength);
	if (!(max >= 0) || !(root instanceof Element_)) return null;
	if (
		get(N, "childNodes") !== childNodes ||
		get(E, "attributes") !== attributes
	)
		return null;
	const usual = ignore === "script, style";
	const [tag, untag, name, unname, value, unvalue, content, uncontent] =
		highlight ? coloured : plain;
	let out = "",
		limit = max,
		bound = 0,
		odd = false;
	const skipped = (n: any) => {
		const t = n.nodeType;
		if (t === 8) return true;
		if (t !== 1) return false;
		if (n.matches !== matches) return (odd = true);
		if (!usual) return n.matches(ignore);
		const local = n.localName;
		return local === "script" || local === "style";
	};
	// False: enough has been written, or something here needs the long way.
	// `told`: whether outerHTML writes what is here (not the children of a void element, nor of a script).
	const print = (n: any, indent: string, told: boolean): boolean => {
		const t = n.nodeType;
		if (t === 3) {
			if (n.constructor.name !== "Text") return !(odd = true);
			const data = n.data;
			if (told) bound += data.length;
			out +=
				content + data.replace(/</g, "&lt;").replace(/>/g, "&gt;") + uncontent;
			return out.length < limit;
		}
		if (
			t !== 1 ||
			!NAME.test(n.constructor.name) ||
			n.getAttribute !== getAttribute ||
			own.call(n, "childNodes") ||
			own.call(n, "attributes") ||
			n.tagName.includes("-")
		)
			return !(odd = true);
		const type = n.tagName.toLowerCase();
		const inner = indent + "  ";
		out += tag + "<" + type;
		if (told) bound += n.localName.length + 2;
		const within = told && !unwritten.has(n.localName);
		let props = false;
		if (n._a.size) {
			const keys = [...n._a.keys()] as string[];
			keys.sort();
			// (The plugin collects them in a plain object, where this name means something else.)
			if (n._a.has("__proto__")) return !(odd = true);
			for (const k of keys) {
				const v = n.getAttribute(k);
				if (typeof v !== "string") return !(odd = true);
				if (told) bound += k.length + v.length + 4;
				out +=
					(props ? "" : untag) +
					"\n" +
					inner +
					name +
					k +
					unname +
					"=" +
					value +
					'"' +
					v.replace(/"|\\/g, "\\$&") +
					'"' +
					unvalue;
				props = true;
				if (out.length >= limit) return false;
			}
		}
		let child = n.firstChild;
		while (child && skipped(child)) child = child.nextSibling;
		if (odd) return false;
		if (props) out += "\n" + indent + tag;
		if (child) {
			out += ">" + untag;
			for (; child; child = child.nextSibling) {
				if (skipped(child)) {
					if (odd) return false;
					continue;
				}
				out += "\n" + inner;
				if (!print(child, inner, within)) return false;
			}
			out += "\n" + indent + tag + "</" + type + ">" + untag;
		} else out += (props ? "/>" : " />") + untag;
		return out.length < limit;
	};
	const whole = print(root, "", true);
	if (odd) return null;
	const over = bound > max || (root as any).outerHTML.length > max;
	if (over) return `${out.slice(0, max)}...`;
	// A short page whose printed form is long: it is given whole.
	if (!whole) {
		out = "";
		limit = Infinity;
		print(root, "", true);
		if (odd) return null;
	}
	return out;
};

// What testing-library reads of an element's own text: its text nodes, without making the list of its children first.
// Null where the list, or who makes it, is not the page's own.
const nodeText = (node: any): string | null => {
	if (
		!(node instanceof Element_) ||
		own.call(node, "childNodes") ||
		get(N, "childNodes") !== childNodes
	)
		return null;
	let s = "";
	for (let c = node.firstChild; c; c = c.nextSibling)
		if (c.nodeType === 3 && c.textContent) s += c.textContent;
	return s;
};
g.__printStart = printStart;
g.__nodeText = nodeText;
