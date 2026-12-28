// The program's files are marked as ready for Bun, which then reads them one byte per character when they are not compiled: other letters are
// written as \u… (plain, emit.ts). In a string, a name or a template that says the same. Two places keep their source text where a test can
// see it, a regular expression and a tagged template's raw strings: those are rewritten here, so that they are given the letters themselves.
import { parser } from "./tail";

const OTHER = /[^\x00-\x7f]/;
const quote = (s: string) => JSON.stringify(s); // escaped to ASCII later, like every other string
export const asWritten = (code: string) => {
	if (!OTHER.test(code) || !parser) return code;
	let ast: any;
	try {
		ast = parser.parse(code, {
			sourceType: "script",
			allowReturnOutsideFunction: true,
			errorRecovery: true,
		});
	} catch {
		return code;
	}
	const edits: [number, number, string][] = [];
	const walk = (n: any) => {
		if (n.type === "RegExpLiteral" && OTHER.test(n.pattern))
			edits.push([
				n.start,
				n.end,
				` RegExp(${quote(n.pattern)},${quote(n.flags)})`,
			]);
		if (
			n.type === "TaggedTemplateExpression" &&
			n.quasi.quasis.some((q: any) => OTHER.test(q.value.raw))
		) {
			const raws = `[${n.quasi.quasis.map((q: any) => quote(q.value.raw)).join(",")}]`,
				{ object, property, computed } = n.tag;
			// `a.b` is called on `a`, which is worked out once: the object and the name are handed over apart. (A private name and `super` cannot be: those stay as they are.)
			if (
				n.tag.type === "MemberExpression" &&
				property.type !== "PrivateName" &&
				object.type !== "Super"
			) {
				const between = code.slice(object.end, property.start),
					at = object.end + between.lastIndexOf(computed ? "[" : ".");
				edits.push(
					[n.tag.start, n.tag.start, " __R.asWrittenOn("],
					[at, at + 1, ","],
				);
				if (computed) edits.push([n.tag.end - 1, n.tag.end, `,${raws})`]);
				else
					edits.push([
						property.start,
						property.end,
						`${quote(property.name)},${raws})`,
					]);
			} else if (n.tag.type !== "MemberExpression")
				edits.push(
					[n.tag.start, n.tag.start, " __R.asWritten(("],
					[n.tag.end, n.tag.end, `),${raws})`],
				);
		}
		for (const k in n) {
			const v = n[k];
			if (v && typeof v === "object" && k !== "loc")
				for (const c of Array.isArray(v) ? v : [v])
					if (c && typeof c.type === "string") walk(c);
		}
	};
	walk(ast.program);
	// From the back; of two at one place the inner one first, so that the outer one stands before it.
	for (const [from, to, text] of edits.reverse().sort((a, b) => b[0] - a[0]))
		code = code.slice(0, from) + text + code.slice(to);
	return code;
};
