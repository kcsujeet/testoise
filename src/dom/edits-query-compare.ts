// Callers of the built-in comparison R.alike (core/alikestub.ts). Bound to the sha1 of the function's text.
import { createHash } from "node:crypto";

// query-core compares a result with the one before (and options with options): nine times in ten they are equal, and walking the two
// objects name by name costs some 2,000 instructions for the 26 names of a result. R.alike says in one look at two records that every
// value is bit for bit the same, which is equal by "===" but for NaN. Only results have a status; the fields of a result that can
// hold NaN (the project's data and errors, and the time it gives with its initial data) are asked. Options, and anything else
// (0 or 1: ordinary objects, a difference in bits), go the old way.
const SHALLOW = "function shallowEqualObjects(a, b) {\n";
const shallow = (s: string) => {
	const i = s.indexOf(SHALLOW),
		j = s.indexOf("\n}\n", i);
	if (
		i < 0 ||
		j < 0 ||
		createHash("sha1")
			.update(s.slice(i, j + 3))
			.digest("hex")
			.slice(0, 16) !== "e1c8c102a1d4848e"
	)
		return s;
	return (
		s.slice(0, i + SHALLOW.length) +
		'  if (b && typeof __R === "object" && __R.alike(a, b) === 2 && typeof a.status === "string" && a.data === a.data && a.error === a.error && a.failureReason === a.failureReason && a.dataUpdatedAt === a.dataUpdatedAt) return true;\n' +
		s.slice(i + SHALLOW.length)
	);
};
export const EDITS_QUERY_COMPARE: [
	string,
	RegExp,
	((source: string) => string)[],
][] = [
	[
		"query-compare",
		/\/query-core\/build\/(modern|legacy)\/utils\.c?js$/,
		[shallow],
	],
];
