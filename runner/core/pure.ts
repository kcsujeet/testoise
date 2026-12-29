// The build's rewrites of mocks read text, not code: what needs a parse to tell the two apart is here.
import { createRequire } from "module";

// The text between the backticks of a file's templates, taken out: rewrites that read text must not reach into it (a lint
// rule's test is code in templates). `back` puts it there again.
export const maskTemplates = (code: string) => {
	const taken: string[] = [];
	const back = (s: string) =>
		s.replace(/__testoiseText(\d+)__/g, (_, i) => taken[+i]!);
	if (!tool || !code.includes("`")) return { code, back };
	let tree: any;
	try {
		tree = tool.parse(code, {
			sourceType: "module",
			plugins: ["jsx", "typescript"],
		});
	} catch {
		return { code, back };
	}
	const spans: [number, number][] = [];
	tool.traverse(tree, {
		TemplateElement(p: any) {
			const { start, end } = p.node;
			if (/\b(jest|vi|mock|import)\b/.test(code.slice(start, end)))
				spans.push([start, end]);
		},
	});
	let out = code;
	for (const [start, end] of spans.sort((a, b) => b[0] - a[0]))
		out =
			out.slice(0, start) +
			`__testoiseText${taken.push(out.slice(start, end)) - 1}__` +
			out.slice(end);
	return { code: out, back };
};

let tool: any;
// Babel is the project's own.
export const useBabel = (cwd: string) => {
	try {
		let found: string;
		try {
			found = createRequire(cwd + "/package.json").resolve("@babel/core");
		} catch {
			found = createRequire(import.meta.path).resolve("@babel/core"); // this package's own
		}
		const core = createRequire(found);
		const d = (m: any) => m.default ?? m;
		tool = {
			parse: core("@babel/parser").parse,
			traverse: d(core("@babel/traverse")),
		};
	} catch {
		tool = undefined;
	}
};
