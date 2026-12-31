import { type Entry, WORTH_IT } from "./record.js";

/** `overdraw.json`: how much overdraw a test file may have. */
export interface Limits {
	/** For every file that is not named below. */
	limit: number;
	files: Record<string, number>;
}
export const DEFAULT_LIMIT = 2000;
/** Room for a component that draws a few elements more in one run than in the next. */
const ROOM = 1.05;

export interface TestFile {
	path: string;
	tests: Test[];
	drew: number;
	unseen: number;
}
export interface Test {
	name: string;
	line: number | undefined;
	drew: number;
	inside: { name: string; path: string; size: number } | undefined;
	/** Worth telling: a smaller component would do, and nothing says otherwise. */
	flagged: boolean;
}
export interface Sources {
	/** A path the way the reader would type it. */
	short(file: string): string;
	/** The line of a test, and why it is fine as it is, if a comment says so. */
	place(
		file: string,
		test: string,
	): { line: number; ok: string | undefined } | undefined;
}

export const filesOf = (entries: Entry[], sources: Sources): TestFile[] => {
	// A test that is run again after it failed counts once.
	const last = new Map(entries.map((e) => [`${e.file}\n${e.test}`, e]));
	const files = new Map<string, TestFile>();
	for (const entry of last.values()) {
		const path = sources.short(entry.file);
		const file = files.get(path) ?? { path, tests: [], drew: 0, unseen: 0 };
		files.set(path, file);
		const inside = entry.inside && {
			name: entry.inside.name,
			path: sources.short(entry.inside.file),
			size: entry.inside.size,
		};
		const place = inside && sources.place(entry.file, entry.test);
		file.drew += entry.drew;
		file.unseen += entry.unseen;
		file.tests.push({
			name: entry.test,
			line: place?.line,
			drew: entry.drew,
			inside,
			flagged:
				!!inside &&
				entry.sure &&
				entry.drew >= WORTH_IT &&
				place?.ok === undefined,
		});
	}
	for (const file of files.values())
		file.tests.sort(
			(a, b) => (a.line ?? 0) - (b.line ?? 0) || (a.name < b.name ? -1 : 1),
		);
	return [...files.values()].sort(
		(a, b) => b.unseen - a.unseen || (a.path < b.path ? -1 : 1),
	);
};

const count = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, word: string) =>
	`${count(n)} ${word}${n === 1 ? "" : "s"}`;
const share = (part: number, whole: number) =>
	`${Math.round((part / (whole || 1)) * 100)}%`;
const sum = (files: TestFile[], key: "drew" | "unseen") =>
	files.reduce((total, file) => total + file[key], 0);

/** A test where more than this share of the elements have a writer that cannot be told is not judged. */
const MOST_BLIND = 0.1;

/** The tests that can be judged, and what to say about the rest. */
export const splitBlind = (
	entries: Entry[],
	sources: Sources,
): { seen: Entry[]; warning: string | undefined } => {
	const isBlind = (entry: Entry) => entry.blind > entry.drew * MOST_BLIND;
	const blind = entries.filter(isBlind);
	const seen = entries.filter((entry) => !isBlind(entry));
	if (!blind.length) return { seen, warning: undefined };
	const paths = [...new Set(blind.map((e) => sources.short(e.file)))].sort();
	const total = (key: "drew" | "blind") =>
		count(blind.reduce((all, entry) => all + entry[key], 0));
	const warning = [
		`overdraw: could not tell which component drew ${total("blind")} of ${total("drew")} elements, in ${plural(blind.length, "test")} of ${count(entries.length)}. They are not in any report:`,
		...paths.slice(0, 10).map((path) => `  ${path}`),
		...(paths.length > 10
			? [`  … and ${plural(paths.length - 10, "file")} more`]
			: []),
		"React notes who wrote each tag only in its development build, and with React 18 only if the JSX is compiled for",
		"development. Also look for a setup file that sets React's `recentlyCreatedOwnerStacks`.",
	].join("\n");
	return { seen, warning };
};

