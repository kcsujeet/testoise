// Finds where a test is written, from its file's text and its full name.

export interface Place {
	line: number;
	/** The reason in an `overdraw-ok` comment right above the test. */
	ok: string | undefined;
}

const CALL =
	/^([ \t]*)(?:describe|suite|testoise|it|test)(?:\.\w+)*(?:<[^>(]*>)?(?:\([^()]*\))?\(\s*(["'`])((?:\\.|(?!\2)[^\\])*)\2/gm;
const OK = /overdraw-ok:?\s*(.*?)\s*(?:\*\/\s*)?$/;
// Jest joins the names of the describes and the test with a space, Vitest and Bun with " > ".
const plain = (name: string) => name.replace(/ > /g, " ").trim();

export const locate = (
	source: string,
): ((name: string) => Place | undefined) => {
	const lines = source.split("\n");
	const places = new Map<string, Place | undefined>();
	const open: { indent: number; name: string }[] = [];
	for (const match of source.matchAll(CALL)) {
		const [, space = "", , title = ""] = match;
		while ((open.at(-1)?.indent ?? -1) >= space.length) open.pop();
		open.push({ indent: space.length, name: title.replace(/\\(.)/g, "$1") });
		const line = source.slice(0, match.index).split("\n").length;
		let ok: string | undefined;
		for (
			let above = line - 2;
			/^\s*(\/\/|\/?\*)/.test(lines[above] ?? "");
			above--
		)
			ok ??= lines[above]?.match(OK)?.[1];
		const name = plain(open.map((block) => block.name).join(" "));
		// (Two tests with one name: no telling which.)
		places.set(name, places.has(name) ? undefined : { line, ok });
	}
	return (name) => places.get(plain(name));
};
