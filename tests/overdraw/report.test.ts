import { describe, expect, it } from "bun:test";
import { locate } from "../../src/overdraw/locate.js";
import type { Entry } from "../../src/overdraw/record.js";
import {
	filesOf,
	limitsOf,
	overLimit,
	reportOf,
	type Sources,
	splitBlind,
} from "../../src/overdraw/report.js";

type Over = { [Key in keyof Entry]?: Entry[Key] | undefined };
const entry = (over: Over = {}): Entry =>
	({
		root: "/app",
		file: "/app/Form.test.tsx",
		test: "Form shows the price",
		drew: 400,
		unseen: 380,
		inside: { name: "Price", file: "/app/Price.tsx", size: 20 },
		sure: true,
		blind: 0,
		...over,
	}) as Entry;
const sources: Sources = {
	short: (file) => file.replace("/app/", ""),
	place: () => ({ line: 7, ok: undefined }),
};
const flagged = (over?: Over, from = sources) =>
	filesOf([entry(over)], from)[0]?.tests[0]?.flagged;

describe("filesOf", () => {
	it("flags a test that needs only one component", () => {
		expect(flagged()).toBe(true);
	});

	it("leaves out what a smaller component might miss, or save too little on", () => {
		expect(flagged({ sure: false })).toBe(false);
		expect(flagged({ inside: undefined })).toBe(false);
		expect(flagged({ drew: 99 })).toBe(false);
		const marked = { ...sources, place: () => ({ line: 7, ok: "a reason" }) };
		expect(flagged({}, marked)).toBe(false);
	});

	it("puts the file with the most overdraw first, and counts a test that ran again once", () => {
		const files = filesOf(
			[
				entry(),
				entry({ unseen: 300 }),
				entry({ file: "/app/Big.test.tsx", unseen: 390 }),
			],
			sources,
		);
		expect(files.map((f) => [f.path, f.unseen, f.tests.length])).toEqual([
			["Big.test.tsx", 390, 1],
			["Form.test.tsx", 300, 1],
		]);
	});
});

describe("tests whose writers overdraw cannot see", () => {
	it("are left out, and said to be", () => {
		const { seen, warning } = splitBlind(
			[
				entry({ blind: 0 }),
				entry({ file: "/app/a.test.tsx", drew: 300, blind: 290 }),
			],
			sources,
		);
		expect(seen.map((e) => e.file)).toEqual(["/app/Form.test.tsx"]);
		expect(warning).toContain(
			"could not tell which component drew 290 of 300 elements, in 1 test of 2",
		);
		expect(warning).toContain("a.test.tsx");
	});

	it("are not those with a few elements it could not place", () => {
		const { seen, warning } = splitBlind([entry({ blind: 40 })], sources);
		expect(seen).toHaveLength(1);
		expect(warning).toBeUndefined();
	});
});

describe("reportOf", () => {
	it("says where the test is, what it drew, what to render, and how to fix it", () => {
		const report = reportOf(filesOf([entry()], sources));
		expect(report).toContain("Overdraw: 95%");
		expect(report).toContain("Form.test.tsx:7  Form shows the price");
		expect(report).toContain(
			"Drew 400 elements, but looked only inside <Price> (20).\n    Price.tsx",
		);
		expect(report).toContain("How to fix a test");
	});

	it("asks for a test of the whole screen, and for the test to stay in its file", () => {
		const report = reportOf(filesOf([entry()], sources));
		expect(report).toContain(
			"keep at least one test on the whole screen for each part you take out of it",
		);
		expect(report).toContain("Leave the test in the file it is in");
	});

	it("is the same in whatever order the tests ran", () => {
		const entries = ["a", "b", "c"].flatMap((test) =>
			["/app/x.test.tsx", "/app/y.test.tsx"].map((file) =>
				entry({ test, file }),
			),
		);
		expect(reportOf(filesOf(entries.toReversed(), sources))).toBe(
			reportOf(filesOf(entries, sources)),
		);
	});

	it("shows ten of each, or all", () => {
		const files = filesOf(
			Array.from({ length: 12 }, (_, i) => entry({ test: `test ${i}` })),
			sources,
		);
		expect(reportOf(files)).toContain("and 2 tests more (--all)");
		expect(reportOf(files, true)).not.toContain("--all");
	});
});

describe("limits", () => {
	const files = filesOf(
		[entry({ drew: 5000, unseen: 3000 }), entry({ file: "/app/a.test.tsx" })],
		sources,
	);

	it("names the files that are over", () => {
		expect(overLimit(files, { limit: 2000, files: {} })).toEqual([
			"Form.test.tsx: 3,000 elements of overdraw, over its limit of 2,000",
		]);
		expect(
			overLimit(files, { limit: 2000, files: { "Form.test.tsx": 3000 } }),
		).toEqual([]);
	});

	it("saves a limit for the files that need one, and keeps those of files that were not run", () => {
		const before = {
			limit: 2000,
			files: { "a.test.tsx": 2500, "gone.test.tsx": 1, "z.test.tsx": 4000 },
		};
		const saved = limitsOf(files, before, (path) => path !== "gone.test.tsx");
		expect(saved).toEqual({
			limit: 2000,
			files: { "Form.test.tsx": 3150, "z.test.tsx": 4000 },
		});
		expect(overLimit(files, saved)).toEqual([]);
	});
});

describe("locate", () => {
	const find = locate(`
describe("Form", () => {
	// Only the form knows the price.
	// overdraw-ok: it passes the price down
	it("shows the price", () => {});

	describe.each([1])("saving", () => {
		it(
			'can\\'t be "undone"',
			() => {},
		);
		test("twice", () => {});
		test("twice", () => {});
	});
	/* overdraw-ok */
	it.only("is last", () => {});
});
test("on its own", () => {});
`);

	it("finds the line, whichever way the runner joins the names", () => {
		expect(find("Form shows the price")?.line).toBe(5);
		expect(find("Form > shows the price")?.line).toBe(5);
		expect(find(`Form > saving > can't be "undone"`)?.line).toBe(8);
		expect(find("on its own")?.line).toBe(18);
	});

	it("finds the comment that says a test is fine", () => {
		expect(find("Form shows the price")?.ok).toBe("it passes the price down");
		expect(find("Form is last")?.ok).toBe("");
		expect(find("on its own")?.ok).toBeUndefined();
	});

	it("does not guess between two tests with one name, or at a name it can't see", () => {
		expect(find("Form saving twice")).toBeUndefined();
		expect(find("Form shows the price for 3")).toBeUndefined();
	});
});