const FIX = `How to fix a test:
1. Render only the component named above, with the props it needs.
2. Required: keep at least one test on the whole screen for each part you take out of it. A test of the part alone cannot
   fail when the screen leaves the part out, or passes it the wrong value.
3. Leave the test in the file it is in. A new test file has a cost of its own, which can be more than the test saves, so
   move it only for another reason.
Leave a test as it is if it checks something the parent does, such as passing a value down. To say so, put a comment above it:
  // overdraw-ok: checks that the form passes the saved price down`;

/** The components that would do for this file's tests, the most useful first. */
const partsOf = (file: TestFile) => {
	const parts = new Map<string, number>();
	for (const { inside } of file.tests)
		if (inside) parts.set(inside.name, (parts.get(inside.name) ?? 0) + 1);
	return [...parts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
};

/** The report, as text for a person or an agent. */
export const reportOf = (files: TestFile[], all = false): string => {
	const [most, each] = all ? [Infinity, Infinity] : [10, 10];
	const out: string[] = [
		`Overdraw: ${share(sum(files, "unseen"), sum(files, "drew"))} of what the tests drew was in components they never looked at.`,
		`(${count(sum(files, "unseen"))} of ${count(sum(files, "drew"))} elements, in ${plural(files.length, "test file")})`,
	];
	const worst = files.filter((file) => file.unseen >= WORTH_IT);
	if (worst.length) {
		out.push("", "Test files with the most overdraw:");
		for (const file of worst.slice(0, most)) {
			out.push(
				`  ${count(file.unseen).padStart(7)}  ${share(file.unseen, file.drew).padStart(4)}  ${file.path}  (${plural(file.tests.length, "test")})`,
			);
			const parts = partsOf(file).slice(0, all ? undefined : 4);
			if (parts.length)
				out.push(
					`                 looked only inside: ${parts.map(([name, n]) => `<${name}> in ${plural(n, "test")}`).join(", ")}`,
				);
		}
		if (worst.length > most)
			out.push(`  … and ${plural(worst.length - most, "file")} more (--all)`);
	}
	const flagged = files.flatMap((file) =>
		file.tests
			.filter((test) => test.flagged)
			.map((test) => ({ ...test, path: file.path })),
	);
	if (flagged.length) {
		out.push("", "Tests that need only one component of what they draw:");
		for (const { path, line, name, drew, inside } of flagged.slice(0, each))
			out.push(
				`  ${path}${line ? `:${line}` : ""}  ${name}`,
				`    Drew ${plural(drew, "element")}, but looked only inside <${inside?.name}> (${inside?.size}).`,
				`    ${inside?.path}`,
			);
		if (flagged.length > each)
			out.push(`  … and ${plural(flagged.length - each, "test")} more (--all)`);
		out.push("", FIX);
	}
	return out.join("\n");
};

/** What to say about each file that is over its limit. */
export const overLimit = (files: TestFile[], limits: Limits): string[] =>
	files.flatMap((file) => {
		const limit = limits.files[file.path] ?? limits.limit;
		return file.unseen > limit
			? [
					`${file.path}: ${count(file.unseen)} elements of overdraw, over its limit of ${count(limit)}`,
				]
			: [];
	});

/** The limits that let these files pass as they are now. Files that were not run keep theirs, unless they are gone. */
export const limitsOf = (
	files: TestFile[],
	before: Limits | undefined,
	exists: (path: string) => boolean,
): Limits => {
	const limit = before?.limit ?? DEFAULT_LIMIT;
	const kept = new Map(
		Object.entries(before?.files ?? {}).filter(([path]) => exists(path)),
	);
	for (const { path, unseen } of files) {
		if (unseen > limit) kept.set(path, Math.ceil(unseen * ROOM));
		else kept.delete(path);
	}
	return {
		limit,
		files: Object.fromEntries([...kept].sort(([a], [b]) => (a < b ? -1 : 1))),
	};
};
