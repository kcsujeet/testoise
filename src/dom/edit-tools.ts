// What the edits of libraries share (edits.ts): finding a function in a file's text, and telling whether that text is the one
// an edit was made for.
import { createHash } from "node:crypto";

export const sha = (text: string) =>
	createHash("sha1").update(text).digest("hex").slice(0, 16);

// The text from `head` to the function's closing line.
export const whole = (s: string, head: string, end = "\n    }\n") => {
	const i = s.indexOf(head);
	if (i < 0) return null;
	const j = s.indexOf(end, i);
	return j < 0 ? null : s.slice(i, j + end.length);
};

// From `head` (a line's whole start, with its indentation) to the first line that closes it at the same indentation.
const block = (source: string, head: string) => {
	const i = source.indexOf(head);
	if (i < 0) return null;
	const end = new RegExp(
		`\\n${/^[ \t]*/.exec(head)![0]}\\}\\)?;?(?=\\n|$)`,
		"g",
	);
	end.lastIndex = i;
	const found = end.exec(source);
	return found ? source.slice(i, found.index + found[0].length) : null;
};
// An edit of the block at `head`, made only where its text has one of `hashes`. (Several where an ES module's function comes
// in two forms: as published, and as Jest's transform writes it.) `change` returns the new text of the block.
export const bound = (
	head: string,
	hashes: string,
	change: (body: string) => string,
) => {
	const known = hashes.split(" ");
	return (source: string) => {
		const body = block(source, head);
		return body && known.includes(sha(body))
			? source.replace(body, () => change(body))
			: source;
	};
};

// [first line, hashes of the versions whose text was compared]
export type At = [string, string];
// Are all these functions there, each with a text that is known?
export const all = (s: string, list: At[]) =>
	list.every(([head, hashes]) => {
		const b = whole(s, head);
		return b !== null && hashes.split(" ").includes(sha(b));
	});
export const change = (
	s: string,
	head: string,
	make: (old: string) => string,
) => {
	const old = whole(s, head)!;
	return s.replace(old, () => make(old));
};
